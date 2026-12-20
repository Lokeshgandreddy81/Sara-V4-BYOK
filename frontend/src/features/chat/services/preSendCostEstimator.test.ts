import test from "node:test";
import assert from "node:assert/strict";
import {
  CLAUDE_TOKENIZER_MULTIPLIER,
  estimatePreSendCost,
  isDeepSeekIstPeakWindow,
} from "./preSendCostEstimator";

test("isDeepSeekIstPeakWindow accurately detects 06:30-09:30 and 11:30-15:30 IST", () => {
  // 07:00 IST = 01:30 UTC
  assert.equal(isDeepSeekIstPeakWindow(Date.UTC(2026, 11, 20, 1, 30, 0)), true);
  // 13:00 IST = 07:30 UTC
  assert.equal(isDeepSeekIstPeakWindow(Date.UTC(2026, 11, 20, 7, 30, 0)), true);
  // 10:00 IST = 04:30 UTC (off-peak)
  assert.equal(isDeepSeekIstPeakWindow(Date.UTC(2026, 11, 20, 4, 30, 0)), false);
  // 21:00 IST = 15:30 UTC (off-peak)
  assert.equal(isDeepSeekIstPeakWindow(Date.UTC(2026, 11, 20, 15, 30, 0)), false);
});

test("estimatePreSendCost applies 1.35x Claude tokenizer multiplier", () => {
  const draft = "A".repeat(4000); // 1000 base tokens
  const est = estimatePreSendCost({
    modelId: "claude-sonnet-5-5",
    draftText: draft,
  });
  assert.equal(est.estimatedInputTokens, Math.ceil(1000 * CLAUDE_TOKENIZER_MULTIPLIER));
});

test("estimatePreSendCost doubles DeepSeek estimate during IST peak hours", () => {
  const draft = "D".repeat(4000);
  const offPeak = estimatePreSendCost({
    modelId: "deepseek-v4.1-flash",
    draftText: draft,
    nowMs: Date.UTC(2026, 11, 20, 15, 30, 0), // 21:00 IST
  });
  const peak = estimatePreSendCost({
    modelId: "deepseek-v4.1-flash",
    draftText: draft,
    nowMs: Date.UTC(2026, 11, 20, 7, 30, 0), // 13:00 IST
  });
  assert.equal(offPeak.isDeepSeekPeakWindow, undefined);
  assert.equal(peak.isDeepSeekPeakWindow, true);
  assert.ok(peak.formattedLabel.includes("2x IST Peak"));
  if (offPeak.estimatedUsd && peak.estimatedUsd) {
    assert.ok(Math.abs(peak.estimatedUsd - offPeak.estimatedUsd * 2) < 1e-9);
  }
});

test("estimatePreSendCost flags GPT-6 272K context cliff and Gemini 4 cache-write notice", () => {
  const gpt6Est = estimatePreSendCost({
    modelId: "gpt-6.2-sol",
    draftText: "test",
    historyChars: 272_000 * 4,
  });
  assert.ok(gpt6Est.warning?.includes("272K"));

  const geminiEst = estimatePreSendCost({
    modelId: "gemini-4-argon",
    draftText: "test",
    historyChars: 35_000 * 4,
  });
  assert.equal(geminiEst.geminiCacheWriteNotice, true);
  assert.ok(geminiEst.warning?.includes("Jan 12, 2027"));
});
