import assert from "node:assert/strict";
import fs from "node:fs";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import test, { after, type TestContext } from "node:test";
import type { ChatPermissionRequest, ChatProgressEvent } from "@charan-interiors/contracts";
import type { Request, Response } from "express";
import { resetDatabaseClientForTests } from "../../../platform/database/databaseClient.js";

const originalChatDbPath = process.env["CHAT_DB_PATH"];
const originalSupabaseUrl = process.env["SUPABASE_URL"];
const originalSupabasePublishableKey = process.env["SUPABASE_PUBLISHABLE_KEY"];
const originalSupabaseSecretKey = process.env["SUPABASE_SECRET_KEY"];

const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "openedup-chat-permission-"));
process.env["CHAT_DB_PATH"] = path.join(testDirectory, "permission.sqlite");
process.env["SUPABASE_URL"] = "https://openedup-chat-permission-test.supabase.co";
process.env["SUPABASE_PUBLISHABLE_KEY"] = "test-supabase-publishable-key";
process.env["SUPABASE_SECRET_KEY"] = "test-supabase-secret-key";

resetDatabaseClientForTests();

const [
  { createApp },
  { closeChatDatabase, getChatDatabase },
  {
    handleCancelSwarmAgent,
    handleListSubagentRuns,
    handleResolvePermission,
    normalizeLegacySubagentStatus,
  },
  { registerActiveChatRun },
  { registerActiveSwarm },
  { createSubagentUiProjector },
  { createRunPermissionCoordinator },
  { SubagentRunRepository },
] = await Promise.all([
  import("../../../app.js"),
  import("../../../platform/database/chatDatabase.js"),
  import("./chat.controller.js"),
  import("../application/activeRunSteering.js"),
  import("../application/activeSwarmRegistry.js"),
  import("../application/subagentUiProjection.js"),
  import("../application/toolPermissionGate.js"),
  import("../repositories/subagentRunRepository.js"),
]);

test("legacy subagent records preserve known statuses and report missing or invalid status as unknown", () => {
  assert.equal(normalizeLegacySubagentStatus("failed"), "failed");
  assert.equal(normalizeLegacySubagentStatus(undefined), "unknown");
  assert.equal(normalizeLegacySubagentStatus("not-a-status"), "unknown");
});

const supabaseUserUrl = `${process.env["SUPABASE_URL"]}/auth/v1/user`;
const nativeFetch = globalThis.fetch.bind(globalThis);

after(() => {
  closeChatDatabase();
  resetDatabaseClientForTests();
  fs.rmSync(testDirectory, { recursive: true, force: true });
  if (originalChatDbPath === undefined) delete process.env["CHAT_DB_PATH"];
  else process.env["CHAT_DB_PATH"] = originalChatDbPath;
  if (originalSupabaseUrl === undefined) delete process.env["SUPABASE_URL"];
  else process.env["SUPABASE_URL"] = originalSupabaseUrl;
  if (originalSupabasePublishableKey === undefined) delete process.env["SUPABASE_PUBLISHABLE_KEY"];
  else process.env["SUPABASE_PUBLISHABLE_KEY"] = originalSupabasePublishableKey;
  if (originalSupabaseSecretKey === undefined) delete process.env["SUPABASE_SECRET_KEY"];
  else process.env["SUPABASE_SECRET_KEY"] = originalSupabaseSecretKey;
});

function createMockRequest(options: {
  params?: Record<string, string>;
  query?: Record<string, string>;
  body?: unknown;
  headers?: Record<string, string>;
  userId?: string;
}): Request {
  const normalizedHeaders = Object.fromEntries(
    Object.entries(options.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])
  );
  return {
    params: options.params ?? {},
    query: options.query ?? {},
    body: options.body,
    headers: normalizedHeaders,
    get(name: string) {
      return normalizedHeaders[name.toLowerCase()];
    },
    ...(options.userId ? { principal: { uid: options.userId } } : {}),
  } as unknown as Request;
}

