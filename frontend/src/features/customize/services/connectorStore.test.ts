import assert from "node:assert/strict";
import test from "node:test";
import {
  addMcpServer,
  fetchConnectors,
  OAuthClientRequiredError,
  readOAuthReturn,
  removeMcpServer,
  safeChatReturnUrl,
  saveWebSearchKey,
  startMcpOAuth,
  stripOAuthReturn,
} from "./connectorStore";

type Call = { input: string; init: RequestInit; userId: string | undefined };

function recorder(response: () => Response) {
  const calls: Call[] = [];
  const fetcher = (async (input: RequestInfo | URL, init: RequestInit = {}, userId?: string) => {
    calls.push({ input: String(input), init, userId });
    return response();
  }) as typeof import("../../../app/api/chatApi").authenticatedChatFetch;
  return { calls, fetcher };
}

test("connector calls are scoped to the signed-in account and send secrets only on save", async () => {
  const save = recorder(() => new Response(null, { status: 204 }));
  await saveWebSearchKey("u1", "tavily", "  tvly-key  ", save.fetcher);
  assert.equal(save.calls[0]?.input, "/api/connectors/web-search");
  assert.equal(save.calls[0]?.init.method, "PUT");
  assert.equal(save.calls[0]?.userId, "u1");
  assert.deepEqual(JSON.parse(String(save.calls[0]?.init.body)), {
    service: "tavily",
    apiKey: "tvly-key",
  });

  const add = recorder(() => Response.json({ toolCount: 3 }, { status: 201 }));
  const added = await addMcpServer(
    "u1",
    { name: " GitHub ", url: " https://mcp.example.com/mcp ", bearerToken: "  " },
    add.fetcher
  );
  assert.deepEqual(added, { toolCount: 3 });
  assert.deepEqual(JSON.parse(String(add.calls[0]?.init.body)), {
    name: "GitHub",
    url: "https://mcp.example.com/mcp",
  });

  const remove = recorder(() => new Response(null, { status: 204 }));
  await removeMcpServer("u1", "My Tools", remove.fetcher);
  assert.equal(remove.calls[0]?.input, "/api/connectors/mcp/My%20Tools");
});

test("connector errors surface the server's message", async () => {
  const rejected = recorder(() =>
    Response.json({ error: "Brave Search rejected this key." }, { status: 400 })
  );
  await assert.rejects(
    saveWebSearchKey("u1", "brave", "bad", rejected.fetcher),
    /Brave Search rejected this key/
  );

  const listed = recorder(() => Response.json({ webSearch: { service: "serper" } }));
  assert.deepEqual(await fetchConnectors("u1", listed.fetcher), {
    webSearch: { service: "serper" },
    mcpServers: [],
  });
});

test("OAuth return is read only from Sara's own Connectors redirect and then stripped", () => {
  assert.equal(readOAuthReturn("?code=abc&state=xyz"), null);
  assert.deepEqual(readOAuthReturn("?view=customize&category=Connectors&code=abc&state=xyz"), {
    state: "xyz",
    code: "abc",
  });
  assert.deepEqual(
    readOAuthReturn("?view=customize&category=Connectors&error=access_denied&state=xyz"),
    { state: "xyz", error: "access_denied" }
  );
  assert.equal(
    stripOAuthReturn(
      "https://sara.example.com/chat?view=customize&category=Connectors&code=a&state=b&iss=c"
    ),
    "/chat?view=customize&category=Connectors"
  );
});

test("starting OAuth refuses a non-HTTPS sign-in address", async () => {
  const insecure = recorder(() => Response.json({ authorizeUrl: "javascript:alert(1)" }));
  await assert.rejects(
    startMcpOAuth(
      "u1",
      { name: "Notion", url: "https://mcp.notion.com/mcp" },
      "https://s/chat",
      insecure.fetcher
    ),
    /invalid sign-in address/
  );
  const ok = recorder(() =>
    Response.json({ authorizeUrl: "https://auth.example.com/authorize?x=1" })
  );
  assert.equal(
    await startMcpOAuth(
      "u1",
      { name: "Notion", url: "https://mcp.notion.com/mcp", catalogId: "notion" },
      "https://s/chat",
      ok.fetcher
    ),
    "https://auth.example.com/authorize?x=1"
  );
  assert.deepEqual(JSON.parse(String(ok.calls[0]?.init.body)), {
    name: "Notion",
    url: "https://mcp.notion.com/mcp",
    catalogId: "notion",
    redirectUri: "https://s/chat",
  });
});

test("a server without registration asks for the user's own OAuth app, which is then sent", async () => {
  const redirectUri = "https://sara.example.com/chat?view=customize&category=Connectors";
  const needs = recorder(() =>
    Response.json(
      { error: "Needs your own OAuth app.", code: "needs_oauth_client", redirectUri },
      { status: 422 }
    )
  );
  await assert.rejects(
    startMcpOAuth(
      "u1",
      { name: "Asana", url: "https://mcp.asana.com/v2/mcp" },
      redirectUri,
      needs.fetcher
    ),
    (error: unknown) =>
      error instanceof OAuthClientRequiredError && error.redirectUri === redirectUri
  );

  const ok = recorder(() => Response.json({ authorizeUrl: "https://app.asana.com/authorize" }));
  await startMcpOAuth(
    "u1",
    { name: "Asana", url: "https://mcp.asana.com/v2/mcp", clientId: " my-app ", clientSecret: "" },
    redirectUri,
    ok.fetcher
  );
  const body = JSON.parse(String(ok.calls[0]?.init.body)) as Record<string, unknown>;
  assert.equal(body.clientId, "my-app");
  assert.equal("clientSecret" in body, false);
});

test("safeChatReturnUrl accepts only same-origin /chat URLs and rejects malformed or cross-origin values", () => {
  const origin = ["https:", "", "sara.example.com"].join("/");
  const otherOrigin = ["https:", "", "mcp.example.com"].join("/");
  assert.equal(safeChatReturnUrl(`${origin}/chat?thread=42#top`, origin), "/chat?thread=42#top");
  assert.equal(safeChatReturnUrl("/chat?thread=42", origin), "/chat?thread=42");
  assert.equal(safeChatReturnUrl(`${otherOrigin}/chat`, origin), null);
  assert.equal(safeChatReturnUrl("javascript:alert(1)", origin), null);
  assert.equal(safeChatReturnUrl(`${origin}/settings`, origin), null);
  assert.equal(safeChatReturnUrl("://invalid", origin), null);
  assert.equal(safeChatReturnUrl(null, origin), null);
});
