import { SESSION_NOTES_CONFLICT_MESSAGE, type SessionNote } from "@charan-interiors/contracts";

export type NoteMarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: "code"; language: string; code: string }
  | { type: "blockquote"; lines: string[] }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "hr" }
  | { type: "paragraph"; text: string };

export type SessionNotesErrorKind = "read" | "save" | "conflict";

export interface SessionNotesErrorState {
  kind: SessionNotesErrorKind;
  message?: string | undefined;
}

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const FENCE_RE = /^(`{3,}|~{3,})\s*([^\s`~]*)/;
const HR_RE = /^(?:\*\s*){3,}$|^(?:-\s*){3,}$|^(?:_\s*){3,}$/;
const UL_RE = /^\s*[-*+]\s+(.+)$/;
const OL_RE = /^\s*\d+\.\s+(.+)$/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/;

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

/**
 * Parses structured Markdown note content into renderable block nodes.
 */
export function parseNoteMarkdownBlocks(markdown: string): NoteMarkdownBlock[] {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const blocks: NoteMarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i] ?? "";
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fenceMatch = FENCE_RE.exec(trimmed);
    if (fenceMatch) {
      const marker = fenceMatch[1] ?? "```";
      const fenceChar = marker[0] ?? "`";
      const language = (fenceMatch[2] ?? "").trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const candidate = lines[i] ?? "";
        const closeRe = new RegExp(`^\\s*${fenceChar === "~" ? "~" : "`"}{${marker.length},}\\s*$`);
        if (closeRe.test(candidate)) {
          i += 1;
          break;
        }
        codeLines.push(candidate);
        i += 1;
      }
      blocks.push({ type: "code", language, code: codeLines.join("\n") });
      continue;
    }

    // ATX Heading
    const headingMatch = HEADING_RE.exec(trimmed);
    if (headingMatch) {
      const level = Math.min(6, Math.max(1, (headingMatch[1] ?? "#").length)) as
        1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({ type: "heading", level, text: (headingMatch[2] ?? "").trim() });
      i += 1;
      continue;
    }

    // Horizontal rule
    if (HR_RE.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const candidate = (lines[i] ?? "").trim();
        if (!candidate.startsWith(">")) break;
        quoteLines.push(candidate.replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "blockquote", lines: quoteLines });
      continue;
    }

    // Pipe table
    const nextLine = lines[i + 1] ?? "";
    if (trimmed.includes("|") && TABLE_SEP_RE.test(nextLine)) {
      const headers = splitTableRow(rawLine);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length) {
        const candidate = (lines[i] ?? "").trim();
        if (!candidate || !candidate.includes("|")) break;
        rows.push(splitTableRow(candidate));
        i += 1;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // Unordered list
    if (UL_RE.test(rawLine)) {
      const items: string[] = [];
      while (i < lines.length) {
        const m = UL_RE.exec(lines[i] ?? "");
        if (!m) break;
        items.push((m[1] ?? "").trim());
        i += 1;
      }
      blocks.push({ type: "list", ordered: false, items });
      continue;
    }

    // Ordered list
    if (OL_RE.test(rawLine)) {
      const items: string[] = [];
      while (i < lines.length) {
        const m = OL_RE.exec(lines[i] ?? "");
        if (!m) break;
        items.push((m[1] ?? "").trim());
        i += 1;
      }
      blocks.push({ type: "list", ordered: true, items });
      continue;
    }

    // Paragraph
    const paragraphLines: string[] = [];
    while (i < lines.length) {
      const candidate = lines[i] ?? "";
      const cTrim = candidate.trim();
      if (
        !cTrim ||
        HEADING_RE.test(cTrim) ||
        FENCE_RE.test(cTrim) ||
        HR_RE.test(cTrim) ||
        cTrim.startsWith(">") ||
        UL_RE.test(candidate) ||
        OL_RE.test(candidate)
      ) {
        break;
      }
      paragraphLines.push(cTrim);
      i += 1;
    }
    blocks.push({ type: "paragraph", text: paragraphLines.join(" ") });
  }

  return blocks;
}

/**
 * Formats a SessionNote into a clean standalone Markdown document for copy/export.
 */
export function formatNoteForExport(
  note: Pick<SessionNote, "title" | "topic" | "content" | "highlights">
): string {
  const trimmedContent = note.content.trim();
  const hasTopHeading = /^#\s+/.test(trimmedContent);
  const parts: string[] = [];

  if (!hasTopHeading && note.title.trim()) {
    parts.push(`# ${note.title.trim()}`);
  }
  if (trimmedContent) {
    parts.push(trimmedContent);
  }
  if (note.highlights.length > 0 && !/##\s+Highlights\b/i.test(trimmedContent)) {
    const bulletLines = note.highlights.map((h) =>
      h.label ? `- **${h.label}:** ${h.text}` : `- ${h.text}`
    );
    parts.push(`## Highlights\n\n${bulletLines.join("\n")}`);
  }

  return `${parts.join("\n\n")}\n`;
}

/**
 * Generates a clean `.md` filename slug from a note title.
 */
export function formatNoteFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return `${slug || "session-notes"}.md`;
}

/**
 * Error heading copy matching LearnHarness `plugins/session-notes/src/panel.ts` & `documents.ts`.
 */
export function getNoteErrorHeading(kind: SessionNotesErrorKind): string {
  if (kind === "read") return "Could not open notes.";
  if (kind === "save") return "Could not save notes.";
  return SESSION_NOTES_CONFLICT_MESSAGE;
}

export function getNoteStatusLabel(state: {
  saving?: boolean | undefined;
  dirty?: boolean | undefined;
  reloading?: boolean | undefined;
  copied?: boolean | undefined;
}): string {
  if (state.reloading) return "Reloading saved note…";
  if (state.saving) return "Saving…";
  if (state.copied) return "Copied";
  if (state.dirty) return "Unsaved changes";
  return "Saved";
}
