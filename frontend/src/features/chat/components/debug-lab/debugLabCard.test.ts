import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DebugLabGradeResult, SanitizedDebugLabChallenge } from "@charan-interiors/contracts";
import {
  buildDebugLabCardViewModel,
  canRevealDebugFix,
  canSubmitDebugPatch,
  computeLineDiff,
} from "./DebugLabCard";

describe("DebugLabCard view model & isolation", () => {
  const challenge: SanitizedDebugLabChallenge = {
    id: "dbg-1",
    title: "Off-by-one loop",
    symptom: "Skips final element.",
    language: "JavaScript",
    buggyCode: "function last(a) { return a[a.length]; }",
    testCases: [{ id: "t1", name: "basic" }],
    hiddenTestCount: 2,
    hints: ["Check index."],
    solutionRevealed: false,
    createdAt: 1_700_000_000_000,
  };

  it("hides referenceFix and rootCause before pass or reveal", () => {
    const vm = buildDebugLabCardViewModel(challenge, null);
    assert.equal(vm.solutionUnlocked, false);
    assert.equal(vm.displayedReferenceFix, undefined);
    assert.equal(vm.displayedRootCause, undefined);
    assert.equal(vm.hiddenRegressionLabel, "2 hidden regression tests");
    assert.equal(canRevealDebugFix(challenge, null), false);
  });

  it("unlocks referenceFix and summarizes visible vs hidden counts after pass", () => {
    const grade: DebugLabGradeResult = {
      challengeId: "dbg-1",
      passed: true,
      passedCount: 3,
      totalCount: 3,
      visiblePassedCount: 1,
      visibleTotalCount: 1,
      hiddenPassedCount: 2,
      hiddenTotalCount: 2,
      testResult: {
        status: "passed",
        exitCode: 0,
        stdout: "",
        stderr: "",
        stdoutTruncated: false,
        stderrTruncated: false,
      },
      caseResults: [],
      diagnostics: [],
      solutionRevealed: true,
      referenceFix: "function last(a) { return a[a.length - 1]; }",
      rootCause: "Arrays are 0-indexed.",
      attemptNumber: 2,
    };

    const vm = buildDebugLabCardViewModel(challenge, grade);
    assert.equal(vm.solutionUnlocked, true);
    assert.equal(vm.statusTone, "pass");
    assert.equal(vm.visiblePassSummary, "1/1 visible");
    assert.equal(vm.hiddenPassSummary, "2/2 hidden");
    assert.ok(vm.displayedReferenceFix?.includes("a.length - 1"));
    assert.equal(vm.displayedRootCause, "Arrays are 0-indexed.");
  });

  it("enforces non-empty patch readiness", () => {
    assert.equal(canSubmitDebugPatch("   \n  "), false);
    assert.equal(canSubmitDebugPatch("return 1;", true), false);
    assert.equal(canSubmitDebugPatch("return 1;", false), true);
  });

  it("computes minimal line-level diffs between buggy code and reference fix", () => {
    const diff = computeLineDiff(
      "function ok(x) {\n  return x <= 3;\n}",
      "function ok(x) {\n  return x < 3;\n}"
    );
    assert.deepEqual(diff, [
      { kind: "same", text: "function ok(x) {" },
      { kind: "remove", text: "  return x <= 3;" },
      { kind: "add", text: "  return x < 3;" },
      { kind: "same", text: "}" },
    ]);
  });
});
