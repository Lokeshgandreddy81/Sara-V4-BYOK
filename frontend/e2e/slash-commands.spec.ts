import { expect, test, type Page } from "@playwright/test";

const SLASH_COMMANDS_TO_VERIFY = [
  "/btw",
  "/goal",
  "/compact",
  "/schedule",
  "/browser",
  "/plan",
  "/grill-me",
  "/teamwork",
  "/learn",
  "/boost",
  "/model",
  "/review",
  "/diff",
] as const;

async function seedSignedInSession(page: Page, themeId: "total-default" | "dark-modern") {
  await page.addInitScript((selectedTheme) => {
    localStorage.setItem("sara-e2e-signed-out", "false");
    localStorage.setItem("sara_color_theme_v1", selectedTheme);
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
  }, themeId);
}

async function mockWorkspaceApis(page: Page) {
  await page.route(
    (url) => new URL(url).pathname.startsWith("/api/"),
    async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === "/api/conversations") {
        await route.fulfill({ json: { conversations: [] } });
        return;
      }
      if (pathname === "/api/projects") {
        await route.fulfill({ json: { projects: [] } });
        return;
      }
      if (pathname === "/api/artifacts") {
        await route.fulfill({ json: { artifacts: [] } });
        return;
      }
      if (pathname === "/api/chat/workspace/teams") {
        await route.fulfill({ json: { teams: [] } });
        return;
      }
      if (pathname === "/api/chat/workspace/sessions") {
        await route.fulfill({ json: { sessions: [] } });
        return;
      }
      if (pathname === "/api/chat/workspace/approvals") {
        await route.fulfill({
          json: { approvals: [], counts: { total: 0, permission: 0, patchReview: 0 } },
        });
        return;
      }
      if (pathname === "/api/chat/preferences") {
        await route.fulfill({ status: 200, json: { customInstructions: "" } });
        return;
      }
      await route.fulfill({ json: {} });
    }
  );
}

async function measureMenuContrast(page: Page) {
  return page.evaluate(() => {
    function parseRgb(color: string): [number, number, number, number] {
      const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/i);
      if (!match) {
        return [0, 0, 0, 0];
      }
      return [
        Number(match[1]),
        Number(match[2]),
        Number(match[3]),
        match[4] !== undefined ? Number(match[4]) : 1,
      ];
    }

    function linearize(channel: number): number {
      const s = channel / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    }

    function luminance([r, g, b]: [number, number, number, number]): number {
      return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
    }

    const menu = document.querySelector<HTMLElement>('[data-testid="composer-autocomplete-menu"]');
    if (!menu) {
      throw new Error("composer-autocomplete-menu not found");
    }

    const menuBg = parseRgb(getComputedStyle(menu).backgroundColor);
    const firstOption = menu.querySelector<HTMLElement>('[role="option"]');
    if (!firstOption) {
      throw new Error("No option rendered inside composer-autocomplete-menu");
    }

    const labelEl = firstOption.querySelector<HTMLElement>("div.truncate") ?? firstOption;
    const optionBg = parseRgb(getComputedStyle(firstOption).backgroundColor);
    const effectiveBg: [number, number, number, number] = optionBg[3] > 0.5 ? optionBg : menuBg;
    const textColor = parseRgb(getComputedStyle(labelEl).color);

    const l1 = luminance(effectiveBg);
    const l2 = luminance(textColor);
    const contrastRatio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);

    return {
      menuBackground: getComputedStyle(menu).backgroundColor,
      menuBgAlpha: menuBg[3],
      textColor: getComputedStyle(labelEl).color,
      contrastRatio,
    };
  });
}

