import { createHash } from "node:crypto";
import type { ChatElicitationField, ChatElicitationValue } from "@charan-interiors/contracts";
import { parseElicitationSchema } from "./elicitationForm.js";
import { fetchPublicHttpsOnce } from "../providers/llm.service.js";
import { toPortableToolSchema } from "../providers/toolSchema.js";
import {
  forgetOffer,
  listResources,
  offerKey,
  recallOffer,
  rememberOffer,
  resourceTools,
  type ServerOffer,
} from "./mcpServerOffer.js";
import { formatMcpToolResult } from "./mcpToolResult.js";
import type { ToolLoopResult } from "./swarmToolTurnAdapter.js";

export { fetchPublicHttpsOnce };

/** An MCP server the user connected, reached over Streamable HTTP with the user's own token. */
export interface McpServerConfig {
  name: string;
  url: string;
  bearerToken?: string | undefined;
  /** Its entry in the catalog, if its address is the one of the vendor. */
  catalogId?: string | undefined;
}

export interface McpToolBinding {
  definition: {
    name: string;
    description: string;
    input_schema: Record<string, unknown>;
  };
  execute: (input: Record<string, unknown>, signal: AbortSignal) => Promise<ToolLoopResult>;
  close?: () => Promise<void>;
  /** The connector server and its own name for the tool, for activity traces. */
  origin?: { server: string; tool: string; catalogId?: string | undefined };
  /** What the server says about the tool. Undefined when it says nothing. */
  isReadOnly?: boolean | undefined;
  /** Not in the model's tool list, which has no room for it. The model finds it by searching. */
  isUnlisted?: boolean;
}

export type McpFetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Asks the user to confirm one action a server asked about mid-call. Resolves true only on an
 * explicit yes.
 */
export type McpConfirm = (request: {
  server: string;
  tool: string;
  message: string;
  signal: AbortSignal;
}) => Promise<boolean>;

/** Shows the user a connector's form and returns their checked answers, or `decline`. */
export type McpRequestForm = (request: {
  server: string;
  tool: string;
  message: string;
  fields: ChatElicitationField[];
  signal: AbortSignal;
}) => Promise<
  { action: "accept"; content: Record<string, ChatElicitationValue> } | { action: "decline" }
>;

const DISCOVERY_TIMEOUT_MS = 8_000;
const TOOL_CALL_TIMEOUT_MS = 60_000;
/** What a service has to read is not worth a long wait before the answer begins. */
const RESOURCES_TIMEOUT_MS = 3_000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
/** How many tools Sara keeps in memory for a turn, per server and in all. */
const MAX_TOOLS_PER_SERVER = 500;
const MAX_TOTAL_TOOLS = 1_000;
/**
 * How many tools the model is shown on every step, and how long their schemas may be together.
 * Servers that do not fit are searched instead (see connectorToolSearch.ts).
 */
const MAX_LISTED_TOOLS = 80;
const MAX_LISTED_SCHEMA_CHARS = 150_000;
/**
 * A tool's description is how its server teaches the model to use it (Hugging Face's `hf_fs`
 * spends 3,700 characters on command syntax, Context7 1,900 on call order), so it is kept whole up
 * to this length.
 */
const MAX_TOOL_DESCRIPTION_CHARS = 4_000;
/** All listed descriptions together; past it, each long one is cut to a fair share. */
const MAX_TOTAL_DESCRIPTION_CHARS = 48_000;
/** No description is cut below this when sharing the budget. */
const MIN_TOOL_DESCRIPTION_CHARS = 500;
const MCP_PROTOCOL_VERSION = "2025-06-18";
const MCP_LEGACY_PROTOCOL_VERSION = "2024-11-05";

/** Anthropic, OpenAI and Gemini all cap tool names at 64 characters of `[a-zA-Z0-9_-]`. */
const MAX_TOOL_NAME_LENGTH = 64;

function sanitizeMcpSegment(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
}

/**
 * `mcp_<server>_<tool>`, made valid for every provider: at most 64 characters of `[a-z0-9_]`,
 * never empty, and unique among `taken`. A name that must be shortened or deduplicated ends in a
 * hash of the original server and tool names, so it stays the same from turn to turn.
 */
