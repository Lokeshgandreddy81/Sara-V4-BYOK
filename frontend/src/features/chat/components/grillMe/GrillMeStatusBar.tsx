import React from "react";
import { ArrowRight, X } from "lucide-react";

export interface GrillMeStatusBarProps {
  topic: string;
  decidedCount: number;
  currentQuestion?: number | undefined;
  estimatedTotal?: number | undefined;
  isComplete?: boolean | undefined;
  disabled?: boolean | undefined;
  onDraftPlan?: (() => void) | undefined;
  onEnd?: (() => void) | undefined;
}

/**
 * Whisper-light integrated header strip across the top of the composer shell
 * during an active `/grill-me` interview.
 */
export const GrillMeStatusBar: React.FC<GrillMeStatusBarProps> = ({
  topic,
  decidedCount,
  currentQuestion,
  estimatedTotal,
  isComplete = false,
  disabled = false,
  onDraftPlan,
  onEnd,
}) => {
  const progressText = isComplete
    ? `${decidedCount} decided · ready`
    : currentQuestion
      ? `${decidedCount} decided · Q${currentQuestion}${estimatedTotal ? `/~${estimatedTotal}` : ""}`
      : `${decidedCount} decided`;

  return (
    <div
      data-testid="grill-me-status-bar"
      className="flex flex-wrap items-center gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.065))] bg-[color-mix(in_srgb,var(--text-strong,#161616)_1.6%,transparent)] px-4 py-[7px]"
    >
      <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-[var(--text-weak,#52525b)]">
        <span
          className="size-1.5 rounded-full bg-[var(--sara-emerald-text,#059669)]"
          aria-hidden="true"
        />
        <span>{isComplete ? "Ready" : "Grill me"}</span>
      </span>

      <span aria-hidden="true" className="text-[11px] text-[var(--text-muted,#737373)] opacity-40">
        ·
      </span>

      <span
        title={topic}
        className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-[var(--text-strong,#161616)]"
      >
        {topic}
      </span>

      <span
        data-testid="grill-me-status-counters"
        className="shrink-0 text-[11px] tabular-nums text-[var(--text-muted,#737373)]"
      >
        {progressText}
      </span>

      <div className="flex shrink-0 items-center gap-1">
        {!isComplete && onDraftPlan && (
          <button
            type="button"
            disabled={disabled}
            data-testid="grill-me-draft-plan-button"
            onClick={onDraftPlan}
            title="Switch to /plan with current alignment"
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-[11px] font-medium text-[var(--text-weak,#52525b)] transition-colors hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_6%,transparent)] hover:text-[var(--text-strong,#161616)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <span>Draft /plan</span>
            <ArrowRight size={10.5} strokeWidth={2} aria-hidden="true" />
          </button>
        )}
        {onEnd && (
          <button
            type="button"
            disabled={disabled}
            data-testid="grill-me-end-button"
            onClick={onEnd}
            title="End grill-me interview"
            aria-label="End grill-me interview"
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted,#737373)] transition-colors hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_6%,transparent)] hover:text-[var(--text-strong,#161616)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <X size={12} strokeWidth={2} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
};
