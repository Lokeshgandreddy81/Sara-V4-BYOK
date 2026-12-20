import assert from "node:assert/strict";
import test from "node:test";
import { estimatePreSendCost, estimateTokensFromText } from "./preSendCostEstimator.js";

test("estimatePreSendCost labels free OpenRouter models as Free with $0 / ₹0", () => {
  const est = estimatePreSendCost({
    modelId: "openrouter-nemotron-3.5-lightning-free",
    draftText: "Explain B-trees vs LSM-trees in storage engines.",
  });
  assert.equal(est.isFree, true);
  assert.equal(est.estimatedUsd, 0);
  assert.equal(est.estimatedInr, 0);
  assert.ok(est.formattedLabel.startsWith("Free ·"));
});

test("estimatePreSendCost computes USD + INR estimate for priced models and flags Haiku 100K cliff", () => {
  const sonnet = estimatePreSendCost({
    modelId: "claude-sonnet-5.5",
    draftText: "Summarize this chapter.",
    historyChars: 40_000, // ~10,000 tokens
    expectedOutputTokens: 1_000,
    usdToInrRate: 85,
  });
  assert.equal(sonnet.hasPricing, true);
  assert.equal(sonnet.isFree, false);
  assert.ok((sonnet.estimatedUsd ?? 0) > 0.025 && (sonnet.estimatedUsd ?? 0) < 0.035);
  assert.ok(sonnet.formattedLabel.includes("$"));
  assert.ok(sonnet.formattedLabel.includes("₹"));
  assert.equal(sonnet.warning, undefined);

  const haikuCliff = estimatePreSendCost({
    modelId: "claude-haiku-5.5",
    draftText: "Continue.",
    historyChars: 380_000, // ~95,000 tokens
  });
  assert.ok(haikuCliff.warning?.includes("100K"));
});

test("estimateTokensFromText handles empty and non-empty strings", () => {
  assert.equal(estimateTokensFromText("   "), 0);
  assert.equal(estimateTokensFromText("hello world!"), 3);
});
