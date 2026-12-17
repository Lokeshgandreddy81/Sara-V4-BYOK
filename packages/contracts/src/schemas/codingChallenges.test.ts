import test from "node:test";
import assert from "node:assert/strict";
import {
  CodingChallengeMetadataSchema,
  CodingChallengeSchema,
  CodingGradeResultSchema,
  CodingSlashCommandPayloadSchema,
  CodingSubmissionSchema,
  CodingTestResultSchema,
  GradeCodingSubmissionInputSchema,
  PoseCodingChallengeInputSchema,
  isCodingAnswerReady,
  normalizeCodingLineEndings,
  readCodingTestResult,
  readCodingTests,
} from "../browser.js";

test("CodingTestResultSchema enforces LearnHarness exitCode invariants", () => {
  const passed = CodingTestResultSchema.parse({
    status: "passed",
    exitCode: 0,
    stdout: "ok\n",
    stderr: "",
    stdoutTruncated: false,
    stderrTruncated: false,
  });
  assert.equal(passed.status, "passed");
  assert.deepEqual(readCodingTestResult(passed), passed);

  assert.equal(
    CodingTestResultSchema.safeParse({
      status: "passed",
      exitCode: 1,
      stdout: "",
      stderr: "",
      stdoutTruncated: false,
      stderrTruncated: false,
    }).success,
    false
  );

  assert.equal(
    CodingTestResultSchema.safeParse({
      status: "failed",
      exitCode: 0,
      stdout: "",
      stderr: "",
      stdoutTruncated: false,
      stderrTruncated: false,
    }).success,
    false
  );

  assert.equal(readCodingTestResult({ status: "failed", exitCode: null }), null);
});

test("CodingChallengeSchema and PoseCodingChallengeInputSchema require tests or testCases and non-empty referenceSolution", () => {
  const challenge = CodingChallengeSchema.parse({
    id: "two-sum",
    title: "Two Sum",
    prompt: "Return indices of the two numbers that add up to target.",
    language: "javascript",
    starterCode: "function twoSum(nums, target) {\n  // TODO\n}",
    testCases: [
      {
        id: "t1",
        name: "basic pair",
        assertionCode: "assertEqual(twoSum([2, 7, 11, 15], 9), [0, 1]);",
      },
      {
        id: "t2",
        name: "hidden negative pair",
        assertionCode: "assertEqual(twoSum([-3, 4, 3, 90], 0), [0, 2]);",
        hidden: true,
      },
    ],
    hints: ["Try a hash map from value to index."],
    referenceSolution: "```js\nfunction twoSum(nums, target) {}\n```",
    createdAt: 1_700_000_000_000,
  });
  assert.equal(challenge.testCases.length, 2);

  assert.equal(
    PoseCodingChallengeInputSchema.safeParse({
      title: "Empty tests",
      prompt: "No tests provided",
      language: "javascript",
      testCases: [],
      referenceSolution: "```js\n1\n```",
    }).success,
    false
  );

  assert.equal(
    PoseCodingChallengeInputSchema.safeParse({
      title: "Blank solution",
      prompt: "Prompt",
      language: "javascript",
      testCases: [{ id: "t1", name: "case", assertionCode: "true" }],
      referenceSolution: "   \n  ",
    }).success,
    false
  );
});

test("CodingSubmissionSchema, GradeCodingSubmissionInputSchema, and CodingGradeResultSchema validate strictly", () => {
  const submission = CodingSubmissionSchema.parse({
    challengeId: "two-sum",
    code: "function twoSum() { return [0, 1]; }",
    thinking: "Using a Map for O(n) lookup.",
  });
  assert.equal(submission.challengeId, "two-sum");

  assert.equal(
    GradeCodingSubmissionInputSchema.safeParse({
      challengeId: "two-sum",
      code: "   \t\n ",
    }).success,
    false
  );

  const grade = CodingGradeResultSchema.parse({
    challengeId: "two-sum",
    passed: true,
    passedCount: 2,
    totalCount: 2,
    testResult: {
      status: "passed",
      exitCode: 0,
      stdout: "",
      stderr: "",
      stdoutTruncated: false,
      stderrTruncated: false,
    },
    caseResults: [
      { id: "t1", name: "basic pair", passed: true },
      { id: "t2", name: "hidden pair", passed: true, hidden: true },
    ],
    diagnostics: [],
    solutionRevealed: true,
    referenceSolution: "```js\n// solution\n```",
    attemptNumber: 1,
  });
  assert.equal(grade.passed, true);
});

test("CodingSlashCommandPayloadSchema, CodingChallengeMetadataSchema, and LearnHarness helpers work as expected", () => {
  assert.deepEqual(
    CodingSlashCommandPayloadSchema.parse({ command: "coding", topic: "binary search" }),
    { command: "coding", topic: "binary search" }
  );

  const meta = CodingChallengeMetadataSchema.parse({
    mode: "coding",
    activeChallengeId: "bs-1",
    topic: "binary search",
    language: "typescript",
    passedCount: 1,
    totalCount: 3,
    solutionRevealed: false,
  });
  assert.equal(meta.mode, "coding");

  assert.equal(isCodingAnswerReady("  \n\t "), false);
  assert.equal(isCodingAnswerReady("  x  "), true);
  assert.equal(normalizeCodingLineEndings("a\r\nb\rc\n"), "a\nb\nc\n");

  const recipe = readCodingTests({
    tests: { program: "node", args: ["-"], code: "process.exit(0)" },
  });
  assert.equal(recipe.program, "node");
  assert.throws(() => readCodingTests({ tests: { program: " ", args: [], code: "x" } }));
});
