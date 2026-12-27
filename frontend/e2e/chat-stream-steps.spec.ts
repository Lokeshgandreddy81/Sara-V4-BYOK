import { expect, test, type Page } from "@playwright/test";
import { openStreamingChat } from "./streamingChat";

type Chat = Awaited<ReturnType<typeof openStreamingChat>>;

const INTRO = "Let me check what you already use.";
const ANSWER = "\n\nKeep the HNSW index. It stays fast as the table grows.";

const think = (chat: Chat, id: string, delta: string, textOffset: number) =>
  chat.sendProgress({
    type: "activity",
    id,
    kind: "thought",
    summary: "Thinking",
    status: "active",
    delta,
    textOffset,
    startedAtMs: 0,
  });

const showTool = (chat: Chat, event: Record<string, unknown>) =>
  chat.sendProgress({ type: "activity", kind: "tool", summary: "Running a tool", ...event });

const workBlocks = (page: Page) => page.getByTestId("chat-work-block");

/** Internal names and data that a reader must never see. */
const RAW = /web_search|mcp_|tool_call|"\w+":|\{|\}|Running a tool/;

/** Counts frames in which something already on screen was gone. */
async function watchForFlicker(page: Page) {
  await page.evaluate(() => {
    const seen = { blocks: 0, characters: 0 };
    const lost: string[] = [];
    (window as Window & { lost?: string[] }).lost = lost;
    const look = () => {
      const answer = [...document.querySelectorAll(".assistant-response-content")].at(-1);
      const blocks = answer?.querySelectorAll('[data-testid="chat-work-block"]').length ?? 0;
      const passages = [...(answer?.querySelectorAll(".assistant-answer-passage") ?? [])];
      const characters = passages.reduce((sum, node) => sum + node.textContent!.length, 0);
      if (blocks < seen.blocks) lost.push(`${seen.blocks - blocks} step(s)`);
      if (characters < seen.characters) lost.push(`${seen.characters - characters} characters`);
      Object.assign(seen, { blocks, characters });
      requestAnimationFrame(look);
    };
    look();
  });
  return () => page.evaluate(() => (window as Window & { lost?: string[] }).lost);
}

test("thinking and tools appear in order, fold away and are there after a reload", async ({
  page,
}) => {
  const chat = await openStreamingChat(page);
  const lost = await watchForFlicker(page);
  const first = workBlocks(page).first();
  await expect(first).toContainText("Thinking");

  await think(chat, "thought-1", "**Checking the options**\n\nTwo index types ", 0);
  await think(chat, "thought-1", "could work here.", 0);
  await expect(first.getByRole("button").first()).toContainText("Checking the options");
  await expect(first.getByTestId("chat-work-body")).toContainText("could work here.");
  await expect(first.getByTestId("chat-work-body")).toBeInViewport();

  const search = { id: "tool-1", toolName: "web_search", textOffset: 0, target: "pgvector index" };
  await showTool(chat, { ...search, status: "active" });
  await expect(first.getByRole("button").first()).toContainText("Searching the web");
  await showTool(chat, { ...search, status: "completed", durationMs: 1_200 });

  await chat.sendText(INTRO);
  await expect(first.getByRole("button").first()).toContainText("Searched the web");
  await expect(first.getByRole("button").first()).toHaveAttribute("aria-expanded", "false");

  const connector = {
    id: "tool-2",
    toolName: "mcp_acme_syncItems",
    textOffset: INTRO.length,
    input: '{"id":1}',
  };
  await showTool(chat, { ...connector, status: "active" });
  await expect(workBlocks(page)).toHaveCount(2);
  await showTool(chat, { ...connector, status: "completed", output: '{"rows":[1,2]}' });
  for (const piece of ANSWER.match(/.{1,9}|\n+/gs)!) await chat.sendText(piece);
  await expect(chat.log).toContainText("as the table grows.");
  await chat.finish(INTRO + ANSWER);
  await expect(page.getByRole("button", { name: "Stop generation" })).toHaveCount(0);
  expect(await lost(), "nothing on screen disappeared").toEqual([]);

  const inOrder =
    /Searched the web.*Let me check what you already use\..*Used acme sync items.*Keep the HNSW/s;
  await expect(chat.log).toContainText(inOrder);
  await expect(chat.log).not.toContainText(RAW);

  await expect.poll(() => chat.messages.length, { message: "the answer is saved" }).toBe(2);
  await page.reload();
  await expect(chat.log).toContainText(inOrder);
  await first.getByRole("button").first().click();
  await expect(first.getByTestId("chat-work-body")).toContainText("Two index types could work");
  await expect(chat.log).not.toContainText(RAW);
});

