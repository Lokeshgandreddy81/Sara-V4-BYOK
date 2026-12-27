import assert from "node:assert/strict";
import test from "node:test";
import {
  answerElicitation,
  closeMcpBindings,
  discoverMcpToolBindings,
  mcpToolName,
} from "./subagentExternalAdapters.js";
import { formatMcpToolResult } from "./mcpToolResult.js";
import type { ChatElicitationField } from "@charan-interiors/contracts";
import { validateElicitationValues } from "./elicitationForm.js";

const VALID_TOOL_NAME = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;

test("MCP tool names fit every provider: 64 characters, valid, unique and stable", () => {
  const taken = new Set<string>();
  const longServer = "My Company Internal Engineering Tools Server";
  const longTool = "search_confluence_pages_using_cql_with_filters";
  const first = mcpToolName(longServer, longTool, taken);
  assert.match(first, VALID_TOOL_NAME);
  assert.ok(first.length <= 64);
  assert.equal(mcpToolName(longServer, longTool, new Set()), first, "stable across turns");

  // Different originals that sanitize alike must still get different names.
  const a = mcpToolName("docs", "Search.Pages", taken);
  const b = mcpToolName("docs", "search_pages", taken);
  const c = mcpToolName("Docs!", "search pages", taken);
  assert.equal(new Set([a, b, c]).size, 3);
  for (const name of [a, b, c]) assert.match(name, VALID_TOOL_NAME);

  // Names with no Latin characters still produce valid, distinct names.
  const d = mcpToolName("知识库", "搜索", taken);
  const e = mcpToolName("知识库", "列表", taken);
  assert.match(d, VALID_TOOL_NAME);
  assert.match(e, VALID_TOOL_NAME);
  assert.notEqual(d, e);
});

/** A Streamable HTTP MCP server whose tool list spans two pages. */
function pagedServer(serverTools: Array<Array<Record<string, unknown>>>) {
  const listCalls: unknown[] = [];
  const fetchImpl = async (_url: string, init: RequestInit): Promise<Response> => {
    if (init.method === "DELETE") return new Response(null, { status: 200 });
    const message = JSON.parse(String(init.body)) as {
      id?: number;
      method: string;
      params?: { cursor?: string };
    };
    if (message.id === undefined) return new Response(null, { status: 202 });
    if (message.method === "initialize") {
      return Response.json({
        jsonrpc: "2.0",
        id: message.id,
        result: { protocolVersion: "2025-06-18", capabilities: {} },
      });
    }
    if (message.method === "tools/list") {
      listCalls.push(message.params);
      const page = message.params?.cursor ? Number(message.params.cursor) : 0;
      return Response.json({
        jsonrpc: "2.0",
        id: message.id,
        result: {
          tools: serverTools[page] ?? [],
          ...(page + 1 < serverTools.length ? { nextCursor: String(page + 1) } : {}),
        },
      });
    }
    return Response.json({ jsonrpc: "2.0", id: message.id, result: { content: [] } });
  };
  return { fetchImpl, listCalls };
}

test("discovery follows tools/list pages and gives every tool a unique, valid name", async () => {
  const server = pagedServer([
    [
      { name: "search.pages", inputSchema: { type: "object", properties: {} } },
      {
        name: "a_tool_with_an_exceedingly_long_name_that_keeps_going_and_going",
        inputSchema: {
          $schema: "https://json-schema.org/draft/2020-12/schema",
          $defs: { Q: { type: "string" } },
          type: "object",
          properties: { q: { $ref: "#/$defs/Q" } },
        },
      },
    ],
    [{ name: "search_pages", inputSchema: { type: "object", properties: {} } }],
  ]);
  const bindings = await discoverMcpToolBindings(
    [
      { name: "Docs", url: "https://one.example.com/mcp" },
      { name: "docs!", url: "https://two.example.com/mcp" },
    ],
    new AbortController().signal,
    server.fetchImpl
  );
  try {
    assert.equal(bindings.length, 6);
    // Both servers are read in parallel; each asks for page one, then follows the cursor.
    assert.deepEqual(server.listCalls.map((params) => JSON.stringify(params)).sort(), [
      '{"cursor":"1"}',
      '{"cursor":"1"}',
      "{}",
      "{}",
    ]);
    const names = bindings.map((binding) => binding.definition.name);
    assert.equal(new Set(names).size, names.length);
    for (const name of names) assert.match(name, VALID_TOOL_NAME);
    // Schemas reach providers in portable form: refs inlined, meta keywords gone.
    const longTool = bindings[1]!.definition.input_schema;
    assert.deepEqual(longTool, { type: "object", properties: { q: { type: "string" } } });
  } finally {
    await closeMcpBindings(bindings);
  }
});

