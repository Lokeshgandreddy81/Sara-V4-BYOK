import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import type {
  Flashcard,
  FlashcardReviewLog,
  FsrsState,
  ReviewRating,
} from "@charan-interiors/contracts";
import {
  chooseCue,
  computeDeckStats,
  createSchedule,
  dayBounds,
  formatIntervalMs,
  isDue,
  preview,
  previewIntervals,
  rate,
  studyDay,
} from "./flashcardsScheduler.js";

const require = createRequire(import.meta.url);

// The reference scheduler lives in the separate learnharness checkout next to this repo. Where it
// is absent (CI, a fresh clone) the parity check is skipped rather than failing the suite.
const LEARNHARNESS_SCHEDULER = fileURLToPath(
  new URL("../../../../../../learnharness/plugins/flashcards/src/scheduler.cjs", import.meta.url)
);
const skipWithoutLearnharness = existsSync(LEARNHARNESS_SCHEDULER)
  ? false
  : `learnharness checkout not found at ${LEARNHARNESS_SCHEDULER}`;

interface RefSchedule {
  due: number;
  dueDay?: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  reps: number;
  lapses: number;
  learning_steps: number;
  state: number;
  last_review: number | null;
}

const STATE_NAMES = ["new", "learning", "review", "relearning"] as const;

function toFsrsState(ref: RefSchedule): FsrsState {
  const out: FsrsState = {
    due: ref.due,
    stability: ref.stability,
    difficulty: ref.difficulty,
    elapsed_days: ref.elapsed_days,
    scheduled_days: ref.scheduled_days,
    reps: ref.reps,
    lapses: ref.lapses,
    learning_steps: ref.learning_steps,
    state: STATE_NAMES[ref.state] ?? "new",
    last_review: ref.last_review,
  };
  if (ref.dueDay !== undefined) {
    out.dueDay = ref.dueDay;
  }
  return out;
}

test(
  "FSRS-6 rate() matches learnharness/plugins/flashcards/src/scheduler.cjs bit-for-bit across all 4 ratings and states",
  {
    skip: skipWithoutLearnharness,
  },
  () => {
    const ref = require(LEARNHARNESS_SCHEDULER) as {
      createSchedule: (now?: number) => RefSchedule;
      rate: (
        schedule: RefSchedule,
        rating: number,
        now?: number,
        settings?: Record<string, unknown>
      ) => RefSchedule;
    };

    const t0 = Date.UTC(2026, 9, 10, 10, 0, 0);

    // 1. New card graded with each of the 4 ratings (Again, Hard, Good, Easy)
    for (const rating of [1, 2, 3, 4] as ReviewRating[]) {
      const actual = rate(createSchedule(t0), rating, t0);
      const expected = toFsrsState(ref.rate(ref.createSchedule(t0), rating, t0));
      assert.deepEqual(actual, expected, `New card rating ${rating} must match learnharness`);
    }

    // 2. Multi-step sequence: New -> Good (learning step 1) -> Good (graduates to review)
    //    -> 5 days later -> Again (relearning + lapse) -> Good (back to review) -> Easy
    const sequence: Array<{ rating: ReviewRating; offsetMs: number }> = [
      { rating: 3, offsetMs: 0 },
      { rating: 3, offsetMs: 10 * 60_000 },
      { rating: 1, offsetMs: 5 * 86_400_000 },
      { rating: 2, offsetMs: 5 * 86_400_000 + 10 * 60_000 },
      { rating: 3, offsetMs: 5 * 86_400_000 + 25 * 60_000 },
      { rating: 4, offsetMs: 12 * 86_400_000 },
      { rating: 2, offsetMs: 30 * 86_400_000 },
    ];

    let actualState = createSchedule(t0);
    let refState = ref.createSchedule(t0);

    for (const step of sequence) {
      const now = t0 + step.offsetMs;
      actualState = rate(actualState, step.rating, now);
      refState = ref.rate(refState, step.rating, now);
      assert.deepEqual(actualState, toFsrsState(refState));
    }
    assert.equal(actualState.lapses, 1);
    assert.equal(actualState.state, "review");
  }
);

