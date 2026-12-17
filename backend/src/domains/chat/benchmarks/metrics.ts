import type { ProviderId } from "@charan-interiors/contracts";
import {
  calculateCallCostAccounting,
  type CallCostAccounting,
} from "../application/swarmModelTier.js";
import type { BenchmarkMode } from "./workloadFixtures.js";

export interface BenchmarkRunSample {
  workloadId: string;
  mode: BenchmarkMode;
  accepted: boolean;
  cancelled: boolean;
  timeToFirstEvidenceMs: number | null;
  totalLatencyMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  pricingStatus: "estimated" | "unpriced" | "partial";
  estimatedCostUsd: number | null;
  unpricedTokens: number;
  providerCalls: number;
  planningFallback: boolean;
  steeringLatencyMs: number | null;
  cancelLatencyMs: number | null;
  /** Turns taken by Teamwork's dynamic lead (0 when the run did not use it). */
  dynamicLeadTurns: number;
}

export interface LatencySummary {
  p50: number | null;
  p95: number | null;
  mean: number | null;
  sampleCount: number;
}

export interface ModeBenchmarkSummary {
  mode: BenchmarkMode;
  runsCount: number;
  acceptedCount: number;
  acceptanceRate: number;
  timeToFirstEvidenceMs: LatencySummary;
  latencyMs: LatencySummary;
  totalTokens: number;
  unpricedTokens: number;
  unpricedRunsCount: number;
  /** Fraction of runs whose pricing status is "unpriced" or "partial" (0..1). */
  unpricedRate: number;
  /** Sum of real catalog-estimated USD across priced runs; null when no priced runs exist. */
  totalEstimatedCostUsd: number | null;
  /**
   * Real catalog-estimated cost per accepted priced outcome; null when zero accepted priced
   * outcomes exist. Unpriced runs are never assigned fabricated dollar costs.
   */
  costPerAcceptedOutcomeUsd: number | null;
  pricedAcceptedCount: number;
  steeringLatencyMs: LatencySummary;
  cancelLatencyMs: LatencySummary;
}

/**
 * Computes a deterministic nearest-rank percentile (p in [0, 100]) over finite numbers.
 * Returns null for an empty input set.
 */
export function computePercentile(values: readonly number[], percentile: number): number | null {
  const finite = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (finite.length === 0) return null;
  const clamped = Math.min(100, Math.max(0, percentile));
  if (clamped === 0) return finite[0]!;
  const rank = Math.ceil((clamped / 100) * finite.length);
  const index = Math.min(finite.length - 1, Math.max(0, rank - 1));
  return finite[index]!;
}

export function summarizeLatencies(values: readonly (number | null | undefined)[]): LatencySummary {
  const finite = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (finite.length === 0) {
    return { p50: null, p95: null, mean: null, sampleCount: 0 };
  }
  const sum = finite.reduce((acc, v) => acc + v, 0);
  return {
    p50: computePercentile(finite, 50),
    p95: computePercentile(finite, 95),
    mean: Math.round((sum / finite.length) * 100) / 100,
    sampleCount: finite.length,
  };
}

/**
 * Delegates strictly to the real catalog pricing calculator in swarmModelTier.ts.
 * Never fabricates prices for unpriced or custom models.
 */
export function scoreBenchmarkCallCost(params: {
  modelId: string;
  catalogModelId?: string | undefined;
  providerId?: ProviderId | undefined;
  inputTokens: number;
  outputTokens: number;
}): CallCostAccounting {
  return calculateCallCostAccounting(params);
}

function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function roundRate(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function aggregateModeMetrics(
  mode: BenchmarkMode,
  samples: readonly BenchmarkRunSample[]
): ModeBenchmarkSummary {
  const runsCount = samples.length;
  const acceptedCount = samples.filter((s) => s.accepted).length;
  const totalTokens = samples.reduce((sum, s) => sum + s.totalTokens, 0);
  const unpricedTokens = samples.reduce((sum, s) => sum + s.unpricedTokens, 0);
  const unpricedRunsCount = samples.filter(
    (s) => s.pricingStatus === "unpriced" || s.pricingStatus === "partial"
  ).length;

  const pricedSamples = samples.filter(
    (s) => s.pricingStatus === "estimated" && typeof s.estimatedCostUsd === "number"
  );
  const pricedAcceptedCount = pricedSamples.filter((s) => s.accepted).length;
  const totalEstimatedCostUsd =
    pricedSamples.length > 0
      ? roundUsd(pricedSamples.reduce((sum, s) => sum + (s.estimatedCostUsd ?? 0), 0))
      : null;
  const costPerAcceptedOutcomeUsd =
    totalEstimatedCostUsd !== null && pricedAcceptedCount > 0
      ? roundUsd(totalEstimatedCostUsd / pricedAcceptedCount)
      : null;

  return {
    mode,
    runsCount,
    acceptedCount,
    acceptanceRate: runsCount > 0 ? roundRate(acceptedCount / runsCount) : 0,
    timeToFirstEvidenceMs: summarizeLatencies(samples.map((s) => s.timeToFirstEvidenceMs)),
    latencyMs: summarizeLatencies(samples.map((s) => s.totalLatencyMs)),
    totalTokens,
    unpricedTokens,
    unpricedRunsCount,
    unpricedRate: runsCount > 0 ? roundRate(unpricedRunsCount / runsCount) : 0,
    totalEstimatedCostUsd,
    costPerAcceptedOutcomeUsd,
    pricedAcceptedCount,
    steeringLatencyMs: summarizeLatencies(samples.map((s) => s.steeringLatencyMs)),
    cancelLatencyMs: summarizeLatencies(samples.map((s) => s.cancelLatencyMs)),
  };
}
