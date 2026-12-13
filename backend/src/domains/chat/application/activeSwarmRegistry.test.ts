import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { SubagentRunRepository } from "../repositories/subagentRunRepository.js";
import { cancelActiveSwarmAgent, registerActiveSwarm } from "./activeSwarmRegistry.js";

test("active swarm registry enforces owner and removes registrations", () => {
  let cancelled = false;
  const unregister = registerActiveSwarm({
    swarmId: "registry-test",
    userId: "owner-a",
    cancelAgent: (agentId) => {
      if (agentId !== "agent-a") return "not_found";
      cancelled = true;
      return "cancelled";
    },
  });

  assert.equal(cancelActiveSwarmAgent("owner-b", "registry-test", "agent-a"), null);
  assert.equal(cancelled, false);
  assert.equal(cancelActiveSwarmAgent("owner-a", "registry-test", "missing"), "not_found");
  assert.equal(cancelActiveSwarmAgent("owner-a", "registry-test", "agent-a"), "cancelled");
  assert.equal(cancelled, true);

  unregister();
  assert.equal(cancelActiveSwarmAgent("owner-a", "registry-test", "agent-a"), null);
});

test("worker registration consumes only active durable stops for its owner, swarm and conversation", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "worker-stop-"));
  const filename = join(dir, "shared.sqlite");
  const db = openChatDatabase(filename);
  const workerDb = openChatDatabase(filename);
  t.after(() => {
    db.close();
    workerDb.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const requester = new SubagentRunRepository(db);
  const worker = new SubagentRunRepository(workerDb);
  db.exec(
    "INSERT INTO conversations(id,user_id,title,model,created_at,updated_at) VALUES ('conv','owner','test','model',1,1), ('other','owner','test','model',1,1)"
  );
  for (const [id, conversationId, parentRunId] of [
    ["agent", "conv", "swarm"],
    ["different-conv", "other", "swarm"],
    ["different-swarm", "conv", "other"],
  ] as const) {
    await requester.upsertRun("owner", {
      id,
      conversationId,
      parentRunId,
      role: "Worker",
      status: "queued",
    });
    assert.equal(await requester.requestCancel("owner", parentRunId, id), "pending");
  }
  const calls: string[] = [];
  const unregister = registerActiveSwarm({
    swarmId: "swarm",
    userId: "owner",
    persistence: { userId: "owner", conversationId: "conv", repository: worker },
    cancelAgent: (id) => {
      calls.push(id);
      return "pending";
    },
  });
  t.after(unregister);
  const until = Date.now() + 4000;
  while (calls.length === 0 && Date.now() < until)
    await new Promise((resolve) => setTimeout(resolve, 25));
  assert.deepEqual(calls, ["agent"]);
  assert.equal(await requester.requestCancel("owner", "swarm", "agent"), "pending");
  await worker.upsertRun("owner", {
    id: "agent",
    conversationId: "conv",
    role: "Worker",
    status: "cancelled",
  });
  assert.equal(await requester.requestCancel("owner", "swarm", "agent"), "cancelled");
  assert.deepEqual(await worker.pendingCancellations("owner", "swarm", "conv"), []);
});
