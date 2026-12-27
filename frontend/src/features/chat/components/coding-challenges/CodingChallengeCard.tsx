import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Check,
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
import type {
  CodingChallengeDraft,
  CodingChallengeDraftPatch,
} from "../../state/codingChallengeDrafts";
import { ExerciseText } from "../TextWithCodeBlocks";

export { isCodingAnswerReady, normalizeCodingLineEndings };

const CODING_EDITOR_INDENT = "  ";

export interface CodingEditorKeyboardEdit {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

type CodingEditorKeyboardMode = "indentation" | "focus-navigation";
type CodingEditorKeyAction = "indent" | "outdent" | "newline" | "toggle-mode" | "native";

/** Keep the Tab behavior choice explicit so native focus navigation remains testable. */
// eslint-disable-next-line react-refresh/only-export-components
export function getCodingEditorKeyAction(
  mode: CodingEditorKeyboardMode,
  key: string,
  shiftKey = false
): CodingEditorKeyAction {
  if (key === "Escape") return "toggle-mode";
  if (key === "Tab") {
    if (mode === "focus-navigation") return "native";
    return shiftKey ? "outdent" : "indent";
  }
  if (key === "Enter") return "newline";
  return "native";
}

function getSelectedLineStarts(
  value: string,
  selectionStart: number,
  selectionEnd: number
): number[] {
  const firstLineStart = value.lastIndexOf("\n", selectionStart - 1) + 1;
  const lastSelectedPosition = selectionEnd > selectionStart ? selectionEnd - 1 : selectionStart;
  const lastLineStart = value.lastIndexOf("\n", lastSelectedPosition - 1) + 1;
  const lineStarts = [firstLineStart];

  let nextLineStart = value.indexOf("\n", firstLineStart) + 1;
  while (nextLineStart > 0 && nextLineStart <= lastLineStart) {
    lineStarts.push(nextLineStart);
    nextLineStart = value.indexOf("\n", nextLineStart) + 1;
  }

  return lineStarts;
}

/** Apply basic textarea indentation while keeping the user's selection in the edited code. */
// eslint-disable-next-line react-refresh/only-export-components
export function applyCodingEditorKey(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  key: string,
  shiftKey = false
): CodingEditorKeyboardEdit | null {
  if (key === "Enter") {
    const lineStart = value.lastIndexOf("\n", selectionStart - 1) + 1;
    const lineEnd = value.indexOf("\n", lineStart);
    const currentLine = value.slice(lineStart, lineEnd === -1 ? value.length : lineEnd);
    const leadingWhitespace = currentLine.match(/^[\t ]*/)?.[0] ?? "";
    const insertion = `\n${leadingWhitespace}`;
    return {
      value: `${value.slice(0, selectionStart)}${insertion}${value.slice(selectionEnd)}`,
      selectionStart: selectionStart + insertion.length,
      selectionEnd: selectionStart + insertion.length,
    };
  }

  if (key !== "Tab") return null;

  if (!shiftKey && selectionStart === selectionEnd) {
    return {
      value: `${value.slice(0, selectionStart)}${CODING_EDITOR_INDENT}${value.slice(selectionEnd)}`,
      selectionStart: selectionStart + CODING_EDITOR_INDENT.length,
      selectionEnd: selectionStart + CODING_EDITOR_INDENT.length,
    };
  }

  const lineStarts = getSelectedLineStarts(value, selectionStart, selectionEnd);
  if (!shiftKey) {
    let nextValue = value;
    for (const lineStart of [...lineStarts].reverse()) {
      nextValue = `${nextValue.slice(0, lineStart)}${CODING_EDITOR_INDENT}${nextValue.slice(lineStart)}`;
    }
    const startShift = lineStarts.filter((lineStart) => lineStart <= selectionStart).length;
    const endShift = lineStarts.filter((lineStart) => lineStart < selectionEnd).length;
    return {
      value: nextValue,
      selectionStart: selectionStart + startShift * CODING_EDITOR_INDENT.length,
      selectionEnd: selectionEnd + endShift * CODING_EDITOR_INDENT.length,
    };
  }

  const removals = lineStarts.flatMap((lineStart) => {
    const line = value.slice(lineStart);
    const indent = line.startsWith("\t") ? "\t" : (line.match(/^ {1,2}/)?.[0] ?? "");
    return indent ? [{ lineStart, length: indent.length }] : [];
  });
  let nextValue = value;
  for (const { lineStart, length } of [...removals].reverse()) {
    nextValue = `${nextValue.slice(0, lineStart)}${nextValue.slice(lineStart + length)}`;
  }

  const adjustOffset = (offset: number) =>
    offset -
    removals.reduce(
      (removed, { lineStart, length }) =>
        removed + Math.min(length, Math.max(0, offset - lineStart)),
      0
    );

  return {
    value: nextValue,
    selectionStart: adjustOffset(selectionStart),
    selectionEnd: adjustOffset(selectionEnd),
  };
}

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

export interface CodingLanguageOption {
  id: string;
  label: string;
}

export const CODING_LANGUAGE_OPTIONS: readonly CodingLanguageOption[] = [
  { id: "python", label: "Python" },
  { id: "cpp", label: "C++" },
  { id: "c", label: "C" },
  { id: "java", label: "Java" },
  { id: "javascript", label: "JavaScript" },
  { id: "html", label: "HTML" },
  { id: "css", label: "CSS" },
] as const;

export function normalizeCodingLanguage(language: string): string {
  const key = language.trim().toLowerCase();
  if (key === "py" || key === "python" || key === "python3") return "python";
  if (key === "cpp" || key === "c++" || key === "cc" || key === "cxx") return "cpp";
  if (key === "c") return "c";
  if (key === "java") return "java";
  if (key === "js" || key === "javascript" || key === "node" || key === "mjs" || key === "cjs") {
    return "javascript";
  }
  if (key === "html" || key === "htm") return "html";
  if (key === "css") return "css";
  if (key === "ts" || key === "typescript") return "typescript";
  return key || "javascript";
}

export function getCodingLanguageLabel(language: string): string {
  const normalized = normalizeCodingLanguage(language);
  const match = CODING_LANGUAGE_OPTIONS.find((opt) => opt.id === normalized);
  if (match) return match.label;
  if (normalized === "typescript") return "TypeScript";
  return language.trim() || "JavaScript";
}

export function isSandboxRunnableLanguage(language: string): boolean {
  const normalized = normalizeCodingLanguage(language);
  return normalized === "javascript" || normalized === "typescript";
}

export function shouldBypassSandboxForLanguage(
  challengeLanguage: string,
  selectedLanguage: string
): boolean {
  const base = normalizeCodingLanguage(challengeLanguage);
  const selected = normalizeCodingLanguage(selectedLanguage);
  return selected !== base && !isSandboxRunnableLanguage(selected);
}

const CodingLanguageDropdown: React.FC<{
  value: string;
  options: readonly CodingLanguageOption[];
  onChange: (next: string) => void;
  disabled?: boolean;
}> = ({ value, options, onChange, disabled = false }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopImmediatePropagation();
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const activeLabel = getCodingLanguageLabel(value);

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        data-testid="coding-card-language"
        data-language={value}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Select language: ${activeLabel}`}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex h-7 min-w-[108px] cursor-pointer items-center justify-between gap-2 rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-raised,#fafafa)] px-2.5 text-[11.5px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:border-[var(--text-muted,#808080)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--text-muted,#808080)] disabled:cursor-not-allowed disabled:opacity-55"
      >
        <span className="truncate">{activeLabel}</span>
        <ChevronDown
          size={12}
          aria-hidden="true"
          className={`shrink-0 text-[var(--text-muted,#808080)] transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          data-testid="coding-card-language-menu"
          aria-label="Select coding language"
          className="absolute right-0 top-[calc(100%+4px)] z-[120] min-w-[136px] overflow-hidden rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--theme-picker-bg,var(--surface-base,#ffffff))] p-0.5 shadow-[0_10px_28px_rgba(0,0,0,0.22)]"
        >
          {options.map((option) => {
            const isSelected = option.id === value;
            return (
              <button
                key={option.id}
                type="button"
                role="option"
                data-testid={`coding-lang-option-${option.id}`}
                aria-selected={isSelected}
                onClick={() => {
                  onChange(option.id);
                  setOpen(false);
                }}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-[2px] border-0 px-2.5 py-1.5 text-left text-[11.5px] transition-colors ${
                  isSelected
                    ? "bg-[var(--surface-inset,#f2f2f2)] font-medium text-[var(--text-strong,#161616)]"
                    : "bg-transparent font-normal text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--theme-picker-row-hover,var(--surface-raised))] hover:text-[var(--text-strong,#161616)]"
                }`}
              >
                <span>{option.label}</span>
                {isSelected && (
                  <Check
                    size={12}
                    strokeWidth={2}
                    aria-hidden="true"
                    className="shrink-0 text-[var(--text-strong,#161616)]"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export interface CodingChallengeCardProps {
  challenge: SanitizedCodingChallenge;
  grade?: CodingGradeResult | null | undefined;
  isSubmitting?: boolean | undefined;
  initialOutputOpen?: boolean | undefined;
  initialSolutionOpen?: boolean | undefined;
  draft?: CodingChallengeDraft | undefined;
  onDraftChange?: ((patch: CodingChallengeDraftPatch) => void) | undefined;
  workspacePresentation?: boolean | undefined;
  renderSections?: CodingChallengeCardSectionsRenderer | undefined;
  onSubmitCode?: ((code: string, language?: string) => void) | undefined;
  onRequestRevealSolution?: (() => void) | undefined;
}

export interface CodingChallengeCardSections {
  problemHeader: React.ReactNode;
  codeHeader: React.ReactNode;
  problemContent: React.ReactNode;
  codeContent: React.ReactNode;
}

export type CodingChallengeCardSectionsRenderer = (
  sections: CodingChallengeCardSections
) => React.ReactNode;

export const CodingChallengeCard: React.FC<CodingChallengeCardProps> = ({
  challenge,
  grade = null,
  isSubmitting = false,
  initialOutputOpen = false,
  initialSolutionOpen = false,
  draft,
  onDraftChange,
  workspacePresentation = false,
  renderSections,
  onSubmitCode,
  onRequestRevealSolution,
}) => {
  const initialLanguage = normalizeCodingLanguage(challenge.language);
  const [localDraft, setLocalDraft] = useState<CodingChallengeDraft>(() => ({
    code: challenge.starterCode ?? "",
    language: initialLanguage,
  }));
  const code = draft?.code ?? localDraft.code;
  const selectedLanguage = normalizeCodingLanguage(draft?.language ?? localDraft.language);
  const updateDraft = (patch: CodingChallengeDraftPatch) => {
    if (onDraftChange) {
      onDraftChange(patch);
      return;
    }
    setLocalDraft((previous) => ({ ...previous, ...patch }));
  };
  const [editorKeyboardMode, setEditorKeyboardMode] =
    useState<CodingEditorKeyboardMode>("indentation");
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const pendingEditorSelection = useRef<{
    start: number;
    end: number;
    direction: "forward" | "backward" | "none";
  } | null>(null);
  const [revealedHintCount, setRevealedHintCount] = useState<number>(0);
  const [outputOpen, setOutputOpen] = useState<boolean>(initialOutputOpen);
  const [solutionOpen, setSolutionOpen] = useState<boolean>(initialSolutionOpen);
  const [confirmingReveal, setConfirmingReveal] = useState<boolean>(false);

  useEffect(() => {
    if (draft) return;
    setLocalDraft((previous) => ({
      ...previous,
      language: normalizeCodingLanguage(challenge.language),
    }));
  }, [challenge.id, challenge.language, draft]);

  useLayoutEffect(() => {
    const selection = pendingEditorSelection.current;
    const editor = editorRef.current;
    if (!selection || !editor) return;
    editor.setSelectionRange(selection.start, selection.end, selection.direction);
    pendingEditorSelection.current = null;
  }, [code]);

  const languageOptions = useMemo<readonly CodingLanguageOption[]>(() => {
    if (CODING_LANGUAGE_OPTIONS.some((opt) => opt.id === initialLanguage)) {
      return CODING_LANGUAGE_OPTIONS;
    }
    return [
      { id: initialLanguage, label: getCodingLanguageLabel(challenge.language) },
      ...CODING_LANGUAGE_OPTIONS,
    ];
  }, [challenge.language, initialLanguage]);
  const selectedLanguageLabel = getCodingLanguageLabel(selectedLanguage);
  const bypassesSandbox = shouldBypassSandboxForLanguage(challenge.language, selectedLanguage);
  const editorKeyboardModeHint = workspacePresentation
    ? editorKeyboardMode === "indentation"
      ? "Tab indents · Shift+Tab outdents · Enter keeps indent · Esc changes mode."
      : "Tab moves between controls · Esc returns to indentation."
    : editorKeyboardMode === "indentation"
      ? "Indentation mode: Tab indents, Shift+Tab outdents, Enter keeps indent. Press Escape for focus navigation."
      : "Focus navigation mode: Tab and Shift+Tab move between controls. Press Escape to return to indentation.";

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
    onSubmitCode?.(normalizeCodingLineEndings(code), selectedLanguage);
  };

  const handleEditorModeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      event.key !== "Escape" ||
      event.nativeEvent.isComposing ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    setEditorKeyboardMode((mode) => (mode === "indentation" ? "focus-navigation" : "indentation"));
  };

  const handleEditorKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing) return;
    const action = getCodingEditorKeyAction(editorKeyboardMode, event.key, event.shiftKey);
    if (action === "native" || action === "toggle-mode") return;
    const editor = event.currentTarget;
    const edit = applyCodingEditorKey(
      editor.value,
      editor.selectionStart,
      editor.selectionEnd,
      action === "newline" ? "Enter" : "Tab",
      action === "outdent"
    );
    if (!edit) return;

    event.preventDefault();
    if (edit.value === editor.value) {
      editor.setSelectionRange(edit.selectionStart, edit.selectionEnd, editor.selectionDirection);
      return;
    }

    pendingEditorSelection.current = {
      start: edit.selectionStart,
      end: edit.selectionEnd,
      direction: editor.selectionDirection,
    };
    updateDraft({ code: edit.value });
  };

  const problemHeader = (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--surface-inset,#f1f1f1)] text-[var(--text-weak,#52525b)]">
        <Code2 size={14} strokeWidth={2} aria-hidden="true" />
      </span>
      <h3
        className={`truncate font-semibold tracking-tight text-[var(--text-strong,#161616)] ${
          workspacePresentation ? "text-[17px] leading-snug" : "text-[14px]"
        }`}
      >
        {challenge.title}
      </h3>
    </div>
  );
  const codeHeader = (
    <div className="flex items-center gap-1.5">
      <CodingLanguageDropdown
        value={selectedLanguage}
        options={languageOptions}
        onChange={(language) => updateDraft({ language })}
        disabled={isSubmitting}
      />
      {challenge.hiddenTestCount > 0 && (
        <span
          data-testid="coding-card-hidden-count"
          title={`${challenge.hiddenTestCount} hidden test case${challenge.hiddenTestCount === 1 ? "" : "s"}`}
          className="inline-flex h-7 items-center rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-raised,#fafafa)] px-2.5 text-[11px] font-medium tabular-nums text-[var(--text-weak,#52525b)]"
        >
          +{challenge.hiddenTestCount} hidden
        </span>
      )}
    </div>
  );
  const problemContent = (
    <>
      {/* Problem statement */}
      <div className="mt-4 whitespace-pre-wrap text-[14px] leading-relaxed text-[var(--text-strong,#161616)]">
        <ExerciseText text={challenge.prompt} />
      </div>

      {/* Progressive Hints */}
      {totalHints > 0 && (
        <div
          data-testid="coding-hints-section"
          className="mt-4 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3.5 py-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium tabular-nums text-[var(--text-weak,#52525b)]">
              <Lightbulb size={14} strokeWidth={1.9} aria-hidden="true" />
              <span>
                Hints ({revealedHintCount}/{totalHints})
              </span>
            </span>
            {revealedHintCount < totalHints && (
              <button
                type="button"
                data-testid="coding-hint-next-button"
                onClick={() => setRevealedHintCount((c) => Math.min(totalHints, c + 1))}
                className="coding-challenge-compact-btn cursor-pointer rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-inset,#ededed)]"
              >
                {revealedHintCount === 0 ? "Show hint" : "Next hint"}
              </button>
            )}
          </div>
          {revealedHintCount > 0 && (
            <ol className="mt-2 list-decimal space-y-1 pl-4 text-[12.5px] text-[var(--text-weak,#52525b)]">
              {hints.slice(0, revealedHintCount).map((hint, idx) => (
                <li key={idx}>
                  <ExerciseText text={hint} />
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </>
  );
  const codeContent = (
    <>
      {/* Code Editor */}
      <div className="mt-3" onKeyDownCapture={handleEditorModeKeyDown}>
        <label
          htmlFor={`coding-editor-${challenge.id}`}
          className={
            workspacePresentation
              ? "sr-only"
              : "mb-1 block text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted,#737373)]"
          }
        >
          {workspacePresentation
            ? `Code editor (${selectedLanguageLabel})`
            : `Your solution (${selectedLanguageLabel})`}
        </label>
        <textarea
          ref={editorRef}
          id={`coding-editor-${challenge.id}`}
          data-testid="coding-editor-textarea"
          aria-describedby={`coding-editor-hint-${challenge.id}`}
          value={code}
          onChange={(e) => updateDraft({ code: e.target.value })}
          onKeyDown={handleEditorKeyDown}
          spellCheck={false}
          rows={8}
          placeholder={
            workspacePresentation ? "" : `Write your ${selectedLanguageLabel} solution here...`
          }
          className={`w-full resize-none rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--theme-code-bg,var(--surface-raised,#fafafa))] p-4 font-mono text-[13px] leading-[1.6] text-[var(--text-strong,#161616)] focus:border-[var(--theme-focus-ring,#3b5cf6)] focus:outline-none ${
            workspacePresentation ? "coding-workspace-editor-textarea" : ""
          }`}
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p
            id={`coding-editor-hint-${challenge.id}`}
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className="text-[11.5px] text-[var(--text-weak,#52525b)]"
          >
            {editorKeyboardModeHint}
          </p>
          <button
            type="button"
            data-testid="coding-editor-mode-toggle"
            aria-controls={`coding-editor-${challenge.id}`}
            aria-label={
              editorKeyboardMode === "indentation"
                ? "Switch to focus navigation mode"
                : "Switch to indentation mode"
            }
            onClick={() =>
              setEditorKeyboardMode((mode) =>
                mode === "indentation" ? "focus-navigation" : "indentation"
              )
            }
            className="coding-challenge-compact-btn cursor-pointer rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-weak,#52525b)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#3b5cf6)]"
          >
            {editorKeyboardMode === "indentation" ? "Use focus navigation" : "Use indentation"}
          </button>
        </div>
        <div
          className={`mt-2.5 flex items-center gap-2 ${workspacePresentation ? "justify-end" : "justify-between"}`}
        >
          {(!workspacePresentation || bypassesSandbox || grade) && (
            <span className="text-[11.5px] text-[var(--text-weak,#52525b)]">
              {bypassesSandbox
                ? "Review only · JS runs in sandbox"
                : grade
                  ? `Attempt ${grade.attemptNumber}`
                  : "Sandboxed execution · 30s timeout"}
            </span>
          )}
          <button
            type="button"
            data-testid="coding-submit-button"
            disabled={!ready || isSubmitting}
            onClick={handleRunSubmit}
            className="coding-challenge-compact-btn inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--text-strong,#161616)] px-4 py-1.5 text-[12px] font-medium text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Play size={12} strokeWidth={2.2} aria-hidden="true" />
            <span>
              {isSubmitting
                ? "Running tests…"
                : bypassesSandbox
                  ? "Submit for review"
                  : "Run & Submit"}
            </span>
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
                <CheckCircle2
                  size={15}
                  className="text-[var(--sara-emerald-text,#047857)]"
                  aria-hidden="true"
                />
              ) : resultBadge.tone === "fail" ? (
                <XCircle
                  size={15}
                  className="text-[var(--sara-rose-text,#be123c)]"
                  aria-hidden="true"
                />
              ) : (
                <AlertTriangle
                  size={15}
                  className="text-[var(--sara-amber-text,#b45309)]"
                  aria-hidden="true"
                />
              )}
              <span
                data-testid="coding-result-badge"
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  resultBadge.tone === "pass"
                    ? "bg-[var(--sara-emerald-bg,#d1fae5)] text-[var(--sara-emerald-text,#065f46)]"
                    : resultBadge.tone === "fail"
                      ? "bg-[var(--sara-rose-bg,#ffe4e6)] text-[var(--sara-rose-text,#9f1239)]"
                      : "bg-[var(--sara-amber-bg,#fef3c7)] text-[var(--sara-amber-text,#92400e)]"
                }`}
              >
                {resultBadge.label}
              </span>
            </div>
            <span
              data-testid="coding-result-counts"
              className="text-[12px] font-medium tabular-nums text-[var(--text-weak,#525252)]"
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
                  className="flex flex-col gap-0.5 rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.06))] bg-[var(--surface-base,#ffffff)] px-2.5 py-1.5 text-[12px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium">
                      {c.passed ? (
                        <CheckCircle2
                          size={13}
                          className="text-[var(--sara-emerald-text,#047857)]"
                          aria-hidden="true"
                        />
                      ) : (
                        <XCircle
                          size={13}
                          className="text-[var(--sara-rose-text,#be123c)]"
                          aria-hidden="true"
                        />
                      )}
                      <span>{c.name}</span>
                    </span>
                    {c.hidden && (
                      <span className="rounded-full bg-[var(--surface-inset,#f1f1f1)] px-2 py-0.5 text-[10px] text-[var(--text-weak,#52525b)]">
                        Hidden
                      </span>
                    )}
                  </div>
                  {c.error && (
                    <p className="pl-5 font-mono text-[11px] text-[var(--sara-rose-text,#be123c)]">
                      {c.error}
                    </p>
                  )}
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
                  className="rounded-lg border border-[var(--sara-amber-stroke,#fde68a)] bg-[var(--sara-amber-bg,#fffbeb)] px-2.5 py-1.5 text-[11.5px] text-[var(--sara-amber-text,#78350f)]"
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
                className="coding-challenge-compact-btn inline-flex cursor-pointer items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-weak,#525252)] hover:text-[var(--text-strong,#161616)]"
              >
                {outputOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <Terminal size={12} aria-hidden="true" />
                <span>Test output</span>
              </button>
              {outputOpen && (
                <div data-testid="coding-output-body" className="mt-2 space-y-2">
                  {testResult.message && (
                    <p className="text-[11.5px] text-[var(--sara-amber-text,#92400e)]">
                      {testResult.message}
                    </p>
                  )}
                  {testResult.stdout && (
                    <pre className="max-h-48 overflow-auto rounded-lg border border-[var(--theme-code-border,rgba(0,0,0,0.08))] bg-[var(--theme-code-bg,#f4f4f5)] p-2.5 font-mono text-[11px] text-[var(--text-strong,#161616)]">
                      {testResult.stdout}
                    </pre>
                  )}
                  {testResult.stdoutTruncated && (
                    <p className="text-[11px] text-[var(--sara-amber-text,#b45309)]">
                      Stdout truncated at 64 KiB.
                    </p>
                  )}
                  {testResult.stderr && (
                    <pre className="max-h-48 overflow-auto rounded-lg border border-[var(--sara-rose-stroke,#fecdd3)] bg-[var(--sara-rose-bg,#fff1f2)] p-2.5 font-mono text-[11px] text-[var(--sara-rose-text,#881337)]">
                      {testResult.stderr}
                    </pre>
                  )}
                  {testResult.stderrTruncated && (
                    <p className="text-[11px] text-[var(--sara-amber-text,#b45309)]">
                      Stderr truncated at 64 KiB.
                    </p>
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
              className="coding-challenge-compact-btn inline-flex cursor-pointer items-center gap-1.5 text-[12px] font-medium text-[var(--text-weak,#525252)] hover:text-[var(--text-strong,#161616)]"
            >
              {solutionOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <Eye size={13} aria-hidden="true" />
              <span>Model solution</span>
            </button>
            {solutionOpen && (
              <pre
                data-testid="coding-solution-body"
                className="mt-2 overflow-auto rounded-xl border border-[var(--theme-code-border,rgba(0,0,0,0.08))] bg-[var(--theme-code-bg,#f4f4f5)] p-3 font-mono text-[12px] text-[var(--text-strong,#161616)]"
              >
                {displayedSolution}
              </pre>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {!workspacePresentation && (
              <span className="text-[11.5px] text-[var(--text-weak,#52525b)]">
                Model solution unlocks after passing all tests or explicit reveal.
              </span>
            )}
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
                    className="coding-challenge-compact-btn cursor-pointer rounded-full bg-[var(--text-strong,#161616)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90"
                  >
                    Confirm reveal
                  </button>
                  <button
                    type="button"
                    data-testid="coding-reveal-cancel"
                    onClick={() => setConfirmingReveal(false)}
                    className="coding-challenge-compact-btn cursor-pointer rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[11px] text-[var(--text-weak,#525252)] hover:bg-[var(--surface-inset,#ededed)]"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid="coding-reveal-request"
                  onClick={() => setConfirmingReveal(true)}
                  className="coding-challenge-compact-btn inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 bg-transparent px-2 py-1 text-[11.5px] font-medium text-[var(--text-weak,#52525b)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
                >
                  <Eye size={12} aria-hidden="true" />
                  <span>Reveal model solution</span>
                </button>
              ))}
          </div>
        )}
      </div>
    </>
  );
  const sections: CodingChallengeCardSections = {
    problemHeader,
    codeHeader,
    problemContent,
    codeContent,
  };

  if (renderSections) return <>{renderSections(sections)}</>;

  return (
    <section
      data-testid="coding-challenge-card"
      data-challenge-id={challenge.id}
      className="my-2 rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-base,#ffffff)] p-4 text-[13px] text-[var(--text-strong,#161616)] shadow-sm"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] pb-3">
        {problemHeader}
        {codeHeader}
      </div>
      {problemContent}
      {codeContent}
    </section>
  );
};
