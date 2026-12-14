import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChatSwarmState, SubagentPatchPreviewRecord } from "@charan-interiors/contracts";

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("katex/dist/katex.min.css")) {
      return { format: "module", source: "export default {};", shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { PatchReviewCard } = await import("./PatchReviewCard.js");
const { SessionReviewDrawer } = await import("./SessionReviewDrawer.js");
const { AgentInspectorDrawer } = await import("./AgentInspectorDrawer.js");

function makeSamplePatch(
  overrides: Partial<SubagentPatchPreviewRecord> = {}
): SubagentPatchPreviewRecord {
  const digest = "d".repeat(64);
  return {
    subagentId: "sub-impl-1",
    role: "Implementer",
    typeName: "implementer",
    exportPath: "subagent-exports/sub-impl-1",
    provenance: {
      requestedMode: "worktree",
      mode: "worktree",
      gitRepository: true,
      baseRevision: "9f8e7d6c5b4a3210",
    },
    changedFiles: [
      {
        path: "src/app.ts",
        status: "modified",
        diff: "--- a/src/app.ts\n+++ b/src/app.ts\n@@ -1,1 +1,1 @@\n-export const ok = false;\n+export const ok = true;",
        baseBytes: 25,
        newBytes: 24,
      },
      {
        path: "src/helper.ts",
        status: "added",
        diff: "--- /dev/null\n+++ b/src/helper.ts\n@@ -0,0 +1,1 @@\n+export const help = 1;",
        newBytes: 21,
      },
    ],
    commandRuns: [
      {
        command: "node --test src/app.test.ts",
        exitCode: 0,
        outputSnippet: "ok 1 - passes",
        ranAt: 1_700_000_000_000,
      },
    ],
    verification: {
      command: "node --test src/app.test.ts",
      exitCode: 0,
      passed: true,
      outputSnippet: "ok 1 - verified in [workspace]",
      verifiedAt: 1_700_000_010_000,
      patchDigest: digest,
      basis: "parent",
    },
    comments: [
      {
        id: "c-file",
        filePath: "src/app.ts",
        body: "Keep exported const explicit.",
        createdAt: 1_700_000_020_000,
      },
      {
        id: "c-patch",
        body: "Looks ready after tests.",
        createdAt: 1_700_000_030_000,
      },
    ],
    digest,
    exportedAt: 1_700_000_000_000,
    applied: false,
    appliedFiles: ["src/app.ts"],
    ...overrides,
  };
}

test("PatchReviewCard renders base revision, diffs, commands, verification status, per-file actions, and comments using the design system", () => {
  const markup = renderToStaticMarkup(
    createElement(PatchReviewCard, {
      patch: makeSamplePatch(),
      defaultExpanded: true,
      actionState: {
        error: "Parent changed externally",
        conflicts: ["src/helper.ts"],
      },
      onApply: () => undefined,
      onReject: () => undefined,
      onVerify: () => undefined,
      onComment: async () => true,
    })
  );

  // Design system tokens: editorial serif heading, rounded-full pills, tabular-nums, clean borders.
  assert.match(markup, /font-serif/);
  assert.match(markup, /rounded-full/);
  assert.match(markup, /tabular-nums/);
  assert.match(markup, /border-\[var\(--border-weak/);

  // Base revision, partial status, verification status, command result, and diff lines.
  assert.match(markup, /worktree · 9f8e7d6c/);
  assert.match(markup, /Partial · 1\/2/);
  assert.match(markup, /Verified · exit 0/);
  assert.match(markup, /node --test src\/app\.test\.ts/);
  assert.match(markup, /verified in \[workspace\]/);
  assert.match(markup, /src\/app\.ts/);
  assert.match(markup, /src\/helper\.ts/);
  assert.match(markup, /\+export const ok = true;/);

  // Per-file state: src/app.ts shows Applied; src/helper.ts has per-file Accept; patch shows Accept remaining (1) + Reject.
  assert.match(markup, />Applied</);
  assert.match(markup, /aria-label="Accept src\/helper\.ts"/);
  assert.match(markup, /Accept remaining \(1\)/);
  assert.match(markup, />Reject</);

  // Both per-file and patch-level comments plus conflict alert render clearly.
  assert.match(markup, /Keep exported const explicit\./);
  assert.match(markup, /Looks ready after tests\./);
  assert.match(markup, /Parent changed externally/);
  assert.match(markup, /Conflicts: src\/helper\.ts/);
});

test("PatchReviewCard surfaces non-git snapshot, stale/failing verification, and hides apply/reject once rejected", () => {
  const failingMarkup = renderToStaticMarkup(
    createElement(PatchReviewCard, {
      patch: makeSamplePatch({
        provenance: { requestedMode: "snapshot", mode: "snapshot", gitRepository: false },
        appliedFiles: [],
        verification: {
          command: "npm test",
          exitCode: 2,
          passed: false,
          verifiedAt: 1_700_000_010_000,
          patchDigest: "e".repeat(64),
          basis: "parent",
        },
        rejected: true,
      }),
      defaultExpanded: true,
      onApply: () => undefined,
      onReject: () => undefined,
      onVerify: () => undefined,
      onComment: async () => true,
    })
  );

  assert.match(failingMarkup, /snapshot · no git HEAD/);
  assert.match(failingMarkup, /Verification stale/);
  assert.match(failingMarkup, />Rejected</);
  assert.doesNotMatch(failingMarkup, /Accept all/);
  assert.doesNotMatch(failingMarkup, />Reject</);
});

test("SessionReviewDrawer and AgentInspectorDrawer integrate PatchReviewCard proposals", () => {
  const patch = makeSamplePatch();
  const drawerMarkup = renderToStaticMarkup(
    createElement(SessionReviewDrawer, {
      items: [],
      patches: [patch],
      onClose: () => undefined,
      onApplyPatch: () => undefined,
    })
  );
  assert.match(drawerMarkup, /Patch proposals/);
  assert.match(drawerMarkup, /Implementer/);
  assert.doesNotMatch(drawerMarkup, /Generated code blocks, diagrams, and agent files/);

  const swarm: ChatSwarmState = {
    swarmId: "swarm-1",
    goal: "Apply isolated edits",
    phase: "completed",
    agents: [
      {
        id: "sub-impl-1",
        name: "Implementer",
        role: "Implementer",
        objective: "Edit app.ts",
        status: "completed",
      },
    ],
    messages: [],
    toolEvents: [],
  };
  const inspectorMarkup = renderToStaticMarkup(
    createElement(AgentInspectorDrawer, {
      swarm,
      agent: swarm.agents[0]!,
      patchPreview: patch,
      onClose: () => undefined,
      onApplyPatch: () => undefined,
      onVerifyPatch: () => undefined,
    })
  );
  assert.match(inspectorMarkup, /aria-label="Patch proposal"/);
  assert.match(inspectorMarkup, /Verified · exit 0/);
});

test("PatchReviewCard renders rollback actions and Rolled back status pill cleanly", () => {
  const withBackup = renderToStaticMarkup(
    createElement(PatchReviewCard, {
      patch: makeSamplePatch({
        rollbackFiles: ["src/app.ts"],
      }),
      defaultExpanded: true,
      onApply: () => undefined,
      onRollback: () => undefined,
    })
  );
  assert.match(withBackup, /Rollback \(1\)/);
  assert.match(withBackup, /aria-label="Rollback src\/app\.ts"/);

  const rolledBack = renderToStaticMarkup(
    createElement(PatchReviewCard, {
      patch: makeSamplePatch({
        applied: false,
        appliedFiles: [],
        rolledBack: true,
        rolledBackAt: 1_700_000_050_000,
      }),
      defaultExpanded: true,
      onApply: () => undefined,
      onRollback: () => undefined,
    })
  );
  assert.match(rolledBack, />Rolled back</);
  assert.doesNotMatch(rolledBack, /aria-label="Rollback src\/app\.ts"/);
});

test("PatchReviewCard shows the version timeline and a revision request form", () => {
  const patch = makeSamplePatch({
    appliedFiles: [],
    version: 3,
    history: [
      {
        version: 1,
        digest: "1".repeat(64),
        exportedAt: 1_700_000_000_000,
        baseRevision: "9f8e7d6c5b4a3210",
        files: [{ path: "src/app.ts", status: "modified", newSha256: "e".repeat(64) }],
        verification: { command: "npm test", exitCode: 1, passed: false, verifiedAt: 1 },
        commentsCount: 2,
        outcome: "revision_requested",
        revisionRequest: { note: "Handle the empty case", requestedAt: 2 },
      },
      {
        version: 2,
        digest: "2".repeat(64),
        exportedAt: 1_700_000_100_000,
        files: [{ path: "src/helper.ts", status: "added" }],
        commentsCount: 0,
        outcome: "superseded",
      },
    ],
  });
  const markup = renderToStaticMarkup(
    createElement(PatchReviewCard, {
      patch,
      defaultExpanded: true,
      onComment: () => true,
      onRequestRevision: () => true,
    })
  );
  assert.match(markup, /data-testid="patch-version"[^>]*>v3</);
  assert.match(markup, /aria-label="Version history"/);
  const versions = [...markup.matchAll(/data-testid="patch-version-row" data-version="(\d)"/g)].map(
    (match) => match[1]
  );
  assert.deepEqual(versions, ["3", "2", "1"]);
  assert.match(markup, /Revision requested/);
  assert.match(markup, /Revision note: Handle the empty case/);
  assert.match(markup, /Failed · exit 1 · 2 comments/);
  assert.match(markup, /#11111111/);
  assert.match(markup, /aria-label="Request revision"/);
  assert.match(markup, /aria-label="Revision note"/);
});

test("PatchReviewCard marks a version sent back for revision and hides the form once applied", () => {
  const sentBack = renderToStaticMarkup(
    createElement(PatchReviewCard, {
      patch: makeSamplePatch({
        appliedFiles: [],
        revisionRequest: { note: "Split the helper", requestedAt: 5 },
      }),
      defaultExpanded: true,
      onRequestRevision: () => true,
    })
  );
  assert.match(sentBack, /rounded-full[^"]*">Revision requested</);
  assert.match(sentBack, /data-testid="patch-revision-request"/);
  assert.match(sentBack, /Split the helper/);
  assert.doesNotMatch(sentBack, /aria-label="Revision note"/);

  const applied = renderToStaticMarkup(
    createElement(PatchReviewCard, {
      patch: makeSamplePatch({ applied: true }),
      defaultExpanded: true,
      onRequestRevision: () => true,
    })
  );
  assert.doesNotMatch(applied, /Request revision|patch-version-history/);
});
