import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { DocumentChunkRepository } from "../../../platform/rag/documentChunkRepository.js";
import type { DatabaseClient } from "../../../platform/database/databaseClient.js";
import {
  handleDeleteDocumentIndex,
  handleGetDocumentIndexStatus,
  handleIndexChapterDocument,
  handleStoreDocumentText,
} from "./pdf.controller.js";
import { indexChapterDocument } from "../application/chapterIndexing.service.js";

function createMockRes() {
  let statusCode = 200;
  let body: unknown = null;
  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(data: unknown) {
      body = data;
      return this;
    },
    end() {
      return this;
    },
  };
  return { res: res as any, getStatus: () => statusCode, getBody: () => body };
}

test("chapter document index endpoints fail closed with 401 when unauthenticated", async () => {
  const postRes = createMockRes();
  await handleIndexChapterDocument(
    { id: "r1", params: { documentId: "doc-1" }, body: {} } as any,
    postRes.res
  );
  assert.equal(postRes.getStatus(), 401);

  const getRes = createMockRes();
  await handleGetDocumentIndexStatus(
    { id: "r2", params: { documentId: "doc-1" } } as any,
    getRes.res
  );
  assert.equal(getRes.getStatus(), 401);

  const delRes = createMockRes();
  await handleDeleteDocumentIndex({ id: "r3", params: { documentId: "doc-1" } } as any, delRes.res);
  assert.equal(delRes.getStatus(), 401);
});

test("chapter document index endpoints reject unsafe documentId values with 400", async () => {
  for (const badId of ["", "../etc/passwd", "doc with spaces", "a".repeat(201)]) {
    const getRes = createMockRes();
    await handleGetDocumentIndexStatus(
      { id: "r-bad", principal: { uid: "user-1" }, params: { documentId: badId } } as any,
      getRes.res
    );
    assert.equal(getRes.getStatus(), 400, `Expected 400 for documentId=${JSON.stringify(badId)}`);
  }
});

test("DocumentChunkRepository uses Postgres vector column & scoped hybrid SQL on postgres driver", async () => {
  const queries: Array<{ sql: string; params: readonly unknown[] }> = [];
  const fakePg: DatabaseClient = {
    prepare() {
      return {
        async all() {
          return [];
        },
        async get() {
          return undefined;
        },
        async run() {
          return { changes: 0 };
        },
      };
    },
    async all<Row extends object = Record<string, unknown>>(
      sql: string,
      params: readonly unknown[] = []
    ): Promise<Row[]> {
      queries.push({ sql, params });
      if (sql.includes("COUNT(*) AS chunk_count")) {
        return [
          { chunk_count: "4", embedded_count: "4", latest_updated_at: "1730000000000" },
        ] as Row[];
      }
      return [
        {
          id: "chk_1",
          project_id: null,
          document_id: "doc-pg-1",
          document_title: "Distributed Systems",
          chunk_index: 0,
          page_number: 12,
          heading_path: "Chapter 8",
          content: "Temporal graphs decay weights over time.",
          updated_at: 1730000000000,
          lexical_score: 0.42,
          semantic_score: 0.88,
          rrf_score: 0.032,
        },
      ] as Row[];
    },
    async get() {
      return undefined;
    },
    async run() {
      return { changes: 0 };
    },
    transaction<T>(operation: (database: DatabaseClient) => Promise<T>) {
      const fn = (() => operation(fakePg)) as (() => Promise<T>) & {
        immediate: () => Promise<T>;
      };
      fn.immediate = () => operation(fakePg);
      return fn;
    },
  };

  const repo = new DocumentChunkRepository(fakePg, { driver: "postgres" });
  const status = await repo.getDocumentIndexStatus("user-pg", "doc-pg-1");
  assert.deepEqual(status, {
    documentId: "doc-pg-1",
    indexed: true,
    chunkCount: 4,
    hasEmbeddings: true,
    mode: "hybrid",
    updatedAt: 1730000000000,
  });
  assert.ok(queries[0]!.sql.includes("embedding IS NOT NULL"));
  assert.ok(!queries[0]!.sql.includes("embedding_json"));

  const hits = await repo.searchHybrid("user-pg", "temporal decay", {
    documentId: "doc-pg-1",
    startPage: 10,
    endPage: 15,
    queryEmbedding: [0.6, 0.8],
    limit: 8,
  });
  assert.equal(hits.length, 1);
  assert.equal(hits[0]!.pageNumber, 12);
  assert.ok(queries[1]!.sql.includes("dc.user_id = ?"));
  assert.ok(queries[1]!.sql.includes("dc.document_id = ANY(?::text[])"));
  assert.ok(queries[1]!.sql.includes("dc.page_number >= ?"));
  assert.ok(queries[1]!.sql.includes("dc.page_number <= ?"));
  assert.ok(queries[1]!.sql.includes("s.fts @@ words.query"));
  assert.ok(queries[1]!.sql.includes("s.embedding <=> ?::vector"));
});

