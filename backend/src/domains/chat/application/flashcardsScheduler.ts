import type {
  DeckDayCount,
  DeckStats,
  Flashcard,
  FlashcardReviewLog,
  FsrsIntervalPreviewMap,
  FsrsPreviewMap,
  FsrsSettings,
  FsrsState,
  FsrsStateName,
  ReviewRating,
} from "@charan-interiors/contracts";
import { REVIEW_RATING_LABELS, REVIEW_RATINGS } from "@charan-interiors/contracts";

/**
 * Selectively adapted from ts-fsrs 5.2.3 (FSRS-6) with the 5.3.1 (PR #315)
 * learning-step fix, ported verbatim from learnharness/plugins/flashcards/src/scheduler.cjs.
 *
 * The model is pinned: newer ts-fsrs releases default to FSRS-7, so never bump these weights
 * by upgrading a dependency. Any change must update FSRS_MODEL.version and regenerate
 * flashcardsScheduler.golden.json (see flashcardsScheduler.golden.test.ts).
 */
const W = Object.freeze([
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835,
  0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
] as const);

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

const clamp = (v: number, min: number, max: number): number => Math.min(Math.max(v, min), max);
const round8 = (v: number): number => +v.toFixed(8);

const DECAY = -W[20];
const FACTOR = round8(Math.exp(Math.pow(DECAY, -1) * Math.log(0.9)) - 1);

/** The one pinned FSRS model every scheduler and retrievability reader in Sara uses. */
export const FSRS_MODEL = Object.freeze({
  version: "FSRS-6 (ts-fsrs 5.2.3 + 5.3.1 learning-step fix)",
  weights: W,
  decay: DECAY,
  factor: FACTOR,
});

const STATE_NAME_TO_CODE: Readonly<Record<FsrsStateName, 0 | 1 | 2 | 3>> = {
  new: 0,
  learning: 1,
  review: 2,
  relearning: 3,
};

const STATE_CODE_TO_NAME: readonly FsrsStateName[] = ["new", "learning", "review", "relearning"];

interface ResolvedSettings {
  learningSteps: number[];
  relearningSteps: number[];
  dayStart: number;
  modifier: number;
}

function assertTimestamp(now: number): number {
  if (!Number.isFinite(now) || !Number.isFinite(new Date(now).getTime())) {
    throw new RangeError("Expected a finite epoch-millisecond timestamp");
  }
  return now;
}

export function dayBounds(now: number, startHour = 4): { start: number; end: number } {
  assertTimestamp(now);
  if (!Number.isInteger(startHour) || startHour < 0 || startHour > 23) {
    throw new RangeError("dayStart must be an integer from 0 to 23");
  }
  const start = new Date(now);
  start.setHours(startHour, 0, 0, 0);
  if (+start > now) {
    start.setDate(start.getDate() - 1);
    start.setHours(startHour, 0, 0, 0);
  }
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  end.setHours(startHour, 0, 0, 0);
  return { start: +start, end: +end };
}

export function studyDay(now: number, startHour = 4): string {
  const date = new Date(dayBounds(now, startHour).start);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
}

function ordinal(now: number, startHour: number): number {
  const date = new Date(dayBounds(now, startHour).start);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY;
}

function reviewDue(now: number, days: number, dayStart: number): number {
  const date = new Date(dayBounds(now, dayStart).start);
  date.setDate(date.getDate() + days);
  // Restore the requested rollover even if the starting date crossed a DST gap.
  date.setHours(dayStart, 0, 0, 0);
  return +date;
}

function resolveSettings(settings: FsrsSettings = {}): ResolvedSettings {
  const retention = settings.retention ?? 0.9;
  if (!Number.isFinite(retention) || retention <= 0 || retention > 1) {
    throw new RangeError("retention must be in (0, 1]");
  }
  const learningSteps = settings.learningSteps ?? [1, 10];
  const relearningSteps = settings.relearningSteps ?? [10];
  for (const steps of [learningSteps, relearningSteps]) {
    if (!Array.isArray(steps) || steps.some((step) => !Number.isFinite(step) || step <= 0)) {
      throw new RangeError("Learning steps must be arrays of positive minutes");
    }
  }
  const dayStart = settings.dayStart ?? 4;
  dayBounds(0, dayStart);
  return {
    learningSteps,
    relearningSteps,
    dayStart,
    modifier: round8((Math.pow(retention, 1 / DECAY) - 1) / FACTOR),
  };
}

