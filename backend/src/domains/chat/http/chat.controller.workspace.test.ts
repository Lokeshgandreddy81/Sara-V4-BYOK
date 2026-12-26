import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import type { Request, Response } from "express";
import { BranchSubagentRequestSchema } from "@charan-interiors/contracts";

// Isolated database and sandbox root: tests never touch the user's real data.
const dir = mkdtempSync(path.join(tmpdir(), "workspace-sessions-route-"));
process.env["CHAT_DB_PATH"] = path.join(dir, "chat.sqlite");
process.env["SANDBOX_BASE_DIR"] = path.join(dir, "sandboxes");

const {
  handleListWorkspaceApprovals,
  handleListWorkspaceSessions,
  handleGetWorkspaceSpend,
  handleGetSubagentSession,
  handleBranchSubagentSession,
  handleResolvePermission,
  handleListTeamPresets,
  handleGetTeamPreset,
  handleCreateTeamPreset,
  handleUpdateTeamPreset,
  handleDeleteTeamPreset,
} = await import("./chat.controller.js");
const { conversationSandboxDirs } = await import("../application/chat.service.js");
const { createRunPermissionCoordinator } = await import("../application/toolPermissionGate.js");
const { SubagentRunRepository } = await import("../repositories/subagentRunRepository.js");
const { ConversationRepository } =
  await import("../../conversations/repositories/conversationRepository.js");
const { getChatDatabase } = await import("../../../platform/database/chatDatabase.js");

const db = getChatDatabase();
const insertConversation = db.prepare(
  "INSERT INTO conversations (id, user_id, title, model, project_id, created_at, updated_at) VALUES (?, ?, ?, 'claude-sonnet-5-5', ?, 1, 1)"
);
insertConversation.run("conv-alpha", "owner", "Alpha planning", "project-alpha");
insertConversation.run("conv-beta", "owner", "Beta build", "project-beta");
insertConversation.run("conv-loose", "owner", "Loose notes", null);
insertConversation.run("conv-intruder", "intruder", "Intruder chat", "project-alpha");
db.prepare(
  "INSERT INTO skills (id, name, description, scope, owner_id, org_id, storage_path, version, is_active, created_at, updated_at) VALUES ('skill-x', 'Skill X', 'Fixture', 'user', 'owner', NULL, 'skills/x', 1, 1, 1, 1)"
).run();
db.prepare(
  "INSERT INTO conversation_skills (conversation_id, skill_id, enabled_at, enabled_by, explicitly_selected, preloaded_at, source) VALUES ('conv-alpha', 'skill-x', 1, 'owner', 1, NULL, 'direct')"
).run();

test.after(() => rmSync(dir, { recursive: true, force: true }));

