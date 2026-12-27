import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import type { Request, Response } from "express";
import type { SelectiveRerunResponse, TeamPreset } from "@charan-interiors/contracts";
import { alsoServingResponsesApi } from "../providers/openAiResponsesMock.js";
import type { StoredSubagentRun } from "../repositories/subagentRunRepository.js";
import { scriptedClaudeResponse, type ScriptedReply } from "../../../testSupport/scriptedChat.js";
import { findEarlierAgents } from "./agentThread.js";
import { conversationSandboxDirs } from "./chat.service.js";
import { computeSelectiveRerunPlan, executeSelectiveRerun } from "./selectiveRerun.js";

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "sara-selective-rerun-"));
const priorDbPath = process.env["CHAT_DB_PATH"];
const priorSandboxDir = process.env["SANDBOX_BASE_DIR"];
const priorKeyStorageDir = process.env["KEY_STORAGE_DIR"];
process.env["CHAT_DB_PATH"] = path.join(tempDir, "chat.sqlite");
process.env["SANDBOX_BASE_DIR"] = path.join(tempDir, "sandbox");
process.env["KEY_STORAGE_DIR"] = path.join(tempDir, "keys");

const { ConversationRepository } =
  await import("../../conversations/repositories/conversationRepository.js");
const { SubagentRunRepository } = await import("../repositories/subagentRunRepository.js");
const { TeamPresetRepository } = await import("../repositories/teamPresetRepository.js");
const { UsageBudgetRepository } = await import("../repositories/usageBudgetRepository.js");
const { saveProviderCredential, deleteProviderCredential } =
  await import("../../credentials/application/credentialVault.js");
const { handleSelectiveRerunTeam } = await import("../http/chat.controller.js");

