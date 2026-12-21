import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChapterFlashcardDraftSheet } from "./ChapterFlashcardDraftSheet";

test("ChapterFlashcardDraftSheet renders count pills, page badge, drafting state, and close control", () => {
  const html = renderToStaticMarkup(
    createElement(ChapterFlashcardDraftSheet, {
      model: "openai-gpt-5.4-nano",
      documentHash: "c".repeat(64),
      documentTitle: "Graph Engineering",
      chapterTitle: "Temporal Graphs",
      pageNumber: 12,
      sourceText: "Temporal graphs store timestamps and decay weights on edges.",
      userId: "u1",
      onClose: () => {},
    })
  );

  assert.match(html, /data-testid="chapter-flashcard-draft-sheet"/);
  assert.match(html, /Review draft flashcards/);
  assert.match(html, /p\.\s*12/);
  assert.match(html, /Drafting atomic cards/);
  assert.match(html, /aria-label="Close flashcard drafts"/);
});
