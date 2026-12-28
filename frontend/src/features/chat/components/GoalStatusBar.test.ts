import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createGoalState } from "@charan-interiors/contracts";
import { GoalStatusBar } from "./GoalStatusBar";

describe("GoalStatusBar", () => {
  it("renders minimal inline drafting prefix when user selects /goal from slash menu", () => {
    const html = renderToStaticMarkup(
      React.createElement(GoalStatusBar, {
        isDrafting: true,
        onCancelDraft: () => undefined,
      })
    );
    assert.ok(html.includes('data-testid="goal-drafting-pill"'));
    assert.ok(html.includes("goal"));
    assert.ok(!html.includes("/goal pause"));
  });

  it("renders active goal with objective, counters, and pause/edit/clear controls", () => {
    const goal = {
      ...createGoalState("Refactor OAuth2 flow and pass all tests", 1000, "g-1"),
      turnsUsed: 3,
      tokensUsed: 18_400,
    };
    const html = renderToStaticMarkup(
      React.createElement(GoalStatusBar, {
        goal,
        onPause: () => undefined,
        onEdit: () => undefined,
        onClear: () => undefined,
      })
    );
    assert.ok(html.includes('data-goal-status="active"'));
    assert.ok(html.includes("Goal · Active"));
    assert.ok(html.includes("Refactor OAuth2 flow and pass all tests"));
    assert.ok(html.includes("3 turns"));
    assert.ok(html.includes("18k / 250k tok"));
    assert.ok(html.includes('data-testid="goal-pause-button"'));
    assert.ok(html.includes('data-testid="goal-edit-button"'));
    assert.ok(html.includes('data-testid="goal-clear-button"'));
  });

  it("renders paused goal with Resume button and evidence note when complete", () => {
    const paused = {
      ...createGoalState("Optimize SQL query", 1000, "g-2"),
      status: "paused" as const,
    };
    const pausedHtml = renderToStaticMarkup(
      React.createElement(GoalStatusBar, { goal: paused, onResume: () => undefined })
    );
    assert.ok(pausedHtml.includes("Goal · Paused"));
    assert.ok(pausedHtml.includes('data-testid="goal-resume-button"'));

    const complete = {
      ...paused,
      status: "complete" as const,
      lastNote: "p95 reduced from 420ms to 85ms",
    };
    const completeHtml = renderToStaticMarkup(
      React.createElement(GoalStatusBar, { goal: complete })
    );
    assert.ok(completeHtml.includes("Goal · Complete"));
    assert.ok(completeHtml.includes("p95 reduced from 420ms to 85ms"));
  });
});