export function createSchedule(now = Date.now()): FsrsState {
  return {
    due: assertTimestamp(now),
    stability: 0,
    difficulty: 0,
    elapsed_days: 0,
    scheduled_days: 0,
    reps: 0,
    lapses: 0,
    learning_steps: 0,
    state: "new",
    last_review: null,
  };
}

function initDifficulty(rating: ReviewRating): number {
  return round8(W[4] - Math.exp((rating - 1) * W[5]) + 1);
}

function nextDifficulty(difficulty: number, rating: ReviewRating): number {
  const delta = round8((-W[6] * (rating - 3) * (10 - difficulty)) / 9);
  return clamp(round8(W[7] * initDifficulty(4) + (1 - W[7]) * (difficulty + delta)), 1, 10);
}

function shortStability(stability: number, rating: ReviewRating): number {
  const increase = Math.pow(stability, -W[19]) * Math.exp(W[17] * (rating - 3 + W[18]));
  return round8(clamp(stability * (rating >= 3 ? Math.max(increase, 1) : increase), 0.001, 36500));
}

function reviewStability(schedule: FsrsState, rating: ReviewRating, elapsed: number): number {
  const { difficulty: d, stability: s } = schedule;
  const r = round8(Math.pow(1 + (FACTOR * elapsed) / s, DECAY));
  if (rating === 1) {
    const forgotten = round8(
      clamp(
        W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - r) * W[14]),
        0.001,
        36500
      )
    );
    return clamp(round8(s / Math.exp(W[17] * W[18])), 0.001, forgotten);
  }
  const hard = rating === 2 ? W[15] : 1;
  const easy = rating === 4 ? W[16] : 1;
  return round8(
    clamp(
      s *
        (1 +
          Math.exp(W[8]) *
            (11 - d) *
            Math.pow(s, -W[9]) *
            (Math.exp((1 - r) * W[10]) - 1) *
            hard *
            easy),
      0.001,
      36500
    )
  );
}

function computeInterval(stability: number, settings: ResolvedSettings): number {
  return clamp(Math.round(stability * settings.modifier), 1, 36500);
}

function learningInfo(
  previousStateCode: 0 | 1 | 2 | 3,
  learningStepsIndex: number,
  rating: ReviewRating,
  settings: ResolvedSettings
): { minutes: number; step: number } {
  const steps =
    previousStateCode === 2 || previousStateCode === 3
      ? settings.relearningSteps
      : settings.learningSteps;
  const step = learningStepsIndex || 0;
  if (steps.length === 0 || step >= steps.length) return { minutes: 0, step: 0 };
  if (previousStateCode === 2) return { minutes: steps[step] ?? 0, step: 0 };
  if (rating === 1) return { minutes: steps[0] ?? 0, step: 0 };
  if (rating === 2) {
    const first = steps[0] ?? 0;
    const second = steps[1] ?? first;
    return {
      minutes: Math.round(steps.length === 1 ? first * 1.5 : (first + second) / 2),
      step,
    };
  }
  const nextStepMinutes = steps[step + 1];
  if (rating === 3 && nextStepMinutes) {
    return { minutes: Math.round(nextStepMinutes), step: step + 1 };
  }
  return { minutes: 0, step: 0 };
}

function applySteps(
  next: FsrsState,
  previousStateCode: 0 | 1 | 2 | 3,
  previousLearningSteps: number,
  rating: ReviewRating,
  now: number,
  settings: ResolvedSettings
): void {
  const { minutes, step } = learningInfo(
    previousStateCode,
    previousLearningSteps,
    rating,
    settings
  );
  if (minutes > 0) {
    next.learning_steps = step;
    next.scheduled_days = Math.floor(minutes / 1440);
    const nextCode: 0 | 1 | 2 | 3 =
      minutes < 1440 ? (previousStateCode === 2 ? 3 : previousStateCode || 1) : 2;
    next.state = STATE_CODE_TO_NAME[nextCode] ?? "learning";
    next.due = now + Math.round(minutes) * MINUTE;
  } else {
    next.learning_steps = 0;
    next.state = "review";
    next.scheduled_days = computeInterval(next.stability, settings);
    next.due = reviewDue(now, next.scheduled_days, settings.dayStart);
  }
}

