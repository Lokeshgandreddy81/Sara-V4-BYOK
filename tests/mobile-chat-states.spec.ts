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

async function installChatFixtures(page: Page, withHistory = false) {
  await page.addInitScript(() => {
    localStorage.setItem("sara-e2e-signed-out", "false");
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
      const pathname = new URL(route.request().url()).pathname;
      let body: unknown = {};
      if (pathname === "/api/conversations")
        body = {
          conversations:
            withHistory && route.request().method() === "GET"
              ? [
                  {
                    id: "fixture-conversation",
                    title: "A long fixture chat title that must remain readable on a small phone",
                    model: "openrouter-nemotron-3-ultra-free",
                    isPinned: false,
                    isArchived: false,
                    updatedAt: Date.now(),
                  },
                  {
                    id: "fixture-conversation-older",
                    title: "Older project planning chat",
                    model: "openrouter-nemotron-3-ultra-free",
                    isPinned: false,
                    isArchived: false,
                    updatedAt: Date.now() - 1000,
                  },
                ]
              : [],
        };
      else if (pathname.startsWith("/api/conversations/fixture-conversation"))
        body = { conversation: { messages: [] } };
      else if (pathname === "/api/credentials") body = { providers: [] };
      else if (pathname === "/api/artifacts") body = { artifacts: [] };
      else if (pathname.includes("directory/categories")) body = { categories: [] };
      else if (pathname.includes("directory/skills") || pathname === "/api/skills")
        body = { skills: [] };
      else if (pathname.includes("scheduled-tasks")) body = { tasks: [], task: null, runs: [] };
      else if (pathname.includes("feedback")) body = { feedback: [] };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    }
  );
}

async function expectSurfaceInsideViewport(page: Page, width: number) {
  const result = await page.evaluate(() => {
    // A control scrolled out of view inside a scrollable menu or panel is still reachable by
    // scrolling that container, so judge the container's box instead of the control's.
    const reachableRect = (element: Element) => {
      let rect = element.getBoundingClientRect();
      for (
        let node = element.parentElement;
        node && node !== document.body;
        node = node.parentElement
      ) {
        const { overflowX, overflowY } = getComputedStyle(node);
        const scrolls =
          /auto|scroll/.test(`${overflowX} ${overflowY}`) &&
          (node.scrollHeight > node.clientHeight || node.scrollWidth > node.clientWidth);
        if (!scrolls) continue;
        const box = node.getBoundingClientRect();
        if (
          rect.top < box.top ||
          rect.bottom > box.bottom ||
          rect.left < box.left ||
          rect.right > box.right
        )
          rect = box;
      }
      return rect;
    };
    return {
      // Sara zooms <html> (85% on desktop), so scroll widths are in zoomed CSS px; convert them
      // to viewport px before comparing with the viewport width.
      documentWidth: Math.round(
        document.documentElement.scrollWidth * Number(document.documentElement.style.zoom || 1)
      ),
      bodyWidth: Math.round(
        document.body.scrollWidth * Number(document.documentElement.style.zoom || 1)
      ),
      offscreen: Array.from(
        document.querySelectorAll("button, [role=button], [role=menuitem], input, textarea")
      )
        .filter((element) => {
          const size = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          if (size.width <= 0 || size.height <= 0 || style.visibility === "hidden") return false;
          const rect = reachableRect(element);
          return (
            rect.left < -1 ||
            rect.right > innerWidth + 1 ||
            rect.top < -1 ||
            rect.bottom > innerHeight + 1
          );
        })
        .map((element) => ({
          label: element.getAttribute("aria-label") || element.textContent?.trim().slice(0, 50),
          rect: (() => {
            const r = reachableRect(element);
            return [r.left, r.top, r.right, r.bottom];
          })(),
        })),
      undersized: Array.from(document.querySelectorAll("button, [role=button], [role=menuitem]"))
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return (
            rect.width > 0 &&
            rect.height > 0 &&
            style.visibility !== "hidden" &&
            (rect.width < 44 || rect.height < 44)
          );
        })
        .map((element) => ({
          label: element.getAttribute("aria-label") || element.textContent?.trim().slice(0, 50),
          box: (() => {
            const r = element.getBoundingClientRect();
            return [r.width, r.height];
          })(),
        })),
    };
  });
  expect(result.documentWidth, "page must not scroll horizontally").toBeLessThanOrEqual(width);
  expect(result.bodyWidth, "body must not scroll horizontally").toBeLessThanOrEqual(width);
  expect(result.offscreen, "visible controls must remain reachable in the viewport").toEqual([]);
  if (width <= 1023) expect(result.undersized, "touch controls must be at least 44px").toEqual([]);
}

