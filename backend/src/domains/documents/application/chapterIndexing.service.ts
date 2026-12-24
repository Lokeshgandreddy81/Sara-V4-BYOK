import type {
  ChapterDocumentIndexStatus,
  IndexChapterDocumentChapter,
  IndexChapterDocumentPage,
  IndexChapterDocumentRequest,
} from "@charan-interiors/contracts";
import {
  DocumentChunkRepository,
  type DocumentChunkInput,
} from "../../../platform/rag/documentChunkRepository.js";
import { embedTexts, type EmbedTextsOptions } from "../../../platform/rag/embeddingClient.js";
import {
  contextualizeDocumentChunks,
  rerankHybridHits,
  type RerankedDocumentChunkHit,
  type RerankerConfig,
} from "../../../platform/rag/hybridReranker.js";

export const CHAPTER_CHUNK_TARGET_CHARS = 1_600;
export const CHAPTER_CHUNK_OVERLAP_CHARS = 240;
export const CHAPTER_INDEX_MAX_CHUNKS = 500;
const CHAPTER_EMBEDDING_BATCH_SIZE = 64;
const CHAPTER_STAGE1_LIMIT = 40;
const CHAPTER_STAGE2_TOP_N = 8;

export type ChapterEmbedBatchFn = (
  texts: readonly string[]
) => Promise<{ model: string; vectors: number[][] } | null>;

export interface IndexChapterDocumentOptions {
  repository: DocumentChunkRepository;
  userId: string;
  documentId: string;
  request: IndexChapterDocumentRequest;
  embeddingOptions?: EmbedTextsOptions | undefined;
  embedFn?: typeof embedTexts | undefined;
  embedBatch?: ChapterEmbedBatchFn | undefined;
}

export interface SearchChapterDocumentOptions {
  repository: DocumentChunkRepository;
  userId: string;
  documentId: string;
  query: string;
  scope: "chapter" | "document";
  startPage?: number | undefined;
  endPage?: number | undefined;
  topN?: number | undefined;
  queryEmbedding?: readonly number[] | undefined;
  embeddingOptions?: EmbedTextsOptions | undefined;
  embedFn?: typeof embedTexts | undefined;
  rerankerConfig?: Partial<RerankerConfig> | undefined;
}

function findHeadingForPage(
  page: IndexChapterDocumentPage,
  chapters: readonly IndexChapterDocumentChapter[]
): string | undefined {
  if (page.headingPath?.trim()) return page.headingPath.trim().slice(0, 300);
  const matching = chapters.find(
    (ch) => page.pageNumber >= ch.startPage && page.pageNumber <= ch.endPage
  );
  return matching ? matching.title.trim().slice(0, 300) : undefined;
}

/**
 * Splits a single page into overlapping character-bounded chunks while keeping every chunk
 * pinned to its exact 1-based source `pageNumber` so inline citations never drift.
 */
function chunkPageText(
  text: string,
  targetChars = CHAPTER_CHUNK_TARGET_CHARS,
  overlapChars = CHAPTER_CHUNK_OVERLAP_CHARS
): string[] {
  const normalized = text
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!normalized) return [];
  if (normalized.length <= targetChars) return [normalized];

  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < normalized.length) {
    const tentativeEnd = Math.min(normalized.length, cursor + targetChars);
    let end = tentativeEnd;
    if (tentativeEnd < normalized.length) {
      const paragraphBreak = normalized.lastIndexOf("\n\n", tentativeEnd);
      const sentenceBreak = normalized.lastIndexOf(". ", tentativeEnd);
      const spaceBreak = normalized.lastIndexOf(" ", tentativeEnd);
      if (paragraphBreak > cursor + targetChars * 0.5) {
        end = paragraphBreak;
      } else if (sentenceBreak > cursor + targetChars * 0.5) {
        end = sentenceBreak + 1;
      } else if (spaceBreak > cursor + targetChars * 0.5) {
        end = spaceBreak;
      }
    }
    const slice = normalized.slice(cursor, end).trim();
    if (slice) chunks.push(slice);
    if (end >= normalized.length) break;
    cursor = Math.max(end - overlapChars, cursor + 1);
  }
  return chunks;
}

/**
 * Builds deterministic, page-grounded, contextually prefixed chunks for a chaptered PDF.
 * Reuses `contextualizeDocumentChunks` from `platform/rag/hybridReranker.ts`.
 */