const repo = new SubagentRunRepository();
const t0 = 1_000_000;
await repo.upsertRun("owner", {
  id: "child-active",
  conversationId: "conv-alpha",
  parentRunId: "run-alpha",
  role: "Researcher",
  typeName: "research",
  objective: "Survey vendors",
  status: "running",
  startedAt: t0,
  updatedAt: t0 + 10,
  workerId: "worker-secret",
  leaseExpiresAt: t0 + 30_000,
  metadata: {
    modelId: "claude-haiku-5-5",
    providerId: "anthropic",
    contextManifest: { workspaceMode: "snapshot", baseRevision: "abc1234" },
    effectiveAccess: { tools: ["read_file"], workspace: "read-only" },
    steeringReceipts: [{ id: "steer-1", message: "Focus", status: "delivered", createdAt: t0 }],
  },
});
await repo.upsertRun("owner", {
  id: "child-patch",
  conversationId: "conv-alpha",
  parentRunId: "run-alpha",
  role: "Implementer",
  typeName: "implementer",
  objective: "Edit the config",
  status: "completed",
  startedAt: t0 + 1,
  updatedAt: t0 + 20,
  finishedAt: t0 + 20,
  summary: "Patched config.",
});
await repo.upsertRun("owner", {
  id: "child-failed",
  conversationId: "conv-beta",
  parentRunId: "run-beta",
  role: "Tester",
  typeName: "self",
  objective: "Run the suite",
  status: "timed_out",
  startedAt: t0 + 2,
  updatedAt: t0 + 30,
  finishedAt: t0 + 30,
  error: "Timed out.",
});
await repo.upsertRun("owner", {
  id: "child-done",
  conversationId: "conv-loose",
  parentRunId: "run-loose",
  role: "Writer",
  typeName: "self",
  objective: "Draft release notes",
  status: "completed",
  startedAt: t0 + 3,
  updatedAt: t0 + 40,
  finishedAt: t0 + 40,
  summary: "Drafted notes.",
  messages: [
    { role: "user", content: "Draft release notes", createdAt: t0 + 3 },
    { role: "assistant", content: "Drafted notes.", createdAt: t0 + 40 },
  ],
  metadata: { contextManifest: { workspaceMode: "inherit", delegatedInstruction: "Draft notes" } },
});
await repo.upsertRun("owner", {
  id: "followup-1",
  conversationId: "conv-loose",
  parentRunId: "run-loose",
  parentAgentId: "child-done",
  role: "Writer",
  typeName: "self",
  objective: "Draft release notes",
  status: "completed",
  startedAt: t0 + 50,
  updatedAt: t0 + 60,
  finishedAt: t0 + 60,
  summary: "Shortened notes.",
  metadata: { modelId: "gpt-5", providerId: "openai" },
});
await repo.upsertRun("intruder", {
  id: "child-intruder",
  conversationId: "conv-intruder",
  parentRunId: "run-intruder",
  role: "Spy",
  typeName: "self",
  objective: "Intruder secret objective",
  status: "running",
});

// An unreviewed implementer patch makes child-patch await approval.
const patchDir = path.join(
  conversationSandboxDirs("conv-alpha").sandboxBaseDir,
  "subagent-exports",
  "child-patch"
);
await fs.mkdir(patchDir, { recursive: true });
await fs.writeFile(
  path.join(patchDir, "preview.json"),
  JSON.stringify({
    subagentId: "child-patch",
    role: "Implementer",
    typeName: "implementer",
    exportPath: "subagent-exports/child-patch",
    provenance: { requestedMode: "snapshot", mode: "snapshot", uncommittedChanges: "copied" },
    changedFiles: [
      { path: "a.ts", status: "modified" },
      { path: "b.ts", status: "added" },
    ],
    commandRuns: [],
    digest: "digest-1",
    exportedAt: t0 + 20,
    applied: false,
    appliedFiles: ["a.ts"],
  })
);

type Handler = (req: Request, res: Response) => Promise<void>;
async function call(
  handler: Handler,
  input: {
    params?: Record<string, string>;
    query?: Record<string, string>;
    body?: Record<string, unknown>;
    uid?: string | null;
    headers?: Record<string, string>;
  } = {}
) {
  const result: { statusCode: number; body: Record<string, unknown> } = {
    statusCode: 200,
    body: {},
  };
  const res = {
    status(code: number) {
      result.statusCode = code;
      return res;
    },
    json(payload: Record<string, unknown>) {
      result.body = payload;
      return res;
    },
  } as unknown as Response;
  const uid = input.uid === undefined ? "owner" : input.uid;
  await handler(
    {
      id: "req-1",
      params: input.params ?? {},
      query: input.query ?? {},
      body: input.body ?? {},
      headers: input.headers ?? {},
      ...(uid ? { principal: { uid } } : {}),
    } as unknown as Request,
    res
  );
  return result;
}

type Session = {
  id: string;
  statusBucket: string;
  ownerId: string;
  projectId: string | null;
  deepLink: string;
  attemptCount: number;
  awaitingApprovalReason?: string;
  pendingPatchFilesCount?: number;
};
const ids = (body: Record<string, unknown>) =>
  (body["sessions"] as Session[]).map((session) => session.id).sort();

