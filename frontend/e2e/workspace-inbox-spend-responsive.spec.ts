import { expect, test } from "@playwright/test";
import type {
  ChatSwarmState,
  SubagentPatchPreviewRecord,
  WorkspaceApprovalItem,
  WorkspaceChildSession,
  WorkspaceSpendDashboard,
} from "@charan-interiors/contracts";

const T0 = 1_765_000_000_000;
const CONVERSATION_ID = "conv-inbox-spend";
const RUN_ID = "run-inbox-spend";
const CHILD_A_ID = "agent-planner";
const CHILD_B_ID = "agent-impl-1";
const CHILD_C_ID = "agent-impl-2";

test("item 17: approval inbox, spend dashboard, keyboard navigation, and mobile full-screen drawers", async ({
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

  const digestB = "a".repeat(64);
  const digestC = "b".repeat(64);

  const patchB: SubagentPatchPreviewRecord = {
    subagentId: CHILD_B_ID,
    role: "Implementer A",
    typeName: "implementer",
    exportPath: `subagent-exports/${CHILD_B_ID}`,
    version: 1,
    history: [],
    provenance: {
      requestedMode: "snapshot",
      mode: "snapshot",
      gitRepository: true,
      baseRevision: "0123456789abcdef0123456789abcdef01234567",
      uncommittedChanges: "copied",
      parentModifiedFiles: 0,
      parentUntrackedFiles: 0,
      skippedFiles: 0,
    },
    changedFiles: [
      {
        path: "src/alpha.ts",
        status: "modified",
        diff: "--- a/src/alpha.ts\n+++ b/src/alpha.ts\n@@ -1 +1 @@\n-export const a = 1;\n+export const a = 2;\n",
        baseBytes: 20,
        newBytes: 20,
        baseSha256: "1".repeat(64),
        newSha256: "2".repeat(64),
      },
    ],
    commandRuns: [],
    comments: [],
    digest: digestB,
    exportedAt: T0 + 2_000,
    applied: false,
  } satisfies SubagentPatchPreviewRecord;

  const patchC: SubagentPatchPreviewRecord = {
    ...structuredClone(patchB),
    subagentId: CHILD_C_ID,
    role: "Implementer B",
    exportPath: `subagent-exports/${CHILD_C_ID}`,
    digest: digestC,
    changedFiles: [
      {
        path: "src/beta.ts",
        status: "added",
        diff: "--- /dev/null\n+++ b/src/beta.ts\n@@ -0,0 +1 @@\n+export const b = 1;\n",
        baseBytes: 0,
        newBytes: 20,
        newSha256: "3".repeat(64),
      },
    ],
  } satisfies SubagentPatchPreviewRecord;

  const swarmState = {
    swarmId: RUN_ID,
    goal: "Review approvals, spend, and responsive drawers",
    phase: "verifying",
    agents: [
      {
        id: CHILD_A_ID,
        name: "Planner",
        role: "Planner",
        objective: "Plan the changes.",
        status: "completed",
        startedAt: T0,
        durationMs: 500,
        providerId: "anthropic",
        modelId: "claude-sonnet-5.5",
      },
      {
        id: CHILD_B_ID,
        name: "Implementer A",
        role: "Implementer",
        objective: "Update alpha.ts.",
        status: "completed",
        handoffFrom: [CHILD_A_ID],
        startedAt: T0 + 600,
        durationMs: 1_400,
        providerId: "anthropic",
        modelId: "claude-sonnet-5.5",
      },
      {
        id: CHILD_C_ID,
        name: "Implementer B",
        role: "Implementer",
        objective: "Create beta.ts.",
        status: "completed",
        handoffFrom: [CHILD_A_ID],
        startedAt: T0 + 700,
        durationMs: 1_800,
        providerId: "openai",
        modelId: "gpt-5",
      },
    ],
    messages: [],
    toolEvents: [],
  } satisfies ChatSwarmState;

  const workspaceSessions = [
    {
      id: CHILD_B_ID,
      conversationId: CONVERSATION_ID,
      conversationTitle: "Inbox & spend walkthrough",
      projectId: null,
      ownerId: "e2e-sara-mobile-user",
      parentRunId: RUN_ID,
      parentAgentId: null,
      role: "Implementer A",
      typeName: "implementer",
      objective: "Update alpha.ts.",
      status: "completed",
      statusBucket: "awaiting_approval",
      toolEventsCount: 1,
      startedAt: T0 + 600,
      updatedAt: T0 + 2_000,
      finishedAt: T0 + 2_000,
      deepLink: `/chat?conversation=${CONVERSATION_ID}&run=${RUN_ID}&child=${CHILD_B_ID}`,
    },
    {
      id: CHILD_C_ID,
      conversationId: CONVERSATION_ID,
      conversationTitle: "Inbox & spend walkthrough",
      projectId: null,
      ownerId: "e2e-sara-mobile-user",
      parentRunId: RUN_ID,
      parentAgentId: null,
      role: "Implementer B",
      typeName: "implementer",
      objective: "Create beta.ts.",
      status: "completed",
      statusBucket: "awaiting_approval",
      toolEventsCount: 1,
      startedAt: T0 + 700,
      updatedAt: T0 + 2_500,
      finishedAt: T0 + 2_500,
      deepLink: `/chat?conversation=${CONVERSATION_ID}&run=${RUN_ID}&child=${CHILD_C_ID}`,
    },
  ] satisfies WorkspaceChildSession[];

  let approvalsState: WorkspaceApprovalItem[] = [
    {
      id: `perm:${RUN_ID}:perm-1`,
      kind: "permission",
      conversationId: CONVERSATION_ID,
      conversationTitle: "Inbox & spend walkthrough",
      projectId: null,
      runId: RUN_ID,
      subagentId: CHILD_B_ID,
      requester: "Implementer A",
      title: "Run unit tests in workspace",
      summary: "Execute npm test -- alpha",
      affectedResources: ["npm test -- alpha"],
      action: "sandbox_exec",
      resource: "npm test -- alpha",
      target: "npm test -- alpha",
      providerId: "anthropic",
      modelId: "claude-sonnet-5.5",
      spend: {
        usage: { inputTokens: 800, outputTokens: 200, totalTokens: 1000 },
        pricingStatus: "estimated",
        estimatedCostUsd: 0.0042,
      },
      permissionId: "perm-1",
      createdAt: T0 + 3_000,
      deepLink: `/chat?conversation=${CONVERSATION_ID}&run=${RUN_ID}&child=${CHILD_B_ID}`,
    } satisfies WorkspaceApprovalItem,
    {
      id: `patch:${CHILD_B_ID}:${digestB}`,
      kind: "patch_review",
      conversationId: CONVERSATION_ID,
      conversationTitle: "Inbox & spend walkthrough",
      projectId: null,
      runId: RUN_ID,
      subagentId: CHILD_B_ID,
      requester: "Implementer A",
      title: "Review 1 changed file",
      affectedResources: ["src/alpha.ts"],
      totalFilesCount: 1,
      digest: digestB,
      verificationPassed: true,
      createdAt: T0 + 2_000,
      deepLink: `/chat?conversation=${CONVERSATION_ID}&run=${RUN_ID}&child=${CHILD_B_ID}`,
    } satisfies WorkspaceApprovalItem,
    {
      id: `patch:${CHILD_C_ID}:${digestC}`,
      kind: "patch_review",
      conversationId: CONVERSATION_ID,
      conversationTitle: "Inbox & spend walkthrough",
      projectId: null,
      runId: RUN_ID,
      subagentId: CHILD_C_ID,
      requester: "Implementer B",
      title: "Review 1 added file",
      affectedResources: ["src/beta.ts"],
      totalFilesCount: 1,
      digest: digestC,
      verificationPassed: false,
      createdAt: T0 + 2_500,
      deepLink: `/chat?conversation=${CONVERSATION_ID}&run=${RUN_ID}&child=${CHILD_C_ID}`,
    } satisfies WorkspaceApprovalItem,
  ];

  const spendRecordedDefault = {
    ownerId: "e2e-sara-mobile-user",
    totals: {
      inputTokens: 1000,
      outputTokens: 500,
      totalTokens: 1500,
      estimatedCostUsd: 0.0042,
      billedCostUsd: 0.01,
      unpricedTokens: 250,
      runsCount: 2,
      measuredRunsCount: 1,
      unpricedRunsCount: 1,
      activeRunsCount: 0,
    },
    bounds: {
      hardDollarMode: false,
      maxRunCostUsd: 2.0,
      maxRunTokens: 250_000,
      costSource: "default",
      tokensSource: "default",
    },
    entries: [
      {
        id: CHILD_B_ID,
        conversationId: CONVERSATION_ID,
        conversationTitle: "Inbox & spend walkthrough",
        projectId: null,
        role: "Implementer A",
        status: "completed",
        providerId: "anthropic",
        modelId: "claude-sonnet-5.5",
        pricingStatus: "estimated",
        usage: { inputTokens: 800, outputTokens: 200, totalTokens: 1000 },
        estimatedCostUsd: 0.0042,
        updatedAt: T0 + 2_000,
        deepLink: `/chat?conversation=${CONVERSATION_ID}&run=${RUN_ID}&child=${CHILD_B_ID}`,
      },
    ],
  } satisfies WorkspaceSpendDashboard;

  const spendUnpricedConfigured = {
    ownerId: "e2e-sara-mobile-user",
    totals: {
      inputTokens: 300,
      outputTokens: 100,
      totalTokens: 400,
      unpricedTokens: 400,
      runsCount: 1,
      measuredRunsCount: 0,
      unpricedRunsCount: 1,
      activeRunsCount: 0,
    },
    bounds: {
      hardDollarMode: true,
      maxRunCostUsd: 1.5,
      maxRunTokens: 100_000,
      costSource: "configured",
      tokensSource: "configured",
    },
    entries: [
      {
        id: CHILD_C_ID,
        conversationId: CONVERSATION_ID,
        conversationTitle: "Inbox & spend walkthrough",
        projectId: null,
        role: "Implementer B",
        status: "completed",
        pricingStatus: "unpriced",
        usage: { inputTokens: 300, outputTokens: 100, totalTokens: 400 },
        updatedAt: T0 + 2_500,
        deepLink: `/chat?conversation=${CONVERSATION_ID}&run=${RUN_ID}&child=${CHILD_C_ID}`,
      },
    ],
  } satisfies WorkspaceSpendDashboard;

  let activeSpendPayload: WorkspaceSpendDashboard = spendRecordedDefault;
  let patchesState: SubagentPatchPreviewRecord[] = [patchB, patchC];
  const permissionDecisions: Array<{ approved: boolean; rememberScope?: string }> = [];
  const patchActions: Array<{ subagentId: string; action: "apply" | "reject" }> = [];

  const conversation = {
    id: CONVERSATION_ID,
    title: "Inbox & spend walkthrough",
    model: "claude-sonnet-5.5",
    projectId: null,
    isPinned: false,
    isArchived: false,
    createdAt: T0,
    updatedAt: T0 + 4_000,
    messages: [
      {
        id: `${CONVERSATION_ID}-user`,
        role: "user",
        content: "Run swarm and propose patches.",
        createdAt: T0,
        sequence: 1,
        metadata: {},
      },
      {
        id: `${CONVERSATION_ID}-assistant`,
        role: "assistant",
        content: "Two implementers proposed patches.",
        createdAt: T0 + 4_000,
        sequence: 2,
        metadata: { swarmState },
      },
    ],
  };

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
        await route.fulfill({ json: { projects: [] } });
        return;
      }
      if (pathname === "/api/chat/workspace/sessions" && method === "GET") {
        await route.fulfill({ json: { sessions: workspaceSessions } });
        return;
      }
      if (pathname === "/api/chat/workspace/approvals" && method === "GET") {
        await route.fulfill({
          json: {
            approvals: approvalsState,
            counts: {
              total: approvalsState.length,
              permission: approvalsState.filter((item) => item.kind === "permission").length,
              patchReview: approvalsState.filter((item) => item.kind === "patch_review").length,
            },
          },
        });
        return;
      }
      if (pathname === "/api/chat/workspace/spend" && method === "GET") {
        await route.fulfill({ json: activeSpendPayload });
        return;
      }
      if (pathname === `/api/chat/runs/${RUN_ID}/permissions/perm-1` && method === "POST") {
        const body = request.postDataJSON() as { approved: boolean; rememberScope?: string };
        permissionDecisions.push(body);
        if (!body.approved) {
          approvalsState = approvalsState.filter((item) => item.id !== `perm:${RUN_ID}:perm-1`);
          activeSpendPayload = spendUnpricedConfigured;
        }
        await route.fulfill({ json: { status: "resolved" } });
        return;
      }

      const patchBase = `/api/chat/conversations/${CONVERSATION_ID}/patches`;
      if (pathname === patchBase && method === "GET") {
        await route.fulfill({ json: { patches: patchesState } });
        return;
      }
      const patchActionMatch = new RegExp(`^${patchBase}/([^/]+)/(apply|reject)$`).exec(pathname);
      if (patchActionMatch && method === "POST") {
        const subagentId = decodeURIComponent(patchActionMatch[1]!);
        const action = patchActionMatch[2] as "apply" | "reject";
        patchActions.push({ subagentId, action });
        approvalsState = approvalsState.filter((item) => item.subagentId !== subagentId);
        patchesState = patchesState.map((patch) =>
          patch.subagentId === subagentId
            ? {
                ...patch,
                applied: action === "apply",
                rejected: action === "reject",
              }
            : patch
        );
        const updated = patchesState.find((patch) => patch.subagentId === subagentId) ?? null;
        await route.fulfill({ json: { patch: updated } });
        return;
      }

      if (pathname === `/api/chat/conversations/${CONVERSATION_ID}/subagents` && method === "GET") {
        await route.fulfill({ json: { runs: [] } });
        return;
      }
      if (
        pathname.startsWith(`/api/chat/conversations/${CONVERSATION_ID}/subagents/`) &&
        method === "GET"
      ) {
        const subagentId = decodeURIComponent(pathname.split("/").pop()!);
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
              finishedAt:
                node?.startedAt && node?.durationMs ? node.startedAt + node.durationMs : T0 + 2_000,
            },
            attempts: [],
            statusBucket: "awaiting_approval",
            deepLink: `/chat?conversation=${CONVERSATION_ID}&run=${RUN_ID}&child=${subagentId}`,
          },
        });
        return;
      }

      await route.fulfill({ json: {} });
    }
  );

  await page.goto(`/chat?conversation=${CONVERSATION_ID}`, { waitUntil: "domcontentloaded" });

  // 1. Spend dashboard: compact sidebar trigger opens modal with recorded totals and Default limits.
  const spendPanel = page.getByTestId("workspace-spend-panel");
  await expect(spendPanel).toBeVisible();
  await spendPanel.getByTestId("workspace-spend-toggle").click();
  const spendModal = page.getByTestId("workspace-spend-modal");
  await expect(spendModal).toBeVisible();
  await expect(spendModal.getByTestId("workspace-spend-total-tokens")).toHaveText("1,500 tok");
  await expect(spendModal.getByTestId("workspace-spend-estimated-usd")).toHaveText("$0.0042");
  await expect(spendModal.getByTestId("workspace-spend-billed-usd")).toHaveText("$0.0100");
  await expect(spendModal.getByTestId("workspace-spend-unpriced")).toHaveText("250 tok");
  await expect(spendModal.getByTestId("workspace-spend-bounds")).toContainText("Default");
  await page.keyboard.press("Escape");
  await expect(spendModal).toBeHidden();

  // 2. Approval inbox keyboard navigation: filter chips + items list.
  const inbox = page.getByTestId("approval-inbox");
  await expect(inbox).toBeVisible();
  await expect(inbox.getByTestId("approval-inbox-count")).toHaveText("3");

  const filterAll = inbox.getByTestId("approval-filter-all");
  await filterAll.focus();
  await page.keyboard.press("ArrowRight");
  await expect(inbox.getByTestId("approval-filter-permission")).toBeFocused();

  const firstPermItem = inbox.getByTestId("approval-item-permission").first();
  await firstPermItem.focus();
  await page.keyboard.press("ArrowDown");
  await expect(inbox.getByTestId("approval-item-patch_review").first()).toBeFocused();

  // 3. Approval inbox actions: Approve once -> Approve for run -> Deny (switches spend to Unpriced + Configured limit).
  await firstPermItem.getByRole("button", { name: "Approve once" }).click();
  await expect.poll(() => permissionDecisions.length).toBe(1);
  expect(permissionDecisions[0]).toEqual({ approved: true, rememberScope: "once" });

  await firstPermItem.getByRole("button", { name: "Approve for run" }).click();
  await expect.poll(() => permissionDecisions.length).toBe(2);
  expect(permissionDecisions[1]).toEqual({ approved: true, rememberScope: "session" });

  await firstPermItem.getByRole("button", { name: "Deny" }).click();
  await expect.poll(() => permissionDecisions.length).toBe(3);
  expect(permissionDecisions[2]).toEqual({ approved: false });
  await expect(inbox.getByTestId("approval-inbox-count")).toHaveText("2");

  // Spend dashboard now reflects Unpriced and Configured limits.
  await spendPanel.getByTestId("workspace-spend-toggle").click();
  await expect(spendModal).toBeVisible();
  await expect(spendModal.getByTestId("workspace-spend-estimated-usd")).toHaveText("Unpriced");
  await expect(spendModal.getByTestId("workspace-spend-bounds")).toContainText("Configured");
  await expect(spendModal.getByTestId("workspace-spend-bounds")).toContainText("Hard-dollar");
  await spendModal.getByRole("button", { name: "Close spend modal" }).click();
  await expect(spendModal).toBeHidden();

  // 4. Patch actions from inbox: Accept all on first patch, Reject on second patch.
  await inbox.getByRole("button", { name: "Accept all" }).first().click();
  await expect.poll(() => patchActions.length).toBe(1);
  expect(patchActions[0]).toEqual({ subagentId: CHILD_B_ID, action: "apply" });
  await expect(inbox.getByTestId("approval-inbox-count")).toHaveText("1");

  await inbox.getByRole("button", { name: "Reject" }).first().click();
  await expect.poll(() => patchActions.length).toBe(2);
  expect(patchActions[1]).toEqual({ subagentId: CHILD_C_ID, action: "reject" });
  await expect(inbox).toBeHidden();

  // 5. Workspace list keyboard navigation.
  // Agents are nested under their open chat in the sidebar.
  const sessionRows = page.getByTestId("sidebar-agent-list").getByTestId("workspace-session-row");
  await expect(sessionRows).toHaveCount(2);
  await sessionRows.nth(0).focus();
  await page.keyboard.press("ArrowDown");
  await expect(sessionRows.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(sessionRows.nth(0)).toBeFocused();

  // 6. Graph keyboard navigation.
  const swarmPanel = page.getByTestId("chat-agent-swarm").first();
  await swarmPanel.getByRole("button", { name: /^Show \d+ subagents$/ }).click();
  await swarmPanel.getByTestId("swarm-view-graph").click();

  const graph = swarmPanel.getByTestId("swarm-dependency-graph");
  const graphNodes = graph.getByTestId("swarm-graph-node");
  await expect(graphNodes).toHaveCount(3);
  await graphNodes.nth(0).focus();
  await page.keyboard.press("ArrowRight");
  await expect(graphNodes.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(graphNodes.nth(2)).toBeFocused();

  // 7. Mobile full-screen drawers at 390x844.
  await page.setViewportSize({ width: 390, height: 844 });
  // On a phone the open sidebar becomes an overlay; dismiss it like a user would.
  // The 248px sidebar sits above the scrim's centre, so tap the strip to its right.
  await page
    .getByRole("button", { name: "Close navigation" })
    .click({ position: { x: 370, y: 420 } });
  await expect(page.getByRole("button", { name: "Close navigation" })).toBeHidden();
  await graphNodes.nth(1).click();

  const inspector = page.getByTestId("agent-inspector-drawer");
  await expect(inspector).toBeVisible();
  await expect(inspector).toHaveAttribute("data-mobile-fullscreen", "true");
  const inspectorBox = await inspector.boundingBox();
  expect(inspectorBox).not.toBeNull();
  expect(inspectorBox!.width).toBeGreaterThanOrEqual(388);
  expect(inspectorBox!.height).toBeGreaterThanOrEqual(840);

  await page.keyboard.press("Escape");
  await expect(inspector).toBeHidden();

  // Open the Session Review Drawer via the chat review trigger and verify full-screen mobile size.
  await page.getByTestId("chat-review-trigger").click();
  const reviewDrawer = page.getByTestId("session-review-drawer");
  await expect(reviewDrawer).toBeVisible();
  const reviewBox = await reviewDrawer.boundingBox();
  expect(reviewBox).not.toBeNull();
  expect(reviewBox!.width).toBeGreaterThanOrEqual(388);
  expect(reviewBox!.height).toBeGreaterThanOrEqual(840);

  await page.keyboard.press("Escape");
  await expect(reviewDrawer).toBeHidden();
});
