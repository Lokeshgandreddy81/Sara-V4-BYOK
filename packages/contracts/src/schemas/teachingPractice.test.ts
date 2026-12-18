import assert from "node:assert/strict";
import test from "node:test";
import {
  ChatModeSchema,
  ConcludeInputSchema,
  DiagnoseVerdictInputSchema,
  ExplainInputSchema,
  PlanInitInputSchema,
  ProbeDoneInputSchema,
  ProbeInputSchema,
  ProblemInputSchema,
  QuestionRoleSchema,
  QuizInputSchema,
  RecallInputSchema,
  SlashCommandPayloadSchema,
  TeachingPhaseSchema,
  TeachingPracticeMetadataSchema,
  TeachingPracticeSessionStateSchema,
  parseOptionsIfString,
  questionNeedsReveal,
  quizInputProblems,
} from "./teachingPractice.js";

test("core mode, phase, role, and slash command schemas validate valid values", () => {
  assert.equal(ChatModeSchema.parse("default"), "default");
  assert.equal(ChatModeSchema.parse("teaching"), "teaching");
  assert.equal(ChatModeSchema.parse("practice"), "practice");
  assert.throws(() => ChatModeSchema.parse("tutor"));

  assert.equal(TeachingPhaseSchema.parse("prober"), "prober");
  assert.equal(TeachingPhaseSchema.parse("teacher"), "teacher");
  assert.throws(() => TeachingPhaseSchema.parse("practice"));

  assert.equal(QuestionRoleSchema.parse("predict"), "predict");
  assert.equal(QuestionRoleSchema.parse("check"), "check");
  assert.throws(() => QuestionRoleSchema.parse("probe"));

  const parsed = SlashCommandPayloadSchema.parse({
    command: "teaching",
    mode: "teaching",
    topic: "Chain Rule",
    rawInput: "/teaching Chain Rule",
  });
  assert.equal(parsed.topic, "Chain Rule");
});

test("ProbeInputSchema enforces option sanity and forbids role/nodeId/description", () => {
  const valid = ProbeInputSchema.safeParse({
    question: "What is the derivative of sin(2x)?",
    options: [
      { label: "2 cos(2x)", value: "a" },
      { label: "cos(2x)", value: "b" },
    ],
    explanation: "Apply the chain rule with inner derivative 2.",
    correctAnswer: "a",
  });
  assert.equal(valid.success, true);

  // Rejects description on quiz options (learnharness owner ruling)
  const withDescription = ProbeInputSchema.safeParse({
    question: "Q",
    options: [
      { label: "A", value: "a", description: "almost right" },
      { label: "B", value: "b" },
    ],
    explanation: "E",
    correctAnswer: "a",
  });
  assert.equal(withDescription.success, false);

  // Rejects role or nodeId on probe
  const withNodeId = ProbeInputSchema.safeParse({
    nodeId: "chain-rule",
    question: "Q",
    options: [
      { label: "A", value: "a" },
      { label: "B", value: "b" },
    ],
    explanation: "E",
    correctAnswer: "a",
  });
  assert.equal(withNodeId.success, false);
});

test("QuizInputSchema and ExplainInputSchema require role and nodeId", () => {
  const missingRole = QuizInputSchema.safeParse({
    nodeId: "chain-rule",
    question: "Q",
    options: [
      { label: "A", value: "a" },
      { label: "B", value: "b" },
    ],
    explanation: "E",
    correctAnswer: "a",
  });
  assert.equal(missingRole.success, false);

  const validQuiz = QuizInputSchema.safeParse({
    role: "predict",
    nodeId: "chain-rule",
    question: "Q",
    options: [
      { label: "A", value: "a" },
      { label: "B", value: "b" },
    ],
    explanation: "E",
    correctAnswer: "a",
  });
  assert.equal(validQuiz.success, true);

  const missingExplainRole = ExplainInputSchema.safeParse({
    nodeId: "chain-rule",
    question: "Explain the chain rule.",
    correctAnswer: "Multiply outer derivative evaluated at inner by inner derivative.",
  });
  assert.equal(missingExplainRole.success, false);

  const validExplain = ExplainInputSchema.safeParse({
    role: "check",
    nodeId: "chain-rule",
    question: "Explain the chain rule.",
    correctAnswer: "Multiply outer derivative evaluated at inner by inner derivative.",
  });
  assert.equal(validExplain.success, true);

  const validRecall = RecallInputSchema.safeParse({
    question: "Explain limits.",
    correctAnswer: "A limit describes the value a function approaches as input approaches a point.",
  });
  assert.equal(validRecall.success, true);
});

test("quizInputProblems catches duplicate values, missing matches, and multi-answer without multiSelect", () => {
  const duplicateProblems = quizInputProblems({
    options: [
      { label: "A", value: "same" },
      { label: "B", value: "same" },
    ],
    correctAnswer: "same",
  });
  assert.ok(duplicateProblems.some((p) => p.includes("distinct")));

  const mismatchProblems = quizInputProblems({
    options: [
      { label: "A", value: "a" },
      { label: "B", value: "b" },
    ],
    correctAnswer: "c",
  });
  assert.ok(mismatchProblems.some((p) => p.includes("does not match")));

  const multiWithoutFlag = quizInputProblems({
    options: [
      { label: "A", value: "a" },
      { label: "B", value: "b" },
    ],
    correctAnswer: ["a", "b"],
    multiSelect: false,
  });
  assert.ok(multiWithoutFlag.some((p) => p.includes("multiSelect")));

  const multiWithFlag = quizInputProblems({
    options: [
      { label: "A", value: "a" },
      { label: "B", value: "b" },
    ],
    correctAnswer: ["a", "b"],
    multiSelect: true,
  });
  assert.equal(multiWithFlag.length, 0);
});

