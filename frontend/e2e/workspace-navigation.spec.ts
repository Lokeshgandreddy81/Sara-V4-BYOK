import { expect, test, type Page } from "@playwright/test";
import type {
  ChatSubagentNode,
  ChatSwarmState,
  WorkspaceChildSession,
} from "@charan-interiors/contracts";

const OWNER = "e2e-sara-mobile-user";
const T0 = 1_765_000_000_000;

interface ChildSeed {
  id: string;
  conversationId: string;
  runId: string;
  projectId: string | null;
  name: string;
  status: ChatSubagentNode["status"];
  bucket: WorkspaceChildSession["statusBucket"];
}

const CHILDREN: ChildSeed[] = [
  {
    id: "child-active",
    conversationId: "conv-alpha",
    runId: "run-alpha",
    projectId: "proj-alpha",
    name: "Schema mapper",
    status: "running",
    bucket: "active",
  },
  {
    id: "child-approval",
    conversationId: "conv-alpha",
    runId: "run-alpha",
    projectId: "proj-alpha",
    name: "Patch writer",
    status: "completed",
    bucket: "awaiting_approval",
  },
  {
    id: "child-interrupted",
    conversationId: "conv-beta",
    runId: "run-beta",
    projectId: "proj-beta",
    name: "Tokenizer fixer",
    status: "failed",
    bucket: "interrupted",
  },
  {
    id: "child-finished",
    conversationId: "conv-beta",
    runId: "run-beta",
    projectId: "proj-beta",
    name: "Docs reviewer",
    status: "completed",
    bucket: "finished",
  },
];

const CONVERSATIONS = [
  { id: "conv-alpha", title: "Alpha migration", projectId: "proj-alpha", runId: "run-alpha" },
  { id: "conv-beta", title: "Beta parser", projectId: "proj-beta", runId: "run-beta" },
];

function agentNode(child: ChildSeed): ChatSubagentNode {
  return {
    id: child.id,
    name: child.name,
    role: "Implementer",
    objective: `Objective for ${child.name}.`,
    status: child.status,
    startedAt: T0,
    ...(child.status === "failed" ? { error: "Provider rejected the request" } : {}),
    modelId: "claude-sonnet-5-5",
    catalogModelId: "claude-sonnet-5.5",
    providerId: "anthropic",
    contextManifest: {
      workspaceMode: "snapshot",
      baseRevision: "89abcdef0123456789abcdef0123456789abcdef",
      uncommittedChanges: "copied",
      attachedDocuments: ["design-notes.md"],
      delegatedInstruction: `Only touch files owned by ${child.name}.`,
    },
    effectiveAccess: {
      tools: ["read_file", "apply_patch"],
      workspace: "isolated-preview",
      canRunCommands: false,
      changesApplied: "after-review",
      browsing: "none",
    },
    steeringReceipts: [
      {
        id: `steer-${child.id}`,
        message: "Prefer the smallest diff",
        status: "applied",
        createdAt: T0 + 1_000,
      },
    ],
  };
}

function swarmFor(runId: string): ChatSwarmState {
  return {
    swarmId: runId,
    goal: "Coordinate child sessions",
    phase: "completed",
    agents: CHILDREN.filter((child) => child.runId === runId).map(agentNode),
    messages: [],
    toolEvents: CHILDREN.filter((child) => child.runId === runId).map((child) => ({
      id: `tool-${child.id}`,
      agentId: child.id,
      toolName: "read_file",
      status: "completed" as const,
      summary: `Read sources for ${child.name}`,
      startedAt: T0 + 500,
      durationMs: 120,
    })),
  };
}

function storedConversation(conversation: (typeof CONVERSATIONS)[number]) {
  return {
    id: conversation.id,
    title: conversation.title,
    model: "claude-sonnet-5.5",
    projectId: conversation.projectId,
    isPinned: false,
    isArchived: false,
    createdAt: T0,
    updatedAt: T0 + 10_000,
    messages: [
      {
        id: `${conversation.id}-user`,
        role: "user",
        content: `Kick off ${conversation.title}`,
        createdAt: T0,
        sequence: 1,
        metadata: {},
      },
      {
        id: `${conversation.id}-assistant`,
        role: "assistant",
        content: `Coordinated ${conversation.title}.`,
        createdAt: T0 + 5_000,
        sequence: 2,
        metadata: { swarmState: swarmFor(conversation.runId) },
      },
    ],
  };
}

