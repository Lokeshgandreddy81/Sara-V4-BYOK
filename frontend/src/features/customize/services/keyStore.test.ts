import assert from "node:assert/strict";
import { test } from "node:test";
import { ensureModelCatalog } from "./modelCatalog";
import type { ProviderId } from "@charan-interiors/contracts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatAuthContext, type ChatAuthContextValue } from "../../../app/auth/chatAuthState";
import {
  fetchAccountCredentialRequest,
  fetchAccountProviders,
  getProviderChatRequestConfig,
  getKeyForModel,
  hasKeyForModel,
  hasKeyForProvider,
  getUrlsForUser,
  migrateStoredUrlGroups,
  purgeSensitiveKeysFromPersistentStorage,
  getCustomModelId,
  saveCustomModelId,
  getCustomModelProvider,
  saveCustomModelProvider,
  getProviderDiscovery,
  getStoredBaseUrls,
  invalidateProviderDiscovery,
  verifyAndFetchProviderModels,
  verifyProviderModelProbe,
  clearProviderSessionState,
  getAccountProviderConnections,
  parseAccountConnections,
  useProviderKeys,
} from "./keyStore";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test("provider status requests stay isolated when the signed-in account changes", async () => {
  const accountA = deferred<Response>();
  const accountB = deferred<Response>();
  const requestedUserIds: Array<string | undefined> = [];
  const fetchFor =
    (response: Promise<Response>) =>
    async (_input: RequestInfo | URL, _init?: RequestInit, expectedUserId?: string) => {
      requestedUserIds.push(expectedUserId);
      return response;
    };

  const requestA = fetchAccountProviders("customize-account-a", fetchFor(accountA.promise));
  const requestB = fetchAccountProviders("customize-account-b", fetchFor(accountB.promise));

  accountA.resolve(new Response(JSON.stringify({ providers: ["openai"] }), { status: 200 }));
  assert.deepEqual(await requestA, ["openai"] satisfies ProviderId[]);

  accountB.resolve(new Response(JSON.stringify({ providers: ["google"] }), { status: 200 }));
  assert.deepEqual(await requestB, ["google"] satisfies ProviderId[]);
  assert.deepEqual(requestedUserIds, ["customize-account-a", "customize-account-b"]);
});

test("credential reads and mutations carry the identity captured by the caller", async () => {
  const calls: Array<{ url: RequestInfo | URL; method: string; expectedUserId?: string }> = [];
  const fetchForUser = async (
    url: RequestInfo | URL,
    init: RequestInit = {},
    expectedUserId?: string
  ) => {
    calls.push({ url, method: init.method ?? "GET", expectedUserId });
    return new Response(null, { status: 204 });
  };

  await fetchAccountCredentialRequest("account-a", "/api/credentials", {}, fetchForUser);
  await fetchAccountCredentialRequest(
    "account-a",
    "/api/credentials",
    { method: "PUT" },
    fetchForUser
  );
  await fetchAccountCredentialRequest(
    "account-a",
    "/api/credentials",
    { method: "PATCH" },
    fetchForUser
  );
  await fetchAccountCredentialRequest(
    "account-a",
    "/api/credentials/openai",
    { method: "DELETE" },
    fetchForUser
  );

  assert.deepEqual(calls, [
    { url: "/api/credentials", method: "GET", expectedUserId: "account-a" },
    { url: "/api/credentials", method: "PUT", expectedUserId: "account-a" },
    { url: "/api/credentials", method: "PATCH", expectedUserId: "account-a" },
    { url: "/api/credentials/openai", method: "DELETE", expectedUserId: "account-a" },
  ]);
});

test("saved provider endpoints stay scoped to the account that configured them", () => {
  const groups = migrateStoredUrlGroups(
    {
      "customize-account-a": { openai: "https://account-a.example/v1/" },
      "customize-account-b": { openai: "https://account-b.example/v1" },
    },
    { openai: "https://legacy.example/v1" }
  );

  assert.deepEqual(getUrlsForUser(groups, "customize-account-a"), {
    openai: "https://account-a.example/v1/",
  });
  assert.deepEqual(getUrlsForUser(groups, "customize-account-b"), {
    openai: "https://account-b.example/v1",
  });
  assert.deepEqual(getUrlsForUser(groups), {});
});

