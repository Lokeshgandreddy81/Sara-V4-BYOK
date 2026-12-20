import test from "node:test";
import assert from "node:assert/strict";
import {
  LOCAL_MODEL_PRESETS,
  isAllowedLoopbackUrl,
  probeLocalModels,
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
