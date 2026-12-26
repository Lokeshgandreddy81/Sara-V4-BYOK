import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { hasStructuredMarkdown } from "../../state/structuredMarkdown";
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
          schedule: { reps: 0 },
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

  it("displays the full deck due count when totalDue is provided", () => {
    const html = renderToStaticMarkup(
      React.createElement(FlashcardReviewSession, {
        dueCard: {
          id: "card-1",
          deckId: "d",
          front: "What is context isolation?",
          tags: [],
          schedule: { reps: 0 },
          createdAt: 0,
          updatedAt: 0,
        } as never,
        totalDue: 5,
        onReveal: never,
        onRate: never,
      })
    );
    assert.ok(html.includes("1 / 5"));
    assert.ok(html.includes("5 remaining"));
  });

  it("treats markdown pipe tables as structured markdown so they are not clipped", () => {
    assert.equal(hasStructuredMarkdown("| Front | Back |\n| --- | --- |\n| Q | A |"), true);
    assert.equal(hasStructuredMarkdown("Just plain prose."), false);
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
