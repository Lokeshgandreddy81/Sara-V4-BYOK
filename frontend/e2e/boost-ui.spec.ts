import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { openSara } from "./fakeSara";

const SHOTS_DIR =
  "/Users/lokeshgandreddy/.gemini/antigravity/brain/410b0574-3dfe-4195-98ce-fd45ad9991c9/verify-boost";
mkdirSync(SHOTS_DIR, { recursive: true });

const BRIEF = {
  title: "Use expand-and-contract migration",
  confidence: "high",
  conclusion:
    "Dual-write with a nullable `session_version` column and backfill in batches to avoid locking `sessions` under peak traffic.",
  checks: [
    {
      status: "verified",
      label: "No table rewrite",
      note: "Adding a nullable column is metadata-only in Postgres 11+",
    },
    {
      status: "caution",
      label: "Rollback window",
      note: "Keep the legacy reader active for 48 hours after cutover",
    },
    {
      status: "open",
      label: "Staging backfill timing",
      note: "Measure replication lag at 10k rows/batch",
    },
  ],
  assumptions: [
    "Peak writes to `sessions` stay below 2,000 req/s",
    "Downstream consumers tolerate a nullable column during rollout",
  ],
  nextStep: "Ship Phase 1 nullable column migration behind the feature flag.",
};

for (const theme of ["dark-modern", "total-default"] as const) {
  test(`boost full UI flow: inline prefix, badge & verified brief (${theme})`, async ({
    page,
  }) => {
    await page.addInitScript((id) => {
      localStorage.setItem("sara_color_theme_v1", id);
    }, theme);
    await page.setViewportSize({ width: 1440, height: 920 });

    const sara = await openSara(page, {
      providers: ["anthropic"],
      done: () => ({
        content: `Compared single-step ALTER, shadow table swap, and expand-and-contract.\n\`\`\`sara-boost-brief\n${JSON.stringify(BRIEF)}\n\`\`\``,
      }),
    });

    await sara.composer.click();
    await sara.composer.fill("/boost ");
    const pill = page.getByTestId("boost-drafting-pill");
    await expect(pill).toBeVisible();
    await expect(sara.composer).toHaveValue("");

    await sara.composer.fill("Zero-downtime sessions schema migration");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(pill).toBeHidden();

    await expect(sara.log.getByTestId("boost-user-badge")).toBeVisible();
    const card = sara.log.getByTestId("boost-brief-card");
    await expect(card).toBeVisible();
    await expect(card.getByTestId("boost-confidence-badge")).toContainText("High confidence");
    await expect(card.getByTestId("boost-verified-count")).toHaveText("1/3 verified");
    await expect(card.getByTestId("boost-stresstest-button")).toBeVisible();

    await card.screenshot({
      path: path.join(SHOTS_DIR, `boost-card-${theme}.png`),
      animations: "disabled",
    });
    await page.screenshot({
      path: path.join(SHOTS_DIR, `boost-screen-${theme}.png`),
      animations: "disabled",
    });
  });
}
