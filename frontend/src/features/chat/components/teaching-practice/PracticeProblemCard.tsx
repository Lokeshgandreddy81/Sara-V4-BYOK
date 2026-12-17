import React from "react";
import { Target } from "lucide-react";
import type { ProblemCardPayload, PracticeDemandMode } from "@charan-interiors/contracts";

export interface PracticeProblemCardProps {
  card: ProblemCardPayload;
}

const DEMAND_MODE_LABELS: Record<PracticeDemandMode, string> = {
  recall: "Recall",
  discrimination: "Discrimination",
  composition: "Composition",
};

/**
 * Learner-facing `/practice` problem card.
 *
 * Displays the standalone problem statement, demand mode badge, and optional
 * target tags. Strictly omits `modelSolution` — the committed solution is only
 * revealed by `ConcludeSolutionCard` after `conclude` runs.
 */
export const PracticeProblemCard: React.FC<PracticeProblemCardProps> = ({ card }) => {
  return (
    <section
      data-testid="practice-problem-card"
      data-problem-id={card.id}
      data-mode={card.mode}
      className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#ffffff)] p-4 space-y-3"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-strong,#161616)]">
          <Target size={13.5} strokeWidth={1.85} className="shrink-0" aria-hidden="true" />
          <span>Practice Problem</span>
        </div>
        <span
          data-testid="practice-demand-mode-badge"
          className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#f5f5f5)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)]"
        >
          {DEMAND_MODE_LABELS[card.mode]}
        </span>
      </header>

      <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-[var(--text-strong,#161616)]">
        {card.statement}
      </div>

      {card.target && card.target.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1" aria-label="Target skills">
          {card.target.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#fafafa)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted,#737373)]"
            >
              {tag}
            </span>
          ))}
        </div>
      )}
    </section>
  );
};
