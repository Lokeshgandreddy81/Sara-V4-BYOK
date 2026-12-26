import assert from "node:assert/strict";
import test from "node:test";
import { normalizeChapterDocumentId } from "./chapterIndexClient";

test("normalizeChapterDocumentId sanitizes unsafe characters and rejects empty inputs", () => {
  assert.equal(normalizeChapterDocumentId("abc-123_def.pdf"), "abc-123_def.pdf");
  assert.equal(normalizeChapterDocumentId("book / vol 2?foo=bar"), "book-vol-2-foo-bar");
  assert.equal(normalizeChapterDocumentId(""), null);
  assert.equal(normalizeChapterDocumentId("///"), null);
  assert.equal(normalizeChapterDocumentId(undefined), null);
});