export function mcpToolName(serverName: string, toolName: string, taken: Set<string>): string {
  const full = `mcp_${sanitizeMcpSegment(serverName) || "server"}_${
    sanitizeMcpSegment(toolName) || "tool"
  }`;
  const hash = createHash("sha256").update(`${serverName}\u0000${toolName}`).digest("hex");
  const hashed = (suffix: string) =>
    `${full.slice(0, MAX_TOOL_NAME_LENGTH - suffix.length - 1)}_${suffix}`;
  let name = full.length <= MAX_TOOL_NAME_LENGTH ? full : hashed(hash.slice(0, 8));
  if (taken.has(name)) name = hashed(hash.slice(0, 8));
  for (let attempt = 2; taken.has(name); attempt += 1) {
    name = hashed(`${hash.slice(0, 8)}${attempt}`);
  }
  taken.add(name);
  return name;
}

function rpcMessagesFromEvents(events: readonly string[]): unknown[] {
  const messages: unknown[] = [];
  for (const event of events) {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""))
      .join("\n");
    if (!data.trim()) continue;
    try {
      messages.push(JSON.parse(data) as unknown);
    } catch {
      // Not a JSON-RPC message; ignore.
    }
  }
  return messages;
}

type RpcReply = { id?: unknown; result?: unknown; error?: { message?: unknown } };

/** A request the server sends the client mid-call, such as `elicitation/create`. */
export interface McpServerRequest {
  id: unknown;
  method: string;
  params?: unknown;
}

/** Answers a server request: a result, or null when the client does not handle the method. */
type ServerRequestHandler = (
  method: string,
  params: Record<string, unknown>
) => Promise<Record<string, unknown> | null>;

function isServerRequest(message: unknown): message is McpServerRequest {
  return (
    Boolean(message) &&
    typeof message === "object" &&
    typeof (message as McpServerRequest).method === "string" &&
    (message as McpServerRequest).id !== undefined
  );
}

function findReply(messages: readonly unknown[], id: number): RpcReply | undefined {
  // A server request carries its own id, which can equal ours: a reply never has a method.
  return messages.find(
    (message): message is RpcReply =>
      Boolean(message) &&
      typeof message === "object" &&
      (message as RpcReply).id === id &&
      (message as { method?: unknown }).method === undefined
  );
}

/**
 * Reads the reply to request `id` from a Streamable HTTP response, as JSON or server-sent
 * events. An event stream is read only until the reply arrives, since a server may keep it open.
 */
async function readRpcReply(
  res: Response,
  id: number,
  onServerRequest?: (request: McpServerRequest) => Promise<void>
): Promise<RpcReply | undefined> {
  if (!res.body) return undefined;
  const isEventStream = (res.headers.get("content-type") ?? "").includes("text/event-stream");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) throw new Error("MCP response is too large.");
      buffer += decoder.decode(value, { stream: true });
      if (!isEventStream) continue;
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() ?? "";
      const messages = rpcMessagesFromEvents(events);
      // The server waits for these answers before it can finish the call.
      for (const message of messages) {
        if (isServerRequest(message) && onServerRequest) await onServerRequest(message);
      }
      const reply = findReply(messages, id);
      if (reply) return reply;
    }
    buffer += decoder.decode();
    if (isEventStream) return findReply(rpcMessagesFromEvents([buffer]), id);
    if (!buffer.trim()) return undefined;
    const parsed = JSON.parse(buffer) as unknown;
    return findReply(Array.isArray(parsed) ? parsed : [parsed], id);
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

class McpHttpStatusError extends Error {
  constructor(
    serverName: string,
    readonly status: number
  ) {
    super(`MCP server '${serverName}' returned HTTP ${status}.`);
    this.name = "McpHttpStatusError";
  }
}

/**
 * A server that answers a Streamable HTTP POST with one of these may only speak the older
 * HTTP+SSE transport (protocol 2024-11-05), so the client retries with it. Auth and rate-limit
 * failures are real answers and are not retried.
 */
function suggestsLegacySse(error: unknown): boolean {
  return (
    error instanceof McpHttpStatusError &&
    error.status >= 400 &&
    error.status < 500 &&
    ![401, 403, 429].includes(error.status)
  );
}

interface McpHttpClient {
  request: (
    method: string,
    params: Record<string, unknown>,
    signal: AbortSignal,
    onServerRequest?: ServerRequestHandler
  ) => Promise<Record<string, unknown>>;
  notify: (method: string, signal: AbortSignal) => Promise<void>;
  close: () => Promise<void>;
  /** True for a Streamable HTTP server that keeps no session, so it forgets `initialize`. */
  stateless: () => boolean;
}

