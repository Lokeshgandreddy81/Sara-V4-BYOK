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

test("stop button stays truthful until worker confirms cancellation and alerts on unconfirmed run stop", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await dismissIntroModals(page);

  const runningWorker = {
    id: "audit-worker",
    name: "Audit Worker",
    role: "Verifier",
    archetype: "critic",
    objective: "Audit deployment invariants",
    status: "running",
    startedAt: 1_760_000_000_000,
    providerId: "anthropic",
    modelId: CATALOG_MODEL_ID,
    catalogModelId: CATALOG_MODEL_ID,
  } satisfies ChatSubagentNode;

  const cancelledWorker = {
    ...runningWorker,
    status: "cancelled",
    summary: "Stopped after worker acknowledgment.",
    finishedAt: 1_760_000_005_000,
  } satisfies ChatSubagentNode;

  const initialSwarm = {
    swarmId: "matrix-swarm-1",
    goal: "Verify stop truthfulness",
    phase: "deliberating",
    agents: [runningWorker],
    messages: [],
    toolEvents: [],
    toolsAvailable: false,
  } satisfies ChatSwarmState;

  let subagentCancelCalls = 0;
  let runCancelCalls = 0;

  await page.route(
    (url) => new URL(url).pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === "/api/conversations" && request.method() === "GET") {
        await route.fulfill({
          json: {
            conversations: [
              {
                id: "conv-stop-truth",
                title: "Stop truthfulness matrix",
                model: CATALOG_MODEL_ID,
                updatedAt: 1_760_000_000_000,
              },
            ],
          },
        });
      } else if (url.pathname === "/api/conversations/conv-stop-truth") {
        await route.fulfill({
          json: {
            conversation: {
              id: "conv-stop-truth",
              title: "Stop truthfulness matrix",
              model: CATALOG_MODEL_ID,
              messages: [],
              checkpoint: null,
            },
          },
        });
      } else if (
        url.pathname === "/api/chat/swarm/matrix-swarm-1/agents/audit-worker/cancel" &&
        request.method() === "POST"
      ) {
        subagentCancelCalls += 1;
        await route.fulfill({ status: 202, json: { status: "pending" } });
      } else if (
        url.pathname.startsWith("/api/chat/runs/") &&
        url.pathname.endsWith("/cancel") &&
        request.method() === "POST"
      ) {
        runCancelCalls += 1;
        await route.fulfill({
          status: 503,
          json: { error: "Worker unreachable for cancel confirmation" },
        });
      } else if (url.pathname.endsWith("/messages") && request.method() === "POST") {
        await route.fulfill({ json: { message: { id: `msg-${Date.now()}` } } });
      } else {
        await route.fulfill({ json: {} });
      }
    }
  );

  await page.goto("/chat", { waitUntil: "domcontentloaded" });

  await page.evaluate(
    ({ swarm, cancelled }) => {
      const originalFetch = window.fetch.bind(window);
      window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const requestUrl =
          typeof input === "string" || input instanceof URL ? String(input) : input.url;
        if (!new URL(requestUrl, window.location.href).pathname.endsWith("/api/chat/stream")) {
          return originalFetch(input, init);
        }
        const encoder = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                `event: progress\ndata: ${JSON.stringify({
                  type: "swarm_started",
                  swarmId: swarm.swarmId,
                  goal: swarm.goal,
                  agents: swarm.agents,
                })}\n\n`
              )
            );
            window.addEventListener(
              "e2e-confirm-worker-cancel",
              () => {
                controller.enqueue(
                  encoder.encode(
                    `event: progress\ndata: ${JSON.stringify({
                      type: "swarm_agent_update",
                      swarmId: swarm.swarmId,
                      agent: cancelled,
                    })}\n\n`
                  )
                );
              },
              { once: true }
            );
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
    { swarm: initialSwarm, cancelled: cancelledWorker }
  );

  await page.getByTestId("chat-composer").fill("Run stop truthfulness audit");
  await page.getByRole("button", { name: "Send message" }).click();

  const agentRow = page.locator('[data-testid="chat-agent-row"][data-agent-id="audit-worker"]');
  await expect(agentRow).toBeVisible();
  await expect(agentRow).toHaveAttribute("data-agent-status", "running");

  const dock = page.getByTestId("subagent-lifecycle-dock");
  await expect(dock).toBeVisible();
  await dock.click();

  const popover = page.getByTestId("subagent-lifecycle-popover");
  await expect(popover).toBeVisible();
  await popover.locator('[data-agent-id="audit-worker"]').hover();
  await popover.getByRole("button", { name: "Terminate Audit Worker" }).click();

  await expect.poll(() => subagentCancelCalls).toBe(1);
  // Pending server acknowledgment must NOT prematurely claim the worker is cancelled.
  const stoppingButton = popover.getByRole("button", { name: "Stopping Audit Worker" });
  await expect(stoppingButton).toBeDisabled();
  await expect(agentRow).toHaveAttribute("data-agent-status", "running");

  // Only once SSE delivers worker confirmation does the status transition to cancelled.
  await page.evaluate(() => window.dispatchEvent(new Event("e2e-confirm-worker-cancel")));
  await expect(dock).toHaveCount(0);
  await expect(agentRow).toHaveAttribute("data-agent-status", "cancelled");

  // Run-level stop when the server returns 503 must surface an unconfirmed-stop alert.
  await page.getByRole("button", { name: "Stop generation" }).click();
  await expect.poll(() => runCancelCalls).toBe(1);
  await expect(page.getByRole("alert")).toContainText(
    "Stop request was not confirmed by the server. The run may still be active."
  );
});

