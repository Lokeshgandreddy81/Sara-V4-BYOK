import assert from "node:assert/strict";
import test from "node:test";
import { normalizeChapterDocumentId, parseExtractedPdfPages } from "./chapterIndexClient";

test("normalizeChapterDocumentId sanitizes unsafe characters and rejects empty inputs", () => {
  assert.equal(normalizeChapterDocumentId("abc-123_def.pdf"), "abc-123_def.pdf");
  assert.equal(normalizeChapterDocumentId("book / vol 2?foo=bar"), "book-vol-2-foo-bar");
  assert.equal(normalizeChapterDocumentId(""), null);
  assert.equal(normalizeChapterDocumentId("///"), null);
  assert.equal(normalizeChapterDocumentId(undefined), null);
});

test("parseExtractedPdfPages extracts ordered non-empty page blocks and merges duplicates", () => {
  const sample = [
    "--- Page 2 ---",
    "Second page body.",
    "",
    "--- Page 3 ---",
    "   ",
    "",
    "--- Page 1 ---",
    "First page intro.",
    "",
    "--- Page 2 ---",
    "Continued content.",
  ].join("\n");

  assert.deepEqual(parseExtractedPdfPages(sample), [
    { pageNumber: 1, text: "First page intro." },
    { pageNumber: 2, text: "Second page body.\n\nContinued content." },
  ]);
});

test("parseExtractedPdfPages rejects content without page markers or invalid page numbers", () => {
  assert.deepEqual(parseExtractedPdfPages(""), []);
  assert.deepEqual(parseExtractedPdfPages(undefined), []);
  assert.deepEqual(parseExtractedPdfPages("Plain document without markers"), []);
  assert.deepEqual(parseExtractedPdfPages("--- Page 0 ---\nInvalid page zero"), []);
});
