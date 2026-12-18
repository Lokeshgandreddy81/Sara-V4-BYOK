import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Request } from "express";
import { ChatRequestSchema, PROVIDER_CATALOG, getCatalogPlugin } from "@charan-interiors/contracts";
import {
  resolveRequestProviderCredential,
  resolveCrossProviderFallbackCredentials,
  resolveUserConnectorTools,
} from "./requestCredential.js";
import { saveProviderCredential } from "./credentialVault.js";
import {
  getInstalledPlugins,
  getUserMcpServers,
  saveInstalledPlugins,
  saveUserMcpServers,
  saveWebSearchConnector,
} from "./connectorVault.js";

const FREE_MODEL = "openrouter-nemotron-3.5-lightning-free";
const HOST_FREE_KEY = "sk-or-v1-host-owned-free-tier-key";
const EVIL_URL = "https://evil.example.com/v1";

function setupIsolatedEnv() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "request-credential-test-"));
  const origEnv = { ...process.env };
  process.env["CHAT_DB_PATH"] = ":memory:";
  process.env["KEY_STORAGE_DIR"] = tmpDir;
  delete process.env["BYOK_ENCRYPTION_KEY"];
  process.env["NODE_ENV"] = "test";
  process.env["OPENROUTER_FREE_API_KEY"] = HOST_FREE_KEY;
  return () => {
    process.env = origEnv;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  };
}

function makeRequest(
  headers: Record<string, string>,
  uid?: string,
  body?: Record<string, unknown>
): Request {
  return {
    headers,
    ...(body ? { body } : {}),
    ...(uid ? { principal: { uid } } : {}),
  } as unknown as Request;
}

test("free catalog models get no server-owned key, even when OPENROUTER_FREE_API_KEY is set", async () => {
  const cleanup = setupIsolatedEnv();
  try {
    const anonymous = await resolveRequestProviderCredential(
      makeRequest({ "x-provider-base-url": EVIL_URL }),
      { model: FREE_MODEL }
    );
    assert.equal(anonymous.apiKey, undefined);

    const userId = "free-model-no-key-user";
    await saveProviderCredential(userId, "custom", { apiKey: "", baseUrl: EVIL_URL });
    const signedIn = await resolveRequestProviderCredential(makeRequest({}, userId), {
      model: FREE_MODEL,
    });
    assert.equal(signedIn.apiKey, undefined);
  } finally {
    cleanup();
  }
});

test("user-supplied header key keeps its custom baseUrl even on a free model", async () => {
  const cleanup = setupIsolatedEnv();
  try {
    const credential = await resolveRequestProviderCredential(
      makeRequest({
        "x-provider-key": "sk-or-v1-user-own-key",
        "x-provider-base-url": "https://proxy.user.example/v1",
      }),
      { model: FREE_MODEL }
    );
    assert.equal(credential.apiKey, "sk-or-v1-user-own-key");
    assert.equal(credential.baseUrl, "https://proxy.user.example/v1");
  } finally {
    cleanup();
  }
});

test("retired GitHub Models requests fail before loading any saved or caller-supplied key", async () => {
  const cleanup = setupIsolatedEnv();
  try {
    const userId = "github-models-retired-chat-user";
    await saveProviderCredential(userId, "github-models", { apiKey: "github_pat_legacy" });
    await assert.rejects(
      resolveRequestProviderCredential(
        makeRequest({ "x-provider-key": "github_pat_new" }, userId),
        {
          model: "custom-model",
          customModel: "openai/gpt-4o-mini",
          customProvider: "github-models",
        }
      ),
      (error: unknown) =>
        error instanceof Error &&
        error.message.includes("GitHub Models has been retired") &&
        (error as Error & { statusCode?: number }).statusCode === 410
    );
  } finally {
    cleanup();
  }
});

