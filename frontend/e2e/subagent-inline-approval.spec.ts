import { expect, test, type Page } from "@playwright/test";
import type { ChatSubagentNode, ChatSwarmState } from "@charan-interiors/contracts";

const CATALOG_MODEL_ID = "claude-sonnet-5.5";

async function dismissIntroModals(page: Page) {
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
}

const writer = {
  id: "agent-writer",
  name: "Schema migration",
  role: "Implementer",
  archetype: "analyst",
  objective: "Write the sessions migration",
  status: "running",
  startedAt: 1_760_000_000_000,
} satisfies ChatSubagentNode;

const reader = {
  id: "agent-reader",
  name: "Auth review",
  role: "Reviewer",
  archetype: "explorer",
  objective: "Audit the auth middleware",
  status: "running",
  startedAt: 1_760_000_000_000,
  currentAction: "Reading backend/src/middleware/auth.ts…",
} satisfies ChatSubagentNode;

const swarm = {
  swarmId: "approval-swarm",
  goal: "Harden session expiry",
  phase: "deliberating",
  agents: [writer, reader],
  messages: [],
  toolEvents: [],
  toolsAvailable: true,
} satisfies ChatSwarmState;

async function startSwarmWithPendingApproval(page: Page, asked: Record<string, unknown> = {}) {
  await page.evaluate(
    ({ swarm, writer, asked }) => {
      const originalFetch = window.fetch.bind(window);
      window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const requestUrl =
          typeof input === "string" || input instanceof URL ? String(input) : input.url;
        if (!new URL(requestUrl, window.location.href).pathname.endsWith("/api/chat/stream")) {
          return originalFetch(input, init);
        }
        const encoder = new TextEncoder();
        const send = (
          controller: ReadableStreamDefaultController<Uint8Array>,
          data: Record<string, unknown>
        ) =>
          controller.enqueue(encoder.encode(`event: progress\ndata: ${JSON.stringify(data)}\n\n`));
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            send(controller, {
              type: "swarm_started",
              swarmId: swarm.swarmId,
              goal: swarm.goal,
              agents: swarm.agents,
            });
            send(controller, {
              type: "swarm_agent_update",
              swarmId: swarm.swarmId,
              agent: {
                ...writer,
                status: "waiting_approval",
                currentAction: "Waiting for approval: Write",
              },
            });
            send(controller, {
              type: "permission",
              id: "perm-writer-1",
              title: "Write file",
              actionKind: "workspace_write",
              target: "db/migrations/0042_sessions.sql",
              summary: "Create the sessions expiry migration",
              subagentId: writer.id,
              subagentName: writer.name,
              ...asked,
            });
            init?.signal?.addEventListener(
              "abort",
              () => {
                try {
                  controller.close();
                } catch {
                  // Stream already closed.
                }
              },
              { once: true }
            );
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }) as typeof window.fetch;
    },
    { swarm, writer, asked }
  );
}

async function mockApi(page: Page, decisions: Array<Record<string, unknown>>) {
  await page.route(
    (url) => new URL(url).pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (/^\/api\/chat\/runs\/[^/]+\/permissions\/perm-writer-1$/.test(url.pathname)) {
        decisions.push(request.postDataJSON() as Record<string, unknown>);
        await route.fulfill({ json: { status: "resolved" } });
        return;
      }
      if (url.pathname === "/api/conversations" && request.method() === "GET") {
        await route.fulfill({
          json: {
            conversations: [
              {
                id: "conv-approval",
                title: "Session expiry hardening",
                model: CATALOG_MODEL_ID,
                updatedAt: 1_760_000_000_000,
              },
            ],
          },
        });
        return;
      }
      if (url.pathname === "/api/conversations/conv-approval") {
        await route.fulfill({
          json: {
            conversation: {
              id: "conv-approval",
              title: "Session expiry hardening",
              model: CATALOG_MODEL_ID,
              messages: [],
              checkpoint: null,
            },
          },
        });
        return;
      }
      if (url.pathname.endsWith("/messages") && request.method() === "POST") {
        await route.fulfill({ json: { message: { id: `msg-${Date.now()}` } } });
        return;
      }
      await route.fulfill({ json: {} });
    }
  );
}