test("a long thought shows its newest lines, and stays closed once the reader closes it", async ({
  page,
}) => {
  const chat = await openStreamingChat(page);
  const body = page.getByTestId("chat-work-body");
  for (let line = 1; line <= 30; line += 1) {
    await think(chat, "thought-1", `Consideration number ${line} is noted.\n\n`, 0);
  }
  await expect(body).toContainText("number 30 is noted.");
  await expect
    .poll(() => body.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop))
    .toBeLessThan(3);
  expect((await body.boundingBox())!.height, "takes only a few lines").toBeLessThan(170);

  const header = workBlocks(page).getByRole("button").first();
  await header.click();
  await think(chat, "thought-1", "One more thing.", 0);
  await page.waitForTimeout(400);
  await expect(header).toHaveAttribute("aria-expanded", "false");
});

test("thinking that arrives with a line break after every few words reads as sentences", async ({
  page,
}) => {
  const chat = await openStreamingChat(page);
  const body = page.getByTestId("chat-work-body");
  const pieces =
    "The subagents| are running in| the background. I| need to wait for| their results. The| system says I| will be notified| automatically when| they finish|. Since this is| a single-turn| environment, I| might need to| check.";
  for (const piece of pieces.split("|")) await think(chat, "thought-1", `${piece}\n`, 0);

  await expect(body).toHaveText(pieces.replaceAll("|", ""));
  await expect(body.locator("br")).toHaveCount(0);
});

test("an opened thought is neither cut off nor does it hide the answer", async ({ page }) => {
  const chat = await openStreamingChat(page);
  for (let line = 1; line <= 30; line += 1) {
    await think(chat, "thought-1", `Consideration number ${line} is noted.\n\n`, 0);
  }
  await chat.sendText(INTRO);
  await chat.finish(INTRO);
  const header = workBlocks(page).getByRole("button").first();
  await expect(header).toHaveAttribute("aria-expanded", "false");

  await header.click();
  const body = page.getByTestId("chat-work-body");
  await expect.poll(async () => (await body.boundingBox())!.height).toBeGreaterThan(400);
  await expect(page.getByTestId("message-collapse-toggle")).toHaveCount(0);
  await expect(page.locator("[data-collapsed]")).toHaveCount(0);
});

test("a long answer stays folded below an opened thought", async ({ page }) => {
  const chat = await openStreamingChat(page);
  const answer = "The index stays fast as the table grows. ".repeat(80);
  await think(chat, "thought-1", "One.\n\nTwo.\n\nThree.\n\nFour.\n\nFive.\n\nSix.\n\nSeven.", 0);
  await chat.sendText(answer);
  await chat.finish(answer);
  const heightOf = async (selector: string) =>
    Math.round((await page.locator(selector).boundingBox())!.height);
  const thoughtHeight = () => heightOf(".chat-work-block > .chat-activity-collapse");
  await expect.poll(thoughtHeight).toBe(0);
  const folded = await heightOf("[data-collapsed]");

  // A real click also focuses the button, which unfolds the whole answer in some browsers.
  await workBlocks(page).getByRole("button").first().dispatchEvent("click");
  await expect.poll(thoughtHeight).toBeGreaterThan(130);
  await expect
    .poll(async () => (await heightOf("[data-collapsed]")) - (await thoughtHeight()))
    .toBe(folded);
});

test("the plan, the agents and the finished steps are on screen together", async ({ page }) => {
  const chat = await openStreamingChat(page);
  const swarmId = "swarm-prices";
  const agent = (id: string, name: string, more = {}) => ({
    id,
    name,
    role: "Research",
    objective: "Look up the price",
    status: "running",
    ...more,
  });
  const update = (event: Record<string, unknown>) => chat.sendProgress({ swarmId, ...event });
  const plan = page.getByTestId("chat-task-progress");
  const agents = page.getByTestId("chat-agent-swarm");
  const steps = page.getByTestId("chat-work-body");

  const titles = ["Collect the prices", "Compare them", "Recommend one"];
  await chat.sendProgress({
    type: "plan",
    tasks: titles.map((title, index) => ({ id: `task-${index}`, title, status: "pending" })),
  });
  await chat.sendProgress({ type: "task", taskId: "task-0", status: "completed" });
  await chat.sendText(INTRO);
  for (const [index, target] of ["Inngest pricing", "Trigger pricing"].entries()) {
    const search = { id: `tool-${index}`, toolName: "web_search", target };
    await showTool(chat, { ...search, status: "completed", textOffset: INTRO.length });
  }
  await update({
    type: "swarm_started",
    goal: "Compare prices",
    agents: [
      agent("a1", "Inngest Reader", { currentAction: "Reading the price list" }),
      agent("a2", "Trigger Reader", { status: "completed" }),
    ],
  });
  await update({ type: "swarm_phase", phase: "deliberating" });

  await expect(plan).toContainText("Compare them");
  await expect(plan).toContainText(/1\s*of\s*3 steps/);
  await expect(agents).toContainText("1 of 2 still working");
  for (const text of ["Inngest Reader", "Reading the price list", "Trigger Reader"]) {
    await expect(agents.getByText(text, { exact: true })).toBeInViewport();
  }
  await expect(steps).toContainText("Inngest pricing");
  await expect(steps.getByText("Trigger pricing")).toBeInViewport();
  await expect(workBlocks(page).last()).toContainText("Waiting for 1 subagent");

  await update({
    type: "swarm_agent_update",
    agent: agent("a1", "Inngest Reader", { status: "completed" }),
  });
  await expect(agents.getByRole("button", { name: "Show 2 subagents" })).toBeVisible();
  await chat.sendText(ANSWER);
  await chat.finish(INTRO + ANSWER);
  await expect.poll(() => chat.messages.length, { message: "the answer is saved" }).toBe(2);
  await page.reload();
  await expect(plan).toContainText(/1\s*of\s*3 steps/);
  await expect(agents).toContainText("2 subagents");
  await expect(chat.log).toContainText(/Searched the web.*Keep the HNSW/s);
});

