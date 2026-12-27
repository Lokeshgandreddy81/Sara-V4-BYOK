import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type {
  ChatAgentToolEvent,
  ChatPermissionRequest,
  ChatProgressEvent,
} from "@charan-interiors/contracts";
import type { Request, Response } from "express";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { initSandbox } from "../../../platform/sandbox/sandboxManager.js";
import { setSkillRepository } from "../../skills/application/skillRepositoryProvider.js";
import { SkillRepository } from "../../skills/repositories/skillRepository.js";
import { handleResolvePermission } from "../http/chat.controller.js";
import { SubagentRunRepository } from "../repositories/subagentRunRepository.js";
import { COMPACT_ADAPTIVE_UI_INDEX } from "./adaptiveUiCatalogTool.js";
import {
  ADAPTIVE_INTELLIGENT_UI_INSTRUCTION,
  buildCompositeSystemInstruction,
  processChatStream,
} from "./chat.service.js";
import {
  deriveSpecialistBudgetLimits,
  runDynamicLeadOrchestrator,
  type DynamicLeadTelemetry,
} from "./dynamicLeadOrchestrator.js";
import { createSubagentToolCoordinator } from "./subagentExecutor.js";
import { SwarmBudgetClock } from "./swarmBudgetClock.js";
import { createSwarmToolSession, SWARM_TOOL_SESSION_LIMITS } from "./swarmToolSession.js";
import type { SwarmToolTurnAdapter } from "./swarmToolTurnAdapter.js";
import { SwarmToolCoalescer, type SwarmToolDefinition } from "./swarmWorkspaceTools.js";
import { classifyToolAction, resolveRunPermission } from "./toolPermissionGate.js";

function createDynamicLeadTelemetry(): DynamicLeadTelemetry {
  return {
    leadTurns: 0,
    dynamicSpawns: 0,
    waitCalls: 0,
    interleavedLeadToolCalls: 0,
    totalModelCalls: 0,
    usage: {
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      callsWithUsage: 0,
      callsMissingUsage: 0,
    },
    tools: {
      callsAttempted: 0,
      callsSucceeded: 0,
      callsEmpty: 0,
      callsFailed: 0,
      callsAborted: 0,
      coalescedHits: 0,
      toolElapsedTotalMs: 0,
    },
  };
}

function anthropicSseResponse(events: Array<{ event: string; data: unknown }>): string {
  return events
    .map((entry) => `event: ${entry.event}\ndata: ${JSON.stringify(entry.data)}\n\n`)
    .join("");
}

function createMockControllerReq(options: {
  params?: Record<string, string>;
  body?: unknown;
  headers?: Record<string, string>;
  userId?: string;
}): Request {
  const headers = Object.fromEntries(
    Object.entries(options.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])
  );
  return {
    params: options.params ?? {},
    query: {},
    body: options.body,
    headers,
    get(name: string) {
      return headers[name.toLowerCase()];
    },
    ...(options.userId ? { principal: { uid: options.userId } } : {}),
  } as unknown as Request;
}

