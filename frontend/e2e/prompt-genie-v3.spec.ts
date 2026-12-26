import { expect, test, type Page } from "@playwright/test";
import type { PromptGenieDefaultsResponse, PromptGenieResponse } from "@charan-interiors/contracts";

const DEFAULTS_RESPONSE: PromptGenieDefaultsResponse = {
  defaultPresetId: "balanced",
  defaultTemplate:
    "You are Sara's Prompt Genie. Rewrite rough drafts into clear, high-signal prompts while preserving exact user intent and constraints.",
  presets: [
    {
      id: "balanced",
      label: "Balanced",
      description: "Clear goal, key context, and crisp output structure",
      template: "Balance clarity and structure.",
    },
    {
      id: "structured",
      label: "Structured",
      description: "Explicit objective, constraints, and section headings",
      template: "Use explicit headings and constraints.",
    },
    {
      id: "concise",
      label: "Concise",
      description: "Tight, high-signal prompt with zero filler",
      template: "Keep it tight and concise.",
    },
    {
      id: "code_spec",
      label: "Code Spec",
      description: "Engineering spec with files, edge cases, and tests",
      template: "Write an engineering specification.",
    },
    {
      id: "swarm_ready",
      label: "Swarm Ready",
      description: "Parallel workstreams and handoff criteria for agents",
      template: "Structure for multi-agent delegation.",
    },
  ],
};

const E2E_USER_ID = "e2e-sara-mobile-user";
const TASTE_STORAGE_KEY = `sara.promptGenie.taste.v1:${E2E_USER_ID}`;

async function initAuthenticatedPage(page: Page, extraInit?: () => void) {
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
  if (extraInit) {
    await page.addInitScript(extraInit);
  }
}

