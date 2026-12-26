import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FlashcardsMetadata } from "@charan-interiors/contracts";
import type { ChatMessage } from "../components/chatTypes";
import {
  introducesDueFlashcard,
  introducesFlashcardsDeck,
  latestFlashcards,
  parseFlashcardsMetadata,
  showsFlashcardReview,
} from "./flashcardsMessage";

const now = 1_760_000_000_000;

function makeFlashcardsMeta(overrides: Partial<FlashcardsMetadata> = {}): FlashcardsMetadata {
  return {
    mode: "flashcards",
    deckId: "deck-1",
    deckTitle: "HTTP Basics",
    dueCount: 2,
    totalCards: 2,
    deck: {
      id: "deck-1",
      ownerId: "user-1",
      title: "HTTP Basics",
      cardIds: ["c1", "c2"],
      createdAt: now,
      updatedAt: now,
    },
    stats: {
      states: { new: 2, learning: 0, review: 0, relearning: 0 },
      due: [{ day: null, count: 0 }],
      activity: [],
      totalCards: 2,
      dueNow: 2,
      totalReviews: 0,
      retentionRate: null,
    },
    dueCard: {
      id: "c1",
      deckId: "deck-1",
      front: "What is 304?",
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
    ...overrides,
  };
}

function makeAssistantMessage(id: string, flashcards?: FlashcardsMetadata): ChatMessage {
  return {
    id,
    role: "assistant",
    content: "ok",
    timestamp: new Date(now).toISOString(),
    ...(flashcards ? { flashcards } : {}),
  } as ChatMessage;
}

describe("flashcardsMessage helpers", () => {
  it("rejects leaked back field via strict FlashcardsMetadataSchema", () => {
    const clean = makeFlashcardsMeta();
    assert.ok(parseFlashcardsMetadata(clean));

    const leaked = {
      ...clean,
      dueCard: { ...clean.dueCard!, back: "Not Modified" },
    };
    assert.equal(parseFlashcardsMetadata(leaked), undefined);
  });

  it("introducesFlashcardsDeck returns true only when deck snapshot changes", () => {
    const m1 = makeAssistantMessage("a1", makeFlashcardsMeta());
    const m2 = makeAssistantMessage("a2", makeFlashcardsMeta());
    const m3 = makeAssistantMessage(
      "a3",
      makeFlashcardsMeta({
        deck: {
          id: "deck-1",
          ownerId: "user-1",
          title: "HTTP Basics",
          cardIds: ["c1", "c2", "c3"],
          createdAt: now,
          updatedAt: now + 1000,
        },
      })
    );
    const messages = [m1, m2, m3];
    assert.equal(introducesFlashcardsDeck(messages, 0), true);
    assert.equal(introducesFlashcardsDeck(messages, 1), false);
    assert.equal(introducesFlashcardsDeck(messages, 2), true);
  });

  it("introducesDueFlashcard returns true only when dueCard id changes", () => {
    const m1 = makeAssistantMessage("a1", makeFlashcardsMeta());
    const m2 = makeAssistantMessage("a2", makeFlashcardsMeta());
    const m3 = makeAssistantMessage(
      "a3",
      makeFlashcardsMeta({
        dueCard: { ...makeFlashcardsMeta().dueCard!, id: "c2", front: "What is 200?" },
      })
    );
    const messages = [m1, m2, m3];
    assert.equal(introducesDueFlashcard(messages, 0), true);
    assert.equal(introducesDueFlashcard(messages, 1), false);
    assert.equal(introducesDueFlashcard(messages, 2), true);
    // One review at a time: it moved on to the last answer that set a card.
    assert.deepEqual(
      messages.map((_, index) => showsFlashcardReview(messages, index)),
      [false, false, true]
    );
  });

  it("latestFlashcards finds what the last answer with a deck says", () => {
    const newest = makeFlashcardsMeta({ dueCount: 1 });
    const messages = [
      makeAssistantMessage("a1", makeFlashcardsMeta()),
      makeAssistantMessage("a2", newest),
      makeAssistantMessage("a3", { mode: "flashcards", topic: "No cards yet" }),
      makeAssistantMessage("a4"),
    ];
    assert.equal(latestFlashcards(messages), newest);
    assert.equal(latestFlashcards(messages.slice(3)), undefined);
  });
});
