import { expect, test, type Page } from "@playwright/test";

const redirectUri = "http://127.0.0.1:4173/chat?view=customize&category=Connectors";

async function mountPanel(page: Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    const container = document.createElement("div");
    container.id = "connectors-fixture";
    document.getElementById("root")?.setAttribute("hidden", "");
    document.body.append(container);
    const fixture = await import("/e2e/connectorsPanelFixture.tsx");
    fixture.mountConnectorsPanelFixture(container);
  });
}

test("connectors directory lists servers, shows status, and filters by category", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/api/connectors", (route) =>
    route.fulfill({
      json: {
        webSearch: { service: "tavily" },
        mcpServers: [
          {
            name: "Notion",
            url: "https://mcp.notion.com/mcp",
            auth: "oauth",
            hasToken: true,
            catalogId: "notion",
          },
          {
            name: "Linear",
            url: "https://mcp.linear.app/mcp",
            auth: "oauth",
            hasToken: true,
            catalogId: "linear",
            needsReconnect: true,
          },
        ],
      },
    })
  );
  await mountPanel(page);

  await expect(page.getByText("Notion", { exact: true })).toBeVisible();
  await expect(page.getByText("Linear", { exact: true })).toBeVisible();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  await expect(page.getByText("Sign-in expired", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reconnect" }).first()).toBeVisible();
  await expect(page.getByText("Web search", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Filter: All" }).click();
  await page.getByRole("option", { name: "Connected" }).click();
  await expect(page.getByText("Notion", { exact: true })).toBeVisible();
  await expect(page.getByText("Linear", { exact: true })).toBeVisible();
  await expect(page.getByText("Stripe", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Filter: Connected" }).click();
  // Two servers plus web search, which is a directory entry too.
  await expect(page.getByText(/^3 of \d+$/)).toBeVisible();
  await page.getByRole("option", { name: "All" }).click();
  await page.getByLabel("Search connectors").fill("stripe");
  await page.getByRole("button", { name: "Filter: All" }).click();
  await expect(page.getByText(/^1 of \d+$/)).toBeVisible();
  await page.getByRole("option", { name: "All" }).click();
  await page.getByLabel("Search connectors").fill("");

  await page.screenshot({ path: "/tmp/connectors-panel.png", fullPage: true });
});

test("Gmail asks for the user's Google OAuth app and says how to set it up", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/api/connectors", (route) =>
    route.fulfill({ json: { webSearch: null, mcpServers: [] } })
  );
  await page.route("**/api/connectors/mcp/oauth/start", (route) =>
    route.fulfill({
      status: 422,
      json: {
        error: "This server needs your own OAuth app.",
        code: "needs_oauth_client",
        redirectUri,
      },
    })
  );
  await mountPanel(page);

  await page.getByLabel("Search connectors").fill("gmail");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Use your own OAuth app for Gmail" })
  ).toBeVisible();
  await expect(page.getByText(/enable the Gmail API and Gmail MCP API/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Setup guide" })).toHaveAttribute(
    "href",
    "https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server"
  );
});

test("a server without registration asks for the user's own OAuth app", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/api/connectors", (route) =>
    route.fulfill({ json: { webSearch: null, mcpServers: [] } })
  );
  const starts: Array<Record<string, unknown>> = [];
  await page.route("**/api/connectors/mcp/oauth/start", (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    starts.push(body);
    if (!body["clientId"]) {
      return route.fulfill({
        status: 422,
        json: {
          error: "This server needs your own OAuth app.",
          code: "needs_oauth_client",
          redirectUri,
        },
      });
    }
    return route.fulfill({ json: { authorizeUrl: "https://app.asana.com/-/oauth_authorize?x=1" } });
  });
  await page.route("https://app.asana.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>Asana sign-in</h1>" })
  );
  await mountPanel(page);

  await page.getByLabel("Search connectors").fill("asana");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  const form = page.getByRole("heading", { name: "Use your own OAuth app for Asana" });
  await expect(form).toBeVisible();
  await expect(page.getByText(redirectUri, { exact: true })).toBeVisible();
  await expect(page.getByLabel("OAuth client ID")).toBeFocused();
  await expect(page.getByLabel("OAuth client ID")).toBeInViewport();
  await page.screenshot({ path: "/tmp/connectors-own-oauth-app.png", fullPage: true });

  await page.getByLabel("OAuth client ID").fill("my-asana-app");
  await page.getByRole("button", { name: "Continue to sign in" }).click();
  await expect(page.getByRole("heading", { name: "Asana sign-in" })).toBeVisible();
  expect(starts.at(-1)?.["clientId"]).toBe("my-asana-app");
  expect(starts.at(-1)?.["catalogId"]).toBe("asana");
});

