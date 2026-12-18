import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ChatRequestSchema,
  ConversationMessageMetadataSchema,
  DebugLabGradeResultSchema,
  DebugLabMetadataSchema,
  SanitizedDebugLabChallengeSchema,
} from "./index.js";

describe("debugLab contract schemas", () => {
  const baseSanitized = {
    id: "dbg-1",
    title: "Off-by-one binary search",
    symptom: "Fails to find the last element in sorted arrays.",
    language: "javascript",
    buggyCode: "function find(arr, x) { let r = arr.length - 1; while (l < r) {} }",
    testCases: [{ id: "t1", name: "middle element", input: "[1,2,3], 2", expectedOutput: "1" }],
    hiddenTestCount: 2,
    hints: ["Check loop boundary condition."],
    solutionRevealed: false,
    createdAt: 1_700_000_000_000,
  };

  it("accepts a learner-safe debug challenge without referenceFix or hidden tests", () => {
    const parsed = SanitizedDebugLabChallengeSchema.safeParse(baseSanitized);
    assert.equal(parsed.success, true);
  });

  it("rejects referenceFix or rootCause when solutionRevealed is false", () => {
    assert.equal(
      SanitizedDebugLabChallengeSchema.safeParse({
        ...baseSanitized,
        referenceFix: "while (l <= r)",
      }).success,
      false
    );
    assert.equal(
      SanitizedDebugLabChallengeSchema.safeParse({
        ...baseSanitized,
        rootCause: "Loop exits early when l === r",
      }).success,
      false
    );
  });

  it("rejects hidden test cases inside learner-facing testCases", () => {
    const parsed = SanitizedDebugLabChallengeSchema.safeParse({
      ...baseSanitized,
      testCases: [
        ...baseSanitized.testCases,
        { id: "h1", name: "hidden boundary", hidden: true, expectedOutput: "2" },
      ],
    });
    assert.equal(parsed.success, false);
  });

  it("allows referenceFix and rootCause once solutionRevealed is true", () => {
    const parsed = SanitizedDebugLabChallengeSchema.safeParse({
      ...baseSanitized,
      solutionRevealed: true,
      referenceFix: "while (l <= r)",
      rootCause: "Loop exits before inspecting the final index.",
    });
    assert.equal(parsed.success, true);
  });

  it("rejects referenceFix in DebugLabGradeResult when solutionRevealed is false", () => {
    const parsed = DebugLabGradeResultSchema.safeParse({
      challengeId: "dbg-1",
      passed: false,
      passedCount: 1,
      totalCount: 3,
      visiblePassedCount: 1,
      visibleTotalCount: 1,
      hiddenPassedCount: 0,
      hiddenTotalCount: 2,
      testResult: {
        status: "failed",
        exitCode: 1,
        stdout: "",
        stderr: "AssertionError",
        stdoutTruncated: false,
        stderrTruncated: false,
      },
      caseResults: [],
      diagnostics: [],
      solutionRevealed: false,
      referenceFix: "leaked fix",
      attemptNumber: 1,
    });
    assert.equal(parsed.success, false);
  });

  it("accepts debug chatMode and metadata in ChatRequest and ConversationMessageMetadata", () => {
    assert.equal(
      ChatRequestSchema.safeParse({
        messages: [{ role: "user", content: "/debug binary search" }],
        model: "gemini-2.5-flash",
        chatMode: "debug",
        debugSubmission: { challengeId: "dbg-1" },
      }).success,
      true
    );
    assert.equal(
      ConversationMessageMetadataSchema.safeParse({
        debug: DebugLabMetadataSchema.parse({
          mode: "debug",
          activeChallengeId: "dbg-1",
          challenge: baseSanitized,
        }),
      }).success,
      true
    );
  });
});
