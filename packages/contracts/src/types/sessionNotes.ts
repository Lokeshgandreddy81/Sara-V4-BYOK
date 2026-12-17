export const SESSION_NOTES_TOOL_NAMES = ["upsert_session_note", "append_note_highlight"] as const;

export type SessionNotesToolName = (typeof SESSION_NOTES_TOOL_NAMES)[number];

/** Autosave debounce interval from learnharness/plugins/session-notes/src/documents.ts */
export const SESSION_NOTES_AUTOSAVE_MS = 500;

/** Optimistic concurrency conflict notice from learnharness/plugins/session-notes/src/documents.ts */
export const SESSION_NOTES_CONFLICT_MESSAGE =
  "This note changed outside this editor. Your text is still here, but it was not saved.";

export interface NoteHighlight {
  id: string;
  text: string;
  label?: string | undefined;
  source?: string | undefined;
  section?: string | undefined;
  createdAt: number;
}

export interface NoteSection {
  level: 1 | 2 | 3 | 4 | 5 | 6;
  heading: string;
  body: string;
  lineStart: number;
  lineEnd: number;
}

export interface NoteCodeFence {
  from: number;
  to: number;
  bodyFrom: number;
  bodyTo: number;
  language: string;
  code: string;
  complete: boolean;
  isDiagram: boolean;
}

export interface NoteRenderSpan {
  from: number;
  to: number;
  block: boolean;
  kind:
    | "heading"
    | "code"
    | "diagram"
    | "math"
    | "blockquote"
    | "list"
    | "table"
    | "thematicBreak"
    | "inlineCode"
    | "inlineMath"
    | "strong"
    | "emphasis"
    | "delete"
    | "link";
  language?: string | undefined;
  source: string;
}

/** Content-addressed snapshot matching learnharness/plugins/session-notes/src/storage.ts */
export interface NoteSnapshot {
  text: string;
  /** SHA-256 hex content identity, not persisted metadata. null denotes a missing note. */
  revision: string | null;
}

/** Optimistic concurrency save outcome matching learnharness/plugins/session-notes/src/storage.ts */
export type NoteSaveResult =
  { status: "saved"; revision: NoteSnapshot["revision"] } | { status: "conflict" };

export interface SessionNote {
  id: string;
  conversationId: string;
  title: string;
  content: string;
  highlights: NoteHighlight[];
  topic?: string | undefined;
  /** SHA-256 hex digest of the persisted UTF-8 content, or null if unsaved/empty. */
  revision: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface UpsertSessionNoteInput {
  noteId?: string | undefined;
  title: string;
  content: string;
  topic?: string | undefined;
  /** When true, appends `content` as a new paragraph using LearnHarness appendParagraph semantics. */
  append?: boolean | undefined;
  /** Optional expected SHA-256 revision (or null) for optimistic concurrency checks. */
  expectedRevision?: string | null | undefined;
  highlights?:
    | Array<{
        text: string;
        label?: string | undefined;
        source?: string | undefined;
        section?: string | undefined;
      }>
    | undefined;
}

export interface AppendNoteHighlightInput {
  noteId?: string | undefined;
  text: string;
  label?: string | undefined;
  source?: string | undefined;
  section?: string | undefined;
  /** When true (default), also appends the highlight text as a paragraph/callout in the markdown content. */
  appendToMarkdown?: boolean | undefined;
}

export interface SessionNotesSlashCommandPayload {
  command: "notes";
  topic?: string | undefined;
}

export interface SessionNotesMetadata {
  mode: "notes";
  activeNoteId?: string | undefined;
  title?: string | undefined;
  topic?: string | undefined;
  highlightCount?: number | undefined;
  sectionCount?: number | undefined;
  revision?: string | null | undefined;
  updatedAt?: number | undefined;
}

/**
 * Exact port of `appendParagraph` from `learnharness/plugins/session-notes/src/documents.ts`:
 * adds the exact selection, supplying only the missing paragraph break.
 */
export function appendNoteParagraph(note: string, selection: string): string {
  if (!note) return selection;
  if (/(?:\r\n|\n|\r(?!\n))[\t ]*(?:\r\n|\n|\r)$/.test(note)) return note + selection;
  const ending = /(\r\n|\n|\r)[\t ]*$/.exec(note)?.[1];
  return note + (ending ?? "\n\n") + selection;
}

/**
 * Exact port of session ID validation from `learnharness/plugins/session-notes/src/backend.ts`:
 * allows 1–250 `[A-Za-z0-9_-]` characters and rejects Windows reserved device names.
 */
export function isValidNoteSessionId(sessionId: string): boolean {
  return (
    /^[A-Za-z0-9_-]{1,250}$/.test(sessionId) &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(sessionId)
  );
}

/**
 * Checks for unpaired UTF-16 surrogates, matching `learnharness/plugins/session-notes/src/backend.ts`.
 */
export function hasLoneSurrogates(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        i++;
      } else {
        return true;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}
