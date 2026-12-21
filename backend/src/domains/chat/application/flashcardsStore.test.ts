import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { LearnerFlashcardSchema } from "@charan-interiors/contracts";
import { FlashcardsStore, toLearnerFlashcard } from "./flashcardsStore.js";

test("FlashcardsStore supports deck creation, card upsert, update, and conversation lookup", () => {
  const store = new FlashcardsStore();
  const t0 = Date.UTC(2026, 9, 10, 12, 0, 0);

  const deck = store.createDeck(
    {
      ownerId: "user-1",
      conversationId: "conv-1",
      title: "HTTP Caching",
      topic: "HTTP",
    },
    t0
  );
  assert.equal(deck.title, "HTTP Caching");
  assert.equal(store.findDeckByConversation("conv-1", "user-1")?.id, deck.id);

  const created = store.upsertCards(
    deck.id,
    [
      {
        front: "Which HTTP header allows conditional revalidation via opaque token?",
        back: "ETag / If-None-Match",
        hint: "Starts with E",
        tags: ["http", "caching"],
      },
      {
        front: "What status code indicates a cached representation is still fresh?",
        back: "304 Not Modified",
        tags: ["http"],
      },
    ],
    t0
  );
  assert.equal(created.length, 2);
  assert.equal(store.listCardsByDeck(deck.id).length, 2);

  // Upsert existing card by ID updates content without resetting schedule
  const updated = store.upsertCards(
    deck.id,
    [
      {
        id: created[0]!.id,
        front: "Which HTTP response header carries a validator token for conditional GET?",
        back: "ETag",
      },
    ],
    t0 + 1_000
  );
  assert.equal(updated[0]!.id, created[0]!.id);
  assert.equal(updated[0]!.back, "ETag");
  assert.equal(store.listCardsByDeck(deck.id).length, 2);
});

test("FlashcardsStore filters due queue, builds ordered practice queue, and records idempotent reviews", () => {
  const store = new FlashcardsStore();
  const t0 = Date.UTC(2026, 9, 10, 12, 0, 0);

  const deck = store.createDeck({ ownerId: "user-1", title: "ACID" }, t0);
  const [c1, c2] = store.upsertCards(
    deck.id,
    [
      { front: "Q1", back: "A1", propositionName: "Atomicity" },
      { front: "Q2", back: "A2", propositionName: "Isolation" },
    ],
    t0
  );

  // Both new cards are due immediately
  const initialDue = store.getDueQueue({ deckIds: [deck.id] }, t0);
  assert.equal(initialDue.remaining, 2);
  assert.equal(initialDue.nextDue, null);

  // Practice queue returns read-only snapshot in saved order
  const practice = store.buildPracticeQueue({ deckIds: [deck.id] });
  assert.deepEqual(
    practice.map((p) => p.front),
    ["Q1", "Q2"]
  );

  // Rate c1 as Easy (4) -> moves to review state days in the future
  const r1 = store.recordReview({
    cardId: c1!.id,
    rating: 4,
    requestId: "req-abc",
    now: t0,
  });
  assert.equal(r1.deduplicated, false);
  assert.equal(r1.card.schedule.state, "review");
  assert.equal(r1.card.latestRating, 4);

  // Retry with the same requestId is idempotent
  const r1Retry = store.recordReview({
    cardId: c1!.id,
    rating: 4,
    requestId: "req-abc",
    now: t0 + 5_000,
  });
  assert.equal(r1Retry.deduplicated, true);
  assert.equal(store.listReviews({ deckId: deck.id }).length, 1);

  // Only c2 remains due now; nextDue points to c1's future due timestamp
  const afterDue = store.getDueQueue({ deckIds: [deck.id] }, t0);
  assert.equal(afterDue.remaining, 1);
  assert.equal(afterDue.dueCards[0]!.id, c2!.id);
  assert.equal(afterDue.nextDue, r1.card.schedule.due);

  const stats = store.getDeckStats(deck.id, t0);
  assert.equal(stats.totalCards, 2);
  assert.equal(stats.dueNow, 1);
  assert.equal(stats.states.review, 1);
  assert.equal(stats.states.new, 1);
  assert.equal(stats.retentionRate, 1);
});

