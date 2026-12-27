import { expect, test } from "@playwright/test";

test("swarm cards show live tool status, compact settled summaries, and legacy archives", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.evaluate(async () => {
    const container = document.createElement("div");
    container.id = "swarm-card-fixture";
    document.getElementById("root")?.setAttribute("hidden", "");
    document.body.append(container);
    const fixture = await import("/e2e/agentSwarmCardsFixture.tsx");
    fixture.mountAgentSwarmCardsFixture(container);
  });

  const live = page.getByRole("region", { name: "Live tool activity" });
  await expect(live.getByTestId("chat-agent-row")).toHaveAttribute(
    "aria-label",
    "Open Workspace reader preview · Thinking"
  );

  const settled = page.getByRole("region", { name: "Settled tool summary" });
  await expect(settled.getByTestId("chat-agent-tool-summary")).toHaveText(
    "3 tool results · 2 succeeded"
  );

  const legacy = page.getByRole("region", { name: "Legacy tool-less archive" });
  await expect(legacy.getByTestId("chat-agent-tool-summary")).toHaveCount(0);
  await expect(legacy.getByText("Project analyst")).toBeVisible();

  await page.screenshot({ path: "/tmp/agent-swarm-tools.png", fullPage: true });
});

test("subagent lifecycle transitions from delegation through individual termination", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.evaluate(async () => {
    const container = document.createElement("div");
    container.id = "swarm-lifecycle-fixture";
    document.getElementById("root")?.setAttribute("hidden", "");
    document.body.append(container);
    const fixture = await import("/e2e/agentSwarmLifecycleFixture.tsx");
    fixture.mountAgentSwarmLifecycleFixture(container);
  });

  await expect(page.getByTestId("chat-agent-delegating")).toContainText("Delegating subagents…");
  await expect(page.getByTestId("subagent-lifecycle-dock")).toHaveCount(0);
  await page.getByTestId("start-agents").click();
  const dock = page.getByTestId("subagent-lifecycle-dock");
  await expect(dock).toHaveText("2 subagents working");
  await page.getByTestId("chat-agent-row").first().waitFor();
  await expect(page.locator("[data-testid='subagent-progress-indicator']")).toHaveCount(2);

  await dock.click();
  const popover = page.getByTestId("subagent-lifecycle-popover");
  await expect(popover.getByText("Cache review")).toBeVisible();
  await expect(popover.getByText("Index review")).toBeVisible();
  await page.screenshot({
    path: `/tmp/subagent-lifecycle-${testInfo.project.name}-frame-a.png`,
    fullPage: true,
  });
  await page.waitForTimeout(450);
  await page.screenshot({
    path: `/tmp/subagent-lifecycle-${testInfo.project.name}-frame-b.png`,
    fullPage: true,
  });
  const firstTimer = popover.getByRole("button", { name: "Terminate Cache review" });
  const firstElapsed = popover.locator(
    '[data-agent-id="explorer-one"] [data-slot="session-activity-elapsed"]'
  );
  await expect(firstElapsed).toHaveText(/\d+s/);
  await expect(firstElapsed).toHaveClass(/tabular-nums/);
  await expect(firstElapsed).not.toHaveText("0s", { timeout: 2_500 });
  await page.keyboard.press("Escape");
  await expect(popover).toHaveCount(0);
  await dock.click();
  await page.getByRole("heading", { name: "Subagent lifecycle fixture" }).click();
  await expect(popover).toHaveCount(0);
  await dock.click();

  await popover.getByRole("button", { name: "Open Cache review activity" }).click();
  await expect(page.getByTestId("selected-agent")).toHaveText("explorer-one");
  await expect(popover).toHaveCount(0);
  await dock.click();
  await expect(popover).toBeVisible();
  await popover.locator('[data-agent-id="explorer-one"]').hover();
  await expect(firstTimer).toBeVisible();
  await expect(firstTimer).toHaveCSS("opacity", "1");
  await popover.getByRole("button", { name: "Terminate Cache review" }).click();
  await expect(dock).toHaveText("1 subagent working");
  await expect(popover.getByText("Cache review")).toHaveCount(0);
  await expect(
    page.locator('[data-agent-id="explorer-one"] [data-testid="subagent-progress-indicator"]')
  ).toHaveCount(0);
  await page.getByTestId("finish-sibling").click();
  await expect(dock).toHaveCount(0);
  await expect(popover).toHaveCount(0);
  await expect(page.locator("[data-testid='subagent-progress-indicator']")).toHaveCount(0);
});

