import assert from "node:assert/strict";
import test from "node:test";
import {
  draftFlashcardsFromSource,
  parseFlashcardDraftResponse,
  resolveDocumentDeckConversationId,
} from "./flashcardsDraftService.js";

test("resolveDocumentDeckConversationId builds safe doc:<hash> keys and rejects unsafe strings", () => {
  assert.equal(resolveDocumentDeckConversationId("abc-123_def.pdf"), "doc:abc-123_def.pdf");
  assert.throws(() => resolveDocumentDeckConversationId(""));
  assert.throws(() => resolveDocumentDeckConversationId("bad/path?x=1"));
});

test("parseFlashcardDraftResponse strips fences, enforces cap, skips invalid items, and pins provenance", () => {
  const raw = [
    "```json",
    JSON.stringify({
      cards: [
        {
          front: "What does RRF combine?",
          back: "Rankings from vector and lexical search.",
          hint: "Fusion method",
        },
        { front: "", back: "Should be skipped" },
        { front: "Default FSRS-6 decay?", back: "-0.1542" },
        { front: "Third?", back: "Three" },
      ],
    }),
    "```",
  ].join("\n");

  const cards = parseFlashcardDraftResponse(raw, {
    sourceDocumentHash: "a".repeat(64),
    sourcePageNumber: 14,
    sourceExcerpt: "RRF merges rankings across retrievers.",
    chapterTag: "Hybrid RAG",
    maxCards: 2,
  });

  assert.equal(cards.length, 2);
  assert.equal(cards[0]?.front, "What does RRF combine?");
  assert.equal(cards[0]?.hint, "Fusion method");
  assert.equal(cards[0]?.sourceDocumentHash, "a".repeat(64));
  assert.equal(cards[0]?.sourcePageNumber, 14);
  assert.equal(cards[0]?.sourceExcerpt, "RRF merges rankings across retrievers.");
  assert.deepEqual(cards[0]?.tags, ["Hybrid RAG"]);
  assert.equal(cards[1]?.back, "-0.1542");
});

test("draftFlashcardsFromSource parses mocked provider JSON without mutating any DB state", async () => {
  const cards = await draftFlashcardsFromSource(
    {
      model: "openai-gpt-5.4-nano",
      documentHash: "b".repeat(64),
      documentTitle: "Graph Engineering",
      chapterTitle: "Temporal Graphs",
      pageNumber: 12,
      sourceText: "Temporal graphs attach timestamps and decay weights to edges.",
      count: 2,
    },
    {
      apiKey: "test-key",
      generateChat: async () =>
        ({
          text: JSON.stringify({
            cards: [
              {
                front: "In temporal graphs, what metadata do edges carry?",
                back: "Timestamps and decay weights.",
              },
            ],
          }),
        }) as never,
    }
  );

  assert.equal(cards.length, 1);
  assert.equal(cards[0]?.sourceDocumentHash, "b".repeat(64));
  assert.equal(cards[0]?.sourcePageNumber, 12);
});
