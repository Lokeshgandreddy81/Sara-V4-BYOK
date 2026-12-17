import assert from "node:assert/strict";
import test from "node:test";
import type { CodingGradeResult } from "@charan-interiors/contracts";
import { formatCodingGradeForModel } from "./codingSubmissionForModel.js";

const grade: CodingGradeResult = {
  challengeId: "chal-1",
  passed: false,
  passedCount: 1,
  totalCount: 3,
  testResult: {
    status: "failed",
    exitCode: 1,
    stdout: "",
    stderr: "",
    stdoutTruncated: false,
    stderrTruncated: false,
  },
  caseResults: [
    { id: "p1", name: "adds one", passed: true },
    { id: "p2", name: "handles zero", passed: false, expected: "1", actual: "0" },
    {
      id: "h1",
      name: "SECRET-HIDDEN-NAME",
      passed: false,
      hidden: true,
      expected: "SECRET-10",
      actual: "9",
    },
  ],
  diagnostics: [],
  solutionRevealed: false,
  attemptNumber: 2,
} as unknown as CodingGradeResult;

test("the model sees counts and visible failures, never hidden test details", () => {
  const note = formatCodingGradeForModel("Add one", grade);
  assert.match(note, /1\/3 tests passed/);
  assert.match(note, /Failed visible test "handles zero": expected 1; got 0/);
  assert.match(note, /1 hidden test\(s\) failed/);
  assert.doesNotMatch(note, /SECRET/);
  assert.match(note, /without writing the solution/);
});