test("FlashcardsStore persists atomically to disk when persistDir is provided", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sara-flashcards-test-"));
  try {
    const t0 = Date.UTC(2026, 9, 10, 12, 0, 0);
    const storeA = new FlashcardsStore({ persistDir: dir });
    const deck = storeA.createDeck({ ownerId: "u1", title: "Disk Deck" }, t0);
    const [card] = storeA.upsertCards(deck.id, [{ front: "F", back: "B" }], t0);
    storeA.recordReview({ cardId: card!.id, rating: 3, now: t0 });

    const storeB = new FlashcardsStore({ persistDir: dir });
    const loadedDeck = storeB.getDeck(deck.id);
    assert.equal(loadedDeck?.title, "Disk Deck");
    const loadedCard = storeB.getCard(card!.id);
    assert.equal(loadedCard?.schedule.state, "learning");
    assert.equal(storeB.listReviews({ deckId: deck.id }).length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("buildFlashcardsMetadata never leaks card back and LearnerFlashcardSchema rejects back", () => {
  const store = new FlashcardsStore();
  const t0 = Date.UTC(2026, 9, 10, 12, 0, 0);
  const deck = store.createDeck(
    { ownerId: "u1", conversationId: "conv-safe", title: "Secret Deck" },
    t0
  );
  const [card] = store.upsertCards(
    deck.id,
    [{ front: "What is 2+2?", back: "SECRET_ANSWER_4" }],
    t0
  );

  const meta = store.buildFlashcardsMetadata("u1", "conv-safe", undefined, t0);
  assert.ok(meta);
  assert.ok(meta.dueCard);
  const serialized = JSON.stringify(meta);
  assert.ok(!serialized.includes("SECRET_ANSWER_4"), "serialized metadata must not include answer");
  assert.ok(!serialized.includes('"back"'), "serialized metadata must not include back key");

  assert.equal(LearnerFlashcardSchema.safeParse(toLearnerFlashcard(card!)).success, true);
  assert.equal(
    LearnerFlashcardSchema.safeParse(card).success,
    false,
    "strict schema must reject card containing back"
  );
});

test("exportConversationSnapshot and restoreConversationSnapshot survive a restart without clobbering others", () => {
  const t0 = Date.UTC(2026, 9, 10, 12, 0, 0);
  const storeA = new FlashcardsStore();
  const deckA = storeA.createDeck({ ownerId: "u1", conversationId: "conv-a", title: "Deck A" }, t0);
  const [cardA] = storeA.upsertCards(deckA.id, [{ front: "Front A", back: "Back A" }], t0);
  storeA.recordReview({ cardId: cardA!.id, rating: 3, now: t0 });

  const snapshot = storeA.exportConversationSnapshot("u1", "conv-a");
  assert.ok(snapshot);

  const storeB = new FlashcardsStore();
  const otherDeck = storeB.createDeck(
    { ownerId: "u2", conversationId: "conv-b", title: "Other Deck" },
    t0
  );
  storeB.restoreConversationSnapshot(snapshot);

  assert.equal(storeB.getDeck(otherDeck.id)?.title, "Other Deck");
  assert.equal(storeB.getDeck(deckA.id)?.title, "Deck A");
  assert.equal(storeB.getCard(cardA!.id)?.back, "Back A");
  assert.equal(storeB.listReviews({ deckId: deckA.id }).length, 1);
});

test("updateCard edits text/hint/archive while preserving FSRS schedule and provenance stays learner-safe", () => {
  const t0 = Date.UTC(2026, 9, 10, 12, 0, 0);
  const store = new FlashcardsStore();
  const deck = store.createDeck({ ownerId: "u1", conversationId: "doc:h1", title: "Book" }, t0);
  const [card] = store.upsertCards(
    deck.id,
    [
      {
        front: "Old question?",
        back: "Old answer",
        hint: "Old hint",
        sourceDocumentHash: "f".repeat(64),
        sourcePageNumber: 42,
        sourceExcerpt: "Grounded excerpt from page 42.",
      },
    ],
    t0
  );
  const reviewed = store.recordReview({ cardId: card!.id, rating: 3, now: t0 });
  const savedSchedule = structuredClone(reviewed.card.schedule);

  const updated = store.updateCard(
    card!.id,
    { front: "Atomic question?", back: "Concise answer", hint: null, archived: false },
    t0 + 5_000
  );
  assert.ok(updated);
  assert.equal(updated.front, "Atomic question?");
  assert.equal(updated.back, "Concise answer");
  assert.equal(updated.hint, undefined);
  assert.deepEqual(updated.schedule, savedSchedule);
  assert.equal(updated.sourcePageNumber, 42);
  assert.equal(updated.sourceDocumentHash, "f".repeat(64));

  const learner = toLearnerFlashcard(updated);
  const parsed = LearnerFlashcardSchema.parse(learner);
  assert.equal("back" in parsed, false);
  assert.equal(parsed.sourcePageNumber, 42);
  assert.equal(parsed.sourceExcerpt, "Grounded excerpt from page 42.");

  const archived = store.updateCard(card!.id, { archived: true }, t0 + 6_000);
  assert.equal(archived?.archived, true);
  assert.equal(store.getDueQueue({ deckIds: [deck.id] }, t0 + 6_000).dueCards.length, 0);
});
