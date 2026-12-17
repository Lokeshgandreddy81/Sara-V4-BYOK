import { randomUUID } from "node:crypto";
import type {
  NoteCodeFence,
  NoteHighlight,
  NoteRenderSpan,
  NoteSection,
  SessionNote,
} from "@charan-interiors/contracts";

// ─── LearnHarness markdown.ts port ───────────────────────────────────────────

/**
 * Exact fence completion check ported from `learnharness/plugins/session-notes/src/markdown.ts`.
 */
export function completeFence(source: string, type: "code" | "math"): boolean {
  const lines = source.split("\n");
  const opener = (type === "code" ? /^ {0,3}(`{3,}|~{3,})/ : /^ {0,3}(\${2,})/).exec(
    lines[0] ?? ""
  )?.[1];
  if (!opener) return type === "code";
  const closer = /^ {0,3}(`{3,}|~{3,}|\${2,})[\t ]*$/.exec(lines.at(-1) ?? "")?.[1];
  return lines.length > 1 && !!closer && closer[0] === opener[0] && closer.length >= opener.length;
}

export interface ProjectedNoteMarkdown {
  sections: NoteSection[];
  spans: NoteRenderSpan[];
  fences: NoteCodeFence[];
  takeaways: string[];
}

function isEscaped(text: string, offset: number): boolean {
  let count = 0;
  let idx = offset;
  while (idx > 0 && text[--idx] === "\\") count++;
  return count % 2 !== 0;
}

/**
 * Projects a Markdown session note into structured sections, top-level render spans,
 * fenced code/diagram blocks, and key takeaways — preserving LearnHarness `markdown.ts`
 * fence-completion, diagram (`mermaid`) classification, and legacy LaTeX `\[...\]`/`\(...\)` rules.
 */
export function projectNoteMarkdown(text: string): ProjectedNoteMarkdown {
  const normalized = text.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const lineOffsets: number[] = [];
  let cursor = 0;
  for (const line of lines) {
    lineOffsets.push(cursor);
    cursor += line.length + 1;
  }

  const sections: NoteSection[] = [];
  const spans: NoteRenderSpan[] = [];
  const fences: NoteCodeFence[] = [];
  const takeaways: string[] = [];

  let i = 0;
  let currentSection: {
    level: 1 | 2 | 3 | 4 | 5 | 6;
    heading: string;
    lineStart: number;
    bodyLines: string[];
  } | null = null;

  const flushSection = (endLine: number) => {
    if (!currentSection) return;
    sections.push({
      level: currentSection.level,
      heading: currentSection.heading,
      body: currentSection.bodyLines.join("\n").trim(),
      lineStart: currentSection.lineStart,
      lineEnd: Math.max(currentSection.lineStart, endLine),
    });
    currentSection = null;
  };

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const lineFrom = lineOffsets[i] ?? 0;

    // 1. Fenced code block (``` or ~~~)
    const codeOpen = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/.exec(line);
    if (codeOpen) {
      const marker = codeOpen[1]!;
      const info = (codeOpen[2] ?? "").trim();
      const language = info.split(/\s+/)[0] ?? "";
      const startIdx = i;
      let endIdx = i;
      let closed = false;
      for (let j = i + 1; j < lines.length; j++) {
        endIdx = j;
        const closeMatch = /^ {0,3}(`{3,}|~{3,})[\t ]*$/.exec(lines[j] ?? "");
        if (
          closeMatch &&
          closeMatch[1]![0] === marker[0] &&
          closeMatch[1]!.length >= marker.length
        ) {
          closed = true;
          break;
        }
      }
      const blockTo = (lineOffsets[endIdx] ?? 0) + (lines[endIdx]?.length ?? 0);
      const source = normalized.slice(lineFrom, blockTo);
      const isComplete = closed && completeFence(source, "code");
      const bodyLines = closed ? lines.slice(startIdx + 1, endIdx) : lines.slice(startIdx + 1);
      const bodyFrom =
        startIdx + 1 < lines.length ? (lineOffsets[startIdx + 1] ?? blockTo) : blockTo;
      const bodyTo = closed ? Math.max(bodyFrom, (lineOffsets[endIdx] ?? blockTo) - 1) : blockTo;
      const isDiagram = language.toLowerCase() === "mermaid";

      if (isComplete) {
        spans.push({
          from: lineFrom,
          to: blockTo,
          block: true,
          kind: isDiagram ? "diagram" : "code",
          ...(language ? { language } : {}),
          source,
        });
      }
      fences.push({
        from: lineFrom,
        to: blockTo,
        bodyFrom,
        bodyTo,
        language,
        code: bodyLines.join("\n"),
        complete: isComplete,
        isDiagram,
      });

      if (currentSection) {
        for (let k = startIdx; k <= endIdx; k++) {
          currentSection.bodyLines.push(lines[k] ?? "");
        }
      }
      i = endIdx + 1;
      continue;
    }

    // 2. Display math fence ($$ ... $$)
    const mathOpen = /^ {0,3}(\${2,})[\t ]*$/.exec(line);
    if (mathOpen) {
      const marker = mathOpen[1]!;
      const startIdx = i;
      let endIdx = i;
      let closed = false;
      for (let j = i + 1; j < lines.length; j++) {
        endIdx = j;
        const closeMatch = /^ {0,3}(\${2,})[\t ]*$/.exec(lines[j] ?? "");
        if (closeMatch && closeMatch[1]!.length >= marker.length) {
          closed = true;
          break;
        }
      }
      const blockTo = (lineOffsets[endIdx] ?? 0) + (lines[endIdx]?.length ?? 0);
      const source = normalized.slice(lineFrom, blockTo);
      if (closed && completeFence(source, "math")) {
        spans.push({
          from: lineFrom,
          to: blockTo,
          block: true,
          kind: "math",
          source,
        });
      }
      if (currentSection) {
        for (let k = startIdx; k <= endIdx; k++) {
          currentSection.bodyLines.push(lines[k] ?? "");
        }
      }
      i = endIdx + 1;
      continue;
    }

    // 3. ATX Heading (# .. ######)
    const headingMatch = /^ {0,3}(#{1,6})(?:[\t ]+|$)(.*)$/.exec(line);
    if (headingMatch) {
      flushSection(i);
      const level = headingMatch[1]!.length as 1 | 2 | 3 | 4 | 5 | 6;
      const heading = (headingMatch[2] ?? "").replace(/[\t ]+#+[\t ]*$/, "").trim();
      const blockTo = lineFrom + line.length;
      spans.push({
        from: lineFrom,
        to: blockTo,
        block: true,
        kind: "heading",
        source: line,
      });
      currentSection = {
        level,
        heading,
        lineStart: i + 1,
        bodyLines: [],
      };
      i++;
      continue;
    }

    // 4. Thematic break (---, ***, ___)
    if (/^ {0,3}(?:([-*_])[\t ]*){3,}$/.test(line)) {
      spans.push({
        from: lineFrom,
        to: lineFrom + line.length,
        block: true,
        kind: "thematicBreak",
        source: line,
      });
      if (currentSection) currentSection.bodyLines.push(line);
      i++;
      continue;
    }

    // 5. Blockquote (> ...)
    if (/^ {0,3}>/.test(line)) {
      while (i < lines.length && /^ {0,3}>/.test(lines[i] ?? "")) {
        if (currentSection) currentSection.bodyLines.push(lines[i] ?? "");
        i++;
      }
      const endIdx = i - 1;
      const blockTo = (lineOffsets[endIdx] ?? 0) + (lines[endIdx]?.length ?? 0);
      spans.push({
        from: lineFrom,
        to: blockTo,
        block: true,
        kind: "blockquote",
        source: normalized.slice(lineFrom, blockTo),
      });
      continue;
    }

    // 6. List block (-, *, +, or 1.)
    if (/^ {0,3}(?:[-+*]|\d{1,9}[.)])(?:[\t ]+|$)/.test(line)) {
      const startIdx = i;
      const inTakeaways =
        currentSection !== null &&
        /takeaway|summary|highlight|key point/i.test(currentSection.heading);
      while (i < lines.length && /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?:[\t ]+|$)/.test(lines[i] ?? "")) {
        const itemLine = lines[i] ?? "";
        if (currentSection) currentSection.bodyLines.push(itemLine);
        if (inTakeaways) {
          const cleaned = itemLine.replace(/^ {0,3}(?:[-+*]|\d{1,9}[.)])[\t ]+/, "").trim();
          if (cleaned) takeaways.push(cleaned);
        }
        i++;
      }
      const endIdx = i - 1;
      const blockTo = (lineOffsets[endIdx] ?? 0) + (lines[endIdx]?.length ?? 0);
      spans.push({
        from: lineFrom,
        to: blockTo,
        block: true,
        kind: "list",
        source: normalized.slice(lineFrom, blockTo),
      });
      void startIdx;
      continue;
    }

    // 7. GFM Table (header row + separator row with ---)
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      /^[\t ]*\|?[\t :]*-{3,}[\t :]*(\|[\t :]*-{3,}[\t :]*)+\|?[\t ]*$/.test(lines[i + 1] ?? "")
    ) {
      const startIdx = i;
      i += 2;
      while (i < lines.length && (lines[i] ?? "").includes("|") && (lines[i] ?? "").trim() !== "") {
        i++;
      }
      const endIdx = i - 1;
      const blockTo = (lineOffsets[endIdx] ?? 0) + (lines[endIdx]?.length ?? 0);
      spans.push({
        from: lineFrom,
        to: blockTo,
        block: true,
        kind: "table",
        source: normalized.slice(lineFrom, blockTo),
      });
      if (currentSection) {
        for (let k = startIdx; k <= endIdx; k++) {
          currentSection.bodyLines.push(lines[k] ?? "");
        }
      }
      continue;
    }

    // 8. Legacy display math \[ ... \] on its own line (LearnHarness markdown.ts rule)
    if (line.startsWith("\\[") && !isEscaped(normalized, lineFrom)) {
      const closeOffset = normalized.indexOf("\\]", lineFrom + 2);
      if (closeOffset > lineFrom + 2) {
        const to = closeOffset + 2;
        const lineEnd = normalized.indexOf("\n", to);
        const blockTo = lineEnd < 0 ? normalized.length : lineEnd;
        if (
          normalized.slice(lineFrom + 2, closeOffset).trim() &&
          !normalized.slice(to, blockTo).trim()
        ) {
          spans.push({
            from: lineFrom,
            to: blockTo,
            block: true,
            kind: "math",
            source: normalized.slice(lineFrom, blockTo),
          });
          // Advance i past the line containing blockTo
          while (i < lines.length && (lineOffsets[i] ?? 0) + (lines[i]?.length ?? 0) < blockTo) {
            if (currentSection) currentSection.bodyLines.push(lines[i] ?? "");
            i++;
          }
          if (i < lines.length && currentSection) {
            currentSection.bodyLines.push(lines[i] ?? "");
          }
          i++;
          continue;
        }
      }
    }

    if (currentSection) {
      currentSection.bodyLines.push(line);
    }
    i++;
  }

  flushSection(lines.length);

  return { sections, spans, fences, takeaways };
}

/**
 * Extracts structured concept highlights from markdown text:
 * - `==highlighted phrase==` markers
 * - Callout blockquotes (`> [!NOTE] ...`, `> **Key Takeaway**: ...`)
 * - Bullet items under `## Key Takeaways` or `## Highlights`
 * Deduplicates case-insensitively against `existingHighlights`.
 */
export function extractNoteHighlights(
  markdown: string,
  existingHighlights: readonly NoteHighlight[] = [],
  now = Date.now()
): NoteHighlight[] {
  const seen = new Set(existingHighlights.map((h) => h.text.trim().toLowerCase()));
  const extracted: NoteHighlight[] = [];

  const pushHighlight = (text: string, label?: string, section?: string) => {
    const cleaned = text.trim();
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    extracted.push({
      id: `hl-${randomUUID().slice(0, 8)}`,
      text: cleaned,
      ...(label ? { label } : {}),
      ...(section ? { section } : {}),
      createdAt: now,
    });
  };

  // Strip fenced code blocks before scanning inline highlights
  const withoutFences = markdown.replace(
    /(^|\n) {0,3}(`{3,}|~{3,})[\s\S]*?(?:\n {0,3}\2[\t ]*(?=\n|$)|$)/g,
    "\n"
  );

  // 1. ==highlighted text==
  for (const match of withoutFences.matchAll(/==([^\n=][^=\n]{0,400}?)==/g)) {
    const phrase = match[1]?.trim();
    if (phrase) pushHighlight(phrase, "Highlight");
  }

  // 2. Callout blockquotes (> [!NOTE] ... or > **Takeaway**: ... or > **Key Takeaway:** ...)
  for (const match of withoutFences.matchAll(
    /^ {0,3}>[\t ]*(?:\[!(NOTE|TIP|IMPORTANT|KEY)\][\t ]*|\*\*(Key Takeaway|Takeaway|Highlight|Important):?\*\*:?[\t ]*)(.+)$/gim
  )) {
    const label = (match[1] ?? match[2] ?? "Note").trim();
    const body = (match[3] ?? "").trim();
    if (body) pushHighlight(body, label);
  }

  // 3. Bullet takeaways under Key Takeaways / Highlights sections
  const projected = projectNoteMarkdown(markdown);
  for (const section of projected.sections) {
    if (!/takeaway|highlight/i.test(section.heading)) continue;
    for (const line of section.body.split("\n")) {
      const bullet = /^ {0,3}(?:[-+*]|\d{1,9}[.)])[\t ]+(.+)$/.exec(line);
      if (bullet?.[1]) {
        pushHighlight(bullet[1], "Takeaway", section.heading);
      }
    }
  }

  return extracted;
}

/**
 * Deterministically serializes a SessionNote into clean Markdown suitable for export/copy,
 * preserving fenced code blocks, math, and structured highlights without duplicating an
 * existing top-level title or highlights section.
 */
export function formatSessionNoteMarkdown(
  note: Pick<SessionNote, "title" | "content" | "highlights" | "topic">
): string {
  const parts: string[] = [];
  const trimmedContent = note.content.trim();
  const hasTopHeading = /^#\s+/.test(trimmedContent);

  if (!hasTopHeading && note.title.trim()) {
    parts.push(`# ${note.title.trim()}`);
  }
  if (trimmedContent) {
    parts.push(trimmedContent);
  }

  if (note.highlights.length > 0 && !/^##\s+Highlights\b/im.test(trimmedContent)) {
    const highlightLines = note.highlights.map((h) => {
      const prefix = h.label ? `**${h.label}:** ` : "";
      return `- ${prefix}${h.text}`;
    });
    parts.push(`## Highlights\n\n${highlightLines.join("\n")}`);
  }

  return parts.join("\n\n").trim();
}

// ─── LearnHarness highlighting.ts port ───────────────────────────────────────

export interface CodeHighlightRange {
  from: number;
  to: number;
  token: string;
}

export type CodeHighlightResult =
  { status: "highlighted"; ranges: readonly CodeHighlightRange[] } | { status: "unsupported" };

export type CodeHighlightFn = (
  source: CodeSource,
  options: { signal: AbortSignal }
) => Promise<CodeHighlightResult>;

export type CodeSource = Readonly<{ text: string; language: string }>;

const keyOf = ({ language, text }: CodeSource) => `${language.length}:${language}${text}`;
const NO_COLORS: readonly CodeHighlightRange[] = [];
export const MAX_VISIBLE_HIGHLIGHT_BLOCKS = 16;
export const MAX_CACHED_HIGHLIGHT_BLOCKS = 24;
export const DEFAULT_HIGHLIGHT_DEBOUNCE_MS = 180;

/**
 * Exact port of `codeHighlighting` from `learnharness/plugins/session-notes/src/highlighting.ts`:
 * a bounded cache per editor keyed by complete source and language, never by absolute
 * document position, calling the host highlighter only after the learner pauses.
 */
export function createCodeHighlightCache(
  highlight: CodeHighlightFn,
  signal: AbortSignal,
  repaint: () => void,
  debounceMs = DEFAULT_HIGHLIGHT_DEBOUNCE_MS
) {
  const cache = new Map<string, readonly CodeHighlightRange[]>();
  let visible = new Map<string, CodeSource>();
  let pending: { key: string; controller: AbortController } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let quietUntil = 0;
  let disposed = false;

  function schedule() {
    clearTimeout(timer);
    if (disposed || signal.aborted || pending) return;
    const next = [...visible].find(([key]) => !cache.has(key));
    if (next) {
      timer = setTimeout(
        () => {
          void request(next[0], next[1]);
        },
        Math.max(0, quietUntil - Date.now())
      );
    }
  }

  async function request(key: string, snapshot: CodeSource) {
    const job = (pending = { key, controller: new AbortController() });
    let colors = NO_COLORS;
    try {
      const result = await highlight(snapshot, { signal: job.controller.signal });
      if (result.status === "highlighted") colors = result.ranges;
    } catch {
      // An aborted or unavailable highlighter leaves the source editable.
    }
    if (pending !== job || job.controller.signal.aborted || signal.aborted || disposed) return;
    pending = undefined;
    cache.set(key, colors);
    for (const old of cache.keys()) {
      if (cache.size <= MAX_CACHED_HIGHLIGHT_BLOCKS) break;
      if (!visible.has(old)) cache.delete(old);
    }
    if (colors.length) repaint();
    schedule();
  }

  function dispose() {
    disposed = true;
    clearTimeout(timer);
    pending?.controller.abort();
    pending = undefined;
    cache.clear();
    visible.clear();
    signal.removeEventListener("abort", dispose);
  }

  signal.addEventListener("abort", dispose, { once: true });

  return {
    update(sources: readonly CodeSource[], editing: boolean) {
      if (disposed || signal.aborted) return;
      visible = new Map(
        sources.slice(0, MAX_VISIBLE_HIGHLIGHT_BLOCKS).map((source) => [keyOf(source), source])
      );
      if (pending && !visible.has(pending.key)) {
        pending.controller.abort();
        pending = undefined;
      }
      if (editing) quietUntil = Date.now() + debounceMs;
      schedule();
    },
    get(source: CodeSource): readonly CodeHighlightRange[] {
      return cache.get(keyOf(source)) ?? NO_COLORS;
    },
    cacheSize(): number {
      return cache.size;
    },
    dispose,
  };
}
