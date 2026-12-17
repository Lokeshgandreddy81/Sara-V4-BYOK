import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatCodingSubmissionMessage,
  rateFlashcard,
  revealCodingSolution,
  revealFlashcard,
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

    const rated = await rateFlashcard(
      "c",
      "card-1",
      3,
      "u",
      fakeFetch(200, { deduplicated: false }, calls)
    );
    assert.equal(rated.deduplicated, false);
    assert.equal((calls[1]?.body as { rating: number }).rating, 3);
  });

  it("submits code and reveals the solution", async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    await submitCodingChallenge(
      "c",
      "chal-1",
      "f()",
      "u",
      fakeFetch(200, { grade: {}, challenge: {} }, calls)
    );
    assert.equal(calls[0]?.url, "/api/chat/coding/chal-1/submit");
    assert.deepEqual(calls[0]?.body, { conversationId: "c", code: "f()" });
    await revealCodingSolution("c", "chal-1", "u", fakeFetch(200, { challenge: {} }, calls));
    assert.equal(calls[1]?.url, "/api/chat/coding/chal-1/reveal");
  });

  it("surfaces the server's reason when an action fails", async () => {
    await assert.rejects(
      revealFlashcard("c", "x", "u", fakeFetch(404, { error: "Flashcard not found." }, [])),
      /Could not reveal the answer\. Flashcard not found\./
    );
  });

  it("formats the learner's submission as a fenced block", () => {
    assert.equal(
      formatCodingSubmissionMessage("Add one", "JavaScript", "return x + 1;"),
      "My submission for **Add one**:\n\n```javascript\nreturn x + 1;\n```"
    );
  });
});
