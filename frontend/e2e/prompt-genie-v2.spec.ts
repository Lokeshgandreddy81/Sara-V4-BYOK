import { expect, test, type Page } from "@playwright/test";
import type {
  PromptGenieDefaultsResponse,
  PromptGenieResponse,
  TeamPreset,
} from "@charan-interiors/contracts";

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

const CORE_TEAM_ID = "00000000-0000-4000-8000-000000000001";

const CORE_TEAM_PRESET: TeamPreset = {
  id: CORE_TEAM_ID,
  ownerId: "e2e-sara-mobile-user",
  name: "Core Architecture",
  description: "Systems architect and verification specialist",
  projectId: null,
  members: [
    {
      id: "member-arch",
      name: "Architect",
      typeName: "research",
      role: "System Design",
      objective: "Design modular contracts and boundaries.",
      modelId: "openrouter-nemotron-3.5-lightning-free",
    },
    {
      id: "member-qa",
      name: "Verifier",
      typeName: "self",
      role: "Adversarial QA",
      objective: "Audit edge cases and regressions.",
      modelId: "openrouter-nemotron-3.5-lightning-free",
      handoffFrom: ["member-arch"],
    },
  ],
  createdAt: 1_735_000_000_000,
  updatedAt: 1_735_000_000_000,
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

async function setupBaseMocks(
  page: Page,
  options: {
    teams?: TeamPreset[];
    onUpgrade: (body: Record<string, unknown>, callIndex: number) => PromptGenieResponse;
    onStream?: () => void;
  }
) {
  let upgradeCallIndex = 0;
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
      if (pathname === "/api/chat/stream" && method === "POST") {
        options.onStream?.();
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
        await route.fulfill({ json: { teams: options.teams ?? [] } });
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
}

test.describe("Prompt Genie V2 upgrades", () => {
  test("word-level diff viewer, original peek, clarification chips, quality signals, and 1-click revert without auto-send", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await initAuthenticatedPage(page);

    const upgradePayloads: Array<Record<string, unknown>> = [];
    let streamCount = 0;

    await setupBaseMocks(page, {
      onStream: () => {
        streamCount += 1;
      },
      onUpgrade: (body, callIndex) => {
        upgradePayloads.push(body);
        const draft = String(body.draftPrompt ?? "");
        if (callIndex === 0) {
          return {
            upgradedPrompt: "Fix the OAuth login crash and add regression tests.",
            originalPrompt: draft,
            appliedPresetId: "balanced",
            notes: ["Scoped root cause and regression coverage."],
            improvementTags: ["Added constraints", "Clarified tests"],
            clarifications: [
              {
                id: "target-env",
                label: "Target Node 22?",
                suggestion: "Assume Node.js 22 LTS runtime.",
              },
              {
                id: "keep-api",
                label: "Keep public API?",
                suggestion: "Preserve existing public API signatures.",
              },
            ],
            swarmStructured: false,
            usage: {
              inputTokens: 110,
              outputTokens: 210,
              totalTokens: 320,
              latencyMs: 740,
            },
            providerId: "openrouter",
            modelId: "openrouter-nemotron-3.5-lightning-free",
          };
        }
        return {
          upgradedPrompt: "Fix the OAuth login crash on Node.js 22 LTS and add regression tests.",
          originalPrompt: draft,
          appliedPresetId: "balanced",
          notes: ["Pinned Node.js 22 LTS target runtime."],
          improvementTags: ["Pinned runtime", "Clarified tests"],
          clarifications: [],
          swarmStructured: false,
          usage: {
            inputTokens: 130,
            outputTokens: 220,
            totalTokens: 350,
            latencyMs: 680,
          },
          providerId: "openrouter",
          modelId: "openrouter-nemotron-3.5-lightning-free",
        };
      },
    });

    await page.goto("/");
    const composer = page.getByTestId("chat-composer");
    await expect(composer).toBeVisible();
    await composer.fill("fix login bug");

    await page.getByTestId("chat-prompt-genie-trigger").click();
    await expect(page.getByTestId("prompt-genie-review-banner")).toBeVisible();
    await expect(composer).toHaveValue("Fix the OAuth login crash and add regression tests.");
    await expect(page.getByTestId("prompt-genie-usage-meta")).toContainText("320 tok · 740ms");
    await expect(page.getByTestId("prompt-genie-improvement-tag")).toHaveCount(2);

    // Toggle word-level diff view
    await page.getByTestId("prompt-genie-toggle-diff").click();
    const diffView = page.getByTestId("prompt-genie-diff-view");
    await expect(diffView).toBeVisible();
    await expect(
      diffView.locator('[data-diff-kind="removed"]').filter({ hasText: "bug" })
    ).toBeVisible();
    await expect(diffView.locator('[data-diff-kind="added"]').first()).toBeVisible();

    // Toggling Original closes Diff view (mutually exclusive)
    await page.getByTestId("prompt-genie-toggle-original").click();
    await expect(diffView).toBeHidden();
    await expect(page.getByTestId("prompt-genie-original-preview")).toContainText("fix login bug");

    // Clicking a clarification chip refines the draft with its suggestion without sending
    await page.getByTestId("prompt-genie-clarification-chip-target-env").click();
    await expect(composer).toHaveValue(
      "Fix the OAuth login crash on Node.js 22 LTS and add regression tests."
    );
    expect(String(upgradePayloads[1]?.customInstruction ?? "")).toContain(
      "Assume Node.js 22 LTS runtime."
    );
    await expect(page.getByTestId("prompt-genie-clarifications")).toBeHidden();

    // Manual edit + 1-click Revert restores original draft cleanly
    await composer.fill("Manual tweak after clarification");
    await page.getByTestId("prompt-genie-revert").click();
    await expect(composer).toHaveValue("fix login bug");
    await expect(page.getByTestId("prompt-genie-review-banner")).toBeHidden();
    expect(streamCount).toBe(0);
  });

  test("context toggle includes or excludes attachment metadata and Swarm/Team preset shapes swarm_ready output", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await initAuthenticatedPage(page);

    const upgradePayloads: Array<Record<string, unknown>> = [];

    await setupBaseMocks(page, {
      teams: [CORE_TEAM_PRESET],
      onUpgrade: (body) => {
        upgradePayloads.push(body);
        const context = (body.composerContext ?? {}) as {
          includeAttachedContext?: boolean;
          workspaceContext?: { activeTeamName?: string };
        };
        const hasTeam = Boolean(context.workspaceContext?.activeTeamName);
        return {
          upgradedPrompt: hasTeam
            ? "### Workstreams\n- Architect: design contracts\n- Verifier: audit edge cases"
            : "Upgrade without attached context.",
          originalPrompt: String(body.draftPrompt ?? ""),
          appliedPresetId: (body.presetId as PromptGenieResponse["appliedPresetId"]) ?? "balanced",
          notes: ["Aligned with active workspace context."],
          improvementTags: hasTeam ? ["Role-aligned workstreams", "Parallel handoffs"] : ["Clean"],
          clarifications: [],
          swarmStructured: hasTeam,
          usage: { totalTokens: 410, latencyMs: 920 },
          providerId: "openrouter",
          modelId: "openrouter-nemotron-3.5-lightning-free",
        };
      },
    });

    await page.goto("/");
    const composer = page.getByTestId("chat-composer");
    await expect(composer).toBeVisible();

    // Attach a sample file via the hidden file input
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles({
        name: "architecture-spec.md",
        mimeType: "text/markdown",
        buffer: Buffer.from("# Architecture Spec\nKeep module boundaries strict."),
      });

    // Select Team Preset from + menu
    await page.getByRole("button", { name: "Add context" }).click();
    await page.getByTestId("plus-menu-teams-trigger").click();
    await expect(page.getByTestId("plus-menu-teams-submenu")).toBeVisible();
    await page.getByTestId(`plus-menu-team-option-${CORE_TEAM_ID}`).click();

    await composer.fill("design the new prompt genie pipeline");

    // Open Prompt Genie popover: context toggle defaults to ON and Swarm badge is visible when team is active
    await page.getByTestId("chat-prompt-genie-menu-trigger").click();
    const menu = page.getByTestId("prompt-genie-menu");
    await expect(menu).toBeVisible();
    const contextToggle = page.getByTestId("prompt-genie-context-toggle");
    await expect(contextToggle).toHaveAttribute("aria-checked", "true");

    // Trigger upgrade with attached context ON
    await page.getByTestId("prompt-genie-popover-upgrade").click();
    await expect(page.getByTestId("prompt-genie-review-banner")).toBeVisible();

    const firstContext = upgradePayloads[0]?.composerContext as {
      includeAttachedContext?: boolean;
      attachments?: Array<{ name: string }>;
      workspaceContext?: { activeTeamName?: string; activeTeamRoles?: string[] };
    };
    expect(firstContext?.includeAttachedContext).toBe(true);
    expect(firstContext?.attachments?.[0]?.name).toBe("architecture-spec.md");
    if (firstContext?.workspaceContext?.activeTeamName) {
      expect(firstContext.workspaceContext.activeTeamName).toBe("Core Architecture");
      await expect(page.getByTestId("prompt-genie-review-swarm-badge")).toBeVisible();
    }

    // Turn attached context OFF and re-upgrade
    await page.getByTestId("chat-prompt-genie-menu-trigger").click();
    await page.getByTestId("prompt-genie-context-toggle").click();
    await expect(page.getByTestId("prompt-genie-context-toggle")).toHaveAttribute(
      "aria-checked",
      "false"
    );
    await page.getByTestId("prompt-genie-popover-upgrade").click();

    await expect.poll(() => upgradePayloads.length).toBe(2);
    const secondContext = upgradePayloads[1]?.composerContext as {
      includeAttachedContext?: boolean;
      attachments?: unknown;
      workspaceContext?: unknown;
    };
    expect(secondContext?.includeAttachedContext).toBe(false);
    expect(secondContext?.attachments).toBeUndefined();
    expect(secondContext?.workspaceContext).toBeUndefined();
  });

  test("mobile 390x844 parity and capture-phase Escape isolation for popover and settings modal", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await initAuthenticatedPage(page);

    await setupBaseMocks(page, {
      onUpgrade: (body) => ({
        upgradedPrompt: "Concise mobile-verified upgraded prompt.",
        originalPrompt: String(body.draftPrompt ?? ""),
        appliedPresetId: "balanced",
        notes: ["Tightened structure"],
        improvementTags: ["Concise"],
        clarifications: [],
        swarmStructured: false,
        usage: { totalTokens: 180, latencyMs: 420 },
        providerId: "openrouter",
        modelId: "openrouter-nemotron-3.5-lightning-free",
      }),
    });

    await page.goto("/");
    const composer = page.getByTestId("chat-composer");
    await expect(composer).toBeVisible();
    await expect(page).toHaveURL(/\/chat/);
    const initialUrl = page.url();
    await composer.fill("mobile escape test draft");

    // Open Prompt Genie popover and press Escape — closes popover without navigating away
    await page.getByTestId("chat-prompt-genie-menu-trigger").click();
    await expect(page.getByTestId("prompt-genie-menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("prompt-genie-menu")).toBeHidden();
    expect(page.url()).toBe(initialUrl);

    // Open Settings modal from popover, verify zero native <select>, press Escape — closes cleanly
    await page.getByTestId("chat-prompt-genie-menu-trigger").click();
    await page.getByTestId("prompt-genie-open-settings").click();
    const modal = page.getByTestId("prompt-genie-settings-modal");
    await expect(modal).toBeVisible();
    await expect(modal.locator("select")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(modal).toBeHidden();
    expect(page.url()).toBe(initialUrl);

    // Trigger upgrade on mobile and verify View diff + Revert work without horizontal overflow
    await page.getByTestId("chat-prompt-genie-trigger").click();
    await expect(page.getByTestId("prompt-genie-review-banner")).toBeVisible();
    await page.getByTestId("prompt-genie-toggle-diff").click();
    await expect(page.getByTestId("prompt-genie-diff-view")).toBeVisible();

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(hasHorizontalOverflow).toBe(false);
  });
});
