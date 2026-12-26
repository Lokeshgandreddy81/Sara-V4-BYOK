import test from "node:test";
import assert from "node:assert/strict";
import { createAnthropicSwarmToolTurnAdapter } from "./anthropicSwarmToolAdapter.js";
import { createGeminiSwarmToolTurnAdapter } from "./geminiSwarmToolAdapter.js";
import { createOpenAiCompatibleSwarmToolTurnAdapter } from "./openAiCompatibleSwarmToolAdapter.js";
import {
  consumeSseFrames,
  type SwarmToolStreamEvent,
  type SwarmToolTurnDefinition,
} from "../application/swarmToolTurnAdapter.js";

const readFileTool: SwarmToolTurnDefinition = {
  name: "read_file",
  description: "Read a file.",
  inputSchema: {
    type: "object",
    properties: { path: { type: "string" } },
    required: ["path"],
  },
};

function chunkedBytesResponse(
  chunks: Array<string | Uint8Array>,
  headers: Record<string, string> = { "Content-Type": "text/event-stream" }
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
      }
      controller.close();
    },
  });
  return new Response(stream, { headers });
}

test("Anthropic streamToolTurn emits text deltas, early tool_call_ready on block stop, cachedTokens, and handles split UTF-8/CRLF chunks", async (context) => {
  let requestUrl = "";
  let requestBody: Record<string, unknown> | undefined;

  // Split a multi-byte emoji "🚀" across two UTF-8 byte chunks AND split a CRLF sequence across chunks.
  const rocketBytes = new TextEncoder().encode("🚀");
  const partA = new TextEncoder().encode(
    ": keepalive\r\n\r\n" +
      "event: message_start\r\n" +
      'data: {"type":"message_start","message":{"usage":{"input_tokens":180,"cache_read_input_tokens":95,"output_tokens":1}}}\r\n\r\n' +
      "event: content_block_start\r\n" +
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\r\n\r\n' +
      "event: content_block_delta\r\n" +
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Check '
  );
  const partB = new Uint8Array([...partA, ...rocketBytes.slice(0, 2)]);
  const partC = new Uint8Array([...rocketBytes.slice(2), ...new TextEncoder().encode('"}}\r')]);
  const partD =
    "\n\r\n" +
    "event: content_block_stop\r\n" +
    'data: {"type":"content_block_stop","index":0}\r\n\r\n' +
    "event: content_block_start\r\n" +
    'data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_1","name":"read_file","input":{}}}\r\n\r\n' +
    "event: content_block_delta\r\n" +
    'data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\":"}}\r\n\r\n' +
    "event: content_block_delta\r\n" +
    'data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"\\"a.md\\"}"}}\r\n\r\n' +
    "event: content_block_stop\r\n" +
    'data: {"type":"content_block_stop","index":1}\r\n\r\n';
  const partE =
    "event: content_block_start\r\n" +
    'data: {"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"toolu_2","name":"read_file","input":{}}}\r\n\r\n' +
    "event: content_block_delta\r\n" +
    'data: {"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"b.md\\"}"}}\r\n\r\n' +
    "event: content_block_stop\r\n" +
    'data: {"type":"content_block_stop","index":2}\r\n\r\n' +
    "event: message_delta\r\n" +
    'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":24}}\r\n\r\n' +
    "event: message_stop\r\n" +
    'data: {"type":"message_stop"}\r\n\r\n';

  context.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    requestUrl = String(input);
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return chunkedBytesResponse([partB, partC, partD, partE]);
  });

  const adapter = createAnthropicSwarmToolTurnAdapter({
    modelId: "claude-sonnet-5.5",
    injectedApiKey: "fixture-anthropic-key",
    injectedBaseUrl: "https://1.1.1.1/v1",
  });
  assert.ok(adapter?.streamToolTurn);

  const events: SwarmToolStreamEvent[] = [];
  const result = await adapter.streamToolTurn(
    {
      messages: [{ role: "user", content: "Inspect a and b." }],
      systemPrompt: "Use tools.",
      tools: [readFileTool],
      signal: new AbortController().signal,
    },
    (event) => events.push(event)
  );

  assert.equal(requestUrl, "https://1.1.1.1/v1/messages");
  assert.equal(requestBody?.stream, true);

  // toolu_1 must be ready BEFORE toolu_2 starts (early emission on content_block_stop).
  const ready1Index = events.findIndex(
    (e) => e.type === "tool_call_ready" && e.toolCall.id === "toolu_1"
  );
  const start2Index = events.findIndex((e) => e.type === "tool_call_start" && e.id === "toolu_2");
  const ready2Index = events.findIndex(
    (e) => e.type === "tool_call_ready" && e.toolCall.id === "toolu_2"
  );
  const finishIndex = events.findIndex((e) => e.type === "finish");

  assert.ok(ready1Index > 0);
  assert.ok(start2Index > ready1Index);
  assert.ok(ready2Index > start2Index);
  assert.ok(finishIndex > ready2Index);

  assert.equal(result.text, "Check 🚀");
  assert.equal(result.stopReason, "tool_use");
  assert.deepEqual(result.toolCalls, [
    { id: "toolu_1", name: "read_file", input: { path: "a.md" } },
    { id: "toolu_2", name: "read_file", input: { path: "b.md" } },
  ]);
  assert.deepEqual(result.usage, {
    inputTokens: 180,
    outputTokens: 24,
    totalTokens: 204,
    cachedTokens: 95,
  });
});

