import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";

test("comparison recommendation shows linked confidence and unsupported criteria", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("intelligent_ui_v1", "true"));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/comparison-workspace-preview.html");

  const panel = page.getByRole("region", { name: "Recommendation evidence and confidence" });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Alpha");
  await expect(panel).toContainText("The supplied course sheet supports its lower price");
  await expect(panel).toContainText("High confidence");
  await expect(panel).toContainText("Supplied course sheet");
  await expect(panel).toContainText("Information gaps");
  await expect(panel).toContainText("Quality");
  const confidenceMap = panel.locator('[aria-label="Evidence confidence map"]');
  await expect(confidenceMap).toContainText("Well-supported");
  await expect(confidenceMap).toContainText("1 source");
  await expect(confidenceMap).toContainText("Uncertain");
  await expect(confidenceMap).toContainText("Missing evidence");
  await expect(confidenceMap).toContainText("1 evidence gap");
  await expect(panel).not.toContainText("Beta");

  const bestMatch = page.locator(".comparison-workspace-best-match");
  await expect(bestMatch).toHaveText("Top pick");
  await expect(bestMatch).toHaveCSS("white-space", "nowrap");
  await expect(bestMatch).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(bestMatch).toHaveCSS("border-top-width", "0px");
  // The header stays in place while the rows scroll below it, so they must not show through.
  await expect(page.getByRole("table").locator("thead th").first()).not.toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)"
  );
  await expect(page.getByRole("row", { name: /Alpha/ })).toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)"
  );

  const screenshots = path.join(process.cwd(), "specs/intelligent-ui-workbench/assets");
  mkdirSync(screenshots, { recursive: true });
  await page.screenshot({
    path: path.join(screenshots, "evidence-confidence-desktop.png"),
    fullPage: true,
    animations: "disabled",
  });
  await panel.screenshot({
    path: path.join(screenshots, "evidence-confidence-desktop-crop.png"),
    animations: "disabled",
  });

  await page.setViewportSize({ width: 375, height: 812 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: path.join(screenshots, "evidence-confidence-mobile.png"),
    fullPage: true,
    animations: "disabled",
  });
  await panel.screenshot({
    path: path.join(screenshots, "evidence-confidence-mobile-crop.png"),
    animations: "disabled",
  });
});
