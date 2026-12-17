import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { FileNoteStorage, SessionNotesStore } from "./sessionNotesStore.js";
import { executeSessionNotesTool, getSessionNotesToolDefinitions } from "./sessionNotesTools.js";

test("FileNoteStorage enforces atomic writes, SHA-256 revision conflicts, idempotent retries, and symlink safety", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "sara-session-notes-test-"));
  try {
    const storage = new FileNoteStorage(dir);

    const initial = await storage.read("session_1");
    assert.deepEqual(initial, { text: "", revision: null });

    // Empty initial write does not create an empty file
    const emptySave = await storage.save("session_1", "", null);
    assert.deepEqual(emptySave, { status: "saved", revision: null });

    const first = await storage.save("session_1", "# Notes\n\nFirst paragraph", null);
    assert.equal(first.status, "saved");
    assert.ok(first.revision && first.revision.length === 64);

    // Identical retry succeeds without conflict even with stale expected revision
    const retry = await storage.save("session_1", "# Notes\n\nFirst paragraph", null);
    assert.deepEqual(retry, { status: "saved", revision: first.revision });

    // Stale revision on different content returns conflict
    const conflict = await storage.save("session_1", "# Notes\n\nOverwrite", null);
    assert.deepEqual(conflict, { status: "conflict" });

    // Valid expected revision succeeds
    const second = await storage.save(
      "session_1",
      "# Notes\n\nFirst paragraph\n\nSecond paragraph",
      first.revision
    );
    assert.equal(second.status, "saved");
    assert.notEqual(second.revision, first.revision);

    const diskContent = await readFile(path.join(dir, "session_1.md"), "utf8");
    assert.equal(diskContent, "# Notes\n\nFirst paragraph\n\nSecond paragraph");

    // Rejects invalid session IDs and symlinks
    await assert.rejects(() => storage.read("../escape"), /valid saved session ID/);
    await assert.rejects(() => storage.read("CON"), /valid saved session ID/);

    const linkPath = path.join(dir, "symlink_session.md");
    await symlink(path.join(dir, "session_1.md"), linkPath);
    await assert.rejects(() => storage.read("symlink_session"), /not a regular file/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("SessionNotesStore and tools support upsert, append, highlight deduplication, and optimistic conflicts", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "sara-session-notes-tools-"));
  try {
    const defs = getSessionNotesToolDefinitions();
    assert.deepEqual(
      defs.map((d) => d.name),
      ["upsert_session_note", "append_note_highlight"]
    );

    const store = new SessionNotesStore(dir);
    const created = await executeSessionNotesTool(
      "upsert_session_note",
      {
        title: "Raft Consensus",
        topic: "Distributed Systems",
        content:
          "## Leader Election\n\nNodes use ==randomized election timeouts== to avoid split votes.",
      },
      { conversationId: "conv_raft", store, now: 1_700_000_000_000 }
    );
    assert.equal(created.isError, undefined);
    assert.equal(created.note?.title, "Raft Consensus");
    assert.equal(created.note?.highlights.length, 1);
    assert.equal(created.note?.highlights[0]?.text, "randomized election timeouts");
    assert.equal(created.metadata?.mode, "notes");
    assert.equal(created.metadata?.highlightCount, 1);
    assert.equal(created.metadata?.sectionCount, 1);

    // Append paragraph using LearnHarness appendNoteParagraph
    const appended = await executeSessionNotesTool(
      "upsert_session_note",
      {
        title: "Raft Consensus",
        content: "## Log Replication\n\nLeaders replicate entries via AppendEntries RPCs.",
        append: true,
        expectedRevision: created.note?.revision,
      },
      { conversationId: "conv_raft", store, now: 1_700_000_005_000 }
    );
    assert.equal(appended.isError, undefined);
    assert.match(appended.note?.content ?? "", /randomized election timeouts[\s\S]*AppendEntries/);
    assert.equal(appended.metadata?.sectionCount, 2);

    // Stale expectedRevision returns conflict
    const stale = await executeSessionNotesTool(
      "upsert_session_note",
      {
        title: "Raft Consensus",
        content: "Stale edit",
        expectedRevision: created.note?.revision,
      },
      { conversationId: "conv_raft", store, now: 1_700_000_006_000 }
    );
    assert.equal(stale.isError, true);
    assert.match(stale.content, /"status":"conflict"/);

    // Append highlight and verify deduplication
    const hl1 = await executeSessionNotesTool(
      "append_note_highlight",
      {
        text: "Only a candidate with an up-to-date log can win an election.",
        label: "Safety Invariant",
      },
      { conversationId: "conv_raft", store, now: 1_700_000_010_000 }
    );
    assert.equal(hl1.isError, undefined);
    assert.equal(hl1.note?.highlights.length, 2);
    assert.match(hl1.note?.content ?? "", /\*\*Safety Invariant:\*\* Only a candidate/);

    const hlDup = await executeSessionNotesTool(
      "append_note_highlight",
      {
        text: "Only a candidate with an up-to-date log can win an election.",
      },
      { conversationId: "conv_raft", store, now: 1_700_000_011_000 }
    );
    assert.equal(hlDup.note?.highlights.length, 2);
    assert.match(hlDup.content, /"deduplicated":true/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
