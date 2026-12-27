import { expect, test, type Locator } from "@playwright/test";
import { openSara } from "./fakeSara";

const boxOf = async (locator: Locator) => (await locator.boundingBox())!;

test("a temporary chat is answered, question after question", async ({ page }) => {
  const sara = await openSara(page, { providers: ["anthropic"] });
  await page.getByRole("button", { name: "Temporary chat" }).click();
  await sara.ask("What is inertia?");
  await expect(sara.log).toContainText("Answer 1.");
  await sara.ask("And momentum?");
  await expect(sara.log).toContainText("Answer 2.");
  expect(sara.refused).toEqual([]);
  // The server is never told about a chat that it doesn't know.
  expect(sara.questions.map(({ conversationId }) => conversationId)).toEqual([
    undefined,
    undefined,
  ]);
  expect(sara.questions[1]!.messages.map(({ content }) => content)).toEqual([
    "What is inertia?",
    "Answer 1.",
    "And momentum?",
  ]);
});

test("a file stays with the chat after its question", async ({ page }) => {
  const sara = await openSara(page, { providers: ["anthropic"] });
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: "notes.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("The exam is on 14 May."),
    });
  await expect(page.getByText("notes.md")).toBeVisible();
  await sara.ask("When is the exam?");
  await expect(sara.log).toContainText("Answer 1.");
  await sara.ask("And where?");
  await expect(sara.log).toContainText("Answer 2.");
  expect(sara.questions[1]!.messages[0]!.attachments).toMatchObject([{ name: "notes.md" }]);
  expect(sara.refused).toEqual([]);
});

test("a chat that cannot be loaded doesn't look like a new one", async ({ page }) => {
  const sara = await openSara(page, { providers: ["anthropic"] });
  await sara.ask("What is inertia?");
  await expect.poll(() => sara.conversations[0]?.messages.length).toBe(2);
  let isBroken = true;
  await page.route("**/api/conversations/saved-1", (route) =>
    isBroken ? route.fulfill({ status: 500, json: { error: "Broken" } }) : route.fallback()
  );
  await page.reload();
  await expect(page.getByText("This chat couldn't be loaded.")).toBeVisible();
  // An answer would know nothing of the chat.
  await sara.composer.fill("And momentum?");
  await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled();
  isBroken = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(sara.log).toContainText("Answer 1.");
  await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
});

test("half a question stays with its chat until it is sent", async ({ page }) => {
  const sara = await openSara(page, { providers: ["anthropic"] });
  await sara.ask("What is inertia?");
  await expect(sara.log).toContainText("Answer 1.");
  await expect(sara.composer).toHaveValue("");
  await expect.poll(() => sara.conversations[0]?.messages.length).toBe(2);
  await sara.composer.fill("And mom");

  await page
    .getByRole("button", { name: /^New chat/ })
    .first()
    .click();
  await expect(sara.composer).toHaveValue("");
  await page.getByRole("button", { name: "What is inertia?" }).first().click();
  await expect(sara.composer).toHaveValue("And mom");
  await page.reload();
  await expect(sara.composer).toHaveValue("And mom");

  await sara.ask("And momentum?");
  await expect(sara.log).toContainText("Answer 2.");
  await page.reload();
  await expect(sara.log).toContainText("And momentum?");
  await expect(sara.composer).toHaveValue("");
});

test("someone without a key is told what to do, and nothing is made up", async ({ page }) => {
  const sara = await openSara(page);
  await expect(page.getByRole("button", { name: /Connect OpenRouter/ })).toBeVisible();
  await sara.ask("What is inertia?");
  await expect(sara.log).toContainText("What is inertia?");
  await expect(page.getByRole("button", { name: /Connect OpenRouter/ })).toBeVisible();
  await expect(sara.log).not.toContainText("Answer");
  await expect(page.getByRole("button", { name: "Copy response" })).toHaveCount(0);
});

