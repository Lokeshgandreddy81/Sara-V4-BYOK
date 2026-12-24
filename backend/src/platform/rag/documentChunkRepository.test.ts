import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { chunkDocumentContent, DocumentChunkRepository } from "./documentChunkRepository.js";
import {
  denseCosineSimilarity,
  formatPgVectorLiteral,
  normalizeEmbeddingVector,
} from "./embeddingClient.js";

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
