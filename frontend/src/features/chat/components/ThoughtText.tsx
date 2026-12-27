import type React from "react";
import { useMemo, useState } from "react";
import { Check, ChevronRight, Code2, Copy, FileCode2 } from "lucide-react";
import { InlineMarkdown } from "./inlineMarkdown";
import { usePacedText } from "./pacedText";
import { rejoinLines } from "./thoughtLines";

type ThoughtBlock =
  | { type: "title"; text: string }
  | { type: "prose"; text: string }
  | { type: "list"; items: string[] }
  | { type: "code"; text: string; language?: string | undefined; forceCollapse?: boolean };

/** Fenced blocks this long fold by default so raw schemas don't dominate the reasoning trace. */
const COLLAPSE_CODE_MIN_LINES = 4;
/** Single-line un-fenced JSON longer than this folds to avoid leaking minified payloads as prose. */
const COLLAPSE_INLINE_JSON_MIN_CHARS = 64;

/** Removes stray inline triple-backtick markers that models occasionally leave mid-sentence. */
function cleanInlineFences(line: string): string {
  return line.replace(/`{3,}([^\s`]+)?/g, (_, label: string | undefined) =>
    label ? `\`${label}\`` : ""
  );
}

/** Single-line minified JSON/array payloads left un-fenced in model reasoning. */
function isInlineJsonLine(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.length >= 16 &&
    ((trimmed.startsWith("{") && /}\.?$/.test(trimmed)) ||
      (trimmed.startsWith("[") && /]\.?$/.test(trimmed))) &&
    /"[\w$-]+"\s*:/.test(trimmed)
  );
}

/** Pretty-prints valid JSON when unfolded so inspected payloads read cleanly instead of minified. */
function formatIfJson(text: string): string {
  const cleaned = text.trim().replace(/\.$/, "");
  try {
    return JSON.stringify(JSON.parse(cleaned), null, 2);
  } catch {
    return text;
  }
}

