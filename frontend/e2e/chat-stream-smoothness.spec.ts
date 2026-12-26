import { expect, test, type Page } from "@playwright/test";
import { openStreamingChat } from "./streamingChat";

const CODE_LINES = Array.from({ length: 80 }, (_, line) => `const step${line} = ${line};`);
const CODE = `\`\`\`ts\n${CODE_LINES.join("\n")}\n\`\`\``;
const SEATS = "It costs $5 and $10 per seat.";

test("an answer stays in place when it completes", async ({ page }) => {
  const chat = await openStreamingChat(page);
  await chat.sendText(`${SEATS}\n\n${CODE}\n\nThat is `);
  await expect(chat.log).toContainText("That is");
  const answer = page.locator(".assistant-response-content").last();
  const code = answer.locator("pre").first();
  const [answerNode, codeNode] = [await answer.elementHandle(), await code.elementHandle()];
  const heightWhileStreaming = (await code.boundingBox())!.height;

  await chat.finish(`${SEATS}\n\n${CODE}\n\nThat is all of it.`);
  await expect(chat.log).toContainText("That is all of it.");
  await expect(page.getByRole("button", { name: "Stop generation" })).toHaveCount(0);
  await page.waitForTimeout(500);

  expect(await answerNode!.evaluate((node) => node.isConnected), "answer was rebuilt").toBe(true);
  expect(await codeNode!.evaluate((node) => node.isConnected), "code was rebuilt").toBe(true);
  expect(Math.abs((await code.boundingBox())!.height - heightWhileStreaming)).toBeLessThan(5);
  await expect(chat.log).toContainText(SEATS);
});

const PARAGRAPH = `${"Rafts float because they weigh less than the water they push aside. ".repeat(4)}\n\n`;

/** Safari reports a gap of 2px at the very bottom. */
const AT_BOTTOM_PX = 3;

/** Fills more than a screen and waits until the view has followed it down. */
async function streamPastOneScreen(page: Page) {
  const chat = await openStreamingChat(page);
  const scroller = page.getByTestId("chat-message-scroll-container");
  const scrollTop = () => scroller.evaluate((node) => node.scrollTop);
  const distanceFromBottom = () =>
    scroller.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop);
  await chat.sendText(PARAGRAPH.repeat(12));
  await expect.poll(scrollTop, { message: "the view follows the answer" }).toBeGreaterThan(200);
  await expect.poll(distanceFromBottom).toBeLessThan(AT_BOTTOM_PX);
  return { ...chat, scroller, scrollTop, distanceFromBottom };
}

// 40px is still close to the bottom, where following used to take over again.
for (const distance of [40, 600]) {
  test(`scrolling up ${distance}px during an answer leaves the reader there`, async ({ page }) => {
    const chat = await streamPastOneScreen(page);
    await chat.scroller.hover();
    await page.mouse.wheel(0, -distance);
    await page.waitForTimeout(300);
    const whereTheyStopped = await chat.scrollTop();

    await chat.sendText(PARAGRAPH.repeat(6));
    await page.waitForTimeout(800);
    expect(Math.abs((await chat.scrollTop()) - whereTheyStopped)).toBeLessThan(5);

    await page.mouse.wheel(0, 10_000);
    await page.waitForTimeout(300);
    await chat.sendText(PARAGRAPH.repeat(6));
    await expect
      .poll(chat.distanceFromBottom, { message: "back at the bottom, following resumes" })
      .toBeLessThan(AT_BOTTOM_PX);
  });
}

test("finding an earlier message works while an answer is arriving", async ({ page }) => {
  const chat = await streamPastOneScreen(page);
  await page.keyboard.press("ControlOrMeta+f");
  let arriving = true;
  const arrivals = (async () => {
    while (arriving) {
      await chat.sendText("More about rafts and water. ");
      await page.waitForTimeout(40);
    }
  })();
  await page.getByPlaceholder("Find in chat").fill("Show me");
  await expect.poll(chat.scrollTop, { message: "the question is in view" }).toBeLessThan(50);
  await page.waitForTimeout(600);
  expect(await chat.scrollTop(), "and stays there").toBeLessThan(50);
  arriving = false;
  await arrivals;
});