export function buildChapterDocumentChunks(
  request: IndexChapterDocumentRequest
): DocumentChunkInput[] {
  const chapters = request.chapters ?? [];
  const rawChunks: DocumentChunkInput[] = [];
  let chunkIndex = 0;

  for (const page of request.pages) {
    if (chunkIndex >= CHAPTER_INDEX_MAX_CHUNKS) break;
    const headingPath = findHeadingForPage(page, chapters);
    const segments = chunkPageText(page.text);
    for (const segment of segments) {
      if (chunkIndex >= CHAPTER_INDEX_MAX_CHUNKS) break;
      rawChunks.push({
        chunkIndex,
        pageNumber: page.pageNumber,
        ...(headingPath ? { headingPath } : {}),
        content: segment,
      });
      chunkIndex += 1;
    }
  }

  return contextualizeDocumentChunks(request.documentTitle, rawChunks);
}

/**
 * Indexes all extracted PDF pages into `document_chunks` scoped strictly to `(userId, documentId)`.
 * Gracefully persists lexical-only chunks when no BYOK embedding key is available or embedding fails.
 */
export async function indexChapterDocument(
  options: IndexChapterDocumentOptions
): Promise<ChapterDocumentIndexStatus> {
  const chunks = buildChapterDocumentChunks(options.request);
  if (chunks.length === 0) {
    await options.repository.deleteDocumentChunks(options.userId, options.documentId);
    return options.repository.getDocumentIndexStatus(options.userId, options.documentId);
  }

  let finalChunks = chunks;
  const runBatchEmbed: ChapterEmbedBatchFn | null = options.embedBatch
    ? options.embedBatch
    : options.embeddingOptions?.apiKey?.trim()
      ? async (texts) => {
          const runEmbed = options.embedFn ?? embedTexts;
          const embedded = await runEmbed(texts, options.embeddingOptions!);
          return { model: embedded.model, vectors: embedded.vectors };
        }
      : null;

  if (runBatchEmbed) {
    try {
      const embeddedVectors: number[][] = [];
      let embeddingModel = "";
      let complete = true;
      for (let i = 0; i < chunks.length; i += CHAPTER_EMBEDDING_BATCH_SIZE) {
        const batchTexts = chunks
          .slice(i, i + CHAPTER_EMBEDDING_BATCH_SIZE)
          .map((chunk) => chunk.content);
        const batch = await runBatchEmbed(batchTexts);
        if (!batch || batch.vectors.length !== batchTexts.length) {
          complete = false;
          break;
        }
        embeddingModel = batch.model || embeddingModel;
        embeddedVectors.push(...batch.vectors);
      }
      if (complete && embeddedVectors.length === chunks.length) {
        finalChunks = chunks.map((chunk, idx) => ({
          ...chunk,
          embedding: embeddedVectors[idx]!,
          embeddingModel,
        }));
      }
    } catch {
      // BYOK graceful degradation: persist lexical-only chunks instead of failing indexing.
      finalChunks = chunks;
    }
  }

  await options.repository.upsertDocumentChunks(options.userId, {
    documentId: options.documentId,
    documentTitle: options.request.documentTitle,
    chunks: finalChunks,
  });

  return options.repository.getDocumentIndexStatus(options.userId, options.documentId);
}

/**
 * Two-stage retrieval strictly scoped to `(userId, documentId)`:
 * - `scope === "chapter"`: filters to `[startPage, endPage]`.
 * - `scope === "document"`: searches across the entire book for cross-chapter synthesis.
 */
export async function searchChapterDocumentHybrid(
  options: SearchChapterDocumentOptions
): Promise<RerankedDocumentChunkHit[]> {
  let queryEmbedding = options.queryEmbedding;
  if (!queryEmbedding && options.embeddingOptions?.apiKey?.trim()) {
    const runEmbed = options.embedFn ?? embedTexts;
    try {
      const embedded = await runEmbed([options.query], options.embeddingOptions);
      queryEmbedding = embedded.vectors[0];
    } catch {
      queryEmbedding = undefined;
    }
  }

  const stage1Hits = await options.repository.searchHybrid(options.userId, options.query, {
    documentId: options.documentId,
    ...(options.scope === "chapter" && typeof options.startPage === "number"
      ? { startPage: options.startPage }
      : {}),
    ...(options.scope === "chapter" && typeof options.endPage === "number"
      ? { endPage: options.endPage }
      : {}),
    ...(queryEmbedding ? { queryEmbedding } : {}),
    limit: CHAPTER_STAGE1_LIMIT,
  });

  if (stage1Hits.length === 0) return [];

  return rerankHybridHits(options.query, stage1Hits, {
    topN: Math.max(1, Math.min(CHAPTER_STAGE2_TOP_N, options.topN ?? CHAPTER_STAGE2_TOP_N)),
    ...(options.rerankerConfig ? { config: options.rerankerConfig } : {}),
  });
}
