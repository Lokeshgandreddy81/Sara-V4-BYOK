import React, { useState } from "react";
import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  Lightbulb,
  Play,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  isCodingAnswerReady,
  normalizeCodingLineEndings,
  type DebugLabGradeResult,
  type SanitizedDebugLabChallenge,
} from "@charan-interiors/contracts";
import { ExerciseText } from "../TextWithCodeBlocks";

export function canSubmitDebugPatch(code: string, isSubmitting = false): boolean {
  return !isSubmitting && isCodingAnswerReady(code);
}

export function canRevealDebugFix(
  challenge: Pick<SanitizedDebugLabChallenge, "solutionRevealed">,
  grade?: Pick<DebugLabGradeResult, "passed" | "solutionRevealed"> | null
): boolean {
  return Boolean(challenge.solutionRevealed || grade?.passed || grade?.solutionRevealed);
}

export interface DebugLabCardViewModel {
  title: string;
  language: string;
  symptom: string;
  hiddenRegressionLabel: string | null;
  solutionUnlocked: boolean;
  displayedReferenceFix: string | undefined;
  displayedRootCause: string | undefined;
  visiblePassSummary: string | null;
  hiddenPassSummary: string | null;
  statusTone: "idle" | "pass" | "fail" | "error";
  statusLabel: string | null;
}

export function buildDebugLabCardViewModel(
  challenge: SanitizedDebugLabChallenge,
  grade?: DebugLabGradeResult | null
): DebugLabCardViewModel {
  const solutionUnlocked = canRevealDebugFix(challenge, grade);
  const displayedReferenceFix = solutionUnlocked
    ? (grade?.referenceFix ?? challenge.referenceFix)
    : undefined;
  const displayedRootCause = solutionUnlocked
    ? (grade?.rootCause ?? challenge.rootCause)
    : undefined;

  const hiddenRegressionLabel =
    challenge.hiddenTestCount > 0
      ? `${challenge.hiddenTestCount} hidden regression ${challenge.hiddenTestCount === 1 ? "test" : "tests"}`
      : null;

  const visiblePassSummary = grade
    ? `${grade.visiblePassedCount}/${grade.visibleTotalCount} visible`
    : null;
  const hiddenPassSummary =
    grade && grade.hiddenTotalCount > 0
      ? `${grade.hiddenPassedCount}/${grade.hiddenTotalCount} hidden`
      : null;

  let statusTone: DebugLabCardViewModel["statusTone"] = "idle";
  let statusLabel: string | null = null;
  if (grade) {
    if (grade.passed) {
      statusTone = "pass";
      statusLabel = "Bug fixed · all tests passed";
    } else if (grade.testResult.status === "error") {
      statusTone = "error";
      statusLabel = "Execution error";
    } else {
      statusTone = "fail";
      statusLabel = "Tests still failing";
    }
  }

  return {
    title: challenge.title,
    language: challenge.language,
    symptom: challenge.symptom,
    hiddenRegressionLabel,
    solutionUnlocked,
    displayedReferenceFix,
    displayedRootCause,
    visiblePassSummary,
    hiddenPassSummary,
    statusTone,
    statusLabel,
  };
}

export interface DebugLabCardProps {
  challenge: SanitizedDebugLabChallenge;
  grade?: DebugLabGradeResult | null | undefined;
  isSubmitting?: boolean | undefined;
  onSubmitPatch?: ((code: string, hypothesis?: string) => void) | undefined;
  onRequestRevealFix?: (() => void) | undefined;
}

