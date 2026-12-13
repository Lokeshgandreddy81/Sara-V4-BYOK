import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Request, Response } from "express";

const dir = mkdtempSync(join(tmpdir(), "subagent-message-route-"));
process.env["CHAT_DB_PATH"] = join(dir, "chat.sqlite");

const { handleMessageSubagentRun } = await import("./chat.controller.js");
const { registerActiveSwarm } = await import("../application/activeSwarmRegistry.js");
const { SubagentRunRepository } = await import("../repositories/subagentRunRepository.js");
const { getChatDatabase } = await import("../../../platform/database/chatDatabase.js");

getChatDatabase()
  .prepare(
    "INSERT INTO conversations (id, user_id, title, model, created_at, updated_at) VALUES ('conv-1', 'owner', 'T', 'm', 1, 1)"
  )
  .run();

// Every provider generation goes through fetch; a live steer must make none.
let providerCalls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (async () => {
  providerCalls += 1;
  throw new Error("Unexpected provider call");
}) as typeof fetch;

test.after(() => {
  globalThis.fetch = realFetch;
  rmSync(dir, { recursive: true, force: true });
});
test.beforeEach(() => {
  providerCalls = 0;
});

async function send(subagentId: string, body: Record<string, unknown>) {
  const result: { statusCode: number; body?: Record<string, unknown> } = { statusCode: 200 };
  const res = {
    writableEnded: false,
    status(code: number) {
      result.statusCode = code;
      return res;
    },
    json(payload: Record<string, unknown>) {
      result.body = payload;
      return res;
    },
  } as unknown as Response;
  await handleMessageSubagentRun(
    {
      id: "req-1",
      params: { conversationId: "conv-1", subagentId },
      body,
      headers: {},
      principal: { uid: "owner" },
    } as unknown as Request,
    res
  );
  return result;
}

test("a live steer routes by run ID even when it differs from the conversation ID", async (t) => {
  const delivered: string[] = [];
  const unregister = registerActiveSwarm({
    swarmId: "swarm-dyn-1234",
    userId: "owner",
    conversationId: "conv-1",
    cancelAgent: () => "not_found",
    messageAgent: (agentId, message) => {
      if (agentId !== "worker-1") return "not_found";
      delivered.push(message);
      return "steered";
    },
  });
  t.after(unregister);

  const byRun = await send("worker-1", { message: "focus on auth", runId: "swarm-dyn-1234" });
  assert.equal(byRun.statusCode, 200);
  assert.equal(byRun.body?.["status"], "steered");
  const byConversation = await send("worker-1", { message: "and CORS", mode: "steer" });
  assert.equal(byConversation.body?.["status"], "steered");
  assert.deepEqual(delivered, ["focus on auth", "and CORS"]);
  assert.equal(providerCalls, 0);
});

test("a fixed-mode worker that cannot take messages says so without generating", async (t) => {
  const unregister = registerActiveSwarm({
    swarmId: "swarm-fixed-1234",
    userId: "owner",
    conversationId: "conv-1",
    hasAgent: (agentId) => agentId === "fixed-1",
    cancelAgent: () => "not_found",
  });
  t.after(unregister);

  const result = await send("fixed-1", {
    message: "hi",
    runId: "swarm-fixed-1234",
    mode: "continue",
  });
  assert.equal(result.statusCode, 409);
  assert.equal(result.body?.["status"], "not_steerable");
  assert.equal(providerCalls, 0);
});

test("an active row with no reachable worker, or settled work without explicit continuation, is refused", async () => {
  const repo = new SubagentRunRepository();
  await repo.upsertRun("owner", {
    id: "orphan-running",
    conversationId: "conv-1",
    parentRunId: "run-elsewhere",
    role: "Researcher",
    status: "running",
  });
  await repo.upsertRun("owner", {
    id: "settled-1",
    conversationId: "conv-1",
    parentRunId: "run-old",
    role: "Researcher",
    status: "completed",
    summary: "Done.",
  });

  const unreachable = await send("orphan-running", {
    message: "hi",
    runId: "run-elsewhere",
    mode: "continue",
  });
  assert.equal(unreachable.statusCode, 409);
  assert.equal(unreachable.body?.["status"], "worker_unavailable");

  const steerSettled = await send("settled-1", { message: "hi", mode: "steer" });
  assert.equal(steerSettled.statusCode, 409);
  assert.equal(steerSettled.body?.["status"], "continuation_required");
  assert.equal(providerCalls, 0);
  assert.equal((await repo.getRun("owner", "settled-1"))?.status, "completed");

  // An explicit continuation proceeds to the normal reply path (here it stops
  // at the missing provider key, before any provider call).
  const continued = await send("settled-1", { message: "hi", mode: "continue" });
  assert.notEqual(continued.body?.["status"], "continuation_required");
  assert.notEqual(continued.statusCode, 200);
  assert.equal(providerCalls, 0);
});
