import { expect, test, type Page } from "@playwright/test";
import type { ChatSubagentNode, ChatSwarmState } from "@charan-interiors/contracts";

const CONVERSATION_ID = "conv-agents";
const T0 = 1_760_000_000_000;
const REPORT = `Rafts carry 400 kg.\n\n${"They were checked one by one. ".repeat(90)}\n\nThe oldest raft is out of use.`;

const agent = (id: string, name: string, objective: string, more: Partial<ChatSubagentNode> = {}) =>
  ({
    id,
    name,
    role: "research",
    objective,
    status: "completed",
    startedAt: T0,
    ...more,
  }) satisfies ChatSubagentNode;

const planner = agent("sub-1", "Planner", "Plan the trip");
const expert = agent("sub-3", "Raft Expert", "What do the rafts carry?", {
  parentAgentId: "sub-1",
  summary: REPORT.slice(0, 2_000),
});
const swarmState = {
  swarmId: "swarm-1",
  goal: "Plan a raft trip",
  phase: "completed",
  agents: [planner, agent("sub-2", "Writer", "Write the invitation"), expert],
  messages: [],
  toolEvents: [],
} satisfies ChatSwarmState;

const conversation = {
  id: CONVERSATION_ID,
  title: "Raft trip",
  model: "claude-sonnet-5.5",
  projectId: null,
  isPinned: false,
  isArchived: false,
  createdAt: T0,
  updatedAt: T0 + 5_000,
  messages: [
    {
      id: "u1",
      role: "user",
      content: "Plan a raft trip.",
      createdAt: T0,
      sequence: 1,
      metadata: {},
    },
    {
      id: "a1",
      role: "assistant",
      content: "The trip is planned.",
      createdAt: T0 + 5_000,
      sequence: 2,
      metadata: { swarmState },
    },
  ],
};

const savedRun = (messages: Array<[role: string, content: string]>, more = {}) => ({
  id: expert.id,
  conversationId: CONVERSATION_ID,
  parentRunId: "swarm-1",
  parentAgentId: planner.id,
  role: expert.name,
  typeName: "research",
  objective: expert.objective,
  status: "completed",
  toolEvents: [],
  messages: messages.map(([role, content], index) => ({ role, content, createdAt: T0 + index })),
  summary: REPORT.slice(0, 2_000),
  startedAt: T0,
  updatedAt: T0 + 100,
  ...more,
});
const work: Array<[string, string]> = [
  ["user", expert.objective],
  ["assistant", REPORT],
];

/** Opens the chat and returns every message that was sent. Agents answer once `answered` settles. */
async function openChat(page: Page, answered: Promise<void>) {
  const sent: Array<{ path: string; body: Record<string, unknown> }> = [];
  await page.addInitScript(() => {
    localStorage.setItem("sara-e2e-signed-out", "false");
    localStorage.setItem("sara_welcome_screen_intro_v7_e2e-sara-mobile-user", "true");
  });
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      if (request.method() === "POST" && /\/(stream|message)$/.test(pathname)) {
        const body = request.postDataJSON() as Record<string, unknown>;
        sent.push({ path: pathname, body });
        if (pathname.endsWith("/message")) {
          await answered;
          const run = savedRun(
            [...work, ["user", String(body["message"])], ["assistant", "300 kg."]],
            {
              id: "followup-1",
              parentAgentId: expert.id,
              summary: "300 kg.",
              updatedAt: T0 + 200_000,
            }
          );
          await route.fulfill({ json: { ok: true, status: "replied", run, reply: "300 kg." } });
          return;
        }
      }
      const { messages: _messages, ...summary } = conversation;
      const answers: Record<string, unknown> = {
        "/api/conversations": { conversations: [summary] },
        [`/api/conversations/${CONVERSATION_ID}`]: { conversation },
        [`/api/chat/conversations/${CONVERSATION_ID}/subagents`]: { runs: [savedRun(work)] },
        "/api/projects": { projects: [] },
      };
      await route.fulfill({ json: answers[pathname] ?? {} });
    }
  );
  await page.goto(`/chat?conversation=${CONVERSATION_ID}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("The trip is planned.")).toBeVisible();
  return sent;
}

for (const [device, viewport] of [
  ["desktop", { width: 1440, height: 900 }],
  ["phone", { width: 390, height: 844 }],
] as const) {
  test(`an agent can be found, read and written to by name on a ${device}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    let answer = () => {};
    const sent = await openChat(page, new Promise((resolve) => (answer = resolve)));

    // The Raft Expert was started by the Planner, so it is listed right below.
    const rows = page.getByTestId("chat-agent-row");
    await page.getByRole("button", { name: /3 subagents/ }).click();
    await expect(rows).toHaveCount(3);
    await expect(rows.last()).toBeInViewport();
    expect(await rows.evaluateAll((all) => all.map((row) => row.dataset["agentId"]))).toEqual([
      "sub-1",
      "sub-3",
      "sub-2",
    ]);

    const composer = page.getByTestId("chat-composer");
    await composer.fill("@raft");
    const option = page.getByRole("option", { name: /Raft Expert/ });
    await expect(option).toContainText("What do the rafts carry?");
    await option.click();
    // The composer places the caret behind the name in the next frame.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    );
    await composer.pressSequentially("And in winter?");
    await page.getByRole("button", { name: "Send message", exact: true }).click();

    const drawer = page.getByTestId("agent-inspector-drawer");
    await expect(drawer.getByText("And in winter?")).toBeInViewport();
    await expect(drawer.getByText("Raft Expert is working on a reply…")).toBeInViewport();
    answer();
    await expect(drawer.getByText("300 kg.", { exact: true })).toBeInViewport();
    // Only the panel's own text has moved, not the page around it.
    await expect(drawer.locator("[data-component=subagent-bar]")).toBeInViewport({ ratio: 1 });
    await expect(drawer.getByText("The oldest raft is out of use.")).toHaveCount(1);
    await expect(drawer.getByText("What do the rafts carry?")).toHaveCount(1);
    await expect(drawer.getByText("And in winter?")).toHaveCount(1);

    expect(sent).toHaveLength(1);
    expect(sent[0]!.path).toBe(
      `/api/chat/conversations/${CONVERSATION_ID}/subagents/sub-3/message`
    );
    expect(sent[0]!.body).toMatchObject({ message: "And in winter?", mode: "continue" });
  });
}