test("subagent inspector opens from an agent row and closes accessibly on desktop and mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.evaluate(async () => {
    const container = document.createElement("div");
    container.id = "swarm-inspector-fixture";
    document.getElementById("root")?.setAttribute("hidden", "");
    document.body.append(container);
    const fixture = await import("/e2e/agentSwarmLifecycleFixture.tsx");
    fixture.mountAgentSwarmLifecycleFixture(container);
  });

  await page.getByTestId("start-agents").click();
  const agentRow = page.getByTestId("chat-agent-row").first();
  await expect
    .poll(() => agentRow.evaluate((row) => row.scrollWidth <= row.clientWidth))
    .toBe(true);
  await agentRow.click();
  const drawer = page.getByRole("dialog", { name: "Cache review" });
  await expect(drawer).toBeVisible();
  await expect(drawer).toHaveAttribute("aria-modal", "true");
  await expect.poll(() => agentRow.evaluate((row) => row.closest("[inert]") !== null)).toBe(true);
  await expect(drawer.getByRole("button", { name: "Back to chat" })).toBeFocused();
  await expect(drawer).toContainText("Review cache options");
  const timer = drawer.getByTestId("agent-thinking-timer");
  await expect(timer).toHaveText(/\d+s|\d+m \d{2}s|\d+h \d{2}m/);
  await expect(drawer).toContainText("Thinking through the assignment…");
  await expect(drawer.getByText("Thinking…", { exact: true })).toHaveCount(0);
  await expect(drawer.getByLabel("Subagent composer is locked")).toBeDisabled();
  await expect(drawer.getByText(/Started |\d+s elapsed/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Inspect Cache review" })).toHaveCount(0);
  await expect(agentRow).not.toContainText("Review cache options");
  await expect(drawer).toHaveCSS("width", /390px|38[0-9]px/);
  await page.screenshot({
    path: "/tmp/agent-inspector-mobile-light-candidate.png",
    fullPage: true,
  });
  const paneBackground = await drawer.evaluate(
    (element) => getComputedStyle(element).backgroundColor
  );
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(agentRow).toHaveCSS("color", "oklch(0.205 0 none)");
  await expect(drawer).toHaveCSS("background-color", paneBackground);
  await page.screenshot({ path: "/tmp/agent-inspector-mobile-dark.png", fullPage: true });

  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(agentRow).toBeFocused();

  await page.setViewportSize({ width: 1280, height: 900 });
  await agentRow.click();
  const desktopDrawer = page.getByRole("region", { name: "Cache review" });
  await expect(desktopDrawer).toBeVisible();
  await expect(desktopDrawer).toHaveCSS("width", "560px");
  await page.screenshot({ path: "/tmp/agent-inspector-desktop.png", fullPage: true });
  await page.getByTestId("finish-sibling").click();
  await expect(desktopDrawer).toContainText("Cache review findings are ready.");
  await page.getByRole("button", { name: "Back to chat" }).click();
  await expect(desktopDrawer).toHaveCount(0);
});