test("a big hosted server keeps all its tools (Gmail lists 25)", async () => {
  const tools = Array.from({ length: 40 }, (_, i) => ({
    name: `tool_${i}`,
    inputSchema: { type: "object", properties: {} },
  }));
  const server = pagedServer([tools]);
  const bindings = await discoverMcpToolBindings(
    [{ name: "Big", url: "https://big.example.com/mcp" }],
    new AbortController().signal,
    server.fetchImpl
  );
  try {
    assert.equal(bindings.length, 40);
  } finally {
    await closeMcpBindings(bindings);
  }
});

test("servers whose tools do not fit are kept for the search, whole, in the user's order", async () => {
  const tools = (count: number, extra: Record<string, unknown> = {}) =>
    Array.from({ length: count }, (_, i) => ({
      name: `tool_${i}`,
      description: "d".repeat(3_000),
      inputSchema: { type: "object", properties: {}, ...extra },
    }));
  const servers: Record<string, ReturnType<typeof pagedServer>> = {
    "first.example.com": pagedServer([tools(10)]),
    "large.example.com": pagedServer([tools(60), tools(60)]),
    "wordy.example.com": pagedServer([tools(2, { description: "d".repeat(80_000) })]),
    "last.example.com": pagedServer([tools(70)]),
    "over.example.com": pagedServer([tools(1)]),
  };
  const bindings = await discoverMcpToolBindings(
    Object.keys(servers).map((host) => ({ name: host.split(".")[0]!, url: `https://${host}/mcp` })),
    new AbortController().signal,
    (url, init) => servers[new URL(url).host]!.fetchImpl(url, init)
  );
  try {
    const listed: Record<string, [listed: number, all: number]> = {};
    for (const { origin, isUnlisted } of bindings) {
      const counts = (listed[origin!.server] ??= [0, 0]);
      counts[1] += 1;
      if (!isUnlisted) counts[0] += 1;
    }
    assert.deepEqual(listed, {
      first: [10, 10],
      large: [0, 120],
      wordy: [0, 2],
      last: [70, 70],
      over: [0, 1],
    });
    // The search shows a few tools at a time, so their descriptions are not cut.
    const large = bindings.find((binding) => binding.origin?.server === "large")!;
    assert.equal(large.definition.description.length, 3_000);
    assert.ok(bindings[0]!.definition.description.length < 1_000);
  } finally {
    await closeMcpBindings(bindings);
  }
});

test("a later page that fails does not cost the tools that already arrived", async () => {
  const server = pagedServer([
    [{ name: "first", inputSchema: { type: "object", properties: {} } }],
    [{ name: "second", inputSchema: { type: "object", properties: {} } }],
  ]);
  const bindings = await discoverMcpToolBindings(
    [{ name: "Docs", url: "https://docs.example.com/mcp" }],
    new AbortController().signal,
    async (url, init) =>
      String(init.body).includes('"cursor"')
        ? new Response("overloaded", { status: 503 })
        : server.fetchImpl(url, init)
  );
  try {
    assert.deepEqual(
      bindings.map((binding) => binding.definition.name),
      ["mcp_docs_first"]
    );
  } finally {
    await closeMcpBindings(bindings);
  }
});

test("tool descriptions are kept whole up to 4,000 characters, within a turn-wide budget", async () => {
  const describe = (n: number) => "d".repeat(n);
  const alone = pagedServer([
    [
      { name: "fs", description: describe(3_700), inputSchema: { type: "object" } },
      { name: "huge", description: describe(9_000), inputSchema: { type: "object" } },
    ],
  ]);
  const single = await discoverMcpToolBindings(
    [{ name: "HF", url: "https://hf.example.com/mcp" }],
    new AbortController().signal,
    alone.fetchImpl
  );
  try {
    assert.deepEqual(
      single.map((binding) => binding.definition.description.length),
      [3_700, 4_000]
    );
  } finally {
    await closeMcpBindings(single);
  }

  // 30 long descriptions (120K) and one short one: the short one stays whole, the rest share.
  const many = pagedServer([
    [
      { name: "short", description: describe(200), inputSchema: { type: "object" } },
      ...Array.from({ length: 30 }, (_, i) => ({
        name: `long_${i}`,
        description: describe(4_000),
        inputSchema: { type: "object" },
      })),
    ],
  ]);
  const crowded = await discoverMcpToolBindings(
    [{ name: "Big", url: "https://big.example.com/mcp" }],
    new AbortController().signal,
    many.fetchImpl
  );
  try {
    const lengths = crowded.map((binding) => binding.definition.description.length);
    assert.equal(lengths[0], 200);
    assert.ok(lengths.slice(1).every((n) => n === Math.floor((48_000 - 200) / 30)));
    assert.ok(lengths.reduce((sum, n) => sum + n, 0) <= 48_000);
  } finally {
    await closeMcpBindings(crowded);
  }
});

