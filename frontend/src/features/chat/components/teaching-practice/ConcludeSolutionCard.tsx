import React from "react";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import type { ConcludeCardPayload } from "@charan-interiors/contracts";

export interface ConcludeSolutionCardProps {
  card: ConcludeCardPayload;
  onNextProblem?: (() => void) | undefined;
}

const OUTCOME_LABELS: Record<ConcludeCardPayload["outcome"], string> = {
  solved: "Solved",
  solvedWithHints: "Solved with hints",
  movedOn: "Moved on",
  surrendered: "Surrendered",
  dismissed: "Dismissed",
};

/**
 * Post-conclude `/practice` card.
 *
 * Displays the diagnostic verdict, outcome/rung/missClass/retest badges,
 * reveals the committed `modelSolution` verbatim, and presents an explicit
 * "Next Problem" CTA enforcing the post-conclude pause.
 */
export const ConcludeSolutionCard: React.FC<ConcludeSolutionCardProps> = ({
  card,
  onNextProblem,
}) => {
  return (
    <section
      data-testid="practice-conclude-card"
      data-problem-id={card.id}
      data-outcome={card.outcome}
      className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#ffffff)] p-4 space-y-3"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-strong,#161616)]">
          <CheckCircle2 size={14} strokeWidth={1.85} className="shrink-0" aria-hidden="true" />
          <span>Problem Concluded</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            data-testid="conclude-outcome-badge"
            className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#f5f5f5)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)]"
          >
            {OUTCOME_LABELS[card.outcome]}
          </span>
          {card.rung && (
            <span
              data-testid="conclude-rung-badge"
              className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[var(--text-strong,#161616)] tabular-nums"
            >
              {card.rung}
            </span>
          )}
          {card.missClass && (
            <span
              data-testid="conclude-miss-class-badge"
              className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted,#5c5c5c)]"
            >
              Miss: {card.missClass}
            </span>
          )}
          {card.retest && (
            <span
              data-testid="conclude-retest-badge"
              className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#f5f5f5)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-strong,#161616)]"
            >
              Retest queued
            </span>
          )}
        </div>
      </header>

      <p className="text-[13px] leading-relaxed text-[var(--text-strong,#161616)]">
        {card.verdict}
      </p>

      <div
        data-testid="conclude-model-solution"
        className="rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-inset,#f5f5f5)] p-3 space-y-1.5"
      >
        <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted,#737373)]">
          Committed Model Solution
        </div>
        <div className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-[var(--text-strong,#161616)]">
          {card.modelSolution}
        </div>
      </div>

      {card.paused && (
        <div className="flex items-center justify-end pt-1">
          <button
            type="button"
            data-testid="practice-next-problem-cta"
            onClick={onNextProblem}
            className="inline-flex items-center gap-1.5 rounded-full border-0 bg-neutral-900 px-3.5 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-neutral-800 cursor-pointer"
          >
            <span>Next Problem</span>
            <ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  );
};
