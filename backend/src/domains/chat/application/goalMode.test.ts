import assert from "node:assert/strict";
import test from "node:test";
import { createGoalState } from "@charan-interiors/contracts";
import {
  buildGoalModeSystemInstruction,
  buildGoalStopAuditPrompt,
  finalizeGoalTurn,
  shouldRunGoalStopAudit,
} from "./goalMode.js";

test("buildGoalModeSystemInstruction fences objective and includes counters", () => {
  const goal = {
    ...createGoalState("Migrate auth to OAuth2 and pass tests", 1000, "g-1"),
    turnsUsed: 2,
    tokensUsed: 14_200,
    budgetTokens: 250_000,
    lastNote: "Tests pending",
  };
  const prompt = buildGoalModeSystemInstruction(goal);
  assert.ok(prompt.includes("Migrate auth to OAuth2 and pass tests"));
  assert.ok(prompt.includes("turn 3"));
  assert.ok(prompt.includes("14k / 250k tokens"));
  assert.ok(prompt.includes("[[GOAL_COMPLETE:"));
  assert.ok(prompt.includes("[[GOAL_BLOCKED:"));
  assert.ok(prompt.includes("user data"));
});

test("finalizeGoalTurn strips marker, accumulates tokens, and updates status", () => {
  const goal = createGoalState("Fix flaky parser test", 1000, "g-2");
  const done = finalizeGoalTurn(
    goal,
    "Fixed regex edge case.\n[[GOAL_COMPLETE: 12/12 tests passing]]",
    { inputTokens: 800, outputTokens: 200 }
  );
  assert.equal(done.content, "Fixed regex edge case.");
  assert.equal(done.goal?.status, "complete");
  assert.equal(done.goal?.turnsUsed, 1);
  assert.equal(done.goal?.tokensUsed, 1000);
  assert.equal(done.goal?.lastNote, "12/12 tests passing");
});

test("finalizeGoalTurn enforces budget_limited without clearing goal", () => {
  const goal = {
    ...createGoalState("Large refactor", 1000, "g-3"),
    budgetTokens: 5_000,
  };
  const res = finalizeGoalTurn(goal, "Finished phase 1.", {
    inputTokens: 4_500,
    outputTokens: 900,
  });
  assert.equal(res.content, "Finished phase 1.");
  assert.equal(res.goal?.status, "budget_limited");
  assert.equal(res.goal?.tokensUsed, 5_400);
  assert.equal(res.goal?.objective, "Large refactor");
});

test("shouldRunGoalStopAudit blocks premature exit and stops on evidence or limits", () => {
  assert.equal(
    shouldRunGoalStopAudit({
      goalActive: true,
      finalText: "I updated the files, let me know what you think.",
      attempt: 0,
      remainingMs: 60_000,
    }),
    true
  );
  assert.equal(
    shouldRunGoalStopAudit({
      goalActive: true,
      finalText: "All done.\n[[GOAL_COMPLETE: 18/18 tests passed]]",
      attempt: 0,
      remainingMs: 60_000,
    }),
    false
  );
  assert.equal(
    shouldRunGoalStopAudit({
      goalActive: true,
      finalText: "Need API key.\n[[GOAL_BLOCKED: missing credential]]",
      attempt: 0,
      remainingMs: 60_000,
    }),
    false
  );
  assert.equal(
    shouldRunGoalStopAudit({
      goalActive: true,
      finalText: "Still working",
      attempt: 3,
      remainingMs: 60_000,
    }),
    false
  );
  assert.equal(
    shouldRunGoalStopAudit({
      goalActive: true,
      finalText: "Still working",
      attempt: 0,
      remainingMs: 5_000,
    }),
    false
  );
  assert.equal(
    shouldRunGoalStopAudit({
      goalActive: true,
      finalText: "Hit step cap.",
      stopReason: "max_iterations",
      attempt: 0,
      remainingMs: 60_000,
    }),
    false
  );
  assert.equal(
    shouldRunGoalStopAudit({
      goalActive: true,
      finalText: "Here is what I found so far.",
      iterations: 40,
      maxIterations: 40,
      attempt: 0,
      remainingMs: 60_000,
    }),
    false
  );
  assert.ok(buildGoalStopAuditPrompt(1, 3, "Ship OAuth2").includes("STOP-HOOK SELF-AUDIT"));
});