function createMockResponse() {
  const result: { statusCode: number; body?: unknown } = { statusCode: 200 };
  const res = {
    status(code: number) {
      result.statusCode = code;
      return res;
    },
    json(body: unknown) {
      result.body = body;
      return res;
    },
  } as unknown as Response;
  return { res, result };
}

function mockSupabaseUserLookup(t: TestContext): void {
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === supabaseUserUrl) {
      const authorization = new Headers(init?.headers).get("Authorization") ?? "";
      const uid = authorization.match(/^Bearer test-access-token:(.+)$/)?.[1];
      if (!uid) {
        return new Response(JSON.stringify({ message: "Invalid token" }), { status: 401 });
      }
      return new Response(
        JSON.stringify({
          id: uid,
          email: `${uid}@example.test`,
          email_confirmed_at: "2026-01-01T00:00:00Z",
          app_metadata: {},
        }),
        { headers: { "Content-Type": "application/json" } }
      );
    }
    return nativeFetch(input, init);
  });
}

test("handleResolvePermission validates input, enforces owner and steer-token isolation, and resolves suspended calls", async () => {
  const badRunId = createMockResponse();
  await handleResolvePermission(
    createMockRequest({
      params: { runId: "../bad", permissionId: "perm-1" },
      body: { approved: true },
      userId: "owner-a",
    }),
    badRunId.res
  );
  assert.equal(badRunId.result.statusCode, 400);

  const badPermId = createMockResponse();
  await handleResolvePermission(
    createMockRequest({
      params: { runId: "run-perm-ctrl-1", permissionId: "-invalid" },
      body: { approved: true },
      userId: "owner-a",
    }),
    badPermId.res
  );
  assert.equal(badPermId.result.statusCode, 400);

  const badApproved = createMockResponse();
  await handleResolvePermission(
    createMockRequest({
      params: { runId: "run-perm-ctrl-1", permissionId: "perm-1" },
      body: { approved: "yes" },
      userId: "owner-a",
    }),
    badApproved.res
  );
  assert.equal(badApproved.result.statusCode, 400);

  const badRememberScope = createMockResponse();
  await handleResolvePermission(
    createMockRequest({
      params: { runId: "run-perm-ctrl-1", permissionId: "perm-1" },
      body: { approved: true, rememberScope: "forever" },
      userId: "owner-a",
    }),
    badRememberScope.res
  );
  assert.equal(badRememberScope.result.statusCode, 400);

  const missingRun = createMockResponse();
  await handleResolvePermission(
    createMockRequest({
      params: { runId: "run-does-not-exist", permissionId: "perm-1" },
      body: { approved: true },
      userId: "owner-a",
    }),
    missingRun.res
  );
  assert.equal(missingRun.result.statusCode, 404);
  assert.deepEqual(missingRun.result.body, { ok: false, status: "not_found" });

  const emitted: ChatPermissionRequest[] = [];
  const activeRun = registerActiveChatRun({
    runId: "run-perm-ctrl-1",
    ownerId: "owner-a",
    steerToken: "secret-run-token",
  });
  const coordinator = createRunPermissionCoordinator({
    runId: "run-perm-ctrl-1",
    ownerId: "owner-a",
    onAskPermission: (req) => emitted.push(req),
  });

  try {
    const suspendedAllow = coordinator.evaluateToolCall("Write", {
      path: "notes/m5c.md",
      content: "hello",
    });
    assert.equal(emitted.length, 1);
    const perm1 = emitted[0]!;

    // Wrong owner returns 403
    const wrongOwner = createMockResponse();
    await handleResolvePermission(
      createMockRequest({
        params: { runId: "run-perm-ctrl-1", permissionId: perm1.id },
        body: { approved: true },
        headers: { "x-chat-run-token": "secret-run-token" },
        userId: "owner-b",
      }),
      wrongOwner.res
    );
    assert.equal(wrongOwner.result.statusCode, 403);
    assert.deepEqual(wrongOwner.result.body, { ok: false, status: "unauthorized" });

    // Missing or wrong steer token returns 403
    const wrongToken = createMockResponse();
    await handleResolvePermission(
      createMockRequest({
        params: { runId: "run-perm-ctrl-1", permissionId: perm1.id },
        body: { approved: true },
        headers: { "x-chat-run-token": "wrong-token" },
        userId: "owner-a",
      }),
      wrongToken.res
    );
    assert.equal(wrongToken.result.statusCode, 403);
    assert.deepEqual(wrongToken.result.body, { ok: false, status: "unauthorized" });

    // Unknown permissionId on valid run returns 404
    const missingPerm = createMockResponse();
    await handleResolvePermission(
      createMockRequest({
        params: { runId: "run-perm-ctrl-1", permissionId: "perm-missing" },
        body: { approved: true },
        headers: { "x-chat-run-token": "secret-run-token" },
        userId: "owner-a",
      }),
      missingPerm.res
    );
    assert.equal(missingPerm.result.statusCode, 404);
    assert.deepEqual(missingPerm.result.body, { ok: false, status: "not_found" });

    // Valid owner + token approves with session scope
    const approvedRes = createMockResponse();
    await handleResolvePermission(
      createMockRequest({
        params: { runId: "run-perm-ctrl-1", permissionId: perm1.id },
        body: { approved: true, rememberScope: "session" },
        headers: { "x-chat-run-token": "secret-run-token" },
        userId: "owner-a",
      }),
      approvedRes.res
    );
    assert.equal(approvedRes.result.statusCode, 200);
    assert.deepEqual(approvedRes.result.body, {
      ok: true,
      status: "resolved",
      approved: true,
    });
    assert.deepEqual(await suspendedAllow, { decision: "allow" });

    // Session approval avoids re-prompting for the exact same file
    assert.deepEqual(
      await coordinator.evaluateToolCall("Write", {
        path: "notes/m5c.md",
        content: "updated",
      }),
      { decision: "allow" }
    );
    assert.equal(emitted.length, 1);

    // Deny resolution works cleanly
    const suspendedDeny = coordinator.evaluateToolCall("Bash", { command: "echo hi" });
    assert.equal(emitted.length, 2);
    const perm2 = emitted[1]!;

    const deniedRes = createMockResponse();
    await handleResolvePermission(
      createMockRequest({
        params: { runId: "run-perm-ctrl-1", permissionId: perm2.id },
        body: { approved: false },
        headers: { "x-chat-run-token": "secret-run-token" },
        userId: "owner-a",
      }),
      deniedRes.res
    );
    assert.equal(deniedRes.result.statusCode, 200);
    assert.deepEqual(deniedRes.result.body, {
      ok: true,
      status: "resolved",
      approved: false,
    });
    const denyDecision = await suspendedDeny;
    assert.equal(denyDecision.decision, "deny");
  } finally {
    coordinator.dispose();
    activeRun.unregister();
  }
});

