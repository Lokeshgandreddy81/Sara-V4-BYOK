import React from "react";
import type { PresentationDecisionGuideBlock } from "@charan-interiors/contracts";
import { readInteractiveUiState, writeInteractiveUiState } from "./interactiveUiState";
import {
  OpenCodeQuestionCard,
  OpenCodeQuestionOption,
  OpenCodeQuestionProgress,
  OPENCODE_QUESTION_CONTRAST_BTN,
  OPENCODE_QUESTION_GHOST_BTN,
  OPENCODE_QUESTION_NEUTRAL_BTN,
} from "./OpenCodeQuestionCard";

export const MAX_SAVED_DECISIONS = 20;
export const MAX_DECISION_REASON_LENGTH = 500;
export const MAX_DECISION_ASSUMPTION_LENGTH = 200;
export const MAX_DECISION_MAKER_LENGTH = 100;

export interface SavedDecisionRecord {
  id: string;
  guideTitle: string;
  optionId: string;
  optionTitle: string;
  madeBy: string;
  reason: string;
  assumptions: string[];
  createdAt: number;
}

export function readSavedDecisionHistory(
  stateKey?: string,
  storage?: Pick<Storage, "getItem" | "setItem">
): SavedDecisionRecord[] {
  const state = readInteractiveUiState(stateKey, storage);
  if (!state || typeof state !== "object" || Array.isArray(state)) return [];
  const records = (state as Record<string, unknown>).decisionHistory;
  if (!Array.isArray(records)) return [];
  return records
    .flatMap((candidate): SavedDecisionRecord[] => {
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
      const record = candidate as Record<string, unknown>;
      if (
        typeof record.id !== "string" ||
        typeof record.guideTitle !== "string" ||
        typeof record.optionId !== "string" ||
        typeof record.optionTitle !== "string" ||
        typeof record.reason !== "string" ||
        !Array.isArray(record.assumptions) ||
        typeof record.createdAt !== "number" ||
        !Number.isFinite(record.createdAt) ||
        Math.abs(record.createdAt) > 8.64e15
      )
        return [];
      const assumptions = record.assumptions
        .filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
        .slice(0, 5)
        .map((item) => item.trim().slice(0, MAX_DECISION_ASSUMPTION_LENGTH));
      return [
        {
          id: record.id.slice(0, 80),
          guideTitle: record.guideTitle.trim().slice(0, 160),
          optionId: record.optionId.slice(0, 64),
          optionTitle: record.optionTitle.trim().slice(0, 160),
          madeBy:
            typeof record.madeBy === "string"
              ? record.madeBy.trim().slice(0, MAX_DECISION_MAKER_LENGTH)
              : "",
          reason: record.reason.trim().slice(0, MAX_DECISION_REASON_LENGTH),
          assumptions,
          createdAt: record.createdAt,
        },
      ];
    })
    .slice(-MAX_SAVED_DECISIONS);
}

export function writeSavedDecisionHistory(
  stateKey: string | undefined,
  records: SavedDecisionRecord[],
  storage?: Pick<Storage, "getItem" | "setItem">
): void {
  const existing = readInteractiveUiState(stateKey, storage);
  const state =
    existing && typeof existing === "object" && !Array.isArray(existing)
      ? (existing as Record<string, unknown>)
      : {};
  writeInteractiveUiState(
    stateKey,
    { ...state, decisionHistory: records.slice(-MAX_SAVED_DECISIONS) },
    storage
  );
}

interface DecisionGuideBlockViewProps {
  block: PresentationDecisionGuideBlock;
  onSelectSuggestion?: (prompt: string) => void;
  stateKey?: string;
}