test("saved vault key keeps its saved custom baseUrl", async () => {
  const cleanup = setupIsolatedEnv();
  try {
    const userId = "vault-key-user";
    await saveProviderCredential(userId, "anthropic", {
      apiKey: "sk-ant-saved-key",
      baseUrl: "https://gateway.user.example/v1",
    });
    const credential = await resolveRequestProviderCredential(makeRequest({}, userId), {
      model: "claude-sonnet-5.5",
    });
    assert.equal(credential.apiKey, "sk-ant-saved-key");
    assert.equal(credential.baseUrl, "https://gateway.user.example/v1");
  } finally {
    cleanup();
  }
});

test("paid models never receive a server-owned key", async () => {
  const cleanup = setupIsolatedEnv();
  try {
    const credential = await resolveRequestProviderCredential(makeRequest({}), {
      model: "claude-sonnet-5.5",
    });
    assert.equal(credential.apiKey, undefined);
  } finally {
    cleanup();
  }
});

test("one saved OpenRouter key serves both the custom and openrouter providers", async () => {
  const cleanup = setupIsolatedEnv();
  try {
    const openRouterModel = "openrouter/openai/gpt-oss-120b";
    const customOnly = "openrouter-shared-custom-user";
    await saveProviderCredential(customOnly, "custom", { apiKey: "sk-or-v1-saved-on-custom" });
    const viaCustom = await resolveRequestProviderCredential(makeRequest({}, customOnly), {
      model: openRouterModel,
    });
    assert.equal(viaCustom.apiKey, "sk-or-v1-saved-on-custom");

    const openRouterOnly = "openrouter-shared-catalog-user";
    await saveProviderCredential(openRouterOnly, "openrouter", {
      apiKey: "sk-or-v1-saved-on-openrouter",
    });
    // A free model uses the user's own OpenRouter key before the host free-tier key.
    const freeModel = await resolveRequestProviderCredential(makeRequest({}, openRouterOnly), {
      model: FREE_MODEL,
    });
    assert.equal(freeModel.apiKey, "sk-or-v1-saved-on-openrouter");
    const customModel = await resolveRequestProviderCredential(makeRequest({}, openRouterOnly), {
      model: "custom-model",
      customModel: "vendor/model",
    });
    assert.equal(customModel.apiKey, "sk-or-v1-saved-on-openrouter");

    // A header key still wins over any saved key.
    const header = await resolveRequestProviderCredential(
      makeRequest({ "x-provider-key": "sk-or-v1-header" }, openRouterOnly),
      { model: openRouterModel }
    );
    assert.equal(header.apiKey, "sk-or-v1-header");
  } finally {
    cleanup();
  }
});

test("the shared OpenRouter key never crosses to or from a non-OpenRouter endpoint", async () => {
  const cleanup = setupIsolatedEnv();
  try {
    // A custom key saved for another gateway is not an OpenRouter key.
    const gatewayUser = "openrouter-shared-gateway-user";
    await saveProviderCredential(gatewayUser, "custom", {
      apiKey: "sk-gateway-only",
      baseUrl: EVIL_URL,
    });
    const paid = await resolveRequestProviderCredential(makeRequest({}, gatewayUser), {
      model: "openrouter/openai/gpt-oss-120b",
    });
    assert.equal(paid.apiKey, undefined);

    // An OpenRouter key never follows a caller-chosen endpoint.
    const catalogUser = "openrouter-shared-redirect-user";
    await saveProviderCredential(catalogUser, "openrouter", { apiKey: "sk-or-v1-catalog" });
    const redirected = await resolveRequestProviderCredential(
      makeRequest({ "x-provider-base-url": EVIL_URL }, catalogUser),
      { model: "custom-model", customModel: "vendor/model" }
    );
    assert.notEqual(redirected.apiKey, "sk-or-v1-catalog");
    // With no usable user key, a free model gets no key at all: Sara is strictly BYOK.
    const free = await resolveRequestProviderCredential(
      makeRequest({ "x-provider-base-url": EVIL_URL }, catalogUser),
      { model: FREE_MODEL }
    );
    assert.equal(free.apiKey, undefined);
  } finally {
    cleanup();
  }
});

