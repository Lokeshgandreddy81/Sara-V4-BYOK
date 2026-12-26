import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { runProviderToolLoop } from "../application/providerToolLoop.js";
import type {
  SwarmToolStreamEvent,
  SwarmToolTurnMessage,
} from "../application/swarmToolTurnAdapter.js";
import { classifyProviderFailure } from "./providerErrors.js";
import { createSwarmToolTurnAdapter } from "./swarmToolAdapters.js";

type JsonRecord = Record<string, unknown>;
type AdapterParams = Parameters<typeof createSwarmToolTurnAdapter>[0];

const API_KEY = "fixture-openai-key";
const SEARCH_TOOL = {
  name: "search",
  description: "Search.",
  inputSchema: { type: "object", properties: { q: { type: "string" } } },
};

const REASONING = { type: "reasoning", id: "rs_1", summary: [], encrypted_content: "sealed" };
const SEARCH_CALL = {
  type: "function_call",
  id: "fc_1",
  call_id: "call_1",
  name: "search",
  arguments: '{"q":"rafts"}',
  status: "completed",
};

function sse(events: readonly JsonRecord[]): Response {
  const body = events
    .map((event) => `event: ${String(event["type"])}\ndata: ${JSON.stringify(event)}\n\n`)
    .join("");
  return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
}

const textDelta = (delta: string, item = "msg_1") => ({
  type: "response.output_text.delta",
  item_id: item,
  delta,
});
const itemDone = (item: JsonRecord) => ({ type: "response.output_item.done", item });
const completed = (response: JsonRecord = {}) => ({
  type: "response.completed",
  response: { status: "completed", ...response },
});

function mockOpenAi(t: TestContext, ...responses: Array<() => Response>) {
  const requests: Array<{ url: string; body: JsonRecord }> = [];
  t.mock.method(globalThis, "fetch", async (url: unknown, init?: RequestInit) => {
    requests.push({ url: String(url), body: JSON.parse(String(init?.body)) as JsonRecord });
    const respond = responses[Math.min(requests.length, responses.length) - 1];
    assert.ok(respond, "unexpected request");
    return respond();
  });
  return requests;
}

function adapterFor(params: Partial<AdapterParams> = {}) {
  const adapter = createSwarmToolTurnAdapter({
    modelId: "gpt-6.2-sol",
    injectedApiKey: API_KEY,
    ...params,
  });
  assert.ok(adapter?.streamToolTurn);
  return adapter;
}

async function streamTurn(
  messages: SwarmToolTurnMessage[] = [{ role: "user", content: "Go." }],
  params: Partial<AdapterParams> = {}
) {
  const events: SwarmToolStreamEvent[] = [];
  const result = await adapterFor(params).streamToolTurn!(
    {
      messages,
      systemPrompt: "Be useful.",
      tools: [SEARCH_TOOL],
      signal: new AbortController().signal,
      maxOutputTokens: 2_000,
    },
    (event) => events.push(event)
  );
  return { result, events };
}

test("an OpenAI tool turn goes to the Responses API and is not stored there", async (t) => {
  const requests = mockOpenAi(t, () => sse([textDelta("Hi"), completed()]));
  await streamTurn(undefined, { effort: "Max" });

  assert.equal(requests[0]?.url, "https://api.openai.com/v1/responses");
  const { tools, ...body } = requests[0]!.body;
  assert.deepEqual(body, {
    model: "gpt-6.2-sol",
    instructions: "Be useful.",
    input: [{ role: "user", content: "Go." }],
    max_output_tokens: 2_000,
    store: false,
    reasoning: { effort: "max", summary: "auto" },
    tool_choice: "auto",
    stream: true,
  });
  const [tool] = tools as JsonRecord[];
  assert.equal(tool?.["name"], "search");
  assert.equal(tool?.["strict"], false);
});

test("behind a proxy, only models that need the Responses API use it", async (t) => {
  const requests = mockOpenAi(
    t,
    () => Response.json({ choices: [{ message: { content: "Hi" } }] }),
    () => sse([textDelta("Hi"), completed()])
  );
  const proxy = {
    modelId: "custom-model",
    customProvider: "openai" as const,
    injectedBaseUrl: "https://1.1.1.1/v1",
  };
  const older = await streamTurn(undefined, { ...proxy, customModel: "gpt-4o" });
  const newer = await streamTurn(undefined, { ...proxy, customModel: "openai/gpt-6-luna" });
  assert.deepEqual([older.result.text, newer.result.text], ["Hi", "Hi"]);
  assert.deepEqual(
    requests.map((request) => request.url),
    ["https://1.1.1.1/v1/chat/completions", "https://1.1.1.1/v1/responses"]
  );
});

test("text, a tool call and usage arrive as the stream produces them", async (t) => {
  mockOpenAi(t, () =>
    sse([
      { type: "response.created", response: { status: "in_progress" } },
      itemDone(REASONING),
      textDelta("Looking "),
      textDelta("it up."),
      { type: "response.output_item.added", item: { ...SEARCH_CALL, arguments: "" } },
      { type: "response.function_call_arguments.delta", item_id: "fc_1", delta: '{"q":' },
      itemDone(SEARCH_CALL),
      completed({
        usage: {
          input_tokens: 90,
          output_tokens: 30,
          total_tokens: 120,
          input_tokens_details: { cached_tokens: 64 },
        },
      }),
    ])
  );
  const { result, events } = await streamTurn();

  assert.deepEqual(
    events.map((event) => event.type),
    ["text_delta", "text_delta", "tool_call_start", "tool_call_ready", "usage", "finish"]
  );
  assert.equal(result.text, "Looking it up.");
  assert.equal(result.stopReason, "tool_use");
  assert.deepEqual(result.toolCalls[0]?.input, { q: "rafts" });
  assert.deepEqual(result.usage, {
    inputTokens: 90,
    outputTokens: 30,
    totalTokens: 120,
    cachedTokens: 64,
  });
});