test.describe("chat menus and touch states", () => {
  test.skip(
    ({ browserName }) => browserName !== "chromium",
    "Touch-state geometry is audited in Chromium."
  );
  test.setTimeout(120_000);

  test("composer action menus remain usable at every required viewport", async ({ page }) => {
    await installChatFixtures(page);
    await mkdir(screenshots, { recursive: true });

    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto("/chat", { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();

      const addContext = page.getByRole("button", { name: "Add context" });
      await addContext.click();
      await expect(addContext).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByRole("button", { name: /Images and files/i })).toBeVisible();
      await expect(page.getByRole("button", { name: /Commands/i })).toBeVisible();
      await expectSurfaceInsideViewport(page, viewport.width);
      await page.screenshot({
        path: path.join(screenshots, `chat-add-context-${viewport.name}.png`),
        animations: "disabled",
      });
      await page.mouse.click(viewport.width - 4, 4);
      await expect(addContext).toHaveAttribute("aria-expanded", "false");
      await page.goto("/chat", { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();

      const modelSelector = page.getByRole("button", { name: /^Select model\./ });
      await modelSelector.click();
      await expect(modelSelector).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByRole("button", { name: /More models/i })).toBeVisible();
      await expectSurfaceInsideViewport(page, viewport.width);
      await page.screenshot({
        path: path.join(screenshots, `chat-model-menu-${viewport.name}.png`),
        animations: "disabled",
      });
      await page.mouse.click(viewport.width - 4, 4);
      await expect(modelSelector).toHaveAttribute("aria-expanded", "false");
    }
  });

  test("chat history actions remain visible to touch users on tablet widths", async ({ page }) => {
    await installChatFixtures(page, true);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setEmulatedMedia", {
      features: [
        { name: "hover", value: "none" },
        { name: "pointer", value: "coarse" },
      ],
    });
    await page.setViewportSize({ width: 768, height: 900 });
    await page.goto("/chat", { waitUntil: "domcontentloaded" });
    const conversation = page.getByRole("group", {
      name: "Conversation: Older project planning chat",
    });
    await expect(conversation).toBeVisible();
    const moreOptions = conversation.getByRole("button", { name: "More options" });
    await expect(moreOptions).toBeVisible();
    expect(
      await moreOptions.evaluate((button) => getComputedStyle(button.parentElement!).opacity)
    ).toBe("1");
    await moreOptions.click();
    await expect(page.getByText("Rename", { exact: true })).toBeVisible();
    await expectSurfaceInsideViewport(page, 768);
  });

  test("attached image preview is full-screen, scroll-safe, and dismissible on phones", async ({
    page,
  }) => {
    await installChatFixtures(page);
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3S8AAAAASUVORK5CYII=",
      "base64"
    );
    for (const viewport of viewports.slice(0, 3)) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto("/chat", { waitUntil: "domcontentloaded" });
      await page.locator('input[type="file"]').first().setInputFiles({
        name: "mobile-receipt.png",
        mimeType: "image/png",
        buffer: png,
      });
      const previewButton = page.getByRole("button", { name: "Preview mobile-receipt.png" });
      await expect(previewButton).toBeVisible();
      await previewButton.click();
      const dialog = page.getByRole("dialog", { name: "mobile-receipt.png" });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("img")).toBeVisible();
      await expectSurfaceInsideViewport(page, viewport.width);
      await page.screenshot({
        path: path.join(screenshots, `chat-image-preview-${viewport.name}.png`),
        animations: "disabled",
      });
      await dialog.getByRole("button", { name: "Close image preview" }).click();
      await expect(dialog).toHaveCount(0);
    }
  });
});
