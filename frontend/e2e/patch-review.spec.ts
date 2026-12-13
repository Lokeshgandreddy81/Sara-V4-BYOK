import { expect, test } from "@playwright/test";
import type { SubagentPatchPreviewRecord } from "../src/app/api/chatApi";

function clonePatch(patch: SubagentPatchPreviewRecord): SubagentPatchPreviewRecord {
  return structuredClone(patch);
}

function summarizePatch(patch: SubagentPatchPreviewRecord): SubagentPatchPreviewRecord {
  return {
    ...clonePatch(patch),
    changedFiles: patch.changedFiles.map(({ diff: _diff, ...rest }) => rest),
  };
}

test("chat patch review lifecycle: pending banner -> diffs & verify -> comments -> selective accept -> rollback", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem("sara-e2e-signed-out", "false");
    localStorage.setItem("sara_welcome_screen_intro_v7_e2e-sara-mobile-user", "true");
    for (const key of [
      "projects",
      "artifacts",
      "customize",
      "benchmarks",
      "roadmaps",
      "chapters",
      "scheduled_tasks",
    ]) {
      localStorage.setItem(`sara_${key}_intro_v7_e2e-sara-mobile-user`, "true");
    }
  });

  const conversationId = "patch-review-e2e-conv";
  const subagentId = "sub-1-e2e001";
  const digest = "a".repeat(64);
  let patchAvailable = false;
  let commentSeq = 0;

  let patchState: SubagentPatchPreviewRecord = {
    subagentId,
    role: "Feature Implementer",
    typeName: "implementer",
    exportPath: `subagent-exports/${subagentId}`,
    provenance: {
      requestedMode: "snapshot",
      mode: "snapshot",
      gitRepository: true,
      baseRevision: "89abcdef0123456789abcdef0123456789abcdef",
      uncommittedChanges: "copied",
      parentModifiedFiles: 0,
      parentUntrackedFiles: 0,
      skippedFiles: 0,
    },
    changedFiles: [
      {
        path: "src/calc.ts",
        status: "modified",
        diff: "--- a/src/calc.ts\n+++ b/src/calc.ts\n@@ -1,2 +1,2 @@\n-export const version = 1;\n+export const version = 2;\n",
        baseBytes: 25,
        newBytes: 25,
        baseSha256: "b".repeat(64),
        newSha256: "c".repeat(64),
      },
      {
        path: "src/helper.ts",
        status: "added",
        diff: "--- /dev/null\n+++ b/src/helper.ts\n@@ -0,0 +1 @@\n+export const helper = true;\n",
        newBytes: 28,
        newSha256: "d".repeat(64),
      },
    ],
    commandRuns: [
      {
        command: "npm test -- calc",
        exitCode: 0,
        outputSnippet: "2 tests passed cleanly",
        ranAt: 1_700_000_000_000,
      },
    ],
    verification: {
      command: "npm test -- calc",
      exitCode: 1,
      passed: false,
      outputSnippet: "expected version 2 before helper fix",
      verifiedAt: 1_700_000_001_000,
      patchDigest: digest,
      basis: "parent",
    },
    comments: [],
    digest,
    exportedAt: 1_700_000_002_000,
    applied: false,
  };

  await page.route(
    (url) => new URL(url).pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const { pathname } = url;
      const method = request.method();

      if (pathname === "/api/conversations" && method === "GET") {
        await route.fulfill({ json: { conversations: [] } });
        return;
      }
      if (pathname === "/api/conversations" && method === "POST") {
        await route.fulfill({
          status: 201,
          json: {
            conversation: {
              id: conversationId,
              title: "Patch review walkthrough",
              model: "claude-sonnet-5.5",
              createdAt: 1_700_000_000_000,
              updatedAt: 1_700_000_000_000,
            },
          },
        });
        return;
      }
      if (pathname === `/api/conversations/${conversationId}` && method === "GET") {
        await route.fulfill({ json: { conversation: { id: conversationId, messages: [] } } });
        return;
      }
      if (pathname === `/api/conversations/${conversationId}/messages` && method === "POST") {
        await route.fulfill({ json: { message: { id: `msg-${Date.now()}` } } });
        return;
      }
      if (pathname === "/api/chat/stream" && method === "POST") {
        patchAvailable = true;
        const reply = "Implementer prepared a patch across src/calc.ts and src/helper.ts.";
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: `event: token\ndata: ${JSON.stringify({ delta: reply })}\n\nevent: done\ndata: ${JSON.stringify({ content: reply })}\n\n`,
        });
        return;
      }

      const patchBase = `/api/chat/conversations/${conversationId}/patches`;
      if (pathname === patchBase && method === "GET") {
        await route.fulfill({
          json: { patches: patchAvailable ? [summarizePatch(patchState)] : [] },
        });
        return;
      }
      if (pathname === `${patchBase}/${subagentId}` && method === "GET") {
        if (!patchAvailable) {
          await route.fulfill({ status: 404, json: { error: "Patch not found." } });
          return;
        }
        await route.fulfill({ json: { patch: clonePatch(patchState) } });
        return;
      }
      if (pathname === `${patchBase}/${subagentId}/verify` && method === "POST") {
        const body = request.postDataJSON() as { digest?: string; command?: string };
        if (body.digest !== patchState.digest) {
          await route.fulfill({ status: 409, json: { error: "Digest mismatch." } });
          return;
        }
        const cmd = body.command?.trim() || "npm test -- calc";
        patchState = {
          ...patchState,
          verification: {
            command: cmd,
            exitCode: 0,
            passed: true,
            outputSnippet: "All 2 calc tests passed in [workspace]",
            verifiedAt: Date.now(),
            patchDigest: patchState.digest,
            basis: "parent",
          },
        };
        await route.fulfill({
          json: {
            verification: patchState.verification,
            patch: summarizePatch(patchState),
          },
        });
        return;
      }
      if (pathname === `${patchBase}/${subagentId}/comments` && method === "POST") {
        const body = request.postDataJSON() as {
          digest?: string;
          body?: string;
          filePath?: string;
        };
        if (body.digest !== patchState.digest || !body.body?.trim()) {
          await route.fulfill({ status: 400, json: { error: "Invalid comment request." } });
          return;
        }
        commentSeq += 1;
        const comment = {
          id: `comment-${commentSeq}`,
          body: body.body.trim(),
          ...(body.filePath ? { filePath: body.filePath } : {}),
          createdAt: Date.now(),
        };
        patchState = {
          ...patchState,
          comments: [...(patchState.comments ?? []), comment],
        };
        await route.fulfill({ json: { comment, patch: summarizePatch(patchState) } });
        return;
      }
      if (pathname === `${patchBase}/${subagentId}/apply` && method === "POST") {
        const body = request.postDataJSON() as { digest?: string; files?: string[] };
        if (body.digest !== patchState.digest) {
          await route.fulfill({ status: 409, json: { error: "Digest mismatch." } });
          return;
        }
        const existingApplied = new Set(patchState.appliedFiles ?? []);
        const candidates = body.files?.length
          ? body.files
          : patchState.changedFiles
              .map((file) => file.path)
              .filter((filePath) => !existingApplied.has(filePath));
        const newlyApplied = patchState.changedFiles.filter((file) =>
          candidates.includes(file.path)
        );
        const appliedPaths = newlyApplied.map((file) => file.path);
        const mergedApplied = Array.from(new Set([...existingApplied, ...appliedPaths]));
        const { rolledBack: _rb, rolledBackAt: _rba, ...restPatch } = patchState;
        patchState = {
          ...restPatch,
          applied: mergedApplied.length >= patchState.changedFiles.length,
          appliedAt: Date.now(),
          appliedFiles: mergedApplied,
          rollbackFiles: mergedApplied,
        };
        await route.fulfill({
          json: {
            appliedFiles: appliedPaths,
            deletedFiles: [],
            patch: summarizePatch(patchState),
          },
        });
        return;
      }
      if (pathname === `${patchBase}/${subagentId}/rollback` && method === "POST") {
        const body = request.postDataJSON() as { digest?: string; files?: string[] };
        if (body.digest !== patchState.digest) {
          await route.fulfill({ status: 409, json: { error: "Digest mismatch." } });
          return;
        }
        const toRollback = new Set(
          body.files?.length ? body.files : (patchState.appliedFiles ?? [])
        );
        const remainingApplied = (patchState.appliedFiles ?? []).filter(
          (filePath) => !toRollback.has(filePath)
        );
        const { appliedFiles: _af, appliedAt: _aa, rollbackFiles: _rf, ...restPatch } = patchState;
        patchState = {
          ...restPatch,
          applied: false,
          ...(remainingApplied.length > 0
            ? { appliedFiles: remainingApplied, rollbackFiles: remainingApplied }
            : { rolledBack: true, rolledBackAt: Date.now() }),
        };
        await route.fulfill({
          json: {
            restoredFiles: [...toRollback].filter((filePath) => filePath === "src/calc.ts"),
            removedFiles: [...toRollback].filter((filePath) => filePath === "src/helper.ts"),
            patch: summarizePatch(patchState),
          },
        });
        return;
      }

      await route.fulfill({ json: {} });
    }
  );

  await page.goto("/chat", { waitUntil: "domcontentloaded" });
  const composer = page.getByTestId("chat-composer");
  await expect(composer).toBeVisible();
  await composer.fill("Update calc version and add helper.");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByText("Implementer prepared a patch across src/calc.ts and src/helper.ts.")
  ).toBeVisible();

  // Pending patch banner and topbar review button appear after the chat turn creates an export.
  const banner = page.getByTestId("pending-patches-banner");
  await expect(banner).toBeVisible();
  await expect(page.getByTestId("chat-review-trigger")).toBeVisible();
  await banner.getByRole("button", { name: "Review patches" }).click();

  const drawer = page.getByTestId("session-review-drawer");
  await expect(drawer).toBeVisible();
  const card = drawer.getByTestId("patch-review-card");
  await expect(card).toBeVisible();

  // Base revision, changed files, diffs, command exit status, and failing verification load cleanly.
  const baseRevision = card.getByTestId("patch-base-revision");
  await expect(baseRevision).toContainText("snapshot · 89abcdef");
  await expect(baseRevision).toHaveAttribute("title", "89abcdef0123456789abcdef0123456789abcdef");
  await expect(card).toContainText("src/calc.ts");
  await expect(card).toContainText("+export const version = 2;");
  await expect(card).toContainText("npm test -- calc");
  await expect(card).toContainText("exit 0");
  await expect(card.getByTestId("patch-verification-badge")).toContainText("Failed · exit 1");

  // Re-run independent verification and confirm the badge updates to Verified · exit 0.
  await card.getByRole("button", { name: "Re-verify" }).click();
  await expect(card.getByTestId("patch-verification-badge")).toContainText("Verified · exit 0");
  await expect(card).toContainText("All 2 calc tests passed in [workspace]");

  // Record both a per-file comment and a patch-level comment.
  await card.getByRole("button", { name: "Comment on src/calc.ts" }).click();
  const fileCommentInput = card.getByRole("textbox", { name: "Comment on src/calc.ts…" });
  await fileCommentInput.fill("Keep exports additive.");
  await fileCommentInput.press("Enter");
  await expect(card).toContainText("Keep exports additive.");

  const patchCommentInput = card.getByRole("textbox", {
    name: "Add a review note for this patch…",
  });
  await patchCommentInput.fill("Verified before selective apply.");
  await patchCommentInput.press("Enter");
  await expect(card).toContainText("Verified before selective apply.");

  // Selective acceptance: apply src/calc.ts first, then accept the remaining file.
  await card.getByRole("button", { name: "Accept src/calc.ts" }).click();
  await expect(card.getByRole("button", { name: "Accept remaining (1)" })).toBeVisible();
  await card.getByRole("button", { name: "Accept remaining (1)" }).click();
  await expect(card).toContainText("Applied");

  // Roll back both applied files and confirm the Rolled back state is displayed.
  await card
    .getByRole("button", { name: /Rollback/ })
    .first()
    .click();
  await expect(card).toContainText("Rolled back");
});