test("Anthropic streamToolTurn flags malformed or non-object streamed tool arguments and supports JSON fallback", async (context) => {
  context.mock.method(globalThis, "fetch", async () =>
    chunkedBytesResponse([
      'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"bad","name":"read_file","input":{}}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\":"}}\n\n',
      'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
      'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"arr","name":"read_file","input":{}}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"[1,2]"}}\n\n',
      'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":8}}\n\n',
      'event: message_stop\ndata: {"type":"message_stop"}\n\n',
    ])
  );

  const adapter = createAnthropicSwarmToolTurnAdapter({
    modelId: "claude-sonnet-5.5",
    injectedApiKey: "fixture-anthropic-key",
    injectedBaseUrl: "https://1.1.1.1/v1",
  });
  assert.ok(adapter?.streamToolTurn);

  const events: SwarmToolStreamEvent[] = [];
  const sseResult = await adapter.streamToolTurn(
    {
      messages: [{ role: "user", content: "Inspect." }],
      systemPrompt: "Use tools.",
      tools: [readFileTool],
      signal: new AbortController().signal,
    },
    (event) => events.push(event)
  );

  assert.deepEqual(sseResult.toolCalls, [
    { id: "bad", name: "read_file", input: {}, inputError: "invalid_arguments" },
    { id: "arr", name: "read_file", input: {}, inputError: "invalid_arguments" },
  ]);

  // JSON fallback when mock returns application/json despite stream: true
  context.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        JSON.stringify({
          content: [
            { type: "text", text: "Fallback text." },
            { type: "tool_use", id: "json_call", name: "read_file", input: { path: "c.md" } },
          ],
          stop_reason: "tool_use",
          usage: { input_tokens: 40, output_tokens: 10, cache_read_input_tokens: 15 },
        }),
        { headers: { "Content-Type": "application/json" } }
      )
  );

  const fallbackEvents: SwarmToolStreamEvent[] = [];
  const fallbackResult = await adapter.streamToolTurn(
    {
      messages: [{ role: "user", content: "Inspect." }],
      systemPrompt: "Use tools.",
      tools: [readFileTool],
      signal: new AbortController().signal,
    },
    (event) => fallbackEvents.push(event)
  );

  assert.deepEqual(
    fallbackEvents.map((e) => e.type),
    ["text_delta", "tool_call_start", "tool_call_ready", "usage", "finish"]
  );
  assert.deepEqual(fallbackResult.usage, {
    inputTokens: 40,
    outputTokens: 10,
    totalTokens: 50,
    cachedTokens: 15,
  });
});

