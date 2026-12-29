import React, { useMemo, useState } from "react";
import { Award, Search } from "lucide-react";
import type { AIModelBenchmark, QualityMetrics } from "../types";
import { getCreatorColor } from "../ui/creatorBranding";

type ComparisonSlot = { slot: string; model: AIModelBenchmark };
type MetricField = keyof QualityMetrics;
type MetricCategory = "Knowledge & reasoning" | "Coding & agentic" | "Domain & other";

interface EvaluationMetric {
  field: MetricField;
  label: string;
  category: MetricCategory;
  unit: "percent" | "elo" | "score";
  description: string;
}

const EVALUATION_METRICS: EvaluationMetric[] = [
  {
    field: "omniscienceAccuracy",
    label: "AA-Omniscience Accuracy",
    category: "Knowledge & reasoning",
    unit: "percent",
    description: "Factual accuracy",
  },
  {
    field: "omniscienceNonHallucination",
    label: "AA-Omniscience Non-Hallucination Rate",
    category: "Knowledge & reasoning",
    unit: "percent",
    description: "Non-hallucination rate",
  },
  {
    field: "critPtV2HardSubset",
    label: "CritPt v2 (Hard Subset)",
    category: "Knowledge & reasoning",
    unit: "percent",
    description: "Physics reasoning pass@1",
  },
  {
    field: "briefcaseV11",
    label: "AA-Briefcase v1.1",
    category: "Coding & agentic",
    unit: "elo",
    description: "Agentic knowledge work Elo",
  },
  {
    field: "gdpvalAa",
    label: "GDPval-AA v2.1",
    category: "Coding & agentic",
    unit: "elo",
    description: "Agentic real-world work task Elo",
  },
  {
    field: "frontierCode20",
    label: "FrontierCode-AA 2.0",
    category: "Coding & agentic",
    unit: "percent",
    description: "Agentic software engineering score",
  },
  {
    field: "terminalBench41",
    label: "Terminal-Bench 4.1",
    category: "Coding & agentic",
    unit: "percent",
    description: "Terminal tasks with updated v4.1 verifiers",
  },
  {
    field: "itBenchAa",
    label: "ITBench-AA",
    category: "Coding & agentic",
    unit: "percent",
    description: "Kubernetes incident root-cause analysis",
  },
  {
    field: "automationBenchAa",
    label: "AutomationBench-AA",
    category: "Coding & agentic",
    unit: "percent",
    description: "Agentic SaaS workflow success rate",
  },
  {
    field: "terminalBenchScience01",
    label: "Terminal-Bench-Science 0.1",
    category: "Coding & agentic",
    unit: "percent",
    description: "Scientific research workflows in a terminal",
  },
  {
    field: "analystAgentAa",
    label: "AA-AnalystAgent",
    category: "Domain & other",
    unit: "percent",
    description: "Quantitative analysis on spreadsheets and documents",
  },
  {
    field: "harveyLabAa",
    label: "Harvey LAB-AA v1.1",
    category: "Domain & other",
    unit: "percent",
    description: "Hallucination-gated legal work all-pass rate",
  },
  {
    field: "gdpPdfAllPass",
    label: "GDP.pdf",
    category: "Domain & other",
    unit: "percent",
    description: "Professional document reasoning all-pass rate",
  },
  {
    field: "aa3dElo",
    label: "AA-3D v1.0",
    category: "Domain & other",
    unit: "elo",
    description: "Blind-vote Elo",
  },
  {
    field: "aaRobotics01",
    label: "AA-Robotics v0.1",
    category: "Domain & other",
    unit: "score",
    description: "Task score",
  },
];

const CATEGORIES: Array<"All" | MetricCategory> = [
  "All",
  "Knowledge & reasoning",
  "Coding & agentic",
  "Domain & other",
];

const metricValue = (quality: QualityMetrics, field: MetricField): number | null => {
  const value = quality[field];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
};

const formatValue = (value: number | null, unit: EvaluationMetric["unit"]): string => {
  if (value == null) return "—";
  if (unit === "percent") return `${value.toFixed(1)}%`;
  return Number.isInteger(value) ? value.toLocaleString("en") : value.toFixed(1);
};

const getWinner = (
  slots: ComparisonSlot[],
  metric: EvaluationMetric
): { winnerId: string | null; delta: string | null } => {
  const ranked = slots
    .map(({ slot, model }) => ({ id: slot, value: metricValue(model.quality, metric.field) }))
    .filter((item): item is { id: string; value: number } => item.value != null)
    .sort((a, b) => b.value - a.value);

  if (ranked.length < 2 || ranked[0].value === ranked[1].value) {
    return { winnerId: null, delta: null };
  }

  const runnerUp = ranked[1].value;
  const delta =
    runnerUp > 0 ? `+${(((ranked[0].value - runnerUp) / runnerUp) * 100).toFixed(1)}%` : null;
  return { winnerId: ranked[0].id, delta };
};