function createMcpHttpClient(server: McpServerConfig, fetchImpl: McpFetch): McpHttpClient {
  let sessionId: string | undefined;
  let negotiatedVersion: string | undefined;
  let nextId = 1;

  const headers = (): Record<string, string> => ({
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    ...(server.bearerToken ? { Authorization: `Bearer ${server.bearerToken}` } : {}),
    ...(sessionId ? { "Mcp-Session-Id": sessionId } : {}),
    ...(negotiatedVersion ? { "MCP-Protocol-Version": negotiatedVersion } : {}),
  });

  return {
    async request(method, params, signal, onServerRequest) {
      const id = nextId++;
      const answer = async (request: McpServerRequest): Promise<void> => {
        const result = onServerRequest
          ? await onServerRequest(
              request.method,
              request.params && typeof request.params === "object"
                ? (request.params as Record<string, unknown>)
                : {}
            )
          : null;
        const reply = await fetchImpl(server.url, {
          method: "POST",
          signal,
          headers: headers(),
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: request.id,
            ...(result
              ? { result }
              : { error: { code: -32601, message: `Sara does not handle ${request.method}.` } }),
          }),
        });
        await reply.body?.cancel().catch(() => undefined);
      };
      const res = await fetchImpl(server.url, {
        method: "POST",
        signal,
        headers: headers(),
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      });
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        throw new McpHttpStatusError(server.name, res.status);
      }
      const returnedSession = res.headers.get("mcp-session-id");
      if (returnedSession) sessionId = returnedSession;
      const reply = await readRpcReply(res, id, answer);
      if (!reply) throw new Error(`MCP server '${server.name}' sent no reply to ${method}.`);
      if (reply.error) {
        const detail = typeof reply.error.message === "string" ? reply.error.message : "";
        throw new Error(detail || `MCP error from '${server.name}' on ${method}.`);
      }
      const result =
        reply.result && typeof reply.result === "object"
          ? (reply.result as Record<string, unknown>)
          : {};
      if (method === "initialize" && typeof result["protocolVersion"] === "string") {
        negotiatedVersion = result["protocolVersion"];
      }
      return result;
    },
    async notify(method, signal) {
      const res = await fetchImpl(server.url, {
        method: "POST",
        signal,
        headers: headers(),
        body: JSON.stringify({ jsonrpc: "2.0", method }),
      });
      await res.body?.cancel().catch(() => undefined);
    },
    stateless: () => !sessionId,
    async close() {
      if (!sessionId) return;
      const res = await fetchImpl(server.url, {
        method: "DELETE",
        signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
        headers: headers(),
      }).catch(() => undefined);
      await res?.body?.cancel().catch(() => undefined);
      sessionId = undefined;
    },
  };
}

/**
 * The older MCP HTTP+SSE transport: a GET opens an event stream whose first `endpoint` event
 * names where to POST messages, and every reply arrives on that stream. The endpoint must be
 * on the server's own origin, so the user's token is never sent anywhere else.
 */
