import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Request, Response as ExpressResponse } from "express";
import {
  addMcpServer,
  completeMcpOAuth,
  connectorNetwork,
  getOAuthClientMetadata,
  listInstalledPlugins,
  putInstalledPlugins,
  startMcpOAuth,
  listConnectors,
  putWebSearchConnector,
  removeMcpServer,
  removeWebSearchConnector,
} from "./connector.controller.js";
import {
  getUserMcpServers,
  getWebSearchConnector,
  saveUserMcpServers,
} from "../application/connectorVault.js";
import { listProviderCredentials, saveProviderCredential } from "../application/credentialVault.js";
import { resolveUserConnectorTools } from "../application/requestCredential.js";
import { getCatalogConnector } from "@charan-interiors/contracts";

function isolatedEnv() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "connector-test-"));
  const origEnv = { ...process.env };
  const origNetwork = { ...connectorNetwork };
  process.env["CHAT_DB_PATH"] = ":memory:";
  process.env["KEY_STORAGE_DIR"] = tmpDir;
  delete process.env["BYOK_ENCRYPTION_KEY"];
  process.env["NODE_ENV"] = "test";
  return () => {
    process.env = origEnv;
    Object.assign(connectorNetwork, origNetwork);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  };
}

function mockResponse() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
    end() {
      return res;
    },
  };
  return res as typeof res & ExpressResponse;
}

function request(
  uid: string | undefined,
  body: unknown = {},
  params: Record<string, string> = {},
  origin = "https://sara.example.com"
) {
  return {
    get: (header: string) => (header.toLowerCase() === "origin" ? origin : undefined),
    ...(uid ? { principal: { uid } } : {}),
    body,
    params,
    id: "req-1",
  } as unknown as Request;
}

/** A minimal Streamable HTTP MCP server with one tool, requiring `token` when given. */
function fakeMcpServer(token?: string) {
  return async (_url: string, init: RequestInit): Promise<Response> => {
    const headers = new Headers(init.headers);
    if (token && headers.get("authorization") !== `Bearer ${token}`) {
      return new Response("unauthorized", { status: 401 });
    }
    if (init.method === "DELETE") return new Response(null, { status: 200 });
    const message = JSON.parse(String(init.body)) as { id?: number; method: string };
    if (message.id === undefined) return new Response(null, { status: 202 });
    const result =
      message.method === "tools/list"
        ? { tools: [{ name: "lookup", inputSchema: { type: "object" } }] }
        : { protocolVersion: "2025-06-18", capabilities: {} };
    return Response.json({ jsonrpc: "2.0", id: message.id, result });
  };
}

/** Like Render: lists its tools to any token and checks the token only when a tool runs. */
function lenientMcpServer(goodToken: string) {
  return async (_url: string, init: RequestInit): Promise<Response> => {
    if (init.method === "DELETE") return new Response(null, { status: 200 });
    const message = JSON.parse(String(init.body)) as { id?: number; method: string };
    if (message.id === undefined) return new Response(null, { status: 202 });
    const authorized = new Headers(init.headers).get("authorization") === `Bearer ${goodToken}`;
    const result =
      message.method === "tools/list"
        ? { tools: [{ name: "list_workspaces", inputSchema: { type: "object" } }] }
        : message.method === "tools/call"
          ? {
              content: [{ type: "text", text: authorized ? "workspace: tea-1" : "unauthorized" }],
              ...(authorized ? {} : { isError: true }),
            }
          : { protocolVersion: "2025-06-18", capabilities: {} };
    return Response.json({ jsonrpc: "2.0", id: message.id, result });
  };
}

