import type { ModeBenchmarkSummary } from "./metrics.js";
import type { OfflineBenchmarkReport } from "./runner.js";
import type { BenchmarkMode } from "./workloadFixtures.js";

function fmtMs(value: number | null): string {
  return value === null ? "n/a" : `${value} ms`;
}

function fmtUsd(value: number | null): string {
  return value === null ? "Unpriced" : `$${value.toFixed(6)}`;
}

function fmtPct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

export function formatBenchmarkReportJson(report: OfflineBenchmarkReport): string {
  return JSON.stringify(report, null, 2);
}

/**
 * Formats an offline Direct vs. Auto vs. Swarm comparison table for stdout or spec logs.
 * Explicitly reports the live provider matrix as blocked on T24/R1.
 */
export function formatBenchmarkReportMarkdown(report: OfflineBenchmarkReport): string {
  const modes: BenchmarkMode[] = ["direct", "auto", "swarm"];
  const lines: string[] = [
    `# Offline Benchmark Report (seed=${report.seed}, epoch=${report.epochMs})`,
    "",
    "| Mode | Accepted | First Evidence (p50 / p95) | Latency (p50 / p95) | Cost / Accepted Outcome | Unpriced Rate | Steering (p50) | Cancel (p50) |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  ];

  for (const mode of modes) {
    const s: ModeBenchmarkSummary = report.modes[mode];
    lines.push(
      `| ${mode} | ${s.acceptedCount}/${s.runsCount} (${fmtPct(s.acceptanceRate)}) | ${fmtMs(s.timeToFirstEvidenceMs.p50)} / ${fmtMs(s.timeToFirstEvidenceMs.p95)} | ${fmtMs(s.latencyMs.p50)} / ${fmtMs(s.latencyMs.p95)} | ${fmtUsd(s.costPerAcceptedOutcomeUsd)} | ${fmtPct(s.unpricedRate)} | ${fmtMs(s.steeringLatencyMs.p50)} | ${fmtMs(s.cancelLatencyMs.p50)} |`
    );
  }

  lines.push(
    "",
    "Synthetic fixtures: replies and token counts are scripted; this validates the harness and orchestration overhead, not model quality.",
    "Steering latency is reported as `n/a` for modes whose execution path does not consume mid-run steering notes (single-turn `direct` and fixed-plan `swarm` without a second primary tool-loop turn).",
    `Live provider matrix: **${report.liveProviderMatrixStatus.status.toUpperCase()}** (${report.liveProviderMatrixStatus.reason}).`
  );

  return lines.join("\n");
}
