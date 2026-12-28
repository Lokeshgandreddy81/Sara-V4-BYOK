import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { openSara } from "./fakeSara";

const outDir =
  "/Users/lokeshgandreddy/.gemini/antigravity/brain/f9acc38a-7166-4f6f-9eb4-3a49246b543b/sql-workspace-verify";
mkdirSync(outDir, { recursive: true });

const sqlChallenge = {
  id: "sql-products-filter",
  title: "Introduction to SQL: Filtering & Sorting Products",
  prompt:
    "Write a SQL query to find all products in the `'Electronics'` category that cost more than `50`. Return the `product_name` and `price`, ordered by price from highest to lowest.",
  tables: [
    {
      name: "products",
      columns: [
        { name: "id", type: "INTEGER", primaryKey: true },
        { name: "product_name", type: "TEXT" },
        { name: "category", type: "TEXT" },
        { name: "price", type: "REAL" },
        { name: "stock", type: "INTEGER" },
      ],
      sampleRowCount: 6,
    },
  ],
  starterSql: "SELECT product_name, price\nFROM products\nWHERE category = 'Electronics'\nORDER BY price DESC;",
  orderSensitive: true,
  hints: [
    "Filter rows with `WHERE category = 'Electronics' AND price > 50`.",
    "Use `ORDER BY price DESC` to sort highest first.",
  ],
  solutionRevealed: false,
  createdAt: 1_700_000_000_000,
};
const revealedReferenceSql =
  "SELECT product_name, price\nFROM products\nWHERE category = 'Electronics' AND price > 50\nORDER BY price DESC;";

async function runFlow(page: import("@playwright/test").Page, themeId: string, scheme: "dark" | "light") {
  await page.addInitScript((id) => {
    localStorage.setItem("sara_color_theme_v1", id);
  }, themeId);
  await page.setViewportSize({ width: 1520, height: 920 });

  const sara = await openSara(page, {
    providers: ["anthropic"],
    done: () => ({ sql: { mode: "sql", challenge: sqlChallenge } }),
  });

  await page.route("**/api/chat/sql-lab/*/submit", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        challenge: { ...sqlChallenge, solutionRevealed: true, referenceSql: revealedReferenceSql },
        grade: {
          challengeId: sqlChallenge.id,
          passed: true,
          attemptNumber: 1,
          solutionRevealed: true,
          referenceSql: revealedReferenceSql,
          actualResult: {
            columns: ["product_name", "price"],
            rows: [
              ["4K Monitor", 399.99],
              ["Mechanical Keyboard", 129.5],
              ["USB-C Hub", 59.0],
            ],
            rowCount: 3,
            truncated: false,
            durationMs: 2,
          },
        },
      }),
    });
  });

  await sara.ask("/sql teach me SQL queries");
  await expect(sara.log.getByTestId("sql-lab-session")).toBeVisible();
  await sara.log.getByTestId("dock-sql-lab-button").click();

  await expect(page.locator(".chat-preview-split")).toHaveAttribute(
    "data-coding-workspace-active",
    "true"
  );
  await expect(page.getByTestId("sql-workspace-sections")).toBeVisible();
  await expect(page.locator('[data-sql-editor-engine="codemirror6"]')).toBeVisible();
  // Inline duplicate SQL card collapses once docked into workspace
  await expect(sara.log.getByTestId("sql-lab-session")).toHaveCount(0);

  // Confirm Auto toggle works live
  const autoToggle = page.getByTestId("sql-auto-toggle");
  await expect(autoToggle).toHaveAttribute("aria-pressed", "true");
  await autoToggle.click();
  await expect(autoToggle).toHaveAttribute("aria-pressed", "false");
  await autoToggle.click();
  await expect(autoToggle).toHaveAttribute("aria-pressed", "true");

  // Confirm cursor is solid non-blinking
  const editor = page.getByTestId("sql-editor-textarea");
  await editor.click();
  const cursorState = await page.evaluate(() => {
    const content = document.querySelector(".cm-content") as HTMLElement | null;
    const layer = document.querySelector(".cm-cursorLayer") as HTMLElement | null;
    return {
      caretColor: content ? getComputedStyle(content).caretColor : null,
      animation: layer ? getComputedStyle(layer).animationName : null,
    };
  });
  expect(cursorState.caretColor).toBe("rgba(0, 0, 0, 0)");
  expect(cursorState.animation).toBe("none");

  // Run SQL query and verify Result table tray renders cleanly
  await page.getByTestId("sql-submit-button").click();
  await expect(page.getByTestId("sql-result-badge")).toContainText("Accepted");
  await expect(page.getByTestId("sql-result-table-wrapper")).toContainText("4K Monitor");

  await page.screenshot({
    path: path.join(outDir, `sql-workspace-${scheme}.png`),
    animations: "disabled",
  });
}

test("opens /sql in full 3-pane CodeMirror SQL workspace (dark)", async ({ page }) => {
  await runFlow(page, "gemini-dark", "dark");
});

test("opens /sql in full 3-pane CodeMirror SQL workspace (light)", async ({ page }) => {
  await runFlow(page, "total-default", "light");
});
