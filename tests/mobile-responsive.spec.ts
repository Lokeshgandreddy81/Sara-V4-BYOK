import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const auditScreenshotsDirectory = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../audit-screenshots"
);

const matrix = [
  { name: "landing", path: "/" },
  { name: "catch-all", path: "/unmatched-mobile-route" },
  { name: "welcome", path: "/welcome" },
  { name: "sign-in", path: "/sign-in" },
  { name: "auth-callback", path: "/auth/callback" },
  { name: "privacy", path: "/privacy" },
  { name: "terms", path: "/terms" },
  { name: "features", path: "/features" },
  { name: "insights", path: "/insights" },
  { name: "docs", path: "/docs" },
  { name: "results", path: "/results" },
  { name: "roadmap", path: "/roadmap" },
  { name: "benchmarks", path: "/benchmarks" },
  { name: "chat", path: "/chat" },
  { name: "chat-customize-providers", path: "/chat?view=customize&category=Providers" },
  ...[
    "projects",
    "artifacts",
    "customize",
    "plugins",
    "benchmarks",
    "chapters",
    "roadmaps",
    "scheduled",
    "archived",
    "feedback",
  ].map((view) => ({ name: `chat-${view}`, path: `/chat?view=${view}` })),
  { name: "projects-route", path: "/projects" },
  { name: "scheduled-route", path: "/scheduled" },
  { name: "coding-agents", path: "/coding-agents" },
  ...[
    ["create-account", "/create-account"],
    ["verify-email", "/verify-email"],
    ["auth-confirm", "/auth/confirm"],
    ["reset-password", "/reset-password"],
    ["login", "/login"],
    ["signup", "/signup"],
    ["privacy-policy", "/privacy-policy"],
    ["terms-of-service", "/terms-of-service"],
    ["image-arena", "/image-arena"],
  ].map(([name, route]) => ({ name: name!, path: route! })),
];
const widths = [320, 375, 414, 768, 1024, 1440];
const portraitHeight = 900;
const findings: Array<Record<string, unknown>> = [];
const violations: Array<{ route: string; width: number; checks: string[] }> = [];
let fixtureMode: "empty" | "large" | "error" = "empty";

async function installFixtures(page: Page) {
  await page.addInitScript(() => {
    const signedOutPaths = new Set([
      "/",
      "/welcome",
      "/sign-in",
      "/auth/callback",
      "/create-account",
      "/verify-email",
      "/auth/confirm",
      "/reset-password",
      "/login",
      "/signup",
    ]);
    localStorage.setItem("sara-e2e-signed-out", String(signedOutPaths.has(location.pathname)));
    for (const key of [
      "welcome_screen",
      "projects",
      "artifacts",
      "customize",
      "benchmarks",
      "roadmaps",
      "chapters",
      "scheduled_tasks",
    ]) {
      localStorage.setItem(`sara_${key}_intro_v7_e2e-sara-mobile-user`, "true");
    }
  });
  await page.route(
    (url) => new URL(url).pathname.startsWith("/api/"),
    async (route) => {
      const url = new URL(route.request().url());
      const pathname = url.pathname;
      if (pathname === "/api/chat/stream") {
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: 'event: token\ndata: {"delta":"Mobile audit task completed successfully."}\n\nevent: done\ndata: {"content":"Mobile audit task completed successfully."}\n\n',
        });
        return;
      }
      if (fixtureMode === "error") {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            error:
              "Mobile audit fixture service unavailable. This deliberately long diagnostic checks error copy wrapping on narrow devices.",
          }),
        });
        return;
      }
      let body: unknown = {};
      if (pathname === "/api/projects")
        body = {
          projects:
            fixtureMode === "large"
              ? Array.from({ length: 32 }, (_, index) => ({
                  id: `fixture-project-${index}`,
                  name:
                    index === 0
                      ? "Alexandra's extraordinarily long mobile project name that should wrap or truncate cleanly"
                      : `Mobile fixture project ${index + 1}`,
                  description:
                    index === 0
                      ? "A deliberately long project description for narrow screens, with enough text to exercise line wrapping, clipping, card height, and responsive metadata behavior across a small phone viewport."
                      : `Fixture project description ${index + 1}`,
                  customInstructions:
                    "Keep this fixture focused on readable long-form content at phone widths.",
                  files: [],
                  sessions: [],
                  colorTag: "indigo",
                  createdAt: Date.now() - index * 1000,
                  updatedAt: Date.now() - index * 1000,
                  sessionCount: index % 4,
                }))
              : [],
        };
      else if (pathname === "/api/credentials") body = { providers: [] };
      else if (pathname === "/api/artifacts") body = { artifacts: [] };
      else if (pathname.includes("directory/categories")) body = { categories: [] };
      else if (pathname.includes("directory/skills") || pathname === "/api/skills")
        body = { skills: [] };
      else if (pathname.includes("scheduled-tasks")) body = { tasks: [], task: null, runs: [] };
      else if (pathname === "/api/conversations" && route.request().method() === "POST")
        body = { conversation: { id: "fixture-conversation-id" } };
      else if (pathname.includes("conversations")) body = { conversations: [] };
      else if (pathname.includes("feedback")) body = { feedback: [] };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    }
  );
}

