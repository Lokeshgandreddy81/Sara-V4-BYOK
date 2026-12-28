import React, { useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import type { ProblemCardPayload, PracticeDemandMode } from "@charan-interiors/contracts";
import { ExerciseText } from "../TextWithCodeBlocks";

export interface PracticeProblemCardProps {
  card: ProblemCardPayload;
  onSubmitAttempt?: ((submission: { text: string; dontKnow: boolean }) => void) | undefined;
  initialSubmitted?: boolean | undefined;
  isSubmitting?: boolean | undefined;
}

const DEMAND_MODE_LABELS: Record<PracticeDemandMode, string> = {
  recall: "Recall",
  discrimination: "Discrimination",
  composition: "Composition",
};

/**
 * Calm, editorial `/practice` problem card.
 * Uses a soft borderless writing surface (no resize-handle box), toned inline code,
 * and keeps `modelSolution` strictly isolated until `ConcludeSolutionCard` renders.
 */
export const PracticeProblemCard: React.FC<PracticeProblemCardProps> = ({
  card,
  onSubmitAttempt,
  initialSubmitted = false,
  isSubmitting = false,
}) => {
  const [attemptText, setAttemptText] = useState("");
  const [submittedCount, setSubmittedCount] = useState(0);

  const isLocked = initialSubmitted;
  const canSubmit = attemptText.trim().length > 0 && !isLocked && !isSubmitting;

  const handleSubmit = () => {
    const trimmed = attemptText.trim();
    if (!onSubmitAttempt || !trimmed || isLocked || isSubmitting) return;
    setAttemptText("");
    setSubmittedCount((count) => count + 1);
    onSubmitAttempt({ text: trimmed, dontKnow: false });
  };

  const handleDontKnow = () => {
    if (!onSubmitAttempt || isLocked || isSubmitting) return;
    setAttemptText("");
    setSubmittedCount((count) => count + 1);
    onSubmitAttempt({ text: "", dontKnow: true });
  };

  return (
    <section
      data-testid="practice-problem-card"
      data-problem-id={card.id}
      data-mode={card.mode}
      className="mt-2.5 rounded-[16px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[color-mix(in_srgb,var(--surface-raised,#f7f8fa)_52%,var(--theme-bg-canvas,#fbfcfe))] p-5 sm:p-6"
    >
      {/* Quiet top meta row */}
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--text-muted,#666c75)]">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-weak,#52525b)]">
            <span
              className="size-1.5 rounded-full bg-[var(--text-strong,#161616)] opacity-55"
              aria-hidden="true"
            />
            Practice
          </span>
          {card.target && card.target.length > 0 && (
            <>
              <span aria-hidden="true" className="opacity-35">
                ·
              </span>
              <span aria-label="Target skills" className="truncate">
                {card.target.join(" · ")}
              </span>
            </>
          )}
        </div>
        <span
          data-testid="practice-demand-mode-badge"
          className="shrink-0 font-medium text-[var(--text-muted,#666c75)]"
        >
          {DEMAND_MODE_LABELS[card.mode]}
        </span>
      </header>

      {/* Problem prompt with softer inline code weight */}
      <div className="whitespace-pre-wrap text-[14.5px] leading-[1.6] text-[var(--text-strong,#161616)] [&_code]:rounded-[5px] [&_code]:px-1.5 [&_code]:py-[1px] [&_code]:font-mono [&_code]:text-[13px] [&_code]:font-normal">
        <ExerciseText text={card.statement} />
      </div>

      {/* Soft borderless writing surface */}
      {onSubmitAttempt && !isLocked && (
        <div className="mt-4 space-y-3">
          <textarea
            data-testid="practice-attempt-input"
            value={attemptText}
            disabled={isSubmitting}
            onChange={(event) => setAttemptText(event.target.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && canSubmit) {
                event.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={
              submittedCount > 0
                ? "Write your next attempt or reasoning…"
                : "Write your attempt or reasoning…"
            }
            rows={3}
            className="min-h-[84px] w-full resize-none rounded-[11px] border border-transparent bg-[color-mix(in_srgb,var(--text-strong,#161616)_3.8%,transparent)] px-3.5 py-3 text-[13.5px] leading-[1.58] text-[var(--text-strong,#161616)] outline-none transition-all placeholder:text-[var(--text-muted,#808080)] focus:border-[color-mix(in_srgb,var(--text-strong,#161616)_16%,transparent)] focus:bg-[var(--surface-base,#ffffff)] disabled:cursor-not-allowed disabled:opacity-60"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3 text-[12px]">
              <button
                type="button"
                data-testid="practice-dont-know-button"
                disabled={isSubmitting}
                onClick={handleDontKnow}
                className="cursor-pointer border-0 bg-transparent p-0 text-[var(--text-muted,#666c75)] transition-colors hover:text-[var(--text-strong,#161616)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                I&apos;m stuck
              </button>
              {submittedCount > 0 && !isSubmitting && (
                <span
                  data-testid="practice-attempt-followup-hint"
                  className="text-[11.5px] text-[var(--text-muted,#737373)]"
                >
                  Ready for your next attempt
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              {canSubmit && (
                <span className="hidden font-mono text-[10.5px] text-[var(--text-muted,#666c75)] opacity-65 sm:inline">
                  ⌘↵
                </span>
              )}
              <button
                type="button"
                data-testid="practice-submit-attempt-button"
                disabled={!canSubmit}
                onClick={handleSubmit}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 bg-[var(--text-strong,#161616)] px-4 py-1.5 text-[12px] font-medium text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-88 disabled:cursor-not-allowed disabled:opacity-38"
              >
                <span>{isSubmitting ? "Sending…" : "Submit attempt"}</span>
                {!isSubmitting && <ArrowRight size={12.5} strokeWidth={2.2} aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>
      )}

      {onSubmitAttempt && isLocked && (
        <p
          data-testid="practice-attempt-submitted"
          className="m-0 mt-3.5 inline-flex items-center gap-1.5 text-[12px] text-[var(--text-muted,#737373)]"
        >
          <Check size={12} strokeWidth={2.2} className="opacity-70" aria-hidden="true" />
          <span>Attempt submitted.</span>
        </p>
      )}
    </section>
  );
};
