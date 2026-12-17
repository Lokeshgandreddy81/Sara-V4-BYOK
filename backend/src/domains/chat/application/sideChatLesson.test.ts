import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { describeOpenWork, formatSideExchangesForTeacher } from "./sideChat.js";
import { resolveSideTurn } from "./slashCommands.js";

const snapshot = {
  conversationId: "lesson-1",
  mode: "teaching",
  teachingPhase: "teacher",
  openQuestion: {
    kind: "quiz",
    id: "q1",
    question: "After one comparison, how much of the array is left?",
    options: [
      { label: "Half", value: "half" },
      { label: "All of it", value: "all" },
    ],
    correctAnswer: "half",
    explanation: "SECRET-EXPLANATION",
  },
  activeProblem: null,
};

describe("side questions on a lesson", () => {
  it("tells the side model which question is open, without its answer key", () => {
    const note = describeOpenWork(snapshot);
    assert.match(note, /OPEN question/);
    assert.match(note, /how much of the array is left/);
    assert.match(note, /Half \| All of it/);
    assert.doesNotMatch(note, /SECRET-EXPLANATION|correctAnswer/);
    assert.equal(describeOpenWork(undefined), "");
  });

  it("sends the lesson as a quoted <lesson> document plus the side question", () => {
    const turn = resolveSideTurn({
      conversationId: "side-1",
      latestUserMessage: "what does halving mean here?",
      requestedMode: "side",
      originMode: "teaching",
      history: [
        { role: "user", content: "/teaching binary search" },
        { role: "assistant", content: "Let's start with a quick check." },
      ],
      activeSessionSnapshot: snapshot as never,
    });
    assert.equal(turn.active, true);
    const first = turn.modelTurns[0]?.text ?? "";
    assert.match(first, /<lesson>[\s\S]*quick check[\s\S]*<\/lesson>/);
    assert.match(first, /OPEN question/);
    assert.match(first, /Side question: what does halving mean here\?/);
    assert.doesNotMatch(JSON.stringify(turn), /SECRET-EXPLANATION/);
  });

  it("hands the teacher the side exchanges, or nothing when there were none", () => {
    assert.equal(formatSideExchangesForTeacher([]), "");
    const note = formatSideExchangesForTeacher([
      { question: "What is a midpoint?", answer: "The middle index." },
    ]);
    assert.match(note, /^<side_questions>/);
    assert.match(note, /Q: What is a midpoint\?\nA: The middle index\./);
  });
});