test("ProbeDoneInputSchema, PlanInitInputSchema, ProblemInputSchema, and ConcludeInputSchema validate strictly", () => {
  assert.equal(
    ProbeDoneInputSchema.safeParse({
      assessment: {
        strands: [{ strand: "derivatives", assessment: "Knows power rule, shaky on chain rule." }],
        summary: "Start with composite functions.",
      },
    }).success,
    true
  );
  assert.equal(ProbeDoneInputSchema.safeParse({ assessment: { strands: [] } }).success, false);

  assert.equal(
    PlanInitInputSchema.safeParse({ mermaid: "graph TD\n  a[A] --> b[B]" }).success,
    true
  );

  // Problem requires modelSolution committed before posing
  assert.equal(
    ProblemInputSchema.safeParse({
      statement: "Differentiate sin(3x^2).",
      mode: "composition",
      modelSolution: "6x cos(3x^2)",
    }).success,
    true
  );
  assert.equal(
    ProblemInputSchema.safeParse({
      statement: "Differentiate sin(3x^2).",
      mode: "composition",
      modelSolution: "   ",
    }).success,
    false
  );

  assert.equal(
    ConcludeInputSchema.safeParse({
      outcome: "solved",
      verdict: "Cleanly applied the chain rule.",
      rung: null,
      missClass: null,
      retest: false,
    }).success,
    true
  );
  assert.equal(
    ConcludeInputSchema.safeParse({
      outcome: "solvedWithHints",
      verdict: "Needed cue to spot inner function.",
      rung: "R2",
      missClass: "cue",
      retest: true,
    }).success,
    true
  );
});

test("questionNeedsReveal and parseOptionsIfString match learnharness rules", () => {
  // Predict arrives open (never collapsed); check collapses in teacher phase
  assert.equal(questionNeedsReveal("quiz", { role: "predict" }, "teacher"), false);
  assert.equal(questionNeedsReveal("explain", { role: "predict" }, "teacher"), false);
  assert.equal(questionNeedsReveal("quiz", { role: "check" }, "teacher"), true);
  assert.equal(questionNeedsReveal("explain", { role: "check" }, "teacher"), true);
  assert.equal(questionNeedsReveal("probe", {}, "prober"), false);
  assert.equal(questionNeedsReveal("recall", {}, "prober"), false);

  const parsed = parseOptionsIfString('[{"label":"A","value":"a"},{"label":"B","value":"b"}]');
  assert.equal(Array.isArray(parsed), true);
  assert.equal(parseOptionsIfString("not-json"), "not-json");
});

test("/diagnose is a chat mode and a slash command", () => {
  assert.equal(ChatModeSchema.parse("diagnose"), "diagnose");
  const payload = SlashCommandPayloadSchema.parse({
    command: "diagnose",
    mode: "diagnose",
    topic: "React hooks",
    rawInput: "/diagnose React hooks",
  });
  assert.equal(payload.mode, "diagnose");
});

test("diagnose_verdict input requires a gap and a next step and rejects extra keys", () => {
  const valid = {
    verified: ["JavaScript closures"],
    gap: "useEffect dependency arrays",
    nextStep: "Start with how React compares dependencies between renders.",
  };
  assert.equal(DiagnoseVerdictInputSchema.safeParse(valid).success, true);
  assert.equal(DiagnoseVerdictInputSchema.safeParse({ ...valid, verified: [] }).success, true);
  assert.equal(DiagnoseVerdictInputSchema.safeParse({ ...valid, gap: "  " }).success, false);
  assert.equal(DiagnoseVerdictInputSchema.safeParse({ ...valid, nextStep: "" }).success, false);
  assert.equal(
    DiagnoseVerdictInputSchema.safeParse({ ...valid, correctAnswer: "leak" }).success,
    false
  );
});

test("diagnostic state survives a persistence round trip; metadata rejects answer keys", () => {
  const state = {
    conversationId: "conv-1",
    mode: "diagnose",
    teachingPhase: "prober",
    probeDone: false,
    visitedPlanNodeIds: [],
    activeProblem: null,
    concludePaused: false,
    lastConcludedProblem: null,
    hasOpenQuestion: false,
    diagnostic: {
      roadmapLookedUp: true,
      anchor: { roadmapId: "react", nodeId: "hooks", nodeTitle: "Hooks", stageContext: "Core" },
      posedCount: 2,
      checks: [
        { questionId: "probe-1", question: "Q1", correct: true, dontKnow: false },
        { questionId: "recall-2", question: "Q2", correct: null, dontKnow: false },
      ],
    },
    updatedAt: 1,
  };
  const parsed = TeachingPracticeSessionStateSchema.parse(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(parsed.diagnostic, state.diagnostic);

  const metadata = { mode: "diagnose", diagnostic: { asked: 1, answered: 0, maxQuestions: 3 } };
  assert.equal(TeachingPracticeMetadataSchema.safeParse(metadata).success, true);
  assert.equal(
    TeachingPracticeMetadataSchema.safeParse({
      ...metadata,
      diagnostic: { ...metadata.diagnostic, checks: [] },
    }).success,
    false
  );
});