test("deleteDocumentChunks enforces strict tenant isolation in SQLite", async () => {
  const sqlite = new Database(":memory:");
  const repo = new DocumentChunkRepository(sqlite, { driver: "sqlite" });
  await indexChapterDocument({
    repository: repo,
    userId: "user-owner",
    documentId: "shared-doc-id",
    request: {
      documentTitle: "Private Notes",
      pages: [{ pageNumber: 1, text: "Confidential chapter notes for user-owner." }],
    },
  });

  // Other user cannot delete owner's chunks or see them in status.
  assert.equal(await repo.deleteDocumentChunks("user-intruder", "shared-doc-id"), 0);
  const intruderStatus = await repo.getDocumentIndexStatus("user-intruder", "shared-doc-id");
  assert.equal(intruderStatus.indexed, false);
  assert.equal(intruderStatus.chunkCount, 0);

  // Owner can delete their own chunks cleanly.
  assert.equal(await repo.deleteDocumentChunks("user-owner", "shared-doc-id"), 1);
  const ownerStatus = await repo.getDocumentIndexStatus("user-owner", "shared-doc-id");
  assert.equal(ownerStatus.indexed, false);
});

test("the text of an attached file is stored for its owner, page by page", async () => {
  const documentId = `attached-${crypto.randomUUID()}`;
  const store = async (content: string, uid?: string) => {
    const { res, getStatus } = createMockRes();
    const principal = uid ? { uid } : undefined;
    const body = { title: "Demand.pdf", content };
    await handleStoreDocumentText({ principal, params: { documentId }, body } as any, res);
    return getStatus();
  };
  const repo = new DocumentChunkRepository();
  const content = "--- Page 1 ---\nDemand falls.\n\n--- Page 3 ---\nThe exam is on 14 May.";

  assert.equal(await store(content), 401);
  assert.equal(await store(content, "owner"), 204);
  assert.deepEqual(await repo.readStoredPages("owner", documentId), [
    { pageNumber: 1, text: "Demand falls." },
    { pageNumber: 3, text: "The exam is on 14 May." },
  ]);
  assert.deepEqual(await repo.readStoredPages("somebody-else", documentId), []);

  // The same file again, in another chat: what is stored may have embeddings by now.
  assert.equal(await store("Something else.", "owner"), 204);
  assert.equal((await repo.readStoredPages("owner", documentId)).length, 2);
  // Unless there was no room for all of its pages the first time.
  assert.equal(await store(`${content}\n\n--- Page 4 ---\nThe end.`, "owner"), 204);
  assert.equal((await repo.readStoredPages("owner", documentId)).at(-1)!.text, "The end.");
});

test("a whole textbook is stored, and embedded only up to a fair price", async () => {
  const repo = new DocumentChunkRepository(new Database(":memory:"), { driver: "sqlite" });
  let embedded = 0;
  const index = (pageCount: number) =>
    indexChapterDocument({
      repository: repo,
      userId: "student",
      documentId: "book",
      request: {
        documentTitle: "Book",
        pages: Array.from({ length: pageCount }, (_, i) => ({
          pageNumber: i + 1,
          text: `Section ${i + 1}. ${"Text of the section. ".repeat(60)}`,
        })),
      },
      embedBatch: async (texts) => {
        embedded += texts.length;
        return { model: "test", vectors: texts.map(() => [1, 0]) };
      },
    });

  assert.deepEqual(
    [(await index(300)).mode, embedded, (await index(900)).mode, embedded],
    ["hybrid", 300, "lexical", 300]
  );
  const [last] = await repo.readStoredPages("student", "book", {
    pages: { first: 900, last: 900 },
  });
  assert.match(last!.text, /Section 900\./);
});