test("results of connectors keep their text whole, show pictures and describe other files", () => {
  const result = formatMcpToolResult({
    content: [
      { type: "text", text: "Found 2 files." },
      { type: "image", mimeType: "image/png", data: "A".repeat(4096) },
      { type: "audio", mimeType: "audio/wav", data: "AAAA" },
      { type: "resource", resource: { uri: "file:///notes.md", text: "# Notes" } },
      {
        type: "resource",
        resource: { uri: "file:///logo.png", mimeType: "image/png", blob: "AA" },
      },
      { type: "resource_link", name: "Spec", uri: "https://example.com/spec" },
    ],
  });
  assert.equal(result.isError, undefined);
  assert.equal(
    result.content,
    [
      "Found 2 files.",
      "[Image (image/png, 3 KB)]",
      "[Audio (audio/wav, 1 KB); not shown]",
      "[file:///notes.md]\n# Notes",
      "[Resource file:///logo.png (image/png, 1 KB)]",
      "[Link: Spec https://example.com/spec]",
    ].join("\n")
  );
  assert.doesNotMatch(result.content, /AAAA/);
  assert.deepEqual(result.images, [
    { mimeType: "image/png", base64Data: "A".repeat(4096) },
    { mimeType: "image/png", base64Data: "AA" },
  ]);

  assert.equal(
    formatMcpToolResult({ content: [], structuredContent: { count: 2 } }).content,
    '{"count":2}'
  );
  assert.deepEqual(formatMcpToolResult({ isError: true, content: [] }), {
    content: "The tool reported an error without details.",
    isError: true,
  });
  assert.equal(formatMcpToolResult({ content: [] }).content, "(no output)");

  const long = formatMcpToolResult({ content: [{ type: "text", text: "x".repeat(300_000) }] });
  assert.equal(long.content.length, 300_000);
});

const GOOGLE_APPROVAL = {
  method: "elicitation/create",
  params: {
    mode: "form",
    message: "Send this email to dana@example.com?",
    requestedSchema: {
      type: "object",
      required: ["approval_choice"],
      properties: {
        approval_choice: {
          type: "string",
          title: "Allow Gmail to send this email?",
          enum: ["ALLOW_ONCE", "ALLOW_TOOL_ALWAYS", "DENY_ONCE"],
          enumNames: ["Allow once", "Always allow", "Deny"],
        },
      },
    },
  },
};

/** Mirrors Google Workspace: a sensitive call returns `input_required` until it is answered. */
function confirmingServer() {
  const seen = { initialize: [] as unknown[], calls: [] as Array<Record<string, unknown>> };
  const fetchImpl = async (_url: string, init: RequestInit): Promise<Response> => {
    if (init.method === "DELETE") return new Response(null, { status: 200 });
    const message = JSON.parse(String(init.body)) as {
      id?: number;
      method: string;
      params?: Record<string, unknown>;
    };
    if (message.id === undefined) return new Response(null, { status: 202 });
    const reply = (result: unknown) => Response.json({ jsonrpc: "2.0", id: message.id, result });
    if (message.method === "initialize") {
      seen.initialize.push(message.params);
      return reply({ protocolVersion: "2025-06-18", capabilities: {} });
    }
    if (message.method === "tools/list") {
      return reply({ tools: [{ name: "send_message", inputSchema: { type: "object" } }] });
    }
    seen.calls.push(message.params ?? {});
    const responses = message.params?.["inputResponses"] as
      Record<string, { action: string; content?: { approval_choice?: string } }> | undefined;
    if (!responses) {
      return reply({
        resultType: "input_required",
        inputRequests: { approval_choice: GOOGLE_APPROVAL },
        requestState: "opaque-state-1",
      });
    }
    const choice = responses["approval_choice"]?.content?.approval_choice;
    return choice === "ALLOW_ONCE"
      ? reply({ content: [{ type: "text", text: "Sent message 18c2." }] })
      : reply({ isError: true, content: [{ type: "text", text: "UserDeniedAction" }] });
  };
  return { fetchImpl, seen };
}

