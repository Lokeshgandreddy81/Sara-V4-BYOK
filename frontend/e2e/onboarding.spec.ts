import { expect, test, type Page } from "@playwright/test";

const UID = "e2e-sara-mobile-user";
const baseProfile = {
  displayName: "",
  profession: "",
  answers: {},
  onboardingCompletedAt: null,
  onboardingSkipped: false,
  needsOnboarding: true,
};

async function signedIn(page: Page, profile: Record<string, unknown>) {
  await page.addInitScript((uid) => {
    localStorage.setItem("sara-e2e-signed-out", "false");
    localStorage.setItem(`sara_welcome_screen_intro_v7_${uid}`, "true");
  }, UID);
  const saves: Array<Record<string, unknown>> = [];
  await page.route("**/api/profile", async (route) => {
    if (route.request().method() === "PUT") {
      saves.push(route.request().postDataJSON() as Record<string, unknown>);
      await route.fulfill({
        json: { ...baseProfile, onboardingCompletedAt: 1, needsOnboarding: false },
      });
      return;
    }
    await route.fulfill({ json: profile });
  });
  return saves;
}

async function completeRequiredSteps(page: Page) {
  await expect(page.getByRole("heading", { name: "Let’s set up your account" })).toBeVisible();
  // Full name is prefilled from the account and the first name is suggested.
  await expect(page.getByLabel("Full name")).toHaveValue("Alexandra Mobile Audit");
  await expect(page.getByLabel("What should Sara call you?")).toHaveValue("Alexandra");
  await expect(page.getByRole("button", { name: "Skip for now" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
  await page.getByLabel("What should Sara call you?").fill("Asha");
  await page.getByLabel("I confirm that I am at least 18 years old.").check();
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
  await page.getByRole("checkbox", { name: /I agree to Sara’s/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(
    page.getByRole("heading", { name: "A few things to know before you start" })
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Skip for now" })).toHaveCount(0);
  await page.getByRole("button", { name: "Acknowledge & continue" }).click();
}

test("a new account goes through Claude-style onboarding, then sees a one-time greeting", async ({
  page,
}) => {
  const saves = await signedIn(page, baseProfile);
  await page.goto("/chat");
  await expect(page).toHaveURL(/\/onboarding$/);
  await completeRequiredSteps(page);

  await expect(page.getByRole("heading", { name: "How do you plan to use Sara?" })).toBeVisible();
  await page.getByRole("button", { name: "Work", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByRole("button", { name: "Software engineering" }).click();
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByRole("button", { name: "Write code" }).click();
  await page.getByRole("button", { name: "Get started" }).click();

  await expect(page).toHaveURL(/\/chat$/);
  expect(saves).toHaveLength(1);
  const [save] = saves;
  expect(save).toMatchObject({
    complete: true,
    displayName: "Asha",
    profession: "Software engineering",
    answers: { fullName: "Alexandra Mobile Audit", usage: "Work", goals: ["Write code"] },
  });
  expect(save?.["skipped"]).toBeUndefined();
  const answers = save?.["answers"] as Record<string, string>;
  for (const key of ["ageConfirmedAt", "termsAcceptedAt", "noticeAcknowledgedAt"]) {
    expect(Number.isNaN(Date.parse(answers[key] ?? ""))).toBe(false);
  }

  // First visit: personalized greeting instead of the wordmark, no extra chips or hint rows.
  await expect(page.getByTestId("first-chat-greeting")).toHaveText(
    /^Good (morning|afternoon|evening), Asha$/
  );
  await expect(page.getByTestId("chat-home-wordmark")).toHaveCount(0);
  await expect(page.getByText("Switch session")).toHaveCount(0);
});

test("the greeting is one-time: once cleared, the standard Sara home returns", async ({ page }) => {
  await signedIn(page, { ...baseProfile, onboardingCompletedAt: 1, needsOnboarding: false });
  await page.addInitScript((uid) => {
    if (!sessionStorage.getItem("seeded")) {
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem(`sara_first_chat_greeting_v1_${uid}`, JSON.stringify({ name: "Asha" }));
    }
  }, UID);
  await page.goto("/chat");
  await expect(page.getByTestId("first-chat-greeting")).toBeVisible();
  // Simulate the first message having cleared it, then return to chat.
  await page.evaluate((uid) => localStorage.removeItem(`sara_first_chat_greeting_v1_${uid}`), UID);
  await page.reload();
  await expect(page.getByTestId("chat-home-wordmark")).toBeVisible();
  await expect(page.getByTestId("first-chat-greeting")).toHaveCount(0);
});

test("skip is only offered after the required steps and still completes onboarding", async ({
  page,
}) => {
  const saves = await signedIn(page, baseProfile);
  await page.goto("/chat");
  await completeRequiredSteps(page);
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page).toHaveURL(/\/chat$/);
  expect(saves).toHaveLength(1);
  expect(saves[0]).toMatchObject({ complete: true, skipped: true, displayName: "Asha" });
  await expect(page.getByTestId("first-chat-greeting")).toHaveText(/, Asha$/);
});

test("an existing account never sees onboarding or the greeting", async ({ page }) => {
  await signedIn(page, { ...baseProfile, onboardingCompletedAt: 1, needsOnboarding: false });
  await page.goto("/chat");
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByTestId("chat-home-wordmark")).toBeVisible();
  await expect(page.getByTestId("first-chat-greeting")).toHaveCount(0);
  await page.goto("/onboarding");
  await expect(page).toHaveURL(/\/chat$/);
});

test("if the profile cannot be loaded, the user is not locked out", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("sara-e2e-signed-out", "false"));
  await page.route("**/api/profile", (route) => route.fulfill({ status: 500, body: "boom" }));
  await page.goto("/chat");
  await expect(page).toHaveURL(/\/chat$/);
});