/** Theme-adaptive JSON syntax tokenizing (keys, strings, numbers/bools/null, punctuation). */
const JSON_TOKENS =
  /("(?:\\.|[^"\\])*"(?=\s*:))|("(?:\\.|[^"\\])*")|(\b-?\d+(?:\.\d+)?\b|\btrue\b|\bfalse\b|\bnull\b)|([{}[\]:,])/g;

function renderThoughtCode(text: string, isJson: boolean) {
  if (!isJson) return text;
  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  for (const match of text.matchAll(JSON_TOKENS)) {
    const start = match.index ?? 0;
    if (start > cursor) nodes.push(text.slice(cursor, start));
    const [full, key, str, numOrBool, punct] = match;
    if (key) {
      nodes.push(
        <span key={start} className="chat-json-key">
          {full}
        </span>
      );
    } else if (str) {
      nodes.push(
        <span key={start} className="chat-json-str">
          {full}
        </span>
      );
    } else if (numOrBool) {
      nodes.push(
        <span key={start} className="chat-json-num">
          {full}
        </span>
      );
    } else if (punct) {
      nodes.push(
        <span key={start} className="chat-json-punct">
          {full}
        </span>
      );
    }
    cursor = start + full.length;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

function ThoughtCodeBlock({
  text,
  language,
  forceCollapse = false,
}: {
  text: string;
  language?: string | undefined;
  forceCollapse?: boolean | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const isJson = language === "json" || (!language && /^\s*[[{]/.test(text));
  const rawLines = text.split("\n");
  const isCollapsible = forceCollapse || rawLines.length >= COLLAPSE_CODE_MIN_LINES;
  const shouldPrettyPrint = forceCollapse && isJson && rawLines.length === 1;
  const formatted = useMemo(
    () => (shouldPrettyPrint ? formatIfJson(text) : text),
    [shouldPrettyPrint, text]
  );
  const lineCount = formatted.split("\n").length;
  const label = language ? language.toUpperCase() : isJson ? "JSON" : "Code";
  const Icon = isJson ? FileCode2 : Code2;
  const preview = useMemo(() => formatted.replace(/\s+/g, " ").trim(), [formatted]);

  const copy = (event: React.MouseEvent) => {
    event.stopPropagation();
    void navigator.clipboard?.writeText(formatted).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_400);
    });
  };

  if (!isCollapsible) {
    return (
      <div className="chat-thought-code max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-[7px] px-3 py-2 font-mono text-[11.5px] leading-[1.6] cool-scrollbar">
        {text}
      </div>
    );
  }

  return (
    <div className="chat-thought-code-disclosure w-full min-w-0 overflow-hidden rounded-[7px] bg-[color-mix(in_srgb,var(--text-strong,#161616)_3.5%,transparent)]">
      <div className="flex h-[30px] items-center">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="group flex h-full min-w-0 flex-1 items-center gap-1.5 border-0 bg-transparent pl-2.5 pr-1 text-left font-sans text-[11.5px] leading-4 text-[color-mix(in_srgb,var(--text-strong,#161616)_72%,var(--surface-base,#ffffff))] transition-colors hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_3%,transparent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--theme-focus-ring)]"
        >
          <span className="flex w-[112px] shrink-0 items-center gap-1.5">
            <Icon
              size={13}
              strokeWidth={1.7}
              aria-hidden="true"
              className="shrink-0 text-[var(--text-muted,#5c616a)]"
            />
            <span className="shrink-0 font-medium tracking-[0.01em]">{label}</span>
            <span className="shrink-0 font-normal tabular-nums text-[var(--text-muted,#5c616a)] before:mr-1.5 before:opacity-55 before:content-['·']">
              {lineCount} {lineCount === 1 ? "line" : "lines"}
            </span>
          </span>
          {!open && (
            <span className="min-w-0 flex-1 truncate pl-1 font-mono text-[11px] font-normal text-[color-mix(in_srgb,var(--text-muted,#5c616a)_92%,var(--surface-base,#ffffff))]">
              {preview}
            </span>
          )}
        </button>
        {open && (
          <button
            type="button"
            onClick={copy}
            aria-label={copied ? "Copied snippet" : "Copy snippet"}
            className="mr-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] border-0 bg-transparent text-[var(--text-muted,#5c616a)] opacity-75 transition-colors hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_6%,transparent)] hover:text-[var(--text-strong,#161616)] hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)]"
          >
            {copied ? <Check size={11.5} /> : <Copy size={11.5} />}
          </button>
        )}
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-label={open ? `Collapse ${label}` : `Expand ${label}`}
          tabIndex={-1}
          className="mr-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] border-0 bg-transparent text-[var(--text-muted,#5c616a)] opacity-75 transition-colors hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_6%,transparent)] hover:text-[var(--text-strong,#161616)] hover:opacity-100"
        >
          <ChevronRight
            size={12.5}
            strokeWidth={1.75}
            aria-hidden="true"
            className={`transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
          />
        </button>
      </div>
      <div className="chat-activity-collapse" data-open={open} aria-hidden={!open} inert={!open}>
        <div>
          <div className="chat-thought-code max-h-52 overflow-auto whitespace-pre-wrap break-words border-t border-[color-mix(in_srgb,var(--text-strong,#161616)_8%,transparent)] px-3 py-2 font-mono text-[11.5px] leading-[1.6] cool-scrollbar">
            {renderThoughtCode(formatted, isJson)}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Reasoning is notes, not a finished document, so only its outline is formatted: titles, lists
 * and code. A visual drafted in a thought is left as code rather than drawn.
 */
function thoughtBlocks(text: string): ThoughtBlock[] {
  const blocks: ThoughtBlock[] = [];
  let code: { lines: string[]; language?: string | undefined } | null = null;
  let prose: string[] = [];
  let listItems: string[] = [];

  const endProse = () => {
    if (prose.length > 0) {
      blocks.push({ type: "prose", text: prose.join("  \n") });
      prose = [];
    }
  };
  const endList = () => {
    if (listItems.length > 0) {
      blocks.push({ type: "list", items: listItems });
      listItems = [];
    }
  };

  for (const line of text.split("\n")) {
    const fence = /^\s*(?:`{3,}|~{3,})\s*([^\s`~]*)?/.exec(line);
    if (fence) {
      if (code) {
        blocks.push({ type: "code", text: code.lines.join("\n"), language: code.language });
        code = null;
      } else {
        endProse();
        endList();
        const lang = fence[1]?.trim().toLowerCase();
        code = { lines: [], ...(lang ? { language: lang } : {}) };
      }
    } else if (code) {
      code.lines.push(line);
    } else if (!line.trim()) {
      endProse();
      endList();
    } else {
      const title = /^(?:#{1,6}\s+(.+?)|\*\*([^*]+)\*\*)\s*$/.exec(line);
      const bullet = /^\s*[-*+]\s+(.+)$/.exec(line);
      if (title) {
        endProse();
        endList();
        blocks.push({ type: "title", text: (title[1] ?? title[2]!).trim() });
      } else if (bullet) {
        endProse();
        listItems.push(cleanInlineFences(bullet[1]!));
      } else if (isInlineJsonLine(line)) {
        endProse();
        endList();
        const trimmed = line.trim();
        blocks.push({
          type: "code",
          text: trimmed,
          language: "json",
          forceCollapse: trimmed.length >= COLLAPSE_INLINE_JSON_MIN_CHARS,
        });
      } else {
        endList();
        prose.push(cleanInlineFences(line));
      }
    }
  }
  endProse();
  endList();
  if (code?.lines.length) {
    blocks.push({ type: "code", text: code.lines.join("\n"), language: code.language });
  }
  return blocks;
}

export function ThoughtText({ text, isActive }: { text: string; isActive: boolean }) {
  const whole = useMemo(() => rejoinLines(text), [text]);
  const { text: shown } = usePacedText(whole, isActive);
  const blocks = thoughtBlocks(shown);
  return (
    <div className="chat-thought-text min-w-0 space-y-2.5 text-[12.5px] leading-[1.6] text-[var(--text-muted,#5c616a)]">
      {blocks.map((block, index) => {
        if (block.type === "code") {
          return (
            <ThoughtCodeBlock
              key={index}
              text={block.text}
              language={block.language}
              forceCollapse={block.forceCollapse}
            />
          );
        }
        if (block.type === "list") {
          return (
            <div key={index} className="space-y-1 pl-2.5">
              {block.items.map((item, i) => (
                <div key={i} className="flex min-w-0 items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className="mt-[0.66em] h-[3.5px] w-[3.5px] shrink-0 rounded-full bg-[var(--text-muted,#5c616a)] opacity-65"
                  />
                  <span className="min-w-0 flex-1 break-words">
                    <InlineMarkdown text={item} />
                  </span>
                </div>
              ))}
            </div>
          );
        }
        if (block.type === "title") {
          return (
            <div
              key={index}
              className="chat-thought-title pt-1 text-[12px] font-medium tracking-[-0.005em] text-[color-mix(in_srgb,var(--text-strong,#161616)_76%,var(--surface-base,#ffffff))] break-words"
            >
              <InlineMarkdown text={block.text} />
            </div>
          );
        }
        return (
          <div key={index} className="break-words">
            <InlineMarkdown text={block.text} />
          </div>
        );
      })}
    </div>
  );
}
