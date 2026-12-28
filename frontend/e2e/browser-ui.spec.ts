import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { openSara } from "./fakeSara";

const SHOTS_DIR =
  "/Users/lokeshgandreddy/.gemini/antigravity/brain/410b0574-3dfe-4195-98ce-fd45ad9991c9/verify-browser";
mkdirSync(SHOTS_DIR, { recursive: true });

const BRIEF = {
  title: "Staging login & billing flow check",
  status: "completed",
  summary:
    "Sign-in redirects cleanly to `/dashboard` and the Billing tab renders invoice history with zero console errors.",
  actions: [
    "Opened `https://staging.example.com/login` and submitted test session",
    "Verified dashboard redirect and active workspace switcher",
    "Navigated to Settings → Billing and inspected latest invoice row",
  ],
  sources: [
    {
      title: "Staging Dashboard",
      url: "https://staging.example.com/dashboard",
      note: "TTFB 180ms · zero console errors",
    },
    {
      title: "Billing & Invoices",
      url: "https://staging.example.com/settings/billing",
      note: "PDF download link responds 200 OK",
    },
  ],
  note: "Test session expires automatically after 24 hours.",
};

for (const theme of ["dark-modern", "total-default"] as const) {
  test(`browser full UI flow: /browse alias, badge & run summary (${theme})`, async ({
    page,
  }) => {
    await page.addInitScript((id) => {
      localStorage.setItem("sara_color_theme_v1", id);
    }, theme);
    await page.setViewportSize({ width: 1440, height: 920 });

    const sara = await openSara(page, {
      providers: ["anthropic"],
      done: () => ({
        content: `Verified the staging login and billing views.\n\`\`\`sara-browser-brief\n${JSON.stringify(BRIEF)}\n\`\`\``,
      }),
    });

    await sara.composer.click();
    await sara.composer.fill("/browse ");
    const pill = page.getByTestId("browser-drafting-pill");
    await expect(pill).toBeVisible();
    await expect(sara.composer).toHaveValue("");

    await sara.composer.fill("Verify staging login and billing");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(pill).toBeHidden();

    await expect(sara.log.getByTestId("browser-user-badge")).toBeVisible();
    const card = sara.log.getByTestId("browser-brief-card");
    await expect(card).toBeVisible();
    await expect(card.getByTestId("browser-status-badge")).toHaveText("Completed");
    await expect(card.getByTestId("browser-sources-list").locator("a")).toHaveCount(2);
    await expect(card.getByTestId("browser-actions-list").locator("li")).toHaveCount(3);

    await card.screenshot({
      path: path.join(SHOTS_DIR, `browser-card-${theme}.png`),
      animations: "disabled",
    });
    await page.screenshot({
      path: path.join(SHOTS_DIR, `browser-screen-${theme}.png`),
      animations: "disabled",
    });
  });
}