function session(child: ChildSeed): WorkspaceChildSession {
  const conversation = CONVERSATIONS.find((item) => item.id === child.conversationId)!;
  const node = agentNode(child);
  return {
    id: child.id,
    conversationId: child.conversationId,
    conversationTitle: conversation.title,
    projectId: child.projectId,
    ownerId: OWNER,
    parentRunId: child.runId,
    parentAgentId: null,
    role: node.role,
    typeName: "implementer",
    objective: node.objective,
    status: child.status as WorkspaceChildSession["status"],
    statusBucket: child.bucket,
    ...(child.bucket === "awaiting_approval"
      ? { awaitingApprovalReason: "patch_review" as const, pendingPatchFilesCount: 2 }
      : {}),
    modelId: "claude-sonnet-5-5",
    catalogModelId: "claude-sonnet-5.5",
    providerId: "anthropic",
    toolEventsCount: 1,
    attemptCount: child.status === "failed" ? 2 : 1,
    startedAt: T0,
    updatedAt: T0 + 5_000,
    finishedAt: child.status === "running" ? null : T0 + 5_000,
    deepLink: `/chat?conversation=${child.conversationId}&run=${child.runId}&child=${child.id}`,
  };
}

function persistedRun(child: ChildSeed) {
  const node = agentNode(child);
  return {
    id: child.id,
    conversationId: child.conversationId,
    parentRunId: child.runId,
    parentAgentId: null,
    role: node.role,
    typeName: "implementer",
    objective: node.objective,
    status: child.status,
    toolEvents: [],
    messages: [],
    startedAt: T0,
    // Older than the snapshot so the stored swarm status stays authoritative.
    updatedAt: T0,
    finishedAt: null,
    metadata: {
      modelId: node.modelId,
      catalogModelId: node.catalogModelId,
      providerId: node.providerId,
      contextManifest: node.contextManifest,
      effectiveAccess: node.effectiveAccess,
      steeringReceipts: node.steeringReceipts,
    },
  };
}

function attemptsFor(child: ChildSeed) {
  const initial = {
    id: child.id,
    attemptNumber: 1,
    kind: "initial",
    status: child.status,
    startedAt: T0,
    modelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    ...(child.status === "failed" ? { error: "Provider rejected the request" } : {}),
  };
  if (child.status !== "failed") return [initial];
  return [
    initial,
    {
      id: `followup-${child.id}`,
      attemptNumber: 2,
      kind: "followup",
      status: "failed",
      startedAt: T0 + 2_000,
      finishedAt: T0 + 4_000,
      error: "Retry hit the same tokenizer bug",
    },
  ];
}

interface Calls {
  cancel: string[];
  retry: Array<{ subagentId: string; message: string }>;
  branch: string[];
}

