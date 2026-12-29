import React, { useMemo } from "react";
import type { BenchmarkBoardWorkspacePanelPayload } from "@charan-interiors/contracts";
import { BarChart3, Cpu, PanelRightOpen, Scale, Trophy } from "lucide-react";
import { CreatorLogo } from "./ui/CreatorLogo";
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
  hideInnerTitle?: boolean;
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
  hideInnerTitle,
  className = "",
}) => {
  const effectiveMode = mode ?? payload.placement;
  const resolved = useMemo(() => resolveEmbeddableBenchmarkBoardData(payload), [payload]);
  const showInlinePreview = shouldRenderBenchmarkInlinePreview(payload, effectiveMode);
  const shouldHideInnerTitle = hideInnerTitle ?? effectiveMode === "inline";
  const showCardTitle = Boolean(
    payload.title?.trim() &&
      payload.title.trim().toLowerCase() !== resolved.viewLabel.trim().toLowerCase()
  );

  if (!resolved.found) {
    return (
      <div
        className={`rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#f7f8fa)] p-4 text-sm text-[var(--text-weak,#52525b)] ${className}`}
      >
        <p className="font-serif text-base font-medium text-[var(--text-strong,#161616)]">
          {payload.title}
        </p>
        <p className="mt-1 text-xs text-[var(--text-muted,#666c75)]">
          No matching curated benchmark data found for view{" "}
          <code className="font-mono">{payload.view}</code>
          {payload.evaluationId ? ` (evaluation "${payload.evaluationId}")` : ""}.
        </p>
      </div>
    );
  }

  if (showInlinePreview) {
    const previewModels = resolved.matchedModels.slice(0, 4);
    return (
      <div
        className={`rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#f7f8fa)] p-4 ${className}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-emerald-500">
              {renderViewIcon(payload.view)}
              <span>{resolved.viewLabel}</span>
            </div>
            {showCardTitle ? (
              <h4 className="mt-1 line-clamp-2 font-serif text-[15px] font-medium leading-snug text-[var(--text-strong,#161616)]">
                {payload.title}
              </h4>
            ) : null}
            <p className="mt-0.5 text-xs tabular-nums text-[var(--text-muted,#666c75)]">
              {payload.view === "comparator" && resolved.matchedModels.length > 0
                ? `Comparing ${resolved.matchedModels.length} curated models`
                : `${resolved.totalCatalogModels} curated models • ${resolved.totalEvaluations} evaluations`}
            </p>
          </div>
          {onOpenInPanel ? (
            <button
              type="button"
              onClick={() => onOpenInPanel({ ...payload, placement: "panel" })}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-inset,#eef0f4)] px-3 py-1.5 text-xs font-medium text-[var(--text-strong,#161616)] transition-colors hover:border-[var(--accent-brand,#3794ff)] hover:text-[var(--accent-brand,#3794ff)]"
            >
              <PanelRightOpen className="h-3.5 w-3.5" />
              <span>Open board</span>
            </button>
          ) : null}
        </div>
        {previewModels.length > 0 ? (
          <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-2">
            {previewModels.map((model) => (
              <div
                key={model.id}
                className="flex min-w-0 items-center gap-2.5 rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] px-3 py-2"
              >
                <CreatorLogo creator={model.creator} size={18} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-[var(--text-strong,#161616)]">
                    {model.name}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-[10.5px] tabular-nums text-[var(--text-muted,#666c75)]">
                    <span>Idx {model.quality.intelligenceIndex?.toFixed(0) ?? "—"}</span>
                    <span>·</span>
                    <span>
                      {model.pricingAvailable === false
                        ? "N/A"
                        : `$${model.pricing.blendedPricePer1M.toFixed(2)}/1M`}
                    </span>
                    <span>·</span>
                    <span>
                      {model.performance.outputSpeedTokensPerSec
                        ? `${Math.round(model.performance.outputSpeedTokensPerSec.median)} t/s`
                        : "—"}
                    </span>
                  </div>
                </div>
              </div>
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
            hideTitle={shouldHideInnerTitle}
          />
        );
      case "coding_agents":
        return <CodingAgentsView />;
      case "comparator":
        return (
          <ModelComparator
            models={BENCHMARK_MODELS}
            hideTitle={shouldHideInnerTitle}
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

  if (effectiveMode === "panel") {
    return (
      <div
        className={`flex h-full flex-col overflow-y-auto bg-[var(--surface-base,#ffffff)] ${className}`}
      >
        {renderBoardBody()}
      </div>
    );
  }

  return (
    <div
      className={`overflow-hidden rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] shadow-sm ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#f7f8fa)] px-4 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-500">
            {renderViewIcon(payload.view)}
            <span>{resolved.viewLabel}</span>
          </div>
          {showCardTitle ? (
            <h3 className="truncate font-serif text-[15px] font-medium text-[var(--text-strong,#161616)]">
              {payload.title}
            </h3>
          ) : null}
        </div>
        {onOpenInPanel ? (
          <button
            type="button"
            onClick={() => onOpenInPanel({ ...payload, placement: "panel" })}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#eef0f4)] px-3 py-1 text-xs font-medium text-[var(--text-strong,#161616)] transition-opacity hover:opacity-85"
          >
            <PanelRightOpen className="h-3.5 w-3.5" />
            <span>Open in side panel</span>
          </button>
        ) : null}
      </div>
      <div className="max-h-[540px] overflow-y-auto p-3">{renderBoardBody()}</div>
    </div>
  );
};
