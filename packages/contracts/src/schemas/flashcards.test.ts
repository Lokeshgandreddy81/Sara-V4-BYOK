import assert from "node:assert/strict";
import test from "node:test";
import {
  DeckStatsSchema,
  FlashcardDeckSchema,
  FlashcardSchema,
  FlashcardsMetadataSchema,
  FlashcardsSlashCommandPayloadSchema,
  FsrsStateSchema,
  GenerateFlashcardsInputSchema,
  ReviewFlashcardInputSchema,
  ReviewRatingSchema,
} from "./flashcards.js";

test("ReviewRatingSchema accepts 1..4 and rejects out-of-range ratings", () => {
  for (const rating of [1, 2, 3, 4]) {
    assert.equal(ReviewRatingSchema.safeParse(rating).success, true);
  }
  assert.equal(ReviewRatingSchema.safeParse(0).success, false);
  assert.equal(ReviewRatingSchema.safeParse(5).success, false);
  assert.equal(ReviewRatingSchema.safeParse(2.5).success, false);
  assert.equal(ReviewRatingSchema.safeParse("3").success, false);
});

test("FsrsStateSchema validates FSRS-6 state fields and study day format", () => {
  const valid = FsrsStateSchema.safeParse({
    due: 1_760_000_000_000,
    dueDay: "2026-10-10",
    stability: 2.3065,
    difficulty: 5.1,
    elapsed_days: 0,
    scheduled_days: 2,
    reps: 1,
    lapses: 0,
    learning_steps: 0,
    state: "review",
    last_review: 1_759_900_000_000,
  });
  assert.equal(valid.success, true);

  const invalidDay = FsrsStateSchema.safeParse({
    due: 1_760_000_000_000,
    dueDay: "10/10/2026",
    stability: 2.3,
    difficulty: 5,
    elapsed_days: 0,
    scheduled_days: 2,
    reps: 1,
    lapses: 0,
    learning_steps: 0,
    state: "review",
    last_review: null,
  });
  assert.equal(invalidDay.success, false);
});

test("FlashcardSchema and FlashcardDeckSchema validate full domain records", () => {
  const now = 1_760_000_000_000;
  const card = FlashcardSchema.parse({
    id: "card-1",
    deckId: "deck-1",
    front: "Which transaction property ensures all-or-nothing writes?",
    back: "Atomicity",
    hint: "The A in ACID",
    tags: ["databases", "acid"],
    schedule: {
      due: now,
      stability: 0,
      difficulty: 0,
      elapsed_days: 0,
      scheduled_days: 0,
      reps: 0,
      lapses: 0,
      learning_steps: 0,
      state: "new",
      last_review: null,
    },
    createdAt: now,
    updatedAt: now,
  });
  assert.equal(card.front, "Which transaction property ensures all-or-nothing writes?");
  assert.deepEqual(card.tags, ["databases", "acid"]);

  const deck = FlashcardDeckSchema.parse({
    id: "deck-1",
    ownerId: "user-1",
    conversationId: "conv-1",
    title: "Database Transactions",
    topic: "ACID",
    cardIds: ["card-1"],
    createdAt: now,
    updatedAt: now,
  });
  assert.equal(deck.cardIds.length, 1);
});

test("GenerateFlashcardsInputSchema and ReviewFlashcardInputSchema enforce strict inputs", () => {
  const gen = GenerateFlashcardsInputSchema.safeParse({
    deckTitle: "TCP Handshake",
    topic: "Networking",
    cards: [
      {
        front: "What flags are set in the second packet of a TCP 3-way handshake?",
        back: "SYN and ACK",
        hint: "Server responds to SYN",
        tags: ["tcp"],
      },
    ],
  });
  assert.equal(gen.success, true);

  const emptyCards = GenerateFlashcardsInputSchema.safeParse({
    deckTitle: "Empty",
    cards: [],
  });
  assert.equal(emptyCards.success, false);

  const review = ReviewFlashcardInputSchema.safeParse({
    cardId: "card-1",
    rating: 3,
    requestId: "req-1",
  });
  assert.equal(review.success, true);

  const badReview = ReviewFlashcardInputSchema.safeParse({
    cardId: "card-1",
    rating: 5,
  });
  assert.equal(badReview.success, false);
});

test("FlashcardsSlashCommandPayloadSchema, FlashcardsMetadataSchema, and DeckStatsSchema parse valid payloads", () => {
  const slash = FlashcardsSlashCommandPayloadSchema.parse({
    command: "flashcards",
    mode: "flashcards",
    topic: "Rust ownership",
    rawInput: "/flashcards Rust ownership",
  });
  assert.equal(slash.topic, "Rust ownership");

  const meta = FlashcardsMetadataSchema.parse({
    mode: "flashcards",
    deckId: "deck-1",
    deckTitle: "Rust Ownership",
    dueCount: 4,
    totalCards: 10,
  });
  assert.equal(meta.dueCount, 4);

  const stats = DeckStatsSchema.parse({
    states: { new: 2, learning: 1, review: 5, relearning: 0 },
    due: [
      { day: null, count: 1 },
      { day: "2026-10-10", count: 3 },
    ],
    activity: [{ day: "2026-10-10", count: 4 }],
    totalCards: 8,
    dueNow: 4,
    totalReviews: 12,
    retentionRate: 0.9167,
  });
  assert.equal(stats.dueNow, 4);
});
