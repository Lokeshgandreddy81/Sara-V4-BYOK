import React, { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  Minus,
  Play,
  RotateCcw,
  X,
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

export interface DiffLine {
  kind: "same" | "remove" | "add";
  text: string;
}

/**
 * Compact LCS line-level diff between the original buggy snippet and the reference fix.
 * Caps matrix work on very large snippets by falling back to a simple block replace.
 */
export function computeLineDiff(before: string, after: string): DiffLine[] {
  const a = normalizeCodingLineEndings(before).split("\n");
  const b = normalizeCodingLineEndings(after).split("\n");
  const n = a.length;
  const m = b.length;

  if (n * m > 12_000) {
    return [
      ...a.map((text): DiffLine => ({ kind: "remove", text })),
      ...b.map((text): DiffLine => ({ kind: "add", text })),
    ];
  }

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] =
        a[i] === b[j]
          ? (dp[i + 1]![j + 1] ?? 0) + 1
          : Math.max(dp[i + 1]![j] ?? 0, dp[i]![j + 1] ?? 0);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ kind: "same", text: a[i]! });
      i++;
      j++;
    } else if ((dp[i + 1]![j] ?? 0) >= (dp[i]![j + 1] ?? 0)) {
      out.push({ kind: "remove", text: a[i]! });
      i++;
    } else {
      out.push({ kind: "add", text: b[j]! });
      j++;
    }
  }
  while (i < n) out.push({ kind: "remove", text: a[i++]! });
  while (j < m) out.push({ kind: "add", text: b[j++]! });
  return out;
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

// Beats `.exercise-text code:not(pre code)` specificity cleanly without !important.
const CALM_INLINE_CODE =
  "[&_.exercise-text_code:not(pre_code)]:font-normal [&_.exercise-text_code:not(pre_code)]:text-[11.5px] [&_.exercise-text_code:not(pre_code)]:px-1.5 [&_.exercise-text_code:not(pre_code)]:py-[1px] [&_.exercise-text_code:not(pre_code)]:rounded-[4px] [&_.exercise-text_code:not(pre_code)]:bg-[color-mix(in_srgb,var(--text-strong,#161616)_6%,transparent)]";

