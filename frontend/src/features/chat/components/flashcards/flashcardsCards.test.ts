import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  DeckStats,
  Flashcard,
  FlashcardDeck,
  FsrsIntervalPreviewMap,
} from "@charan-interiors/contracts";
import { FlashcardDeckSummary } from "./FlashcardDeckSummary";
import { FlashcardReviewCard, advanceFlashcardQueue } from "./FlashcardReviewCard";

const now = 1_760_000_000_000;

const sampleCards: Flashcard[] = [
  {
    id: "card-1",
    deckId: "deck-1",
    front: "Which transaction property ensures all-or-nothing writes?",
    back: "Atomicity",
    hint: "The A in ACID",
    tags: ["databases", "acid"],
    propositionName: "ACID Atomicity",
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
  },
  {
    id: "card-2",
    deckId: "deck-1",
    front: "What does HTTP 304 indicate?",
    back: "Not Modified — the cached representation is still valid.",
    tags: ["http"],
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
  },
];

const samplePreviews: Record<string, FsrsIntervalPreviewMap> = {
  "card-1": {
    1: {
      rating: 1,
      label: "Again",
      due: now + 60_000,
      intervalMs: 60_000,
      intervalLabel: "1m",
      scheduledDays: 0,
      state: "learning",
      nextState: sampleCards[0]!.schedule,
    },
    2: {
      rating: 2,
      label: "Hard",
      due: now + 360_000,
      intervalMs: 360_000,
      intervalLabel: "6m",
      scheduledDays: 0,
      state: "learning",
      nextState: sampleCards[0]!.schedule,
    },
    3: {
      rating: 3,
      label: "Good",
      due: now + 600_000,
      intervalMs: 600_000,
      intervalLabel: "10m",
      scheduledDays: 0,
      state: "learning",
      nextState: sampleCards[0]!.schedule,
    },
    4: {
      rating: 4,
      label: "Easy",
      due: now + 8 * 86_400_000,
      intervalMs: 8 * 86_400_000,
      intervalLabel: "8d",
      scheduledDays: 8,
      state: "review",
      nextState: sampleCards[0]!.schedule,
    },
  },
};

describe("FlashcardReviewCard and FlashcardDeckSummary", () => {
  it("renders front face with hint toggle and due counter before reveal", () => {
    const html = renderToStaticMarkup(
      React.createElement(FlashcardReviewCard, {
        cards: sampleCards,
        intervalPreviewsByCardId: samplePreviews,
      })
    );
    assert.ok(html.includes("Which transaction property ensures all-or-nothing writes?"));
    assert.ok(html.includes("Show hint"));
    assert.ok(html.includes("Reveal answer"));
    assert.ok(html.includes("1 / 2"));
    assert.ok(!html.includes("remaining"));
    assert.ok(!html.includes("Review"));
    assert.ok(!html.includes("Question"));
    assert.ok(!html.includes('data-testid="flashcard-back"'));
    assert.ok(!html.includes('data-testid="flashcard-rating-bar"'));
  });

  it("renders answer, hint text, and 4-button FSRS rating bar with interval previews when flipped", () => {
    const html = renderToStaticMarkup(
      React.createElement(FlashcardReviewCard, {
        cards: sampleCards,
        intervalPreviewsByCardId: samplePreviews,
        initialFlipped: true,
        initialShowHint: true,
      })
    );
    assert.ok(html.includes('data-testid="flashcard-back"'));
    assert.ok(html.includes("Atomicity"));
    assert.ok(html.includes("The A in ACID"));
    assert.ok(html.includes("Again"));
    assert.ok(html.includes("1m"));
    assert.ok(html.includes("Hard"));
    assert.ok(html.includes("6m"));
    assert.ok(html.includes("Good"));
    assert.ok(html.includes("10m"));
    assert.ok(html.includes("Easy"));
    assert.ok(html.includes("8d"));
  });

  it("renders source page jump pill and inline Edit/Archive controls when handlers are supplied", () => {
    const html = renderToStaticMarkup(
      React.createElement(FlashcardReviewCard, {
        cards: [
          {
            ...sampleCards[0]!,
            sourceDocumentHash: "a".repeat(64),
            sourcePageNumber: 19,
            sourceExcerpt: "Atomicity guarantees all-or-nothing writes.",
          },
        ],
        onOpenSourcePage: () => {},
        onUpdateCard: async () => {},
        onArchiveCard: async () => {},
      })
    );
    assert.ok(html.includes('data-testid="flashcard-source-page-link"'));
    assert.ok(html.includes("p. 19"));
    assert.ok(html.includes('data-testid="flashcard-edit-btn"'));
    assert.ok(html.includes('data-testid="flashcard-archive-btn"'));
  });

  it("advances queue cleanly and renders completion state when queue is empty", () => {
    assert.deepEqual(advanceFlashcardQueue(0, 2), { nextIndex: 1, completed: false });
    assert.deepEqual(advanceFlashcardQueue(1, 2), { nextIndex: 2, completed: true });

    const doneHtml = renderToStaticMarkup(
      React.createElement(FlashcardReviewCard, {
        cards: [],
      })
    );
    assert.ok(doneHtml.includes("All due cards reviewed."));
  });

  it("renders the compact deck summary with deck data, all counts, and both actions", () => {
    const deck: FlashcardDeck = {
      id: "deck-1",
      ownerId: "user-1",
      title: "Database Foundations",
      topic: "ACID",
      description: "Review the core properties of reliable transactions.",
      cardIds: ["card-1", "card-2"],
      createdAt: now,
      updatedAt: now,
    };
    const stats: DeckStats = {
      states: { new: 2, learning: 1, review: 5, relearning: 0 },
      due: [{ day: null, count: 0 }],
      activity: [{ day: "2026-10-10", count: 3 }],
      totalCards: 8,
      dueNow: 3,
      totalReviews: 10,
      retentionRate: 0.9,
    };

    const html = renderToStaticMarkup(
      React.createElement(FlashcardDeckSummary, {
        deck,
        stats,
        onOpenWorkspace: () => {},
      })
    );
    assert.ok(html.includes("Database Foundations"));
    assert.ok(html.includes("ACID"));
    assert.ok(html.includes("Review the core properties of reliable transactions."));
    assert.ok(html.includes("90%"));
    assert.match(html, /data-testid="deck-due-now"[^>]*>3</);
    assert.match(html, /data-testid="deck-retention"[^>]*>90%/);
    assert.ok(!html.includes("Flashcards Deck"));
    assert.ok(!html.includes("8 cards"));
    assert.ok(html.includes("Progress"));
    assert.ok(!html.includes("emerald-500"));
    assert.ok(html.includes('data-testid="dock-flashcards-button"'));
    assert.match(html, /New:<\/span><span[^>]*>2<\/span>/);
    assert.match(html, /Learning:<\/span><span[^>]*>1<\/span>/);
    assert.match(html, /Review:<\/span><span[^>]*>5<\/span>/);
    assert.match(html, /Relearning:<\/span><span[^>]*>0<\/span>/);
  });
});