const LEAKED_FIELDS = /worker-secret|workerId|heartbeat|leaseExpires|basePath|Intruder/;

test("workspace sessions require sign-in and validate filters", async () => {
  assert.equal((await call(handleListWorkspaceSessions, { uid: null })).statusCode, 401);
  assert.equal(
    (await call(handleListWorkspaceSessions, { query: { status: "paused" } })).statusCode,
    400
  );
  assert.equal(
    (await call(handleListWorkspaceSessions, { query: { limit: "0" } })).statusCode,
    400
  );
  assert.equal(
    (await call(handleListWorkspaceSessions, { query: { q: "x".repeat(201) } })).statusCode,
    400
  );
});

test("workspace sessions list only the caller's children, folding follow-ups into attempts", async () => {
  const all = await call(handleListWorkspaceSessions);
  assert.equal(all.statusCode, 200);
  assert.deepEqual(ids(all.body), ["child-active", "child-done", "child-failed", "child-patch"]);
  const sessions = all.body["sessions"] as Session[];
  assert.ok(sessions.every((session) => session.ownerId === "owner"));
  assert.doesNotMatch(JSON.stringify(all.body), LEAKED_FIELDS);
  const done = sessions.find((session) => session.id === "child-done")!;
  assert.equal(done.attemptCount, 2);
  assert.equal(done.projectId, null);
  assert.equal(done.deepLink, "/chat?conversation=conv-loose&run=run-loose&child=child-done");

  const intruder = await call(handleListWorkspaceSessions, { uid: "intruder" });
  assert.deepEqual(ids(intruder.body), ["child-intruder"]);
  const otherOwner = await call(handleListWorkspaceSessions, { query: { owner: "intruder" } });
  assert.deepEqual(ids(otherOwner.body), []);
});

test("workspace sessions filter by status bucket, project and search text", async () => {
  const bucket = async (status: string) =>
    ids((await call(handleListWorkspaceSessions, { query: { status } })).body);
  assert.deepEqual(await bucket("active"), ["child-active"]);
  assert.deepEqual(await bucket("awaiting_approval"), ["child-patch"]);
  assert.deepEqual(await bucket("interrupted"), ["child-failed"]);
  assert.deepEqual(await bucket("finished"), ["child-done"]);

  const awaiting = (
    await call(handleListWorkspaceSessions, { query: { status: "awaiting_approval" } })
  ).body["sessions"] as Session[];
  assert.equal(awaiting[0]?.awaitingApprovalReason, "patch_review");
  assert.equal(awaiting[0]?.pendingPatchFilesCount, 1);

  assert.deepEqual(
    ids((await call(handleListWorkspaceSessions, { query: { projectId: "project-alpha" } })).body),
    ["child-active", "child-patch"]
  );
  assert.deepEqual(
    ids((await call(handleListWorkspaceSessions, { query: { projectId: "unassigned" } })).body),
    ["child-done"]
  );
  assert.deepEqual(
    ids((await call(handleListWorkspaceSessions, { query: { q: "vendors" } })).body),
    ["child-active"]
  );
  assert.deepEqual(ids((await call(handleListWorkspaceSessions, { query: { q: "%" } })).body), []);
});

test("a pending permission prompt on the parent run marks an active child as awaiting approval", async () => {
  const coordinator = createRunPermissionCoordinator({
    runId: "run-alpha",
    ownerId: "owner",
    onAskPermission: () => undefined,
  });
  try {
    const decision = coordinator.evaluateToolCall("Write", { path: "out.txt", content: "x" });
    const awaiting = await call(handleListWorkspaceSessions, {
      query: { status: "awaiting_approval" },
    });
    const active = (awaiting.body["sessions"] as Session[]).find(
      (session) => session.id === "child-active"
    );
    assert.equal(active?.awaitingApprovalReason, "permission");
    coordinator.dispose();
    await decision.catch(() => undefined);
  } finally {
    coordinator.dispose();
  }
});

