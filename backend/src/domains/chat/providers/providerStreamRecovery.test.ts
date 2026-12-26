import assert from "node:assert/strict";
import test, { mock, type TestContext } from "node:test";
import { runTurnWithResilience } from "../application/agentLoopResilience.js";
import { stripChatProgressMetadata } from "../application/chatProgress.js";
import { runProviderToolLoop } from "../application/providerToolLoop.js";
import {
  consumeSseFrames,
  type SwarmToolStreamEvent,
  type SwarmToolTurnAdapter,
} from "../application/swarmToolTurnAdapter.js";
import { createAnthropicSwarmToolTurnAdapter } from "./anthropicSwarmToolAdapter.js";
import { createGeminiSwarmToolTurnAdapter } from "./geminiSwarmToolAdapter.js";
import { generateMultiProviderChatStream } from "./llm.service.js";
import { createOpenAiCompatibleSwarmToolTurnAdapter } from "./openAiCompatibleSwarmToolAdapter.js";
import {
  actionableProviderError,
  classifyProviderFailure,
  ProviderHttpError,
  ProviderStalledError,
} from "./providerErrors.js";

const encoder = new TextEncoder();
const SSE_HEADERS = { "Content-Type": "text/event-stream" };

const text = (content: string) => frame({ choices: [{ delta: { content } }] });
const finish = (reason: string) => frame({ choices: [{ delta: {}, finish_reason: reason }] });
const toolFragment = (call: Record<string, unknown>) =>
  frame({ choices: [{ delta: { tool_calls: [call] } }] });
const DONE = "data: [DONE]\n\n";

function frame(data: unknown): string {
  return `data: ${JSON.stringify(data)}\n\n`;
}

/** A provider that sends `chunks`, then closes, errors, or keeps the connection open. */
function sse(chunks: string[], ending: "close" | "hang" | Error = "close"): Response {
  const queue = [...chunks];
  return new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        const next = queue.shift();
        if (next !== undefined) controller.enqueue(encoder.encode(next));
        else if (ending === "close") controller.close();
        else if (ending instanceof Error) controller.error(ending);
        else return new Promise(() => undefined);
      },
    }),
    { headers: SSE_HEADERS }
  );
}

function droppedConnection(): Error {
  const cause = Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" });
  return new TypeError("terminated", { cause });
}

function mockProvider(t: TestContext, respond: (call: number) => Response) {
  const requests: Array<Record<string, unknown>> = [];
  t.mock.method(globalThis, "fetch", async (_url: unknown, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return respond(requests.length);
  });
  return requests;
}

const credentials = {
  injectedApiKey: "fixture-key-1234567890",
  injectedBaseUrl: "https://1.1.1.1/v1",
};

const adapters = {
  openai: () =>
    createOpenAiCompatibleSwarmToolTurnAdapter({ modelId: "deepseek-v4.1-flash", ...credentials })!,
  anthropic: () =>
    createAnthropicSwarmToolTurnAdapter({ modelId: "claude-sonnet-5.5", ...credentials })!,
  gemini: () => createGeminiSwarmToolTurnAdapter({ modelId: "gemini-3.8-flash", ...credentials })!,
};

async function runLoop(adapter: SwarmToolTurnAdapter) {
  const deltas: string[] = [];
  const executed: Array<Record<string, unknown>> = [];
  const toolEvents: string[] = [];
  const result = await runProviderToolLoop({
    adapter,
    messages: [{ role: "user", content: "Go." }],
    systemInstruction: "Be useful.",
    conversationId: "conv-stream-recovery",
    tools: [
      { name: "search", description: "Search.", inputSchema: { type: "object", properties: {} } },
    ],
    sleep: async () => undefined,
    onDelta: (delta) => deltas.push(delta),
    onToolEvent: (event) => toolEvents.push(`${event.toolName}:${event.status}`),
    executeCustomTool: async (name, input) => {
      executed.push({ name, ...input });
      return { content: "ok" };
    },
  });
  return { result, deltas, executed, toolEvents };
}

async function streamTurn(adapter: SwarmToolTurnAdapter) {
  const events: SwarmToolStreamEvent[] = [];
  const result = await adapter.streamToolTurn!(
    {
      messages: [{ role: "user", content: "Go." }],
      systemPrompt: "Be useful.",
      tools: [{ name: "search", description: "Search.", inputSchema: { type: "object" } }],
      signal: new AbortController().signal,
    },
    (event) => events.push(event)
  );
  return { result, events };
}