async function setupV3Mocks(
  page: Page,
  options: {
    onUpgrade: (body: Record<string, unknown>, callIndex: number) => PromptGenieResponse;
    onStream?: (body: Record<string, unknown>) => string;
    conversations?: Array<Record<string, unknown>>;
    conversationDetails?: Record<string, Record<string, unknown>>;
  }
) {
  let upgradeCallIndex = 0;
  let streamPayloads: Array<Record<string, unknown>> = [];

  await page.route(
    (url) => new URL(url).pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      const method = request.method();

      if (pathname === "/api/chat/prompt-genie/defaults" && method === "GET") {
        await route.fulfill({ status: 200, json: DEFAULTS_RESPONSE });
        return;
      }
      if (pathname === "/api/chat/prompt-genie/upgrade" && method === "POST") {
        const body = request.postDataJSON() as Record<string, unknown>;
        const response = options.onUpgrade(body, upgradeCallIndex++);
        await route.fulfill({ status: 200, json: response });
        return;
      }
      if (pathname === "/api/chat/preferences" && method === "GET") {
        await route.fulfill({ status: 200, json: { customInstructions: "" } });
        return;
      }
      if (pathname === "/api/chat/preferences" && method === "PUT") {
        const body = request.postDataJSON() as Record<string, unknown>;
        await route.fulfill({ status: 200, json: body });
        return;
      }
      if (pathname === "/api/chat/stream" && method === "POST") {
        const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
        streamPayloads.push(body);
        const sseBody =
          options.onStream?.(body) ??
          'event: token\ndata: {"delta":"Mocked response."}\n\nevent: done\ndata: {"content":"Mocked response."}\n\n';
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: sseBody,
        });
        return;
      }
      if (pathname === "/api/conversations" && method === "GET") {
        await route.fulfill({ json: { conversations: options.conversations ?? [] } });
        return;
      }
      if (pathname === "/api/conversations" && method === "POST") {
        const body = (request.postDataJSON() ?? {}) as { title?: string; model?: string };
        await route.fulfill({
          status: 201,
          json: {
            conversation: {
              id: `conv-e2e-${Date.now()}`,
              title: body.title ?? "New chat",
              model: body.model ?? "openrouter-nemotron-3.5-lightning-free",
              createdAt: Date.now(),
              updatedAt: Date.now(),
              messages: [],
            },
          },
        });
        return;
      }
      if (/^\/api\/conversations\/[^/]+\/messages$/.test(pathname) && method === "POST") {
        const body = (request.postDataJSON() ?? {}) as {
          id?: string;
          role?: string;
          content?: string;
        };
        await route.fulfill({
          status: 201,
          json: {
            message: {
              id: body.id ?? `msg-${Date.now()}`,
              role: body.role ?? "user",
              content: body.content ?? "",
              createdAt: Date.now(),
            },
          },
        });
        return;
      }
      if (/^\/api\/conversations\/[^/]+\/fork$/.test(pathname) && method === "POST") {
        await route.fulfill({
          status: 201,
          json: {
            conversation: {
              id: `conv-fork-${Date.now()}`,
              title: "Bake-off Fork",
              model: "openrouter-nemotron-3.5-lightning-free",
              createdAt: Date.now(),
              updatedAt: Date.now(),
              messages: [],
            },
          },
        });
        return;
      }
      if (pathname.startsWith("/api/conversations/") && method === "GET") {
        const convId = pathname.replace("/api/conversations/", "");
        const detail = options.conversationDetails?.[convId];
        if (detail) {
          await route.fulfill({ status: 200, json: detail });
          return;
        }
      }
      if (pathname === "/api/projects" && method === "GET") {
        await route.fulfill({ json: { projects: [] } });
        return;
      }
      if (pathname === "/api/artifacts" && method === "GET") {
        await route.fulfill({ json: { artifacts: [] } });
        return;
      }
      if (pathname === "/api/chat/workspace/teams" && method === "GET") {
        await route.fulfill({ json: { teams: [] } });
        return;
      }
      if (pathname === "/api/chat/workspace/sessions" && method === "GET") {
        await route.fulfill({ json: { sessions: [] } });
        return;
      }
      if (pathname === "/api/chat/workspace/approvals" && method === "GET") {
        await route.fulfill({
          json: { approvals: [], counts: { total: 0, permission: 0, patchReview: 0 } },
        });
        return;
      }
      if (pathname === "/api/chat/workspace/spend" && method === "GET") {
        await route.fulfill({
          json: {
            totalCostUsd: 0,
            totalInputTokens: 0,
            totalOutputTokens: 0,
            byModel: [],
            sessions: [],
          },
        });
        return;
      }
      await route.fulfill({ status: 200, json: {} });
    }
  );

  return {
    getStreamPayloads: () => streamPayloads,
    resetStreamPayloads: () => {
      streamPayloads = [];
    },
  };
}