export function rate(
  schedule: FsrsState,
  rating: ReviewRating,
  now = Date.now(),
  settings: FsrsSettings = {}
): FsrsState {
  assertTimestamp(now);
  if (!Number.isInteger(rating) || rating < 1 || rating > 4) {
    throw new RangeError("rating must be 1–4");
  }
  const stateCode = STATE_NAME_TO_CODE[schedule?.state];
  if (stateCode === undefined) {
    throw new RangeError("Invalid schedule state");
  }

  const options = resolveSettings(settings);
  const steps =
    stateCode === 2 || stateCode === 3 ? options.relearningSteps : options.learningSteps;
  let workingSchedule = schedule;
  if (steps.length && workingSchedule.learning_steps >= steps.length) {
    // Settings edits take effect when graded, never by moving an outstanding due.
    workingSchedule = { ...workingSchedule, learning_steps: steps.length - 1 };
  }

  const elapsed =
    stateCode === 0 || workingSchedule.last_review == null
      ? 0
      : Math.max(
          0,
          ordinal(now, options.dayStart) - ordinal(workingSchedule.last_review, options.dayStart)
        );

  const next: FsrsState = {
    ...workingSchedule,
    elapsed_days: elapsed,
    reps: workingSchedule.reps + 1,
    last_review: now,
  };

  if (stateCode === 0) {
    next.stability = Math.max(W[rating - 1] ?? 0.1, 0.1);
    next.difficulty = clamp(initDifficulty(rating), 1, 10);
  } else {
    next.difficulty = nextDifficulty(workingSchedule.difficulty, rating);
    next.stability =
      stateCode === 2
        ? reviewStability(workingSchedule, rating, elapsed)
        : shortStability(workingSchedule.stability, rating);
  }

  if (stateCode !== 2 || rating === 1) {
    if (stateCode === 2) next.lapses += 1;
    applySteps(next, stateCode, workingSchedule.learning_steps, rating, now, options);
  } else {
    // Compute all passing intervals together to preserve the reference ordering.
    const hard = Math.min(
      computeInterval(reviewStability(workingSchedule, 2, elapsed), options),
      computeInterval(reviewStability(workingSchedule, 3, elapsed), options)
    );
    const good = Math.max(
      computeInterval(reviewStability(workingSchedule, 3, elapsed), options),
      hard + 1
    );
    const easy = Math.max(
      computeInterval(reviewStability(workingSchedule, 4, elapsed), options),
      good + 1
    );
    const daysByRating: Record<2 | 3 | 4, number> = { 2: hard, 3: good, 4: easy };
    next.scheduled_days = daysByRating[rating];
    next.state = "review";
    next.learning_steps = 0;
    next.due = reviewDue(now, next.scheduled_days, options.dayStart);
  }

  if (next.state === "review") {
    next.dueDay = studyDay(next.due, options.dayStart);
  } else {
    delete next.dueDay;
  }

  return next;
}

export function preview(
  schedule: FsrsState,
  now = Date.now(),
  settings: FsrsSettings = {}
): FsrsPreviewMap {
  return {
    1: rate(schedule, 1, now, settings),
    2: rate(schedule, 2, now, settings),
    3: rate(schedule, 3, now, settings),
    4: rate(schedule, 4, now, settings),
  };
}

/**
 * Exact interval formatting from learnharness/plugins/flashcards/src/review.js.
 */
export function formatIntervalMs(ms: number): string {
  if (ms < MINUTE) return `${Math.max(1, Math.round(ms / 1000))}s`;
  if (ms < HOUR) return `${Math.round(ms / MINUTE)}m`;
  if (ms < DAY) return `${Math.round(ms / HOUR)}h`;
  return `${Math.round(ms / DAY)}d`;
}

export function previewIntervals(
  schedule: FsrsState,
  now = Date.now(),
  settings: FsrsSettings = {}
): FsrsIntervalPreviewMap {
  const nextByRating = preview(schedule, now, settings);
  const result = {} as FsrsIntervalPreviewMap;
  for (const rating of REVIEW_RATINGS) {
    const nextState = nextByRating[rating];
    const intervalMs = Math.max(0, nextState.due - now);
    result[rating] = {
      rating,
      label: REVIEW_RATING_LABELS[rating],
      due: nextState.due,
      intervalMs,
      intervalLabel: formatIntervalMs(intervalMs),
      scheduledDays: nextState.scheduled_days,
      state: nextState.state,
      nextState,
    };
  }
  return result;
}

