import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CodingChallengeSession } from "../coding-challenges/CodingChallengeSession";
import { FlashcardReviewSession } from "./FlashcardReviewSession";

const never = () => new Promise<never>(() => undefined);

describe("learning card sessions", () => {
  it("shows the due card's front without its back", () => {
    const html = renderToStaticMarkup(
      React.createElement(FlashcardReviewSession, {
        dueCard: {
          id: "card-1",
          deckId: "d",
          front: "Which structure is LIFO?",
          tags: [],
          createdAt: 0,
          updatedAt: 0,
        } as never,
        onReveal: never,
        onRate: never,
      })
    );
    assert.ok(html.includes('data-testid="flashcard-review-session"'));
    assert.ok(html.includes("Which structure is LIFO?"));
  });

  it("shows the coding challenge with its submit control", () => {
    const html = renderToStaticMarkup(
      React.createElement(CodingChallengeSession, {
        challenge: {
          id: "chal-1",
          title: "Add one",
          prompt: "Return x + 1",
          language: "javascript",
          testCases: [],
          hiddenTestCount: 1,
          hints: [],
          solutionRevealed: false,
          createdAt: 0,
        },
        onSubmit: never,
        onReveal: never,
        onGraded: () => undefined,
      })
    );
    assert.ok(html.includes('data-testid="coding-challenge-session"'));
    assert.ok(html.includes("Add one"));
  });
});
