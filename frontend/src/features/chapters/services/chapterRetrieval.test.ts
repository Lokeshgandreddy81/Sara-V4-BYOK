import assert from "node:assert/strict";
import test from "node:test";
import type { ChapterSource } from "./chapterSource";
import {
  boundChapterRequestId,
  createBoundedPassageId,
  retrieveChapterPassages,
} from "./chapterRetrieval";

test("chapter summaries sample pages across the selected chapter", () => {
  const source: ChapterSource = {
    documentId: "document-1",
    chapterId: "chapter-1",
    title: "System Design",
    startPage: 1,
    endPage: 12,
    pages: Array.from({ length: 12 }, (_, index) => ({
      id: `document-1:chapter-1:page-${index + 1}`,
      pageNumber: index + 1,
      text: `Chapter content from page ${index + 1}.`,
    })),
  };

  const passages = retrieveChapterPassages(source, "Summarize the key ideas", 4);

  assert.deepEqual(
    passages.map((passage) => passage.pageNumber),
    [1, 4, 8, 12]
  );
  assert.ok(passages.every((passage) => passage.id.startsWith("document-1:chapter-1:")));
});

test("specific questions return the matching chapter page without unrelated pages", () => {
  const source: ChapterSource = {
    documentId: "document-1",
    chapterId: "chapter-1",
    title: "System Design",
    startPage: 1,
    endPage: 3,
    pages: [
      {
        id: "document-1:chapter-1:page-1",
        pageNumber: 1,
        text: "Load balancing spreads requests across healthy servers.",
      },
      {
        id: "document-1:chapter-1:page-2",
        pageNumber: 2,
        text: "Consistent hashing maps keys and servers onto a hash ring.",
      },
      {
        id: "document-1:chapter-1:page-3",
        pageNumber: 3,
        text: "Replication keeps copies of data available across regions.",
      },
    ],
  };

  const passages = retrieveChapterPassages(source, "How does consistent hashing work?", 4);

  assert.deepEqual(
    passages.map(({ id, pageNumber }) => ({ id, pageNumber })),
    [{ id: "document-1:chapter-1:page-2:chunk-1", pageNumber: 2 }]
  );
});

test("boundChapterRequestId preserves short IDs and deterministically bounds long chapter keys", () => {
  assert.equal(boundChapterRequestId("doc-1:ch_1:1:9"), "doc-1:ch_1:1:9");

  const longPhotoId =
    "07_Prompt_Engineering_Masterclass_Volume4_Modality_Governance_Scale.pdf-4821930-1797865600000-0-abcde";
  const rawChapterKeyA = `${longPhotoId}:receipt-${longPhotoId}-0-1:1:9`;
  const rawChapterKeyB = `${longPhotoId}:receipt-${longPhotoId}-1-2:10:21`;

  assert.ok(rawChapterKeyA.length > 200);
  const boundedA1 = boundChapterRequestId(rawChapterKeyA, 160);
  const boundedA2 = boundChapterRequestId(rawChapterKeyA, 160);
  const boundedB = boundChapterRequestId(rawChapterKeyB, 160);

  assert.equal(boundedA1, boundedA2);
  assert.ok(boundedA1.length <= 160);
  assert.ok(boundedB.length <= 160);
  assert.notEqual(boundedA1, boundedB);
});

test("createBoundedPassageId keeps short IDs verbatim and keeps long IDs within the 300-char evidence limit", () => {
  assert.equal(createBoundedPassageId("doc-1", "ch-1", 4), "doc-1:ch-1:page-4");

  const longDocId =
    "07_Prompt_Engineering_Masterclass_Volume4_Modality_Governance_Scale.pdf-4821930-1797865600000-0-abcde";
  const longChapterKey = `${longDocId}:receipt-${longDocId}-0-1:1:9`;
  const passageId = createBoundedPassageId(longDocId, longChapterKey, 9);

  assert.ok(
    `${passageId}:chunk-99`.length <= 300,
    `Expected passage chunk ID <= 300 chars, got ${`${passageId}:chunk-99`.length}`
  );
  assert.ok(passageId.endsWith(":page-9"));
});