export const DebugLabCard: React.FC<DebugLabCardProps> = ({
  challenge,
  grade = null,
  isSubmitting = false,
  onSubmitPatch,
  onRequestRevealFix,
}) => {
  const [code, setCode] = useState<string>(challenge.buggyCode);
  const [hypothesis, setHypothesis] = useState<string>("");
  const [revealedHintCount, setRevealedHintCount] = useState<number>(0);
  const [confirmingReveal, setConfirmingReveal] = useState<boolean>(false);
  const [fixOpen, setFixOpen] = useState<boolean>(true);

  const vm = buildDebugLabCardViewModel(challenge, grade);
  const ready = canSubmitDebugPatch(code, isSubmitting);
  const hints = challenge.hints ?? [];

  const handleSubmit = () => {
    if (!ready) return;
    const trimmedHypothesis = hypothesis.trim();
    onSubmitPatch?.(
      normalizeCodingLineEndings(code),
      trimmedHypothesis.length > 0 ? trimmedHypothesis : undefined
    );
  };

  return (
    <section
      data-testid="debug-lab-card"
      data-challenge-id={challenge.id}
      className="my-2 rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-base,#ffffff)] p-4 text-[13px] text-[var(--text-strong,#161616)] shadow-sm"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-800">
            <Bug size={14} strokeWidth={2} aria-hidden="true" />
          </span>
          <h3 className="truncate font-serif text-[15px] font-semibold tracking-tight text-[var(--text-strong,#161616)]">
            {vm.title}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            data-testid="debug-card-language"
            className="inline-flex items-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#f5f5f5)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-weak,#525252)]"
          >
            {vm.language}
          </span>
          {vm.hiddenRegressionLabel && (
            <span
              data-testid="debug-card-hidden-count"
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-0.5 text-[11px] tabular-nums text-[var(--text-muted,#737373)]"
            >
              <ShieldCheck size={11} aria-hidden="true" />
              <span>{vm.hiddenRegressionLabel}</span>
            </span>
          )}
        </div>
      </div>

      {/* Symptom Banner */}
      <div
        data-testid="debug-symptom-banner"
        className="mt-3 rounded-xl border border-amber-200/80 bg-amber-50/60 px-3 py-2.5 text-[12.5px] leading-relaxed text-[var(--text-strong,#161616)]"
      >
        <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-wide text-amber-800">
          Reported Symptom
        </div>
        <div className="whitespace-pre-wrap">
          <ExerciseText text={vm.symptom} />
        </div>
      </div>

      {/* Hints */}
      {hints.length > 0 && (
        <div
          data-testid="debug-hints-section"
          className="mt-3 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 py-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium tabular-nums text-[var(--text-weak,#525252)]">
              <Lightbulb size={13} strokeWidth={2} aria-hidden="true" />
              <span>
                Hints ({revealedHintCount}/{hints.length})
              </span>
            </span>
            {revealedHintCount < hints.length && (
              <button
                type="button"
                data-testid="debug-hint-next-button"
                onClick={() => setRevealedHintCount((c) => Math.min(hints.length, c + 1))}
                className="cursor-pointer rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:bg-neutral-100"
              >
                {revealedHintCount === 0 ? "Show hint" : "Next hint"}
              </button>
            )}
          </div>
          {revealedHintCount > 0 && (
            <ol className="mt-2 list-decimal space-y-1 pl-4 text-[12px] text-[var(--text-weak,#404040)]">
              {hints.slice(0, revealedHintCount).map((hint, idx) => (
                <li key={idx}>
                  <ExerciseText text={hint} />
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {/* Patch Editor */}
      <div className="mt-3">
        <label
          htmlFor={`debug-editor-${challenge.id}`}
          className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted,#737373)]"
        >
          Patch buggy snippet ({vm.language})
        </label>
        <textarea
          id={`debug-editor-${challenge.id}`}
          data-testid="debug-editor-textarea"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          spellCheck={false}
          rows={9}
          className="w-full rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-raised,#fafafa)] p-3 font-mono text-[12px] leading-relaxed text-[var(--text-strong,#161616)] focus:border-neutral-400 focus:outline-none"
        />
        <input
          type="text"
          data-testid="debug-hypothesis-input"
          value={hypothesis}
          onChange={(e) => setHypothesis(e.target.value)}
          placeholder="Optional: briefly state the root cause you found..."
          className="mt-2 w-full rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-3 py-1.5 text-[12px] text-[var(--text-strong,#161616)] placeholder:text-[var(--text-muted,#737373)] focus:border-neutral-400 focus:outline-none"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-[11px] tabular-nums text-[var(--text-muted,#737373)]">
            {grade ? `Attempt ${grade.attemptNumber}` : "Runs visible + hidden regression tests"}
          </span>
          <button
            type="button"
            data-testid="debug-submit-button"
            disabled={!ready}
            onClick={handleSubmit}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-neutral-900 px-3.5 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Play size={12} strokeWidth={2.2} aria-hidden="true" />
            <span>{isSubmitting ? "Running regression tests…" : "Run & Grade Patch"}</span>
          </button>
        </div>
      </div>

      {/* Grading Panel */}
      {grade && vm.statusLabel && (
        <div
          data-testid="debug-result-panel"
          data-status={vm.statusTone}
          className="mt-4 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-raised,#fafafa)] p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {vm.statusTone === "pass" ? (
                <CheckCircle2 size={15} className="text-emerald-700" aria-hidden="true" />
              ) : vm.statusTone === "fail" ? (
                <XCircle size={15} className="text-rose-700" aria-hidden="true" />
              ) : (
                <AlertTriangle size={15} className="text-amber-700" aria-hidden="true" />
              )}
              <span
                data-testid="debug-result-badge"
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  vm.statusTone === "pass"
                    ? "bg-emerald-100 text-emerald-800"
                    : vm.statusTone === "fail"
                      ? "bg-rose-100 text-rose-800"
                      : "bg-amber-100 text-amber-800"
                }`}
              >
                {vm.statusLabel}
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11.5px] font-medium tabular-nums text-[var(--text-weak,#525252)]">
              {vm.visiblePassSummary && <span>{vm.visiblePassSummary}</span>}
              {vm.hiddenPassSummary && <span>· {vm.hiddenPassSummary}</span>}
            </div>
          </div>

          {grade.caseResults.length > 0 && (
            <ul className="mt-2.5 space-y-1.5">
              {grade.caseResults.map((c) => (
                <li
                  key={c.id}
                  data-testid={`debug-case-${c.id}`}
                  className="flex flex-col gap-0.5 rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.06))] bg-[var(--surface-base,#ffffff)] px-2.5 py-1.5 text-[12px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium">
                      {c.passed ? (
                        <CheckCircle2 size={13} className="text-emerald-700" aria-hidden="true" />
                      ) : (
                        <XCircle size={13} className="text-rose-700" aria-hidden="true" />
                      )}
                      <span>{c.name}</span>
                    </span>
                    {c.hidden && (
                      <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] text-neutral-500">
                        Hidden regression
                      </span>
                    )}
                  </div>
                  {!c.hidden && c.error && (
                    <p className="pl-5 font-mono text-[11px] text-rose-700">{c.error}</p>
                  )}
                </li>
              ))}
            </ul>
          )}

          {grade.diagnostics.length > 0 && (
            <div data-testid="debug-diagnostics-list" className="mt-2.5 space-y-1">
              {grade.diagnostics.map((d, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11.5px] text-amber-900"
                >
                  <span className="font-semibold uppercase">{d.severity}</span>
                  {` (line ${d.line}, col ${d.column})`}: {d.message}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Reference Fix Reveal Panel */}
      <div
        data-testid="debug-solution-panel"
        className="mt-3 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] pt-2.5"
      >
        {vm.solutionUnlocked && vm.displayedReferenceFix ? (
          <div>
            <button
              type="button"
              data-testid="debug-solution-toggle"
              aria-expanded={fixOpen}
              onClick={() => setFixOpen((prev) => !prev)}
              className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] font-medium text-[var(--text-weak,#525252)] hover:text-[var(--text-strong,#161616)]"
            >
              {fixOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <Eye size={13} aria-hidden="true" />
              <span>Reference fix &amp; root cause</span>
            </button>
            {fixOpen && (
              <div data-testid="debug-solution-body" className="mt-2 space-y-2">
                {vm.displayedRootCause && (
                  <p className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-[12px] text-emerald-950">
                    <span className="font-semibold">Root cause: </span>
                    {vm.displayedRootCause}
                  </p>
                )}
                <pre className="overflow-auto rounded-xl bg-neutral-900 p-3 font-mono text-[12px] text-neutral-100">
                  {vm.displayedReferenceFix}
                </pre>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11.5px] text-[var(--text-muted,#737373)]">
              Reference fix stays hidden until all tests pass or you reveal it.
            </span>
            {onRequestRevealFix &&
              (confirmingReveal ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="debug-reveal-confirm"
                    onClick={() => {
                      setConfirmingReveal(false);
                      onRequestRevealFix();
                    }}
                    className="cursor-pointer rounded-full bg-neutral-900 px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-neutral-800"
                  >
                    Confirm reveal
                  </button>
                  <button
                    type="button"
                    data-testid="debug-reveal-cancel"
                    onClick={() => setConfirmingReveal(false)}
                    className="cursor-pointer rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[11px] text-[var(--text-weak,#525252)] hover:bg-neutral-100"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid="debug-reveal-request"
                  onClick={() => setConfirmingReveal(true)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-weak,#525252)] hover:bg-neutral-100 hover:text-[var(--text-strong,#161616)]"
                >
                  <Eye size={11} aria-hidden="true" />
                  <span>Reveal fix</span>
                </button>
              ))}
          </div>
        )}
      </div>
    </section>
  );
};