test("Gmail's send confirmation reaches the user and their answer goes back to Google", async () => {
  for (const approved of [true, false]) {
    const server = confirmingServer();
    const asked: Array<{ server: string; tool: string; message: string }> = [];
    const bindings = await discoverMcpToolBindings(
      [{ name: "Gmail", url: "https://gmailmcp.googleapis.com/mcp/v1" }],
      new AbortController().signal,
      server.fetchImpl,
      {
        confirm: async ({ server: name, tool, message }) => {
          asked.push({ server: name, tool, message });
          return approved;
        },
      }
    );
    try {
      // The client says it can answer forms, at initialize and on every request.
      assert.deepEqual((server.seen.initialize[0] as { capabilities: unknown }).capabilities, {
        elicitation: {},
      });
      const result = await bindings[0]!.execute(
        { to: "dana@example.com" },
        new AbortController().signal
      );
      assert.deepEqual(asked, [
        { server: "Gmail", tool: "send_message", message: "Send this email to dana@example.com?" },
      ]);
      assert.equal(server.seen.calls.length, 2);
      const [first, second] = server.seen.calls;
      assert.deepEqual(
        (first!["_meta"] as Record<string, unknown>)["io.modelcontextprotocol/clientCapabilities"],
        { elicitation: { form: {} } }
      );
      // The call is repeated with the same arguments, Google's state, and the user's answer.
      assert.deepEqual(second!["arguments"], { to: "dana@example.com" });
      assert.equal(second!["requestState"], "opaque-state-1");
      assert.deepEqual(second!["inputResponses"], {
        approval_choice: {
          action: "accept",
          content: { approval_choice: approved ? "ALLOW_ONCE" : "DENY_ONCE" },
        },
      });
      assert.equal(result.isError, approved ? undefined : true);
      assert.match(result.content, approved ? /Sent message/ : /UserDeniedAction/);
    } finally {
      await closeMcpBindings(bindings);
    }
  }
});

test("without anyone to ask, Sara declares no form support and declines a confirmation", async () => {
  const server = confirmingServer();
  const bindings = await discoverMcpToolBindings(
    [{ name: "Gmail", url: "https://gmailmcp.googleapis.com/mcp/v1" }],
    new AbortController().signal,
    server.fetchImpl
  );
  try {
    assert.deepEqual((server.seen.initialize[0] as { capabilities: unknown }).capabilities, {});
    const result = await bindings[0]!.execute({}, new AbortController().signal);
    assert.equal(server.seen.calls[0]!["_meta"], undefined);
    assert.deepEqual(server.seen.calls[1]!["inputResponses"], {
      approval_choice: { action: "decline" },
    });
    assert.equal(result.isError, true);
  } finally {
    await closeMcpBindings(bindings);
  }
});

test("without a form prompt, only confirmations are collected and other forms are declined", async () => {
  let asked = 0;
  const ask = async () => {
    asked += 1;
    return true;
  };
  assert.deepEqual(await answerElicitation(GOOGLE_APPROVAL.params, { ask }), {
    action: "accept",
    content: { approval_choice: "ALLOW_ONCE" },
  });
  assert.deepEqual(
    await answerElicitation(
      {
        message: "Proceed?",
        requestedSchema: { type: "object", properties: { ok: { type: "boolean" } } },
      },
      { ask }
    ),
    { action: "accept", content: { ok: true } }
  );
  for (const params of [
    { message: "Your email?", requestedSchema: { properties: { email: { type: "string" } } } },
    {
      message: "Two fields",
      requestedSchema: { properties: { a: { type: "boolean" }, b: { type: "boolean" } } },
    },
    { mode: "url", message: "Open this", url: "https://example.com", elicitationId: "e1" },
  ]) {
    assert.deepEqual(await answerElicitation(params, { ask }), { action: "decline" });
  }
  assert.equal(asked, 2);
});