test("the page behind the mobile subagent inspector cannot take the keyboard focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.evaluate(async () => {
    const container = document.createElement("div");
    document.getElementById("root")?.setAttribute("hidden", "");
    document.body.append(container);
    const fixture = await import("/e2e/agentSwarmLifecycleFixture.tsx");
    fixture.mountAgentSwarmLifecycleFixture(container);
  });
  await page.getByTestId("start-agents").click();
  const agentRow = page.getByTestId("chat-agent-row").first();
  await agentRow.click();
  const drawer = page.getByRole("dialog", { name: "Cache review" });
  const back = drawer.getByRole("button", { name: "Back to chat" });
  await expect(back).toBeFocused();

  // WebKit only gives in to focus() on an inert element while a stylesheet is loading.
  let finishStylesheet!: () => void;
  const stylesheetGate = new Promise<void>((resolve) => {
    finishStylesheet = resolve;
  });
  await page.route("**/still-loading.css", async (route) => {
    await stylesheetGate;
    await route.fulfill({ contentType: "text/css", body: "" });
  });
  const activeLabel = await page.evaluate(() => {
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = "/still-loading.css";
    document.head.append(stylesheet);
    document.querySelector<HTMLElement>('[data-testid="start-agents"]')?.focus();
    return document.activeElement?.getAttribute("aria-label");
  });
  expect(activeLabel).toBe("Back to chat");
  finishStylesheet();

  for (const key of ["Shift+Tab", "Tab", "Tab"]) {
    await page.keyboard.press(key);
    await expect(drawer.locator(":focus")).toHaveCount(1);
  }
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(agentRow).toBeFocused();
});

