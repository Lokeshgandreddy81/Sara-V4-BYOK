import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Eye,
  Lightbulb,
  Play,
  Terminal,
  XCircle,
  AlertTriangle,
} from "lucide-react";
import {
  isCodingAnswerReady,
  normalizeCodingLineEndings,
  type CodingGradeResult,
  type CodingTestResult,
  type SanitizedCodingChallenge,
} from "@charan-interiors/contracts";
import { ExerciseText } from "../TextWithCodeBlocks";

export { isCodingAnswerReady, normalizeCodingLineEndings };

/**
 * Badge label and tone matching LearnHarness `plugins/coding-questions/src/result-view.ts`.
 */
export function getCodingResultBadge(result: Pick<CodingTestResult, "status">): {
  label: string;
  tone: "pass" | "fail" | "error";
} {
  if (result.status === "passed") {
    return { label: "Tests passed", tone: "pass" };
  }
  if (result.status === "failed") {
    return { label: "Tests failed", tone: "fail" };
  }
  return { label: "Could not run tests", tone: "error" };
}

/**
 * Solution-reveal gate: referenceSolution is only displayable when explicitly revealed
 * or all tests have passed (matches LearnHarness `contract.ts` + `solution-view.ts`).
 */
export function canRevealReferenceSolution(
  challenge: Pick<SanitizedCodingChallenge, "solutionRevealed">,
  grade?: Pick<CodingGradeResult, "passed" | "solutionRevealed"> | null
): boolean {
  return Boolean(challenge.solutionRevealed || grade?.passed || grade?.solutionRevealed);
}

/**
 * Resolve the reference solution text only when the reveal gate is satisfied.
 */
export function resolveDisplayedSolution(
  challenge: Pick<SanitizedCodingChallenge, "solutionRevealed" | "referenceSolution">,
  grade?: Pick<CodingGradeResult, "passed" | "solutionRevealed" | "referenceSolution"> | null
): string | undefined {
  if (!canRevealReferenceSolution(challenge, grade)) {
    return undefined;
  }
  return grade?.referenceSolution ?? challenge.referenceSolution;
}

export interface CodingChallengeCardProps {
  challenge: SanitizedCodingChallenge;
  grade?: CodingGradeResult | null | undefined;
  isSubmitting?: boolean | undefined;
  initialOutputOpen?: boolean | undefined;
  initialSolutionOpen?: boolean | undefined;
  onSubmitCode?: ((code: string) => void) | undefined;
  onRequestRevealSolution?: (() => void) | undefined;
}