test("a server's elicitation/create request in the call stream is answered on the same session", async () => {
  const posted: Array<Record<string, unknown>> = [];
  const fetchImpl = async (_url: string, init: RequestInit): Promise<Response> => {
    if (init.method === "DELETE") return new Response(null, { status: 200 });
    const message = JSON.parse(String(init.body)) as Record<string, unknown>;
    posted.push(message);
    if (message["id"] === undefined || message["method"] === undefined) {
      return new Response(null, { status: 202 });
    }
    const id = message["id"];
    if (message["method"] === "initialize") {
      return Response.json({ jsonrpc: "2.0", id, result: { protocolVersion: "2025-06-18" } });
    }
    if (message["method"] === "tools/list") {
      return Response.json({
        jsonrpc: "2.0",
        id,
        result: { tools: [{ name: "delete_event", inputSchema: { type: "object" } }] },
      });
    }
    // The server asks mid-call over the event stream (with an id equal to ours), then answers.
    const events = [
      { jsonrpc: "2.0", id, method: "elicitation/create", params: GOOGLE_APPROVAL.params },
      { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "Event deleted." }] } },
    ]
      .map((event) => `data: ${JSON.stringify(event)}\n\n`)
      .join("");
    return new Response(events, { headers: { "content-type": "text/event-stream" } });
  };
  const bindings = await discoverMcpToolBindings(
    [{ name: "Calendar", url: "https://calendar.example.com/mcp" }],
    new AbortController().signal,
    fetchImpl,
    { confirm: async () => true }
  );
  try {
    const result = await bindings[0]!.execute({ eventId: "e1" }, new AbortController().signal);
    assert.equal(result.content, "Event deleted.");
    const answer = posted.find((message) => "result" in message);
    assert.ok(answer, "the client answered the server's request");
    assert.deepEqual(answer["result"], {
      action: "accept",
      content: { approval_choice: "ALLOW_ONCE" },
    });
  } finally {
    await closeMcpBindings(bindings);
  }
});

test("servers that keep a session get the capability at initialize only, not on each request", async () => {
  const server = confirmingServer();
  const withSession = async (url: string, init: RequestInit): Promise<Response> => {
    const res = await server.fetchImpl(url, init);
    const headers = new Headers(res.headers);
    headers.set("mcp-session-id", "session-1");
    return new Response(res.body, { status: res.status, headers });
  };
  const bindings = await discoverMcpToolBindings(
    [{ name: "Exa-like", url: "https://stateful.example.com/mcp" }],
    new AbortController().signal,
    withSession,
    { confirm: async () => true }
  );
  try {
    assert.deepEqual((server.seen.initialize[0] as { capabilities: unknown }).capabilities, {
      elicitation: {},
    });
    await bindings[0]!.execute({}, new AbortController().signal);
    for (const call of server.seen.calls) assert.equal(call["_meta"], undefined);
  } finally {
    await closeMcpBindings(bindings);
  }
});

test("other forms go to the form prompt with their fields, and the answers go back", async () => {
  const seen: Array<{ message: string; names: string[] }> = [];
  const answer = await answerElicitation(
    {
      message: "Which team should own this issue?",
      requestedSchema: {
        type: "object",
        required: ["team"],
        properties: { team: { type: "string", enum: ["eng", "ops"] }, note: { type: "string" } },
      },
    },
    {
      ask: async () => {
        throw new Error("not a confirmation");
      },
      requestForm: async (message, fields) => {
        seen.push({ message, names: fields.map((field) => field.name) });
        return { action: "accept", content: { team: "eng" } };
      },
    }
  );
  assert.deepEqual(seen, [
    { message: "Which team should own this issue?", names: ["team", "note"] },
  ]);
  assert.deepEqual(answer, { action: "accept", content: { team: "eng" } });
  // A form Sara can't show is declined even when there is a form prompt.
  assert.deepEqual(
    await answerElicitation(
      { message: "Upload", requestedSchema: { properties: { f: { type: "object" } } } },
      { requestForm: async () => ({ action: "accept", content: {} }) }
    ),
    { action: "decline" }
  );
});

/**
 * An older HTTP+SSE server whose `tools/call` asks a question on the shared stream (with an id
 * equal to the call's) and finishes only after the client answers it.
 */
function askingLegacyServer() {
  const encoder = new TextEncoder();
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
  const send = (event: string, data: unknown) =>
    stream?.enqueue(
      encoder.encode(
        `event: ${event}\ndata: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`
      )
    );
  const answers: Array<Record<string, unknown>> = [];
  const waiting = new Map<unknown, (answer: Record<string, unknown>) => void>();
  let questions = 0;
  const fetchImpl = async (url: string, init: RequestInit): Promise<Response> => {
    if (init.method === "GET") {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          stream = controller;
          send("endpoint", "/messages?sessionId=s1");
        },
      });
      return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
    }
    if (url === "https://old.example.com/sse") return new Response("no", { status: 405 });
    const message = JSON.parse(String(init.body)) as Record<string, unknown>;
    if (message["method"] === undefined) {
      // The client's answer to our question.
      answers.push(message);
      waiting.get(message["id"])?.(message);
      return new Response("Accepted", { status: 202 });
    }
    const id = message["id"];
    queueMicrotask(() => {
      if (id === undefined) return;
      if (message["method"] === "initialize") {
        send("message", { jsonrpc: "2.0", id, result: { protocolVersion: "2024-11-05" } });
      } else if (message["method"] === "tools/list") {
        send("message", {
          jsonrpc: "2.0",
          id,
          result: { tools: [{ name: "publish", inputSchema: { type: "object" } }] },
        });
      } else {
        const questionId = `q${++questions}`;
        waiting.set(questionId, (answer) => {
          const result = answer["result"] as { action?: string; content?: { ok?: boolean } };
          send("message", {
            jsonrpc: "2.0",
            id,
            result: {
              content: [
                {
                  type: "text",
                  text: answer["error"]
                    ? "not answered"
                    : result?.content?.ok
                      ? "published"
                      : "cancelled",
                },
              ],
            },
          });
        });
        send("message", {
          jsonrpc: "2.0",
          id: questionId,
          method: "elicitation/create",
          params: {
            message: "Publish this post?",
            requestedSchema: { type: "object", properties: { ok: { type: "boolean" } } },
          },
        });
      }
    });
    return new Response("Accepted", { status: 202 });
  };
  return { fetchImpl, answers };
}

