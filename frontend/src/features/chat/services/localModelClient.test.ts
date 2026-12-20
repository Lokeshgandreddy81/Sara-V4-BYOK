import test from "node:test";
import assert from "node:assert/strict";
import {
  LOCAL_MODEL_PRESETS,
  formatLocalContextLength,
  isAllowedLoopbackUrl,
  probeLocalModelCapabilities,
  probeLocalModels,
  shouldShowCloudEgressBanner,
  streamLocalChatCompletion,
} from "./localModelClient.js";

function withHost(base: string, host: string, protocol?: string): string {
  const u = new URL(base);
  if (protocol) u.protocol = protocol;
  u.hostname = host;
  return u.toString();
}

test("isAllowedLoopbackUrl accepts localhost, 127.0.0.1, and IPv6 loopback only", () => {
  const ollamaUrl = LOCAL_MODEL_PRESETS["ollama-local"].baseUrl;
  const lmStudioUrl = LOCAL_MODEL_PRESETS["lmstudio-local"].baseUrl;

  assert.equal(isAllowedLoopbackUrl(ollamaUrl), true);
  assert.equal(isAllowedLoopbackUrl(lmStudioUrl), true);
  assert.equal(isAllowedLoopbackUrl(withHost(ollamaUrl, "127.0.0.1")), true);
  assert.equal(isAllowedLoopbackUrl(withHost(ollamaUrl, "[::1]")), true);

  // Reject remote, LAN, and non-HTTP schemes
  assert.equal(isAllowedLoopbackUrl(withHost(ollamaUrl, "remote.invalid", "https:")), false);
  assert.equal(isAllowedLoopbackUrl(withHost(ollamaUrl, "10.0.0.5")), false);
  assert.equal(isAllowedLoopbackUrl(withHost(ollamaUrl, "localhost", "ftp:")), false);
  assert.equal(isAllowedLoopbackUrl("not-a-url"), false);
});

test("probeLocalModels rejects non-loopback URLs before calling fetch", async () => {
  let called = false;
  const mockFetch = (async () => {
    called = true;
    return new Response("{}");
  }) as unknown as typeof fetch;

  const remoteUrl = withHost(
    LOCAL_MODEL_PRESETS["ollama-local"].baseUrl,
    "remote.invalid",
    "https:"
  );
  const result = await probeLocalModels(remoteUrl, {
    fetchImpl: mockFetch,
  });

  assert.equal(result.ok, false);
  assert.equal(called, false);
  assert.match(result.error ?? "", /localhost/i);
});