function seedConversation(id: string, userId: string) {
  getChatDatabase()
    .prepare(
      "INSERT INTO conversations (id, user_id, title, model, created_at, updated_at) VALUES (?, ?, 'Title', 'model', 1, 1)"
    )
    .run(id, userId);
}

test("handleCancelSwarmAgent falls back to durable DB cancel and preserves cross-user isolation", async () => {
  const repo = new SubagentRunRepository();
  seedConversation("conv-cancel-fallback", "owner-a");
  await repo.upsertRun("owner-a", {
    id: "durable-agent-cancel-1",
    conversationId: "conv-cancel-fallback",
    parentRunId: "swarm-finished",
    role: "Researcher",
    status: "running",
    startedAt: 1000,
    updatedAt: 1000,
  });

  const unauthenticated = createMockResponse();
  await handleCancelSwarmAgent(
    createMockRequest({
      params: { swarmId: "swarm-finished", agentId: "durable-agent-cancel-1" },
    }),
    unauthenticated.res
  );
  assert.equal(unauthenticated.result.statusCode, 401);

  // Cross-user cancellation returns 404 and does not set cancel flag
  const otherUser = createMockResponse();
  await handleCancelSwarmAgent(
    createMockRequest({
      params: { swarmId: "swarm-finished", agentId: "durable-agent-cancel-1" },
      userId: "owner-b",
    }),
    otherUser.res
  );
  assert.equal(otherUser.result.statusCode, 404);
  assert.equal(await repo.isCancelRequested("owner-a", "durable-agent-cancel-1"), false);

  // Unknown agent returns 404
  const unknownAgent = createMockResponse();
  await handleCancelSwarmAgent(
    createMockRequest({
      params: { swarmId: "swarm-finished", agentId: "missing-agent" },
      userId: "owner-a",
    }),
    unknownAgent.res
  );
  assert.equal(unknownAgent.result.statusCode, 404);

  const stop = async (swarmId: string) => {
    const reply = createMockResponse();
    await handleCancelSwarmAgent(
      createMockRequest({
        params: { swarmId, agentId: "durable-agent-cancel-1" },
        userId: "owner-a",
      }),
      reply.res
    );
    return reply.result;
  };
  assert.equal((await stop("wrong-swarm")).statusCode, 404);
  assert.equal(await repo.isCancelRequested("owner-a", "durable-agent-cancel-1"), false);

  // A durable request is pending until a worker confirms the stop.
  const ownerCancel = createMockResponse();
  await handleCancelSwarmAgent(
    createMockRequest({
      params: { swarmId: "swarm-finished", agentId: "durable-agent-cancel-1" },
      userId: "owner-a",
    }),
    ownerCancel.res
  );
  assert.equal(ownerCancel.result.statusCode, 202);
  assert.deepEqual(ownerCancel.result.body, { status: "pending" });
  assert.equal((await stop("swarm-finished")).statusCode, 202);
  assert.equal(await repo.isCancelRequested("owner-a", "durable-agent-cancel-1"), true);

  // Completion won before worker dispatch. A repeat must not change the outcome.
  const completed = await repo.upsertRun("owner-a", {
    id: "durable-agent-cancel-1",
    conversationId: "conv-cancel-fallback",
    role: "Researcher",
    status: "completed",
    summary: "Already finished",
  });
  assert.equal(completed.cancelRequested, false);
  assert.deepEqual((await stop("swarm-finished")).body, { status: "already_settled" });
  assert.deepEqual(await repo.getRun("owner-a", completed.id), completed);

  // In-memory already_settled stays authoritative without invoking DB fallback
  const unregister = registerActiveSwarm({
    swarmId: "swarm-settled-1",
    userId: "owner-a",
    cancelAgent: () => "not_running",
  });
  try {
    const settled = createMockResponse();
    await handleCancelSwarmAgent(
      createMockRequest({
        params: { swarmId: "swarm-settled-1", agentId: "agent-settled" },
        userId: "owner-a",
      }),
      settled.res
    );
    assert.equal(settled.result.statusCode, 200);
    assert.deepEqual(settled.result.body, { status: "already_settled" });
  } finally {
    unregister();
  }
});

