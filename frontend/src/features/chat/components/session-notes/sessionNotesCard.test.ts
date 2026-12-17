import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SESSION_NOTES_CONFLICT_MESSAGE, type SessionNote } from "@charan-interiors/contracts";
import {
  SessionNotesCard,
  formatNoteFilename,
  formatNoteForExport,
  getNoteErrorHeading,
  getNoteStatusLabel,
  parseNoteMarkdownBlocks,
} from "./index";

const SAMPLE_NOTE: SessionNote = {
  id: "note-raft-1",
  conversationId: "conv-raft",
  title: "Raft Consensus Protocol",
  topic: "Distributed Systems",
  content: [
    "# Raft Overview",
    "",
    "Raft decomposes consensus into leader election and log replication.",
    "",
    "## Safety Invariant",
    "",
    "> **Invariant:** At most one leader can be elected in a given term.",
    "",
    "```ts",
    "type Role = 'follower' | 'candidate' | 'leader';",
    "```",
    "",
    "- Heartbeats reset election timers",
    "- Majority quorum required for commit",
    "",
    "| Term | State |",
    "| --- | --- |",
    "| 1 | Leader |",
  ].join("\n"),
  highlights: [
    {
      id: "hl-1",
      text: "Election Safety: at most one leader per term",
      label: "Invariant",
      createdAt: 1700000000000,
    },
    {
      id: "hl-2",
      text: "Log Matching guarantees prefix consistency",
      label: "Key Idea",
      createdAt: 1700000000001,
    },
  ],
  revision: "a".repeat(64),
  createdAt: 1700000000000,
  updatedAt: 1700000001000,
};

describe("SessionNotesCard & LearnHarness UI invariants", () => {
  it("parses structured Markdown blocks (headings, code fences, blockquotes, lists, tables)", () => {
    const blocks = parseNoteMarkdownBlocks(SAMPLE_NOTE.content);
    assert.deepEqual(
      blocks.map((b) => b.type),
      ["heading", "paragraph", "heading", "blockquote", "code", "list", "table"]
    );
    const codeBlock = blocks.find((b) => b.type === "code");
    assert.equal(codeBlock?.type, "code");
    assert.equal(codeBlock?.language, "ts");
    const tableBlock = blocks.find((b) => b.type === "table");
    assert.equal(tableBlock?.type, "table");
    assert.deepEqual(tableBlock?.headers, ["Term", "State"]);
    assert.deepEqual(tableBlock?.rows, [["1", "Leader"]]);
  });

  it("formats standalone Markdown export and filename slugs cleanly", () => {
    const exported = formatNoteForExport(SAMPLE_NOTE);
    assert.ok(exported.startsWith("# Raft Overview"));
    assert.ok(exported.includes("## Highlights"));
    assert.ok(exported.includes("- **Invariant:** Election Safety: at most one leader per term"));
    assert.equal(formatNoteFilename("Raft Consensus Protocol!"), "raft-consensus-protocol.md");
    assert.equal(formatNoteFilename("   "), "session-notes.md");
  });

  it("maps error kinds and status labels to LearnHarness copy", () => {
    assert.equal(getNoteErrorHeading("read"), "Could not open notes.");
    assert.equal(getNoteErrorHeading("save"), "Could not save notes.");
    assert.equal(getNoteErrorHeading("conflict"), SESSION_NOTES_CONFLICT_MESSAGE);
    assert.equal(getNoteStatusLabel({ saving: true }), "Saving…");
    assert.equal(getNoteStatusLabel({ reloading: true }), "Reloading saved note…");
    assert.equal(getNoteStatusLabel({ dirty: true }), "Unsaved changes");
    assert.equal(getNoteStatusLabel({}), "Saved");
  });

  it("renders structured Markdown preview, topic badge, highlight chips, and status indicator", () => {
    const html = renderToStaticMarkup(
      React.createElement(SessionNotesCard, {
        note: SAMPLE_NOTE,
      })
    );

    assert.ok(html.includes('data-testid="session-notes-card"'));
    assert.ok(html.includes("Raft Consensus Protocol"));
    assert.ok(html.includes("Distributed Systems"));
    assert.ok(html.includes("2 sections"));
    assert.ok(html.includes("2 highlights"));
    assert.ok(html.includes('role="status"'));
    assert.ok(html.includes("Saved"));
    assert.ok(html.includes('data-testid="session-notes-highlights"'));
    assert.ok(html.includes("Election Safety: at most one leader per term"));
    assert.ok(html.includes("Invariant"));
    assert.ok(html.includes('data-testid="session-notes-preview"'));
    assert.ok(html.includes("type Role ="));
    assert.ok(html.includes("Copy Markdown"));
    assert.ok(html.includes("Export .md"));
  });

  it("renders inline edit mode with accessible Session notes textarea and Save/Cancel controls", () => {
    const html = renderToStaticMarkup(
      React.createElement(SessionNotesCard, {
        note: SAMPLE_NOTE,
        initialEditing: true,
        onSave: () => undefined,
      })
    );

    assert.ok(html.includes('data-testid="session-notes-editor"'));
    assert.ok(html.includes('aria-label="Session notes"'));
    assert.ok(html.includes('data-testid="session-notes-save-button"'));
    assert.ok(html.includes('data-testid="session-notes-cancel-button"'));
    assert.ok(html.includes("Preview"));
  });

  it("renders LearnHarness conflict, read error, and save error banners with recovery actions", () => {
    const conflictHtml = renderToStaticMarkup(
      React.createElement(SessionNotesCard, {
        note: SAMPLE_NOTE,
        error: { kind: "conflict" },
        onLoadSaved: () => undefined,
      })
    );
    assert.ok(conflictHtml.includes(SESSION_NOTES_CONFLICT_MESSAGE));
    assert.ok(conflictHtml.includes("Copy draft"));
    assert.ok(conflictHtml.includes("Load saved note"));

    const readErrHtml = renderToStaticMarkup(
      React.createElement(SessionNotesCard, {
        note: SAMPLE_NOTE,
        error: { kind: "read", message: "Permission denied" },
        onRetryLoad: () => undefined,
      })
    );
    assert.ok(readErrHtml.includes("Could not open notes."));
    assert.ok(readErrHtml.includes("Retry load"));

    const saveErrHtml = renderToStaticMarkup(
      React.createElement(SessionNotesCard, {
        note: SAMPLE_NOTE,
        error: { kind: "save", message: "Disk full" },
        onRetrySave: () => undefined,
      })
    );
    assert.ok(saveErrHtml.includes("Could not save notes."));
    assert.ok(saveErrHtml.includes("Retry save"));
  });
});
