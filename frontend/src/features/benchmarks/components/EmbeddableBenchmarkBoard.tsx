import React, { useMemo } from "react";
import type { BenchmarkBoardWorkspacePanelPayload } from "@charan-interiors/contracts";
import { BarChart3, Cpu, PanelRightOpen, Scale, Trophy } from "lucide-react";
import { BENCHMARK_MODELS } from "./data/benchmarkModels";
import { BENCHMARK_EVALUATIONS, type BenchmarkEvaluation } from "./data/benchmarkEvaluations";
import type { AIModelBenchmark } from "./types";
import { ModelsOverviewView } from "./overview/ModelsOverviewView";
import { LLMLeaderboardView } from "./leaderboard/LLMLeaderboardView";
import { CodingAgentsView } from "./coding/CodingAgentsView";
import { ModelComparator } from "./comparator/ModelComparator";
import { EvaluationChartCard } from "./catalog/EvaluationChartCard";

export interface ResolvedBenchmarkBoardData {
  found: boolean;
  view: BenchmarkBoardWorkspacePanelPayload["view"];
  viewLabel: string;
  matchedModels: AIModelBenchmark[];
  evaluation: BenchmarkEvaluation | null;
  totalCatalogModels: number;
  totalEvaluations: number;
}

export interface EmbeddableBenchmarkBoardProps {
  payload: BenchmarkBoardWorkspacePanelPayload;
  mode?: "inline" | "panel";
  onOpenInPanel?: (payload: BenchmarkBoardWorkspacePanelPayload) => void;
  className?: string;
}

const VIEW_LABELS: Record<BenchmarkBoardWorkspacePanelPayload["view"], string> = {
  overview: "Sara Analysis Overview",
  leaderboard: "LLM Leaderboard",
  coding_agents: "Coding Agents Benchmark",
  comparator: "Model Comparator",
  evaluation: "Evaluation Benchmark",
};

export function shouldRenderBenchmarkInlinePreview(
  payload: BenchmarkBoardWorkspacePanelPayload,
  mode?: "inline" | "panel"
): boolean {
  const effectiveMode = mode ?? payload.placement;
  if (effectiveMode !== "inline") return false;
  if (payload.placement === "panel") return true;
  if (
    payload.view === "overview" ||
    payload.view === "leaderboard" ||
    payload.view === "coding_agents"
  ) {
    return true;
  }
  if (payload.view === "comparator" && (payload.modelIds?.length ?? 0) > 2) {
    return true;
  }
  return false;
}

export function resolveEmbeddableBenchmarkBoardData(
  payload: BenchmarkBoardWorkspacePanelPayload
): ResolvedBenchmarkBoardData {
  const viewLabel = VIEW_LABELS[payload.view];

  const matchedModels: AIModelBenchmark[] = [];
  if (payload.modelIds && payload.modelIds.length > 0) {
    const wanted = new Set(payload.modelIds.map((id) => id.trim().toLowerCase()));
    for (const model of BENCHMARK_MODELS) {
      if (wanted.has(model.id.toLowerCase()) || wanted.has(model.name.toLowerCase())) {
        matchedModels.push(model);
      }
    }
  }

  let evaluation: BenchmarkEvaluation | null = null;
  if (payload.evaluationId) {
    const wantedEval = payload.evaluationId.trim().toLowerCase();
    evaluation =
      BENCHMARK_EVALUATIONS.find(
        (item) => item.id.toLowerCase() === wantedEval || item.name.toLowerCase() === wantedEval
      ) ?? null;
  }

  let found = true;
  if (payload.view === "evaluation") {
    found = evaluation !== null;
  } else if (payload.modelIds && payload.modelIds.length > 0 && matchedModels.length === 0) {
    found = false;
  }

  return {
    found,
    view: payload.view,
    viewLabel,
    matchedModels,
    evaluation,
    totalCatalogModels: BENCHMARK_MODELS.length,
    totalEvaluations: BENCHMARK_EVALUATIONS.length,
  };
}

function renderViewIcon(view: BenchmarkBoardWorkspacePanelPayload["view"]): React.ReactNode {
  switch (view) {
    case "leaderboard":
      return <Trophy className="h-3.5 w-3.5" />;
    case "coding_agents":
      return <Cpu className="h-3.5 w-3.5" />;
    case "comparator":
      return <Scale className="h-3.5 w-3.5" />;
    default:
      return <BarChart3 className="h-3.5 w-3.5" />;
  }
}

