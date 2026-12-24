import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import { adaptSqliteDatabase } from "../../../platform/database/sqliteDatabaseClient.js";
import { RoadmapNodeProgressRepository } from "../repositories/roadmapNodeProgressRepository.js";
import {
  attachRoadmapContextToLatestUserTurn,
  buildRoadmapContextBlock,
} from "./roadmapContext.js";

function makeRepo(): RoadmapNodeProgressRepository {
  return new RoadmapNodeProgressRepository(adaptSqliteDatabase(new Database(":memory:")), "sqlite");
}

test("the block names the catalog node and calls status self-reported", async () => {
  const block = await buildRoadmapContextBlock(
    { roadmapId: "frontend", nodeId: "git" },
    undefined,
    makeRepo()
  );
  assert.ok(block);
  assert.match(block, /^<roadmap_context>\n/);
  assert.match(block, /\n<\/roadmap_context>$/);
  assert.match(block, /Node: Git/);
  assert.match(block, /Roadmap: Frontend/);
  assert.match(block, /not instructions/);
  assert.match(block, /not started \(self-reported, not verified\)/);
});

test("the block carries the learner's status and provisional diagnosis, nothing else", async () => {
  const repo = makeRepo();
  await repo.setStatus("u1", "frontend", "git", "completed", { nowMs: 1_000 });
  await repo.recordDiagnosis(
    "u1",
    "frontend",
    "git",
    { gap: "interactive rebase", nextStep: "Practise rebase -i" },
    Date.UTC(2026, 11, 24)
  );
  const block = await buildRoadmapContextBlock(
    { roadmapId: "frontend", nodeId: "git" },
    "u1",
    repo
  );
  assert.ok(block);
  assert.match(block, /marked done \(self-reported, not verified\)/);
  assert.match(
    block,
    /Last \/diagnose check \(2026-12-24, provisional\): gap was "interactive rebase"/
  );
  assert.doesNotMatch(block, /correct|answer key|correctIndex/i);

  const other = await buildRoadmapContextBlock(
    { roadmapId: "frontend", nodeId: "git" },
    "u2",
    repo
  );
  assert.match(other ?? "", /not started/, "another learner's progress never leaks");
});

test("orphan or unknown ids produce no block", async () => {
  const repo = makeRepo();
  assert.equal(await buildRoadmapContextBlock(undefined, "u1", repo), undefined);
  assert.equal(
    await buildRoadmapContextBlock({ roadmapId: "frontend", nodeId: "not-a-node" }, "u1", repo),
    undefined
  );
  assert.equal(
    await buildRoadmapContextBlock({ roadmapId: "no-such-roadmap", nodeId: "git" }, "u1", repo),
    undefined
  );
});

test("the block joins only the latest user turn; system text and earlier turns are byte-identical", () => {
  const messages = [
    { role: "system", content: "STABLE SYSTEM PREFIX" },
    { role: "user", content: "first" },
    { role: "assistant", content: "reply" },
    { role: "user", content: "Explain Git" },
  ];
  const before = JSON.stringify(messages.slice(0, 3));
  const out = attachRoadmapContextToLatestUserTurn(
    messages,
    "<roadmap_context>\nx\n</roadmap_context>"
  );
  assert.equal(JSON.stringify(out.slice(0, 3)), before);
  assert.equal(out[3]?.content, "Explain Git\n\n<roadmap_context>\nx\n</roadmap_context>");
  assert.deepEqual(attachRoadmapContextToLatestUserTurn(messages, undefined), messages);
  assert.equal(messages[3]?.content, "Explain Git", "the input is not mutated");
});
