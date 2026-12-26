import React, { useState } from "react";
import { Check, ChevronDown, HelpCircle } from "lucide-react";
import {
  questionNeedsReveal,
  type LearnerQuestionCard,
  type LearnerQuizCard,
} from "@charan-interiors/contracts";
import { ExerciseText } from "../TextWithCodeBlocks";

export const CONFIDENCE_STOPS = [0, 30, 50, 70, 90, 100] as const;
export type ConfidenceStop = (typeof CONFIDENCE_STOPS)[number];

export interface QuizPredictCheckSubmission {
  cardId: string;
  kind: LearnerQuestionCard["kind"];
  selectedValues?: string[] | undefined;
  freeText?: string | undefined;
  confidence: ConfidenceStop | null;
  dontKnow: boolean;
}

/** The committed answer, released by the server only after the learner has answered. */
export interface QuizPredictCheckReveal {
  correctAnswer: string | string[];
  explanation?: string | undefined;
}

export interface QuizPredictCheckCardProps {
  /** Learner-safe card: the server never sends the answer before the learner commits. */
  card: LearnerQuestionCard;
  reveal?: QuizPredictCheckReveal | undefined;
  /** Override for Reveal Law; defaults to `questionNeedsReveal(...)` from contracts. */
  needsReveal?: boolean | undefined;
  /** Initial submitted state (useful for replay/history or tests). */
  initialSubmitted?: boolean | undefined;
  onSubmit?: ((submission: QuizPredictCheckSubmission) => void) | undefined;
}

function isQuizCard(card: LearnerQuestionCard): card is LearnerQuizCard {
  return card.kind === "quiz" || card.kind === "probe";
}

function formatCorrectAnswer(answer: string | string[]): string {
  return Array.isArray(answer) ? answer.join(", ") : answer;
}

/**
 * Interactive learner card for `/teaching` questions (`probe`, `recall`, `quiz`, `explain`).
 *
 * Enforces the learnharness Reveal Law:
 * - `predict`, `probe`, and `recall` arrive open immediately.
 * - Teacher-phase `check` questions collapse behind a "Check your understanding" button.
 * - Multiple-choice options render `label` only (never `description`).
 * - Confidence stops `[0, 30, 50, 70, 90, 100]` and "I don't know" are always available.
 * - Committed `correctAnswer` / `explanation` stay hidden until submission.
 */
