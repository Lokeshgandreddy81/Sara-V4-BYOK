import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import type { ChatProgressEvent } from "@charan-interiors/contracts";
import type { Request as ExpressRequest, Response as ExpressResponse } from "express";
import { resetDatabaseClientForTests } from "../../../platform/database/databaseClient.js";

const originalChatDbPath = process.env["CHAT_DB_PATH"];
const originalSandboxBaseDir = process.env["SANDBOX_BASE_DIR"];
const originalSupabaseUrl = process.env["SUPABASE_URL"];
const originalSupabasePublishableKey = process.env["SUPABASE_PUBLISHABLE_KEY"];
const originalSupabaseSecretKey = process.env["SUPABASE_SECRET_KEY"];

const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "sara-subagent-parity-"));
const testDbPath = path.join(testDirectory, "parity.sqlite");
const testSandboxDir = path.join(testDirectory, "sandboxes");
fs.mkdirSync(testSandboxDir, { recursive: true });

process.env["CHAT_DB_PATH"] = testDbPath;
process.env["SANDBOX_BASE_DIR"] = testSandboxDir;
process.env["SUPABASE_URL"] = "https://sara-subagent-parity-test.supabase.co";
process.env["SUPABASE_PUBLISHABLE_KEY"] = "test-supabase-publishable-key";
process.env["SUPABASE_SECRET_KEY"] = "test-supabase-secret-key";

resetDatabaseClientForTests();

const [
  { createApp },
  { closeChatDatabase, getChatDatabase },
  { clearTokenVerificationCache },
  { ConversationRepository },
  { initSandbox },
  { setSkillRepository },
  { SkillRepository },
  { compactConversation },
  { SubagentRunRepository },
  { processChat, processChatStream },
  { createSubagentToolCoordinator },
] = await Promise.all([
  import("../../../app.js"),
  import("../../../platform/database/chatDatabase.js"),
  import("../../../platform/auth/supabaseAuth.js"),
  import("../../conversations/repositories/conversationRepository.js"),
  import("../../skills/application/sandboxManager.js"),
  import("../../skills/application/skillRepositoryProvider.js"),
  import("../../skills/repositories/skillRepository.js"),
  import("../http/chat.controller.js"),
  import("../repositories/subagentRunRepository.js"),
  import("./chat.service.js"),
  import("./subagentExecutor.js"),
]);

const supabaseUserUrl = `${process.env["SUPABASE_URL"]}/auth/v1/user`;
const nativeFetch = globalThis.fetch.bind(globalThis);

function makeTreeWritable(dir: string): void {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      makeTreeWritable(path.join(dir, entry.name));
    }
  }
  fs.chmodSync(dir, 0o755);
}

