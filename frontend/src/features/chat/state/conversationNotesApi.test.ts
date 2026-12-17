import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  appendConversationNote,
  fetchConversationNote,
  isOpenNotesCommand,
  saveConversationNote,
} from "./conversationNotesApi";

const note = { content: "# Notes", revision: "a".repeat(64), updatedAt: 5 };

function fakeFetch(
  status: number,
  body: unknown,
  calls: Array<{ url: string; init?: RequestInit }>
) {
  return async (url: string, init?: RequestInit) => {
    calls.push({ url, ...(init ? { init } : {}) });
    return new Response(JSON.stringify(body), { status });
  };
}

describe("conversationNotesApi", () => {
  it("loads, saves with the base revision, and appends", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    assert.deepEqual(
      await fetchConversationNote("c 1", "u", fakeFetch(200, { note }, calls)),
      note
    );
    assert.equal(calls[0]?.url, "/api/conversations/c%201/notes");

    const saved = await saveConversationNote(
      "c1",
      "# Notes",
      null,
      "u",
      fakeFetch(200, { status: "saved", note }, calls)
    );
    assert.equal(saved.status, "saved");
    assert.deepEqual(JSON.parse(String(calls[1]?.init?.body)), {
      content: "# Notes",
      expectedRevision: null,
    });
    assert.equal(calls[1]?.init?.method, "PUT");

    const conflict = await saveConversationNote(
      "c1",
      "draft",
      null,
      "u",
      fakeFetch(409, { status: "conflict", note }, calls)
    );
    assert.equal(conflict.status, "conflict", "a 409 is a conflict to recover from, not an error");

    await appendConversationNote("c1", "Halve each step.", "u", fakeFetch(200, { note }, calls));
    assert.equal(calls[3]?.url, "/api/conversations/c1/notes/append");
  });

  it("surfaces failures as errors", async () => {
    await assert.rejects(
      fetchConversationNote("c1", "u", fakeFetch(500, {}, [])),
      /load your notes/
    );
    await assert.rejects(
      saveConversationNote("c1", "x", null, "u", fakeFetch(500, {}, [])),
      /save your notes/
    );
  });

  it("treats /notes as opening the panel, not a message", () => {
    assert.equal(isOpenNotesCommand("/notes"), true);
    assert.equal(isOpenNotesCommand("  /notes binary search "), true);
    assert.equal(isOpenNotesCommand("/notesy"), false);
    assert.equal(isOpenNotesCommand("my notes"), false);
  });
});