async function createMcpLegacySseClient(
  server: McpServerConfig,
  fetchImpl: McpFetch,
  connectSignal: AbortSignal,
  lifetimeSignal: AbortSignal
): Promise<McpHttpClient> {
  // The stream lives as long as the chat turn; the connect deadline only bounds the setup.
  const streamAbort = new AbortController();
  const abortStream = () => streamAbort.abort();
  connectSignal.addEventListener("abort", abortStream, { once: true });
  const auth: Record<string, string> = server.bearerToken
    ? { Authorization: `Bearer ${server.bearerToken}` }
    : {};
  const res = await fetchImpl(server.url, {
    method: "GET",
    signal: AbortSignal.any([streamAbort.signal, lifetimeSignal]),
    headers: { Accept: "text/event-stream", ...auth },
  }).catch((error: unknown) => {
    connectSignal.removeEventListener("abort", abortStream);
    throw error;
  });
  const contentType = res.headers.get("content-type") ?? "";
  if (!res.ok || !res.body || !contentType.includes("text/event-stream")) {
    await res.body?.cancel().catch(() => undefined);
    connectSignal.removeEventListener("abort", abortStream);
    streamAbort.abort();
    throw new McpHttpStatusError(server.name, res.ok ? 406 : res.status);
  }

  const pending = new Map<number, (reply: RpcReply) => void>();
  // Calls in flight that can answer a server's question, by request id.
  const answerers = new Map<number, { handler: ServerRequestHandler; signal: AbortSignal }>();
  let failed: Error | undefined;
  const failures = new Set<(error: Error) => void>();
  let resolveEndpoint: (url: string) => void = () => undefined;
  const endpoint = new Promise<string>((resolve, reject) => {
    resolveEndpoint = resolve;
    failures.add(reject);
  });
  endpoint.catch(() => undefined);
  const fail = (error: Error) => {
    if (failed) return;
    failed = error;
    for (const reject of failures) reject(error);
    failures.clear();
  };

  const handleEvent = (raw: string) => {
    let name = "message";
    const data: string[] = [];
    for (const line of raw.split(/\r?\n/)) {
      if (line.startsWith("event:")) name = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
    const payload = data.join("\n");
    if (name === "endpoint") {
      try {
        const target = new URL(payload.trim(), server.url);
        if (target.origin !== new URL(server.url).origin) {
          fail(new Error(`MCP server '${server.name}' named a message endpoint on another site.`));
          return;
        }
        resolveEndpoint(target.toString());
      } catch {
        fail(new Error(`MCP server '${server.name}' sent an invalid message endpoint.`));
      }
      return;
    }
    if (name !== "message" || !payload.trim()) return;
    let message: unknown;
    try {
      message = JSON.parse(payload);
    } catch {
      return; // Not a JSON-RPC message.
    }
    if (isServerRequest(message)) {
      // Answered off the read loop: the user's answer can take minutes, and the stream must
      // keep flowing meanwhile.
      void answerServerRequest(message);
      return;
    }
    const reply = message as RpcReply;
    if (typeof reply.id === "number") pending.get(reply.id)?.(reply);
  };

  /**
   * This transport has one stream for every call, so a server's question names no call. It is
   * answered only when exactly one call that can answer is in flight: otherwise Sara could ask
   * the user about the wrong tool, so it refuses instead.
   */
  const answerServerRequest = async (request: McpServerRequest): Promise<void> => {
    const only = answerers.size === 1 ? [...answerers.values()][0] : undefined;
    const params =
      request.params && typeof request.params === "object"
        ? (request.params as Record<string, unknown>)
        : {};
    let result: Record<string, unknown> | null = null;
    try {
      result = only ? await only.handler(request.method, params) : null;
    } catch {
      result = null;
    }
    const body = {
      jsonrpc: "2.0",
      id: request.id,
      ...(result
        ? { result }
        : {
            error: {
              code: -32601,
              message: only
                ? `Sara does not handle ${request.method}.`
                : "Sara could not tell which call this request belongs to.",
            },
          }),
    };
    try {
      await post(body, only?.signal ?? AbortSignal.timeout(DISCOVERY_TIMEOUT_MS));
    } catch {
      // The connection is gone or not ready yet; the call itself reports the failure.
    }
  };

  void (async () => {
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        if (buffer.length > MAX_RESPONSE_BYTES) throw new Error("MCP message is too large.");
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop() ?? "";
        for (const event of events) handleEvent(event);
      }
      fail(new Error(`MCP server '${server.name}' closed the connection.`));
    } catch (error) {
      fail(error instanceof Error ? error : new Error("MCP connection failed."));
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  })();

  const abortable = <T>(work: Promise<T>, callSignal: AbortSignal): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      if (failed) return reject(failed);
      const onAbort = () => reject(new Error(`MCP request to '${server.name}' timed out.`));
      if (callSignal.aborted) return onAbort();
      callSignal.addEventListener("abort", onAbort, { once: true });
      failures.add(reject);
      work.then(resolve, reject).finally(() => {
        callSignal.removeEventListener("abort", onAbort);
        failures.delete(reject);
      });
    });

  let postUrl: string;
  try {
    postUrl = await abortable(endpoint, connectSignal);
  } catch (error) {
    streamAbort.abort();
    throw error;
  } finally {
    connectSignal.removeEventListener("abort", abortStream);
  }

  const post = async (body: Record<string, unknown>, callSignal: AbortSignal) => {
    const posted = await fetchImpl(postUrl, {
      method: "POST",
      signal: callSignal,
      headers: { "Content-Type": "application/json", ...auth },
      body: JSON.stringify(body),
    });
    await posted.body?.cancel().catch(() => undefined);
    if (!posted.ok) throw new McpHttpStatusError(server.name, posted.status);
  };

  let nextId = 1;
  return {
    async request(method, params, callSignal, onServerRequest) {
      const id = nextId++;
      const reply = new Promise<RpcReply>((resolve) => pending.set(id, resolve));
      if (onServerRequest) answerers.set(id, { handler: onServerRequest, signal: callSignal });
      try {
        await abortable(post({ jsonrpc: "2.0", id, method, params }, callSignal), callSignal);
        const answer = await abortable(reply, callSignal);
        if (answer.error) {
          const detail = typeof answer.error.message === "string" ? answer.error.message : "";
          throw new Error(detail || `MCP error from '${server.name}' on ${method}.`);
        }
        return answer.result && typeof answer.result === "object"
          ? (answer.result as Record<string, unknown>)
          : {};
      } finally {
        pending.delete(id);
        answerers.delete(id);
      }
    },
    async notify(method, callSignal) {
      await post({ jsonrpc: "2.0", method }, callSignal);
    },
    stateless: () => false,
    async close() {
      streamAbort.abort();
    },
  };
}