test("probeLocalModels parses OpenAI-compatible /models response", async () => {
  const ollamaUrl = LOCAL_MODEL_PRESETS["ollama-local"].baseUrl;
  let requestedUrl = "";
  const mockFetch = (async (input: string | URL) => {
    requestedUrl = String(input);
    return new Response(
      JSON.stringify({
        data: [{ id: "llama3.2" }, { id: "qwen2.5-coder:7b" }, { id: "" }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as unknown as typeof fetch;

  const result = await probeLocalModels(`${ollamaUrl}/`, {
    fetchImpl: mockFetch,
  });

  assert.equal(requestedUrl, `${ollamaUrl}/models`);
  assert.equal(result.ok, true);
  assert.deepEqual(result.models, ["llama3.2", "qwen2.5-coder:7b"]);
});

test("probeLocalModels includes CORS setup guidance when fetch fails", async () => {
  const mockFetch = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;

  const result = await probeLocalModels(LOCAL_MODEL_PRESETS["ollama-local"].baseUrl, {
    fetchImpl: mockFetch,
  });

  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /CORS/i);
});

test("streamLocalChatCompletion streams OpenAI SSE deltas across chunk boundaries", async () => {
  const encoder = new TextEncoder();
  const chunks = [
    'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n',
    'data: {"choices":[{"delta":{"con',
    'tent":" Sara"}}]}\n',
    "data: {malformed-json}\n",
    "data: [DONE]\n\n",
  ];

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });

  const mockFetch = (async () =>
    new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    })) as unknown as typeof fetch;

  const deltas: string[] = [];
  const res = await streamLocalChatCompletion({
    baseUrl: LOCAL_MODEL_PRESETS["ollama-local"].baseUrl,
    model: "llama3.2",
    messages: [{ role: "user", content: "Hi" }],
    onDelta: (d) => deltas.push(d),
    fetchImpl: mockFetch,
  });

  assert.deepEqual(deltas, ["Hello", " Sara"]);
  assert.equal(res.content, "Hello Sara");
  assert.equal(res.modelUsed, "llama3.2");
});

test("streamLocalChatCompletion throws on non-loopback endpoint or HTTP failure", async () => {
  const remoteUrl = withHost(
    LOCAL_MODEL_PRESETS["ollama-local"].baseUrl,
    "remote.invalid",
    "https:"
  );

  await assert.rejects(
    () =>
      streamLocalChatCompletion({
        baseUrl: remoteUrl,
        model: "llama3.2",
        messages: [{ role: "user", content: "Hi" }],
        onDelta: () => {},
      }),
    /localhost/i
  );

  const errorFetch = (async () =>
    new Response("model not found", {
      status: 404,
      statusText: "Not Found",
    })) as unknown as typeof fetch;

  await assert.rejects(
    () =>
      streamLocalChatCompletion({
        baseUrl: LOCAL_MODEL_PRESETS["lmstudio-local"].baseUrl,
        model: "missing-model",
        messages: [{ role: "user", content: "Hi" }],
        onDelta: () => {},
        fetchImpl: errorFetch,
      }),
    /Local model error \(404\)/
  );
});

test("probeLocalModelCapabilities parses Ollama /api/show vision, tools, and num_ctx", async () => {
  let calledUrl = "";
  const mockFetch = (async (input: string | URL) => {
    calledUrl = String(input);
    return new Response(
      JSON.stringify({
        capabilities: ["completion", "vision", "tools"],
        model_info: { "llama.context_length": 131072 },
        details: { family: "llama", parameter_size: "11B" },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as unknown as typeof fetch;

  const caps = await probeLocalModelCapabilities(
    LOCAL_MODEL_PRESETS["ollama-local"].baseUrl,
    "llama3.2-vision",
    { presetId: "ollama-local", fetchImpl: mockFetch }
  );

  assert.ok(calledUrl.endsWith("/api/show"));
  assert.equal(caps?.source, "ollama-show");
  assert.equal(caps?.vision, true);
  assert.equal(caps?.tools, true);
  assert.equal(caps?.contextLength, 131072);
  assert.equal(caps?.parameterSize, "11B");
  assert.equal(formatLocalContextLength(caps?.contextLength ?? null), "128k ctx");
});

test("probeLocalModelCapabilities parses LM Studio /api/v0/models and rejects non-loopback", async () => {
  const remoteUrl = withHost(
    LOCAL_MODEL_PRESETS["lmstudio-local"].baseUrl,
    "remote.invalid",
    "https:"
  );
  assert.equal(await probeLocalModelCapabilities(remoteUrl, "qwen2.5-vl"), null);

  const mockFetch = (async () =>
    new Response(
      JSON.stringify({
        data: [
          {
            id: "qwen2.5-vl-7b",
            type: "vlm",
            max_context_length: 32768,
            capabilities: ["vision", "tool_use"],
            arch: "qwen2vl",
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    )) as unknown as typeof fetch;

  const caps = await probeLocalModelCapabilities(
    LOCAL_MODEL_PRESETS["lmstudio-local"].baseUrl,
    "qwen2.5-vl-7b",
    { presetId: "lmstudio-local", fetchImpl: mockFetch }
  );
  assert.equal(caps?.source, "lmstudio-models");
  assert.equal(caps?.vision, true);
  assert.equal(caps?.tools, true);
  assert.equal(caps?.contextLength, 32768);
});

test("shouldShowCloudEgressBanner triggers only when moving a local thread to cloud", () => {
  assert.equal(
    shouldShowCloudEgressBanner({ threadStartedLocal: true, targetIsLocal: false }),
    true
  );
  assert.equal(
    shouldShowCloudEgressBanner({ threadStartedLocal: true, targetIsLocal: true }),
    false
  );
  assert.equal(
    shouldShowCloudEgressBanner({ threadStartedLocal: false, targetIsLocal: false }),
    false
  );
});
