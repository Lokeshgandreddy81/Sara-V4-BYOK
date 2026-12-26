import { expect, test, type Page } from "@playwright/test";
import { themeTokenValue } from "./themeToken";

const BAR_TITLE = "Measured Median Latency (ms)";
const PIE_TITLE = "Dry Air";

async function tabUntilAriaLabel(page: Page, label: string, maxTabs = 60) {
  for (let index = 0; index < maxTabs; index += 1) {
    await page.keyboard.press("Tab");
    const activeLabel = await page.evaluate(
      () => document.activeElement?.getAttribute("aria-label") ?? ""
    );
    if (activeLabel === label) return;
  }
  throw new Error(`Keyboard focus never reached the mark labelled "${label}".`);
}

async function expectNoPageHorizontalOverflow(page: Page) {
  const widths = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  expect(widths.document).toBeLessThanOrEqual(375);
  expect(widths.body).toBeLessThanOrEqual(375);
}

test.describe("chart readability browser checks", () => {
  test("bar chart exposes an accessible SVG title and description", async ({ page }) => {
    await page.goto("/chart-readability-preview.html");

    const section = page.getByTestId("chart-bar-latency");
    const svg = section.getByRole("img", { name: BAR_TITLE });
    await expect(svg).toBeVisible();

    const labelledBy = await svg.getAttribute("aria-labelledby");
    expect(labelledBy).toBeTruthy();
    const ids = labelledBy?.split(" ") ?? [];
    expect(ids).toHaveLength(2);

    const title = section.locator(`[id="${ids[0]}"]`);
    const description = section.locator(`[id="${ids[1]}"]`);
    await expect(title).toHaveText(BAR_TITLE);
    await expect(description).toContainText("Bar chart with 1 series across 2 categories");
    await expect(description).toContainText("Latency (ms) ranges from 2 to 48");
    await expect(description).toContainText("data table after the chart");
  });

  test("bar chart data table lists exactly the validated category values", async ({ page }) => {
    await page.goto("/chart-readability-preview.html");

    const section = page.getByTestId("chart-bar-latency");
    await section.getByText("View data table", { exact: true }).click();

    const table = section.locator("table");
    await expect(table).toBeVisible();
    await expect(table.locator("caption")).toContainText(`Data table for ${BAR_TITLE}`);
    await expect(table.getByRole("columnheader")).toHaveText(["Category", "Latency (ms)"]);

    const rows = table.locator("tbody tr");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).locator("th, td")).toHaveText(["Redis Hit", "2"]);
    await expect(rows.nth(1).locator("th, td")).toHaveText(["Postgres Miss", "48"]);
  });

  test("pie chart description and data table report the validated values and shares", async ({
    page,
  }) => {
    await page.goto("/chart-readability-preview.html");

    const section = page.getByTestId("chart-pie-atmosphere");
    const svg = section.getByRole("group", { name: PIE_TITLE });
    await expect(svg).toBeVisible();

    const labelledBy = await svg.getAttribute("aria-labelledby");
    const ids = labelledBy?.split(" ") ?? [];
    expect(ids).toHaveLength(2);
    const description = section.locator(`[id="${ids[1]}"]`);
    await expect(description).toContainText("Pie chart showing the distribution of 2 categories");

    await section.getByText("View data table", { exact: true }).click();
    const table = section.locator("table");
    await expect(table).toBeVisible();
    await expect(table.getByRole("columnheader")).toHaveText(["Category", "Value", "Share"]);

    const rows = table.locator("tbody tr");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).locator("th, td")).toHaveText(["N2", "78", "78%"]);
    await expect(rows.nth(1).locator("th, td")).toHaveText(["O2", "22", "22%"]);
  });

  test("keyboard focus reaches bar and pie marks with a visible focus ring", async ({ page }) => {
    await page.goto("/chart-readability-preview.html");
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

    const barSection = page.getByTestId("chart-bar-latency");
    const barMark = barSection.getByRole("img", {
      name: "Latency (ms), Redis Hit: 2",
    });
    await expect(barMark).toBeVisible();
    await tabUntilAriaLabel(page, "Latency (ms), Redis Hit: 2");
    await expect(barMark).toBeFocused();
    await expect
      .poll(() => barMark.evaluate((element) => getComputedStyle(element).stroke))
      .toBe(await themeTokenValue(barSection, "--text-strong", "color"));

    const pieSection = page.getByTestId("chart-pie-atmosphere");
    const pieMark = pieSection.getByRole("button", { name: "N2: 78 (78%)" });
    await expect(pieMark).toBeVisible();
    await tabUntilAriaLabel(page, "N2: 78 (78%)");
    await expect(pieMark).toBeFocused();
    await expect
      .poll(() => pieMark.evaluate((element) => getComputedStyle(element).stroke))
      .toBe(await themeTokenValue(pieSection, "--text-strong", "color"));
  });

  test("375px keeps chart labels legible without page-level horizontal overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/chart-readability-preview.html");

    const section = page.getByTestId("chart-bar-latency");
    const region = section.getByRole("region", {
      name: `Scrollable chart: ${BAR_TITLE}`,
    });
    await expect(region).toBeVisible();

    const regionMetrics = await region.evaluate((element) => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      tabIndex: (element as HTMLElement).tabIndex,
      overflowX: getComputedStyle(element).overflowX,
    }));
    expect(regionMetrics.clientWidth).toBeLessThan(375);
    expect(regionMetrics.scrollWidth).toBeGreaterThan(regionMetrics.clientWidth);
    expect(regionMetrics.tabIndex).toBe(0);
    expect(regionMetrics.overflowX).toBe("auto");

    const svg = section.getByRole("img", { name: BAR_TITLE });
    const svgBox = await svg.boundingBox();
    expect(svgBox).not.toBeNull();
    expect(svgBox?.width ?? 0).toBeGreaterThanOrEqual(700);

    const categoryLabel = svg.locator("text").filter({ hasText: "Redis Hit" });
    await expect(categoryLabel).toBeVisible();
    const labelMetrics = await categoryLabel.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return {
        fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
        width: rect.width,
        height: rect.height,
      };
    });
    expect(labelMetrics.fontSize).toBeGreaterThanOrEqual(11);
    expect(labelMetrics.width).toBeGreaterThan(0);
    expect(labelMetrics.height).toBeGreaterThan(0);

    const lastCategoryLabel = svg.locator("text").filter({ hasText: "Postgres Miss" });
    await expect(lastCategoryLabel).toBeVisible();
    const lastLabelBox = await lastCategoryLabel.boundingBox();
    expect(lastLabelBox).not.toBeNull();
    if (svgBox && lastLabelBox) {
      expect(lastLabelBox.x).toBeGreaterThanOrEqual(svgBox.x);
      expect(lastLabelBox.x + lastLabelBox.width).toBeLessThanOrEqual(svgBox.x + svgBox.width);
    }

    await expectNoPageHorizontalOverflow(page);

    for (const testId of ["chart-bar-latency", "chart-pie-atmosphere"]) {
      const chartSection = page.getByTestId(testId);
      await chartSection.getByText("View data table", { exact: true }).click();
      await expect(chartSection.locator("table")).toBeVisible();
    }
    await expectNoPageHorizontalOverflow(page);
  });
});