test("Gemini streamToolTurn uses :streamGenerateContent?alt=sse, streams deltas & tool calls early, extracts cachedTokens, and supports JSON fallback", async (context) => {
  let requestUrl = "";
  context.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    requestUrl = String(input);
    return chunkedBytesResponse([
      'data: {"candidates":[{"content":{"parts":[{"text":"Checking "}]}}]}\n\n',
      'data: {"candidates":[{"content":{"parts":[{"text":"files."},{"functionCall":{"name":"read_file","args":{"path":"a.md"}}}]}}]}\n\n',
      'data: {"candidates":[{"content":{"parts":[{"functionCall":{"id":"gem_2","name":"read_file","args":["bad"]}}]}}]}\n\n',
      'data: {"candidates":[{"content":{"parts":[]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":120,"candidatesTokenCount":18,"totalTokenCount":138,"cachedContentTokenCount":64}}\n\n',
    ]);
  });

  const adapter = createGeminiSwarmToolTurnAdapter({
    modelId: "gemini-3.8-flash",
    injectedApiKey: "fixture-google-key",
    injectedBaseUrl: "https://1.1.1.1/v1beta",
  });
  assert.ok(adapter?.streamToolTurn);

  const events: SwarmToolStreamEvent[] = [];
  const result = await adapter.streamToolTurn(
    {
      messages: [{ role: "user", content: "Check files." }],
      systemPrompt: "Use tools.",
      tools: [readFileTool],
      signal: new AbortController().signal,
    },
    (event) => events.push(event)
  );

  assert.equal(
    requestUrl,
    "https://1.1.1.1/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse"
  );

  const ready1Index = events.findIndex(
    (e) => e.type === "tool_call_ready" && e.toolCall.id === "gemini_synth_1_2"
  );
  const start2Index = events.findIndex((e) => e.type === "tool_call_start" && e.id === "gem_2");
  const usageIndex = events.findIndex((e) => e.type === "usage");
  assert.ok(ready1Index > 0);
  assert.ok(start2Index > ready1Index);
  assert.ok(usageIndex > start2Index);

  assert.equal(result.text, "Checking files.");
  assert.equal(result.stopReason, "tool_use");
  assert.deepEqual(result.toolCalls, [
    { id: "gemini_synth_1_2", name: "read_file", input: { path: "a.md" } },
    { id: "gem_2", name: "read_file", input: {}, inputError: "invalid_arguments" },
  ]);
  assert.deepEqual(result.usage, {
    inputTokens: 120,
    outputTokens: 18,
    totalTokens: 138,
    cachedTokens: 64,
  });

  // JSON fallback
  context.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: "Done." }] },
              finishReason: "MAX_TOKENS",
            },
          ],
          usageMetadata: {
            promptTokenCount: 30,
            candidatesTokenCount: 5,
            cachedContentTokenCount: 10,
          },
        }),
        { headers: { "Content-Type": "application/json" } }
      )
  );

  const fallbackEvents: SwarmToolStreamEvent[] = [];
  const fallbackResult = await adapter.streamToolTurn(
    {
      messages: [{ role: "user", content: "Check files." }],
      systemPrompt: "Use tools.",
      tools: [readFileTool],
      signal: new AbortController().signal,
    },
    (event) => fallbackEvents.push(event)
  );

  assert.equal(fallbackResult.stopReason, "max_tokens");
  assert.deepEqual(fallbackResult.usage, {
    inputTokens: 30,
    outputTokens: 5,
    totalTokens: 35,
    cachedTokens: 10,
  });
  assert.deepEqual(
    fallbackEvents.map((e) => e.type),
    ["text_delta", "usage", "finish"]
  );
});