async function mockApi(page: Page, calls: Calls) {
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

  const branchConversation = {
    id: "conv-branch",
    title: "Branch: Tokenizer fixer",
    model: "claude-sonnet-5.5",
    projectId: "proj-beta",
    isPinned: false,
    isArchived: false,
    createdAt: T0 + 20_000,
    updatedAt: T0 + 20_000,
    messages: [
      {
        id: "branch-seed",
        role: "assistant",
        content: "Branched from Tokenizer fixer with its objective and findings.",
        createdAt: T0 + 20_000,
        sequence: 1,
        metadata: {},
      },
    ],
  };
  let branched = false;

  await page.route(
    (url) => new URL(url).pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const { pathname } = url;
      const method = request.method();

      if (pathname === "/api/conversations" && method === "GET") {
        const summaries = CONVERSATIONS.map(storedConversation).map(
          ({ messages: _messages, ...summary }) => summary
        );
        if (branched) {
          const { messages: _messages, ...summary } = branchConversation;
          summaries.unshift(summary);
        }
        await route.fulfill({ json: { conversations: summaries } });
        return;
      }
      const conversationMatch = /^\/api\/conversations\/([^/]+)$/.exec(pathname);
      if (conversationMatch && method === "GET") {
        const id = decodeURIComponent(conversationMatch[1]!);
        const conversation =
          id === branchConversation.id
            ? branchConversation
            : CONVERSATIONS.find((item) => item.id === id);
        if (!conversation) {
          await route.fulfill({ status: 404, json: { error: "Not found" } });
          return;
        }
        await route.fulfill({
          json: {
            conversation: "runId" in conversation ? storedConversation(conversation) : conversation,
          },
        });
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
              {
                id: "proj-beta",
                name: "Beta project",
                colorTag: "emerald",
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
        await route.fulfill({ json: { sessions: CHILDREN.map(session) } });
        return;
      }

      const subagentsMatch = /^\/api\/chat\/conversations\/([^/]+)\/subagents$/.exec(pathname);
      if (subagentsMatch && method === "GET") {
        const id = decodeURIComponent(subagentsMatch[1]!);
        await route.fulfill({
          json: {
            runs: CHILDREN.filter((child) => child.conversationId === id).map(persistedRun),
          },
        });
        return;
      }
      const childMatch =
        /^\/api\/chat\/conversations\/([^/]+)\/subagents\/([^/]+)(?:\/(message|branch))?$/.exec(
          pathname
        );
      if (childMatch) {
        const conversationId = decodeURIComponent(childMatch[1]!);
        const childId = decodeURIComponent(childMatch[2]!);
        const action = childMatch[3];
        const child = CHILDREN.find(
          (item) => item.id === childId && item.conversationId === conversationId
        );
        if (!child) {
          await route.fulfill({ status: 404, json: { error: "Child session not found." } });
          return;
        }
        if (!action && method === "GET") {
          await route.fulfill({
            json: {
              run: persistedRun(child),
              attempts: attemptsFor(child),
              statusBucket: child.bucket,
              deepLink: session(child).deepLink,
            },
          });
          return;
        }
        if (action === "message" && method === "POST") {
          const body = request.postDataJSON() as { message?: string };
          calls.retry.push({ subagentId: childId, message: body.message ?? "" });
          await route.fulfill({
            json: { ok: true, status: "replied", reply: "Retry succeeded: tokenizer fixed." },
          });
          return;
        }
        if (action === "branch" && method === "POST") {
          calls.branch.push(childId);
          branched = true;
          await route.fulfill({
            status: 201,
            json: {
              conversation: branchConversation,
              branchUrl: `/chat?conversation=${branchConversation.id}`,
            },
          });
          return;
        }
      }
      const cancelMatch = /^\/api\/chat\/swarm\/([^/]+)\/agents\/([^/]+)\/cancel$/.exec(pathname);
      if (cancelMatch && method === "POST") {
        calls.cancel.push(decodeURIComponent(cancelMatch[2]!));
        await route.fulfill({ json: { status: "pending" } });
        return;
      }
      if (/\/patches$/.test(pathname) && method === "GET") {
        await route.fulfill({ json: { patches: [] } });
        return;
      }

      await route.fulfill({ json: {} });
    }
  );
}

function sessionRow(page: Page, childId: string) {
  return page.locator(`[data-testid="workspace-session-row"][data-child-id="${childId}"]`);
}

