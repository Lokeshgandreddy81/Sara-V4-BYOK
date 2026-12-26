import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChatProgressEvent } from "@charan-interiors/contracts";
import { createThoughtActivity } from "./thoughtActivity.js";

type Activity = Extract<ChatProgressEvent, { type: "activity" }>;

function recorded(options: { hideText?: boolean } = {}) {
  const events: Activity[] = [];
  let clock = 1_000;
  const thought = createThoughtActivity({
    ...options,
    now: () => clock,
    onProgress: (event) => events.push(event as Activity),
  });
  return {
    events,
    thought,
    wait: (ms: number) => (clock += ms),
    textOf: (id: string) =>
      events.flatMap((event) => (event.id === id && event.delta ? [event.delta] : [])).join(""),
  };
}

test("every word of a thought is sent, under one id, with how long it took", () => {
  const { events, thought, wait, textOf } = recorded();
  const words = "First I compare the two plans, then I check the price.".split(/(?<= )/);
  for (const word of words) {
    thought.push(word);
    wait(50);
  }
  thought.end();

  assert.equal(new Set(events.map((event) => event.id)).size, 1);
  assert.equal(textOf(events[0]!.id!), words.join(""));
  assert.ok(events.length < words.length, "pieces are sent together, not one by one");
  assert.equal(events[0]!.status, "active");
  assert.equal(events.at(-1)!.status, "completed");
  assert.equal(events.at(-1)!.durationMs, words.length * 50);
});

test("thinking again after a tool is a new thought", () => {
  const { events, thought } = recorded();
  thought.push("one");
  thought.end();
  thought.end();
  thought.push("two");
  thought.end();
  assert.equal(new Set(events.map((event) => event.id)).size, 2);
});

test("two runs in one answer never share an id", () => {
  const first = recorded();
  const second = recorded();
  first.thought.push("one");
  second.thought.push("two");
  assert.notEqual(first.events[0]!.id, second.events[0]!.id);
});

test("a study mode shows that the model is thinking, never what", () => {
  const { events, thought, wait } = recorded({ hideText: true });
  thought.push("The correct answer is B because ");
  wait(500);
  thought.push("of the exponent.");
  thought.end();
  assert.deepEqual(
    events.map((event) => event.status),
    ["active", "completed"]
  );
  assert.doesNotMatch(JSON.stringify(events), /answer is B|exponent/);
});

test("a placeholder for private data is never cut in two", () => {
  const { events, thought, wait } = recorded();
  thought.push("Write to [[EM");
  wait(500);
  thought.push("AIL_1]] today");
  thought.end();
  assert.ok(events.some((event) => event.delta?.includes("[[EMAIL_1]]")));
});

test("endless reasoning stops being sent, but the thought still ends", () => {
  const { events, thought, wait, textOf } = recorded();
  for (let i = 0; i < 400; i += 1) {
    thought.push("again and again ".repeat(10));
    wait(200);
  }
  thought.end();
  assert.ok(textOf(events[0]!.id!).length < 13_000);
  assert.equal(events.at(-1)!.status, "completed");
});