test("a question for a model without a key can go to one that has a key", async ({ page }) => {
  const sara = await openSara(page, { providers: ["anthropic"] });
  await page.getByRole("button", { name: /Select model/ }).click();
  await page.getByRole("button", { name: "More models" }).click();
  // Needs an OpenRouter key.
  await page.getByRole("button", { name: /^Nemotron 3.5 Lightning/ }).click();
  await sara.ask("What is inertia?");
  await page.getByRole("button", { name: /^Answer with Claude/ }).click();
  await expect(sara.log).toContainText("Answer 1.");
  await expect(sara.log.getByText("What is inertia?")).toHaveCount(1);
  expect(sara.questions.at(-1)!.model).toMatch(/^claude/);
});

test("Escape leaves neither a chat nor what was typed", async ({ page }) => {
  const sara = await openSara(page, { providers: ["anthropic"] });
  await sara.composer.fill("Half a question");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  // Leaving would take a moment.
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\/chat/);
  await expect(sara.composer).toHaveValue("Half a question");
});

test("a model can be picked with the mouse, in a menu at its button", async ({ page }) => {
  await openSara(page, { providers: ["anthropic"] });
  const button = page.getByRole("button", { name: /Select model/ });
  await button.click();
  const menu = page.getByRole("dialog", { name: "Choose a model" });
  await expect(menu).toBeVisible();
  expect(Math.abs((await boxOf(menu)).x - (await boxOf(button)).x)).toBeLessThan(24);
  const other = menu.getByRole("button", { name: /^Claude Opus/ }).first();
  // The far end of the row, where a card with details used to lie on top of it.
  const row = await boxOf(other);
  await other.hover();
  await page.mouse.click(row.x + row.width - 12, row.y + row.height / 2);
  await expect(button).toContainText("Claude Opus");
  await button.click();
  await expect(other).toHaveAttribute("aria-pressed", "true");
});

test("a new chat has a drawing pad, and the pen draws where the mouse is", async ({ page }) => {
  const sara = await openSara(page, { providers: ["anthropic"] });
  await sara.ask("/draw");
  const canvas = page.getByTestId("drawing-canvas");
  await expect(canvas).toBeVisible();
  const box = await boxOf(canvas);
  const from = { x: box.x + box.width * 0.2, y: box.y + box.height * 0.3 };
  const to = { x: box.x + box.width * 0.8, y: box.y + box.height * 0.7 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.mouse.up();
  const ink = await boxOf(canvas.locator("g"));
  expect(Math.abs(ink.x - from.x)).toBeLessThan(5);
  expect(Math.abs(ink.x + ink.width - to.x)).toBeLessThan(5);
  // The pad doesn't cover the place to write the question.
  await sara.ask("What did I draw?");
  await expect(sara.log).toContainText("Answer 1.");
  expect(sara.questions[0]!.images).toHaveLength(1);
});

test("notes say why they can't be opened in a new chat", async ({ page }) => {
  const sara = await openSara(page, { providers: ["anthropic"] });
  await sara.ask("/notes");
  await expect(page.getByTestId("notes-status")).toContainText("Notes belong to a chat");
});

for (const [size, viewport] of [
  ["phone", { width: 390, height: 844 }],
  ["desktop", { width: 1280, height: 800 }],
] as const) {
  test(`the menu button covers no title or back button on a ${size}`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(viewport);
    const sara = await openSara(page);
    // The router writes its first history entry after the page has loaded. Safari counts that as a
    // navigation, which would interrupt the next one.
    await expect(sara.composer).toBeVisible({ timeout: 15_000 });
    for (const view of [
      "projects",
      "artifacts",
      "customize",
      "roadmaps",
      "teams",
      "archived",
      "feedback",
      "plugins",
    ]) {
      await page.goto(`/chat?view=${view}`);
      const first = page
        .getByRole("heading", { level: 1 })
        .or(page.getByRole("button", { name: "Back to chat" }))
        .first();
      await expect(first).toBeVisible({ timeout: 15_000 });
      const collapse = page.getByRole("button", { name: "Collapse sidebar" });
      if (await collapse.isVisible()) await collapse.click();
      const button = page.getByRole("button", { name: "Open sidebar" });
      await expect(button).toBeVisible();
      const [a, b] = [await boxOf(button), await boxOf(first)];
      const overlaps =
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      expect(overlaps, view).toBe(false);
    }
  });
}