test("a token server that lists tools to anyone has the token checked with a real call", async () => {
  const restore = isolatedEnv();
  try {
    connectorNetwork.mcpFetch = lenientMcpServer("rnd_good");
    const render = getCatalogConnector("render")!;
    const body = (bearerToken: string) => ({
      name: render.name,
      url: render.url,
      catalogId: "render",
      bearerToken,
    });

    const rejected = mockResponse();
    await addMcpServer(request("u-render", body("rnd_wrong")), rejected);
    assert.equal(rejected.statusCode, 422);
    assert.deepEqual(await getUserMcpServers("u-render"), []);

    const saved = mockResponse();
    await addMcpServer(request("u-render", body("rnd_good")), saved);
    assert.equal(saved.statusCode, 201);
    assert.equal((await getUserMcpServers("u-render")).length, 1);
    await saveUserMcpServers("u-render", []);
  } finally {
    restore();
  }
});

test("connectors require a signed-in account", async () => {
  const restore = isolatedEnv();
  try {
    const res = mockResponse();
    await listConnectors(request(undefined), res);
    assert.equal(res.statusCode, 401);
  } finally {
    restore();
  }
});

test("web search key is checked with the service before it is saved, then never returned", async () => {
  const restore = isolatedEnv();
  try {
    const sentKeys: string[] = [];
    connectorNetwork.searchFetch = async (_url, init) => {
      const key = new Headers(init?.headers).get("x-subscription-token") ?? "";
      sentKeys.push(key);
      return key === "good-key"
        ? Response.json({
            web: { results: [{ title: "t", url: "https://e.com", description: "d" }] },
          })
        : new Response("bad key", { status: 401 });
    };

    const rejected = mockResponse();
    await putWebSearchConnector(request("u1", { service: "brave", apiKey: "bad-key" }), rejected);
    assert.equal(rejected.statusCode, 400);
    assert.match(String((rejected.body as { error: string }).error), /Brave Search rejected/);
    assert.equal(await getWebSearchConnector("u1"), null);

    const saved = mockResponse();
    await putWebSearchConnector(request("u1", { service: "brave", apiKey: "good-key" }), saved);
    assert.equal(saved.statusCode, 204);
    assert.deepEqual(await getWebSearchConnector("u1"), { service: "brave", apiKey: "good-key" });

    const listed = mockResponse();
    await listConnectors(request("u1"), listed);
    assert.deepEqual(listed.body, { webSearch: { service: "brave" }, mcpServers: [] });
    assert.doesNotMatch(JSON.stringify(listed.body), /good-key/);
    assert.deepEqual(sentKeys, ["bad-key", "good-key"]);

    // Connector records are not model providers.
    await saveProviderCredential("u1", "openai", { apiKey: "sk-test-openai" });
    assert.deepEqual(await listProviderCredentials("u1"), ["openai"]);

    // Another user sees nothing.
    assert.equal(await getWebSearchConnector("u2"), null);

    const removed = mockResponse();
    await removeWebSearchConnector(request("u1"), removed);
    assert.equal(removed.statusCode, 204);
    assert.equal(await getWebSearchConnector("u1"), null);
  } finally {
    restore();
  }
});

test("chat turns get web_search only from the user's own connector", async () => {
  const restore = isolatedEnv();
  try {
    assert.equal((await resolveUserConnectorTools(request("u1"))).webSearchFn, undefined);
    assert.deepEqual(await resolveUserConnectorTools(request(undefined)), { mcpServers: [] });

    connectorNetwork.searchFetch = async () => Response.json({ organic: [] });
    await putWebSearchConnector(
      request("u1", { service: "serper", apiKey: "serper-key" }),
      mockResponse()
    );
    const tools = await resolveUserConnectorTools(request("u1"));
    assert.equal(typeof tools.webSearchFn, "function");
  } finally {
    restore();
  }
});

