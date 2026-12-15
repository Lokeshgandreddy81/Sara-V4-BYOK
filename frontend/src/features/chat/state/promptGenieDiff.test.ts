import test from "node:test";
import assert from "node:assert/strict";
import { computePromptDiff, hasPromptDiffChanges } from "./promptGenieDiff";

test("computePromptDiff handles empty and identical inputs cleanly", () => {
  assert.deepEqual(computePromptDiff("", ""), []);
  assert.deepEqual(computePromptDiff("", "Added prompt"), [
    { kind: "added", text: "Added prompt" },
  ]);
  assert.deepEqual(computePromptDiff("Old prompt", ""), [{ kind: "removed", text: "Old prompt" }]);

  const same = computePromptDiff("Fix auth bug", "Fix auth bug");
  assert.deepEqual(same, [{ kind: "same", text: "Fix auth bug" }]);
  assert.equal(hasPromptDiffChanges(same), false);
});

test("computePromptDiff detects word replacements, additions, punctuation, and multiline diffs", () => {
  const original = "fix login bug\nuse tests";
  const upgraded = "Diagnose and fix login bug.\nAdd unit tests and verify edge cases.";
  const segments = computePromptDiff(original, upgraded);

  assert.equal(hasPromptDiffChanges(segments), true);
  // Reconstructing original = same + removed; reconstructed upgraded = same + added.
  const reconstructedOriginal = segments
    .filter((segment) => segment.kind !== "added")
    .map((segment) => segment.text)
    .join("");
  const reconstructedUpgraded = segments
    .filter((segment) => segment.kind !== "removed")
    .map((segment) => segment.text)
    .join("");

  assert.equal(reconstructedOriginal, original);
  assert.equal(reconstructedUpgraded, upgraded);
  assert.ok(
    segments.some((segment) => segment.kind === "same" && segment.text.includes("login bug"))
  );
  assert.ok(
    segments.some((segment) => segment.kind === "added" && segment.text.includes("edge cases"))
  );
});

test("computePromptDiff large-input fallback preserves exact lossless reconstruction", () => {
  const sharedPrefix = Array.from({ length: 180 }, (_, i) => `word${i}`).join(" ");
  const sharedSuffix = Array.from({ length: 180 }, (_, i) => `tail${i}`).join(" ");
  const original = `${sharedPrefix} old_section ${sharedSuffix}`;
  const upgraded = `${sharedPrefix} new_improved_section ${sharedSuffix}`;

  const segments = computePromptDiff(original, upgraded);
  const reconstructedOriginal = segments
    .filter((segment) => segment.kind !== "added")
    .map((segment) => segment.text)
    .join("");
  const reconstructedUpgraded = segments
    .filter((segment) => segment.kind !== "removed")
    .map((segment) => segment.text)
    .join("");

  assert.equal(reconstructedOriginal, original);
  assert.equal(reconstructedUpgraded, upgraded);
  assert.ok(
    segments.some((segment) => segment.kind === "removed" && segment.text.includes("old_section"))
  );
  assert.ok(
    segments.some(
      (segment) => segment.kind === "added" && segment.text.includes("new_improved_section")
    )
  );
});