test("workspace navigation: sidebar filters, deep links, reload, detail pane and child actions", async ({
  page,
}) => {
  const calls: Calls = { cancel: [], retry: [], branch: [] };
  await page.setViewportSize({ width: 1440, height: 960 });
  await mockApi(page, calls);

  await page.goto("/chat?conversation=conv-beta", { waitUntil: "domcontentloaded" });
  // Agents nest under the chat that started them; there is no flat list above Recents.
  await expect(page.getByTestId("workspace-activity")).toHaveCount(0);
  const betaGroup = page.getByRole("group", { name: "Conversation: Beta parser" });
  const betaCount = betaGroup.getByTestId("sidebar-agent-count");
  await expect(betaCount).toHaveAttribute("data-status-bucket", "interrupted");
  const betaAgents = page.getByRole("list", { name: "Agents in Beta parser" });
  await expect(betaAgents.getByTestId("workspace-session-row")).toHaveCount(2);
  await expect(betaAgents).not.toContainText("Beta parser");
  // Alpha is not open, but it has a live agent, so its agents show too.
  const alphaCount = page
    .getByRole("group", { name: "Conversation: Alpha migration" })
    .getByTestId("sidebar-agent-count");
  await expect(alphaCount).toHaveAttribute("data-status-bucket", "awaiting_approval");

  // The count pill opens that chat's agents workspace: every agent on the left, the chat in
  // the middle, and the most urgent agent (the one awaiting approval) on the right.
  await alphaCount.click();
  const rail = page.getByTestId("agents-workspace-rail");
  await expect(rail).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Chat history" })).toBeHidden();
  await expect(rail.getByRole("button", { name: "Back to Alpha migration" })).toBeVisible();
  const railRows = rail.getByTestId("agents-workspace-row");
  await expect(railRows).toHaveCount(2);
  await expect(railRows.first()).toHaveAttribute("data-agent-id", "child-approval");
  const drawer = page.getByTestId("agent-inspector-drawer");
  await expect(drawer.getByRole("heading", { name: "Patch writer" })).toBeVisible();
  await expect(railRows.first()).toHaveAttribute("aria-current", "true");
  // The chat stays in the middle, not covered by the agent.
  await expect(page.getByTestId("compact-task-list").first()).toBeVisible();
  await expect(page.locator('[data-agent-view="full"]')).toHaveCount(0);
  await expect(page).toHaveURL(/conversation=conv-alpha/);
  await expect(page).toHaveURL(/pane=agents/);
  await expect(page).toHaveURL(/child=child-approval/);

  // Picking another agent on the left swaps the right panel only.
  await rail.locator('[data-agent-id="child-active"]').click();
  await expect(drawer.getByRole("heading", { name: "Schema mapper" })).toBeVisible();
  await expect(page).toHaveURL(/child=child-active/);
  await expect(page.getByTestId("compact-task-list").first()).toBeVisible();

  // A reload reopens the same workspace and agent.
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(rail).toBeVisible();
  await expect(drawer.getByRole("heading", { name: "Schema mapper" })).toBeVisible();

  // The back arrow returns to the normal chat screen.
  await rail.getByRole("button", { name: "Back to Alpha migration" }).click();
  await expect(rail).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Chat history" })).toBeVisible();
  await expect(drawer).toHaveCount(0);
  await expect(page).not.toHaveURL(/pane=agents/);
  await expect(page).not.toHaveURL(/child=/);

  // A status deep link narrows every nested list.
  await page.goto("/chat?conversation=conv-beta&filter=interrupted", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByTestId("workspace-session-row")).toHaveCount(1);
  await expect(sessionRow(page, "child-interrupted")).toBeVisible();

  // An agent row in the sidebar opens the same workspace with that agent chosen.
  await sessionRow(page, "child-interrupted").click();
  await expect(rail).toBeVisible();
  await expect(rail.getByRole("button", { name: "Back to Beta parser" })).toBeVisible();
  await expect(drawer.getByRole("heading", { name: "Tokenizer fixer" })).toBeVisible();
  await expect(rail.locator('[data-agent-id="child-interrupted"]')).toHaveAttribute(
    "aria-current",
    "true"
  );
  await expect(page).toHaveURL(/run=run-beta/);
  await expect(page).toHaveURL(/child=child-interrupted/);
  await expect(page).toHaveURL(/pane=agents/);

  // Every detail section renders.
  await expect(drawer.getByTestId("child-model-provider")).toHaveCount(0);
  await expect(drawer.getByTestId("child-objective")).toHaveText("Objective for Tokenizer fixer.");
  const manifest = drawer.getByRole("region", { name: "Context manifest" });
  await expect(manifest).toContainText("Snapshot");
  await expect(manifest).toContainText("89abcdef0123");
  await expect(manifest).toContainText("design-notes.md");
  await expect(manifest).not.toContainText("/Users/");
  const access = drawer.getByRole("region", { name: "Effective access" });
  await expect(access).toContainText("Isolated preview");
  await expect(access).toContainText("After review");
  await expect(access).toContainText("apply_patch");
  const attempts = drawer.getByRole("region", { name: "Attempt history" });
  await expect(attempts.getByTestId("child-attempt")).toHaveCount(2);
  await expect(attempts).toContainText("#2 follow-up");
  await expect(attempts).toContainText("Retry hit the same tokenizer bug");
  await expect(drawer.getByRole("region", { name: "Agent response" })).toBeVisible();
  await expect(drawer.getByRole("region", { name: "Tool results" })).toContainText(
    "Read sources for Tokenizer fixer"
  );
  const receipts = drawer.getByRole("region", { name: "Steering receipts" });
  await expect(receipts).toContainText("Applied");
  await expect(receipts).toContainText("Prefer the smallest diff");

  // Leave the workspace; a plain child link still opens the agent beside the chat.
  await rail.getByRole("button", { name: "Back to Beta parser" }).click();
  await expect(rail).toHaveCount(0);
  await page.goto("/chat?conversation=conv-beta&run=run-beta&child=child-interrupted", {
    waitUntil: "domcontentloaded",
  });
  await expect(drawer.getByRole("heading", { name: "Tokenizer fixer" })).toBeVisible();
  await expect(rail).toHaveCount(0);

  // Retry sends the retry prompt to the interrupted child.
  await drawer.getByTestId("retry-agent-button").click();
  await expect.poll(() => calls.retry.length).toBe(1);
  expect(calls.retry[0]).toMatchObject({ subagentId: "child-interrupted" });
  expect(calls.retry[0]!.message).toMatch(/Retry your assignment/);

  // Branch creates a new conversation and opens it side-by-side without leaving the main chat.
  await drawer.getByTestId("branch-agent-button").click();
  await expect.poll(() => calls.branch).toEqual(["child-interrupted"]);
  await expect(page).toHaveURL(/conversation=conv-beta/);
  const sidePane = page.getByTestId("branched-chat-side-pane");
  await expect(sidePane).toBeVisible();
  await expect(
    sidePane.getByText("Branched from Tokenizer fixer with its objective and findings.")
  ).toBeVisible();

  // Opening in main view navigates to the branched conversation.
  await sidePane.getByTestId("branched-pane-open-main").click();
  await expect(page).toHaveURL(/conversation=conv-branch/);
  await expect(page).not.toHaveURL(/child=/);
  await expect(
    page.getByText("Branched from Tokenizer fixer with its objective and findings.")
  ).toBeVisible();

  // Stop the running child from its detail pane.
  await page.goto("/chat?conversation=conv-alpha&run=run-alpha&child=child-active", {
    waitUntil: "domcontentloaded",
  });
  await expect(drawer.getByRole("heading", { name: "Schema mapper" })).toBeVisible();
  await drawer.getByRole("button", { name: "Stop agent" }).click();
  await expect.poll(() => calls.cancel).toEqual(["child-active"]);
});

test("inspector Alt+Arrow switches siblings but leaves word navigation to the composer", async ({
  page,
}) => {
  const calls: Calls = { cancel: [], retry: [], branch: [] };
  await page.setViewportSize({ width: 1440, height: 960 });
  await mockApi(page, calls);
  await page.goto("/chat?conversation=conv-beta&run=run-beta&child=child-interrupted", {
    waitUntil: "domcontentloaded",
  });
  const drawer = page.getByTestId("agent-inspector-drawer");
  const title = drawer.getByRole("heading", { level: 2 });
  await expect(title).toHaveText("Tokenizer fixer");

  // Inside the composer, Option/Alt+Arrow is word navigation: the agent must not change.
  const composer = drawer.locator("textarea").first();
  await composer.fill("steer this agent");
  await composer.press("Alt+ArrowLeft");
  await expect(title).toHaveText("Tokenizer fixer");
  await expect(composer).toHaveValue("steer this agent");

  // Outside a text field the shortcut moves to the sibling.
  await title.click();
  await page.keyboard.press("Alt+ArrowRight");
  await expect(title).toHaveText("Docs reviewer");
  await expect(page).toHaveURL(/child=child-finished/);
});
