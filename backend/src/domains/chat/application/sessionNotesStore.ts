import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, rename, rm } from "node:fs/promises";
import path from "node:path";
import {
  appendNoteParagraph,
  hasLoneSurrogates,
  isValidNoteSessionId,
  type AppendNoteHighlightInput,
  type NoteHighlight,
  type NoteSaveResult,
  type NoteSnapshot,
  type SessionNote,
  type SessionNotesMetadata,
  type UpsertSessionNoteInput,
} from "@charan-interiors/contracts";
import { extractNoteHighlights, projectNoteMarkdown } from "./sessionNotesMarkdown.js";

const isMissingFile = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as NodeJS.ErrnoException).code === "ENOENT";

export function computeNoteRevision(content: Uint8Array | string): string {
  const bytes = typeof content === "string" ? Buffer.from(content, "utf8") : content;
  return createHash("sha256").update(bytes).digest("hex");
}

async function readRegularUtf8File(file: string): Promise<NoteSnapshot> {
  const unsafe = () => new Error("The note is not a regular file.");
  try {
    if (!(await lstat(file)).isFile()) throw unsafe();
    const handle = await open(
      file,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
    );
    try {
      if (!(await handle.stat()).isFile()) throw unsafe();
      const bytes = await handle.readFile();
      return {
        text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
        revision: computeNoteRevision(bytes),
      };
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (!isMissingFile(error)) throw error;
    return { text: "", revision: null };
  }
}

/**
 * Atomic, serialized, content-addressed Markdown note storage ported from
 * `learnharness/plugins/session-notes/src/backend.ts`.
 */
export class FileNoteStorage {
  private readonly pending = new Map<string, Promise<unknown>>();

  constructor(private readonly dataDirectory: string) {}

  private ordered<T>(sessionId: string, operation: (file: string) => Promise<T>): Promise<T> {
    if (!isValidNoteSessionId(sessionId)) {
      return Promise.reject(new Error("Expected a valid saved session ID."));
    }
    const key = sessionId.toLowerCase();
    const job = (this.pending.get(key) ?? Promise.resolve())
      .catch(() => {})
      .then(async () => {
        await mkdir(this.dataDirectory, { recursive: true });
        return operation(path.join(this.dataDirectory, `${sessionId}.md`));
      });
    this.pending.set(key, job);
    const forget = () => {
      if (this.pending.get(key) === job) this.pending.delete(key);
    };
    void job.then(forget, forget);
    return job;
  }

  read(sessionId: string): Promise<NoteSnapshot> {
    return this.ordered(sessionId, readRegularUtf8File);
  }

  save(
    sessionId: string,
    text: string,
    expected: NoteSnapshot["revision"]
  ): Promise<NoteSaveResult> {
    if (
      typeof text !== "string" ||
      hasLoneSurrogates(text) ||
      (expected !== null && (typeof expected !== "string" || !/^[a-f0-9]{64}$/.test(expected)))
    ) {
      return Promise.reject(new Error("Expected note text and a valid note revision."));
    }
    return this.ordered(sessionId, async (file): Promise<NoteSaveResult> => {
      const content = Buffer.from(text, "utf8");
      const revision = computeNoteRevision(content);
      const prior = await readRegularUtf8File(file);
      // An identical retry (such as a lost reply) needs no second write.
      if (prior.revision === revision) return { status: "saved", revision };
      if (prior.revision !== expected) return { status: "conflict" };
      if (prior.revision === null && text === "") return { status: "saved", revision: null };

      const temporary = path.join(this.dataDirectory, `.note-${randomUUID()}.tmp`);
      const stage = await open(temporary, "wx", 0o600);
      try {
        try {
          await stage.writeFile(content);
        } finally {
          await stage.close();
        }
        if ((await readRegularUtf8File(file)).revision !== expected) {
          return { status: "conflict" };
        }
        await rename(temporary, file);
        return { status: "saved", revision };
      } finally {
        await rm(temporary, { force: true });
      }
    });
  }

  async drain(): Promise<void> {
    await Promise.allSettled(this.pending.values());
  }
}

export interface UpsertNoteOutcome {
  status: "saved" | "conflict";
  note: SessionNote;
  extractedHighlightsCount: number;
}

/**
 * Per-conversation structured session notes store with optional atomic disk persistence
 * via `FileNoteStorage`.
 */
export class SessionNotesStore {
  private readonly notesById = new Map<string, SessionNote>();
  private readonly noteIdByConversation = new Map<string, string>();
  private readonly fileStorage: FileNoteStorage | null;

  constructor(persistDir?: string) {
    this.fileStorage = persistDir ? new FileNoteStorage(persistDir) : null;
  }

  getNote(noteId: string): SessionNote | null {
    const note = this.notesById.get(noteId);
    return note ? structuredClone(note) : null;
  }

  getNoteByConversation(conversationId: string): SessionNote | null {
    const noteId = this.noteIdByConversation.get(conversationId);
    if (!noteId) return null;
    return this.getNote(noteId);
  }

  async upsertNote(
    conversationId: string,
    input: UpsertSessionNoteInput,
    now = Date.now()
  ): Promise<UpsertNoteOutcome> {
    const existingId = input.noteId ?? this.noteIdByConversation.get(conversationId);
    const existing = existingId ? this.notesById.get(existingId) : undefined;

    if (
      input.expectedRevision !== undefined &&
      (existing?.revision ?? null) !== input.expectedRevision
    ) {
      if (existing) {
        return {
          status: "conflict",
          note: structuredClone(existing),
          extractedHighlightsCount: 0,
        };
      }
      const placeholder: SessionNote = {
        id: existingId ?? `note-${randomUUID().slice(0, 8)}`,
        conversationId,
        title: input.title,
        content: "",
        highlights: [],
        revision: null,
        createdAt: now,
        updatedAt: now,
      };
      return { status: "conflict", note: placeholder, extractedHighlightsCount: 0 };
    }

    const nextContent =
      input.append && existing
        ? appendNoteParagraph(existing.content, input.content)
        : input.content;

    const priorRevision = existing?.revision ?? null;
    let nextRevision: string | null = nextContent ? computeNoteRevision(nextContent) : null;

    if (this.fileStorage && isValidNoteSessionId(conversationId)) {
      const saveResult = await this.fileStorage.save(conversationId, nextContent, priorRevision);
      if (saveResult.status === "conflict") {
        const snapshot = await this.fileStorage.read(conversationId);
        const conflictNote: SessionNote = existing
          ? { ...structuredClone(existing), content: snapshot.text, revision: snapshot.revision }
          : {
              id: existingId ?? `note-${randomUUID().slice(0, 8)}`,
              conversationId,
              title: input.title,
              content: snapshot.text,
              highlights: [],
              revision: snapshot.revision,
              createdAt: now,
              updatedAt: now,
            };
        return { status: "conflict", note: conflictNote, extractedHighlightsCount: 0 };
      }
      nextRevision = saveResult.revision;
    }

    const existingHighlights = existing ? [...existing.highlights] : [];
    const seen = new Set(existingHighlights.map((h) => h.text.trim().toLowerCase()));
    const explicitHighlights: NoteHighlight[] = [];
    for (const h of input.highlights ?? []) {
      const cleaned = h.text.trim();
      if (!cleaned || seen.has(cleaned.toLowerCase())) continue;
      seen.add(cleaned.toLowerCase());
      explicitHighlights.push({
        id: `hl-${randomUUID().slice(0, 8)}`,
        text: cleaned,
        ...(h.label ? { label: h.label } : {}),
        ...(h.source ? { source: h.source } : {}),
        ...(h.section ? { section: h.section } : {}),
        createdAt: now,
      });
    }

    const combinedBeforeExtract = [...existingHighlights, ...explicitHighlights];
    const autoExtracted = extractNoteHighlights(nextContent, combinedBeforeExtract, now);
    const mergedHighlights = [...combinedBeforeExtract, ...autoExtracted];

    const note: SessionNote = {
      id: existing?.id ?? input.noteId ?? `note-${randomUUID().slice(0, 8)}`,
      conversationId,
      title: input.title.trim(),
      content: nextContent,
      highlights: mergedHighlights,
      ...(input.topic !== undefined
        ? { topic: input.topic }
        : existing?.topic !== undefined
          ? { topic: existing.topic }
          : {}),
      revision: nextRevision,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    this.notesById.set(note.id, note);
    this.noteIdByConversation.set(conversationId, note.id);

    return {
      status: "saved",
      note: structuredClone(note),
      extractedHighlightsCount: explicitHighlights.length + autoExtracted.length,
    };
  }

  async appendHighlight(
    conversationId: string,
    input: AppendNoteHighlightInput,
    now = Date.now()
  ): Promise<{ note: SessionNote; highlight: NoteHighlight; deduplicated: boolean }> {
    const existingId = input.noteId ?? this.noteIdByConversation.get(conversationId);
    let existing = existingId ? this.notesById.get(existingId) : undefined;

    if (!existing) {
      const created = await this.upsertNote(
        conversationId,
        {
          noteId: input.noteId,
          title: input.section?.trim() || "Session Notes",
          content: "",
        },
        now
      );
      existing = this.notesById.get(created.note.id)!;
    }

    const cleanedText = input.text.trim();
    const duplicate = existing.highlights.find(
      (h) => h.text.trim().toLowerCase() === cleanedText.toLowerCase()
    );
    if (duplicate) {
      return {
        note: structuredClone(existing),
        highlight: { ...duplicate },
        deduplicated: true,
      };
    }

    const highlight: NoteHighlight = {
      id: `hl-${randomUUID().slice(0, 8)}`,
      text: cleanedText,
      ...(input.label ? { label: input.label } : {}),
      ...(input.source ? { source: input.source } : {}),
      ...(input.section ? { section: input.section } : {}),
      createdAt: now,
    };

    let nextContent = existing.content;
    let nextRevision = existing.revision;

    if (input.appendToMarkdown !== false) {
      const labelPrefix = highlight.label ? `**${highlight.label}:** ` : "";
      const callout = `> ${labelPrefix}${highlight.text}`;
      nextContent = appendNoteParagraph(existing.content, callout);
      if (this.fileStorage && isValidNoteSessionId(conversationId)) {
        const saved = await this.fileStorage.save(conversationId, nextContent, existing.revision);
        if (saved.status === "saved") {
          nextRevision = saved.revision;
        }
      } else {
        nextRevision = computeNoteRevision(nextContent);
      }
    }

    const updated: SessionNote = {
      ...existing,
      content: nextContent,
      highlights: [...existing.highlights, highlight],
      revision: nextRevision,
      updatedAt: now,
    };
    this.notesById.set(updated.id, updated);
    this.noteIdByConversation.set(conversationId, updated.id);

    return {
      note: structuredClone(updated),
      highlight,
      deduplicated: false,
    };
  }

  getActiveMetadataForConversation(
    conversationId: string,
    fallbackTopic?: string
  ): SessionNotesMetadata {
    const note = this.getNoteByConversation(conversationId);
    const topic = fallbackTopic || note?.topic || undefined;
    if (!note) {
      return {
        mode: "notes",
        ...(topic ? { topic } : {}),
      };
    }
    const projected = projectNoteMarkdown(note.content);
    return {
      mode: "notes",
      activeNoteId: note.id,
      title: note.title,
      ...(topic ? { topic } : {}),
      highlightCount: note.highlights.length,
      sectionCount: projected.sections.length,
      revision: note.revision,
      updatedAt: note.updatedAt,
    };
  }
}

export const sessionNotesStore = new SessionNotesStore();
