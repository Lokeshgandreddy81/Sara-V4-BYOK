import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import type { DatabaseClient } from "../database/databaseClient.js";
import { chunkDocumentContent, DocumentChunkRepository } from "./documentChunkRepository.js";
import { chunkPageText } from "./documentText.js";
import {
  denseCosineSimilarity,
  formatPgVectorLiteral,
  normalizeEmbeddingVector,
} from "./embeddingClient.js";
import { contextualizeDocumentChunks } from "./hybridReranker.js";

test("chunkDocumentContent tracks nested Markdown headings and splits large sections", () => {
  const doc = [
    "# System Design",
    "Overview paragraph explaining distributed architecture fundamentals.",
    "## Storage Engine",
    "A".repeat(350),
    "### Write-Ahead Logging",
    "WAL ensures crash recovery and atomic durability across restarts.",
  ].join("\n\n");

  const chunks = chunkDocumentContent(doc, { maxChars: 260, overlapChars: 40 });
  assert.ok(chunks.length >= 3);
  assert.equal(chunks[0]!.headingPath, "System Design");
  assert.ok(
    chunks.some((c) => c.headingPath === "System Design > Storage Engine > Write-Ahead Logging")
  );
  assert.ok(chunks.some((c) => c.content.includes("WAL ensures crash recovery")));
});

test("DocumentChunkRepository fuses dense cosine + BM25 via RRF and enforces tenant isolation", async () => {
  const db = new Database(":memory:");
  const repo = new DocumentChunkRepository(db, { driver: "sqlite" });

  await repo.upsertDocumentChunks("user-a", {
    documentId: "doc-1",
    documentTitle: "Database Internals",
    projectId: "proj-1",
    chunks: [
      {
        chunkIndex: 0,
        headingPath: "Indexes > HNSW",
        pageNumber: 4,
        content:
          "HNSW graphs enable sub-linear approximate nearest neighbor vector search in Postgres.",
        embedding: normalizeEmbeddingVector([0.95, 0.3, 0.0, 0.0]),
        embeddingModel: "text-embedding-3-small",
      },
      {
        chunkIndex: 1,
        headingPath: "Overview",
        pageNumber: 1,
        content: "Conceptual guide to high-dimensional similarity geometry without keywords.",
        embedding: normalizeEmbeddingVector([0.99, 0.1, 0.0, 0.0]),
        embeddingModel: "text-embedding-3-small",
      },
      {
        chunkIndex: 2,
        headingPath: "Cooking",
        pageNumber: 9,
        content: "Boil pasta for eight minutes in salted water.",
        embedding: normalizeEmbeddingVector([0.0, 0.0, 0.0, 1.0]),
        embeddingModel: "text-embedding-3-small",
      },
    ],
  });

  await repo.upsertDocumentChunks("user-b", {
    documentId: "doc-secret",
    documentTitle: "Secret Notes",
    projectId: "proj-1",
    chunks: [
      {
        chunkIndex: 0,
        content: "HNSW vector search in Postgres secret tenant B data.",
        embedding: normalizeEmbeddingVector([1.0, 0.0, 0.0, 0.0]),
      },
    ],
  });

  const hits = await repo.searchHybrid("user-a", "HNSW vector search Postgres", {
    projectId: "proj-1",
    queryEmbedding: normalizeEmbeddingVector([0.98, 0.2, 0.0, 0.0]),
    limit: 5,
  });

  assert.equal(hits.length, 2);
  assert.equal(hits[0]!.chunkIndex, 0);
  assert.equal(hits[0]!.pageNumber, 4);
  assert.equal(hits[0]!.headingPath, "Indexes > HNSW");
  assert.ok(hits[0]!.lexicalScore > 0);
  assert.ok(hits[0]!.semanticScore > 0.9);
  assert.equal(hits[1]!.chunkIndex, 1);
  assert.equal(hits[1]!.lexicalScore, 0);
  assert.ok(hits[1]!.semanticScore > 0.95);
  assert.ok(hits.every((hit) => hit.documentId !== "doc-secret"));

  const replaced = await repo.upsertDocumentChunks("user-a", {
    documentId: "doc-1",
    documentTitle: "Database Internals v2",
    projectId: "proj-1",
    chunks: [
      { chunkIndex: 0, content: "Updated content about pgvector IVFFlat and HNSW indexing." },
    ],
  });
  assert.equal(replaced.indexedCount, 1);
  assert.equal(await repo.deleteDocumentChunks("user-a", "doc-1"), 1);
});

