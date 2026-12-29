import React from "react";
import { ArrowLeft } from "lucide-react";
import type { RoadmapProgressSummary } from "../services/roadmapProgressStore";
import type { RoadmapOutlineEntry } from "../services/roadmapStageOutline";
import { RoadmapStageJumpControl } from "./RoadmapStageJumpControl";

export interface RoadmapStickyHeaderProps {
  title?: string;
  backLabel?: string;
  onBack: () => void;
  categoryLabel: string;
  categoryIcon?: React.ReactNode;
  summary: RoadmapProgressSummary;
  outline?: readonly RoadmapOutlineEntry[];
}

export function formatRoadmapPercent(completed: number, percent: number): string {
  if (completed > 0 && percent === 0) return "<1%";
  return `${percent}%`;
}

export const RoadmapStickyHeader: React.FC<RoadmapStickyHeaderProps> = ({
  title,
  backLabel = "Back to roadmaps",
  onBack,
  categoryLabel,
  categoryIcon,
  summary,
  outline,
}) => {
  const effectiveTotal = Math.max(0, summary.total - summary.skipped);
  const progressRatio = effectiveTotal > 0 ? Math.min(1, summary.completed / effectiveTotal) : 0;
  const circumference = 2 * Math.PI * 5;
  const dashOffset = circumference * (1 - progressRatio);
  const percentText = formatRoadmapPercent(summary.completed, summary.percent);

  return (
    <div className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-neutral-100 bg-white/95 pl-15 pr-6 backdrop-blur-xs md:h-12 md:pl-9">
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          data-roadmap-inline-back="true"
          aria-label={backLabel}
          title={backLabel}
          onClick={onBack}
          className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
        >
          <ArrowLeft size={16} strokeWidth={2} />
        </button>
        {title && (
          <span className="hidden truncate text-[13px] font-medium tracking-[-0.01em] text-neutral-900 sm:inline">
            {title}
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {outline && outline.length >= 2 && <RoadmapStageJumpControl outline={outline} />}
        {summary.total > 0 && (
          <div
            data-testid="roadmap-progress-pill"
            className="inline-flex h-8 items-center gap-2 rounded-[8px] bg-[var(--surface-inset,#f2f2f2)] px-2.5 text-[12px] font-[530] leading-4 tracking-[-0.04px] text-[var(--text-strong,#161616)] tabular-nums"
            title={`${summary.completed} done, ${summary.inProgress} in progress, ${summary.todo} remaining`}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 14 14"
              aria-hidden="true"
              className="shrink-0 -rotate-90"
            >
              <circle cx="7" cy="7" r="5" fill="none" stroke="var(--border-weak, #d4d4d4)" strokeWidth="1.75" />
              <circle
                cx="7"
                cy="7"
                r="5"
                fill="none"
                stroke="var(--text-strong, #161616)"
                strokeWidth="1.75"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                strokeLinecap="round"
              />
            </svg>
            <span>
              {summary.completed}/{effectiveTotal}
            </span>
            <span className="font-[440] text-[var(--text-weak,#5c5c5c)]">{percentText}</span>
          </div>
        )}
        <span className="hidden items-center gap-1.5 font-mono text-[10.5px] font-medium uppercase tracking-wider text-neutral-400 md:inline-flex">
          {categoryIcon}
          <span>{categoryLabel}</span>
        </span>
      </div>
    </div>
  );
};