function createMockControllerRes() {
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

test("processChatStream streams live tokens during tool execution without duplicating finalText, runs Edit/Glob/load_ui_schema, and shrinks prompt in progressive mode", async (t) => {
  const fullPrompt = buildCompositeSystemInstruction({
    enrichedSystemInstruction: "Base instruction",
    adaptiveUiEnabled: true,
    adaptiveUiMode: "full",
  });
  const progressivePrompt = buildCompositeSystemInstruction({
    enrichedSystemInstruction: "Base instruction",
    adaptiveUiEnabled: true,
    adaptiveUiMode: "progressive",
  });
  assert.ok(fullPrompt.includes(ADAPTIVE_INTELLIGENT_UI_INSTRUCTION));
  assert.ok(progressivePrompt.includes(COMPACT_ADAPTIVE_UI_INDEX));
  assert.ok(
    progressivePrompt.length < fullPrompt.length - 5_000,
    `Expected progressive prompt (${progressivePrompt.length}) to be much smaller than full (${fullPrompt.length})`
  );

  const db = openChatDatabase(":memory:");
  const repo = new SkillRepository(db);
  setSkillRepository(repo);

  const prevSandboxDir = process.env["SANDBOX_BASE_DIR"];
  const prevEnv = {
    INTELLIGENT_UI_ADAPTIVE: process.env["INTELLIGENT_UI_ADAPTIVE"],
    INTELLIGENT_UI_ADAPTIVE_USER_IDS: process.env["INTELLIGENT_UI_ADAPTIVE_USER_IDS"],
    INTELLIGENT_UI_ADAPTIVE_PROVIDERS: process.env["INTELLIGENT_UI_ADAPTIVE_PROVIDERS"],
    INTELLIGENT_UI_ADAPTIVE_MODELS: process.env["INTELLIGENT_UI_ADAPTIVE_MODELS"],
  };
  const sandboxBase = await fs.mkdtemp(path.join(os.tmpdir(), "m6a-stream-tools-"));
  process.env["SANDBOX_BASE_DIR"] = sandboxBase;
  process.env["INTELLIGENT_UI_ADAPTIVE"] = "true";
  process.env["INTELLIGENT_UI_ADAPTIVE_USER_IDS"] = "m6a-stream-user";
  process.env["INTELLIGENT_UI_ADAPTIVE_PROVIDERS"] = "anthropic";
  process.env["INTELLIGENT_UI_ADAPTIVE_MODELS"] = "anthropic:claude-sonnet-5.5";

  const conversationId = "conv-m6a-stream-tools";
  const sandboxPaths = initSandbox(conversationId, []);
  await fs.mkdir(path.join(sandboxPaths.workspaceDir, "src"), { recursive: true });
  const targetConfigPath = path.join(sandboxPaths.workspaceDir, "src", "config.ts");
  await fs.writeFile(targetConfigPath, 'export const mode = "draft";\n', "utf8");

  const capturedSystems: string[] = [];
  const capturedToolNames: string[][] = [];
  const capturedHistories: Array<Array<{ role: string; content: unknown }>> = [];
  const deltasDuringTurn1: string[] = [];
  const streamedDeltas: string[] = [];
  let turnNumber = 0;

  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    turnNumber += 1;
    const rawSystem = body["system"];
    capturedSystems.push(
      typeof rawSystem === "string"
        ? rawSystem
        : Array.isArray(rawSystem)
          ? rawSystem
              .map((block) =>
                block && typeof block === "object" && "text" in block
                  ? String((block as { text?: unknown }).text ?? "")
                  : ""
              )
              .join("\n")
          : ""
    );
    const tools = Array.isArray(body["tools"])
      ? (body["tools"] as Array<{ name?: string }>).map((tool) => String(tool.name ?? ""))
      : [];
    capturedToolNames.push(tools);
    const msgs = Array.isArray(body["messages"])
      ? (body["messages"] as Array<{ role: string; content: unknown }>)
      : [];
    capturedHistories.push(msgs);

    if (turnNumber === 1) {
      return new Response(
        anthropicSseResponse([
          {
            event: "message_start",
            data: {
              type: "message_start",
              message: { usage: { input_tokens: 40, output_tokens: 0 } },
            },
          },
          {
            event: "content_block_start",
            data: {
              type: "content_block_start",
              index: 0,
              content_block: { type: "text", text: "" },
            },
          },
          {
            event: "content_block_delta",
            data: {
              type: "content_block_delta",
              index: 0,
              delta: { type: "text_delta", text: "Scanning workspace... " },
            },
          },
          { event: "content_block_stop", data: { type: "content_block_stop", index: 0 } },
          {
            event: "content_block_start",
            data: {
              type: "content_block_start",
              index: 1,
              content_block: { type: "tool_use", id: "tool-glob-1", name: "Glob" },
            },
          },
          {
            event: "content_block_delta",
            data: {
              type: "content_block_delta",
              index: 1,
              delta: { type: "input_json_delta", partial_json: '{"pattern":"**/*.ts"}' },
            },
          },
          { event: "content_block_stop", data: { type: "content_block_stop", index: 1 } },
          {
            event: "content_block_start",
            data: {
              type: "content_block_start",
              index: 2,
              content_block: { type: "tool_use", id: "tool-ui-1", name: "load_ui_schema" },
            },
          },
          {
            event: "content_block_delta",
            data: {
              type: "content_block_delta",
              index: 2,
              delta: { type: "input_json_delta", partial_json: '{"formats":["composite"]}' },
            },
          },
          { event: "content_block_stop", data: { type: "content_block_stop", index: 2 } },
          {
            event: "message_delta",
            data: {
              type: "message_delta",
              delta: { stop_reason: "tool_use" },
              usage: { output_tokens: 12 },
            },
          },
        ]),
        { status: 200, headers: { "Content-Type": "text/event-stream" } }
      );
    }

    if (turnNumber === 2) {
      // Confirm Turn 1 text already streamed live before Turn 2 even ran.
      deltasDuringTurn1.push(...streamedDeltas);
      return new Response(
        anthropicSseResponse([
          {
            event: "content_block_start",
            data: {
              type: "content_block_start",
              index: 0,
              content_block: { type: "tool_use", id: "tool-edit-1", name: "Edit" },
            },
          },
          {
            event: "content_block_delta",
            data: {
              type: "content_block_delta",
              index: 0,
              delta: {
                type: "input_json_delta",
                partial_json: JSON.stringify({
                  path: "src/config.ts",
                  oldString: '"draft"',
                  newString: '"published"',
                }),
              },
            },
          },
          { event: "content_block_stop", data: { type: "content_block_stop", index: 0 } },
          {
            event: "message_delta",
            data: {
              type: "message_delta",
              delta: { stop_reason: "tool_use" },
              usage: { output_tokens: 10 },
            },
          },
        ]),
        { status: 200, headers: { "Content-Type": "text/event-stream" } }
      );
    }

    return new Response(
      anthropicSseResponse([
        {
          event: "content_block_start",
          data: {
            type: "content_block_start",
            index: 0,
            content_block: { type: "text", text: "" },
          },
        },
        {
          event: "content_block_delta",
          data: {
            type: "content_block_delta",
            index: 0,
            delta: { type: "text_delta", text: "Updated config to published." },
          },
        },
        { event: "content_block_stop", data: { type: "content_block_stop", index: 0 } },
        {
          event: "message_delta",
          data: {
            type: "message_delta",
            delta: { stop_reason: "end_turn" },
            usage: { output_tokens: 8 },
          },
        },
      ]),
      { status: 200, headers: { "Content-Type": "text/event-stream" } }
    );
  });

  try {
    const progressEvents: ChatProgressEvent[] = [];
    const toolEvents: ChatAgentToolEvent[] = [];

    const result = await processChatStream(
      {
        model: "claude-sonnet-5.5",
        conversationId,
        swarmMode: "off",
        messages: [
          { role: "user", content: "Find ts files, load composite UI schema, and publish config." },
        ],
      },
      {
        userId: "m6a-stream-user",
        permissionMode: "auto",
        injectedApiKey: "sk-ant-fixture",
        injectedBaseUrl: "https://1.1.1.1/v1",
        onProgress: (ev) => progressEvents.push(ev),
        onToolEvent: (ev) => toolEvents.push(ev),
      },
      (delta) => streamedDeltas.push(delta)
    );

    assert.equal(turnNumber, 3);
    assert.deepEqual(deltasDuringTurn1, ["Scanning workspace... "]);
    assert.equal(streamedDeltas.join(""), "Scanning workspace... \n\nUpdated config to published.");
    assert.equal(result.content, "Scanning workspace... \n\nUpdated config to published.");

    assert.ok(capturedSystems[0]?.includes(COMPACT_ADAPTIVE_UI_INDEX));
    assert.equal(capturedSystems[0]?.includes("Sara OpenUI Lang 1.1 subset"), false);
    assert.ok(capturedToolNames[0]?.includes("Glob"));
    assert.ok(capturedToolNames[0]?.includes("Edit"));
    assert.ok(capturedToolNames[0]?.includes("load_ui_schema"));

    // Verify Glob & load_ui_schema outputs fed into Turn 2 history
    const turn2ToolResults = JSON.stringify(capturedHistories[1]);
    assert.match(turn2ToolResults, /src\/config\.ts/);
    assert.match(turn2ToolResults, /sara-ui:composite/);

    // Verify Edit modified disk file cleanly
    const updatedFile = await fs.readFile(targetConfigPath, "utf8");
    assert.equal(updatedFile, 'export const mode = "published";\n');

    // Verify live tool activity progress events + onToolEvent callback
    const toolActivities = progressEvents.filter(
      (ev): ev is Extract<ChatProgressEvent, { type: "activity" }> =>
        ev.type === "activity" && ev.kind === "tool"
    );
    assert.ok(toolActivities.some((ev) => ev.status === "active"));
    assert.ok(toolActivities.some((ev) => ev.status === "completed"));
    assert.ok(toolEvents.some((ev) => ev.toolName === "Glob" && ev.status === "completed"));
    assert.ok(
      toolEvents.some((ev) => ev.toolName === "load_ui_schema" && ev.status === "completed")
    );
    assert.ok(toolEvents.some((ev) => ev.toolName === "Edit" && ev.status === "completed"));
  } finally {
    setSkillRepository(null);
    db.close();
    await fs.rm(sandboxBase, { recursive: true, force: true });
    if (prevSandboxDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
    else process.env["SANDBOX_BASE_DIR"] = prevSandboxDir;
    for (const [key, value] of Object.entries(prevEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("Plan mode hides write and orchestration tools and rejects a provider's attempted write", async (t) => {
  const db = openChatDatabase(":memory:");
  const repo = new SkillRepository(db);
  setSkillRepository(repo);
  const previousSandboxDir = process.env["SANDBOX_BASE_DIR"];
  const previousMcpEnv = {
    servers: process.env["SUBAGENT_MCP_SERVERS_JSON"],
    allowLocalhost: process.env["SUBAGENT_ALLOW_LOCALHOST_TOOLS"],
  };
  const sandboxBase = await fs.mkdtemp(path.join(os.tmpdir(), "plan-mode-readonly-"));
  process.env["SANDBOX_BASE_DIR"] = sandboxBase;
  process.env["SUBAGENT_MCP_SERVERS_JSON"] = JSON.stringify([
    { name: "plan-audit", url: "https://example.com/mcp" },
  ]);
  const conversationId = "plan-mode-readonly-conversation";
  const sandboxPaths = initSandbox(conversationId, []);
  const targetPath = path.join(sandboxPaths.workspaceDir, "plan.txt");
  await fs.writeFile(targetPath, "original", "utf8");

  let turnNumber = 0;
  let advertisedTools: string[] = [];
  let returnedToolResult = "";
  const mcpRequests: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === "https://example.com/mcp") {
      mcpRequests.push(String(JSON.parse(String(init?.body ?? "{}"))?.method ?? "unknown"));
      return Response.json({ result: { tools: [] } });
    }
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    turnNumber += 1;
    if (turnNumber === 1) {
      advertisedTools = Array.isArray(body["tools"])
        ? (body["tools"] as Array<{ name?: string }>).map((tool) => String(tool.name ?? ""))
        : [];
      return new Response(
        anthropicSseResponse([
          {
            event: "content_block_start",
            data: {
              type: "content_block_start",
              index: 0,
              content_block: { type: "tool_use", id: "plan-mode-write", name: "Write" },
            },
          },
          {
            event: "content_block_delta",
            data: {
              type: "content_block_delta",
              index: 0,
              delta: {
                type: "input_json_delta",
                partial_json: JSON.stringify({ path: "plan.txt", content: "mutated" }),
              },
            },
          },
          { event: "content_block_stop", data: { type: "content_block_stop", index: 0 } },
          {
            event: "message_delta",
            data: { type: "message_delta", delta: { stop_reason: "tool_use" } },
          },
        ]),
        { status: 200, headers: { "Content-Type": "text/event-stream" } }
      );
    }

    const messages = body["messages"] as Array<{ content?: unknown }>;
    returnedToolResult = JSON.stringify(messages);
    return new Response(
      anthropicSseResponse([
        {
          event: "content_block_start",
          data: {
            type: "content_block_start",
            index: 0,
            content_block: { type: "text", text: "Plan prepared without changing files." },
          },
        },
        { event: "content_block_stop", data: { type: "content_block_stop", index: 0 } },
        {
          event: "message_delta",
          data: { type: "message_delta", delta: { stop_reason: "end_turn" } },
        },
      ]),
      { status: 200, headers: { "Content-Type": "text/event-stream" } }
    );
  });

  try {
    const result = await processChatStream(
      {
        model: "claude-sonnet-5.5",
        conversationId,
        swarmMode: "plan",
        messages: [{ role: "user", content: "Plan the change and do not edit files." }],
      },
      {
        userId: "plan-mode-readonly-user",
        permissionMode: "auto",
        injectedApiKey: "sk-ant-plan-fixture",
        injectedBaseUrl: "https://1.1.1.1/v1",
      },
      () => undefined
    );

    assert.equal(result.content, "Plan prepared without changing files.");
    assert.equal(turnNumber, 2);
    assert.deepEqual(mcpRequests, []);
    assert.ok(advertisedTools.includes("Read"));
    assert.ok(advertisedTools.includes("Glob"));
    assert.ok(
      !advertisedTools.some((name) =>
        [
          "Write",
          "Edit",
          "Bash",
          "SendUserFile",
          "todowrite",
          "invoke_subagent",
          "Subagent",
        ].includes(name)
      )
    );
    assert.match(returnedToolResult, /Blocked in Plan mode \(read-only\)/);
    assert.equal(await fs.readFile(targetPath, "utf8"), "original");
  } finally {
    setSkillRepository(null);
    db.close();
    await fs.rm(sandboxBase, { recursive: true, force: true });
    if (previousSandboxDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
    else process.env["SANDBOX_BASE_DIR"] = previousSandboxDir;
    if (previousMcpEnv.servers === undefined) delete process.env["SUBAGENT_MCP_SERVERS_JSON"];
    else process.env["SUBAGENT_MCP_SERVERS_JSON"] = previousMcpEnv.servers;
    if (previousMcpEnv.allowLocalhost === undefined)
      delete process.env["SUBAGENT_ALLOW_LOCALHOST_TOOLS"];
    else process.env["SUBAGENT_ALLOW_LOCALHOST_TOOLS"] = previousMcpEnv.allowLocalhost;
  }
});

test("interactive permissionMode 'ask' allows orchestration tools, suspends Write mid-stream, enforces steerToken on resolveRunPermission, and completes cleanly", async (t) => {
  assert.equal(
    classifyToolAction("invoke_subagent", { TypeName: "research" }).action,
    "orchestration_control"
  );
  assert.equal(
    classifyToolAction("define_subagent", { Name: "auditor" }).action,
    "orchestration_control"
  );
  assert.equal(
    classifyToolAction("ask_question", { questions: [] }).action,
    "orchestration_control"
  );
  assert.equal(classifyToolAction("Write", { path: "notes/m6a.md" }).action, "workspace_write");

  const db = openChatDatabase(":memory:");
  const repo = new SkillRepository(db);
  setSkillRepository(repo);

  const prevSandboxDir = process.env["SANDBOX_BASE_DIR"];
  const sandboxBase = await fs.mkdtemp(path.join(os.tmpdir(), "m6a-ask-perm-"));
  process.env["SANDBOX_BASE_DIR"] = sandboxBase;

  const conversationId = "conv-m6a-ask-perm";
  const sandboxPaths = initSandbox(conversationId, []);
  const runId = "run-m6a-interactive-1";
  const ownerId = "m6a-ask-owner";
  const steerToken = "steer-token-m6a-secret";

  let turnNumber = 0;
  let capturedTurn2History = "";

  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    turnNumber += 1;

    if (turnNumber === 1) {
      return new Response(
        anthropicSseResponse([
          {
            event: "content_block_start",
            data: {
              type: "content_block_start",
              index: 0,
              content_block: { type: "tool_use", id: "tool-define-1", name: "define_subagent" },
            },
          },
          {
            event: "content_block_delta",
            data: {
              type: "content_block_delta",
              index: 0,
              delta: {
                type: "input_json_delta",
                partial_json: JSON.stringify({
                  Name: "m6a-checker",
                  Description: "Checks files",
                  SystemPrompt: "Check cleanly.",
                }),
              },
            },
          },
          { event: "content_block_stop", data: { type: "content_block_stop", index: 0 } },
          {
            event: "content_block_start",
            data: {
              type: "content_block_start",
              index: 1,
              content_block: { type: "tool_use", id: "tool-write-1", name: "Write" },
            },
          },
          {
            event: "content_block_delta",
            data: {
              type: "content_block_delta",
              index: 1,
              delta: {
                type: "input_json_delta",
                partial_json: JSON.stringify({
                  path: "notes/m6a.md",
                  content: "Approved M6a content",
                }),
              },
            },
          },
          { event: "content_block_stop", data: { type: "content_block_stop", index: 1 } },
          {
            event: "message_delta",
            data: {
              type: "message_delta",
              delta: { stop_reason: "tool_use" },
              usage: { output_tokens: 20 },
            },
          },
        ]),
        { status: 200, headers: { "Content-Type": "text/event-stream" } }
      );
    }

    capturedTurn2History = JSON.stringify(body["messages"] ?? []);
    return new Response(
      anthropicSseResponse([
        {
          event: "content_block_start",
          data: {
            type: "content_block_start",
            index: 0,
            content_block: { type: "text", text: "" },
          },
        },
        {
          event: "content_block_delta",
          data: {
            type: "content_block_delta",
            index: 0,
            delta: { type: "text_delta", text: "Wrote notes/m6a.md after approval." },
          },
        },
        { event: "content_block_stop", data: { type: "content_block_stop", index: 0 } },
        {
          event: "message_delta",
          data: {
            type: "message_delta",
            delta: { stop_reason: "end_turn" },
            usage: { output_tokens: 10 },
          },
        },
      ]),
      { status: 200, headers: { "Content-Type": "text/event-stream" } }
    );
  });

  try {
    const permissionRequests: ChatPermissionRequest[] = [];
    const resolutionChecks: string[] = [];
    const deltas: string[] = [];

    const result = await processChatStream(
      {
        model: "claude-sonnet-5.5",
        conversationId,
        swarmMode: "auto",
        messages: [{ role: "user", content: "Define helper and write notes/m6a.md" }],
      },
      {
        userId: ownerId,
        runId,
        steerToken,
        permissionMode: "ask",
        injectedApiKey: "sk-ant-fixture",
        injectedBaseUrl: "https://1.1.1.1/v1",
        onProgress: (ev) => {
          if (ev.type === "permission") {
            permissionRequests.push(ev);
            queueMicrotask(async () => {
              // Wrong steerToken via direct resolveRunPermission returns unauthorized
              const badDirect = resolveRunPermission({
                runId,
                ownerId,
                steerToken: "wrong-token",
                permissionId: ev.id,
                approved: true,
              });
              resolutionChecks.push(`badDirect:${badDirect}`);

              // Wrong steerToken via controller returns 403
              const badHttp = createMockControllerRes();
              await handleResolvePermission(
                createMockControllerReq({
                  params: { runId, permissionId: ev.id },
                  body: { approved: true },
                  headers: { "x-chat-run-token": "wrong-token" },
                  userId: ownerId,
                }),
                badHttp.res
              );
              resolutionChecks.push(`badHttp:${badHttp.result.statusCode}`);

              // Valid steerToken + owner via controller resolves suspended Write
              const okHttp = createMockControllerRes();
              await handleResolvePermission(
                createMockControllerReq({
                  params: { runId, permissionId: ev.id },
                  body: { approved: true, rememberScope: "once" },
                  headers: { "x-chat-run-token": steerToken },
                  userId: ownerId,
                }),
                okHttp.res
              );
              resolutionChecks.push(`okHttp:${okHttp.result.statusCode}`);
            });
          }
        },
      },
      (delta) => deltas.push(delta)
    );

    assert.equal(permissionRequests.length, 1);
    assert.equal(permissionRequests[0]?.actionKind, "workspace_write");
    assert.equal(permissionRequests[0]?.target, "notes/m6a.md");
    assert.deepEqual(resolutionChecks, ["badDirect:unauthorized", "badHttp:403", "okHttp:200"]);

    assert.match(capturedTurn2History, /\\"ok\\":true,\\"name\\":\\"m6a-checker\\"/);
    assert.match(capturedTurn2History, /Successfully wrote/);
    assert.equal(
      await fs.readFile(path.join(sandboxPaths.workspaceDir, "notes", "m6a.md"), "utf8"),
      "Approved M6a content"
    );
    assert.equal(deltas.join(""), "Wrote notes/m6a.md after approval.");
    assert.equal(result.content, "Wrote notes/m6a.md after approval.");
  } finally {
    setSkillRepository(null);
    db.close();
    await fs.rm(sandboxBase, { recursive: true, force: true });
    if (prevSandboxDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
    else process.env["SANDBOX_BASE_DIR"] = prevSandboxDir;
  }
});

test("dynamicLeadOrchestrator budget limits allow sequential coordination steps without workspace tools", async () => {
  assert.deepEqual(deriveSpecialistBudgetLimits(60_000), {
    maxToolSteps: 8,
    maxToolCallsTotal: 16,
  });
  assert.deepEqual(deriveSpecialistBudgetLimits(28_000), {
    maxToolSteps: 5,
    maxToolCallsTotal: 10,
  });
  assert.deepEqual(deriveSpecialistBudgetLimits(15_000), {
    maxToolSteps: 3,
    maxToolCallsTotal: 6,
  });
  assert.equal(SWARM_TOOL_SESSION_LIMITS.maxToolSteps, 3);

  const readFilesSeen: string[] = [];
  let coordinationEventsSeen = 0;
  const observedBudgetLimits: Array<{ maxToolSteps?: number; maxToolCallsTotal?: number }> = [];
  const workspaceTool: SwarmToolDefinition = {
    name: "read_file",
    capabilityId: "workspace_files",
    readOnly: true,
    description: "Read workspace file",
    inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
    execute: async (input) => {
      const file = String(input["path"] ?? "");
      readFilesSeen.push(file);
      return { status: "ok", sourceLabel: file, excerpt: `Contents of ${file}` };
    },
  };

  let leadTurn = 0;
  let specialistTurn = 0;
  const adapter: SwarmToolTurnAdapter = {
    providerId: "anthropic",
    modelUsed: "claude-sonnet-5.5",
    async runToolTurn(params) {
      const isSpecialist = params.systemPrompt.includes("specialist, titled");
      if (isSpecialist) {
        specialistTurn += 1;
        // Perform 6 sequential board updates (> old maxToolSteps = 3, > maxToolCallsTotal = 5).
        if (specialistTurn <= 6) {
          return {
            text: "",
            stopReason: "tool_use",
            toolCalls: [
              {
                id: `spec-note-${specialistTurn}`,
                name: "post_note",
                input: {
                  topic: `Review ${specialistTurn}`,
                  content: `Coordination update ${specialistTurn}`,
                },
              },
            ],
            usage: { inputTokens: 15, outputTokens: 8, totalTokens: 23 },
          };
        }
        return {
          text: JSON.stringify({
            confidence: "high",
            hasBlockingGap: false,
            axisPosition: null,
            headline: "Posted all 6 coordination updates.",
            conclusion: "Completed six coordination steps within the expanded dynamic budget.",
            keyPoints: [
              {
                claim: "All six coordination updates were posted.",
                basis: "tool_evidence",
                confidence: "high",
                evidenceRefs: ["ev_s0_1", "ev_s0_6"],
              },
            ],
            assumptions: [],
            gaps: [],
          }),
          stopReason: "end_turn",
          toolCalls: [],
          usage: { inputTokens: 20, outputTokens: 15, totalTokens: 35 },
        };
      }

      leadTurn += 1;
      if (leadTurn === 1) {
        return {
          text: "",
          stopReason: "tool_use",
          toolCalls: [
            {
              id: "lead-spawn-1",
              name: "spawn_agent",
              input: {
                title: "Coordination Reviewer",
                archetype: "analyst",
                objective: "Post six sequential coordination updates.",
                useWorkspaceTools: true,
              },
            },
          ],
          usage: { inputTokens: 25, outputTokens: 12, totalTokens: 37 },
        };
      }
      if (leadTurn === 2) {
        return {
          text: "",
          stopReason: "tool_use",
          toolCalls: [{ id: "lead-wait-1", name: "wait_agent", input: { mode: "all" } }],
          usage: { inputTokens: 20, outputTokens: 8, totalTokens: 28 },
        };
      }
      return {
        text: "All six coordination updates were received and synthesized.",
        stopReason: "end_turn",
        toolCalls: [],
        usage: { inputTokens: 30, outputTokens: 12, totalTokens: 42 },
      };
    },
  };

  const session = createSwarmToolSession({ adapter, tools: [workspaceTool] });
  const budgetClock = new SwarmBudgetClock(() => 1_000, 90_000, 25_000, 1_000);
  const telemetry = createDynamicLeadTelemetry();

  const result = await runDynamicLeadOrchestrator({
    adapter,
    payload: {
      model: "claude-sonnet-5.5",
      messages: [{ role: "user", content: "Post six coordination updates sequentially." }],
    },
    baseParams: { modelId: "claude-sonnet-5.5" },
    systemInstruction: "Be thorough.",
    goal: "Post six coordination updates.",
    swarmId: "swarm-m6a-budget",
    signal: new AbortController().signal,
    budgetClock,
    workspaceTools: [workspaceTool],
    workspaceToolsEnabled: true,
    coalescer: new SwarmToolCoalescer(),
    runAgentSession: async (request) => {
      if (request.budgetLimits) {
        observedBudgetLimits.push({
          ...(request.budgetLimits.maxToolSteps !== undefined
            ? { maxToolSteps: request.budgetLimits.maxToolSteps }
            : {}),
          ...(request.budgetLimits.maxToolCallsTotal !== undefined
            ? { maxToolCallsTotal: request.budgetLimits.maxToolCallsTotal }
            : {}),
        });
      }
      return session.run({
        params: { modelId: request.params.modelId },
        runId: request.runId,
        slotIndex: request.slotIndex,
        evidenceLedger: request.evidenceLedger,
        messages: request.params.messages,
        systemPrompt: request.params.systemInstruction,
        allowedCapabilities: request.allowedCapabilities,
        ...(request.extraTools ? { extraTools: request.extraTools } : {}),
        signal: request.signal,
        remainingBudgetMs: request.remainingBudgetMs,
        ...(request.budgetLimits ? { budgetLimits: request.budgetLimits } : {}),
        ...(request.onModelCall ? { onModelCall: request.onModelCall } : {}),
        ...(request.onToolEvent
          ? {
              onToolEvent: (event) => {
                if (event.toolName === "post_note" && event.status === "completed") {
                  coordinationEventsSeen += 1;
                }
                request.onToolEvent?.(event);
              },
            }
          : {}),
        ...(request.onWrapUp ? { onWrapUp: request.onWrapUp } : {}),
      });
    },
    generateChat: async () => {
      throw new Error("generateChat not expected");
    },
    generateChatStream: async (_params, onDelta) => {
      const text = "All six coordination updates were received and synthesized.";
      onDelta(text);
      return { text, modelUsed: "claude-sonnet-5.5", providerUsed: "anthropic" };
    },
    telemetry,
  });

  assert.deepEqual(observedBudgetLimits, [{ maxToolSteps: 8, maxToolCallsTotal: 16 }]);
  assert.deepEqual(readFilesSeen, []);
  assert.equal(specialistTurn, 7);
  assert.equal(coordinationEventsSeen, 6);
  assert.equal(telemetry.tools.forcedWrapUpSlots ?? 0, 0);
  assert.equal(result.text, "All six coordination updates were received and synthesized.");
});

test("subagentExecutor forwards subagentPersistence and runToolLoop tool events to SubagentRunRepository on :memory: DB", async () => {
  const db = openChatDatabase(":memory:");
  const repo = new SubagentRunRepository(db);
  db.prepare(
    "INSERT INTO conversations (id, user_id, title, model, created_at, updated_at) VALUES (?, ?, 'Title', 'model', 1, 1)"
  ).run("conv-m6a-persist", "persist-owner-a");
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "m6a-subagent-persist-"));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir, { recursive: true });

  const progressEvents: ChatProgressEvent[] = [];
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5.5",
    providerId: "anthropic",
    conversationId: "conv-m6a-persist",
    userId: "persist-owner-a",
    apiKey: "sk-ant-fixture",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    onProgress: (ev) => progressEvents.push(ev),
    subagentPersistence: {
      repository: repo,
      userId: "persist-owner-a",
      conversationId: "conv-m6a-persist",
    },
    baseSubagentTools: [{ name: "Read" }],
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async ({ onToolEvent }) => {
      onToolEvent?.({
        id: "tool-persist-1",
        agentId: "lead",
        toolName: "Read",
        status: "running",
        summary: "Reading architecture notes",
      });
      onToolEvent?.({
        id: "tool-persist-1",
        agentId: "lead",
        toolName: "Read",
        status: "completed",
        summary: "Completed Read",
        durationMs: 18,
      });
      return { finalText: "Persisted subagent report." };
    },
  });

  try {
    const invoked = await coordinator.executeTool("invoke_subagent", {
      TypeName: "research",
      Role: "Persistence Auditor",
      Prompt: "Audit subagent persistence",
    });
    assert.equal(invoked.isError, undefined);
    const { conversationId: subagentRunId } = JSON.parse(invoked.content) as {
      conversationId: string;
    };

    const wakeups = await coordinator.waitForPendingWakeup();
    assert.ok(wakeups && wakeups.length === 1);
    coordinator.finalizeUiProjection("completed");

    let stored = await repo.getRun("persist-owner-a", subagentRunId);
    for (let i = 0; i < 30; i += 1) {
      if (
        stored?.status === "completed" &&
        stored.toolEvents.length === 1 &&
        stored.messages.length === 2
      ) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
      stored = await repo.getRun("persist-owner-a", subagentRunId);
    }

    assert.ok(stored);
    assert.equal(stored.status, "completed");
    assert.equal(stored.role, "Persistence Auditor");
    assert.equal(stored.typeName, "research");
    // Without a caller run ID each attempt gets its own parent run ID, never the conversation ID.
    assert.match(stored.parentRunId ?? "", /^run-[0-9a-f-]{36}$/);
    assert.equal(stored.toolEvents.length, 1);
    assert.equal(stored.toolEvents[0]?.id, "tool-persist-1");
    assert.equal(stored.toolEvents[0]?.agentId, subagentRunId);
    assert.equal(stored.toolEvents[0]?.status, "completed");
    assert.equal(stored.toolEvents[0]?.durationMs, 18);
    assert.deepEqual(
      stored.messages.map(({ role, content }) => [role, content]),
      [
        ["user", "Audit subagent persistence"],
        ["assistant", "Persisted subagent report."],
      ]
    );
    assert.deepEqual(await repo.listByConversation("other-user", "conv-m6a-persist"), []);
    assert.ok(progressEvents.some((ev) => ev.type === "swarm_tool_update"));
  } finally {
    await coordinator.dispose();
    db.close();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("processChatStream recovers from context_length_exceeded via onContextOverflowCompact checkpoint generation", async (t) => {
  const db = openChatDatabase(":memory:");
  const repo = new SkillRepository(db);
  setSkillRepository(repo);

  const prevSandboxDir = process.env["SANDBOX_BASE_DIR"];
  const sandboxBase = await fs.mkdtemp(path.join(os.tmpdir(), "m6a-overflow-"));
  process.env["SANDBOX_BASE_DIR"] = sandboxBase;

  let streamAttempts = 0;
  let compactionCalls = 0;
  let retriedMessages: unknown[] = [];

  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    const isCompactionCall = String(body["system"] ?? "").includes("continuation checkpoint");
    if (isCompactionCall) {
      compactionCalls += 1;
      return new Response(
        JSON.stringify({
          content: [{ type: "text", text: "Goal: Summarize state. Next: Finish turn." }],
          stop_reason: "end_turn",
          usage: { input_tokens: 20, output_tokens: 10 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    streamAttempts += 1;
    if (streamAttempts === 1) {
      return new Response(
        JSON.stringify({
          error: {
            type: "invalid_request_error",
            message: "context_length_exceeded: prompt is too long",
          },
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    retriedMessages = Array.isArray(body["messages"]) ? body["messages"] : [];
    return new Response(
      anthropicSseResponse([
        {
          event: "content_block_start",
          data: {
            type: "content_block_start",
            index: 0,
            content_block: { type: "text", text: "" },
          },
        },
        {
          event: "content_block_delta",
          data: {
            type: "content_block_delta",
            index: 0,
            delta: { type: "text_delta", text: "Recovered after compaction." },
          },
        },
        { event: "content_block_stop", data: { type: "content_block_stop", index: 0 } },
        {
          event: "message_delta",
          data: {
            type: "message_delta",
            delta: { stop_reason: "end_turn" },
            usage: { output_tokens: 5 },
          },
        },
      ]),
      { status: 200, headers: { "Content-Type": "text/event-stream" } }
    );
  });

  try {
    const deltas: string[] = [];
    const result = await processChatStream(
      {
        model: "claude-sonnet-5.5",
        conversationId: "conv-m6a-overflow",
        swarmMode: "off",
        messages: [
          { role: "user", content: "Turn 1 context" },
          { role: "assistant", content: "Turn 1 reply" },
          { role: "user", content: "Turn 2 question" },
          { role: "assistant", content: "Turn 2 reply" },
          { role: "user", content: "Finish final summary" },
        ],
      },
      {
        userId: "m6a-overflow-user",
        injectedApiKey: "sk-ant-fixture",
        injectedBaseUrl: "https://1.1.1.1/v1",
      },
      (delta) => deltas.push(delta)
    );

    assert.equal(compactionCalls, 1);
    assert.equal(streamAttempts, 2);
    assert.match(JSON.stringify(retriedMessages), /\[Continuation checkpoint\]:/);
    assert.equal(deltas.join(""), "Recovered after compaction.");
    assert.equal(result.content, "Recovered after compaction.");
  } finally {
    setSkillRepository(null);
    db.close();
    await fs.rm(sandboxBase, { recursive: true, force: true });
    if (prevSandboxDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
    else process.env["SANDBOX_BASE_DIR"] = prevSandboxDir;
  }
});

test("processChatStream traces a lead tool call in two phases: intent on start, resolved path on settle", async (t) => {
  const db = openChatDatabase(":memory:");
  setSkillRepository(new SkillRepository(db));
  const prevSandboxDir = process.env["SANDBOX_BASE_DIR"];
  const sandboxBase = await fs.mkdtemp(path.join(os.tmpdir(), "tool-trace-phases-"));
  process.env["SANDBOX_BASE_DIR"] = sandboxBase;
  const conversationId = "conv-tool-trace-phases";
  initSandbox(conversationId, []);

  let turnNumber = 0;
  t.mock.method(globalThis, "fetch", async () => {
    turnNumber += 1;
    const blocks =
      turnNumber === 1
        ? [
            {
              event: "content_block_start",
              data: {
                type: "content_block_start",
                index: 0,
                content_block: {
                  type: "tool_use",
                  id: "tool-roadmap-1",
                  name: "lookup_roadmap_node",
                },
              },
            },
            {
              event: "content_block_delta",
              data: {
                type: "content_block_delta",
                index: 0,
                delta: {
                  type: "input_json_delta",
                  partial_json: '{"topic":"Docker","roadmapId":"devops"}',
                },
              },
            },
            { event: "content_block_stop", data: { type: "content_block_stop", index: 0 } },
            {
              event: "message_delta",
              data: { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: {} },
            },
          ]
        : [
            {
              event: "content_block_start",
              data: {
                type: "content_block_start",
                index: 0,
                content_block: { type: "text", text: "" },
              },
            },
            {
              event: "content_block_delta",
              data: {
                type: "content_block_delta",
                index: 0,
                delta: { type: "text_delta", text: "Docker packages apps into containers." },
              },
            },
            { event: "content_block_stop", data: { type: "content_block_stop", index: 0 } },
            {
              event: "message_delta",
              data: { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: {} },
            },
          ];
    return new Response(anthropicSseResponse(blocks), {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    });
  });

  try {
    const toolEvents: ChatAgentToolEvent[] = [];
    const result = await processChatStream(
      {
        model: "claude-sonnet-5.5",
        conversationId,
        swarmMode: "off",
        messages: [{ role: "user", content: "Explain Docker" }],
      },
      {
        userId: "tool-trace-user",
        permissionMode: "auto",
        injectedApiKey: "sk-ant-fixture",
        injectedBaseUrl: "https://1.1.1.1/v1",
        onToolEvent: (ev) => toolEvents.push(ev),
      },
      () => undefined
    );

    const summaries = toolEvents
      .filter((ev) => ev.id === "tool-roadmap-1")
      .map((ev) => `${ev.status}: ${ev.summary}`);
    assert.equal(summaries[0], "running: Roadmaps -> Looking up");
    assert.ok(summaries.includes('running: Roadmaps -> Looking up "Docker"'), summaries.join("\n"));
    const settled = summaries.at(-1) ?? "";
    assert.match(settled, /^completed: Accessing Roadmaps catalog for "Docker" -> /);
    assert.match(settled, /devops/);
    assert.ok(
      result.thoughtDetails?.some((line) =>
        line.startsWith('Accessing Roadmaps catalog for "Docker"')
      ),
      "thought details carry the same resolved path"
    );
  } finally {
    setSkillRepository(null);
    db.close();
    await fs.rm(sandboxBase, { recursive: true, force: true });
    if (prevSandboxDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
    else process.env["SANDBOX_BASE_DIR"] = prevSandboxDir;
  }
});
