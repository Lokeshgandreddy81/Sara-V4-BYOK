import test from "node:test";
import assert from "node:assert/strict";
import { runProviderToolLoop } from "./providerToolLoop.js";
import type { SwarmToolTurnAdapter, SwarmToolTurnResult } from "./swarmToolTurnAdapter.js";

const QUIZ_TOOL = {
  name: "quiz",
  description: "Pose a quiz.",
  inputSchema: { type: "object", properties: { question: { type: "string" } } },
};

function scriptedAdapter(turns: SwarmToolTurnResult[]): {
  adapter: SwarmToolTurnAdapter;
  calls: () => number;
} {
  let index = 0;
  return {
    calls: () => index,
    adapter: {
      providerId: "openai",
      modelUsed: "test-model",
      async runToolTurn() {
        const turn = turns[index] ?? {
          text: "extra",
          toolCalls: [],
          stopReason: "end_turn",
          usage: null,
        };
        index += 1;
        return turn;
      },
    },
  };
}

const quizTurn: SwarmToolTurnResult = {
  text: "Let's check your intuition.",
  toolCalls: [{ id: "call_quiz", name: "quiz", input: { question: "2+2?" } }],
  stopReason: "tool_use",
  usage: null,
};
const selfAnswerTurn: SwarmToolTurnResult = {
  text: "The answer is 4.",
  toolCalls: [],
  stopReason: "end_turn",
  usage: null,
};

test("a successful turn-terminating tool ends the loop so the learner can answer", async () => {
  const { adapter, calls } = scriptedAdapter([quizTurn, selfAnswerTurn]);
  const result = await runProviderToolLoop({
    adapter,
    messages: [{ role: "user", content: "teach me" }],
    systemInstruction: "Teach.",
    conversationId: "conv-terminate",
    tools: [QUIZ_TOOL],
    disableDoomLoopGuard: true,
    executeCustomTool: async () => ({ content: "Question posed.", terminatesTurn: true }),
  });
  assert.equal(calls(), 1, "model must not be called again after the quiz is posed");
  assert.equal(result.finalText, "Let's check your intuition.");
  assert.equal(result.toolTraces[0]?.terminatesTurn, true);
});

test("a failed turn-terminating tool does not end the loop, so the model can retry", async () => {
  const { adapter, calls } = scriptedAdapter([quizTurn, selfAnswerTurn]);
  await runProviderToolLoop({
    adapter,
    messages: [{ role: "user", content: "teach me" }],
    systemInstruction: "Teach.",
    conversationId: "conv-terminate-error",
    tools: [QUIZ_TOOL],
    disableDoomLoopGuard: true,
    executeCustomTool: async () => ({
      content: "invalid input",
      isError: true,
      terminatesTurn: true,
    }),
  });
  assert.equal(calls(), 2);
});

test("a question posed with no prose is reported as awaiting the learner, not as a failure", async () => {
  const { adapter } = scriptedAdapter([{ ...quizTurn, text: "" }]);
  const result = await runProviderToolLoop({
    adapter,
    messages: [{ role: "user", content: "teach me" }],
    systemInstruction: "Teach.",
    conversationId: "conv-terminate-silent",
    tools: [QUIZ_TOOL],
    disableDoomLoopGuard: true,
    executeCustomTool: async () => ({ content: "Question posed.", terminatesTurn: true }),
  });
  assert.equal(result.finalText, "");
  assert.equal(result.awaitingClarification, true);
});