test("a subagent's approval shows on its own row and in its full view, and siblings stay visible", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await dismissIntroModals(page);
  const decisions: Array<Record<string, unknown>> = [];
  await mockApi(page, decisions);
  await page.goto("/chat", { waitUntil: "domcontentloaded" });
  await startSwarmWithPendingApproval(page);

  await page.getByTestId("chat-composer").fill("Harden session expiry");
  await page.getByRole("button", { name: "Send message" }).click();

  // The composer dock names the agent that is asking.
  await expect(page.getByTestId("session-permission-requester")).toHaveText(
    "Schema migration needs permission"
  );
  // The live panel stays on screen during the pause, and the sibling keeps its live step.
  const writerRow = page.locator('[data-testid="chat-agent-row"][data-agent-id="agent-writer"]');
  const readerRow = page.locator('[data-testid="chat-agent-row"][data-agent-id="agent-reader"]');
  await expect(writerRow).toHaveAttribute("data-agent-status", "waiting_approval");
  await expect(readerRow).toHaveAttribute("data-agent-status", "running");
  await expect(readerRow).toContainText("Reading backend/src/middleware/auth.ts…");
  const writerItem = page.locator("li").filter({ has: writerRow });
  const rowBar = writerItem.getByTestId("subagent-approval-bar");
  // The panel stays open: a collapsed panel still lays out its rows, so check its open state.
  const livePanelBody = page.locator(".chat-activity-collapse").filter({ has: writerRow });
  await expect(livePanelBody).toHaveAttribute("data-open", "true");
  await expect(livePanelBody).toHaveAttribute("aria-hidden", "false");
  await expect(rowBar).toContainText("db/migrations/0042_sessions.sql");
  await expect(
    page.locator("li").filter({ has: readerRow }).getByTestId("subagent-approval-bar")
  ).toHaveCount(0);
  await expect(page.getByTestId("subagent-lifecycle-dock")).toHaveText(
    "1 subagent working · 1 awaiting approval"
  );
  // The sidebar's run summary counts the paused agent as live, like the dock.
  await expect(page.getByRole("region", { name: "Active runs" })).toContainText("2 subagents");

  // The asking agent's full view carries the same prompt.
  await writerRow.click();
  const drawer = page.getByTestId("agent-inspector-drawer");
  await drawer.getByTestId("agent-expand-full").click();
  const fullView = page.locator('[data-testid="agent-workspace-grid"][data-agent-view="full"]');
  await expect(fullView).toBeVisible();
  await expect(fullView.getByTestId("agent-live-action")).toContainText(
    "Waiting for approval: Write"
  );
  await fullView.getByTestId("subagent-approval-allow").click();

  await expect.poll(() => decisions.length).toBe(1);
  expect(decisions[0]).toEqual({ approved: true, rememberScope: "once" });
  await expect(page.getByTestId("subagent-approval-bar")).toHaveCount(0);
  await expect(page.getByTestId("session-permission-dock")).toHaveCount(0);
});

test("in Auto mode the app leaves a question about a new site to the user", async ({ page }) => {
  await dismissIntroModals(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      "sara.chat.sessionMeta.v1:e2e-sara-mobile-user",
      JSON.stringify({ defaultSandboxPolicy: "auto" })
    );
  });
  const decisions: Array<Record<string, unknown>> = [];
  await mockApi(page, decisions);
  const ask = async (asked: Record<string, unknown>) => {
    await page.goto("/chat", { waitUntil: "domcontentloaded" });
    await startSwarmWithPendingApproval(page, asked);
    await page.getByTestId("chat-composer").fill("Harden session expiry");
    await page.getByRole("button", { name: "Send message" }).click();
  };

  // Auto mode is on: the app answers an ordinary question by itself.
  await ask({});
  await expect.poll(() => decisions).toEqual([{ approved: true, rememberScope: "session" }]);

  await ask({
    title: "Let a command use the internet",
    actionKind: "sandbox_exec",
    target: "files.example.com",
    summary: "Reach files.example.com with: curl https://files.example.com/a.csv",
    needsUser: true,
  });
  const dock = page.getByTestId("session-permission-dock");
  await expect(dock).toContainText("files.example.com");
  // Long enough for the app to have answered, as it did above.
  await page.waitForTimeout(1_000);
  expect(decisions).toHaveLength(1);
  await expect(dock).toBeVisible();
  await dock.getByRole("button", { name: /deny|decline/i }).click();
  await expect.poll(() => decisions[1]).toMatchObject({ approved: false });
});
