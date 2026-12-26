import test from "node:test";
import assert from "node:assert/strict";
import type { ChatSubagentStatus } from "@charan-interiors/contracts";
import {
  alignToFinalText,
  arrangeAnswer,
  currentStep,
  finishedStep,
  formatSeconds,
  statusText,
} from "./answerTimeline";
import type { LiveChatActivity } from "./thinkingProgress";

const tool = (textOffset: number, over: Partial<LiveChatActivity> = {}): LiveChatActivity => ({
  id: `tool-${textOffset}`,
  kind: "tool",
  summary: "Running web_search",
  toolName: "web_search",
  status: "completed",
  textOffset,
  ...over,
});
const thought = (over: Partial<LiveChatActivity> = {}): LiveChatActivity => ({
  id: "thought",
  kind: "thought",
  summary: "Thinking",
  status: "active",
  textOffset: 0,
  ...over,
});
const note = (textOffset: number, text: string): LiveChatActivity => ({
  id: `note-${text}`,
  kind: "note",
  summary: "Read your message",
  status: "completed",
  textOffset,
  text,
});
const shape = (content: string, activities: LiveChatActivity[], shown?: number) =>
  arrangeAnswer(content, activities, shown).map((part) => {
    if (part.type === "work") return part.activities.length;
    if (part.type === "note") return { said: part.text };
    return content.slice(part.start, part.end).trim();
  });

test("text and work alternate in the order they happened", () => {
  const content = "First.\n\nSecond.";
  assert.deepEqual(shape(content, [thought(), tool(6)]), [1, "First.", 1, "Second."]);
  assert.deepEqual(shape(content, []), [content]);
  assert.deepEqual(shape("", [thought(), tool(0)]), [2]);
});

test("a paragraph or code block is never split in two", () => {
  assert.deepEqual(shape("One two three.", [tool(7)]), [1, "One two three."]);
  const code = "Look:\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\nDone.";
  assert.deepEqual(shape(code, [tool(code.indexOf("const b"))]), [
    "Look:",
    1,
    code.slice(code.indexOf("```ts")),
  ]);
});

test("what the user said stands where Sara read it, between the work before and after", () => {
  const content = "First.\n\nSecond.";
  assert.deepEqual(shape(content, [tool(6), note(6, "Only EU"), note(6, "And cheap"), tool(6)]), [
    "First.",
    1,
    { said: "Only EU" },
    { said: "And cheap" },
    1,
    "Second.",
  ]);
  assert.deepEqual(shape(content, [note(content.length, "Thanks")]), [content, { said: "Thanks" }]);
});

test("parts keep their keys while text arrives, so nothing on screen is rebuilt", () => {
  const content = "First.\n\nSecond paragraph.\n\nThird.";
  const activities = [thought(), tool(6), note(6, "Only EU"), tool(25)];
  const final = arrangeAnswer(content, activities);
  for (let length = 0; length <= content.length; length += 1) {
    const reached = activities.filter((activity) => activity.textOffset! <= length);
    const parts = arrangeAnswer(content.slice(0, length), reached);
    parts.forEach((part, index) => assert.equal(part.key, final[index]!.key));
  }
});

test("a step waits until the words before it are on screen", () => {
  const content = "First passage.\n\nSecond.";
  assert.deepEqual(shape(content, [tool(14)], 5), ["First"]);
  assert.deepEqual(shape(content, [tool(14)], 14), ["First passage.", 1]);
});

test("steps with a place of their own stay out of the answer", () => {
  assert.deepEqual(
    shape("Text.", [
      tool(0, { toolName: "ask_question" }),
      tool(0, { id: "agent", kind: "agent" }),
    ]),
    ["Text."]
  );
});

test("places after a repaired passage move back to where the texts still agree", () => {
  const moved = alignToFinalText([tool(3), tool(12)], "Same until here", "Same until there");
  assert.deepEqual(
    moved.map((activity) => activity.textOffset),
    [3, 11]
  );
  const [unchanged] = alignToFinalText([tool(12)], "Same until here", "Same until here, and more");
  assert.equal(unchanged!.textOffset, 12);
});

test("the live line names the running tool, else the latest title in the thought", () => {
  const titled = thought({
    text: "**Weighing options**\n\nSome notes.\n\n## Checking costs\nMore",
  });
  assert.deepEqual(currentStep([titled]), { label: "Checking costs" });
  assert.equal(currentStep([titled, tool(0, { status: "active" })])!.label, "Searching the web");
  assert.deepEqual(currentStep([thought({ text: "No title here." })]), { label: "Thinking" });
  assert.equal(currentStep([thought(), tool(0)]), null, "between steps");
});

test("finished work is summed up in one line", () => {
  const read = (id: string) => tool(0, { id, toolName: "Read", target: `${id}.ts` });
  assert.equal(
    finishedStep(
      [
        thought({ startedAtMs: 500, durationMs: 7_500 }),
        tool(0, { startedAtMs: 8_000, durationMs: 2_000 }),
        read("a"),
        read("b"),
      ],
      true
    ).label,
    "Thought for 10s · Searched the web, read 2 files"
  );
  assert.equal(finishedStep([thought()], true).label, "Thought it through");
  assert.deepEqual(finishedStep([read("a")], false).target, "a.ts");
  assert.equal(formatSeconds(75), "1m 15s");
});

test("a status is shown only when it is words that add something", () => {
  assert.equal(
    statusText({ mode: "status", summary: "Planning the lesson..." }),
    "Planning the lesson"
  );
  assert.equal(statusText({ mode: "status", summary: "Preparing your response" }), null);
  assert.equal(statusText({ mode: "status", summary: '{"step": 1}' }), null);
  const agent = { name: "Reader", role: "Research", objective: "Read" };
  const withAgents = (...statuses: ChatSubagentStatus[]) =>
    statusText({
      mode: "swarm",
      swarm: {
        swarmId: "s",
        goal: "Compare",
        phase: "deliberating",
        agents: statuses.map((status, index) => ({ ...agent, id: `a${index}`, status })),
        messages: [],
        toolEvents: [],
      },
    });
  assert.equal(withAgents("running", "queued", "completed"), "Waiting for 2 subagents");
  assert.equal(withAgents("running"), "Waiting for 1 subagent");
  assert.equal(withAgents("completed"), null);
});
