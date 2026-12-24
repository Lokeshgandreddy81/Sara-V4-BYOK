/**
 * Golden FSRS-6 vectors (specs/roadmaps-fsrs-sync, F11 / C5).
 *
 * The learnharness parity test in flashcardsScheduler.test.ts only runs where that sibling repo is
 * checked out, so CI never ran a drift check. This test asserts the scheduler against committed
 * rate() outputs everywhere. Honest limit: without learnharness it locks current behaviour; it does
 * not re-prove parity. Where learnharness exists, the fixture itself is checked against it.
 *
 * Regenerate (only for a deliberate model change, with FSRS_MODEL.version bumped):
 *   UPDATE_FSRS_GOLDEN=1 npx tsx --test src/domains/chat/application/flashcardsScheduler.golden.test.ts
 */
// The scheduler buckets days in local time; pin the zone so the vectors match on every machine.
process.env.TZ = "UTC";

import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import type { FsrsState, ReviewRating } from "@charan-interiors/contracts";
import { createSchedule, FSRS_MODEL, rate } from "./flashcardsScheduler.js";

interface GoldenCase {
  name: string;
  input: FsrsState;
  rating: ReviewRating;
  now: number;
  expected: FsrsState;
}

interface GoldenFile {
  model: string;
  timezone: string;
  cases: GoldenCase[];
}

const FIXTURE_PATH = fileURLToPath(new URL("./flashcardsScheduler.golden.json", import.meta.url));
const LEARNHARNESS_SCHEDULER = fileURLToPath(
  new URL("../../../../../../learnharness/plugins/flashcards/src/scheduler.cjs", import.meta.url)
);

const DAY = 86_400_000;
const MINUTE = 60_000;
const RATINGS: ReviewRating[] = [1, 2, 3, 4];

/** Walks one card through every state and grades each visited state with all four ratings. */
function buildCases(): GoldenCase[] {
  const t0 = Date.UTC(2026, 9, 10, 10, 0, 0);
  const path: Array<{ rating: ReviewRating; at: number }> = [
    { rating: 3, at: t0 },
    { rating: 3, at: t0 + 10 * MINUTE },
    { rating: 1, at: t0 + 5 * DAY },
    { rating: 2, at: t0 + 5 * DAY + 10 * MINUTE },
    { rating: 3, at: t0 + 5 * DAY + 25 * MINUTE },
    { rating: 4, at: t0 + 12 * DAY },
    { rating: 2, at: t0 + 30 * DAY },
    { rating: 3, at: t0 + 75 * DAY },
  ];

  const cases: GoldenCase[] = [];
  let state = createSchedule(t0);
  let step = 0;
  for (const next of path) {
    for (const rating of RATINGS) {
      cases.push({
        name: `step ${step} (${state.state}) graded ${rating}`,
        input: state,
        rating,
        now: next.at,
        expected: rate(state, rating, next.at),
      });
    }
    state = rate(state, next.rating, next.at);
    step += 1;
  }
  return cases;
}

test("FSRS-6 rate() matches the committed golden vectors", () => {
  if (process.env.UPDATE_FSRS_GOLDEN === "1") {
    const file: GoldenFile = { model: FSRS_MODEL.version, timezone: "UTC", cases: buildCases() };
    writeFileSync(FIXTURE_PATH, `${JSON.stringify(file, null, 2)}\n`);
    return;
  }

  const golden = JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as GoldenFile;
  assert.equal(
    golden.model,
    FSRS_MODEL.version,
    "The pinned FSRS model changed. Bump deliberately and regenerate the golden vectors."
  );
  assert.ok(golden.cases.length >= 32, "Golden file must cover every state and rating");
  for (const states of ["new", "learning", "review", "relearning"]) {
    assert.ok(
      golden.cases.some((c) => c.input.state === states),
      `Golden file has no ${states} case`
    );
  }
  for (const c of golden.cases) {
    assert.deepEqual(rate(c.input, c.rating, c.now), c.expected, c.name);
  }
});

test(
  "golden vectors match learnharness/plugins/flashcards/src/scheduler.cjs",
  {
    skip: existsSync(LEARNHARNESS_SCHEDULER)
      ? false
      : `learnharness checkout not found at ${LEARNHARNESS_SCHEDULER}`,
  },
  () => {
    const ref = createRequire(import.meta.url)(LEARNHARNESS_SCHEDULER) as {
      rate: (schedule: unknown, rating: number, now: number) => Record<string, unknown>;
    };
    const stateCodes = { new: 0, learning: 1, review: 2, relearning: 3 } as const;
    const golden = JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as GoldenFile;
    for (const c of golden.cases) {
      const refOut = ref.rate({ ...c.input, state: stateCodes[c.input.state] }, c.rating, c.now);
      const expected = { ...c.expected, state: stateCodes[c.expected.state] };
      assert.deepEqual(refOut, expected, c.name);
    }
  }
);