test("OpenAI-compatible streamToolTurn emits early tool_call_ready on next tool index and finish_reason, flags malformed args, and extracts cachedTokens", async (context) => {
  let requestBody: Record<string, unknown> | undefined;
  context.mock.method(
    globalThis,
    "fetch",
    async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return chunkedBytesResponse([
        'data: {"choices":[{"delta":{"content":"Reading "},"finish_reason":null}]}\n\n',
        'data: {"choices":[{"delta":{"content":[{"text":"files."}]},"finish_reason":null}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_0","type":"function","function":{"name":"read_file","arguments":"{\\"path\\":"}}]},"finish_reason":null}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"a.md\\"}"}}]},"finish_reason":null}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":1,"id":"call_1","type":"function","function":{"name":"read_file","arguments":"{"}}]},"finish_reason":null}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":2,"id":"call_2","type":"function","function":{"name":"read_file","arguments":"null"}}]},"finish_reason":"tool_calls"}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":200,"completion_tokens":30,"total_tokens":230,"prompt_tokens_details":{"cached_tokens":140}}}\n\n',
        "data: [DONE]\n\n",
      ]);
    }
  );

  const openaiAdapter = createOpenAiCompatibleSwarmToolTurnAdapter({
    modelId: "gpt-6-luna",
    injectedApiKey: "fixture-openai-key",
    injectedBaseUrl: "https://1.1.1.1/v1",
  });
  assert.ok(openaiAdapter?.streamToolTurn);

  const events: SwarmToolStreamEvent[] = [];
  const result = await openaiAdapter.streamToolTurn(
    {
      messages: [{ role: "user", content: "Read files." }],
      systemPrompt: "Use tools.",
      tools: [readFileTool],
      signal: new AbortController().signal,
    },
    (event) => events.push(event)
  );

  assert.equal(requestBody?.stream, true);
  assert.deepEqual(requestBody?.stream_options, { include_usage: true });

  // call_0 must emit tool_call_ready BEFORE call_1 starts, and call_2 must emit tool_call_ready BEFORE usage.
  const ready0Index = events.findIndex(
    (e) => e.type === "tool_call_ready" && e.toolCall.id === "call_0"
  );
  const start1Index = events.findIndex((e) => e.type === "tool_call_start" && e.id === "call_1");
  const ready2Index = events.findIndex(
    (e) => e.type === "tool_call_ready" && e.toolCall.id === "call_2"
  );
  const usageIndex = events.findIndex((e) => e.type === "usage");
  assert.ok(ready0Index > 0);
  assert.ok(start1Index > ready0Index);
  assert.ok(ready2Index > start1Index);
  assert.ok(usageIndex > ready2Index);

  assert.equal(result.text, "Reading files.");
  assert.equal(result.stopReason, "tool_use");
  assert.deepEqual(result.toolCalls, [
    { id: "call_0", name: "read_file", input: { path: "a.md" } },
    { id: "call_1", name: "read_file", input: {}, inputError: "invalid_arguments" },
    { id: "call_2", name: "read_file", input: {}, inputError: "invalid_arguments" },
  ]);
  assert.deepEqual(result.usage, {
    inputTokens: 200,
    outputTokens: 30,
    totalTokens: 230,
    cachedTokens: 140,
  });

  // Non-OpenAI custom provider omits stream_options and supports JSON fallback
  let customBody: Record<string, unknown> | undefined;
  context.mock.method(
    globalThis,
    "fetch",
    async (_input: RequestInfo | URL, init?: RequestInit) => {
      customBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "Plain JSON" }, finish_reason: "stop" }],
          usage: {
            prompt_tokens: 10,
            completion_tokens: 2,
            prompt_tokens_details: { cached_tokens: 4 },
          },
        }),
        { headers: { "Content-Type": "application/json" } }
      );
    }
  );

  const customAdapter = createOpenAiCompatibleSwarmToolTurnAdapter({
    modelId: "custom-model",
    customModel: "vendor/model",
    customProvider: "custom",
    injectedApiKey: "fixture-custom-key",
    injectedBaseUrl: "https://1.1.1.1/v1",
  });
  assert.ok(customAdapter?.streamToolTurn);

  const customEvents: SwarmToolStreamEvent[] = [];
  const customResult = await customAdapter.streamToolTurn(
    {
      messages: [{ role: "user", content: "Hello" }],
      systemPrompt: "Be concise.",
      tools: [],
      signal: new AbortController().signal,
    },
    (event) => customEvents.push(event)
  );

  assert.equal(customBody?.stream, true);
  assert.equal(customBody?.stream_options, undefined);
  assert.equal(customResult.stopReason, "end_turn");
  assert.deepEqual(customResult.usage, {
    inputTokens: 10,
    outputTokens: 2,
    totalTokens: 12,
    cachedTokens: 4,
  });
});

