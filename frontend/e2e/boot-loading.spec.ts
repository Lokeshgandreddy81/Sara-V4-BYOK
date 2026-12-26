import { expect, test, type Page } from "@playwright/test";

const UID = "e2e-sara-mobile-user";
const DONE_PROFILE = {
  displayName: "Asha",
  profession: "",
  answers: {},
  onboardingCompletedAt: 1,
  onboardingSkipped: false,
  needsOnboarding: false,
};

async function signedIn(page: Page, options: { cachedDone: boolean }) {
  await page.addInitScript(
    ({ uid, cachedDone }) => {
      localStorage.setItem("sara-e2e-signed-out", "false");
      localStorage.setItem(`sara_welcome_screen_intro_v7_${uid}`, "true");
      if (cachedDone && !sessionStorage.getItem("boot-e2e-primed")) {
        sessionStorage.setItem("boot-e2e-primed", "1");
        localStorage.setItem(`sara_onboarding_done_v1_${uid}`, "1");
      }
    },
    { uid: UID, cachedDone: options.cachedDone }
  );
}

/** Holds /api/profile until `release` is called, then answers with `profile`. */
async function slowProfile(page: Page, profile: Record<string, unknown>) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/profile", async (route) => {
    await gate;
    await route.fulfill({ json: profile });
  });
  return () => release();
}

test("a returning user opens chat without waiting on the profile request", async ({ page }) => {
  await signedIn(page, { cachedDone: true });
  const release = await slowProfile(page, DONE_PROFILE);
  await page.goto("/chat");
  // The profile request is still held, yet the chat is already usable.
  await expect(page.getByTestId("chat-composer-shell")).toBeVisible();
  await expect(page.getByTestId("boot-loader")).toHaveCount(0);
  release();
  await expect(page.getByTestId("chat-composer-shell")).toBeVisible();
});

test("a first visit shows one quiet loader that only appears when loading is slow", async ({
  page,
}) => {
  await signedIn(page, { cachedDone: false });
  const release = await slowProfile(page, DONE_PROFILE);
  await page.goto("/chat");
  const loader = page.getByTestId("boot-loader");
  await expect(loader).toBeAttached();
  await expect(page.getByText("Checking your session")).toHaveCount(0);
  await expect(page.getByText("Loading your profile")).toHaveCount(0);
  // Fades in after the delay rather than flashing.
  await expect(loader.getByText("Loading your workspace")).toHaveCSS("opacity", "1", {
    timeout: 3_000,
  });
  release();
  await expect(page.getByTestId("chat-composer-shell")).toBeVisible();
  await expect(loader).toHaveCount(0);
  // The server's answer is remembered for the next load.
  expect(
    await page.evaluate((uid) => localStorage.getItem(`sara_onboarding_done_v1_${uid}`), UID)
  ).toBe("1");
});

test("the server still wins when the cached state is stale", async ({ page }) => {
  await signedIn(page, { cachedDone: true });
  await page.route("**/api/profile", (route) =>
    route.fulfill({
      json: { ...DONE_PROFILE, onboardingCompletedAt: null, needsOnboarding: true },
    })
  );
  await page.goto("/chat");
  await expect(page).toHaveURL(/\/onboarding$/);
  expect(
    await page.evaluate((uid) => localStorage.getItem(`sara_onboarding_done_v1_${uid}`), UID)
  ).toBeNull();
});

/** Records every loading screen that mounts while the page opens. */
async function recordLoadingScreens(page: Page) {
  await page.addInitScript(() => {
    const seen = new Set<string>();
    (window as unknown as { __loadingScreens: Set<string> }).__loadingScreens = seen;
    new MutationObserver(() => {
      for (const node of document.querySelectorAll('[role="status"]')) {
        const label = node.getAttribute("aria-label") ?? node.getAttribute("data-testid") ?? "";
        if (!label) continue;
        const background = getComputedStyle(node).backgroundColor;
        seen.add(`${label} bg=${background}`);
      }
    }).observe(document, { childList: true, subtree: true });
  });
  return () =>
    page.evaluate(() => [
      ...(window as unknown as { __loadingScreens: Set<string> }).__loadingScreens,
    ]);
}

for (const path of ["/", "/chat"]) {
  test(`opening ${path} as a returning user goes from the page background straight to chat`, async ({
    page,
  }) => {
    await signedIn(page, { cachedDone: false });
    await page.route("**/api/profile", (route) => route.fulfill({ json: DONE_PROFILE }));
    const screens = await recordLoadingScreens(page);
    await page.goto(path);
    await expect(page.getByTestId("chat-composer-shell")).toBeVisible();
    const seen = await screens();
    // Only the boot screen may appear, and it has no fill of its own: no dark landing skeleton,
    // no pulsing chat skeleton, no white panel over the page background.
    for (const entry of seen) {
      expect(entry).toMatch(/^Loading your workspace bg=rgba\(0, 0, 0, 0\)$/);
    }
  });
}

test("Recents stays empty while the chat list loads, instead of saying there are none", async ({
  page,
}) => {
  await signedIn(page, { cachedDone: true });
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/conversations", async (route) => {
    await gate;
    await route.fulfill({ json: { conversations: [] } });
  });
  await page.goto("/chat");
  await expect(page.getByTestId("chat-composer-shell")).toBeVisible();
  await expect(page.getByTestId("chat-sidebar-recents-loading")).toBeAttached();
  await expect(page.getByText("No recent chats")).toHaveCount(0);
  release();
  await expect(page.getByText("No recent chats")).toBeVisible();
  await expect(page.getByTestId("chat-sidebar-recents-loading")).toHaveCount(0);
});

test("chats that cannot be loaded are not called missing, and can be loaded again", async ({
  page,
}) => {
  await signedIn(page, { cachedDone: true });
  let isBroken = true;
  await page.route("**/api/conversations", (route) =>
    isBroken ? route.abort() : route.fulfill({ json: { conversations: [] } })
  );
  await page.goto("/chat");
  await expect(page.getByText("Your chats couldn't be loaded.")).toBeVisible();
  await expect(page.getByText("No recent chats")).toHaveCount(0);
  isBroken = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("No recent chats")).toBeVisible();
});