test("preview() and previewIntervals() produce all 4 rating previews with human-readable labels", () => {
  const t0 = Date.UTC(2026, 9, 10, 10, 0, 0);
  const s0 = createSchedule(t0);
  const p = preview(s0, t0);
  assert.equal(p[1].state, "learning");
  assert.equal(p[2].state, "learning");
  assert.equal(p[3].state, "learning");
  assert.equal(p[4].state, "review");

  const intervals = previewIntervals(s0, t0);
  assert.equal(intervals[1].label, "Again");
  assert.equal(intervals[1].intervalLabel, "1m");
  assert.equal(intervals[2].label, "Hard");
  assert.equal(intervals[2].intervalLabel, "6m");
  assert.equal(intervals[3].label, "Good");
  assert.equal(intervals[3].intervalLabel, "10m");
  assert.equal(intervals[4].label, "Easy");
  assert.ok(intervals[4].scheduledDays >= 1);
  assert.match(intervals[4].intervalLabel, /^\d+d$/);
});

test("dayBounds, studyDay, isDue, formatIntervalMs, and chooseCue match learnharness semantics", () => {
  const t0 = new Date(2026, 9, 10, 3, 30, 0).getTime(); // before 4am rollover
  const bounds = dayBounds(t0, 4);
  assert.ok(bounds.start <= t0 && t0 < bounds.end);
  assert.equal(studyDay(t0, 4), "2026-10-09");

  const reviewCard: FsrsState = {
    due: t0 + 86_400_000,
    dueDay: "2026-10-09",
    stability: 4,
    difficulty: 5,
    elapsed_days: 1,
    scheduled_days: 4,
    reps: 2,
    lapses: 0,
    learning_steps: 0,
    state: "review",
    last_review: t0 - 86_400_000,
  };
  assert.equal(isDue(reviewCard, t0, 4), true);

  assert.equal(formatIntervalMs(30_000), "30s");
  assert.equal(formatIntervalMs(10 * 60_000), "10m");
  assert.equal(formatIntervalMs(3 * 3_600_000), "3h");
  assert.equal(formatIntervalMs(5 * 86_400_000), "5d");

  const cues = [
    { id: "a", latestRating: 1 as ReviewRating },
    { id: "b", latestRating: 4 as ReviewRating },
  ];
  assert.equal(chooseCue(cues, () => 0.1)?.id, "a");
  assert.equal(chooseCue(cues, () => 0.99)?.id, "b");
  assert.equal(chooseCue([]), null);
});

test("computeDeckStats computes state counts, 9 due buckets, 14-day activity, and retention rate", () => {
  const now = new Date(2026, 9, 10, 12, 0, 0).getTime();
  const newCard: Flashcard = {
    id: "c1",
    deckId: "d1",
    front: "Q1",
    back: "A1",
    tags: [],
    schedule: createSchedule(now),
    createdAt: now,
    updatedAt: now,
  };
  const overdueSchedule = rate(createSchedule(now - 10 * 86_400_000), 4, now - 10 * 86_400_000);
  const overdueCard: Flashcard = {
    id: "c2",
    deckId: "d1",
    front: "Q2",
    back: "A2",
    tags: [],
    schedule: { ...overdueSchedule, dueDay: "2026-10-01", due: now - 9 * 86_400_000 },
    createdAt: now - 10 * 86_400_000,
    updatedAt: now - 10 * 86_400_000,
  };
  const futureSchedule = rate(createSchedule(now), 4, now);
  const futureCard: Flashcard = {
    id: "c3",
    deckId: "d1",
    front: "Q3",
    back: "A3",
    tags: [],
    schedule: futureSchedule,
    createdAt: now,
    updatedAt: now,
  };

  const reviews: FlashcardReviewLog[] = [
    {
      id: "r1",
      cardId: "c2",
      deckId: "d1",
      rating: 3,
      at: now,
      previousState: createSchedule(now),
      nextState: overdueSchedule,
    },
    {
      id: "r2",
      cardId: "c2",
      deckId: "d1",
      rating: 1,
      at: now,
      previousState: overdueSchedule,
      nextState: rate(overdueSchedule, 1, now),
    },
  ];

  const stats = computeDeckStats([newCard, overdueCard, futureCard], reviews, now);
  assert.equal(stats.totalCards, 3);
  assert.equal(stats.states.new, 1);
  assert.equal(stats.states.review, 2);
  assert.equal(stats.dueNow, 2); // newCard + overdueCard
  assert.equal(stats.due.length, 9);
  assert.equal(stats.due[0]?.day, null);
  assert.equal(stats.due[0]?.count, 1); // overdueCard
  assert.equal(stats.activity.length, 14);
  assert.equal(stats.activity[13]?.count, 2); // today
  assert.equal(stats.totalReviews, 2);
  assert.equal(stats.retentionRate, 0.5);
});