after(() => {
  setSkillRepository(null);
  clearTokenVerificationCache();
  closeChatDatabase();
  resetDatabaseClientForTests();
  makeTreeWritable(testDirectory);
  fs.rmSync(testDirectory, { recursive: true, force: true });
  if (originalChatDbPath === undefined) delete process.env["CHAT_DB_PATH"];
  else process.env["CHAT_DB_PATH"] = originalChatDbPath;
  if (originalSandboxBaseDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
  else process.env["SANDBOX_BASE_DIR"] = originalSandboxBaseDir;
  if (originalSupabaseUrl === undefined) delete process.env["SUPABASE_URL"];
  else process.env["SUPABASE_URL"] = originalSupabaseUrl;
  if (originalSupabasePublishableKey === undefined) delete process.env["SUPABASE_PUBLISHABLE_KEY"];
  else process.env["SUPABASE_PUBLISHABLE_KEY"] = originalSupabasePublishableKey;
  if (originalSupabaseSecretKey === undefined) delete process.env["SUPABASE_SECRET_KEY"];
  else process.env["SUPABASE_SECRET_KEY"] = originalSupabaseSecretKey;
});

function createDeferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function anthropicSseResponse(events: Array<{ event: string; data: unknown }>): string {
  return events
    .map((entry) => `event: ${entry.event}\ndata: ${JSON.stringify(entry.data)}\n\n`)
    .join("");
}

function anthropicJsonResponse(text: string): Response {
  return new Response(
    JSON.stringify({
      id: "msg_mock",
      type: "message",
      role: "assistant",
      content: [{ type: "text", text }],
      stop_reason: "end_turn",
      usage: { input_tokens: 10, output_tokens: 8 },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}

function anthropicSseToolTurn(
  calls: Array<{ id: string; name: string; input: unknown }>,
  text = ""
): Response {
  const events: Array<{ event: string; data: unknown }> = [
    {
      event: "message_start",
      data: { type: "message_start", message: { usage: { input_tokens: 30, output_tokens: 0 } } },
    },
  ];
  let index = 0;
  if (text) {
    events.push(
      {
        event: "content_block_start",
        data: { type: "content_block_start", index, content_block: { type: "text", text: "" } },
      },
      {
        event: "content_block_delta",
        data: { type: "content_block_delta", index, delta: { type: "text_delta", text } },
      },
      { event: "content_block_stop", data: { type: "content_block_stop", index } }
    );
    index += 1;
  }
  for (const call of calls) {
    events.push(
      {
        event: "content_block_start",
        data: {
          type: "content_block_start",
          index,
          content_block: { type: "tool_use", id: call.id, name: call.name },
        },
      },
      {
        event: "content_block_delta",
        data: {
          type: "content_block_delta",
          index,
          delta: { type: "input_json_delta", partial_json: JSON.stringify(call.input) },
        },
      },
      { event: "content_block_stop", data: { type: "content_block_stop", index } }
    );
    index += 1;
  }
  events.push({
    event: "message_delta",
    data: {
      type: "message_delta",
      delta: { stop_reason: "tool_use" },
      usage: { output_tokens: 15 },
    },
  });
  return new Response(anthropicSseResponse(events), {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

function anthropicSseTextTurn(text: string): Response {
  return new Response(
    anthropicSseResponse([
      {
        event: "message_start",
        data: { type: "message_start", message: { usage: { input_tokens: 25, output_tokens: 0 } } },
      },
      {
        event: "content_block_start",
        data: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      },
      {
        event: "content_block_delta",
        data: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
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
}

function createControllerMockReq(options: {
  params?: Record<string, string>;
  body?: unknown;
  headers?: Record<string, string>;
  userId?: string;
}): ExpressRequest {
  const normalizedHeaders = Object.fromEntries(
    Object.entries(options.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])
  );
  return {
    id: "req-parity-test",
    params: options.params ?? {},
    query: {},
    body: options.body,
    headers: normalizedHeaders,
    get(name: string) {
      return normalizedHeaders[name.toLowerCase()];
    },
    on() {
      return this;
    },
    ...(options.userId ? { principal: { uid: options.userId } } : {}),
  } as unknown as ExpressRequest;
}

function createControllerMockRes() {
  const result: { statusCode: number; body?: unknown } = { statusCode: 200 };
  const res = {
    writableEnded: false,
    status(code: number) {
      result.statusCode = code;
      return res;
    },
    json(body: unknown) {
      result.body = body;
      return res;
    },
    setHeader() {
      return res;
    },
    on() {
      return res;
    },
  } as unknown as ExpressResponse;
  return { res, result };
}

test("compactConversation preserves <subagents> metadata and processChatStream forwards it across subsequent turns", async (t) => {
  const db = getChatDatabase();
  const skillRepo = new SkillRepository(db);
  setSkillRepository(skillRepo);

  const userId = "compact-subagents-owner";
  const convRepo = new ConversationRepository();
  const subRepo = new SubagentRunRepository();
  const conv = await convRepo.create(userId, "Compaction Subagents Parity", "claude-sonnet-5.5");

  const storedMessages: Array<{ role: "user" | "assistant"; content: string; sequence: number }> =
    [];
  for (let i = 1; i <= 12; i += 1) {
    const role = i % 2 === 1 ? ("user" as const) : ("assistant" as const);
    const content = `Turn message #${i}`;
    await convRepo.appendMessage(userId, conv.id, {
      role,
      content,
      status: "complete",
      metadata: {},
    });
    storedMessages.push({ role, content, sequence: i });
  }

  await subRepo.upsertRun(userId, {
    id: "sub-compact-active",
    conversationId: conv.id,
    role: "Security Auditor",
    typeName: "research",
    objective: "Inspect token validation",
    status: "running",
    startedAt: 1000,
    updatedAt: 2000,
  });
  await subRepo.upsertRun(userId, {
    id: "sub-compact-done",
    conversationId: conv.id,
    role: "Schema Reviewer",
    typeName: "ai-architect",
    objective: "Verify API contracts",
    status: "completed",
    startedAt: 1000,
    updatedAt: 1500,
    finishedAt: 1500,
  });

  const capturedCompactionInputs: string[] = [];
  const capturedStreamMessages: Array<Array<{ role: string; content: unknown }>> = [];

  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    const systemText = String(body["system"] ?? "");
    const msgs = Array.isArray(body["messages"])
      ? (body["messages"] as Array<{ role: string; content: unknown }>)
      : [];

    if (systemText.includes("Create a concise continuation checkpoint")) {
      capturedCompactionInputs.push(String(msgs[0]?.content ?? ""));
      // Intentionally omit <subagents> from model reply to test deterministic host preservation.
      return anthropicJsonResponse("Goal: Verify auth and schemas.\nCompleted: Initial scan.");
    }

    capturedStreamMessages.push(msgs);
    return anthropicSseTextTurn("Continuing with active subagent context.");
  });

  const compactReq = createControllerMockReq({
    userId,
    params: { id: conv.id },
    headers: {
      "x-provider-key": "sk-ant-fixture",
      "x-provider-base-url": "https://1.1.1.1/v1",
    },
    body: {
      model: "claude-sonnet-5.5",
      messages: storedMessages,
    },
  });
  const compactRes = createControllerMockRes();
  await compactConversation(compactReq, compactRes.res);

  assert.equal(compactRes.result.statusCode, 200);
  const compactBody = compactRes.result.body as { summary: string; coveredThroughSequence: number };
  assert.match(capturedCompactionInputs[0] ?? "", /<subagents>/);
  assert.match(capturedCompactionInputs[0] ?? "", /sub-compact-active/);
  assert.match(compactBody.summary, /Goal: Verify auth and schemas\./);
  assert.match(compactBody.summary, /<subagents>/);
  assert.match(
    compactBody.summary,
    /sub-compact-active \(research, running\): Inspect token validation/
  );
  assert.match(
    compactBody.summary,
    /sub-compact-done \(ai-architect, completed\): Verify API contracts/
  );

  const savedCheckpoint = await convRepo.getCheckpoint(userId, conv.id);
  assert.ok(savedCheckpoint);
  assert.match(savedCheckpoint.summary, /sub-compact-active/);

  await processChatStream(
    {
      model: "claude-sonnet-5.5",
      conversationId: conv.id,
      swarmMode: "auto",
      messages: [
        ...storedMessages,
        { role: "user", content: "What should we check next?", sequence: 13 },
      ],
    },
    {
      userId,
      injectedApiKey: "sk-ant-fixture",
      injectedBaseUrl: "https://1.1.1.1/v1",
    },
    () => undefined
  );

  const sentToProvider = capturedStreamMessages[0];
  assert.ok(sentToProvider && sentToProvider.length >= 2);
  const checkpointMsg = String(sentToProvider[0]?.content ?? "");
  assert.match(checkpointMsg, /\[Conversation checkpoint — earlier context summarized\]/);
  assert.match(checkpointMsg, /<subagents>/);
  assert.match(checkpointMsg, /sub-compact-active/);
  assert.match(checkpointMsg, /sub-compact-done/);

  // Even if an older checkpoint lacks <subagents>, processChatStream loads SubagentRunRepository and appends it.
  await convRepo.saveCheckpoint(userId, conv.id, "Legacy checkpoint without subagents tag.", 4);
  await processChatStream(
    {
      model: "claude-sonnet-5.5",
      conversationId: conv.id,
      swarmMode: "auto",
      messages: [
        ...storedMessages,
        { role: "user", content: "Verify legacy fallback too.", sequence: 13 },
      ],
    },
    {
      userId,
      injectedApiKey: "sk-ant-fixture",
      injectedBaseUrl: "https://1.1.1.1/v1",
    },
    () => undefined
  );

  const legacySent = capturedStreamMessages[1];
  assert.ok(legacySent);
  const legacyCheckpointMsg = String(legacySent[0]?.content ?? "");
  assert.match(legacyCheckpointMsg, /Legacy checkpoint without subagents tag\./);
  assert.match(legacyCheckpointMsg, /<subagents>/);
  assert.match(legacyCheckpointMsg, /sub-compact-active/);
});

test("todowrite inside processChatStream emits plan/task progress events without XML leakage and auto-allows under permissionMode ask", async (t) => {
  const db = getChatDatabase();
  const skillRepo = new SkillRepository(db);
  setSkillRepository(skillRepo);

  const userId = "todowrite-parity-user";
  const convRepo = new ConversationRepository();
  const conv = await convRepo.create(userId, "TodoWrite Parity", "claude-sonnet-5.5");

  const capturedSystems: string[] = [];
  const capturedToolNames: string[][] = [];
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

    if (turnNumber === 1) {
      return anthropicSseToolTurn([
        {
          id: "todo_call_1",
          name: "todowrite",
          input: {
            todos: [
              { id: "inspect-auth", content: "Inspect auth handlers", status: "in_progress" },
              { id: "verify-tests", content: "Verify parity tests", status: "pending" },
            ],
          },
        },
      ]);
    }
    if (turnNumber === 2) {
      return anthropicSseToolTurn([
        {
          id: "todo_call_2",
          name: "todowrite",
          input: {
            todos: [
              { id: "inspect-auth", content: "Inspect auth handlers", status: "completed" },
              { id: "verify-tests", content: "Verify parity tests", status: "in_progress" },
            ],
          },
        },
      ]);
    }
    return anthropicSseTextTurn("All todo steps completed cleanly.");
  });

  const progressEvents: ChatProgressEvent[] = [];
  const result = await processChatStream(
    {
      model: "claude-sonnet-5.5",
      conversationId: conv.id,
      swarmMode: "auto",
      messages: [{ role: "user", content: "Plan and execute two checks." }],
    },
    {
      userId,
      runId: "run-todowrite-ask",
      permissionMode: "ask",
      injectedApiKey: "sk-ant-fixture",
      injectedBaseUrl: "https://1.1.1.1/v1",
      onProgress: (ev) => progressEvents.push(ev),
    },
    () => undefined
  );

  assert.equal(turnNumber, 3);
  assert.ok(capturedToolNames[0]?.includes("todowrite"));
  assert.match(
    capturedSystems[0] ?? "",
    /When the `todowrite` tool is available, prefer calling `todowrite`/
  );

  const permissionEvents = progressEvents.filter((ev) => ev.type === "permission");
  assert.equal(permissionEvents.length, 0, "todowrite must not trigger an approval prompt");

  const planEvents = progressEvents.filter(
    (ev): ev is Extract<ChatProgressEvent, { type: "plan" }> => ev.type === "plan"
  );
  assert.equal(planEvents.length, 1, "second todowrite with same IDs should reuse tracked todoIds");
  assert.deepEqual(
    planEvents[0]!.tasks.map((task) => task.id),
    ["inspect-auth", "verify-tests"]
  );

  const taskEvents = progressEvents.filter(
    (ev): ev is Extract<ChatProgressEvent, { type: "task" }> => ev.type === "task"
  );
  assert.deepEqual(taskEvents, [
    { type: "task", taskId: "inspect-auth", status: "in_progress" },
    { type: "task", taskId: "inspect-auth", status: "completed" },
    { type: "task", taskId: "verify-tests", status: "in_progress" },
  ]);

  assert.equal(result.content, "All todo steps completed cleanly.");
  assert.doesNotMatch(result.content, /<sara_plan>|<sara_task>/);
});

test("skill specialists stay context-only and receive live steering via send_message", async (t) => {
  const db = getChatDatabase();
  const skillRepo = new SkillRepository(db);
  setSkillRepository(skillRepo);

  const userId = "skill-agent-owner";
  const convRepo = new ConversationRepository();
  const conv = await convRepo.create(userId, "Skill Agents Parity", "claude-sonnet-5.5");

  const skill = await skillRepo.create({
    id: "skill-auth-parity",
    name: "auth-parity-skill",
    description: "Skill providing Auth Auditor subagent.",
    scope: "user",
    ownerId: userId,
    storagePath: "",
  });
  await skillRepo.saveSkillAgents(skill.id, [
    {
      name: "Auth Auditor",
      description: "Reviews supplied auth context in context-only mode",
      tools: ["Read"],
      systemPrompt:
        "SKILL_AGENT_AUDIT_PROMPT: Review supplied context and state when files are unavailable.",
    },
  ]);
  await skillRepo.setConversationSkills(conv.id, [skill.id], userId);

  const sandboxPaths = initSandbox(conv.id, []);
  await fsp.mkdir(sandboxPaths.workspaceDir, { recursive: true });
  await fsp.writeFile(
    path.join(sandboxPaths.workspaceDir, "auth.ts"),
    "export const checkJwt = true;\n",
    "utf8"
  );

  const childTurn1Started = createDeferred();
  const steeringSent = createDeferred();
  let leadTurn = 0;
  let childTurn = 0;
  let childConvId = "";
  let invokeDescription = "";
  let childTurn2MessagesText = "";
  let sendMessageResult: { status?: string; delivered?: boolean; typeName?: string } = {};

  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    const systemText = String(body["system"] ?? "");
    const msgs = Array.isArray(body["messages"])
      ? (body["messages"] as Array<{ role: string; content: unknown }>)
      : [];

    if (systemText.includes("SKILL_AGENT_AUDIT_PROMPT")) {
      childTurn += 1;
      if (childTurn === 1) {
        childTurn1Started.resolve();
        await steeringSent.promise;
        return anthropicSseToolTurn([
          {
            id: "child_read_1",
            name: "read_file",
            input: { path: "auth.ts" },
          },
        ]);
      }
      childTurn2MessagesText = JSON.stringify(msgs);
      return anthropicSseTextTurn(
        "I could not inspect auth.ts because workspace access is unavailable. I recorded the follow-up and reviewed only supplied context."
      );
    }

    leadTurn += 1;
    if (leadTurn === 1) {
      const tools = Array.isArray(body["tools"])
        ? (body["tools"] as Array<{ name?: string; description?: string }>)
        : [];
      const invokeTool = tools.find((tool) => tool.name === "invoke_subagent");
      invokeDescription = String(invokeTool?.description ?? "");
      return anthropicSseToolTurn([
        {
          id: "lead_invoke_1",
          name: "invoke_subagent",
          input: {
            TypeName: "auth-auditor",
            Role: "Auth Reviewer",
            Prompt: "Check whether auth.ts contents are supplied; otherwise state that limitation.",
          },
        },
      ]);
    }

    if (leadTurn === 2) {
      await childTurn1Started.promise;
      const serialized = JSON.stringify(msgs);
      const match = serialized.match(/sub-\d+-[a-f0-9-]+/);
      assert.ok(match, `Expected spawned subagent conversationId in ${serialized}`);
      childConvId = match[0];
      return anthropicSseToolTurn([
        {
          id: "lead_steer_1",
          name: "send_message",
          input: {
            Recipient: childConvId,
            Message: "Also verify JWT expiry window.",
          },
        },
      ]);
    }

    if (leadTurn === 3) {
      const lastMsg = msgs[msgs.length - 1];
      const blocks = Array.isArray(lastMsg?.content)
        ? (lastMsg.content as Array<{ content?: string }>)
        : [];
      sendMessageResult = JSON.parse(
        String(blocks[0]?.content ?? "{}")
      ) as typeof sendMessageResult;
      steeringSent.resolve();
      return anthropicSseTextTurn("Waiting for Auth Reviewer...");
    }

    return anthropicSseTextTurn(
      "Completed the context-only skill agent follow-up; code inspection was unavailable."
    );
  });

  const result = await processChatStream(
    {
      model: "claude-sonnet-5.5",
      conversationId: conv.id,
      swarmMode: "auto",
      messages: [{ role: "user", content: "Review auth.ts using the context-only skill agent." }],
    },
    {
      userId,
      injectedApiKey: "sk-ant-fixture",
      injectedBaseUrl: "https://1.1.1.1/v1",
    },
    () => undefined
  );

  assert.match(
    invokeDescription,
    /auth-auditor: Reviews supplied auth context in context-only mode/
  );
  assert.equal(sendMessageResult.delivered, true);
  assert.equal(sendMessageResult.status, "steered");
  assert.equal(sendMessageResult.typeName, "auth-auditor");
  assert.match(childTurn2MessagesText, /\[Mid-turn steering from user\]:/);
  assert.match(childTurn2MessagesText, /Also verify JWT expiry window\./);
  assert.match(childTurn2MessagesText, /read_file.*unavailable to specialists/s);
  assert.doesNotMatch(childTurn2MessagesText, /checkJwt = true/);
  assert.match(result.content, /code inspection was unavailable/);
});

test("missing approval channels deny writes in non-streaming and background chat", async (t) => {
  setSkillRepository(new SkillRepository(getChatDatabase()));
  const userId = "permission-owner";
  const conv = await new ConversationRepository().create(
    userId,
    "Permission checks",
    "claude-sonnet-5.5"
  );
  const { workspaceDir } = initSandbox(conv.id, []);
  const payload = {
    model: "claude-sonnet-5.5",
    conversationId: conv.id,
    swarmMode: "auto" as const,
    messages: [{ role: "user" as const, content: "Write a note." }],
  };
  const options = {
    userId,
    injectedApiKey: "sk-ant-fixture",
    injectedBaseUrl: "https://1.1.1.1/v1",
  };
  const call = {
    id: "write_note",
    name: "Write",
    input: { path: "permission-check.txt", content: "unauthorized" },
  };
  const outcomes: string[] = [];
  let turns = 0;
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { stream?: boolean; messages: unknown[] };
    if (++turns % 2 === 1) {
      return body.stream
        ? anthropicSseToolTurn([call])
        : Response.json({
            id: "msg_write",
            type: "message",
            role: "assistant",
            content: [{ type: "tool_use", ...call }],
            stop_reason: "tool_use",
            usage: { input_tokens: 10, output_tokens: 8 },
          });
    }
    outcomes.push(JSON.stringify(body.messages.at(-1)));
    return body.stream
      ? anthropicSseTextTurn("Write denied.")
      : anthropicJsonResponse("Write denied.");
  });
  await processChat(payload, options);
  await processChatStream(payload, { ...options, permissionMode: "ask" }, () => undefined);
  await processChatStream(payload, { ...options, onProgress: () => undefined }, () => undefined);
  assert.equal(outcomes.length, 3);
  for (const outcome of outcomes) assert.match(outcome, /no interactive approval handler/);
  assert.equal(fs.existsSync(path.join(workspaceDir, call.input.path)), false);
});

test("run_workflow inside processChatStream executes llm() via runWorkflowLlm and generateMultiProviderChat", async (t) => {
  const db = getChatDatabase();
  const skillRepo = new SkillRepository(db);
  setSkillRepository(skillRepo);

  const userId = "workflow-llm-owner";
  const convRepo = new ConversationRepository();
  const conv = await convRepo.create(userId, "Workflow LLM Parity", "claude-sonnet-5.5");

  let leadTurn = 0;
  let workflowLlmCalls = 0;
  let workflowToolResult: { status?: string; result?: { answer?: string } } = {};

  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    const systemText = String(body["system"] ?? "");
    const msgs = Array.isArray(body["messages"])
      ? (body["messages"] as Array<{ role: string; content: unknown }>)
      : [];

    if (systemText.includes("WORKFLOW_MATH_SYSTEM")) {
      workflowLlmCalls += 1;
      assert.match(String(msgs[0]?.content ?? ""), /Compute 2 \+ 3/);
      return anthropicJsonResponse("5");
    }

    leadTurn += 1;
    if (leadTurn === 1) {
      return anthropicSseToolTurn([
        {
          id: "wf_call_1",
          name: "run_workflow",
          input: {
            Description: "Run direct LLM computation",
            WaitMsBeforeAsync: 5000,
            Script: `
answer = llm("Compute 2 + 3", system="WORKFLOW_MATH_SYSTEM")
set_result({"answer": answer})
`,
          },
        },
      ]);
    }

    const lastMsg = msgs[msgs.length - 1];
    const blocks = Array.isArray(lastMsg?.content)
      ? (lastMsg.content as Array<{ content?: string }>)
      : [];
    workflowToolResult = JSON.parse(
      String(blocks[0]?.content ?? "{}")
    ) as typeof workflowToolResult;
    return anthropicSseTextTurn("Workflow computed 5 via runWorkflowLlm.");
  });

  const result = await processChatStream(
    {
      model: "claude-sonnet-5.5",
      conversationId: conv.id,
      swarmMode: "auto",
      messages: [{ role: "user", content: "Run a quick workflow calculation." }],
    },
    {
      permissionMode: "auto",
      userId,
      injectedApiKey: "sk-ant-fixture",
      injectedBaseUrl: "https://1.1.1.1/v1",
    },
    () => undefined
  );

  assert.equal(workflowLlmCalls, 1);
  assert.equal(workflowToolResult.status, "completed");
  assert.equal(workflowToolResult.result?.answer, "5");
  assert.match(result.content, /Workflow computed 5/);
});