test("child session detail returns metadata, attempts and patch, and never another owner's run", async () => {
  const detail = await call(handleGetSubagentSession, {
    params: { conversationId: "conv-loose", subagentId: "child-done" },
  });
  assert.equal(detail.statusCode, 200);
  const attempts = detail.body["attempts"] as Array<{ id: string; kind: string; modelId?: string }>;
  assert.deepEqual(
    attempts.map((attempt) => [attempt.id, attempt.kind]),
    [
      ["child-done", "initial"],
      ["followup-1", "followup"],
    ]
  );
  assert.equal(attempts[1]?.modelId, "gpt-5");
  assert.equal(detail.body["statusBucket"], "finished");
  assert.equal(
    (detail.body["run"] as { metadata: { contextManifest?: { workspaceMode?: string } } }).metadata
      .contextManifest?.workspaceMode,
    "inherit"
  );

  const active = await call(handleGetSubagentSession, {
    params: { conversationId: "conv-alpha", subagentId: "child-active" },
  });
  const run = active.body["run"] as {
    metadata: { effectiveAccess?: unknown; steeringReceipts?: unknown[] };
  };
  assert.deepEqual(run.metadata.effectiveAccess, { tools: ["read_file"], workspace: "read-only" });
  assert.equal(run.metadata.steeringReceipts?.length, 1);
  assert.doesNotMatch(JSON.stringify(active.body), LEAKED_FIELDS);

  const patched = await call(handleGetSubagentSession, {
    params: { conversationId: "conv-alpha", subagentId: "child-patch" },
  });
  assert.equal(patched.body["statusBucket"], "awaiting_approval");
  assert.equal(patched.body["awaitingApprovalReason"], "patch_review");
  assert.equal((patched.body["patchPreview"] as { digest: string }).digest, "digest-1");

  assert.equal(
    (
      await call(handleGetSubagentSession, {
        params: { conversationId: "conv-alpha", subagentId: "child-active" },
        uid: null,
      })
    ).statusCode,
    401
  );
  assert.equal(
    (
      await call(handleGetSubagentSession, {
        params: { conversationId: "conv-alpha", subagentId: "../etc" },
      })
    ).statusCode,
    400
  );
  // Cross-owner: the intruder cannot open the owner's conversation, nor the owner the intruder's run.
  assert.equal(
    (
      await call(handleGetSubagentSession, {
        params: { conversationId: "conv-alpha", subagentId: "child-active" },
        uid: "intruder",
      })
    ).statusCode,
    404
  );
  assert.equal(
    (
      await call(handleGetSubagentSession, {
        params: { conversationId: "conv-alpha", subagentId: "child-intruder" },
      })
    ).statusCode,
    404
  );
  // A run from another of the caller's conversations is not served under this one.
  assert.equal(
    (
      await call(handleGetSubagentSession, {
        params: { conversationId: "conv-beta", subagentId: "child-active" },
      })
    ).statusCode,
    404
  );
});

