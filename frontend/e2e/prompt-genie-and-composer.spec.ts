import { expect, test, type Page } from "@playwright/test";
import type {
  PromptGenieDefaultsResponse,
  PromptGeniePreferences,
  PromptGenieResponse,
} from "@charan-interiors/contracts";

const SARA_DEFAULT_TEMPLATE =
  "You are Sara's Prompt Genie. Rewrite rough drafts into clear, high-signal prompts while preserving exact user intent and constraints.";

const DEFAULTS_RESPONSE: PromptGenieDefaultsResponse = {
  defaultPresetId: "balanced",
  defaultTemplate: SARA_DEFAULT_TEMPLATE,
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

async function initAuthenticatedPage(page: Page) {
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

test.describe("Prompt Genie (V1) and composer Auto / Ask edits", () => {
  test("upgrade, inline edit, original preview, 1-click revert, preset+tweak, and settings persistence", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await initAuthenticatedPage(page);

    const upgradeRequests: Array<Record<string, unknown>> = [];
    let streamCallCount = 0;
    let persistedPromptGenie: PromptGeniePreferences | null = null;
    const patchPayloads: Array<Record<string, unknown>> = [];

    await page.route(
      (url) => new URL(url).pathname.startsWith("/api/"),
      async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const { pathname } = url;
        const method = request.method();

        if (pathname === "/api/chat/prompt-genie/defaults" && method === "GET") {
          await route.fulfill({ status: 200, json: DEFAULTS_RESPONSE });
          return;
        }
        if (pathname === "/api/chat/prompt-genie/upgrade" && method === "POST") {
          const body = request.postDataJSON() as Record<string, unknown>;
          upgradeRequests.push(body);
          const presetId = (body.presetId as PromptGenieResponse["appliedPresetId"]) ?? "balanced";
          const draft = String(body.draftPrompt ?? "");
          const response: PromptGenieResponse = {
            upgradedPrompt: `[${presetId.toUpperCase()}] Upgraded: ${draft}`,
            originalPrompt: draft,
            appliedPresetId: presetId,
            notes: ["Clarified objective and output constraints"],
            providerId: "openrouter",
            modelId: String(body.modelId ?? "openrouter-nemotron-3.5-lightning-free"),
          };
          await route.fulfill({ status: 200, json: response });
          return;
        }
        if (pathname === "/api/chat/preferences" && method === "GET") {
          await route.fulfill({
            status: 200,
            json: {
              customInstructions: "",
              ...(persistedPromptGenie ? { promptGenie: persistedPromptGenie } : {}),
            },
          });
          return;
        }
        if (pathname === "/api/chat/preferences" && method === "PATCH") {
          const body = request.postDataJSON() as { promptGenie?: PromptGeniePreferences };
          patchPayloads.push(body);
          if (body.promptGenie) {
            persistedPromptGenie = body.promptGenie;
          }
          await route.fulfill({
            status: 200,
            json: {
              customInstructions: "",
              ...(persistedPromptGenie ? { promptGenie: persistedPromptGenie } : {}),
            },
          });
          return;
        }
        if (pathname === "/api/chat/stream" && method === "POST") {
          streamCallCount += 1;
          await route.fulfill({ status: 200, body: "" });
          return;
        }
        if (pathname === "/api/conversations" && method === "GET") {
          await route.fulfill({ json: { conversations: [] } });
          return;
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
              ownerId: "e2e-sara-mobile-user",
              totals: {
                inputTokens: 0,
                outputTokens: 0,
                totalTokens: 0,
                unpricedTokens: 0,
                runsCount: 0,
                measuredRunsCount: 0,
                unpricedRunsCount: 0,
                activeRunsCount: 0,
              },
              entries: [],
            },
          });
          return;
        }
        await route.fulfill({ json: {} });
      }
    );

    await page.goto("/chat");

    const composer = page.getByTestId("chat-composer");
    const genieTrigger = page.getByTestId("chat-prompt-genie-trigger");

    // 1. Upgrade draft, verify review banner + editable textarea + never auto-sends.
    const originalDraft = "fix login bug and add tests";
    await composer.fill(originalDraft);
    await genieTrigger.click();

    await expect(page.getByTestId("prompt-genie-review-banner")).toBeVisible();
    await expect(composer).toHaveValue(`[BALANCED] Upgraded: ${originalDraft}`);
    expect(streamCallCount).toBe(0);

    // Edit upgraded prompt directly in textarea, inspect original preview, then 1-click revert.
    await composer.fill(`[BALANCED] Upgraded: ${originalDraft} + edge cases`);
    await page.getByTestId("prompt-genie-toggle-original").click();
    await expect(page.getByTestId("prompt-genie-original-preview")).toContainText(originalDraft);

    await page.getByTestId("prompt-genie-revert").click();
    await expect(composer).toHaveValue(originalDraft);
    await expect(page.getByTestId("prompt-genie-review-banner")).toHaveCount(0);

    // 2. Select Code Spec preset + one-off tweak and upgrade from popover.
    await page.getByTestId("chat-prompt-genie-menu-trigger").click();
    await expect(page.getByTestId("prompt-genie-menu")).toBeVisible();
    await page.getByTestId("prompt-genie-preset-code_spec").click();
    await page.getByTestId("prompt-genie-tweak-input").fill("Include rollback steps");
    await page.getByTestId("prompt-genie-popover-upgrade").click();

    await expect(composer).toHaveValue(`[CODE_SPEC] Upgraded: ${originalDraft}`);
    expect(upgradeRequests.length).toBe(2);
    expect(upgradeRequests[1]).toMatchObject({
      draftPrompt: originalDraft,
      presetId: "code_spec",
      customInstruction: "Include rollback steps",
    });

    // 3. Open Prompt Refine Settings modal (compact -> split pane on right when clicking System Prompt).
    await page.getByTestId("chat-prompt-genie-menu-trigger").click();
    await page.getByTestId("prompt-genie-open-settings").click();
    const modal = page.getByTestId("prompt-genie-settings-modal");
    await expect(modal).toBeVisible();
    await expect(page.getByTestId("prompt-genie-right-editor-pane")).toHaveCount(0);

    const compactBox = await modal.boundingBox();
    expect(compactBox).not.toBeNull();

    // Open System Prompt Template editor on the right side (stays cleanly inside screen bounds).
    await page.getByTestId("prompt-genie-open-template-editor").click();
    const rightPane = page.getByTestId("prompt-genie-right-editor-pane");
    await expect(rightPane).toBeVisible();

    const expandedBox = await modal.boundingBox();
    expect(expandedBox).not.toBeNull();
    expect(expandedBox!.width).toBeGreaterThan(compactBox!.width);
    expect(expandedBox!.x).toBeGreaterThanOrEqual(0);
    expect(expandedBox!.x + expandedBox!.width).toBeLessThanOrEqual(1280);

    const templateEditor = page.getByTestId("prompt-genie-template-textarea");
    await expect(templateEditor).toHaveValue(SARA_DEFAULT_TEMPLATE);

    // Edit template then test 1-click Reset to default.
    await templateEditor.fill("Temporary custom meta-prompt");
    await page.getByTestId("prompt-genie-reset-template").click();
    await expect(templateEditor).toHaveValue(SARA_DEFAULT_TEMPLATE);

    // Now set default preset = structured, customize template, import .md for custom preset, and save.
    await page.getByTestId("prompt-genie-default-preset-structured").click();
    await templateEditor.fill("Always output numbered acceptance criteria.");
    await page.getByTestId("prompt-genie-new-preset-button").click();
    await page.getByTestId("prompt-genie-preset-md-input").setInputFiles({
      name: "pr-review-checklist.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("# PR Review\n\nCheck security, edge cases, and regressions."),
    });
    await expect(page.getByTestId("prompt-genie-preset-name-input")).toHaveValue("PR Review");
    await expect(page.getByTestId("prompt-genie-preset-instruction-input")).toHaveValue(
      "# PR Review\n\nCheck security, edge cases, and regressions."
    );
    await page.getByTestId("prompt-genie-editor-preview-tab").click();
    await expect(page.getByTestId("prompt-genie-markdown-preview")).toContainText("PR Review");
    await page.getByTestId("prompt-genie-editor-write-tab").click();

    await page.getByTestId("prompt-genie-add-preset").click();
    await expect(page.getByTestId("prompt-genie-saved-preset-pr-review")).toBeVisible();
    await page.getByTestId("prompt-genie-delete-preset-pr-review").click();
    await expect(page.getByTestId("prompt-genie-delete-undo-banner")).toBeVisible();
    await page.getByTestId("prompt-genie-undo-delete-preset").click();
    await expect(page.getByTestId("prompt-genie-saved-preset-pr-review")).toBeVisible();
    await page.getByTestId("prompt-genie-default-custom-pr-review").click();
    await page.getByTestId("prompt-genie-default-preset-structured").click();

    // Verify unsaved-changes guard blocks accidental Escape discard, then allow saving cleanly.
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("prompt-genie-discard-banner")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("prompt-genie-discard-banner")).toHaveCount(0);

    await page.getByTestId("prompt-genie-save-settings").click();
    await expect(page.getByTestId("prompt-genie-settings-modal")).toHaveCount(0);
    await expect.poll(() => patchPayloads.length).toBe(1);

    // Reload and verify settings persisted cleanly.
    await page.reload();
    await composer.fill("Another draft");
    await page.getByTestId("chat-prompt-genie-menu-trigger").click();
    await expect(page.getByTestId("prompt-genie-custom-preset-pr-review")).toBeVisible();
    await page.getByTestId("prompt-genie-open-settings").click();
    await page.getByTestId("prompt-genie-open-template-editor").click();
    await expect(page.getByTestId("prompt-genie-template-textarea")).toHaveValue(
      "Always output numbered acceptance criteria."
    );
  });

  test("mid-flight Prompt Genie abort restores draft cleanly", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await initAuthenticatedPage(page);

    let resolveRoute: (() => void) | null = null;
    await page.route(
      (url) => new URL(url).pathname.startsWith("/api/"),
      async (route) => {
        const pathname = new URL(route.request().url()).pathname;
        if (pathname === "/api/chat/prompt-genie/upgrade") {
          await new Promise<void>((resolve) => {
            resolveRoute = resolve;
            setTimeout(resolve, 4_000);
          });
          await route.fulfill({
            status: 200,
            json: {
              upgradedPrompt: "Should not apply after abort",
              originalPrompt: "draft before cancel",
              appliedPresetId: "balanced",
              providerId: "openrouter",
              modelId: "openrouter-nemotron-3.5-lightning-free",
            },
          });
          return;
        }
        if (pathname === "/api/conversations") {
          await route.fulfill({ json: { conversations: [] } });
          return;
        }
        await route.fulfill({ json: {} });
      }
    );

    await page.goto("/chat");
    const composer = page.getByTestId("chat-composer");
    const genieTrigger = page.getByTestId("chat-prompt-genie-trigger");

    await composer.fill("draft before cancel");
    await genieTrigger.click();
    await expect(genieTrigger).toHaveAttribute("aria-busy", "true");

    // Cancel mid-flight by clicking the spinning trigger again.
    await genieTrigger.click();
    await expect(genieTrigger).toHaveAttribute("aria-busy", "false");
    await expect(composer).toHaveValue("draft before cancel");
    await expect(page.getByTestId("prompt-genie-review-banner")).toHaveCount(0);
    resolveRoute?.();
  });

  test("composer Auto (swarmMode) and Ask/Auto edits persist across reload on desktop and mobile", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await initAuthenticatedPage(page);

    await page.route(
      (url) => new URL(url).pathname.startsWith("/api/"),
      async (route) => {
        const pathname = new URL(route.request().url()).pathname;
        if (pathname === "/api/conversations") {
          await route.fulfill({ json: { conversations: [] } });
          return;
        }
        await route.fulfill({ json: {} });
      }
    );

    await page.goto("/chat");

    // The composer names the mode and the edit approval only once they differ from the default.
    const composer = page.getByTestId("chat-composer");
    const swarmTrigger = page.getByTestId("chat-swarm-mode-trigger");
    const sandboxPill = page.getByTestId("chat-sandbox-policy-pill");
    await expect(composer).toBeVisible();
    await expect(swarmTrigger).toHaveCount(0);
    await expect(sandboxPill).toHaveCount(0);

    await composer.fill("/plan");
    await page
      .getByTestId("composer-autocomplete-menu")
      .getByRole("option")
      .filter({ hasText: "/plan" })
      .first()
      .click();
    // The inline prefix stands in for the mode pill until the draft is sent or the page reloads.
    await expect(page.getByTestId("plan-drafting-pill")).toBeVisible();
    await expect(swarmTrigger).toHaveCount(0);

    // The + menu switches to Auto edits; the Dock Bar asks first, and canceling keeps Ask edits.
    const editsToggle = page.getByTestId("plus-menu-sandbox-policy-toggle");
    await page.getByRole("button", { name: "Add context" }).click();
    await expect(editsToggle).toContainText("Ask edits");
    await editsToggle.click();
    const confirmDock = page.getByTestId("sandbox-policy-confirm-dock");
    await expect(confirmDock).toBeVisible();
    await expect(confirmDock).toContainText("Switch to Auto edits?");
    await page.getByTestId("sandbox-policy-confirm-cancel").click();
    await expect(confirmDock).toHaveCount(0);
    await expect(sandboxPill).toHaveCount(0);

    // Choose Auto edits again and approve it in the Dock Bar.
    await page.getByRole("button", { name: "Add context" }).click();
    await expect(editsToggle).toContainText("Ask edits");
    await editsToggle.click();
    await page.getByTestId("sandbox-policy-confirm-approve").click();
    await expect(confirmDock).toHaveCount(0);
    await expect(sandboxPill).toContainText("Auto edits");

    // Reload on desktop and verify persistence.
    await page.reload();
    await expect(swarmTrigger).toContainText("Plan");
    await expect(sandboxPill).toContainText("Auto edits");

    // Mobile (390x844): Ask/Auto edits toggle in + menu also uses the Dock Bar confirmation.
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(sandboxPill).toBeHidden();
    await page.getByRole("button", { name: "Add context" }).click();
    await expect(editsToggle).toBeVisible();
    await expect(editsToggle).toContainText("Auto edits");
    await editsToggle.click();
    await expect(confirmDock).toBeVisible();
    await expect(confirmDock).toContainText("Switch to Ask edits?");
    await page.getByTestId("sandbox-policy-confirm-approve").click();
    await expect(confirmDock).toHaveCount(0);

    // Reload on mobile and verify Ask edits persisted.
    await page.reload();
    await page.getByRole("button", { name: "Add context" }).click();
    await expect(editsToggle).toContainText("Ask edits");
  });
});
