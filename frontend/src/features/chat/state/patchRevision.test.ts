import assert from "node:assert/strict";
import test from "node:test";
import type { SubagentPatchPreviewRecord } from "@charan-interiors/contracts";
import { buildPatchRevisionPrompt } from "./patchRevision.js";

const patch = {
  subagentId: "child-1",
  role: "Implementer",
  typeName: "implementer",
  exportPath: "subagent-exports/child-1",
  provenance: { requestedMode: "snapshot", mode: "snapshot", gitRepository: true },
  changedFiles: [{ path: "src/a.ts", status: "modified" }],
  commandRuns: [],
  digest: "a".repeat(64),
  exportedAt: 1,
  applied: false,
  version: 2,
  comments: [
    { id: "1", body: "Overall fine", createdAt: 1 },
    { id: "2", body: "Rename the helper", filePath: "src/a.ts", createdAt: 2 },
  ],
} satisfies SubagentPatchPreviewRecord;

test("revision prompt carries the version, the note and only file comments", () => {
  const prompt = buildPatchRevisionPrompt(patch, "  Use a named constant  ");
  assert.match(prompt, /patch \(version 2\) back for revision/);
  assert.match(prompt, /^Reviewer note: Use a named constant$/m);
  assert.match(prompt, /^- src\/a\.ts: Rename the helper$/m);
  assert.doesNotMatch(prompt, /Overall fine/);
});

test("revision prompt omits the file comment block when there are none", () => {
  const { version: _version, ...unversioned } = patch;
  const prompt = buildPatchRevisionPrompt({ ...unversioned, comments: [] }, "Fix");
  assert.doesNotMatch(prompt, /File comments|\(version/);
});