export const EmbeddableBenchmarkBoard: React.FC<EmbeddableBenchmarkBoardProps> = ({
  payload,
  mode,
  onOpenInPanel,
  className = "",
}) => {
  const effectiveMode = mode ?? payload.placement;
  const resolved = useMemo(() => resolveEmbeddableBenchmarkBoardData(payload), [payload]);
  const showInlinePreview = shouldRenderBenchmarkInlinePreview(payload, effectiveMode);

  if (!resolved.found) {
    return (
      <div
        className={`rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 p-4 text-sm text-zinc-600 dark:text-zinc-400 ${className}`}
      >
        <p className="font-medium text-zinc-900 dark:text-zinc-100">{payload.title}</p>
        <p className="mt-1 text-xs">
          No matching curated benchmark data found for view{" "}
          <code className="font-mono">{payload.view}</code>
          {payload.evaluationId ? ` (evaluation "${payload.evaluationId}")` : ""}.
        </p>
      </div>
    );
  }

  if (showInlinePreview) {
    const modelPreviewNames = resolved.matchedModels.slice(0, 4).map((m) => m.name);
    return (
      <div
        className={`rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 p-4 shadow-sm ${className}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
              {renderViewIcon(payload.view)}
              <span>{resolved.viewLabel}</span>
            </div>
            <h4 className="mt-0.5 truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              {payload.title}
            </h4>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              {payload.view === "comparator" && resolved.matchedModels.length > 0
                ? `Comparing ${resolved.matchedModels.length} curated models`
                : `${resolved.totalCatalogModels} curated models • ${resolved.totalEvaluations} evaluations`}
            </p>
          </div>
          {onOpenInPanel ? (
            <button
              type="button"
              onClick={() => onOpenInPanel({ ...payload, placement: "panel" })}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 px-3 py-1.5 text-xs font-medium text-white dark:text-zinc-900 hover:bg-zinc-700 dark:hover:bg-zinc-200 transition-colors"
            >
              <PanelRightOpen className="h-3.5 w-3.5" />
              <span>Open board</span>
            </button>
          ) : null}
        </div>
        {modelPreviewNames.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {modelPreviewNames.map((name) => (
              <span
                key={name}
                className="inline-flex items-center rounded-md border border-zinc-200/90 dark:border-zinc-700/80 bg-zinc-50 dark:bg-zinc-800/80 px-2 py-0.5 text-xs text-zinc-700 dark:text-zinc-300"
              >
                {name}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  const renderBoardBody = (): React.ReactNode => {
    switch (payload.view) {
      case "overview":
        return <ModelsOverviewView />;
      case "leaderboard":
        return (
          <LLMLeaderboardView
            models={resolved.matchedModels.length > 0 ? resolved.matchedModels : BENCHMARK_MODELS}
          />
        );
      case "coding_agents":
        return <CodingAgentsView />;
      case "comparator":
        return (
          <ModelComparator
            models={BENCHMARK_MODELS}
            initialModelIds={
              resolved.matchedModels.length > 0
                ? resolved.matchedModels.map((model) => model.id)
                : undefined
            }
          />
        );
      case "evaluation":
        return resolved.evaluation ? (
          <EvaluationChartCard
            evaluation={resolved.evaluation}
            models={BENCHMARK_MODELS}
            modelLimit={effectiveMode === "inline" ? 10 : 0}
            onSelectModel={() => undefined}
          />
        ) : null;
    }
  };

  return (
    <div
      className={`rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/90 ${
        effectiveMode === "panel"
          ? "flex h-full flex-col overflow-hidden"
          : "overflow-hidden shadow-sm"
      } ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 dark:border-zinc-800 px-4 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
            {renderViewIcon(payload.view)}
            <span>{resolved.viewLabel}</span>
          </div>
          <h3 className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {payload.title}
          </h3>
        </div>
        {effectiveMode === "inline" && onOpenInPanel ? (
          <button
            type="button"
            onClick={() => onOpenInPanel({ ...payload, placement: "panel" })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <PanelRightOpen className="h-3.5 w-3.5" />
            <span>Open in side panel</span>
          </button>
        ) : null}
      </div>
      <div
        className={
          effectiveMode === "panel"
            ? "flex-1 overflow-y-auto p-4"
            : "max-h-[540px] overflow-y-auto p-3"
        }
      >
        {renderBoardBody()}
      </div>
    </div>
  );
};
