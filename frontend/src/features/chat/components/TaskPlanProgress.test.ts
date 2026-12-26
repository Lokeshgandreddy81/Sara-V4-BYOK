import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("katex/dist/katex.min.css")) {
      return { format: "module", source: "export default {};", shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { TaskPlanProgress } = await import("./TaskPlanProgress.js");

test("task plan uses the surrounding chat surface without a card border or shadow", () => {
  const markup = renderToStaticMarkup(
    createElement(TaskPlanProgress, {
      tasks: [{ id: "research", title: "Research the options", status: "completed" }],
      elapsedSeconds: 12,
      isArchived: true,
    })
  );
  const taskPlan = markup.match(/<section[^>]*aria-label="Task plan"[^>]*>/)?.[0];

  assert.ok(taskPlan, "the archived task plan should render");
  assert.match(taskPlan, /data-testid="chat-task-progress"/);
  assert.doesNotMatch(taskPlan, /\bborder(?:-[^\s]*)?|\bshadow(?:-[^\s]*)?/);
  assert.match(markup, /Research the options/);
});

test("signature animation exposes semantic states and a reduced-motion CSS fallback", async () => {
  const { TosaraThinkingAnimation } = await import("./TosaraThinkingAnimation.js");
  const states = [
    "thinking",
    "planning",
    "working",
    "verifying",
    "synthesizing",
    "complete",
    "stopped",
    "error",
  ] as const;
  for (const state of states) {
    const markup = renderToStaticMarkup(createElement(TosaraThinkingAnimation, { state }));
    assert.match(markup, new RegExp(`data-state="${state}"`));
  }
  const css = readFileSync(new URL("../../../index.css", import.meta.url), "utf8");
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /\.tosara-constellation[^}]*transform:\s*none/);
});
