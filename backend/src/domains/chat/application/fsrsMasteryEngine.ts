/**
 * FSRS-6 mastery read-outs for the flashcard mastery panel only.
 *
 * Layers retrievability, per-deck concept mastery, exam-date readiness forecasting and
 * load-balanced interval picking on top of Sara's FSRS schedule state. It must not drive
 * roadmap node status, colours or badges: the roadmaps × FSRS audit rejected mastery scores and
 * decay styling on the map (specs/roadmaps-fsrs-sync, I8, F10, F12).
 *
 * Decay comes from the pinned scheduler model, never a local literal, so the two cannot drift.
 */

import type { Flashcard, FsrsState } from "@charan-interiors/contracts";
import { FSRS_MODEL, studyDay } from "./flashcardsScheduler.js";

const DAY_MS = 86_400_000;
const FSRS_DECAY = FSRS_MODEL.decay;
const FSRS_FACTOR = Math.exp((1 / FSRS_DECAY) * Math.log(0.9)) - 1;

export type MasteryBand = "unseen" | "fragile" | "developing" | "proficient" | "mastered";

export interface ConceptMasterySummary {
  conceptKey: string;
  cardCount: number;
  reviewedCount: number;
  dueCount: number;
  averageRetrievability: number;
  averageStabilityDays: number;
  averageDifficulty: number;
  totalLapses: number;
  masteryScore: number; // 0–100
  band: MasteryBand;
  nextDueAt: number | null;
}

export interface ExamReadinessCardForecast {
  cardId: string;
  deckId: string;
  tags: string[];
  currentRetrievability: number;
  examDayRetrievability: number;
  atRisk: boolean;
  stabilityDays: number;
  difficulty: number;
}

export interface ExamReadinessPlan {
  examDateIso: string;
  daysUntilExam: number;
  targetRetention: number;
  totalActiveCards: number;
  projectedExamRetention: number;
  atRiskCardCount: number;
  recommendedDailyReviews: number;
  priorityQueue: ExamReadinessCardForecast[];
}

export interface RetentionForecastPoint {
  day: string;
  offsetDays: number;
  averageRetrievability: number;
  dueCount: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

function round4(v: number): number {
  return Math.round(v * 10_000) / 10_000;
}

/**
 * Computes real-time FSRS power-law retrievability R(t, S) in [0, 1].
 * Returns 0 for unseen (`new`) cards with no stability/review history.
 */
export function computeRetrievability(schedule: FsrsState, atMs = Date.now()): number {
  if (schedule.state === "new" || schedule.stability <= 0 || schedule.last_review == null) {
    return 0;
  }
  const elapsedDays = Math.max(0, (atMs - schedule.last_review) / DAY_MS);
  const r = Math.pow(1 + (FSRS_FACTOR * elapsedDays) / schedule.stability, FSRS_DECAY);
  return round4(clamp(r, 0, 1));
}

/**
 * Classifies a concept's 0–100 mastery score into a learner-facing mastery band.
 */
export function classifyMasteryBand(masteryScore: number, reviewedCount: number): MasteryBand {
  if (reviewedCount === 0) return "unseen";
  if (masteryScore < 40) return "fragile";
  if (masteryScore < 65) return "developing";
  if (masteryScore < 85) return "proficient";
  return "mastered";
}

/**
 * Aggregates flashcard FSRS states into concept/roadmap-node mastery summaries.
 * Cards without tags are grouped under `"general"`.
 */
export function computeConceptMasterySummary(
  cards: readonly Flashcard[],
  nowMs = Date.now()
): ConceptMasterySummary[] {
  const buckets = new Map<string, Flashcard[]>();

  for (const card of cards) {
    if (card.archived) continue;
    const keys =
      card.tags && card.tags.length > 0
        ? [...new Set(card.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))]
        : ["general"];
    for (const key of keys) {
      const list = buckets.get(key) ?? [];
      list.push(card);
      buckets.set(key, list);
    }
  }