test("All three streaming adapters handle pre-abort and mid-stream abort cleanly without hanging", async (context) => {
  let fetchCount = 0;
  context.mock.method(globalThis, "fetch", async () => {
    fetchCount += 1;
    throw new Error("Should not fetch when pre-aborted");
  });

  const preAbortedController = new AbortController();
  preAbortedController.abort(new DOMException("Cancelled", "AbortError"));

  const adapters = [
    createAnthropicSwarmToolTurnAdapter({
      modelId: "claude-sonnet-5.5",
      injectedApiKey: "fixture-anthropic-key",
      injectedBaseUrl: "https://1.1.1.1/v1",
    }),
    createGeminiSwarmToolTurnAdapter({
      modelId: "gemini-3.8-flash",
      injectedApiKey: "fixture-google-key",
      injectedBaseUrl: "https://1.1.1.1/v1beta",
    }),
    createOpenAiCompatibleSwarmToolTurnAdapter({
      modelId: "gpt-6-luna",
      injectedApiKey: "fixture-openai-key",
      injectedBaseUrl: "https://1.1.1.1/v1",
    }),
  ];

  for (const adapter of adapters) {
    assert.ok(adapter?.streamToolTurn);
    const events: SwarmToolStreamEvent[] = [];
    const result = await adapter.streamToolTurn(
      {
        messages: [{ role: "user", content: "Hello" }],
        systemPrompt: "Use tools.",
        tools: [readFileTool],
        signal: preAbortedController.signal,
      },
      (event) => events.push(event)
    );
    assert.equal(result.stopReason, "aborted");
    assert.deepEqual(events, [{ type: "finish", result }]);
  }
  assert.equal(fetchCount, 0);

  // Mid-stream abort against a hanging ReadableStream that ignores fetch init.signal
  const cases = [
    {
      adapter: adapters[0]!,
      firstChunk:
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"partial-a"}}\n\n',
      expectedText: "partial-a",
    },
    {
      adapter: adapters[1]!,
      firstChunk: 'data: {"candidates":[{"content":{"parts":[{"text":"partial-g"}]}}]}\n\n',
      expectedText: "partial-g",
    },
    {
      adapter: adapters[2]!,
      firstChunk: 'data: {"choices":[{"delta":{"content":"partial-o"}}]}\n\n',
      expectedText: "partial-o",
    },
  ];

  for (const testCase of cases) {
    const controller = new AbortController();
    let streamCancelled = false;
    context.mock.method(globalThis, "fetch", async () => {
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(streamController) {
          streamController.enqueue(encoder.encode(testCase.firstChunk));
        },
        cancel() {
          streamCancelled = true;
        },
      });
      return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
    });

    const events: SwarmToolStreamEvent[] = [];
    const result = await testCase.adapter.streamToolTurn!(
      {
        messages: [{ role: "user", content: "Hello" }],
        systemPrompt: "Use tools.",
        tools: [readFileTool],
        signal: controller.signal,
      },
      (event) => {
        events.push(event);
        if (event.type === "text_delta") {
          controller.abort(new DOMException("User cancelled", "AbortError"));
        }
      }
    );

    assert.equal(streamCancelled, true);
    assert.equal(result.stopReason, "aborted");
    assert.equal(result.text, testCase.expectedText);
    assert.equal(events[events.length - 1]?.type, "finish");
  }

  // Pending-read abort (no chunk arrives before external abort) and mid-fetch abort
  {
    const pendingController = new AbortController();
    let pendingCancelled = false;
    context.mock.method(globalThis, "fetch", async () => {
      const body = new ReadableStream<Uint8Array>({
        cancel() {
          pendingCancelled = true;
        },
      });
      setTimeout(() => pendingController.abort(new DOMException("Timeout", "AbortError")), 15);
      return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
    });

    const events: SwarmToolStreamEvent[] = [];
    const pendingResult = await adapters[0]!.streamToolTurn!(
      {
        messages: [{ role: "user", content: "Hello" }],
        systemPrompt: "Use tools.",
        tools: [readFileTool],
        signal: pendingController.signal,
      },
      (event) => events.push(event)
    );
    assert.equal(pendingCancelled, true);
    assert.equal(pendingResult.stopReason, "aborted");
    assert.deepEqual(events, [{ type: "finish", result: pendingResult }]);

    const fetchAbortController = new AbortController();
    context.mock.method(
      globalThis,
      "fetch",
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), {
            once: true,
          });
          fetchAbortController.abort(new DOMException("Aborted during connect", "AbortError"));
        });
      }
    );

    const fetchAbortEvents: SwarmToolStreamEvent[] = [];
    const fetchAbortResult = await adapters[2]!.streamToolTurn!(
      {
        messages: [{ role: "user", content: "Hello" }],
        systemPrompt: "Use tools.",
        tools: [readFileTool],
        signal: fetchAbortController.signal,
      },
      (event) => fetchAbortEvents.push(event)
    );
    assert.equal(fetchAbortResult.stopReason, "aborted");
    assert.deepEqual(fetchAbortEvents, [{ type: "finish", result: fetchAbortResult }]);
  }
});

