import { expect, test, type Page } from "@playwright/test";

const ANSWER = ["One ", "two ", "three ", "four ", "five ", "six."];

const tokenFrame = (index: number) =>
  `id: ${index + 1}\nevent: token\ndata: ${JSON.stringify({ delta: ANSWER[index] })}\n\n`;
const doneFrame = `id: ${ANSWER.length + 1}\nevent: done\ndata: ${JSON.stringify({ content: ANSWER.join("") })}\n\n`;

async function openChat(page: Page, onEvents: (lastEventId: number) => string | null) {
  const messages: Array<{ id: string; role: string; content: string }> = [];
  const conversation = { id: "conv-recovery", title: "Recovery", model: "gemini-3.5-flash-lite" };
  await page.route("**/api/conversations**", async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (request.method() === "POST" && pathname.endsWith("/messages")) {
      const { role, content } = request.postDataJSON() as { role: string; content: string };
      const message = { id: `saved-${messages.length + 1}`, role, content };
      messages.push(message);
      return route.fulfill({ json: { message } });
    }
    if (request.method() === "POST") return route.fulfill({ json: { conversation } });
    if (pathname === "/api/conversations") {
      return route.fulfill({ json: { conversations: messages.length > 0 ? [conversation] : [] } });
    }
    return route.fulfill({ json: { conversation: { ...conversation, messages } } });
  });
  // Every response below ends its connection, which is what a dropped network looks like.
  await page.route("**/api/chat/stream", (route) =>
    route.fulfill({ contentType: "text/event-stream", body: tokenFrame(0) })
  );
  await page.route("**/api/chat/runs/*/events", async (route) => {
    const body = onEvents(Number(await route.request().headerValue("last-event-id")));
    return body === null
      ? route.fulfill({ status: 404, json: { ok: false } })
      : route.fulfill({ contentType: "text/event-stream", body });
  });
  await page.addInitScript(() => {
    localStorage.setItem("sara_welcome_screen_intro_v7_e2e-sara-mobile-user", "true");
  });
  await page.goto("/chat");
  await page.getByTestId("chat-composer").fill("Count to six");
  await page.getByRole("button", { name: "Send message" }).click();
  return page.getByRole("log", { name: "Chat messages" });
}

test("an answer completes when its connection keeps dropping", async ({ page }) => {
  const log = await openChat(page, (lastEventId) =>
    lastEventId < ANSWER.length ? tokenFrame(lastEventId) : doneFrame
  );
  await expect(log).toContainText(ANSWER.join(""), { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Stop generation" })).toHaveCount(0);
  await expect(log).not.toContainText("stopped early");
});

test("an answer lost to the network is picked up after a reload", async ({ page }) => {
  let serverReachable = false;
  let resumeRequests = 0;
  const log = await openChat(page, (lastEventId) => {
    resumeRequests += 1;
    if (!serverReachable) return null;
    return ANSWER.slice(lastEventId)
      .map((_, offset) => tokenFrame(lastEventId + offset))
      .concat(doneFrame)
      .join("");
  });
  await expect(log).toContainText("The connection to Sara was lost", { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Stop generation" })).toHaveCount(0);
  const requestsWhenLost = resumeRequests;
  await page.waitForTimeout(1_500);
  expect(resumeRequests, "a lost run is not retried behind the user's back").toBe(requestsWhenLost);

  serverReachable = true;
  await page.reload();
  await expect(log).toContainText(ANSWER.join(""), { timeout: 15_000 });
  await expect(log).not.toContainText("The connection to Sara was lost");
});