const anthropicText = [
  frame({ type: "message_start", message: { usage: { input_tokens: 3, output_tokens: 1 } } }),
  frame({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }),
  frame({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Answer" } }),
];

test("a finished answer is delivered at once even if the provider never closes the connection", async (t) => {
  let respond: () => Response = () => sse([]);
  mockProvider(t, () => respond());
  const startedAt = Date.now();

  respond = () => sse([text("Answer"), finish("stop"), DONE], "hang");
  assert.equal((await streamTurn(adapters.openai())).result.text, "Answer");
  const plain = await generateMultiProviderChatStream(
    {
      modelId: "deepseek-v4.1-flash",
      messages: [{ role: "user", content: "Go." }],
      systemInstruction: "Be useful.",
      ...credentials,
    },
    () => undefined
  );
  assert.equal(plain.text, "Answer");
  assert.equal(plain.finishReason, "STOP");

  respond = () =>
    sse(
      [
        ...anthropicText,
        frame({ type: "message_delta", delta: { stop_reason: "end_turn" } }),
        frame({ type: "message_stop" }),
      ],
      "hang"
    );
  const anthropic = await streamTurn(adapters.anthropic());
  assert.equal(anthropic.result.text, "Answer");
  assert.equal(anthropic.result.stopReason, "end_turn");

  assert.ok(Date.now() - startedAt < 3_000, "must not wait for a silence timeout");
});

test("after a finish signal, silence or a dropped connection ends the turn normally", async () => {
  const read = (ending: "hang" | Error) =>
    consumeSseFrames(
      sse([text("Answer"), finish("stop")], ending),
      new AbortController().signal,
      ({ data }) => (data.includes('"finish_reason"') ? "finish" : "output"),
      { afterFinishMs: 20 }
    );
  assert.deepEqual(await read("hang"), { aborted: false, completed: true });
  assert.deepEqual(await read(droppedConnection()), { aborted: false, completed: true });
});

test("a model that opens its stream and then reasons silently for two minutes is not cut off", async () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  try {
    let push!: (chunk: string) => void;
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start: (controller) => {
          push = (chunk) => controller.enqueue(encoder.encode(chunk));
        },
      })
    );
    const seen: string[] = [];
    const reading = consumeSseFrames(response, new AbortController().signal, ({ data }) => {
      if (data === "[DONE]") return "end";
      seen.push(data);
      return data.includes("content") ? "output" : undefined;
    });
    let failure: unknown;
    reading.catch((error: unknown) => (failure = error));

    push(frame({ choices: [{ delta: { role: "assistant" } }] }));
    for (let second = 0; second < 120; second += 1) {
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
      mock.timers.tick(1_000);
    }
    assert.equal(failure, undefined);
    push(text("Answer") + DONE);
    assert.deepEqual(await reading, { aborted: false, completed: true });
    assert.equal(seen.length, 2);
  } finally {
    mock.timers.reset();
  }
});

test("the tool loop keeps a partly streamed answer, marked interrupted, however the stream breaks", async (t) => {
  let ending: { chunks: string[]; end: "close" | Error } = { chunks: [], end: "close" };
  const requests = mockProvider(t, () => sse([text("Half an "), ...ending.chunks], ending.end));
  const breaks: Array<typeof ending> = [
    { chunks: [], end: droppedConnection() },
    { chunks: [], end: "close" },
    { chunks: ["data: {broken\n\n"], end: "close" },
    { chunks: [frame({ error: { message: "Overloaded", code: 529 } })], end: "close" },
  ];
  for (const [index, broken] of breaks.entries()) {
    ending = broken;
    const { result, deltas } = await runLoop(adapters.openai());
    assert.equal(result.finalText, "Half an ");
    assert.equal(result.stopReason, "STREAM_INTERRUPTED");
    assert.deepEqual(deltas, ["Half an "]);
    assert.equal(requests.length, index + 1, "text already shown must not be generated again");
  }
});

test("a connection dropped before any output is retried and recovers", async (t) => {
  const requests = mockProvider(t, (call) =>
    call === 1 ? sse([], droppedConnection()) : sse([text("Recovered"), finish("stop"), DONE])
  );
  const { result } = await runLoop(adapters.openai());
  assert.equal(result.finalText, "Recovered");
  assert.equal(result.stopReason, "end_turn");
  assert.equal(requests.length, 2);
});

test("a provider that goes silent is asked once, not again and again", async () => {
  let attempts = 0;
  await assert.rejects(
    runTurnWithResilience({
      sleep: async () => undefined,
      invoke: async () => {
        attempts += 1;
        throw new ProviderStalledError("Provider stream stalled before the first output.");
      },
    }),
    ProviderStalledError
  );
  assert.equal(attempts, 1);
});

test("a response-header timeout is reported as slowness and not sent again", async (t) => {
  let attempts = 0;
  t.mock.method(globalThis, "fetch", async () => {
    attempts += 1;
    const cause = Object.assign(new Error("Headers Timeout Error"), {
      code: "UND_ERR_HEADERS_TIMEOUT",
    });
    throw new TypeError("fetch failed", { cause });
  });
  await assert.rejects(runLoop(adapters.openai()), (error: unknown) => {
    assert.equal(classifyProviderFailure(error), "timeout");
    assert.match(actionableProviderError((error as Error).message), /took too long to respond/);
    return true;
  });
  assert.equal(attempts, 1);
});