export const CodingChallengeCard: React.FC<CodingChallengeCardProps> = ({
  challenge,
  grade = null,
  isSubmitting = false,
  initialOutputOpen = false,
  initialSolutionOpen = false,
  onSubmitCode,
  onRequestRevealSolution,
}) => {
  const [code, setCode] = useState<string>(challenge.starterCode ?? "");
  const [revealedHintCount, setRevealedHintCount] = useState<number>(0);
  const [outputOpen, setOutputOpen] = useState<boolean>(initialOutputOpen);
  const [solutionOpen, setSolutionOpen] = useState<boolean>(initialSolutionOpen);
  const [confirmingReveal, setConfirmingReveal] = useState<boolean>(false);

  const ready = isCodingAnswerReady(code);
  const hints = challenge.hints ?? [];
  const totalHints = hints.length;
  const solutionAllowed = canRevealReferenceSolution(challenge, grade);
  const prevSolutionAllowedRef = useRef<boolean>(solutionAllowed);
  useEffect(() => {
    if (!prevSolutionAllowedRef.current && solutionAllowed) {
      setSolutionOpen(true);
    }
    prevSolutionAllowedRef.current = solutionAllowed;
  }, [solutionAllowed]);
  const displayedSolution = resolveDisplayedSolution(challenge, grade);
  const testResult = grade?.testResult ?? null;
  const resultBadge = testResult ? getCodingResultBadge(testResult) : null;

  const handleRunSubmit = () => {
    if (!ready || isSubmitting) return;
    onSubmitCode?.(normalizeCodingLineEndings(code));
  };

  return (
    <section
      data-testid="coding-challenge-card"
      data-challenge-id={challenge.id}
      className="my-2 rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-base,#ffffff)] p-4 text-[13px] text-[var(--text-strong,#161616)] shadow-sm"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-neutral-700">
            <Code2 size={14} strokeWidth={2} aria-hidden="true" />
          </span>
          <h3 className="truncate text-[14px] font-semibold tracking-tight text-[var(--text-strong,#161616)]">
            {challenge.title}
          </h3>
        </div>
        <div className="flex items-center gap-1.5">
          <span
            data-testid="coding-card-language"
            className="inline-flex items-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#f5f5f5)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-weak,#525252)]"
          >
            {challenge.language}
          </span>
          {challenge.hiddenTestCount > 0 && (
            <span
              data-testid="coding-card-hidden-count"
              className="inline-flex items-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-white px-2 py-0.5 text-[11px] text-[var(--text-muted,#737373)]"
            >
              +{challenge.hiddenTestCount} hidden
            </span>
          )}
        </div>
      </div>

      {/* Problem statement */}
      <div className="mt-3 whitespace-pre-wrap leading-relaxed text-[var(--text-strong,#161616)]">
        <ExerciseText text={challenge.prompt} />
      </div>

      {/* Progressive Hints */}
      {totalHints > 0 && (
        <div
          data-testid="coding-hints-section"
          className="mt-3 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 py-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-weak,#525252)]">
              <Lightbulb size={13} strokeWidth={2} aria-hidden="true" />
              <span>
                Hints ({revealedHintCount}/{totalHints})
              </span>
            </span>
            {revealedHintCount < totalHints && (
              <button
                type="button"
                data-testid="coding-hint-next-button"
                onClick={() => setRevealedHintCount((c) => Math.min(totalHints, c + 1))}
                className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:bg-neutral-100 cursor-pointer"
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

      {/* Code Editor */}
      <div className="mt-3">
        <label
          htmlFor={`coding-editor-${challenge.id}`}
          className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted,#737373)]"
        >
          Your solution ({challenge.language})
        </label>
        <textarea
          id={`coding-editor-${challenge.id}`}
          data-testid="coding-editor-textarea"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          spellCheck={false}
          rows={8}
          placeholder={`Write your ${challenge.language} solution here...`}
          className="w-full rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-raised,#fafafa)] p-3 font-mono text-[12px] leading-relaxed text-[var(--text-strong,#161616)] focus:border-neutral-400 focus:outline-none"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-[11px] text-[var(--text-muted,#737373)]">
            {grade ? `Attempt ${grade.attemptNumber}` : "Sandboxed execution · 30s timeout"}
          </span>
          <button
            type="button"
            data-testid="coding-submit-button"
            disabled={!ready || isSubmitting}
            onClick={handleRunSubmit}
            className="inline-flex items-center gap-1.5 rounded-full bg-neutral-900 px-3.5 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <Play size={12} strokeWidth={2.2} aria-hidden="true" />
            <span>{isSubmitting ? "Running tests…" : "Run & Submit"}</span>
          </button>
        </div>
      </div>

      {/* Test Result Panel */}
      {grade && testResult && resultBadge && (
        <div
          data-testid="coding-result-panel"
          data-status={testResult.status}
          className="mt-4 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-raised,#fafafa)] p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {resultBadge.tone === "pass" ? (
                <CheckCircle2 size={15} className="text-emerald-700" aria-hidden="true" />
              ) : resultBadge.tone === "fail" ? (
                <XCircle size={15} className="text-rose-700" aria-hidden="true" />
              ) : (
                <AlertTriangle size={15} className="text-amber-700" aria-hidden="true" />
              )}
              <span
                data-testid="coding-result-badge"
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  resultBadge.tone === "pass"
                    ? "bg-emerald-100 text-emerald-800"
                    : resultBadge.tone === "fail"
                      ? "bg-rose-100 text-rose-800"
                      : "bg-amber-100 text-amber-800"
                }`}
              >
                {resultBadge.label}
              </span>
            </div>
            <span
              data-testid="coding-result-counts"
              className="text-[12px] font-medium text-[var(--text-weak,#525252)]"
            >
              {grade.passedCount}/{grade.totalCount} passed
            </span>
          </div>

          {/* Per-case results */}
          {grade.caseResults.length > 0 && (
            <ul className="mt-2.5 space-y-1.5">
              {grade.caseResults.map((c) => (
                <li
                  key={c.id}
                  data-testid={`coding-case-${c.id}`}
                  className="flex flex-col gap-0.5 rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.06))] bg-white px-2.5 py-1.5 text-[12px]"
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
                        Hidden
                      </span>
                    )}
                  </div>
                  {c.error && <p className="pl-5 font-mono text-[11px] text-rose-700">{c.error}</p>}
                </li>
              ))}
            </ul>
          )}

          {/* Diagnostics */}
          {grade.diagnostics.length > 0 && (
            <div data-testid="coding-diagnostics-list" className="mt-2.5 space-y-1">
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

          {/* Tucked Test Output Disclosure (matches LearnHarness result-view.ts) */}
          {(testResult.stdout || testResult.stderr || testResult.message) && (
            <div className="mt-2.5 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] pt-2">
              <button
                type="button"
                data-testid="coding-output-toggle"
                aria-expanded={outputOpen}
                onClick={() => setOutputOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-weak,#525252)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
              >
                {outputOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <Terminal size={12} aria-hidden="true" />
                <span>Test output</span>
              </button>
              {outputOpen && (
                <div data-testid="coding-output-body" className="mt-2 space-y-2">
                  {testResult.message && (
                    <p className="text-[11.5px] text-amber-800">{testResult.message}</p>
                  )}
                  {testResult.stdout && (
                    <pre className="max-h-48 overflow-auto rounded-lg bg-neutral-900 p-2.5 font-mono text-[11px] text-neutral-100">
                      {testResult.stdout}
                    </pre>
                  )}
                  {testResult.stdoutTruncated && (
                    <p className="text-[11px] text-amber-700">Stdout truncated at 64 KiB.</p>
                  )}
                  {testResult.stderr && (
                    <pre className="max-h-48 overflow-auto rounded-lg bg-rose-950 p-2.5 font-mono text-[11px] text-rose-100">
                      {testResult.stderr}
                    </pre>
                  )}
                  {testResult.stderrTruncated && (
                    <p className="text-[11px] text-amber-700">Stderr truncated at 64 KiB.</p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Solution Reveal Panel (matches LearnHarness solution-view.ts) */}
      <div
        data-testid="coding-solution-panel"
        className="mt-3 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] pt-2.5"
      >
        {solutionAllowed && displayedSolution ? (
          <div>
            <button
              type="button"
              data-testid="coding-solution-toggle"
              aria-expanded={solutionOpen}
              onClick={() => setSolutionOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-weak,#525252)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
            >
              {solutionOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <Eye size={13} aria-hidden="true" />
              <span>Model solution</span>
            </button>
            {solutionOpen && (
              <pre
                data-testid="coding-solution-body"
                className="mt-2 overflow-auto rounded-xl bg-neutral-900 p-3 font-mono text-[12px] text-neutral-100"
              >
                {displayedSolution}
              </pre>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11.5px] text-[var(--text-muted,#737373)]">
              Model solution unlocks after passing all tests or explicit reveal.
            </span>
            {onRequestRevealSolution &&
              (confirmingReveal ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="coding-reveal-confirm"
                    onClick={() => {
                      setConfirmingReveal(false);
                      onRequestRevealSolution();
                    }}
                    className="rounded-full bg-neutral-900 px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-neutral-800 cursor-pointer"
                  >
                    Confirm reveal
                  </button>
                  <button
                    type="button"
                    data-testid="coding-reveal-cancel"
                    onClick={() => setConfirmingReveal(false)}
                    className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-white px-2.5 py-0.5 text-[11px] text-[var(--text-weak,#525252)] hover:bg-neutral-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid="coding-reveal-request"
                  onClick={() => setConfirmingReveal(true)}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-weak,#525252)] hover:bg-neutral-100 hover:text-[var(--text-strong,#161616)] cursor-pointer"
                >
                  <Eye size={11} aria-hidden="true" />
                  <span>Reveal model solution</span>
                </button>
              ))}
          </div>
        )}
      </div>
    </section>
  );
};
