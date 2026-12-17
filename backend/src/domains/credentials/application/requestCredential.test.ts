import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Request } from "express";
import { ChatRequestSchema, PROVIDER_CATALOG } from "@charan-interiors/contracts";
import {
  resolveRequestProviderCredential,
  resolveCrossProviderFallbackCredentials,
} from "./requestCredential.js";
import { saveProviderCredential } from "./credentialVault.js";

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

function makeRequest(headers: Record<string, string>, uid?: string): Request {
  return { headers, ...(uid ? { principal: { uid } } : {}) } as unknown as Request;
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
