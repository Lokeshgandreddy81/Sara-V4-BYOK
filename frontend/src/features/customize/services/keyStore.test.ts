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
  clearMemoryKeys,
  getStoredKeys,
  saveStoredKey,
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

test("clearMemoryKeys leaves zero in-memory provider keys and writes none to storage", () => {
  const { storage, restore } = installMemoryWindow();
  try {
    saveStoredKey("openai", "sk-signed-out-memory-key", undefined, null);
    assert.equal(getStoredKeys().openai, "sk-signed-out-memory-key");
    assert.doesNotMatch(JSON.stringify([...storage.values()]), /sk-signed-out-memory-key/);

    clearMemoryKeys();
    assert.deepEqual(getStoredKeys(), {});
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

test("signed-out discovery sends only the in-memory key to the public probe and stays in memory", async () => {
  const { storage, restore } = installMemoryWindow();
  const requests: Array<{ url: string; body: Record<string, string> }> = [];
  const fetchPublic = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({ url: String(input), body: JSON.parse(String(init?.body)) });
    return String(input).includes("/models/check") && requests.at(-1)?.body.modelId
      ? Response.json({ test: { ok: true, message: "OK" } })
      : Response.json({ valid: true, models: [], discoveredModels: [{ id: "gpt-live" }] });
  }) as typeof fetch;
  try {
    clearMemoryKeys();
    await assert.rejects(
      verifyAndFetchProviderModels("openai", { fetchPublic }),
      /Add your OpenAI API key first/
    );
    assert.equal(requests.length, 0);

    saveStoredKey("openai", "sk-signed-out-probe-key", undefined, null);
    const result = await verifyAndFetchProviderModels("openai", { fetchPublic });
    assert.deepEqual(result.discoveredModels, [{ id: "gpt-live", name: "gpt-live" }]);
    assert.deepEqual(requests[0], {
      url: "/api/public/credentials/openai/models/check",
      body: { apiKey: "sk-signed-out-probe-key" },
    });
    assert.deepEqual(getProviderDiscovery(null).discoveredModelsByProvider.openai, [
      { id: "gpt-live", name: "gpt-live" },
    ]);
    // Signed-out discovery never appears under an account.
    assert.deepEqual(getProviderDiscovery("some-account").discoveredModelsByProvider, {});

    const probe = await verifyProviderModelProbe("openai", "gpt-6-astra", { fetchPublic });
    assert.equal(probe.ok, true);
    assert.deepEqual(requests[1]?.body, {
      modelId: "gpt-6-astra",
      apiKey: "sk-signed-out-probe-key",
    });
    assert.doesNotMatch(JSON.stringify([...storage.values()]), /sk-signed-out-probe-key/);

    clearMemoryKeys();
    assert.deepEqual(getProviderDiscovery(null).discoveredModelsByProvider, {});
  } finally {
    clearMemoryKeys();
    restore();
  }
});

test("signed-out discovery refuses custom endpoints before sending any request", async () => {
  const { restore } = installMemoryWindow();
  let calls = 0;
  const fetchPublic = (async () => {
    calls += 1;
    return Response.json({ valid: true, models: [], discoveredModels: [] });
  }) as typeof fetch;
  try {
    saveStoredKey("openai", "sk-signed-out-key", "https://gateway.example/v1", null);
    await assert.rejects(
      verifyAndFetchProviderModels("openai", { fetchPublic }),
      /Sign in to verify a key against a custom endpoint/
    );
    await assert.rejects(
      verifyProviderModelProbe("openai", "gpt-6-astra", {
        fetchPublic,
        baseUrl: "https://1.1.1.1/v1",
      }),
      /custom endpoint/
    );
    assert.equal(calls, 0);

    // The provider's own catalog endpoint is not "custom", with or without a trailing slash.
    await verifyAndFetchProviderModels("openai", {
      fetchPublic,
      baseUrl: "https://api.openai.com/v1/",
    });
    assert.equal(calls, 1);
  } finally {
    clearMemoryKeys();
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

test("useProviderKeys exposes signed-out memory keys and discovery only while signed out", async () => {
  const { restore } = installMemoryWindow();
  try {
    clearMemoryKeys();
    saveStoredKey("deepseek", "sk-signed-out-hook-key", undefined, null);
    await verifyAndFetchProviderModels("deepseek", {
      fetchPublic: (async () =>
        Response.json({
          valid: true,
          models: [],
          discoveredModels: [{ id: "ds-live" }],
        })) as typeof fetch,
    });

    const signedOut = renderProviderKeys(null);
    assert.equal(signedOut.hasKey("deepseek"), true);
    assert.equal(signedOut.hasKey("openai"), false);
    assert.equal(signedOut.hasKeyForModel("deepseek-v4.1-flash"), true);
    assert.equal(signedOut.connectedCount, 1);
    assert.deepEqual(signedOut.discoveredModelsByProvider.deepseek, [
      { id: "ds-live", name: "ds-live" },
    ]);

    // An account sees its own vault providers, never the signed-out discovery cache.
    await fetchAccountProviders("hook-account", async () =>
      Response.json({ providers: ["anthropic"], baseUrls: {} })
    );
    clearMemoryKeys();
    const signedIn = renderProviderKeys("hook-account");
    assert.equal(signedIn.hasKey("anthropic"), true);
    assert.equal(signedIn.hasKey("deepseek"), false);
    assert.deepEqual(signedIn.discoveredModelsByProvider, {});

    // Sign-out (clearMemoryKeys) leaves the signed-out view with nothing connected.
    const afterSignOut = renderProviderKeys(null);
    assert.equal(afterSignOut.connectedCount, 0);
    assert.deepEqual(afterSignOut.discoveredModelsByProvider, {});
  } finally {
    clearMemoryKeys();
    restore();
  }
});

test("unresolved saved models never use fallback Google credentials", () => {
  const { restore } = installMemoryWindow();
  try {
    clearMemoryKeys();
    saveStoredKey("google", "google-memory-key", undefined, null);
    const id = "openrouter/openai/unknown-model";
    assert.equal(getKeyForModel(id, null).provider, "openrouter");
    assert.equal(getKeyForModel(id, null).apiKey, "");
    assert.throws(() => getProviderChatRequestConfig(id, null), /Model unavailable/);
  } finally {
    clearMemoryKeys();
    restore();
  }
});

test("one OpenRouter key connects both the custom and openrouter providers", async () => {
  const { restore } = installMemoryWindow();
  await ensureModelCatalog();
  const catalogModel = "openrouter/openai/gpt-oss-120b";
  try {
    clearMemoryKeys();
    // Signed out: a key saved under the free/custom provider also serves the full catalog.
    saveStoredKey("custom", "sk-or-v1-shared-memory", undefined, null);
    assert.equal(hasKeyForProvider("openrouter", null), true);
    assert.equal(hasKeyForModel(catalogModel, null), true);
    assert.equal(getKeyForModel(catalogModel, null).apiKey, "sk-or-v1-shared-memory");
    assert.equal(
      getProviderChatRequestConfig(catalogModel, null).headers["x-provider-key"],
      "sk-or-v1-shared-memory"
    );
    const signedOut = renderProviderKeys(null);
    assert.equal(signedOut.hasKey("openrouter"), true);
    assert.equal(signedOut.hasKey("groq"), false);

    // Signed in: an openrouter vault key marks custom connected; the backend supplies the key.
    clearMemoryKeys();
    await fetchAccountProviders("shared-openrouter-account", async () =>
      Response.json({ providers: ["openrouter"], baseUrls: {} })
    );
    assert.equal(hasKeyForProvider("custom", "shared-openrouter-account"), true);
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
    clearMemoryKeys();
    restore();
  }
});

test("a custom key saved for another endpoint is never shared with openrouter", async () => {
  await ensureModelCatalog();
  const { restore } = installMemoryWindow();
  try {
    clearMemoryKeys();
    saveStoredKey("custom", "sk-gateway-only", "https://gateway.example/v1", null);
    assert.equal(hasKeyForProvider("custom", null), true);
    assert.equal(hasKeyForProvider("openrouter", null), false);
    assert.equal(getKeyForModel("openrouter/openai/gpt-oss-120b", null).apiKey, "");
    assert.equal(renderProviderKeys(null).hasKey("openrouter"), false);
  } finally {
    clearMemoryKeys();
    restore();
  }
});