async function inspect(
  page: Page,
  name: string,
  width: number,
  viewport: "portrait" | "landscape"
) {
  const result = await page.evaluate(() => {
    const visible = (element: Element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== "hidden" &&
        style.display !== "none"
      );
    };
    const interactiveSelector =
      "button, a[href], input, select, textarea, [role=button], [role=checkbox], [role=switch], [role=tab], [role=menuitem], [role=option], [role=slider]";
    const interactive = Array.from(document.querySelectorAll(interactiveSelector))
      .filter(visible)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName,
          label: (element.getAttribute("aria-label") || element.textContent || "")
            .trim()
            .slice(0, 80),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        };
      });
    const innerOverflow = Array.from(document.querySelectorAll("body *"))
      .filter(visible)
      .filter((element) => !element.closest(".sr-only"))
      .filter((element) => {
        const style = getComputedStyle(element);
        const intentionalHorizontalScroll = ["auto", "scroll"].includes(style.overflowX);
        const intentionalClip = ["hidden", "clip"].includes(style.overflowX);
        const isSvgGeometry = element.namespaceURI === "http://www.w3.org/2000/svg";
        const containsIntentionalHorizontalScroll = Boolean(
          element.querySelector("[data-mobile-horizontal-scroll='intentional']")
        );
        let insideIntentionalScroll = false;
        for (let parent = element.parentElement; parent; parent = parent.parentElement) {
          if (["auto", "scroll"].includes(getComputedStyle(parent).overflowX)) {
            insideIntentionalScroll = true;
            break;
          }
        }
        return (
          !intentionalHorizontalScroll &&
          !intentionalClip &&
          !isSvgGeometry &&
          !insideIntentionalScroll &&
          !containsIntentionalHorizontalScroll &&
          element.scrollWidth > element.clientWidth
        );
      })
      .slice(0, 40)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          tag: element.tagName,
          className: String((element as HTMLElement).className).slice(0, 100),
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          overflowX: style.overflowX,
          left: Math.round(rect.left),
          right: Math.round(rect.right),
        };
      });
    const offscreenInteractive = Array.from(document.querySelectorAll(interactiveSelector))
      .filter(visible)
      .filter((element) => {
        const topDialog = Array.from(
          document.querySelectorAll('[role="dialog"][aria-modal="true"]')
        ).find(visible);
        if (topDialog && !topDialog.contains(element)) return false;
        const rect = element.getBoundingClientRect();
        const sampleX = Math.min(
          innerWidth - 1,
          Math.max(0, Math.min(rect.right - 1, rect.left + rect.width / 2))
        );
        const sampleY = Math.min(
          innerHeight - 1,
          Math.max(0, Math.min(rect.bottom - 1, rect.top + rect.height / 2))
        );
        const topAtSample = document.elementFromPoint(sampleX, sampleY);
        if (
          topAtSample &&
          element !== topAtSample &&
          !element.contains(topAtSample) &&
          !topAtSample.contains(element)
        )
          return false;
        if (rect.left >= -1 && rect.right <= innerWidth + 1) return false;
        for (let parent = element.parentElement; parent; parent = parent.parentElement) {
          const overflowX = getComputedStyle(parent).overflowX;
          if (["auto", "scroll"].includes(overflowX)) return false;
          if (["hidden", "clip"].includes(overflowX)) {
            const parentRect = parent.getBoundingClientRect();
            if (rect.left < parentRect.left || rect.right > parentRect.right) return false;
          }
        }
        return true;
      })
      .slice(0, 40)
      .map((element) => ({
        tag: element.tagName,
        label: (element.getAttribute("aria-label") || element.textContent || "")
          .trim()
          .slice(0, 70),
        box: (() => {
          const rect = element.getBoundingClientRect();
          return [
            Math.round(rect.left),
            Math.round(rect.right),
            Math.round(rect.width),
            Math.round(rect.height),
          ];
        })(),
      }));
    const missingInputMetadata = Array.from(document.querySelectorAll("input"))
      .filter(visible)
      .filter((input) => !input.getAttribute("type") || !input.getAttribute("autocomplete"))
      .map((input) => ({
        type: input.getAttribute("type"),
        autocomplete: input.getAttribute("autocomplete"),
        name: input.getAttribute("name"),
        label: input.getAttribute("aria-label"),
      }));
    const clippedText = Array.from(document.querySelectorAll("body *"))
      .filter(visible)
      .filter((element) => !element.closest(".sr-only"))
      .filter((element) => {
        const style = getComputedStyle(element);
        return (
          (style.overflowX === "hidden" ||
            style.overflowY === "hidden" ||
            style.textOverflow === "ellipsis") &&
          (element.scrollWidth > element.clientWidth + 1 ||
            element.scrollHeight > element.clientHeight + 1) &&
          element.children.length === 0 &&
          !!element.textContent?.trim()
        );
      })
      .slice(0, 40)
      .map((element) => ({
        tag: element.tagName,
        text: element.textContent?.trim().slice(0, 90),
        className: String((element as HTMLElement).className).slice(0, 100),
      }));
    const smallInputs = Array.from(document.querySelectorAll("input, select, textarea"))
      .filter(visible)
      .map((element) => ({
        tag: element.tagName,
        fontSize: getComputedStyle(element).fontSize,
        type: element.getAttribute("type"),
      }))
      .filter((input) => parseFloat(input.fontSize) < 16);
    const fixedElements = Array.from(document.querySelectorAll("body *"))
      .filter(visible)
      .filter((element) => ["fixed", "sticky"].includes(getComputedStyle(element).position))
      .map((element) => ({
        tag: element.tagName,
        className: String((element as HTMLElement).className).slice(0, 80),
        box: (() => {
          const r = element.getBoundingClientRect();
          return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
        })(),
      }))
      .slice(0, 30);
    const unboundedImages = Array.from(document.querySelectorAll("img"))
      .filter(visible)
      .filter((image) => {
        const style = getComputedStyle(image);
        return (
          style.maxWidth === "none" && !image.hasAttribute("width") && !image.hasAttribute("height")
        );
      })
      .map((image) => image.getAttribute("src"));
    return {
      viewportWidth: innerWidth,
      // Sara zooms <html> (85% on desktop), so scroll widths are in zoomed CSS px; convert them
      // to viewport px before comparing with the viewport width.
      documentWidth: Math.round(
        document.documentElement.scrollWidth * Number(document.documentElement.style.zoom || 1)
      ),
      bodyWidth: Math.round(
        document.body.scrollWidth * Number(document.documentElement.style.zoom || 1)
      ),
      title: document.title,
      visibleTextCharacters: document.body.innerText.trim().length,
      visibleInteractiveCount: interactive.length,
      smallTargets: interactive.filter((item) => item.width < 44 || item.height < 44),
      offscreenInteractive,
      innerOverflow,
      clippedText,
      smallInputs,
      missingInputMetadata,
      fixedElements,
      unboundedImages,
    };
  });
  findings.push({ route: name, width, viewport, ...result });
  const output = auditScreenshotsDirectory;
  await mkdir(output, { recursive: true });
  await page.screenshot({
    path: path.join(output, `${name}-${width}${viewport === "landscape" ? "-landscape" : ""}.png`),
    fullPage: false,
    animations: "disabled",
  });
  const failedChecks: string[] = [];
  if (result.documentWidth > result.viewportWidth)
    failedChecks.push("document horizontal overflow");
  if (result.bodyWidth > result.viewportWidth) failedChecks.push("body horizontal overflow");
  if (result.offscreenInteractive.length)
    failedChecks.push("interactive controls outside viewport");
  if (width <= 1023) {
    if (result.smallTargets.length) failedChecks.push("interactive target below 44x44px");
  }
  if (width <= 767) {
    if (result.smallInputs.length) failedChecks.push("input text below 16px");
    if (result.missingInputMetadata.length) failedChecks.push("input missing type or autocomplete");
    if (result.innerOverflow.length)
      failedChecks.push("non-scroll-container inner horizontal overflow");
    if (result.clippedText.length) failedChecks.push("clipped visible text");
  }
  if (result.visibleTextCharacters === 0) failedChecks.push("empty rendered screen");
  if (result.unboundedImages.length)
    failedChecks.push("visible image lacks responsive bounds or intrinsic dimensions");
  if (failedChecks.length) violations.push({ route: name, width, checks: failedChecks });
}

