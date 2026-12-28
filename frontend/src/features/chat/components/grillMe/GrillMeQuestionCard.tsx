import React, { useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import type { GrillMeOption, GrillMeQuestionPayload } from "./grillMeParser";

export interface GrillMeQuestionCardProps {
  payload: GrillMeQuestionPayload;
  /** True only for the latest unanswered question in the active interview. */
  isInteractive?: boolean;
  disabled?: boolean;
  onSelectOption?: (option: GrillMeOption, payload: GrillMeQuestionPayload) => void;
  onSkip?: (payload: GrillMeQuestionPayload) => void;
  onExplainTradeoff?: (payload: GrillMeQuestionPayload) => void;
  onFocusCustomAnswer?: () => void;
}

/**
 * Calm, open alignment question card for `/grill-me`.
 * Replaces heavy grid dividers and edge-glued bars with padded rounded choices,
 * clean radio indicators, subtle step dots, and a quiet action row.
 */
export const GrillMeQuestionCard: React.FC<GrillMeQuestionCardProps> = ({
  payload,
  isInteractive = true,
  disabled = false,
  onSelectOption,
  onSkip,
  onExplainTradeoff,
  onFocusCustomAnswer,
}) => {
  const recommendedOption =
    payload.options.find((opt) => opt.recommended) ?? payload.options[0] ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(recommendedOption?.id ?? null);
  const [submittedId, setSubmittedId] = useState<string | null>(null);

  const totalSteps = Math.max(
    payload.estimatedTotal ?? payload.questionNumber,
    payload.questionNumber,
    3
  );
  const dotCount = Math.min(totalSteps, 6);
  const canAct = isInteractive && !disabled && submittedId === null;

  const submitOption = (option: GrillMeOption) => {
    if (!canAct || !onSelectOption) return;
    setSelectedId(option.id);
    setSubmittedId(option.id);
    onSelectOption(option, payload);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!canAct) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;

    const digit = Number(event.key);
    if (Number.isInteger(digit) && digit >= 1 && digit <= payload.options.length) {
      const opt = payload.options[digit - 1];
      if (opt) {
        event.preventDefault();
        setSelectedId(opt.id);
      }
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      const chosen = payload.options.find((opt) => opt.id === selectedId) ?? recommendedOption;
      if (chosen && onSelectOption) {
        event.preventDefault();
        submitOption(chosen);
      }
    }
  };

  const stepLabel = payload.estimatedTotal
    ? `Q${payload.questionNumber} / ~${payload.estimatedTotal}`
    : `Q${payload.questionNumber}`;

  const activeChoice = payload.options.find((opt) => opt.id === selectedId) ?? recommendedOption;

  return (
    <div
      role="region"
      aria-label={`Alignment question ${payload.questionNumber}`}
      tabIndex={canAct ? 0 : -1}
      onKeyDown={handleKeyDown}
      data-testid="grill-me-question-card"
      data-question-number={payload.questionNumber}
      className="mt-2.5 rounded-[16px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[color-mix(in_srgb,var(--surface-raised,#f7f8fa)_52%,var(--theme-bg-canvas,#fbfcfe))] p-5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#3b5cf6)]/35 sm:p-6"
    >
      {/* Quiet top meta: topic left, step + tiny dots right */}
      <div className="mb-3 flex items-center justify-between gap-3 text-[11.5px] text-[var(--text-muted,#666c75)]">
        <span className="truncate font-medium text-[var(--text-weak,#52525b)]">
          {payload.topic || "Alignment"}
        </span>
        <div className="flex shrink-0 items-center gap-2">
          <span
            data-testid="grill-me-step-pill"
            className="tabular-nums text-[11px] text-[var(--text-muted,#666c75)]"
          >
            {stepLabel}
          </span>
          <span className="flex items-center gap-1" aria-hidden="true">
            {Array.from({ length: dotCount }).map((_, idx) => {
              const step = idx + 1;
              const isActive = step === payload.questionNumber;
              const isDone = step < payload.questionNumber;
              return (
                <span
                  key={step}
                  className={`rounded-full transition-all ${
                    isActive
                      ? "h-[5px] w-3 bg-[var(--text-strong,#161616)] opacity-85"
                      : isDone
                        ? "size-[5px] bg-[var(--text-strong,#161616)] opacity-45"
                        : "size-[5px] bg-[var(--text-strong,#161616)] opacity-15"
                  }`}
                />
              );
            })}
          </span>
        </div>
      </div>

      {/* Question heading */}
      <h3 className="m-0 font-serif text-[20px] font-medium leading-[1.3] tracking-[-0.015em] text-[var(--text-strong,#161616)]">
        {payload.question}
      </h3>
      {payload.rationale && (
        <p className="m-0 mt-1.5 text-[12.5px] leading-[1.5] text-[var(--text-muted,#666c75)]">
          {payload.rationale}
        </p>
      )}

      {/* Soft rounded option cards — zero harsh table gridlines */}
      <div className="mt-4 flex flex-col gap-1.5">
        {payload.options.map((option, idx) => {
          const isSelected = selectedId === option.id;
          const isSubmitted = submittedId === option.id;
          const isRec = Boolean(option.recommended);
          const isHighlighted = isSubmitted || (isSelected && canAct);
          return (
            <button
              key={option.id}
              type="button"
              disabled={!canAct}
              data-testid={`grill-me-option-${idx + 1}`}
              onClick={() => submitOption(option)}
              onMouseEnter={() => {
                if (canAct) setSelectedId(option.id);
              }}
              className={`flex w-full items-start gap-3 rounded-[11px] border px-3.5 py-2.5 text-left transition-all ${
                canAct ? "cursor-pointer" : "cursor-default"
              } ${
                isHighlighted
                  ? "border-[color-mix(in_srgb,var(--text-strong,#161616)_16%,transparent)] bg-[color-mix(in_srgb,var(--text-strong,#161616)_5.5%,transparent)]"
                  : "border-transparent bg-transparent hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_3%,transparent)]"
              } ${!canAct && !isSubmitted ? "opacity-50" : ""}`}
            >
              {/* Clean radio circle */}
              <span
                aria-hidden="true"
                className={`mt-[2px] flex size-[16px] shrink-0 items-center justify-center rounded-full border transition-colors ${
                  isSubmitted
                    ? "border-[var(--sara-emerald-text,#059669)] bg-[var(--sara-emerald-text,#059669)] text-white"
                    : isHighlighted
                      ? "border-[var(--text-strong,#161616)] bg-[var(--text-strong,#161616)]"
                      : "border-[color-mix(in_srgb,var(--text-muted,#666c75)_45%,transparent)] bg-transparent"
                }`}
              >
                {isSubmitted ? (
                  <Check size={10} strokeWidth={3} />
                ) : isHighlighted ? (
                  <span className="size-[6px] rounded-full bg-[var(--surface-base,#ffffff)]" />
                ) : null}
              </span>

              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2 text-[13px] font-medium leading-[1.35] text-[var(--text-strong,#161616)]">
                  <span>{option.label}</span>
                  {isRec && (
                    <span className="text-[11px] font-medium text-[var(--sara-emerald-text,#047857)]">
                      Recommended
                    </span>
                  )}
                </span>
                {option.description && (
                  <span className="mt-0.5 block text-[12px] leading-[1.45] text-[var(--text-muted,#666c75)]">
                    {option.description}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Quiet, open bottom bar — no heavy gray strip */}
      {canAct && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-3 text-[12px]">
            {onFocusCustomAnswer && (
              <button
                type="button"
                data-testid="grill-me-custom-answer"
                onClick={onFocusCustomAnswer}
                className="cursor-pointer border-0 bg-transparent p-0 text-[var(--text-muted,#666c75)] transition-colors hover:text-[var(--text-strong,#161616)]"
              >
                Write own answer
              </button>
            )}
            {onExplainTradeoff && (
              <button
                type="button"
                data-testid="grill-me-explain-button"
                onClick={() => onExplainTradeoff(payload)}
                className="cursor-pointer border-0 bg-transparent p-0 text-[var(--text-muted,#666c75)] transition-colors hover:text-[var(--text-strong,#161616)]"
              >
                Compare
              </button>
            )}
            {onSkip && (
              <button
                type="button"
                data-testid="grill-me-skip-button"
                onClick={() => onSkip(payload)}
                className="cursor-pointer border-0 bg-transparent p-0 text-[var(--text-muted,#666c75)] transition-colors hover:text-[var(--text-strong,#161616)]"
              >
                Skip
              </button>
            )}
          </div>

          {activeChoice && onSelectOption && (
            <button
              type="button"
              data-testid="grill-me-accept-button"
              onClick={() => submitOption(activeChoice)}
              className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full border-0 bg-[var(--text-strong,#161616)] px-4 py-1.5 text-[12px] font-medium text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-88"
            >
              <span>{activeChoice.recommended ? "Use recommended" : "Continue"}</span>
              <ArrowRight size={12.5} strokeWidth={2.2} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