const CLIENT_INFO = { name: "sara", version: "1.0.0" };

const initializeParams = (canConfirm: boolean) => ({
  // Form elicitation is declared only when someone can answer it.
  capabilities: canConfirm ? { elicitation: {} } : {},
  clientInfo: CLIENT_INFO,
});

/**
 * Per-request client capabilities, sent only to stateless servers, which keep nothing from
 * `initialize` (Google Workspace reads these on every `tools/list` and `tools/call`). Servers
 * with a session already have them, and some fail on the extra metadata (Exa answers 520).
 */
const ELICITATION_META = {
  // No protocol version here: Google answers "Header mismatch" unless the headers carry the
  // same version (checked live on 2026-12-17).
  "io.modelcontextprotocol/clientInfo": CLIENT_INFO,
  "io.modelcontextprotocol/clientCapabilities": { elicitation: { form: {} } },
};

type ElicitationAnswer =
  { action: "accept"; content: Record<string, unknown> } | { action: "decline" };

/**
 * Answers one form elicitation. A confirmation (one approval-choice field such as Google's
 * `ALLOW_ONCE` / `DENY_ONCE`, or one yes/no field) goes through Sara's approval prompt; any
 * other form Sara can show faithfully goes to its form prompt. Both ask every time. URL mode,
 * and forms Sara can't show, are declined.
 */
export async function answerElicitation(
  params: Record<string, unknown>,
  handlers: {
    ask?: ((message: string) => Promise<boolean>) | undefined;
    requestForm?:
      ((message: string, fields: ChatElicitationField[]) => Promise<ElicitationAnswer>) | undefined;
  }
): Promise<ElicitationAnswer> {
  if (params["mode"] !== undefined && params["mode"] !== "form") return { action: "decline" };
  const message = typeof params["message"] === "string" ? params["message"].trim() : "";
  const schema = params["requestedSchema"];
  const properties =
    schema && typeof schema === "object"
      ? (schema as { properties?: unknown }).properties
      : undefined;
  const fields = properties && typeof properties === "object" ? Object.entries(properties) : [];
  if (fields.length === 1) {
    const [field, raw] = fields[0]!;
    const spec = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const choices = Array.isArray(spec["enum"]) ? spec["enum"] : undefined;
    const answers: [unknown, unknown] | null =
      choices?.includes("ALLOW_ONCE") && choices.includes("DENY_ONCE")
        ? ["ALLOW_ONCE", "DENY_ONCE"]
        : spec["type"] === "boolean"
          ? [true, false]
          : null;
    if (answers) {
      if (!handlers.ask) return { action: "decline" };
      const title = typeof spec["title"] === "string" ? spec["title"] : "";
      const approved = await handlers.ask(message || title);
      return { action: "accept", content: { [field]: approved ? answers[0] : answers[1] } };
    }
  }
  const formFields = parseElicitationSchema(schema);
  if (!formFields || !handlers.requestForm) return { action: "decline" };
  return handlers.requestForm(message, formFields);
}

/** Google Workspace returns a confirmation request as a result and expects the call again. */
const MAX_CONFIRMATION_ROUNDS = 3;

interface McpConnection {
  client: McpHttpClient;
  /** What the server said it can do. */
  capabilities: Record<string, unknown>;
}

const capabilitiesOf = (hello: Record<string, unknown>): Record<string, unknown> => ({
  ...(hello["capabilities"] as Record<string, unknown> | undefined),
});

/**
 * Connects with Streamable HTTP and, if the server only speaks the older HTTP+SSE transport,
 * reconnects with that. Returns the initialized client.
 */