  const summaries: ConceptMasterySummary[] = [];
  for (const [conceptKey, group] of buckets.entries()) {
    let reviewedCount = 0;
    let dueCount = 0;
    let sumR = 0;
    let sumS = 0;
    let sumD = 0;
    let totalLapses = 0;
    let nextDueAt: number | null = null;

    for (const card of group) {
      const s = card.schedule;
      const r = computeRetrievability(s, nowMs);
      sumR += r;
      if (s.state !== "new" && s.reps > 0) {
        reviewedCount += 1;
        sumS += s.stability;
        sumD += s.difficulty;
      }
      if (s.due <= nowMs) {
        dueCount += 1;
      }
      totalLapses += s.lapses;
      if (nextDueAt === null || s.due < nextDueAt) {
        nextDueAt = s.due;
      }
    }

    const cardCount = group.length;
    const avgR = cardCount > 0 ? sumR / cardCount : 0;
    const avgS = reviewedCount > 0 ? sumS / reviewedCount : 0;
    const avgD = reviewedCount > 0 ? sumD / reviewedCount : 0;

    // Stability factor saturates smoothly around 30 days of memory stability
    const stabilityFactor = clamp(Math.log1p(avgS) / Math.log1p(30), 0, 1);
    const coverageFactor = cardCount > 0 ? reviewedCount / cardCount : 0;
    const lapsePenalty = clamp(totalLapses * 0.02, 0, 0.2);

    const rawMastery =
      reviewedCount === 0
        ? 0
        : (0.55 * avgR + 0.3 * stabilityFactor + 0.15 * coverageFactor - lapsePenalty) * 100;
    const masteryScore = Math.round(clamp(rawMastery, 0, 100));

    summaries.push({
      conceptKey,
      cardCount,
      reviewedCount,
      dueCount,
      averageRetrievability: round4(avgR),
      averageStabilityDays: round4(avgS),
      averageDifficulty: round4(avgD),
      totalLapses,
      masteryScore,
      band: classifyMasteryBand(masteryScore, reviewedCount),
      nextDueAt,
    });
  }

  // Weakest / most urgent concepts first so learners prioritize high-leverage review
  summaries.sort(
    (a, b) =>
      a.masteryScore - b.masteryScore ||
      b.dueCount - a.dueCount ||
      a.conceptKey.localeCompare(b.conceptKey)
  );
  return summaries;
}

/**
 * Forecasts learner exam-day retention across all active cards and builds a
 * prioritized review queue for cards predicted to fall below `targetRetention`.
 */
export function planExamReadiness(params: {
  cards: readonly Flashcard[];
  examDateMs: number;
  nowMs?: number;
  targetRetention?: number;
  maxPriorityItems?: number;
}): ExamReadinessPlan {
  const nowMs = params.nowMs ?? Date.now();
  const targetRetention = clamp(params.targetRetention ?? 0.9, 0.5, 0.99);
  const maxPriorityItems = Math.max(1, Math.min(200, Math.floor(params.maxPriorityItems ?? 25)));
  const daysUntilExam = Math.max(1, Math.ceil((params.examDateMs - nowMs) / DAY_MS));

  const activeCards = params.cards.filter((c) => !c.archived);
  if (activeCards.length === 0) {
    return {
      examDateIso: new Date(params.examDateMs).toISOString(),
      daysUntilExam,
      targetRetention,
      totalActiveCards: 0,
      projectedExamRetention: 1,
      atRiskCardCount: 0,
      recommendedDailyReviews: 0,
      priorityQueue: [],
    };
  }

  const forecasts: ExamReadinessCardForecast[] = activeCards.map((card) => {
    const currentR = computeRetrievability(card.schedule, nowMs);
    const examR = computeRetrievability(card.schedule, params.examDateMs);
    return {
      cardId: card.id,
      deckId: card.deckId,
      tags: [...card.tags],
      currentRetrievability: currentR,
      examDayRetrievability: examR,
      atRisk: examR < targetRetention,
      stabilityDays: round4(card.schedule.stability),
      difficulty: round4(card.schedule.difficulty),
    };
  });

  const sumExamR = forecasts.reduce((sum, f) => sum + f.examDayRetrievability, 0);
  const atRiskCards = forecasts.filter((f) => f.atRisk);

  // Sort by lowest exam-day retrievability first, then highest difficulty
  atRiskCards.sort(
    (a, b) =>
      a.examDayRetrievability - b.examDayRetrievability ||
      b.difficulty - a.difficulty ||
      a.cardId.localeCompare(b.cardId)
  );

  // Estimate daily review load to lift at-risk cards before exam day (~2.2 touchpoints per at-risk card)
  const recommendedDailyReviews =
    atRiskCards.length === 0
      ? 0
      : Math.max(1, Math.ceil((atRiskCards.length * 2.2) / daysUntilExam));

  return {
    examDateIso: new Date(params.examDateMs).toISOString(),
    daysUntilExam,
    targetRetention,
    totalActiveCards: activeCards.length,
    projectedExamRetention: round4(sumExamR / activeCards.length),
    atRiskCardCount: atRiskCards.length,
    recommendedDailyReviews,
    priorityQueue: atRiskCards.slice(0, maxPriorityItems),
  };
}

