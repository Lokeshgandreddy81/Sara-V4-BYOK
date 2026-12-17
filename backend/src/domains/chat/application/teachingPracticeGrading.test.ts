import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveTeachingPracticeTurn } from "./slashCommands.js";
import { gradeQuestionAnswer } from "./teachingPracticeGrading.js";
import { TeachingPracticeSessionStore } from "./teachingPracticeState.js";
import { executeTeachingPracticeTool } from "./teachingPracticeTools.js";

const probe = {
  kind: "probe" as const,
  id: "probe-1",
  question: "Which structure enforces LIFO order?",
  options: [
    { label: "Stack", value: "stack" },
    { label: "Queue", value: "queue" },
  ],
  explanation: "Stacks push and pop from the top.",
  correctAnswer: "Stack",
};

describe("teachingPracticeGrading", () => {
  it("grades multiple choice against a committed label or value", () => {
    const right = gradeQuestionAnswer(probe, {
      questionId: "probe-1",
      kind: "probe",
      values: ["stack"],
      confidence: 70,
    });
    assert.equal(right.reveal.correct, true);
    assert.equal(right.reveal.explanation, probe.explanation);
    assert.match(right.modelText, /"correct":true/);
    assert.match(right.modelText, /"letter":"A","label":"Stack"/);
    assert.match(right.modelText, /"confidence":70/);

    const wrong = gradeQuestionAnswer(probe, {
      questionId: "probe-1",
      kind: "probe",
      values: ["queue"],
    });
    assert.equal(wrong.reveal.correct, false);
  });

  it("records I don't know without confidence and leaves free text to the model", () => {
    const dontKnow = gradeQuestionAnswer(probe, {
      questionId: "probe-1",
      kind: "probe",
      dontKnow: true,
      confidence: 90,
    });
    assert.equal(dontKnow.reveal.dontKnow, true);
    assert.doesNotMatch(dontKnow.modelText, /confidence/);

    const recall = gradeQuestionAnswer(
      { kind: "recall", id: "recall-1", question: "Define a stack.", correctAnswer: "LIFO list" },
      { questionId: "recall-1", kind: "recall", text: "last in first out" }
    );
    assert.equal(recall.reveal.correct, null);
    assert.match(recall.modelText, /"text":"last in first out"/);
  });

  it("turns a card answer into the graded result the model sees and reveals it once", () => {
    const store = new TeachingPracticeSessionStore(() => 1);
    resolveTeachingPracticeTurn({
      conversationId: "c1",
      latestUserMessage: "/teaching data structures",
      store,
    });
    const posed = executeTeachingPracticeTool({
      conversationId: "c1",
      toolName: "probe",
      input: {
        question: probe.question,
        options: [{ label: "Stack" }, { label: "Queue" }],
        explanation: probe.explanation,
        correctAnswer: "Stack",
      },
      store,
    });
    const cardId = (posed.details?.["card"] as { id: string }).id;

    const answered = resolveTeachingPracticeTurn({
      conversationId: "c1",
      latestUserMessage: "My answer: Stack",
      questionAnswer: { questionId: cardId, kind: "probe", values: ["Stack"] },
      store,
    });
    assert.equal(answered.answeredQuestion?.correct, true);
    assert.equal(answered.metadata?.answeredQuestion?.id, cardId);
    assert.match(answered.answerForModel ?? "", /graded result/);
    assert.equal(store.get("c1")?.hasOpenQuestion, false);

    const stale = resolveTeachingPracticeTurn({
      conversationId: "c1",
      latestUserMessage: "again",
      questionAnswer: { questionId: cardId, kind: "probe", values: ["Stack"] },
      store,
    });
    assert.equal(stale.answeredQuestion, undefined, "an answered question cannot be re-graded");
  });

  it("formats a practice attempt for the model without leaking modelSolution", () => {
    const store = new TeachingPracticeSessionStore(() => 1);
    resolveTeachingPracticeTurn({
      conversationId: "p1",
      latestUserMessage: "/practice dynamic programming",
      store,
    });
    const secretSolution = "Use a 1D DP array dp[i] = min(dp[i], dp[i - c] + 1).";
    const posed = executeTeachingPracticeTool({
      conversationId: "p1",
      toolName: "problem",
      input: {
        statement: "Find the minimum coins to make amount.",
        mode: "recall",
        modelSolution: secretSolution,
      },
      store,
    });
    const problemId = (posed.details?.["card"] as { id: string }).id;

    const attempted = resolveTeachingPracticeTurn({
      conversationId: "p1",
      latestUserMessage: "My attempt: greedy largest coin first",
      practiceAttempt: {
        problemId,
        text: "greedy largest coin first",
      },
      store,
    });
    assert.ok(attempted.answerForModel);
    assert.match(attempted.answerForModel ?? "", /greedy largest coin first/);
    assert.doesNotMatch(attempted.answerForModel ?? "", /1D DP array/);
    assert.equal(store.get("p1")?.activeProblem?.id, problemId);
    assert.doesNotMatch(JSON.stringify(attempted.metadata), /1D DP array/);

    const stuck = resolveTeachingPracticeTurn({
      conversationId: "p1",
      latestUserMessage: "I'm stuck — can I get a hint?",
      practiceAttempt: {
        problemId,
        dontKnow: true,
      },
      store,
    });
    assert.match(stuck.answerForModel ?? "", /"dontKnow":true/);
    assert.doesNotMatch(stuck.answerForModel ?? "", /1D DP array/);
  });
});
