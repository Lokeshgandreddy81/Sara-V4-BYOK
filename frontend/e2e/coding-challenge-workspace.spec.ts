import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { openSara } from "./fakeSara";

const challenge = {
  id: "two-sum-workspace",
  title: "Two Sum",
  prompt:
    "Given an array of integers nums and an integer target, return indices of the two numbers that add up to target.",
  language: "javascript",
  starterCode: "function twoSum(nums, target) {\n  // Your code here\n}",
  testCases: [
    {
      id: "public-pair",
      name: "basic pair",
      assertionCode: "assertEqual(twoSum([2, 7], 9), [0, 1]);",
    },
  ],
  hiddenTestCount: 1,
  hints: ["Track the values you have already seen."],
  solutionRevealed: false,
  referenceSolution: "function twoSum(nums, target) { return []; }",
  createdAt: 1_700_000_000_000,
};

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

async function focusEdgeControl(
  region: import("@playwright/test").Locator,
  edge: "first" | "last"
): Promise<boolean> {
  return region.evaluate(
    (el, { selector, which }) => {
      const controls = Array.from(el.querySelectorAll<HTMLElement>(selector)).filter(
        (element) => element.tabIndex >= 0 && element.getClientRects().length > 0
      );
      const target = which === "first" ? controls[0] : controls.at(-1);
      target?.focus();
      return Boolean(target && document.activeElement === target);
    },
    { selector: FOCUSABLE_SELECTOR, which: edge }
  );
}

async function expectActiveIn(page: import("@playwright/test").Page, selector: string) {
  expect(
    await page.evaluate((sel) => Boolean(document.activeElement?.closest(sel)), selector),
    `expected activeElement to be inside ${selector}`
  ).toBe(true);
}

async function expectSaraToFollowWorkspaceInTabOrder(
  page: import("@playwright/test").Page,
  mode: "wide" | "medium",
  browserName: string
) {
  const problem = page.getByRole("region", { name: "Problem" });
  const code = page.getByRole("region", { name: "Code" });
  const sara = page.getByRole("region", { name: "Sara chat" });

  // DOM order must always match visual order: Problem -> (Code) -> Sara.
  const domOrderOk = await page.evaluate((checkCode) => {
    const p = document.getElementById("coding-workspace-problem");
    const c = document.getElementById("coding-workspace-code");
    const s = document.getElementById("coding-workspace-sara");
    if (!p || !s) return false;
    if (checkCode) {
      if (!c) return false;
      return (
        Boolean(p.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        Boolean(c.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING)
      );
    }
    return Boolean(p.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING);
  }, mode === "wide");
  expect(domOrderOk).toBe(true);

  if (browserName === "chromium") {
    // Full forward chain: Problem -> (Code on wide) -> Sara.
    expect(await focusEdgeControl(problem, "last")).toBe(true);
    await page.keyboard.press("Tab");
    await expectActiveIn(
      page,
      mode === "wide" ? "#coding-workspace-code" : "#coding-workspace-sara"
    );

    if (mode === "wide") {
      expect(await focusEdgeControl(code, "last")).toBe(true);
      await page.keyboard.press("Tab");
      await expectActiveIn(page, "#coding-workspace-sara");
    }

    // Full reverse chain: Sara -> (Code on wide) -> Problem.
    expect(await focusEdgeControl(sara, "first")).toBe(true);
    await page.keyboard.press("Shift+Tab");
    await expectActiveIn(
      page,
      mode === "wide" ? "#coding-workspace-code" : "#coding-workspace-problem"
    );
  }

  // Wrap boundary: Sara's last control does not loop back into Problem or Code.
  expect(await focusEdgeControl(sara, "last")).toBe(true);
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(() =>
      Boolean(document.activeElement?.closest("#coding-workspace-problem, #coding-workspace-code"))
    )
  ).toBe(false);

  expect(await focusEdgeControl(problem, "first")).toBe(true);
  await page.keyboard.press("Shift+Tab");
  expect(
    await page.evaluate(() => Boolean(document.activeElement?.closest("#coding-workspace-sara")))
  ).toBe(false);
}

async function seedColorTheme(page: import("@playwright/test").Page, themeId: string) {
  await page.addInitScript((id) => {
    localStorage.setItem("sara_color_theme_v1", id);
  }, themeId);
}

