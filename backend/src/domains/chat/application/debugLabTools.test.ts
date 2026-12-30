import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  executeDebugLabTool,
  getDebugLabToolDefinitions,
  isDebugLabToolName,
  sanitizeDebugLabChallenge,
  type DebugLabStore,
} from "./debugLabTools.js";
import { ExerciseStore } from "./exerciseStore.js";

describe("debugLabTools", () => {
  it("registers pose, grade, reveal, and lookup_roadmap_node tools", () => {
    const names = getDebugLabToolDefinitions().map((t) => t.name);
    assert.deepEqual(names, [
      "pose_debug_challenge",
      "grade_debug_patch",
      "reveal_debug_fix",
      "lookup_roadmap_node",
    ]);
    assert.equal(isDebugLabToolName("pose_debug_challenge"), true);
    assert.equal(isDebugLabToolName("grade_debug_patch"), true);
    assert.equal(isDebugLabToolName("reveal_debug_fix"), true);
    assert.equal(isDebugLabToolName("unknown_tool"), false);
  });

  it("keeps hidden regression tests, referenceFix, and rootCause strictly isolated until pass or reveal", async () => {
    const store: DebugLabStore = new ExerciseStore();
    const poseResult = await executeDebugLabTool(
      "pose_debug_challenge",
      {
        title: "Fix off-by-one in binarySearch",
        symptom: "binarySearch returns -1 when the target is at the last index.",
        language: "JavaScript",
        buggyCode: `function binarySearch(arr, target) {
  let left = 0;
  let right = arr.length - 1;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    if (arr[mid] === target) return mid;
    if (arr[mid] < target) left = mid + 1;
    else right = mid - 1;
  }
  return -1;
}`,
        testCases: [
          {
            id: "visible-mid",
            name: "finds middle element",
            assertionCode: "assertEqual(binarySearch([1, 3, 5, 7], 3), 1);",
          },
          {
            id: "hidden-last",
            name: "SECRET_HIDDEN_LAST_ELEMENT_TEST",
            assertionCode: "assertEqual(binarySearch([1, 3, 5, 7], 7), 3);",
            hidden: true,
          },
          {
            id: "hidden-single",
            name: "SECRET_HIDDEN_SINGLE_ELEMENT_TEST",
            assertionCode: "assertEqual(binarySearch([42], 42), 0);",
            hidden: true,
          },
        ],
        hints: ["Trace what happens when left === right."],
        referenceFix: "Change `while (left < right)` to `while (left <= right)`.",
        rootCause: "Using strict `<` exits before checking the final remaining element.",
        topic: "Binary Search",
      },
      store
    );

    assert.equal(poseResult.isError, undefined);
    assert.ok(poseResult.challenge);
    assert.equal(poseResult.challenge.solutionRevealed, false);
    assert.equal(poseResult.challenge.referenceFix, undefined);
    assert.equal(poseResult.challenge.rootCause, undefined);
    assert.equal(poseResult.challenge.testCases.length, 1);
    assert.equal(poseResult.challenge.hiddenTestCount, 2);
    assert.equal(poseResult.content.includes("SECRET_HIDDEN_LAST_ELEMENT_TEST"), false);
    assert.equal(poseResult.content.includes("while (left <= right)"), false);

    // 1. Failing attempt (still buggy): visible passes, hidden fails, no leakage!
    const failGrade = await executeDebugLabTool(
      "grade_debug_patch",
      {
        challengeId: poseResult.challenge.id,
        code: poseResult.challenge.buggyCode,
      },
      store
    );
    assert.equal(failGrade.isError, undefined);
    assert.ok(failGrade.grade);
    assert.equal(failGrade.grade.passed, false);
    assert.equal(failGrade.grade.visiblePassedCount, 1);
    assert.equal(failGrade.grade.visibleTotalCount, 1);
    assert.equal(failGrade.grade.hiddenPassedCount, 0);
    assert.equal(failGrade.grade.hiddenTotalCount, 2);
    assert.equal(failGrade.grade.solutionRevealed, false);
    assert.equal(failGrade.grade.referenceFix, undefined);
    assert.equal(failGrade.grade.rootCause, undefined);
    assert.equal(failGrade.content.includes("SECRET_HIDDEN_LAST_ELEMENT_TEST"), false);
    assert.equal(failGrade.content.includes("Expected 3, received -1"), false);

    // 2. Passing patch: all tests pass and referenceFix + rootCause unlock!
    const fixedCode = poseResult.challenge.buggyCode.replace(
      "while (left < right)",
      "while (left <= right)"
    );
    const passGrade = await executeDebugLabTool(
      "grade_debug_patch",
      {
        challengeId: poseResult.challenge.id,
        code: fixedCode,
      },
      store
    );
    assert.equal(passGrade.isError, undefined);
    assert.ok(passGrade.grade);
    assert.equal(passGrade.grade.passed, true);
    assert.equal(passGrade.grade.passedCount, 3);
    assert.equal(passGrade.grade.totalCount, 3);
    assert.equal(passGrade.grade.hiddenPassedCount, 2);
    assert.equal(passGrade.grade.solutionRevealed, true);
    assert.ok(passGrade.grade.referenceFix?.includes("left <= right"));
    assert.ok(passGrade.grade.rootCause?.includes("strict `<`"));
  });

  it("reveals referenceFix and rootCause on explicit reveal_debug_fix", async () => {
    const store: DebugLabStore = new ExerciseStore();
    const { challenge } = await executeDebugLabTool(
      "pose_debug_challenge",
      {
        title: "Fix sum bug",
        symptom: "Returns NaN on empty array",
        language: "JavaScript",
        buggyCode: "function sum(a) { return a.reduce((x, y) => x + y); }",
        testCases: [
          { id: "t1", name: "empty", assertionCode: "assertEqual(sum([]), 0);", hidden: true },
        ],
        hints: [],
        referenceFix: "function sum(a) { return a.reduce((x, y) => x + y, 0); }",
        rootCause: "Missing initial accumulator value 0.",
      },
      store
    );

    const before = store.find(challenge!.id);
    assert.ok(before);
    assert.equal(sanitizeDebugLabChallenge(before).referenceFix, undefined);

    const revealResult = await executeDebugLabTool(
      "reveal_debug_fix",
      { challengeId: challenge!.id },
      store
    );
    assert.equal(revealResult.isError, undefined);
    assert.equal(revealResult.challenge?.solutionRevealed, true);
    assert.ok(revealResult.challenge?.referenceFix?.includes(", 0"));
    assert.equal(revealResult.challenge?.rootCause, "Missing initial accumulator value 0.");
  });

  it("scrubs stderr and stdout when both visible and hidden tests fail before reveal", async () => {
    const store: DebugLabStore = new ExerciseStore();
    const { challenge } = await executeDebugLabTool(
      "pose_debug_challenge",
      {
        title: "Fix multiply",
        symptom: "Returns wrong product",
        language: "JavaScript",
        buggyCode: "function mul(a, b) { return a + b; }",
        testCases: [
          { id: "vis", name: "visible", assertionCode: "assertEqual(mul(2, 3), 6);" },
          {
            id: "hid",
            name: "secret edge",
            assertionCode: "assertEqual(mul(13, 17), 221);",
            hidden: true,
          },
        ],
        hints: [],
        referenceFix: "function mul(a, b) { return a * b; }",
      },
      store
    );
    const gradeRes = await executeDebugLabTool(
      "grade_debug_patch",
      { challengeId: challenge!.id, code: "function mul(a, b) { return a + b; }" },
      store
    );
    assert.equal(gradeRes.grade?.passed, false);
    assert.equal(gradeRes.grade?.testResult.stdout, "");
    assert.doesNotMatch(gradeRes.grade?.testResult.stderr ?? "", /221|secret edge/);
    assert.doesNotMatch(JSON.stringify(gradeRes.grade?.diagnostics ?? []), /221|expected/i);
  });

  it("routes Python debug-lab patches to the OS sandbox when available", async () => {
    const { OsSandboxExecutor } = await import("../../../platform/sandbox/osSandbox.js");
    if (!(await new OsSandboxExecutor().isAvailable())) return;
    const store: DebugLabStore = new ExerciseStore();
    const { challenge } = await executeDebugLabTool(
      "pose_debug_challenge",
      {
        title: "Fix add",
        symptom: "Subtracts instead of adding",
        language: "Python",
        buggyCode: "def add(a, b):\n    return a - b\n",
        testCases: [
          { id: "t1", name: "basic", assertionCode: "assertEqual(add(2, 3), 5)" },
          { id: "t2", name: "neg", assertionCode: "assertEqual(add(-1, 1), 0)", hidden: true },
        ],
        hints: [],
        referenceFix: "def add(a, b):\n    return a + b\n",
      },
      store
    );
    const fixed = await executeDebugLabTool(
      "grade_debug_patch",
      { challengeId: challenge!.id, code: "def add(a, b):\n    return a + b\n" },
      store
    );
    assert.equal(fixed.isError, undefined);
    assert.equal(fixed.grade?.passed, true);
    assert.equal(fixed.grade?.passedCount, 2);
  });

  it("scrubs hidden runtime diagnostics and message, and handles C++ aliases safely", async () => {
    const store: DebugLabStore = new ExerciseStore();
    const { challenge } = await executeDebugLabTool(
      "pose_debug_challenge",
      {
        title: "Lookup bug",
        symptom: "Throws on missing key",
        language: "JavaScript",
        buggyCode:
          "function lookup(k) { if (k === 'TOP_SECRET_KEY') throw new Error('boom TOP_SECRET_KEY'); return k; }",
        testCases: [
          { id: "vis", name: "visible", assertionCode: "assertEqual(lookup('ok'), 'ok');" },
          {
            id: "hid",
            name: "hidden",
            assertionCode: "assertEqual(lookup('TOP_SECRET_KEY'), 'safe');",
            hidden: true,
          },
        ],
        hints: [],
        referenceFix: "function lookup(k) { return k === 'TOP_SECRET_KEY' ? 'safe' : k; }",
      },
      store
    );
    const res = await executeDebugLabTool(
      "grade_debug_patch",
      {
        challengeId: challenge!.id,
        code: "function lookup(k) { if (k === 'TOP_SECRET_KEY') throw new Error('boom TOP_SECRET_KEY'); return k; }",
      },
      store
    );
    assert.equal(res.grade?.passed, false);
    assert.equal(JSON.stringify(res.grade).includes("TOP_SECRET_KEY"), false);

    const { OsSandboxExecutor } = await import("../../../platform/sandbox/osSandbox.js");
    const { getAvailableCodingLanguages } = await import("./codingMultiLangRunner.js");
    if (!(await new OsSandboxExecutor().isAvailable())) return;
    if (!(await getAvailableCodingLanguages()).liveLanguages.includes("cpp")) return;

    const cpp = await executeDebugLabTool(
      "pose_debug_challenge",
      {
        title: "Fix double",
        symptom: "Wrong output",
        language: "C++",
        buggyCode: "#include <iostream>\nint main() { std::cout << 1; return 0; }",
        testCases: [{ id: "c1", name: "out", expectedOutput: "42" }],
        hints: [],
        referenceFix: "#include <iostream>\nint main() { std::cout << 42; return 0; }",
      },
      store
    );
    const cppRes = await executeDebugLabTool(
      "grade_debug_patch",
      {
        challengeId: cpp.challenge!.id,
        code: "#include <iostream>\nint main() { std::cout << 42; return 0; }",
      },
      store
    );
    assert.equal(cppRes.isError, undefined);
    assert.equal(cppRes.grade?.passed, true);

    const cppAssertOnly = await executeDebugLabTool(
      "pose_debug_challenge",
      {
        title: "Unsupported assert",
        symptom: "No expectedOutput",
        language: "C++",
        buggyCode: "int main() { return 0; }",
        testCases: [{ id: "c1", name: "assert", assertionCode: "assert(true);" }],
        hints: [],
        referenceFix: "int main() { return 0; }",
      },
      store
    );
    const cppRejected = await executeDebugLabTool(
      "grade_debug_patch",
      { challengeId: cppAssertOnly.challenge!.id, code: "int main() { return 0; }" },
      store
    );
    assert.equal(cppRejected.isError, true);

    const prevRunnerFlag = process.env["SARA_CODING_PROCESS_RUNNER"];
    delete process.env["SARA_CODING_PROCESS_RUNNER"];
    try {
      const pyTestsOnly = await executeDebugLabTool(
        "pose_debug_challenge",
        {
          title: "Process recipe",
          symptom: "Disabled on server",
          language: "python",
          buggyCode: "pass",
          tests: { program: "python3", args: ["-"], code: "raise SystemExit(1)" },
          testCases: [],
          hints: [],
          rootCause: "SECRET_ROOT_CAUSE",
          referenceFix: "SECRET_FIX_1",
        },
        store
      );
      const testsOnlyGrade = await executeDebugLabTool(
        "grade_debug_patch",
        { challengeId: pyTestsOnly.challenge!.id, code: "pass" },
        store
      );
      assert.equal(testsOnlyGrade.isError, true);
      assert.equal(testsOnlyGrade.grade, undefined);
      assert.doesNotMatch(JSON.stringify(testsOnlyGrade), /SECRET_FIX_1|SECRET_ROOT_CAUSE/);
    } finally {
      if (prevRunnerFlag !== undefined) process.env["SARA_CODING_PROCESS_RUNNER"] = prevRunnerFlag;
    }

    const pyEmptyCase = await executeDebugLabTool(
      "pose_debug_challenge",
      {
        title: "Missing oracle",
        symptom: "No assertion or expectedOutput",
        language: "python",
        buggyCode: "pass",
        testCases: [{ id: "t1", name: "empty", input: "5" }],
        hints: [],
        rootCause: "SECRET_ROOT_CAUSE_2",
        referenceFix: "SECRET_FIX_2",
      },
      store
    );
    const emptyCaseGrade = await executeDebugLabTool(
      "grade_debug_patch",
      { challengeId: pyEmptyCase.challenge!.id, code: "pass" },
      store
    );
    assert.equal(emptyCaseGrade.isError, true);
    assert.doesNotMatch(JSON.stringify(emptyCaseGrade), /SECRET_FIX_2|SECRET_ROOT_CAUSE_2/);
  });
});