test("MCP servers are connected before saving, kept per user, and tokens stay private", async () => {
  const restore = isolatedEnv();
  try {
    connectorNetwork.mcpFetch = fakeMcpServer("mcp-token");

    const http = mockResponse();
    await addMcpServer(request("u1", { name: "Docs", url: "http://mcp.example.com/mcp" }), http);
    assert.equal(http.statusCode, 400);

    const badToken = mockResponse();
    await addMcpServer(
      request("u1", { name: "Docs", url: "https://mcp.example.com/mcp", bearerToken: "wrong" }),
      badToken
    );
    assert.equal(badToken.statusCode, 422);
    assert.deepEqual(await getUserMcpServers("u1"), []);

    const added = mockResponse();
    await addMcpServer(
      request("u1", {
        name: "Docs",
        url: "https://mcp.example.com/mcp/",
        bearerToken: "mcp-token",
      }),
      added
    );
    assert.equal(added.statusCode, 201);
    // The path is kept exactly: MCP endpoints are path-sensitive and redirects are refused.
    assert.deepEqual(added.body, {
      name: "Docs",
      url: "https://mcp.example.com/mcp/",
      toolCount: 1,
    });

    const duplicate = mockResponse();
    await addMcpServer(
      request("u1", {
        name: "docs",
        url: "https://other.example.com/mcp",
        bearerToken: "mcp-token",
      }),
      duplicate
    );
    assert.equal(duplicate.statusCode, 409);

    const listed = mockResponse();
    await listConnectors(request("u1"), listed);
    assert.deepEqual(listed.body, {
      webSearch: null,
      mcpServers: [
        { name: "Docs", url: "https://mcp.example.com/mcp/", auth: "token", hasToken: true },
      ],
    });
    assert.doesNotMatch(JSON.stringify(listed.body), /mcp-token/);

    assert.deepEqual((await resolveUserConnectorTools(request("u1"))).mcpServers, [
      { name: "Docs", url: "https://mcp.example.com/mcp/", bearerToken: "mcp-token" },
    ]);
    assert.deepEqual(await getUserMcpServers("u2"), []);

    const removed = mockResponse();
    await removeMcpServer(request("u1", {}, { name: "DOCS" }), removed);
    assert.equal(removed.statusCode, 204);
    assert.deepEqual(await getUserMcpServers("u1"), []);
  } finally {
    restore();
  }
});

/** A fake OAuth-protected MCP server plus its authorization server. */
function fakeOAuthWorld(
  options: {
    registration?: boolean;
    metadataDocument?: boolean;
    appServesDocument?: boolean;
    mcpUrl?: string;
  } = {}
) {
  const issued = { code: "auth-code-1", access: "access-1", refresh: "refresh-1" };
  const seen = { registered: [] as unknown[], tokenForms: [] as URLSearchParams[] };
  const mcpUrl = options.mcpUrl ?? "https://mcp.example.com/mcp";
  const mcp = new URL(mcpUrl);
  const prmUrl = `${mcp.origin}/.well-known/oauth-protected-resource${mcp.pathname}`;
  const oauthFetch = async (url: string, init: RequestInit): Promise<Response> => {
    if (url === mcpUrl) {
      return new Response("unauthorized", {
        status: 401,
        headers: {
          "WWW-Authenticate": `Bearer resource_metadata="${prmUrl}"`,
        },
      });
    }
    if (url === prmUrl) {
      return Response.json({
        resource: mcpUrl,
        authorization_servers: ["https://auth.example.com"],
        scopes_supported: ["read", "write"],
      });
    }
    if (url === "https://auth.example.com/.well-known/oauth-authorization-server") {
      return Response.json({
        issuer: "https://auth.example.com",
        authorization_endpoint: "https://auth.example.com/authorize",
        token_endpoint: "https://auth.example.com/token",
        ...(options.registration === false
          ? {}
          : { registration_endpoint: "https://auth.example.com/register" }),
        code_challenge_methods_supported: ["S256"],
        ...(options.metadataDocument ? { client_id_metadata_document_supported: true } : {}),
      });
    }
    if (
      url === "https://sara.example.com/api/oauth/client-metadata.json" &&
      options.appServesDocument
    ) {
      const res = mockResponse();
      getOAuthClientMetadata(
        { protocol: "https", get: () => "sara.example.com" } as unknown as Request,
        Object.assign(res, { setHeader: () => res })
      );
      return Response.json(res.body);
    }
    if (url === "https://auth.example.com/register") {
      seen.registered.push(JSON.parse(String(init.body)));
      return Response.json({ client_id: "client-123" }, { status: 201 });
    }
    if (url === "https://auth.example.com/token") {
      const form = new URLSearchParams(String(init.body));
      seen.tokenForms.push(form);
      const ok =
        (form.get("grant_type") === "authorization_code" && form.get("code") === issued.code) ||
        (form.get("grant_type") === "refresh_token" &&
          form.get("refresh_token") === issued.refresh);
      if (!ok) return Response.json({ error: "invalid_grant" }, { status: 400 });
      const access = form.get("grant_type") === "refresh_token" ? "access-2" : issued.access;
      return Response.json({
        access_token: access,
        refresh_token: issued.refresh,
        expires_in: 3600,
      });
    }
    return new Response("not found", { status: 404 });
  };
  return { mcpUrl, oauthFetch, seen };
}

