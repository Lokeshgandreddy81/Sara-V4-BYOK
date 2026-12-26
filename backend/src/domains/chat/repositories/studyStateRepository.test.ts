import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { StudyStateRepository, type StudyStateKind } from "./studyStateRepository.js";

interface Notes {
  words: string[];
  updatedAt: number;
}

const KIND: StudyStateKind<Notes> = {
  table: "flashcards_sessions",
  parse: (stored) => {
    const { words } = stored as Partial<Notes>;
    return Array.isArray(words) ? (stored as Notes) : null;
  },
};

const add = (word: string) => (state: Notes | null) => ({
  next: { words: [...(state?.words ?? []), word], updatedAt: 1 },
  result: word,
});

describe("StudyStateRepository", () => {
  it("keeps the state of each user apart", async () => {
    const repository = new StudyStateRepository(KIND, openChatDatabase(":memory:"));
    await repository.change("u1", "chat", add("stack"));
    assert.deepEqual((await repository.get("u1", "chat"))?.words, ["stack"]);
    assert.equal(await repository.get("u2", "chat"), null);

    await repository.delete("u2", "chat");
    assert.ok(await repository.get("u1", "chat"), "nobody else can delete it");
    await repository.delete("u1", "chat");
    assert.equal(await repository.get("u1", "chat"), null);
  });

  it("works on a database without the migrations", async () => {
    const repository = new StudyStateRepository(KIND, new Database(":memory:"));
    assert.equal(await repository.get("u1", "chat"), null);
    await repository.change("u1", "chat", add("stack"));
    assert.deepEqual((await repository.get("u1", "chat"))?.words, ["stack"]);
  });

  it("keeps both of two changes that overlap", async () => {
    const repository = new StudyStateRepository(KIND, openChatDatabase(":memory:"));
    const both = (word: string) =>
      repository.change("u1", "chat", async (state) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return add(word)(state);
      });
    // Once with nothing stored yet, once with something to replace.
    await Promise.all([both("a"), both("b")]);
    await Promise.all([both("c"), both("d")]);
    assert.deepEqual((await repository.get("u1", "chat"))?.words.sort(), ["a", "b", "c", "d"]);
  });

  it("never replaces what it can't read, unless that kind may be replaced", async () => {
    const db = openChatDatabase(":memory:");
    const damaged = '{"words":';
    db.prepare(
      `INSERT INTO flashcards_sessions (user_id, conversation_id, state_json, updated_at)
       VALUES ('u1', 'chat', ?, 1)`
    ).run(damaged);
    const stored = () =>
      (db.prepare("SELECT state_json FROM flashcards_sessions").get() as { state_json: string })
        .state_json;

    const cards = new StudyStateRepository(KIND, db);
    await assert.rejects(cards.get("u1", "chat"), /can't be read/);
    await assert.rejects(cards.change("u1", "chat", add("new")), /can't be read/);
    assert.equal(stored(), damaged);

    const exercises = new StudyStateRepository({ ...KIND, isReplaceable: true }, db);
    assert.equal(await exercises.get("u1", "chat"), null);
    await exercises.change("u1", "chat", add("new"));
    assert.deepEqual((await exercises.get("u1", "chat"))?.words, ["new"]);
  });

  it("lists what a user has, newest first, without other users, other kinds and damaged rows", async () => {
    const db = openChatDatabase(":memory:");
    const repository = new StudyStateRepository({ ...KIND, keyPrefix: "notes:" }, db);
    const save = (userId: string, conversationId: string, updatedAt: number) =>
      repository.save(userId, conversationId, { words: [conversationId], updatedAt });
    await save("u1", "older", 1);
    await save("u1", "newer", 2);
    await save("u2", "private", 3);
    await new StudyStateRepository(KIND, db).save("u1", "other-kind", { words: [], updatedAt: 4 });
    db.prepare(
      `INSERT INTO flashcards_sessions (user_id, conversation_id, state_json, updated_at)
       VALUES ('u1', 'notes:damaged', '{bad', 5)`
    ).run();
    const listed = await repository.listByUser("u1");
    assert.deepEqual(
      listed.map(({ words }) => words[0]),
      ["newer", "older"]
    );
  });
});
