import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { DocumentChunkRepository } from "../../../platform/rag/documentChunkRepository.js";
import {
  buildChapterDocumentChunks,
  embedStoredDocument,
  indexChapterDocument,
  searchChapterDocumentHybrid,
} from "./chapterIndexing.service.js";

function createTestRepository() {
  const sqlite = new Database(":memory:");
  return new DocumentChunkRepository(sqlite, { driver: "sqlite" });
}

test("buildChapterDocumentChunks binds every chunk to its exact pageNumber and contextual chapter prefix", () => {
  const chunks = buildChapterDocumentChunks({
    documentTitle: "Graph Engineering Vol 2",
    chapters: [
      { title: "Chapter 2: Adjacency Lists", startPage: 1, endPage: 5 },
      { title: "Chapter 8: Temporal Graphs", startPage: 12, endPage: 15 },
    ],
    pages: [
      {
        pageNumber: 2,
        text: "Adjacency lists store outgoing edges compactly for sparse graphs.",
      },
      {
        pageNumber: 12,
        text: "Temporal graphs extend adjacency lists with edge timestamps and exponential decay weights.",
      },
    ],
  });

  assert.equal(chunks.length, 2);
  assert.equal(chunks[0]!.pageNumber, 2);
  assert.equal(chunks[0]!.headingPath, "Chapter 2: Adjacency Lists");
  assert.match(chunks[0]!.content, /Graph Engineering Vol 2/);
  assert.match(chunks[0]!.content, /Chapter 2: Adjacency Lists/);
  assert.equal(chunks[1]!.pageNumber, 12);
  assert.equal(chunks[1]!.headingPath, "Chapter 8: Temporal Graphs");
});

test("indexChapterDocument falls back cleanly to lexical mode when no embedding key is configured", async () => {
  const repo = createTestRepository();
  const status = await indexChapterDocument({
    repository: repo,
    userId: "user-a",
    documentId: "doc-graph-v2",
    request: {
      documentTitle: "Graph Engineering Vol 2",
      chapters: [
        { title: "Chapter 2: Foundations", startPage: 1, endPage: 3 },
        { title: "Chapter 8: Temporal Graphs", startPage: 10, endPage: 14 },
      ],
      pages: [
        {
          pageNumber: 2,
          text: "Foundations explain sparse adjacency list storage and CSR layouts.",
        },
        { pageNumber: 12, text: "Temporal graphs apply decay weights to historical edges." },
      ],
    },
  });

  assert.equal(status.indexed, true);
  assert.equal(status.chunkCount, 2);
  assert.equal(status.hasEmbeddings, false);
  assert.equal(status.mode, "lexical");

  // Document scope retrieves across chapters (page 2 AND page 12).
  const docHits = await searchChapterDocumentHybrid({
    repository: repo,
    userId: "user-a",
    documentId: "doc-graph-v2",
    query: "adjacency list decay weights",
    scope: "document",
  });
  assert.equal(docHits.length, 2);
  assert.deepEqual(
    docHits.map((hit) => hit.pageNumber).sort((a, b) => (a ?? 0) - (b ?? 0)),
    [2, 12]
  );

  // Chapter scope strictly isolates pages [10, 14].
  const chapterHits = await searchChapterDocumentHybrid({
    repository: repo,
    userId: "user-a",
    documentId: "doc-graph-v2",
    query: "adjacency list decay weights",
    scope: "chapter",
    startPage: 10,
    endPage: 14,
  });
  assert.equal(chapterHits.length, 1);
  assert.equal(chapterHits[0]!.pageNumber, 12);

  // Strict tenant isolation: another user sees zero chunks for the same documentId.
  const otherUserHits = await searchChapterDocumentHybrid({
    repository: repo,
    userId: "user-b",
    documentId: "doc-graph-v2",
    query: "decay weights",
    scope: "document",
  });
  assert.equal(otherUserHits.length, 0);
});

