import type { Page, Route } from "@playwright/test";
import {
  ChatRequestSchema,
  getModelMeta,
  type ChatRequest,
  type ProviderId,
} from "@charan-interiors/contracts";

const USER_ID = "e2e-sara-mobile-user";
const PAGES_WITH_INTRO = [
  "welcome_screen",
  "projects",
  "artifacts",
  "customize",
  "benchmarks",
  "roadmaps",
  "chapters",
  "scheduled",
];

interface SavedConversation {
  id: string;
  title: string;
  model: string;
  createdAt: number;
  updatedAt: number;
  messages: Array<Record<string, unknown>>;
}

/**
 * Sara with a signed-in user and a server that lives in the test. It keeps chats, and refuses the
 * questions that the real one refuses: those that break the contract or need a missing key.
 */
export async function openSara(
  page: Page,
  {
    path = "/chat",
    providers = [],
    done = () => ({}),
    api = () => undefined,
  }: {
    path?: string;
    providers?: ProviderId[];
    /** What an answer has besides its text, or in place of it. */
    done?: (question: ChatRequest) => Record<string, unknown>;
    /** Answers other requests, by their path without `/api/`. */
    api?: (path: string, body: unknown) => unknown;
  } = {}
) {
  const conversations: SavedConversation[] = [];
  const questions: ChatRequest[] = [];
  const refused: string[] = [];
  let answers = 0;

  const answer = (route: Route) => {
    const request = ChatRequestSchema.safeParse(route.request().postDataJSON());
    if (!request.success) {
      refused.push(request.error.message);
      return route.fulfill({ status: 400, json: { error: "Invalid request" } });
    }
    questions.push(request.data);
    const { provider } = getModelMeta(request.data.model);
    if (!providers.includes(provider as ProviderId)) {
      return route.fulfill({
        status: 401,
        json: { error: `MISSING_API_KEY:${provider}:Connect your own API key.` },
      });
    }
    answers += 1;
    const finished = { content: `Answer ${answers}.`, ...done(request.data) };
    const events = [
      ...(finished.content ? [["token", { delta: finished.content }] as const] : []),
      ["done", finished] as const,
    ];
    return route.fulfill({
      contentType: "text/event-stream",
      body: events
        .map(([event, data], id) => `id: ${id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        .join(""),
    });
  };

  const serveConversations = (route: Route, [id, part]: string[]) => {
    const isPost = route.request().method() === "POST";
    if (!id && isPost) {
      const now = Date.now();
      const { title, model } = route.request().postDataJSON() as SavedConversation;
      const conversation = {
        id: `saved-${conversations.length + 1}`,
        title,
        model,
        createdAt: now,
        updatedAt: now,
        messages: [],
      };
      conversations.push(conversation);
      return route.fulfill({ json: { conversation } });
    }
    if (!id) {
      const summaries = conversations.map(({ messages: _messages, ...summary }) => summary);
      return route.fulfill({ json: { conversations: summaries } });
    }
    const conversation = conversations.find((saved) => saved.id === id);
    if (!conversation) return route.fulfill({ status: 404, json: { error: "Not found" } });
    if (part === "messages" && isPost) {
      const sequence = conversation.messages.length + 1;
      const message = {
        metadata: {},
        ...(route.request().postDataJSON() as Record<string, unknown>),
        id: `${id}-message-${sequence}`,
        createdAt: Date.now(),
        sequence,
      };
      conversation.messages.push(message);
      return route.fulfill({ json: { message } });
    }
    return route.fulfill({ json: { conversation } });
  };

  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    (route) => {
      const path = new URL(route.request().url()).pathname.slice("/api/".length);
      const [area, ...rest] = path.split("/");
      if (area === "chat" && rest[0] === "stream") return answer(route);
      // Asked after a reload, when Safari still remembers an answer that has just ended.
      if (area === "chat" && rest[0] === "runs") {
        return route.fulfill({ status: 404, json: { error: "Not found" } });
      }
      if (area === "conversations") return serveConversations(route, rest);
      if (area === "credentials") return route.fulfill({ json: { providers } });
      if (area === "uploads" && rest[0] === "signed") {
        return route.fulfill({ json: { bucket: "uploads", path: `${USER_ID}/file`, token: "t" } });
      }
      const isPost = route.request().method() === "POST";
      const json = api(path, isPost ? route.request().postDataJSON() : null);
      // Pages show an error where their list is missing.
      return route.fulfill({ json: json ?? { projects: [], artifacts: [] } });
    }
  );
  await page.route("**/storage/v1/object/upload/**", (route) => route.fulfill({ json: {} }));
  await page.addInitScript(
    ({ userId, pages }) => {
      for (const name of pages) localStorage.setItem(`sara_${name}_intro_v7_${userId}`, "true");
    },
    { userId: USER_ID, pages: PAGES_WITH_INTRO }
  );
  await page.goto(path);

  const composer = page.getByTestId("chat-composer");
  return {
    /** What reached the server and was accepted by it. */
    questions,
    /** The chats that the server keeps. */
    conversations,
    /** Why the server refused other questions. */
    refused,
    composer,
    log: page.getByRole("log", { name: "Chat messages" }),
    async ask(text: string) {
      await composer.fill(text);
      await page.getByRole("button", { name: "Send message" }).click();
    },
  };
}
