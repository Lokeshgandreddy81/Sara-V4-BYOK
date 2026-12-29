import React, {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  BookOpen,
  Braces,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Code2,
  Copy,
  Eye,
  FileText,
  History,
  Lightbulb,
  Loader2,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Search,
  Send,
  Settings,
  Terminal,
  Undo2,
  X,
  XCircle,
} from "lucide-react";
import {
  isCodingAnswerReady,
  normalizeCodingLineEndings,
  normalizeSolutionLanguageKey,
  parseCodingReferenceSolutions,
  parseCodingStarterSignature,
  type CodingChallengeRunResponse,
  type CodingCustomTestCase,
  type CodingGradeResult,
  type CodingTestResult,
  type SanitizedCodingChallenge,
} from "@charan-interiors/contracts";
import { InlineMarkdown } from "../inlineMarkdown";
import type {
  CodingChallengeDraft,
  CodingChallengeDraftPatch,
} from "../../state/codingChallengeDrafts";
import {
  buildCustomAssertionTemplate,
  generateLanguageStarterCode,
  parseAssertionExample,
  transpileSimpleAssertionToPython,
} from "./codingEditorLanguages";
import {
  CODING_EDITOR_FONT_SIZES,
  DEFAULT_CODING_EDITOR_SETTINGS,
  DEFAULT_CODING_WORKSPACE_LAYOUT,
  clampNumeric,
  formatRuntimeMs,
  getCodingWorkspaceVerdict,
  loadCodingEditorSettings,
  loadCodingWorkspaceLayout,
  resolveEffectiveTabSize,
  saveCodingEditorSettings,
  saveCodingWorkspaceLayout,
  type CodingEditorSettings,
  type CodingEditorTabSizePref,
  type CodingWorkspaceVerdict,
} from "./codingEditorSettings";
import type { CodingCodeEditorHandle } from "./CodingCodeEditor";

const LazyCodingCodeEditor = React.lazy(() => import("./CodingCodeEditor"));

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

/**
 * Resolve per-language reference solutions only when the reveal gate is satisfied.
 */
export function resolveDisplayedSolutions(
  challenge: Pick<SanitizedCodingChallenge, "solutionRevealed" | "referenceSolutions">,
  grade?: Pick<CodingGradeResult, "passed" | "solutionRevealed" | "referenceSolutions"> | null
): Record<string, string> | undefined {
  if (!canRevealReferenceSolution(challenge, grade)) {
    return undefined;
  }
  return grade?.referenceSolutions ?? challenge.referenceSolutions;
}

const SOLUTION_LANGUAGE_ORDER = ["python", "cpp", "c", "java", "javascript", "typescript"] as const;

function getSolutionTabShortLabel(langId: string): string {
  if (langId === "javascript") return "JS";
  if (langId === "typescript") return "TS";
  return getCodingLanguageLabel(langId);
}

/**
 * Splits a problem prompt at its Constraints heading so structured Example cards render
 * in LeetCode scan order: Description -> Examples -> Constraints -> Hints.
 */
function splitProblemPromptAtConstraints(prompt: string): {
  beforeConstraints: string;
  constraintsSection: string;
  hasProseExamples: boolean;
} {
  const normalized = prompt.replace(/\r\n?/g, "\n");
  const constraintsMatch = /^(?:#{1,4}\s+|\*\*)Constraints:?/im.exec(normalized);
  const beforeConstraints =
    constraintsMatch && constraintsMatch.index !== undefined
      ? normalized.slice(0, constraintsMatch.index).trimEnd()
      : normalized;
  const constraintsSection =
    constraintsMatch && constraintsMatch.index !== undefined
      ? normalized.slice(constraintsMatch.index).trimStart()
      : "";
  const hasProseExamples = /^(?:#{1,4}\s+|\*\*)Example\s+\d+/im.test(beforeConstraints);
  return { beforeConstraints, constraintsSection, hasProseExamples };
}

const SUPERSCRIPT_CHAR_MAP: Record<string, string> = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
  "-": "⁻",
  "+": "⁺",
};

function formatCodingSuperscripts(text: string): string {
  return text.replace(/`([^`\n]+)`/g, (_full, inner: string) => {
    const formatted = inner.replace(
      /(\d+)\^(-?\d+)/g,
      (_m, base: string, exp: string) =>
        `${base}${exp
          .split("")
          .map((ch) => SUPERSCRIPT_CHAR_MAP[ch] ?? ch)
          .join("")}`
    );
    return `\`${formatted}\``;
  });
}

