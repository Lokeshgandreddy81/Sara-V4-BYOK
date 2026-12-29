import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { ChatClarificationRequest } from "@charan-interiors/contracts";
import {
  OpenCodeQuestionCard,
  OpenCodeQuestionMark,
  OpenCodeQuestionOption,
  OpenCodeQuestionProgress,
  OPENCODE_QUESTION_CONTRAST_BTN,
  OPENCODE_QUESTION_GHOST_BTN,
  OPENCODE_QUESTION_NEUTRAL_BTN,
} from "./intelligent-ui/OpenCodeQuestionCard";

interface ChatClarificationPanelProps {
  request: ChatClarificationRequest;
  onSubmit: (answers: string) => void;
  onDismiss: () => void;
}

type Answer = { optionId: string; label: string; custom?: string };

function isCustomOption(id: string, label: string) {
  return (
    /^(custom|other|own|freeform)$/i.test(id) || /something else|type your own|other/i.test(label)
  );
}

export function ChatClarificationPanel({
  request,
  onSubmit,
  onDismiss,
}: ChatClarificationPanelProps) {
  const questions = request.questions;
  const total = questions.length;
  const [stepIndex, setStepIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [minimized, setMinimized] = useState(false);
  const customInputRef = useRef<HTMLTextAreaElement | null>(null);

  const safeIndex = Math.min(stepIndex, Math.max(0, total - 1));
  const question = questions[safeIndex];
  const answer = question ? answers[question.id] : undefined;
  const selectedOption = useMemo(
    () => question?.options.find((option) => option.id === answer?.optionId),
    [question, answer]
  );
  const isCustom = Boolean(
    answer?.optionId === "custom" ||
    (selectedOption && isCustomOption(selectedOption.id, selectedOption.label))
  );

  const isQuestionAnswered = (qIndex: number) => {
    const q = questions[qIndex];
    if (!q) return false;
    const item = answers[q.id];
    if (!item) return false;
    const matchedOpt = q.options.find((opt) => opt.id === item.optionId);
    const customSelected =
      item.optionId === "custom" || (matchedOpt && isCustomOption(matchedOpt.id, matchedOpt.label));
    return customSelected ? Boolean(item.custom?.trim()) : true;
  };

  const canAdvanceCurrent = isQuestionAnswered(safeIndex);
  const canSubmitAll = total > 0 && questions.every((_, idx) => isQuestionAnswered(idx));
  const isLastStep = safeIndex >= total - 1;

  useEffect(() => {
    setAnswers({});
    setStepIndex(0);
    setMinimized(false);
  }, [request]);

  // Auto-resize custom textarea smoothly like OpenCode fitCustomAnswer (up to ~6 lines).
  useEffect(() => {
    const el = customInputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(118, Math.max(28, el.scrollHeight))}px`;
  }, [answer?.custom, safeIndex]);

  if (!question) return null;

  const normalOptions = question.options.filter(
    (option) => !isCustomOption(option.id, option.label)
  );
  const customShortcutNumber = normalOptions.length + 1;

  const chooseOption = (optionId: string) => {
    const option = question.options.find((item) => item.id === optionId);
    if (!option) return;
    setAnswers((current) => ({
      ...current,
      [question.id]: { optionId: option.id, label: option.label },
    }));
  };

  const chooseCustom = (focusField = false) => {
    setAnswers((current) => {
      const prev = current[question.id];
      return {
        ...current,
        [question.id]: {
          optionId: "custom",
          label: "Type your own answer",
          custom: prev?.optionId === "custom" ? prev.custom : "",
        },
      };
    });
    if (focusField) {
      requestAnimationFrame(() => customInputRef.current?.focus());
    }
  };

  const continueFlow = () => {
    if (!isLastStep) {
      if (!canAdvanceCurrent) return;
      setStepIndex((idx) => Math.min(total - 1, idx + 1));
      return;
    }
    if (!canSubmitAll) return;
    const formattedAnswers = questions
      .map((q) => {
        const item = answers[q.id];
        if (!item) return null;
        const matchedOpt = q.options.find((opt) => opt.id === item.optionId);
        const customSelected =
          item.optionId === "custom" ||
          (matchedOpt && isCustomOption(matchedOpt.id, matchedOpt.label));
        const text = customSelected ? item.custom?.trim() || "Type your own answer" : item.label;
        return `- ${q.prompt}: ${text}`;
      })
      .filter((entry): entry is string => entry !== null)
      .join("\n");
    onSubmit(`Here are my answers to your clarifying questions:\n${formattedAnswers}`);
  };

  const summaryTitle = total === 1 ? "Question" : `Question ${safeIndex + 1} of ${total}`;

  return (
    <section
      aria-label="Clarify your request"
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
        const inField =
          event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement;
        if (event.key === "Escape") {
          event.preventDefault();
          if (inField) {
            (event.target as HTMLElement).blur();
          } else {
            onDismiss();
          }
          return;
        }
        if (inField || minimized) return;
        if (/^[1-9]$/.test(event.key)) {
          const pickedIdx = Number(event.key) - 1;
          if (pickedIdx < normalOptions.length) {
            event.preventDefault();
            chooseOption(normalOptions[pickedIdx]!.id);
          } else if (pickedIdx === normalOptions.length) {
            event.preventDefault();
            chooseCustom(true);
          }
        }
      }}
      className="pointer-events-auto mx-auto w-full max-w-[44rem]"
    >
      <OpenCodeQuestionCard
        footer={
          <>
            <button
              type="button"
              onClick={onDismiss}
              aria-keyshortcuts="Escape"
              className={OPENCODE_QUESTION_GHOST_BTN}
            >
              Dismiss
            </button>
            <div className="flex items-center gap-2">
              {safeIndex > 0 && (
                <button
                  type="button"
                  onClick={() => setStepIndex((idx) => Math.max(0, idx - 1))}
                  className={OPENCODE_QUESTION_NEUTRAL_BTN}
                >
                  Back
                </button>
              )}
              <button
                type="button"
                onClick={continueFlow}
                disabled={isLastStep ? !canSubmitAll : !canAdvanceCurrent}
                className={
                  isLastStep ? OPENCODE_QUESTION_CONTRAST_BTN : OPENCODE_QUESTION_NEUTRAL_BTN
                }
              >
                {isLastStep ? "Submit" : "Next"}
              </button>
            </div>
          </>
        }
      >
        <div className="flex flex-col gap-1">
          <div className="flex min-h-[28px] items-center justify-between gap-3">
            <span className="text-[13px] font-[440] text-[var(--text-weak,#5c5c5c)]">
              {summaryTitle}
            </span>
            <div className="flex items-center gap-2">
              <OpenCodeQuestionProgress
                total={total}
                currentIndex={safeIndex}
                isAnswered={isQuestionAnswered}
                onSelectStep={setStepIndex}
              />
              <button
                type="button"
                onClick={() => setMinimized((curr) => !curr)}
                aria-label={minimized ? "Expand question" : "Minimize question"}
                aria-expanded={!minimized}
                className="inline-flex size-7 items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--text-muted,#808080)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)]"
              >
                <ChevronDown
                  size={15}
                  className={`transition-transform duration-150 ${minimized ? "rotate-180" : ""}`}
                />
              </button>
            </div>
          </div>

          <h2
            className={`text-[13px] font-[530] leading-[1.4] tracking-[-0.04px] text-[var(--text-strong,#161616)] ${
              minimized ? "line-clamp-2" : ""
            }`}
          >
            {question.prompt}
          </h2>
          {!minimized && (
            <p className="text-[13px] font-[440] leading-[1.5] text-[var(--text-muted,#808080)]">
              Select one answer
            </p>
          )}
        </div>

        {!minimized && (
          <div className="flex max-h-[min(42vh,320px)] flex-col gap-[6px] overflow-y-auto px-[2px] py-[2px]">
            {normalOptions.map((option, index) => (
              <OpenCodeQuestionOption
                key={option.id}
                label={option.label}
                description={option.description}
                picked={answer?.optionId === option.id}
                shortcutNumber={index + 1}
                onClick={() => chooseOption(option.id)}
              />
            ))}

            {/* Inline custom answer row matching OpenCode `[data-slot="question-option"][data-custom="true"]` */}
            <div
              data-custom="true"
              onClick={() => chooseCustom(true)}
              className={`flex min-h-[40px] w-full cursor-text items-start gap-2 rounded-[6px] px-[10px] py-[6px] transition-all ${
                isCustom
                  ? "bg-[var(--surface-inset,#f2f2f2)] shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_1px_2px_-1px_rgba(0,0,0,0.08),0_2px_4px_0_rgba(0,0,0,0.04)]"
                  : "bg-[var(--surface-base,#ffffff)] shadow-[inset_0_0_0_0.5px_var(--border-weak,rgba(0,0,0,0.10))] hover:bg-[var(--surface-raised,#fafafa)]"
              }`}
            >
              <button
                type="button"
                aria-label="Type your own answer"
                aria-pressed={isCustom}
                onClick={(event) => {
                  event.stopPropagation();
                  chooseCustom(true);
                }}
                className="mt-[4px] inline-flex size-[16px] shrink-0 items-center justify-center rounded-full border-0 bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)]"
              >
                <OpenCodeQuestionMark picked={isCustom} />
              </button>
              <textarea
                ref={customInputRef}
                rows={1}
                value={answer?.custom ?? ""}
                aria-label="Type your own answer input"
                onFocus={() => chooseCustom(false)}
                onChange={(event) =>
                  setAnswers((current) => ({
                    ...current,
                    [question.id]: {
                      optionId: "custom",
                      label: "Type your own answer",
                      custom: event.target.value,
                    },
                  }))
                }
                placeholder="Type your own answer"
                className="max-h-[118px] min-h-[28px] w-full min-w-0 flex-1 resize-none border-0 bg-transparent py-[5px] text-[13px] font-[440] leading-[18px] text-[var(--text-strong,#161616)] outline-none placeholder:text-[var(--text-strong,#161616)] focus:placeholder:text-[var(--text-muted,#808080)]"
              />
              {customShortcutNumber <= 9 ? (
                <span
                  aria-hidden="true"
                  className={`inline-flex h-[20px] min-w-[20px] shrink-0 items-center justify-center self-center rounded-[5px] px-1.5 text-[10px] font-[440] tabular-nums transition-colors ${
                    isCustom
                      ? "bg-[var(--surface-base,#ffffff)] text-[var(--text-weak,#5c5c5c)] shadow-[inset_0_0_0_0.5px_var(--border-weak,rgba(0,0,0,0.12))]"
                      : "bg-[var(--surface-raised,#fafafa)] text-[var(--text-muted,#808080)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)]"
                  }`}
                >
                  {customShortcutNumber}
                </span>
              ) : null}
            </div>
          </div>
        )}
      </OpenCodeQuestionCard>
    </section>
  );
}
