import type { CodingGradeResult } from "@charan-interiors/contracts";

const OUTPUT_LIMIT = 2_000;

function clip(text: string): string {
  return text.length > OUTPUT_LIMIT ? `${text.slice(0, OUTPUT_LIMIT)}…` : text;
}

/**
 * The graded result of the learner's latest /coding submission, as the model sees it
 * (LearnHarness sends the submission and its test output to the tutor). Hidden tests
 * are reported only as counts: never their names, inputs, expected or actual values.
 * The reference solution is never included.
 */
export function formatCodingGradeForModel(title: string, grade: CodingGradeResult): string {
  const lines = [
    `[Test result for "${title}", attempt ${grade.attemptNumber}: ${grade.passedCount}/${grade.totalCount} tests passed${grade.passed ? " (all passed)" : ""}.]`,
  ];
  const visibleFailures = grade.caseResults.filter((result) => !result.passed && !result.hidden);
  for (const failure of visibleFailures.slice(0, 5)) {
    const detail = [
      failure.expected !== undefined ? `expected ${failure.expected}` : "",
      failure.actual !== undefined ? `got ${failure.actual}` : "",
      failure.error ? `error: ${failure.error}` : "",
    ]
      .filter(Boolean)
      .join("; ");
    lines.push(`- Failed visible test "${failure.name}"${detail ? `: ${clip(detail)}` : ""}`);
  }
  const hiddenFailures = grade.caseResults.filter((result) => !result.passed && result.hidden);
  if (hiddenFailures.length > 0) {
    lines.push(`- ${hiddenFailures.length} hidden test(s) failed (details stay hidden).`);
  }
  for (const diagnostic of grade.diagnostics.slice(0, 5)) {
    lines.push(
      `- ${diagnostic.severity} at line ${diagnostic.line}:${diagnostic.column}: ${clip(diagnostic.message)}`
    );
  }
  if (grade.testResult.timedOut) lines.push("- The run timed out.");
  lines.push(
    grade.passed
      ? "Acknowledge the pass and discuss the approach briefly."
      : "Give feedback or the next hint without writing the solution for the learner."
  );
  return lines.join("\n");
}