test("opens a coding challenge in a wide Problem / Code / Sara workspace", async ({
  page,
  browserName,
}) => {
  await seedColorTheme(page, "total-default");
  await page.setViewportSize({ width: 1600, height: 960 });
  const sara = await openSara(page, {
    providers: ["anthropic"],
    done: () => ({ coding: { mode: "coding", challenge } }),
  });

  await sara.ask("Give me a coding challenge.");
  await expect(sara.log.getByTestId("coding-challenge-session")).toBeVisible();
  await sara.log.getByTestId("dock-coding-lab-button").click();

  const split = page.locator(".chat-preview-split");
  await expect(split).toHaveAttribute("data-coding-workspace-active", "true");
  await expect(split).toHaveCSS("display", "grid");
  const problem = page.getByRole("region", { name: "Problem" });
  const code = page.getByRole("region", { name: "Code" });
  const chat = page.getByRole("region", { name: "Sara chat" });
  await expect(problem).toBeVisible();
  await expect(code).toBeVisible();
  await expect(chat).toBeVisible();
  await expect(page.getByTestId("docked-lab-panel")).toHaveAttribute(
    "data-target-id",
    challenge.id
  );
  // Wide mode integrates Close into the Code header and suppresses the redundant top strip and Open button.
  await expect(page.locator("[data-coding-lab-panel-header='true']")).toBeHidden();
  await expect(page.getByTestId("docked-lab-close-wide")).toBeVisible();
  await expect(sara.log.getByTestId("dock-coding-lab-button")).toBeHidden();
  await expect(page.getByTestId("coding-workspace-sections")).toHaveCount(1);
  await expect(page.getByTestId("coding-editor-textarea")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Two Sum", exact: true })).toHaveCount(1);
  await expect(code.locator('label[for="coding-editor-two-sum-workspace"]')).toHaveClass(/sr-only/);
  await expect(problem).toHaveCSS("overflow-y", "auto");
  await expect(code).toHaveCSS("overflow-y", "auto");

  const [problemBox, codeBox, chatBox, editorBox] = await Promise.all([
    problem.boundingBox(),
    code.boundingBox(),
    chat.boundingBox(),
    page.getByTestId("coding-editor-textarea").boundingBox(),
  ]);
  expect(problemBox).not.toBeNull();
  expect(codeBox).not.toBeNull();
  expect(chatBox).not.toBeNull();
  expect(editorBox).not.toBeNull();
  expect(problemBox!.x).toBeLessThan(codeBox!.x);
  expect(codeBox!.x).toBeLessThan(chatBox!.x);
  // Panes fill the full split height without collapsing.
  expect(problemBox!.height).toBeGreaterThan(chatBox!.height * 0.95);
  expect(codeBox!.height).toBeGreaterThan(chatBox!.height * 0.95);
  expect(editorBox!.width).toBeGreaterThan(codeBox!.width * 0.85);
  expect(editorBox!.height).toBeGreaterThanOrEqual(600);
  expect(editorBox!.height).toBeGreaterThan(codeBox!.height * 0.65);

  const cwd = process.cwd();
  const repoRoot = path.basename(cwd) === "frontend" ? path.resolve(cwd, "..") : cwd;
  const captures = path.join(repoRoot, "specs/coding-challenge-workspace/assets");
  mkdirSync(captures, { recursive: true });
  await page.screenshot({
    path: path.join(captures, "three-pane-wide-light.png"),
    scale: "css",
    animations: "disabled",
  });

  await expectSaraToFollowWorkspaceInTabOrder(page, "wide", browserName);
  await page.getByTestId("docked-lab-close-wide").click();
  await expect(page.getByTestId("docked-lab-panel")).toBeHidden();
  await expect(sara.log.getByTestId("dock-coding-lab-button")).toBeFocused();
});

test("adapts pane controls to the measured canvas at phone, tablet, and desktop widths", async ({
  page,
  browserName,
}) => {
  await seedColorTheme(page, "total-default");
  await page.setViewportSize({ width: 375, height: 900 });
  const sara = await openSara(page, {
    providers: ["anthropic"],
    done: () => ({ coding: { mode: "coding", challenge } }),
  });
  await sara.ask("Give me a coding challenge.");
  await expect(sara.log.getByTestId("coding-challenge-session")).toBeVisible();
  const openTrigger = sara.log.getByTestId("dock-coding-lab-button");
  await expect(openTrigger).toBeVisible();
  await openTrigger.scrollIntoViewIfNeeded();
  await openTrigger.click();

  const canvas = page.getByRole("main", { name: "Chat canvas" });
  const split = page.locator(".chat-preview-split");
  await expect(split).toHaveAttribute("data-coding-workspace-active", "true");
  const narrowControls = page.locator(
    '[data-testid="coding-workspace-pane-controls"][data-show-sara="true"]'
  );
  const mediumControls = page.locator(
    '[data-testid="coding-workspace-pane-controls"][data-show-sara="false"]'
  );
  const cwd = process.cwd();
  const repoRoot = path.basename(cwd) === "frontend" ? path.resolve(cwd, "..") : cwd;
  const captures = path.join(repoRoot, "specs/coding-challenge-workspace/assets");
  mkdirSync(captures, { recursive: true });

  for (const viewportWidth of [320, 375, 640, 768, 1024, 1280, 1440]) {
    await test.step(`viewport ${viewportWidth}px`, async () => {
      await page.setViewportSize({ width: viewportWidth, height: 900 });
      const canvasWidth = await canvas.evaluate((element) => element.clientWidth);
      expect(canvasWidth).toBeGreaterThan(0);
      await expect.poll(() => canvas.evaluate((element) => element.clientWidth)).toBe(canvasWidth);

      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        `page should not scroll horizontally at ${viewportWidth}px`
      ).toBe(true);

      if (canvasWidth < 900) {
        await expect(narrowControls).toBeVisible();
        await expect(mediumControls).toBeHidden();
        await expect(page.getByRole("region", { name: "Problem" })).toBeVisible();
        await expect(page.getByRole("region", { name: "Code" })).toBeHidden();
        await expect(page.getByRole("heading", { name: "Two Sum", exact: true })).toHaveCount(1);
        await expect(page.locator("[data-coding-lab-panel-header='true']")).toBeHidden();
      } else if (canvasWidth < 1280) {
        await expect(mediumControls).toBeVisible();
        await expect(narrowControls).toBeHidden();
        await expect(page.getByRole("region", { name: "Problem" })).toBeVisible();
        await expect(page.getByRole("region", { name: "Code" })).toBeHidden();
        await expect(page.getByRole("region", { name: "Sara chat" })).toBeVisible();
        await expect(page.getByRole("heading", { name: "Two Sum", exact: true })).toHaveCount(1);
        await expect(page.locator("[data-coding-lab-panel-header='true']")).toBeHidden();
        const [problemBox, chatBox] = await Promise.all([
          page.getByRole("region", { name: "Problem" }).boundingBox(),
          page.getByRole("region", { name: "Sara chat" }).boundingBox(),
        ]);
        expect(problemBox!.height).toBeGreaterThan(chatBox!.height * 0.95);
        if (viewportWidth === 1024) {
          await expect(page.getByRole("button", { name: /Jump to latest message/i })).toBeHidden();
          await expect(
            page.getByRole("button", { name: /Jump to latest message/i })
          ).toBeHidden();
          await page.screenshot({
            path: path.join(captures, "two-pane-medium-light.png"),
            scale: "css",
            animations: "disabled",
          });
          await expectSaraToFollowWorkspaceInTabOrder(page, "medium", browserName);
        }
      } else {
        await expect(page.getByTestId("coding-workspace-controls-shell")).toBeHidden();
        await expect(page.getByRole("region", { name: "Problem" })).toBeVisible();
        await expect(page.getByRole("region", { name: "Code" })).toBeVisible();
        await expect(page.getByRole("region", { name: "Sara chat" })).toBeVisible();
      }

      if (viewportWidth === 320) {
        const backdrop = split.locator("[data-coding-workspace-backdrop='true']");
        await expect(backdrop).toBeHidden();
        const codeButton = narrowControls.getByRole("button", { name: "Show Code pane" });
        await codeButton.focus();
        await expect(codeButton).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(page.getByRole("region", { name: "Code" })).toBeVisible();
        await expect(page.getByRole("region", { name: "Problem" })).toBeHidden();
        await expect(page.getByRole("region", { name: "Code" })).toBeFocused();

        const saraButton = narrowControls.getByRole("button", { name: "Show Sara pane" });
        await saraButton.focus();
        await page.keyboard.press("Space");
        await expect(page.getByRole("region", { name: "Sara chat" })).toBeVisible();
        await expect(page.getByTestId("docked-lab-panel")).toBeHidden();

        await page.setViewportSize({ width: 1024, height: 900 });
        const mediumCanvasWidth = await canvas.evaluate((element) => element.clientWidth);
        expect(mediumCanvasWidth).toBeGreaterThanOrEqual(900);
        expect(mediumCanvasWidth).toBeLessThan(1280);
        await expect(mediumControls).toBeVisible();
        await expect(split).toHaveAttribute("data-coding-workspace-pane", "problem");
        await expect(
          mediumControls.getByRole("button", { name: "Show Problem pane" })
        ).toHaveAttribute("aria-pressed", "true");
        await expect(
          mediumControls.getByRole("button", { name: "Close coding workspace" })
        ).toBeVisible();
        await expect(page.getByRole("region", { name: "Problem" })).toBeVisible();
        await expect(page.getByRole("region", { name: "Sara chat" })).toBeVisible();
        await page.setViewportSize({ width: 320, height: 900 });
        await expect(narrowControls).toBeVisible();
        await narrowControls.getByRole("button", { name: "Close coding workspace" }).click();
        await expect(page.getByTestId("docked-lab-panel")).toBeHidden();
        await expect(sara.log.getByTestId("dock-coding-lab-button")).toBeFocused();
        await sara.log.getByTestId("dock-coding-lab-button").click();
      }

      if (viewportWidth === 375) {
        await page.screenshot({
          path: path.join(captures, "single-pane-narrow-light.png"),
          scale: "css",
          animations: "disabled",
        });
      }
    });
  }
});

