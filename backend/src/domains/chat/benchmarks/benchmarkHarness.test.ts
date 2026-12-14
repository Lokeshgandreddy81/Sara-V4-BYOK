import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_BENCHMARK_SEED } from "./fakeClock.js";
import { formatBenchmarkReportJson, formatBenchmarkReportMarkdown } from "./report.js";
import { runOfflineBenchmarkSuite } from "./runner.js";

test("offline Direct/Auto/Swarm benchmark suite is bit-for-bit reproducible for the same seed and varies with a different seed", async () => {
  const prevFetch = globalThis.fetch;

  const runA = await runOfflineBenchmarkSuite({ seed: DEFAULT_BENCHMARK_SEED });
  const runB = await runOfflineBenchmarkSuite({ seed: DEFAULT_BENCHMARK_SEED });
  const runDifferentSeed = await runOfflineBenchmarkSuite({ seed: DEFAULT_BENCHMARK_SEED + 777 });

  // Global fetch must be cleanly restored after every suite run.
  assert.equal(globalThis.fetch, prevFetch);

  // Bit-for-bit reproducibility for identical seed.
  assert.deepEqual(runA, runB);
  assert.equal(formatBenchmarkReportJson(runA), formatBenchmarkReportJson(runB));

  // Different seed must produce different fake-clock latencies (proving the seed actually matters).
  assert.notDeepEqual(runA.samples, runDifferentSeed.samples);
  const latenciesA = runA.samples.map((s) => s.totalLatencyMs);
  const latenciesDiff = runDifferentSeed.samples.map((s) => s.totalLatencyMs);
  assert.notDeepEqual(latenciesA, latenciesDiff);

  // Verify every mode executed all 6 workloads and produced all required metrics.
  for (const mode of ["direct", "auto", "swarm"] as const) {
    const summary = runA.modes[mode];
    assert.equal(summary.runsCount, 6, `${mode} should run all 6 workloads`);
    assert.equal(summary.acceptedCount, 6, `${mode} should accept all 6 workloads`);
    assert.equal(summary.acceptanceRate, 1);
    assert.ok(
      typeof summary.timeToFirstEvidenceMs.p50 === "number" &&
        summary.timeToFirstEvidenceMs.p50 > 0,
      `${mode} timeToFirstEvidenceMs.p50 should be positive`
    );
    assert.ok(
      typeof summary.latencyMs.p50 === "number" &&
        typeof summary.latencyMs.p95 === "number" &&
        summary.latencyMs.p95 >= summary.latencyMs.p50,
      `${mode} latency p95 >= p50`
    );
    assert.ok(
      typeof summary.costPerAcceptedOutcomeUsd === "number" &&
        summary.costPerAcceptedOutcomeUsd > 0,
      `${mode} costPerAcceptedOutcomeUsd should use real catalog pricing`
    );
    // 1 of 6 workloads is the unpriced custom model.
    assert.equal(summary.unpricedRunsCount, 1);
    assert.ok(summary.unpricedRate > 0 && summary.unpricedRate < 1);
    assert.ok(summary.unpricedTokens > 0);
    assert.equal(summary.steeringLatencyMs.sampleCount, 1);
    assert.ok((summary.steeringLatencyMs.p50 ?? 0) > 0);
    assert.equal(summary.cancelLatencyMs.sampleCount, 1);
    assert.ok((summary.cancelLatencyMs.p50 ?? 0) > 0);
  }

  // Cancel latency itself should vary across seeds (not a hardcoded constant).
  const cancelLatenciesA = runA.samples
    .filter((s) => s.cancelLatencyMs !== null)
    .map((s) => s.cancelLatencyMs);
  const cancelLatenciesDiff = runDifferentSeed.samples
    .filter((s) => s.cancelLatencyMs !== null)
    .map((s) => s.cancelLatencyMs);
  assert.notDeepEqual(cancelLatenciesA, cancelLatenciesDiff);

  // Live provider matrix remains explicitly blocked on T24/R1.
  assert.equal(runA.liveProviderMatrixStatus.status, "blocked");
  assert.equal(runA.liveProviderMatrixStatus.requiredEnvFile, "backend/.byok-live.env");

  const markdown = formatBenchmarkReportMarkdown(runA);
  assert.match(markdown, /\| direct \|/);
  assert.match(markdown, /\| auto \|/);
  assert.match(markdown, /\| swarm \|/);
  assert.match(markdown, /BLOCKED/);
});