test.describe("Sara mobile responsive route audit", () => {
  test.setTimeout(900_000);
  test.skip(
    ({ browserName }) => browserName !== "chromium",
    "Viewport matrix runs in Chromium; visual pipeline suite covers Chromium and WebKit."
  );

  test("render every route and embedded workspace screen at all required viewports", async ({
    browser,
  }) => {
    fixtureMode = "empty";
    const laneCount = 3;
    const viewportGroups = [
      [
        { width: 320, height: portraitHeight, label: "portrait" as const },
        { width: 375, height: portraitHeight, label: "portrait" as const },
        { width: 414, height: portraitHeight, label: "portrait" as const },
        { width: 667, height: 375, label: "landscape" as const },
      ],
      [
        { width: 768, height: portraitHeight, label: "portrait" as const },
        { width: 1024, height: portraitHeight, label: "portrait" as const },
        { width: 1440, height: portraitHeight, label: "portrait" as const },
      ],
    ];
    const lanes = Array.from({ length: laneCount }, async (_, laneIndex) => {
      const page = await browser.newPage();
      await installFixtures(page);
      for (const route of matrix.filter((_, index) => index % laneCount === laneIndex)) {
        for (const group of viewportGroups) {
          await page.setViewportSize({ width: group[0].width, height: group[0].height });
          await page.goto(route.path, { waitUntil: "domcontentloaded" });
          if (route.path === "/image-arena")
            await page.waitForURL(/\/benchmarks(?:$|\?)/, { timeout: 15_000 });
          // Wait for the page itself: the boot screen and textless route skeletons render
          // before it, and the boot screen's label alone would count as content.
          await page.waitForFunction(
            () =>
              !document.querySelector('[data-testid="boot-loader"]') &&
              document.body.innerText.trim().length > 0,
            null,
            { timeout: 15_000 }
          );
          if (route.path === "/benchmarks" || route.path === "/image-arena") {
            await page.waitForFunction(
              () =>
                !document.querySelector('[aria-label="Loading benchmarks"]') &&
                !document.body.innerText.toLowerCase().includes("loading benchmarks"),
              null,
              { timeout: 15_000 }
            );
          }
          for (const vp of group) {
            if (vp !== group[0]) {
              await page.setViewportSize({ width: vp.width, height: vp.height });
            }
            await page.waitForTimeout(150);
            await inspect(page, route.name, vp.width, vp.label);
          }
        }
      }
      await page.close();
    });
    await Promise.all(lanes);
    const report = path.join(auditScreenshotsDirectory, "mobile-audit-findings.json");
    await mkdir(path.dirname(report), { recursive: true });
    const { writeFile } = await import("node:fs/promises");
    await writeFile(report, JSON.stringify(findings, null, 2));
    expect(
      violations,
      "Responsive checks failed; see audit-screenshots/mobile-audit-findings.json"
    ).toEqual([]);
  });

  test("catch-all resolves and reset password form renders responsively", async ({ page }) => {
    await installFixtures(page);
    await page.setViewportSize({ width: 320, height: portraitHeight });
    await page.goto("/reset-password", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
    await inspect(page, "reset-password", 320, "portrait");
    for (const width of [...widths, 667]) {
      const viewport = width === 667 ? "landscape" : "portrait";
      await page.setViewportSize({
        width,
        height: viewport === "landscape" ? 375 : portraitHeight,
      });
      await page.goto("/unmatched-mobile-route", { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(/\/chat$/);
      await page.waitForFunction(
        () => Boolean(document.querySelector('textarea[aria-label="Message"]')),
        null,
        { timeout: 15_000 }
      );
      await inspect(page, "catch-all", width, viewport);
    }
    const report = path.join(auditScreenshotsDirectory, "mobile-audit-findings.json");
    await mkdir(path.dirname(report), { recursive: true });
    const { readFile, writeFile } = await import("node:fs/promises");
    const previous = JSON.parse(await readFile(report, "utf8").catch(() => "[]")) as Array<
      Record<string, unknown>
    >;
    const combined = [
      ...previous.filter((item) => item.route !== "catch-all"),
      ...findings.filter((item) => item.route === "catch-all"),
    ];
    await writeFile(report, JSON.stringify(combined, null, 2));
  });

  test("provider settings inputs retain 16px mobile text", async ({ page }) => {
    await installFixtures(page);
    await page.setViewportSize({ width: 320, height: portraitHeight });
    await page.goto("/chat?view=customize&category=Providers", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () => (document.querySelector("#root")?.textContent || "").includes("Providers"),
      null,
      { timeout: 15_000 }
    );
    const fontSizes = await page
      .locator("input, select, textarea")
      .evaluateAll((elements) =>
        elements.map((element) => Number.parseFloat(getComputedStyle(element).fontSize))
      );
    expect(fontSizes.every((size) => size >= 16)).toBe(true);
  });

  test("large list and API error fixtures remain inspectable at phone width", async ({ page }) => {
    await installFixtures(page);
    await page.setViewportSize({ width: 320, height: portraitHeight });
    fixtureMode = "empty";
    await page.goto("/projects", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
    await expect(page.getByText("Loading projects…")).toHaveCount(0);
    await inspect(page, "projects-empty-fixture", 320, "portrait");

    fixtureMode = "large";
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByText("Showing 32 of 32 projects")).toBeVisible();
    await expect(
      page.getByText(
        "Alexandra's extraordinarily long mobile project name that should wrap or truncate cleanly"
      )
    ).toBeVisible();
    await inspect(page, "projects-large-fixture", 320, "portrait");

    fixtureMode = "error";
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByText("Could not load projects from your account.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
    await inspect(page, "projects-error-fixture", 320, "portrait");
    fixtureMode = "empty";
  });

  test("project creation dialog is reachable and scrollable at phone width", async ({ page }) => {
    await installFixtures(page);
    await page.setViewportSize({ width: 320, height: portraitHeight });
    await page.goto("/projects", { waitUntil: "domcontentloaded" });
    const createProject = page.getByRole("main").getByRole("button", { name: "New project" });
    await expect(createProject).toBeVisible();
    const createBox = await createProject.boundingBox();
    expect(createBox?.x).toBeGreaterThanOrEqual(0);
    expect((createBox?.x ?? 0) + (createBox?.width ?? 0)).toBeLessThanOrEqual(320);
    await createProject.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Create a project" })).toBeVisible();
    const projectName = dialog.locator('input[type="text"]');
    await expect(projectName).toBeVisible();
    expect(await projectName.evaluate((input) => getComputedStyle(input).fontSize)).toBe("16px");
    await inspect(page, "project-create-dialog", 320, "portrait");
    await dialog.getByRole("button", { name: "Close dialog" }).click();
    await expect(dialog).toHaveCount(0);
  });

  test("landing mobile menu opens and closes by touch", async ({ page }) => {
    await installFixtures(page);
    await page.setViewportSize({ width: 320, height: portraitHeight });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const menu = page.getByRole("button", { name: "Toggle mobile menu" });
    await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    await inspect(page, "landing-mobile-menu", 320, "portrait");
    await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", "false");
  });

  test("chat composer accepts a task at 375px and 320px", async ({ page }) => {
    await installFixtures(page);
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: portraitHeight });
      await page.goto("/chat", { waitUntil: "domcontentloaded" });
      await page.waitForFunction(
        () => Boolean(document.querySelector('textarea[aria-label="Message"]')),
        null,
        { timeout: 15_000 }
      );
      const message = page.locator('textarea[aria-label="Message"]');
      await expect(message).toBeVisible();
      await message.fill("Summarize the mobile task fixture");
      const send = page.getByRole("button", { name: "Send message" });
      await expect(send).toBeEnabled();
      const box = await send.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(await message.inputValue()).toBe("Summarize the mobile task fixture");
      const streamRequest = page.waitForRequest(
        (request) => new URL(request.url()).pathname === "/api/chat/stream"
      );
      await send.click();
      const request = await streamRequest;
      expect(request.method()).toBe("POST");
      await expect(
        page.getByText("Mobile audit task completed successfully.", { exact: true })
      ).toBeVisible();
    }
  });

  test("chat composer remains inside the viewport at tablet width", async ({ page }) => {
    await installFixtures(page);
    await page.setViewportSize({ width: 768, height: portraitHeight });
    await page.goto("/chat", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () => Boolean(document.querySelector('textarea[aria-label="Message"]')),
      null,
      { timeout: 15_000 }
    );
    await inspect(page, "chat-composer-tablet", 768, "portrait");
  });

  test("chat composer remains reachable when the mobile keyboard reduces height", async ({
    page,
  }) => {
    await installFixtures(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/chat", { waitUntil: "domcontentloaded" });
    const composer = page.locator('textarea[aria-label="Message"]');
    await expect(composer).toBeVisible();
    await composer.focus();
    await page.setViewportSize({ width: 375, height: 375 });
    const send = page.getByRole("button", { name: "Send message" });
    await expect(send).toBeVisible();
    const sendBox = await send.boundingBox();
    expect(sendBox).not.toBeNull();
    expect(sendBox!.y + sendBox!.height).toBeLessThanOrEqual(375);
  });

  test("mock sign-in and sign-out work without production auth", async ({ page }) => {
    await installFixtures(page);
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: portraitHeight });
      await page.goto("/sign-in");
      const signIn = page.getByRole("button", { name: /continue with google/i });
      await expect(signIn).toBeVisible();
      const signInBox = await signIn.boundingBox();
      expect(signInBox?.width).toBeGreaterThanOrEqual(44);
      expect(signInBox?.height).toBeGreaterThanOrEqual(44);
      await signIn.click();
      await expect(page).toHaveURL(/\/chat$/);
      const welcomeClose = page.getByRole("button", { name: "Close" });
      if (await welcomeClose.isVisible().catch(() => false)) await welcomeClose.click();
      const accountMenu = page.getByRole("button", { name: /account menu/i });
      if (!(await accountMenu.isVisible().catch(() => false))) {
        await page.getByRole("button", { name: "Open sidebar" }).click();
      }
      await accountMenu.click();
      const signOut = page.getByRole("menuitem", { name: /sign out|log out/i }).first();
      await expect(signOut).toBeVisible();
      await signOut.click();
      await expect(page).toHaveURL(/\/sign-in/);
    }
  });
});
