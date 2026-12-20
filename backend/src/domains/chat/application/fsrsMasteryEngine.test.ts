import test from "node:test";
import assert from "node:assert/strict";
import type { Flashcard } from "@charan-interiors/contracts";
import { createSchedule, rate, studyDay } from "./flashcardsScheduler.js";
import {
  computeConceptMasterySummary,
  computeRetrievability,
  forecastRetentionCurve,
  planExamReadiness,
  selectLoadBalancedIntervalDays,
} from "./fsrsMasteryEngine.js";

const DAY_MS = 86_400_000;

function makeCard(
  id: string,
  tags: string[],
  schedule: Flashcard["schedule"],
  nowMs: number
): Flashcard {
  return {
    id,
    deckId: "deck_gate_cs",
    front: `Question ${id}`,
    back: `Answer ${id}`,
    tags,
    schedule,
    createdAt: nowMs - 30 * DAY_MS,
    updatedAt: nowMs,
  };
}

test("computeRetrievability follows FSRS power-law decay (~0.9 at t=stability) and returns 0 for unseen cards", () => {
  const t0 = Date.UTC(2026, 11, 1, 10, 0, 0);
  const unseen = createSchedule(t0);
  assert.equal(computeRetrievability(unseen, t0), 0);

  const reviewed = {
    ...rate(unseen, 4, t0),
    stability: 10,
    last_review: t0,
  };

  assert.equal(computeRetrievability(reviewed, t0), 1);
  const atStability = computeRetrievability(reviewed, t0 + 10 * DAY_MS);
  assert.ok(Math.abs(atStability - 0.9) < 0.005, `Expected ~0.9 at t=S, got ${atStability}`);

  const at30Days = computeRetrievability(reviewed, t0 + 30 * DAY_MS);
  assert.ok(at30Days < atStability && at30Days > 0.5);
});

test("computeConceptMasterySummary aggregates roadmap tags and sorts weakest concepts first", () => {
  const now = Date.UTC(2026, 11, 20, 10, 0, 0);

  // Strong concept: recently reviewed with high stability
  const strongSchedule = {
    ...rate(createSchedule(now - 2 * DAY_MS), 4, now - 2 * DAY_MS),
    stability: 28,
    difficulty: 3.2,
    reps: 5,
    lapses: 0,
    due: now + 26 * DAY_MS,
    last_review: now - 2 * DAY_MS,
  };

  // Weak concept: heavily overdue with repeated lapses
  const weakSchedule = {
    ...rate(createSchedule(now - 45 * DAY_MS), 1, now - 45 * DAY_MS),
    stability: 0.4,
    difficulty: 8.8,
    reps: 4,
    lapses: 4,
    due: now - 40 * DAY_MS,
    last_review: now - 45 * DAY_MS,
  };

  const cards = [
    makeCard("c_strong", ["raft-consensus"], strongSchedule, now),
    makeCard("c_weak", ["dpdp-section-9"], weakSchedule, now),
    makeCard("c_unseen", ["kv-cache"], createSchedule(now), now),
  ];

  const summaries = computeConceptMasterySummary(cards, now);
  assert.equal(summaries.length, 3);
  assert.equal(summaries[0]?.conceptKey, "kv-cache");
  assert.equal(summaries[0]?.band, "unseen");
  assert.equal(summaries[1]?.conceptKey, "dpdp-section-9");
  assert.equal(summaries[1]?.band, "fragile");
  assert.equal(summaries[2]?.conceptKey, "raft-consensus");
  assert.equal(summaries[2]?.band, "mastered");
  assert.ok(summaries[2]!.masteryScore >= 85);
});

test("planExamReadiness identifies at-risk cards before exam day and computes daily review load", () => {
  const now = Date.UTC(2026, 11, 1, 10, 0, 0);
  const examDateMs = now + 15 * DAY_MS;

  const cards = [
    makeCard(
      "c_safe",
      ["os"],
      {
        ...rate(createSchedule(now), 4, now),
        stability: 60,
        last_review: now,
        due: now + 60 * DAY_MS,
      },
      now
    ),
    makeCard(
      "c_risk",
      ["dbms"],
      {
        ...rate(createSchedule(now - 5 * DAY_MS), 2, now - 5 * DAY_MS),
        stability: 3,
        difficulty: 7.5,
        last_review: now - 5 * DAY_MS,
        due: now - 2 * DAY_MS,
      },
      now
    ),
  ];

  const plan = planExamReadiness({
    cards,
    examDateMs,
    nowMs: now,
    targetRetention: 0.9,
  });

  assert.equal(plan.daysUntilExam, 15);
  assert.equal(plan.totalActiveCards, 2);
  assert.equal(plan.atRiskCardCount, 1);
  assert.equal(plan.priorityQueue[0]?.cardId, "c_risk");
  assert.ok(plan.recommendedDailyReviews >= 1);
});

test("selectLoadBalancedIntervalDays avoids overloaded review days within +-5% fuzz window", () => {
  const now = Date.UTC(2026, 11, 1, 10, 0, 0);
  const day20 = studyDay(now + 20 * DAY_MS, 4);
  const day19 = studyDay(now + 19 * DAY_MS, 4);
  const day21 = studyDay(now + 21 * DAY_MS, 4);

  const loads = new Map<string, number>([
    [day20, 45],
    [day19, 30],
    [day21, 4],
  ]);

  const balanced = selectLoadBalancedIntervalDays({
    optimalDays: 20,
    nowMs: now,
    existingDueCountsByStudyDay: loads,
    dayStartHour: 4,
  });

  assert.equal(balanced.adjustedDays, 21);
  assert.equal(balanced.fuzzDelta, 1);
  assert.equal(balanced.targetStudyDay, day21);

  // Short intervals (<7 days) are never fuzzed
  const shortRes = selectLoadBalancedIntervalDays({
    optimalDays: 3,
    nowMs: now,
    existingDueCountsByStudyDay: loads,
  });
  assert.equal(shortRes.adjustedDays, 3);
  assert.equal(shortRes.fuzzDelta, 0);
});

test("forecastRetentionCurve produces monotonically non-increasing retention over horizon", () => {
  const now = Date.UTC(2026, 11, 1, 10, 0, 0);
  const card = makeCard(
    "c1",
    ["algorithms"],
    {
      ...rate(createSchedule(now), 4, now),
      stability: 8,
      last_review: now,
      due: now + 8 * DAY_MS,
    },
    now
  );

  const curve = forecastRetentionCurve([card], { nowMs: now, horizonDays: 10 });
  assert.equal(curve.length, 10);
  assert.equal(curve[0]?.averageRetrievability, 1);
  assert.ok(curve[9]!.averageRetrievability < curve[0]!.averageRetrievability);
  assert.equal(curve[9]?.dueCount, 1);
});
