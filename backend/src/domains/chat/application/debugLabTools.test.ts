import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DebugLabStore,
  executeDebugLabTool,
  getDebugLabToolDefinitions,
  isDebugLabToolName,
  sanitizeDebugLabChallenge,
} from "./debugLabTools.js";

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
    const store = new DebugLabStore();
    const poseResult = await executeDebugLabTool(
      "pose_debug_challenge",
      {
        id: "dbg-binary-search",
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
      { conversationId: "conv-debug-1", ownerId: "user-1", store }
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
        challengeId: "dbg-binary-search",
        code: poseResult.challenge.buggyCode,
      },
      { conversationId: "conv-debug-1", ownerId: "user-1", store }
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
        challengeId: "dbg-binary-search",
        code: fixedCode,
      },
      { conversationId: "conv-debug-1", ownerId: "user-1", store }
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
    const store = new DebugLabStore();
    await executeDebugLabTool(
      "pose_debug_challenge",
      {
        id: "dbg-reveal-1",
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
      { conversationId: "conv-2", store }
    );

    const before = store.getRecord("dbg-reveal-1");
    assert.ok(before);
    assert.equal(sanitizeDebugLabChallenge(before).referenceFix, undefined);

    const revealResult = await executeDebugLabTool(
      "reveal_debug_fix",
      { challengeId: "dbg-reveal-1" },
      { conversationId: "conv-2", store }
    );
    assert.equal(revealResult.isError, undefined);
    assert.equal(revealResult.challenge?.solutionRevealed, true);
    assert.ok(revealResult.challenge?.referenceFix?.includes(", 0"));
    assert.equal(revealResult.challenge?.rootCause, "Missing initial accumulator value 0.");
  });
});
