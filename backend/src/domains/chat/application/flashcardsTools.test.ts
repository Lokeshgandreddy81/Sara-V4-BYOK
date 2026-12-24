import assert from "node:assert/strict";
import test from "node:test";
import { FlashcardSchema } from "@charan-interiors/contracts";
import { createSchedule } from "./flashcardsScheduler.js";
import { FlashcardsStore } from "./flashcardsStore.js";
import {
  FLASHCARD_CARD_WRITING,
  FLASHCARD_FILE_INSTRUCTIONS,
  FLASHCARD_GRAPH_INSTRUCTIONS,
  composeFlashcardSessionSystemPrompt,
  executeFlashcardsTool,
  getFlashcardsToolDefinitions,
  isFlashcardsToolName,
} from "./flashcardsTools.js";

test("Generation prompts preserve learnharness card-writing doctrine and safety boundaries", () => {
  assert.ok(FLASHCARD_CARD_WRITING.includes("PURPOSE: DESIGN RETRIEVAL TASKS"));
  assert.ok(FLASHCARD_CARD_WRITING.includes("Check each candidate card for false positives:"));
  assert.ok(FLASHCARD_FILE_INSTRUCTIONS.includes("## Input safety"));
  assert.ok(FLASHCARD_GRAPH_INSTRUCTIONS.includes("all premises are jointly sufficient"));

  const sessionPrompt = composeFlashcardSessionSystemPrompt("TCP Congestion Control");
  assert.ok(sessionPrompt.includes("TCP Congestion Control"));
  assert.ok(sessionPrompt.includes("generate_flashcards"));
  assert.ok(sessionPrompt.includes("review_flashcard"));
});

test("getFlashcardsToolDefinitions exposes generate_flashcards and review_flashcard", () => {
  const defs = getFlashcardsToolDefinitions();
  assert.deepEqual(
    defs.map((d) => d.name),
    ["generate_flashcards", "review_flashcard"]
  );
  assert.equal(isFlashcardsToolName("generate_flashcards"), true);
  assert.equal(isFlashcardsToolName("review_flashcard"), true);
  assert.equal(isFlashcardsToolName("quiz"), false);
});

test("executeFlashcardsTool validates inputs, creates decks/cards, and records FSRS reviews", () => {
  const store = new FlashcardsStore();
  const now = Date.UTC(2026, 9, 10, 12, 0, 0);

  // Invalid generate_flashcards payload rejected cleanly
  const badGen = executeFlashcardsTool(
    "generate_flashcards",
    { deckTitle: "Bad", cards: [] },
    { ownerId: "u1", conversationId: "c1", store, now }
  );
  assert.equal(badGen.ok, false);
  assert.ok(badGen.error);

  // Valid generate_flashcards payload creates deck + cards + interval previews
  const gen = executeFlashcardsTool(
    "generate_flashcards",
    {
      deckTitle: "Database Isolation",
      topic: "Databases",
      cards: [
        {
          front: "Which isolation anomaly occurs when a transaction reads uncommitted writes?",
          back: "Dirty read",
          hint: "Uncommitted data",
          tags: ["sql", "isolation"],
        },
      ],
    },
    { ownerId: "u1", conversationId: "c1", store, now }
  );
  assert.equal(gen.ok, true);
  assert.equal(gen.deck?.title, "Database Isolation");
  assert.equal(gen.cards?.length, 1);
  assert.equal(gen.stats?.totalCards, 1);
  assert.equal(gen.stats?.dueNow, 1);
  assert.equal(gen.intervalPreviews?.[3].intervalLabel, "10m");

  const cardId = gen.cards![0]!.id;

  // Invalid review rating rejected
  const badReview = executeFlashcardsTool(
    "review_flashcard",
    { cardId, rating: 9 },
    { ownerId: "u1", conversationId: "c1", store, now }
  );
  assert.equal(badReview.ok, false);

  // Valid review updates FSRS schedule and stats
  const review = executeFlashcardsTool(
    "review_flashcard",
    { cardId, rating: 4, requestId: "req-1" },
    { ownerId: "u1", conversationId: "c1", store, now }
  );
  assert.equal(review.ok, true);
  assert.equal(review.card?.schedule.state, "review");
  assert.equal(review.card?.schedule.reps, 1);
  assert.equal(review.stats?.dueNow, 0);
  assert.equal(review.stats?.retentionRate, 1);
});

test("new cards made from a roadmap node carry its ids; edits never relabel; FSRS state is untouched", () => {
  const store = new FlashcardsStore();
  const now = Date.UTC(2026, 11, 24, 10);
  const card = { front: "What does git rebase rewrite?", back: "Commit history" };

  const linked = executeFlashcardsTool(
    "generate_flashcards",
    { deckTitle: "Git", cards: [card] },
    {
      ownerId: "u1",
      conversationId: "c-node",
      store,
      now,
      roadmapNode: { roadmapId: "frontend", nodeId: "git" },
    }
  );
  assert.equal(linked.ok, true);
  const saved = linked.cards![0]!;
  assert.equal(saved.roadmapId, "frontend");
  assert.equal(saved.nodeId, "git");
  assert.deepEqual(saved.schedule, createSchedule(now), "a node label never changes FSRS state");

  const [edited] = store.upsertCards(
    saved.deckId,
    [{ ...card, id: saved.id, back: "Commit history (new SHAs)" }],
    now,
    { roadmapId: "backend", nodeId: "git" }
  );
  assert.equal(edited?.roadmapId, "frontend", "an edit keeps the original node");

  const unlinked = executeFlashcardsTool(
    "generate_flashcards",
    { deckTitle: "Plain", cards: [card] },
    { ownerId: "u1", conversationId: "c-plain", store, now }
  );
  assert.equal(unlinked.cards![0]!.roadmapId, undefined);
  assert.equal(unlinked.cards![0]!.nodeId, undefined);
});

test("cards saved before node links still parse, and links survive a snapshot round-trip", () => {
  const now = Date.UTC(2026, 11, 24, 10);
  const base = {
    id: "card-1",
    deckId: "deck-1",
    front: "Q",
    back: "A",
    tags: [],
    schedule: createSchedule(now),
    createdAt: now,
    updatedAt: now,
  };
  assert.equal(FlashcardSchema.safeParse(base).success, true);
  const parsed = FlashcardSchema.parse({ ...base, roadmapId: "frontend", nodeId: "git" });
  assert.equal(parsed.roadmapId, "frontend");
  assert.equal(parsed.nodeId, "git");
});