test("the text being read stays in place when agents join above it", async ({ page }) => {
  const chat = await openStreamingChat(page);
  const swarmId = "swarm-readers";
  const agent = (index: number) => ({
    id: `reader-${index}`,
    name: `Reader ${index}`,
    role: "Research",
    objective: "Read a page",
    status: "running",
  });
  await chat.sendProgress({ type: "swarm_started", swarmId, goal: "Read", agents: [agent(1)] });
  const lines = Array.from({ length: 60 }, (_, index) => `Line ${index + 1}.`);
  await chat.sendText(lines.join("\n\n"));
  await expect(chat.log.getByText("Line 60.", { exact: true })).toBeInViewport();
  await chat.log.hover();
  await page.mouse.wheel(0, -400);
  const line = chat.log.getByText("Line 45.", { exact: true });
  await expect(line).toBeInViewport();
  await page.waitForTimeout(300);

  const agents = page.getByTestId("chat-agent-swarm");
  const measure = async () => ({
    listHeight: await agents.evaluate((element) => element.getBoundingClientRect().height),
    lineTop: await line.evaluate((element) => element.getBoundingClientRect().top),
  });
  const before = await measure();
  for (let index = 2; index <= 8; index += 1) {
    await chat.sendProgress({ type: "swarm_agent_update", swarmId, agent: agent(index) });
  }
  await expect(agents).toContainText("Reader 8");
  await page.waitForTimeout(300);
  const after = await measure();
  expect(after.listHeight - before.listHeight, "the list above grew").toBeGreaterThan(100);
  // Safari scrolls by whole pixels only, which can leave the text almost two off.
  expect(Math.abs(after.lineTop - before.lineTop), "the text did not move").toBeLessThan(3);
});

test("a message sent during the work shows until Sara reads it, and stays in the answer", async ({
  page,
}) => {
  const said = "Only suppliers from the EU";
  const chat = await openStreamingChat(page);
  const passedOn: string[] = [];
  await page.route("**/api/chat/runs/*/steer", (route) => {
    passedOn.push((route.request().postDataJSON() as { message: string }).message);
    return route.fulfill({ json: { ok: true } });
  });
  const search = { id: "tool-1", toolName: "web_search", textOffset: 0, target: "suppliers" };
  await showTool(chat, { ...search, status: "active" });
  await page.getByTestId("chat-composer").fill(said);
  await page.getByRole("button", { name: "Queue follow-up" }).click();
  await page.getByRole("button", { name: "Steer with queued message 1" }).click();

  const note = page.getByTestId("chat-user-note");
  await expect(note).toContainText(`${said}Sara will read this after the current step`);
  await expect(page.getByTestId("chat-follow-up-queue")).toHaveCount(0);
  expect(passedOn).toEqual([said]);

  await showTool(chat, { ...search, status: "completed", durationMs: 900 });
  await chat.sendProgress({
    type: "activity",
    id: "note-1",
    kind: "note",
    summary: "Read your message",
    status: "completed",
    delta: said,
    textOffset: 0,
    startedAtMs: 1_000,
  });
  await expect(note).toHaveAttribute("data-state", "read");
  await expect(note, "never in two places").toHaveCount(1);
  await expect(workBlocks(page).last(), "work goes on below it").toContainText("Thinking");

  await chat.sendText("Supplier B is in the EU.");
  await chat.finish("Supplier B is in the EU.");
  const inOrder = /Searched the web.*Only suppliers from the EU.*Supplier B is in the EU\./s;
  await expect(chat.log).toContainText(inOrder);
  await expect.poll(() => chat.messages.length, { message: "the answer is saved" }).toBe(2);
  await page.reload();
  await expect(chat.log).toContainText(inOrder);
});

test("stopping during a tool leaves no step running", async ({ page }) => {
  const chat = await openStreamingChat(page);
  await chat.sendText(INTRO);
  await showTool(chat, {
    id: "tool-1",
    toolName: "web_search",
    status: "active",
    textOffset: INTRO.length,
  });
  await expect(workBlocks(page)).toHaveAttribute("data-state", "active");
  await page.getByRole("button", { name: "Stop generation" }).click();
  await expect(workBlocks(page)).toHaveAttribute("data-state", "done");
  await expect(chat.log).toContainText(INTRO);
  await expect(chat.log.locator(".opencode-text-shimmer")).toHaveCount(0);
});