function splitTopLevelCallArgs(raw: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let current = "";
  let quote: string | null = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i] ?? "";
    if (quote) {
      current += ch;
      if (ch === quote && raw[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "[" || ch === "{" || ch === "(") depth += 1;
    else if (ch === "]" || ch === "}" || ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      if (current.trim()) args.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) args.push(current.trim());
  return args;
}

/**
 * Parses a single-line prose example like
 * `twoSum([2, 7, 11, 15], 9); // returns [0, 1] (since nums[0] + nums[1] == 2 + 7 == 9)`
 * into exact LeetCode Input / Output / Explanation rows.
 */
function parseProseCallExample(
  code: string,
  starterCode?: string
): { input: string; output: string; explanation?: string } | null {
  const collapsed = code
    .trim()
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (collapsed.length === 0 || collapsed.length > 2) return null;
  const trimmed =
    collapsed.length === 2 && collapsed[1]!.startsWith("//")
      ? `${collapsed[0]} ${collapsed[1]}`
      : collapsed.length === 1
        ? collapsed[0]!
        : "";
  if (!trimmed) return null;
  const match =
    /^[A-Za-z_$][\w$]*\s*\(([\s\S]+?)\)\s*(?:;\s*)?\/\/\s*(?:returns?|output:?)\s*(.+)$/i.exec(
      trimmed
    );
  if (!match) return null;
  const rawArgs = (match[1] ?? "").trim();
  let output = (match[2] ?? "").trim();
  let explanation: string | undefined;
  const sinceMatch = /^(.*?)\s*\(\s*since\s+([\s\S]+?)\s*\)\s*\.?$/i.exec(output);
  if (sinceMatch) {
    output = (sinceMatch[1] ?? "").trim();
    explanation = (sinceMatch[2] ?? "").trim();
  }
  const sig = starterCode ? parseCodingStarterSignature(starterCode) : null;
  const args = splitTopLevelCallArgs(rawArgs);
  const input =
    sig && sig.params.length === args.length
      ? args.map((val, idx) => `${sig.params[idx]} = ${val}`).join(", ")
      : rawArgs;
  return { input, output, ...(explanation ? { explanation } : {}) };
}

function renderRichCodingMarkdown(markdown: string, starterCode?: string): React.ReactNode {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code blocks inside problem prompt / solution prose
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      if (i < lines.length) i += 1; // consume closing fence
      const codeText = codeLines.join("\n").replace(/\n+$/, "");
      const parsedExample = parseProseCallExample(codeText, starterCode);
      if (parsedExample) {
        blocks.push(
          <div
            key={`ex-${key++}`}
            data-testid="coding-markdown-example"
            className="my-2 space-y-2.5 text-[13.5px] leading-[1.6]"
          >
            <div>
              <span className="font-semibold text-[var(--text-strong,#161616)]">Input: </span>
              <span className="coding-lc-val">{parsedExample.input}</span>
            </div>
            <div>
              <span className="font-semibold text-[var(--text-strong,#161616)]">Output: </span>
              <span className="coding-lc-val">{parsedExample.output}</span>
            </div>
            {parsedExample.explanation && (
              <div>
                <div className="font-semibold text-[var(--text-strong,#161616)]">Explanation:</div>
                <p className="mt-1 mb-0 text-[13.5px] leading-[1.65]">
                  <span className="coding-lc-val">{parsedExample.explanation}</span>
                </p>
              </div>
            )}
          </div>
        );
      } else if (codeText) {
        blocks.push(
          <pre
            key={`pre-${key++}`}
            data-keep-theme="true"
            data-testid="coding-markdown-code-block"
            className="coding-slim-scroll my-2.5 overflow-hidden whitespace-pre-wrap break-words rounded-lg border-0 px-3 py-2.5 font-mono text-[12px] leading-[1.6] text-[var(--text-strong,#161616)]"
          >
            <code>{codeText}</code>
          </pre>
        );
      }
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1]?.length ?? 3;
      const headingText = (headingMatch[2] ?? "").trim();
      blocks.push(
        <div
          key={`h-${key++}`}
          role="heading"
          aria-level={Math.min(6, level + 1)}
          className={
            level <= 2
              ? "mt-5 mb-2 text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-strong,#161616)] first:mt-0"
              : "mt-4 mb-2 text-[13.5px] font-semibold tracking-[-0.005em] text-[var(--text-strong,#161616)] first:mt-0"
          }
        >
          <InlineMarkdown text={formatCodingSuperscripts(headingText)} />
        </div>
      );
      i += 1;
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^[-*]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul
          key={`ul-${key++}`}
          className="my-2 list-disc space-y-2 pl-5 text-[13.5px] leading-[1.65]"
        >
          {items.map((item, idx) => (
            <li key={idx}>
              <InlineMarkdown text={formatCodingSuperscripts(item)} />
            </li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol
          key={`ol-${key++}`}
          className="my-2 list-decimal space-y-2 pl-5 text-[13.5px] leading-[1.65]"
        >
          {items.map((item, idx) => (
            <li key={idx}>
              <InlineMarkdown text={formatCodingSuperscripts(item)} />
            </li>
          ))}
        </ol>
      );
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = (lines[i] ?? "").trim();
      if (
        !cur ||
        cur.startsWith("```") ||
        /^(#{1,4})\s+/.test(cur) ||
        /^[-*]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur)
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    blocks.push(
      <p key={`p-${key++}`} className="my-2.5 text-[13.5px] leading-[1.68] first:mt-0 last:mb-0">
        <InlineMarkdown text={formatCodingSuperscripts(paraLines.join(" "))} />
      </p>
    );
  }

  return blocks;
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
  flat?: boolean;
  align?: "left" | "right";
}> = ({ value, options, onChange, disabled = false, flat = false, align = "right" }) => {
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
        className={`coding-challenge-compact-btn inline-flex h-7 cursor-pointer items-center justify-between gap-1.5 rounded-[5px] text-[12px] font-medium text-[var(--text-strong,#161616)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--text-muted,#808080)] disabled:cursor-not-allowed disabled:opacity-55 ${
          flat
            ? "border-0 bg-transparent px-2 hover:bg-[var(--surface-inset,#ededed)]"
            : "coding-lang-trigger min-w-[104px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-raised,#fafafa)] px-2.5 hover:border-[var(--text-muted,#808080)]"
        }`}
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
          className={`absolute top-[calc(100%+4px)] z-[120] min-w-[136px] overflow-hidden rounded-[6px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--theme-picker-bg,var(--surface-base,#ffffff))] p-0.5 shadow-[0_10px_28px_rgba(0,0,0,0.22)] ${
            align === "left" ? "left-0" : "right-0"
          }`}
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
                className={`coding-challenge-compact-btn flex w-full cursor-pointer items-center justify-between gap-2 rounded-[2px] border-0 px-2.5 py-1.5 text-left text-[11.5px] transition-colors ${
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

export interface CodingSubmissionHistoryEntry {
  id: string;
  attemptNumber: number;
  timestamp: number;
  language: string;
  verdict: CodingWorkspaceVerdict;
  runtimeMs?: number | undefined;
  passedCount: number;
  totalCount: number;
  code: string;
}

export interface CodingChallengeCardProps {
  challenge: SanitizedCodingChallenge;
  grade?: CodingGradeResult | null | undefined;
  runResult?: CodingChallengeRunResponse | null | undefined;
  submissions?: readonly CodingSubmissionHistoryEntry[] | undefined;
  liveLanguages?: readonly string[] | undefined;
  isRunning?: boolean | undefined;
  isSubmitting?: boolean | undefined;
  initialOutputOpen?: boolean | undefined;
  initialSolutionOpen?: boolean | undefined;
  draft?: CodingChallengeDraft | undefined;
  onDraftChange?: ((patch: CodingChallengeDraftPatch) => void) | undefined;
  onRestoreSubmission?: ((entry: CodingSubmissionHistoryEntry) => void) | undefined;
  workspacePresentation?: boolean | undefined;
  renderSections?: CodingChallengeCardSectionsRenderer | undefined;
  isCodeMaximized?: boolean | undefined;
  onToggleCodeMaximized?: (() => void) | undefined;
  onRunCode?:
    | ((code: string, language?: string, customCases?: readonly CodingCustomTestCase[]) => void)
    | undefined;
  onSubmitCode?: ((code: string, language?: string) => void) | undefined;
  onRequestRevealSolution?: (() => void) | undefined;
  onRequestLanguageSolution?: ((languageLabel: string) => void) | undefined;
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
  runResult = null,
  submissions = [],
  liveLanguages = ["javascript", "typescript"],
  isRunning = false,
  isSubmitting = false,
  initialOutputOpen = false,
  initialSolutionOpen = false,
  draft,
  onDraftChange,
  onRestoreSubmission,
  workspacePresentation = false,
  renderSections,
  isCodeMaximized = false,
  onToggleCodeMaximized,
  onRunCode,
  onSubmitCode,
  onRequestRevealSolution,
  onRequestLanguageSolution,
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
  const [clientMounted, setClientMounted] = useState(false);
  const codeEditorRef = useRef<CodingCodeEditorHandle | null>(null);
  const lastAutoStarterRef = useRef<string>(challenge.starterCode ?? "");
  const [problemTab, setProblemTab] = useState<"description" | "solution" | "submissions">(
    "description"
  );
  const [bottomTab, setBottomTab] = useState<"testcase" | "result">(grade ? "result" : "testcase");
  const [trayOpen, setTrayOpen] = useState(true);
  const [trayHeightPx, setTrayHeightPx] = useState<number>(
    DEFAULT_CODING_WORKSPACE_LAYOUT.trayHeightPx
  );
  const [editorSettings, setEditorSettings] = useState<CodingEditorSettings>(
    DEFAULT_CODING_EDITOR_SETTINGS
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [formatFeedback, setFormatFeedback] = useState<"formatted" | "unchanged" | null>(null);
  const formatTimerRef = useRef<number | null>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [historyState, setHistoryState] = useState<{ canUndo: boolean; canRedo: boolean }>({
    canUndo: false,
    canRedo: false,
  });
  const [activeCaseIndex, setActiveCaseIndex] = useState(0);
  const [customCases, setCustomCases] = useState<CodingCustomTestCase[]>([]);
  const [activeResultCaseIndex, setActiveResultCaseIndex] = useState(0);
  const [lastResultSource, setLastResultSource] = useState<"run" | "submit">(
    runResult ? "run" : "submit"
  );
  const [lastResultCode, setLastResultCode] = useState<string | null>(null);
  const [copiedExampleId, setCopiedExampleId] = useState<string | null>(null);
  const customCaseSeqRef = useRef(1);
  const trayDragRef = useRef<{ startY: number; startHeight: number } | null>(null);
  useEffect(() => {
    setClientMounted(true);
    setEditorSettings(loadCodingEditorSettings());
    setTrayHeightPx(loadCodingWorkspaceLayout().trayHeightPx);
    return () => {
      if (formatTimerRef.current !== null) window.clearTimeout(formatTimerRef.current);
    };
  }, []);
  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(event.target as Node)) {
        setSettingsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopImmediatePropagation();
        event.stopPropagation();
        setSettingsOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [settingsOpen]);
  const updateEditorSettings = useCallback((patch: Partial<CodingEditorSettings>) => {
    setEditorSettings((prev) => {
      const next = { ...prev, ...patch };
      saveCodingEditorSettings(next);
      return next;
    });
  }, []);
  const persistTrayHeight = useCallback((nextHeight: number) => {
    const clamped = Math.round(
      clampNumeric(nextHeight, 116, 420, DEFAULT_CODING_WORKSPACE_LAYOUT.trayHeightPx)
    );
    setTrayHeightPx(clamped);
    saveCodingWorkspaceLayout({ ...loadCodingWorkspaceLayout(), trayHeightPx: clamped });
  }, []);
  const handleTrayPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      trayDragRef.current = { startY: event.clientY, startHeight: trayHeightPx };
      const onMove = (moveEvent: PointerEvent) => {
        const origin = trayDragRef.current;
        if (!origin) return;
        const next = Math.round(
          clampNumeric(
            origin.startHeight + (origin.startY - moveEvent.clientY),
            116,
            420,
            DEFAULT_CODING_WORKSPACE_LAYOUT.trayHeightPx
          )
        );
        setTrayHeightPx(next);
      };
      const onUp = (upEvent: PointerEvent) => {
        const origin = trayDragRef.current;
        trayDragRef.current = null;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        if (origin) {
          persistTrayHeight(origin.startHeight + (origin.startY - upEvent.clientY));
        }
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [persistTrayHeight, trayHeightPx]
  );
  const prevGradeRef = useRef<CodingGradeResult | null>(grade);
  useEffect(() => {
    if (grade && grade !== prevGradeRef.current) {
      setLastResultSource("submit");
      setLastResultCode(code);
      setBottomTab("result");
      setTrayOpen(true);
      setActiveResultCaseIndex(0);
    }
    prevGradeRef.current = grade;
  }, [code, grade]);
  const prevRunRef = useRef<CodingChallengeRunResponse | null>(runResult);
  useEffect(() => {
    if (runResult && runResult !== prevRunRef.current) {
      setLastResultSource("run");
      setLastResultCode(code);
      setBottomTab("result");
      setTrayOpen(true);
      setActiveResultCaseIndex(0);
      if (runResult.testResult.stdout || runResult.testResult.stderr) {
        setOutputOpen(true);
      }
    }
    prevRunRef.current = runResult;
  }, [code, runResult]);
  useEffect(() => {
    if (workspacePresentation && isRunning) {
      setBottomTab("result");
      setTrayOpen(true);
    }
  }, [isRunning, workspacePresentation]);
  const handleToggleEditorKeyboardMode = useCallback(() => {
    setEditorKeyboardMode((mode) => (mode === "indentation" ? "focus-navigation" : "indentation"));
  }, []);
  const handleEditorTextChange = useCallback(
    (nextCode: string) => {
      if (onDraftChange) {
        onDraftChange({ code: nextCode });
        return;
      }
      setLocalDraft((previous) => ({ ...previous, code: nextCode }));
    },
    [onDraftChange]
  );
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
  const [solutionLang, setSolutionLang] = useState<string>(() =>
    normalizeSolutionLanguageKey(selectedLanguage)
  );
  useEffect(() => {
    setSolutionLang(normalizeSolutionLanguageKey(selectedLanguage));
  }, [selectedLanguage]);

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
  const effectiveTabSize = resolveEffectiveTabSize(selectedLanguage, editorSettings.tabSize);
  const tabLabel = `${effectiveTabSize} spaces`;
  const bypassesSandbox = shouldBypassSandboxForLanguage(challenge.language, selectedLanguage);
  const selectedLangIsLive = liveLanguages.includes(selectedLanguage);
  const canAutoSubmitPython =
    workspacePresentation &&
    selectedLanguage === "python" &&
    selectedLangIsLive &&
    Boolean(challenge.pythonAutoGradeable);
  const usesReviewOnlySubmit = bypassesSandbox && !canAutoSubmitPython;
  const canRunPreview =
    workspacePresentation && Boolean(onRunCode) && (selectedLangIsLive || !bypassesSandbox);
  const editorRunHint = canRunPreview ? "⌘/Ctrl+Enter runs" : "⌘/Ctrl+Enter submits";
  const editorKeyboardModeHint = workspacePresentation
    ? editorKeyboardMode === "indentation"
      ? `Tab indents · Shift+Tab outdents · Ctrl+Space completes`
      : "Tab moves between controls · Esc returns to indentation."
    : editorKeyboardMode === "indentation"
      ? `Indentation mode: Tab indents, Shift+Tab outdents, Enter keeps indent (${tabLabel}). Ctrl+Space for autocomplete. Press Escape for focus navigation.`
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
  const displayedSolutions = resolveDisplayedSolutions(challenge, grade);
  const parsedSolutions = useMemo(
    () =>
      displayedSolution !== undefined || displayedSolutions !== undefined
        ? parseCodingReferenceSolutions(displayedSolution, displayedSolutions, challenge.language)
        : null,
    [challenge.language, displayedSolution, displayedSolutions]
  );
  const solutionLanguageTabs = useMemo(() => {
    if (!parsedSolutions) return [...SOLUTION_LANGUAGE_ORDER];
    const extras = Object.keys(parsedSolutions.codeByLanguage).filter(
      (lang) => !(SOLUTION_LANGUAGE_ORDER as readonly string[]).includes(lang)
    );
    return [...SOLUTION_LANGUAGE_ORDER, ...extras];
  }, [parsedSolutions]);
  const busy = isSubmitting || isRunning;
  const testResult = grade?.testResult ?? null;
  const resultBadge = testResult ? getCodingResultBadge(testResult) : null;
  const activeWorkspaceResult =
    lastResultSource === "run" && runResult
      ? {
          isPreview: true as const,
          passed: runResult.passed,
          passedCount: runResult.passedCount,
          totalCount: runResult.totalCount,
          testResult: runResult.testResult,
          caseResults: runResult.caseResults,
          diagnostics: runResult.diagnostics,
          attemptNumber: null as number | null,
        }
      : grade && testResult
        ? {
            isPreview: false as const,
            passed: grade.passed,
            passedCount: grade.passedCount,
            totalCount: grade.totalCount,
            testResult,
            caseResults: grade.caseResults,
            diagnostics: grade.diagnostics,
            attemptNumber: grade.attemptNumber,
          }
        : runResult
          ? {
              isPreview: true as const,
              passed: runResult.passed,
              passedCount: runResult.passedCount,
              totalCount: runResult.totalCount,
              testResult: runResult.testResult,
              caseResults: runResult.caseResults,
              diagnostics: runResult.diagnostics,
              attemptNumber: null as number | null,
            }
          : null;
  const workspaceVerdict = activeWorkspaceResult
    ? getCodingWorkspaceVerdict(activeWorkspaceResult, activeWorkspaceResult.isPreview)
    : null;
  const isResultStale = Boolean(
    activeWorkspaceResult && lastResultCode !== null && code !== lastResultCode
  );
  const totalRuntimeLabel = formatRuntimeMs(activeWorkspaceResult?.testResult.durationMs);

  const publicTestCases = useMemo(
    () => (challenge.testCases ?? []).filter((tc) => !tc.hidden),
    [challenge.testCases]
  );
  const translatedPythonCases = useMemo<CodingCustomTestCase[]>(() => {
    if (selectedLanguage !== "python" || !bypassesSandbox || !canRunPreview) return [];
    const mapped: CodingCustomTestCase[] = [];
    for (const tc of publicTestCases) {
      const pyAssert = transpileSimpleAssertionToPython(tc.assertionCode, challenge.starterCode);
      if (!pyAssert) continue;
      mapped.push({ id: tc.id, name: tc.name, assertionCode: pyAssert });
    }
    return mapped;
  }, [bypassesSandbox, canRunPreview, challenge.starterCode, publicTestCases, selectedLanguage]);
  const handleRunPreview = () => {
    if (!ready || busy || !canRunPreview) return;
    const casesToRun =
      translatedPythonCases.length > 0 ? [...translatedPythonCases, ...customCases] : customCases;
    onRunCode?.(normalizeCodingLineEndings(code), selectedLanguage, casesToRun);
  };
  const handleRunSubmit = () => {
    if (!ready || busy) return;
    onSubmitCode?.(normalizeCodingLineEndings(code), selectedLanguage);
  };
  const handleRunShortcutRef = useRef(() => {
    if (canRunPreview) {
      handleRunPreview();
      return;
    }
    handleRunSubmit();
  });
  handleRunShortcutRef.current = () => {
    if (canRunPreview) {
      handleRunPreview();
      return;
    }
    handleRunSubmit();
  };
  const handleEditorRunShortcut = useCallback(() => {
    handleRunShortcutRef.current();
  }, []);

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
    // CodeMirror handles Escape itself so open autocomplete popups dismiss before toggling mode.
    if (event.target instanceof HTMLElement && event.target.closest(".cm-editor")) return;
    event.preventDefault();
    handleToggleEditorKeyboardMode();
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

  const handleLanguageChange = (nextLanguage: string) => {
    const untouched = code === (challenge.starterCode ?? "") || code === lastAutoStarterRef.current;
    if (untouched) {
      const nextStarter = generateLanguageStarterCode(
        nextLanguage,
        initialLanguage,
        challenge.starterCode ?? "",
        challenge.title
      );
      lastAutoStarterRef.current = nextStarter;
      updateDraft({ language: nextLanguage, code: nextStarter });
      return;
    }
    updateDraft({ language: nextLanguage });
  };
  const handleCopyText = (id: string, text: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedExampleId(id);
    window.setTimeout(() => {
      setCopiedExampleId((prev) => (prev === id ? null : prev));
    }, 1400);
  };
  const isResetDisabled =
    isSubmitting ||
    code ===
      (selectedLanguage === initialLanguage
        ? (challenge.starterCode ?? "")
        : lastAutoStarterRef.current);

  const problemHeader = workspacePresentation ? (
    <div
      className="-ml-2 flex min-w-0 items-center gap-1"
      role="tablist"
      aria-label="Problem pane tabs"
    >
      <button
        type="button"
        role="tab"
        data-testid="coding-problem-tab-description"
        aria-selected={problemTab === "description"}
        onClick={() => setProblemTab("description")}
        className={`coding-challenge-compact-btn coding-lc-tab inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap px-2 text-[12.5px] transition-colors ${
          problemTab === "description" ? "coding-lc-tab-active" : "font-normal"
        }`}
      >
        <FileText
          size={13}
          aria-hidden="true"
          className={problemTab === "description" ? "text-[var(--accent-brand,#3b82f6)]" : "opacity-75"}
        />
        <span>Description</span>
      </button>
      <span className="coding-lc-tab-sep" aria-hidden="true" />
      <button
        type="button"
        role="tab"
        data-testid="coding-problem-tab-solution"
        aria-selected={problemTab === "solution"}
        onClick={() => setProblemTab("solution")}
        className={`coding-challenge-compact-btn coding-lc-tab inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap px-2 text-[12.5px] transition-colors ${
          problemTab === "solution" ? "coding-lc-tab-active" : "font-normal"
        }`}
      >
        <BookOpen
          size={13}
          aria-hidden="true"
          className={problemTab === "solution" ? "text-[var(--accent-brand,#3b82f6)]" : "opacity-75"}
        />
        <span>Solution</span>
      </button>
      <span className="coding-lc-tab-sep" aria-hidden="true" />
      <button
        type="button"
        role="tab"
        data-testid="coding-problem-tab-submissions"
        aria-selected={problemTab === "submissions"}
        onClick={() => setProblemTab("submissions")}
        className={`coding-challenge-compact-btn coding-lc-tab inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap px-2 text-[12.5px] transition-colors ${
          problemTab === "submissions" ? "coding-lc-tab-active" : "font-normal"
        }`}
      >
        <History
          size={13}
          aria-hidden="true"
          className={problemTab === "submissions" ? "text-[var(--accent-brand,#3b82f6)]" : "opacity-75"}
        />
        <span>Submissions</span>
        {submissions.length > 0 && (
          <span className="ml-0.5 text-[11px] tabular-nums opacity-70">{submissions.length}</span>
        )}
      </button>
    </div>
  ) : (
    <div className="flex min-w-0 items-center gap-2">
      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--surface-inset,#f1f1f1)] text-[var(--text-weak,#52525b)]">
        <Code2 size={14} strokeWidth={2} aria-hidden="true" />
      </span>
      <h3 className="truncate text-[14px] font-semibold tracking-tight text-[var(--text-strong,#161616)]">
        {challenge.title}
      </h3>
    </div>
  );
  const codeHeader = (
    <div className="coding-code-header-controls flex items-center gap-1">
      {!workspacePresentation && (
        <CodingLanguageDropdown
          value={selectedLanguage}
          options={languageOptions}
          onChange={handleLanguageChange}
          disabled={isSubmitting}
        />
      )}
      {!workspacePresentation && challenge.hiddenTestCount > 0 && (
        <span
          data-testid="coding-card-hidden-count"
          title={`${challenge.hiddenTestCount} hidden test case${challenge.hiddenTestCount === 1 ? "" : "s"}`}
          className="hidden h-7 shrink-0 items-center whitespace-nowrap rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-raised,#fafafa)] px-2.5 text-[11px] font-medium tabular-nums text-[var(--text-weak,#52525b)] sm:inline-flex"
        >
          +{challenge.hiddenTestCount} hidden
        </span>
      )}
      {workspacePresentation && clientMounted && (
        <div ref={settingsRef} className="relative">
          <button
            type="button"
            data-testid="coding-settings-button"
            aria-label="Editor settings"
            aria-haspopup="menu"
            aria-expanded={settingsOpen}
            title="Editor settings"
            onClick={() => setSettingsOpen((prev) => !prev)}
            className={`coding-challenge-compact-btn inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border-0 transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] ${
              settingsOpen
                ? "bg-[var(--surface-inset,#ededed)] text-[var(--text-strong,#161616)]"
                : "bg-transparent text-[var(--text-weak,#52525b)]"
            }`}
          >
            <Settings size={13.5} aria-hidden="true" />
          </button>
          {settingsOpen && (
            <div
              role="menu"
              data-testid="coding-settings-popover"
              aria-label="Editor settings"
              className="absolute right-0 top-[calc(100%+6px)] z-[140] w-56 space-y-2.5 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--theme-picker-bg,var(--surface-base,#ffffff))] p-3 text-[12px] text-[var(--text-strong,#161616)] shadow-[0_14px_34px_rgba(0,0,0,0.22)]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-[var(--text-weak,#52525b)]">
                  Font size
                </span>
                <div className="coding-segmented-track flex items-center gap-0.5 rounded-md p-0.5">
                  {CODING_EDITOR_FONT_SIZES.map((size) => (
                    <button
                      key={size}
                      type="button"
                      data-testid={`coding-setting-font-${size}`}
                      aria-pressed={editorSettings.fontSize === size}
                      onClick={() => updateEditorSettings({ fontSize: size })}
                      className={`coding-challenge-compact-btn cursor-pointer rounded-[4px] border-0 px-1.5 py-0.5 text-[11px] font-medium tabular-nums transition-colors ${
                        editorSettings.fontSize === size
                          ? "coding-segmented-btn-active"
                          : "coding-segmented-btn-inactive"
                      }`}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-[var(--text-weak,#52525b)]">
                  Tab size
                </span>
                <div className="coding-segmented-track flex items-center gap-0.5 rounded-md p-0.5">
                  {(["auto", 2, 4] as const satisfies readonly CodingEditorTabSizePref[]).map(
                    (pref) => (
                      <button
                        key={String(pref)}
                        type="button"
                        data-testid={`coding-setting-tab-${String(pref)}`}
                        aria-pressed={editorSettings.tabSize === pref}
                        onClick={() => updateEditorSettings({ tabSize: pref })}
                        className={`coding-challenge-compact-btn cursor-pointer rounded-[4px] border-0 px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          editorSettings.tabSize === pref
                            ? "coding-segmented-btn-active"
                            : "coding-segmented-btn-inactive"
                        }`}
                      >
                        {pref === "auto" ? "Auto" : `${pref}`}
                      </button>
                    )
                  )}
                </div>
              </div>
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-[var(--text-weak,#52525b)]">
                  Word wrap
                </span>
                <input
                  type="checkbox"
                  data-testid="coding-setting-wrap"
                  checked={editorSettings.wordWrap}
                  onChange={(e) => updateEditorSettings({ wordWrap: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[var(--text-strong,#161616)]"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-[var(--text-weak,#52525b)]">
                  Line numbers
                </span>
                <input
                  type="checkbox"
                  data-testid="coding-setting-line-numbers"
                  checked={editorSettings.lineNumbers}
                  onChange={(e) => updateEditorSettings({ lineNumbers: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[var(--text-strong,#161616)]"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-[var(--text-weak,#52525b)]">
                  Autocomplete
                </span>
                <input
                  type="checkbox"
                  data-testid="coding-setting-autocomplete"
                  checked={editorSettings.autocomplete}
                  onChange={(e) => updateEditorSettings({ autocomplete: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[var(--text-strong,#161616)]"
                />
              </label>
            </div>
          )}
        </div>
      )}
      {!workspacePresentation && (
        <button
          type="button"
          data-testid="coding-reset-button"
          aria-label="Reset to starter code"
          title="Reset to starter code"
          disabled={isResetDisabled}
          onClick={() => {
            const resetTarget = generateLanguageStarterCode(
              selectedLanguage,
              initialLanguage,
              challenge.starterCode ?? "",
              challenge.title
            );
            lastAutoStarterRef.current = resetTarget;
            updateDraft({ code: resetTarget });
          }}
          className="coding-challenge-compact-btn inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--text-weak,#52525b)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw size={13} aria-hidden="true" />
        </button>
      )}
      {workspacePresentation && onToggleCodeMaximized && (
        <button
          type="button"
          data-testid="coding-maximize-button"
          aria-label={isCodeMaximized ? "Restore split layout" : "Maximize code editor"}
          aria-pressed={isCodeMaximized}
          title={isCodeMaximized ? "Restore layout" : "Maximize editor"}
          onClick={onToggleCodeMaximized}
          className="coding-workspace-maximize-btn coding-challenge-compact-btn h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--text-weak,#52525b)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
        >
          {isCodeMaximized ? (
            <Minimize2 size={13.5} aria-hidden="true" />
          ) : (
            <Maximize2 size={13.5} aria-hidden="true" />
          )}
        </button>
      )}
    </div>
  );
  const renderSolutionView = () => {
    const codeByLanguage = parsedSolutions?.codeByLanguage ?? {};
    const activeLangKey = normalizeSolutionLanguageKey(solutionLang);
    const exactCode = Object.hasOwn(codeByLanguage, activeLangKey)
      ? codeByLanguage[activeLangKey]
      : undefined;
    const challengeLangKey = normalizeSolutionLanguageKey(challenge.language);
    const fallbackLang =
      exactCode !== undefined
        ? activeLangKey
        : Object.hasOwn(codeByLanguage, challengeLangKey)
          ? challengeLangKey
          : (Object.keys(codeByLanguage)[0] ?? challengeLangKey);
    const activeCode =
      exactCode ??
      (Object.hasOwn(codeByLanguage, fallbackLang) ? codeByLanguage[fallbackLang] : undefined) ??
      displayedSolution ??
      "";
    const isFallback = exactCode === undefined && Object.keys(codeByLanguage).length > 0;
    const displayedLangLabel = getCodingLanguageLabel(fallbackLang);
    const requestedLangLabel = getCodingLanguageLabel(activeLangKey);

    return (
      <div data-testid="coding-solution-panel" className={workspacePresentation ? "mt-3" : ""}>
        {solutionAllowed && (displayedSolution || displayedSolutions) ? (
          <div data-testid="coding-solution-body" className="space-y-3.5">
            {parsedSolutions?.explanationMarkdown ? (
              <div
                data-testid="coding-solution-explanation"
                className="coding-problem-prose coding-challenge-description"
              >
                {renderRichCodingMarkdown(parsedSolutions.explanationMarkdown)}
              </div>
            ) : null}

            <div className="overflow-hidden rounded-xl border border-[var(--theme-code-border,rgba(0,0,0,0.08))] bg-[var(--theme-code-bg,#f4f4f5)]">
              <div className="flex flex-nowrap items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-2 py-1.5">
                <div
                  role="tablist"
                  aria-label="Solution language"
                  className="flex min-w-0 flex-1 flex-nowrap items-center gap-0.5 overflow-x-auto"
                >
                  {solutionLanguageTabs.map((langId) => {
                    const isSelected = activeLangKey === langId;
                    const hasBundledCode = codeByLanguage[langId] !== undefined;
                    return (
                      <button
                        key={langId}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        title={getCodingLanguageLabel(langId)}
                        data-testid={`coding-solution-lang-${langId}`}
                        onClick={() => setSolutionLang(langId)}
                        className={`coding-challenge-compact-btn shrink-0 whitespace-nowrap cursor-pointer rounded-md border-0 px-2 py-0.5 text-[11px] transition-colors ${
                          isSelected
                            ? "bg-[var(--surface-inset,#ededed)] font-semibold text-[var(--text-strong,#161616)]"
                            : hasBundledCode
                              ? "bg-transparent font-medium text-[var(--text-weak,#52525b)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
                              : "bg-transparent font-normal text-[var(--text-muted,#737373)] opacity-70 hover:opacity-100"
                        }`}
                      >
                        {getSolutionTabShortLabel(langId)}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  data-testid="coding-solution-copy"
                  onClick={() => handleCopyText("solution", activeCode)}
                  className="coding-challenge-compact-btn inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-[6px] border-0 bg-transparent px-1.5 text-[11px] text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
                >
                  {copiedExampleId === "solution" ? (
                    <Check size={11} aria-hidden="true" />
                  ) : (
                    <Copy size={11} aria-hidden="true" />
                  )}
                  <span>{copiedExampleId === "solution" ? "Copied" : "Copy"}</span>
                </button>
              </div>

              {isFallback && (
                <div
                  data-testid="coding-solution-fallback-notice"
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 py-1.5 text-[11.5px] text-[var(--text-weak,#52525b)]"
                >
                  <span>
                    No {requestedLangLabel} solution bundled — showing {displayedLangLabel}.
                  </span>
                  {onRequestLanguageSolution && (
                    <button
                      type="button"
                      data-testid="coding-solution-ask-lang"
                      onClick={() => onRequestLanguageSolution(requestedLangLabel)}
                      className="coding-challenge-compact-btn cursor-pointer rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#ededed)]"
                    >
                      Ask Sara for {requestedLangLabel}
                    </button>
                  )}
                </div>
              )}

              <pre
                data-keep-theme="true"
                data-testid="coding-solution-code"
                className="coding-slim-scroll m-0 overflow-x-auto whitespace-pre-wrap break-words px-3.5 pt-3 pb-4 font-mono text-[11.5px] leading-relaxed text-[var(--text-strong,#161616)]"
              >
                <code>{activeCode}</code>
              </pre>
            </div>
          </div>
        ) : (
          <div className="coding-workspace-example-card flex flex-col items-start gap-3 rounded-xl border-0 p-4">
            <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-weak,#52525b)]">
              Locked until you pass every test case, or reveal it explicitly below.
            </p>
            {onRequestRevealSolution &&
              (confirmingReveal ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="coding-reveal-confirm"
                    onClick={() => {
                      setConfirmingReveal(false);
                      onRequestRevealSolution();
                    }}
                    className="coding-challenge-compact-btn cursor-pointer rounded-full bg-[var(--text-strong,#161616)] px-3 py-1 text-[11.5px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90"
                  >
                    Confirm reveal
                  </button>
                  <button
                    type="button"
                    data-testid="coding-reveal-cancel"
                    onClick={() => setConfirmingReveal(false)}
                    className="coding-challenge-compact-btn cursor-pointer rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-3 py-1 text-[11.5px] text-[var(--text-weak,#525252)] hover:bg-[var(--surface-inset,#ededed)]"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid="coding-reveal-request"
                  onClick={() => setConfirmingReveal(true)}
                  className="coding-challenge-compact-btn coding-subtle-btn inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-inset,#ededed)]"
                >
                  <Eye size={12.5} aria-hidden="true" />
                  <span>Reveal model solution</span>
                </button>
              ))}
          </div>
        )}
      </div>
    );
  };

  const problemContent = (
    <>
      {workspacePresentation && problemTab === "solution" ? (
        renderSolutionView()
      ) : workspacePresentation && problemTab === "submissions" ? (
        <div data-testid="coding-submissions-panel" className="mt-3 space-y-2">
          {submissions.length === 0 ? (
            <div className="coding-workspace-example-card rounded-xl border-0 p-4 text-[12.5px] text-[var(--text-weak,#52525b)]">
              No submissions in this session yet.
            </div>
          ) : (
            submissions.map((entry) => (
              <div
                key={entry.id}
                data-testid={`coding-submission-row-${entry.attemptNumber}`}
                className="coding-workspace-example-card flex items-center justify-between gap-2 rounded-xl border-0 px-3.5 py-2.5 text-[12px]"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`font-semibold ${
                        entry.verdict.tone === "pass"
                          ? "text-[var(--sara-emerald-text,#047857)]"
                          : entry.verdict.tone === "fail"
                            ? "text-[var(--sara-rose-text,#be123c)]"
                            : "text-[var(--sara-amber-text,#b45309)]"
                      }`}
                    >
                      {entry.verdict.label}
                    </span>
                    <span className="rounded bg-[var(--surface-inset,#ededed)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-weak,#52525b)]">
                      {getCodingLanguageLabel(entry.language)}
                    </span>
                  </div>
                  <p className="m-0 mt-0.5 text-[11px] tabular-nums text-[var(--text-muted,#737373)]">
                    Attempt {entry.attemptNumber} · {entry.passedCount}/{entry.totalCount} cases
                    {entry.runtimeMs !== undefined ? ` · ${formatRuntimeMs(entry.runtimeMs)}` : ""}
                  </p>
                </div>
                {onRestoreSubmission && (
                  <button
                    type="button"
                    data-testid={`coding-restore-submission-${entry.attemptNumber}`}
                    onClick={() => onRestoreSubmission(entry)}
                    className="coding-challenge-compact-btn coding-subtle-btn shrink-0 cursor-pointer rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#ededed)]"
                  >
                    Restore
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        <>
          {/* Exact LeetCode layout: Large bold title + compact pills -> Description -> Examples -> Constraints -> Hints */}
          {workspacePresentation && (
            <div className="mt-1 mb-4">
              <h2 className="m-0 text-[22px] font-bold leading-[1.3] tracking-[-0.02em] text-[var(--text-strong,#161616)]">
                {challenge.title}
              </h2>
              {(grade?.passed || challenge.topic || totalHints > 0) && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  {grade?.passed && (
                    <span
                      data-testid="coding-solved-badge"
                      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11.5px] font-medium text-emerald-500"
                    >
                      <CheckCircle2 size={11.5} aria-hidden="true" />
                      <span>Solved</span>
                    </span>
                  )}
                  {challenge.topic && (
                    <span className="coding-lc-meta-pill inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-medium">
                      {challenge.topic}
                    </span>
                  )}
                  {totalHints > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setRevealedHintCount((c) => Math.max(1, c));
                        document
                          .querySelector('[data-testid="coding-hints-section"]')
                          ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                      }}
                      className="coding-challenge-compact-btn coding-lc-meta-pill inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium transition-colors"
                    >
                      <Lightbulb size={11.5} aria-hidden="true" />
                      <span>Hint</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Problem statement in LeetCode order: Description -> Examples -> Constraints -> Hints */}
          {(() => {
            const { beforeConstraints, constraintsSection, hasProseExamples } =
              splitProblemPromptAtConstraints(challenge.prompt);
            const sampleHeadingPrefix = hasProseExamples ? "Sample Case" : "Example";
            return (
              <div data-testid="coding-problem-statement" className="coding-problem-prose">
                <div className="text-[13.5px] leading-[1.68]">
                  {renderRichCodingMarkdown(beforeConstraints, challenge.starterCode)}
                </div>

                {/* Structured public examples (exact LeetCode open-canvas style: zero card box, zero borders) */}
                {workspacePresentation && publicTestCases.length > 0 && (
                  <div className="mt-5 space-y-5" data-testid="coding-problem-examples">
                    {publicTestCases.map((tc, index) => {
                      const parsed = parseAssertionExample(tc.assertionCode, challenge.starterCode);
                      const inputSummary = parsed
                        ? parsed.args
                            .map((arg) => (arg.name ? `${arg.name} = ${arg.value}` : arg.value))
                            .join(", ")
                        : null;
                      const copyValue = parsed
                        ? `Input: ${inputSummary}\nOutput: ${parsed.expected}`
                        : (tc.assertionCode ?? "");
                      return (
                        <div key={tc.id} className="group space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex min-w-0 items-center gap-1.5 text-[13.5px] font-semibold tracking-[-0.005em] text-[var(--text-strong,#161616)]">
                              <span className="shrink-0 whitespace-nowrap">
                                {sampleHeadingPrefix} {index + 1}:
                              </span>
                              {tc.name ? (
                                <span className="truncate text-[12px] font-normal text-[var(--text-muted,#737373)]">
                                  {tc.name}
                                </span>
                              ) : null}
                              {!parsed && bypassesSandbox && (
                                <span className="rounded bg-[var(--surface-inset,#ededed)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-muted,#737373)]">
                                  {getCodingLanguageLabel(challenge.language) === "JavaScript"
                                    ? "JS"
                                    : getCodingLanguageLabel(challenge.language)}
                                </span>
                              )}
                            </span>
                            {copyValue && (
                              <button
                                type="button"
                                aria-label={`Copy example ${index + 1}`}
                                onClick={() => handleCopyText(tc.id, copyValue)}
                                className="coding-challenge-compact-btn inline-flex h-6 cursor-pointer items-center gap-1 rounded-[6px] border-0 bg-transparent px-1.5 text-[11px] text-[var(--text-muted,#737373)] opacity-60 transition-opacity hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] hover:opacity-100 group-hover:opacity-100"
                              >
                                {copiedExampleId === tc.id ? (
                                  <Check size={11} aria-hidden="true" />
                                ) : (
                                  <Copy size={11} aria-hidden="true" />
                                )}
                                <span>{copiedExampleId === tc.id ? "Copied" : "Copy"}</span>
                              </button>
                            )}
                          </div>
                          <div className="coding-problem-example-block">
                            {parsed ? (
                              <div className="space-y-2 text-[13.5px] leading-[1.6]">
                                <div>
                                  <span className="font-semibold text-[var(--text-strong,#161616)]">
                                    Input:{" "}
                                  </span>
                                  <span className="coding-lc-val">{inputSummary}</span>
                                </div>
                                <div>
                                  <span className="font-semibold text-[var(--text-strong,#161616)]">
                                    Output:{" "}
                                  </span>
                                  <span className="coding-lc-val">{parsed.expected}</span>
                                </div>
                              </div>
                            ) : (
                              tc.assertionCode && (
                                <pre
                                  data-keep-theme="true"
                                  className="coding-slim-scroll m-0 overflow-hidden whitespace-pre-wrap break-words font-mono text-[12px] leading-[1.6] text-[var(--text-strong,#161616)]"
                                >
                                  {tc.assertionCode}
                                </pre>
                              )
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {constraintsSection && (
                  <div className="mt-6 text-[13.5px] leading-[1.68]">
                    {renderRichCodingMarkdown(constraintsSection, challenge.starterCode)}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Progressive Hints (LeetCode-style stacked hairline accordion rows) */}
          {totalHints > 0 && (
            <div
              data-testid="coding-hints-section"
              className="coding-hint-row mt-6 border-t border-b"
            >
              {hints.map((hint, idx) => {
                const isRevealed = idx < revealedHintCount;
                const isNextHint = idx === revealedHintCount;
                return (
                  <div key={idx} className={idx > 0 ? "coding-hint-row border-t" : ""}>
                    <button
                      type="button"
                      data-testid={
                        isNextHint ? "coding-hint-next-button" : `coding-hint-row-${idx + 1}`
                      }
                      aria-expanded={isRevealed}
                      onClick={() => {
                        if (isRevealed) {
                          setRevealedHintCount(idx);
                        } else {
                          setRevealedHintCount((c) => Math.max(c, idx + 1));
                        }
                      }}
                      className="coding-challenge-compact-btn flex w-full cursor-pointer items-center justify-between gap-2 border-0 bg-transparent px-0.5 py-2.5 text-left text-[12.5px] font-medium text-[var(--text-weak,#52525b)] transition-colors hover:text-[var(--text-strong,#161616)]"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Lightbulb size={13.5} strokeWidth={1.85} aria-hidden="true" />
                        <span>Hint {idx + 1}</span>
                      </span>
                      {isRevealed ? (
                        <ChevronDown
                          size={14}
                          aria-hidden="true"
                          className="shrink-0 text-[var(--text-muted,#737373)]"
                        />
                      ) : (
                        <ChevronRight
                          size={14}
                          aria-hidden="true"
                          className="shrink-0 text-[var(--text-muted,#737373)]"
                        />
                      )}
                    </button>
                    {isRevealed && (
                      <div className="coding-problem-prose pb-3 pl-6 text-[12.5px] leading-[1.6] text-[var(--text-weak,#52525b)]">
                        {renderRichCodingMarkdown(hint)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </>
  );
  const codeContent = (
    <>
      {/* Code Editor (LeetCode seamless sub-toolbar + edge-to-edge borderless editor) */}
      <div
        className={workspacePresentation ? "flex min-h-0 flex-1 flex-col" : "mt-3"}
        onKeyDownCapture={handleEditorModeKeyDown}
      >
        {workspacePresentation && (
          <div className="coding-lc-subtoolbar flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-3">
            <div className="flex min-w-0 items-center gap-2">
              <CodingLanguageDropdown
                value={selectedLanguage}
                options={languageOptions}
                onChange={handleLanguageChange}
                disabled={isSubmitting}
                flat
                align="left"
              />
              <span
                className="h-3 w-[1px] shrink-0 bg-[var(--border-weak,rgba(0,0,0,0.12))]"
                aria-hidden="true"
              />
              <button
                type="button"
                data-testid="coding-auto-toggle"
                aria-pressed={editorSettings.autocomplete}
                title={
                  editorSettings.autocomplete
                    ? "Autocomplete: On — click to disable (interview mode)"
                    : "Autocomplete: Off (interview mode) — click to enable"
                }
                onClick={() => updateEditorSettings({ autocomplete: !editorSettings.autocomplete })}
                className={`coding-challenge-compact-btn inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[5px] border-0 bg-transparent px-1.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--surface-inset,#ededed)] ${
                  editorSettings.autocomplete
                    ? "text-[var(--text-strong,#161616)]"
                    : "text-[var(--text-muted,#737373)] line-through opacity-65 hover:opacity-100"
                }`}
              >
                <span>Auto</span>
              </button>
            </div>
            <div
              className="flex shrink-0 items-center gap-0.5"
              role="group"
              aria-label="Editor tools"
            >
              {clientMounted && (
                <>
                  <button
                    type="button"
                    data-testid="coding-undo-button"
                    aria-label="Undo"
                    title="Undo (Cmd/Ctrl+Z)"
                    disabled={isSubmitting || !historyState.canUndo}
                    onClick={() => codeEditorRef.current?.undo()}
                    className="coding-challenge-compact-btn inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--text-weak,#52525b)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Undo2 size={13.5} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-testid="coding-redo-button"
                    aria-label="Redo"
                    title="Redo (Cmd/Ctrl+Shift+Z)"
                    disabled={isSubmitting || !historyState.canRedo}
                    onClick={() => codeEditorRef.current?.redo()}
                    className="coding-challenge-compact-btn inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--text-weak,#52525b)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Redo2 size={13.5} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-testid="coding-search-button"
                    aria-label="Find in code"
                    title="Find (Cmd/Ctrl+F)"
                    onClick={() => codeEditorRef.current?.openSearch()}
                    className="coding-challenge-compact-btn inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--text-weak,#52525b)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
                  >
                    <Search size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-testid="coding-format-button"
                    aria-label={
                      formatFeedback === "formatted"
                        ? "Code formatted"
                        : formatFeedback === "unchanged"
                          ? "Already formatted"
                          : "Format code"
                    }
                    title={
                      formatFeedback === "formatted"
                        ? "Formatted"
                        : formatFeedback === "unchanged"
                          ? "Already formatted"
                          : `Format code (${tabLabel} · Shift+Alt+F)`
                    }
                    onClick={() => {
                      const outcome = codeEditorRef.current?.format() ?? "unchanged";
                      setFormatFeedback(outcome);
                      if (formatTimerRef.current !== null)
                        window.clearTimeout(formatTimerRef.current);
                      formatTimerRef.current = window.setTimeout(
                        () => setFormatFeedback(null),
                        1200
                      );
                    }}
                    className={`coding-challenge-compact-btn inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent transition-colors hover:bg-[var(--surface-inset,#ededed)] ${
                      formatFeedback === "formatted"
                        ? "text-[var(--sara-emerald-text,#047857)]"
                        : "text-[var(--text-weak,#52525b)] hover:text-[var(--text-strong,#161616)]"
                    }`}
                  >
                    {formatFeedback ? (
                      <Check size={13.5} aria-hidden="true" />
                    ) : (
                      <Braces size={13} aria-hidden="true" />
                    )}
                  </button>
                </>
              )}
              <button
                type="button"
                data-testid="coding-reset-button"
                aria-label="Reset to starter code"
                title="Reset to starter code"
                disabled={isResetDisabled}
                onClick={() => {
                  const resetTarget = generateLanguageStarterCode(
                    selectedLanguage,
                    initialLanguage,
                    challenge.starterCode ?? "",
                    challenge.title
                  );
                  lastAutoStarterRef.current = resetTarget;
                  updateDraft({ code: resetTarget });
                }}
                className="coding-challenge-compact-btn inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--text-weak,#52525b)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCcw size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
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
        {(() => {
          const textareaFallback = (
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
          );
          if (!clientMounted) return textareaFallback;
          return (
            <Suspense fallback={textareaFallback}>
              <div
                className={
                  workspacePresentation
                    ? "coding-cm-frame flex min-h-0 flex-1 flex-col overflow-hidden border-0 bg-transparent"
                    : "contents"
                }
              >
                <LazyCodingCodeEditor
                  ref={codeEditorRef}
                  editorId={`coding-editor-${challenge.id}`}
                  ariaLabel={
                    workspacePresentation
                      ? `Code editor (${selectedLanguageLabel})`
                      : `Your solution (${selectedLanguageLabel})`
                  }
                  describedById={`coding-editor-hint-${challenge.id}`}
                  language={selectedLanguage}
                  value={code}
                  onChange={handleEditorTextChange}
                  keyboardMode={editorKeyboardMode}
                  onToggleKeyboardMode={handleToggleEditorKeyboardMode}
                  diagnostics={
                    workspacePresentation ? activeWorkspaceResult?.diagnostics : grade?.diagnostics
                  }
                  disabled={isSubmitting}
                  workspacePresentation={workspacePresentation}
                  settings={editorSettings}
                  onCursorChange={workspacePresentation ? setCursorPos : undefined}
                  onHistoryChange={workspacePresentation ? setHistoryState : undefined}
                  onRunShortcut={workspacePresentation ? handleEditorRunShortcut : undefined}
                />
                {workspacePresentation && (
                  <div
                    data-testid="coding-editor-statusbar"
                    className="coding-editor-statusbar flex shrink-0 items-center justify-between gap-2 px-3 py-1 font-mono text-[10.5px] tabular-nums text-[var(--text-muted,#737373)]"
                  >
                    <span className="flex min-w-0 items-center gap-2 truncate">
                      <span>Saved</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {editorSettings.wordWrap && <span>Wrap</span>}
                      <span>
                        Ln {cursorPos.line}, Col {cursorPos.col}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Spaces: {effectiveTabSize}</span>
                    </span>
                  </div>
                )}
              </div>
            </Suspense>
          );
        })()}
        {workspacePresentation ? (
          <div className="coding-lc-actionbar flex shrink-0 items-center justify-between gap-2 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] px-3 py-1.5">
            <span
              id={`coding-editor-hint-${challenge.id}`}
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className="sr-only"
            >
              {editorKeyboardModeHint}
              {editorKeyboardMode === "indentation" ? ` · ${editorRunHint}` : ""}
            </span>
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
              className="coding-challenge-compact-btn inline-flex h-7 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-md border-0 bg-transparent px-1.5 text-[11px] font-medium text-[var(--text-muted,#737373)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#3b5cf6)]"
            >
              {editorKeyboardMode === "indentation" ? (
                <>
                  <span className="sm:hidden">Tab mode</span>
                  <span className="hidden sm:inline">Use focus navigation</span>
                </>
              ) : (
                "Use indentation"
              )}
            </button>
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
              {grade ? (
                <span className="truncate text-[11px] tabular-nums text-[var(--text-muted,#737373)]">
                  Attempt {grade.attemptNumber}
                </span>
              ) : null}
              {canRunPreview && (
                <button
                  type="button"
                  data-testid="coding-run-button"
                  disabled={!ready || busy}
                  onClick={handleRunPreview}
                  className="coding-challenge-compact-btn coding-lc-run-btn inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border-0 px-3 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Play size={12} strokeWidth={2.2} aria-hidden="true" />
                  <span>{isRunning ? "Running…" : "Run"}</span>
                </button>
              )}
              <button
                type="button"
                data-testid="coding-submit-button"
                title={
                  usesReviewOnlySubmit
                    ? "Automated hidden-test grading runs for JS/TS and compatible Python challenges."
                    : undefined
                }
                disabled={!ready || busy}
                onClick={handleRunSubmit}
                className="coding-challenge-compact-btn coding-lc-submit-btn inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border-0 px-3.5 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45"
              >
                {usesReviewOnlySubmit || canRunPreview ? (
                  <Send size={12} strokeWidth={2.2} aria-hidden="true" />
                ) : (
                  <Play size={12} strokeWidth={2.2} aria-hidden="true" />
                )}
                <span>
                  {isSubmitting
                    ? usesReviewOnlySubmit
                      ? "Sending…"
                      : "Submitting…"
                    : usesReviewOnlySubmit
                      ? "Submit for review"
                      : canRunPreview
                        ? "Submit"
                        : "Run & Submit"}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <>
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
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <span className="text-[11.5px] text-[var(--text-weak,#52525b)]">
                {grade
                  ? `Attempt ${grade.attemptNumber}`
                  : bypassesSandbox
                    ? ""
                    : "Sandboxed execution · 30s timeout"}
              </span>
              <button
                type="button"
                data-testid="coding-submit-button"
                disabled={!ready || isSubmitting}
                onClick={handleRunSubmit}
                className="coding-challenge-compact-btn inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--text-strong,#161616)] px-4 py-1.5 text-[12px] font-medium text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {bypassesSandbox ? (
                  <Send size={12} strokeWidth={2.2} aria-hidden="true" />
                ) : (
                  <Play size={12} strokeWidth={2.2} aria-hidden="true" />
                )}
                <span>
                  {isSubmitting
                    ? "Running tests…"
                    : bypassesSandbox
                      ? "Submit for review"
                      : "Run & Submit"}
                </span>
              </button>
            </div>
          </>
        )}
      </div>

      {/* Dedicated LeetCode-style resizable bottom panel in workspace mode */}
      {workspacePresentation ? (
        <div
          data-testid="coding-bottom-tray"
          style={trayOpen ? { height: `${trayHeightPx}px` } : undefined}
          className={`coding-bottom-tray flex flex-col overflow-hidden border-t border-[var(--border-weak,rgba(0,0,0,0.08))] bg-transparent ${
            trayOpen ? "coding-bottom-tray-open" : ""
          }`}
        >
          {trayOpen && (
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize test panel"
              aria-valuemin={116}
              aria-valuemax={420}
              aria-valuenow={trayHeightPx}
              tabIndex={0}
              data-testid="coding-tray-resizer"
              onPointerDown={handleTrayPointerDown}
              onKeyDown={(e) => {
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  persistTrayHeight(trayHeightPx + 24);
                } else if (e.key === "ArrowDown") {
                  e.preventDefault();
                  persistTrayHeight(trayHeightPx - 24);
                }
              }}
              className="coding-tray-resizer group flex h-2 shrink-0 cursor-row-resize items-center justify-center transition-colors hover:bg-[var(--surface-inset,#e5e7eb)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--theme-focus-ring,#3b5cf6)]"
            >
              <span className="h-[2.5px] w-9 rounded-full bg-[rgba(0,0,0,0.2)] opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
            </div>
          )}
          <div
            className={`flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-3 ${
              trayOpen ? "pb-1.5 pt-0.5" : "py-1.5"
            }`}
          >
            <div
              className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
              role="tablist"
              aria-label="Coding output tabs"
            >
              <button
                type="button"
                role="tab"
                data-testid="coding-tray-tab-testcase"
                aria-selected={bottomTab === "testcase"}
                onClick={() => {
                  setBottomTab("testcase");
                  setTrayOpen(true);
                }}
                className={`coding-challenge-compact-btn coding-lc-tab inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap px-2 text-[12px] transition-colors ${
                  bottomTab === "testcase" ? "coding-lc-tab-active" : "font-normal"
                }`}
              >
                <CheckCircle2
                  size={12.5}
                  className={`shrink-0 ${bottomTab === "testcase" ? "text-emerald-500" : "opacity-75"}`}
                  aria-hidden="true"
                />
                <span>Testcase</span>
              </button>
              <span className="coding-lc-tab-sep" aria-hidden="true" />
              <button
                type="button"
                role="tab"
                data-testid="coding-tray-tab-result"
                aria-selected={bottomTab === "result"}
                onClick={() => {
                  setBottomTab("result");
                  setTrayOpen(true);
                }}
                className={`coding-challenge-compact-btn coding-lc-tab inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap px-2 text-[12px] transition-colors ${
                  bottomTab === "result" ? "coding-lc-tab-active" : "font-normal"
                }`}
              >
                <Terminal
                  size={12.5}
                  className={`shrink-0 ${bottomTab === "result" ? "text-emerald-500" : "opacity-75"}`}
                  aria-hidden="true"
                />
                <span>Test Result</span>
              </button>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {activeWorkspaceResult && workspaceVerdict && bottomTab !== "result" ? (
                <span
                  data-testid="coding-result-counts"
                  className={`shrink-0 whitespace-nowrap text-[11px] font-medium tabular-nums sm:text-[11.5px] ${
                    workspaceVerdict.tone === "pass"
                      ? "text-[var(--sara-emerald-text,#047857)]"
                      : workspaceVerdict.tone === "fail"
                        ? "text-[var(--sara-rose-text,#be123c)]"
                        : "text-[var(--sara-amber-text,#b45309)]"
                  }`}
                >
                  {activeWorkspaceResult.passedCount}/{activeWorkspaceResult.totalCount} passed
                </span>
              ) : null}
              <button
                type="button"
                data-testid="coding-tray-toggle"
                aria-label={trayOpen ? "Collapse test panel" : "Expand test panel"}
                aria-expanded={trayOpen}
                onClick={() => setTrayOpen((prev) => !prev)}
                className="coding-challenge-compact-btn coding-tray-collapse-btn inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
              >
                {trayOpen ? (
                  <ChevronDown size={14} aria-hidden="true" />
                ) : (
                  <ChevronUp size={14} aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {trayOpen && (
            <div className="min-h-0 flex-1 overflow-y-auto px-3.5 pt-2.5 pb-4 text-[12px]">
              {bottomTab === "testcase" && (
                <div>
                  {(() => {
                    const shownPublicCases =
                      bypassesSandbox && canRunPreview ? translatedPythonCases : publicTestCases;
                    const effectiveCaseIndex =
                      activeCaseIndex >= shownPublicCases.length + customCases.length
                        ? 0
                        : activeCaseIndex;
                    const handleAddCustomCase = () => {
                      const nextNum = customCaseSeqRef.current++;
                      const template = buildCustomAssertionTemplate(
                        selectedLanguage,
                        challenge.starterCode,
                        publicTestCases[0]?.assertionCode
                      );
                      const nextCase: CodingCustomTestCase = {
                        id: String(nextNum),
                        name: `Custom ${nextNum}`,
                        assertionCode: template,
                      };
                      setCustomCases((prev) => {
                        const updated = [...prev, nextCase];
                        setActiveCaseIndex(shownPublicCases.length + updated.length - 1);
                        return updated;
                      });
                    };
                    if (shownPublicCases.length === 0 && customCases.length === 0) {
                      return (
                        <div className="flex flex-col gap-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            {canRunPreview && (
                              <button
                                type="button"
                                data-testid="coding-add-custom-case"
                                aria-label={`Add custom ${selectedLanguageLabel} test case`}
                                onClick={handleAddCustomCase}
                                className="coding-challenge-compact-btn coding-add-case-btn inline-flex h-7 cursor-pointer items-center gap-1 rounded-md bg-transparent px-2 text-[11.5px] font-medium text-[var(--text-weak,#52525b)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
                              >
                                <Plus size={12} aria-hidden="true" />
                                <span>Add {selectedLanguageLabel} assertion</span>
                              </button>
                            )}
                          </div>
                          <p className="m-0 text-[11.5px] leading-relaxed text-[var(--text-weak,#52525b)]">
                            {bypassesSandbox && canRunPreview
                              ? `Runs your ${selectedLanguageLabel} code directly with stdout/stderr in Test Result.`
                              : `No public preview cases. Click ${bypassesSandbox ? "Submit for review" : "Submit"} to evaluate.`}
                          </p>
                        </div>
                      );
                    }
                    return (
                      <>
                        <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
                          {shownPublicCases.map((tc, index) => (
                            <button
                              key={tc.id}
                              type="button"
                              onClick={() => setActiveCaseIndex(index)}
                              className={`coding-challenge-compact-btn cursor-pointer rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                                effectiveCaseIndex === index
                                  ? "coding-case-pill-active"
                                  : "coding-case-pill-inactive hover:bg-[var(--surface-inset,#ededed)]"
                              }`}
                            >
                              Case {index + 1}
                            </button>
                          ))}
                          {customCases.map((cc, cIndex) => {
                            const combinedIndex = shownPublicCases.length + cIndex;
                            return (
                              <span
                                key={cc.id}
                                className={`inline-flex items-center rounded-md transition-colors ${
                                  effectiveCaseIndex === combinedIndex
                                    ? "coding-case-pill-active"
                                    : "coding-case-pill-inactive hover:bg-[var(--surface-inset,#ededed)]"
                                }`}
                              >
                                <button
                                  type="button"
                                  data-testid={`coding-custom-case-tab-${cIndex + 1}`}
                                  onClick={() => setActiveCaseIndex(combinedIndex)}
                                  className="coding-challenge-compact-btn cursor-pointer border-0 bg-transparent px-2 py-1 text-[11.5px] font-medium text-inherit"
                                >
                                  {cc.name}
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Remove ${cc.name}`}
                                  onClick={() => {
                                    setCustomCases((prev) =>
                                      prev.filter((item) => item.id !== cc.id)
                                    );
                                    setActiveCaseIndex((prev) => Math.max(0, prev - 1));
                                  }}
                                  className="coding-challenge-compact-btn mr-1 inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-[var(--text-muted,#737373)] hover:text-[var(--text-strong,#161616)]"
                                >
                                  <X size={10} aria-hidden="true" />
                                </button>
                              </span>
                            );
                          })}
                          {canRunPreview && customCases.length < 5 && (
                            <button
                              type="button"
                              data-testid="coding-add-custom-case"
                              aria-label="Add custom test case"
                              title="Add custom test case"
                              onClick={handleAddCustomCase}
                              className="coding-challenge-compact-btn coding-add-case-btn inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-weak,#52525b)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
                            >
                              <Plus size={12.5} aria-hidden="true" />
                            </button>
                          )}
                          {(!bypassesSandbox || canAutoSubmitPython) &&
                            challenge.hiddenTestCount > 0 && (
                              <span className="px-1.5 text-[11px] tabular-nums text-[var(--text-muted,#737373)]">
                                +{challenge.hiddenTestCount} hidden on submit
                              </span>
                            )}
                        </div>
                        {(() => {
                          const isCustom = effectiveCaseIndex >= shownPublicCases.length;
                          if (isCustom) {
                            const selectedCustom =
                              customCases[effectiveCaseIndex - shownPublicCases.length];
                            if (!selectedCustom) return null;
                            return (
                              <div className="coding-workspace-example-card rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] p-2">
                                <label
                                  htmlFor={`coding-custom-case-${challenge.id}-${selectedCustom.id}`}
                                  className="mb-1 block text-[10.5px] font-medium text-[var(--text-muted,#737373)]"
                                >
                                  {selectedCustom.name} assertion ({selectedLanguageLabel} · runs on
                                  Run)
                                </label>
                                <textarea
                                  id={`coding-custom-case-${challenge.id}-${selectedCustom.id}`}
                                  data-testid="coding-custom-case-input"
                                  value={selectedCustom.assertionCode ?? ""}
                                  onChange={(e) => {
                                    const nextVal = e.target.value;
                                    setCustomCases((prev) =>
                                      prev.map((item) =>
                                        item.id === selectedCustom.id
                                          ? { ...item, assertionCode: nextVal }
                                          : item
                                      )
                                    );
                                  }}
                                  rows={2}
                                  spellCheck={false}
                                  className="w-full resize-y rounded border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-1.5 font-mono text-[11.5px] text-[var(--text-strong,#161616)] outline-none focus:border-[var(--theme-focus-ring,#3b5cf6)]"
                                />
                              </div>
                            );
                          }
                          const selectedCase =
                            shownPublicCases[effectiveCaseIndex] ?? shownPublicCases[0];
                          if (!selectedCase) return null;
                          const isTranslatedPythonCase =
                            selectedLanguage === "python" &&
                            bypassesSandbox &&
                            translatedPythonCases.length > 0;
                          const parsedCase = parseAssertionExample(
                            selectedCase.assertionCode,
                            challenge.starterCode
                          );
                          const caseInputSummary = parsedCase
                            ? parsedCase.args
                                .map((arg) => (arg.name ? `${arg.name} = ${arg.value}` : arg.value))
                                .join(", ")
                            : null;
                          return parsedCase ? (
                            <div data-testid="coding-testcase-card" className="space-y-3 pt-0.5">
                              {parsedCase.args.map((arg, argIdx) => (
                                <div key={argIdx} className="space-y-1">
                                  <div className="text-[11.5px] font-medium text-[var(--text-muted,#737373)]">
                                    {arg.name || `arg${argIdx + 1}`} =
                                  </div>
                                  <div className="coding-lc-testcase-field overflow-x-auto whitespace-pre-wrap break-words rounded-lg px-3 py-2 font-mono text-[12.5px] leading-[1.5]">
                                    {arg.value}
                                  </div>
                                </div>
                              ))}
                              <span className="sr-only">
                                Input: {caseInputSummary} Output: {parsedCase.expected}
                              </span>
                            </div>
                          ) : (
                            <div
                              data-testid="coding-testcase-card"
                              className="coding-lc-testcase-field rounded-lg px-3 py-2.5"
                            >
                              {(selectedCase.name || isTranslatedPythonCase || bypassesSandbox) && (
                                <div className="mb-1.5 flex items-center justify-between gap-2">
                                  {selectedCase.name ? (
                                    <p className="m-0 text-[11px] font-medium text-[var(--text-muted,#737373)]">
                                      {selectedCase.name}
                                    </p>
                                  ) : (
                                    <span />
                                  )}
                                  {isTranslatedPythonCase ? (
                                    <span className="rounded bg-[var(--surface-inset,#ededed)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-weak,#52525b)]">
                                      Python
                                    </span>
                                  ) : bypassesSandbox ? (
                                    <span className="rounded bg-[var(--surface-inset,#ededed)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-muted,#737373)]">
                                      {getCodingLanguageLabel(challenge.language) === "JavaScript"
                                        ? "JS"
                                        : getCodingLanguageLabel(challenge.language)}
                                    </span>
                                  ) : null}
                                </div>
                              )}
                              <pre
                                data-keep-theme="true"
                                className="coding-slim-scroll m-0 overflow-x-auto whitespace-pre-wrap break-words bg-transparent p-0 font-mono text-[11.5px] leading-[1.6] text-[var(--text-strong,#161616)]"
                              >
                                {selectedCase.assertionCode ?? "Evaluated on submit."}
                              </pre>
                            </div>
                          );
                        })()}
                      </>
                    );
                  })()}
                </div>
              )}

              {bottomTab === "result" && (
                <div
                  data-testid="coding-result-panel"
                  data-status={
                    isRunning || isSubmitting
                      ? "running"
                      : (activeWorkspaceResult?.testResult.status ?? "pending")
                  }
                >
                  {isRunning || isSubmitting ? (
                    <div
                      data-testid="coding-result-running"
                      className="flex items-center gap-2 py-2 text-[12.5px] text-[var(--text-weak,#52525b)]"
                    >
                      <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                      <span>
                        {isSubmitting
                          ? "Evaluating submission…"
                          : `Running ${selectedLanguageLabel} in sandbox…`}
                      </span>
                    </div>
                  ) : activeWorkspaceResult && workspaceVerdict ? (
                    <>
                      <div className="flex flex-wrap items-center gap-2.5">
                        {workspaceVerdict.tone === "pass" ? (
                          <CheckCircle2
                            size={16}
                            className="text-[var(--sara-emerald-text,#047857)]"
                            aria-hidden="true"
                          />
                        ) : workspaceVerdict.tone === "fail" ? (
                          <XCircle
                            size={16}
                            className="text-[var(--sara-rose-text,#be123c)]"
                            aria-hidden="true"
                          />
                        ) : (
                          <AlertTriangle
                            size={16}
                            className="text-[var(--sara-amber-text,#b45309)]"
                            aria-hidden="true"
                          />
                        )}
                        <span
                          data-testid="coding-result-badge"
                          className={`text-[14px] font-semibold tracking-tight ${
                            workspaceVerdict.tone === "pass"
                              ? "text-[var(--sara-emerald-text,#047857)]"
                              : workspaceVerdict.tone === "fail"
                                ? "text-[var(--sara-rose-text,#be123c)]"
                                : "text-[var(--sara-amber-text,#b45309)]"
                          }`}
                        >
                          {workspaceVerdict.label}
                        </span>
                        {activeWorkspaceResult.isPreview && (
                          <span
                            data-testid="coding-result-preview-tag"
                            className="text-[11px] font-medium text-[var(--text-weak,#52525b)]"
                          >
                            Run preview
                          </span>
                        )}
                        {isResultStale && (
                          <span
                            data-testid="coding-result-stale-tag"
                            className="coding-stale-pill rounded-full border-0 px-2.5 py-0.5 text-[11px] font-medium"
                          >
                            Code edited
                          </span>
                        )}
                        {totalRuntimeLabel && (
                          <span
                            data-testid="coding-result-runtime"
                            className="rounded-full border-0 bg-[var(--surface-inset,#ededed)] px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-weak,#52525b)]"
                          >
                            Runtime: {totalRuntimeLabel}
                          </span>
                        )}
                        <span className="text-[11px] tabular-nums text-[var(--text-muted,#737373)]">
                          {activeWorkspaceResult.passedCount}/{activeWorkspaceResult.totalCount}{" "}
                          {activeWorkspaceResult.isPreview &&
                          (!bypassesSandbox || canAutoSubmitPython) &&
                          challenge.hiddenTestCount > 0
                            ? "run (hidden skipped)"
                            : "cases"}
                          {activeWorkspaceResult.attemptNumber !== null
                            ? ` · Attempt ${activeWorkspaceResult.attemptNumber}`
                            : ""}
                        </span>
                      </div>

                      {activeWorkspaceResult.caseResults.length > 0 && (
                        <div className="mt-2.5">
                          <div className="mb-2 flex flex-wrap gap-1.5">
                            {activeWorkspaceResult.caseResults.map((c, idx) => (
                              <button
                                key={c.id}
                                type="button"
                                data-testid={`coding-case-${c.id}`}
                                onClick={() => setActiveResultCaseIndex(idx)}
                                className={`coding-challenge-compact-btn inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-medium transition-colors ${
                                  activeResultCaseIndex === idx
                                    ? "coding-case-pill-active"
                                    : "coding-case-pill-inactive hover:bg-[var(--surface-inset,#ededed)]"
                                }`}
                              >
                                {c.passed ? (
                                  <CheckCircle2
                                    size={11.5}
                                    className="text-[var(--sara-emerald-text,#047857)]"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <XCircle
                                    size={11.5}
                                    className="text-[var(--sara-rose-text,#be123c)]"
                                    aria-hidden="true"
                                  />
                                )}
                                <span>
                                  {c.hidden
                                    ? `Hidden ${idx + 1}`
                                    : publicTestCases.some(
                                          (tc) =>
                                            tc.id === c.id ||
                                            `custom-${tc.id.replace(/[^a-zA-Z0-9_-]/g, "")}` ===
                                              c.id
                                        )
                                      ? `Case ${idx + 1}`
                                      : c.name}
                                </span>
                                {c.durationMs !== undefined && (
                                  <span className="text-[10.5px] tabular-nums text-[var(--text-weak,#737373)]">
                                    · {formatRuntimeMs(c.durationMs)}
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>
                          {(() => {
                            const selected =
                              activeWorkspaceResult.caseResults[activeResultCaseIndex] ??
                              activeWorkspaceResult.caseResults[0];
                            if (!selected) return null;
                            const hasDiff =
                              selected.expected !== undefined || selected.actual !== undefined;
                            const matchedCase =
                              publicTestCases.find((tc) => tc.id === selected.id) ??
                              translatedPythonCases.find(
                                (tc) =>
                                  tc.id === selected.id ||
                                  `custom-${tc.id.replace(/[^a-zA-Z0-9_-]/g, "")}` === selected.id
                              ) ??
                              customCases.find((cc) => `custom-${cc.id}` === selected.id);
                            if (!hasDiff && !selected.error && !matchedCase?.assertionCode) {
                              return null;
                            }
                            const parsedMatched = parseAssertionExample(
                              matchedCase?.assertionCode,
                              challenge.starterCode
                            );
                            const matchedInputSummary = parsedMatched
                              ? parsedMatched.args
                                  .map((arg) =>
                                    arg.name ? `${arg.name} = ${arg.value}` : arg.value
                                  )
                                  .join(", ")
                              : null;
                            return (
                              <div className="space-y-1.5">
                                {!hasDiff && !selected.error && matchedCase?.assertionCode && (
                                  <div
                                    data-testid="coding-result-assertion-card"
                                    className="coding-result-assertion-card rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-3 py-2"
                                  >
                                    {parsedMatched ? (
                                      <div className="coding-code-io space-y-0.5 text-[11.5px] text-[var(--text-strong,#161616)]">
                                        <div className="overflow-x-auto whitespace-pre-wrap break-words">
                                          <span className="font-semibold text-[var(--text-weak,#52525b)]">
                                            Input:{" "}
                                          </span>
                                          <span>{matchedInputSummary}</span>
                                        </div>
                                        <div className="overflow-x-auto whitespace-pre-wrap break-words">
                                          <span className="font-semibold text-[var(--text-weak,#52525b)]">
                                            Expected:{" "}
                                          </span>
                                          <span>{parsedMatched.expected}</span>
                                        </div>
                                      </div>
                                    ) : (
                                      <>
                                        <p className="m-0 mb-1 text-[10.5px] font-medium text-[var(--text-muted,#737373)]">
                                          {selected.passed ? "Passed assertion" : "Assertion"}
                                        </p>
                                        <pre
                                          data-keep-theme="true"
                                          className="coding-code-io m-0 overflow-x-auto whitespace-pre-wrap break-words bg-transparent p-0 text-[11.5px] text-[var(--text-strong,#161616)]"
                                        >
                                          {matchedCase.assertionCode}
                                        </pre>
                                      </>
                                    )}
                                  </div>
                                )}
                                {hasDiff && (
                                  <div
                                    data-testid="coding-result-assertion-card"
                                    className="coding-result-assertion-card coding-code-io space-y-1 rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-3 py-2 text-[11.5px] text-[var(--text-strong,#161616)]"
                                  >
                                    {matchedInputSummary && (
                                      <div className="overflow-x-auto whitespace-pre-wrap break-words">
                                        <span className="font-semibold text-[var(--text-weak,#52525b)]">
                                          Input:{" "}
                                        </span>
                                        <span>{matchedInputSummary}</span>
                                      </div>
                                    )}
                                    {selected.actual !== undefined && (
                                      <div className="overflow-x-auto whitespace-pre-wrap break-words">
                                        <span className="font-semibold text-[var(--text-weak,#52525b)]">
                                          Output:{" "}
                                        </span>
                                        <span
                                          className={
                                            selected.passed
                                              ? "text-[var(--sara-emerald-text,#047857)]"
                                              : "text-[var(--sara-rose-text,#be123c)]"
                                          }
                                        >
                                          {selected.actual || "(empty)"}
                                        </span>
                                      </div>
                                    )}
                                    {selected.expected !== undefined && (
                                      <div className="overflow-x-auto whitespace-pre-wrap break-words">
                                        <span className="font-semibold text-[var(--text-weak,#52525b)]">
                                          Expected:{" "}
                                        </span>
                                        <span>{selected.expected}</span>
                                      </div>
                                    )}
                                  </div>
                                )}
                                {selected.error && (
                                  <pre
                                    data-keep-theme="true"
                                    className="m-0 overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-[var(--sara-rose-stroke,#fecdd3)] bg-[var(--sara-rose-bg,#fff1f2)] px-3 py-2 font-mono text-[11.5px] text-[var(--sara-rose-text,#be123c)]"
                                  >
                                    {selected.error}
                                  </pre>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      )}

                      {activeWorkspaceResult.diagnostics.length > 0 && (
                        <div data-testid="coding-diagnostics-list" className="mt-2.5 space-y-1">
                          {activeWorkspaceResult.diagnostics.map((d, idx) => (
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

                      {(activeWorkspaceResult.testResult.stdout ||
                        activeWorkspaceResult.testResult.stderr ||
                        activeWorkspaceResult.testResult.message) && (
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
                            <span>Console output</span>
                          </button>
                          {outputOpen && (
                            <div data-testid="coding-output-body" className="mt-2 space-y-2">
                              {activeWorkspaceResult.testResult.message && (
                                <p className="text-[11.5px] text-[var(--sara-amber-text,#92400e)]">
                                  {activeWorkspaceResult.testResult.message}
                                </p>
                              )}
                              {activeWorkspaceResult.testResult.stdout && (
                                <pre
                                  data-keep-theme="true"
                                  className="max-h-40 overflow-auto rounded-lg border border-[var(--theme-code-border,rgba(0,0,0,0.08))] bg-[var(--theme-code-bg,#f4f4f5)] p-2.5 font-mono text-[11px] text-[var(--text-strong,#161616)]"
                                >
                                  {activeWorkspaceResult.testResult.stdout}
                                </pre>
                              )}
                              {activeWorkspaceResult.testResult.stdoutTruncated && (
                                <p className="text-[11px] text-[var(--sara-amber-text,#b45309)]">
                                  Stdout truncated at 64 KiB.
                                </p>
                              )}
                              {activeWorkspaceResult.testResult.stderr && (
                                <pre
                                  data-keep-theme="true"
                                  className="max-h-40 overflow-auto rounded-lg border border-[var(--sara-rose-stroke,#fecdd3)] bg-[var(--sara-rose-bg,#fff1f2)] p-2.5 font-mono text-[11px] text-[var(--sara-rose-text,#881337)]"
                                >
                                  {activeWorkspaceResult.testResult.stderr}
                                </pre>
                              )}
                              {activeWorkspaceResult.testResult.stderrTruncated && (
                                <p className="text-[11px] text-[var(--sara-amber-text,#b45309)]">
                                  Stderr truncated at 64 KiB.
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="m-0 text-[var(--text-muted,#737373)]">
                      Run your code to see test results and diagnostics.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Test Result Panel (inline card) */}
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
                        <pre
                          data-keep-theme="true"
                          className="max-h-48 overflow-auto rounded-lg border border-[var(--theme-code-border,rgba(0,0,0,0.08))] bg-[var(--theme-code-bg,#f4f4f5)] p-2.5 font-mono text-[11px] text-[var(--text-strong,#161616)]"
                        >
                          {testResult.stdout}
                        </pre>
                      )}
                      {testResult.stdoutTruncated && (
                        <p className="text-[11px] text-[var(--sara-amber-text,#b45309)]">
                          Stdout truncated at 64 KiB.
                        </p>
                      )}
                      {testResult.stderr && (
                        <pre
                          data-keep-theme="true"
                          className="max-h-48 overflow-auto rounded-lg border border-[var(--sara-rose-stroke,#fecdd3)] bg-[var(--sara-rose-bg,#fff1f2)] p-2.5 font-mono text-[11px] text-[var(--sara-rose-text,#881337)]"
                        >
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

          {/* Solution Reveal Panel (inline card) */}
          <div
            data-testid="coding-solution-panel"
            className="mt-3 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] pt-2.5"
          >
            {solutionAllowed && (displayedSolution || displayedSolutions) ? (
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
                {solutionOpen && <div className="mt-2">{renderSolutionView()}</div>}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11.5px] text-[var(--text-weak,#52525b)]">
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
                      className="coding-challenge-compact-btn -ml-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 bg-transparent px-2 py-1 text-[11.5px] font-medium text-[var(--text-weak,#52525b)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
                    >
                      <Eye size={12} aria-hidden="true" />
                      <span>Reveal model solution</span>
                    </button>
                  ))}
              </div>
            )}
          </div>
        </>
      )}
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
