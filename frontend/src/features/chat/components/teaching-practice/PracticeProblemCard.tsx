import React, { useState } from "react";
import { Target } from "lucide-react";
import type { ProblemCardPayload, PracticeDemandMode } from "@charan-interiors/contracts";

export interface PracticeProblemCardProps {
  card: ProblemCardPayload;
  onSubmitAttempt?: ((submission: { text: string; dontKnow: boolean }) => void) | undefined;
  initialSubmitted?: boolean | undefined;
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
export const PracticeProblemCard: React.FC<PracticeProblemCardProps> = ({
  card,
  onSubmitAttempt,
  initialSubmitted = false,
}) => {
  const [attemptText, setAttemptText] = useState("");
  const [submitted, setSubmitted] = useState(initialSubmitted);

  const canSubmit = attemptText.trim().length > 0 && !submitted;

  const handleSubmit = () => {
    const trimmed = attemptText.trim();
    if (!onSubmitAttempt || !trimmed || submitted) return;
    setSubmitted(true);
    onSubmitAttempt({ text: trimmed, dontKnow: false });
  };

  const handleDontKnow = () => {
    if (!onSubmitAttempt || submitted) return;
    setSubmitted(true);
    onSubmitAttempt({ text: "", dontKnow: true });
  };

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

      {onSubmitAttempt && !submitted && (
        <div className="space-y-2.5 pt-1">
          <textarea
            data-testid="practice-attempt-input"
            value={attemptText}
            onChange={(event) => setAttemptText(event.target.value)}
            placeholder="Write your attempt or reasoning…"
            rows={3}
            className="w-full resize-y rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#fafafa)] px-3 py-2 text-[13px] leading-relaxed text-[var(--text-strong,#161616)] placeholder:text-[var(--text-muted,#808080)] focus:border-[var(--text-strong,#161616)] focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="practice-submit-attempt-button"
              disabled={!canSubmit}
              onClick={handleSubmit}
              className="inline-flex items-center rounded-lg bg-[var(--text-strong,#161616)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer border-0"
            >
              Submit attempt
            </button>
            <button
              type="button"
              data-testid="practice-dont-know-button"
              onClick={handleDontKnow}
              className="inline-flex items-center rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-transparent px-3 py-1.5 text-[12px] font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
            >
              I&apos;m stuck
            </button>
          </div>
        </div>
      )}

      {onSubmitAttempt && submitted && (
        <p
          data-testid="practice-attempt-submitted"
          className="text-[12px] font-medium text-[var(--text-muted,#737373)] pt-0.5"
        >
          Attempt submitted.
        </p>
      )}
    </section>
  );
};