test("legacy provider endpoints migrate to anonymous scope and never to a signed-in account", () => {
  const groups = migrateStoredUrlGroups(undefined, {
    openai: " https://legacy.example/v1/ ",
    invalid: "https://ignored.example/v1",
  });

  assert.deepEqual(getUrlsForUser(groups), { openai: "https://legacy.example/v1/" });
  assert.deepEqual(getUrlsForUser(groups, "new-account"), {});
});

test("chat provider config selects endpoint by the request's current account", () => {
  const originalWindow = globalThis.window;
  const entries = new Map<string, string>([
    [
      "openedup_byok_urls_v2",
      JSON.stringify({
        "account-a": { openai: "https://account-a.example/v1" },
        "account-b": { openai: "https://account-b.example/v1" },
        __anonymous__: { openai: "https://anonymous.example/v1" },
      }),
    ],
  ]);
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key: string) => entries.get(key) ?? null,
        setItem: (key: string, value: string) => entries.set(key, value),
        removeItem: (key: string) => entries.delete(key),
      },
    } as unknown as Window & typeof globalThis,
  });

  try {
    assert.equal(
      getProviderChatRequestConfig("gpt-6-astra", "account-b").headers["x-provider-base-url"],
      "https://account-b.example/v1"
    );
    assert.equal(
      getProviderChatRequestConfig("gpt-6-astra", "account-b").headers["X-Expected-User-Id"],
      "account-b"
    );
    assert.equal(
      getProviderChatRequestConfig("gpt-6-astra", null).headers["x-provider-base-url"],
      "https://anonymous.example/v1"
    );
    assert.equal(
      getProviderChatRequestConfig("gpt-6-astra", null).headers["X-Expected-User-Id"],
      undefined
    );
  } finally {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: originalWindow,
    });
  }
});

test("purgeSensitiveKeysFromPersistentStorage removes legacy keys from storage", () => {
  const originalWindow = globalThis.window;
  const storage = new Map<string, string>([
    ["openedup_byok_keys_v1", JSON.stringify({ openai: "sk-secret-legacy" })],
  ]);
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => storage.set(k, v),
        removeItem: (k: string) => storage.delete(k),
      },
      sessionStorage: {
        removeItem: (k: string) => storage.delete(k),
      },
    } as unknown as Window & typeof globalThis,
  });

  try {
    assert.ok(storage.has("openedup_byok_keys_v1"));
    purgeSensitiveKeysFromPersistentStorage();
    assert.equal(storage.has("openedup_byok_keys_v1"), false);
  } finally {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: originalWindow,
    });
  }
});

test("custom model and provider persistence handles valid values and fallback defaults", () => {
  const originalWindow = globalThis.window;
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => storage.set(k, v),
        removeItem: (k: string) => storage.delete(k),
      },
      dispatchEvent: () => true,
    } as unknown as Window & typeof globalThis,
  });

  try {
    // Model ID
    assert.equal(getCustomModelId(), "");
    saveCustomModelId("  qwen-2.5-coder-32b  ");
    assert.equal(getCustomModelId(), "qwen-2.5-coder-32b");
    saveCustomModelId("   ");
    assert.equal(getCustomModelId(), "");

    // Model Provider
    assert.equal(getCustomModelProvider(), "custom");
    saveCustomModelProvider("anthropic");
    assert.equal(getCustomModelProvider(), "anthropic");
    // Invalid provider in storage defaults safely to 'custom'
    storage.set("openedup_byok_custom_provider_v1", "invalid_unsupported_provider");
    assert.equal(getCustomModelProvider(), "custom");
  } finally {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: originalWindow,
    });
  }
});

function installMemoryWindow(storage = new Map<string, string>()) {
  const originalWindow = globalThis.window;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => storage.set(k, v),
        removeItem: (k: string) => storage.delete(k),
      },
      dispatchEvent: () => true,
    } as unknown as Window & typeof globalThis,
  });
  return {
    storage,
    restore: () =>
      Object.defineProperty(globalThis, "window", { configurable: true, value: originalWindow }),
  };
}

test("account credential list hydrates saved endpoints for this device, replacing stale ones", async () => {
  const { restore } = installMemoryWindow(
    new Map([
      [
        "openedup_byok_urls_v2",
        JSON.stringify({
          "sync-account": { anthropic: "https://stale-cleared-elsewhere.example/v1" },
          __anonymous__: { openai: "https://anonymous.example/v1" },
        }),
      ],
    ])
  );
  try {
    const respond = async () =>
      new Response(
        JSON.stringify({
          providers: ["openai", "anthropic"],
          baseUrls: { openai: "https://gateway.example/v1", google: "http://insecure.example" },
        }),
        { status: 200 }
      );
    await fetchAccountProviders("sync-account", respond);
    assert.deepEqual(getStoredBaseUrls("sync-account"), { openai: "https://gateway.example/v1" });
    assert.deepEqual(getStoredBaseUrls(null), { openai: "https://anonymous.example/v1" });
  } finally {
    restore();
  }
});