test("POST /api/chat/conversations/:conversationId/subagents/:subagentId/message steers live subagent, replies to historical run, and enforces owner isolation", async (t) => {
  const db = getChatDatabase();
  const skillRepo = new SkillRepository(db);
  setSkillRepository(skillRepo);

  const app = createApp();
  const server: Server = createServer(app);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  });

  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const apiBase = `http://127.0.0.1:${addr.port}/api`;

  const capturedProviderCalls: Array<{ system: string; messages: unknown[] }> = [];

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

    if (url.startsWith("https://1.1.1.1/v1")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      capturedProviderCalls.push({
        system: String(body["system"] ?? ""),
        messages: Array.isArray(body["messages"]) ? body["messages"] : [],
      });
      return anthropicJsonResponse("Issue #2 is in chat.routes.ts.");
    }

    return nativeFetch(input, init);
  });

  const convRepo = new ConversationRepository();
  const subRepo = new SubagentRunRepository();
  const ownerConv = await convRepo.create("owner-a", "HTTP Subagent Message", "claude-sonnet-5.5");

  // Seed a historical subagent run for owner-a
  await subRepo.upsertRun("owner-a", {
    id: "sub-hist-1",
    conversationId: ownerConv.id,
    role: "Code Auditor",
    typeName: "research",
    objective: "Audit chat HTTP routes",
    status: "completed",
    summary: "Found 2 issues in route validation.",
    messages: [{ role: "assistant", content: "Initial audit complete.", createdAt: 1000 }],
    startedAt: 900,
    updatedAt: 1000,
    finishedAt: 1000,
  });

  // 1. Unauthenticated returns 401
  const unauthRes = await nativeFetch(
    `${apiBase}/chat/conversations/${ownerConv.id}/subagents/sub-hist-1/message`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Hello" }),
    }
  );
  assert.equal(unauthRes.status, 401);

  // 2. Cross-user owner isolation returns 404
  const attackerRes = await nativeFetch(
    `${apiBase}/chat/conversations/${ownerConv.id}/subagents/sub-hist-1/message`,
    {
      method: "POST",
      headers: {
        Authorization: "Bearer test-access-token:owner-b",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ message: "Steal context" }),
    }
  );
  assert.equal(attackerRes.status, 404);

  // Same owner, different conversation. Client context cannot reparent a stored run.
  const second = await convRepo.create("owner-a", "Second thread", "claude-sonnet-5.5");
  const original = await subRepo.getRun("owner-a", "sub-hist-1");
  const mismatch = await nativeFetch(
    `${apiBase}/chat/conversations/${second.id}/subagents/sub-hist-1/message`,
    {
      method: "POST",
      headers: {
        Authorization: "Bearer test-access-token:owner-a",
        "Content-Type": "application/json",
        "x-provider-key": "sk-ant-fixture",
        "x-provider-base-url": "https://1.1.1.1/v1",
      },
      body: JSON.stringify({ message: "New task", agentContext: { name: "Code Auditor" } }),
    }
  );
  assert.equal(mismatch.status, 404);
  assert.equal(capturedProviderCalls.length, 0);
  assert.deepEqual(await subRepo.getRun("owner-a", "sub-hist-1"), original);
  assert.deepEqual(await subRepo.listByConversation("owner-a", second.id), []);

  // 3. Empty message returns 400
  const emptyRes = await nativeFetch(
    `${apiBase}/chat/conversations/${ownerConv.id}/subagents/sub-hist-1/message`,
    {
      method: "POST",
      headers: {
        Authorization: "Bearer test-access-token:owner-a",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ message: "   " }),
    }
  );
  assert.equal(emptyRes.status, 400);

  // 4. Live subagent steering via activeSwarmRegistry + coordinator
  const liveChildEntered = createDeferred();
  const allowLiveChildFinish = createDeferred();
  let observedLiveSteering: string[] = [];

  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: ownerConv.id,
    userId: "owner-a",
    apiKey: "sk-ant-fixture",
    baseSubagentTools: [{ name: "Read" }],
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async ({ messages, consumeSteeringNotes }) => {
      const prompt = String(messages[0]?.content ?? "");
      if (prompt.includes("live-steer-target")) {
        liveChildEntered.resolve();
        await allowLiveChildFinish.promise;
        observedLiveSteering = consumeSteeringNotes?.() ?? [];
        return { finalText: `live-steered:${observedLiveSteering.join("|")}` };
      }
      await allowLiveChildFinish.promise;
      return { finalText: "done" };
    },
  });

  try {
    const invLive = await coordinator.executeTool("invoke_subagent", {
      TypeName: "research",
      Role: "Live Worker",
      Prompt: "live-steer-target",
    });
    const liveId = (JSON.parse(invLive.content) as { conversationId: string }).conversationId;
    await liveChildEntered.promise;

    await subRepo.upsertRun("owner-a", {
      id: liveId,
      conversationId: ownerConv.id,
      role: "Live Worker",
      typeName: "research",
      objective: "live-steer-target",
      status: "running",
      startedAt: Date.now(),
      updatedAt: Date.now(),
    });

    // Cross-user cannot steer owner-a's live subagent
    const attackerLiveRes = await nativeFetch(
      `${apiBase}/chat/conversations/${ownerConv.id}/subagents/${liveId}/message`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer test-access-token:owner-b",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ message: "Hijack live worker" }),
      }
    );
    assert.equal(attackerLiveRes.status, 404);

    // Owner steers live subagent -> 200 status=steered
    const ownerLiveRes = await nativeFetch(
      `${apiBase}/chat/conversations/${ownerConv.id}/subagents/${liveId}/message`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer test-access-token:owner-a",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ message: "Prioritize route rate limiting" }),
      }
    );
    assert.equal(ownerLiveRes.status, 200);
    const liveBody = (await ownerLiveRes.json()) as {
      ok: boolean;
      status: string;
      run: { messages: Array<{ role: string; content: string }> } | null;
    };
    assert.equal(liveBody.ok, true);
    assert.equal(liveBody.status, "steered");
    assert.equal(
      liveBody.run?.messages.some((m) => m.content === "Prioritize route rate limiting"),
      true
    );

    allowLiveChildFinish.resolve();
    const wake = await coordinator.waitForPendingWakeup();
    assert.ok(wake && wake.length === 1);
    assert.deepEqual(observedLiveSteering, ["Prioritize route rate limiting"]);

    // Killed subagent returns 409
    const invKilled = await coordinator.executeTool("invoke_subagent", {
      TypeName: "research",
      Role: "To Kill",
      Prompt: "wait-to-die",
    });
    const killedId = (JSON.parse(invKilled.content) as { conversationId: string }).conversationId;
    await coordinator.executeTool("manage_subagents", {
      Action: "kill",
      ConversationIds: [killedId],
    });
    const killedRes = await nativeFetch(
      `${apiBase}/chat/conversations/${ownerConv.id}/subagents/${killedId}/message`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer test-access-token:owner-a",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ message: "Are you still there?" }),
      }
    );
    assert.equal(killedRes.status, 409);
  } finally {
    allowLiveChildFinish.resolve();
    await coordinator.dispose();
  }

  // 5. Historical replies are linked attempts and leave the settled run intact.
  const histRes = await nativeFetch(
    `${apiBase}/chat/conversations/${ownerConv.id}/subagents/sub-hist-1/message`,
    {
      method: "POST",
      headers: {
        Authorization: "Bearer test-access-token:owner-a",
        "Content-Type": "application/json",
        "x-provider-key": "sk-ant-fixture",
        "x-provider-base-url": "https://1.1.1.1/v1",
      },
      body: JSON.stringify({ message: "Which file had issue #2?", mode: "continue" }),
    }
  );
  assert.equal(histRes.status, 200);
  const histBody = (await histRes.json()) as {
    ok: boolean;
    status: string;
    reply: string;
    run: {
      id: string;
      parentAgentId: string;
      summary: string | null;
      status: string;
      messages: Array<{ role: string; content: string }>;
    };
  };
  assert.equal(histBody.ok, true);
  assert.equal(histBody.status, "replied");
  assert.equal(histBody.reply, "Issue #2 is in chat.routes.ts.");
  assert.equal(histBody.run.status, "completed");
  assert.equal(histBody.run.summary, "Issue #2 is in chat.routes.ts.");
  assert.equal(histBody.run.messages.length, 3);
  assert.equal(histBody.run.messages[1]?.role, "user");
  assert.equal(histBody.run.messages[1]?.content, "Which file had issue #2?");
  assert.equal(histBody.run.messages[2]?.role, "assistant");
  assert.equal(histBody.run.messages[2]?.content, "Issue #2 is in chat.routes.ts.");

  assert.equal(capturedProviderCalls.length, 1);
  assert.match(capturedProviderCalls[0]!.system, /Code Auditor/);
  assert.match(capturedProviderCalls[0]!.system, /research/);
  assert.match(capturedProviderCalls[0]!.system, /Audit chat HTTP routes/);
  assert.match(
    JSON.stringify(capturedProviderCalls[0]!.messages),
    /Found 2 issues in route validation\./
  );
  assert.match(JSON.stringify(capturedProviderCalls[0]!.messages), /Which file had issue #2\?/);

  assert.match(histBody.run.id, /^followup-[0-9a-f-]{36}$/);
  assert.equal(histBody.run.parentAgentId, "sub-hist-1");
  assert.deepEqual(await subRepo.getRun("owner-a", "sub-hist-1"), original);
  assert.deepEqual(await subRepo.getRun("owner-a", histBody.run.id), histBody.run);
  const next = await nativeFetch(
    `${apiBase}/chat/conversations/${ownerConv.id}/subagents/sub-hist-1/message`,
    {
      method: "POST",
      headers: {
        Authorization: "Bearer test-access-token:owner-a",
        "Content-Type": "application/json",
        "x-provider-key": "sk-ant-fixture",
        "x-provider-base-url": "https://1.1.1.1/v1",
      },
      body: JSON.stringify({ message: "What about the next issue?", mode: "continue" }),
    }
  );
  assert.equal(next.status, 200);
  const nextBody = (await next.json()) as typeof histBody;
  assert.notEqual(nextBody.run.id, histBody.run.id);
  assert.equal(nextBody.run.parentAgentId, "sub-hist-1");
  assert.deepEqual(nextBody.run.messages.slice(0, 3), histBody.run.messages);
  assert.equal(nextBody.run.messages.length, 5);
  assert.deepEqual(await subRepo.getRun("owner-a", histBody.run.id), histBody.run);

  // 6. Legacy swarm specialist stored in conversation metadata (not in subagent_runs) can still receive follow-ups
  await convRepo.appendMessage("owner-a", ownerConv.id, {
    role: "assistant",
    content: "Architecture comparison finished.",
    status: "complete",
    metadata: {
      swarmState: {
        swarmId: "swarm-legacy-1",
        goal: "Evaluate queuing models",
        phase: "completed",
        toolsAvailable: false,
        agents: [
          {
            id: "researcher-legacy",
            name: "Researcher",
            role: "Explorer and investigator",
            archetype: "explorer",
            objective: "Evaluate event-driven vs polling queues.",
            status: "completed",
            summary: "Event-driven minimizes latency.",
            specialistResult: {
              confidence: "high",
              unverifiedAssumptionsCount: 0,
              hasBlockingGap: false,
              axisPosition: null,
              headline: "Event-driven reduces idle overhead",
              conclusion: "Event-driven queues push notifications immediately.",
              keyPoints: [
                {
                  claim: "Polling increases idle broker reads.",
                  basis: "reasoning",
                  confidence: "high",
                },
              ],
              assumptions: ["Persistent connections remain available."],
              gaps: [],
              parseStatus: "valid",
            },
          },
        ],
        messages: [],
        toolEvents: [],
      },
    },
  });

  capturedProviderCalls.length = 0;
  const legacyFollowUpRes = await nativeFetch(
    `${apiBase}/chat/conversations/${ownerConv.id}/subagents/researcher-legacy/message`,
    {
      method: "POST",
      headers: {
        Authorization: "Bearer test-access-token:owner-a",
        "Content-Type": "application/json",
        "x-provider-key": "sk-ant-fixture",
        "x-provider-base-url": "https://1.1.1.1/v1",
      },
      body: JSON.stringify({ message: "Expand on connection churn.", mode: "continue" }),
    }
  );
  assert.equal(legacyFollowUpRes.status, 200);
  const legacyFollowUpBody = (await legacyFollowUpRes.json()) as {
    ok: boolean;
    status: string;
    reply: string;
    run: { role: string; objective: string; messages: Array<{ role: string; content: string }> };
  };
  assert.equal(legacyFollowUpBody.ok, true);
  assert.equal(legacyFollowUpBody.status, "replied");
  assert.equal(legacyFollowUpBody.run.role, "Researcher");
  assert.match(capturedProviderCalls[0]!.system, /Researcher/);
  assert.match(
    JSON.stringify(capturedProviderCalls[0]!.messages),
    /Event-driven queues push notifications immediately/
  );
  assert.match(JSON.stringify(capturedProviderCalls[0]!.messages), /Expand on connection churn\./);

  // 7. Client fallback agentContext allows drawer continuation even before DB persistence finishes
  capturedProviderCalls.length = 0;
  const fallbackCtxRes = await nativeFetch(
    `${apiBase}/chat/conversations/${ownerConv.id}/subagents/ephemeral-agent-9/message`,
    {
      method: "POST",
      headers: {
        Authorization: "Bearer test-access-token:owner-a",
        "Content-Type": "application/json",
        "x-provider-key": "sk-ant-fixture",
        "x-provider-base-url": "https://1.1.1.1/v1",
      },
      body: JSON.stringify({
        message: "Summarize risk #1",
        mode: "continue",
        agentContext: {
          name: "Reviewer",
          role: "Critic",
          objective: "Stress-test findings",
          summary: "Identified dead-letter queue gap.",
        },
      }),
    }
  );
  assert.equal(fallbackCtxRes.status, 200);
  assert.match(capturedProviderCalls[0]!.system, /Reviewer/);
  assert.match(
    JSON.stringify(capturedProviderCalls[0]!.messages),
    /Identified dead-letter queue gap\./
  );
});
