import React, { useMemo } from "react";
import { CheckCircle2, Compass, GitCompare, Sparkles, X } from "lucide-react";
import type {
  RoadmapDiffNodeSummary,
  RoadmapDiffWorkspacePanelPayload,
} from "@charan-interiors/contracts";

export interface RoadmapDiffPanelProps {
  payload: RoadmapDiffWorkspacePanelPayload;
  /** Optional progress map override (nodeId -> status like "done" | "in-progress"). */
  progressMap?: Record<string, string> | undefined;
  onSelectNode?: ((roadmapId: string, nodeId: string, nodeTitle: string) => void) | undefined;
  onClose?: (() => void) | undefined;
}

const ROADMAP_PROGRESS_STORAGE_PREFIX = "roadmap_progress_";

function readStoredRoadmapProgress(roadmapId: string): Record<string, string> {
  if (typeof window === "undefined" || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(`${ROADMAP_PROGRESS_STORAGE_PREFIX}${roadmapId}`);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string") out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

function isCompletedStatus(status: string | undefined): boolean {
  if (!status) return false;
  const normalized = status.toLowerCase();
  return normalized === "done" || normalized === "completed";
}

/**
 * Side-by-side roadmap comparison panel with live progress overlay
 * highlighting completed nodes and 1-2 recommended next nodes.
 */
export const RoadmapDiffPanel: React.FC<RoadmapDiffPanelProps> = ({
  payload,
  progressMap,
  onSelectNode,
  onClose,
}) => {
  const effectiveProgress = useMemo<Record<string, string>>(() => {
    if (progressMap) return progressMap;
    const leftProgress = readStoredRoadmapProgress(payload.leftRoadmapId);
    const rightProgress = readStoredRoadmapProgress(payload.rightRoadmapId);
    return { ...leftProgress, ...rightProgress };
  }, [payload.leftRoadmapId, payload.rightRoadmapId, progressMap]);

  const sharedNodes = useMemo(() => payload.sharedNodes ?? [], [payload.sharedNodes]);
  const leftOnlyNodes = useMemo(() => payload.leftOnlyNodes ?? [], [payload.leftOnlyNodes]);
  const rightOnlyNodes = useMemo(() => payload.rightOnlyNodes ?? [], [payload.rightOnlyNodes]);

  const completedCount = useMemo(() => {
    const all = [...sharedNodes, ...leftOnlyNodes, ...rightOnlyNodes];
    return all.filter((node) => isCompletedStatus(effectiveProgress[node.id])).length;
  }, [effectiveProgress, leftOnlyNodes, rightOnlyNodes, sharedNodes]);

  const recommendedNext = useMemo<RoadmapDiffNodeSummary[]>(() => {
    const fromPayload = (payload.recommendedNextNodes ?? []).filter(
      (node) => !isCompletedStatus(effectiveProgress[node.id])
    );
    if (fromPayload.length > 0) return fromPayload.slice(0, 2);
    return [...sharedNodes, ...leftOnlyNodes, ...rightOnlyNodes]
      .filter((node) => !isCompletedStatus(effectiveProgress[node.id]))
      .slice(0, 2);
  }, [effectiveProgress, leftOnlyNodes, payload.recommendedNextNodes, rightOnlyNodes, sharedNodes]);

  const leftLabel = payload.leftTitle ?? payload.leftRoadmapId;
  const rightLabel = payload.rightTitle ?? payload.rightRoadmapId;
  const heading = payload.title ?? `${leftLabel} vs ${rightLabel}`;

  const renderNodeList = (
    roadmapId: string,
    nodes: readonly RoadmapDiffNodeSummary[],
    testId: string
  ) => (
    <ul data-testid={testId} className="m-0 flex list-none flex-wrap gap-1.5 p-0">
      {nodes.map((node) => {
        const done = isCompletedStatus(effectiveProgress[node.id]);
        const chipClass = done
          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
          : "border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]";
        const content = (
          <>
            {done && <CheckCircle2 size={12} className="shrink-0" aria-hidden="true" />}
            <span>{node.title}</span>
          </>
        );
        return (
          <li key={node.id}>
            {onSelectNode ? (
              <button
                type="button"
                data-completed={done ? "true" : "false"}
                onClick={() => onSelectNode(roadmapId, node.id, node.title)}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors hover:opacity-85 ${chipClass}`}
              >
                {content}
              </button>
            ) : (
              <span
                data-completed={done ? "true" : "false"}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-medium ${chipClass}`}
              >
                {content}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );

  return (
    <section
      data-testid="roadmap-diff-panel"
      className="flex h-full min-h-0 flex-col bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.1))] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)]">
            <GitCompare size={13} strokeWidth={1.85} aria-hidden="true" />
            <span>Roadmap Diff</span>
          </span>
          <h2 className="m-0 truncate font-serif text-[16px] font-medium text-[var(--text-strong,#161616)]">
            {heading}
          </h2>
        </div>

        {onClose && (
          <button
            type="button"
            aria-label="Close roadmap comparison"
            data-testid="roadmap-diff-close"
            onClick={onClose}
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#161616)]"
          >
            <X size={15} aria-hidden="true" />
          </button>
        )}
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <div className="flex flex-wrap items-center gap-2 text-[11.5px] tabular-nums">
          <span className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-0.5 font-medium">
            {sharedNodes.length} shared core
          </span>
          <span className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-0.5 font-medium">
            {leftOnlyNodes.length} {leftLabel} only
          </span>
          <span className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-0.5 font-medium">
            {rightOnlyNodes.length} {rightLabel} only
          </span>
          <span
            data-testid="roadmap-diff-completed-badge"
            className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-medium text-emerald-800 dark:text-emerald-300"
          >
            {completedCount} completed
          </span>
        </div>

        {recommendedNext.length > 0 && (
          <div
            data-testid="roadmap-diff-recommended-next"
            className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] p-3.5"
          >
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted,#737373)]">
              <Sparkles size={13} aria-hidden="true" />
              <span>Recommended Next</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {recommendedNext.map((node) => (
                <button
                  key={node.id}
                  type="button"
                  disabled={!onSelectNode}
                  onClick={() => onSelectNode?.(payload.leftRoadmapId, node.id, node.title)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.16))] bg-[var(--surface-base,#ffffff)] px-3 py-1 text-[12px] font-medium text-[var(--text-strong,#161616)] disabled:cursor-default"
                >
                  <Compass size={12} aria-hidden="true" />
                  <span>{node.title}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-3">
          <div className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] p-3.5">
            <h3 className="m-0 mb-2 font-serif text-[14.5px] font-medium">
              Shared Core ({sharedNodes.length})
            </h3>
            {sharedNodes.length > 0 ? (
              renderNodeList(payload.leftRoadmapId, sharedNodes, "roadmap-diff-shared-nodes")
            ) : (
              <p className="m-0 text-[12px] text-[var(--text-muted,#737373)]">
                No overlapping topics detected between these two roadmaps.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] p-3.5">
            <h3 className="m-0 mb-2 font-serif text-[14.5px] font-medium">
              Unique to {leftLabel} ({leftOnlyNodes.length})
            </h3>
            {renderNodeList(payload.leftRoadmapId, leftOnlyNodes, "roadmap-diff-left-nodes")}
          </div>

          <div className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] p-3.5">
            <h3 className="m-0 mb-2 font-serif text-[14.5px] font-medium">
              Unique to {rightLabel} ({rightOnlyNodes.length})
            </h3>
            {renderNodeList(payload.rightRoadmapId, rightOnlyNodes, "roadmap-diff-right-nodes")}
          </div>
        </div>
      </div>
    </section>
  );
};
