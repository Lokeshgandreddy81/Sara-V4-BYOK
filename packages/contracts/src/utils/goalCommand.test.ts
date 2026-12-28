import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  advanceGoalAfterTurn,
  createGoalState,
  extractGoalStatusMarker,
  formatGoalTokens,
  parseGoalCommand,
  stripLegacyGoalPrefix,
} from "./goalCommand.js";
import { GoalStateSchema } from "../schemas/goalMode.js";

describe("goalCommand", () => {
  it("parses Codex-style /goal subcommands accurately", () => {
    assert.deepEqual(parseGoalCommand("/goal"), { kind: "status" });
    assert.deepEqual(parseGoalCommand("/goal status"), { kind: "status" });
    assert.deepEqual(parseGoalCommand("/goal pause"), { kind: "pause" });
    assert.deepEqual(parseGoalCommand("/goal resume"), { kind: "resume" });
    assert.deepEqual(parseGoalCommand("/goal clear"), { kind: "clear" });
    assert.deepEqual(parseGoalCommand("/goal edit Ship auth tests"), {
      kind: "edit",
      objective: "Ship auth tests",
    });
    assert.deepEqual(parseGoalCommand("/goal edit"), { kind: "open_composer" });
    assert.deepEqual(parseGoalCommand("/goal Refactor cache layer and verify p95 < 100ms"), {
      kind: "set",
      objective: "Refactor cache layer and verify p95 < 100ms",
    });
    assert.equal(parseGoalCommand("/goals for Q3"), null);
    assert.equal(parseGoalCommand("regular prompt"), null);
  });

  it("strips legacy boilerplate prefix", () => {
    assert.equal(
      stripLegacyGoalPrefix(
        "Run autonomously and verify each step until this goal is completely finished:\nShip tests"
      ),
      "Ship tests"
    );
  });

  it("creates and advances goal state across turns and enforces budget limit", () => {
    const goal = createGoalState("Build OAuth2 flow", 1000, "g-1");
    assert.equal(GoalStateSchema.parse(goal).status, "active");

    const turn1 = advanceGoalAfterTurn(goal, 12_400, { now: 2000 });
    assert.equal(turn1.turnsUsed, 1);
    assert.equal(turn1.tokensUsed, 12_400);
    assert.equal(turn1.status, "active");

    const overBudget = advanceGoalAfterTurn({ ...turn1, budgetTokens: 20_000 }, 10_000, {
      now: 3000,
    });
    assert.equal(overBudget.status, "budget_limited");

    const completed = advanceGoalAfterTurn(turn1, 500, {
      reportedStatus: "complete",
      note: "All 42 tests passed.",
      now: 4000,
    });
    assert.equal(completed.status, "complete");
    assert.equal(completed.lastNote, "All 42 tests passed.");
  });

  it("extracts trailing structured goal status markers without altering prose", () => {
    const res = extractGoalStatusMarker(
      "Verified all tests pass.\n[[GOAL_COMPLETE: 18/18 unit tests green]]"
    );
    assert.equal(res.cleanText, "Verified all tests pass.");
    assert.equal(res.reportedStatus, "complete");
    assert.equal(res.note, "18/18 unit tests green");

    const blocked = extractGoalStatusMarker(
      "Missing API key.\n[[GOAL_BLOCKED: Need OAuth secret]]"
    );
    assert.equal(blocked.cleanText, "Missing API key.");
    assert.equal(blocked.reportedStatus, "blocked");
    assert.equal(blocked.note, "Need OAuth secret");

    const none = extractGoalStatusMarker("Working on step 2.");
    assert.equal(none.cleanText, "Working on step 2.");
    assert.equal(none.reportedStatus, undefined);
  });

  it("formats compact token counts", () => {
    assert.equal(formatGoalTokens(0), "0");
    assert.equal(formatGoalTokens(840), "840");
    assert.equal(formatGoalTokens(4_250), "4.3k");
    assert.equal(formatGoalTokens(42_500), "43k");
    assert.equal(formatGoalTokens(1_250_000), "1.3M");
  });
});