test("the older SSE transport answers a server's question for the one call in flight", async () => {
  const server = askingLegacyServer();
  const asked: string[] = [];
  const bindings = await discoverMcpToolBindings(
    [{ name: "Old", url: "https://old.example.com/sse" }],
    new AbortController().signal,
    server.fetchImpl,
    {
      confirm: async ({ tool, message }) => {
        asked.push(`${tool}: ${message}`);
        return true;
      },
    }
  );
  try {
    const result = await bindings[0]!.execute({}, new AbortController().signal);
    assert.equal(result.content, "published");
    assert.deepEqual(asked, ["publish: Publish this post?"]);
    assert.deepEqual(server.answers[0], {
      jsonrpc: "2.0",
      id: "q1",
      result: { action: "accept", content: { ok: true } },
    });
  } finally {
    await closeMcpBindings(bindings);
  }
});

test("with two calls in flight, the older SSE transport refuses rather than guess the call", async () => {
  const server = askingLegacyServer();
  let asked = 0;
  const bindings = await discoverMcpToolBindings(
    [{ name: "Old", url: "https://old.example.com/sse" }],
    new AbortController().signal,
    server.fetchImpl,
    {
      confirm: async () => {
        asked += 1;
        return true;
      },
    }
  );
  try {
    const results = await Promise.all([
      bindings[0]!.execute({}, new AbortController().signal),
      bindings[0]!.execute({}, new AbortController().signal),
    ]);
    assert.equal(asked, 0);
    assert.deepEqual(
      results.map((result) => result.content),
      ["not answered", "not answered"]
    );
    assert.ok(server.answers.every((answer) => answer["error"]));
  } finally {
    await closeMcpBindings(bindings);
  }
});

/**
 * The form of `trigger-elicitation-request` in the official MCP reference server
 * (@modelcontextprotocol/server-everything 2.4.1), copied field for field: one of each type that
 * form elicitation supports.
 */
const REFERENCE_FORM = {
  type: "object",
  required: ["name"],
  properties: {
    name: { title: "String", type: "string", description: "Your full, legal name" },
    check: { title: "Boolean", type: "boolean", description: "Agree to the terms and conditions" },
    firstLine: {
      title: "String with default",
      type: "string",
      default: "It was a dark and stormy night.",
    },
    email: { title: "String with email format", type: "string", format: "email" },
    homepage: { type: "string", format: "uri", title: "String with uri format" },
    birthdate: { title: "String with date format", type: "string", format: "date" },
    integer: { title: "Integer", type: "integer", minimum: 1, maximum: 100, default: 42 },
    number: {
      title: "Number in range 1-1000",
      type: "number",
      minimum: 0,
      maximum: 1000,
      default: 3.14,
    },
    untitledSingleSelectEnum: {
      type: "string",
      title: "Untitled Single Select Enum",
      enum: ["Monica", "Rachel", "Joey", "Chandler", "Ross", "Phoebe"],
      default: "Monica",
    },
    untitledMultipleSelectEnum: {
      type: "array",
      title: "Untitled Multiple Select Enum",
      minItems: 1,
      maxItems: 3,
      items: { type: "string", enum: ["Guitar", "Piano", "Violin", "Drums", "Bass"] },
      default: ["Guitar"],
    },
    titledSingleSelectEnum: {
      type: "string",
      title: "Titled Single Select Enum",
      oneOf: [
        { const: "hero-1", title: "Superman" },
        { const: "hero-2", title: "Green Lantern" },
        { const: "hero-3", title: "Wonder Woman" },
      ],
      default: "hero-1",
    },
    titledMultipleSelectEnum: {
      type: "array",
      title: "Titled Multiple Select Enum",
      minItems: 1,
      maxItems: 3,
      items: {
        anyOf: [
          { const: "fish-1", title: "Tuna" },
          { const: "fish-2", title: "Salmon" },
          { const: "fish-3", title: "Trout" },
        ],
      },
      default: ["fish-1"],
    },
    legacyTitledEnum: {
      type: "string",
      title: "Legacy Titled Single Select Enum",
      enum: ["pet-1", "pet-2", "pet-3", "pet-4", "pet-5"],
      enumNames: ["Cats", "Dogs", "Birds", "Fish", "Reptiles"],
      default: "pet-1",
    },
  },
};