export function chooseCue<T extends { latestRating?: ReviewRating | undefined }>(
  cues: readonly T[],
  random: () => number = Math.random
): T | null {
  if (cues.length === 0) return null;
  const weight = (cue: T): number => {
    if (cue.latestRating === 1) return 4;
    if (cue.latestRating === 2) return 3;
    if (cue.latestRating === 3) return 2;
    if (cue.latestRating === 4) return 1;
    return 3;
  };
  const total = cues.reduce((sum, cue) => sum + weight(cue), 0);
  let target = random() * total;
  for (const cue of cues) {
    target -= weight(cue);
    if (target < 0) return cue;
  }
  return cues[cues.length - 1] ?? null;
}

export function isDue(schedule: FsrsState, now = Date.now(), startHour = 4): boolean {
  const today = studyDay(now, startHour);
  if (schedule.state === "review" && schedule.dueDay) {
    return today >= schedule.dueDay;
  }
  return schedule.due <= now;
}

const LEARN_AHEAD_MS = 20 * 60_000;

/**
 * A card that is still being learned comes back in the same sitting: once nothing else is due,
 * the learner gets it a little early, as in Anki, instead of being told that they are done.
 */
export function isLearnedAhead(schedule: FsrsState, now = Date.now()): boolean {
  const isLearning = schedule.state === "learning" || schedule.state === "relearning";
  return isLearning && schedule.due > now && schedule.due <= now + LEARN_AHEAD_MS;
}

/**
 * Port of learnharness/plugins/flashcards/src/statistics.cjs plus retention and due-now counts.
 */
export function computeDeckStats(
  cards: readonly Flashcard[],
  reviews: readonly FlashcardReviewLog[],
  now = Date.now(),
  settings: FsrsSettings = {}
): DeckStats {
  const dayStart = settings.dayStart ?? 4;
  const today = studyDay(now, dayStart);
  const { start } = dayBounds(now, dayStart);

  const dayAt = (offset: number): string => {
    // Advance civil dates, not fixed 24-hour intervals across DST boundaries.
    const date = new Date(start);
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() + offset);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
      date.getDate()
    ).padStart(2, "0")}`;
  };

  const states: Record<FsrsStateName, number> = {
    new: 0,
    learning: 0,
    review: 0,
    relearning: 0,
  };

  const due: DeckDayCount[] = [
    { day: null, count: 0 },
    ...Array.from({ length: 8 }, (_, i) => ({ day: dayAt(i), count: 0 })),
  ];
  const activity: Array<{ day: string; count: number }> = Array.from({ length: 14 }, (_, i) => ({
    day: dayAt(i - 13),
    count: 0,
  }));

  const dueDays = new Map<string, DeckDayCount>();
  for (const row of due.slice(1)) {
    if (row.day !== null) dueDays.set(row.day, row);
  }
  const activityDays = new Map(activity.map((row) => [row.day, row]));

  let totalCards = 0;
  let dueNow = 0;

  for (const card of cards) {
    if (card.archived) continue;
    totalCards += 1;
    const schedule = card.schedule;
    states[schedule.state] += 1;
    if (isDue(schedule, now, dayStart)) {
      dueNow += 1;
    }
    if (schedule.state === "new") continue;
    const day =
      schedule.state === "review" && schedule.dueDay
        ? schedule.dueDay
        : studyDay(schedule.due, dayStart);
    const bucket = day < today ? due[0] : dueDays.get(day);
    if (bucket) bucket.count += 1;
  }

  let passedReviews = 0;
  for (const review of reviews) {
    if (review.rating >= 2) passedReviews += 1;
    const bucket = activityDays.get(studyDay(review.at, dayStart));
    if (bucket) bucket.count += 1;
  }

  const totalReviews = reviews.length;
  const retentionRate = totalReviews > 0 ? Number((passedReviews / totalReviews).toFixed(4)) : null;

  return {
    states,
    due,
    activity,
    totalCards,
    dueNow,
    totalReviews,
    retentionRate,
  };
}
