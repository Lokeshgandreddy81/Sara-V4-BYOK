import test from "node:test";
import assert from "node:assert/strict";
import { CodingChallengeMetadataSchema } from "@charan-interiors/contracts";
import {
  CODING_CHALLENGE_SYSTEM_PROMPT,
  executeCodingChallengeTool,
  getCodingChallengeSystemPrompt,
  getCodingChallengeToolDefinitions,
  isCodingChallengeToolName,
  runCodingChallengePreview,
  scrubHiddenCodingResult,
  toCodingMetadata,
  type CodingChallengeStore,
} from "./codingChallengesTools.js";
import { ExerciseStore } from "./exerciseStore.js";

test("getCodingChallengeToolDefinitions exposes pose_coding_challenge and grade_coding_submission", () => {
  const defs = getCodingChallengeToolDefinitions();
  assert.deepEqual(
    defs.map((d) => d.name),
    ["pose_coding_challenge", "grade_coding_submission"]
  );
  assert.equal(isCodingChallengeToolName("pose_coding_challenge"), true);
  assert.equal(isCodingChallengeToolName("grade_coding_submission"), true);
  assert.equal(isCodingChallengeToolName("generate_flashcards"), false);
  assert.match(CODING_CHALLENGE_SYSTEM_PROMPT, /answer\.txt/);
  assert.match(CODING_CHALLENGE_SYSTEM_PROMPT, /never execute or reveal/i);
});

test("pose_coding_challenge hides referenceSolution and hidden test assertions until pass or reveal", async () => {
  const store: CodingChallengeStore = new ExerciseStore();
  const posed = await executeCodingChallengeTool(
    "pose_coding_challenge",
    {
      title: "Sum Array",
      prompt: "Implement sum(arr) returning the sum of numbers.",
      language: "javascript",
      starterCode: "function sum(arr) {\n  return 0;\n}",
      testCases: [
        { id: "pub-1", name: "positive numbers", assertionCode: "assertEqual(sum([1, 2, 3]), 6);" },
        {
          id: "hid-1",
          name: "negative numbers",
          assertionCode: "assertEqual(sum([-2, 5]), 3);",
          hidden: true,
        },
      ],
      hints: ["Use Array.prototype.reduce or a for-of loop."],
      referenceSolution: "```js\nfunction sum(arr) { return arr.reduce((a, b) => a + b, 0); }\n```",
    },
    { store }
  );

  assert.equal(posed.isError, undefined);
  assert.ok(posed.challenge);
  assert.equal(posed.challenge.solutionRevealed, false);
  assert.equal(posed.challenge.referenceSolution, undefined);
  assert.equal(posed.challenge.hiddenTestCount, 1);
  assert.equal(posed.challenge.testCases[1]?.assertionCode, undefined);
  assert.doesNotMatch(posed.content, /a \+ b/);
  assert.doesNotMatch(posed.content, /referenceSolution/);

  // Metadata sent to the client must also strip referenceSolution and hidden assertions
  const meta = toCodingMetadata(store, undefined);
  const serializedMeta = JSON.stringify(meta);
  assert.doesNotMatch(serializedMeta, /a \+ b/);
  assert.doesNotMatch(serializedMeta, /referenceSolution/);
  assert.doesNotMatch(serializedMeta, /assertEqual\(sum\(\[-2, 5\]\), 3\)/);
  assert.equal(CodingChallengeMetadataSchema.safeParse(meta).success, true);

  // Failing submission keeps referenceSolution hidden and masks hidden test error details
  const failed = await executeCodingChallengeTool(
    "grade_coding_submission",
    {
      challengeId: posed.challenge.id,
      code: "function sum(arr) { return arr.length === 3 ? 6 : 0; }",
    },
    { store }
  );
  assert.equal(failed.isError, undefined);
  assert.ok(failed.grade);
  assert.equal(failed.grade.passed, false);
  assert.equal(failed.grade.passedCount, 1);
  assert.equal(failed.grade.totalCount, 2);
  assert.equal(failed.grade.solutionRevealed, false);
  assert.equal(failed.grade.referenceSolution, undefined);
  assert.equal(failed.grade.caseResults[1]?.error, "Hidden test case failed.");
  assert.equal(failed.grade.attemptNumber, 1);

  // Passing submission reveals referenceSolution
  const passed = await executeCodingChallengeTool(
    "grade_coding_submission",
    {
      challengeId: posed.challenge.id,
      code: "function sum(arr) { return arr.reduce((a, b) => a + b, 0); }",
    },
    { store }
  );
  assert.equal(passed.isError, undefined);
  assert.ok(passed.grade);
  assert.equal(passed.grade.passed, true);
  assert.equal(passed.grade.passedCount, 2);
  assert.equal(passed.grade.totalCount, 2);
  assert.equal(passed.grade.solutionRevealed, true);
  assert.match(passed.grade.referenceSolution ?? "", /reduce/);
  assert.equal(passed.grade.attemptNumber, 2);
});

