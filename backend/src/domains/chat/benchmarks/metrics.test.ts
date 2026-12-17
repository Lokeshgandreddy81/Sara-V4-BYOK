import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregateModeMetrics,
  computePercentile,
  scoreBenchmarkCallCost,
  type BenchmarkRunSample,
} from "./metrics.js";
import { OFFLINE_BENCHMARK_WORKLOADS, evaluateWorkloadAcceptance } from "./workloadFixtures.js";

test("computePercentile returns nearest-rank p50/p95 and null for empty arrays", () => {
  assert.equal(computePercentile([], 50), null);
  const values = [400, 100, 300, 200, 500, 600, 700, 800, 900, 1000];
  assert.equal(computePercentile(values, 50), 500);
  assert.equal(computePercentile(values, 95), 1000);
  assert.equal(computePercentile([250], 95), 250);
});

test("scoreBenchmarkCallCost uses real catalog pricing and keeps custom models unpriced", () => {
  const priced = scoreBenchmarkCallCost({
    modelId: "claude-sonnet-5.5",
    catalogModelId: "claude-sonnet-5.5",
    providerId: "anthropic",
    inputTokens: 1_000,
    outputTokens: 500,
  });
  assert.equal(priced.pricingStatus, "estimated");
  assert.equal(typeof priced.estimatedCostUsd, "number");
  assert.ok((priced.estimatedCostUsd ?? 0) > 0);

  const unpriced = scoreBenchmarkCallCost({
    modelId: "bench-unpriced-v1",
    providerId: "openai",
    inputTokens: 1_000,
    outputTokens: 500,
  });
  assert.equal(unpriced.pricingStatus, "unpriced");
  assert.equal(unpriced.estimatedCostUsd, undefined);
  assert.equal(unpriced.unpricedTokens, 1_500);
});

test("aggregateModeMetrics computes p50/p95, cost per accepted outcome, unpriced rate, and control latencies", () => {
  const samples: BenchmarkRunSample[] = [
    {
      workloadId: "w1",
      mode: "auto",
      accepted: true,
      cancelled: false,
      timeToFirstEvidenceMs: 120,
      totalLatencyMs: 350,
      inputTokens: 500,
      outputTokens: 100,
      totalTokens: 600,
      pricingStatus: "estimated",
      estimatedCostUsd: 0.004,
      unpricedTokens: 0,
      providerCalls: 1,
      planningFallback: false,
      steeringLatencyMs: null,
      cancelLatencyMs: null,
      dynamicLeadTurns: 0,
    },
    {
      workloadId: "w2",
      mode: "auto",
      accepted: true,
      cancelled: false,
      timeToFirstEvidenceMs: 180,
      totalLatencyMs: 620,
      inputTokens: 800,
      outputTokens: 200,
      totalTokens: 1000,
      pricingStatus: "estimated",
      estimatedCostUsd: 0.008,
      unpricedTokens: 0,
      providerCalls: 2,
      planningFallback: false,
      steeringLatencyMs: 45,
      cancelLatencyMs: null,
      dynamicLeadTurns: 0,
    },
    {
      workloadId: "w3",
      mode: "auto",
      accepted: true,
      cancelled: false,
      timeToFirstEvidenceMs: 140,
      totalLatencyMs: 480,
      inputTokens: 600,
      outputTokens: 150,
      totalTokens: 750,
      pricingStatus: "unpriced",
      estimatedCostUsd: null,
      unpricedTokens: 750,
      providerCalls: 1,
      planningFallback: false,
      steeringLatencyMs: null,
      cancelLatencyMs: null,
      dynamicLeadTurns: 0,
    },
    {
      workloadId: "w4",
      mode: "auto",
      accepted: true,
      cancelled: true,
      timeToFirstEvidenceMs: null,
      totalLatencyMs: 115,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      pricingStatus: "estimated",
      estimatedCostUsd: 0,
      unpricedTokens: 0,
      providerCalls: 1,
      planningFallback: false,
      steeringLatencyMs: null,
      cancelLatencyMs: 25,
      dynamicLeadTurns: 0,
    },
  ];

  const summary = aggregateModeMetrics("auto", samples);
  assert.equal(summary.runsCount, 4);
  assert.equal(summary.acceptedCount, 4);
  assert.equal(summary.acceptanceRate, 1);
  assert.equal(summary.timeToFirstEvidenceMs.p50, 140);
  assert.equal(summary.timeToFirstEvidenceMs.p95, 180);
  assert.equal(summary.latencyMs.p50, 350);
  assert.equal(summary.latencyMs.p95, 620);
  assert.equal(summary.unpricedRunsCount, 1);
  assert.equal(summary.unpricedRate, 0.25);
  assert.equal(summary.unpricedTokens, 750);
  assert.equal(summary.totalEstimatedCostUsd, 0.012);
  // 3 priced accepted outcomes (w1, w2, w4): 0.012 / 3 = 0.004
  assert.equal(summary.pricedAcceptedCount, 3);
  assert.equal(summary.costPerAcceptedOutcomeUsd, 0.004);
  assert.equal(summary.steeringLatencyMs.p50, 45);
  assert.equal(summary.cancelLatencyMs.p50, 25);
});

test("OFFLINE_BENCHMARK_WORKLOADS fixtures have valid acceptance predicates", () => {
  assert.ok(OFFLINE_BENCHMARK_WORKLOADS.length >= 6);
  for (const fixture of OFFLINE_BENCHMARK_WORKLOADS) {
    if (fixture.cancelProbe) {
      assert.equal(evaluateWorkloadAcceptance(fixture, "", true), true);
      assert.equal(evaluateWorkloadAcceptance(fixture, "", false), false);
    } else if (fixture.steeringProbe) {
      // Base unsteered output must be rejected until steering keyword is applied.
      assert.equal(
        evaluateWorkloadAcceptance(fixture, fixture.mockOutputByMode.direct, false),
        false
      );
      assert.equal(
        evaluateWorkloadAcceptance(
          fixture,
          `${fixture.mockOutputByMode.direct} ${fixture.steeringProbe.expectedKeyword}`,
          false
        ),
        true
      );
    } else {
      assert.equal(
        evaluateWorkloadAcceptance(fixture, fixture.mockOutputByMode.direct, false),
        true
      );
      assert.equal(evaluateWorkloadAcceptance(fixture, "unrelated text", false), false);
    }
  }
});