test("dropped and stalled streams are classified by cause and explained to the user", () => {
  assert.equal(classifyProviderFailure(droppedConnection()), "network");
  assert.match(actionableProviderError("terminated"), /connection to the provider dropped/);
  const stalled = new ProviderStalledError("Provider stream stalled before the first output.");
  assert.equal(classifyProviderFailure(stalled), "timeout");
  assert.match(actionableProviderError(stalled.message), /took too long to respond/);
});

test("rate-limit retries wait as long as the provider asks, and give up when that is too long", async () => {
  const run = async (retryAfter: string) => {
    const waits: number[] = [];
    let attempts = 0;
    const outcome = await runTurnWithResilience({
      sleep: async (ms) => void waits.push(ms),
      invoke: async () => {
        attempts += 1;
        if (attempts > 1) return "ok";
        throw new ProviderHttpError(
          "Provider",
          new Response("", { status: 429, headers: { "Retry-After": retryAfter } }),
          "Too many requests"
        );
      },
    }).catch((error: unknown) => error);
    return { outcome, waits };
  };
  assert.deepEqual(await run("7"), { outcome: "ok", waits: [7_000] });
  const tooLong = await run("300");
  assert.ok(tooLong.outcome instanceof ProviderHttpError);
  assert.deepEqual(tooLong.waits, []);
});

test("a tool call cut off by the output limit is not run or sent back as the model's mistake", async (t) => {
  const requests = mockProvider(t, (call) =>
    call === 1
      ? sse([
          toolFragment({ index: 0, id: "c1", function: { name: "search", arguments: '{"q":"lo' } }),
          finish("length"),
          DONE,
        ])
      : sse([text("Short answer."), finish("stop"), DONE])
  );
  const { result, executed, toolEvents } = await runLoop(adapters.openai());
  assert.deepEqual(executed, []);
  assert.equal(result.finalText, "Short answer.");
  assert.equal(toolEvents.at(-1), "search:failed", "the announced call must not stay running");
  assert.doesNotMatch(JSON.stringify(requests[1]), /Invalid JSON arguments/);
});

test("tool calls survive gateways that repeat names or reuse one index for parallel calls", async (t) => {
  let fragments: string[] = [];
  mockProvider(t, () => sse([...fragments, finish("tool_calls"), DONE]));
  const calls = async () =>
    (await streamTurn(adapters.openai())).result.toolCalls.map(({ name, input }) => ({
      name,
      input,
    }));

  fragments = [
    toolFragment({ index: 0, id: "c1", function: { name: "search", arguments: '{"q":' } }),
    toolFragment({ index: 0, id: "c1", function: { name: "search", arguments: '"a"}' } }),
  ];
  assert.deepEqual(await calls(), [{ name: "search", input: { q: "a" } }]);

  const parallel = [
    { name: "search", input: { q: "a" } },
    { name: "search", input: { q: "b" } },
  ];
  for (const index of [{ index: 0 }, {}]) {
    fragments = [
      toolFragment({ ...index, id: "c1", function: { name: "search", arguments: '{"q":"a"}' } }),
      toolFragment({ ...index, id: "c2", function: { name: "search", arguments: '{"q":"b"}' } }),
    ];
    assert.deepEqual(await calls(), parallel);
  }
});

test("a refused answer reports the reason without asking the provider a second time", async (t) => {
  let respond: () => Response = () => sse([]);
  const requests = mockProvider(t, () => respond());

  respond = () => sse([finish("content_filter"), DONE]);
  const filtered = await runLoop(adapters.openai());
  assert.equal(filtered.result.emptyReason, "FINISH_REASON:CONTENT_FILTER");

  respond = () => sse([frame({ promptFeedback: { blockReason: "SAFETY" } })]);
  const blocked = await runLoop(adapters.gemini());
  assert.equal(blocked.result.emptyReason, "PROMPT_BLOCKED:SAFETY");

  assert.equal(requests.length, 2);
});

test("an unclosed progress tag does not swallow the answer after it", () => {
  const plan = '{"tasks":[{"id":"a","title":"First step"},{"id":"b","title":"Second step"}]}';
  const answer = "Here is the full answer.\n\nWith two paragraphs.";
  assert.equal(stripChatProgressMetadata(`<sara_plan>${plan}\n\n${answer}`), answer);
  assert.equal(
    stripChatProgressMetadata(`<sara_plan>${plan}</sara_task>\n${answer}`).trim(),
    answer
  );
  assert.equal(
    stripChatProgressMetadata(`<sara_plan>${plan}</sara_plan>\n${answer}`).trim(),
    answer
  );
  assert.equal(stripChatProgressMetadata(`<sara_progress>Looking\n${answer}`), answer);
  assert.equal(stripChatProgressMetadata('<sara_plan>{"tasks":[{"id":"a"'), "");
});