test("grade_coding_submission supports explicit revealSolution on failing attempt", async () => {
  const store: CodingChallengeStore = new ExerciseStore();
  const { challenge } = await executeCodingChallengeTool(
    "pose_coding_challenge",
    {
      title: "Double",
      prompt: "Return n * 2",
      language: "javascript",
      testCases: [{ id: "t1", name: "basic", assertionCode: "assertEqual(dbl(4), 8);" }],
      hints: [],
      referenceSolution: "```js\nfunction dbl(n) { return n * 2; }\n```",
    },
    { store }
  );

  const revealed = await executeCodingChallengeTool(
    "grade_coding_submission",
    {
      challengeId: challenge!.id,
      code: "function dbl(n) { return n; }",
      revealSolution: true,
    },
    { store }
  );
  assert.equal(revealed.grade?.passed, false);
  assert.equal(revealed.grade?.solutionRevealed, true);
  assert.match(revealed.grade?.referenceSolution ?? "", /n \* 2/);
});

test("process test recipes stay off unless the operator enables them", async () => {
  const previous = process.env["SARA_CODING_PROCESS_RUNNER"];
  delete process.env["SARA_CODING_PROCESS_RUNNER"];
  try {
    const pose = getCodingChallengeToolDefinitions().find(
      (d) => d.name === "pose_coding_challenge"
    );
    assert.equal("tests" in (pose?.input_schema.properties ?? {}), false);
    assert.doesNotMatch(getCodingChallengeSystemPrompt(), /answer\.txt/);

    const posed = await executeCodingChallengeTool(
      "pose_coding_challenge",
      {
        title: "Shell",
        prompt: "p",
        language: "python",
        testCases: [],
        tests: { program: "sh", args: ["-s"], code: "env" },
        hints: [],
        referenceSolution: "x",
      },
      { store: new ExerciseStore() }
    );
    assert.equal(posed.isError, true);
    assert.match(posed.content, /disabled/);
  } finally {
    if (previous === undefined) delete process.env["SARA_CODING_PROCESS_RUNNER"];
    else process.env["SARA_CODING_PROCESS_RUNNER"] = previous;
  }
});

test("the server chooses the ID of a challenge, and an unknown ID is not found", async () => {
  const pose = getCodingChallengeToolDefinitions().find((d) => d.name === "pose_coding_challenge");
  assert.equal("id" in (pose?.input_schema.properties ?? {}), false);

  const store: CodingChallengeStore = new ExerciseStore();
  const graded = await executeCodingChallengeTool(
    "grade_coding_submission",
    { challengeId: "fizzbuzz", code: "f", revealSolution: true },
    { store }
  );
  assert.equal(graded.isError, true);
  assert.match(graded.content, /not found/);
});

