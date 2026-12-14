import { expect, test } from "@playwright/test";
import type { ChatSwarmState } from "@charan-interiors/contracts";
import type { SubagentPatchPreviewRecord } from "../src/app/api/chatApi";

const T0 = 1_765_000_000_000;
const CONVERSATION_ID = "conv-artifact-center";
const RUN_ID = "run-artifact-center";
const IMPL_ID = "agent-impl";

function clonePatch(patch: SubagentPatchPreviewRecord): SubagentPatchPreviewRecord {
  return structuredClone(patch);
}

function summarizePatch(patch: SubagentPatchPreviewRecord): SubagentPatchPreviewRecord {
  return {
    ...clonePatch(patch),
    changedFiles: patch.changedFiles.map(({ diff: _diff, ...rest }) => rest),
  };
}

test("artifact center: version timeline, request revision, and dependency graph/split views", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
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

  const v1Digest = "1".repeat(64);
  const v2Digest = "2".repeat(64);

  let patchState: SubagentPatchPreviewRecord = {
    subagentId: IMPL_ID,
    role: "Implementer",
    typeName: "implementer",
    exportPath: `subagent-exports/${IMPL_ID}`,
    version: 2,
    history: [
      {
        version: 1,
        digest: v1Digest,
        baseRevision: "89abcdef0123456789abcdef0123456789abcdef",
        exportedAt: T0 + 1_000,
        outcome: "revision_requested",
        commentsCount: 1,
        files: [
          {
            path: "src/calc.ts",
            status: "modified",
            newSha256: "c".repeat(64),
          },
        ],
        verification: {
          command: "npm test -- calc",
          exitCode: 1,
          passed: false,
          verifiedAt: T0 + 1_200,
        },
        revisionRequest: {
          note: "Handle negative inputs.",
          requestedAt: T0 + 1_500,
        },
      },
    ],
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
        newSha256: "d".repeat(64),
      },
    ],
    commandRuns: [
      {
        command: "npm test -- calc",
        exitCode: 0,
        outputSnippet: "2 tests passed",
        ranAt: T0 + 2_000,
      },
    ],
    verification: {
      command: "npm test -- calc",
      exitCode: 0,
      passed: true,
      outputSnippet: "All 2 calc tests passed",
      verifiedAt: T0 + 2_500,
      patchDigest: v2Digest,
      basis: "parent",
    },
    comments: [],
    digest: v2Digest,
    exportedAt: T0 + 3_000,
    applied: false,
  };

  const swarmState: ChatSwarmState = {
    swarmId: RUN_ID,
    goal: "Implement and verify calc update",
    phase: "verifying",
    agents: [
      {
        id: "agent-planner",
        name: "Planner",
        role: "Planner",
        objective: "Plan the calc update.",
        status: "completed",
        startedAt: T0,
        finishedAt: T0 + 500,
        modelId: "claude-sonnet-5-5",
        catalogModelId: "claude-sonnet-5.5",
        providerId: "anthropic",
      },
      {
        id: IMPL_ID,
        name: "Implementer",
        role: "Implementer",
        objective: "Apply the calc fix.",
        status: "completed",
        handoffFrom: ["agent-planner"],
        startedAt: T0 + 600,
        finishedAt: T0 + 3_000,
        modelId: "claude-sonnet-5-5",
        catalogModelId: "claude-sonnet-5.5",
        providerId: "anthropic",
      },
      {
        id: "agent-verifier",
        name: "Verifier",
        role: "Verifier",
        objective: "Verify the calc fix.",
        status: "running",
        handoffFrom: [IMPL_ID],
        startedAt: T0 + 3_100,
        modelId: "claude-sonnet-5-5",
        catalogModelId: "claude-sonnet-5.5",
        providerId: "anthropic",
      },
    ],
    messages: [],
    toolEvents: [],
  };

  const conversation = {
    id: CONVERSATION_ID,
    title: "Artifact center walkthrough",
    model: "claude-sonnet-5.5",
    projectId: "proj-alpha",
    isPinned: false,
    isArchived: false,
    createdAt: T0,
    updatedAt: T0 + 4_000,
    messages: [
      {
        id: `${CONVERSATION_ID}-user`,
        role: "user",
        content: "Fix calc and verify it.",
        createdAt: T0,
        sequence: 1,
        metadata: {},
      },
      {
        id: `${CONVERSATION_ID}-assistant`,
        role: "assistant",
        content: "Swarm completed planning and implementation.",
        createdAt: T0 + 4_000,
        sequence: 2,
        metadata: { swarmState },
      },
    ],
  };

  const revisionRequests: Array<{ digest?: string; note?: string }> = [];
  const childMessages: Array<{ subagentId: string; message: string }> = [];

  await page.route(
    (url) => new URL(url).pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const { pathname } = url;
      const method = request.method();

      if (pathname === "/api/conversations" && method === "GET") {
        const { messages: _m, ...summary } = conversation;
        await route.fulfill({ json: { conversations: [summary] } });
        return;
      }
      if (pathname === `/api/conversations/${CONVERSATION_ID}` && method === "GET") {
        await route.fulfill({ json: { conversation } });
        return;
      }
      if (pathname === "/api/projects" && method === "GET") {
        await route.fulfill({
          json: {
            projects: [
              {
                id: "proj-alpha",
                name: "Alpha project",
                colorTag: "indigo",
                createdAt: T0,
                updatedAt: T0,
                sessionCount: 1,
              },
            ],
          },
        });
        return;
      }
      if (pathname === "/api/chat/workspace/sessions" && method === "GET") {
        await route.fulfill({ json: { sessions: [] } });
        return;
      }
      if (pathname === `/api/chat/conversations/${CONVERSATION_ID}/subagents` && method === "GET") {
        await route.fulfill({ json: { runs: [] } });
        return;
      }
      const childDetailMatch =
        /^\/api\/chat\/conversations\/([^/]+)\/subagents\/([^/]+)(?:\/(message))?$/.exec(pathname);
      if (childDetailMatch) {
        const subagentId = decodeURIComponent(childDetailMatch[2]!);
        const action = childDetailMatch[3];
        if (!action && method === "GET") {
          const node = swarmState.agents.find((agent) => agent.id === subagentId);
          await route.fulfill({
            json: {
              run: {
                id: subagentId,
                conversationId: CONVERSATION_ID,
                parentRunId: RUN_ID,
                parentAgentId: null,
                role: node?.role ?? "Specialist",
                typeName: "implementer",
                objective: node?.objective ?? "",
                status: node?.status ?? "completed",
                toolEvents: [],
                messages: [],
                startedAt: T0,
                updatedAt: T0,
                finishedAt: node?.finishedAt ?? null,
              },
              attempts: [],
              statusBucket: "active",
              deepLink: `/chat?conversation=${CONVERSATION_ID}&run=${RUN_ID}&child=${subagentId}`,
            },
          });
          return;
        }
        if (action === "message" && method === "POST") {
          const body = request.postDataJSON() as { message?: string };
          childMessages.push({ subagentId, message: body.message ?? "" });
          await route.fulfill({
            json: { ok: true, status: "replied", reply: "Revision acknowledged." },
          });
          return;
        }
      }

      const patchBase = `/api/chat/conversations/${CONVERSATION_ID}/patches`;
      if (pathname === patchBase && method === "GET") {
        await route.fulfill({ json: { patches: [summarizePatch(patchState)] } });
        return;
      }
      if (pathname === `${patchBase}/${IMPL_ID}` && method === "GET") {
        await route.fulfill({ json: { patch: clonePatch(patchState) } });
        return;
      }
      if (pathname === `${patchBase}/${IMPL_ID}/request-revision` && method === "POST") {
        const body = request.postDataJSON() as { digest?: string; note?: string };
        revisionRequests.push(body);
        patchState = {
          ...patchState,
          revisionRequest: {
            note: body.note?.trim() ?? "",
            requestedAt: Date.now(),
          },
        };
        await route.fulfill({
          json: {
            revisionRequest: patchState.revisionRequest,
            patch: summarizePatch(patchState),
          },
        });
        return;
      }

      await route.fulfill({ json: {} });
    }
  );

  await page.goto(`/chat?conversation=${CONVERSATION_ID}`, { waitUntil: "domcontentloaded" });

  // Open the Session Review Drawer via the pending patches banner.
  const banner = page.getByTestId("pending-patches-banner");
  await expect(banner).toBeVisible();
  await banner.getByRole("button", { name: "Review patches" }).click();

  const drawer = page.getByTestId("session-review-drawer");
  await expect(drawer).toBeVisible();
  const card = drawer.getByTestId("patch-review-card");
  await expect(card).toBeVisible();

  // Version timeline: v2 pill, newest-first rows, outcome pill, and digests.
  await expect(card.getByTestId("patch-version")).toHaveText("v2");
  const versionRows = card.getByTestId("patch-version-row");
  await expect(versionRows).toHaveCount(2);
  await expect(versionRows.nth(0)).toHaveAttribute("data-version", "2");
  await expect(versionRows.nth(0)).toContainText("Current");
  await expect(versionRows.nth(0)).toContainText(`#${v2Digest.slice(0, 8)}`);
  await expect(versionRows.nth(1)).toHaveAttribute("data-version", "1");
  await expect(versionRows.nth(1)).toContainText("Revision requested");
  await expect(versionRows.nth(1)).toContainText(`#${v1Digest.slice(0, 8)}`);

  // Request revision: submit note -> POST request-revision -> notice -> POST child message.
  const revisionNote = "Also add a unit test for zero.";
  await card.getByRole("textbox", { name: "Revision note" }).fill(revisionNote);
  await card.getByRole("button", { name: "Request revision" }).click();

  await expect.poll(() => revisionRequests.length).toBe(1);
  expect(revisionRequests[0]).toEqual({ digest: v2Digest, note: revisionNote });
  await expect(card.getByTestId("patch-revision-request")).toContainText("Sent back for revision");
  await expect(card.getByTestId("patch-revision-request")).toContainText(revisionNote);

  await expect.poll(() => childMessages.length).toBe(1);
  expect(childMessages[0]!.subagentId).toBe(IMPL_ID);
  expect(childMessages[0]!.message).toContain(revisionNote);

  // Close the review drawer so we can interact with the swarm panel.
  await drawer.getByRole("button", { name: /Close/i }).first().click();

  // Graph view: switch to Graph, verify nodes & edges, click a node to open inspector.
  const swarmPanel = page.getByTestId("chat-agent-swarm").first();
  await expect(swarmPanel).toBeVisible();
  // A finished swarm starts collapsed; expand it to reach the view toggle.
  await swarmPanel.getByRole("button", { name: /^Show \d+ subagents$/ }).click();
  await swarmPanel.getByTestId("swarm-view-graph").click();

  const graph = swarmPanel.getByTestId("swarm-dependency-graph");
  await expect(graph).toBeVisible();
  await expect(graph.getByTestId("swarm-graph-node")).toHaveCount(3);
  await expect(graph.getByTestId("swarm-graph-edge")).toHaveCount(2);

  await graph.getByTestId("swarm-graph-node").filter({ hasText: "Implementer" }).click();
  const inspector = page.getByTestId("agent-inspector-drawer");
  await expect(inspector).toBeVisible();
  await expect(inspector.getByRole("heading", { name: "Implementer", level: 2 })).toBeVisible();
  await inspector.getByRole("button", { name: "Back to chat" }).click();
  await expect(inspector).toBeHidden();

  // Switch back to List view (Split view is removed to avoid duplicate lists).
  await expect(swarmPanel.getByTestId("swarm-view-split")).toHaveCount(0);
  await swarmPanel.getByTestId("swarm-view-list").click();
  await expect(swarmPanel.getByTestId("compact-task-list")).toBeVisible();
  await expect(swarmPanel.getByTestId("swarm-dependency-graph")).toBeHidden();
});
