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

const { ThinkingProgressIndicator } = await import("./ThinkingProgressIndicator.js");

test("task plan uses the surrounding chat surface without a card border or shadow", () => {
  const markup = renderToStaticMarkup(
    createElement(ThinkingProgressIndicator, {
      progress: {
        mode: "tasks",
        tasks: [{ id: "research", title: "Research the options", status: "completed" }],
      },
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

test("status activity uses one truthful static label without a timer-driven phrase cycle", () => {
  const markup = renderToStaticMarkup(
    createElement(ThinkingProgressIndicator, {
      progress: { mode: "status", summary: "Mapping out the approach" },
      elapsedSeconds: 18,
    })
  );
  assert.match(markup, /Mapping out the approach/);
  assert.equal((markup.match(/Mapping out the approach/g) ?? []).length, 1);
  assert.doesNotMatch(markup, /tosara-constellation/);
  assert.doesNotMatch(markup, /Putting the essentials first|Making the key idea easy to see/);
  const progressSource = readFileSync(new URL("./thinkingProgress.ts", import.meta.url), "utf8");
  assert.doesNotMatch(progressSource, /SIMPLE_THINKING_LABEL|setInterval|Math\.random/);
});

test("active agent activity does not render the decorative dot marker", async () => {
  const { ActivityTimeline } = await import("./ActivityTimeline.js");
  const markup = renderToStaticMarkup(
    createElement(ActivityTimeline, {
      activities: [
        { id: "agent-1", kind: "agent", summary: "Researching the approach", status: "active" },
      ],
    })
  );

  assert.match(markup, /Researching the approach/);
  assert.doesNotMatch(markup, /<svg|<circle/);
});

test("live narration and wait checkpoints render in the expandable activity rail", () => {
  const markup = renderToStaticMarkup(
    createElement(ThinkingProgressIndicator, {
      progress: {
        mode: "status",
        summary: "Bringing findings together",
        activities: [
          {
            id: "narration-1",
            kind: "thought",
            summary: "I’ll compare both specialist findings before answering.",
            status: "completed",
          },
          {
            id: "wait-1",
            kind: "wait",
            summary: "Waited · pricing and gateway checks finished",
            status: "completed",
          },
        ],
      },
      elapsedSeconds: 3,
    })
  );
  assert.match(markup, /data-testid="chat-activity-timeline"/);
  assert.match(markup, /I’ll compare both specialist findings before answering\./);
  assert.match(markup, /Waited · pricing and gateway checks finished/);
});

test("swarm progress forwards live activities into the agent workspace", () => {
  const markup = renderToStaticMarkup(
    createElement(ThinkingProgressIndicator, {
      progress: {
        mode: "swarm",
        swarm: {
          swarmId: "swarm-1",
          goal: "Review",
          phase: "deliberating",
          agents: [],
          messages: [],
          toolEvents: [],
        },
        activities: [
          {
            id: "tool-activity",
            kind: "tool",
            summary: "Checking the repository",
            status: "active",
          },
        ],
      },
      elapsedSeconds: 1,
    })
  );
  assert.match(markup, /Checking the repository/);
  assert.match(markup, /chat-activity-timeline/);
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

test("semantic tool rows and grouped tool steps render cleanly without raw Tool/Sara pills", () => {
  const markup = renderToStaticMarkup(
    createElement(ThinkingProgressIndicator, {
      progress: {
        mode: "status",
        summary: "Checking benchmarks",
        activities: [
          {
            id: "tool-1",
            kind: "tool",
            summary: "Searched web · Gemini Helium",
            status: "completed",
          },
          {
            id: "tool-2",
            kind: "tool",
            summary: "Read benchmarkModels.ts",
            status: "completed",
          },
        ],
      },
      elapsedSeconds: 4.5,
      collapseAfterResponse: true,
    })
  );
  assert.match(markup, /Thought for 4\.5s/);
  assert.match(markup, /2 steps/);
  assert.match(markup, /Explored 2 steps/);
  assert.doesNotMatch(markup, />Tool</);
  assert.doesNotMatch(markup, />Tools \(2\)</);
});

test("structured toolName, target, and durationMs render per-step timing in ActivityTimeline", async () => {
  const { ActivityTimeline } = await import("./ActivityTimeline.js");
  const markup = renderToStaticMarkup(
    createElement(ActivityTimeline, {
      activities: [
        {
          id: "tool-struct-1",
          kind: "tool",
          summary: "Ran npm run typecheck",
          toolName: "Ran",
          target: "npm run typecheck",
          input: "npm run typecheck",
          output: "0 errors",
          durationMs: 1400,
          status: "completed",
        },
      ],
    })
  );
  assert.match(markup, /Ran/);
  assert.match(markup, /npm run typecheck/);
  assert.match(markup, /1\.4s/);
});
