import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type test from "node:test";
import type { ChatPermissionRequest, ChatRequest } from "@charan-interiors/contracts";
import { closeChatDatabase, openChatDatabase } from "../platform/database/chatDatabase.js";
import { setSkillRepository } from "../domains/skills/application/skillRepositoryProvider.js";
import { SkillRepository } from "../domains/skills/repositories/skillRepository.js";
import { processChat, processChatStream } from "../domains/chat/application/chat.service.js";
import { resolveRunPermission } from "../domains/chat/application/toolPermissionGate.js";

type ProcessChatOptions = NonNullable<Parameters<typeof processChat>[1]>;

/** One request the scripted model received. */
export interface ScriptedRequest {
  /** Counts from 0. */
  turn: number;
  /** Names of the tools the model was offered. */
  tools: string[];
  /** The whole request body, for checks on anything else that was sent. */
  body: Record<string, unknown>;
  /** The text of every tool result in the request, oldest first. */
  toolResults: string[];
}

/** What the scripted model says and calls in one turn. */
export interface ScriptedReply {
  text?: string;
  calls?: Array<{ name: string; input: Record<string, unknown> }>;
}

export interface ScriptedChat {
  result: Awaited<ReturnType<typeof processChat>>;
  requests: ScriptedRequest[];
  /** The text as it was streamed to the reader. Empty without `stream`. */
  shown: string;
}

interface MessageBlock {
  type?: string;
  text?: string;
  content?: unknown;
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return (content as MessageBlock[]).map((block) => block.text ?? "").join("");
}

function toolResultsIn(body: Record<string, unknown>): string[] {
  const messages = (body["messages"] ?? []) as Array<{ content?: unknown }>;
  return messages.flatMap((message) =>
    Array.isArray(message.content)
      ? (message.content as MessageBlock[])
          .filter((block) => block.type === "tool_result")
          .map((block) => textOf(block.content))
      : []
  );
}

interface ClaudeMessage {
  id: string;
  type: "message";
  role: "assistant";
  model: string;
  content: Array<
    | { type: "text"; text: string }
    | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  >;
  stop_reason: string;
  usage: { input_tokens: number; output_tokens: number };
}

/** The message as Claude streams it: each block opened, filled and closed in turn. */
function asEventStream(message: ClaudeMessage): Response {
  const { content, stop_reason, ...start } = message;
  const events = [
    { type: "message_start", message: { ...start, content: [], stop_reason: null } },
    ...content.flatMap((block, index) => [
      {
        type: "content_block_start",
        index,
        content_block: block.type === "text" ? { ...block, text: "" } : { ...block, input: {} },
      },
      {
        type: "content_block_delta",
        index,
        delta:
          block.type === "text"
            ? { type: "text_delta", text: block.text }
            : { type: "input_json_delta", partial_json: JSON.stringify(block.input) },
      },
      { type: "content_block_stop", index },
    ]),
    { type: "message_delta", delta: { stop_reason }, usage: message.usage },
    { type: "message_stop" },
  ];
  return new Response(
    events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""),
    { headers: { "Content-Type": "text/event-stream" } }
  );
}

/** Test support: Claude's response to a request, streamed or not. `turn` keeps call IDs apart. */
export function scriptedClaudeResponse(
  turn: number,
  reply: ScriptedReply,
  { stream }: { stream: boolean }
): Response {
  const calls = reply.calls ?? [];
  const message: ClaudeMessage = {
    id: `msg_${turn}`,
    type: "message",
    role: "assistant",
    model: "claude-sonnet-5-5",
    content: [
      ...(reply.text ? [{ type: "text" as const, text: reply.text }] : []),
      ...calls.map((call, index) => ({
        type: "tool_use" as const,
        id: `call_${turn}_${index}`,
        name: call.name,
        input: call.input,
      })),
    ],
    stop_reason: calls.length ? "tool_use" : "end_turn",
    usage: { input_tokens: 1, output_tokens: 1 },
  };
  return stream ? asEventStream(message) : Response.json(message);
}

/** As `fetch` does, gives up on a reply once the request is aborted. */
function untilAborted<T>(reply: T | Promise<T>, signal?: AbortSignal | null): Promise<T> {
  return new Promise((resolve, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
    if (signal?.aborted) reject(signal.reason);
    Promise.resolve(reply).then(resolve, reject);
  });
}