test("Streaming adapters reject on SSE error events and malformed SSE JSON", async (context) => {
  const adapter = createOpenAiCompatibleSwarmToolTurnAdapter({
    modelId: "gpt-6-luna",
    injectedApiKey: "fixture-openai-key",
    injectedBaseUrl: "https://1.1.1.1/v1",
  });
  assert.ok(adapter?.streamToolTurn);

  context.mock.method(globalThis, "fetch", async () =>
    chunkedBytesResponse(['data: {"error":{"code":500,"message":"Upstream failure"}}\n\n'])
  );

  await assert.rejects(
    adapter.streamToolTurn(
      {
        messages: [{ role: "user", content: "Hello" }],
        systemPrompt: "Use tools.",
        tools: [readFileTool],
        signal: new AbortController().signal,
      },
      () => {}
    ),
    /Provider API error \(500\): Upstream failure/
  );

  context.mock.method(globalThis, "fetch", async () =>
    chunkedBytesResponse(["data: {not-valid-json\n\n"])
  );

  await assert.rejects(
    adapter.streamToolTurn(
      {
        messages: [{ role: "user", content: "Hello" }],
        systemPrompt: "Use tools.",
        tools: [readFileTool],
        signal: new AbortController().signal,
      },
      () => {}
    ),
    /Provider returned malformed streaming data\./
  );
});

