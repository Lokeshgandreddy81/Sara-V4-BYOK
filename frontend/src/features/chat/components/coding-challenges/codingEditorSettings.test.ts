import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_CODING_EDITOR_SETTINGS,
  clampNumeric,
  formatRuntimeMs,
  getCodingWorkspaceVerdict,
  resolveEffectiveTabSize,
} from "./codingEditorSettings";

describe("codingEditorSettings", () => {
  it("resolves language-default or overridden tab sizes cleanly", () => {
    assert.equal(resolveEffectiveTabSize("python", "auto"), 4);
    assert.equal(resolveEffectiveTabSize("javascript", "auto"), 2);
    assert.equal(resolveEffectiveTabSize("javascript", 4), 4);
    assert.equal(resolveEffectiveTabSize("python", 2), 2);
    assert.equal(DEFAULT_CODING_EDITOR_SETTINGS.lineNumbers, true);
  });

  it("maps coding grade results to LeetCode-style verdicts", () => {
    const baseResult = {
      exitCode: 0,
      stdout: "",
      stderr: "",
      stdoutTruncated: false,
      stderrTruncated: false,
    };
    assert.deepEqual(
      getCodingWorkspaceVerdict({ passed: true, testResult: { ...baseResult, status: "passed" } }),
      { label: "Accepted", tone: "pass" }
    );
    assert.deepEqual(
      getCodingWorkspaceVerdict(
        { passed: true, testResult: { ...baseResult, status: "passed" } },
        true
      ),
      { label: "Passed", tone: "pass" }
    );
    assert.deepEqual(
      getCodingWorkspaceVerdict({
        passed: false,
        testResult: { ...baseResult, exitCode: 1, status: "failed" },
      }),
      { label: "Wrong Answer", tone: "fail" }
    );
    assert.deepEqual(
      getCodingWorkspaceVerdict({
        passed: false,
        testResult: { ...baseResult, exitCode: 1, status: "error" },
      }),
      { label: "Runtime Error", tone: "error" }
    );
    assert.deepEqual(
      getCodingWorkspaceVerdict({
        passed: false,
        testResult: { ...baseResult, exitCode: 1, status: "error", timedOut: true },
      }),
      { label: "Time Limit Exceeded", tone: "error" }
    );
  });

  it("formats runtimes and clamps splitter values safely", () => {
    assert.equal(formatRuntimeMs(undefined), null);
    assert.equal(formatRuntimeMs(-1), null);
    assert.equal(formatRuntimeMs(0.3), "<1ms");
    assert.equal(formatRuntimeMs(14.6), "15ms");
    assert.equal(clampNumeric(Number.NaN, 10, 50, 30), 30);
    assert.equal(clampNumeric(80, 10, 50, 30), 50);
    assert.equal(clampNumeric(5, 10, 50, 30), 10);
  });
});