test("invalidating a provider drops only its discovered models and availability", async () => {
  const { restore } = installMemoryWindow();
  try {
    const respond = async (input: RequestInfo | URL) => {
      const provider = String(input).split("/")[3];
      return new Response(
        JSON.stringify({
          valid: true,
          models: [{ id: `${provider}-catalog`, available: true }],
          discoveredModels: [{ id: `${provider}-live` }],
        }),
        { status: 200 }
      );
    };
    await verifyAndFetchProviderModels("openai", {
      userId: "discovery-user",
      fetchCredentials: respond,
    });
    await verifyAndFetchProviderModels("deepseek", {
      userId: "discovery-user",
      fetchCredentials: respond,
    });
    assert.deepEqual(
      Object.keys(getProviderDiscovery("discovery-user").discoveredModelsByProvider),
      ["openai", "deepseek"]
    );

    invalidateProviderDiscovery("discovery-user", "openai");
    const after = getProviderDiscovery("discovery-user");
    assert.deepEqual(Object.keys(after.discoveredModelsByProvider), ["deepseek"]);
    assert.deepEqual(Object.keys(after.providerAvailabilityByProvider), ["deepseek"]);
    assert.deepEqual(getProviderDiscovery("other-user").discoveredModelsByProvider, {});
  } finally {
    restore();
  }
});

test("custom model settings are scoped per account and never leak across accounts", () => {
  const { storage, restore } = installMemoryWindow();
  try {
    saveCustomModelId("account-a-model", "account-a");
    saveCustomModelProvider("deepseek", "account-a");
    saveCustomModelId("signed-out-model", null);

    assert.equal(getCustomModelId("account-a"), "account-a-model");
    assert.equal(getCustomModelProvider("account-a"), "deepseek");
    assert.equal(getCustomModelId("account-b"), "");
    assert.equal(getCustomModelProvider("account-b"), "custom");
    assert.equal(getCustomModelId(null), "signed-out-model");
    // Pre-scoping values stay signed-out only.
    assert.equal(storage.get("openedup_byok_custom_model_v1"), "signed-out-model");
  } finally {
    restore();
  }
});

test("custom-model request fields follow the request's account, not the active one", () => {
  const { restore } = installMemoryWindow();
  try {
    saveCustomModelId("account-a-model", "account-a");
    saveCustomModelProvider("deepseek", "account-a");

    const accountA = getProviderChatRequestConfig("custom-model", "account-a");
    assert.deepEqual(accountA.customModelFields, {
      customModel: "account-a-model",
      customProvider: "deepseek",
    });
    assert.equal(accountA.modelName, "account-a-model");

    const accountB = getProviderChatRequestConfig("custom-model", "account-b");
    assert.deepEqual(accountB.customModelFields, { customProvider: "custom" });
    assert.equal(accountB.headers["X-Expected-User-Id"], "account-b");
  } finally {
    restore();
  }
});

/** Renders `useProviderKeys()` inside a real auth context and returns what the hook exposed. */
function renderProviderKeys(uid: string | null): ReturnType<typeof useProviderKeys> {
  const auth: ChatAuthContextValue = {
    user: uid ? { uid, email: null, displayName: null } : null,
    loading: false,
    signInError: null,
    signIn: async () => {},
    signOut: async () => {},
    getIdToken: async () => null,
  };
  let captured: ReturnType<typeof useProviderKeys> | undefined;
  function Probe() {
    captured = useProviderKeys();
    return null;
  }
  renderToStaticMarkup(
    createElement(ChatAuthContext.Provider, { value: auth }, createElement(Probe))
  );
  assert.ok(captured, "hook rendered");
  return captured;
}