test("the MCP reference server's sample form is shown in full and the answers go back in its format", async () => {
  const calls: Array<Record<string, unknown>> = [];
  // Speaks the TypeScript SDK's in-band rounds: `input_required` keyed "form", then the retry
  // carries `inputResponses.form` as { action, content }.
  const fetchImpl = async (_url: string, init: RequestInit): Promise<Response> => {
    if (init.method === "DELETE") return new Response(null, { status: 200 });
    const message = JSON.parse(String(init.body)) as {
      id?: number;
      method: string;
      params?: Record<string, unknown>;
    };
    if (message.id === undefined) return new Response(null, { status: 202 });
    const reply = (result: unknown) => Response.json({ jsonrpc: "2.0", id: message.id, result });
    if (message.method === "initialize") {
      return reply({ protocolVersion: "2025-06-18", capabilities: { tools: {} } });
    }
    if (message.method === "tools/list") {
      return reply({
        tools: [{ name: "trigger-elicitation-request", inputSchema: { type: "object" } }],
      });
    }
    calls.push(message.params ?? {});
    const responses = message.params?.["inputResponses"] as
      Record<string, { action: string; content?: Record<string, unknown> }> | undefined;
    const answer = responses?.["form"];
    if (!answer) {
      return reply({
        resultType: "input_required",
        inputRequests: {
          form: {
            method: "elicitation/create",
            params: {
              mode: "form",
              message: "Please provide inputs for the following fields:",
              requestedSchema: REFERENCE_FORM,
            },
          },
        },
      });
    }
    return reply({
      content: [
        { type: "text", text: `action=${answer.action} ${JSON.stringify(answer.content)}` },
      ],
    });
  };

  const shown: ChatElicitationField[][] = [];
  const bindings = await discoverMcpToolBindings(
    [{ name: "Everything", url: "https://everything.example.com/mcp" }],
    undefined,
    fetchImpl,
    {
      confirm: async () => false,
      requestForm: async ({ fields }) => {
        shown.push(fields);
        const result = validateElicitationValues(fields, {
          name: "Ada Lovelace",
          check: true,
          email: "ada@example.com",
          integer: 7,
          untitledMultipleSelectEnum: ["Piano", "Piano", "Bass"],
          titledSingleSelectEnum: "hero-3",
          titledMultipleSelectEnum: ["fish-2"],
          legacyTitledEnum: "pet-2",
          notOnTheForm: "dropped",
        });
        assert.equal(result.ok, true);
        return { action: "accept", content: result.ok ? result.content : {} };
      },
    }
  );
  try {
    const result = await bindings[0]!.execute({}, new AbortController().signal);
    assert.equal(shown.length, 1);
    assert.deepEqual(
      shown[0]!.map((field) => field.name),
      Object.keys(REFERENCE_FORM.properties),
      "every field of the reference form is shown"
    );
    const byName = new Map(shown[0]!.map((field) => [field.name, field]));
    assert.equal(byName.get("titledSingleSelectEnum")?.kind, "choice");
    const pets = byName.get("legacyTitledEnum");
    assert.ok(pets?.kind === "choice");
    assert.deepEqual(
      pets.options.map((option) => option.label),
      ["Cats", "Dogs", "Birds", "Fish", "Reptiles"]
    );
    assert.equal(calls.length, 2);
    const sent = (
      calls[1]!["inputResponses"] as Record<string, { action: string; content: unknown }>
    ).form!;
    assert.equal(sent.action, "accept");
    assert.deepEqual(sent.content, {
      name: "Ada Lovelace",
      check: true,
      email: "ada@example.com",
      integer: 7,
      untitledMultipleSelectEnum: ["Piano", "Bass"],
      titledSingleSelectEnum: "hero-3",
      titledMultipleSelectEnum: ["fish-2"],
      legacyTitledEnum: "pet-2",
    });
    assert.equal(result.isError, undefined);
    assert.match(result.content, /action=accept/);
  } finally {
    await closeMcpBindings(bindings);
  }
});