async function connectMcpClient(
  server: McpServerConfig,
  fetchImpl: McpFetch,
  signal: AbortSignal,
  lifetimeSignal: AbortSignal,
  canConfirm: boolean
): Promise<McpConnection> {
  const client = createMcpHttpClient(server, fetchImpl);
  let hello: Record<string, unknown>;
  try {
    hello = await client.request(
      "initialize",
      { protocolVersion: MCP_PROTOCOL_VERSION, ...initializeParams(canConfirm) },
      signal
    );
  } catch (error) {
    await client.close().catch(() => undefined);
    if (!suggestsLegacySse(error)) throw error;
    const legacy = await createMcpLegacySseClient(server, fetchImpl, signal, lifetimeSignal);
    try {
      hello = await legacy.request(
        "initialize",
        { protocolVersion: MCP_LEGACY_PROTOCOL_VERSION, ...initializeParams(canConfirm) },
        signal
      );
    } catch (legacyError) {
      await legacy.close();
      throw legacyError;
    }
    await legacy.notify("notifications/initialized", signal);
    return { client: legacy, capabilities: capabilitiesOf(hello) };
  }
  await client.notify("notifications/initialized", signal);
  return { client, capabilities: capabilitiesOf(hello) };
}

/** Reads `tools/list`, following `nextCursor` until the per-server cap is reached. */
async function listMcpTools(
  client: McpHttpClient,
  signal: AbortSignal,
  meta: object
): Promise<unknown[]> {
  const tools: unknown[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10 && tools.length < MAX_TOOLS_PER_SERVER; page += 1) {
    let listed: Record<string, unknown>;
    try {
      listed = await client.request(
        "tools/list",
        { ...(cursor ? { cursor } : {}), ...meta },
        signal
      );
    } catch (error) {
      // A slow or broken later page must not cost the tools that already arrived.
      if (tools.length === 0) throw error;
      break;
    }
    if (Array.isArray(listed["tools"])) tools.push(...(listed["tools"] as unknown[]));
    const next = listed["nextCursor"];
    cursor = typeof next === "string" && next ? next : undefined;
    if (!cursor) break;
  }
  return tools;
}

/** Connects when first needed, so that a service whose tools are remembered costs no request. */
function connectOnDemand(connect: () => Promise<McpConnection>) {
  let connecting: Promise<McpConnection> | undefined;
  return {
    open: () =>
      (connecting ??= connect().catch((error: unknown) => {
        connecting = undefined;
        throw error;
      })),
    close: async () => {
      const connection = await connecting?.catch(() => undefined);
      await connection?.client.close();
    },
  };
}

interface DiscoveryOptions {
  confirm?: McpConfirm | undefined;
  requestForm?: McpRequestForm | undefined;
  /** Whose services these are. Their tools are then remembered for some minutes. */
  rememberFor?: string | undefined;
  /** Also offers tools that read what a service has to read (MCP resources). */
  withResources?: boolean | undefined;
}

/** Runs one tool of a service, and answers what the service asks the user in between. */
async function callRemoteTool(
  client: McpHttpClient,
  tool: { server: string; name: string; input: Record<string, unknown>; meta: object },
  signal: AbortSignal,
  { confirm, requestForm }: DiscoveryOptions
): Promise<ToolLoopResult> {
  const about = { server: tool.server, tool: tool.name, signal };
  const handlers = {
    ask: confirm ? (message: string) => confirm({ ...about, message }) : undefined,
    requestForm: requestForm
      ? (message: string, fields: ChatElicitationField[]) =>
          requestForm({ ...about, message, fields })
      : undefined,
  };
  // The user's answer can take minutes, so the timeout bounds each request, not the wait for a
  // confirmation.
  const onServerRequest: ServerRequestHandler = async (method, requestParams) =>
    method === "elicitation/create" ? answerElicitation(requestParams, handlers) : null;
  const call = { name: tool.name, arguments: tool.input, ...tool.meta };
  let callParams: Record<string, unknown> = call;
  for (let round = 0; round <= MAX_CONFIRMATION_ROUNDS; round += 1) {
    const callRes = await client.request(
      "tools/call",
      callParams,
      AbortSignal.any([signal, AbortSignal.timeout(TOOL_CALL_TIMEOUT_MS)]),
      onServerRequest
    );
    if (callRes["resultType"] !== "input_required") return formatMcpToolResult(callRes);
    const requests =
      callRes["inputRequests"] && typeof callRes["inputRequests"] === "object"
        ? Object.entries(callRes["inputRequests"] as Record<string, unknown>)
        : [];
    const inputResponses: Record<string, ElicitationAnswer> = {};
    for (const [key, request] of requests) {
      const r =
        request && typeof request === "object"
          ? (request as { method?: unknown; params?: unknown })
          : {};
      inputResponses[key] =
        r.method === "elicitation/create" && r.params && typeof r.params === "object"
          ? await answerElicitation(r.params as Record<string, unknown>, handlers)
          : { action: "decline" };
    }
    callParams = { ...call, requestState: callRes["requestState"], inputResponses };
  }
  return {
    content: `Error: ${tool.server} kept asking for confirmation; the call was stopped.`,
    isError: true,
  };
}