test("a connected own-OAuth-app server can switch to a different app without removing it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/api/connectors", (route) =>
    route.fulfill({
      json: {
        webSearch: null,
        mcpServers: [
          {
            name: "Asana",
            url: "https://mcp.asana.com/v2/mcp",
            auth: "oauth",
            hasToken: true,
            catalogId: "asana",
          },
          {
            name: "Notion",
            url: "https://mcp.notion.com/mcp",
            auth: "oauth",
            hasToken: true,
            catalogId: "notion",
          },
        ],
      },
    })
  );
  const starts: Array<Record<string, unknown>> = [];
  await page.route("**/api/connectors/mcp/oauth/start", (route) => {
    starts.push(route.request().postDataJSON() as Record<string, unknown>);
    return route.fulfill({ json: { authorizeUrl: "https://app.asana.com/-/oauth_authorize?x=2" } });
  });
  await page.route("https://app.asana.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>Asana sign-in</h1>" })
  );
  await mountPanel(page);

  // Only the server that uses the user's own OAuth app offers this action; Notion registers itself.
  await expect(page.getByRole("button", { name: "Change app" })).toHaveCount(1);
  await page.screenshot({ path: "/tmp/connectors-change-app.png" });
  await page.getByRole("button", { name: "Change app" }).click();

  await expect(page.getByRole("heading", { name: "Change OAuth app for Asana" })).toBeVisible();
  await expect(
    page.getByText(/Your current connection stays available until sign-in succeeds/)
  ).toBeVisible();
  await expect(page.getByLabel("OAuth client ID")).toBeFocused();
  await expect(page.getByLabel("OAuth client ID")).toBeVisible();

  await page.getByLabel("OAuth client ID").fill("replacement-asana-app");
  await page.getByLabel("OAuth client secret").fill("replacement-asana-secret");
  await page.getByRole("button", { name: "Continue to sign in" }).click();
  await expect(page.getByRole("heading", { name: "Asana sign-in" })).toBeVisible();
  expect(starts).toHaveLength(1);
  expect(starts[0]?.["clientId"]).toBe("replacement-asana-app");
  expect(starts[0]?.["clientSecret"]).toBe("replacement-asana-secret");
  expect(starts[0]?.["name"]).toBe("Asana");
  expect(starts[0]?.["catalogId"]).toBe("asana");
});

test("web search is the first directory entry and takes a search key", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/api/connectors", (route) =>
    route.fulfill({ json: { webSearch: null, mcpServers: [] } })
  );
  const saves: Array<Record<string, unknown>> = [];
  await page.route("**/api/connectors/web-search", (route) => {
    if (route.request().method() === "PUT") {
      saves.push(route.request().postDataJSON() as Record<string, unknown>);
      return route.fulfill({ json: { service: "brave" } });
    }
    return route.fulfill({ json: {} });
  });
  await mountPanel(page);

  // The page starts with the toolbar, then Web search ahead of every MCP server.
  await expect(page.getByLabel("Search connectors")).toBeVisible();
  const names = page.locator("section .truncate.font-medium");
  await expect(names.first()).toHaveText("Web search");
  await page.screenshot({ path: "/tmp/connectors-web-search-row.png" });

  await page.getByRole("button", { name: "Add key" }).click();
  await page.getByRole("button", { name: "Brave Search" }).click();
  await page.getByLabel("Brave Search API key").fill("brave-test-key");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]?.["service"]).toBe("brave");

  await page.getByLabel("Search connectors").fill("tavily");
  await expect(page.getByText("Web search", { exact: true })).toBeVisible();
  await page.getByLabel("Search connectors").fill("stripe");
  await expect(page.getByText("Web search", { exact: true })).toHaveCount(0);
});
