import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { SubagentRunRepository } from "../repositories/subagentRunRepository.js";
import {
  cancelActiveSwarmAgent,
  messageActiveSwarmAgent,
  registerActiveSwarm,
} from "./activeSwarmRegistry.js";
import { SUBAGENT_LEASE_MS, SUBAGENT_LEASE_RENEW_MS } from "./subagentWorkerLease.js";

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

test("overlapping runs in one conversation stay separate by run ID", () => {
  const calls: string[] = [];
  const register = (swarmId: string) =>
    registerActiveSwarm({
      swarmId,
      userId: "owner",
      conversationId: "conv-shared",
      cancelAgent: (agentId) => {
        if (agentId !== `${swarmId}-agent`) return "not_found";
        calls.push(`cancel:${agentId}`);
        return "cancelled";
      },
      messageAgent: (agentId) => {
        if (agentId !== `${swarmId}-agent`) return "not_found";
        calls.push(`message:${agentId}`);
        return "steered";
      },
    });
  const unregisterA = register("run-a");
  const unregisterB = register("run-b");

  // A run ID only reaches that run's children.
  assert.equal(cancelActiveSwarmAgent("owner", "run-a", "run-b-agent"), "not_found");
  assert.equal(cancelActiveSwarmAgent("owner", "run-b", "run-b-agent"), "cancelled");
  // Without a run ID, any active run in the conversation can take the message.
  const conv = { conversationId: "conv-shared" };
  assert.equal(messageActiveSwarmAgent("owner", conv, "run-a-agent", "hi"), "steered");
  assert.equal(messageActiveSwarmAgent("other", conv, "run-a-agent", "hi"), null);
  // A run ID addresses only that run, and only inside its own conversation.
  assert.equal(
    messageActiveSwarmAgent("owner", { ...conv, runId: "run-b" }, "run-a-agent", "hi"),
    "not_found"
  );
  assert.equal(
    messageActiveSwarmAgent(
      "owner",
      { conversationId: "conv-other", runId: "run-a" },
      "run-a-agent",
      "hi"
    ),
    null
  );
  assert.deepEqual(calls, ["cancel:run-b-agent", "message:run-a-agent"]);

  unregisterA();
  assert.equal(messageActiveSwarmAgent("owner", conv, "run-a-agent", "hi"), "not_found");
  unregisterB();
  assert.equal(messageActiveSwarmAgent("owner", conv, "run-b-agent", "hi"), null);
});

test("a live run that owns a child but takes no messages reports not_steerable", () => {
  const unregister = registerActiveSwarm({
    swarmId: "fixed-run",
    userId: "owner",
    conversationId: "conv-fixed",
    hasAgent: (agentId) => agentId === "fixed-agent",
    cancelAgent: () => "not_found",
  });
  try {
    const target = { conversationId: "conv-fixed", runId: "fixed-run" };
    assert.equal(messageActiveSwarmAgent("owner", target, "fixed-agent", "hi"), "not_steerable");
    assert.equal(messageActiveSwarmAgent("owner", target, "someone-else", "hi"), "not_found");
  } finally {
    unregister();
  }
});

test("an active registration renews its worker lease while it runs", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000 });
  const renewals: Array<{ parentRunId: string; conversationId: string; expiresAt: number }> = [];
  const repository = {
    pendingCancellations: async () => [],
    renewLeases: async (
      _userId: string,
      parentRunId: string,
      conversationId: string,
      _workerId: string,
      expiresAt: number
    ) => {
      renewals.push({ parentRunId, conversationId, expiresAt });
      return 1;
    },
  } as unknown as SubagentRunRepository;
  const unregister = registerActiveSwarm({
    swarmId: "run-lease",
    userId: "owner",
    persistence: { userId: "owner", conversationId: "conv", repository },
    cancelAgent: () => "not_found",
  });
  const advance = async (ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 750) {
      t.mock.timers.tick(750);
      for (let i = 0; i < 5; i += 1) await Promise.resolve();
    }
  };

  await advance(SUBAGENT_LEASE_RENEW_MS - 750);
  assert.equal(renewals.length, 0);
  await advance(1_500);
  assert.equal(renewals.length, 1);
  assert.equal(renewals[0]?.parentRunId, "run-lease");
  assert.equal(renewals[0]?.conversationId, "conv");
  assert.ok(renewals[0]!.expiresAt >= 1_000 + SUBAGENT_LEASE_RENEW_MS + SUBAGENT_LEASE_MS - 750);

  unregister();
  await advance(SUBAGENT_LEASE_RENEW_MS * 2);
  assert.equal(renewals.length, 1);
});
