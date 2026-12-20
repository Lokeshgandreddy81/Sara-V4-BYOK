/**
 * Two-Stage Hybrid RAG Reranker, Chapter-Scoped Contextual Retrieval & Citation Builder
 *
 * Stage 1: `DocumentChunkRepository.searchHybrid()` retrieves top-K (e.g. top-40)
 *          dense + lexical RRF candidates.
 * Stage 2: `rerankHybridHits()` applies an optional BYOK cross-encoder reranker
 *          (`cohere-rerank-v5.0-fast`, `voyage-rerank-3`, `jina-reranker-v3.5`, or
 *          self-hosted BGE-Reranker-v2-M3) via a caller-supplied or env-configured
 *          endpoint, with automatic zero-dependency lexical cross-feature fallback
 *          on error or when no reranker key/endpoint is configured.
 *
 * Also provides chapter-scoped contextual prefixing (<50 tokens per chunk) and
 * page/offset citation metadata for clickable inline RAG citations.
 */

import type { DocumentChunkHit, DocumentChunkInput } from "./documentChunkRepository.js";

export type RerankerProviderId =
  | "cohere"
  | "voyage"
  | "jina"
  | "self-hosted"
  | "lexical-fallback";

export interface RerankerConfig {
  provider: RerankerProviderId;
  apiKey?: string;
  model?: string;
  endpointUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface ChunkCitation {
  index: number;
  chunkId: string;
  documentId: string;
  documentTitle: string;
  chunkIndex: number;
  pageNumber?: number;
  headingPath?: string;
  charStart: number;
  charEnd: number;
  citationLabel: string;
  excerpt: string;
}

export interface RerankedDocumentChunkHit extends DocumentChunkHit {
  rerankScore: number;
  rerankProvider: RerankerProviderId;
  citation: ChunkCitation;
}

export const DEFAULT_RERANKER_MODELS: Record<
  Exclude<RerankerProviderId, "lexical-fallback">,
  string
> = {
  cohere: "cohere-rerank-v5.0-fast",
  voyage: "voyage-rerank-3",
  jina: "jina-reranker-v3.5",
  "self-hosted": "BAAI/bge-reranker-v2-m3",
};

const RERANKER_ENV_KEYS: Record<
  Exclude<RerankerProviderId, "lexical-fallback">,
  string
> = {
  cohere: "SARA_COHERE_RERANK_ENDPOINT",
  voyage: "SARA_VOYAGE_RERANK_ENDPOINT",
  jina: "SARA_JINA_RERANK_ENDPOINT",
  "self-hosted": "SARA_SELF_HOSTED_RERANK_ENDPOINT",
};

const MAX_CANDIDATES = 40;
const MAX_CONTEXT_PREFIX_CHARS = 220; // ~50 tokens

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_+#.-]+/g, " ")
    .split(/\s+/)
    .filter((tok) => tok.length >= 2);
}

function buildBigrams(tokens: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < tokens.length - 1; i += 1) {
    out.add(`${tokens[i]} ${tokens[i + 1]}`);
  }
  return out;
}

/**
 * Builds clickable page/section citation metadata for a retrieved chunk hit.
 */
export function buildChunkCitation(
  hit: DocumentChunkHit,
  oneBasedIndex: number,
  options?: { excerptMaxChars?: number; baseCharOffset?: number }
): ChunkCitation {
  const excerptLimit = Math.max(80, Math.min(400, options?.excerptMaxChars ?? 220));
  const cleanContent = hit.content.replace(/\s+/g, " ").trim();
  const excerpt =
    cleanContent.length > excerptLimit
      ? `${cleanContent.slice(0, excerptLimit - 1).trimEnd()}…`
      : cleanContent;

  const charStart = Math.max(0, options?.baseCharOffset ?? hit.chunkIndex * 1_000);
  const charEnd = charStart + hit.content.length;

  const locationParts: string[] = [hit.documentTitle];
  if (typeof hit.pageNumber === "number" && Number.isFinite(hit.pageNumber) && hit.pageNumber > 0) {
    locationParts.push(`p.${Math.floor(hit.pageNumber)}`);
  } else if (hit.headingPath) {
    const leafHeading = hit.headingPath.split(">").pop()?.trim() ?? hit.headingPath;
    locationParts.push(`§${leafHeading.slice(0, 36)}`);
  } else {
    locationParts.push(`#${hit.chunkIndex + 1}`);
  }

  return {
    index: oneBasedIndex,
    chunkId: hit.id,
    documentId: hit.documentId,
    documentTitle: hit.documentTitle,
    chunkIndex: hit.chunkIndex,
    ...(typeof hit.pageNumber === "number" ? { pageNumber: hit.pageNumber } : {}),
    ...(hit.headingPath ? { headingPath: hit.headingPath } : {}),
    charStart,
    charEnd,
    citationLabel: `[${locationParts.join(" · ")}]`,
    excerpt,
  };
}

