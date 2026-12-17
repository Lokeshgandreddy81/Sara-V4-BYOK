import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { CodingGradeResult, SanitizedCodingChallenge } from "@charan-interiors/contracts";
import {
  CodingChallengeCard,
  canRevealReferenceSolution,
  getCodingResultBadge,
  isCodingAnswerReady,
  normalizeCodingLineEndings,
  resolveDisplayedSolution,
} from "./CodingChallengeCard";

const BASE_CHALLENGE: SanitizedCodingChallenge = {
  id: "two-sum",
  title: "Two Sum",
  prompt: "Return indices of two numbers that add up to target.",
  language: "typescript",
  starterCode: "function twoSum(nums: number[], target: number): number[] {\n  return [];\n}",
  testCases: [
    { id: "pub-1", name: "basic pair", assertionCode: "assertEqual(twoSum([2,7], 9), [0,1]);" },
    { id: "hid-1", name: "negative pair", hidden: true },
  ],
  hiddenTestCount: 1,
  hints: ["Track seen values in a Map."],
  solutionRevealed: false,
  referenceSolution: "const SECRET_MODEL_SOLUTION = true;",
  createdAt: 1700000000000,
};

describe("CodingChallengeCard & LearnHarness UI invariants", () => {
  it("normalizes CRLF/CR line endings and gates submission on non-whitespace input", () => {
    assert.equal(normalizeCodingLineEndings("a\r\nb\rc"), "a\nb\nc");
    assert.equal(isCodingAnswerReady(""), false);
    assert.equal(isCodingAnswerReady("   \n\t  "), false);
    assert.equal(isCodingAnswerReady("  return 1; "), true);
  });

  it("maps test result statuses to exact LearnHarness badge labels", () => {
    assert.deepEqual(getCodingResultBadge({ status: "passed" }), {
      label: "Tests passed",
      tone: "pass",
    });
    assert.deepEqual(getCodingResultBadge({ status: "failed" }), {
      label: "Tests failed",
      tone: "fail",
    });
    assert.deepEqual(getCodingResultBadge({ status: "error" }), {
      label: "Could not run tests",
      tone: "error",
    });
  });

  it("never leaks referenceSolution in rendered markup before pass or explicit reveal", () => {
    assert.equal(canRevealReferenceSolution(BASE_CHALLENGE, null), false);
    assert.equal(resolveDisplayedSolution(BASE_CHALLENGE, null), undefined);

    const html = renderToStaticMarkup(
      React.createElement(CodingChallengeCard, {
        challenge: BASE_CHALLENGE,
        onRequestRevealSolution: () => undefined,
      })
    );

    assert.ok(html.includes("Two Sum"));
    assert.ok(html.includes('data-testid="coding-card-language"'));
    assert.ok(html.includes("typescript"));
    assert.ok(html.includes("+1 hidden"));
    assert.ok(html.includes('data-testid="coding-reveal-request"'));
    assert.ok(!html.includes("SECRET_MODEL_SOLUTION"));
    assert.ok(!html.includes('data-testid="coding-solution-body"'));
  });

  it("renders test results, truncation notice, diagnostics, and unlocks model solution on pass", () => {
    const passedGrade: CodingGradeResult = {
      challengeId: "two-sum",
      passed: true,
      passedCount: 2,
      totalCount: 2,
      caseResults: [
        { id: "pub-1", name: "basic pair", passed: true, hidden: false },
        { id: "hid-1", name: "negative pair", passed: true, hidden: true },
      ],
      testResult: {
        status: "passed",
        exitCode: 0,
        stdout: "All tests ok",
        stderr: "",
        stdoutTruncated: true,
        stderrTruncated: false,
      },
      diagnostics: [],
      attemptNumber: 1,
      solutionRevealed: true,
      referenceSolution: "function twoSum(nums, target) { /* map solution */ }",
    };

    assert.equal(canRevealReferenceSolution(BASE_CHALLENGE, passedGrade), true);
    assert.equal(
      resolveDisplayedSolution(BASE_CHALLENGE, passedGrade),
      passedGrade.referenceSolution
    );

    const html = renderToStaticMarkup(
      React.createElement(CodingChallengeCard, {
        challenge: BASE_CHALLENGE,
        grade: passedGrade,
        initialOutputOpen: true,
        initialSolutionOpen: true,
      })
    );

    assert.ok(html.includes("Tests passed"));
    assert.ok(html.includes("2/2 passed"));
    assert.ok(html.includes("Stdout truncated at 64 KiB."));
    assert.ok(html.includes("Model solution"));
    assert.ok(html.includes("/* map solution */"));
  });
});
