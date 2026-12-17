import assert from "node:assert/strict";
import test from "node:test";
import {
  AppendNoteHighlightInputSchema,
  NoteSaveResultSchema,
  NoteSnapshotSchema,
  SessionNoteSchema,
  SessionNotesMetadataSchema,
  SessionNotesSlashCommandPayloadSchema,
  UpsertSessionNoteInputSchema,
} from "./sessionNotes.js";
import {
  appendNoteParagraph,
  hasLoneSurrogates,
  isValidNoteSessionId,
  SESSION_NOTES_AUTOSAVE_MS,
  SESSION_NOTES_CONFLICT_MESSAGE,
} from "../types/sessionNotes.js";

const SAMPLE_SHA256 = "a".repeat(64);

test("SessionNoteSchema and NoteSnapshotSchema validate revisions and reject lone surrogates", () => {
  const valid = SessionNoteSchema.parse({
    id: "note-1",
    conversationId: "conv-123",
    title: "Distributed Systems Notes",
    content: "# Consensus\n\nRaft separates leader election from log replication.",
    highlights: [
      {
        id: "hl-1",
        text: "Raft separates leader election from log replication.",
        label: "Core Idea",
        createdAt: 1_700_000_000_000,
      },
    ],
    topic: "Raft",
    revision: SAMPLE_SHA256,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_001_000,
  });
  assert.equal(valid.title, "Distributed Systems Notes");
  assert.equal(valid.revision, SAMPLE_SHA256);

  assert.throws(() =>
    SessionNoteSchema.parse({
      ...valid,
      revision: "not-a-sha256",
    })
  );

  assert.throws(() =>
    NoteSnapshotSchema.parse({
      text: "bad \uD800 surrogate",
      revision: null,
    })
  );

  assert.equal(hasLoneSurrogates("emoji 😀 is valid"), false);
  assert.equal(hasLoneSurrogates("broken \uD800"), true);
  assert.equal(hasLoneSurrogates("broken \uDC00"), true);
});

test("UpsertSessionNoteInputSchema, AppendNoteHighlightInputSchema, and NoteSaveResultSchema enforce constraints", () => {
  const upsert = UpsertSessionNoteInputSchema.parse({
    title: "SQL Indexes",
    content: "## B-Trees\n\nBalanced search trees minimize disk I/O.",
    expectedRevision: null,
  });
  assert.equal(upsert.append, false);

  const highlight = AppendNoteHighlightInputSchema.parse({
    text: "B-Trees keep keys sorted for range scans.",
    label: "Key Takeaway",
  });
  assert.equal(highlight.appendToMarkdown, true);

  assert.equal(
    NoteSaveResultSchema.parse({ status: "saved", revision: SAMPLE_SHA256 }).status,
    "saved"
  );
  assert.equal(NoteSaveResultSchema.parse({ status: "conflict" }).status, "conflict");

  assert.deepEqual(
    SessionNotesSlashCommandPayloadSchema.parse({ command: "notes", topic: "B-Trees" }),
    { command: "notes", topic: "B-Trees" }
  );
  assert.equal(
    SessionNotesMetadataSchema.parse({
      mode: "notes",
      activeNoteId: "note-1",
      highlightCount: 2,
      sectionCount: 3,
      revision: SAMPLE_SHA256,
    }).mode,
    "notes"
  );
});

test("LearnHarness helpers preserve exact appendNoteParagraph and session ID rules", () => {
  assert.equal(SESSION_NOTES_AUTOSAVE_MS, 500);
  assert.match(SESSION_NOTES_CONFLICT_MESSAGE, /changed outside this editor/);

  assert.equal(appendNoteParagraph("", "First line"), "First line");
  assert.equal(appendNoteParagraph("Para 1", "Para 2"), "Para 1\n\nPara 2");
  assert.equal(appendNoteParagraph("Para 1\n", "Para 2"), "Para 1\n\nPara 2");
  assert.equal(appendNoteParagraph("Para 1\n\n", "Para 2"), "Para 1\n\nPara 2");
  assert.equal(appendNoteParagraph("Para 1\r\n", "Para 2"), "Para 1\r\n\r\nPara 2");
  assert.equal(appendNoteParagraph("Para 1\r\n\r\n", "Para 2"), "Para 1\r\n\r\nPara 2");

  assert.equal(isValidNoteSessionId("session_42-abc"), true);
  assert.equal(isValidNoteSessionId("../escape"), false);
  assert.equal(isValidNoteSessionId("CON"), false);
  assert.equal(isValidNoteSessionId("nul"), false);
  assert.equal(isValidNoteSessionId("com1"), false);
  assert.equal(isValidNoteSessionId(""), false);
});
