import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { Request, Response } from "express";

const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "study-endpoints-"));
process.env["CHAT_DB_PATH"] = path.join(testDirectory, "chat.sqlite");
test.after(() => fs.rmSync(testDirectory, { recursive: true, force: true }));

const { executeCodingChallengeTool } = await import("../application/codingChallengesTools.js");
const { executeDebugLabTool } = await import("../application/debugLabTools.js");
const { codingSessions, debugSessions, deleteStudySessions, flashcardSessions } =
  await import("../application/studySessions.js");
const { RecordedResponse } = await import("../../../testSupport/recordedResponse.js");
const endpoints = await import("./study.controller.js");

const OWNER = { userId: "owner", conversationId: "chat" };

type Handler = (req: Request, res: Response) => Promise<void>;

async function call(
  handler: Handler,
  { userId, conversationId }: typeof OWNER,
  id: string,
  body: object = {}
) {
  const res = new RecordedResponse();
  const req = {
    id: "req-1",
    principal: { uid: userId },
    params: { challengeId: id, cardId: id },
    query: { conversationId },
    body: { conversationId, ...body },
  };
  await handler(req as unknown as Request, res as unknown as Response);
  return res;
}

const posers = {
  coding: () =>
    codingSessions.change(OWNER, (store) =>
      executeCodingChallengeTool(
        "pose_coding_challenge",
        {
          title: "Add one",
          prompt: "Return x + 1",
          language: "javascript",
          testCases: [
            {
              id: "h1",
              name: "HIDDEN-TEST",
              assertionCode: "assertEqual(f(9), 10);",
              hidden: true,
            },
          ],
          hints: [],
          referenceSolution: "SECRET-SOLUTION",
        },
        { store }
      )
    ),
  debug: () =>
    debugSessions.change(OWNER, (store) =>
      executeDebugLabTool(
        "pose_debug_challenge",
        {
          title: "Add one",
          symptom: "f(9) is 9",
          language: "javascript",
          buggyCode: "function f(x) { return x; }",
          testCases: [
            {
              id: "h1",
              name: "HIDDEN-TEST",
              assertionCode: "assertEqual(f(9), 10);",
              hidden: true,
            },
          ],
          hints: [],
          referenceFix: "SECRET-SOLUTION",
          rootCause: "SECRET-CAUSE",
        },
        store
      )
    ),
};

const labs = [
  {
    pose: posers.coding,
    submit: endpoints.handleSubmitCodingChallenge,
    reveal: endpoints.handleRevealCodingSolution,
    attempt: { code: "function f(x) { return x; }" },
  },
  {
    pose: posers.debug,
    submit: endpoints.handleSubmitDebugLab,
    reveal: endpoints.handleRevealDebugLab,
    attempt: { code: "function f(x) { return x; }" },
  },
];

test("only the owner, in the exercise's own chat, can submit or reveal", async () => {
  for (const { pose, submit, reveal, attempt } of labs) {
    const { challenge } = await pose();
    for (const stranger of [
      { ...OWNER, userId: "stranger" },
      { ...OWNER, conversationId: "elsewhere" },
    ]) {
      for (const handler of [submit, reveal]) {
        const refused = await call(handler, stranger, challenge!.id, attempt);
        assert.equal(refused.statusCode, 404);
        assert.doesNotMatch(refused.written, /SECRET/);
      }
    }

    const graded = await call(submit, OWNER, challenge!.id, attempt);
    assert.equal(graded.statusCode, 200);
    assert.doesNotMatch(graded.written, /SECRET|assertEqual/);
    assert.equal(JSON.parse(graded.written).grade.passed, false);

    const revealed = await call(reveal, OWNER, challenge!.id);
    assert.equal(revealed.statusCode, 200);
    assert.match(revealed.written, /SECRET-SOLUTION/);
  }
});

test("an older exercise can still be answered after a newer one was set", async () => {
  const { challenge: older } = await posers.coding();
  await posers.coding();
  const graded = await call(endpoints.handleSubmitCodingChallenge, OWNER, older!.id, {
    code: "function f(x) { return x + 1; }",
  });
  assert.equal(JSON.parse(graded.written).grade.passed, true);
});

test("a deleted chat takes its exercises along, but not its cards", async () => {
  const { challenge } = await posers.debug();
  await flashcardSessions.change(OWNER, (cards) => {
    const deck = cards.createDeck({
      ownerId: OWNER.userId,
      conversationId: OWNER.conversationId,
      title: "Stacks",
    });
    cards.upsertCards(deck.id, [{ front: "LIFO?", back: "Stack" }]);
  });

  await deleteStudySessions(OWNER);

  assert.equal((await call(endpoints.handleRevealDebugLab, OWNER, challenge!.id)).statusCode, 404);
  const deck = await call(endpoints.handleGetFlashcardDeck, OWNER, "");
  assert.equal(JSON.parse(deck.written).flashcards.totalCards, 1);
  assert.doesNotMatch(deck.written, /"back":"Stack"/);
});
