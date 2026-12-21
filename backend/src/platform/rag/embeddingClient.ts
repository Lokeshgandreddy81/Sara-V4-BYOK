import { redactSecretsString } from "../observability/logger.js";

/**
 * Standard embedding dimensionality matching `document_chunks.embedding vector(1536)`.
 */
export const DEFAULT_EMBEDDING_DIMENSIONS = 1536;

export type EmbeddingProvider = "openai" | "google" | "openrouter" | "openai-compatible";

export type SafeFetchImpl = (
  url: string,
  init: RequestInit,
  allowLocalHttpForTests?: boolean
) => Promise<Response>;

export interface EmbedTextsOptions {
  provider: EmbeddingProvider;
  apiKey: string;
  model?: string;
  baseUrl?: string;
  dimensions?: number;
  signal?: AbortSignal;
  allowLocalHttpForTests?: boolean;
  /** SSRF-guarded fetch implementation (defaults to global fetch if omitted). */
  fetchImpl?: SafeFetchImpl;
}

export interface EmbedTextsResult {
  model: string;
  dimensions: number;
  vectors: number[][];
}

/** L2-normalizes a dense embedding vector so inner product equals cosine similarity. */
export function normalizeEmbeddingVector(values: readonly number[]): number[] {
  let normSq = 0;
  for (const v of values) {
    if (!Number.isFinite(v)) {
      throw new Error("Embedding vector contains non-finite values.");
    }
    normSq += v * v;
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) return values.map(() => 0);
  return values.map((v) => v / norm);
}

/** Exact cosine similarity between two equal-length dense vectors. */
export function denseCosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

/** Formats a numeric vector as a pgvector SQL literal (`[0.123456,-0.654321,...]`). */
export function formatPgVectorLiteral(vector: readonly number[]): string {
  if (vector.length === 0) {
    throw new Error("Cannot format an empty embedding vector for pgvector.");
  }
  for (const value of vector) {
    if (!Number.isFinite(value)) {
      throw new Error("Cannot format non-finite value in pgvector literal.");
    }
  }
  return `[${vector.map((v) => Number(v.toFixed(7))).join(",")}]`;
}

/**
 * Generates dense embeddings using the user's BYOK API key.
 * Supports OpenAI, Google Gemini, and OpenAI-compatible endpoints.
 */
export async function embedTexts(
  texts: readonly string[],
  options: EmbedTextsOptions
): Promise<EmbedTextsResult> {
  const cleaned = texts.map((t) => t.trim()).filter((t) => t.length > 0);
  const dimensions = options.dimensions ?? DEFAULT_EMBEDDING_DIMENSIONS;
  if (cleaned.length === 0) {
    return {
      model: options.model ?? defaultEmbeddingModel(options.provider),
      dimensions,
      vectors: [],
    };
  }

  const cleanApiKey = options.apiKey.replace(/[^\x21-\x7E]/g, "");
  if (!cleanApiKey) {
    throw new Error("MISSING_EMBEDDING_API_KEY: An API key is required to generate embeddings.");
  }

  const model = options.model?.trim() || defaultEmbeddingModel(options.provider);
  const doFetch: SafeFetchImpl =
    options.fetchImpl ?? ((url, init) => fetch(url, { ...init, redirect: "error" }));

  if (options.provider === "google") {
    const base = (
      options.baseUrl?.trim() || "https://generativelanguage.googleapis.com/v1beta"
    ).replace(/\/+$/, "");
    const endpoint = `${base}/models/${encodeURIComponent(model)}:batchEmbedContents`;
    const response = await doFetch(
      endpoint,
      {
        method: "POST",
        ...(options.signal ? { signal: options.signal } : {}),
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": cleanApiKey,
        },
        body: JSON.stringify({
          requests: cleaned.map((text) => ({
            model: `models/${model}`,
            content: { parts: [{ text }] },
            outputDimensionality: dimensions,
          })),
        }),
      },
      options.allowLocalHttpForTests
    );
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(
        `Gemini Embeddings API error (${response.status}): ${redactSecretsString(body.slice(0, 500) || response.statusText)}`
      );
    }
    const payload = (await response.json()) as {
      embeddings?: Array<{ values?: number[] }>;
    };
    const vectors = (payload.embeddings ?? []).map((item) => {
      if (!Array.isArray(item.values) || item.values.length !== dimensions) {
        throw new Error(
          `Unexpected Gemini embedding dimensionality (expected ${dimensions}, got ${item.values?.length ?? 0}).`
        );
      }
      return normalizeEmbeddingVector(item.values);
    });
    if (vectors.length !== cleaned.length) {
      throw new Error(
        `Expected ${cleaned.length} embeddings from Gemini, received ${vectors.length}.`
      );
    }
    return { model, dimensions, vectors };
  }

  const base = (
    options.baseUrl?.trim() ||
    (options.provider === "openrouter"
      ? "https://openrouter.ai/api/v1"
      : "https://api.openai.com/v1")
  ).replace(/\/+$/, "");
  const endpoint = `${base}/embeddings`;
  const response = await doFetch(
    endpoint,
    {
      method: "POST",
      ...(options.signal ? { signal: options.signal } : {}),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cleanApiKey}`,
        ...(options.provider === "openrouter"
          ? { "HTTP-Referer": "https://tosara.in", "X-Title": "Sara" }
          : {}),
      },
      body: JSON.stringify({
        model,
        input: cleaned,
        ...(options.provider === "openai" || options.provider === "openrouter"
          ? { dimensions }
          : {}),
      }),
    },
    options.allowLocalHttpForTests
  );
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(
      `Embeddings API error (${response.status}): ${redactSecretsString(body.slice(0, 500) || response.statusText)}`
    );
  }
  const payload = (await response.json()) as {
    data?: Array<{ index?: number; embedding?: number[] }>;
  };
  const sorted = [...(payload.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const vectors = sorted.map((item) => {
    if (!Array.isArray(item.embedding) || item.embedding.length !== dimensions) {
      throw new Error(
        `Unexpected embedding dimensionality (expected ${dimensions}, got ${item.embedding?.length ?? 0}).`
      );
    }
    return normalizeEmbeddingVector(item.embedding);
  });
  if (vectors.length !== cleaned.length) {
    throw new Error(`Expected ${cleaned.length} embeddings, received ${vectors.length}.`);
  }
  return { model, dimensions, vectors };
}

function defaultEmbeddingModel(provider: EmbeddingProvider): string {
  if (provider === "google") return "gemini-embedding-001";
  if (provider === "openrouter") return "openai/text-embedding-3-small";
  return "text-embedding-3-small";
}