test("real ChatWindow keeps the split composer in Sara's column and resizes the agent pane", async ({
  page,
}) => {
  let releaseAssistantSave!: () => void;
  let markAssistantSaveStarted!: () => void;
  const assistantSaveGate = new Promise<void>((resolve) => {
    releaseAssistantSave = resolve;
  });
  const assistantSaveStarted = new Promise<void>((resolve) => {
    markAssistantSaveStarted = resolve;
  });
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
  await page.route(
    (url) => new URL(url).pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === "/api/conversations" && request.method() === "GET") {
        await route.fulfill({ json: { conversations: [] } });
      } else if (url.pathname === "/api/conversations" && request.method() === "POST") {
        await route.fulfill({ json: { conversation: { id: "split-workspace-e2e" } } });
      } else if (url.pathname === "/api/conversations/split-workspace-e2e") {
        await route.fulfill({ json: { conversation: { messages: [] } } });
      } else if (
        url.pathname.endsWith("/messages") &&
        request.postDataJSON()?.role === "assistant"
      ) {
        markAssistantSaveStarted();
        await assistantSaveGate;
        await route.fulfill({ status: 500, json: { error: "save failed" } });
      } else if (url.pathname.endsWith("/messages")) {
        await route.fulfill({ json: { message: { id: `message-${Date.now()}` } } });
      } else {
        await route.fulfill({ json: {} });
      }
    }
  );
  await page.goto("/chat", { waitUntil: "domcontentloaded" });

  const saraWordmark = page.getByTestId("chat-home-wordmark");
  await expect(saraWordmark).toBeVisible();
  await expect(page.getByRole("heading", { name: "SARA", exact: true })).toBeVisible();
  await expect(saraWordmark.locator("img")).toHaveAttribute("src", "/logos/sara-wordmark.svg");
  for (const prompt of ["Explain a concept", "Help me write", "Summarize a document"]) {
    await expect(page.getByRole("button", { name: prompt })).toHaveCount(0);
  }
  await expect(page.getByRole("button", { name: "Add context" })).toBeVisible();
  await expect(page.getByTestId("chat-composer-shell")).toHaveCSS("border-radius", "12px");

  const primaryRail = page.getByTestId("primary-navigation-rail");
  const accountTrigger = primaryRail.getByRole("button", {
    name: "Account menu for Alexandra Mobile Audit",
  });
  await expect(accountTrigger).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Chat history" })).not.toContainText(
    "Alexandra Mobile Audit"
  );
  const accountMenu = page.getByRole("menu", { name: "Account menu" });
  await expect(async () => {
    await accountTrigger.hover();
    await expect(accountMenu).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 6000 });
  await expect(accountMenu).toContainText("Free");
  await expect(accountMenu.getByRole("menuitem", { name: "Archive" })).toBeVisible();
  await expect(accountMenu.getByRole("menuitem", { name: "Feedback" })).toBeVisible();
  await expect(accountMenu.getByRole("menuitem", { name: "Log out" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(accountMenu).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileAccountTrigger = page
    .getByTestId("mobile-account-menu")
    .getByRole("button", { name: "Account menu for Alexandra Mobile Audit" });
  await expect(mobileAccountTrigger).toBeVisible();
  await mobileAccountTrigger.click();
  await expect(page.getByRole("menu", { name: "Account menu" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 900 });

  // A controllable browser stream lets the real ChatWindow receive live swarm progress
  // and remain open while its preview is inspected and resized.
  await page.evaluate(() => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const requestUrl =
        typeof input === "string" || input instanceof URL ? String(input) : input.url;
      if (!new URL(requestUrl, window.location.href).pathname.endsWith("/api/chat/stream")) {
        return originalFetch(input, init);
      }
      const encoder = new TextEncoder();
      const started = [
        `event: progress\ndata: ${JSON.stringify({
          type: "swarm_started",
          swarmId: "real-chat-swarm",
          goal: "Review the workspace",
          agents: [],
        })}\n\n`,
        `event: progress\ndata: ${JSON.stringify({
          type: "swarm_agent_update",
          swarmId: "real-chat-swarm",
          agent: {
            id: "real-chat-agent",
            name: "Workspace review",
            role: "Reviewer",
            archetype: "analyst",
            objective: "Review the workspace",
            status: "running",
            startedAt: Date.now(),
          },
        })}\n\n`,
      ].join("");
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode(started));
          window.addEventListener(
            "e2e-finish-chat-stream",
            () => {
              controller.enqueue(
                encoder.encode(
                  `event: token\ndata: ${JSON.stringify({ delta: "Done." })}\n\n` +
                    `event: done\ndata: ${JSON.stringify({ content: "Done." })}\n\n`
                )
              );
              controller.close();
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
  });

  const composer = page.getByTestId("chat-composer");
  await expect(composer).toBeVisible();
  await composer.fill("Review the workspace");
  await page.getByRole("button", { name: "Send message" }).click();
  const agentRow = page.locator('[data-testid="chat-agent-row"][data-agent-id="real-chat-agent"]');
  await expect(agentRow).toBeVisible();
  await agentRow.click();

  const pane = page.getByTestId("agent-inspector-drawer");
  const split = page.locator(".chat-preview-split");
  const resizer = page.getByRole("separator", { name: "Resize subagent preview" });
  await expect(pane).toBeVisible();
  // Sara is zoomed to 85% on desktop: the pointer moves in screen pixels, widths are set before zoom.
  const geometry = await split.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const zoom = Number(document.documentElement.style.zoom);
    return { right: rect.right, width: rect.width / zoom, zoom };
  });
  const expectedMax = Math.min(
    900,
    Math.floor(geometry.width - 420),
    Math.floor(geometry.width * 0.52)
  );
  await expect(resizer).toHaveAttribute("aria-valuemin", "360");
  await expect(resizer).toHaveAttribute("aria-valuemax", String(expectedMax));
  const initialWidth = Math.min(560, expectedMax);
  await expect(resizer).toHaveAttribute("aria-valuenow", String(initialWidth));
  await expect(pane).toHaveCSS("width", `${initialWidth}px`);

  const composerBounds = await composer.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, right: rect.right };
  });
  const composerShellBounds = await page.getByTestId("chat-composer-shell").evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom };
  });
  const paneBounds = await pane.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, right: rect.right };
  });
  expect(composerBounds.right).toBeLessThanOrEqual(paneBounds.left + 1);
  expect(composerShellBounds.top).toBeGreaterThanOrEqual(0);
  expect(composerShellBounds.bottom).toBeLessThanOrEqual(page.viewportSize()!.height);
  const inspectorFooterBounds = await pane.locator("footer").evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom };
  });
  expect(inspectorFooterBounds.top).toBeGreaterThanOrEqual(0);
  expect(inspectorFooterBounds.bottom).toBeLessThanOrEqual(page.viewportSize()!.height);
  await page.screenshot({ path: "/tmp/agent-inspector-real-chat-desktop.png", fullPage: true });

  await resizer.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(resizer).toHaveAttribute(
    "aria-valuenow",
    String(Math.min(initialWidth + 24, expectedMax))
  );
  await resizer.focus();
  for (let index = 0; index < 10; index += 1) await page.keyboard.press("ArrowRight");
  await expect(resizer).toHaveAttribute("aria-valuenow", "360");
  await expect(pane).toHaveCSS("width", "360px");
  await page.keyboard.press("ArrowLeft");
  await expect(resizer).toHaveAttribute("aria-valuenow", "384");
  for (let index = 0; index < Math.ceil((expectedMax - 384) / 24); index += 1) {
    await page.keyboard.press("ArrowLeft");
  }
  await expect(resizer).toHaveAttribute("aria-valuenow", String(expectedMax));
  const paneLeft = () => pane.evaluate((element) => element.getBoundingClientRect().left);
  await expect.poll(paneLeft).toBeCloseTo(geometry.right - expectedMax * geometry.zoom, 0);

  const resizerBox = await resizer.boundingBox();
  if (!resizerBox) throw new Error("Resize handle has no layout box");
  const dragTargetX = resizerBox.x + resizerBox.width / 2 + 15;
  await page.mouse.move(resizerBox.x + resizerBox.width / 2, resizerBox.y + resizerBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(dragTargetX, resizerBox.y + resizerBox.height / 2, { steps: 4 });
  await page.mouse.up();
  const draggedWidth = Math.round((geometry.right - dragTargetX) / geometry.zoom);
  await expect(resizer).toHaveAttribute("aria-valuenow", String(draggedWidth));
  const distanceToPointer = async () => Math.abs((await paneLeft()) - dragTargetX);
  await expect.poll(distanceToPointer, { message: "the edge follows the pointer" }).toBeLessThan(1);

  const timer = pane.getByTestId("agent-thinking-timer");
  await expect(timer).toHaveText(/\d+s|\d+m \d{2}s|\d+h \d{2}m/);
  const initialTimer = await timer.textContent();
  await expect(timer).not.toHaveText(initialTimer ?? "", { timeout: 2_500 });
  await page.evaluate(() => window.dispatchEvent(new Event("e2e-finish-chat-stream")));
  await expect(page.getByText("Done.", { exact: true })).toBeVisible();
  await assistantSaveStarted;
  await expect(page.getByRole("region", { name: "Active runs" })).toHaveCount(0);
  releaseAssistantSave();
  await expect(
    page.getByText("Your reply is visible here, but could not be saved to chat history.")
  ).toBeVisible();
});

