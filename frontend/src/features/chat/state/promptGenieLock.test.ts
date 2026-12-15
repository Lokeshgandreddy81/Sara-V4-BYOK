import assert from "node:assert/strict";
import test from "node:test";
import {
  extractLockedSegments,
  stripLockDelimiters,
  wrapSelectionWithLock,
} from "./promptGenieLock";

test("extractLockedSegments extracts exact bytes from [[lock]] blocks and caps at 8", () => {
  const draft = [
    "Refactor this function:",
    "[[lock]]  const EXACT_ENDPOINT = '/api/v4/billing';  [[/lock]]",
    "and keep [[lock]]BrandName™[[/lock]] untouched.",
  ].join("\n");

  assert.deepEqual(extractLockedSegments(draft), [
    "  const EXACT_ENDPOINT = '/api/v4/billing';  ",
    "BrandName™",
  ]);
  assert.equal(
    stripLockDelimiters(draft),
    "Refactor this function:\n  const EXACT_ENDPOINT = '/api/v4/billing';  \nand keep BrandName™ untouched."
  );

  const tenLocks = Array.from({ length: 10 }, (_, i) => `[[lock]]seg-${i}[[/lock]]`).join(" ");
  assert.equal(extractLockedSegments(tenLocks).length, 8);
});

test("wrapSelectionWithLock wraps selection cleanly and is idempotent", () => {
  const draft = "Update the schema for Sara-V4-BYOK immediately.";
  const start = draft.indexOf("Sara-V4-BYOK");
  const end = start + "Sara-V4-BYOK".length;

  const first = wrapSelectionWithLock(draft, start, end);
  assert.equal(first.changed, true);
  assert.equal(first.nextDraft, "Update the schema for [[lock]]Sara-V4-BYOK[[/lock]] immediately.");
  assert.equal(first.nextDraft.slice(first.selectionStart, first.selectionEnd), "Sara-V4-BYOK");

  // Re-wrapping same selection is a no-op
  const second = wrapSelectionWithLock(first.nextDraft, first.selectionStart, first.selectionEnd);
  assert.equal(second.changed, false);
  assert.equal(second.nextDraft, first.nextDraft);

  // Empty or whitespace selection is a no-op
  const empty = wrapSelectionWithLock(draft, 5, 5);
  assert.equal(empty.changed, false);
});