test("branching a child creates a new conversation in the same project and leaves the source alone", async () => {
  const conversations = new ConversationRepository();
  const before = await conversations.get("owner", "conv-alpha");
  const body = BranchSubagentRequestSchema.parse({ prompt: "Compare the two cheapest vendors." });
  const branched = await call(handleBranchSubagentSession, {
    params: { conversationId: "conv-alpha", subagentId: "child-active" },
    body,
  });
  assert.equal(branched.statusCode, 201);
  const conversation = branched.body["conversation"] as {
    id: string;
    projectId: string | null;
    title: string;
    messages: Array<{ role: string; content: string }>;
  };
  assert.notEqual(conversation.id, "conv-alpha");
  assert.equal(conversation.projectId, "project-alpha");
  assert.equal(conversation.title, "Researcher · branch");
  assert.equal(
    branched.body["branchUrl"],
    `/chat?conversation=${encodeURIComponent(conversation.id)}`
  );
  assert.match(conversation.messages[0]?.content ?? "", /Survey vendors/);
  assert.match(conversation.messages[0]?.content ?? "", /Compare the two cheapest vendors/);
  assert.doesNotMatch(JSON.stringify(branched.body), LEAKED_FIELDS);

  const stored = await conversations.get("owner", conversation.id);
  assert.equal(stored?.projectId, "project-alpha");
  assert.equal(stored?.messages.length, 1);
  const skills = db
    .prepare("SELECT skill_id FROM conversation_skills WHERE conversation_id = ?")
    .all(conversation.id);
  assert.deepEqual(skills, [{ skill_id: "skill-x" }]);
  const after = await conversations.get("owner", "conv-alpha");
  assert.deepEqual(after, before);

  assert.equal(
    (
      await call(handleBranchSubagentSession, {
        params: { conversationId: "conv-alpha", subagentId: "child-active" },
        uid: "intruder",
      })
    ).statusCode,
    404
  );
  assert.equal(
    (
      await call(handleBranchSubagentSession, {
        params: { conversationId: "conv-alpha", subagentId: "missing" },
      })
    ).statusCode,
    404
  );
  assert.equal(
    (
      await call(handleBranchSubagentSession, {
        params: { conversationId: "conv-alpha", subagentId: "child-active" },
        uid: null,
      })
    ).statusCode,
    401
  );
});

test("handleListWorkspaceApprovals groups permission prompts and patch reviews, enforces owner isolation, and resolves via handleResolvePermission", async () => {
  assert.equal((await call(handleListWorkspaceApprovals, { uid: null })).statusCode, 401);
  assert.equal(
    (await call(handleListWorkspaceApprovals, { query: { kind: "unknown" } })).statusCode,
    400
  );

  // Update child-active metadata with recorded provider/model and recorded spend.
  await repo.upsertRun("owner", {
    id: "child-active",
    conversationId: "conv-alpha",
    parentRunId: "run-alpha",
    parentAgentId: null,
    role: "Researcher",
    typeName: "researcher",
    objective: "Survey vendors",
    status: "running",
    metadata: {
      providerId: "anthropic",
      modelId: "claude-sonnet-5.5",
      usage: { inputTokens: 1000, outputTokens: 250, totalTokens: 1250 },
      pricingStatus: "estimated",
      estimatedCostUsd: 0.0042,
    },
    startedAt: t0,
    updatedAt: t0 + 50,
  });

  let askedPermissionId = "";
  const coord = createRunPermissionCoordinator({
    runId: "run-alpha",
    ownerId: "owner",
    steerToken: "steer-secret",
    onAskPermission: (req) => {
      askedPermissionId = req.id;
    },
  });
  const intruderCoord = createRunPermissionCoordinator({
    runId: "run-intruder-perm",
    ownerId: "intruder",
    steerToken: "intruder-secret",
    onAskPermission: () => {},
  });

  try {
    const pendingOwner = coord.evaluateToolCall("Bash", { command: "npm run lint" });
    const pendingIntruder = intruderCoord.evaluateToolCall("Bash", { command: "rm -rf /" });
    assert.ok(askedPermissionId);

    const res = await call(handleListWorkspaceApprovals);
    assert.equal(res.statusCode, 200);
    assert.doesNotMatch(JSON.stringify(res.body), LEAKED_FIELDS);
    assert.doesNotMatch(JSON.stringify(res.body), /exportPath|basePath|sandboxes/);

    const approvals = res.body["approvals"] as Array<Record<string, unknown>>;
    const counts = res.body["counts"] as { total: number; permission: number; patchReview: number };
    assert.equal(counts.permission, 1);
    assert.equal(counts.patchReview >= 1, true);
    assert.equal(counts.total, approvals.length);

    const permItem = approvals.find((item) => item["kind"] === "permission");
    assert.ok(permItem);
    assert.equal(permItem["runId"], "run-alpha");
    assert.equal(permItem["permissionId"], askedPermissionId);
    assert.equal(permItem["providerId"], "anthropic");
    assert.equal(permItem["modelId"], "claude-sonnet-5.5");
    assert.deepEqual(permItem["affectedResources"], ["npm run lint"]);
    assert.deepEqual(permItem["spend"], {
      usage: { inputTokens: 1000, outputTokens: 250, totalTokens: 1250 },
      pricingStatus: "estimated",
      estimatedCostUsd: 0.0042,
    });

    const patchItem = approvals.find((item) => item["kind"] === "patch_review");
    assert.ok(patchItem);
    assert.equal(patchItem["spend"], undefined);

    // Kind filter works
    const onlyPerms = await call(handleListWorkspaceApprovals, { query: { kind: "permission" } });
    assert.equal((onlyPerms.body["approvals"] as unknown[]).length, 1);

    // Intruder never sees owner's approvals
    const intruderRes = await call(handleListWorkspaceApprovals, { uid: "intruder" });
    const intruderApprovals = intruderRes.body["approvals"] as Array<Record<string, unknown>>;
    assert.equal(
      intruderApprovals.some((item) => item["runId"] === "run-alpha"),
      false
    );

    // Signed-in owner can resolve from the inbox without steerToken
    const resolveRes = await call(handleResolvePermission, {
      params: { runId: "run-alpha", permissionId: askedPermissionId },
      body: { approved: true, rememberScope: "session" },
    });
    assert.equal(resolveRes.statusCode, 200);
    assert.equal((await pendingOwner).decision, "allow");

    // After resolution, permission item is gone from inbox
    const afterRes = await call(handleListWorkspaceApprovals, { query: { kind: "permission" } });
    assert.equal((afterRes.body["approvals"] as unknown[]).length, 0);

    intruderCoord.dispose();
    assert.equal((await pendingIntruder).decision, "deny");
  } finally {
    coord.dispose();
    intruderCoord.dispose();
  }
});