export const QuizPredictCheckCard: React.FC<QuizPredictCheckCardProps> = ({
  card,
  reveal,
  needsReveal: needsRevealProp,
  initialSubmitted = false,
  onSubmit,
}) => {
  const phase = card.kind === "quiz" || card.kind === "explain" ? "teacher" : "prober";
  const resolvedNeedsReveal =
    needsRevealProp ??
    questionNeedsReveal(card.kind, "role" in card && card.role ? { role: card.role } : {}, phase);

  const [isRevealed, setIsRevealed] = useState(!resolvedNeedsReveal);
  const [selectedValues, setSelectedValues] = useState<string[]>([]);
  const [freeText, setFreeText] = useState("");
  const [confidence, setConfidence] = useState<ConfidenceStop | null>(null);
  const [submitted, setSubmitted] = useState(initialSubmitted);
  const [submittedDontKnow, setSubmittedDontKnow] = useState(false);

  const roleBadge =
    "role" in card && card.role
      ? card.role === "predict"
        ? "Predict"
        : "Check"
      : card.kind === "probe"
        ? "Diagnostic Probe"
        : "Diagnostic Recall";

  if (!isRevealed) {
    return (
      <div
        data-testid="teaching-question-card-collapsed"
        data-kind={card.kind}
        className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] p-3"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-strong,#161616)]">
            <span className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted,#737373)]">
              {roleBadge}
            </span>
            {"nodeId" in card && card.nodeId && (
              <span className="font-mono text-[11px] text-[var(--text-muted,#737373)]">
                {card.nodeId}
              </span>
            )}
          </div>
          <button
            type="button"
            data-testid="teaching-check-reveal-button"
            onClick={() => setIsRevealed(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] cursor-pointer"
          >
            <span>Check your understanding</span>
            <ChevronDown size={13} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  const mcCard = isQuizCard(card) ? card : null;
  const isMulti = Boolean(mcCard?.multiSelect);

  const toggleOption = (optionValue: string) => {
    if (submitted) return;
    if (isMulti) {
      setSelectedValues((prev) =>
        prev.includes(optionValue) ? prev.filter((v) => v !== optionValue) : [...prev, optionValue]
      );
    } else {
      setSelectedValues([optionValue]);
    }
  };

  const canSubmit = mcCard ? selectedValues.length > 0 : freeText.trim().length > 0;

  const handleCommit = (dontKnow: boolean) => {
    if (submitted) return;
    setSubmitted(true);
    setSubmittedDontKnow(dontKnow);
    onSubmit?.({
      cardId: card.id,
      kind: card.kind,
      ...(mcCard
        ? { selectedValues: dontKnow ? [] : selectedValues }
        : { freeText: dontKnow ? "" : freeText.trim() }),
      confidence: dontKnow ? 0 : confidence,
      dontKnow,
    });
  };

  return (
    <section
      data-testid="teaching-question-card"
      data-kind={card.kind}
      data-role={"role" in card && card.role ? card.role : ""}
      className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#ffffff)] p-4 space-y-3"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#f5f5f5)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)]">
            {roleBadge}
          </span>
          {"nodeId" in card && card.nodeId && (
            <span className="font-mono text-[11px] text-[var(--text-muted,#737373)]">
              {card.nodeId}
            </span>
          )}
          {mcCard?.multiSelect && (
            <span className="text-[11px] text-[var(--text-muted,#737373)]">
              Select all that apply
            </span>
          )}
        </div>
      </header>

      <div className="space-y-1">
        <div className="text-[13.5px] font-medium leading-relaxed text-[var(--text-strong,#161616)]">
          <ExerciseText text={card.question} />
        </div>
        {card.details && (
          <p className="text-[12px] leading-relaxed text-[var(--text-muted,#737373)]">
            {card.details}
          </p>
        )}
      </div>

      {mcCard ? (
        <div role={isMulti ? "group" : "radiogroup"} className="space-y-1.5">
          {mcCard.options.map((opt) => {
            const optionValue = opt.value ?? opt.label;
            const isSelected = selectedValues.includes(optionValue);
            return (
              <button
                key={optionValue}
                type="button"
                role={isMulti ? "checkbox" : "radio"}
                aria-checked={isSelected}
                disabled={submitted}
                onClick={() => toggleOption(optionValue)}
                className={`w-full text-left flex items-center justify-between gap-2.5 rounded-lg border px-3 py-2 text-[12.5px] transition-colors ${
                  isSelected
                    ? "border-[var(--text-strong,#161616)] bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] font-medium"
                    : "border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#f5f5f5)]/70"
                } ${submitted ? "cursor-default opacity-90" : "cursor-pointer"}`}
              >
                <span className="min-w-0 flex-1">
                  <ExerciseText text={opt.label} />
                </span>
                {isSelected && (
                  <Check size={14} strokeWidth={2.2} className="shrink-0" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <div>
          <textarea
            data-testid="teaching-explain-textarea"
            aria-label="Your answer"
            value={freeText}
            disabled={submitted}
            onChange={(event) => setFreeText(event.target.value)}
            placeholder="Write your explanation before checking…"
            rows={3}
            className="w-full rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--text-strong,#161616)] outline-none placeholder:text-[var(--text-muted,#8c8c8c)] focus:border-[var(--text-strong,#161616)]"
          />
        </div>
      )}

      {!submitted && (
        <div className="space-y-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Confidence">
            <span className="mr-1 text-[11px] font-medium text-[var(--text-muted,#737373)]">
              Confidence:
            </span>
            {CONFIDENCE_STOPS.map((stop) => {
              const active = confidence === stop;
              return (
                <button
                  key={stop}
                  type="button"
                  data-testid={`confidence-stop-${stop}`}
                  aria-pressed={active}
                  onClick={() => setConfidence(stop)}
                  className={`rounded-full border px-2 py-0.5 text-[11px] tabular-nums transition-colors cursor-pointer ${
                    active
                      ? "border-[var(--text-strong,#161616)] bg-[var(--text-strong,#161616)] text-[var(--surface-base,#ffffff)] font-medium"
                      : "border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] text-[var(--text-muted,#5c5c5c)] hover:text-[var(--text-strong,#161616)]"
                  }`}
                >
                  {stop}%
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              data-testid="teaching-dont-know-button"
              onClick={() => handleCommit(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-transparent px-3 py-1.5 text-[12px] font-medium text-[var(--text-muted,#5c5c5c)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
            >
              <HelpCircle size={13} strokeWidth={1.85} aria-hidden="true" />
              <span>I don't know</span>
            </button>

            <button
              type="button"
              data-testid="teaching-submit-button"
              disabled={!canSubmit}
              onClick={() => handleCommit(false)}
              className="rounded-full border-0 bg-neutral-900 px-3.5 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              Submit
            </button>
          </div>
        </div>
      )}

      {submitted && (
        <div
          data-testid="teaching-question-feedback"
          className="rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-inset,#f5f5f5)] p-3 space-y-1.5 text-[12px]"
        >
          {reveal ? (
            <>
              <div className="font-medium text-[var(--text-strong,#161616)]">
                {submittedDontKnow ? "Revealed answer" : "Committed answer"}:{" "}
                <span className="font-normal">{formatCorrectAnswer(reveal.correctAnswer)}</span>
              </div>
              {reveal.explanation && (
                <div className="leading-relaxed text-[var(--text-muted,#5c5c5c)]">
                  <ExerciseText text={reveal.explanation} />
                </div>
              )}
            </>
          ) : (
            <div className="text-[var(--text-muted,#5c5c5c)]">
              {submittedDontKnow ? "Sent: I don't know." : "Answer sent."} Sara will respond next.
            </div>
          )}
        </div>
      )}
    </section>
  );
};
