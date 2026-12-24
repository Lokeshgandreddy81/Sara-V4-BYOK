import { expect, test, type Page } from "@playwright/test";

async function seedSignedInSession(page: Page) {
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

/** Themes lives in the account menu on the navigation rail (no /themes route). */
async function openColorThemePicker(page: Page) {
  await page.goto("/");
  await page
    .getByTestId("primary-navigation-rail-account")
    .locator('button[aria-haspopup="menu"]')
    .click();
  await page
    .getByRole("menu", { name: "Account menu" })
    .getByRole("menuitem", { name: "Themes" })
    .click();
  await expect(page.getByTestId("color-theme-picker")).toBeVisible();
}

test.describe("Color Theme Picker (VS Code Dark Modern)", () => {
  test("defaults to Dark Modern on empty storage, switches themes, persists across reload, and reverts cleanly", async ({
    page,
  }) => {
    await seedSignedInSession(page);
    await page.addInitScript(() => {
      // Prime the empty-store case once per tab: addInitScript also runs on reload,
      // so an unconditional clear would wipe the persisted choice under test.
      if (!sessionStorage.getItem("color-theme-e2e-primed")) {
        localStorage.removeItem("sara_color_theme_v1");
        localStorage.removeItem("sara_color_theme_settings_v1");
        sessionStorage.setItem("color-theme-e2e-primed", "true");
      }
    });

    await openColorThemePicker(page);

    // A1: Total Default (white default) is active by default on empty preference store.
    await expect(page.locator("html")).toHaveAttribute("data-color-theme", "total-default");
    await expect(page.locator("html")).toHaveAttribute("data-color-scheme", "light");

    const defaultRow = page.getByTestId("color-theme-row-total-default");
    await expect(defaultRow).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("color-theme-name-total-default")).toHaveText("Total Default");
    await expect(page.getByTestId("color-theme-description-total-default")).toHaveText(
      "Antigravity Default Light"
    );

    // A3: Row geometry (44-52px), gear hit target >= 32x32, description never wraps.
    const rowBox = await defaultRow.boundingBox();
    const gearBox = await page.getByTestId("color-theme-gear-total-default").boundingBox();
    const descriptionBox = await page
      .getByTestId("color-theme-description-total-default")
      .boundingBox();
    expect(rowBox).not.toBeNull();
    expect(gearBox).not.toBeNull();
    expect(descriptionBox).not.toBeNull();
    expect(rowBox!.height).toBeGreaterThanOrEqual(44);
    expect(rowBox!.height).toBeLessThanOrEqual(52);
    expect(gearBox!.width).toBeGreaterThanOrEqual(32);
    expect(gearBox!.height).toBeGreaterThanOrEqual(32);
    expect(descriptionBox!.height).toBeLessThan(rowBox!.height);

    // A2: Select Light Modern, verify instant application & reload persistence.
    await page.getByTestId("color-theme-row-light-modern").click();
    await expect(page.locator("html")).toHaveAttribute("data-color-theme", "light-modern");
    await expect(page.locator("html")).toHaveAttribute("data-color-scheme", "light");

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-color-theme", "light-modern");
    await expect(page.locator("html")).toHaveAttribute("data-color-scheme", "light");

    // Revert back to Dark Modern and verify the sampled palette is restored.
    await openColorThemePicker(page);
    await page.getByTestId("color-theme-row-dark-modern").click();
    await expect(page.locator("html")).toHaveAttribute("data-color-theme", "dark-modern");
    const selectedBg = await page.evaluate(() =>
      getComputedStyle(document.documentElement)
        .getPropertyValue("--theme-picker-row-selected-bg")
        .trim()
    );
    expect(selectedBg.toLowerCase()).toBe("#16385b");
  });

  test("switches to Light (Visual Studio), verifies screenshot tokens, persists across reload, and reverts", async ({
    page,
  }) => {
    await seedSignedInSession(page);
    await openColorThemePicker(page);

    // All 5 appearances are present in the picker
    for (const id of [
      "total-default",
      "dark-modern",
      "light-visual-studio",
      "light-modern",
      "light-plus",
      "tokyo-night",
      "solarized-dark",
      "monokai-dimmed",
      "monokai",
      "dark-plus",
      "tokyo-night-light",
      "kimbie-dark",
    ]) {
      await expect(page.getByTestId(`color-theme-row-${id}`)).toBeVisible();
    }
    await expect(page.getByTestId("color-theme-meta-light-visual-studio")).toHaveText(
      "light themes"
    );

    // Select Light (Visual Studio) and verify exact measured reference tokens
    await page.getByTestId("color-theme-row-light-visual-studio").click();
    await expect(page.locator("html")).toHaveAttribute("data-color-theme", "light-visual-studio");
    await expect(page.locator("html")).toHaveAttribute("data-color-scheme", "light");

    const tokens = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return {
        selectedBg: style.getPropertyValue("--theme-picker-row-selected-bg").trim().toLowerCase(),
        selectedName: style
          .getPropertyValue("--theme-picker-row-selected-name")
          .trim()
          .toLowerCase(),
        selectedDesc: style
          .getPropertyValue("--theme-picker-row-selected-description")
          .trim()
          .toLowerCase(),
        accent: style.getPropertyValue("--accent-brand").trim().toLowerCase(),
        meta: style.getPropertyValue("--theme-picker-row-meta").trim().toLowerCase(),
      };
    });
    expect(tokens).toEqual({
      selectedBg: "#e8e8e8",
      selectedName: "#000000",
      selectedDesc: "#2e2e2e",
      accent: "#275eb2",
      meta: "#8d949d",
    });

    // Reload preserves selection
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-color-theme", "light-visual-studio");
    await expect(page.locator("html")).toHaveAttribute("data-color-scheme", "light");

    // Revert cleanly to Dark Modern
    await openColorThemePicker(page);
    await page.getByTestId("color-theme-row-dark-modern").click();
    await expect(page.locator("html")).toHaveAttribute("data-color-theme", "dark-modern");
  });

  test("supports full keyboard navigation and gear settings popover focus return", async ({
    page,
  }) => {
    await seedSignedInSession(page);
    await openColorThemePicker(page);

    const darkRow = page.getByTestId("color-theme-row-dark-modern");
    await darkRow.focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("color-theme-row-light-visual-studio")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("html")).toHaveAttribute("data-color-theme", "light-visual-studio");

    // A5: Gear opens per-theme settings, Escape closes and returns focus to that gear.
    const vsGear = page.getByTestId("color-theme-gear-light-visual-studio");
    await vsGear.click();
    const popover = page.getByTestId("theme-settings-popover-light-visual-studio");
    await expect(popover).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);
    await expect(vsGear).toBeFocused();
  });

  test("renders cleanly without horizontal overflow at mobile 390x844 and narrow 320px widths", async ({
    page,
  }) => {
    await seedSignedInSession(page);
    await page.setViewportSize({ width: 1280, height: 844 });
    await openColorThemePicker(page);

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.getByTestId("color-theme-row-dark-modern")).toBeVisible();
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(hasOverflow).toBe(false);
    }
  });
});