test("a signed-in session cannot resolve another owner's prompt through dev header auth", async (t) => {
  const previous = process.env["ALLOW_DEV_HEADER_AUTH"];
  process.env["ALLOW_DEV_HEADER_AUTH"] = "true";
  t.after(() => {
    if (previous === undefined) delete process.env["ALLOW_DEV_HEADER_AUTH"];
    else process.env["ALLOW_DEV_HEADER_AUTH"] = previous;
  });
  let permissionId = "";
  const coord = createRunPermissionCoordinator({
    runId: "run-dev-header",
    ownerId: "victim",
    steerToken: "victim-secret",
    onAskPermission: (req) => {
      permissionId = req.id;
    },
  });
  try {
    const pending = coord.evaluateToolCall("Bash", { command: "npm run lint" });
    assert.ok(permissionId);
    // The header names the victim as owner, but the verified session belongs to someone else.
    const spoofed = await call(handleResolvePermission, {
      uid: "attacker",
      headers: { "x-user-id": "victim" },
      params: { runId: "run-dev-header", permissionId },
      body: { approved: true },
    });
    assert.equal(spoofed.statusCode, 403);
    // The owner's own session still resolves it without a steer token.
    const own = await call(handleResolvePermission, {
      uid: "victim",
      params: { runId: "run-dev-header", permissionId },
      body: { approved: false },
    });
    assert.equal(own.statusCode, 200);
    assert.equal((await pending).decision, "deny");
  } finally {
    coord.dispose();
  }
});

