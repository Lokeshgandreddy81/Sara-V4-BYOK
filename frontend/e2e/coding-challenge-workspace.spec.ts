import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { openSara } from "./fakeSara";

const challenge = {
  id: "two-sum-workspace",
  title: "Two Sum",
  prompt: [
    "Given an array of integers `nums` and an integer `target`, return indices of the two numbers such that they add up to `target`.",
    "",
    "You may assume that each input would have **exactly one solution**, and you may not use the same element twice.",
    "",
    "### Example 1:",
    "```javascript",
    "twoSum([2, 7, 11, 15], 9); // returns [0, 1] (since nums[0] + nums[1] == 2 + 7 == 9)",
    "```",
    "",
    "### Constraints:",
    "- `2 <= nums.length <= 10^4`",
    "- `-10^9 <= nums[i] <= 10^9`",
    "- Only one valid answer exists.",
  ].join("\n"),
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
  topic: "Hash Table",
  hints: [
    "Track the values you have already seen in a hash map.",
    "For each element, look up `target - nums[i]` before inserting the current value.",
  ],
  solutionRevealed: false,
  pythonAutoGradeable: true,
  referenceSolution: [
    "### Solution Explanation",
    "",
    "Since we want **linear lookup**, use a hash map to store each seen value's index:",
    "",
    "- Compute `complement = target - nums[i]` for each element.",
    "- If `complement` is already stored, return `[seen[complement], i]`.",
    "",
    "This approach runs in $O(n)$ time and uses $O(n)$ extra space.",
    "",
    "### JavaScript Solution:",
    "",
    "```javascript",
    "function twoSum(nums, target) {",
    "  const seen = new Map();",
    "  for (let i = 0; i < nums.length; i++) {",
    "    const complement = target - nums[i];",
    "    if (seen.has(complement)) return [seen.get(complement), i];",
    "    seen.set(nums[i], i);",
    "  }",
    "  return [];",
    "}",
    "```",
  ].join("\n"),
  referenceSolutions: {
    python: [
      "class Solution:",
      "    def twoSum(self, nums: list[int], target: int) -> list[int]:",
      "        seen: dict[int, int] = {}",
      "        for i, num in enumerate(nums):",
      "            complement = target - num",
      "            if complement in seen:",
      "                return [seen[complement], i]",
      "            seen[num] = i",
      "        return []",
    ].join("\n"),
    cpp: [
      "class Solution {",
      "public:",
      "    vector<int> twoSum(vector<int>& nums, int target) {",
      "        unordered_map<int, int> seen;",
      "        for (int i = 0; i < (int)nums.size(); ++i) {",
      "            int complement = target - nums[i];",
      "            if (seen.count(complement)) return {seen[complement], i};",
      "            seen[nums[i]] = i;",
      "        }",
      "        return {};",
      "    }",
      "};",
    ].join("\n"),
    c: [
      "int* twoSum(int* nums, int numsSize, int target, int* returnSize) {",
      "    for (int i = 0; i < numsSize; i++) {",
      "        for (int j = i + 1; j < numsSize; j++) {",
      "            if (nums[i] + nums[j] == target) {",
      "                int* res = (int*)malloc(2 * sizeof(int));",
      "                res[0] = i; res[1] = j; *returnSize = 2;",
      "                return res;",
      "            }",
      "        }",
      "    }",
      "    *returnSize = 0;",
      "    return NULL;",
      "}",
    ].join("\n"),
    java: [
      "class Solution {",
      "    public int[] twoSum(int[] nums, int target) {",
      "        Map<Integer, Integer> seen = new HashMap<>();",
      "        for (int i = 0; i < nums.length; i++) {",
      "            int complement = target - nums[i];",
      "            if (seen.containsKey(complement)) {",
      "                return new int[] { seen.get(complement), i };",
      "            }",
      "            seen.put(nums[i], i);",
      "        }",
      "        return new int[0];",
      "    }",
      "}",
    ].join("\n"),
    javascript: [
      "function twoSum(nums, target) {",
      "  const seen = new Map();",
      "  for (let i = 0; i < nums.length; i++) {",
      "    const complement = target - nums[i];",
      "    if (seen.has(complement)) return [seen.get(complement), i];",
      "    seen.set(nums[i], i);",
      "  }",
      "  return [];",
      "}",
    ].join("\n"),
    typescript: [
      "function twoSum(nums: number[], target: number): number[] {",
      "  const seen = new Map<number, number>();",
      "  for (let i = 0; i < nums.length; i++) {",
      "    const complement = target - nums[i];",
      "    if (seen.has(complement)) return [seen.get(complement)!, i];",
      "    seen.set(nums[i], i);",
      "  }",
      "  return [];",
      "}",
    ].join("\n"),
  },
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
    // Full forward chain: Problem -> (Problem|Code splitter -> Code -> Code|Sara splitter on wide) -> Sara.
    expect(await focusEdgeControl(problem, "last")).toBe(true);
    await page.keyboard.press("Tab");
    if (mode === "wide") {
      await expectActiveIn(page, '[data-testid="coding-splitter-problem-code"]');
      await page.keyboard.press("Tab");
      await expectActiveIn(page, "#coding-workspace-code");

      expect(await focusEdgeControl(code, "last")).toBe(true);
      await page.keyboard.press("Tab");
      await expectActiveIn(page, '[data-testid="coding-splitter-code-sara"]');
      await page.keyboard.press("Tab");
      await expectActiveIn(page, "#coding-workspace-sara");
    } else {
      await expectActiveIn(page, "#coding-workspace-sara");
    }

    // Full reverse chain: Sara -> (Code|Sara splitter -> Code on wide) -> Problem.
    expect(await focusEdgeControl(sara, "first")).toBe(true);
    await page.keyboard.press("Shift+Tab");
    if (mode === "wide") {
      await expectActiveIn(page, '[data-testid="coding-splitter-code-sara"]');
      await page.keyboard.press("Shift+Tab");
      await expectActiveIn(page, "#coding-workspace-code");
    } else {
      await expectActiveIn(page, "#coding-workspace-problem");
    }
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
  await expect(page.locator(".chat-preview-split")).toHaveAttribute(
    "data-coding-workspace-active",
    "true"
  );

  const split = page.locator(".chat-preview-split");
  await expect(split).toHaveAttribute("data-coding-workspace-active", "true");
  await expect(page.locator(".chat-main-header")).toHaveCount(0);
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
  // Wide mode hides the global chat navbar so Problem / Code / Sara start cleanly at the top,
  // integrates Close into the Code header, and suppresses the redundant top strip and Open button.
  await expect(page.locator(".chat-main-header")).toHaveCount(0);
  await expect(page.locator("[data-coding-lab-panel-header='true']")).toBeHidden();
  await expect(page.getByTestId("docked-lab-close-wide")).toBeVisible();
  await expect(page.getByTestId("coding-card-hidden-count")).toHaveCount(0);
  await expect(sara.log.getByTestId("dock-coding-lab-button")).toBeHidden();
  await expect(page.getByTestId("coding-workspace-sections")).toHaveCount(1);
  await expect(page.getByTestId("coding-editor-textarea")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Two Sum", exact: true })).toHaveCount(1);
  await expect(code.locator('label[for="coding-editor-two-sum-workspace"]')).toHaveClass(/sr-only/);
  await expect(problem).toHaveCSS("overflow-y", "auto");
  await expect(code).toHaveCSS("overflow-y", "auto");

  // Wait for lazy CodeMirror 6 editor to mount before measuring/capturing.
  const editorShell = page.locator('[data-coding-editor-engine="codemirror6"]');
  await expect(editorShell).toBeVisible();
  const [problemBox, codeBox, chatBox, editorBox] = await Promise.all([
    problem.boundingBox(),
    code.boundingBox(),
    chat.boundingBox(),
    editorShell.boundingBox(),
  ]);
  expect(problemBox).not.toBeNull();
  expect(codeBox).not.toBeNull();
  expect(chatBox).not.toBeNull();
  expect(editorBox).not.toBeNull();
  expect(problemBox!.x).toBeLessThan(codeBox!.x);
  expect(codeBox!.x).toBeLessThan(chatBox!.x);
  await expect(page.getByTestId("coding-problem-examples")).toBeVisible();
  await expect(page.getByTestId("coding-problem-examples")).toContainText("Input:");
  await expect(page.getByTestId("coding-problem-examples")).toContainText("Output:");
  await expect(page.getByTestId("coding-problem-tab-description")).toBeVisible();
  await expect(page.getByTestId("coding-problem-tab-solution")).toBeVisible();
  await expect(page.getByTestId("coding-problem-tab-submissions")).toBeVisible();
  await expect(page.getByTestId("coding-bottom-tray")).toBeVisible();
  await expect(page.getByTestId("coding-tray-tab-testcase")).toBeVisible();
  await expect(page.getByTestId("coding-tray-tab-result")).toBeVisible();
  await expect(page.getByTestId("coding-tray-tab-solution")).toHaveCount(0);
  await expect(page.getByTestId("coding-undo-button")).toBeVisible();
  await expect(page.getByTestId("coding-redo-button")).toBeVisible();
  await expect(page.getByTestId("coding-search-button")).toBeVisible();
  await expect(page.getByTestId("coding-format-button")).toBeVisible();
  await expect(page.getByTestId("coding-settings-button")).toBeVisible();
  await expect(page.getByTestId("coding-maximize-button")).toBeVisible();
  await expect(page.getByTestId("coding-run-button")).toBeVisible();
  await expect(page.getByTestId("coding-submit-button")).toBeVisible();
  await expect(page.getByTestId("coding-editor-statusbar")).toContainText("Ln 1, Col 1");
  await expect(page.getByTestId("coding-editor-statusbar")).toContainText("Spaces: 2");
  await expect(page.getByTestId("coding-splitter-problem-code")).toBeVisible();
  await expect(page.getByTestId("coding-splitter-code-sara")).toBeVisible();
  await expect(page.getByTestId("coding-tray-resizer")).toBeVisible();
  // Panes fill the full split height from the very top edge without collapsing.
  expect(problemBox!.y).toBeLessThan(24);
  expect(codeBox!.y).toBeLessThan(24);
  expect(chatBox!.y).toBeLessThan(24);
  expect(problemBox!.height).toBeGreaterThan(chatBox!.height * 0.95);
  expect(codeBox!.height).toBeGreaterThan(chatBox!.height * 0.95);
  expect(editorBox!.width).toBeGreaterThan(codeBox!.width * 0.85);
  expect(editorBox!.height).toBeGreaterThanOrEqual(500);
  expect(editorBox!.height).toBeGreaterThan(codeBox!.height * 0.55);

  const cwd = process.cwd();
  const repoRoot = path.basename(cwd) === "frontend" ? path.resolve(cwd, "..") : cwd;
  const captures = path.join(repoRoot, "specs/coding-challenge-workspace/assets");
  mkdirSync(captures, { recursive: true });
  await page.screenshot({
    path: path.join(captures, "three-pane-wide-light.png"),
    scale: "css",
    animations: "disabled",
  });

  // Verify Editor Settings popover changes Spaces live and Maximize toggles split cleanly.
  await page.getByTestId("coding-settings-button").click();
  await expect(page.getByTestId("coding-settings-popover")).toBeVisible();
  await page.getByTestId("coding-setting-tab-4").click();
  await expect(page.getByTestId("coding-editor-statusbar")).toContainText("Spaces: 4");
  await page.getByTestId("coding-setting-tab-auto").click();
  await expect(page.getByTestId("coding-editor-statusbar")).toContainText("Spaces: 2");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("coding-settings-popover")).toBeHidden();

  // Keyboard resize horizontal bottom tray and vertical splitter.
  const initialTrayBox = await page.getByTestId("coding-bottom-tray").boundingBox();
  await page.getByTestId("coding-tray-resizer").focus();
  await page.keyboard.press("ArrowUp");
  const tallerTrayBox = await page.getByTestId("coding-bottom-tray").boundingBox();
  expect(tallerTrayBox!.height).toBeGreaterThan(initialTrayBox!.height + 10);
  await page.keyboard.press("ArrowDown");

  await page.getByTestId("coding-maximize-button").click();
  await expect(split).toHaveAttribute("data-coding-code-maximized", "true");
  await expect(problem).toBeHidden();
  await expect(chat).toBeHidden();
  await page.getByTestId("coding-maximize-button").click();
  await expect(split).toHaveAttribute("data-coding-code-maximized", "false");
  await expect(problem).toBeVisible();
  await expect(chat).toBeVisible();

  await expectSaraToFollowWorkspaceInTabOrder(page, "wide", browserName);
  await page.getByTestId("docked-lab-close-wide").click();
  await expect(page.getByTestId("docked-lab-panel")).toBeHidden();
  await expect(page.locator(".chat-main-header")).toBeVisible();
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
  await expect(page.locator(".chat-main-header")).toHaveCount(0);
  const narrowControls = page.locator(
    '[data-testid="coding-workspace-pane-controls"][data-show-sara="true"]'
  );
  await expect(narrowControls.getByTestId("coding-workspace-open-sidebar")).toBeVisible();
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
      // Allow any sidebar collapse/expand transition to settle before measuring the canvas width.
      let previousWidth = -1;
      await expect
        .poll(async () => {
          const current = await canvas.evaluate((element) => element.clientWidth);
          const settled = current > 0 && current === previousWidth;
          previousWidth = current;
          return settled;
        })
        .toBe(true);
      const canvasWidth = await canvas.evaluate((element) => element.clientWidth);
      expect(canvasWidth).toBeGreaterThan(0);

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
          await expect(page.getByRole("button", { name: /Jump to latest message/i })).toBeHidden();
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
        await expect(page.locator(".chat-preview-split")).toHaveAttribute(
          "data-coding-workspace-active",
          "true"
        );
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
  await expect(page.locator(".chat-preview-split")).toHaveAttribute(
    "data-coding-workspace-active",
    "true"
  );

  const split = page.locator(".chat-preview-split");
  await expect(page.locator("html")).toHaveAttribute("data-color-theme", "gemini-dark");
  await expect(page.locator("html")).toHaveAttribute("data-color-scheme", "dark");
  await expect(split).toHaveAttribute("data-coding-workspace-active", "true");
  await expect(page.locator(".chat-main-header")).toHaveCount(0);
  await expect(page.getByText("Answer 1.", { exact: true })).toBeVisible();
  await expect(page.locator('[data-coding-editor-engine="codemirror6"]')).toBeVisible();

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
  await page.getByRole("button", { name: "Show Code pane" }).click();
  await expect(page.locator('[data-coding-editor-engine="codemirror6"]')).toBeVisible();
  await page.screenshot({
    path: path.join(captures, "code-editor-medium-dark.png"),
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
    await narrowPage.getByRole("button", { name: "Show Code pane" }).click();
    await expect(narrowPage.locator('[data-coding-editor-engine="codemirror6"]')).toBeVisible();
    await expect(narrowPage.getByTestId("coding-card-hidden-count")).toHaveCount(0);
    const langBox = await narrowPage.getByTestId("coding-card-language").boundingBox();
    const resetBox = await narrowPage.getByTestId("coding-reset-button").boundingBox();
    expect(langBox).not.toBeNull();
    expect(resetBox).not.toBeNull();
    expect(Math.abs(langBox!.height - resetBox!.height)).toBeLessThanOrEqual(2);
    expect(langBox!.height).toBeLessThanOrEqual(30);
    const trayBox = await narrowPage.getByTestId("coding-bottom-tray").boundingBox();
    const toggleBox = await narrowPage.getByTestId("coding-tray-toggle").boundingBox();
    expect(trayBox).not.toBeNull();
    expect(toggleBox).not.toBeNull();
    expect(toggleBox!.x + toggleBox!.width).toBeLessThanOrEqual(trayBox!.x + trayBox!.width + 1);
    for (const tabId of ["coding-tray-tab-testcase", "coding-tray-tab-result"]) {
      const box = await narrowPage.getByTestId(tabId).boundingBox();
      expect(box, `${tabId} should have boundingBox`).not.toBeNull();
      expect(box!.height, `${tabId} should stay single-line`).toBeLessThanOrEqual(32);
    }
    const caseBody = narrowPage.getByTestId("coding-testcase-card");
    await expect(caseBody).toBeVisible();
    await expect(caseBody).toContainText("Input:");
    await expect(caseBody).toContainText("Output:");
    expect(
      await caseBody.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      "Case 1 assertion should not clip horizontally on 375px"
    ).toBe(true);
    await narrowPage.screenshot({
      path: path.join(captures, "code-editor-narrow-dark.png"),
      scale: "css",
      animations: "disabled",
    });
    await narrowPage.getByTestId("coding-tray-tab-result").click();
    await expect(narrowPage.getByTestId("coding-result-panel")).toBeVisible();
    await narrowPage.getByTestId("coding-tray-tab-testcase").click();
  } finally {
    await narrowContext.close();
  }
});

