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
// Set by a test that expects one continuation reply from the provider.
let providerReply: string | null = null;
const realFetch = globalThis.fetch;
globalThis.fetch = (async () => {
  providerCalls += 1;
  if (providerReply === null) throw new Error("Unexpected provider call");
  return new Response(
    JSON.stringify({
      content: [{ type: "text", text: providerReply }],
      stop_reason: "end_turn",
      usage: { input_tokens: 5, output_tokens: 5 },
    }),
    { status: 200, headers: { "content-type": "application/json" } }
  );
}) as typeof fetch;

test.after(() => {
  globalThis.fetch = realFetch;
  rmSync(dir, { recursive: true, force: true });
});
test.beforeEach(() => {
  providerCalls = 0;
  providerReply = null;
});

async function send(
  subagentId: string,
  body: Record<string, unknown>,
  headers: Record<string, string> = {}
) {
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
      headers,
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

test("a continuation reply records its model, carries the child's context and an applied receipt", async () => {
  const repo = new SubagentRunRepository();
  await repo.upsertRun("owner", {
    id: "settled-meta",
    conversationId: "conv-1",
    parentRunId: "run-meta",
    role: "Researcher",
    status: "completed",
    summary: "Found three vendors.",
    metadata: {
      modelId: "claude-haiku-5-5",
      providerId: "anthropic",
      contextManifest: { workspaceMode: "snapshot", delegatedInstruction: "Find vendors" },
      effectiveAccess: { tools: ["web_search"], canSearchWeb: true },
    },
  });
  providerReply = "The cheapest is Vendor B.";
  const result = await send(
    "settled-meta",
    { message: "Which is cheapest?", mode: "continue", model: "claude-sonnet-5.5" },
    { "x-provider-key": "sk-ant-fixture-key-0000000000" }
  );
  assert.equal(result.statusCode, 200, JSON.stringify(result.body));
  assert.equal(providerCalls, 1);
  const run = result.body?.["run"] as {
    id: string;
    parentAgentId: string;
    metadata: {
      modelId?: string;
      providerId?: string;
      contextManifest?: { delegatedInstruction?: string };
      effectiveAccess?: { tools: string[] };
      steeringReceipts?: Array<{ message: string; status: string }>;
    };
  };
  assert.match(run.id, /^followup-/);
  assert.equal(run.parentAgentId, "settled-meta");
  assert.equal(run.metadata.providerId, "anthropic");
  assert.ok(run.metadata.modelId);
  assert.notEqual(run.metadata.modelId, "claude-haiku-5-5");
  assert.equal(run.metadata.contextManifest?.delegatedInstruction, "Find vendors");
  assert.deepEqual(run.metadata.effectiveAccess?.tools, ["web_search"]);
  assert.deepEqual(
    run.metadata.steeringReceipts?.map((receipt) => [receipt.message, receipt.status]),
    [["Which is cheapest?", "applied"]]
  );
});