test("deterministic multi-specialist swarm proves handoff, partial failure, mobile layout, and archive reopen", async ({
  page,
}) => {
  const savedMessages: Array<{
    id: string;
    role: "user" | "assistant";
    content: string;
    createdAt: number;
    sequence: number;
    metadata: Record<string, unknown>;
  }> = [];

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
  await page.route(
    (url) => new URL(url).pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === "/api/conversations" && request.method() === "GET") {
        await route.fulfill({
          json: {
            conversations: savedMessages.length
              ? [{ id: "slice-05-e2e", title: "Queue cutover audit", updatedAt: Date.now() }]
              : [],
          },
        });
      } else if (url.pathname === "/api/conversations" && request.method() === "POST") {
        await route.fulfill({ json: { conversation: { id: "slice-05-e2e" } } });
      } else if (url.pathname === "/api/conversations/slice-05-e2e") {
        await route.fulfill({
          json: { conversation: { messages: savedMessages, checkpoint: null } },
        });
      } else if (url.pathname.endsWith("/messages") && request.method() === "POST") {
        const body = request.postDataJSON() as {
          role: "user" | "assistant";
          content: string;
          metadata?: Record<string, unknown>;
        };
        const entry = {
          id: `msg-${savedMessages.length + 1}`,
          role: body.role,
          content: body.content,
          createdAt: Date.now(),
          sequence: savedMessages.length + 1,
          metadata: body.metadata ?? {},
        };
        savedMessages.push(entry);
        await route.fulfill({ json: { message: { id: entry.id } } });
      } else {
        await route.fulfill({ json: {} });
      }
    }
  );

  await page.goto("/chat", { waitUntil: "domcontentloaded" });

  await page.evaluate(() => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const requestUrl =
        typeof input === "string" || input instanceof URL ? String(input) : input.url;
      if (!new URL(requestUrl, window.location.href).pathname.endsWith("/api/chat/stream")) {
        return originalFetch(input, init);
      }
      const encoder = new TextEncoder();
      const swarmStateFinal = {
        swarmId: "slice-05-swarm",
        goal: "Audit queue cutover safety",
        phase: "completed",
        toolsAvailable: true,
        agents: [
          {
            id: "worker-alpha",
            name: "Queue Reliability",
            role: "Reliability",
            archetype: "analyst",
            objective: "Verify DLQ drain and backpressure bounds.",
            status: "completed",
            handoffFrom: ["worker-beta"],
            scratchFiles: ["queue-metrics.json"],
            specialistResult: {
              confidence: "high",
              hasBlockingGap: false,
              headline: "Queue drain stays bounded under 1,200 req/s.",
              conclusion: "DLQ replay cleared within SLA after enforcing 1,200 req/s throttle.",
              keyPoints: [
                {
                  claim: "Backpressure throttle prevents saturation.",
                  basis: "tool_evidence",
                  confidence: "high",
                },
              ],
              assumptions: ["Replica count remains >= 3"],
              gaps: [],
            },
          },
          {
            id: "worker-beta",
            name: "Latency Audit",
            role: "Performance",
            archetype: "critic",
            objective: "Measure regional tail latency during cutover.",
            status: "failed",
            summary: "Timed out querying EU edge metrics.",
          },
        ],
        messages: [
          {
            id: "msg-handoff-1",
            from: "worker-beta",
            to: "worker-alpha",
            round: 1,
            kind: "handoff",
            content: "Passed canary baseline metrics before regional telemetry timeout.",
          },
          {
            id: "msg-dec-1",
            from: "Sara",
            to: "Shared constraints",
            round: 1,
            kind: "decision",
            content: "Drain cap: Enforce 1,200 req/s throttle",
          },
        ],
        toolEvents: [],
        digest: {
          agreedDecisions: [{ topic: "Drain cap", decision: "Enforce 1,200 req/s throttle" }],
          agentTakeaways: [],
          unresolvedCaveats: ["Latency Audit (failed) ended before completion."],
        },
      };

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              [
                `event: progress\ndata: ${JSON.stringify({
                  type: "swarm_started",
                  swarmId: "slice-05-swarm",
                  goal: "Audit queue cutover safety",
                  agents: [
                    {
                      id: "worker-alpha",
                      name: "Queue Reliability",
                      role: "Reliability",
                      archetype: "analyst",
                      objective: "Verify DLQ drain and backpressure bounds.",
                      status: "running",
                      startedAt: Date.now(),
                    },
                    {
                      id: "worker-beta",
                      name: "Latency Audit",
                      role: "Performance",
                      archetype: "critic",
                      objective: "Measure regional tail latency during cutover.",
                      status: "running",
                      startedAt: Date.now(),
                    },
                  ],
                })}\n\n`,
                `event: progress\ndata: ${JSON.stringify({
                  type: "swarm_message",
                  swarmId: "slice-05-swarm",
                  message: swarmStateFinal.messages[1],
                })}\n\n`,
              ].join("")
            )
          );
          window.addEventListener(
            "e2e-finish-slice05",
            () => {
              controller.enqueue(
                encoder.encode(
                  [
                    `event: progress\ndata: ${JSON.stringify({
                      type: "swarm_agent_update",
                      swarmId: "slice-05-swarm",
                      agent: swarmStateFinal.agents[0],
                    })}\n\n`,
                    `event: progress\ndata: ${JSON.stringify({
                      type: "swarm_agent_update",
                      swarmId: "slice-05-swarm",
                      agent: swarmStateFinal.agents[1],
                    })}\n\n`,
                    `event: progress\ndata: ${JSON.stringify({
                      type: "swarm_message",
                      swarmId: "slice-05-swarm",
                      message: swarmStateFinal.messages[0],
                    })}\n\n`,
                    `event: token\ndata: ${JSON.stringify({
                      delta:
                        "Partial swarm answer: Queue Reliability passed; Latency Audit failed.",
                    })}\n\n`,
                    `event: done\ndata: ${JSON.stringify({
                      content:
                        "Partial swarm answer: Queue Reliability passed; Latency Audit failed.",
                      swarmState: swarmStateFinal,
                      usage: { inputTokens: 900, outputTokens: 120, totalTokens: 1020 },
                    })}\n\n`,
                  ].join("")
                )
              );
              controller.close();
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
  });

  await page.getByTestId("chat-composer").fill("Audit queue cutover safety");
  await page.getByRole("button", { name: "Send message" }).click();

  const alphaRow = page.locator('[data-testid="chat-agent-row"][data-agent-id="worker-alpha"]');
  const betaRow = page.locator('[data-testid="chat-agent-row"][data-agent-id="worker-beta"]');
  await expect(alphaRow).toBeVisible();
  await expect(betaRow).toBeVisible();

  await page.evaluate(() => window.dispatchEvent(new Event("e2e-finish-slice05")));
  await expect(
    page.getByText("Partial swarm answer: Queue Reliability passed; Latency Audit failed.", {
      exact: true,
    })
  ).toBeVisible();

  // Settled runs collapse into a compact pill; expand to inspect specialists & partial caveats.
  await page.getByRole("button", { name: "Show 2 subagents" }).click();
  await expect(page.getByText("1 handoff · 1 failed")).toBeVisible();
  await expect(page.getByText("Latency Audit (failed) ended before completion.")).toBeVisible();
  await expect(betaRow).toHaveAttribute("aria-label", /Failed/i);

  await alphaRow.click();
  const drawer = page.getByTestId("agent-inspector-drawer");
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText("Handoff lineage");
  await expect(drawer).toContainText("Latency Audit");
  await expect(drawer).toContainText("Scratch artifacts");
  await expect(drawer).toContainText("queue-metrics.json");
  await expect(drawer).toContainText("Peer & coordination notes");
  await expect(drawer).toContainText("Agreed constraints");
  await expect(drawer).toContainText("Enforce 1,200 req/s throttle");
  await drawer.getByRole("button", { name: "Back to chat" }).click();

  // Verify 375px mobile width does not overflow horizontally.
  await page.setViewportSize({ width: 375, height: 812 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
    )
  ).toBe(true);

  // Verify archived reload retains both failed and completed swarm state.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Show 2 subagents" }).click();
  const reloadedAlpha = page.locator(
    '[data-testid="chat-agent-row"][data-agent-id="worker-alpha"]'
  );
  const reloadedBeta = page.locator('[data-testid="chat-agent-row"][data-agent-id="worker-beta"]');
  await expect(reloadedAlpha).toBeVisible();
  await expect(reloadedBeta).toHaveAttribute("aria-label", /Failed/i);
  await reloadedAlpha.click();
  await expect(page.getByTestId("agent-inspector-drawer")).toContainText("queue-metrics.json");
});