test("renders dark-mode coding workspace cleanly across wide, medium, and narrow widths", async ({
  page,
  browser,
}) => {
  await seedColorTheme(page, "gemini-dark");
  await page.setViewportSize({ width: 1600, height: 960 });
  const sara = await openSara(page, {
    providers: ["anthropic"],
    done: () => ({ coding: { mode: "coding", challenge } }),
  });
  await sara.ask("Give me a coding challenge.");
  await expect(sara.log.getByTestId("coding-challenge-session")).toBeVisible();
  await sara.log.getByTestId("dock-coding-lab-button").click();

  const split = page.locator(".chat-preview-split");
  await expect(page.locator("html")).toHaveAttribute("data-color-theme", "gemini-dark");
  await expect(page.locator("html")).toHaveAttribute("data-color-scheme", "dark");
  await expect(split).toHaveAttribute("data-coding-workspace-active", "true");
  await expect(page.getByText("Answer 1.", { exact: true })).toBeVisible();

  const cwd = process.cwd();
  const repoRoot = path.basename(cwd) === "frontend" ? path.resolve(cwd, "..") : cwd;
  const captures = path.join(repoRoot, "specs/coding-challenge-workspace/assets");
  mkdirSync(captures, { recursive: true });

  await page.screenshot({
    path: path.join(captures, "three-pane-wide-dark.png"),
    scale: "css",
    animations: "disabled",
  });

  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(page.getByTestId("coding-workspace-pane-controls").first()).toBeVisible();
  await expect(page.getByText("Answer 1.", { exact: true })).toBeVisible();
  await page.screenshot({
    path: path.join(captures, "two-pane-medium-dark.png"),
    scale: "css",
    animations: "disabled",
  });

  // Open a fresh mobile context so the desktop sidebar is not left expanded across resize.
  const narrowContext = await browser.newContext({ viewport: { width: 375, height: 900 } });
  try {
    const narrowPage = await narrowContext.newPage();
    await seedColorTheme(narrowPage, "gemini-dark");
    const narrowSara = await openSara(narrowPage, {
      providers: ["anthropic"],
      done: () => ({ coding: { mode: "coding", challenge } }),
    });
    await narrowSara.ask("Give me a coding challenge.");
    await expect(narrowSara.log.getByTestId("coding-challenge-session")).toBeVisible();
    const trigger = narrowSara.log.getByTestId("dock-coding-lab-button");
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();
    await expect(narrowPage.locator("html")).toHaveAttribute("data-color-theme", "gemini-dark");
    await expect(narrowPage.locator(".chat-preview-split")).toHaveAttribute(
      "data-coding-workspace-active",
      "true"
    );
    await expect(narrowPage.getByRole("region", { name: "Problem" })).toBeVisible();
    await narrowPage.screenshot({
      path: path.join(captures, "single-pane-narrow-dark.png"),
      scale: "css",
      animations: "disabled",
    });
  } finally {
    await narrowContext.close();
  }
});
