import assert from "node:assert/strict";
import test from "node:test";
import { deriveExecutionTraceView } from "./executionTrace";
import type { ChatMessage } from "../components/chatTypes";

test("deriveExecutionTraceView formats tool-call headline, cached token breakdown, and deltas", () => {
  const message: ChatMessage = {
    id: "m1",
    role: "assistant",
    content: "Updated helper:\n```ts\nexport const x = 1;\nexport const y = 2;\n```",
    thinkingTime: "14s",
    executionTrace: {
      durationMs: 14_000,
      toolCallsCount: 3,
      stepsCount: 4,
      modelCallsCount: 2,
    },
    usage: {
      inputTokens: 1200,
      cachedTokens: 600,
      outputTokens: 320,
      totalTokens: 1520,
    },
  };

  const view = deriveExecutionTraceView(message);
  assert.ok(view);
  assert.equal(view.headline, "1.2K in (50% cached) · 320 out · 1 output");
  assert.deepEqual(view.tokens, {
    inputLabel: "1.2K",
    cachedLabel: "600",
    outputLabel: "320",
    totalLabel: "1.5K",
    cacheHitPercent: 50,
  });
  assert.equal(view.deltas.length, 1);
  assert.equal(view.totalLinesAdded, 2);
});

test("deriveExecutionTraceView avoids duplicate Thought label when no tokens or outputs occurred", () => {
  const message: ChatMessage = {
    id: "m2",
    role: "assistant",
    content: "Simple answer",
    thinkingTime: "15s",
  };

  const view = deriveExecutionTraceView(message);
  assert.ok(view);
  assert.equal(view.headline, "Details");
  assert.equal(view.tokens, undefined);
  assert.equal(view.deltas.length, 0);
});
