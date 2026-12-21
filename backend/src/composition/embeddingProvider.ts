import { getProviderCredential } from "../domains/credentials/application/credentialVault.js";
import { fetchProvider } from "../domains/chat/providers/llm.service.js";
import {
  DEFAULT_EMBEDDING_DIMENSIONS,
  embedTexts,
  type EmbeddingProvider,
} from "../platform/rag/embeddingClient.js";
import { logEvent } from "../platform/observability/logger.js";

const EMBEDDING_TIMEOUT_MS = 8_000;

export interface ResolvedUserEmbeddingCredential {
  provider: EmbeddingProvider;
  apiKey: string;
  baseUrl?: string;
}

/**
 * Resolves the user's preferred BYOK embedding credential from the encrypted vault.
 * Prefers OpenAI (`text-embedding-3-small`), then Google Gemini (`gemini-embedding-001`),
 * then OpenRouter (`openai/text-embedding-3-small`), all producing L2-normalized 1536-dim
 * vectors compatible with `document_chunks.embedding`.
 */
export async function resolveUserEmbeddingCredential(
  userId: string
): Promise<ResolvedUserEmbeddingCredential | null> {
  try {
    const openai = await getProviderCredential(userId, "openai");
    if (openai?.apiKey?.trim()) {
      return {
        provider: "openai",
        apiKey: openai.apiKey.trim(),
        ...(openai.baseUrl ? { baseUrl: openai.baseUrl } : {}),
      };
    }
  } catch {
    // Try next provider
  }

  try {
    const google = await getProviderCredential(userId, "google");
    if (google?.apiKey?.trim()) {
      return {
        provider: "google",
        apiKey: google.apiKey.trim(),
        ...(google.baseUrl ? { baseUrl: google.baseUrl } : {}),
      };
    }
  } catch {
    // Try next provider
  }

  try {
    const openrouter = await getProviderCredential(userId, "openrouter");
    if (openrouter?.apiKey?.trim()) {
      return {
        provider: "openrouter",
        apiKey: openrouter.apiKey.trim(),
        ...(openrouter.baseUrl ? { baseUrl: openrouter.baseUrl } : {}),
      };
    }
  } catch {
    // No usable embedding credential
  }

  return null;
}

/**
 * Generates 1536-dim dense embeddings for `texts` using the user's vault BYOK key.
 * Returns `null` cleanly if the user has no embedding-capable key or if the upstream call fails,
 * so callers can degrade gracefully to lexical FTS/BM25 without failing writes or queries.
 */
export async function embedTextsForUser(
  userId: string,
  texts: readonly string[]
): Promise<{ model: string; vectors: number[][] } | null> {
  if (texts.length === 0) return null;
  const cred = await resolveUserEmbeddingCredential(userId);
  if (!cred) return null;

  try {
    const result = await embedTexts(texts, {
      provider: cred.provider,
      apiKey: cred.apiKey,
      ...(cred.baseUrl ? { baseUrl: cred.baseUrl } : {}),
      dimensions: DEFAULT_EMBEDDING_DIMENSIONS,
      signal: AbortSignal.timeout(EMBEDDING_TIMEOUT_MS),
      fetchImpl: fetchProvider,
    });
    return { model: result.model, vectors: result.vectors };
  } catch (error) {
    logEvent("WARN BYOK embedding generation failed; falling back to lexical search", {
      provider: cred.provider,
      error: error instanceof Error ? error.message : "UnknownError",
    });
    return null;
  }
}
