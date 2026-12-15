import assert from "node:assert/strict";
import test from "node:test";
import { analyzeDraftPrompt, applyDraftLintQuickFix } from "./promptGenieLint";

test("analyzeDraftPrompt returns empty for blank drafts and ready for well-specified prompts", () => {
  assert.deepEqual(analyzeDraftPrompt("   "), {
    status: "empty",
    issues: [],
    quickFixes: [],
  });

  const ready = analyzeDraftPrompt(
    "Refactor the billing API route to validate payloads with Zod and add unit tests covering 400 errors."
  );
  assert.equal(ready.status, "ready");
  assert.equal(ready.issues.length, 0);
  assert.equal(ready.quickFixes.length, 0);
});

test("analyzeDraftPrompt detects underspecified short drafts without concrete output format", () => {
  const result = analyzeDraftPrompt("fix auth");
  assert.equal(result.status, "needs_clarity");
  assert.ok(result.issues.some((issue) => issue.code === "underspecified"));
  assert.ok(result.quickFixes.some((fix) => fix.id === "specify-output-format"));

  // Short prompt that already names a concrete output format is not flagged as underspecified
  const tablePrompt = analyzeDraftPrompt("pricing table");
  assert.equal(
    tablePrompt.issues.some((issue) => issue.code === "underspecified"),
    false
  );
});

test("analyzeDraftPrompt detects conflicting brevity vs exhaustive directives", () => {
  const result = analyzeDraftPrompt(
    "Give me a brief one-liner with a comprehensive deep dive into our caching layer."
  );
  assert.equal(result.status, "needs_clarity");
  assert.ok(result.issues.some((issue) => issue.code === "conflicting_directives"));
  assert.ok(result.quickFixes.some((fix) => fix.id === "resolve-length-conflict"));
});

test("analyzeDraftPrompt detects unreferenced attachments and strips local paths", () => {
  const unreferenced = analyzeDraftPrompt("Summarize the quarterly roadmap goals for Q3.", {
    attachmentNames: ["/Users/private/docs/q3-roadmap.pdf"],
  });
  assert.equal(unreferenced.status, "needs_clarity");
  assert.ok(unreferenced.issues.some((issue) => issue.code === "unreferenced_attachment"));
  const fix = unreferenced.quickFixes.find((item) => item.id === "reference-attachment");
  assert.ok(fix);
  assert.match(fix.appendText, /q3-roadmap\.pdf/);
  assert.doesNotMatch(fix.appendText, /\/Users\/private/);

  const referenced = analyzeDraftPrompt("Summarize the attached q3-roadmap goals for Q3.", {
    attachmentNames: ["/Users/private/docs/q3-roadmap.pdf"],
  });
  assert.equal(
    referenced.issues.some((issue) => issue.code === "unreferenced_attachment"),
    false
  );
});

test("analyzeDraftPrompt detects missing acceptance criteria on engineering tasks and caps fixes at 3", () => {
  const codePrompt = analyzeDraftPrompt(
    "Build a new analytics dashboard component for workspace spend metrics"
  );
  assert.equal(codePrompt.status, "needs_clarity");
  assert.ok(codePrompt.issues.some((issue) => issue.code === "missing_acceptance_criteria"));
  assert.ok(codePrompt.quickFixes.some((fix) => fix.id === "add-acceptance-criteria"));

  // Trigger multiple issues simultaneously and verify cap <= 3
  const multi = analyzeDraftPrompt(
    "Build a brief one-liner comprehensive deep dive API endpoint for billing",
    { attachmentNames: ["schema.sql"] }
  );
  assert.ok(multi.quickFixes.length <= 3);
});

test("applyDraftLintQuickFix appends cleanly once without duplicating existing text", () => {
  const result = analyzeDraftPrompt("fix auth");
  const fix = result.quickFixes[0];
  assert.ok(fix);

  const updated = applyDraftLintQuickFix("fix auth", fix);
  assert.equal(updated, `fix auth\n\n${fix.appendText}`);

  const idempotent = applyDraftLintQuickFix(updated, fix);
  assert.equal(idempotent, updated);
});
