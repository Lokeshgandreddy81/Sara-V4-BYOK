import test from "node:test";
import assert from "node:assert/strict";
import {
  TEXT_RENDER_IMMEDIATE,
  createPacedTextState,
  nextSliceEnd,
  transitionPacedText,
} from "./pacedText";

test("nextSliceEnd snaps to whitespace or punctuation within 16 chars", () => {
  const text = "alpha beta gamma delta epsilon zeta";
  const end = nextSliceEnd(text, 0);
  assert.ok(end > 0 && end <= text.length);
  // Step is ceil(35/4)=9 -> lands in "beta ", should snap right after the space or word boundary
  assert.equal(text[end - 1], " ");
});

test("createPacedTextState syncs immediately when inactive or <= 512 chars", () => {
  const shortText = "a".repeat(TEXT_RENDER_IMMEDIATE);
  const shortActive = createPacedTextState(shortText, true);
  assert.equal(shortActive.phase, "synced");
  assert.equal(shortActive.rendered, shortText);

  const longText = "word ".repeat(200);
  const longInactive = createPacedTextState(longText, false);
  assert.equal(longInactive.phase, "synced");
  assert.equal(longInactive.rendered, longText);
});

test("transitionPacedText paces when active grows past 512 chars and snaps when inactive", () => {
  const initial = "x".repeat(TEXT_RENDER_IMMEDIATE);
  let state = createPacedTextState(initial, true);
  assert.equal(state.phase, "synced");

  const grown = initial + " more words arriving in a large bursty chunk ".repeat(20);
  state = transitionPacedText(state, { type: "sync", text: grown, active: true });
  assert.equal(state.phase, "pacing");
  assert.equal(state.rendered, initial);

  state = transitionPacedText(state, { type: "tick" });
  assert.ok(state.rendered.length > initial.length);
  assert.ok(state.rendered.length < grown.length);

  // Turning inactive snaps immediately to full target
  state = transitionPacedText(state, { type: "sync", text: grown, active: false });
  assert.equal(state.phase, "synced");
  assert.equal(state.rendered, grown);
});

test("transitionPacedText resets immediately when target diverges from rendered prefix", () => {
  const initial = "a".repeat(TEXT_RENDER_IMMEDIATE);
  let state = createPacedTextState(initial, true);
  state = transitionPacedText(state, {
    type: "sync",
    text: initial + "b".repeat(600),
    active: true,
  });
  assert.equal(state.phase, "pacing");

  const replaced = "c".repeat(700);
  state = transitionPacedText(state, { type: "sync", text: replaced, active: true });
  assert.equal(state.phase, "synced");
  assert.equal(state.rendered, replaced);
});

test("nextSliceEnd scales drain step proportionally for large backlogs", () => {
  const largeBurst = "word ".repeat(1000); // 5000 chars
  const end = nextSliceEnd(largeBurst, 0);
  assert.ok(end > 256, `expected step > 256 for 5000-char backlog, got ${end}`);
  assert.ok(end <= 2048 + 16, `expected bounded step, got ${end}`);
});