/** Test support: a database and sandbox folder of the test's own, until `dispose`. */
export async function openTestWorkspace(): Promise<{
  sandboxDir: string;
  dispose: () => Promise<void>;
}> {
  const db = openChatDatabase(":memory:");
  setSkillRepository(new SkillRepository(db));
  const previousBaseDir = process.env["SANDBOX_BASE_DIR"];
  const sandboxDir = await fs.mkdtemp(path.join(os.tmpdir(), "scripted-chat-"));
  process.env["SANDBOX_BASE_DIR"] = sandboxDir;
  // What a run costs is saved too. Without a path, that goes to the real chats on this computer.
  const needsDatabase = !process.env["CHAT_DB_PATH"];
  if (needsDatabase) {
    closeChatDatabase();
    process.env["CHAT_DB_PATH"] = ":memory:";
  }
  return {
    sandboxDir,
    dispose: async () => {
      if (needsDatabase) {
        closeChatDatabase();
        delete process.env["CHAT_DB_PATH"];
      }
      setSkillRepository(null);
      db.close();
      await fs.rm(sandboxDir, { recursive: true, force: true });
      if (previousBaseDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
      else process.env["SANDBOX_BASE_DIR"] = previousBaseDir;
    },
  };
}

/** Test support: chat options for Ask mode with a user who answers every question the same way. */
export function askModeOptions(
  runId: string,
  answer: { approved: boolean; rememberScope?: "once" | "session" }
): { asked: ChatPermissionRequest[]; options: Partial<ProcessChatOptions> } {
  const asked: ChatPermissionRequest[] = [];
  return {
    asked,
    options: {
      runId,
      permissionMode: "ask",
      onProgress: (event) => {
        if (event.type !== "permission") return;
        asked.push(event);
        // The question is open for an answer only after it was sent.
        queueMicrotask(() =>
          resolveRunPermission({
            runId,
            ownerId: "user-scripted",
            permissionId: event.id,
            ...answer,
          })
        );
      },
    },
  };
}

/**
 * Test support: runs one chat turn on a scripted Claude model, with a database and sandbox of
 * its own, and returns the answer with every request the model received.
 */
export async function runScriptedChat(
  context: { mock: { method: typeof test.mock.method } },
  params: {
    message?: string;
    payload?: Partial<ChatRequest>;
    options?: Partial<ProcessChatOptions>;
    reply: (request: ScriptedRequest) => ScriptedReply | Promise<ScriptedReply>;
    /** Streams the answer, as the app's chat does. Messages sent meanwhile need it. */
    stream?: boolean;
    /** Fills the chat's sandbox workspace before the turn. */
    files?: Record<string, string | Buffer>;
  }
): Promise<ScriptedChat> {
  const conversationId = params.payload?.conversationId ?? "conv-scripted";
  const { sandboxDir, dispose } = await openTestWorkspace();
  const requests: ScriptedRequest[] = [];
  const fetchMock = context.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.endsWith("/messages")) return new Response("not found", { status: 404 });
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      const request: ScriptedRequest = {
        turn: requests.length,
        tools: ((body["tools"] ?? []) as Array<{ name?: string }>).map((tool) => tool.name ?? ""),
        body,
        toolResults: toolResultsIn(body),
      };
      requests.push(request);
      const reply = await untilAborted(params.reply(request), init?.signal);
      return scriptedClaudeResponse(request.turn, reply, {
        stream: Boolean(body["stream"]),
      });
    }
  );
  try {
    const workspace = path.join(sandboxDir, conversationId, "workspace");
    for (const [name, content] of Object.entries(params.files ?? {})) {
      await fs.mkdir(path.dirname(path.join(workspace, name)), { recursive: true });
      await fs.writeFile(path.join(workspace, name), content);
    }
    const payload: ChatRequest = {
      model: "claude-sonnet-5.5",
      conversationId,
      messages: [{ role: "user", content: params.message ?? "Help me with this." }],
      ...params.payload,
    };
    const options: ProcessChatOptions = {
      userId: "user-scripted",
      injectedApiKey: "fixture-anthropic-key",
      ...params.options,
    };
    let shown = "";
    const result = params.stream
      ? await processChatStream(payload, options, (delta) => {
          shown += delta;
        })
      : await processChat(payload, options);
    return { result, requests, shown };
  } finally {
    fetchMock.mock.restore();
    await dispose();
  }
}
