import { expect, test, type Page } from "@playwright/test";

const USER = "e2e-sara-mobile-user";

const skills = [
  {
    id: "skill-csv",
    name: "csv-summary",
    description: "Used for analyzing CSV files.",
    scope: "builtin",
    version: 1,
  },
  {
    id: "skill-sql",
    name: "sql-schema-architect",
    description: "Used for designing schemas.",
    scope: "builtin",
    version: 1,
  },
];

async function setup(page: Page) {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.addInitScript((user) => {
    localStorage.setItem("sara-e2e-signed-out", "false");
    localStorage.setItem(`sara_welcome_screen_intro_v7_${user}`, "true");
  }, USER);

  // Anything not mocked below answers an empty object; the specific routes registered after win.
  await page.route(
    (url) => new URL(url).pathname.startsWith("/api/"),
    (route) => route.fulfill({ json: {} })
  );
  await page.route("**/api/conversations", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ json: { conversation: { id: "conv-tools-e2e" } } })
      : route.fulfill({ json: { conversations: [] } })
  );
  await page.route("**/api/skills?**", (route) => route.fulfill({ json: { skills } }));
  await page.route("**/api/plugins", (route) =>
    route.fulfill({ json: { pluginIds: ["github-engineer", "incident-responder"] } })
  );
  await page.route("**/api/connectors", (route) =>
    route.fulfill({
      json: {
        webSearch: { service: "tavily" },
        mcpServers: [
          { name: "Notion", url: "https://mcp.notion.com/mcp", auth: "oauth", hasToken: true },
          {
            name: "Linear",
            url: "https://mcp.linear.app/mcp",
            auth: "oauth",
            hasToken: true,
            needsReconnect: true,
          },
        ],
      },
    })
  );
  const saves: string[][] = [];
  await page.route("**/api/conversations/*/skills", (route) => {
    if (route.request().method() === "PUT") {
      const ids = (route.request().postDataJSON() as { skill_ids: string[] }).skill_ids;
      saves.push(ids);
      return route.fulfill({ json: { skills: skills.filter((skill) => ids.includes(skill.id)) } });
    }
    return route.fulfill({ json: { skills: [] } });
  });
  return { saves };
}

test("the + menu lists installed skills, plugins and connectors and switches them per chat", async ({
  page,
}) => {
  const { saves } = await setup(page);
  await page.goto("/");
  await expect(page.getByTestId("chat-composer")).toBeVisible();
  await page.getByRole("button", { name: "Add context" }).click();

  // Right after Dictate, before Teams.
  const labels = await page
    .locator(".chat-composer-context-menu button")
    .evaluateAll((nodes) => nodes.map((node) => (node.textContent ?? "").trim()));
  const dictate = labels.findIndex((label) => label.startsWith("Dictate"));
  expect(labels[dictate + 1]).toMatch(/^Skills/);
  expect(labels[dictate + 2]).toMatch(/^Plugins/);
  expect(labels[dictate + 3]).toMatch(/^Connectors/);

  // Counts: plugins both on, connectors = web search + Notion (Linear needs reconnecting).
  await expect(page.getByTestId("plus-menu-skills-trigger")).toContainText("0/2");
  await expect(page.getByTestId("plus-menu-plugins-trigger")).toContainText("2/2");
  await expect(page.getByTestId("plus-menu-connectors-trigger")).toContainText("2/2");

  // The server doesn't know a new chat yet, so its skills wait for the first message.
  await page.getByTestId("plus-menu-skills-trigger").click();
  await page.getByRole("menuitemcheckbox", { name: "CSV Summary" }).click();
  await expect(page.getByTestId("plus-menu-skills-trigger")).toContainText("1/2");
  expect(saves).toEqual([]);

  // Plugins and connectors switch off for this chat only.
  await page.getByTestId("plus-menu-plugins-trigger").click();
  await page.getByRole("menuitemcheckbox", { name: "Incident Responder" }).click();
  await expect(page.getByTestId("plus-menu-plugins-trigger")).toContainText("1/2");

  await page.getByTestId("plus-menu-connectors-trigger").click();
  await expect(page.getByRole("menuitemcheckbox", { name: "Linear" })).toHaveCount(0);
  await page.getByRole("menuitemcheckbox", { name: /Web search/ }).click();
  await expect(page.getByTestId("plus-menu-connectors-trigger")).toContainText("1/2");
  await page.screenshot({ path: "/tmp/composer-tool-menus.png" });

  // The choice reaches the chat request, and nothing else is switched off.
  let payload: Record<string, unknown> | null = null;
  await page.route("**/api/chat/stream", (route) => {
    payload = route.request().postDataJSON() as Record<string, unknown>;
    return route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: 'event: token\ndata: {"text":"ok"}\n\nevent: done\ndata: {"text":"ok"}\n\n',
    });
  });
  await page.keyboard.press("Escape");
  await page.getByRole("textbox").first().fill("hello");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect.poll(() => payload !== null).toBe(true);
  expect(payload!["disabledPluginIds"]).toEqual(["incident-responder"]);
  expect(payload!["disabledConnectors"]).toEqual(["@web-search"]);
  expect(payload!["packageSkillIds"]).toEqual(["skill-csv"]);
  await expect.poll(() => saves).toEqual([["skill-csv"]]);

  // The switches follow the chat when its draft id becomes the server's id.
  await page.getByRole("button", { name: "Add context" }).click();
  await expect(page.getByTestId("plus-menu-plugins-trigger")).toContainText("1/2");
  await expect(page.getByTestId("plus-menu-connectors-trigger")).toContainText("1/2");
});
