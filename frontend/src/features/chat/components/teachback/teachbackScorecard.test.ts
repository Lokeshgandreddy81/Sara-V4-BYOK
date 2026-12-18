import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LearnerTeachbackState, TeachbackVerdict } from "@charan-interiors/contracts";
import { buildTeachbackScorecardViewModel } from "./TeachbackScorecard";

describe("TeachbackScorecard view model & rubric isolation", () => {
  it("builds an active session view model with turn counter and invariant count only", () => {
    const session: LearnerTeachbackState = {
      sessionId: "tb-1",
      topic: "Event Loop",
      turnCount: 1,
      maxTurns: 3,
      invariantCount: 4,
      concluded: false,
    };
    const vm = buildTeachbackScorecardViewModel({ session });
    assert.ok(vm);
    assert.equal(vm.kind, "active");
    assert.equal(vm.turnLabel, "Turn 1/3");
    assert.equal(vm.invariantCount, 4);
    assert.equal(vm.levelLabel, undefined);
  });

  it("builds a mastery verdict view model with level, score, misconception status, and covered count", () => {
    const verdict: TeachbackVerdict = {
      sessionId: "tb-1",
      topic: "Event Loop",
      level: "mastered",
      score: 95,
      misconceptionCaught: true,
      misconceptionSummary: "Clarified microtask queue priority over macrotasks.",
      invariants: [
        { id: "i1", statement: "Call stack", status: "covered", evidence: "Clear." },
        { id: "i2", statement: "Microtasks", status: "covered", evidence: "Clear." },
        { id: "i3", statement: "Macrotasks", status: "partial", evidence: "Brief." },
      ],
      strengths: ["Strong microtask explanation"],
      gaps: ["Mention requestAnimationFrame timing"],
      nextStep: "Trace Promise.then vs setTimeout(0) ordering.",
      turnsUsed: 2,
      concludedAt: 1_700_000_000_000,
    };
    const vm = buildTeachbackScorecardViewModel({ verdict });
    assert.ok(vm);
    assert.equal(vm.kind, "verdict");
    assert.equal(vm.levelLabel, "Mastered");
    assert.equal(vm.scoreLabel, "95/100");
    assert.equal(vm.misconceptionLabel, "Misconception caught");
    assert.equal(vm.coveredCount, 2);
    assert.equal(vm.invariantCount, 3);
  });

  it("returns null when neither session nor verdict is provided", () => {
    assert.equal(buildTeachbackScorecardViewModel({}), null);
  });
});
