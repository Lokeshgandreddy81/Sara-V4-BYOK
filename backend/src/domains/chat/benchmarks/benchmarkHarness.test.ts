import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_BENCHMARK_SEED } from "./fakeClock.js";
import { formatBenchmarkReportJson, formatBenchmarkReportMarkdown } from "./report.js";
import { runOfflineBenchmarkSuite } from "./runner.js";
import { OFFLINE_BENCHMARK_WORKLOADS } from "./workloadFixtures.js";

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

  // Swarm measures Teamwork as shipped: the dynamic lead spawns, waits, then answers.
  for (const sample of runA.samples) {
    if (sample.mode === "swarm" && !sample.cancelled) {
      assert.equal(sample.dynamicLeadTurns, 3, `${sample.workloadId} ran the dynamic lead`);
    } else if (sample.mode !== "swarm") {
      assert.equal(sample.dynamicLeadTurns, 0, `${sample.workloadId} (${sample.mode})`);
    }
  }

  // Verify every mode executed all 6 workloads and produced valid metrics.
  for (const mode of ["direct", "auto", "swarm"] as const) {
    const summary = runA.modes[mode];
    assert.equal(summary.runsCount, 6, `${mode} should run all 6 workloads`);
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
    assert.equal(summary.cancelLatencyMs.sampleCount, 1);
    assert.ok((summary.cancelLatencyMs.p50 ?? 0) > 0);
  }

  // Auto mode genuinely delivers mid-run steering on the multi-turn tool loop.
  assert.equal(runA.modes.auto.acceptedCount, 6);
  assert.equal(runA.modes.auto.acceptanceRate, 1);
  assert.equal(runA.modes.auto.steeringLatencyMs.sampleCount, 1);
  assert.ok((runA.modes.auto.steeringLatencyMs.p50 ?? 0) > 0);
  const autoSteeringSample = runA.samples.find(
    (s) => s.mode === "auto" && s.workloadId === "steering-mid-run"
  );
  assert.ok(autoSteeringSample, "auto steering-mid-run sample should exist");
  assert.equal(autoSteeringSample.accepted, true);
  assert.ok(
    autoSteeringSample.providerCalls >= 2,
    "auto steering-mid-run should execute multi-turn tool call + steered synthesis"
  );

  // Direct mode is single-turn and cannot consume steering mid-run: steering is n/a and
  // steering-mid-run is rejected because the steering note never reaches the model.
  assert.equal(runA.modes.direct.steeringLatencyMs.sampleCount, 0);
  assert.equal(runA.modes.direct.steeringLatencyMs.p50, null);
  const directSteeringSample = runA.samples.find(
    (s) => s.mode === "direct" && s.workloadId === "steering-mid-run"
  );
  assert.ok(directSteeringSample);
  assert.equal(directSteeringSample.accepted, false);
  assert.equal(directSteeringSample.steeringLatencyMs, null);
  assert.equal(runA.modes.direct.acceptedCount, 5);

  // Every non-cancelled swarm run must parse the real planner JSON without falling back.
  const swarmNonCancelled = runA.samples.filter((s) => s.mode === "swarm" && !s.cancelled);
  assert.equal(swarmNonCancelled.length, 5);
  for (const sample of swarmNonCancelled) {
    assert.equal(
      sample.planningFallback,
      false,
      `swarm workload ${sample.workloadId} must not hit planningFallback`
    );
    assert.ok(
      sample.providerCalls >= 4,
      `swarm workload ${sample.workloadId} should run planner + >=2 specialists + synthesizer`
    );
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
  assert.match(
    markdown,
    /Synthetic fixtures: replies and token counts are scripted; this validates the harness and orchestration overhead, not model quality\./
  );
  assert.match(markdown, /BLOCKED/);
});

test("negative check: disabling mid-run steering delivery causes steering-mid-run to be rejected in auto mode", async () => {
  const steeringWorkload = OFFLINE_BENCHMARK_WORKLOADS.find((w) => w.id === "steering-mid-run");
  assert.ok(steeringWorkload, "steering-mid-run fixture must exist");

  const report = await runOfflineBenchmarkSuite({
    seed: DEFAULT_BENCHMARK_SEED,
    modes: ["auto"],
    workloads: [steeringWorkload],
    disableSteeringDelivery: true,
  });

  const sample = report.samples[0];
  assert.ok(sample);
  assert.equal(sample.mode, "auto");
  assert.equal(sample.workloadId, "steering-mid-run");
  assert.equal(sample.steeringLatencyMs, null);
  assert.equal(sample.accepted, false);
});