export const DecisionGuideBlockView: React.FC<DecisionGuideBlockViewProps> = ({
  block,
  onSelectSuggestion,
  stateKey,
}) => {
  const [stepIndex, setStepIndex] = React.useState(() => {
    const saved = readInteractiveUiState(stateKey);
    const rawStep =
      saved && typeof saved === "object" && !Array.isArray(saved)
        ? (saved as Record<string, unknown>).stepIndex
        : undefined;
    return typeof rawStep === "number" &&
      Number.isInteger(rawStep) &&
      rawStep >= 0 &&
      rawStep <= block.questions.length
      ? rawStep
      : 0;
  });
  const [answers, setAnswers] = React.useState<Record<string, string>>(() => {
    const saved = readInteractiveUiState(stateKey);
    const rawAnswers =
      saved && typeof saved === "object" && !Array.isArray(saved)
        ? (saved as Record<string, unknown>).answers
        : undefined;
    if (!rawAnswers || typeof rawAnswers !== "object" || Array.isArray(rawAnswers)) return {};
    const valid: Record<string, string> = {};
    for (const q of block.questions) {
      const val = (rawAnswers as Record<string, unknown>)[q.id];
      if (typeof val === "string" && q.choices.some((c) => c.id === val)) {
        valid[q.id] = val;
      }
    }
    return valid;
  });
  const [history, setHistory] = React.useState<SavedDecisionRecord[]>(() =>
    readSavedDecisionHistory(stateKey)
  );
  React.useEffect(() => {
    if (!stateKey) return;
    const existing = readInteractiveUiState(stateKey);
    const base =
      existing && typeof existing === "object" && !Array.isArray(existing)
        ? (existing as Record<string, unknown>)
        : {};
    writeInteractiveUiState(stateKey, { ...base, stepIndex, answers });
  }, [answers, stateKey, stepIndex]);
  const [isRecordingDecision, setIsRecordingDecision] = React.useState(false);
  const [selectedOptionId, setSelectedOptionId] = React.useState("");
  const [decisionMaker, setDecisionMaker] = React.useState("");
  const [decisionReason, setDecisionReason] = React.useState("");
  const [assumptionsText, setAssumptionsText] = React.useState("");
  const [openDecisionId, setOpenDecisionId] = React.useState<string | null>(null);
  const isSummary = stepIndex >= block.questions.length;
  const question = block.questions[stepIndex];
  const selectedChoice = question
    ? question.choices.find((choice) => choice.id === answers[question.id])
    : undefined;

  const submitAnswers = () => {
    if (!onSelectSuggestion || Object.keys(answers).length !== block.questions.length) return;
    const transcript = block.questions
      .map((item) => {
        const choice = item.choices.find((candidate) => candidate.id === answers[item.id]);
        return choice ? `Q: ${item.question}\nA: ${choice.label}` : null;
      })
      .filter((entry): entry is string => entry !== null)
      .join("\n\n");
    if (transcript) onSelectSuggestion(`Decision guide answers:\n${transcript}`);
  };

  const saveDecision = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const option = block.options.find((candidate) => candidate.id === selectedOptionId);
    const madeBy = decisionMaker.trim();
    const reason = decisionReason.trim();
    if (!option || !madeBy || !reason) return;
    const assumptions = assumptionsText
      .split("\n")
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 5)
      .map((item) => item.slice(0, MAX_DECISION_ASSUMPTION_LENGTH));
    const record: SavedDecisionRecord = {
      id:
        globalThis.crypto?.randomUUID?.() ??
        `decision-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      guideTitle: block.title.slice(0, 160),
      optionId: option.id.slice(0, 64),
      optionTitle: option.title.slice(0, 160),
      madeBy: madeBy.slice(0, MAX_DECISION_MAKER_LENGTH),
      reason: reason.slice(0, MAX_DECISION_REASON_LENGTH),
      assumptions,
      createdAt: Date.now(),
    };
    const nextHistory = [...history, record].slice(-MAX_SAVED_DECISIONS);
    writeSavedDecisionHistory(stateKey, nextHistory);
    setHistory(nextHistory);
    setOpenDecisionId(record.id);
    setDecisionMaker("");
    setDecisionReason("");
    setAssumptionsText("");
    setIsRecordingDecision(false);
  };

  return (
    <section
      className="space-y-4 py-1"
      data-presentation-block="decision_guide"
      aria-label={block.title}
    >
      <header className="space-y-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-500">
          Decision guide
        </p>
        <h3 className="font-serif text-[20px] leading-tight tracking-[-0.02em] text-neutral-950">
          {block.title}
        </h3>
      </header>

      {!isSummary && question ? (
        <OpenCodeQuestionCard
          footer={
            <nav
              aria-label="Decision guide steps"
              className="flex w-full flex-wrap items-center justify-between gap-2"
            >
              <button
                type="button"
                disabled={stepIndex === 0}
                onClick={() => setStepIndex((current) => Math.max(0, current - 1))}
                className={OPENCODE_QUESTION_GHOST_BTN}
              >
                Back
              </button>
              <button
                type="button"
                disabled={!selectedChoice}
                onClick={() =>
                  setStepIndex((current) => Math.min(block.questions.length, current + 1))
                }
                className={
                  stepIndex === block.questions.length - 1
                    ? OPENCODE_QUESTION_CONTRAST_BTN
                    : OPENCODE_QUESTION_NEUTRAL_BTN
                }
              >
                {stepIndex === block.questions.length - 1 ? "Review trade-offs" : "Next"}
              </button>
            </nav>
          }
        >
          <div className="flex flex-col gap-1" aria-live="polite">
            <div className="flex min-h-[24px] items-center justify-between gap-3">
              <p className="text-[13px] font-[440] text-[var(--text-weak,#5c5c5c)] tabular-nums">
                Question {stepIndex + 1} of {block.questions.length}
              </p>
              <OpenCodeQuestionProgress
                total={block.questions.length}
                currentIndex={stepIndex}
                isAnswered={(i) => Boolean(answers[block.questions[i]?.id ?? ""])}
                onSelectStep={setStepIndex}
              />
            </div>
            <h4 className="text-[13px] font-[530] leading-[1.4] tracking-[-0.04px] text-[var(--text-strong,#161616)]">
              {question.question}
            </h4>
            {question.description && (
              <p className="text-[13px] font-[440] leading-[1.45] text-[var(--text-muted,#808080)]">
                {question.description}
              </p>
            )}
          </div>
          <div role="group" aria-label="Choose an answer" className="flex flex-col gap-[6px]">
            {question.choices.map((choice, index) => (
              <OpenCodeQuestionOption
                key={choice.id}
                label={choice.label}
                picked={answers[question.id] === choice.id}
                shortcutNumber={index + 1}
                onClick={() => setAnswers((current) => ({ ...current, [question.id]: choice.id }))}
              />
            ))}
          </div>
          {selectedChoice && (
            <ul
              aria-label="How this choice affects options"
              className="!m-0 !list-none space-y-1.5 border-l-2 border-[#3b5cf6] !pl-3"
            >
              {selectedChoice.effects.map((effect) => {
                const option = block.options.find((candidate) => candidate.id === effect.optionId);
                if (!option) return null;
                return (
                  <li
                    key={effect.optionId}
                    className="text-[12px] leading-[1.45] text-[var(--text-weak,#5c5c5c)]"
                  >
                    <span className="font-[530] text-[var(--text-strong,#161616)]">
                      {option.title}:{" "}
                    </span>
                    <span>
                      {effect.impact === "supports" ? "Supports — " : "Trade-off — "}
                      {effect.text}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </OpenCodeQuestionCard>
      ) : (
        <>
          <div className="space-y-3" aria-live="polite">
            <h4 className="font-serif text-[18px] text-neutral-950">
              Trade-offs from your answers
            </h4>
            <div className="grid gap-3 sm:grid-cols-2">
              {block.options.map((option) => (
                <section
                  key={option.id}
                  aria-label={option.title}
                  className="space-y-2 border-t border-neutral-200 pt-2"
                >
                  <div>
                    <h5 className="font-serif text-[16px] text-neutral-950">{option.title}</h5>
                    <p className="mt-1 text-[13px] leading-5 text-neutral-600">{option.summary}</p>
                  </div>
                  <div className="space-y-2">
                    <TradeoffList title="Benefits" items={option.benefits} />
                    <TradeoffList title="Costs" items={option.costs} />
                    <TradeoffList title="Downsides" items={option.downsides} />
                  </div>
                </section>
              ))}
            </div>
            <section
              aria-label="How your answers affect each option"
              className="space-y-2 border-t border-neutral-200 pt-3"
            >
              <h5 className="font-serif text-[16px] text-neutral-950">
                How your answers affect each option
              </h5>
              <div className="grid gap-3 sm:grid-cols-2">
                {block.options.map((option) => (
                  <section
                    key={option.id}
                    aria-label={`Answer trade-offs for ${option.title}`}
                    className="min-w-0"
                  >
                    <h6 className="text-[12px] font-semibold text-neutral-800">{option.title}</h6>
                    <ul className="mt-1 space-y-1.5">
                      {block.questions.flatMap((item) => {
                        const choice = item.choices.find(
                          (candidate) => candidate.id === answers[item.id]
                        );
                        if (!choice) return [];
                        const effect = choice.effects.find(
                          (candidate) => candidate.optionId === option.id
                        );
                        return effect
                          ? [
                              <li
                                key={`${item.id}-${choice.id}-${option.id}`}
                                className="text-[12px] leading-5 text-neutral-700"
                              >
                                <span className="font-medium">
                                  {item.question} — {choice.label}:{" "}
                                </span>
                                <span>
                                  {effect.impact === "supports" ? "Supports — " : "Trade-off — "}
                                  {effect.text}
                                </span>
                              </li>,
                            ]
                          : [];
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            </section>
          </div>
          <nav
            aria-label="Decision guide steps"
            className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 pt-3"
          >
            <button
              type="button"
              onClick={() => setStepIndex((current) => Math.max(0, current - 1))}
              className={OPENCODE_QUESTION_GHOST_BTN}
            >
              Back
            </button>
            {/* Phones show "Continue" so the button stays right of the bottom-centered
                jump-to-latest control; the accessible name keeps the full phrase. The spans
                inherit the button's weight, which the base `*` reset would otherwise drop. */}
            <button
              type="button"
              disabled={!onSelectSuggestion}
              onClick={submitAnswers}
              className={OPENCODE_QUESTION_CONTRAST_BTN}
            >
              <span className="[font-weight:inherit]">
                Continue
                <span className="sr-only [font-weight:inherit] sm:not-sr-only">
                  {" "}
                  with these answers
                </span>
              </span>
            </button>
          </nav>
        </>
      )}
      {isSummary && (
        <div className="space-y-3">
          {!isRecordingDecision ? (
            <button
              type="button"
              onClick={() => {
                setSelectedOptionId((current) => current || block.options[0]?.id || "");
                setIsRecordingDecision(true);
              }}
              className="rounded-full border-0 bg-[var(--surface-inset,#f2f2f2)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-inset,#e7e7e7)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7698fd]"
            >
              Record a decision
            </button>
          ) : (
            <form
              onSubmit={saveDecision}
              className="space-y-3 rounded-2xl border border-neutral-200 bg-neutral-50/60 p-3.5"
            >
              <h4 className="font-serif text-[17px] text-neutral-950">Record this decision</h4>
              <label className="grid gap-1 text-[12px] font-medium text-neutral-700">
                Selected option
                <select
                  aria-label="Selected decision option"
                  className="min-h-11 rounded-xl border border-neutral-300 bg-white px-3 text-base text-neutral-900 sm:text-sm"
                  value={selectedOptionId}
                  onChange={(event) => setSelectedOptionId(event.target.value)}
                >
                  {block.options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-[12px] font-medium text-neutral-700">
                Made by
                <input
                  aria-label="Decision maker"
                  required
                  maxLength={MAX_DECISION_MAKER_LENGTH}
                  value={decisionMaker}
                  onChange={(event) => setDecisionMaker(event.target.value)}
                  className="min-h-11 w-full rounded-xl border border-neutral-300 bg-white px-3 text-base text-neutral-900 sm:text-sm"
                  placeholder="Who made this decision?"
                />
              </label>
              <label className="grid gap-1 text-[12px] font-medium text-neutral-700">
                Reason
                <textarea
                  aria-label="Decision reason"
                  required
                  maxLength={MAX_DECISION_REASON_LENGTH}
                  rows={2}
                  value={decisionReason}
                  onChange={(event) => setDecisionReason(event.target.value)}
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-base text-neutral-900 sm:text-sm"
                  placeholder="Why does this option fit?"
                />
              </label>
              <label className="grid gap-1 text-[12px] font-medium text-neutral-700">
                Assumptions{" "}
                <span className="font-normal text-neutral-500">
                  Optional · one per line, up to 5
                </span>
                <textarea
                  aria-label="Decision assumptions"
                  maxLength={1_500}
                  rows={2}
                  value={assumptionsText}
                  onChange={(event) => setAssumptionsText(event.target.value)}
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-base text-neutral-900 sm:text-sm"
                  placeholder="What needs to remain true?"
                />
              </label>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsRecordingDecision(false)}
                  className="min-h-11 rounded-full px-3.5 py-2 text-[13px] text-neutral-700 hover:bg-neutral-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!decisionMaker.trim() || !decisionReason.trim()}
                  className="min-h-11 rounded-full bg-neutral-900 px-3.5 py-2 text-[13px] font-medium text-white disabled:opacity-50"
                >
                  Save decision
                </button>
              </div>
            </form>
          )}
        </div>
      )}
      {history.length > 0 && (
        <section aria-label="Decision log" className="space-y-2 border-t border-neutral-200 pt-3">
          <h4 className="font-serif text-[20px] font-medium leading-tight text-neutral-950">
            Decision log
          </h4>
          <ol className="!list-none !p-0 divide-y divide-neutral-200">
            {[...history].reverse().map((record) => (
              <li key={record.id} className="py-2.5 first:pt-1">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-2">
                  <span className="min-w-0 flex-1 break-words text-[13px] font-medium text-neutral-900">
                    {record.optionTitle}
                  </span>
                  <button
                    type="button"
                    aria-expanded={openDecisionId === record.id}
                    onClick={() =>
                      setOpenDecisionId((current) => (current === record.id ? null : record.id))
                    }
                    className="shrink-0 self-end rounded-full border-0 bg-transparent px-3 py-1.5 sm:self-auto text-[12px] font-medium text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)]"
                  >
                    {openDecisionId === record.id ? "Close" : "Open"}
                  </button>
                </div>
                <p className="mt-0.5 flex flex-wrap gap-x-1 text-[11px] text-neutral-600">
                  <span>Made by: {record.madeBy || "Not recorded"}</span>
                  <span aria-hidden="true">·</span>
                  <time
                    className="whitespace-nowrap tabular-nums text-neutral-500"
                    dateTime={new Date(record.createdAt).toISOString()}
                  >
                    {new Date(record.createdAt).toLocaleString()}
                  </time>
                </p>
                {openDecisionId === record.id && (
                  <div className="mt-2 space-y-2 rounded-xl bg-neutral-50 p-3 text-[13px] leading-5 text-neutral-700">
                    <p>
                      <span className="font-medium text-neutral-900">Reason: </span>
                      {record.reason}
                    </p>
                    <div>
                      <p className="font-medium text-neutral-900">Assumptions</p>
                      {record.assumptions.length ? (
                        <ul className="mt-1 list-disc space-y-0.5 pl-5">
                          {record.assumptions.map((assumption, index) => (
                            <li key={`${record.id}-${index}`}>{assumption}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-neutral-500">None recorded.</p>
                      )}
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </section>
  );
};

const TradeoffList: React.FC<{ title: string; items?: string[] }> = ({ title, items }) => (
  <section aria-label={title} className="min-w-0">
    <h6 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-700">
      {title}
    </h6>
    {items?.length ? (
      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[12px] leading-5 text-neutral-700">
        {items.map((item, index) => (
          <li key={`${title}-${index}`} className="break-words">
            {item}
          </li>
        ))}
      </ul>
    ) : (
      <p className="mt-1 text-[12px] text-neutral-500">Not provided</p>
    )}
  </section>
);
