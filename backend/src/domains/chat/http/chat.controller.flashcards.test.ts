import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { FlashcardDueQueueResponse, FlashcardRateResponse } from "@charan-interiors/contracts";
import type { NextFunction, Request, Response } from "express";

const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "chat-flashcards-"));
process.env["CHAT_DB_PATH"] = path.join(testDirectory, "chat.sqlite");
process.env["SANDBOX_BASE_DIR"] = path.join(testDirectory, "sandboxes");
process.env["KEY_STORAGE_DIR"] = path.join(testDirectory, "keys");
test.after(() => fs.rmSync(testDirectory, { recursive: true, force: true }));

const { RecordedResponse } = await import("../../../testSupport/recordedResponse.js");
const { scriptedClaudeResponse } = await import("../../../testSupport/scriptedChat.js");
const { ConversationRepository } =
  await import("../../conversations/repositories/conversationRepository.js");
const { handleChatStream } = await import("./chat.controller.js");
const { handleGetFlashcardsDue, handleRateFlashcard } = await import("./study.controller.js");

const USER = "user-flashcards";
const MODEL = "claude-sonnet-5.5";

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

async function call(handler: Handler, request: { body?: object; params?: object } = {}) {
  const res = new RecordedResponse();
  const req = {
    id: "req-flashcards",
    headers: { "x-provider-key": "test-provider-key" },
    get: () => undefined,
    on: () => undefined,
    principal: { uid: USER },
    query: {},
    params: {},
    ...request,
  };
  await handler(req as unknown as Request, res as unknown as Response, () => undefined);
  return res;
}

const dueCards = async () =>
  JSON.parse((await call(handleGetFlashcardsDue)).written) as FlashcardDueQueueResponse;

/** Sends "/flashcards" and lets the scripted model save cards with these questions. */
async function makeCards(
  t: test.TestContext,
  conversationId: string,
  questions: string[],
  beforeAnswer: () => Promise<unknown> = async () => undefined
) {
  let turn = 0;
  const fetched = t.mock.method(globalThis, "fetch", async () => {
    turn += 1;
    if (turn > 1) {
      await beforeAnswer();
      return scriptedClaudeResponse(turn, { text: "Your cards are ready." }, { stream: true });
    }
    const cards = questions.map((front) => ({ front, back: `Answer to ${front}` }));
    return scriptedClaudeResponse(
      turn,
      { calls: [{ name: "generate_flashcards", input: { deckTitle: "Biology", cards } }] },
      { stream: true }
    );
  });
  const res = await call(handleChatStream, {
    body: {
      model: MODEL,
      conversationId,
      swarmMode: "off",
      chatMode: "flashcards",
      messages: [{ role: "user", content: "/flashcards biology" }],
    },
  });
  fetched.mock.restore();
  assert.match(res.written, /event: done/);
}

test("rating a card while Sara adds others keeps the rating and the new cards", async (t) => {
  const { id: conversationId } = await new ConversationRepository().create(USER, "Biology", MODEL);
  await makeCards(t, conversationId, ["What is a cell?"]);
  const [first] = (await dueCards()).dueCards;

  await makeCards(t, conversationId, ["What is DNA?"], async () => {
    const rated = await call(handleRateFlashcard, {
      params: { cardId: first!.card.id },
      body: { conversationId, rating: 4 },
    });
    assert.equal(rated.statusCode, 200);
  });

  const { totalCards, dueCards: due } = await dueCards();
  assert.equal(totalCards, 2);
  assert.deepEqual(
    due.map((item) => item.card.front),
    ["What is DNA?"]
  );
});

test("a card that wasn't known comes back in the same sitting, after the others", async (t) => {
  const { id: conversationId } = await new ConversationRepository().create(
    USER,
    "Chemistry",
    MODEL
  );
  await makeCards(t, conversationId, ["What is an atom?", "What is a molecule?"]);
  const rate = async (cardId: string, rating: number, requestId?: string) => {
    const res = await call(handleRateFlashcard, {
      params: { cardId },
      body: { conversationId, rating, ...(requestId ? { requestId } : {}) },
    });
    return JSON.parse(res.written) as FlashcardRateResponse;
  };
  const inChat = async () =>
    (await dueCards()).dueCards.filter((item) => item.conversationId === conversationId);

  const [atom, molecule] = (await inChat()).map((item) => item.card);
  const afterAgain = await rate(atom!.id, 1, "same-click");
  assert.equal(afterAgain.nextDueCard?.id, molecule!.id);
  assert.deepEqual(
    (await inChat()).map((item) => item.card.id),
    [molecule!.id, atom!.id]
  );
  const repeated = await rate(atom!.id, 1, "same-click");
  assert.equal(repeated.deduplicated, true);
  assert.equal(repeated.card.schedule.reps, 1);

  const afterEasy = await rate(molecule!.id, 4);
  assert.equal(afterEasy.nextDueCard?.id, atom!.id);
  assert.equal(afterEasy.stats.dueNow, 0);
  assert.equal((await rate(atom!.id, 4)).nextDueCard, undefined);
  assert.deepEqual(await inChat(), []);
});