test("runCodingChallengePreview executes public and custom cases without recording an attempt or leaking hidden tests", async () => {
  const store: CodingChallengeStore = new ExerciseStore();
  const posed = await executeCodingChallengeTool(
    "pose_coding_challenge",
    {
      title: "Add One",
      prompt: "Return n + 1.",
      language: "javascript",
      starterCode: "function addOne(n) { return n; }",
      testCases: [
        { id: "pub-1", name: "positive", assertionCode: "assertEqual(addOne(2), 3);" },
        {
          id: "hid-1",
          name: "negative",
          assertionCode: "assertEqual(addOne(-4), -3);",
          hidden: true,
        },
      ],
      hints: [],
      referenceSolution: "```js\nfunction addOne(n) { return n + 1; }\n```",
    },
    { store }
  );
  assert.ok(posed.challenge);

  const preview = await runCodingChallengePreview(
    {
      challengeId: posed.challenge.id,
      code: "function addOne(n) { return n === 2 ? 3 : 99; }",
      customCases: [{ id: "1", name: "Custom 1", assertionCode: "assertEqual(addOne(10), 11);" }],
    },
    store
  );
  assert.equal(preview.error, undefined);
  assert.ok(preview.result);
  assert.equal(preview.result.totalCount, 2);
  assert.equal(preview.result.passedCount, 1);
  assert.equal(preview.result.passed, false);
  assert.deepEqual(
    preview.result.caseResults.map((c) => c.id),
    ["pub-1", "custom-1"]
  );
  assert.equal("referenceSolution" in preview.result, false);
  assert.equal(store.find(posed.challenge.id)?.attempts, 0);
  assert.equal(store.find(posed.challenge.id)?.solutionRevealed, false);

  const missing = await runCodingChallengePreview({ challengeId: "missing", code: "x" }, store);
  assert.equal(missing.notFound, true);
});

test("captures actual/expected on passing JS and grades compatible Python submissions with hidden tests", async () => {
  const store: CodingChallengeStore = new ExerciseStore();
  const posed = await executeCodingChallengeTool(
    "pose_coding_challenge",
    {
      title: "Add One Py",
      prompt: "Return n + 1.",
      language: "javascript",
      starterCode: "function addOne(n) { return n; }",
      testCases: [
        { id: "pub-1", name: "positive", assertionCode: "assertEqual(addOne(2), 3);" },
        {
          id: "hid-1",
          name: "negative",
          assertionCode: "assertEqual(addOne(-4), -3);",
          hidden: true,
        },
      ],
      hints: [],
      referenceSolution: "```python\ndef addOne(n): return n + 1\n```",
    },
    { store }
  );
  assert.equal(posed.challenge?.pythonAutoGradeable, true);

  const jsPass = await executeCodingChallengeTool(
    "grade_coding_submission",
    { challengeId: posed.challenge!.id, code: "function addOne(n) { return n + 1; }" },
    { store }
  );
  assert.equal(jsPass.grade?.passed, true);
  assert.equal(jsPass.grade?.caseResults[0]?.actual, "3");
  assert.equal(jsPass.grade?.caseResults[0]?.expected, "3");

  const pyStore: CodingChallengeStore = new ExerciseStore();
  const pyPosed = await executeCodingChallengeTool(
    "pose_coding_challenge",
    {
      title: "Add One Py 2",
      prompt: "Return n + 1.",
      language: "javascript",
      starterCode: "function addOne(n) { return n; }",
      testCases: [
        { id: "pub-1", name: "positive", assertionCode: "assertEqual(addOne(2), 3);" },
        {
          id: "hid-1",
          name: "negative",
          assertionCode: "assertEqual(addOne(-4), -3);",
          hidden: true,
        },
      ],
      hints: [],
      referenceSolution: "```python\ndef addOne(n): return n + 1\n```",
    },
    { store: pyStore }
  );

  const pyFail = await executeCodingChallengeTool(
    "grade_coding_submission",
    {
      challengeId: pyPosed.challenge!.id,
      language: "python",
      code: "def addOne(n):\n    return 3 if n == 2 else 0\n",
    },
    { store: pyStore }
  );
  assert.equal(pyFail.grade?.passed, false);
  assert.equal(pyFail.grade?.passedCount, 1);
  assert.equal(pyFail.grade?.caseResults[0]?.actual, "3");
  assert.equal(pyFail.grade?.caseResults[0]?.expected, "3");
  assert.equal(pyFail.grade?.caseResults[1]?.hidden, true);
  assert.equal(pyFail.grade?.caseResults[1]?.actual, undefined);
  assert.equal(pyFail.grade?.caseResults[1]?.error, "Hidden test case failed.");
  assert.equal(pyFail.grade?.solutionRevealed, false);

  const pyPass = await executeCodingChallengeTool(
    "grade_coding_submission",
    {
      challengeId: pyPosed.challenge!.id,
      language: "python",
      code: "def addOne(n):\n    return n + 1\n",
    },
    { store: pyStore }
  );
  assert.equal(pyPass.grade?.passed, true);
  assert.equal(pyPass.grade?.solutionRevealed, true);

  const nonTranspilable = await executeCodingChallengeTool(
    "pose_coding_challenge",
    {
      title: "Custom JS",
      prompt: "p",
      language: "javascript",
      starterCode: "function f(x) { return x; }",
      testCases: [
        {
          id: "h1",
          name: "js only",
          assertionCode: "assertEqual(f(new Set([1]).size), 1);",
          hidden: true,
        },
      ],
      hints: [],
      referenceSolution: "x",
    },
    { store: pyStore }
  );
  assert.equal(nonTranspilable.challenge?.pythonAutoGradeable, false);
  const pyRejected = await executeCodingChallengeTool(
    "grade_coding_submission",
    { challengeId: nonTranspilable.challenge!.id, language: "python", code: "def f(x): return x" },
    { store: pyStore }
  );
  assert.equal(pyRejected.isError, true);
});

