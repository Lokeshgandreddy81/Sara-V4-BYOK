import assert from "node:assert/strict";
import test from "node:test";
import type { Request, Response } from "express";
import {
  handleGetFlashcardsDue,
  handleGetFlashcardsMastery,
  handleSaveFlashcardBatch,
  handleUpdateFlashcard,
} from "./chat.controller.js";

function makeReq(overrides: {
  uid: string;
  body?: unknown;
  params?: Record<string, string>;
  query?: Record<string, string>;
}): Request {
  return {
    id: "req-fc-1",
    principal: { uid: overrides.uid },
    params: overrides.params ?? {},
    query: overrides.query ?? {},
    body: overrides.body ?? {},
  } as unknown as Request;
}

function makeRes() {
  const result: { statusCode: number; body?: Record<string, unknown> } = { statusCode: 200 };
  const res = {
    status(code: number) {
      result.statusCode = code;
      return res;
    },
    json(body: unknown) {
      result.body = body as Record<string, unknown>;
      return res;
    },
  } as unknown as Response;
  return { res, result };
}

test("flashcards batch save -> due queue -> edit -> archive preserves provenance, schedule, and owner isolation", async () => {
  const ownerId = `fc-owner-${Date.now()}`;
  const otherId = `fc-other-${Date.now()}`;
  const docHash = "d".repeat(64);

  const savedRes = makeRes();
  await handleSaveFlashcardBatch(
    makeReq({
      uid: ownerId,
      body: {
        documentHash: docHash,
        deckTitle: "Hybrid RAG Book",
        topic: "RRF",
        cards: [
          {
            front: "What does RRF merge?",
            back: "Vector and lexical rank lists.",
            hint: "Fusion rule",
            sourceDocumentHash: docHash,
            sourcePageNumber: 14,
            sourceExcerpt: "RRF merges rank positions.",
          },
        ],
      },
    }),
    savedRes.res
  );
  assert.equal(savedRes.result.statusCode, 201);
  const conversationId = savedRes.result.body?.["conversationId"] as string;
  assert.equal(conversationId, `doc:${docHash}`);
  const savedCards = savedRes.result.body?.["savedCards"] as Array<Record<string, unknown>>;
  assert.equal(savedCards.length, 1);
  const cardId = savedCards[0]!["id"] as string;
  assert.equal("back" in savedCards[0]!, false);
  assert.equal(savedCards[0]!["sourcePageNumber"], 14);

  const ownerDue = makeRes();
  await handleGetFlashcardsDue(makeReq({ uid: ownerId }), ownerDue.res);
  assert.equal(ownerDue.result.statusCode, 200);
  assert.equal(ownerDue.result.body?.["totalDue"], 1);
  const dueItems = ownerDue.result.body?.["dueCards"] as Array<{ card: Record<string, unknown> }>;
  assert.equal("back" in dueItems[0]!.card, false);
  assert.equal(dueItems[0]!.card["sourcePageNumber"], 14);

  const otherDue = makeRes();
  await handleGetFlashcardsDue(makeReq({ uid: otherId }), otherDue.res);
  assert.equal(otherDue.result.body?.["totalDue"], 0);

  const otherEdit = makeRes();
  await handleUpdateFlashcard(
    makeReq({
      uid: otherId,
      params: { cardId },
      body: { conversationId, front: "Hijack?" },
    }),
    otherEdit.res
  );
  assert.equal(otherEdit.result.statusCode, 404);

  const ownerMastery = makeRes();
  await handleGetFlashcardsMastery(makeReq({ uid: ownerId }), ownerMastery.res);
  assert.equal(ownerMastery.result.statusCode, 200);
  assert.equal(ownerMastery.result.body?.["totalCards"], 1);

  const ownerEdit = makeRes();
  await handleUpdateFlashcard(
    makeReq({
      uid: ownerId,
      params: { cardId },
      body: { conversationId, front: "Which ranks does RRF combine?", hint: null },
    }),
    ownerEdit.res
  );
  assert.equal(ownerEdit.result.statusCode, 200);
  const editedCard = ownerEdit.result.body?.["card"] as Record<string, unknown>;
  assert.equal(editedCard["front"], "Which ranks does RRF combine?");
  assert.equal("hint" in editedCard, false);
  assert.equal("back" in editedCard, false);

  const archivedRes = makeRes();
  await handleUpdateFlashcard(
    makeReq({
      uid: ownerId,
      params: { cardId },
      body: { conversationId, archived: true },
    }),
    archivedRes.res
  );
  assert.equal(archivedRes.result.statusCode, 200);

  const dueAfterArchive = makeRes();
  await handleGetFlashcardsDue(makeReq({ uid: ownerId }), dueAfterArchive.res);
  assert.equal(dueAfterArchive.result.body?.["totalDue"], 0);
});
