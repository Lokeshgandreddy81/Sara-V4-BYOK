import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { adaptSqliteDatabase } from "../../../platform/database/sqliteDatabaseClient.js";
import {
  ChapterChatThreadRepository,
  isValidChapterThreadDocumentId,
} from "./chapterChatThreadRepository.js";

test("ChapterChatThreadRepository round-trips per (userId, documentId) and isolates users", async () => {
  const sqlite = new Database(":memory:");
  const repo = new ChapterChatThreadRepository(adaptSqliteDatabase(sqlite), "sqlite");

  assert.equal(isValidChapterThreadDocumentId("doc-123_abc.pdf"), true);
  assert.equal(isValidChapterThreadDocumentId("../bad"), false);

  const saved = await repo.upsert(
    "user-a",
    "doc-1",
    {
      "segment:ch_1": {
        activeThreadId: "t1",
        threads: [{ id: "t1", title: "Raft Q&A", messages: [], updatedAt: 100 }],
      },
    },
    1_000
  );
  assert.deepEqual(saved, { documentId: "doc-1", updatedAt: 1_000 });

  const loadedA = await repo.get("user-a", "doc-1");
  assert.ok(loadedA);
  assert.equal(loadedA.updatedAt, 1_000);
  assert.ok("segment:ch_1" in loadedA.threads);

  // Strict owner isolation
  const loadedB = await repo.get("user-b", "doc-1");
  assert.equal(loadedB, null);

  // Updates overwrite cleanly
  await repo.upsert(
    "user-a",
    "doc-1",
    { "all-chapters": { activeThreadId: "t2", threads: [] } },
    2_000
  );
  const reloaded = await repo.get("user-a", "doc-1");
  assert.equal(reloaded?.updatedAt, 2_000);
  assert.ok(reloaded && "all-chapters" in reloaded.threads);
});