test("embeddingClient vector normalization, cosine similarity, and pgvector literal formatting", () => {
  const v = normalizeEmbeddingVector([3, 4]);
  assert.ok(Math.abs(v[0]! - 0.6) < 1e-6);
  assert.ok(Math.abs(v[1]! - 0.8) < 1e-6);
  assert.ok(Math.abs(denseCosineSimilarity(v, v) - 1) < 1e-6);
  assert.equal(formatPgVectorLiteral([0.6, -0.8]), "[0.6,-0.8]");
  assert.throws(() => formatPgVectorLiteral([]), /empty embedding vector/i);
  assert.throws(() => formatPgVectorLiteral([Number.NaN]), /non-finite/i);
});

/** Stores pages the way a PDF is indexed: in overlapping pieces that name their document. */
function piecesOf(title: string, pages: readonly string[]) {
  return contextualizeDocumentChunks(
    title,
    pages
      .flatMap((text, page) =>
        chunkPageText(text).map((content) => ({ pageNumber: page + 1, content }))
      )
      .map((piece, chunkIndex) => ({ ...piece, chunkIndex }))
  );
}

test("a stored document gives back the exact text of its pages, to its owner only", async () => {
  const repo = new DocumentChunkRepository(new Database(":memory:"), { driver: "sqlite" });
  const pages = [
    "Notes [draft]\n\nA short first page.",
    Array.from({ length: 90 }, (_, i) => `Sentence ${i} is about topic ${i}.`).join(" "),
    `def area(r):\n    return 3.14 * r ** 2\n\n${"x".repeat(5_000)}\n\nThe end.`,
  ];
  const input = { documentId: "a", documentTitle: "Notes [v2].pdf", chunks: piecesOf("N", pages) };
  await repo.upsertDocumentChunks("owner", input);

  const read = await repo.readStoredPages("owner", "a");
  assert.deepEqual(
    read.map((page) => page.text),
    pages
  );
  assert.deepEqual(await repo.readStoredPages("owner", "a", { pages: { first: 2, last: 2 } }), [
    { pageNumber: 2, text: pages[1] },
  ]);
  assert.deepEqual(await repo.readStoredPages("owner", "a", { maxChunks: 1 }), [
    { pageNumber: 1, text: pages[0] },
  ]);
  const [stored, ...others] = await repo.listStoredDocuments("owner", ["unknown", "a"]);
  assert.deepEqual([stored?.title, stored?.pages, others], ["Notes [v2].pdf", [1, 2, 3], []]);

  assert.deepEqual(await repo.readStoredPages("stranger", "a"), []);
  assert.deepEqual(await repo.listStoredDocuments("stranger", ["a"]), []);
});

test("storing a document again can leave the better copy alone", async () => {
  const repo = new DocumentChunkRepository(new Database(":memory:"), { driver: "sqlite" });
  const document = (content: string) => ({
    documentId: "a",
    documentTitle: "A",
    chunks: [{ chunkIndex: 0, content }],
  });
  const text = async () => (await repo.readStoredPages("owner", "a"))[0]?.text;
  await repo.upsertDocumentChunks("owner", document("With embeddings"), { keepExisting: true });
  await repo.upsertDocumentChunks("owner", document("Text only"), { keepExisting: true });
  assert.equal(await text(), "With embeddings");
  await repo.upsertDocumentChunks("owner", document("Corrected"));
  assert.equal(await text(), "Corrected");
});

test("a question finds its page in any script, and by a single digit", async () => {
  const repo = new DocumentChunkRepository(new Database(":memory:"), { driver: "sqlite" });
  const pages = [
    "Chapter 2 is about supply.",
    "Chapter 3 is about demand.",
    "कीमत बढ़ने पर मांग घटती है।",
  ];
  await repo.upsertDocumentChunks("owner", {
    documentId: "a",
    documentTitle: "Economics",
    chunks: piecesOf("Economics", pages),
  });
  const best = async (question: string) =>
    (await repo.searchHybrid("owner", question, { documentId: "a" }))[0]?.pageNumber;
  assert.equal(await best("Could you summarise chapter 3 for me, please?"), 2);
  assert.equal(await best("मांग क्यों घटती है?"), 3);
});

test("Postgres is asked for pages with any word of the question, not with all of them", async () => {
  const queries: unknown[][] = [];
  const postgres = {
    all: async (_sql: string, values: unknown[]) => {
      queries.push(values);
      return [];
    },
  } as unknown as DatabaseClient;
  const repo = new DocumentChunkRepository(postgres, { driver: "postgres" });
  const question = "Can you tell me when the exam is?";
  await repo.searchHybrid("owner", question, { documentId: "a" });
  await repo.searchHybrid("owner", question, { projectId: "p" });
  assert.deepEqual(queries[0]![2], ["can", "you", "tell", "me", "when", "exam"]);
  assert.equal(queries[1]![1], "can or you or tell or me or when or exam");
});
