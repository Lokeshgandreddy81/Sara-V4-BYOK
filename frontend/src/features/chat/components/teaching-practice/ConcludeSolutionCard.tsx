import React, { useState } from "react";
import { ArrowRight, Check, Copy } from "lucide-react";
import type { ConcludeCardPayload } from "@charan-interiors/contracts";
import { ExerciseText } from "../TextWithCodeBlocks";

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
 * Calm, editorial post-conclude `/practice` card.
 * Softens inline code styling, adds 1-click Copy on the committed solution,
 * and uses theme-safe semantic accents with a crisp `Next Problem →` pill.
 */
export const ConcludeSolutionCard: React.FC<ConcludeSolutionCardProps> = ({
  card,
  onNextProblem,
}) => {
  const [copied, setCopied] = useState(false);

  const isPositive = card.outcome === "solved";
  const isPartial = card.outcome === "solvedWithHints";

  const toneText = isPositive
    ? "text-[var(--sara-emerald-text,#047857)]"
    : isPartial
      ? "text-[var(--sara-amber-text,#b45309)]"
      : "text-[var(--text-weak,#52525b)]";

  const toneDot = isPositive
    ? "bg-[var(--sara-emerald-text,#059669)]"
    : isPartial
      ? "bg-[var(--sara-amber-text,#d97706)]"
      : "bg-[var(--text-muted,#737373)]";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(card.modelSolution);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  return (
    <section
      data-testid="practice-conclude-card"
      data-problem-id={card.id}
      data-outcome={card.outcome}
      className="mt-2.5 rounded-[16px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[color-mix(in_srgb,var(--surface-raised,#f7f8fa)_52%,var(--theme-bg-canvas,#fbfcfe))] p-5 sm:p-6"
    >
      {/* Quiet dot-separated meta row */}
      <header className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--text-muted,#666c75)]">
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="conclude-outcome-badge"
            className={`inline-flex items-center gap-1.5 font-medium ${toneText}`}
          >
            <span className={`size-1.5 rounded-full ${toneDot}`} aria-hidden="true" />
            {OUTCOME_LABELS[card.outcome]}
          </span>
          {card.rung && (
            <>
              <span aria-hidden="true" className="opacity-35">
                ·
              </span>
              <span data-testid="conclude-rung-badge" className="font-medium tabular-nums">
                {card.rung}
              </span>
            </>
          )}
          {card.missClass && (
            <>
              <span aria-hidden="true" className="opacity-35">
                ·
              </span>
              <span data-testid="conclude-miss-class-badge">Miss: {card.missClass}</span>
            </>
          )}
        </div>
        {card.retest && (
          <span
            data-testid="conclude-retest-badge"
            className="text-[11px] font-medium text-[var(--text-muted,#666c75)]"
          >
            Retest queued
          </span>
        )}
      </header>

      {/* Diagnostic verdict with toned inline code */}
      <div className="m-0 text-[14.5px] font-medium leading-[1.6] text-[var(--text-strong,#161616)] [&_code]:rounded-[5px] [&_code]:px-1.5 [&_code]:py-[1px] [&_code]:font-mono [&_code]:text-[12.5px] [&_code]:font-normal">
        <ExerciseText text={card.verdict} />
      </div>

      {/* Committed model solution — quote rail + 1-click copy */}
      <div
        data-testid="conclude-model-solution"
        className="mt-4 border-l-2 border-[color-mix(in_srgb,var(--text-strong,#161616)_20%,transparent)] py-0.5 pl-4"
      >
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[var(--text-muted,#666c75)]">
            Committed model solution
          </span>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-1.5 py-0.5 text-[11px] font-medium transition-colors hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_6%,transparent)] ${
              copied
                ? "text-[var(--sara-emerald-text,#047857)]"
                : "text-[var(--text-muted,#666c75)] hover:text-[var(--text-strong,#161616)]"
            }`}
          >
            {copied ? (
              <>
                <Check size={11} strokeWidth={2.3} aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy size={11} strokeWidth={1.85} aria-hidden="true" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
        <div className="whitespace-pre-wrap text-[12.5px] leading-[1.68] text-[var(--text-weak,#52525b)] [&_code]:rounded-[4px] [&_code]:px-1 [&_code]:py-[1px] [&_code]:font-mono [&_code]:text-[11.5px] [&_code]:font-normal [&_code]:text-[var(--text-strong,#161616)]">
          <ExerciseText text={card.modelSolution} />
        </div>
      </div>

      {/* Explicit post-conclude pause CTA */}
      {card.paused && (
        <div className="mt-5 flex items-center justify-end">
          <button
            type="button"
            data-testid="practice-next-problem-cta"
            onClick={onNextProblem}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 bg-[var(--text-strong,#161616)] px-4 py-1.5 text-[12px] font-medium text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-88"
          >
            <span>Next Problem</span>
            <ArrowRight size={12.5} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  );
};