/**
 * Load-balanced FSRS fuzzing: for mature cards (`scheduledDays >= 7`), picks the
 * least-loaded study day within `+-5%` (up to `+-4` days) of the optimal interval
 * to prevent review-day avalanches.
 */
export function selectLoadBalancedIntervalDays(params: {
  optimalDays: number;
  nowMs?: number;
  existingDueCountsByStudyDay: ReadonlyMap<string, number>;
  dayStartHour?: number;
}): { adjustedDays: number; targetStudyDay: string; fuzzDelta: number } {
  const nowMs = params.nowMs ?? Date.now();
  const dayStart = params.dayStartHour ?? 4;
  const optimal = Math.max(1, Math.round(params.optimalDays));

  if (optimal < 7) {
    const targetMs = nowMs + optimal * DAY_MS;
    return {
      adjustedDays: optimal,
      targetStudyDay: studyDay(targetMs, dayStart),
      fuzzDelta: 0,
    };
  }

  const maxFuzz = Math.min(4, Math.max(1, Math.round(optimal * 0.05)));
  let bestDays = optimal;
  let bestLoad = Number.POSITIVE_INFINITY;
  let bestStudyDay = studyDay(nowMs + optimal * DAY_MS, dayStart);

  for (let delta = -maxFuzz; delta <= maxFuzz; delta += 1) {
    const candidateDays = Math.max(1, optimal + delta);
    const dayKey = studyDay(nowMs + candidateDays * DAY_MS, dayStart);
    const load = params.existingDueCountsByStudyDay.get(dayKey) ?? 0;

    if (load < bestLoad || (load === bestLoad && Math.abs(delta) < Math.abs(bestDays - optimal))) {
      bestLoad = load;
      bestDays = candidateDays;
      bestStudyDay = dayKey;
    }
  }

  return {
    adjustedDays: bestDays,
    targetStudyDay: bestStudyDay,
    fuzzDelta: bestDays - optimal,
  };
}

/**
 * Generates a multi-day forgetting-curve & due-count forecast series for charts.
 */
export function forecastRetentionCurve(
  cards: readonly Flashcard[],
  options?: { nowMs?: number; horizonDays?: number; dayStartHour?: number }
): RetentionForecastPoint[] {
  const nowMs = options?.nowMs ?? Date.now();
  const horizonDays = Math.max(1, Math.min(60, Math.floor(options?.horizonDays ?? 14)));
  const dayStart = options?.dayStartHour ?? 4;
  const activeCards = cards.filter((c) => !c.archived);

  const points: RetentionForecastPoint[] = [];
  for (let offset = 0; offset < horizonDays; offset += 1) {
    const sampleMs = nowMs + offset * DAY_MS;
    const dayKey = studyDay(sampleMs, dayStart);

    if (activeCards.length === 0) {
      points.push({ day: dayKey, offsetDays: offset, averageRetrievability: 1, dueCount: 0 });
      continue;
    }

    let sumR = 0;
    let dueCount = 0;
    for (const card of activeCards) {
      sumR += computeRetrievability(card.schedule, sampleMs);
      if (card.schedule.due <= sampleMs) dueCount += 1;
    }

    points.push({
      day: dayKey,
      offsetDays: offset,
      averageRetrievability: round4(sumR / activeCards.length),
      dueCount,
    });
  }
  return points;
}
