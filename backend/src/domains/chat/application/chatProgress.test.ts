import test from "node:test";
import assert from "node:assert/strict";
import type { ChatProgressEvent } from "@charan-interiors/contracts";
import { createChatProgressDeltaHandler, stripChatProgressMetadata } from "./chatProgress.js";

test("chatProgress emits validated permission event from <sara_permission> and strips tag", () => {
  const events: ChatProgressEvent[] = [];
  let streamed = "";
  const handler = createChatProgressDeltaHandler(
    (delta) => {
      streamed += delta;
    },
    (event) => {
      events.push(event);
    }
  );

  handler.push(
    'Prepared workspace update.\n<sara_permission>{"id":"perm-1","title":"Overwrite Project Roadmap","actionKind":"project_mutation","target":"Q4 Renovation Plan","summary":"Replace 4 existing milestone rows with updated dates.","details":["Update milestone dates","Archive stale task"],"sandboxScope":"workspace"}</sara_permission>\nThis unapproved text should be held.'
  );
  handler.finish();

  assert.equal(streamed, "Prepared workspace update.\n");
  assert.equal(events.length, 1);
  assert.deepEqual(events[0], {
    type: "permission",
    id: "perm-1",
    title: "Overwrite Project Roadmap",
    actionKind: "project_mutation",
    target: "Q4 Renovation Plan",
    summary: "Replace 4 existing milestone rows with updated dates.",
    details: ["Update milestone dates", "Archive stale task"],
    sandboxScope: "workspace",
  });

  const stripped = stripChatProgressMetadata(
    'Hello\n<sara_permission>{"id":"perm-2","title":"Delete Chapter","actionKind":"chapter_mutation","target":"Chapter 3","summary":"Remove chapter notes."}</sara_permission>'
  );
  assert.equal(stripped, "Hello\n");
});

test("chatProgress emits <sara_clarify> even when <sara_plan> and <sara_task> preceded it before answer prose", () => {
  const events: ChatProgressEvent[] = [];
  let streamed = "";
  const handler = createChatProgressDeltaHandler(
    (delta) => {
      streamed += delta;
    },
    (event) => {
      events.push(event);
    }
  );

  handler.push(
    '<sara_plan>{"tasks":[{"id":"step-1","title":"Collect preferences"},{"id":"step-2","title":"Explain architecture"}]}</sara_plan>\n' +
      '<sara_task>{"id":"step-1","status":"in_progress"}</sara_task>\n' +
      '<sara_clarify>{"title":"Choose depth","questions":[{"id":"q1","prompt":"Which depth?","options":[{"id":"o1","label":"Overview"},{"id":"o2","label":"Deep dive"}]}]}</sara_clarify>\n' +
      "Trailing prose that should wait for user reply."
  );
  handler.finish();

  assert.equal(streamed.trim(), "");
  assert.equal(
    events.some((event) => event.type === "plan"),
    true
  );
  assert.equal(
    events.some((event) => event.type === "task"),
    true
  );
  const clarify = events.find((event) => event.type === "clarification");
  assert.deepEqual(clarify, {
    type: "clarification",
    title: "Choose depth",
    questions: [
      {
        id: "q1",
        prompt: "Which depth?",
        options: [
          { id: "o1", label: "Overview" },
          { id: "o2", label: "Deep dive" },
        ],
      },
    ],
  });
});

/** Feeds the text one character at a time, the hardest way it can arrive. */
function read(raw: string) {
  const events: ChatProgressEvent[] = [];
  const handler = createChatProgressDeltaHandler(
    () => undefined,
    (event) => events.push(event)
  );
  for (const char of raw) handler.push(char);
  handler.finish();
  return { content: handler.content(), events };
}

test("a progress tag after text on the same line never reaches the reader", () => {
  const { content, events } = read(
    'Working on it. <sara_progress>Checking the docs</sara_progress>Here it is: 1 < 2 and "<s".'
  );
  assert.equal(content, 'Working on it. Here it is: 1 < 2 and "<s".');
  assert.equal(events[0]?.type, "status");
});

test("a progress tag shown as an example stays", () => {
  const inline = "Sara reads `<sara_progress>` tags.";
  const block = "```xml\n<sara_progress>Hi</sara_progress>\n```\nThat is one.";
  assert.equal(read(inline).content, inline);
  assert.equal(read(block).content, block);
});

test("a thought written into a plain answer is shown as a thought", () => {
  const { content, events } = read("<think>Two plus two.</think>\nIt is 4.");
  assert.equal(content.trim(), "It is 4.");
  const thought = events.flatMap((event) =>
    event.type === "activity" && event.kind === "thought" ? [event] : []
  );
  assert.equal(thought.map((event) => event.delta ?? "").join(""), "Two plus two.");
  assert.equal(thought.at(-1)?.status, "completed");
});
