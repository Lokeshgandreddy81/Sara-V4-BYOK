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

  await expect(page.getByRole("heading", { name: "Your MCP servers" })).toBeVisible();
  await expect(page.getByText("2/10 connected")).toBeVisible();
  await expect(page.getByRole("button", { name: /Reconnect/ }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Directory" })).toBeVisible();
  await expect(page.getByText("Your OAuth app").first()).toBeVisible();

  await page.getByRole("button", { name: "Connected", exact: true }).click();
  await expect(page.getByText(/^2 of \d+$/)).toBeVisible();
  await page.getByRole("button", { name: "All", exact: true }).click();
  await page.getByLabel("Search connectors").fill("stripe");
  await expect(page.getByText(/^1 of \d+$/)).toBeVisible();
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