test("OAuth sign-in to an MCP server: discovery, registration, PKCE, code exchange, save", async () => {
  const restore = isolatedEnv();
  try {
    const world = fakeOAuthWorld();
    connectorNetwork.oauthFetch = world.oauthFetch;
    connectorNetwork.mcpFetch = fakeMcpServer("access-1");
    const uid = "user-oauth-seal-1";

    const badRedirect = mockResponse();
    await startMcpOAuth(
      request(uid, {
        name: "Notion",
        url: world.mcpUrl,
        redirectUri: "https://evil.example/chat",
      }),
      badRedirect
    );
    assert.equal(badRedirect.statusCode, 400);

    const redirectUri = "https://sara.example.com/chat?view=customize&category=Connectors";
    const started = mockResponse();
    await startMcpOAuth(
      request(uid, { name: "Notion", url: world.mcpUrl, catalogId: "notion", redirectUri }),
      started
    );
    assert.equal(started.statusCode, 200);
    const authorize = new URL((started.body as { authorizeUrl: string }).authorizeUrl);
    assert.equal(authorize.origin + authorize.pathname, "https://auth.example.com/authorize");
    assert.equal(authorize.searchParams.get("client_id"), "client-123");
    assert.equal(authorize.searchParams.get("redirect_uri"), redirectUri);
    assert.equal(authorize.searchParams.get("code_challenge_method"), "S256");
    assert.equal(authorize.searchParams.get("resource"), world.mcpUrl);
    assert.equal(authorize.searchParams.get("scope"), "read write");
    assert.deepEqual((world.seen.registered[0] as { redirect_uris: string[] }).redirect_uris, [
      redirectUri,
    ]);
    const state = authorize.searchParams.get("state")!;
    // State is sealed: neither plaintext markers nor valid JSON are readable from it.
    const rawState = Buffer.from(state, "base64url").toString("latin1");
    assert.doesNotMatch(rawState, /client-123|user-oauth-seal-1|Notion/);
    assert.throws(() => JSON.parse(Buffer.from(state, "base64url").toString("utf8")));

    const otherUser = mockResponse();
    await completeMcpOAuth(request("u2", { code: "auth-code-1", state }), otherUser);
    assert.equal(otherUser.statusCode, 403);

    const tampered = mockResponse();
    await completeMcpOAuth(
      request(uid, { code: "auth-code-1", state: `${state.slice(0, -4)}AAAA` }),
      tampered
    );
    assert.equal(tampered.statusCode, 422);

    const done = mockResponse();
    await completeMcpOAuth(request(uid, { code: "auth-code-1", state }), done);
    assert.equal(done.statusCode, 201);
    const verifier = world.seen.tokenForms.at(-1)?.get("code_verifier");
    assert.ok(verifier && verifier.length >= 43);

    const listed = mockResponse();
    await listConnectors(request(uid), listed);
    assert.deepEqual((listed.body as { mcpServers: unknown[] }).mcpServers, [
      {
        name: "Notion",
        url: world.mcpUrl,
        auth: "oauth",
        hasToken: true,
        catalogId: "notion",
      },
    ]);
    assert.doesNotMatch(JSON.stringify(listed.body), /access-1|refresh-1|client-123/);

    const tools = await resolveUserConnectorTools(request(uid), world.oauthFetch);
    assert.deepEqual(tools.mcpServers, [
      { name: "Notion", url: world.mcpUrl, bearerToken: "access-1" },
    ]);
  } finally {
    restore();
  }
});