test("supports CodeMirror 6 Python 4-space indentation, auto-close pairs, autocomplete, and Escape layering", async ({
  page,
}) => {
  await seedColorTheme(page, "gemini-dark");
  await page.setViewportSize({ width: 1600, height: 960 });
  const sara = await openSara(page, {
    providers: ["anthropic"],
    done: () => ({ coding: { mode: "coding", challenge } }),
  });
  await page.route("**/api/chat/coding/capabilities", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        liveLanguages: ["javascript", "typescript", "python", "cpp", "c", "java"],
        osSandboxAvailable: true,
      }),
    });
  });

  await sara.ask("Give me a coding challenge.");
  await expect(sara.log.getByTestId("coding-challenge-session")).toBeVisible();
  await sara.log.getByTestId("dock-coding-lab-button").click();
  await expect(page.locator(".chat-preview-split")).toHaveAttribute(
    "data-coding-workspace-active",
    "true"
  );

  const editorShell = page.locator('[data-coding-editor-engine="codemirror6"]');
  const editor = page.getByTestId("coding-editor-textarea");
  await expect(editorShell).toBeVisible();
  await expect(editorShell).toHaveAttribute("data-coding-editor-language", "javascript");

  // Reset, Undo, and Redo all start disabled until user edits.
  const resetBtn = page.getByTestId("coding-reset-button");
  await expect(resetBtn).toBeDisabled();
  await expect(page.getByTestId("coding-undo-button")).toBeDisabled();
  await expect(page.getByTestId("coding-redo-button")).toBeDisabled();

  // Switch to Python via dropdown: untouched starter stub converts automatically to Python def!
  await page.getByTestId("coding-card-language").click();
  await page.getByTestId("coding-lang-option-python").click();
  await expect(editorShell).toHaveAttribute("data-coding-editor-language", "python");
  await expect(editor).toContainText("def twoSum(nums, target):");
  await expect(page.getByTestId("coding-editor-statusbar")).toContainText("Spaces: 4");
  await expect(page.getByTestId("coding-run-button")).toBeVisible();
  await expect(page.getByTestId("coding-submit-button")).toHaveText("Submit");
  await expect(page.locator(`#coding-editor-hint-${challenge.id}`)).toContainText(
    "⌘/Ctrl+Enter runs"
  );

  // Search button opens custom borderless Find & Replace panel; Escape closes it without leaving indentation mode.
  await page.getByTestId("coding-search-button").click();
  await expect(page.locator(".cm-search")).toBeVisible();
  const findInput = page.locator('.cm-search input[name="search"]');
  await findInput.fill("two");
  await expect(page.locator(".cm-sara-search-count")).toContainText("1");
  const [findBox, replaceBox, selectBox, closeBox] = await Promise.all([
    page.locator(".cm-sara-search-field").nth(0).boundingBox(),
    page.locator(".cm-sara-search-field").nth(1).boundingBox(),
    page.locator('.cm-search button[name="select"]').boundingBox(),
    page.locator('.cm-search button[name="close"]').boundingBox(),
  ]);
  expect(findBox).not.toBeNull();
  expect(replaceBox).not.toBeNull();
  expect(selectBox).not.toBeNull();
  expect(closeBox).not.toBeNull();
  expect(Math.abs(findBox!.x - replaceBox!.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(findBox!.width - replaceBox!.width)).toBeLessThanOrEqual(1);
  expect(selectBox!.x + selectBox!.width).toBeLessThanOrEqual(closeBox!.x);
  expect(Math.abs(selectBox!.y - closeBox!.y)).toBeLessThanOrEqual(1);
  const searchCwd = process.cwd();
  const searchRepoRoot =
    path.basename(searchCwd) === "frontend" ? path.resolve(searchCwd, "..") : searchCwd;
  const searchCaptures = path.join(searchRepoRoot, "specs/coding-challenge-workspace/assets");
  mkdirSync(searchCaptures, { recursive: true });
  await page.screenshot({
    path: path.join(searchCaptures, "code-editor-search-dark.png"),
    scale: "css",
    animations: "disabled",
  });
  await page.keyboard.press("Escape");
  await expect(page.locator(".cm-search")).toBeHidden();
  await expect(page.getByTestId("coding-editor-statusbar")).toContainText("Spaces: 4");

  // Replace buffer with Python code matching the starter signature and verify Enter auto-indents 4 spaces after ':'.
  await editor.click();
  const selectAll = process.platform === "darwin" ? "Meta+a" : "Control+a";
  await page.keyboard.press(selectAll);
  await page.keyboard.press("Backspace");
  await page.keyboard.type("def twoSum(nums, target):");
  await page.keyboard.press("Enter");
  await page.keyboard.type("seen = {}");
  await page.keyboard.press("Enter");
  await page.keyboard.type("for i, val in enume");

  const tooltip = page.locator(".cm-tooltip-autocomplete");
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText("enumerate");
  await expect(tooltip).not.toContainText("for enumerate");
  await expect(page.getByTestId("coding-problem-examples")).toContainText("Input:");
  await expect(page.getByTestId("coding-problem-examples")).toContainText("Output:");
  await expect(page.getByTestId("coding-bottom-tray")).toContainText("Input:");
  await expect(page.getByTestId("coding-bottom-tray")).toContainText("Output:");
  await expect(page.getByTestId("coding-bottom-tray")).toContainText("Case 1");

  const cwd = process.cwd();
  const repoRoot = path.basename(cwd) === "frontend" ? path.resolve(cwd, "..") : cwd;
  const captures = path.join(repoRoot, "specs/coding-challenge-workspace/assets");
  mkdirSync(captures, { recursive: true });
  await page.screenshot({
    path: path.join(captures, "code-editor-python-autocomplete-dark.png"),
    scale: "css",
    animations: "disabled",
  });

  // First Escape closes autocomplete WITHOUT leaving indentation mode.
  await page.keyboard.press("Escape");
  await expect(tooltip).toBeHidden();

  // LeetCode Auto toggle turns autocomplete off (interview mode) and syncs with Settings.
  const autoToggle = page.getByTestId("coding-auto-toggle");
  await expect(autoToggle).toHaveAttribute("aria-pressed", "true");
  await autoToggle.click();
  await expect(autoToggle).toHaveAttribute("aria-pressed", "false");
  await editor.click();
  await page.keyboard.press("Control+Space");
  await expect(tooltip).toBeHidden();
  await page.getByTestId("coding-settings-button").click();
  await expect(page.getByTestId("coding-setting-autocomplete")).not.toBeChecked();
  await page.keyboard.press("Escape");
  await autoToggle.click();
  await expect(autoToggle).toHaveAttribute("aria-pressed", "true");
  await editor.click();
  await page.keyboard.press("Control+Space");
  await expect(tooltip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tooltip).toBeHidden();
  await expect(page.locator(`#coding-editor-hint-${challenge.id}`)).toContainText("Tab indents");

  // Re-open autocomplete with Ctrl+Space, accept with Tab.
  await page.keyboard.press("Control+Space");
  await expect(tooltip).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(editor).toContainText("enumerate");

  // Verify Python 4-space auto-indentation inside the editor buffer.
  const pythonLines = await editor.locator(".cm-line").allTextContents();
  expect(pythonLines[1]).toBe("    seen = {}");
  expect(pythonLines[2]).toBe("    for i, val in enumerate");

  // Second Escape (no popup open) toggles focus-navigation mode.
  await page.keyboard.press("Escape");
  await expect(page.locator(`#coding-editor-hint-${challenge.id}`)).toContainText(
    "Tab moves between controls"
  );

  // Reset starter code restores the active language's starter stub and re-disables the button.
  await expect(resetBtn).toBeEnabled();
  await resetBtn.click();
  await expect(editor).toContainText("def twoSum(nums, target):");
  await expect(resetBtn).toBeDisabled();

  // Verify JS auto-closing brackets and smart Enter inside braces.
  await page.getByTestId("coding-card-language").click();
  await page.getByTestId("coding-lang-option-javascript").click();
  await editor.click();
  await page.keyboard.press("Escape"); // back to indentation mode
  await expect(page.locator(`#coding-editor-hint-${challenge.id}`)).toContainText(
    "⌘/Ctrl+Enter runs"
  );
  await expect(page.getByTestId("coding-editor-statusbar")).toContainText("Spaces: 2");
  await page.keyboard.press(selectAll);
  await page.keyboard.press("Backspace");
  await page.keyboard.type("function f() {");
  await expect(editor).toContainText("function f() {}");
  await page.keyboard.press("Enter");
  const jsLines = await editor.locator(".cm-line").allTextContents();
  expect(jsLines.length).toBeGreaterThanOrEqual(3);
  expect(jsLines[1]).toMatch(/^ {2}/);
  await expect(page.getByTestId("coding-editor-statusbar")).toContainText("Ln 2, Col 3");

  // Add a custom testcase, run preview via /api/chat/coding/:id/run, and verify verdict + runtime UI.
  let capturedCustomAssertion = "";
  await page.route("**/api/chat/coding/*/run", async (route) => {
    const body = route.request().postDataJSON() as {
      customCases?: Array<{ assertionCode?: string }>;
    };
    capturedCustomAssertion = body.customCases?.[0]?.assertionCode ?? "";
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        challengeId: challenge.id,
        passed: true,
        passedCount: 2,
        totalCount: 2,
        testResult: {
          status: "passed",
          exitCode: 0,
          stdout: "",
          stderr: "",
          stdoutTruncated: false,
          stderrTruncated: false,
          durationMs: 4,
        },
        caseResults: [
          {
            id: "public-pair",
            name: "basic pair",
            passed: true,
            hidden: false,
            actual: "[0, 1]",
            expected: "[0, 1]",
            durationMs: 2,
          },
          {
            id: "custom-1",
            name: "Custom 1",
            passed: true,
            hidden: false,
            actual: "[0, 1]",
            expected: "[0, 1]",
            durationMs: 2,
          },
        ],
        diagnostics: [],
      }),
    });
  });
  // Verify Format button honors active Tab size, flashes feedback, and smart Tab inserts at caret.
  await page.getByTestId("coding-settings-button").click();
  await expect(page.getByTestId("coding-settings-popover")).toBeVisible();
  await page.screenshot({
    path: path.join(captures, "code-editor-settings-dark.png"),
    scale: "css",
    animations: "disabled",
  });
  await page.getByTestId("coding-setting-tab-4").click();
  await expect(page.getByTestId("coding-editor-statusbar")).toContainText("Spaces: 4");
  await page.keyboard.press("Escape");

  await editor.click();
  await page.keyboard.press(selectAll);
  await page.keyboard.press("Backspace");
  await page.keyboard.insertText("function twoSum(nums, target){return [];}");
  await page.getByTestId("coding-format-button").click();
  await expect(page.getByTestId("coding-format-button")).toHaveAttribute("title", "Formatted");
  const formattedFourLines = await editor.locator(".cm-line").allTextContents();
  expect(formattedFourLines).toEqual(["function twoSum(nums, target) {", "    return [];", "}"]);
  // Restore Auto (2 spaces in JS) and confirm Format re-indents back to 2 spaces.
  await page.getByTestId("coding-settings-button").click();
  await page.getByTestId("coding-setting-tab-auto").click();
  await page.keyboard.press("Escape");
  await page.getByTestId("coding-format-button").click();
  const formattedTwoLines = await editor.locator(".cm-line").allTextContents();
  expect(formattedTwoLines).toEqual(["function twoSum(nums, target) {", "  return [];", "}"]);
  // Smart Tab mid-line inserts to the next tab stop at the cursor (NOT column 0).
  // "function twoSum(nums, target) " is 30 chars (even) -> tabSize 2 inserts 2 spaces (3 total).
  await editor.locator(".cm-line").first().click();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Tab");
  expect((await editor.locator(".cm-line").first().textContent()) ?? "").toBe(
    "function twoSum(nums, target)   {"
  );
  // Shift+Tab outdents the indented line cleanly back toward column 0.
  await editor.locator(".cm-line").nth(1).click();
  await page.keyboard.press("Shift+Tab");
  expect((await editor.locator(".cm-line").nth(1).textContent()) ?? "").toBe("return [];");

  await editor.click();
  await page.keyboard.press(selectAll);
  await page.keyboard.press("Backspace");
  await page.keyboard.insertText(
    "function twoSum(nums, target) {\nconst seen = new Map();\nfor (let i = 0; i < nums.length; i++) {\nconst need = target - nums[i];\nif (seen.has(need)) return [seen.get(need), i];\nseen.set(nums[i], i);\n}\nreturn [];\n}"
  );
  await page.getByTestId("coding-format-button").click();
  const formattedLines = await editor.locator(".cm-line").allTextContents();
  expect(formattedLines[1]).toBe("  const seen = new Map();");
  await page.getByTestId("coding-problem-tab-submissions").click();
  await expect(page.getByTestId("coding-submissions-panel")).toContainText(
    "No submissions in this session yet."
  );
  await page.route("**/api/chat/coding/*/reveal", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        challenge: {
          ...challenge,
          solutionRevealed: true,
        },
      }),
    });
  });
  await page.getByTestId("coding-problem-tab-solution").click();
  await expect(page.getByTestId("coding-solution-panel")).toBeVisible();
  await page.getByTestId("coding-reveal-request").click();
  await page.getByTestId("coding-reveal-confirm").click();
  await expect(page.getByTestId("coding-solution-explanation")).toBeVisible();
  await expect(page.getByTestId("coding-solution-explanation")).not.toContainText("###");
  await expect(page.getByTestId("coding-solution-explanation")).not.toContainText("**");
  await expect(page.getByTestId("coding-solution-explanation").locator("strong")).toHaveText(
    "linear lookup"
  );
  await page.getByTestId("coding-solution-lang-python").click();
  await expect(page.getByTestId("coding-solution-code")).toContainText("def twoSum");
  await page.screenshot({
    path: path.join(captures, "code-editor-solution-dark.png"),
    scale: "css",
    animations: "disabled",
  });
  await page.getByTestId("coding-problem-tab-description").click();
  await expect(page.getByTestId("coding-problem-statement")).not.toContainText("###");
  await expect(page.getByTestId("coding-problem-statement")).toContainText("Constraints:");
  await expect(page.getByTestId("coding-problem-statement").locator("li")).toHaveCount(3);
  await page.screenshot({
    path: path.join(captures, "problem-statement-dark.png"),
    scale: "css",
    animations: "disabled",
  });

  await page.getByTestId("coding-tray-tab-testcase").click();
  await page.getByTestId("coding-add-custom-case").click();
  const customInput = page.getByTestId("coding-custom-case-input");
  await expect(customInput).toBeVisible();
  await customInput.fill("assertEqual(twoSum([3, 3], 6), [0, 1]);");
  await page.getByTestId("coding-run-button").click();
  await expect(page.getByTestId("coding-result-badge")).toHaveText("Passed");
  await expect(page.getByTestId("coding-result-preview-tag")).toHaveText("Run preview");
  await expect(page.getByTestId("coding-result-stale-tag")).toHaveCount(0);
  await expect(page.getByTestId("coding-result-runtime")).toContainText("4ms");
  await expect(page.getByTestId("coding-result-assertion-card")).toContainText("Input:");
  await expect(page.getByTestId("coding-result-assertion-card")).toContainText("Output:");
  await expect(page.getByTestId("coding-result-assertion-card")).toContainText("Expected:");
  expect(capturedCustomAssertion).toBe("assertEqual(twoSum([3, 3], 6), [0, 1]);");
  const resultTrayBox = await page.getByTestId("coding-bottom-tray").boundingBox();
  const assertionBox = await page.getByTestId("coding-result-assertion-card").boundingBox();
  expect(resultTrayBox).not.toBeNull();
  expect(assertionBox).not.toBeNull();
  expect(assertionBox!.y + assertionBox!.height).toBeLessThanOrEqual(
    resultTrayBox!.y + resultTrayBox!.height - 6
  );

  await page.screenshot({
    path: path.join(captures, "code-editor-verdict-dark.png"),
    scale: "css",
    animations: "disabled",
  });

  // Editing code after a run marks the previous verdict stale so it never misleads learners.
  await editor.click();
  await page.keyboard.type(" // edit");
  await expect(page.getByTestId("coding-result-stale-tag")).toHaveText("Code edited");
});