export const EvaluationComparisonSection: React.FC<{ slots: ComparisonSlot[] }> = ({ slots }) => {
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("All");
  const [query, setQuery] = useState("");

  const metrics = useMemo(() => {
    const distinctHleDiamond = slots.some(({ model }) => {
      const current = model.quality.hleDiamond;
      const legacy = model.quality.humanitiesLastExam;
      return current != null && (legacy == null || Math.abs(current - legacy) > 0.0001);
    });
    const base = distinctHleDiamond
      ? [
          ...EVALUATION_METRICS,
          {
            field: "hleDiamond" as const,
            label: "HLE-Diamond",
            category: "Knowledge & reasoning" as const,
            unit: "percent" as const,
            description: "Accuracy on the refined 1,000-question HLE set",
          },
        ]
      : EVALUATION_METRICS;
    const searchTerm = query.trim().toLowerCase();

    return base.filter((metric) => {
      const matchesCategory = category === "All" || metric.category === category;
      const matchesQuery =
        searchTerm.length === 0 ||
        metric.label.toLowerCase().includes(searchTerm) ||
        metric.description.toLowerCase().includes(searchTerm) ||
        metric.category.toLowerCase().includes(searchTerm);
      return matchesCategory && matchesQuery;
    });
  }, [category, query, slots]);

  const measuredCount = (metric: EvaluationMetric) =>
    slots.filter(({ model }) => metricValue(model.quality, metric.field) != null).length;

  return (
    <section
      className="w-full overflow-hidden rounded-xl bg-[var(--surface-base,#ffffff)]"
      aria-labelledby="evaluation-comparison-heading"
    >
      <div className="flex flex-col gap-4 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#f7f8fa)] p-4 sm:flex-row sm:items-end sm:justify-between sm:p-5">
        <div>
          <h3
            id="evaluation-comparison-heading"
            className="font-serif text-xl font-normal tracking-tight text-[var(--text-strong,#161616)]"
          >
            More Benchmark Results
          </h3>
          <p className="mt-1 text-[11px] text-[var(--text-muted,#737373)]">
            Published evaluation values in the local catalog. Missing results stay blank.
          </p>
        </div>
        <label className="relative block w-full sm:max-w-xs">
          <Search
            aria-hidden="true"
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted,#737373)]"
          />
          <span className="sr-only">Search evaluations</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search evaluations…"
            className="h-9 w-full rounded-full bg-[var(--surface-base,#ffffff)] pl-9 pr-3 text-xs text-[var(--text-strong,#161616)] outline-none ring-1 ring-[var(--border-weak,rgba(0,0,0,0.12))] placeholder:text-[var(--text-muted,#737373)] focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.24))]"
          />
        </label>
      </div>

      <div
        className="flex gap-1 overflow-x-auto border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-3 py-2 no-scrollbar"
        role="tablist"
        aria-label="Evaluation categories"
      >
        {CATEGORIES.map((item) => {
          const active = item === category;
          return (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setCategory(item)}
              className={`shrink-0 cursor-pointer rounded-full border-0 px-3 py-1.5 text-[11px] font-medium transition-colors ${
                active
                  ? "bg-[var(--text-strong,#161616)] text-[var(--surface-base,#ffffff)]"
                  : "bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)]"
              }`}
            >
              {item}
            </button>
          );
        })}
      </div>

      {metrics.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-neutral-600" role="status">
          No evaluations match this filter.
        </div>
      ) : (
        <div className="overflow-x-auto no-scrollbar">
          <div className="min-w-[760px]">
            <div
              className="grid items-center gap-4 bg-white px-4 py-4 text-xs font-semibold uppercase tracking-wide text-neutral-600 sm:px-5"
              style={{
                gridTemplateColumns: `minmax(210px,1.5fr) repeat(${slots.length}, minmax(120px,1fr))`,
              }}
            >
              <div>Intelligence &amp; Quality</div>
              {slots.map(({ slot, model }) => (
                <div key={slot} className="min-w-0 text-center" title={model.name}>
                  <span
                    className="block truncate border border-neutral-200 px-2 py-1.5 text-xs font-semibold normal-case tracking-normal text-white"
                    style={{ backgroundColor: getCreatorColor(model.creator) }}
                  >
                    {model.name}
                  </span>
                </div>
              ))}
            </div>
            <div className="divide-y divide-neutral-100">
              {metrics.map((metric) => {
                const winner = getWinner(slots, metric);
                return (
                  <div
                    key={metric.field}
                    className="grid items-center gap-4 px-4 py-4 transition-colors hover:bg-neutral-50/70 sm:px-5"
                    style={{
                      gridTemplateColumns: `minmax(210px,1.5fr) repeat(${slots.length}, minmax(120px,1fr))`,
                    }}
                  >
                    <div className="min-w-0">
                      <div
                        className="truncate text-sm font-semibold text-neutral-900"
                        title={metric.label}
                      >
                        {metric.label}
                      </div>
                      <div
                        className="mt-0.5 truncate text-xs text-neutral-600"
                        title={metric.description}
                      >
                        {metric.description} · {measuredCount(metric)}/{slots.length} measured
                      </div>
                    </div>
                    {slots.map(({ slot, model }) => {
                      const value = metricValue(model.quality, metric.field);
                      const isWinner = winner.winnerId === slot;
                      return (
                        <div
                          key={slot}
                          className="flex min-w-0 items-center justify-center gap-1.5 text-center"
                        >
                          <span
                            className={`font-mono text-xs tabular-nums ${isWinner ? "font-semibold text-neutral-950" : "text-neutral-700"}`}
                          >
                            {formatValue(value, metric.unit)}
                          </span>
                          {isWinner && winner.delta && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[9px] font-semibold text-emerald-600">
                              <Award size={10} /> {winner.delta}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      <p className="px-4 py-3 text-[10px] text-neutral-600 sm:px-5">
        Scores use each evaluation’s published scale; compare values within the same row only.
      </p>
    </section>
  );
};