const metaFor = (isStateless: boolean, options: DiscoveryOptions) =>
  options.confirm && isStateless ? { _meta: ELICITATION_META } : {};

/** Asks a service what it can do, and what it has to read. */
async function askForOffer(
  { client, capabilities }: McpConnection,
  signal: AbortSignal,
  options: DiscoveryOptions
): Promise<ServerOffer> {
  const isStateless = client.stateless();
  const meta = metaFor(isStateless, options);
  const canRead = options.withResources && Boolean(capabilities["resources"]);
  const [tools, resources] = await Promise.all([
    listMcpTools(client, signal, meta),
    canRead
      ? listResources((method, params) =>
          client.request(
            method,
            { ...params, ...meta },
            AbortSignal.any([signal, AbortSignal.timeout(RESOURCES_TIMEOUT_MS)])
          )
        ).then(
          (page) => page.resources,
          () => []
        )
      : [],
  ]);
  return { tools, isStateless, resources };
}

/** Binds the tools of one service. None when it cannot be reached. */
async function bindServerTools(
  server: McpServerConfig,
  signal: AbortSignal,
  fetchImpl: McpFetch,
  options: DiscoveryOptions
): Promise<McpToolBinding[]> {
  const connection = connectOnDemand(() =>
    connectMcpClient(
      server,
      fetchImpl,
      AbortSignal.any([signal, AbortSignal.timeout(DISCOVERY_TIMEOUT_MS)]),
      signal,
      Boolean(options.confirm)
    )
  );
  const key = options.rememberFor
    ? offerKey(
        options.rememberFor,
        server.url,
        server.bearerToken,
        Boolean(options.confirm),
        Boolean(options.withResources)
      )
    : undefined;
  let offer = recallOffer(key);
  if (offer === undefined) {
    const discoverySignal = AbortSignal.any([signal, AbortSignal.timeout(DISCOVERY_TIMEOUT_MS)]);
    offer = await connection
      .open()
      .then((opened) => askForOffer(opened, discoverySignal, options))
      .catch(() => null);
    if (!signal.aborted) rememberOffer(key, offer);
  }
  if (!offer) {
    await connection.close().catch(() => undefined);
    return [];
  }

  const meta = metaFor(offer.isStateless, options);
  const bind = (
    tool: {
      name: string;
      description: string;
      inputSchema: Record<string, unknown>;
      isReadOnly?: boolean | undefined;
    },
    run: (
      client: McpHttpClient,
      input: Record<string, unknown>,
      signal: AbortSignal
    ) => Promise<ToolLoopResult>
  ): McpToolBinding => ({
    definition: {
      name: "",
      description: tool.description.slice(0, MAX_TOOL_DESCRIPTION_CHARS),
      input_schema: toPortableToolSchema(tool.inputSchema),
    },
    execute: async (input, callSignal) => {
      try {
        const { client } = await connection.open();
        return await run(client, input, callSignal);
      } catch (err) {
        if (!callSignal.aborted) forgetOffer(key);
        return {
          content: `Error: ${err instanceof Error ? err.message : "MCP tool call failed."}`,
          isError: true,
        };
      }
    },
    close: connection.close,
    origin: { server: server.name, tool: tool.name, catalogId: server.catalogId },
    isReadOnly: tool.isReadOnly,
  });

  const bindings = offer.tools.slice(0, MAX_TOOLS_PER_SERVER).flatMap((rawTool) => {
    if (!rawTool || typeof rawTool !== "object") return [];
    const toolObj = rawTool as Record<string, unknown>;
    const name = typeof toolObj["name"] === "string" ? toolObj["name"].trim() : "";
    if (!name) return [];
    const schema = toolObj["inputSchema"];
    const hint = (toolObj["annotations"] as { readOnlyHint?: unknown } | null | undefined)
      ?.readOnlyHint;
    const tool = {
      name,
      isReadOnly: typeof hint === "boolean" ? hint : undefined,
      description:
        typeof toolObj["description"] === "string"
          ? toolObj["description"]
          : `MCP tool ${name} from ${server.name}`,
      inputSchema:
        schema && typeof schema === "object" && !Array.isArray(schema)
          ? (schema as Record<string, unknown>)
          : { type: "object", properties: {} },
    };
    return [
      bind(tool, (client, input, callSignal) =>
        callRemoteTool(client, { server: server.name, name, input, meta }, callSignal, options)
      ),
    ];
  });
  for (const tool of resourceTools(server.name, offer.resources)) {
    bindings.push(
      bind(tool, async (client, input, callSignal) => {
        const requestSignal = AbortSignal.any([
          callSignal,
          AbortSignal.timeout(TOOL_CALL_TIMEOUT_MS),
        ]);
        const send = (method: string, requestParams: Record<string, unknown>) =>
          client.request(method, { ...requestParams, ...meta }, requestSignal);
        return formatMcpToolResult(await tool.call(send, input));
      })
    );
  }
  if (bindings.length === 0) await connection.close().catch(() => undefined);
  return bindings;
}