test("handleGetWorkspaceSpend aggregates recorded usage/cost per owner and surfaces bounds only when configured", async (t) => {
  assert.equal((await call(handleGetWorkspaceSpend, { uid: null })).statusCode, 401);
  assert.equal((await call(handleGetWorkspaceSpend, { query: { limit: "0" } })).statusCode, 400);
  assert.equal(
    (await call(handleGetWorkspaceSpend, { query: { q: "x".repeat(201) } })).statusCode,
    400
  );

  const prevHard = process.env["SWARM_HARD_DOLLAR_MODE"];
  const prevCost = process.env["SWARM_MAX_RUN_COST_USD"];
  const prevTokens = process.env["SWARM_MAX_RUN_TOKENS"];
  delete process.env["SWARM_HARD_DOLLAR_MODE"];
  delete process.env["SWARM_MAX_RUN_COST_USD"];
  delete process.env["SWARM_MAX_RUN_TOKENS"];
  t.after(() => {
    if (prevHard === undefined) delete process.env["SWARM_HARD_DOLLAR_MODE"];
    else process.env["SWARM_HARD_DOLLAR_MODE"] = prevHard;
    if (prevCost === undefined) delete process.env["SWARM_MAX_RUN_COST_USD"];
    else process.env["SWARM_MAX_RUN_COST_USD"] = prevCost;
    if (prevTokens === undefined) delete process.env["SWARM_MAX_RUN_TOKENS"];
    else process.env["SWARM_MAX_RUN_TOKENS"] = prevTokens;
  });

  const unconfigured = await call(handleGetWorkspaceSpend);
  assert.equal(unconfigured.statusCode, 200);
  assert.equal(unconfigured.body["ownerId"], "owner");
  assert.deepEqual(unconfigured.body["bounds"], {
    hardDollarMode: false,
    maxRunCostUsd: 2.0,
    costSource: "default",
    maxRunTokens: 3_000_000,
    tokensSource: "default",
    maxUnpricedRunTokens: 250_000,
  });
  assert.doesNotMatch(JSON.stringify(unconfigured.body), LEAKED_FIELDS);
  assert.doesNotMatch(JSON.stringify(unconfigured.body), /exportPath|basePath|sandboxes/);
  const totals = unconfigured.body["totals"] as Record<string, unknown>;
  assert.equal(totals["totalTokens"], 1250);
  assert.equal(totals["estimatedCostUsd"], 0.0042);
  assert.equal(totals["billedCostUsd"], undefined);
  assert.equal(totals["runsCount"], 4);

  const beta = await call(handleGetWorkspaceSpend, { query: { projectId: "project-beta" } });
  assert.equal((beta.body["totals"] as Record<string, unknown>)["runsCount"], 1);
  assert.equal((beta.body["totals"] as Record<string, unknown>)["totalTokens"], 0);
  assert.equal((beta.body["totals"] as Record<string, unknown>)["estimatedCostUsd"], undefined);

  const intruder = await call(handleGetWorkspaceSpend, { uid: "intruder" });
  assert.equal((intruder.body["totals"] as Record<string, unknown>)["runsCount"], 1);

  process.env["SWARM_HARD_DOLLAR_MODE"] = "true";
  process.env["SWARM_MAX_RUN_COST_USD"] = "1.5";
  process.env["SWARM_MAX_RUN_TOKENS"] = "120000";
  const configured = await call(handleGetWorkspaceSpend);
  assert.deepEqual(configured.body["bounds"], {
    hardDollarMode: true,
    maxRunCostUsd: 1.5,
    costSource: "configured",
    maxRunTokens: 120000,
    tokensSource: "configured",
  });
});