test("servers that accept a client metadata document sign in with it instead of registering", async () => {
  const restore = isolatedEnv();
  try {
    const redirectUri = "https://sara.example.com/chat?view=customize&category=Connectors";
    const start = async (world: ReturnType<typeof fakeOAuthWorld>) => {
      connectorNetwork.oauthFetch = world.oauthFetch;
      const res = mockResponse();
      await startMcpOAuth(request("u1", { name: "Vercel", url: world.mcpUrl, redirectUri }), res);
      assert.equal(res.statusCode, 200);
      return new URL((res.body as { authorizeUrl: string }).authorizeUrl).searchParams;
    };

    const served = fakeOAuthWorld({ metadataDocument: true, appServesDocument: true });
    const params = await start(served);
    assert.equal(
      params.get("client_id"),
      "https://sara.example.com/api/oauth/client-metadata.json"
    );
    assert.equal(params.get("redirect_uri"), redirectUri);
    assert.equal(served.seen.registered.length, 0);

    // The app can't serve its document (a local or misrouted deployment): register as before.
    const unserved = fakeOAuthWorld({ metadataDocument: true });
    assert.equal((await start(unserved)).get("client_id"), "client-123");
    assert.equal(unserved.seen.registered.length, 1);
  } finally {
    restore();
  }
});

test("own-OAuth-app connectors skip metadata documents, which they accept only from listed clients", async () => {
  const restore = isolatedEnv();
  try {
    const pagerduty = getCatalogConnector("pagerduty")!;
    const world = fakeOAuthWorld({
      registration: false,
      metadataDocument: true,
      appServesDocument: true,
      mcpUrl: pagerduty.url,
    });
    connectorNetwork.oauthFetch = world.oauthFetch;
    const res = mockResponse();
    await startMcpOAuth(
      request("u1", {
        name: pagerduty.name,
        url: pagerduty.url,
        catalogId: "pagerduty",
        redirectUri: "https://sara.example.com/chat?view=customize&category=Connectors",
      }),
      res
    );
    // Straight to the user's own app instead of a document PagerDuty would refuse.
    assert.equal(res.statusCode, 422);
    assert.equal((res.body as { code: string }).code, "needs_oauth_client");
  } finally {
    restore();
  }
});

test("servers without registration sign in with the user's own OAuth app, reused on reconnect", async () => {
  const restore = isolatedEnv();
  try {
    const world = fakeOAuthWorld({ registration: false });
    connectorNetwork.oauthFetch = world.oauthFetch;
    connectorNetwork.mcpFetch = fakeMcpServer("access-1");
    const redirectUri = "https://sara.example.com/chat?view=customize&category=Connectors";
    const server = { name: "Asana", url: world.mcpUrl, catalogId: "asana", redirectUri };

    const needsClient = mockResponse();
    await startMcpOAuth(request("u1", server), needsClient);
    assert.equal(needsClient.statusCode, 422);
    assert.equal((needsClient.body as { code: string }).code, "needs_oauth_client");
    assert.equal((needsClient.body as { redirectUri: string }).redirectUri, redirectUri);

    const started = mockResponse();
    await startMcpOAuth(
      request("u1", { ...server, clientId: "my-app", clientSecret: "my-secret" }),
      started
    );
    assert.equal(started.statusCode, 200);
    const authorize = new URL((started.body as { authorizeUrl: string }).authorizeUrl);
    assert.equal(authorize.searchParams.get("client_id"), "my-app");
    assert.equal(world.seen.registered.length, 0);
    // The secret never reaches the browser, not even inside the sealed state.
    assert.doesNotMatch(JSON.stringify(started.body), /my-secret/);

    const done = mockResponse();
    await completeMcpOAuth(
      request("u1", { code: "auth-code-1", state: authorize.searchParams.get("state")! }),
      done
    );
    assert.equal(done.statusCode, 201);
    const form = world.seen.tokenForms.at(-1)!;
    assert.equal(form.get("client_id"), "my-app");
    assert.equal(form.get("client_secret"), "my-secret");

    const listed = mockResponse();
    await listConnectors(request("u1"), listed);
    assert.doesNotMatch(JSON.stringify(listed.body), /my-app|my-secret/);

    // Reconnect needs no client details: the saved app is reused.
    const reconnect = mockResponse();
    await startMcpOAuth(request("u1", server), reconnect);
    assert.equal(reconnect.statusCode, 200);
    assert.equal(
      new URL((reconnect.body as { authorizeUrl: string }).authorizeUrl).searchParams.get(
        "client_id"
      ),
      "my-app"
    );

    // Another account gets no access to that app.
    const otherUser = mockResponse();
    await startMcpOAuth(request("u2", server), otherUser);
    assert.equal(otherUser.statusCode, 422);
  } finally {
    restore();
  }
});