/**
 * Zero-dependency lexical + phrase + heading + RRF rescorer used when no BYOK
 * reranker key is provided or as an automatic fail-safe fallback.
 */
export function scoreCandidateLexically(
  query: string,
  hit: DocumentChunkHit
): number {
  const queryLower = query.trim().toLowerCase();
  const queryTokens = [...new Set(tokenize(queryLower))];
  if (queryTokens.length === 0) return hit.score;

  const contentLower = hit.content.toLowerCase();
  const titleHeadingLower = `${hit.documentTitle} ${hit.headingPath ?? ""}`.toLowerCase();
  const docTokens = tokenize(`${titleHeadingLower} ${contentLower}`);
  const docTokenSet = new Set(docTokens);

  let matchedTerms = 0;
  let headingMatches = 0;
  for (const term of queryTokens) {
    if (docTokenSet.has(term)) matchedTerms += 1;
    if (titleHeadingLower.includes(term)) headingMatches += 1;
  }

  const coverage = matchedTerms / queryTokens.length;
  const headingBoost = (headingMatches / queryTokens.length) * 0.25;

  const queryBigrams = buildBigrams(queryTokens);
  const docBigrams = buildBigrams(docTokens);
  let bigramOverlap = 0;
  if (queryBigrams.size > 0) {
    for (const bg of queryBigrams) {
      if (docBigrams.has(bg)) bigramOverlap += 1;
    }
    bigramOverlap /= queryBigrams.size;
  }

  const exactPhraseBonus =
    queryLower.length >= 6 && contentLower.includes(queryLower) ? 0.35 : 0;
  const rrfNormalized = Math.min(1, hit.score * 25);

  const combined =
    0.45 * coverage +
    0.2 * bigramOverlap +
    0.15 * rrfNormalized +
    headingBoost +
    exactPhraseBonus;

  return Math.round(Math.min(1, combined) * 10_000) / 10_000;
}

async function callRemoteReranker(
  query: string,
  candidates: readonly DocumentChunkHit[],
  config: RerankerConfig,
  topN: number
): Promise<Array<{ index: number; relevanceScore: number }> | null> {
  if (config.provider === "lexical-fallback") return null;

  const envEndpoint = process.env[RERANKER_ENV_KEYS[config.provider]]?.trim();
  const endpoint = config.endpointUrl?.trim() || envEndpoint;

  if (!endpoint) return null;
  if (config.provider !== "self-hosted" && !config.apiKey?.trim()) return null;

  const model = config.model?.trim() || DEFAULT_RERANKER_MODELS[config.provider];
  const documents = candidates.map((hit) =>
    `${hit.documentTitle}${hit.headingPath ? ` (${hit.headingPath})` : ""}: ${hit.content}`
  );

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (config.apiKey?.trim()) {
    headers["Authorization"] = `Bearer ${config.apiKey.trim()}`;
  }

  const body =
    config.provider === "voyage"
      ? { model, query, documents, top_k: topN }
      : { model, query, documents, top_n: topN };

  const doFetch = config.fetchImpl ?? fetch;
  try {
    const res = await doFetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.timeoutMs ?? 6_000),
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      results?: Array<{ index?: number; relevance_score?: number; score?: number }>;
      data?: Array<{ index?: number; relevance_score?: number; score?: number }>;
    };
    const items = json.results ?? json.data;
    if (!Array.isArray(items) || items.length === 0) return null;

    const parsed: Array<{ index: number; relevanceScore: number }> = [];
    for (const item of items) {
      const idx = item.index;
      const score = item.relevance_score ?? item.score;
      if (
        typeof idx === "number" &&
        Number.isInteger(idx) &&
        idx >= 0 &&
        idx < candidates.length &&
        typeof score === "number" &&
        Number.isFinite(score)
      ) {
        parsed.push({
          index: idx,
          relevanceScore: Math.round(score * 10_000) / 10_000,
        });
      }
    }
    return parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Two-stage reranker over up to top-40 hybrid RRF candidates.
 * Falls back cleanly to `lexical-fallback` on missing API key/endpoint or upstream failure.
 */