test("signed-out sessions can neither verify, save nor send a provider key", async () => {
  const { storage, restore } = installMemoryWindow();
  try {
    await assert.rejects(verifyAndFetchProviderModels("openai"), /Sign in to connect/);
    await assert.rejects(verifyProviderModelProbe("openai", "gpt-6-astra"), /Sign in to connect/);
    const signedOut = renderProviderKeys(null);
    await assert.rejects(signedOut.setProviderKey("openai", "sk-signed-out"), /Sign in to connect/);
    assert.equal(signedOut.connectedCount, 0);
    assert.equal(signedOut.hasKey("openai"), false);
    assert.equal(
      getProviderChatRequestConfig("gpt-6-astra", null).headers["x-provider-key"],
      undefined
    );
    assert.doesNotMatch(JSON.stringify([...storage.values()]), /sk-signed-out/);
  } finally {
    restore();
  }
});

test("useProviderKeys exposes only the signed-in account's vault providers", async () => {
  const { restore } = installMemoryWindow();
  try {
    await fetchAccountProviders("hook-account", async () =>
      Response.json({ providers: ["anthropic"], baseUrls: {} })
    );
    const signedIn = renderProviderKeys("hook-account");
    assert.equal(signedIn.hasKey("anthropic"), true);
    assert.equal(signedIn.hasKey("deepseek"), false);
    assert.equal(renderProviderKeys("other-account").hasKey("anthropic"), false);
    assert.equal(renderProviderKeys(null).connectedCount, 0);
  } finally {
    clearProviderSessionState();
    restore();
  }
});

test("unresolved saved models never use fallback Google credentials", () => {
  const { restore } = installMemoryWindow();
  try {
    const id = "openrouter/openai/unknown-model";
    assert.equal(getKeyForModel(id, null).provider, "openrouter");
    assert.throws(() => getProviderChatRequestConfig(id, null), /Model unavailable/);
  } finally {
    restore();
  }
});

test("one OpenRouter vault key connects both the custom and openrouter providers", async () => {
  const { restore } = installMemoryWindow();
  await ensureModelCatalog();
  try {
    await fetchAccountProviders("shared-openrouter-account", async () =>
      Response.json({ providers: ["openrouter"], baseUrls: {} })
    );
    assert.equal(hasKeyForProvider("custom", "shared-openrouter-account"), true);
    assert.equal(
      hasKeyForModel("openrouter/openai/gpt-oss-120b", "shared-openrouter-account"),
      true
    );
    const signedIn = renderProviderKeys("shared-openrouter-account");
    assert.equal(signedIn.hasKey("custom"), true);
    assert.equal(signedIn.hasAccessToFreeModels, true);
    assert.equal(
      getProviderChatRequestConfig("custom-model", "shared-openrouter-account").headers[
        "x-provider-key"
      ],
      undefined
    );
  } finally {
    clearProviderSessionState();
    restore();
  }
});

test("a custom key saved for another endpoint is never shared with openrouter", async () => {
  await ensureModelCatalog();
  const { restore } = installMemoryWindow();
  try {
    await fetchAccountProviders("gateway-account", async () =>
      Response.json({ providers: ["custom"], baseUrls: { custom: "https://gateway.example/v1" } })
    );
    assert.equal(hasKeyForProvider("custom", "gateway-account"), true);
    assert.equal(hasKeyForProvider("openrouter", "gateway-account"), false);
    assert.equal(renderProviderKeys("gateway-account").hasKey("openrouter"), false);
  } finally {
    clearProviderSessionState();
    restore();
  }
});

test("account credential list carries sign-in connections per account, never keys", async () => {
  const response = () =>
    new Response(
      JSON.stringify({
        providers: ["openrouter", "anthropic"],
        connections: {
          openrouter: { method: "oauth_pkce", connectedAt: 1_765_000_000_000 },
          anthropic: { method: "password", connectedAt: 1 },
          "not-a-provider": { method: "oauth_pkce", connectedAt: 1 },
        },
      }),
      { status: 200 }
    );
  await fetchAccountProviders("signin-account-a", async () => response());
  assert.deepEqual(getAccountProviderConnections("signin-account-a"), {
    openrouter: { method: "oauth_pkce", connectedAt: 1_765_000_000_000 },
  });
  assert.deepEqual(getAccountProviderConnections("signin-account-b"), {});
  assert.deepEqual(getAccountProviderConnections(null), {});

  clearProviderSessionState();
  assert.deepEqual(getAccountProviderConnections("signin-account-a"), {});

  assert.deepEqual(parseAccountConnections(undefined), {});
  assert.deepEqual(parseAccountConnections([{ method: "oauth_pkce" }]), {});
  assert.deepEqual(
    parseAccountConnections({ openrouter: { method: "oauth_pkce", connectedAt: Number.NaN } }),
    {}
  );
});