/** A service with one tool and two things to read. Counts what it is asked. */
function serviceWithResources() {
  const asked: string[] = [];
  let isDown = false;
  const fetchImpl = async (_url: string, init: RequestInit): Promise<Response> => {
    if (init.method === "DELETE") return new Response(null, { status: 200 });
    const { id, method, params } = JSON.parse(String(init.body)) as {
      id?: number;
      method: string;
      params?: Record<string, unknown>;
    };
    asked.push(method);
    if (isDown) return new Response("down", { status: 503 });
    if (id === undefined) return new Response(null, { status: 202 });
    const results: Record<string, unknown> = {
      initialize: { protocolVersion: "2025-06-18", capabilities: { tools: {}, resources: {} } },
      "tools/list": { tools: [{ name: "search", inputSchema: { type: "object" } }] },
      "resources/list": {
        resources: [{ uri: "file:///plan.md", name: "Plan", mimeType: "text/markdown" }],
      },
      "resources/templates/list": {
        resourceTemplates: [{ uriTemplate: "file:///{path}", name: "Any file" }],
      },
      "resources/read": { contents: [{ uri: params?.["uri"], text: "Ship on Friday." }] },
      "tools/call": { content: [{ type: "text", text: "found" }] },
    };
    return Response.json({ jsonrpc: "2.0", id, result: results[method] });
  };
  return { asked, fetchImpl, goDown: (down: boolean) => (isDown = down) };
}

const signalForTest = () => new AbortController().signal;

test("what a connector has to read can be listed and read", async () => {
  const service = serviceWithResources();
  const bindings = await discoverMcpToolBindings(
    [{ name: "Files", url: "https://files.example.com/mcp" }],
    signalForTest(),
    service.fetchImpl,
    { withResources: true }
  );
  assert.deepEqual(
    bindings.map(({ definition }) => definition.name),
    ["mcp_files_search", "mcp_files_list_resources", "mcp_files_read_resource"]
  );
  const [, list, read] = bindings;
  assert.match(read!.definition.description, /file:\/\/\/plan\.md \(Plan, text\/markdown\)/);
  assert.match(read!.definition.description, /file:\/\/\/\{path\} \(Any file\)/);
  assert.match((await list!.execute({}, signalForTest())).content, /plan\.md[\s\S]*\{path\}/);
  assert.deepEqual(await read!.execute({ uri: "file:///plan.md" }, signalForTest()), {
    content: "[file:///plan.md]\nShip on Friday.",
  });
  assert.equal((await read!.execute({}, signalForTest())).isError, true);
  await closeMcpBindings(bindings);
});

test("the tools of a connector are remembered for the same user and the same access only", async () => {
  const service = serviceWithResources();
  const find = (rememberFor: string, bearerToken: string) =>
    discoverMcpToolBindings(
      [{ name: "Files", url: "https://remembered.example.com/mcp", bearerToken }],
      signalForTest(),
      service.fetchImpl,
      { rememberFor }
    );
  await closeMcpBindings(await find("ann", "one"));
  assert.ok(service.asked.includes("tools/list"));

  service.asked.length = 0;
  const again = await find("ann", "one");
  assert.equal(again.length, 1);
  assert.deepEqual(service.asked, [], "a remembered list costs no request");
  assert.equal((await again[0]!.execute({}, signalForTest())).content, "found");
  assert.deepEqual(service.asked, ["initialize", "notifications/initialized", "tools/call"]);

  service.asked.length = 0;
  await find("ann", "two");
  await find("ben", "one");
  assert.equal(service.asked.filter((method) => method === "tools/list").length, 2);
});

test("a failed call makes Sara ask a connector again, and one that is down is left alone", async () => {
  const service = serviceWithResources();
  const find = () =>
    discoverMcpToolBindings(
      [{ name: "Files", url: "https://flaky.example.com/mcp" }],
      signalForTest(),
      service.fetchImpl,
      { rememberFor: "ann" }
    );
  const bindings = await find();
  service.goDown(true);
  assert.equal((await bindings[0]!.execute({}, signalForTest())).isError, true);

  service.asked.length = 0;
  assert.deepEqual(await find(), []);
  assert.ok(service.asked.length > 0, "the list was forgotten after the failed call");
  service.asked.length = 0;
  assert.deepEqual(await find(), []);
  assert.deepEqual(service.asked, [], "it is not tried again for each message");
});