test.describe("Slash Commands Popover & Execution", () => {
  test("shows /grill-me with its human-facing label and question-by-question description", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedSignedInSession(page, "total-default");
    await mockWorkspaceApis(page);
    await page.goto("/chat");
    const composer = page.getByTestId("chat-composer");
    await composer.fill("/grill-me");
    const menu = page.getByTestId("composer-autocomplete-menu");
    await expect(menu).toBeVisible();
    const option = menu.getByRole("option");
    await expect(option).toHaveCount(1);
    await expect(option).toContainText("Grill me");
    await expect(option).toContainText("Align one question at a time before planning");
  });

  test("selecting /grill-me or typing '/grill-me ' activates the inline prefix without boilerplate", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedSignedInSession(page, "total-default");
    await mockWorkspaceApis(page);
    await page.goto("/chat");
    const composer = page.getByTestId("chat-composer");
    await composer.click();
    await composer.fill("design auth flow /grill-me");
    const menu = page.getByTestId("composer-autocomplete-menu");
    await expect(menu).toBeVisible();
    await menu.getByRole("option").first().click();

    await expect(page.getByTestId("grill-me-drafting-pill")).toBeVisible();
    await expect(composer).toHaveValue("design auth flow");

    // Clearing and pressing Backspace exits inline grill-me mode cleanly
    await composer.click();
    await composer.fill("");
    await expect(composer).toHaveValue("");
    await page.keyboard.press("Backspace");
    await expect(page.getByTestId("grill-me-drafting-pill")).toHaveCount(0);

    // Typing "/grill-me " manually lifts directly into the inline prefix
    await composer.fill("/grill-me ");
    await expect(page.getByTestId("grill-me-drafting-pill")).toBeVisible();
    await expect(composer).toHaveValue("");
  });

  test("selecting /learn or typing '/learn ' activates the inline prefix without boilerplate", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedSignedInSession(page, "total-default");
    await mockWorkspaceApis(page);
    await page.goto("/chat");
    const composer = page.getByTestId("chat-composer");
    await composer.click();
    await composer.fill("always run typecheck /learn");
    const menu = page.getByTestId("composer-autocomplete-menu");
    await expect(menu).toBeVisible();
    await menu.getByRole("option").first().click();

    await expect(page.getByTestId("learn-drafting-pill")).toBeVisible();
    await expect(composer).toHaveValue("always run typecheck");

    await composer.click();
    await composer.fill("");
    await expect(composer).toHaveValue("");
    await page.keyboard.press("Backspace");
    await expect(page.getByTestId("learn-drafting-pill")).toHaveCount(0);

    await composer.fill("/learn ");
    await expect(page.getByTestId("learn-drafting-pill")).toBeVisible();
    await expect(composer).toHaveValue("");
  });

  test("opens on '/', filters all expected commands, and supports ArrowDown + Escape keyboard navigation", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedSignedInSession(page, "total-default");
    await mockWorkspaceApis(page);

    await page.goto("/chat");
    const composer = page.getByTestId("chat-composer");
    await expect(composer).toBeVisible();

    // Typing "/" opens the autocomplete popover
    await composer.click();
    await composer.fill("/");

    const menu = page.getByTestId("composer-autocomplete-menu");
    await expect(menu).toBeVisible();

    const options = menu.getByRole("option");
    expect(await options.count()).toBeGreaterThan(1);
    await expect(options.nth(0)).toHaveAttribute("aria-selected", "true");

    // Keyboard navigation: ArrowDown moves selection, Escape closes popover
    await page.keyboard.press("ArrowDown");
    await expect(options.nth(0)).toHaveAttribute("aria-selected", "false");
    await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");

    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await composer.fill("");

    // Filtering works for every expected slash command
    for (const command of SLASH_COMMANDS_TO_VERIFY) {
      await composer.fill(command);
      await expect(menu).toBeVisible();
      await expect(menu.getByRole("option").filter({ hasText: command }).first()).toBeVisible();
    }
  });

  test("selecting prompt-priming directives inserts prefixes while preserving surrounding draft text", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedSignedInSession(page, "total-default");
    await mockWorkspaceApis(page);

    await page.goto("/chat");
    const composer = page.getByTestId("chat-composer");
    const menu = page.getByTestId("composer-autocomplete-menu");
    await expect(composer).toBeVisible();
    await composer.click();

    // /browser shows an inline prefix while preserving surrounding draft text.
    const browserPrefix = page.getByTestId("browser-drafting-pill");
    await composer.fill("/browser verify staging login");
    await composer.evaluate((el: HTMLTextAreaElement, pos: number) => {
      el.setSelectionRange(pos, pos);
    }, "/browser".length);
    await composer.dispatchEvent("keyup");
    await expect(menu).toBeVisible();
    await menu.getByRole("option").filter({ hasText: "/browser" }).first().click();
    await expect(menu).toHaveCount(0);
    await expect(browserPrefix).toBeVisible();
    await expect(composer).toHaveValue("verify staging login");
    await browserPrefix.click();
    await expect(browserPrefix).toHaveCount(0);

    // /boost shows an inline prefix and never writes instructions into the draft.
    const boostPrefix = page.getByTestId("boost-drafting-pill");
    await composer.fill("/boost");
    await expect(menu).toBeVisible();
    await menu.getByRole("option").filter({ hasText: "/boost" }).first().click();
    await expect(menu).toHaveCount(0);
    await expect(boostPrefix).toBeVisible();
    await expect(composer).toHaveValue("");
    await boostPrefix.click();
    await expect(boostPrefix).toHaveCount(0);

    // /goal shows an inline prefix and never writes instructions into the draft.
    const goalPrefix = page.getByTestId("goal-drafting-pill");
    await composer.fill("ship release /goal");
    await expect(menu).toBeVisible();
    await menu.getByRole("option").filter({ hasText: "/goal" }).first().click();
    await expect(menu).toHaveCount(0);
    await expect(goalPrefix).toBeVisible();
    await expect(composer).toHaveValue("ship release");
    await goalPrefix.click();
    await expect(goalPrefix).toHaveCount(0);

    await composer.fill("/btw");
    await expect(menu).toBeVisible();
    await menu.getByRole("option").filter({ hasText: "/btw" }).first().click();
    await expect(menu).toHaveCount(0);
    // The side question brings a composer of its own.
    await expect(page.getByTestId("branched-chat-side-pane")).toBeVisible();
    await expect(composer.first()).toHaveValue("");
  });

  test("selecting /plan switches to Plan mode, /teamwork switches to Swarm mode, and /clear clears draft", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedSignedInSession(page, "total-default");
    await mockWorkspaceApis(page);

    await page.goto("/chat");
    const composer = page.getByTestId("chat-composer");
    const menu = page.getByTestId("composer-autocomplete-menu");
    const swarmTrigger = page.getByTestId("chat-swarm-mode-trigger");
    const planPrefix = page.getByTestId("plan-drafting-pill");

    await composer.click();
    await composer.fill("/plan");
    await expect(menu).toBeVisible();
    await menu.getByRole("option").filter({ hasText: "/plan" }).first().click();
    // While a plan is being drafted, the inline prefix stands in for the mode pill.
    await expect(planPrefix).toBeVisible();
    await expect(composer).toHaveValue("");
    await expect(swarmTrigger).toHaveCount(0);

    await composer.fill("/teamwork");
    await expect(menu).toBeVisible();
    await menu.getByRole("option").filter({ hasText: "/teamwork" }).first().click();
    await expect(swarmTrigger).toContainText("Swarm");
    await expect(planPrefix).toHaveCount(0);

    await composer.fill("draft to discard /clear");
    await expect(menu).toBeVisible();
    await menu.getByRole("option").filter({ hasText: "/clear" }).first().click();
    await expect(composer).toHaveValue("");
  });

  for (const themeId of ["total-default", "dark-modern"] as const) {
    test(`maintains readable background/text contrast for '/' and '@' menus in ${themeId} theme`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await seedSignedInSession(page, themeId);
      await mockWorkspaceApis(page);

      await page.goto("/chat");
      await expect(page.locator("html")).toHaveAttribute("data-color-theme", themeId);

      const composer = page.getByTestId("chat-composer");
      const menu = page.getByTestId("composer-autocomplete-menu");

      for (const trigger of ["/", "@"] as const) {
        await composer.click();
        await composer.fill(trigger);
        await expect(menu).toBeVisible();

        const contrast = await measureMenuContrast(page);
        expect(contrast.menuBgAlpha).toBeGreaterThan(0);
        expect(contrast.menuBackground).not.toBe(contrast.textColor);
        expect(contrast.contrastRatio).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});