test.describe("Prompt Genie V3 upgrades (T15–T19)", () => {
  test("T15 pre-flight local linter flags conflicting length instructions with zero network calls and applies 1-click quick-fix", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await initAuthenticatedPage(page);

    let upgradeCalls = 0;
    await setupV3Mocks(page, {
      onUpgrade: (body) => {
        upgradeCalls += 1;
        return {
          upgradedPrompt: String(body.draftPrompt ?? ""),
          originalPrompt: String(body.draftPrompt ?? ""),
          appliedPresetId: "balanced",
          notes: [],
          improvementTags: [],
          clarifications: [],
          swarmStructured: false,
          providerId: "openrouter",
          modelId: "openrouter-nemotron-3.5-lightning-free",
        };
      },
    });

    await page.goto("/");
    const composer = page.getByTestId("chat-composer");
    await expect(composer).toBeVisible();

    await composer.fill("Write a brief summary with exhaustive detail about our caching layer");

    // Pre-flight lint indicator appears locally without calling the upgrade endpoint
    const lintDot = page.getByTestId("prompt-genie-lint-dot");
    await expect(lintDot).toBeVisible();
    expect(upgradeCalls).toBe(0);

    // Open Prompt Genie popover to inspect pre-flight lint panel and apply quick-fix
    await page.getByTestId("chat-prompt-genie-menu-trigger").click();
    await expect(page.getByTestId("prompt-genie-lint-panel")).toBeVisible();
    await page.getByTestId("prompt-genie-lint-fix-resolve-length-conflict").click();

    await expect(composer).toHaveValue(/Lead with a 3-bullet executive summary/);
    expect(upgradeCalls).toBe(0);
  });

  test("T16 Section Lock protects verbatim segments across Prompt Genie upgrades", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await initAuthenticatedPage(page);

    const upgradePayloads: Array<Record<string, unknown>> = [];
    await setupV3Mocks(page, {
      onUpgrade: (body) => {
        upgradePayloads.push(body);
        return {
          upgradedPrompt:
            "Audit the billing handler at [[lock]]/api/v4/billing[[/lock]] and return a bulleted risk checklist.",
          originalPrompt: String(body.draftPrompt ?? ""),
          appliedPresetId: "balanced",
          notes: ["Preserved locked endpoint verbatim."],
          improvementTags: ["Preserved locks"],
          clarifications: [],
          swarmStructured: false,
          usage: { totalTokens: 210, latencyMs: 510 },
          providerId: "openrouter",
          modelId: "openrouter-nemotron-3.5-lightning-free",
        };
      },
    });

    await page.goto("/");
    const composer = page.getByTestId("chat-composer");
    await expect(composer).toBeVisible();
    await composer.fill("Check /api/v4/billing for rate-limit issues");

    // Select "/api/v4/billing" inside the composer textarea and click Lock selection
    await composer.evaluate((el: HTMLTextAreaElement) => {
      const idx = el.value.indexOf("/api/v4/billing");
      el.focus();
      el.setSelectionRange(idx, idx + "/api/v4/billing".length);
    });

    await page.getByTestId("chat-prompt-genie-menu-trigger").click();
    await page.getByTestId("prompt-genie-lock-selection").click();
    await expect(composer).toHaveValue(
      "Check [[lock]]/api/v4/billing[[/lock]] for rate-limit issues"
    );
    await expect(page.getByTestId("prompt-genie-locked-badge")).toBeVisible();

    // Run upgrade and verify lockedSegments payload + verbatim preservation
    await page.getByTestId("prompt-genie-popover-upgrade").click();
    await expect(page.getByTestId("prompt-genie-review-banner")).toBeVisible();
    expect(upgradePayloads[0]?.lockedSegments).toEqual(["/api/v4/billing"]);
    await expect(composer).toContainText("/api/v4/billing");
  });

  test("T17 Bake-off Compare outputs runs Original vs Upgraded side-by-side", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await initAuthenticatedPage(page);

    const mocks = await setupV3Mocks(page, {
      onUpgrade: (body) => ({
        upgradedPrompt: "Compare Redis vs Valkey latency in a 3-column table.",
        originalPrompt: String(body.draftPrompt ?? ""),
        appliedPresetId: "structured",
        notes: ["Added table format constraint."],
        improvementTags: ["Structured output"],
        clarifications: [],
        swarmStructured: false,
        usage: { totalTokens: 195, latencyMs: 430 },
        providerId: "openrouter",
        modelId: "openrouter-nemotron-3.5-lightning-free",
      }),
      onStream: (body) => {
        const messages = Array.isArray(body.messages)
          ? (body.messages as Array<{ content?: string }>)
          : [];
        const msg = String(messages[messages.length - 1]?.content ?? "");
        const reply = msg.includes("3-column")
          ? "Upgraded bake-off answer with structured table."
          : "Original bake-off answer.";
        return `event: token\ndata: ${JSON.stringify({ delta: reply })}\n\nevent: done\ndata: ${JSON.stringify({ content: reply })}\n\n`;
      },
    });

    await page.goto("/");
    const composer = page.getByTestId("chat-composer");
    await expect(composer).toBeVisible();
    await composer.fill("compare redis and valkey");

    await page.getByTestId("chat-prompt-genie-trigger").click();
    await expect(page.getByTestId("prompt-genie-review-banner")).toBeVisible();

    const bakeoffButton = page.getByTestId("prompt-genie-bakeoff");
    await expect(bakeoffButton).toBeVisible();
    await bakeoffButton.click();

    await expect.poll(() => mocks.getStreamPayloads().length).toBeGreaterThanOrEqual(2);
    await expect(page.getByText("Upgraded bake-off answer with structured table.")).toBeVisible();
  });

  test("T18 local taste memory surfaces suggestions in Settings modal with Approve, Pause, Clear, and Escape isolation", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await initAuthenticatedPage(page, () => {
      localStorage.setItem(
        "sara.promptGenie.taste.v1:e2e-sara-mobile-user",
        JSON.stringify({
          enabled: true,
          verboseReverts: 3,
          shorteningEdits: 0,
          presetUsage: {},
          dismissedSuggestionIds: [],
          approvedSuggestionIds: [],
        })
      );
    });

    await setupV3Mocks(page, {
      onUpgrade: (body) => ({
        upgradedPrompt: String(body.draftPrompt ?? ""),
        originalPrompt: String(body.draftPrompt ?? ""),
        appliedPresetId: "balanced",
        notes: [],
        improvementTags: [],
        clarifications: [],
        swarmStructured: false,
        providerId: "openrouter",
        modelId: "openrouter-nemotron-3.5-lightning-free",
      }),
    });

    await page.goto("/");
    await expect(page).toHaveURL(/\/chat/);
    const initialUrl = page.url();
    await page.getByTestId("chat-composer").fill("A draft to refine");
    await page.getByTestId("chat-prompt-genie-menu-trigger").click();
    await page.getByTestId("prompt-genie-open-settings").click();

    const modal = page.getByTestId("prompt-genie-settings-modal");
    await expect(modal).toBeVisible();
    await expect(modal.locator("select")).toHaveCount(0);

    await expect(page.getByTestId("prompt-genie-taste-section")).toBeVisible();
    await expect(
      page.getByTestId("prompt-genie-taste-suggestion-concise-no-preamble")
    ).toBeVisible();

    // Approve suggestion -> appends rule to user template and removes suggestion
    await page.getByTestId("prompt-genie-taste-approve-concise-no-preamble").click();
    await expect(
      page.getByTestId("prompt-genie-taste-suggestion-concise-no-preamble")
    ).toBeHidden();

    // Pause learning toggle
    const pauseToggle = page.getByTestId("prompt-genie-taste-toggle");
    await pauseToggle.click();
    await expect(pauseToggle).toHaveAttribute("aria-checked", "false");

    // Clear taste memory wipes every learned signal while keeping learning paused
    await page.getByTestId("prompt-genie-taste-clear").click();
    const storedAfterClear = await page.evaluate(
      (key) => localStorage.getItem(key),
      TASTE_STORAGE_KEY
    );
    const profileAfterClear = storedAfterClear ? JSON.parse(storedAfterClear) : null;
    expect(profileAfterClear?.enabled).toBe(false);
    expect(profileAfterClear?.verboseReverts).toBe(0);
    expect(profileAfterClear?.shorteningEdits).toBe(0);
    expect(profileAfterClear?.presetUsage).toEqual({});
    expect(profileAfterClear?.approvedSuggestionIds).toEqual([]);
    expect(profileAfterClear?.dismissedSuggestionIds).toEqual([]);

    // Escape respects the unsaved-changes guard, then discard closes without navigating away
    await page.keyboard.press("Escape");
    await expect(modal).toBeVisible();
    await expect(page.getByTestId("prompt-genie-discard-banner")).toBeVisible();
    await page.getByTestId("prompt-genie-confirm-discard").click();
    await expect(modal).toBeHidden();
    expect(page.url()).toBe(initialUrl);
  });

  test("T19 post-miss Refine prompt on completed assistant reply sends missFeedback and populates composer without auto-sending", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await initAuthenticatedPage(page);

    const upgradePayloads: Array<Record<string, unknown>> = [];
    const mocks = await setupV3Mocks(page, {
      onUpgrade: (body) => {
        upgradePayloads.push(body);
        return {
          upgradedPrompt:
            "Summarize Q4 latency regressions in at most 3 bullet points with exact p99 deltas.",
          originalPrompt: String(body.draftPrompt ?? ""),
          appliedPresetId: "balanced",
          notes: ["Tightened length cap to fix verbosity."],
          improvementTags: ["Fixed verbosity"],
          clarifications: [],
          swarmStructured: false,
          usage: { totalTokens: 165, latencyMs: 390 },
          providerId: "openrouter",
          modelId: "openrouter-nemotron-3.5-lightning-free",
        };
      },
      onStream: () =>
        'event: token\ndata: {"delta":"Here is a very long multi-paragraph overview of Q4 latency."}\n\nevent: done\ndata: {"content":"Here is a very long multi-paragraph overview of Q4 latency."}\n\n',
    });

    await page.goto("/");
    const composer = page.getByTestId("chat-composer");
    await expect(composer).toBeVisible();
    await composer.fill("Summarize Q4 latency regressions");
    await composer.press("Enter");

    await expect(
      page.getByText("Here is a very long multi-paragraph overview of Q4 latency.")
    ).toBeVisible();
    const streamsAfterFirstTurn = mocks.getStreamPayloads().length;

    // Click Refine prompt on the completed assistant reply -> select "Too verbose"
    const openMissMenu = async () => {
      await page.getByRole("button", { name: "More response actions" }).click();
      await page.getByTestId("chat-refine-from-miss-trigger").click();
    };
    await openMissMenu();
    const missMenu = page.getByTestId("chat-refine-from-miss-menu");
    await expect(missMenu).toBeVisible();

    // Escape closes the miss menu without leaving the conversation
    const threadUrl = page.url();
    await page.keyboard.press("Escape");
    await expect(missMenu).toBeHidden();
    expect(page.url()).toBe(threadUrl);

    // Reopen and choose "Too verbose"
    await openMissMenu();
    await page.getByTestId("chat-refine-miss-reason-too_verbose").click();

    await expect(page.getByTestId("prompt-genie-review-banner")).toBeVisible();
    await expect(composer).toHaveValue(
      "Summarize Q4 latency regressions in at most 3 bullet points with exact p99 deltas."
    );
    expect(upgradePayloads[0]?.missFeedback).toEqual({ reason: "too_verbose" });
    // Never auto-sends
    expect(mocks.getStreamPayloads().length).toBe(streamsAfterFirstTurn);
  });

  test("mobile 390x844 parity for V3 pre-flight lint, section lock, and Refine prompt without horizontal overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await initAuthenticatedPage(page);

    await setupV3Mocks(page, {
      onUpgrade: (body) => ({
        upgradedPrompt:
          "Inspect [[lock]]const TOKEN_LIMIT = 4096;[[/lock]] and return a 3-item checklist.",
        originalPrompt: String(body.draftPrompt ?? ""),
        appliedPresetId: "concise",
        notes: ["Preserved locked constant."],
        improvementTags: ["Preserved locks"],
        clarifications: [],
        swarmStructured: false,
        usage: { totalTokens: 150, latencyMs: 360 },
        providerId: "openrouter",
        modelId: "openrouter-nemotron-3.5-lightning-free",
      }),
    });

    await page.goto("/");
    const composer = page.getByTestId("chat-composer");
    await expect(composer).toBeVisible();
    await composer.fill(
      "Give a brief summary with exhaustive detail for [[lock]]const TOKEN_LIMIT = 4096;[[/lock]]"
    );

    await expect(page.getByTestId("prompt-genie-lint-dot")).toBeVisible();
    await page.getByTestId("chat-prompt-genie-menu-trigger").click();
    await expect(page.getByTestId("prompt-genie-lint-panel")).toBeVisible();
    await expect(page.getByTestId("prompt-genie-locked-badge")).toBeVisible();
    await page.getByTestId("prompt-genie-popover-upgrade").click();

    await expect(page.getByTestId("prompt-genie-review-banner")).toBeVisible();
    await expect(composer).toContainText("const TOKEN_LIMIT = 4096;");

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(hasHorizontalOverflow).toBe(false);
  });
});
