import assert from "node:assert/strict";
import test from "node:test";
import { fetchProvider } from "../providers/llm.service.js";
import { FakeBenchmarkClock } from "./fakeClock.js";
import {
  BENCHMARK_ANTHROPIC_BASE_URL,
  BENCHMARK_OPENAI_BASE_URL,
  installOfflineBenchmarkTransport,
} from "./mockProviderTransport.js";

test("installOfflineBenchmarkTransport routes fetchProvider offline with reproducible fake-clock timings", async () => {
  const runOnce = async () => {
    const clock = new FakeBenchmarkClock({ epochMs: 1_765_000_000_000, seed: 99 });
    const transport = installOfflineBenchmarkTransport({
      clock,
      responder: ({ provider }) => ({
        text: provider === "anthropic" ? "Anthropic offline reply" : "OpenAI offline reply",
        inputTokens: 300,
        outputTokens: 50,
        latencyProfile: { ttfbMs: 100, msPerOutputToken: 2, jitterMs: 20 },
      }),
    });
    try {
      const anthropicRes = await fetchProvider(`${BENCHMARK_ANTHROPIC_BASE_URL}/v1/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "claude-sonnet-5.5", messages: [] }),
      });
      const anthropicJson = (await anthropicRes.json()) as {
        content: Array<{ text: string }>;
        usage: { input_tokens: number; output_tokens: number };
      };

      const openaiRes = await fetchProvider(`${BENCHMARK_OPENAI_BASE_URL}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gpt-5.4", messages: [] }),
      });
      const openaiJson = (await openaiRes.json()) as {
        choices: Array<{ message: { content: string } }>;
        usage: { prompt_tokens: number; completion_tokens: number };
      };

      return {
        endMs: clock.now(),
        calls: transport.calls,
        anthropicText: anthropicJson.content[0]?.text,
        openaiText: openaiJson.choices[0]?.message.content,
      };
    } finally {
      transport.restore();
    }
  };

  const first = await runOnce();
  const second = await runOnce();
  assert.deepEqual(first, second);
  assert.equal(first.calls.length, 2);
  assert.equal(first.anthropicText, "Anthropic offline reply");
  assert.equal(first.openaiText, "OpenAI offline reply");
  assert.ok(first.calls[0]!.firstByteAtMs >= first.calls[0]!.startedAtMs + 100);
  assert.equal(first.calls[0]!.finishedAtMs - first.calls[0]!.firstByteAtMs, 100);
});

test("installOfflineBenchmarkTransport blocks unrecognized hosts and measures AbortSignal cancel settlement", async () => {
  const clock = new FakeBenchmarkClock({ epochMs: 1_765_000_000_000, seed: 7 });
  const transport = installOfflineBenchmarkTransport({
    clock,
    responder: () => ({
      text: "never reached",
      inputTokens: 100,
      outputTokens: 50,
      latencyProfile: { ttfbMs: 100, msPerOutputToken: 2, jitterMs: 0 },
      cancelSettlementDelayMs: 25,
    }),
  });

  try {
    await assert.rejects(
      () => globalThis.fetch("https://blocked.invalid/offline-check"),
      /blocked non-provider network URL/i
    );

    const controller = new AbortController();
    controller.abort();
    const startMs = clock.now();
    await assert.rejects(
      () =>
        fetchProvider(`${BENCHMARK_OPENAI_BASE_URL}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: "gpt-5.4", messages: [] }),
          signal: controller.signal,
        }),
      (err: unknown) => err instanceof Error && err.name === "AbortError"
    );
    assert.equal(clock.elapsedSince(startMs), 25);
    assert.equal(transport.calls.length, 1);
    assert.equal(transport.calls[0]?.aborted, true);
  } finally {
    transport.restore();
  }
});