/** Mirrors Google Workspace MCP, probed live: no 401, path metadata, Google as issuer, no DCR. */
function fakeGoogleWorld() {
  const mcpUrl = "https://gmailmcp.googleapis.com/mcp/v1";
  const oauthFetch = async (url: string): Promise<Response> => {
    if (url === mcpUrl) return Response.json({ jsonrpc: "2.0", id: 1, result: {} });
    if (url === "https://gmailmcp.googleapis.com/.well-known/oauth-protected-resource/mcp/v1") {
      return Response.json({
        resource: mcpUrl,
        authorization_servers: ["https://accounts.google.com/"],
        // Google lists every Gmail scope, full mailbox access included.
        scopes_supported: [
          "https://mail.google.com/",
          "https://www.googleapis.com/auth/gmail.readonly",
          "https://www.googleapis.com/auth/gmail.compose",
          "https://www.googleapis.com/auth/gmail.modify",
          "https://www.googleapis.com/auth/gmail.messages.delete",
        ],
      });
    }
    if (url === "https://accounts.google.com/.well-known/openid-configuration") {
      return Response.json({
        issuer: "https://accounts.google.com",
        authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth",
        token_endpoint: "https://oauth2.googleapis.com/token",
        code_challenge_methods_supported: ["plain", "S256"],
        scopes_supported: ["openid", "email", "profile"],
      });
    }
    return new Response("not found", { status: 404 });
  };
  return { mcpUrl, oauthFetch };
}