/**
 * Binds each tool of the user's MCP servers as `mcp_<server>_<tool>`. Requests go through the
 * SSRF-guarded HTTPS fetch: a server must be a public HTTPS endpoint. A server that cannot be
 * reached is skipped, so one broken connector never blocks a chat turn.
 */
export async function discoverMcpToolBindings(
  servers: readonly McpServerConfig[],
  signal: AbortSignal = new AbortController().signal,
  fetchImpl: McpFetch = fetchPublicHttpsOnce,
  options: DiscoveryOptions = {}
): Promise<McpToolBinding[]> {
  const perServer = await Promise.all(
    servers.map((server) => bindServerTools(server, signal, fetchImpl, options))
  );
  // Names are assigned once every server has answered, in server order, so they are unique
  // across servers and stable from turn to turn.
  const all = perServer.flat();
  const kept = all.slice(0, MAX_TOTAL_TOOLS);
  if (all.length > MAX_TOTAL_TOOLS) {
    const keptClosers = new Set(kept.map((binding) => binding.close));
    await Promise.allSettled(
      [...new Set(all.slice(MAX_TOTAL_TOOLS).map((binding) => binding.close))]
        .filter((close): close is () => Promise<void> => Boolean(close) && !keptClosers.has(close))
        .map((close) => close())
    );
  }
  const taken = new Set<string>();
  for (const binding of kept) {
    const { server, tool } = binding.origin!;
    binding.definition.name = mcpToolName(server, tool, taken);
  }
  markUnlisted(perServer);
  fitDescriptionBudget(kept.filter((binding) => !binding.isUnlisted));
  return kept;
}

/** Lists whole servers while they fit, in the user's order, and marks the tools of the others. */
function markUnlisted(perServer: readonly McpToolBinding[][]): void {
  let count = 0;
  let chars = 0;
  for (const bindings of perServer) {
    const size = JSON.stringify(bindings.map(({ definition }) => definition.input_schema)).length;
    if (count + bindings.length > MAX_LISTED_TOOLS || chars + size > MAX_LISTED_SCHEMA_CHARS) {
      for (const binding of bindings) binding.isUnlisted = true;
      continue;
    }
    count += bindings.length;
    chars += size;
  }
}

/**
 * Cuts the longest descriptions until all fit MAX_TOTAL_DESCRIPTION_CHARS: short ones are kept
 * whole and the rest share what is left equally, never below MIN_TOOL_DESCRIPTION_CHARS.
 */
function fitDescriptionBudget(bindings: readonly McpToolBinding[]): void {
  const lengths = bindings.map((binding) => binding.definition.description.length);
  if (lengths.reduce((sum, n) => sum + n, 0) <= MAX_TOTAL_DESCRIPTION_CHARS) return;
  const ascending = [...lengths].sort((a, b) => a - b);
  let remaining = MAX_TOTAL_DESCRIPTION_CHARS;
  let cap = MIN_TOOL_DESCRIPTION_CHARS;
  for (let i = 0; i < ascending.length; i += 1) {
    const share = Math.floor(remaining / (ascending.length - i));
    const length = ascending[i]!;
    if (length > share) {
      cap = Math.max(MIN_TOOL_DESCRIPTION_CHARS, share);
      break;
    }
    remaining -= length;
  }
  for (const binding of bindings) {
    const { description } = binding.definition;
    if (description.length > cap) binding.definition.description = description.slice(0, cap);
  }
}

/**
 * Deduplicates and invokes all `close` hooks on discovered MCP tool bindings.
 */
export async function closeMcpBindings(
  bindings: readonly McpToolBinding[] | undefined
): Promise<void> {
  if (!bindings || bindings.length === 0) return;
  const closeHandlers = [
    ...new Set(
      bindings
        .map((binding) => binding.close)
        .filter((fn): fn is () => Promise<void> => typeof fn === "function")
    ),
  ];
  if (closeHandlers.length > 0) {
    await Promise.allSettled(closeHandlers.map((closeFn) => closeFn()));
  }
}
