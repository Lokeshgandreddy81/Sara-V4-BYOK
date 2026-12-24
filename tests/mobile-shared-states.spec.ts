import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const screenshots = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../audit-screenshots"
);
const viewports = [
  { width: 320, height: 900, name: "320" },
  { width: 375, height: 900, name: "375" },
  { width: 414, height: 900, name: "414" },
  { width: 768, height: 900, name: "768" },
  { width: 667, height: 375, name: "667-landscape" },
  { width: 1024, height: 900, name: "1024" },
  { width: 1440, height: 900, name: "1440" },
];

async function installPageFixtures(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("sara-e2e-signed-out", "false");
    for (const key of [
      "welcome_screen",
      "artifacts",
      "customize",
      "benchmarks",
      "roadmaps",
      "chapters",
      "scheduled_tasks",
    ]) {
      localStorage.setItem(`sara_${key}_intro_v7_e2e-sara-mobile-user`, "true");
    }
    sessionStorage.setItem("chunk_load_retried", "true");
  });
  await page.route(
    (url) => new URL(url).pathname.startsWith("/api/"),
    async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      let body: unknown = {};
      if (pathname === "/api/projects") body = { projects: [] };
      else if (pathname === "/api/conversations") body = { conversations: [] };
      else if (pathname === "/api/credentials") body = { providers: [] };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    }
  );
}

async function inspectState(page: Page, width: number, name: string) {
  const result = await page.evaluate(() => {
    const visible = (element: Element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== "none" &&
        style.visibility !== "hidden"
      );
    };
    const targets = Array.from(
      document.querySelectorAll("button, a[href], [role=button], input, select, textarea")
    )
      .filter(visible)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          label: element.getAttribute("aria-label") || element.textContent?.trim().slice(0, 60),
          width: rect.width,
          height: rect.height,
        };
      });
    return {
      // Sara zooms <html> (85% on desktop), so scroll widths are in zoomed CSS px; convert them
      // to viewport px before comparing with the viewport width.
      doc: Math.round(
        document.documentElement.scrollWidth * Number(document.documentElement.style.zoom || 1)
      ),
      body: Math.round(
        document.body.scrollWidth * Number(document.documentElement.style.zoom || 1)
      ),
      offscreen: targets.filter((target) => target.width > innerWidth + 1),
      smallTargets: targets.filter((target) => target.width < 44 || target.height < 44),
      inputs: Array.from(document.querySelectorAll("input,select,textarea"))
        .filter(visible)
        .map((input) => ({
          fontSize: Number.parseFloat(getComputedStyle(input).fontSize),
          type: input.getAttribute("type"),
          autocomplete: input.getAttribute("autocomplete"),
        })),
    };
  });
  expect(result.doc, `${name}: document width at ${width}`).toBeLessThanOrEqual(width);
  expect(result.body, `${name}: body width at ${width}`).toBeLessThanOrEqual(width);
  expect(result.offscreen, `${name}: visible controls fit`).toEqual([]);
  if (width <= 1023) expect(result.smallTargets, `${name}: touch target size`).toEqual([]);
  if (width <= 767) {
    expect(
      result.inputs.every((input) => input.fontSize >= 16),
      `${name}: input text size`
    ).toBe(true);
    expect(
      result.inputs.every((input) => input.type && input.autocomplete),
      `${name}: input metadata`
    ).toBe(true);
  }
  await mkdir(screenshots, { recursive: true });
  await page.screenshot({
    path: path.join(screenshots, `${name}-${width}.png`),
    animations: "disabled",
  });
}

test.describe("shared mobile loading, intro, and error states", () => {
  test.skip(
    ({ browserName }) => browserName !== "chromium",
    "State geometry audit runs in Chromium."
  );
  test.setTimeout(180_000);

  test("first-visit project introduction is readable and dismissible at every viewport", async ({
    page,
  }) => {
    await installPageFixtures(page);
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await page.goto("/projects", { waitUntil: "domcontentloaded" });
      const intro = page.getByRole("dialog", { name: "Projects - Structure for Deep Work" });
      await expect(intro).toBeVisible();
      await inspectState(page, viewport.width, `projects-intro-${viewport.name}`);
      await intro.getByRole("button", { name: "Close", exact: true }).click();
      await expect(intro).toHaveCount(0);
      await page.evaluate(() =>
        localStorage.removeItem("sara_projects_intro_v7_e2e-sara-mobile-user")
      );
    }
  });

  test("shared route loading fallback remains in viewport while a page chunk is pending", async ({
    page,
  }) => {
    await installPageFixtures(page);
    const projectsHeading = page.getByRole("heading", { name: "Projects" }).first();
    // The dev server compiles the Projects page on first request; doing that once up
    // front keeps compile time out of the per-viewport waits below.
    await page.goto("/projects", { waitUntil: "domcontentloaded" });
    await expect(projectsHeading).toBeVisible({ timeout: 30_000 });
    const chunkMatcher = (url: URL) =>
      new URL(url).pathname.endsWith("/features/projects/pages/ProjectsPage/index.ts");
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      let releaseImport!: () => void;
      const waitingForRelease = new Promise<void>((resolve) => {
        releaseImport = resolve;
      });
      await page.route(chunkMatcher, async (route) => {
        await waitingForRelease;
        // A held request can be cancelled by navigation or a dev-server reload;
        // continuing it then throws, and the page simply requests the chunk again.
        await route.continue().catch(() => undefined);
      });
      await page.goto("/projects", { waitUntil: "commit" });
      await expect(page.getByLabel("Loading projects")).toBeVisible({ timeout: 15_000 });
      await inspectState(page, viewport.width, `projects-loading-${viewport.name}`);
      releaseImport();
      await page.unroute(chunkMatcher);
      await expect(projectsHeading).toBeVisible({ timeout: 15_000 });
    }
  });

  test("shared route error boundary is recoverable at every viewport", async ({ page }) => {
    await installPageFixtures(page);
    await page.addInitScript(() => {
      sessionStorage.setItem("chunk_load_retried", "true");
    });
    await page.route(
      (url) => new URL(url).pathname.endsWith("/features/projects/pages/ProjectsPage/index.ts"),
      (route) => route.abort("failed")
    );
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto("/projects", { waitUntil: "domcontentloaded" });
    const error = page.getByRole("alert");
    await expect(error).toContainText(/Projects couldn['’]t load/);
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await expect(error).toBeVisible();
      await expect(page.getByRole("button", { name: "Try Again" })).toBeVisible();
      await inspectState(page, viewport.width, `projects-error-boundary-${viewport.name}`);
    }
  });
});