test.after(() => {
  if (priorDbPath === undefined) delete process.env["CHAT_DB_PATH"];
  else process.env["CHAT_DB_PATH"] = priorDbPath;
  if (priorSandboxDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
  else process.env["SANDBOX_BASE_DIR"] = priorSandboxDir;
  if (priorKeyStorageDir === undefined) delete process.env["KEY_STORAGE_DIR"];
  else process.env["KEY_STORAGE_DIR"] = priorKeyStorageDir;
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function makePreset(members: TeamPreset["members"]): TeamPreset {
  const now = Date.now();
  return {
    id: "team-plan-test",
    ownerId: "owner-1",
    name: "Plan Test Team",
    description: "",
    projectId: null,
    members,
    createdAt: now,
    updatedAt: now,
  };
}

function makePriorRun(
  overrides: Partial<StoredSubagentRun> & Pick<StoredSubagentRun, "id" | "role" | "status">
): StoredSubagentRun {
  const now = Date.now();
  return {
    userId: "owner-1",
    conversationId: "conv-1",
    parentRunId: "run-1",
    parentAgentId: null,
    typeName: "researcher",
    objective: "Investigate",
    cancelRequested: false,
    toolEvents: [],
    messages: [],
    metadata: {},
    summary: "Summary",
    error: null,
    startedAt: now - 1000,
    updatedAt: now,
    finishedAt: now,
    ...overrides,
  };
}

async function invokeHandler(
  handler: (req: Request, res: Response) => Promise<void>,
  options: {
    uid?: string;
    params?: Record<string, string>;
    body?: unknown;
  }
): Promise<{ status: number; body: Record<string, unknown> }> {
  let statusCode = 200;
  let jsonBody: Record<string, unknown> = {};
  const req = {
    id: "req-selective-rerun-test",
    params: options.params ?? {},
    query: {},
    body: options.body ?? {},
    headers: {},
    principal: options.uid ? { uid: options.uid, orgId: "org-test" } : undefined,
    on: () => undefined,
  } as unknown as Request;
  const mockRes = {
    writableEnded: false,
    headersSent: false,
    setHeader: () => undefined,
    status(code: number) {
      statusCode = code;
      return mockRes;
    },
    json(payload: Record<string, unknown>) {
      jsonBody = payload;
      mockRes.writableEnded = true;
      return mockRes;
    },
    on: () => undefined,
  };
  const res = mockRes as unknown as Response;

  await handler(req, res);
  return { status: statusCode, body: jsonBody };
}

test("computeSelectiveRerunPlan re-runs stopped, failed, disputed, and transitive downstream members only", () => {
  const preset = makePreset([
    {
      id: "settled-a",
      name: "Settled A",
      role: "Settled A",
      typeName: "research",
      objective: "Independent settled work",
    },
    {
      id: "failed-b",
      name: "Failed B",
      role: "Failed B",
      typeName: "implementer",
      objective: "Build component",
    },
    {
      id: "disputed-c",
      name: "Disputed C",
      role: "Disputed C",
      typeName: "research",
      objective: "Audit data",
    },
    {
      id: "downstream-d",
      name: "Downstream D",
      role: "Downstream D",
      typeName: "planner",
      objective: "Review audit",
      handoffFrom: ["disputed-c"],
    },
    {
      id: "downstream-e",
      name: "Downstream E",
      role: "Downstream E",
      typeName: "self",
      objective: "Verify review and build",
      handoffFrom: ["downstream-d", "failed-b"],
    },
    {
      id: "stopped-f",
      name: "Stopped F",
      role: "Stopped F",
      typeName: "research",
      objective: "Cancelled earlier",
    },
  ]);

  const priorRuns: StoredSubagentRun[] = [
    makePriorRun({
      id: "sub-a",
      role: "Settled A",
      status: "completed",
      metadata: { teamMemberId: "settled-a" },
    }),
    makePriorRun({
      id: "sub-b",
      role: "Failed B",
      status: "failed",
      error: "timeout",
      metadata: { teamMemberId: "failed-b" },
    }),
    makePriorRun({
      id: "sub-c",
      role: "Disputed C",
      status: "completed",
      metadata: { teamMemberId: "disputed-c" },
    }),
    makePriorRun({
      id: "sub-d",
      role: "Downstream D",
      status: "completed",
      metadata: { teamMemberId: "downstream-d" },
    }),
    makePriorRun({
      id: "sub-e",
      role: "Downstream E",
      status: "completed",
      metadata: { teamMemberId: "downstream-e" },
    }),
    makePriorRun({
      id: "sub-f",
      role: "Stopped F",
      status: "cancelled",
      metadata: { teamMemberId: "stopped-f" },
    }),
  ];

  const plan = computeSelectiveRerunPlan(preset, priorRuns, ["disputed-c", "does-not-exist"]);

  assert.deepEqual(plan.invalidDisputedIds, ["does-not-exist"]);
  assert.deepEqual(
    plan.reusedMembers.map((e) => e.member.id),
    ["settled-a"]
  );
  const rerunIds = plan.rerunOrder.map((e) => e.member.id);
  assert.equal(rerunIds.includes("settled-a"), false);
  assert.equal(rerunIds.length, 5);
  // Topological order: disputed-c before downstream-d before downstream-e, and failed-b before downstream-e
  assert.ok(rerunIds.indexOf("disputed-c") < rerunIds.indexOf("downstream-d"));
  assert.ok(rerunIds.indexOf("downstream-d") < rerunIds.indexOf("downstream-e"));
  assert.ok(rerunIds.indexOf("failed-b") < rerunIds.indexOf("downstream-e"));

  const reasonById = new Map(plan.rerunOrder.map((e) => [e.member.id, e.reason]));
  assert.equal(reasonById.get("failed-b"), "failed");
  assert.equal(reasonById.get("disputed-c"), "disputed");
  assert.equal(reasonById.get("downstream-d"), "downstream");
  assert.equal(reasonById.get("downstream-e"), "downstream");
  assert.equal(reasonById.get("stopped-f"), "stopped");
});

test("handleSelectiveRerunTeam re-runs disputed member + downstream + verifier without re-running or re-billing settled siblings", async () => {
  const ownerId = "owner-selective-1";
  const otherUserId = "intruder-selective-2";

  // Save BYOK credentials with public IP literals so fetchProvider passes SSRF checks offline.
  await saveProviderCredential(ownerId, "openai", {
    apiKey: "sk-openai-owner-key-123456",
    baseUrl: "https://93.184.216.34/v1",
  });
  await saveProviderCredential(ownerId, "anthropic", {
    apiKey: "sk-ant-owner-key-987654",
    baseUrl: "https://93.184.216.35/v1",
  });

  const conversationRepo = new ConversationRepository();
  const teamRepo = new TeamPresetRepository();
  const subagentRepo = new SubagentRunRepository();

  const conversation = await conversationRepo.create(
    ownerId,
    "Selective Rerun Test",
    "gpt-6.2-sol"
  );
  const team = await teamRepo.create(ownerId, {
    name: "Mixed-Model Selective Team",
    description: "Tests selective re-execution",
    projectId: null,
    members: [
      {
        id: "settled-sibling",
        name: "Settled Sibling",
        role: "Market Analyst",
        typeName: "research",
        objective: "Analyze market baseline",
        providerId: "openai",
        modelId: "gpt-6.2-sol",
      },
      {
        id: "disputed-worker",
        name: "Disputed Worker",
        role: "Security Auditor",
        typeName: "research",
        objective: "Audit auth boundaries",
        providerId: "anthropic",
        modelId: "claude-sonnet-5.5",
      },
      {
        id: "downstream-reviewer",
        name: "Downstream Reviewer",
        role: "Compliance Reviewer",
        typeName: "planner",
        objective: "Synthesize audit compliance",
        providerId: "openai",
        modelId: "custom-model",
        customModel: "ft:custom-compliance-v1",
        handoffFrom: ["disputed-worker"],
      },
    ],
  });

  const parentRunId = "run-initial-100";
  const now = Date.now();
  await subagentRepo.upsertRun(ownerId, {
    id: "sub-settled-1",
    conversationId: conversation.id,
    parentRunId,
    role: "Market Analyst",
    typeName: "researcher",
    objective: "Analyze market baseline",
    status: "completed",
    summary: "Settled baseline finding: market steady.",
    startedAt: now - 5000,
    updatedAt: now - 4000,
    finishedAt: now - 4000,
    metadata: {
      teamPresetId: team.id,
      teamMemberId: "settled-sibling",
      providerId: "openai",
      modelId: "gpt-6.2-sol",
      catalogModelId: "gpt-6.2-sol",
      usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
      pricingStatus: "estimated",
      estimatedCostUsd: 0.0012,
    },
  });
  await subagentRepo.upsertRun(ownerId, {
    id: "sub-disputed-1",
    conversationId: conversation.id,
    parentRunId,
    role: "Security Auditor",
    typeName: "researcher",
    objective: "Audit auth boundaries",
    status: "completed",
    summary: "Old flawed security audit.",
    startedAt: now - 5000,
    updatedAt: now - 3500,
    finishedAt: now - 3500,
    metadata: {
      teamPresetId: team.id,
      teamMemberId: "disputed-worker",
      providerId: "anthropic",
      modelId: "claude-sonnet-5.5",
      catalogModelId: "claude-sonnet-5.5",
      usage: { inputTokens: 200, outputTokens: 80, totalTokens: 280 },
      pricingStatus: "estimated",
      estimatedCostUsd: 0.0025,
    },
  });
  await subagentRepo.upsertRun(ownerId, {
    id: "sub-downstream-1",
    conversationId: conversation.id,
    parentRunId,
    role: "Compliance Reviewer",
    typeName: "reviewer",
    objective: "Synthesize audit compliance",
    status: "completed",
    summary: "Old downstream review based on flawed audit.",
    startedAt: now - 3400,
    updatedAt: now - 3000,
    finishedAt: now - 3000,
    metadata: {
      teamPresetId: team.id,
      teamMemberId: "downstream-reviewer",
      providerId: "openai",
      modelId: "ft:custom-compliance-v1",
      usage: { inputTokens: 120, outputTokens: 40, totalTokens: 160 },
      pricingStatus: "unpriced",
    },
  });

  const providerCalls: Array<{
    url: string;
    authHeader: string | null;
    anthropicKey: string | null;
    body: Record<string, unknown>;
  }> = [];

  const originalFetch = globalThis.fetch;
  globalThis.fetch = alsoServingResponsesApi(async (input, init) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers);
    const parsedBody =
      typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    providerCalls.push({
      url,
      authHeader: headers.get("authorization"),
      anthropicKey: headers.get("x-api-key"),
      body: parsedBody,
    });

    if (url.startsWith("https://93.184.216.35")) {
      // Anthropic Messages API response for disputed-worker
      return new Response(
        JSON.stringify({
          id: "msg-anthropic-rerun",
          type: "message",
          role: "assistant",
          model: String(parsedBody["model"] ?? "claude-sonnet-5.5"),
          content: [{ type: "text", text: "Fresh security audit: verified strict owner scoping." }],
          usage: { input_tokens: 180, output_tokens: 60 },
          stop_reason: "end_turn",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    // OpenAI Chat Completions response (downstream-reviewer or lead verifier)
    const model = String(parsedBody["model"] ?? "gpt-6.2-sol");
    const isCustomReviewer = model === "ft:custom-compliance-v1";
    const text = isCustomReviewer
      ? "Fresh compliance review incorporating verified owner scoping."
      : "Verified team conclusion: auth audit and compliance updated; market baseline preserved.";
    return new Response(
      JSON.stringify({
        id: "chatcmpl-openai-rerun",
        object: "chat.completion",
        model,
        choices: [
          { index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" },
        ],
        usage: { prompt_tokens: 140, completion_tokens: 45, total_tokens: 185 },
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  });

  try {
    // 1. Cross-owner re-run must be refused (404) with zero provider calls.
    const crossOwner = await invokeHandler(handleSelectiveRerunTeam, {
      uid: otherUserId,
      params: { conversationId: conversation.id },
      body: {
        teamPresetId: team.id,
        parentRunId,
        disputedMemberIds: ["disputed-worker"],
      },
    });
    assert.equal(crossOwner.status, 404);
    assert.equal(providerCalls.length, 0);

    // 2. All-settled no-op (no disputed IDs) returns 200 with 0 provider calls.
    const noOp = await invokeHandler(handleSelectiveRerunTeam, {
      uid: ownerId,
      params: { conversationId: conversation.id },
      body: {
        teamPresetId: team.id,
        parentRunId,
        disputedMemberIds: [],
      },
    });
    assert.equal(noOp.status, 200);
    const noOpBody = noOp.body as unknown as SelectiveRerunResponse;
    assert.equal(noOpBody.reexecutedCount, 0);
    assert.equal(noOpBody.reusedCount, 3);
    assert.equal(noOpBody.verifierConclusion, null);
    assert.equal(providerCalls.length, 0);

    // 3. Disputing `disputed-worker` re-runs ONLY disputed-worker -> downstream-reviewer -> verifier (3 calls).
    const rerunRes = await invokeHandler(handleSelectiveRerunTeam, {
      uid: ownerId,
      params: { conversationId: conversation.id },
      body: {
        teamPresetId: team.id,
        parentRunId,
        disputedMemberIds: ["disputed-worker"],
        instruction: "Verify cross-owner isolation on every route.",
        model: "gpt-6.2-sol",
      },
    });
    assert.equal(rerunRes.status, 200, JSON.stringify(rerunRes.body));
    const data = rerunRes.body as unknown as SelectiveRerunResponse;

    assert.equal(
      providerCalls.length,
      3,
      "Expected exactly 3 provider calls (worker + downstream + verifier)"
    );
    assert.equal(data.reexecutedCount, 2);
    assert.equal(data.reusedCount, 1);
    assert.deepEqual(
      data.rerunMembers.map((m) => m.memberId),
      ["disputed-worker", "downstream-reviewer"]
    );
    assert.deepEqual(
      data.reusedMembers.map((m) => m.memberId),
      ["settled-sibling"]
    );

    // Settled sibling preserved untouched and unbilled.
    const settled = data.reusedMembers[0]!;
    assert.equal(settled.subagentId, "sub-settled-1");
    assert.equal(settled.summary, "Settled baseline finding: market steady.");
    assert.deepEqual(settled.usage, { inputTokens: 100, outputTokens: 50, totalTokens: 150 });
    assert.equal(settled.estimatedCostUsd, 0.0012);

    // Verify BYOK routing per provider & fresh upstream output passed into downstream prompt.
    assert.ok(providerCalls[0]!.url.startsWith("https://93.184.216.35"));
    assert.equal(providerCalls[0]!.anthropicKey, "sk-ant-owner-key-987654");

    assert.ok(providerCalls[1]!.url.startsWith("https://93.184.216.34"));
    assert.equal(providerCalls[1]!.authHeader, "Bearer sk-openai-owner-key-123456");
    assert.equal(providerCalls[1]!.body["model"], "ft:custom-compliance-v1");
    const downstreamPromptText = JSON.stringify(providerCalls[1]!.body["messages"]);
    assert.ok(
      downstreamPromptText.includes("Fresh security audit: verified strict owner scoping."),
      "Downstream member must receive the freshly re-executed upstream output"
    );

    // Custom unpriced model stays unpriced.
    const downstreamResult = data.rerunMembers[1]!;
    assert.equal(downstreamResult.pricingStatus, "unpriced");
    assert.equal(downstreamResult.estimatedCostUsd, undefined);

    // Verifier conclusion call ran with lead model and combined fresh + settled outputs.
    assert.ok(providerCalls[2]!.url.startsWith("https://93.184.216.34"));
    assert.ok(data.verifierConclusion?.includes("Verified team conclusion"));

    // Persisted runs: settled sibling has no new rerun row; re-run rows link via parentAgentId; no secret or lease leaks.
    const persisted = await subagentRepo.listByParentRun(ownerId, parentRunId);
    const settledRows = persisted.filter((r) => r.metadata.teamMemberId === "settled-sibling");
    assert.equal(settledRows.length, 1);
    const rerunRows = persisted.filter((r) => r.id.startsWith("rerun-"));
    assert.equal(rerunRows.length, 2);
    const serialized = JSON.stringify({ data, persisted });
    assert.equal(serialized.includes("sk-ant-owner-key-987654"), false);
    assert.equal(serialized.includes("sk-openai-owner-key-123456"), false);
    assert.equal(serialized.includes("workerId"), false);
    assert.equal(serialized.includes("heartbeatAt"), false);
    assert.equal(serialized.includes("leaseExpiresAt"), false);
    assert.equal(serialized.includes("basePath"), false);

    // 4. Missing key during re-run fails pre-flight with 401 MISSING_API_KEY and zero provider calls.
    providerCalls.length = 0;
    await deleteProviderCredential(ownerId, "anthropic");
    const missingKeyRes = await invokeHandler(handleSelectiveRerunTeam, {
      uid: ownerId,
      params: { conversationId: conversation.id },
      body: {
        teamPresetId: team.id,
        parentRunId,
        disputedMemberIds: ["disputed-worker"],
        model: "gpt-6.2-sol",
      },
    });
    assert.equal(missingKeyRes.status, 401);
    assert.match(String(missingKeyRes.body["error"] ?? ""), /MISSING_API_KEY:anthropic/);
    assert.equal(providerCalls.length, 0, "Missing BYOK key must fail before any provider call");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("selective re-run is refused while a team member's latest run is still queued or running", async () => {
  const preset = makePreset([
    { id: "live-a", name: "Live A", role: "Live Analyst", typeName: "research", objective: "Read" },
    {
      id: "failed-b",
      name: "Failed B",
      role: "Failed Analyst",
      typeName: "research",
      objective: "Read",
    },
  ]);
  const plan = computeSelectiveRerunPlan(preset, [
    makePriorRun({ id: "run-live", role: "Live Analyst", status: "running" }),
    makePriorRun({ id: "run-failed", role: "Failed Analyst", status: "failed" }),
  ]);
  assert.deepEqual(plan.activeMemberIds, ["live-a"]);
  assert.deepEqual(
    plan.rerunOrder.map((entry) => entry.member.id),
    ["failed-b"],
    "A live run is never treated as failed"
  );

  const ownerId = "owner-selective-live";
  const conversation = await new ConversationRepository().create(
    ownerId,
    "Live run",
    "gpt-6.2-sol"
  );
  const team = await new TeamPresetRepository().create(ownerId, {
    name: "Live Team",
    description: "",
    projectId: null,
    members: [
      {
        id: "live-a",
        name: "Live A",
        role: "Live Analyst",
        typeName: "research",
        objective: "Read",
      },
    ],
  });
  const now = Date.now();
  await new SubagentRunRepository().upsertRun(ownerId, {
    id: "sub-live-1",
    conversationId: conversation.id,
    parentRunId: "run-live-parent",
    role: "Live Analyst",
    typeName: "research",
    objective: "Read",
    status: "running",
    startedAt: now - 1000,
    updatedAt: now,
    metadata: { teamMemberId: "live-a" },
  });

  const prevFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new Error("No provider call may happen while a member is still running.");
  }) as typeof fetch;
  try {
    const result = await invokeHandler(handleSelectiveRerunTeam, {
      uid: ownerId,
      params: { conversationId: conversation.id },
      body: {
        teamPresetId: team.id,
        parentRunId: "run-live-parent",
        disputedMemberIds: ["live-a"],
      },
    });
    assert.equal(result.status, 409);
    assert.match(String(result.body["error"]), /still running: live-a/);
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test("selective re-run refuses specialists that need an approval with 400 and zero provider calls, while allowing settled ones", async () => {
  const ownerId = "owner-selective-tools";
  await saveProviderCredential(ownerId, "openai", {
    apiKey: "sk-openai-tools-key-123456",
    baseUrl: "https://93.184.216.34/v1",
  });

  const conversation = await new ConversationRepository().create(
    ownerId,
    "Tool specialist refusal",
    "gpt-6.2-sol"
  );
  const team = await new TeamPresetRepository().create(ownerId, {
    name: "Mixed Tool & Context Team",
    description: "",
    projectId: null,
    members: [
      {
        id: "impl-worker",
        name: "Code Implementer",
        role: "Implementer",
        typeName: "implementer",
        objective: "Edit workspace files",
        providerId: "openai",
        modelId: "gpt-6.2-sol",
      },
      {
        id: "browser-worker",
        name: "Page Tester",
        role: "Page Tester",
        typeName: "browser",
        objective: "Click through the page",
        providerId: "openai",
        modelId: "gpt-6.2-sol",
      },
      {
        id: "research-worker",
        name: "Context Analyst",
        role: "Context Analyst",
        typeName: "research",
        objective: "Analyze findings",
        providerId: "openai",
        modelId: "gpt-6.2-sol",
      },
    ],
  });

  const parentRunId = "run-tool-guard-1";
  const now = Date.now();
  const repo = new SubagentRunRepository();
  for (const [id, memberId, role, typeName] of [
    ["sub-impl-1", "impl-worker", "Implementer", "implementer"],
    ["sub-browser-1", "browser-worker", "Page Tester", "browser"],
    ["sub-res-1", "research-worker", "Context Analyst", "research"],
  ] as const) {
    await repo.upsertRun(ownerId, {
      id,
      conversationId: conversation.id,
      parentRunId,
      role,
      typeName,
      objective: "Done",
      status: "completed",
      summary: `Settled ${role}`,
      startedAt: now - 2000,
      updatedAt: now - 1000,
      finishedAt: now - 1000,
      metadata: { teamPresetId: team.id, teamMemberId: memberId },
    });
  }

  const prevFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = alsoServingResponsesApi(async (_input, init) => {
    fetchCalls += 1;
    const parsed = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    return new Response(
      JSON.stringify({
        id: "chatcmpl-tool-test",
        object: "chat.completion",
        model: String(parsed.model ?? "gpt-6.2-sol"),
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: "Updated context analysis." },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 50, completion_tokens: 20, total_tokens: 70 },
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  });

  try {
    // 1. Disputing implementer + browser must return 400 naming both and make 0 provider calls.
    const refused = await invokeHandler(handleSelectiveRerunTeam, {
      uid: ownerId,
      params: { conversationId: conversation.id },
      body: {
        teamPresetId: team.id,
        parentRunId,
        disputedMemberIds: ["impl-worker", "browser-worker"],
      },
    });
    assert.equal(refused.status, 400);
    const errMsg = String(refused.body["error"] ?? "");
    assert.match(errMsg, /"Code Implementer" \(impl-worker, type: implementer\)/);
    assert.match(errMsg, /"Page Tester" \(browser-worker, type: browser\)/);
    assert.equal(
      fetchCalls,
      0,
      "Specialists that need an approval must be refused before any provider call"
    );

    // 2. Disputing only the research sibling succeeds while the settled others are preserved.
    const allowed = await invokeHandler(handleSelectiveRerunTeam, {
      uid: ownerId,
      params: { conversationId: conversation.id },
      body: {
        teamPresetId: team.id,
        parentRunId,
        disputedMemberIds: ["research-worker"],
        model: "gpt-6.2-sol",
      },
    });
    assert.equal(allowed.status, 200, JSON.stringify(allowed.body));
    assert.equal(fetchCalls, 2, "Only research-worker + verifier should run");
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test("selective re-run enforces hard-dollar mode pre-flight (0 calls on unpriced model) and stops when spend bounds are exceeded", async () => {
  const ownerId = "owner-selective-budget";
  await saveProviderCredential(ownerId, "openai", {
    apiKey: "sk-openai-budget-key-123456",
    baseUrl: "https://93.184.216.34/v1",
  });

  const conversation = await new ConversationRepository().create(
    ownerId,
    "Budget enforcement test",
    "gpt-6.2-sol"
  );
  const team = await new TeamPresetRepository().create(ownerId, {
    name: "Budgeted Selective Team",
    description: "",
    projectId: null,
    members: [
      {
        id: "member-priced",
        name: "Priced Analyst",
        role: "Priced Analyst",
        typeName: "research",
        objective: "First step",
        providerId: "openai",
        modelId: "gpt-6.2-sol",
      },
      {
        id: "member-custom",
        name: "Custom Unpriced Reviewer",
        role: "Custom Reviewer",
        typeName: "planner",
        objective: "Downstream step",
        providerId: "openai",
        modelId: "custom-model",
        customModel: "ft:unpriced-reviewer-v1",
        handoffFrom: ["member-priced"],
      },
    ],
  });

  const parentRunId = "run-budget-1";
  const now = Date.now();
  const repo = new SubagentRunRepository();
  await repo.upsertRun(ownerId, {
    id: "sub-priced-1",
    conversationId: conversation.id,
    parentRunId,
    role: "Priced Analyst",
    typeName: "research",
    objective: "First step",
    status: "completed",
    summary: "Initial priced output",
    startedAt: now - 3000,
    updatedAt: now - 2000,
    finishedAt: now - 2000,
    metadata: { teamPresetId: team.id, teamMemberId: "member-priced" },
  });
  await repo.upsertRun(ownerId, {
    id: "sub-custom-1",
    conversationId: conversation.id,
    parentRunId,
    role: "Custom Reviewer",
    typeName: "planner",
    objective: "Downstream step",
    status: "completed",
    summary: "Initial custom output",
    startedAt: now - 2000,
    updatedAt: now - 1000,
    finishedAt: now - 1000,
    metadata: { teamPresetId: team.id, teamMemberId: "member-custom" },
  });

  const prevFetch = globalThis.fetch;
  const prevHardDollar = process.env["SWARM_HARD_DOLLAR_MODE"];
  const prevMaxTokens = process.env["SWARM_MAX_RUN_TOKENS"];
  const prevMaxCost = process.env["SWARM_MAX_RUN_COST_USD"];

  let fetchCalls = 0;
  globalThis.fetch = alsoServingResponsesApi(async (_input, init) => {
    fetchCalls += 1;
    const parsed = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    return new Response(
      JSON.stringify({
        id: `chatcmpl-budget-${fetchCalls}`,
        object: "chat.completion",
        model: String(parsed.model ?? "gpt-6.2-sol"),
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: `Call ${fetchCalls} response` },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 300, completion_tokens: 200, total_tokens: 500 },
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  });

  try {
    // 1. Hard-dollar mode refuses unpriced downstream member BEFORE the first provider call (0 calls).
    process.env["SWARM_HARD_DOLLAR_MODE"] = "true";
    delete process.env["SWARM_MAX_RUN_TOKENS"];
    delete process.env["SWARM_MAX_RUN_COST_USD"];
    fetchCalls = 0;
    const hardDollarRes = await invokeHandler(handleSelectiveRerunTeam, {
      uid: ownerId,
      params: { conversationId: conversation.id },
      body: {
        teamPresetId: team.id,
        parentRunId,
        disputedMemberIds: ["member-priced"],
        model: "gpt-6.2-sol",
      },
    });
    assert.equal(hardDollarRes.status, 400);
    assert.match(String(hardDollarRes.body["error"] ?? ""), /Hard-dollar budget mode stopped/);
    assert.equal(
      fetchCalls,
      0,
      "Hard-dollar unpriced refusal must happen before any provider call"
    );

    // 2. Providing a rate bound in hard-dollar mode allows execution and prices the custom member.
    const plan = computeSelectiveRerunPlan(team, await repo.listByParentRun(ownerId, parentRunId), [
      "member-priced",
    ]);
    const boundedRes = await executeSelectiveRerun({
      userId: ownerId,
      conversationId: conversation.id,
      parentRunId,
      teamPreset: team,
      plan,
      routesByMemberId: new Map([
        [
          "member-priced",
          {
            memberId: "member-priced",
            name: "Priced Analyst",
            typeName: "research",
            role: "Priced Analyst",
            providerId: "openai",
            catalogModelId: "gpt-6.2-sol",
            upstreamModelId: "gpt-6.2-sol",
            apiKey: "sk-openai-budget-key-123456",
            baseUrl: "https://93.184.216.34/v1",
            inheritedParent: false,
          },
        ],
        [
          "member-custom",
          {
            memberId: "member-custom",
            name: "Custom Unpriced Reviewer",
            typeName: "planner",
            role: "Custom Reviewer",
            providerId: "openai",
            upstreamModelId: "ft:unpriced-reviewer-v1",
            apiKey: "sk-openai-budget-key-123456",
            baseUrl: "https://93.184.216.34/v1",
            inheritedParent: false,
          },
        ],
      ]),
      leadModel: {
        modelId: "gpt-6.2-sol",
        apiKey: "sk-openai-budget-key-123456",
        baseUrl: "https://93.184.216.34/v1",
      },
      loadAccess: async () => ({ userId: ownerId, workspaceDir: tempDir, userTexts: [] }),
      finishBy: Date.now() + 60_000,
      signal: AbortSignal.timeout(60_000),
      subagentRunRepository: repo,
      budget: {
        hardDollarMode: true,
        requestUnknownRateBound: () => ({ inputUsdPerMillion: 5, outputUsdPerMillion: 15 }),
      },
    });
    assert.equal(fetchCalls, 3);
    assert.equal(boundedRes.rerunMembers[1]?.pricingStatus, "estimated");
    assert.ok((boundedRes.rerunMembers[1]?.estimatedCostUsd ?? 0) > 0);

    // 3. Running total exceeding SWARM_MAX_RUN_TOKENS stops immediately after member 1 (1 call, no downstream/verifier).
    delete process.env["SWARM_HARD_DOLLAR_MODE"];
    process.env["SWARM_MAX_RUN_TOKENS"] = "400";
    delete process.env["SWARM_MAX_RUN_COST_USD"];
    fetchCalls = 0;
    const tokenCapRes = await invokeHandler(handleSelectiveRerunTeam, {
      uid: ownerId,
      params: { conversationId: conversation.id },
      body: {
        teamPresetId: team.id,
        parentRunId,
        disputedMemberIds: ["member-priced"],
        model: "gpt-6.2-sol",
      },
    });
    assert.equal(tokenCapRes.status, 400);
    assert.match(String(tokenCapRes.body["error"] ?? ""), /Run budget limit reached/);
    assert.equal(
      fetchCalls,
      1,
      "Execution must stop after the first call pushes total tokens over SWARM_MAX_RUN_TOKENS"
    );

    // 4. Running total exceeding SWARM_MAX_RUN_COST_USD stops immediately after member 1 (1 call).
    delete process.env["SWARM_MAX_RUN_TOKENS"];
    process.env["SWARM_MAX_RUN_COST_USD"] = "0.0001";
    fetchCalls = 0;
    const costCapRes = await invokeHandler(handleSelectiveRerunTeam, {
      uid: ownerId,
      params: { conversationId: conversation.id },
      body: {
        teamPresetId: team.id,
        parentRunId,
        disputedMemberIds: ["member-priced"],
        model: "gpt-6.2-sol",
      },
    });
    assert.equal(costCapRes.status, 400);
    assert.match(String(costCapRes.body["error"] ?? ""), /Run budget limit reached/);
    assert.equal(
      fetchCalls,
      1,
      "Execution must stop after the first call pushes total cost over SWARM_MAX_RUN_COST_USD"
    );
  } finally {
    globalThis.fetch = prevFetch;
    if (prevHardDollar === undefined) delete process.env["SWARM_HARD_DOLLAR_MODE"];
    else process.env["SWARM_HARD_DOLLAR_MODE"] = prevHardDollar;
    if (prevMaxTokens === undefined) delete process.env["SWARM_MAX_RUN_TOKENS"];
    else process.env["SWARM_MAX_RUN_TOKENS"] = prevMaxTokens;
    if (prevMaxCost === undefined) delete process.env["SWARM_MAX_RUN_COST_USD"];
    else process.env["SWARM_MAX_RUN_COST_USD"] = prevMaxCost;
  }
});

test("a helper of a member, or a reply to the user, is never taken for a team member", () => {
  const preset = makePreset([
    { id: "auditor", name: "Auditor", role: "Auditor", typeName: "research", objective: "Audit" },
  ]);
  const { rerunOrder } = computeSelectiveRerunPlan(preset, [
    makePriorRun({ id: "sub-1", role: "Auditor", status: "failed", updatedAt: 1 }),
    makePriorRun({
      id: "sub-2",
      role: "Auditor",
      status: "completed",
      parentAgentId: "sub-1",
      updatedAt: 2,
    }),
    makePriorRun({
      id: "followup-1",
      role: "Auditor",
      status: "completed",
      parentAgentId: "sub-1",
      updatedAt: 3,
    }),
  ]);
  assert.deepEqual(
    rerunOrder.map(({ previousRun, reason }) => [previousRun?.id, reason]),
    [["sub-1", "failed"]]
  );
});

/** A saved chat with a team, whose models say `replies`, one a turn. */
async function openTeamChat(
  context: TestContext,
  members: TeamPreset["members"],
  replies: ScriptedReply[]
) {
  const owner = `owner-${randomUUID()}`;
  await saveProviderCredential(owner, "anthropic", {
    apiKey: "sk-ant-fixture-only-token",
    baseUrl: "https://93.184.216.35/v1",
  });
  const { id: conversationId } = await new ConversationRepository().create(
    owner,
    "Team",
    "claude-sonnet-5.5"
  );
  const { id: teamPresetId } = await new TeamPresetRepository().create(owner, {
    name: "Team",
    description: "",
    projectId: null,
    members,
  });
  const requests: string[] = [];
  context.mock.method(globalThis, "fetch", async (_url: unknown, init?: RequestInit) => {
    requests.push(String(init?.body));
    const reply = replies[requests.length - 1]!;
    return scriptedClaudeResponse(requests.length, reply, { stream: false });
  });
  const rerun = (disputed: string) =>
    invokeHandler(handleSelectiveRerunTeam, {
      uid: owner,
      params: { conversationId },
      body: {
        teamPresetId,
        parentRunId: "run-1",
        disputedMemberIds: [disputed],
        model: "claude-sonnet-5.5",
      },
    });
  return { owner, conversationId, requests, rerun };
}

test("a member that runs again reads for itself, and is the one to continue afterwards", async (context) => {
  const { owner, conversationId, requests, rerun } = await openTeamChat(
    context,
    [
      {
        id: "reader",
        name: "Reader",
        role: "Reader",
        typeName: "repo-reader",
        objective: "How long is the notice?",
      },
    ],
    [
      { calls: [{ name: "read_file", input: { path: "terms.md" } }] },
      { text: "Two weeks (terms.md:1)." },
      { text: "The notice is two weeks." },
    ]
  );
  const { workspaceDir } = conversationSandboxDirs(conversationId);
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.writeFileSync(path.join(workspaceDir, "terms.md"), "Cancel within two weeks.\n");
  const runs = new SubagentRunRepository();
  await runs.upsertRun(owner, {
    id: `sub-${owner}`,
    conversationId,
    parentRunId: "run-1",
    role: "Reader",
    typeName: "repo-reader",
    status: "completed",
    summary: "One month.",
  });

  const { status, body } = await rerun("reader");
  assert.equal(status, 200, JSON.stringify(body));
  const { rerunMembers, verifierConclusion } = body as unknown as SelectiveRerunResponse;
  assert.match(requests[1]!, /Cancel within two weeks/);
  assert.equal(
    rerunMembers[0]!.summary,
    "Two weeks (terms.md:1).\n\n[Citation check: 1/1 citations verified.]"
  );
  assert.equal(verifierConclusion, "The notice is two weeks.");

  const rerunId = rerunMembers[0]!.subagentId!;
  const attempts = await runs.listAttempts(owner, conversationId, `sub-${owner}`);
  assert.deepEqual(
    attempts.map(({ id, toolEvents }) => [id, toolEvents.map(({ toolName }) => toolName)]),
    [
      [`sub-${owner}`, []],
      [rerunId, ["read_file"]],
    ]
  );
  const earlier = findEarlierAgents(await runs.listByConversation(owner, conversationId));
  assert.deepEqual(
    earlier.map(({ run }) => run.id),
    [rerunId]
  );

  // What it used counts, so a monthly limit that is reached stops the next one.
  const usage = new UsageBudgetRepository();
  const { totalRuns, totalOutputTokens } = await usage.getUsageSummary(owner);
  assert.deepEqual([totalRuns, totalOutputTokens], [1, requests.length]);
  await usage.recordUsageEvent(owner, {
    source: "chat",
    modelId: "claude-sonnet-5.5",
    providerId: "anthropic",
    inputTokens: 1,
    outputTokens: 1,
    estimatedCostUsd: 2,
  });
  await usage.setBudget(owner, {
    monthlyBudgetUsd: 1,
    alertThresholdPct: 80,
    hardCapEnabled: true,
  });
  const refused = await rerun("reader");
  assert.equal(refused.status, 402);
  assert.match(String(refused.body["error"]), /monthly budget that you set/);
  assert.equal(requests.length, 3);
});

test("a member that runs again gets the whole reports it builds on", async (context) => {
  const member = (id: string, handoffFrom: string[] = []): TeamPreset["members"][number] => ({
    id,
    name: id,
    role: id,
    typeName: "research",
    objective: `Task of ${id}`,
    handoffFrom,
  });
  const { owner, conversationId, requests, rerun } = await openTeamChat(
    context,
    [member("facts"), member("writer", ["facts"])],
    [{ text: "Rewritten." }, { text: "Conclusion." }]
  );
  // The summary of a run holds the first 2,000 characters.
  const report = `Facts. ${"More. ".repeat(500)}The last fact.`;
  await new SubagentRunRepository().upsertRun(owner, {
    id: `facts-${owner}`,
    conversationId,
    parentRunId: "run-1",
    role: "facts",
    typeName: "research",
    status: "completed",
    summary: report.slice(0, 2_000),
    messages: [
      { role: "user", content: "Task of facts" },
      { role: "assistant", content: report },
    ],
  });
  const { status, body } = await rerun("writer");
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(requests.length, 2);
  for (const request of requests) assert.match(request, /Facts\..*The last fact\./);
});

test("a member that went on in a later answer keeps what it reported in this one", async (context) => {
  const member = (id: string): TeamPreset["members"][number] => ({
    id,
    name: id,
    role: id,
    typeName: "research",
    objective: `Task of ${id}`,
  });
  const { owner, conversationId, requests, rerun } = await openTeamChat(
    context,
    [member("pricing"), member("limits")],
    [{ text: "10 euros." }, { text: "10 euros, at most 5 users." }]
  );
  const agent = (id: string, summary: string) => ({
    id: `${id}-${owner}`,
    name: id,
    role: "research",
    objective: `Task of ${id}`,
    status: "completed",
    summary,
  });
  const agents = [agent("pricing", "9 euros."), agent("limits", "At most 5 users.")];
  await new ConversationRepository().appendMessage(owner, conversationId, {
    role: "assistant",
    content: "Answer",
    status: "complete",
    metadata: { swarmState: { swarmId: "run-1", agents, messages: [], toolEvents: [] } },
  });
  const runs = new SubagentRunRepository();
  for (const { id, name, summary } of agents) {
    const isContinued = name === "limits";
    await runs.upsertRun(owner, {
      id,
      conversationId,
      parentRunId: isContinued ? "run-2" : "run-1",
      role: name,
      typeName: "research",
      status: "completed",
      summary: isContinued ? "The limit was raised in May." : summary,
    });
  }

  const { status, body } = await rerun("pricing");
  assert.equal(status, 200, JSON.stringify(body));
  const { rerunMembers, reusedMembers } = body as unknown as SelectiveRerunResponse;
  assert.deepEqual(
    [...rerunMembers, ...reusedMembers].map(({ memberId, action, summary }) => [
      memberId,
      action,
      summary,
    ]),
    [
      ["pricing", "rerun", "10 euros."],
      ["limits", "reused", "At most 5 users."],
    ]
  );
  assert.equal(requests.length, 2);
});