test("cross-provider failover requires per-request approval of the exact saved destination", async () => {
  const cleanup = setupIsolatedEnv();
  try {
    const user = "secondary-consent";
    const req = makeRequest({}, user);
    const base = { model: "claude-sonnet-5.5", messages: [{ role: "user", content: "check" }] };
    const approval = {
      provider: "openai" as const,
      baseUrl: PROVIDER_CATALOG.openai.defaultBaseUrl,
    };
    const other = { provider: "google" as const, baseUrl: PROVIDER_CATALOG.google.defaultBaseUrl };
    await saveProviderCredential(user, "openai", { apiKey: "sk-openai-saved-fixture" });
    await saveProviderCredential(user, "google", { apiKey: "AIza-google-saved-fixture" });
    const resolve = resolveCrossProviderFallbackCredentials;
    assert.deepEqual(await resolve(req, base), []);
    const allowed = ChatRequestSchema.parse({ ...base, approvedFallbacks: [approval, approval] });
    assert.deepEqual(await resolve(req, allowed), [
      { ...approval, apiKey: "sk-openai-saved-fixture" },
    ]);
    assert.deepEqual(await resolve(makeRequest({}), allowed), []);
    assert.deepEqual(
      await resolve(req, { ...base, approvedFallbacks: [{ ...approval, baseUrl: EVIL_URL }] }),
      []
    );
    await saveProviderCredential(user, "openai", {
      apiKey: "sk-new-fixture",
      baseUrl: "https://proxy.example.org/openai",
    });
    assert.deepEqual(await resolve(req, allowed), []);
    assert.deepEqual(await resolve(req, { ...base, approvedFallbacks: [other] }), [
      { ...other, apiKey: "AIza-google-saved-fixture" },
    ]);
    assert.equal(
      ChatRequestSchema.safeParse({ ...base, approvedFallbacks: Array(4).fill(approval) }).success,
      false
    );
  } finally {
    cleanup();
  }
});

test("a saved vault key never follows a caller-chosen x-provider-base-url", async () => {
  const cleanup = setupIsolatedEnv();
  try {
    const userId = "vault-redirect-user";
    await saveProviderCredential(userId, "anthropic", { apiKey: "sk-ant-saved-key" });
    const redirected = await resolveRequestProviderCredential(
      makeRequest({ "x-provider-base-url": EVIL_URL }, userId),
      { model: "claude-sonnet-5.5" }
    );
    assert.equal(redirected.apiKey, "sk-ant-saved-key");
    assert.equal(redirected.baseUrl, undefined);

    await saveProviderCredential(userId, "anthropic", {
      apiKey: "sk-ant-saved-key",
      baseUrl: "https://gateway.user.example/v1",
    });
    const withSavedEndpoint = await resolveRequestProviderCredential(
      makeRequest({ "x-provider-base-url": EVIL_URL }, userId),
      { model: "claude-sonnet-5.5" }
    );
    assert.equal(withSavedEndpoint.baseUrl, "https://gateway.user.example/v1");
  } finally {
    cleanup();
  }
});