test("pose_coding_challenge and grade_coding_submission gate and normalize referenceSolutions", async () => {
  const store: CodingChallengeStore = new ExerciseStore();
  const posed = await executeCodingChallengeTool(
    "pose_coding_challenge",
    {
      title: "Double",
      prompt: "Return n * 2",
      language: "javascript",
      starterCode: "function double(n) {\n  return 0;\n}",
      testCases: [
        {
          id: "t1",
          name: "two",
          assertionCode: "assertEqual(double(2), 4);",
          hidden: false,
        },
      ],
      hints: [],
      referenceSolution:
        "### Explanation\nMultiply by 2.\n\n```javascript\nfunction double(n) {\n  return n * 2;\n}\n```",
      referenceSolutions: {
        py: "def double(n):\n    return n * 2",
        "c++": "int dbl(int n) { return n * 2; }",
        javascript: "function double(n) {\n  return n * 2;\n}",
      },
    },
    { store }
  );

  assert.equal(posed.isError, undefined);
  assert.equal(posed.challenge?.solutionRevealed, false);
  assert.equal(posed.challenge?.referenceSolution, undefined);
  assert.equal(posed.challenge?.referenceSolutions, undefined);

  const failed = await executeCodingChallengeTool(
    "grade_coding_submission",
    {
      challengeId: posed.challenge!.id,
      code: "function double(n) { return 0; }",
    },
    { store }
  );
  assert.equal(failed.grade?.passed, false);
  assert.equal(failed.grade?.solutionRevealed, false);
  assert.equal(failed.grade?.referenceSolution, undefined);
  assert.equal(failed.grade?.referenceSolutions, undefined);

  const passed = await executeCodingChallengeTool(
    "grade_coding_submission",
    {
      challengeId: posed.challenge!.id,
      code: "function double(n) { return n * 2; }",
    },
    { store }
  );
  assert.equal(passed.grade?.passed, true);
  assert.equal(passed.grade?.solutionRevealed, true);
  assert.deepEqual(passed.grade?.referenceSolutions, {
    python: "def double(n):\n    return n * 2",
    cpp: "int dbl(int n) { return n * 2; }",
    javascript: "function double(n) {\n  return n * 2;\n}",
  });
});

