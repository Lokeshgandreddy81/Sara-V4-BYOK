import { expect, test, type Page } from "@playwright/test";

const UID = "e2e-sara-mobile-user";
const IN_SEASON = new Date("2026-12-24T10:00:00");
const OUT_OF_SEASON = new Date("2026-07-01T10:00:00");

/** Signed in, onboarded, with snow forced on (it is off under automation by default). */
async function openChatHome(
  page: Page,
  options: { now: Date; theme?: string; snow?: "on" | "off" | null }
) {
  await page.clock.setFixedTime(options.now);
  await page.addInitScript(
    ({ uid, theme, snow }) => {
      localStorage.setItem("sara-e2e-signed-out", "false");
      localStorage.setItem(`sara_welcome_screen_intro_v7_${uid}`, "true");
      if (theme) localStorage.setItem("sara_color_theme_v1", theme);
      if (!sessionStorage.getItem("snow-e2e-primed")) {
        sessionStorage.setItem("snow-e2e-primed", "1");
        if (snow) localStorage.setItem("sara_seasonal_effects_v1", snow);
      }
    },
    { uid: UID, theme: options.theme ?? null, snow: options.snow ?? "on" }
  );
  await page.route("**/api/profile", (route) =>
    route.fulfill({
      json: {
        displayName: "Alexandra",
        profession: "",
        answers: {},
        onboardingCompletedAt: 1,
        onboardingSkipped: false,
        needsOnboarding: false,
      },
    })
  );
  await page.goto("/chat");
}

/** Counts painted pixels so a theme whose flake colour resolves to nothing fails. */
async function paintedSnowPixels(page: Page): Promise<number> {
  return page.getByTestId("seasonal-snow").evaluate((node) => {
    const canvas = node as HTMLCanvasElement;
    const ctx = canvas.getContext("2d");
    if (!ctx || canvas.width === 0 || canvas.height === 0) return 0;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let painted = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) painted += 1;
    return painted;
  });
}

for (const theme of ["light-modern", "dark-modern", "light-high-contrast", "solarized-light"]) {
  test(`snow, drift and greeting render on the chat home in ${theme}`, async ({
    page,
  }, testInfo) => {
    await openChatHome(page, { now: IN_SEASON, theme });

    await expect(page.getByTestId("seasonal-greeting")).toHaveText("Season’s greetings, Alexandra");
    await expect(page.getByTestId("seasonal-snow")).toBeVisible();
    await expect(page.getByTestId("seasonal-snow-drift")).toBeVisible();
    await expect.poll(() => paintedSnowPixels(page)).toBeGreaterThan(50);

    // The drift sits on the composer's top edge and never blocks typing.
    const shell = await page.getByTestId("chat-composer-shell").boundingBox();
    const drift = await page.getByTestId("seasonal-snow-drift").boundingBox();
    expect(shell && drift).toBeTruthy();
    // Same centre line and a slight overhang; the bottom overlaps the top edge
    // by a few pixels (8 layout px, scaled by Sara's UI zoom).
    expect(Math.abs(drift!.x + drift!.width / 2 - (shell!.x + shell!.width / 2))).toBeLessThan(2);
    expect(drift!.width).toBeGreaterThan(shell!.width);
    const overlap = drift!.y + drift!.height - shell!.y;
    expect(overlap).toBeGreaterThan(3);
    expect(overlap).toBeLessThan(10);
    const composer = page.getByTestId("chat-composer-shell").getByRole("textbox").first();
    await composer.click();
    await expect(composer).toBeFocused();

    await page.screenshot({ path: testInfo.outputPath(`greeting-${theme}.png`) });

    // After five seconds the greeting gives way to the unchanged SARA wordmark.
    await expect(page.getByTestId("seasonal-greeting")).toHaveCount(0, { timeout: 8_000 });
    await expect(page.getByRole("heading", { name: "SARA", exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`wordmark-${theme}.png`) });
  });
}

test("the greeting shows once per tab session", async ({ page }) => {
  await openChatHome(page, { now: IN_SEASON });
  await expect(page.getByTestId("seasonal-greeting")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("seasonal-snow")).toBeVisible();
  await expect(page.getByTestId("seasonal-greeting")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "SARA", exact: true })).toBeVisible();
});

test("the snowflake button turns snow off and the choice survives a reload", async ({ page }) => {
  await openChatHome(page, { now: IN_SEASON });
  const toggle = page.getByTestId("seasonal-snow-toggle");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("seasonal-snow")).toHaveCount(0);
  await expect(page.getByTestId("seasonal-snow-drift")).toHaveCount(0);
  await expect(page.getByTestId("seasonal-greeting")).toHaveCount(0);

  await page.reload();
  await expect(page.getByTestId("seasonal-snow-toggle")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("seasonal-snow")).toHaveCount(0);
});

test("outside Dec 1 – Jan 6 there is no snow, greeting or toggle", async ({ page }) => {
  await openChatHome(page, { now: OUT_OF_SEASON });
  await expect(page.getByRole("heading", { name: "SARA", exact: true })).toBeVisible();
  await expect(page.getByTestId("seasonal-snow")).toHaveCount(0);
  await expect(page.getByTestId("seasonal-greeting")).toHaveCount(0);
  await expect(page.getByTestId("seasonal-snow-toggle")).toHaveCount(0);
});

test("reduced motion keeps the snow as a still frame", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openChatHome(page, { now: IN_SEASON });
  await expect.poll(() => paintedSnowPixels(page)).toBeGreaterThan(50);
  const frame = () =>
    page
      .getByTestId("seasonal-snow")
      .evaluate((node) => (node as HTMLCanvasElement).toDataURL().slice(-200));
  const first = await frame();
  await page.waitForTimeout(400);
  expect(await frame()).toBe(first);
});

test("the drift steps aside when something is stacked above the composer", async ({ page }) => {
  await openChatHome(page, { now: IN_SEASON });
  const drift = page.getByTestId("seasonal-snow-drift");
  await expect(drift).toHaveCSS("visibility", "visible");
  // Stand-in for the team-preset pill or queued rows that render above the shell.
  await drift.evaluate((node) => {
    const stacked = document.createElement("div");
    stacked.id = "stacked-above-composer";
    stacked.style.height = "30px";
    node.parentElement!.insertBefore(stacked, node.nextSibling);
  });
  await expect(drift).toHaveCSS("visibility", "hidden");
  await page.evaluate(() => document.getElementById("stacked-above-composer")!.remove());
  await expect(drift).toHaveCSS("visibility", "visible");
});
