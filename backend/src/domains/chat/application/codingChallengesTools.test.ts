import test from "node:test";
import assert from "node:assert/strict";
import { CodingChallengeMetadataSchema } from "@charan-interiors/contracts";
import {
  CODING_CHALLENGE_SYSTEM_PROMPT,
  CodingChallengeStore,
  executeCodingChallengeTool,
  getCodingChallengeSystemPrompt,
  getCodingChallengeToolDefinitions,
  isCodingChallengeToolName,
} from "./codingChallengesTools.js";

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
  const store = new CodingChallengeStore();
  const posed = await executeCodingChallengeTool(
    "pose_coding_challenge",
    {
      id: "sum-array",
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
    { store, conversationId: "conv-1" }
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
  const meta = store.getActiveMetadataForConversation("conv-1");
  const serializedMeta = JSON.stringify(meta);
  assert.doesNotMatch(serializedMeta, /a \+ b/);
  assert.doesNotMatch(serializedMeta, /referenceSolution/);
  assert.doesNotMatch(serializedMeta, /assertEqual\(sum\(\[-2, 5\]\), 3\)/);
  assert.equal(CodingChallengeMetadataSchema.safeParse(meta).success, true);

  // Failing submission keeps referenceSolution hidden and masks hidden test error details
  const failed = await executeCodingChallengeTool(
    "grade_coding_submission",
    {
      challengeId: "sum-array",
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
      challengeId: "sum-array",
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
  const store = new CodingChallengeStore();
  await executeCodingChallengeTool(
    "pose_coding_challenge",
    {
      id: "double-num",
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
      challengeId: "double-num",
      code: "function dbl(n) { return n; }",
      revealSolution: true,
    },
    { store }
  );
  assert.equal(revealed.grade?.passed, false);
  assert.equal(revealed.grade?.solutionRevealed, true);
  assert.match(revealed.grade?.referenceSolution ?? "", /n \* 2/);
});

test("exportConversationSnapshot and restoreConversationSnapshot survive a restart without clobbering others", async () => {
  const storeA = new CodingChallengeStore();
  await executeCodingChallengeTool(
    "pose_coding_challenge",
    {
      id: "chal-a",
      title: "Challenge A",
      prompt: "Return x + 1",
      language: "javascript",
      testCases: [
        { id: "p1", name: "public", assertionCode: "assertEqual(f(1), 2);" },
        { id: "h1", name: "hidden", assertionCode: "assertEqual(f(9), 10);", hidden: true },
      ],
      hints: ["Add one"],
      referenceSolution: "function f(x) { return x + 1; }",
    },
    { store: storeA, conversationId: "conv-a", ownerId: "u1" }
  );

  const snapshot = storeA.exportConversationSnapshot("u1", "conv-a");
  assert.ok(snapshot);

  const storeB = new CodingChallengeStore();
  await executeCodingChallengeTool(
    "pose_coding_challenge",
    {
      id: "chal-b",
      title: "Other Challenge",
      prompt: "Return x",
      language: "javascript",
      testCases: [{ id: "o1", name: "public", assertionCode: "assertEqual(f(1), 1);" }],
      hints: [],
      referenceSolution: "function f(x) { return x; }",
    },
    { store: storeB, conversationId: "conv-b", ownerId: "u2" }
  );

  storeB.restoreConversationSnapshot(snapshot);
  assert.equal(storeB.getSanitizedChallenge("chal-b")?.title, "Other Challenge");
  const restored = storeB.getRecord("chal-a");
  assert.ok(restored);
  assert.equal(restored.challenge.referenceSolution, "function f(x) { return x + 1; }");
  assert.equal(restored.challenge.testCases[1]?.assertionCode, "assertEqual(f(9), 10);");
  assert.equal(storeB.getSanitizedChallenge("chal-a")?.referenceSolution, undefined);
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
      { store: new CodingChallengeStore() }
    );
    assert.equal(posed.isError, true);
    assert.match(posed.content, /disabled/);
  } finally {
    if (previous === undefined) delete process.env["SARA_CODING_PROCESS_RUNNER"];
    else process.env["SARA_CODING_PROCESS_RUNNER"] = previous;
  }
});

test("a challenge id chosen by the model never takes over another learner's challenge", async () => {
  const store = new CodingChallengeStore();
  const input = {
    id: "fizzbuzz",
    title: "FizzBuzz",
    prompt: "p",
    language: "javascript",
    testCases: [{ id: "t1", name: "t", assertionCode: "true" }],
    hints: [],
    referenceSolution: "secret",
  };
  await executeCodingChallengeTool("pose_coding_challenge", input, {
    store,
    ownerId: "user-a",
    conversationId: "conv-a",
  });
  const second = await executeCodingChallengeTool("pose_coding_challenge", input, {
    store,
    ownerId: "user-b",
    conversationId: "conv-b",
  });
  assert.notEqual(second.challenge?.id, "fizzbuzz");
  assert.equal(store.getRecord("fizzbuzz")?.ownerId, "user-a");

  const crossGrade = await executeCodingChallengeTool(
    "grade_coding_submission",
    { challengeId: "fizzbuzz", code: "", revealSolution: true },
    { store, ownerId: "user-b", conversationId: "conv-b" }
  );
  assert.equal(crossGrade.isError, true);
  assert.doesNotMatch(crossGrade.content, /secret/);
});