test("OpenAI-compatible streamToolTurn captures OpenRouter reasoning fields, ignores empty finish_reason, and recovers empty SSE via non-streaming", async (context) => {
  const adapter = createOpenAiCompatibleSwarmToolTurnAdapter({
    modelId: "openrouter-inkling-2-mini",
    injectedApiKey: "fixture-openrouter-key",
    injectedBaseUrl: "https://1.1.1.1/v1",
  });
  assert.ok(adapter?.streamToolTurn);

  // Part 1: empty finish_reason does not finalize partial tool arguments prematurely,
  // and delta.reasoning + delta.reasoning_details are captured and replayed cleanly.
  const requestBodies: Array<Record<string, unknown>> = [];
  let fetchPhase = 0;
  context.mock.method(
    globalThis,
    "fetch",
    async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      requestBodies.push(body);
      fetchPhase += 1;

      if (fetchPhase === 1) {
        return chunkedBytesResponse([
          'data: {"choices":[{"delta":{"reasoning":"Step 1 thoughts. ","reasoning_details":[{"type":"reasoning.summary","summary":"plan"}]},"finish_reason":""}]}\n\n',
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_todo","type":"function","function":{"name":"todowrite","arguments":"{\\"todos\\":"}}]},"finish_reason":""}]}\n\n',
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"[]}"}}]},"finish_reason":"tool_calls"}]}\n\n',
          "data: [DONE]\n\n",
        ]);
      }

      if (body.stream === true) {
        // Simulate reasoning-only / empty SSE stream on round 2.
        return chunkedBytesResponse([
          'data: {"choices":[{"delta":{"reasoning":"Still thinking..."},"finish_reason":"stop"}]}\n\n',
          'data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":40,"total_tokens":140}}\n\n',
          "data: [DONE]\n\n",
        ]);
      }

      // Non-streaming recovery returns the actual ask_question call.
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "",
                tool_calls: [
                  {
                    id: "call_ask",
                    type: "function",
                    function: {
                      name: "ask_question",
                      arguments: JSON.stringify({
                        questions: [{ question: "Depth?", options: ["Visual", "Deep"] }],
                      }),
                    },
                  },
                ],
              },
              finish_reason: "tool_calls",
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 65, total_tokens: 165 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
  );

  const turn1 = await adapter.streamToolTurn(
    {
      messages: [{ role: "user", content: "Make plan then ask depth." }],
      systemPrompt: "Plan.",
      tools: [readFileTool],
      signal: new AbortController().signal,
    },
    () => {}
  );
  assert.equal(turn1.stopReason, "tool_use");
  assert.equal(turn1.toolCalls[0]?.name, "todowrite");
  assert.deepEqual(turn1.toolCalls[0]?.input, { todos: [] });
  assert.equal(turn1.toolCalls[0]?.reasoningContent, "Step 1 thoughts. ");
  assert.deepEqual(turn1.toolCalls[0]?.reasoningDetails, [
    { type: "reasoning.summary", summary: "plan" },
  ]);

  const turn2Events: SwarmToolStreamEvent[] = [];
  const turn2 = await adapter.streamToolTurn(
    {
      messages: [
        { role: "user", content: "Make plan then ask depth." },
        {
          role: "assistant",
          content: [
            {
              type: "tool_use",
              id: turn1.toolCalls[0]!.id,
              name: "todowrite",
              input: { todos: [] },
              reasoningContent: turn1.toolCalls[0]!.reasoningContent,
              reasoningDetails: turn1.toolCalls[0]!.reasoningDetails,
            },
          ],
        },
        {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: turn1.toolCalls[0]!.id, content: "ok" }],
        },
      ],
      systemPrompt: "Plan.",
      tools: [readFileTool],
      signal: new AbortController().signal,
    },
    (event) => turn2Events.push(event)
  );

  assert.equal(fetchPhase, 3);
  const replayedMsgs = requestBodies[1]?.["messages"] as Array<Record<string, unknown>>;
  assert.equal(replayedMsgs[2]?.["reasoning_content"], "Step 1 thoughts. ");
  assert.deepEqual(replayedMsgs[2]?.["reasoning_details"], [
    { type: "reasoning.summary", summary: "plan" },
  ]);
  assert.equal(requestBodies[2]?.["stream"], undefined);
  assert.equal(turn2.stopReason, "tool_use");
  assert.equal(turn2.toolCalls[0]?.name, "ask_question");
  assert.ok(
    turn2Events.some(
      (event) => event.type === "tool_call_ready" && event.toolCall.name === "ask_question"
    )
  );
});

