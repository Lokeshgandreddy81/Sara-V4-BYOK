import test from "node:test";
import assert from "node:assert/strict";
import { advanceReveal, revealEnd, type RevealState } from "./pacedText";

const FRAME_MS = 1000 / 60;

/** Plays `arrivals` (characters received, by frame) and returns what each frame revealed. */
function play(arrivals: ReadonlyMap<number, number>, frames: number): number[] {
  let state: RevealState = { shown: 0, speed: 0 };
  let received = 0;
  const steps: number[] = [];
  for (let frame = 0; frame < frames; frame += 1) {
    received += arrivals.get(frame) ?? 0;
    const next = advanceReveal(state, received, FRAME_MS);
    steps.push(next.shown - state.shown);
    state = next;
  }
  return steps;
}

test("text that arrives in bursts is revealed without stopping between them", () => {
  // 120 characters every half second, as a provider that buffers its output sends them.
  const arrivals = new Map([0, 30, 60, 90, 120, 150].map((frame) => [frame, 120]));
  const steady = play(arrivals, 180).slice(30);

  assert.ok(Math.min(...steady) > 0, "the reveal stood still between bursts");
  assert.ok(Math.max(...steady) < 12, `a frame revealed ${Math.max(...steady)} of 120 characters`);
});

test("the reveal keeps up with a fast provider instead of falling further behind", () => {
  const arrivals = new Map(Array.from({ length: 300 }, (_, frame) => [frame, 25]));
  const revealed = play(arrivals, 300).reduce((sum, step) => sum + step, 0);

  const waitingMs = (300 * 25 - revealed) / (25 / FRAME_MS);
  assert.ok(waitingMs < 500, `the text trails arrival by ${Math.round(waitingMs)}ms`);
});

test("the reveal takes the same time on a 60Hz and a 160Hz display", () => {
  const msToReveal = (frameMs: number) => {
    let state: RevealState = { shown: 0, speed: 0 };
    let elapsed = 0;
    while (state.shown < 600) {
      state = advanceReveal(state, 600, frameMs);
      elapsed += frameMs;
    }
    return elapsed;
  };
  const difference = Math.abs(msToReveal(1000 / 60) - msToReveal(1000 / 160));
  assert.ok(difference < 100, `differs by ${Math.round(difference)}ms`);
});

test("a finish speed reveals the rest of a completed answer on time", () => {
  let state: RevealState = { shown: 100, speed: 0.1 };
  const finishSpeed = 900 / 250;
  let elapsed = 0;
  while (state.shown < 1000) {
    state = advanceReveal(state, 1000, FRAME_MS, finishSpeed);
    elapsed += FRAME_MS;
  }
  assert.ok(elapsed <= 250 + FRAME_MS * 2, `took ${Math.round(elapsed)}ms`);
});

test("only whole words are shown until the text catches up", () => {
  const text = "alpha beta gamma";
  assert.equal(text.slice(0, revealEnd(text, 8)), "alpha ");
  assert.equal(text.slice(0, revealEnd(text, 11)), "alpha beta ");
  assert.equal(revealEnd(text, text.length), text.length);
});

test("a very long word appears bit by bit instead of being held back whole", () => {
  const url = `https://example.com/${"a".repeat(200)} `;
  assert.ok(revealEnd(url, 100) > 0);
});

test("scripts written without spaces are revealed as they arrive", () => {
  const text = "\u6d41\u5f0f\u8f93\u51fa\u5e94\u8be5\u5e73\u6ed1";
  assert.equal(revealEnd(text, 3), 3);
});

test("an emoji is never cut in half", () => {
  const text = "\u{1f680}".repeat(40);
  for (let shown = 0; shown <= text.length; shown += 1) {
    assert.equal(revealEnd(text, shown) % 2, 0, `cut inside an emoji at ${shown}`);
  }
});