test("team preset CRUD handlers enforce auth, validation, project filtering, and owner isolation", async () => {
  assert.equal((await call(handleListTeamPresets, { uid: null })).statusCode, 401);
  assert.equal((await call(handleCreateTeamPreset, { uid: null, body: {} })).statusCode, 401);
  assert.equal((await call(handleGetTeamPreset, { params: { teamId: "../etc" } })).statusCode, 400);
  assert.equal((await call(handleListTeamPresets, { query: { limit: "0" } })).statusCode, 400);

  // A preset may only be bound to one of the owner's own projects.
  const insertProject = db.prepare(
    "INSERT OR REPLACE INTO project_snapshots(user_id, project_id, payload_json, updated_at) VALUES (?, ?, '{}', ?)"
  );
  insertProject.run("owner", "project-alpha", Date.now());
  insertProject.run("intruder", "project-foreign", Date.now());
  const foreignMembers = [
    { id: "m1", name: "M", typeName: "research", role: "Analyst", objective: "Read" },
  ];
  assert.equal(
    (
      await call(handleCreateTeamPreset, {
        body: { name: "Foreign", projectId: "project-foreign", members: foreignMembers },
      })
    ).statusCode,
    404
  );
  assert.equal(
    (
      await call(handleCreateTeamPreset, {
        body: { name: "Missing", projectId: "project-missing", members: foreignMembers },
      })
    ).statusCode,
    404
  );

  const createdAlpha = await call(handleCreateTeamPreset, {
    body: {
      name: "Alpha Review Team",
      description: "Research + Implement",
      projectId: "project-alpha",
      members: [
        {
          id: "researcher",
          name: "Researcher",
          typeName: "research",
          role: "Analyst",
          objective: "Gather facts",
          providerId: "openai",
          modelId: "gpt-5",
        },
      ],
    },
  });
  assert.equal(createdAlpha.statusCode, 201);
  const alphaTeam = createdAlpha.body["team"] as { id: string; ownerId: string; name: string };
  assert.equal(alphaTeam.ownerId, "owner");
  assert.equal(alphaTeam.name, "Alpha Review Team");

  const createdUnassigned = await call(handleCreateTeamPreset, {
    body: {
      name: "General Team",
      description: "",
      projectId: null,
      members: [
        {
          id: "planner",
          name: "Planner",
          typeName: "planner",
          role: "Planner",
          objective: "Plan work",
        },
      ],
    },
  });
  assert.equal(createdUnassigned.statusCode, 201);
  const unassignedTeam = createdUnassigned.body["team"] as { id: string };

  const all = await call(handleListTeamPresets);
  assert.equal(all.statusCode, 200);
  assert.equal((all.body["teams"] as unknown[]).length, 2);

  const onlyAlpha = await call(handleListTeamPresets, { query: { projectId: "project-alpha" } });
  assert.deepEqual(
    (onlyAlpha.body["teams"] as Array<{ id: string }>).map((t) => t.id),
    [alphaTeam.id]
  );

  const onlyUnassigned = await call(handleListTeamPresets, { query: { projectId: "unassigned" } });
  assert.deepEqual(
    (onlyUnassigned.body["teams"] as Array<{ id: string }>).map((t) => t.id),
    [unassignedTeam.id]
  );

  // Intruder cannot list, get, update, or delete owner's team
  const intruderList = await call(handleListTeamPresets, { uid: "intruder" });
  assert.deepEqual(intruderList.body["teams"], []);
  assert.equal(
    (await call(handleGetTeamPreset, { uid: "intruder", params: { teamId: alphaTeam.id } }))
      .statusCode,
    404
  );
  assert.equal(
    (
      await call(handleUpdateTeamPreset, {
        uid: "intruder",
        params: { teamId: alphaTeam.id },
        body: { name: "Hijacked" },
      })
    ).statusCode,
    404
  );
  assert.equal(
    (await call(handleDeleteTeamPreset, { uid: "intruder", params: { teamId: alphaTeam.id } }))
      .statusCode,
    404
  );

  // Owner can get, update, and delete
  const fetched = await call(handleGetTeamPreset, { params: { teamId: alphaTeam.id } });
  assert.equal(fetched.statusCode, 200);
  assert.equal((fetched.body["team"] as { name: string }).name, "Alpha Review Team");

  assert.equal(
    (
      await call(handleUpdateTeamPreset, {
        params: { teamId: alphaTeam.id },
        body: { projectId: "project-foreign" },
      })
    ).statusCode,
    404
  );

  const updated = await call(handleUpdateTeamPreset, {
    params: { teamId: alphaTeam.id },
    body: { name: "Alpha Review Team v2" },
  });
  assert.equal(updated.statusCode, 200);
  assert.equal((updated.body["team"] as { name: string }).name, "Alpha Review Team v2");

  const deleted = await call(handleDeleteTeamPreset, { params: { teamId: alphaTeam.id } });
  assert.equal(deleted.statusCode, 200);
  assert.equal(deleted.body["deleted"], true);
  assert.equal(
    (await call(handleGetTeamPreset, { params: { teamId: alphaTeam.id } })).statusCode,
    404
  );
});