test("handleListSubagentRuns enforces auth and owner-scoped conversation listing", async () => {
  const repo = new SubagentRunRepository();
  seedConversation("conv-list-shared", "owner-a");
  await repo.upsertRun("owner-a", {
    id: "list-run-a1",
    conversationId: "conv-list-shared",
    role: "Explorer",
    status: "completed",
    startedAt: 1000,
    updatedAt: 1000,
    finishedAt: 1500,
  });
  await repo.upsertRun("owner-a", {
    id: "list-run-a2",
    conversationId: "conv-list-shared",
    role: "Reviewer",
    status: "running",
    startedAt: 2000,
    updatedAt: 2000,
  });
  seedConversation("conv-list-b", "owner-b");
  await repo.upsertRun("owner-b", {
    id: "list-run-b1",
    conversationId: "conv-list-b",
    role: "Secret Agent",
    status: "running",
    startedAt: 3000,
    updatedAt: 3000,
  });

  const unauthenticated = createMockResponse();
  await handleListSubagentRuns(
    createMockRequest({ params: { conversationId: "conv-list-shared" } }),
    unauthenticated.res
  );
  assert.equal(unauthenticated.result.statusCode, 401);

  const ownerA = createMockResponse();
  await handleListSubagentRuns(
    createMockRequest({
      params: { conversationId: "conv-list-shared" },
      userId: "owner-a",
    }),
    ownerA.res
  );
  assert.equal(ownerA.result.statusCode, 200);
  const bodyA = ownerA.result.body as { runs: Array<{ id: string }> };
  assert.deepEqual(
    bodyA.runs.map((r) => r.id),
    ["list-run-a2", "list-run-a1"]
  );

  const ownerB = createMockResponse();
  await handleListSubagentRuns(
    createMockRequest({
      params: { conversationId: "conv-list-b" },
      userId: "owner-b",
    }),
    ownerB.res
  );
  assert.equal(ownerB.result.statusCode, 200);
  const bodyB = ownerB.result.body as { runs: Array<{ id: string }> };
  assert.deepEqual(
    bodyB.runs.map((r) => r.id),
    ["list-run-b1"]
  );

  const ownerC = createMockResponse();
  await handleListSubagentRuns(
    createMockRequest({
      params: { conversationId: "conv-list-shared" },
      userId: "owner-c",
    }),
    ownerC.res
  );
  assert.equal(ownerC.result.statusCode, 200);
  assert.deepEqual(ownerC.result.body, { runs: [] });
});