test("concurrent OAuth refreshes share one token exchange and preserve unrelated server edits", async () => {
  const cleanup = setupIsolatedEnv();
  try {
    const userId = "oauth-refresh-race-user";
    await saveUserMcpServers(userId, [
      {
        name: "Tracker",
        url: "https://tracker.example.org/mcp",
        oauth: {
          accessToken: "old-access",
          refreshToken: "old-refresh",
          expiresAt: Date.now() - 10_000,
          tokenEndpoint: "https://auth.example.org/token",
          clientId: "sara-client",
        },
      },
    ]);

    let tokenCalls = 0;
    let releaseRefresh!: () => void;
    const refreshStarted = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    let allowFinish!: () => void;
    const waitToFinish = new Promise<void>((resolve) => {
      allowFinish = resolve;
    });

    const mockFetch = async () => {
      tokenCalls += 1;
      releaseRefresh();
      await waitToFinish;
      return new Response(
        JSON.stringify({
          access_token: "new-access",
          refresh_token: "new-refresh",
          expires_in: 3600,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const first = resolveUserConnectorTools(makeRequest({}, userId), mockFetch);
    const second = resolveUserConnectorTools(makeRequest({}, userId), mockFetch);
    await refreshStarted;

    // Simulate another server being added while the OAuth refresh is in flight.
    const current = await getUserMcpServers(userId);
    await saveUserMcpServers(userId, [
      ...current,
      { name: "Docs", url: "https://docs.example.org/mcp", bearerToken: "docs-token" },
    ]);

    allowFinish();
    const [res1, res2] = await Promise.all([first, second]);

    assert.equal(tokenCalls, 1);
    assert.equal(res1.mcpServers[0]?.bearerToken, "new-access");
    assert.equal(res2.mcpServers[0]?.bearerToken, "new-access");

    const saved = await getUserMcpServers(userId);
    assert.equal(saved.length, 2);
    const tracker = saved.find((s) => s.name === "Tracker");
    const docs = saved.find((s) => s.name === "Docs");
    assert.equal(tracker?.oauth?.accessToken, "new-access");
    assert.equal(tracker?.oauth?.refreshToken, "new-refresh");
    assert.equal(tracker?.oauth?.invalid, undefined);
    assert.equal(docs?.bearerToken, "docs-token");
  } finally {
    cleanup();
  }
});

test("a failed refresh never overwrites a grant another instance refreshed meanwhile", async () => {
  const cleanup = setupIsolatedEnv();
  try {
    const userId = "oauth-refresh-cross-instance-user";
    const expiring = {
      accessToken: "old-access",
      // Providers like Google keep the same refresh token across refreshes.
      refreshToken: "stable-refresh",
      expiresAt: Date.now() - 10_000,
      tokenEndpoint: "https://auth.example.org/token",
      clientId: "sara-client",
    };
    await saveUserMcpServers(userId, [
      { name: "Drive", url: "https://drive.example.org/mcp", oauth: expiring },
    ]);

    // This instance's token call fails after another instance has saved a fresh grant.
    const failingFetch = async () => {
      await saveUserMcpServers(userId, [
        {
          name: "Drive",
          url: "https://drive.example.org/mcp",
          oauth: {
            ...expiring,
            accessToken: "other-instance-access",
            expiresAt: Date.now() + 3_600_000,
          },
        },
      ]);
      return new Response(JSON.stringify({ error: "temporarily_unavailable" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      });
    };

    const result = await resolveUserConnectorTools(makeRequest({}, userId), failingFetch);

    assert.equal(result.mcpServers[0]?.bearerToken, "other-instance-access");
    const saved = await getUserMcpServers(userId);
    assert.equal(saved[0]?.oauth?.accessToken, "other-instance-access");
    assert.equal(saved[0]?.oauth?.invalid, undefined);
  } finally {
    cleanup();
  }
});

test("a chat can switch off installed plugins, servers and web search without touching the vault", async () => {
  const cleanup = setupIsolatedEnv();
  try {
    const userId = "tool-switch-user";
    await saveWebSearchConnector(userId, { service: "tavily", apiKey: "tvly-test-key" });
    await saveInstalledPlugins(userId, ["github-engineer", "incident-responder"]);
    await saveUserMcpServers(userId, [
      { name: "Docs", url: "https://docs.example.org/mcp", bearerToken: "docs-token" },
      { name: "Web Search", url: "https://ws.example.org/mcp", bearerToken: "ws-token" },
    ]);

    const everything = await resolveUserConnectorTools(makeRequest({}, userId));
    assert.equal(everything.mcpServers.length, 2);
    assert.ok(everything.webSearchFn);

    // Web search has its own entry: a server that happens to be named "Web Search" stays on.
    const noSearch = await resolveUserConnectorTools(
      makeRequest({}, userId, { disabledConnectors: ["@web-search"] })
    );
    assert.equal(noSearch.webSearchFn, undefined);
    assert.deepEqual(
      noSearch.mcpServers.map((server) => server.name),
      ["Docs", "Web Search"]
    );

    const noDocs = await resolveUserConnectorTools(
      makeRequest({}, userId, {
        disabledConnectors: ["docs"],
        disabledPluginIds: ["incident-responder"],
      })
    );
    assert.deepEqual(
      noDocs.mcpServers.map((server) => server.name),
      ["Web Search"]
    );
    assert.ok(noDocs.webSearchFn);
    const githubName = getCatalogPlugin("github-engineer")?.name ?? "";
    const incidentName = getCatalogPlugin("incident-responder")?.name ?? "";
    assert.ok(githubName && incidentName);
    assert.ok(everything.pluginInstructions?.includes(`### ${incidentName} plugin`));
    assert.ok(noDocs.pluginInstructions?.includes(`### ${githubName} plugin`));
    assert.equal(noDocs.pluginInstructions?.includes(`### ${incidentName} plugin`), false);

    const nothing = await resolveUserConnectorTools(
      makeRequest({}, userId, {
        disabledConnectors: ["Docs", "Web Search", "@web-search"],
        disabledPluginIds: ["github-engineer", "incident-responder"],
      })
    );
    assert.equal(nothing.mcpServers.length, 0);
    assert.equal(nothing.webSearchFn, undefined);
    assert.equal(nothing.pluginInstructions, undefined);

    // Switching off is per request: the vault is unchanged.
    assert.equal((await getUserMcpServers(userId)).length, 2);
  } finally {
    cleanup();
  }
});

test("same-turn OAuth refresh failure removes the connector from connectedConnectorIds and plugin gap lines", async () => {
  const cleanup = setupIsolatedEnv();
  try {
    const userId = "oauth-refresh-gap-user";
    await saveInstalledPlugins(userId, ["incident-responder"]);
    await saveUserMcpServers(userId, [
      {
        name: "Sentry",
        catalogId: "sentry",
        url: "https://mcp.sentry.dev/mcp",
        oauth: {
          accessToken: "expired-access",
          refreshToken: "expired-refresh",
          expiresAt: Date.now() - 10_000,
          tokenEndpoint: "https://auth.example.org/token",
          clientId: "sara-client",
        },
      },
    ]);

    const failingFetch = async () =>
      new Response(JSON.stringify({ error: "invalid_grant" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });

    const result = await resolveUserConnectorTools(makeRequest({}, userId), failingFetch);
    assert.equal(result.connectedConnectorIds?.includes("sentry") ?? false, false);
    assert.ok(result.pluginInstructions?.includes("Not connected:"));
    assert.ok(result.pluginInstructions?.includes("Sentry"));
  } finally {
    cleanup();
  }
});

test("switching off @web-search for one chat does not claim web search is not set up", async () => {
  const cleanup = setupIsolatedEnv();
  try {
    const userId = "web-search-off-plugin-user";
    await saveWebSearchConnector(userId, { service: "tavily", apiKey: "tvly-test-key" });
    await saveInstalledPlugins(userId, ["deep-researcher"]);

    const result = await resolveUserConnectorTools(
      makeRequest({}, userId, { disabledConnectors: ["@web-search"] })
    );
    assert.equal(result.webSearchFn, undefined);
    assert.ok(result.pluginInstructions?.includes("### Deep Researcher plugin"));
    assert.equal(result.pluginInstructions?.includes("Web search isn't set up"), false);
  } finally {
    cleanup();
  }
});

test("saveInstalledPlugins deduplicates and drops unknown plugin IDs", async () => {
  const cleanup = setupIsolatedEnv();
  try {
    const userId = "plugin-dedup-user";
    await saveInstalledPlugins(userId, [
      "github-engineer",
      "not-a-real-plugin",
      "github-engineer",
      "deep-researcher",
    ]);
    assert.deepEqual(await getInstalledPlugins(userId), ["github-engineer", "deep-researcher"]);
  } finally {
    cleanup();
  }
});
