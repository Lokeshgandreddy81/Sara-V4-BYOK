import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { LiveChatActivity } from "./thinkingProgress";

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("katex/dist/katex.min.css")) {
      return { format: "module", source: "export default {};", shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { WorkBlock } = await import("./WorkBlock.js");
const { ActivityTimeline } = await import("./ActivityTimeline.js");
const { AssistantResponse } = await import("./AssistantResponse.js");

const thought: LiveChatActivity = {
  id: "thought-1",
  kind: "thought",
  summary: "Thinking",
  status: "active",
  text: "**Comparing indexes**\n\nHNSW is faster to query.",
  startedAtMs: 0,
};
const search: LiveChatActivity = {
  id: "tool-1",
  kind: "tool",
  summary: "Running web_search",
  toolName: "web_search",
  target: "pgvector hnsw",
  status: "completed",
  startedAtMs: 4_000,
  durationMs: 1_400,
};

const visibleText = (markup: string) => markup.replace(/<[^>]*>/g, "|");
const render = (props: Partial<Parameters<typeof WorkBlock>[0]>) =>
  renderToStaticMarkup(
    createElement(WorkBlock, { activities: [], isActive: true, isFirst: true, ...props })
  );

test("a thought is open while it is written and folded once the work is over", () => {
  const live = render({ activities: [thought] });
  assert.match(live, /aria-expanded="true"/);
  assert.match(live, /Comparing indexes/);
  assert.match(live, /HNSW is faster to query\./);

  const done = render({
    activities: [{ ...thought, status: "completed", durationMs: 4_000 }, search],
    isActive: false,
  });
  assert.match(done, /aria-expanded="false"/);
  assert.match(visibleText(done), /Thought for 5s · Searched the web/);
});

test("finished steps are listed while the work goes on, and one step alone is not", () => {
  const read: LiveChatActivity = {
    id: "tool-2",
    kind: "tool",
    summary: "Running Read",
    toolName: "Read",
    target: "worker.ts",
    status: "active",
  };
  const working = render({ activities: [search, read] });
  assert.match(working, /aria-expanded="true"/);
  assert.match(visibleText(working), /worker\.ts.*Searched the web\|+pgvector hnsw/s);

  const between = render({ activities: [search], statusLabel: "Waiting for 2 subagents" });
  assert.match(visibleText(between), /Waiting for 2 subagents.*Searched the web\|+pgvector hnsw/s);

  assert.doesNotMatch(render({ activities: [read] }), /aria-expanded|chat-work-body/);
  assert.match(render({ activities: [search, read], isActive: false }), /aria-expanded="false"/);
});

test("work with nothing to show has no control to open it", () => {
  const waiting = render({ statusLabel: "Planning the lesson" });
  assert.match(waiting, /Planning the lesson/);
  assert.match(waiting, /disabled/);
  assert.doesNotMatch(waiting, /aria-expanded|chat-work-body/);

  const single = render({ activities: [search], isActive: false });
  assert.match(visibleText(single), /Searched the web\|+pgvector hnsw/);
  assert.doesNotMatch(single, /aria-expanded/);
});

test("steps show words, their subject and time, never a tool's name or its data", () => {
  const markup = renderToStaticMarkup(
    createElement(ActivityTimeline, {
      activities: [
        search,
        {
          id: "tool-2",
          kind: "tool",
          summary: 'Running mcp_acme_sync {"id":1}',
          toolName: "mcp_acme_syncItems",
          input: '{"id":1}',
          output: '{"ok":true}',
          status: "failed",
        },
      ],
    })
  );
  assert.match(visibleText(markup), /Searched the web\|+pgvector hnsw\|+1\.4s/);
  assert.match(visibleText(markup), /Couldn’t use acme sync items/);
  assert.doesNotMatch(markup, /mcp_|web_search|&quot;|\{/);
});

test("the task list and question card are not repeated as steps", () => {
  const activities: LiveChatActivity[] = [
    { id: "t", kind: "tool", summary: "Running TodoWrite", toolName: "TodoWrite" },
  ];
  assert.equal(renderToStaticMarkup(createElement(ActivityTimeline, { activities })), "");
});

test("work appears between the passages it happened between", () => {
  const before = "Let me check.";
  const markup = renderToStaticMarkup(
    createElement(AssistantResponse, {
      content: `${before}\n\nHNSW is the better default.`,
      isStreaming: false,
      activities: [{ ...search, textOffset: before.length }],
      showSpeechPlayback: false,
    })
  );
  assert.match(
    visibleText(markup),
    /Let me check\..*Searched the web.*HNSW is the better default\./s
  );
});

test("a drawing sketched in a thought stays text", () => {
  const markup = renderToStaticMarkup(
    createElement(ActivityTimeline, {
      activities: [{ ...thought, text: '```sara-ui\n{"type":"chart"}\n```' }],
    })
  );
  assert.match(markup, /font-mono[^>]*>\{&quot;type&quot;:&quot;chart&quot;\}</);
});
