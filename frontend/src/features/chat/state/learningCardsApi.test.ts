import assert from "node:assert/strict";
import type { LearnerFlashcard } from "@charan-interiors/contracts";
import { describe, it } from "node:test";
import {
  fetchFlashcardsMastery,
  formatSubmissionMessage,
  rateFlashcard,
  revealCodingSolution,
  revealFlashcard,
  runCodingChallenge,
  submitCodingChallenge,
  type Fetch,
} from "./learningCardsApi";

function fakeFetch(
  status: number,
  body: unknown,
  calls: Array<{ url: string; body: unknown }>
): Fetch {
  return async (url, init) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify(body), { status });
  };
}

describe("learningCardsApi", () => {
  it("reveals and rates a flashcard for this conversation", async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    assert.equal(
      await revealFlashcard(
        "conv 1",
        "card-1",
        "u",
        fakeFetch(200, { cardId: "card-1", back: "Stack" }, calls)
      ),
      "Stack"
    );
    assert.equal(calls[0]?.url, "/api/chat/flashcards/card-1/reveal");
    assert.deepEqual(calls[0]?.body, { conversationId: "conv 1" });

    const card = { id: "card-1", schedule: { reps: 2 } } as LearnerFlashcard;
    const rate = (shown: LearnerFlashcard) =>
      rateFlashcard("c", shown, 3, "u", fakeFetch(200, { deduplicated: false }, calls));
    assert.equal((await rate(card)).deduplicated, false);
    await rate(card);
    await rate({ ...card, schedule: { ...card.schedule, reps: 3 } });
    const [, first, retry, nextReview] = calls.map(
      ({ body }) => body as { rating: number; requestId: string }
    );
    assert.equal(first?.rating, 3);
    assert.equal(retry?.requestId, first?.requestId, "a retry counts once");
    assert.notEqual(nextReview?.requestId, first?.requestId);
  });

  it("runs preview cases, submits code, and reveals the solution", async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    await runCodingChallenge(
      "c",
      "chal-1",
      "f()",
      "javascript",
      [{ id: "1", name: "Custom 1", assertionCode: "assertEqual(f(), 1);" }],
      "u",
      fakeFetch(200, { passed: true, passedCount: 1, totalCount: 1 }, calls)
    );
    assert.equal(calls[0]?.url, "/api/chat/coding/chal-1/run");
    assert.deepEqual(calls[0]?.body, {
      conversationId: "c",
      code: "f()",
      language: "javascript",
      customCases: [{ id: "1", name: "Custom 1", assertionCode: "assertEqual(f(), 1);" }],
    });
    await submitCodingChallenge(
      "c",
      "chal-1",
      "f()",
      "u",
      fakeFetch(200, { grade: {}, challenge: {} }, calls)
    );
    assert.equal(calls[1]?.url, "/api/chat/coding/chal-1/submit");
    assert.deepEqual(calls[1]?.body, { conversationId: "c", code: "f()" });
    await revealCodingSolution("c", "chal-1", "u", fakeFetch(200, { challenge: {} }, calls));
    assert.equal(calls[2]?.url, "/api/chat/coding/chal-1/reveal");
  });

  it("surfaces the server's reason when an action fails", async () => {
    await assert.rejects(
      revealFlashcard("c", "x", "u", fakeFetch(404, { error: "Flashcard not found." }, [])),
      /Could not reveal the answer\. Flashcard not found\./
    );
  });

  it("formats the learner's submission as a fenced block", () => {
    assert.equal(
      formatSubmissionMessage("solution", "Add one", "JavaScript", "return x + 1;"),
      "My solution for “Add one”:\n\n```javascript\nreturn x + 1;\n```"
    );
  });

  it("fetches FSRS-6 mastery summary with optional examDate query parameters", async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const mockResponse = {
      totalCards: 4,
      concepts: [],
      forecast: [],
      examReadiness: {
        examDateIso: "2027-02-01T00:00:00.000Z",
        daysUntilExam: 42,
        targetRetention: 0.9,
        totalActiveCards: 4,
        projectedExamRetention: 0.84,
        atRiskCardCount: 2,
        recommendedDailyReviews: 1,
        priorityQueue: [],
      },
    };
    const res = await fetchFlashcardsMastery(
      { conversationId: "conv_1", examDate: "2027-02-01", horizonDays: 14 },
      "u",
      fakeFetch(200, mockResponse, calls)
    );
    assert.equal(
      calls[0]?.url,
      "/api/chat/flashcards/mastery?conversationId=conv_1&examDate=2027-02-01&horizonDays=14"
    );
    assert.equal(res.totalCards, 4);
    assert.equal(res.examReadiness?.atRiskCardCount, 2);
  });
});
