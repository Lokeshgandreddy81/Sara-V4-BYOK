import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChatAgentToolEvent } from "@charan-interiors/contracts";
import { runProviderToolLoop } from "./providerToolLoop.js";
import type {
  SwarmToolStreamEvent,
  SwarmToolTurnAdapter,
  SwarmToolTurnResult,
} from "./swarmToolTurnAdapter.js";

type Turn = { events: SwarmToolStreamEvent[]; stopReason?: SwarmToolTurnResult["stopReason"] };

const say = (delta: string): SwarmToolStreamEvent => ({ type: "text_delta", delta });
const think = (delta: string): SwarmToolStreamEvent => ({ type: "reasoning_delta", delta });
const call = (id: string, name: string, input: Record<string, unknown>): SwarmToolStreamEvent[] => [
  { type: "tool_call_start", id, name },
  { type: "tool_call_ready", toolCall: { id, name, input } },
];

/** Runs scripted turns and records what the reader is told, in order. */
async function narrate(
  turns: Turn[],
  runTool: (name: string) => { content: string; isError?: boolean } = () => ({ content: "ok" })
) {
  const log: string[] = [];
  const toolEvents: ChatAgentToolEvent[] = [];
  let answer = "";
  const adapter: SwarmToolTurnAdapter = {
    providerId: "openai",
    modelUsed: "scripted",
    runToolTurn: () => assert.fail("streaming was asked for"),
    async streamToolTurn(_params, onEvent) {
      const turn = turns.shift()!;
      turn.events.forEach(onEvent);
      const toolCalls = turn.events.flatMap((event) =>
        event.type === "tool_call_ready" ? [event.toolCall] : []
      );
      return {
        text: turn.events.map((event) => (event.type === "text_delta" ? event.delta : "")).join(""),
        toolCalls,
        stopReason: turn.stopReason ?? (toolCalls.length ? "tool_use" : "end_turn"),
        usage: null,
      };
    },
  };
  await runProviderToolLoop({
    adapter,
    messages: [{ role: "user", content: "Go." }],
    systemInstruction: "Test.",
    conversationId: "conv-narration",
    tools: [{ name: "web_search" }, { name: "quiz" }],
    onDelta: (delta) => {
      answer += delta;
      log.push("text");
    },
    onReasoningDelta: () => log.push("think"),
    onReasoningEnd: () => log.push("end"),
    onToolEvent: (event) => {
      toolEvents.push(event);
      log.push(`${event.toolName} ${event.status}`);
    },
    executeCustomTool: (name) => runTool(name),
  });
  return { log, toolEvents, answer };
}

test("what the model says before and after a tool are separate paragraphs", async () => {
  for (const spacing of ["", "\n", "\n\n\n", " \n"]) {
    const { answer } = await narrate([
      { events: [say("I'll check that."), ...call("c1", "web_search", { query: "x" })] },
      { events: [say(spacing), say("Here is "), say("the answer.")] },
    ]);
    assert.equal(answer, "I'll check that.\n\nHere is the answer.", JSON.stringify(spacing));
  }
});

test("thinking again after a finished sentence starts a new paragraph", async () => {
  const { answer } = await narrate([
    { events: [say("First part."), think("a"), think("b"), say(" Second part.")] },
  ]);
  assert.equal(answer, "First part.\n\nSecond part.");
  const midSentence = await narrate([{ events: [say("First "), think("a"), say("part.")] }]);
  assert.equal(midSentence.answer, "First part.");
});

test("an answer continued after the output limit joins up without a gap", async () => {
  const { answer } = await narrate([
    { events: [say("Rafts flo")], stopReason: "max_tokens" },
    { events: [say("at on water.")] },
  ]);
  assert.equal(answer, "Rafts float on water.");
});

test("an answer never starts with blank lines", async () => {
  const { answer } = await narrate([{ events: [say("\n\n"), say("\nHello "), say("there.")] }]);
  assert.equal(answer, "Hello there.");
});

test("a thought ends when the model speaks or reaches for a tool", async () => {
  const { log } = await narrate([
    { events: [think("a"), think("b"), ...call("c1", "web_search", { query: "x" })] },
    { events: [think("c"), say("Done.")] },
  ]);
  const order = log.filter((entry, index) => entry !== log[index - 1]);
  assert.deepEqual(order.slice(0, 4), ["think", "end", "web_search running", "end"]);
  assert.ok(order.indexOf("web_search completed") > 0);
  assert.deepEqual(order.slice(order.lastIndexOf("think"), order.lastIndexOf("think") + 3), [
    "think",
    "end",
    "text",
  ]);
});

test("tool events carry readable words, never raw input or output", async () => {
  const { toolEvents } = await narrate(
    [
      {
        events: [
          ...call("c1", "web_search", { query: "rafts", maxResults: 5 }),
          ...call("c2", "quiz", { prompt: "2+2?", correctAnswer: "4" }),
        ],
      },
      { events: [say("Done.")] },
    ],
    (name) => ({
      content: name === "quiz" ? '{"ok":true}' : "1. All about rafts\nhttps://example.com/a\nText",
    })
  );
  const finished = toolEvents.filter((event) => event.status === "completed");
  assert.equal(finished.find((event) => event.id === "c1")?.target, "rafts");
  assert.equal(
    finished.find((event) => event.id === "c1")?.output,
    "All about rafts — example.com"
  );
  assert.doesNotMatch(JSON.stringify(toolEvents), /maxResults|correctAnswer|\{\\"/);
});