/**
 * Open-canvas, theme-safe `/debug` challenge card.
 * Features a line-numbered soft monospace editor (with diagnostic line highlights,
 * Tab indent, and ⌘↵ submit), a single unified footer, proportional test meter,
 * and a line-level Diff/Fix toggle with 1-click Copy once unlocked.
 */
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
  const [solutionView, setSolutionView] = useState<"diff" | "fix">("diff");
  const [copiedFix, setCopiedFix] = useState<boolean>(false);

  const vm = buildDebugLabCardViewModel(challenge, grade);
  const ready = canSubmitDebugPatch(code, isSubmitting);
  const hints = challenge.hints ?? [];
  const isDirty = normalizeCodingLineEndings(code) !== normalizeCodingLineEndings(challenge.buggyCode);
  const lines = useMemo(() => code.split("\n"), [code]);
  const lineCount = Math.max(1, lines.length);
  const isPassed = vm.statusTone === "pass";

  const diagnosticLines = useMemo(() => {
    const map = new Map<number, "error" | "warning">();
    for (const d of grade?.diagnostics ?? []) {
      const prev = map.get(d.line);
      if (d.severity === "error" || !prev) {
        map.set(d.line, d.severity === "error" ? "error" : "warning");
      }
    }
    return map;
  }, [grade?.diagnostics]);

  const diffLines = useMemo(() => {
    if (!vm.solutionUnlocked || !vm.displayedReferenceFix) return [];
    return computeLineDiff(challenge.buggyCode, vm.displayedReferenceFix);
  }, [challenge.buggyCode, vm.displayedReferenceFix, vm.solutionUnlocked]);

  const hasDiffChanges = diffLines.some((l) => l.kind !== "same");

  const handleSubmit = () => {
    if (!ready) return;
    const trimmedHypothesis = hypothesis.trim();
    onSubmitPatch?.(
      normalizeCodingLineEndings(code),
      trimmedHypothesis.length > 0 ? trimmedHypothesis : undefined
    );
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      handleSubmit();
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const next = `${code.slice(0, start)}  ${code.slice(end)}`;
      setCode(next);
      requestAnimationFrame(() => {
        target.selectionStart = start + 2;
        target.selectionEnd = start + 2;
      });
    }
  };

  const handleCopyFix = () => {
    if (!vm.displayedReferenceFix) return;
    navigator.clipboard?.writeText(vm.displayedReferenceFix).catch(() => {});
    setCopiedFix(true);
    window.setTimeout(() => setCopiedFix(false), 1500);
  };

  const statusToneText =
    vm.statusTone === "pass"
      ? "text-[var(--sara-emerald-text,#047857)]"
      : vm.statusTone === "fail"
        ? "text-[var(--sara-rose-text,#be123c)]"
        : "text-[var(--sara-amber-text,#b45309)]";

  const statusToneDot =
    vm.statusTone === "pass"
      ? "bg-[var(--sara-emerald-text,#059669)]"
      : vm.statusTone === "fail"
        ? "bg-[var(--sara-rose-text,#e11d48)]"
        : "bg-[var(--sara-amber-text,#d97706)]";

  const totalTests = grade?.totalCount ?? 0;
  const passPct = totalTests > 0 ? Math.round(((grade?.passedCount ?? 0) / totalTests) * 100) : 0;

  return (
    <section
      data-testid="debug-lab-card"
      data-challenge-id={challenge.id}
      className="mt-2.5 rounded-[16px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[color-mix(in_srgb,var(--surface-raised,#f7f8fa)_52%,var(--theme-bg-canvas,#fbfcfe))] p-5 sm:p-6"
    >
      {/* Quiet top meta row */}
      <header className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--text-muted,#666c75)]">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-weak,#52525b)]">
            <span
              className="size-1.5 rounded-full bg-[var(--sara-amber-text,#d97706)] opacity-85"
              aria-hidden="true"
            />
            Debug
          </span>
          <span aria-hidden="true" className="opacity-35">
            ·
          </span>
          <span data-testid="debug-card-language" className="font-medium">
            {vm.language}
          </span>
        </div>
        {vm.hiddenRegressionLabel && (
          <span data-testid="debug-card-hidden-count" className="tabular-nums text-[11px]">
            {vm.hiddenRegressionLabel}
          </span>
        )}
      </header>

      {/* Editorial serif title */}
      <h3 className="m-0 font-serif text-[22px] font-medium leading-[1.24] tracking-[-0.015em] text-[var(--text-strong,#161616)]">
        {vm.title}
      </h3>

      {/* Symptom — calm quote rail directly on canvas */}
      <div
        data-testid="debug-symptom-banner"
        className="mt-3.5 border-l-2 border-[var(--sara-amber-stroke,rgba(217,119,6,0.48))] py-0.5 pl-3.5"
      >
        <div className="mb-0.5 text-[11px] font-medium text-[var(--sara-amber-text,#b45309)]">
          Reported symptom
        </div>
        <div
          className={`whitespace-pre-wrap text-[12.5px] leading-[1.58] text-[var(--text-weak,#52525b)] ${CALM_INLINE_CODE}`}
        >
          <ExerciseText text={vm.symptom} />
        </div>
      </div>

      {/* Patch editor with locked line-number gutter */}
      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted,#666c75)]">
          <div className="flex items-center gap-2.5">
            <label htmlFor={`debug-editor-${challenge.id}`} className="font-medium">
              {isPassed ? "Submitted patch" : "Patch snippet"}
            </label>
            {isDirty && !isPassed && (
              <button
                type="button"
                data-testid="debug-reset-button"
                onClick={() => setCode(challenge.buggyCode)}
                className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[11px] text-[var(--text-muted,#666c75)] transition-colors hover:text-[var(--text-strong,#161616)]"
              >
                <RotateCcw size={10.5} aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
          <span className="tabular-nums">
            {grade ? `Attempt ${grade.attemptNumber}` : "Visible + hidden tests"}
          </span>
        </div>

        <div className="flex max-h-[340px] overflow-auto rounded-[12px] border border-transparent bg-[color-mix(in_srgb,var(--text-strong,#161616)_4%,transparent)] transition-colors focus-within:border-[color-mix(in_srgb,var(--text-strong,#161616)_16%,transparent)] focus-within:bg-[var(--surface-base,#ffffff)]">
          {/* Non-selectable line number gutter */}
          <div
            aria-hidden="true"
            className="select-none py-3.5 pl-3 pr-2.5 text-right font-mono text-[11px] leading-[20px] tabular-nums text-[color-mix(in_srgb,var(--text-muted,#666c75)_65%,transparent)]"
          >
            {Array.from({ length: lineCount }, (_, idx) => {
              const ln = idx + 1;
              const sev = diagnosticLines.get(ln);
              return (
                <div
                  key={ln}
                  className={
                    sev === "error"
                      ? "font-semibold text-[var(--sara-rose-text,#be123c)]"
                      : sev === "warning"
                        ? "font-semibold text-[var(--sara-amber-text,#b45309)]"
                        : undefined
                  }
                >
                  {ln}
                </div>
              );
            })}
          </div>

          <textarea
            id={`debug-editor-${challenge.id}`}
            data-testid="debug-editor-textarea"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={handleEditorKeyDown}
            spellCheck={false}
            wrap="off"
            rows={lineCount}
            className="min-w-0 flex-1 resize-none border-0 bg-transparent py-3.5 pl-1 pr-3.5 font-mono text-[12px] leading-[20px] text-[var(--text-strong,#161616)] outline-none"
          />
        </div>

        {/* Hairline optional hypothesis input — tucked away after pass if left blank */}
        {(!isPassed || hypothesis.trim().length > 0) && (
          <input
            type="text"
            data-testid="debug-hypothesis-input"
            value={hypothesis}
            onChange={(e) => setHypothesis(e.target.value)}
            placeholder="Optional: state the root cause you found…"
            className="mt-2.5 w-full border-0 border-b border-[var(--border-weak,rgba(0,0,0,0.09))] bg-transparent px-0.5 py-1.5 text-[12.5px] text-[var(--text-strong,#161616)] outline-none transition-colors placeholder:text-[var(--text-muted,#666c75)] focus:border-[color-mix(in_srgb,var(--text-strong,#161616)_36%,transparent)]"
          />
        )}

        {/* Single calm open footer: hints + reveal left, shortcut + primary/secondary action right */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5">
          <div
            className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-muted,#666c75)]"
            data-testid="debug-hints-section"
          >
            {hints.length > 0 && revealedHintCount < hints.length && !isPassed && (
              <button
                type="button"
                data-testid="debug-hint-next-button"
                onClick={() => setRevealedHintCount((c) => Math.min(hints.length, c + 1))}
                className="cursor-pointer border-0 bg-transparent p-0 tabular-nums text-[var(--text-muted,#666c75)] transition-colors hover:text-[var(--text-strong,#161616)]"
              >
                {revealedHintCount === 0
                  ? `Show hint (0/${hints.length})`
                  : `Next hint (${revealedHintCount}/${hints.length})`}
              </button>
            )}
            {hints.length > 0 && revealedHintCount >= hints.length && (
              <span className="tabular-nums">
                Hints ({revealedHintCount}/{hints.length})
              </span>
            )}

            {!vm.solutionUnlocked && onRequestRevealFix && (
              <>
                {hints.length > 0 && (
                  <span aria-hidden="true" className="opacity-40">
                    ·
                  </span>
                )}
                {confirmingReveal ? (
                  <span className="inline-flex items-center gap-2 text-[11.5px]">
                    <button
                      type="button"
                      data-testid="debug-reveal-confirm"
                      onClick={() => {
                        setConfirmingReveal(false);
                        onRequestRevealFix();
                      }}
                      className="cursor-pointer rounded-full border-0 bg-[var(--text-strong,#161616)] px-2.5 py-0.5 font-medium text-[var(--surface-base,#ffffff)] hover:opacity-88"
                    >
                      Reveal
                    </button>
                    <button
                      type="button"
                      data-testid="debug-reveal-cancel"
                      onClick={() => setConfirmingReveal(false)}
                      className="cursor-pointer border-0 bg-transparent p-0 text-[var(--text-muted,#666c75)] hover:text-[var(--text-strong,#161616)]"
                    >
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    data-testid="debug-reveal-request"
                    onClick={() => setConfirmingReveal(true)}
                    className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[12px] text-[var(--text-muted,#666c75)] transition-colors hover:text-[var(--text-strong,#161616)]"
                  >
                    <Eye size={11.5} aria-hidden="true" />
                    <span>Reveal fix</span>
                  </button>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {!isPassed && (
              <span className="hidden text-[11px] tabular-nums text-[color-mix(in_srgb,var(--text-muted,#666c75)_72%,transparent)] sm:inline">
                ⌘↵
              </span>
            )}
            <button
              type="button"
              data-testid="debug-submit-button"
              disabled={!ready}
              onClick={handleSubmit}
              className={
                isPassed
                  ? "inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-transparent px-3.5 py-1 text-[11.5px] font-medium text-[var(--text-weak,#52525b)] transition-colors hover:text-[var(--text-strong,#161616)] disabled:cursor-not-allowed disabled:opacity-40"
                  : "inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 bg-[var(--text-strong,#161616)] px-4 py-1.5 text-[12px] font-medium text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-88 disabled:cursor-not-allowed disabled:opacity-40"
              }
            >
              <Play size={11} strokeWidth={2.2} aria-hidden="true" />
              <span>{isSubmitting ? "Running tests…" : isPassed ? "Re-run" : "Run & grade"}</span>
            </button>
          </div>
        </div>

        {/* Revealed hints — clean borderless list */}
        {revealedHintCount > 0 && (
          <ol
            className={`m-0 mt-3 list-decimal space-y-1 border-l-2 border-[var(--border-weak,rgba(0,0,0,0.12))] py-0.5 pl-6 text-[12px] leading-[1.52] text-[var(--text-muted,#666c75)] ${CALM_INLINE_CODE}`}
          >
            {hints.slice(0, revealedHintCount).map((hint, idx) => (
              <li key={idx}>
                <ExerciseText text={hint} />
              </li>
            ))}
          </ol>
        )}
      </div>

      {/* Grading Panel — open hairline section + thin proportional meter */}
      {grade && vm.statusLabel && (
        <div
          data-testid="debug-result-panel"
          data-status={vm.statusTone}
          className="mt-5 border-t border-[var(--border-weak,rgba(0,0,0,0.065))] pt-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <span
              data-testid="debug-result-badge"
              className={`inline-flex items-center gap-1.5 font-medium ${statusToneText}`}
            >
              <span className={`size-1.5 rounded-full ${statusToneDot}`} aria-hidden="true" />
              {vm.statusLabel}
            </span>
            <div className="flex items-center gap-1.5 text-[11.5px] tabular-nums text-[var(--text-muted,#666c75)]">
              {vm.visiblePassSummary && <span>{vm.visiblePassSummary}</span>}
              {vm.hiddenPassSummary && <span>· {vm.hiddenPassSummary}</span>}
            </div>
          </div>

          {/* Razor-thin proportional test bar */}
          {totalTests > 0 && (
            <div
              className="mt-2.5 h-[2.5px] w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--text-strong,#161616)_8%,transparent)]"
              aria-hidden="true"
            >
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  vm.statusTone === "pass"
                    ? "bg-[var(--sara-emerald-text,#059669)]"
                    : vm.statusTone === "fail"
                      ? "bg-[var(--sara-rose-text,#e11d48)]"
                      : "bg-[var(--sara-amber-text,#d97706)]"
                }`}
                style={{ width: `${passPct}%` }}
              />
            </div>
          )}

          {grade.caseResults.length > 0 && (
            <ul className="m-0 mt-3.5 list-none space-y-2 p-0">
              {grade.caseResults.map((c) => (
                <li key={c.id} data-testid={`debug-case-${c.id}`} className="text-[12.5px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-medium text-[var(--text-strong,#161616)]">
                      <span
                        aria-hidden="true"
                        className={`flex size-[16px] shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--text-strong,#161616)_5.5%,transparent)] ${
                          c.passed
                            ? "text-[var(--sara-emerald-text,#047857)]"
                            : "text-[var(--sara-rose-text,#be123c)]"
                        }`}
                      >
                        {c.passed ? (
                          <Check size={10} strokeWidth={2.6} />
                        ) : (
                          <X size={10} strokeWidth={2.6} />
                        )}
                      </span>
                      <span>{c.name}</span>
                    </span>
                    {c.hidden && (
                      <span className="text-[11px] text-[var(--text-muted,#666c75)]">Hidden</span>
                    )}
                  </div>
                  {!c.hidden && c.error && (
                    <p className="m-0 mt-0.5 pl-6 font-mono text-[11.5px] text-[var(--sara-rose-text,#be123c)]">
                      {c.error}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}

          {grade.diagnostics.length > 0 && (
            <div data-testid="debug-diagnostics-list" className="mt-3 space-y-1.5">
              {grade.diagnostics.map((d, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-2 border-l-2 border-[var(--sara-amber-stroke,rgba(217,119,6,0.45))] pl-3 text-[11.5px] text-[var(--sara-amber-text,#b45309)]"
                >
                  <Minus size={11} className="mt-[3px] shrink-0 opacity-70" aria-hidden="true" />
                  <span>
                    <span className="font-semibold uppercase">{d.severity}</span>
                    {` (L${d.line}:${d.column})`}: {d.message}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Reference Fix — only rendered as its own section once unlocked */}
      {vm.solutionUnlocked && vm.displayedReferenceFix && (
        <div
          data-testid="debug-solution-panel"
          className="mt-4 border-t border-[var(--border-weak,rgba(0,0,0,0.065))] pt-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              data-testid="debug-solution-toggle"
              aria-expanded={fixOpen}
              onClick={() => setFixOpen((prev) => !prev)}
              className="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[12px] font-medium text-[var(--text-weak,#52525b)] transition-colors hover:text-[var(--text-strong,#161616)]"
            >
              {fixOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <span>Reference fix</span>
            </button>

            {fixOpen && (
              <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted,#666c75)]">
                {hasDiffChanges && (
                  <div
                    role="tablist"
                    aria-label="Reference fix view"
                    className="inline-flex items-center rounded-full bg-[color-mix(in_srgb,var(--text-strong,#161616)_5%,transparent)] p-0.5"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={solutionView === "diff"}
                      data-testid="debug-view-diff"
                      onClick={() => setSolutionView("diff")}
                      className={`cursor-pointer rounded-full border-0 px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                        solutionView === "diff"
                          ? "bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
                          : "bg-transparent text-[var(--text-muted,#666c75)] hover:text-[var(--text-strong,#161616)]"
                      }`}
                    >
                      Diff
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={solutionView === "fix"}
                      data-testid="debug-view-fix"
                      onClick={() => setSolutionView("fix")}
                      className={`cursor-pointer rounded-full border-0 px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                        solutionView === "fix"
                          ? "bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
                          : "bg-transparent text-[var(--text-muted,#666c75)] hover:text-[var(--text-strong,#161616)]"
                      }`}
                    >
                      Fix
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  data-testid="debug-copy-fix"
                  onClick={handleCopyFix}
                  className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[11px] font-medium text-[var(--text-muted,#666c75)] transition-colors hover:text-[var(--text-strong,#161616)]"
                >
                  {copiedFix ? <Check size={11.5} /> : <Copy size={11.5} />}
                  <span>{copiedFix ? "Copied" : "Copy"}</span>
                </button>
              </div>
            )}
          </div>

          {fixOpen && (
            <div data-testid="debug-solution-body" className="mt-2.5 space-y-2.5">
              {vm.displayedRootCause && (
                <div
                  className={`m-0 border-l-2 border-[var(--sara-emerald-stroke,rgba(5,150,105,0.45))] py-0.5 pl-3 text-[12.5px] leading-[1.58] text-[var(--text-weak,#52525b)] ${CALM_INLINE_CODE}`}
                >
                  <span className="font-medium text-[var(--text-strong,#161616)]">
                    Root cause:{" "}
                  </span>
                  <ExerciseText text={vm.displayedRootCause} />
                </div>
              )}

              {solutionView === "diff" && hasDiffChanges ? (
                <div
                  data-testid="debug-diff-view"
                  className="overflow-auto rounded-[12px] bg-[color-mix(in_srgb,var(--text-strong,#161616)_4%,transparent)] py-2.5 font-mono text-[12px] leading-[20px]"
                >
                  {diffLines.map((line, idx) => (
                    <div
                      key={idx}
                      className={`flex gap-3 whitespace-pre px-3.5 ${
                        line.kind === "remove"
                          ? "bg-[color-mix(in_srgb,var(--sara-rose-text,#e11d48)_11%,transparent)] text-[var(--sara-rose-text,#be123c)]"
                          : line.kind === "add"
                            ? "bg-[color-mix(in_srgb,var(--sara-emerald-text,#059669)_12%,transparent)] text-[var(--sara-emerald-text,#047857)]"
                            : "text-[var(--text-weak,#52525b)]"
                      }`}
                    >
                      <span aria-hidden="true" className="w-2.5 shrink-0 select-none opacity-75">
                        {line.kind === "remove" ? "−" : line.kind === "add" ? "+" : " "}
                      </span>
                      <span className="min-w-0">{line.text || " "}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <pre className="m-0 overflow-auto rounded-[12px] bg-[color-mix(in_srgb,var(--text-strong,#161616)_4%,transparent)] p-3.5 font-mono text-[12px] leading-[20px] text-[var(--text-strong,#161616)]">
                  {vm.displayedReferenceFix}
                </pre>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