test("after a tool call the model gets its own items back, reasoning included", async (t) => {
  const remark = {
    type: "message",
    id: "msg_1",
    role: "assistant",
    phase: "commentary",
    content: [{ type: "output_text", text: "Looking it up." }],
  };
  const requests = mockOpenAi(
    t,
    () =>
      sse([
        itemDone(REASONING),
        textDelta("Looking it up."),
        itemDone(remark),
        itemDone(SEARCH_CALL),
        completed(),
      ]),
    () => sse([textDelta("Found it.", "msg_2"), completed()])
  );
  const result = await runProviderToolLoop({
    adapter: adapterFor(),
    messages: [{ role: "user", content: "Go." }],
    systemInstruction: "Be useful.",
    conversationId: "conv-responses-replay",
    tools: [SEARCH_TOOL],
    sleep: async () => undefined,
    onDelta: () => undefined,
    executeCustomTool: async () => ({ content: "a result" }),
  });

  assert.equal(result.finalText, "Found it.");
  assert.deepEqual(requests[1]?.body["input"], [
    { role: "user", content: "Go." },
    REASONING,
    remark,
    SEARCH_CALL,
    { type: "function_call_output", call_id: "call_1", output: "a result" },
  ]);
});

test("a tool turn Sara has no original items for is rebuilt from its parts", async (t) => {
  const requests = mockOpenAi(t, () => sse([textDelta("Done."), completed()]));
  await streamTurn([
    {
      role: "user",
      content: [
        { type: "text", text: "What is this?" },
        { type: "image", source: { type: "base64", media_type: "image/png", data: "aW1n" } },
      ],
    },
    {
      role: "assistant",
      content: [
        { type: "text", text: "Checking." },
        // Only one of the two calls it came with survived, so its items cannot go back as they were.
        {
          type: "tool_use",
          id: "call_1",
          name: "search",
          input: { q: "rafts" },
          reasoningDetails: [REASONING, SEARCH_CALL, { ...SEARCH_CALL, call_id: "call_2" }],
        },
      ],
    },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "call_1", content: "ok" }] },
  ]);

  assert.deepEqual(requests[0]?.body["input"], [
    {
      role: "user",
      content: [
        { type: "input_text", text: "What is this?" },
        { type: "input_image", image_url: "data:image/png;base64,aW1n" },
      ],
    },
    { role: "assistant", content: "Checking." },
    { type: "function_call", call_id: "call_1", name: "search", arguments: '{"q":"rafts"}' },
    { type: "function_call_output", call_id: "call_1", output: "ok" },
  ]);
});

test("a remark and the answer after it are separate paragraphs", async (t) => {
  mockOpenAi(t, () =>
    sse([textDelta("One moment.", "msg_1"), textDelta("Rafts float.", "msg_2"), completed()])
  );
  assert.equal((await streamTurn()).result.text, "One moment.\n\nRafts float.");
});

test("a call cut off by the output limit is not run", async (t) => {
  mockOpenAi(t, () =>
    sse([
      textDelta("Let me"),
      itemDone({ ...SEARCH_CALL, arguments: '{"q":"ra', status: "incomplete" }),
      {
        type: "response.incomplete",
        response: { incomplete_details: { reason: "max_output_tokens" } },
      },
    ])
  );
  const { result, events } = await streamTurn();
  assert.deepEqual(result.toolCalls, []);
  assert.equal(result.stopReason, "max_tokens");
  assert.ok(!events.some((event) => event.type === "tool_call_ready"));
});

test("a policy stop gives its reason and is not asked again", async (t) => {
  const requests = mockOpenAi(t, () =>
    sse([
      {
        type: "response.incomplete",
        response: { incomplete_details: { reason: "content_filter" } },
      },
    ])
  );
  assert.equal((await streamTurn()).result.emptyReason, "FINISH_REASON:CONTENT_FILTER");
  assert.equal(requests.length, 1);
});

test("failures reported inside the stream are classified like HTTP failures", async (t) => {
  const failed = (code: string) => ({
    type: "response.failed",
    response: { status: "failed", error: { code, message: "It broke." } },
  });
  const cases = [
    [failed("server_error"), "provider_unavailable"],
    [failed("rate_limit_exceeded"), "rate_limit"],
    [{ type: "error", code: "server_error", message: "It broke." }, "provider_unavailable"],
  ] as const;
  let event: JsonRecord = {};
  mockOpenAi(t, () => sse([event]));
  for (const [failure, category] of cases) {
    event = failure;
    await assert.rejects(streamTurn(), (error: unknown) => {
      assert.equal(classifyProviderFailure(error), category);
      return true;
    });
  }
});

test("text that already arrived is kept when the stream breaks off", async (t) => {
  mockOpenAi(t, () => sse([textDelta("Rafts float because")]));
  const { result } = await streamTurn();
  assert.equal(result.text, "Rafts float because");
  assert.equal(result.stopReason, "interrupted");
});