test("single final assistant message is persisted without duplicates across active-stream guard and reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await dismissIntroModals(page);

  const finalReply = "Single canonical reply for matrix verification.";
  const savedMessages: Array<{
    id: string;
    role: "user" | "assistant";
    content: string;
    createdAt: number;
    sequence: number;
    metadata: Record<string, unknown>;
  }> = [];
  let assistantSaveCalls = 0;

  await page.route(
    (url) => new URL(url).pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === "/api/conversations" && request.method() === "GET") {
        await route.fulfill({
          json: {
            conversations: [
              {
                id: "conv-single-final",
                title: "Single final message",
                model: CATALOG_MODEL_ID,
                updatedAt: 1_760_000_000_000,
              },
            ],
          },
        });
      } else if (url.pathname === "/api/conversations/conv-single-final") {
        await route.fulfill({
          json: {
            conversation: {
              id: "conv-single-final",
              title: "Single final message",
              model: CATALOG_MODEL_ID,
              messages: savedMessages,
              checkpoint: null,
            },
          },
        });
      } else if (
        url.pathname === "/api/conversations/conv-single-final/messages" &&
        request.method() === "POST"
      ) {
        const body = request.postDataJSON() as {
          id?: string;
          role: "user" | "assistant";
          content: string;
          metadata?: Record<string, unknown>;
        };
        if (body.role === "assistant") {
          assistantSaveCalls += 1;
        }
        const messageId = body.id ?? `msg-${savedMessages.length + 1}`;
        const existing = savedMessages.find((item) => item.id === messageId);
        if (!existing) {
          savedMessages.push({
            id: messageId,
            role: body.role,
            content: body.content,
            createdAt: 1_760_000_000_000 + savedMessages.length * 1000,
            sequence: savedMessages.length + 1,
            metadata: body.metadata ?? {},
          });
        }
        await route.fulfill({ json: { message: { id: messageId } } });
      } else {
        await route.fulfill({ json: {} });
      }
    }
  );

  await page.goto("/chat", { waitUntil: "domcontentloaded" });

  await page.evaluate((replyText) => {
    const win = window as Window & { __matrixStreamCalls?: number };
    win.__matrixStreamCalls = 0;
    const originalFetch = window.fetch.bind(window);
    window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const requestUrl =
        typeof input === "string" || input instanceof URL ? String(input) : input.url;
      if (!new URL(requestUrl, window.location.href).pathname.endsWith("/api/chat/stream")) {
        return originalFetch(input, init);
      }
      win.__matrixStreamCalls = (win.__matrixStreamCalls ?? 0) + 1;
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              `event: progress\ndata: ${JSON.stringify({ type: "status", message: "Working" })}\n\n`
            )
          );
          window.addEventListener(
            "e2e-finish-single-final",
            () => {
              controller.enqueue(
                encoder.encode(
                  `event: token\ndata: ${JSON.stringify({ delta: replyText })}\n\n` +
                    `event: done\ndata: ${JSON.stringify({ content: replyText })}\n\n`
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
  }, finalReply);

  const composer = page.getByTestId("chat-composer");
  await composer.fill("Produce one canonical answer");
  await page.getByRole("button", { name: "Send message" }).click();

  // While streaming, Send message is replaced by Stop generation so a double-submit cannot fire.
  await expect(page.getByRole("button", { name: "Stop generation" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send message" })).toHaveCount(0);

  // Typing during an active stream offers Queue follow-up instead of a second parallel stream.
  await composer.fill("Draft follow-up");
  await expect(page.getByRole("button", { name: "Queue follow-up" })).toBeVisible();
  await composer.fill("");

  await page.evaluate(() => window.dispatchEvent(new Event("e2e-finish-single-final")));

  const assistantMessages = page.locator('[data-message-id][data-message-role="assistant"]');
  await expect(assistantMessages).toHaveCount(1);
  await expect(assistantMessages.first()).toContainText(finalReply);
  await expect.poll(() => assistantSaveCalls).toBe(1);
  expect(
    await page.evaluate(
      () => (window as Window & { __matrixStreamCalls?: number }).__matrixStreamCalls
    )
  ).toBe(1);

  // Reloading from persisted history must retain exactly one assistant message.
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(assistantMessages).toHaveCount(1);
  await expect(assistantMessages.first()).toContainText(finalReply);
});

test("recovery banner stays visible on save failure at 390x844 mobile viewport without overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await dismissIntroModals(page);

  const visibleReply = "Recovered visible reply despite save failure.";

  await page.route(
    (url) => new URL(url).pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === "/api/conversations" && request.method() === "GET") {
        await route.fulfill({
          json: {
            conversations: [
              {
                id: "conv-recovery-mobile",
                title: "Mobile recovery check",
                model: CATALOG_MODEL_ID,
                updatedAt: 1_760_000_000_000,
              },
            ],
          },
        });
      } else if (url.pathname === "/api/conversations/conv-recovery-mobile") {
        await route.fulfill({
          json: {
            conversation: {
              id: "conv-recovery-mobile",
              title: "Mobile recovery check",
              model: CATALOG_MODEL_ID,
              messages: [],
              checkpoint: null,
            },
          },
        });
      } else if (
        url.pathname === "/api/conversations/conv-recovery-mobile/messages" &&
        request.method() === "POST"
      ) {
        const body = request.postDataJSON() as { role?: string };
        if (body?.role === "assistant") {
          await route.fulfill({ status: 500, json: { error: "Simulated persistence failure" } });
          return;
        }
        await route.fulfill({ json: { message: { id: "msg-user-mobile-1" } } });
      } else {
        await route.fulfill({ json: {} });
      }
    }
  );

  await page.goto("/chat", { waitUntil: "domcontentloaded" });

  // At phone sizes, dismiss the sidebar scrim by clicking outside the 248px drawer.
  const closeNav = page.getByRole("button", { name: "Close navigation" });
  if (await closeNav.isVisible()) {
    await closeNav.click({ position: { x: 370, y: 420 } });
  }

  await page.evaluate((replyText) => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const requestUrl =
        typeof input === "string" || input instanceof URL ? String(input) : input.url;
      if (!new URL(requestUrl, window.location.href).pathname.endsWith("/api/chat/stream")) {
        return originalFetch(input, init);
      }
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              `event: token\ndata: ${JSON.stringify({ delta: replyText })}\n\n` +
                `event: done\ndata: ${JSON.stringify({ content: replyText })}\n\n`
            )
          );
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    }) as typeof window.fetch;
  }, visibleReply);

  const composer = page.getByTestId("chat-composer");
  await expect(composer).toBeVisible();
  await composer.fill("Verify mobile save recovery");
  await page.getByRole("button", { name: "Send message" }).click();

  await expect(page.getByText(visibleReply, { exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(
    "Your reply is visible here, but could not be saved to chat history."
  );

  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
    )
  ).toBe(true);
});