export async function rerankHybridHits(
  query: string,
  candidates: readonly DocumentChunkHit[],
  options?: {
    topN?: number;
    reranker?: RerankerConfig;
  }
): Promise<RerankedDocumentChunkHit[]> {
  if (candidates.length === 0) return [];
  const bounded = candidates.slice(0, MAX_CANDIDATES);
  const topN = Math.max(1, Math.min(bounded.length, Math.floor(options?.topN ?? 8)));

  const requestedConfig: RerankerConfig = options?.reranker ?? {
    provider: "lexical-fallback",
  };

  if (requestedConfig.provider !== "lexical-fallback") {
    const remoteResults = await callRemoteReranker(query, bounded, requestedConfig, topN);
    if (remoteResults && remoteResults.length > 0) {
      remoteResults.sort((a, b) => b.relevanceScore - a.relevanceScore);
      return remoteResults.slice(0, topN).map((entry, idx) => {
        const hit = bounded[entry.index]!;
        return {
          ...hit,
          rerankScore: entry.relevanceScore,
          rerankProvider: requestedConfig.provider,
          citation: buildChunkCitation(hit, idx + 1),
        };
      });
    }
  }

  const scored = bounded.map((hit) => ({
    hit,
    rerankScore: scoreCandidateLexically(query, hit),
  }));
  scored.sort(
    (a, b) =>
      b.rerankScore - a.rerankScore ||
      b.hit.score - a.hit.score ||
      b.hit.updatedAt - a.hit.updatedAt
  );

  return scored.slice(0, topN).map((entry, idx) => ({
    ...entry.hit,
    rerankScore: entry.rerankScore,
    rerankProvider: "lexical-fallback",
    citation: buildChunkCitation(entry.hit, idx + 1),
  }));
}

/**
 * Generates a compact (<50 token) chapter-scoped contextual prefix for a chunk
 * so embeddings and lexical FTS capture document title, chapter/section hierarchy,
 * and page number without inflating full-document context cost.
 */
export function buildChapterContextualPrefix(params: {
  documentTitle: string;
  chapterTitle?: string;
  headingPath?: string;
  pageNumber?: number;
}): string {
  const parts: string[] = [`Document: ${params.documentTitle.trim()}`];
  if (params.chapterTitle?.trim()) {
    parts.push(`Chapter: ${params.chapterTitle.trim()}`);
  }
  if (params.headingPath?.trim()) {
    parts.push(`Section: ${params.headingPath.trim()}`);
  }
  if (typeof params.pageNumber === "number" && params.pageNumber > 0) {
    parts.push(`Page ${Math.floor(params.pageNumber)}`);
  }
  const raw = `[Context: ${parts.join(" | ")}]`;
  return raw.length > MAX_CONTEXT_PREFIX_CHARS
    ? `${raw.slice(0, MAX_CONTEXT_PREFIX_CHARS - 2)}…]`
    : raw;
}

/**
 * Prepends deterministic chapter-scoped context headers to chunks before indexing.
 * Idempotent: skips chunks that already start with `[Context:`.
 */
export function contextualizeDocumentChunks(
  documentTitle: string,
  chunks: readonly DocumentChunkInput[],
  options?: { chapterTitle?: string }
): DocumentChunkInput[] {
  return chunks.map((chunk) => {
    const trimmed = chunk.content.trim();
    if (!trimmed || trimmed.startsWith("[Context:")) return chunk;
    const prefix = buildChapterContextualPrefix({
      documentTitle,
      ...(options?.chapterTitle ? { chapterTitle: options.chapterTitle } : {}),
      ...(chunk.headingPath ? { headingPath: chunk.headingPath } : {}),
      ...(typeof chunk.pageNumber === "number" ? { pageNumber: chunk.pageNumber } : {}),
    });
    return {
      ...chunk,
      content: `${prefix}\n${trimmed}`,
    };
  });
}

/**
 * Formats reranked RAG hits into an LLM context block with numbered `[1]`, `[2]`
 * citation handles and page/section anchors.
 */
export function formatRagContextWithCitations(
  hits: readonly RerankedDocumentChunkHit[]
): { contextBlock: string; citations: ChunkCitation[] } {
  if (hits.length === 0) {
    return { contextBlock: "", citations: [] };
  }
  const citations = hits.map((h) => h.citation);
  const blocks = hits.map(
    (hit) =>
      `[${hit.citation.index}] ${hit.citation.citationLabel}\n${hit.content.trim()}`
  );
  return {
    contextBlock: blocks.join("\n\n---\n\n"),
    citations,
  };
}
