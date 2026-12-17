import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mapStoredConversationToChatConversation } from "./conversationFork";
import {
  findAnsweredQuestionReveal,
  formatPracticeAttemptMessage,
  introducesActiveProblem,
  introducesConcludedProblem,
  latestTeachingPracticeMetadata,
  formatLearnerAnswerMessage,
  toPracticeAttemptSubmission,
  toQuestionAnswerSubmission,
  parseTeachingPracticeMetadata,
  resolveTeachingPracticeContent,
} from "./teachingPracticeMessage";

const openQuestion = {
  kind: "probe" as const,
  id: "probe-1",
  question: "Which structure enforces LIFO order?",
  options: [
    { label: "Stack", value: "stack" },
    { label: "Queue", value: "queue" },
  ],
};

describe("teachingPracticeMessage", () => {
  it("accepts learner-safe metadata and rejects a card that carries the answer", () => {
    const ok = parseTeachingPracticeMetadata({ mode: "teaching", phase: "prober", openQuestion });
    assert.equal(ok?.openQuestion?.id, "probe-1");

    const leaked = parseTeachingPracticeMetadata({
      mode: "teaching",
      openQuestion: { ...openQuestion, correctAnswer: "stack" },
    });
    assert.equal(leaked, undefined);
    assert.equal(parseTeachingPracticeMetadata(undefined), undefined);
  });

  it("falls back to the question text when a turn only posed a question", () => {
    const metadata = { mode: "teaching" as const, openQuestion };
    assert.equal(resolveTeachingPracticeContent("", metadata), openQuestion.question);
    assert.equal(resolveTeachingPracticeContent("Let's start.", metadata), "Let's start.");
    assert.equal(resolveTeachingPracticeContent("", undefined), "");
  });

  it("formats the learner's answer with option labels and confidence", () => {
    assert.equal(
      formatLearnerAnswerMessage({
        card: openQuestion,
        selectedValues: ["stack"],
        confidence: 70,
        dontKnow: false,
      }),
      "My answer: Stack\n\nConfidence: 70%"
    );
    assert.equal(
      formatLearnerAnswerMessage({ card: openQuestion, confidence: 0, dontKnow: true }),
      "I don't know."
    );
  });

  it("restores the open question from persisted message metadata", () => {
    const conversation = mapStoredConversationToChatConversation(
      {
        id: "c1",
        title: "Teaching",
        model: "m",
        messages: [
          {
            id: "a1",
            role: "assistant",
            content: openQuestion.question,
            createdAt: 0,
            sequence: 1,
            metadata: { teachingPractice: { mode: "teaching", openQuestion } },
          },
        ],
      },
      (model) => model as never
    );
    assert.equal(conversation.messages[0]?.teachingPractice?.openQuestion?.id, "probe-1");
  });
  it("builds the structured answer the server grades, dropping confidence on I don't know", () => {
    assert.deepEqual(
      toQuestionAnswerSubmission({
        card: openQuestion,
        selectedValues: ["stack"],
        confidence: 70,
        dontKnow: false,
      }),
      { questionId: "probe-1", kind: "probe", values: ["stack"], confidence: 70 }
    );
    assert.deepEqual(
      toQuestionAnswerSubmission({ card: openQuestion, confidence: 0, dontKnow: true }),
      { questionId: "probe-1", kind: "probe", dontKnow: true, values: [] }
    );
  });

  it("finds the server's reveal for a question on a later message", () => {
    const reveal = {
      id: "probe-1",
      correct: true,
      dontKnow: false,
      correctAnswer: "Stack",
      explanation: "LIFO.",
    };
    const messages = [
      {
        id: "a1",
        role: "assistant" as const,
        content: "q",
        teachingPractice: { mode: "teaching" as const, openQuestion },
      },
      { id: "u1", role: "user" as const, content: "My answer: Stack" },
      {
        id: "a2",
        role: "assistant" as const,
        content: "Right.",
        teachingPractice: { mode: "teaching" as const, answeredQuestion: reveal },
      },
    ];
    assert.deepEqual(findAnsweredQuestionReveal(messages, "probe-1"), reveal);
    assert.equal(findAnsweredQuestionReveal(messages, "other"), undefined);
  });
  it("reads the mode from the latest reply that reported one", () => {
    const messages = [
      {
        id: "a1",
        role: "assistant" as const,
        content: "q",
        teachingPractice: { mode: "teaching" as const },
      },
      { id: "u1", role: "user" as const, content: "bye" },
      {
        id: "a2",
        role: "assistant" as const,
        content: "ok",
        teachingPractice: { mode: "default" as const },
      },
      { id: "a3", role: "assistant" as const, content: "plain" },
    ];
    assert.equal(latestTeachingPracticeMetadata(messages)?.mode, "default");
    assert.equal(latestTeachingPracticeMetadata(messages.slice(0, 2))?.mode, "teaching");
    assert.equal(latestTeachingPracticeMetadata([]), undefined);
  });

  it("shows PracticeProblemCard only on the message where activeProblem.id first appears", () => {
    const activeProblem = {
      id: "prob-1",
      statement: "Reverse a linked list.",
      mode: "recall" as const,
      posedAt: 1,
    };
    const nextProblem = {
      id: "prob-2",
      statement: "Detect a cycle.",
      mode: "composition" as const,
      posedAt: 2,
    };
    const messages = [
      {
        id: "a1",
        role: "assistant" as const,
        content: "Problem 1",
        teachingPractice: { mode: "practice" as const, activeProblem },
      },
      { id: "u1", role: "user" as const, content: "Here is my attempt" },
      {
        id: "a2",
        role: "assistant" as const,
        content: "Hint",
        teachingPractice: { mode: "practice" as const, activeProblem },
      },
      {
        id: "a3",
        role: "assistant" as const,
        content: "Problem 2",
        teachingPractice: { mode: "practice" as const, activeProblem: nextProblem },
      },
    ];
    assert.equal(introducesActiveProblem(messages, 0), true);
    assert.equal(introducesActiveProblem(messages, 1), false);
    assert.equal(introducesActiveProblem(messages, 2), false);
    assert.equal(introducesActiveProblem(messages, 3), true);
  });

  it("shows ConcludeSolutionCard only on the message where lastConcludedProblem.problemId first appears", () => {
    const concluded1 = {
      problemId: "prob-1",
      outcome: "solved" as const,
      verdict: "correct",
      rung: null,
      missClass: null,
      retest: false,
      modelSolution: "Use three pointers.",
      statement: "Reverse a linked list.",
      concludedAt: 1,
    };
    const concluded2 = {
      ...concluded1,
      problemId: "prob-2",
      statement: "Detect a cycle.",
    };
    const messages = [
      {
        id: "a1",
        role: "assistant" as const,
        content: "Concluded 1",
        teachingPractice: { mode: "practice" as const, lastConcludedProblem: concluded1 },
      },
      { id: "u1", role: "user" as const, content: "Why?" },
      {
        id: "a2",
        role: "assistant" as const,
        content: "Explanation",
        teachingPractice: { mode: "practice" as const, lastConcludedProblem: concluded1 },
      },
      {
        id: "a3",
        role: "assistant" as const,
        content: "Concluded 2",
        teachingPractice: { mode: "practice" as const, lastConcludedProblem: concluded2 },
      },
    ];
    assert.equal(introducesConcludedProblem(messages, 0), true);
    assert.equal(introducesConcludedProblem(messages, 1), false);
    assert.equal(introducesConcludedProblem(messages, 2), false);
    assert.equal(introducesConcludedProblem(messages, 3), true);
  });

  it("formats and builds structured practice attempt submissions", () => {
    assert.equal(
      formatPracticeAttemptMessage({
        problemId: "prob-1",
        text: "  use a hashmap  ",
        dontKnow: false,
      }),
      "My attempt: use a hashmap"
    );
    assert.equal(
      formatPracticeAttemptMessage({
        problemId: "prob-1",
        text: "",
        dontKnow: true,
      }),
      "I'm stuck — can I get a hint?"
    );
    assert.deepEqual(
      toPracticeAttemptSubmission({
        problemId: "prob-1",
        text: "  use a hashmap  ",
        dontKnow: false,
      }),
      { problemId: "prob-1", text: "use a hashmap" }
    );
    assert.deepEqual(
      toPracticeAttemptSubmission({
        problemId: "prob-1",
        text: "ignored",
        dontKnow: true,
      }),
      { problemId: "prob-1", dontKnow: true }
    );
  });
});
