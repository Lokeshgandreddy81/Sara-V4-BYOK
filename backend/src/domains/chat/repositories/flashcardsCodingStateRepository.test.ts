import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import {
  CodingChallengeStore,
  executeCodingChallengeTool,
} from "../application/codingChallengesTools.js";
import { FlashcardsStore } from "../application/flashcardsStore.js";
import { CodingChallengeStateRepository } from "./codingChallengeStateRepository.js";
import { FlashcardsStateRepository } from "./flashcardsStateRepository.js";

describe("flashcards and coding state on the local database", () => {
  it("keeps a deck, its card backs and reviews across a restart, per owner", async () => {
    const repository = new FlashcardsStateRepository(openChatDatabase(":memory:"));
    const t0 = Date.UTC(2026, 11, 17, 12);
    const before = new FlashcardsStore();
    const deck = before.createDeck({ ownerId: "u1", conversationId: "c1", title: "Stacks" }, t0);
    const [card] = before.upsertCards(deck.id, [{ front: "LIFO?", back: "Stack" }], t0);
    before.recordReview({ cardId: card!.id, rating: 3, now: t0 });
    await repository.save("u1", before.exportConversationSnapshot("u1", "c1")!);

    const after = new FlashcardsStore(); // simulated restart
    const stored = await repository.get("u1", "c1");
    assert.ok(stored);
    after.restoreConversationSnapshot(stored);
    assert.equal(after.getCard(card!.id)?.back, "Stack");
    assert.equal(after.listReviews({ deckId: deck.id }).length, 1);
    assert.equal(await repository.get("u2", "c1"), null, "another user cannot read it");
  });

  it("auto-creates flashcards_sessions table on a fresh database without migrations", async () => {
    const repository = new FlashcardsStateRepository(new Database(":memory:"));
    assert.equal(await repository.get("u1", "c1"), null);

    const t0 = Date.UTC(2026, 11, 20, 12);
    const store = new FlashcardsStore();
    const deck = store.createDeck({ ownerId: "u1", conversationId: "c1", title: "Context" }, t0);
    const [card] = store.upsertCards(deck.id, [{ front: "Q?", back: "A!" }], t0);
    await repository.save("u1", store.exportConversationSnapshot("u1", "c1")!);

    const restored = await repository.get("u1", "c1");
    assert.ok(restored);
    const hydrated = new FlashcardsStore();
    hydrated.restoreConversationSnapshot(restored);
    assert.equal(hydrated.getCard(card!.id)?.back, "A!");
  });

  it("keeps a coding challenge with its hidden tests across a restart, per owner", async () => {
    const repository = new CodingChallengeStateRepository(openChatDatabase(":memory:"));
    const before = new CodingChallengeStore();
    await executeCodingChallengeTool(
      "pose_coding_challenge",
      {
        id: "chal-1",
        title: "Add one",
        prompt: "Return x + 1",
        language: "javascript",
        testCases: [
          { id: "p1", name: "public", assertionCode: "assertEqual(f(1), 2);" },
          { id: "h1", name: "hidden", assertionCode: "assertEqual(f(9), 10);", hidden: true },
        ],
        hints: [],
        referenceSolution: "function f(x) { return x + 1; }",
      },
      { store: before, conversationId: "c1", ownerId: "u1" }
    );
    await repository.save("u1", before.exportConversationSnapshot("u1", "c1")!);

    const after = new CodingChallengeStore();
    const stored = await repository.get("u1", "c1");
    assert.ok(stored);
    after.restoreConversationSnapshot(stored);
    const record = after.getRecord("chal-1");
    assert.equal(record?.ownerId, "u1");
    assert.equal(record?.challenge.referenceSolution, "function f(x) { return x + 1; }");
    assert.equal(await repository.get("u2", "c1"), null, "another user cannot read it");
  });

  it("lists all snapshots strictly scoped to the requesting user and skips corrupted rows", async () => {
    const db = new Database(":memory:");
    const repository = new FlashcardsStateRepository(db);
    const t0 = Date.UTC(2026, 11, 22, 10);
    const store = new FlashcardsStore();
    const deck1 = store.createDeck({ ownerId: "u1", conversationId: "c1", title: "Deck 1" }, t0);
    store.upsertCards(
      deck1.id,
      [
        {
          front: "What is RRF?",
          back: "Reciprocal Rank Fusion",
          sourceDocumentHash: "a".repeat(64),
          sourcePageNumber: 12,
        },
      ],
      t0
    );
    const deck2 = store.createDeck(
      { ownerId: "u1", conversationId: "doc:abc", title: "PDF Deck" },
      t0 + 1_000
    );
    store.upsertCards(deck2.id, [{ front: "Q2?", back: "A2" }], t0 + 1_000);
    const deckOther = store.createDeck(
      { ownerId: "u2", conversationId: "c-other", title: "Private" },
      t0 + 2_000
    );
    store.upsertCards(deckOther.id, [{ front: "Secret?", back: "Nope" }], t0 + 2_000);

    await repository.save("u1", store.exportConversationSnapshot("u1", "c1")!);
    await repository.save("u1", store.exportConversationSnapshot("u1", "doc:abc")!);
    await repository.save("u2", store.exportConversationSnapshot("u2", "c-other")!);
    db.prepare(
      `INSERT INTO flashcards_sessions (user_id, conversation_id, state_json, updated_at) VALUES (?, ?, ?, ?)`
    ).run("u1", "corrupt", "{bad-json", t0 + 3_000);

    const u1Snapshots = await repository.listByUser("u1");
    assert.deepEqual(
      u1Snapshots.map((s) => s.conversationId),
      ["doc:abc", "c1"]
    );
    const u2Snapshots = await repository.listByUser("u2");
    assert.deepEqual(
      u2Snapshots.map((s) => s.conversationId),
      ["c-other"]
    );
  });
});
