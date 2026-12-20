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
});
