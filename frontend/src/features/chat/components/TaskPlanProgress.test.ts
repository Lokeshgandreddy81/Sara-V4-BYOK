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
const { TaskPlanSidePanel } = await import("./TaskPlanSidePanel.js");
const { chooseTaskPresentation, formatTaskElapsed } = await import("./taskPlanLayout.js");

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
  assert.match(taskPlan, /data-presentation="inline"/);
  assert.doesNotMatch(taskPlan, /\bborder(?:-[^\s]*)?|\bshadow(?:-[^\s]*)?/);
  assert.match(markup, /1 of 1 task completed/);
  assert.match(markup, /Research the options/);
  assert.doesNotMatch(markup, /role="progressbar"/);
});

test("inline active task plan renders quiet header, elapsed timer, and checklist without progress slab", () => {
  const markup = renderToStaticMarkup(
    createElement(TaskPlanProgress, {
      tasks: [
        { id: "a", title: "Research index parameters", status: "completed" },
        { id: "b", title: "Benchmark recall and latency", status: "in_progress" },
        { id: "c", title: "Summarize defaults", status: "pending" },
      ],
      elapsedSeconds: 14,
      defaultExpanded: true,
    })
  );
  assert.match(markup, /aria-expanded="true"/);
  assert.match(markup, /Benchmark recall and latency/);
  assert.match(markup, /1\/3/);
  assert.match(markup, /0:14/);
  assert.doesNotMatch(markup, /role="progressbar"/);
  assert.doesNotMatch(markup, /bg-neutral-900/);
});

test("panel presentation renders minimal chat status row and docked side panel", () => {
  const tasks = [
    { id: "a", title: "Research options", status: "completed" as const },
    { id: "b", title: "Benchmark queries", status: "in_progress" as const },
    { id: "c", title: "Verify tests", status: "pending" as const },
    { id: "d", title: "Summarize findings", status: "pending" as const },
  ];
  const inlineStub = renderToStaticMarkup(
    createElement(TaskPlanProgress, {
      tasks,
      elapsedSeconds: 65,
      presentation: "panel",
      isSidePanelOpen: true,
      onOpenInPanel: () => {},
    })
  );
  assert.match(inlineStub, /data-presentation="panel"/);
  assert.match(inlineStub, /Working/);
  assert.match(inlineStub, /1\/4/);
  assert.match(inlineStub, /1:05/);

  const panel = renderToStaticMarkup(
    createElement(TaskPlanSidePanel, {
      tasks,
      elapsedSeconds: 65,
      onMoveInline: () => {},
      onClose: () => {},
    })
  );
  assert.match(panel, /data-testid="task-plan-side-panel"/);
  assert.match(panel, /role="progressbar"/);
  assert.match(panel, /aria-valuenow="25"/);
  assert.match(panel, /1\/4/);
  assert.match(panel, /1:05/);
  assert.match(panel, /Benchmark queries/);
});

test("chooseTaskPresentation autonomously picks inline vs panel and honors explicit intent", () => {
  const make = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      id: `t-${i}`,
      title: `Step ${i + 1}`,
      status: i === 0 ? ("in_progress" as const) : ("pending" as const),
    }));

  assert.equal(formatTaskElapsed(65), "1:05");
  assert.equal(chooseTaskPresentation({ tasks: make(2), viewportWidth: 1440 }), "inline");
  assert.equal(chooseTaskPresentation({ tasks: make(4), viewportWidth: 1440 }), "panel");
  assert.equal(chooseTaskPresentation({ tasks: make(5), viewportWidth: 900 }), "inline");
  assert.equal(
    chooseTaskPresentation({ tasks: make(5), viewportWidth: 1440, hasOtherSidePanel: true }),
    "inline"
  );
  assert.equal(
    chooseTaskPresentation({ tasks: make(5), viewportWidth: 1440, isArchived: true }),
    "inline"
  );
  assert.equal(
    chooseTaskPresentation({
      tasks: make(2),
      viewportWidth: 1440,
      userPrompt: "Show tasks in the side panel please",
    }),
    "panel"
  );
  assert.equal(
    chooseTaskPresentation({
      tasks: make(5),
      viewportWidth: 1440,
      userPrompt: "Keep the tasks inline in chat",
    }),
    "inline"
  );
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
