import React, { useState } from "react";
import type { AIModelBenchmark } from "../types";

interface WorkloadCostEstimatorProps {
  models: AIModelBenchmark[];
}

export function estimateWorkloadCost(
  model: AIModelBenchmark,
  inputTokens: number,
  outputTokens: number
): ReturnType<typeof calculateWorkloadCost>;
export function estimateWorkloadCost(
  model: AIModelBenchmark,
  inputTokens: number,
  cachedInputTokens: number,
  outputTokens: number
): ReturnType<typeof calculateWorkloadCost>;
export function estimateWorkloadCost(
  model: AIModelBenchmark,
  inputTokens: number,
  cachedInputTokensOrOutputTokens: number,
  maybeOutputTokens?: number
) {
  const cachedInputTokens = maybeOutputTokens == null ? 0 : cachedInputTokensOrOutputTokens;
  const outputTokens = maybeOutputTokens ?? cachedInputTokensOrOutputTokens;
  return calculateWorkloadCost(model, inputTokens, cachedInputTokens, outputTokens);
}

function calculateWorkloadCost(
  model: AIModelBenchmark,
  inputTokens: number,
  cachedInputTokens: number,
  outputTokens: number
) {
  if (model.pricingAvailable === false) return null;

  const inputCost = (inputTokens * model.pricing.inputPricePer1M) / 1_000_000;
  const cachedInputCost = (cachedInputTokens * model.pricing.cacheHitPricePer1M) / 1_000_000;
  const outputCost = (outputTokens * model.pricing.outputPricePer1M) / 1_000_000;
  return {
    total: inputCost + cachedInputCost + outputCost,
    input: inputCost,
    cachedInput: cachedInputCost,
    output: outputCost,
  };
}

function formatUsd(value: number): string {
  if (value === 0) return "$0.00";
  if (value < 0.01) return `<$0.01`;
  return `$${value.toFixed(2)}`;
}

export const WorkloadCostEstimator: React.FC<WorkloadCostEstimatorProps> = ({ models }) => {
  const [inputTokens, setInputTokens] = useState(100_000);
  const [cachedInputTokens, setCachedInputTokens] = useState(0);
  const [outputTokens, setOutputTokens] = useState(25_000);

  return (
    <section
      className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#f7f8fa)] p-4 sm:p-6"
      aria-label="Workload cost estimate"
    >
      <div className="mb-5 flex flex-col gap-4">
        <div className="min-w-0">
          <h3 className="font-serif text-lg font-normal tracking-tight text-[var(--text-strong,#161616)] sm:text-xl">
            Estimate your workload
          </h3>
        </div>
        <div className="grid w-full grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3">
          <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-[var(--text-weak,#52525b)]">
            <span>Uncached input tokens</span>
            <input
              type="number"
              min={0}
              step={10_000}
              value={inputTokens}
              onChange={(event) => setInputTokens(Math.max(0, Number(event.target.value) || 0))}
              className="h-10 w-full rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-3 font-mono text-sm tabular-nums text-[var(--text-strong,#161616)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-brand,#3794ff)]"
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-[var(--text-weak,#52525b)]">
            <span>Cached input tokens</span>
            <input
              type="number"
              min={0}
              step={10_000}
              value={cachedInputTokens}
              onChange={(event) =>
                setCachedInputTokens(Math.max(0, Number(event.target.value) || 0))
              }
              className="h-10 w-full rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-3 font-mono text-sm tabular-nums text-[var(--text-strong,#161616)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-brand,#3794ff)]"
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-[var(--text-weak,#52525b)]">
            <span>Output + reasoning tokens</span>
            <input
              type="number"
              min={0}
              step={5_000}
              value={outputTokens}
              onChange={(event) => setOutputTokens(Math.max(0, Number(event.target.value) || 0))}
              className="h-10 w-full rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-3 font-mono text-sm tabular-nums text-[var(--text-strong,#161616)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-brand,#3794ff)]"
            />
          </label>
        </div>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-3">
        {models.map((model) => {
          const estimate = estimateWorkloadCost(
            model,
            inputTokens,
            cachedInputTokens,
            outputTokens
          );
          return (
            <div
              key={model.id}
              className="min-w-0 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] px-4 py-4"
            >
              <div
                className="truncate text-sm font-medium text-[var(--text-strong,#161616)]"
                title={model.name}
              >
                {model.name}
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[var(--text-strong,#161616)]">
                {estimate === null ? "Unavailable" : formatUsd(estimate.total)}
              </div>
              <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums text-[var(--text-muted,#666c75)]">
                {estimate !== null ? (
                  <>
                    <span>{formatUsd(estimate.input)} input</span>
                    <span>{formatUsd(estimate.cachedInput)} cached</span>
                    <span>{formatUsd(estimate.output)} output</span>
                  </>
                ) : (
                  "Per-token rates not published"
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