test("indexChapterDocument stores embeddings for hybrid mode and falls back to lexical if embedFn throws", async () => {
  const repo = createTestRepository();
  const hybridStatus = await indexChapterDocument({
    repository: repo,
    userId: "user-a",
    documentId: "doc-hybrid",
    embeddingOptions: { provider: "openai", apiKey: "test-key" },
    embedFn: async (texts) => ({
      vectors: texts.map(() => [0.6, 0.8]),
      model: "text-embedding-3-small",
      dimensions: 2,
    }),
    request: {
      documentTitle: "Algorithms",
      pages: [{ pageNumber: 1, text: "Dijkstra shortest path uses a min priority queue." }],
    },
  });
  assert.equal(hybridStatus.hasEmbeddings, true);
  assert.equal(hybridStatus.mode, "hybrid");

  const fallbackStatus = await indexChapterDocument({
    repository: repo,
    userId: "user-a",
    documentId: "doc-fallback",
    embeddingOptions: { provider: "openai", apiKey: "bad-key" },
    embedFn: async () => {
      throw new Error("401 unauthorized");
    },
    request: {
      documentTitle: "Algorithms",
      pages: [{ pageNumber: 4, text: "Bellman-Ford handles negative edge weights safely." }],
    },
  });
  assert.equal(fallbackStatus.indexed, true);
  assert.equal(fallbackStatus.mode, "lexical");
});

test("indexChapterDocument batches embeddings cleanly at <= 64 chunks per request", async () => {
  const repo = createTestRepository();
  const batchSizes: number[] = [];
  const status = await indexChapterDocument({
    repository: repo,
    userId: "user-batch",
    documentId: "doc-batch",
    embedBatch: async (texts) => {
      batchSizes.push(texts.length);
      return {
        model: "gemini-embedding-001",
        vectors: texts.map(() => [0.6, 0.8]),
      };
    },
    request: {
      documentTitle: "Big Book",
      pages: Array.from({ length: 70 }, (_, idx) => ({
        pageNumber: idx + 1,
        text: `Page ${idx + 1} content about distributed consensus and replication.`,
      })),
    },
  });

  assert.equal(status.indexed, true);
  assert.equal(status.hasEmbeddings, true);
  assert.equal(status.mode, "hybrid");
  assert.deepEqual(batchSizes, [64, 6]);
});

test("a stored document can be found by what it means, once its embeddings are made", async () => {
  const repository = createTestRepository();
  const ids = { userId: "student", documentId: "book" };
  const pages = ["Demand falls when the price rises.", "The exam is on 14 May."];
  await repository.upsertDocumentChunks(ids.userId, {
    documentId: ids.documentId,
    documentTitle: "Book",
    chunks: pages.map((content, i) => ({ chunkIndex: i, pageNumber: i + 1, content })),
  });
  const stored = await repository.readStoredPages(ids.userId, ids.documentId);
  const embed = (embedBatch: Parameters<typeof embedStoredDocument>[0]["embedBatch"]) =>
    embedStoredDocument({ repository, ...ids, embedBatch });

  // No provider for embeddings, or one that fails: the document stays as it is.
  assert.equal((await embed(async () => null)).mode, "lexical");
  assert.equal((await embed(() => Promise.reject(new Error("429")))).mode, "lexical");

  const { mode } = await embed(async (texts) => ({
    model: "test",
    vectors: texts.map((text) => (text.includes("exam") ? [0, 1] : [1, 0])),
  }));
  assert.equal(mode, "hybrid");
  assert.deepEqual(await repository.readStoredPages(ids.userId, ids.documentId), stored);
  const [found] = await repository.searchHybrid(ids.userId, "परीक्षा कब है", {
    documentId: ids.documentId,
    queryEmbedding: [0, 1],
  });
  assert.equal(found?.pageNumber, 2);
});

test("a document that is deleted while its embeddings are made stays deleted", async () => {
  const repository = createTestRepository();
  const ids = { userId: "student", documentId: "book" };
  await repository.upsertDocumentChunks(ids.userId, {
    documentId: ids.documentId,
    documentTitle: "Book",
    chunks: [{ chunkIndex: 0, content: "Demand falls." }],
  });
  const { indexed } = await embedStoredDocument({
    repository,
    ...ids,
    embedBatch: async (texts) => {
      await repository.deleteDocumentChunks(ids.userId, ids.documentId);
      return { model: "test", vectors: texts.map(() => [1, 0]) };
    },
  });
  assert.equal(indexed, false);
});
