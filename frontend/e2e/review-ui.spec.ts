import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { openSara } from "./fakeSara";

const SHOTS_DIR =
  "/Users/lokeshgandreddy/.gemini/antigravity/brain/410b0574-3dfe-4195-98ce-fd45ad9991c9/verify-review";
mkdirSync(SHOTS_DIR, { recursive: true });

const REPORT = {
  title: "Auth middleware session review",
  verdict: "changes_requested",
  scope: "src/auth/*",
  summary:
    "Two issues warrant attention before merging: one missing Origin/CSRF guard on logout and an unbounded retry loop.",
  findings: [
    {
      id: "R1",
      severity: "blocking",
      title: "Missing CSRF validation on POST /logout",
      location: "src/auth/routes.ts:44",
      detail:
        "Logout accepts cross-origin form POST requests without checking the Origin header or CSRF token.",
      suggestion: "Reject requests where Origin does not match the allowed host.",
    },
    {
      id: "R2",
      severity: "warning",
      title: "Token refresh retry lacks upper bound",
      location: "src/auth/refresh.ts:19",
      detail: "Transient 5xx responses retry indefinitely and exhaust worker sockets.",
      suggestion: "Cap retries at 3 attempts with exponential backoff and jitter.",
    },
    {
      id: "R3",
      severity: "nit",
      title: "Rename helper `tmp` to `parsedCookie`",
      location: "src/auth/cookies.ts:12",
      detail: "Improves readability when scanning header parsing logic.",
    },
  ],
};

for (const theme of ["dark-modern", "total-default"] as const) {
  test(`review full UI flow: inline prefix, verdict card, filter & triage (${theme})`, async ({
    page,
  }) => {
    await page.addInitScript((id) => {
      localStorage.setItem("sara_color_theme_v1", id);
    }, theme);
    await page.setViewportSize({ width: 1440, height: 920 });

    const sara = await openSara(page, {
      providers: ["anthropic"],
      done: () => ({
        content: `Reviewed the recent authentication changes.\n\`\`\`sara-review-report\n${JSON.stringify(REPORT)}\n\`\`\``,
      }),
    });

    await sara.composer.click();
    await sara.composer.fill("/review ");
    const pill = page.getByTestId("review-drafting-pill");
    await expect(pill).toBeVisible();
    await expect(sara.composer).toHaveValue("");

    await sara.composer.fill("Auth middleware diff");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(pill).toBeHidden();

    await expect(sara.log.getByTestId("review-user-badge")).toBeVisible();
    const card = sara.log.getByTestId("review-report-card");
    await expect(card).toBeVisible();
    await expect(card.getByTestId("review-verdict-badge")).toHaveText("Changes requested");
    await expect(card.getByTestId("review-finding-R1")).toBeVisible();
    await expect(card.getByTestId("review-fix-R1")).toBeVisible();
    await expect(card.getByTestId("review-fix-blocking-button")).toBeVisible();

    await card.screenshot({
      path: path.join(SHOTS_DIR, `review-card-${theme}.png`),
      animations: "disabled",
    });

    // Test severity filtering & triage checkbox
    await card.getByTestId("review-filter-warning").click();
    await expect(card.getByTestId("review-finding-R1")).toBeHidden();
    await expect(card.getByTestId("review-finding-R2")).toBeVisible();

    await card.getByTestId("review-filter-all").click();
    await card.getByTestId("review-toggle-resolved-R1").click();
    await expect(card.getByTestId("review-progress-text")).toHaveText("1/3 addressed");
    await expect(card.getByTestId("review-fix-blocking-button")).toBeHidden();

    await card.screenshot({
      path: path.join(SHOTS_DIR, `review-triaged-${theme}.png`),
      animations: "disabled",
    });
    await page.screenshot({
      path: path.join(SHOTS_DIR, `review-screen-${theme}.png`),
      animations: "disabled",
    });
  });
}