test("Google Workspace sign-in uses the user's own app and asks Google for a refresh token", async () => {
  const restore = isolatedEnv();
  try {
    const world = fakeGoogleWorld();
    connectorNetwork.oauthFetch = world.oauthFetch;
    const server = {
      name: "Gmail",
      url: world.mcpUrl,
      catalogId: "gmail",
      redirectUri: "https://sara.example.com/chat?view=customize&category=Connectors",
    };
    const needsClient = mockResponse();
    await startMcpOAuth(request("u1", server), needsClient);
    assert.equal(needsClient.statusCode, 422, "Google offers no dynamic registration");

    const started = mockResponse();
    await startMcpOAuth(
      request("u1", { ...server, clientId: "123.apps.googleusercontent.com", clientSecret: "s" }),
      started
    );
    assert.equal(started.statusCode, 200);
    const authorize = new URL((started.body as { authorizeUrl: string }).authorizeUrl);
    assert.equal(
      authorize.origin + authorize.pathname,
      "https://accounts.google.com/o/oauth2/v2/auth"
    );
    assert.equal(authorize.searchParams.get("access_type"), "offline");
    assert.equal(authorize.searchParams.get("prompt"), "consent");
    // The catalog narrows Google's list to what Gmail's tools need: no full mailbox access.
    assert.equal(
      authorize.searchParams.get("scope"),
      getCatalogConnector("gmail")?.oauthScopes?.join(" ")
    );
    assert.doesNotMatch(authorize.searchParams.get("scope") ?? "", /mail\.google\.com|delete/);

    // The same server added by hand (no catalog entry) asks for what the server lists.
    const custom = mockResponse();
    await startMcpOAuth(
      request("u1", {
        name: "My Gmail",
        url: world.mcpUrl,
        redirectUri: server.redirectUri,
        clientId: "123.apps.googleusercontent.com",
      }),
      custom
    );
    const customScope = new URL(
      (custom.body as { authorizeUrl: string }).authorizeUrl
    ).searchParams.get("scope");
    assert.match(customScope ?? "", /^https:\/\/mail\.google\.com\//);
  } finally {
    restore();
  }
});

test("servers that advertise offline_access get it requested; others are unchanged", async () => {
  const restore = isolatedEnv();
  try {
    const base = fakeOAuthWorld();
    const withOffline = async (url: string, init: RequestInit): Promise<Response> => {
      if (url === "https://auth.example.com/.well-known/oauth-authorization-server") {
        const metadata = (await (await base.oauthFetch(url, init)).json()) as Record<
          string,
          unknown
        >;
        return Response.json({
          ...metadata,
          scopes_supported: ["read", "write", "offline_access"],
        });
      }
      return base.oauthFetch(url, init);
    };
    const server = {
      name: "Example",
      url: base.mcpUrl,
      redirectUri: "https://sara.example.com/chat?view=customize&category=Connectors",
    };
    for (const [fetchImpl, expected] of [
      [withOffline, "read write offline_access"],
      [base.oauthFetch, "read write"],
    ] as const) {
      connectorNetwork.oauthFetch = fetchImpl;
      const started = mockResponse();
      await startMcpOAuth(request("u1", server), started);
      const authorize = new URL((started.body as { authorizeUrl: string }).authorizeUrl);
      assert.equal(authorize.searchParams.get("scope"), expected);
      assert.equal(authorize.searchParams.get("access_type"), null);
    }
  } finally {
    restore();
  }
});

test("expiring OAuth tokens refresh before a chat turn; a failed refresh asks to reconnect", async () => {
  const restore = isolatedEnv();
  try {
    const world = fakeOAuthWorld();
    const grant = {
      accessToken: "access-1",
      refreshToken: "refresh-1",
      expiresAt: Date.now() + 10_000,
      tokenEndpoint: "https://auth.example.com/token",
      clientId: "client-123",
      resource: world.mcpUrl,
    };
    await saveUserMcpServers("u1", [{ name: "Linear", url: world.mcpUrl, oauth: grant }]);

    const refreshed = await resolveUserConnectorTools(request("u1"), world.oauthFetch);
    assert.equal(refreshed.mcpServers[0]?.bearerToken, "access-2");
    assert.equal((await getUserMcpServers("u1"))[0]?.oauth?.accessToken, "access-2");

    await saveUserMcpServers("u1", [
      {
        name: "Linear",
        url: world.mcpUrl,
        oauth: { ...grant, refreshToken: "revoked", expiresAt: Date.now() - 1 },
      },
    ]);
    const failed = await resolveUserConnectorTools(request("u1"), world.oauthFetch);
    assert.deepEqual(failed.mcpServers, []);
    const listed = mockResponse();
    await listConnectors(request("u1"), listed);
    assert.equal(
      (listed.body as { mcpServers: Array<{ needsReconnect?: boolean }> }).mcpServers[0]
        ?.needsReconnect,
      true
    );
  } finally {
    restore();
  }
});

test("installed plugins are per account, catalog-only, and add their guidance to chat turns", async () => {
  const restore = isolatedEnv();
  try {
    const unknown = mockResponse();
    await putInstalledPlugins(request("u1", { pluginIds: ["not-a-plugin"] }), unknown);
    assert.equal(unknown.statusCode, 400);

    const saved = mockResponse();
    await putInstalledPlugins(
      request("u1", { pluginIds: ["executive-brief", "github-engineer"] }),
      saved
    );
    assert.deepEqual(saved.body, { pluginIds: ["executive-brief", "github-engineer"] });

    const listed = mockResponse();
    await listInstalledPlugins(request("u1"), listed);
    assert.deepEqual(listed.body, { pluginIds: ["executive-brief", "github-engineer"] });
    const other = mockResponse();
    await listInstalledPlugins(request("u2"), other);
    assert.deepEqual(other.body, { pluginIds: [] });

    const tools = await resolveUserConnectorTools(request("u1"));
    assert.match(tools.pluginInstructions ?? "", /Executive Brief plugin/);
    assert.match(tools.pluginInstructions ?? "", /GitHub Engineer plugin/);
    assert.equal((await resolveUserConnectorTools(request("u2"))).pluginInstructions, undefined);
  } finally {
    restore();
  }
});

test("OAuth client metadata validates Host, sets Vary on request-derived origins, and honors PUBLIC_APP_ORIGIN", () => {
  const restore = isolatedEnv();
  try {
    const appOrigin = ["https:", "", "sara.example.com"].join("/");
    const configuredOrigin = ["https:", "", "other.example.com"].join("/");
    const withHeaders = () => {
      const headers: Record<string, string> = {};
      const res = Object.assign(mockResponse(), {
        setHeader(name: string, value: string) {
          headers[name.toLowerCase()] = value;
          return res;
        },
      });
      return { res, headers };
    };

    const bad = withHeaders();
    getOAuthClientMetadata(
      { protocol: "https", get: () => "bad-host/path" } as unknown as Request,
      bad.res
    );
    assert.equal(bad.res.statusCode, 400);
    assert.equal(bad.headers["cache-control"], "no-store");

    const valid = withHeaders();
    getOAuthClientMetadata(
      { protocol: "https", get: () => "sara.example.com" } as unknown as Request,
      valid.res
    );
    assert.equal(valid.res.statusCode, 200);
    assert.equal(valid.headers["vary"], "Host, X-Forwarded-Proto");
    assert.equal(
      (valid.res.body as { client_id: string }).client_id,
      `${appOrigin}/api/oauth/client-metadata.json`
    );

    process.env["PUBLIC_APP_ORIGIN"] = configuredOrigin;
    const pinned = withHeaders();
    getOAuthClientMetadata(
      { protocol: "http", get: () => "sara.example.com" } as unknown as Request,
      pinned.res
    );
    assert.equal(pinned.res.statusCode, 200);
    assert.equal(pinned.headers["vary"], undefined);
    assert.equal(
      (pinned.res.body as { client_id: string }).client_id,
      `${configuredOrigin}/api/oauth/client-metadata.json`
    );
  } finally {
    restore();
  }
});

test("startMcpOAuth rejects non-canonical redirect paths and skips DCR for ownOAuthClient connectors", async () => {
  const restore = isolatedEnv();
  try {
    const appOrigin = ["https:", "", "sara.example.com"].join("/");
    const dropbox = getCatalogConnector("dropbox")!;
    // Server advertises a registration_endpoint, but Dropbox is marked ownOAuthClient.
    const world = fakeOAuthWorld({ registration: true, mcpUrl: dropbox.url });
    connectorNetwork.oauthFetch = world.oauthFetch;

    const badQuery = mockResponse();
    await startMcpOAuth(
      request("u1", {
        name: dropbox.name,
        url: dropbox.url,
        redirectUri: `${appOrigin}/chat?view=other`,
      }),
      badQuery
    );
    assert.equal(badQuery.statusCode, 400);

    const badHash = mockResponse();
    await startMcpOAuth(
      request("u1", {
        name: dropbox.name,
        url: dropbox.url,
        redirectUri: `${appOrigin}/chat?view=customize&category=Connectors#frag`,
      }),
      badHash
    );
    assert.equal(badHash.statusCode, 400);

    const ownClient = mockResponse();
    await startMcpOAuth(
      request("u1", {
        name: dropbox.name,
        url: dropbox.url,
        catalogId: "dropbox",
        redirectUri: `${appOrigin}/chat?view=customize&category=Connectors`,
      }),
      ownClient
    );
    assert.equal(ownClient.statusCode, 422);
    assert.equal((ownClient.body as { code: string }).code, "needs_oauth_client");
    assert.equal(world.seen.registered.length, 0);
  } finally {
    restore();
  }
});
