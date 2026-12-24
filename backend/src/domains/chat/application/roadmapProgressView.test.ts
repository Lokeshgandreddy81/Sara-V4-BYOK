import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { adaptSqliteDatabase } from "../../../platform/database/sqliteDatabaseClient.js";
import { RoadmapNodeProgressRepository } from "../repositories/roadmapNodeProgressRepository.js";
import {
  loadLiveNodeProgress,
  loadLiveRoadmapProgress,
  mergeRoadmapProgressRows,
} from "./roadmapProgressView.js";

// "git" is live in the frontend roadmap; pretend it was once called "old-git", and that
// "dropped" was retired.
const ALIASES = { frontend: { "old-git": "git", dropped: null } };

function makeRepo(): RoadmapNodeProgressRepository {
  return new RoadmapNodeProgressRepository(adaptSqliteDatabase(new Database(":memory:")), "sqlite");
}

test("a row saved under a renamed id is read under the live id", async () => {
  const repo = makeRepo();
  await repo.setStatus("u1", "frontend", "old-git", "completed", { nowMs: 1_000 });
  await repo.recordDiagnosis("u1", "frontend", "old-git", { gap: "rebase" }, 2_000);

  const node = await loadLiveNodeProgress(repo, "u1", "frontend", "git", ALIASES);
  assert.equal(node?.nodeId, "git");
  assert.equal(node?.status, "completed", "not 'not started'");
  assert.equal(node?.diagnosisGap, "rebase");
});

test("old and new rows merge: newest status, newest diagnosis, independently", () => {
  const merged = mergeRoadmapProgressRows(
    "frontend",
    [
      // Before the rename: diagnosed, then nothing else.
      {
        nodeId: "old-git",
        status: "in_progress",
        updatedAt: 1_000,
        diagnosedAt: 1_500,
        diagnosisGap: "rebase",
      },
      // After the rename: a newer status-only row.
      { nodeId: "git", status: "completed", updatedAt: 3_000 },
    ],
    ALIASES
  );
  assert.deepEqual(merged.get("git"), {
    nodeId: "git",
    status: "completed",
    updatedAt: 3_000,
    diagnosedAt: 1_500,
    diagnosisGap: "rebase",
  });

  const newerDiagnosis = mergeRoadmapProgressRows(
    "frontend",
    [
      {
        nodeId: "git",
        status: "completed",
        updatedAt: 3_000,
        diagnosedAt: 3_500,
        diagnosisGap: "new",
      },
      {
        nodeId: "old-git",
        status: "todo",
        updatedAt: 1_000,
        diagnosedAt: 1_500,
        diagnosisGap: "old",
      },
    ],
    ALIASES
  );
  assert.equal(newerDiagnosis.get("git")?.status, "completed");
  assert.equal(newerDiagnosis.get("git")?.diagnosisGap, "new");
});

test("rows for retired or unknown nodes are left out of the roadmap", async () => {
  const repo = makeRepo();
  await repo.setStatus("u1", "frontend", "dropped", "completed", { nowMs: 1_000 });
  await repo.setStatus("u1", "frontend", "never-a-node", "completed", { nowMs: 1_000 });
  await repo.setStatus("u1", "frontend", "html", "in_progress", { nowMs: 1_000 });

  const nodes = await loadLiveRoadmapProgress(repo, "u1", "frontend", ALIASES);
  assert.deepEqual(
    nodes.map((node) => [node.nodeId, node.status]),
    [["html", "in_progress"]]
  );
  assert.equal((await repo.list("u1", "frontend")).length, 3, "filtered, never deleted");
});
