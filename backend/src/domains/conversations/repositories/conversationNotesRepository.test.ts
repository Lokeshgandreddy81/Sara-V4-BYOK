import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { ConversationNotesRepository, noteRevision } from "./conversationNotesRepository.js";

describe("ConversationNotesRepository", () => {
  it("saves with compare-and-swap and keeps a stale draft from overwriting", async () => {
    const notes = new ConversationNotesRepository(openChatDatabase(":memory:"));
    assert.deepEqual(await notes.get("u1", "c1"), { content: "", revision: null, updatedAt: null });

    const first = await notes.save("u1", "c1", "# Binary search", null, 10);
    assert.equal(first.status, "saved");
    assert.equal(first.note.revision, noteRevision("# Binary search"));

    const stale = await notes.save("u1", "c1", "an older draft", null, 11);
    assert.equal(stale.status, "conflict");
    assert.equal(stale.note.content, "# Binary search", "returns the saved note to recover from");

    const retry = await notes.save("u1", "c1", "# Binary search", null, 12);
    assert.equal(retry.status, "saved", "an identical retry is not a conflict");

    const next = await notes.save(
      "u1",
      "c1",
      "# Binary search\n\nHalve each step.",
      first.note.revision,
      13
    );
    assert.equal(next.status, "saved");
    assert.equal((await notes.get("u2", "c1")).content, "", "owner-scoped");
  });

  it("appends selected tutor text as a new paragraph", async () => {
    const notes = new ConversationNotesRepository(openChatDatabase(":memory:"));
    await notes.append("u1", "c1", "Sorted input is required.");
    const note = await notes.append("u1", "c1", "Each step halves the range.");
    assert.match(note.content, /Sorted input is required\.\n\nEach step halves the range\./);
  });
});