test("Gemini and Anthropic streamToolTurn recover via non-streaming when SSE finishes empty", async (context) => {
  // Gemini empty thought-only SSE recovers via generateContent JSON fallback
  const geminiUrls: string[] = [];
  context.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const url = String(input);
    geminiUrls.push(url);
    if (url.includes("streamGenerateContent")) {
      return chunkedBytesResponse([
        'data: {"candidates":[{"content":{"parts":[{"text":"hidden thinking","thought":true}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":40,"candidatesTokenCount":12,"totalTokens":52}}\n\n',
      ]);
    }
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [{ functionCall: { name: "ask_question", args: { questions: [] } } }],
            },
            finishReason: "STOP",
          },
        ],
        usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 18, totalTokens: 58 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  });

  const geminiAdapter = createGeminiSwarmToolTurnAdapter({
    modelId: "gemini-3.5-flash-lite",
    injectedApiKey: "fixture-google-key",
    injectedBaseUrl: "https://1.1.1.1/v1beta",
  });
  assert.ok(geminiAdapter?.streamToolTurn);
  const geminiResult = await geminiAdapter.streamToolTurn(
    {
      messages: [{ role: "user", content: "Plan." }],
      systemPrompt: "Plan.",
      tools: [readFileTool],
      signal: new AbortController().signal,
    },
    () => {}
  );
  assert.equal(geminiUrls.length, 2);
  assert.equal(geminiResult.toolCalls[0]?.name, "ask_question");

  // Anthropic empty SSE recovers via non-streaming messages JSON fallback
  let anthropicCalls = 0;
  context.mock.method(
    globalThis,
    "fetch",
    async (_input: RequestInfo | URL, init?: RequestInit) => {
      anthropicCalls += 1;
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (body.stream === true) {
        return chunkedBytesResponse([
          'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":0}}\n\n',
          'event: message_stop\ndata: {"type":"message_stop"}\n\n',
        ]);
      }
      return new Response(
        JSON.stringify({
          content: [{ type: "text", text: "Recovered Anthropic response." }],
          stop_reason: "end_turn",
          usage: { input_tokens: 25, output_tokens: 8 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
  );

  const anthropicAdapter = createAnthropicSwarmToolTurnAdapter({
    modelId: "claude-sonnet-5.5",
    injectedApiKey: "fixture-anthropic-key",
    injectedBaseUrl: "https://1.1.1.1/v1",
  });
  assert.ok(anthropicAdapter?.streamToolTurn);
  const anthropicResult = await anthropicAdapter.streamToolTurn(
    {
      messages: [{ role: "user", content: "Plan." }],
      systemPrompt: "Plan.",
      tools: [readFileTool],
      signal: new AbortController().signal,
    },
    () => {}
  );
  assert.equal(anthropicCalls, 2);
  assert.equal(anthropicResult.text, "Recovered Anthropic response.");
});

test("consumeSseFrames rejects with ETIMEDOUT when the stream stalls", async () => {
  const stalledResponse = new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"ok":true}\n\n'));
      },
      cancel() {
        return Promise.resolve();
      },
    })
  );

  const frames: string[] = [];
  await assert.rejects(
    consumeSseFrames(
      stalledResponse,
      new AbortController().signal,
      (frame) => void frames.push(frame.data),
      { firstOutputMs: 25 }
    ),
    (err: unknown) =>
      err instanceof Error &&
      /stalled/i.test(err.message) &&
      (err as Error & { code?: string }).code === "ETIMEDOUT"
  );
  assert.deepEqual(frames, ['{"ok":true}']);
});
