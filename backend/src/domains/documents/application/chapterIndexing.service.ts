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
import { chunkPageText } from "../../../platform/rag/documentText.js";
import { embedTexts, type EmbedTextsOptions } from "../../../platform/rag/embeddingClient.js";
import {
  contextualizeDocumentChunks,
  rerankHybridHits,
  type RerankedDocumentChunkHit,
  type RerankerConfig,
} from "../../../platform/rag/hybridReranker.js";

/** Longer documents are found by their words only: each embedding costs money and 10 KB of disk. */
const MAX_EMBEDDED_CHUNKS = 500;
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
  rerankerConfig?: RerankerConfig | undefined;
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
    const headingPath = findHeadingForPage(page, chapters);
    const segments = chunkPageText(page.text);
    for (const segment of segments) {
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

/** Without embeddings, which not every user can make, a document is found by its words only. */
async function withEmbeddings(
  chunks: DocumentChunkInput[],
  embedBatch: ChapterEmbedBatchFn
): Promise<DocumentChunkInput[]> {
  if (chunks.length > MAX_EMBEDDED_CHUNKS) return chunks;
  try {
    const embedded: DocumentChunkInput[] = [];
    for (let i = 0; i < chunks.length; i += CHAPTER_EMBEDDING_BATCH_SIZE) {
      const batch = chunks.slice(i, i + CHAPTER_EMBEDDING_BATCH_SIZE);
      const result = await embedBatch(batch.map((chunk) => chunk.content));
      if (result?.vectors.length !== batch.length) return chunks;
      embedded.push(
        ...batch.map((chunk, index) => ({
          ...chunk,
          embedding: result.vectors[index]!,
          embeddingModel: result.model,
        }))
      );
    }
    return embedded;
  } catch {
    return chunks;
  }
}

/** Indexes all extracted PDF pages into `document_chunks` scoped strictly to `(userId, documentId)`. */
export async function indexChapterDocument(
  options: IndexChapterDocumentOptions
): Promise<ChapterDocumentIndexStatus> {
  const chunks = buildChapterDocumentChunks(options.request);
  if (chunks.length === 0) {
    await options.repository.deleteDocumentChunks(options.userId, options.documentId);
    return options.repository.getDocumentIndexStatus(options.userId, options.documentId);
  }

  const embedBatch: ChapterEmbedBatchFn | null = options.embedBatch
    ? options.embedBatch
    : options.embeddingOptions?.apiKey?.trim()
      ? async (texts) => {
          const runEmbed = options.embedFn ?? embedTexts;
          const embedded = await runEmbed(texts, options.embeddingOptions!);
          return { model: embedded.model, vectors: embedded.vectors };
        }
      : null;

  await options.repository.upsertDocumentChunks(options.userId, {
    documentId: options.documentId,
    documentTitle: options.request.documentTitle,
    chunks: embedBatch ? await withEmbeddings(chunks, embedBatch) : chunks,
  });

  return options.repository.getDocumentIndexStatus(options.userId, options.documentId);
}

/** Lets a stored document be found by what it means, also from a question in another language. */
export async function embedStoredDocument(options: {
  repository: DocumentChunkRepository;
  userId: string;
  documentId: string;
  embedBatch: ChapterEmbedBatchFn;
}): Promise<ChapterDocumentIndexStatus> {
  const { repository, userId, documentId, embedBatch } = options;
  const status = await repository.getDocumentIndexStatus(userId, documentId);
  if (status.mode !== "lexical" || status.chunkCount > MAX_EMBEDDED_CHUNKS) return status;
  const chunks = await repository.readStoredChunks(userId, documentId);
  await repository.addEmbeddings(userId, documentId, await withEmbeddings(chunks, embedBatch));
  return repository.getDocumentIndexStatus(userId, documentId);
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
    ...(options.rerankerConfig ? { reranker: options.rerankerConfig } : {}),
  });
}
