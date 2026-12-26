import { expect, test, type Page } from "@playwright/test";

const T0 = 1_765_000_000_000;

async function mockApi(page: Page) {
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
      const url = new URL(route.request().url());
      const { pathname } = url;

      if (pathname === "/api/conversations") {
        await route.fulfill({ json: { conversations: [] } });
        return;
      }
      if (pathname === "/api/projects") {
        await route.fulfill({ json: { projects: [] } });
        return;
      }
      if (pathname === "/api/chat/workspace/sessions") {
        await route.fulfill({ json: { sessions: [] } });
        return;
      }
      if (pathname === "/api/connectors") {
        await route.fulfill({ json: { webSearch: null, mcpServers: [] } });
        return;
      }
      if (pathname === "/api/chat/memories") {
        await route.fulfill({
          json: {
            memories: [
              {
                id: "mem-1",
                category: "preference",
                content: "Prefer concise, direct answers with bullet points.",
                tags: ["style"],
                isPinned: true,
                source: "manual",
                createdAt: T0,
                updatedAt: T0,
              },
              {
                id: "mem-2",
                category: "project",
                content: "Use strict TypeScript with explicit types.",
                tags: ["typescript"],
                isPinned: false,
                source: "auto",
                createdAt: T0 + 1_000,
                updatedAt: T0 + 1_000,
              },
            ],
            settings: { autoCaptureEnabled: true },
            conflicts: [],
            duplicates: [],
          },
        });
        return;
      }
      if (pathname === "/api/chat/memories/trash") {
        await route.fulfill({ json: { trash: [] } });
        return;
      }
      if (pathname === "/api/chat/usage/summary") {
        await route.fulfill({
          json: {
            windowDays: 30,
            totalRuns: 12,
            totalInputTokens: 24_000,
            totalOutputTokens: 8_500,
            totalCostUsd: 1.425,
            budget: {
              monthlyBudgetUsd: 25,
              alertThresholdPct: 80,
              hardCapEnabled: false,
              autoDowngradeEnabled: true,
              fallbackModelId: "gemma-4-31b",
              updatedAt: T0,
            },
            alert: {
              level: "ok",
              percentUsed: 5.7,
              monthlySpendUsd: 1.425,
              monthlyBudgetUsd: 25,
              remainingUsd: 23.575,
              message: "Within monthly budget.",
            },
            forecast: {
              dailyBurnRateUsd: 0.12,
              projectedMonthEndUsd: 3.6,
              projectedPercentOfBudget: 14.4,
              willExceedBudget: false,
              daysElapsedInMonth: 12,
              daysInMonth: 30,
              daysRemainingInMonth: 18,
            },
            byModel: [
              {
                modelId: "claude-sonnet-5.5",
                providerId: "anthropic",
                runs: 8,
                inputTokens: 18_000,
                outputTokens: 6_000,
                estimatedCostUsd: 1.2,
              },
              {
                modelId: "gpt-5.4-mini",
                providerId: "openai",
                runs: 4,
                inputTokens: 6_000,
                outputTokens: 2_500,
                estimatedCostUsd: 0.225,
              },
            ],
            bySource: [
              {
                source: "chat",
                runs: 10,
                inputTokens: 20_000,
                outputTokens: 7_000,
                estimatedCostUsd: 1.25,
              },
              {
                source: "scheduled",
                runs: 2,
                inputTokens: 4_000,
                outputTokens: 1_500,
                estimatedCostUsd: 0.175,
              },
            ],
            byConversation: [
              {
                conversationId: "conv-1",
                title: "Architecture review",
                runs: 7,
                inputTokens: 14_000,
                outputTokens: 5_000,
                estimatedCostUsd: 0.95,
                lastRunAt: T0 + 5_000,
              },
            ],
            dailyTrend: [
              {
                date: "2026-12-18",
                runs: 5,
                tokens: 12_000,
                estimatedCostUsd: 0.62,
              },
              {
                date: "2026-12-19",
                runs: 7,
                tokens: 20_500,
                estimatedCostUsd: 0.805,
              },
            ],
          },
        });
        return;
      }

      await route.fulfill({ json: {} });
    }
  );
}

async function openAccountMenu(page: Page) {
  const trigger = page
    .getByTestId("primary-navigation-rail-account")
    .locator('button[aria-haspopup="menu"]');
  await trigger.click();
  const menu = page.getByRole("menu", { name: "Account menu" });
  await expect(menu).toBeVisible();
  return menu;
}

test("account menu order, customize tabs, Memory dropdowns, and Usage controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await mockApi(page);

  await page.goto("/chat", { waitUntil: "domcontentloaded" });

  // 1. Account menu renders items in exact order.
  const menu = await openAccountMenu(page);
  const items = menu.getByRole("menuitem");
  await expect(items).toHaveText(["Archive", "Feedback", "Memory", "Usage", "Themes", "Log out"]);

  // 2. Navigate to Memory via account menu and verify custom dropdown + collapsed preview.
  await menu.getByRole("menuitem", { name: "Memory" }).click();
  const sourceFilter = page.getByTestId("memory-filter-source");
  await expect(sourceFilter).toBeVisible();

  await sourceFilter.click();
  const listbox = page.getByRole("listbox", { name: "Filter memories by source" });
  await expect(listbox).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(listbox).toBeHidden();

  await sourceFilter.click();
  await expect(listbox).toBeVisible();
  await page.getByRole("heading", { name: "Persistent Memory" }).click();
  await expect(listbox).toBeHidden();

  const previewToggle = page
    .getByTestId("memory-injection-preview")
    .locator("button[aria-expanded]");
  await expect(previewToggle).toHaveAttribute("aria-expanded", "false");

  // 3. Navigate to Usage via account menu and verify custom dropdowns & switches.
  const menu2 = await openAccountMenu(page);
  await menu2.getByRole("menuitem", { name: "Usage" }).click();

  await expect(page.getByTestId("usage-source-filter")).toBeVisible();
  await expect(page.getByTestId("usage-provider-filter")).toBeVisible();
  await expect(page.getByTestId("usage-prune-window")).toBeVisible();
  await expect(page.getByTestId("usage-conv-sort")).toBeVisible();

  await expect(
    page.getByRole("switch", { name: "Stop paid models at 100% of the budget" })
  ).toBeVisible();
  await expect(
    page.getByRole("switch", { name: "Auto-downgrade paid calls at alert threshold" })
  ).toBeVisible();

  await expect(page.locator("select")).toHaveCount(0);
  await expect(page.locator('input[type="checkbox"]')).toHaveCount(0);

  // 4. Customize tab bar shows only Skills, Connectors, Plugins, Providers.
  await page.goto("/chat?view=customize", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Skills", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Connectors", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Plugins", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Providers/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Memory", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Usage", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Themes", exact: true })).toHaveCount(0);
});
