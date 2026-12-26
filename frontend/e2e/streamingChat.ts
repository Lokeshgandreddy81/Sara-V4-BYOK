import type { Page } from "@playwright/test";

interface SavedMessage {
  id: string;
  role: string;
  content: string;
  createdAt: number;
  sequence: number;
  metadata: Record<string, unknown>;
}

interface StreamControls {
  sendText(delta: string): void;
  sendProgress(event: Record<string, unknown>): void;
  finish(content: string): void;
}
export type StreamWindow = Window & { stream?: StreamControls };

/** Opens a chat whose answer arrives only when the test sends it. */
export async function openStreamingChat(page: Page) {
  const messages: SavedMessage[] = [];
  await page.route("**/api/conversations**", async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (request.method() === "POST" && pathname.endsWith("/messages")) {
      const saved: SavedMessage = {
        metadata: {},
        ...(request.postDataJSON() as Pick<SavedMessage, "role" | "content">),
        id: `saved-${messages.length}`,
        createdAt: Date.now(),
        sequence: messages.length + 1,
      };
      messages.push(saved);
      return route.fulfill({ json: { message: saved } });
    }
    if (request.method() === "POST") {
      return route.fulfill({ json: { conversation: { id: "conv-smooth", title: "Smooth" } } });
    }
    const conversation = {
      id: "conv-smooth",
      title: "Smooth",
      model: "gemini-3.5-flash-lite",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    return route.fulfill({
      json: {
        conversation: { ...conversation, messages },
        conversations: messages.length > 0 ? [{ ...conversation, messages }] : [],
      },
    });
  });
  await page.addInitScript(() => {
    localStorage.setItem("sara_welcome_screen_intro_v7_e2e-sara-mobile-user", "true");
    const realFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.includes("/api/chat/stream")) return realFetch(input, init);
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          let id = 0;
          const send = (event: string, data: unknown) => {
            id += 1;
            const frame = `id: ${id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
            controller.enqueue(new TextEncoder().encode(frame));
          };
          (window as StreamWindow).stream = {
            sendText: (delta) => send("token", { delta }),
            sendProgress: (event) => send("progress", event),
            finish: (content) => {
              send("done", { content });
              controller.close();
            },
          };
        },
      });
      return Promise.resolve(
        new Response(body, { headers: { "Content-Type": "text/event-stream" } })
      );
    };
  });
  await page.goto("/chat");
  await page.getByTestId("chat-composer").fill("Show me");
  await page.getByRole("button", { name: "Send message" }).click();
  await page.waitForFunction(() => Boolean((window as StreamWindow).stream));
  return {
    /** What was saved to history, newest last. */
    messages,
    log: page.getByRole("log", { name: "Chat messages" }),
    sendText: (delta: string) =>
      page.evaluate((text) => (window as StreamWindow).stream!.sendText(text), delta),
    sendProgress: (event: Record<string, unknown>) =>
      page.evaluate((data) => (window as StreamWindow).stream!.sendProgress(data), event),
    finish: (content: string) =>
      page.evaluate((text) => (window as StreamWindow).stream!.finish(text), content),
  };
}