test("HTTP routes wire permission resolution and authenticated subagent listing", async (t) => {
  const app = createApp();
  const server: Server = createServer(app);
  mockSupabaseUserLookup(t);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });

  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}/api`;

  const repo = new SubagentRunRepository();
  seedConversation("conv-http-subagents", "http-owner-a");
  await repo.upsertRun("http-owner-a", {
    id: "http-run-1",
    conversationId: "conv-http-subagents",
    role: "Analyst",
    status: "completed",
    startedAt: 1000,
    updatedAt: 2000,
    finishedAt: 2000,
  });

  const unauthList = await nativeFetch(
    `${baseUrl}/chat/conversations/conv-http-subagents/subagents`
  );
  assert.equal(unauthList.status, 401);

  const authList = await nativeFetch(
    `${baseUrl}/chat/conversations/conv-http-subagents/subagents`,
    {
      headers: { Authorization: "Bearer test-access-token:http-owner-a" },
    }
  );
  assert.equal(authList.status, 200);
  const authListBody = (await authList.json()) as { runs: Array<{ id: string }> };
  assert.deepEqual(
    authListBody.runs.map((r) => r.id),
    ["http-run-1"]
  );

  const emitted: ChatPermissionRequest[] = [];
  const coordinator = createRunPermissionCoordinator({
    runId: "run-http-perm-1",
    ownerId: "http-owner-a",
    onAskPermission: (req) => emitted.push(req),
  });
  try {
    const decisionPromise = coordinator.evaluateToolCall("Write", {
      path: "out.txt",
      content: "ok",
    });
    const permId = emitted[0]!.id;

    const forbidden = await nativeFetch(
      `${baseUrl}/chat/runs/run-http-perm-1/permissions/${permId}`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer test-access-token:http-owner-b",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ approved: true }),
      }
    );
    assert.equal(forbidden.status, 403);

    const allowed = await nativeFetch(
      `${baseUrl}/chat/runs/run-http-perm-1/permissions/${permId}`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer test-access-token:http-owner-a",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ approved: true }),
      }
    );
    assert.equal(allowed.status, 200);
    assert.deepEqual(await allowed.json(), {
      ok: true,
      status: "resolved",
      approved: true,
    });
    assert.deepEqual(await decisionPromise, { decision: "allow" });
  } finally {
    coordinator.dispose();
  }
});

test("createSubagentUiProjector best-effort persists runs, tool events, and messages without breaking SSE", async () => {
  const repo = new SubagentRunRepository();
  const events: ChatProgressEvent[] = [];
  seedConversation("conv-proj-1", "proj-owner");
  const projector = createSubagentUiProjector({
    swarmId: "swarm-proj-1",
    defaultGoal: "Persist projector telemetry",
    onProgress: (event) => events.push(event),
    persistence: {
      repository: repo,
      userId: "proj-owner",
      conversationId: "conv-proj-1",
    },
  });

  projector.upsertAgent({
    id: "proj-agent-1",
    name: "Security Auditor",
    role: "research",
    objective: "Inspect permission routes",
    status: "running",
    startedAt: 1000,
  });

  projector.recordToolEvent({
    id: "tool-evt-1",
    agentId: "proj-agent-1",
    toolName: "Read",
    status: "completed",
    summary: "Read chat.routes.ts",
    durationMs: 12,
  });

  projector.appendMessage({
    from: "Security Auditor",
    to: "Sara",
    content: "Permission route verified.",
    kind: "update",
    status: "completed",
  });

  projector.finalize("completed");

  // Wait for queued async persistence chain to flush
  for (let i = 0; i < 30; i += 1) {
    const run = await repo.getRun("proj-owner", "proj-agent-1");
    if (run?.status === "cancelled" && run.toolEvents.length === 1 && run.messages.length === 1) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  const persisted = await repo.getRun("proj-owner", "proj-agent-1");
  assert.ok(persisted);
  assert.equal(persisted.status, "cancelled");
  assert.equal(persisted.role, "Security Auditor");
  assert.equal(persisted.typeName, "research");
  assert.equal(persisted.toolEvents.length, 1);
  assert.equal(persisted.toolEvents[0]?.id, "tool-evt-1");
  assert.equal(persisted.messages.length, 1);
  assert.equal(persisted.messages[0]?.role, "assistant");
  assert.equal(persisted.messages[0]?.content, "Permission route verified.");
  assert.ok(events.some((event) => event.type === "swarm_tool_update"));

  // Failing persistence never breaks live SSE emission
  const failingRepo = {
    upsertRun: async () => {
      throw new Error("DB down");
    },
    appendToolEvent: async () => {
      throw new Error("DB down");
    },
    appendTranscriptMessage: async () => {
      throw new Error("DB down");
    },
  } as unknown as InstanceType<typeof SubagentRunRepository>;

  const resilientEvents: ChatProgressEvent[] = [];
  const resilientProjector = createSubagentUiProjector({
    swarmId: "swarm-resilient",
    onProgress: (event) => resilientEvents.push(event),
    persistence: {
      repository: failingRepo,
      userId: "proj-owner",
      conversationId: "conv-proj-1",
    },
  });
  resilientProjector.upsertAgent({
    id: "resilient-agent",
    name: "Resilient",
    role: "research",
    objective: "Keep SSE alive",
    status: "running",
  });
  resilientProjector.recordToolEvent({
    id: "resilient-tool",
    agentId: "resilient-agent",
    toolName: "Glob",
    status: "completed",
    summary: "Listed files",
  });
  resilientProjector.appendMessage({
    from: "resilient-agent",
    to: "Sara",
    content: "SSE stayed intact",
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(resilientEvents.some((e) => e.type === "swarm_agent_update"));
  assert.ok(resilientEvents.some((e) => e.type === "swarm_tool_update"));
  assert.ok(resilientEvents.some((e) => e.type === "swarm_message"));
});