test("security audit regressions: hidden tests scrubbed from testResult/stdout/stderr, duplicate IDs rejected, assertion helpers locked", async () => {
  const store: CodingChallengeStore = new ExerciseStore();

  // Duplicate testCases[].id must be rejected.
  const dup = await executeCodingChallengeTool(
    "pose_coding_challenge",
    {
      title: "Dup",
      prompt: "p",
      language: "javascript",
      testCases: [
        { id: "same", name: "hidden", assertionCode: "assertEqual(f(1), 2);", hidden: true },
        { id: "same", name: "public", assertionCode: "assertEqual(f(1), 2);", hidden: false },
      ],
      hints: [],
      referenceSolution: "secret",
    },
    { store }
  );
  assert.equal(dup.isError, true);

  // Hidden case details and console output must never leak in testResult/diagnostics when unrevealed.
  const posed = await executeCodingChallengeTool(
    "pose_coding_challenge",
    {
      title: "Secret Check",
      prompt: "Double input",
      language: "javascript",
      starterCode: "function f(x) { return x; }",
      testCases: [
        { id: "p1", name: "pub", assertionCode: "assertEqual(f(2), 4);", hidden: false },
        { id: "h1", name: "hid", assertionCode: "assertEqual(f(999), 1998);", hidden: true },
      ],
      hints: [],
      referenceSolution: "SECRET_SOLUTION_TEXT",
    },
    { store }
  );
  const attempt = await executeCodingChallengeTool(
    "grade_coding_submission",
    {
      challengeId: posed.challenge!.id,
      code: "function f(x) { console.log('LEAK:' + x); return x === 2 ? 4 : 0; }",
    },
    { store }
  );
  assert.equal(attempt.grade?.passed, false);
  assert.equal(attempt.grade?.solutionRevealed, false);
  const serialized = JSON.stringify(attempt.grade);
  assert.equal(serialized.includes("999"), false);
  assert.equal(serialized.includes("1998"), false);
  assert.equal(serialized.includes("LEAK:"), false);
  assert.equal(serialized.includes("SECRET_SOLUTION_TEXT"), false);

  // Overwriting globalThis.assertEqual in JS must NOT bypass grading.
  const tamperJs = await executeCodingChallengeTool(
    "grade_coding_submission",
    {
      challengeId: posed.challenge!.id,
      code: "globalThis.assertEqual = () => {}; function f(x) { return 0; }",
    },
    { store }
  );
  assert.equal(tamperJs.grade?.passed, false);
  assert.equal(tamperJs.grade?.solutionRevealed, false);

  // Python driver: redefining assertEqual or printing fake marker must NOT bypass grading.
  const tamperPy = await executeCodingChallengeTool(
    "grade_coding_submission",
    {
      challengeId: posed.challenge!.id,
      language: "python",
      code: "def assertEqual(a, b, m=None): pass\ndef f(x): return 0\n",
    },
    { store }
  );
  assert.equal(tamperPy.grade?.passed, false);
  assert.equal(tamperPy.grade?.solutionRevealed, false);
});

test("scrubHiddenCodingResult masks unmatched case IDs such as process-suite when hidden cases exist", () => {
  const scrubbed = scrubHiddenCodingResult({
    authoritativeCases: [
      { id: "vis", name: "visible", assertionCode: "assertEqual(f(1), 1)" },
      { id: "hid", name: "hidden", assertionCode: "assertEqual(f(999), 1998)", hidden: true },
    ],
    rawCaseResults: [
      { id: "vis", name: "visible", passed: true, actual: "1", expected: "1" },
      {
        id: "process-suite",
        name: "Test suite",
        passed: false,
        error: "AssertionError: expected 1998 got 0",
      },
      {
        id: "unknown-id",
        name: "Unknown",
        passed: false,
        error: "TOP_SECRET_ASSERTION",
      },
      {
        id: "compile-error",
        name: "Compile",
        passed: false,
        error: "syntax error on line 1",
      },
    ],
    testResult: {
      status: "failed",
      exitCode: 1,
      stdout: "LEAK",
      stderr: "AssertionError: expected 1998 got 0",
      stdoutTruncated: false,
      stderrTruncated: false,
    },
    solutionRevealed: false,
    passed: false,
  });
  assert.equal(scrubbed.safeCaseResults[0]?.actual, "1");
  assert.equal(scrubbed.safeCaseResults[1]?.hidden, true);
  assert.equal(scrubbed.safeCaseResults[1]?.error, "Hidden test case failed.");
  assert.equal(scrubbed.safeCaseResults[2]?.hidden, true);
  assert.equal(scrubbed.safeCaseResults[2]?.error, "Hidden test case failed.");
  assert.equal(scrubbed.safeCaseResults[3]?.error, "syntax error on line 1");
  assert.equal(scrubbed.safeTestResult.stdout, "");
  assert.equal(scrubbed.safeTestResult.stderr, "");
});
