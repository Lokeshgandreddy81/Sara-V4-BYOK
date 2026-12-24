import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { adaptSqliteDatabase } from "../../../platform/database/sqliteDatabaseClient.js";
import {
  IMPORT_ROWS_PER_STATEMENT,
  RoadmapNodeProgressRepository,
} from "./roadmapNodeProgressRepository.js";

function makeRepo(): RoadmapNodeProgressRepository {
  return new RoadmapNodeProgressRepository(adaptSqliteDatabase(new Database(":memory:")), "sqlite");
}

test("a stale status write reports stale and changes nothing", async () => {
  const repo = makeRepo();
  await repo.setStatus("u1", "frontend", "git", "completed", { nowMs: 2_000 });

  const stale = await repo.setStatus("u1", "frontend", "git", "todo", { nowMs: 1_000 });
  assert.equal(stale.result, "stale");
  assert.equal(stale.node.status, "completed");
  assert.equal(stale.node.updatedAt, 2_000);

  const fresh = await repo.setStatus("u1", "frontend", "git", "todo", { nowMs: 3_000 });
  assert.equal(fresh.result, "applied");
  assert.equal(fresh.node.status, "todo", "resets are stored as todo rows, not deletes");
  assert.equal((await repo.list("u1", "frontend")).length, 1);
});

test("writes to two nodes of one roadmap both persist", async () => {
  const repo = makeRepo();
  await Promise.all([
    repo.setStatus("u1", "frontend", "git", "completed", { nowMs: 1_000 }),
    repo.setStatus("u1", "frontend", "html", "in_progress", { nowMs: 1_000 }),
  ]);
  const rows = await repo.list("u1", "frontend");
  assert.deepEqual(
    rows.map((row) => [row.nodeId, row.status]),
    [
      ["git", "completed"],
      ["html", "in_progress"],
    ]
  );
});

test("progress is isolated per user", async () => {
  const repo = makeRepo();
  await repo.setStatus("u1", "frontend", "git", "completed", { nowMs: 1_000 });
  assert.deepEqual(await repo.list("u2", "frontend"), []);
  assert.equal(await repo.get("u2", "frontend", "git"), null);
});

test("import never overwrites a server row and collapses duplicates to the newest", async () => {
  const repo = makeRepo();
  await repo.setStatus("u1", "frontend", "git", "todo", { nowMs: 5_000 });

  const outcome = await repo.importStatuses(
    "u1",
    [
      { roadmapId: "frontend", nodeId: "git", status: "completed", clientUpdatedAt: 100 },
      { roadmapId: "frontend", nodeId: "html", status: "in_progress", clientUpdatedAt: 100 },
      { roadmapId: "frontend", nodeId: "html", status: "completed", clientUpdatedAt: 200 },
    ],
    6_000
  );
  assert.deepEqual(outcome, { imported: 1, skipped: 2 });
  assert.equal((await repo.get("u1", "frontend", "git"))?.status, "todo", "server wins");
  assert.equal((await repo.get("u1", "frontend", "html"))?.status, "completed", "newest dup kept");

  const again = await repo.importStatuses("u1", [
    { roadmapId: "frontend", nodeId: "html", status: "todo" },
  ]);
  assert.deepEqual(again, { imported: 0, skipped: 1 }, "a second import is a no-op");
});

test("a diagnosis record never changes status or its write guard", async () => {
  const repo = makeRepo();
  await repo.setStatus("u1", "frontend", "git", "in_progress", { nowMs: 1_000 });

  const diagnosed = await repo.recordDiagnosis(
    "u1",
    "frontend",
    "git",
    { gap: "  rebasing  ", nextStep: "Practise interactive rebase" },
    9_000
  );
  assert.equal(diagnosed.status, "in_progress");
  assert.equal(diagnosed.updatedAt, 1_000);
  assert.equal(diagnosed.diagnosedAt, 9_000);
  assert.equal(diagnosed.diagnosisGap, "rebasing");
  assert.equal(diagnosed.diagnosisNextStep, "Practise interactive rebase");

  const fresh = await repo.recordDiagnosis(
    "u1",
    "frontend",
    "html",
    { gap: "x".repeat(900) },
    9_000
  );
  assert.equal(fresh.status, "todo", "no row yet: a todo row is created");
  assert.equal(fresh.diagnosisGap?.length, 500);

  const later = await repo.setStatus("u1", "frontend", "git", "completed", { nowMs: 2_000 });
  assert.equal(later.result, "applied", "a diagnosis must not block the learner's next write");
  assert.equal(later.node.diagnosedAt, 9_000, "a status write keeps the diagnosis");
});

test("a full 5,000-entry import runs as a few multi-row statements with exact counts", async () => {
  const sqlite = new Database(":memory:");
  let importStatements = 0;
  const prepare = sqlite.prepare.bind(sqlite);
  sqlite.prepare = ((sql: string) => {
    if (/INSERT INTO roadmap_node_progress[\s\S]*DO NOTHING/.test(sql)) importStatements += 1;
    return prepare(sql);
  }) as typeof sqlite.prepare;
  const repo = new RoadmapNodeProgressRepository(adaptSqliteDatabase(sqlite), "sqlite");

  // Two rows already on the server must survive; one entry is duplicated in the batch.
  await repo.setStatus("u1", "frontend", "node-0", "todo", { nowMs: 1 });
  await repo.setStatus("u1", "frontend", "node-1", "skipped", { nowMs: 1 });
  const entries = Array.from({ length: 4_999 }, (_, i) => ({
    roadmapId: "frontend",
    nodeId: `node-${i}`,
    status: "completed" as const,
    clientUpdatedAt: 10,
  }));
  entries.push({
    roadmapId: "frontend",
    nodeId: "node-7",
    status: "completed",
    clientUpdatedAt: 20,
  });

  const outcome = await repo.importStatuses("u1", entries, 5_000);
  assert.deepEqual(outcome, { imported: 4_997, skipped: 3 });
  assert.equal(importStatements, Math.ceil(4_999 / IMPORT_ROWS_PER_STATEMENT));

  const rows = await repo.list("u1", "frontend");
  assert.equal(rows.length, 4_999);
  const byId = new Map(rows.map((row) => [row.nodeId, row.status]));
  assert.equal(byId.get("node-0"), "todo", "existing server rows win");
  assert.equal(byId.get("node-1"), "skipped");
  assert.equal(byId.get("node-4998"), "completed");
});

test("an import that fails part-way leaves nothing behind", async () => {
  const sqlite = new Database(":memory:");
  const repo = new RoadmapNodeProgressRepository(adaptSqliteDatabase(sqlite), "sqlite");
  await repo.list("u1", "frontend"); // creates the table
  const entries = Array.from({ length: IMPORT_ROWS_PER_STATEMENT + 5 }, (_, i) => ({
    roadmapId: "frontend",
    nodeId: `node-${i}`,
    status: "completed" as const,
  }));
  // The last row breaks the status CHECK constraint, failing the second statement.
  entries.push({ roadmapId: "frontend", nodeId: "bad", status: "mastered" as never });

  await assert.rejects(repo.importStatuses("u1", entries));
  assert.deepEqual(await repo.list("u1", "frontend"), [], "the first chunk was rolled back");
});
