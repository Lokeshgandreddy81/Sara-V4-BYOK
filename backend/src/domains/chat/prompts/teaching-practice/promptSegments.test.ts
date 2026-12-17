import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  PRACTICE_SHARED_FRAGMENTS,
  SAVED_SESSION_EVIDENCE_SEGMENT,
  allSegmentPaths,
  composeTeachingPracticePrompt,
  effectivePromptSegments,
  isValidSegmentPath,
  listSourceSegments,
} from "./promptSegments.js";

test("isValidSegmentPath enforces strict mirror-layout grammar", () => {
  assert.equal(isValidSegmentPath("system-prompt.md"), true);
  assert.equal(isValidSegmentPath("prober/10-probe-doctrine.md"), true);
  assert.equal(isValidSegmentPath("teacher/20-teaching.md"), true);
  assert.equal(isValidSegmentPath("practice/00-base.md"), true);
  assert.equal(isValidSegmentPath("shared/40-formatting.md"), true);

  assert.equal(isValidSegmentPath("../system-prompt.md"), false);
  assert.equal(isValidSegmentPath("teacher/README.md"), false);
  assert.equal(isValidSegmentPath("teacher/nested/10-foo.md"), false);
  assert.equal(isValidSegmentPath("unknown/10-foo.md"), false);
  assert.equal(isValidSegmentPath("shared/notes.txt"), false);
});

test("listSourceSegments maintains deterministic ordering and excludes teaching base from practice", () => {
  const proberSegments = listSourceSegments("prober");
  assert.equal(proberSegments[0]?.path, "system-prompt.md");
  assert.equal(proberSegments[1]?.path, "prober/10-probe-doctrine.md");
  assert.ok(proberSegments.some((s) => s.path === "shared/20-question-tools.md"));

  const teacherSegments = listSourceSegments("teacher");
  assert.equal(teacherSegments[0]?.path, "system-prompt.md");
  const teacherOwn = teacherSegments.filter((s) => s.path.startsWith("teacher/"));
  assert.deepEqual(
    teacherOwn.map((s) => s.path),
    [...teacherOwn.map((s) => s.path)].sort()
  );
  // Shared fragments must trail agent-specific fragments
  const lastTeacherIdx = teacherSegments.findIndex((s) => s.path === "teacher/55-images.md");
  const firstSharedIdx = teacherSegments.findIndex((s) => s.path.startsWith("shared/"));
  assert.ok(lastTeacherIdx > 0 && firstSharedIdx > lastTeacherIdx);

  const practiceSegments = listSourceSegments("practice");
  assert.equal(
    practiceSegments.some((s) => s.path === "system-prompt.md"),
    false,
    "practice must NEVER include system-prompt.md"
  );
  assert.equal(practiceSegments[0]?.path, "practice/00-base.md");
  assert.equal(practiceSegments[1]?.path, "practice/10-doctrine.md");

  const practiceShared = practiceSegments
    .filter((s) => s.path.startsWith("shared/"))
    .map((s) => s.path.replace("shared/", ""));
  assert.deepEqual(practiceShared, [...PRACTICE_SHARED_FRAGMENTS].sort());
  assert.equal(practiceShared.includes("20-question-tools.md"), false);
  assert.equal(practiceShared.includes("25-confidence.md"), false);
  assert.equal(practiceShared.includes("30-learner-files.md"), false);
});

test("composeTeachingPracticePrompt gates saved-session-evidence, trims segments, and respects overrides", () => {
  const withoutMemory = composeTeachingPracticePrompt("practice");
  const withMemory = composeTeachingPracticePrompt("practice", { hasSessionMemory: true });
  assert.ok(withMemory.length > withoutMemory.length);

  const evidenceSegment = effectivePromptSegments("practice").find(
    (s) => s.path === SAVED_SESSION_EVIDENCE_SEGMENT
  );
  assert.ok(evidenceSegment && evidenceSegment.sourceText.trim().length > 0);
  assert.equal(withoutMemory.includes(evidenceSegment.sourceText.trim()), false);
  assert.equal(withMemory.includes(evidenceSegment.sourceText.trim()), true);

  // Override only activates when switch is explicitly true
  const overriddenOff = composeTeachingPracticePrompt("prober", {
    overrides: { "prober/10-probe-doctrine.md": "  CUSTOM PROBE OVERRIDE  " },
    switches: { "prober/10-probe-doctrine.md": false },
  });
  assert.equal(overriddenOff.includes("CUSTOM PROBE OVERRIDE"), false);

  const overriddenOn = composeTeachingPracticePrompt("prober", {
    overrides: { "prober/10-probe-doctrine.md": "  CUSTOM PROBE OVERRIDE  " },
    switches: { "prober/10-probe-doctrine.md": true },
  });
  assert.equal(overriddenOn.includes("CUSTOM PROBE OVERRIDE"), true);

  const withTopic = composeTeachingPracticePrompt("teacher", { topic: "  Chain Rule  " });
  assert.ok(withTopic.endsWith("# Session Topic\n\nFocus this session on: Chain Rule"));
});

test("loader ignores non-numeric files like README.md and strips empty segments", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sara-tp-prompts-"));
  try {
    fs.mkdirSync(path.join(tmpDir, "practice"), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, "shared"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, "system-prompt.md"), "BASE TEACHING");
    fs.writeFileSync(path.join(tmpDir, "practice", "00-base.md"), "  PRACTICE BASE  \n");
    fs.writeFileSync(path.join(tmpDir, "practice", "05-empty.md"), "   \n\t  ");
    fs.writeFileSync(path.join(tmpDir, "practice", "README.md"), "MUST NOT LOAD");
    fs.writeFileSync(path.join(tmpDir, "shared", "40-formatting.md"), "  LATEX RULES  ");
    fs.writeFileSync(path.join(tmpDir, "shared", "20-question-tools.md"), "TEACHING ONLY");

    const composed = composeTeachingPracticePrompt("practice", { promptsDir: tmpDir });
    assert.equal(composed, "PRACTICE BASE\n\n---\n\nLATEX RULES");
    assert.equal(composed.includes("MUST NOT LOAD"), false);
    assert.equal(composed.includes("BASE TEACHING"), false);
    assert.equal(composed.includes("TEACHING ONLY"), false);

    const allPaths = allSegmentPaths(tmpDir);
    assert.ok(allPaths.includes("practice/00-base.md"));
    assert.equal(allPaths.includes("practice/README.md"), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("live prompts tell the model about smiles and abc blocks, not tikz", () => {
  const prompt = composeTeachingPracticePrompt("teacher", { notationBlocks: true });
  assert.match(prompt, /# Notation blocks/);
  assert.match(prompt, /smiles fenced code block/);
  assert.match(prompt, /abc fenced code block/);
  assert.doesNotMatch(prompt, /tikz fenced code block/);
  assert.doesNotMatch(composeTeachingPracticePrompt("teacher"), /# Notation blocks/);
});
