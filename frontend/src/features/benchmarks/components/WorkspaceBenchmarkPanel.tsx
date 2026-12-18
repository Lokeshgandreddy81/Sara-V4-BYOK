import React, { useMemo, useState } from "react";
import type {
  BenchmarkBoardWorkspacePanelPayload,
  BenchmarkWorkspacePanelPayload,
} from "@charan-interiors/contracts";
import { BarChart3, Scale } from "lucide-react";
import { EmbeddableBenchmarkBoard } from "./EmbeddableBenchmarkBoard";

export type WorkspaceBenchmarkTab = "comparator" | "evaluation";

export interface WorkspaceBenchmarkPanelProps {
  payload: BenchmarkWorkspacePanelPayload;
  className?: string;
}

export function resolveWorkspaceBenchmarkBoardPayload(
  payload: BenchmarkWorkspacePanelPayload,
  activeTab?: WorkspaceBenchmarkTab
): BenchmarkBoardWorkspacePanelPayload {
  const hasModels = Boolean(payload.modelIds && payload.modelIds.length > 0);
  const hasEvaluation = Boolean(payload.evaluationId);

  const view: BenchmarkBoardWorkspacePanelPayload["view"] =
    activeTab === "evaluation" && hasEvaluation
      ? "evaluation"
      : activeTab === "comparator" && hasModels
        ? "comparator"
        : hasModels
          ? "comparator"
          : hasEvaluation
            ? "evaluation"
            : "leaderboard";

  return {
    kind: "benchmark_board",
    view,
    ...(payload.modelIds && payload.modelIds.length > 0 ? { modelIds: payload.modelIds } : {}),
    ...(payload.evaluationId ? { evaluationId: payload.evaluationId } : {}),
    title:
      payload.title ??
      (view === "comparator"
        ? "Model Comparison"
        : view === "evaluation"
          ? "Evaluation Leaderboard"
          : "AI Benchmarks"),
    placement: "panel",
  };
}

export const WorkspaceBenchmarkPanel: React.FC<WorkspaceBenchmarkPanelProps> = ({
  payload,
  className = "",
}) => {
  const hasModels = Boolean(payload.modelIds && payload.modelIds.length > 0);
  const hasEvaluation = Boolean(payload.evaluationId);
  const canToggleTabs = hasModels && hasEvaluation;

  const [activeTab, setActiveTab] = useState<WorkspaceBenchmarkTab>(
    hasModels ? "comparator" : "evaluation"
  );

  const boardPayload = useMemo(
    () => resolveWorkspaceBenchmarkBoardPayload(payload, canToggleTabs ? activeTab : undefined),
    [activeTab, canToggleTabs, payload]
  );

  return (
    <div className={`flex h-full min-h-0 flex-col ${className}`}>
      {canToggleTabs ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-4 py-2">
          <span className="text-xs text-[var(--text-muted,#737373)]">View</span>
          <div className="inline-flex items-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setActiveTab("comparator")}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium transition-colors ${
                activeTab === "comparator"
                  ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                  : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
              }`}
            >
              <Scale className="h-3 w-3" />
              <span>Compare</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("evaluation")}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium transition-colors ${
                activeTab === "evaluation"
                  ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                  : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
              }`}
            >
              <BarChart3 className="h-3 w-3" />
              <span>Leaderboard</span>
            </button>
          </div>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <EmbeddableBenchmarkBoard payload={boardPayload} mode="panel" />
      </div>
    </div>
  );
};
