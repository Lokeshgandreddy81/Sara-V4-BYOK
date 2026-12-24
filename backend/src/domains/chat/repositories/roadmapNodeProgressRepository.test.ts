import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { adaptSqliteDatabase } from "../../../platform/database/sqliteDatabaseClient.js";
import { RoadmapNodeProgressRepository } from "./roadmapNodeProgressRepository.js";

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
