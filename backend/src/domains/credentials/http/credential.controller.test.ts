import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import { syncBuiltinESMExports } from "node:module";
import type { Request, Response } from "express";
import {
  listCredentials,
  putCredential,
  updateCredentialEndpoint,
  removeCredential,
  getAttestation,
  parseGoogleModelProbeResponse,
  checkProviderModels,
} from "./credential.controller.js";
import {
  CredentialDecryptionError,
  getProviderCredential,
  saveProviderCredential,
} from "../application/credentialVault.js";
import { resolveRequestProviderCredential } from "../application/requestCredential.js";
import { getChatDatabase } from "../../../platform/database/chatDatabase.js";

function setupIsolatedEnv() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "controller-test-"));
  const origEnv = { ...process.env };
  process.env["CHAT_DB_PATH"] = ":memory:";
  process.env["KEY_STORAGE_DIR"] = tmpDir;
  delete process.env["BYOK_ENCRYPTION_KEY"];
  process.env["NODE_ENV"] = "test";

  return {
    tmpDir,
    cleanup: () => {
      process.env = origEnv;
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup error
      }
    },
  };
}

function mockResponse() {
  let statusCode = 200;
  let jsonBody: unknown = undefined;
  let ended = false;

  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      jsonBody = payload;
      ended = true;
      return res;
    },
    end() {
      ended = true;
      return res;
    },
    get statusCode() {
      return statusCode;
    },
    get body() {
      return jsonBody;
    },
    get ended() {
      return ended;
    },
  } as unknown as Response & { statusCode: number; body: unknown; ended: boolean };

  return res;
}

test("Google model probe reports useful safe completion diagnostics", () => {
  const budgetExceeded = parseGoogleModelProbeResponse(
    { candidates: [{ finishReason: "MAX_TOKENS" }] },
    "Gemini"
  );
  assert.equal(budgetExceeded.ok, false);
  assert.equal(budgetExceeded.finishReason, "MAX_TOKENS");
  assert.match(budgetExceeded.message, /output budget/i);

  const promptBlocked = parseGoogleModelProbeResponse(
    { promptFeedback: { blockReason: "SAFETY" } },
    "Gemini"
  );
  assert.equal(promptBlocked.ok, false);
  assert.equal(promptBlocked.blockReason, "SAFETY");
  assert.match(promptBlocked.message, /blocked the test prompt/i);

  const successful = parseGoogleModelProbeResponse(
    { candidates: [{ content: { parts: [{ text: "OK" }] }, finishReason: "STOP" }] },
    "Gemini"
  );
  assert.equal(successful.ok, true);
  assert.equal(successful.finishReason, "STOP");

  const untrustedDiagnostics = parseGoogleModelProbeResponse(
    {
      candidates: [{ finishReason: "private-provider-detail" }],
      promptFeedback: { blockReason: "key=secret-provider-key" },
    },
    "Gemini"
  );
  assert.equal(untrustedDiagnostics.finishReason, undefined);
  assert.equal(untrustedDiagnostics.blockReason, undefined);
  assert.doesNotMatch(
    JSON.stringify(untrustedDiagnostics),
    /secret-provider-key|private-provider-detail/
  );
});

test("Credential HTTP Controller: list, put, patch endpoint, and remove", async () => {
  const { cleanup } = setupIsolatedEnv();
  try {
    const userId = "test-http-user";
    const reqBase = {
      principal: { uid: userId },
    } as unknown as Request;

    // 1. Initial list should be empty
    const listRes1 = mockResponse();
    await listCredentials(reqBase, listRes1);
    assert.equal(listRes1.statusCode, 200);
    assert.deepEqual(listRes1.body, {
      providers: [],
      unavailableProviders: [],
      baseUrls: {},
      connections: {},
    });

    // 2. Put credential
    const putReq = {
      ...reqBase,
      body: {
        provider: "anthropic",
        apiKey: "sk-ant-test-controller-123",
      },
    } as unknown as Request;
    const putRes = mockResponse();
    await putCredential(putReq, putRes);
    assert.equal(putRes.statusCode, 204);
    assert.equal(putRes.ended, true);

    // Verify it is in database
    const saved = await getProviderCredential(userId, "anthropic");
    assert.equal(saved?.apiKey, "sk-ant-test-controller-123");

    // 3. List should now contain anthropic
    const listRes2 = mockResponse();
    await listCredentials(reqBase, listRes2);
    assert.equal(listRes2.statusCode, 200);
    assert.deepEqual(listRes2.body, {
      providers: ["anthropic"],
      unavailableProviders: [],
      baseUrls: {},
      connections: {},
    });

    // 4. Update endpoint successfully
    const patchReq = {
      ...reqBase,
      body: {
        provider: "anthropic",
        baseUrl: "https://custom.anthropic.endpoint/v1",
        apiKey: "sk-ant-test-controller-123",
      },
    } as unknown as Request;
    const patchRes = mockResponse();
    await updateCredentialEndpoint(patchReq, patchRes);
    assert.equal(patchRes.statusCode, 204);

    const updated = await getProviderCredential(userId, "anthropic");
    assert.equal(updated?.apiKey, "sk-ant-test-controller-123");
    assert.equal(updated?.baseUrl, "https://custom.anthropic.endpoint/v1");

    // 4a. Reject endpoint schemes that provider dispatch will not use.
    const invalidEndpointReq = {
      ...reqBase,
      body: {
        provider: "anthropic",
        baseUrl: "http://localhost:1234/v1",
      },
    } as unknown as Request;
    const invalidEndpointRes = mockResponse();
    await updateCredentialEndpoint(invalidEndpointReq, invalidEndpointRes);
    assert.equal(invalidEndpointRes.statusCode, 400);
    assert.match((invalidEndpointRes.body as { error: string }).error, /must use HTTPS/);
    const afterInvalidEndpoint = await getProviderCredential(userId, "anthropic");
    assert.equal(afterInvalidEndpoint?.baseUrl, "https://custom.anthropic.endpoint/v1");

    // 4b. Replacing a key without sending an endpoint preserves the saved endpoint.
    const replaceKeyReq = {
      ...reqBase,
      body: {
        provider: "anthropic",
        apiKey: "sk-ant-replacement-key",
      },
    } as unknown as Request;
    const replaceKeyRes = mockResponse();
    await putCredential(replaceKeyReq, replaceKeyRes);
    assert.equal(replaceKeyRes.statusCode, 204);
    const replaced = await getProviderCredential(userId, "anthropic");
    assert.equal(replaced?.apiKey, "sk-ant-replacement-key");
    assert.equal(replaced?.baseUrl, "https://custom.anthropic.endpoint/v1");

    // 5. Update endpoint for non-existent credential returns 404
    const patchReq404 = {
      ...reqBase,
      body: {
        provider: "openai",
        baseUrl: "https://custom.openai.com",
        apiKey: "sk-openai-not-saved-123",
      },
    } as unknown as Request;
    const patchRes404 = mockResponse();
    await updateCredentialEndpoint(patchReq404, patchRes404);
    assert.equal(patchRes404.statusCode, 404);
    assert.deepEqual(patchRes404.body, { error: "No saved provider credential exists." });

    // 6. Update endpoint when ciphertext is corrupted returns 422
    const db = getChatDatabase();
    db.prepare(
      "UPDATE provider_credentials SET ciphertext = ? WHERE user_id = ? AND provider_id = ?"
    ).run(crypto.randomBytes(40), userId, "anthropic");

    const patchReq422 = {
      ...reqBase,
      body: {
        provider: "anthropic",
        baseUrl: "https://new-url.com",
        apiKey: "sk-ant-replacement-key",
      },
    } as unknown as Request;
    const patchRes422 = mockResponse();
    await updateCredentialEndpoint(patchReq422, patchRes422);
    assert.equal(patchRes422.statusCode, 422);
    const errorBody = patchRes422.body as { error?: string };
    assert.ok(errorBody?.error?.includes("cannot be decrypted"));

    // 7. Remove credential
    const removeReq = {
      ...reqBase,
      params: { provider: "anthropic" },
    } as unknown as Request;
    const removeRes = mockResponse();
    await removeCredential(removeReq, removeRes);
    assert.equal(removeRes.statusCode, 204);

    // Verify it is gone
    const listRes3 = mockResponse();
    await listCredentials(reqBase, listRes3);
    assert.deepEqual(listRes3.body, {
      providers: [],
      unavailableProviders: [],
      baseUrls: {},
      connections: {},
    });

    // 8. Attestation and vault health query
    const attestRes = mockResponse();
    getAttestation(reqBase, attestRes);
    assert.equal(attestRes.statusCode, 200);
    const attestBody = attestRes.body as {
      attestation?: { status: string; algorithm: string };
      health?: { healthy: boolean };
    };
    assert.equal(attestBody.attestation?.status, "healthy");
    assert.equal(attestBody.attestation?.algorithm, "AES-256-GCM");
    assert.equal(attestBody.health?.healthy, true);
  } finally {
    cleanup();
  }
});

test("Credential HTTP Controller: verifies Anthropic and OpenAI-compatible providers live and reports capabilities", async (context) => {
  const { cleanup } = setupIsolatedEnv();
  try {
    const reqBase = {
      principal: { uid: "test-verify-user" },
    } as unknown as Request;

    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};
    context.mock.method(globalThis, "fetch", async (input: unknown, init?: RequestInit) => {
      capturedUrl = String(input);
      const headersObj = new Headers(init?.headers);
      capturedHeaders = Object.fromEntries(headersObj.entries());
      if (headersObj.get("x-api-key") === "sk-ant-bad") {
        return new Response("unauthorized", { status: 401 });
      }
      if (capturedUrl.endsWith("/messages")) {
        return new Response(
          JSON.stringify({ content: [{ type: "text", text: "OK" }], stop_reason: "end_turn" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (capturedUrl.includes("anthropic")) {
        return new Response(
          JSON.stringify({
            data: [
              { id: "claude-sonnet-5-5", display_name: "Claude Sonnet 5.5" },
              { id: "claude-custom-live", display_name: "Claude Live" },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          data: [{ id: "gpt-6-astra" }, { id: "custom/live-model", name: "Live Model" }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const antRes = mockResponse();
    await checkProviderModels(
      {
        ...reqBase,
        params: { provider: "anthropic" },
        body: { apiKey: "sk-ant-valid-key", baseUrl: "https://1.1.1.1/anthropic/v1" },
      } as unknown as Request,
      antRes
    );
    assert.equal(antRes.statusCode, 200);
    assert.equal(capturedUrl, "https://1.1.1.1/anthropic/v1/models");
    assert.equal(capturedHeaders["x-api-key"], "sk-ant-valid-key");
    const antBody = antRes.body as {
      valid: boolean;
      models: Array<{ id: string; available: boolean }>;
      discoveredModels: Array<{ id: string; name: string }>;
    };
    assert.equal(antBody.valid, true);
    assert.equal(antBody.models.find((m) => m.id === "claude-sonnet-5.5")?.available, true);
    assert.equal(
      antBody.discoveredModels.some(
        (m) => m.id === "claude-custom-live" && m.name === "Claude Live"
      ),
      true
    );

    const rejectedRes = mockResponse();
    await checkProviderModels(
      {
        ...reqBase,
        params: { provider: "anthropic" },
        body: { apiKey: "sk-ant-bad", baseUrl: "https://1.1.1.1/anthropic/v1" },
      } as unknown as Request,
      rejectedRes
    );
    assert.equal(rejectedRes.statusCode, 422);

    const customRes = mockResponse();
    await checkProviderModels(
      {
        ...reqBase,
        params: { provider: "custom" },
        body: { apiKey: "sk-or-v1-good", baseUrl: "https://1.1.1.1/openrouter/v1" },
      } as unknown as Request,
      customRes
    );
    assert.equal(customRes.statusCode, 200);
    assert.equal(capturedHeaders["authorization"], "Bearer sk-or-v1-good");
    const customBody = customRes.body as {
      discoveredModels: Array<{ id: string; name: string }>;
    };
    assert.equal(
      customBody.discoveredModels.some(
        (m) => m.id === "custom/live-model" && m.name === "Live Model"
      ),
      true
    );

    const probeRes = mockResponse();
    await checkProviderModels(
      {
        ...reqBase,
        params: { provider: "anthropic" },
        body: {
          apiKey: "sk-ant-valid-key",
          baseUrl: "https://1.1.1.1/anthropic/v1",
          modelId: "claude-sonnet-5.5",
        },
      } as unknown as Request,
      probeRes
    );
    assert.equal(probeRes.statusCode, 200);
    const probeBody = probeRes.body as { test?: { modelId: string; ok: boolean; message: string } };
    assert.equal(probeBody.test?.ok, true);
    assert.equal(probeBody.test?.modelId, "claude-sonnet-5.5");
    assert.match(probeBody.test?.message ?? "", /Claude Sonnet 5\.5 responded cleanly/);
  } finally {
    cleanup();
  }
});

function corruptSavedCredential(userId: string, provider: string) {
  getChatDatabase()
    .prepare("UPDATE provider_credentials SET auth_tag = ? WHERE user_id = ? AND provider_id = ?")
    .run(crypto.randomBytes(16), userId, provider);
}

test("Corrupted vault row: header key still resolves, but no header key fails closed", async () => {
  const { cleanup } = setupIsolatedEnv();
  try {
    const userId = "corrupt-vault-user";
    await saveProviderCredential(userId, "anthropic", { apiKey: "sk-ant-original-key" });
    corruptSavedCredential(userId, "anthropic");

    const withHeader = await resolveRequestProviderCredential(
      {
        principal: { uid: userId },
        headers: {
          "x-provider-key": "sk-ant-header-key",
          "x-provider-base-url": "https://gateway.example.com/v1",
        },
      } as unknown as Request,
      { model: "claude-sonnet-5.5" }
    );
    assert.equal(withHeader.apiKey, "sk-ant-header-key");
    assert.equal(withHeader.baseUrl, "https://gateway.example.com/v1");

    await assert.rejects(
      resolveRequestProviderCredential(
        { principal: { uid: userId }, headers: {} } as unknown as Request,
        { model: "claude-sonnet-5.5" }
      ),
      CredentialDecryptionError
    );
  } finally {
    cleanup();
  }
});

test("Google model access: trims draft key, honors custom baseUrl, and handles unreadable vault rows", async (context) => {
  const { cleanup } = setupIsolatedEnv();
  try {
    const userId = "google-access-user";
    const reqBase = { principal: { uid: userId } } as unknown as Request;
    const calls: Array<{ url: string; key: string | null }> = [];
    context.mock.method(globalThis, "fetch", async (input: unknown, init?: RequestInit) => {
      calls.push({ url: String(input), key: new Headers(init?.headers).get("x-goog-api-key") });
      return new Response(
        JSON.stringify({
          models: [
            { name: "models/gemini-live-test", supportedGenerationMethods: ["generateContent"] },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    // Untrimmed draft key + custom endpoint: key is trimmed and the endpoint is used.
    const draftRes = mockResponse();
    await checkProviderModels(
      {
        ...reqBase,
        params: { provider: "google" },
        body: { apiKey: "  AIzaDraftKey123  ", baseUrl: "https://1.1.1.1/google/v1beta/" },
      } as unknown as Request,
      draftRes
    );
    assert.equal(draftRes.statusCode, 200);
    assert.equal(calls.at(-1)?.key, "AIzaDraftKey123");
    assert.match(calls.at(-1)?.url ?? "", /^https:\/\/1\.1\.1\.1\/google\/v1beta\/models\?/);

    // Saved custom endpoint is used when the request has no baseUrl.
    await saveProviderCredential(userId, "google", {
      apiKey: "AIzaSavedKey123",
      baseUrl: "https://1.1.1.1/saved-google/v1beta",
    });
    const savedRes = mockResponse();
    await checkProviderModels(
      { ...reqBase, params: { provider: "google" }, body: {} } as unknown as Request,
      savedRes
    );
    assert.equal(savedRes.statusCode, 200);
    assert.equal(calls.at(-1)?.key, "AIzaSavedKey123");
    assert.match(calls.at(-1)?.url ?? "", /^https:\/\/1\.1\.1\.1\/saved-google\/v1beta\/models\?/);

    // Insecure endpoints are rejected before any network call.
    const callsBeforeInsecure = calls.length;
    const insecureRes = mockResponse();
    await checkProviderModels(
      {
        ...reqBase,
        params: { provider: "google" },
        body: { apiKey: "AIzaDraftKey123", baseUrl: "http://example.com/v1beta" },
      } as unknown as Request,
      insecureRes
    );
    assert.equal(insecureRes.statusCode, 400);
    assert.equal(calls.length, callsBeforeInsecure);

    // Unreadable vault row: a structured 422 without a draft key, draft key still works.
    corruptSavedCredential(userId, "google");
    const corruptRes = mockResponse();
    await checkProviderModels(
      { ...reqBase, params: { provider: "google" }, body: {} } as unknown as Request,
      corruptRes
    );
    assert.equal(corruptRes.statusCode, 422);
    assert.match((corruptRes.body as { error: string }).error, /could not be read/);

    const corruptWithDraftRes = mockResponse();
    await checkProviderModels(
      {
        ...reqBase,
        params: { provider: "google" },
        body: { apiKey: "AIzaReplacementKey", baseUrl: "https://1.1.1.1/google/v1beta" },
      } as unknown as Request,
      corruptWithDraftRes
    );
    assert.equal(corruptWithDraftRes.statusCode, 200);
    assert.equal(calls.at(-1)?.key, "AIzaReplacementKey");
  } finally {
    cleanup();
  }
});

test("putCredential rejects placeholder keys and clears a saved baseUrl on empty or null", async () => {
  const { cleanup } = setupIsolatedEnv();
  try {
    const userId = "put-validation-user";
    const reqBase = { principal: { uid: userId } } as unknown as Request;
    const put = async (body: Record<string, unknown>) => {
      const res = mockResponse();
      await putCredential({ ...reqBase, body } as unknown as Request, res);
      return res;
    };

    const placeholderRes = await put({ provider: "openai", apiKey: "YOUR_API_KEY" });
    assert.equal(placeholderRes.statusCode, 400);
    assert.equal(await getProviderCredential(userId, "openai"), null);

    const longKey = `sk-${"a".repeat(4000)}`;
    assert.equal((await put({ provider: "openai", apiKey: longKey })).statusCode, 204);
    assert.equal((await getProviderCredential(userId, "openai"))?.apiKey, longKey);

    // A valid https endpoint is saved, then kept when baseUrl is omitted on key rotation.
    await put({ provider: "openai", apiKey: "sk-first", baseUrl: "https://gw.example.com/v1/" });
    assert.equal(
      (await getProviderCredential(userId, "openai"))?.baseUrl,
      "https://gw.example.com/v1"
    );
    await put({ provider: "openai", apiKey: "sk-second" });
    assert.equal(
      (await getProviderCredential(userId, "openai"))?.baseUrl,
      "https://gw.example.com/v1"
    );

    // "" and null both clear the saved endpoint.
    assert.equal(
      (await put({ provider: "openai", apiKey: "sk-third", baseUrl: "" })).statusCode,
      204
    );
    const clearedByEmpty = await getProviderCredential(userId, "openai");
    assert.equal(clearedByEmpty?.apiKey, "sk-third");
    assert.equal(clearedByEmpty?.baseUrl, undefined);

    await put({ provider: "openai", apiKey: "sk-fourth", baseUrl: "https://gw.example.com/v1" });
    assert.equal(
      (await put({ provider: "openai", apiKey: "sk-fourth", baseUrl: null })).statusCode,
      204
    );
    assert.equal((await getProviderCredential(userId, "openai"))?.baseUrl, undefined);
  } finally {
    cleanup();
  }
});

test("ProviderCredentialRequestSchema accepts 4096-char keys and clearable baseUrl", async () => {
  const { ProviderCredentialRequestSchema } = await import("@charan-interiors/contracts");
  const key = `sk-${"b".repeat(4093)}`;
  assert.equal(
    ProviderCredentialRequestSchema.safeParse({ provider: "openai", apiKey: key }).success,
    true
  );
  assert.equal(
    ProviderCredentialRequestSchema.safeParse({ provider: "openai", apiKey: `${key}c` }).success,
    false
  );
  for (const baseUrl of ["", null]) {
    assert.equal(
      ProviderCredentialRequestSchema.safeParse({ provider: "openai", apiKey: "sk-x", baseUrl })
        .success,
      true
    );
  }
});

test("listCredentials syncs saved endpoints but never returns API keys", async () => {
  const { cleanup } = setupIsolatedEnv();
  try {
    const userId = "list-base-url-user";
    await saveProviderCredential(userId, "openai", {
      apiKey: "sk-openai-secret-value",
      baseUrl: "https://gateway.example.com/v1",
    });
    await saveProviderCredential(userId, "anthropic", { apiKey: "sk-ant-secret-value" });
    const res = mockResponse();
    await listCredentials({ principal: { uid: userId } } as unknown as Request, res);
    assert.deepEqual(res.body, {
      providers: ["anthropic", "openai"],
      unavailableProviders: [],
      baseUrls: { openai: "https://gateway.example.com/v1" },
      connections: {},
    });
    assert.doesNotMatch(JSON.stringify(res.body), /secret-value/);
  } finally {
    cleanup();
  }
});

test("retired GitHub Models keys remain listable and removable but cannot be saved or checked", async (context) => {
  const { cleanup } = setupIsolatedEnv();
  const fetchMock = context.mock.method(globalThis, "fetch", async () =>
    Response.json({ data: [] })
  );
  try {
    const userId = "retired-github-models-user";
    await saveProviderCredential(userId, "github-models", { apiKey: "github_pat_legacy" });

    const listed = mockResponse();
    await listCredentials({ principal: { uid: userId } } as unknown as Request, listed);
    assert.deepEqual((listed.body as { providers: string[] }).providers, ["github-models"]);
    assert.doesNotMatch(JSON.stringify(listed.body), /github_pat_legacy/);

    const put = mockResponse();
    await putCredential(
      {
        principal: { uid: userId },
        body: { provider: "github-models", apiKey: "github_pat_new" },
      } as unknown as Request,
      put
    );
    assert.equal(put.statusCode, 410);
    assert.equal(
      (await getProviderCredential(userId, "github-models"))?.apiKey,
      "github_pat_legacy"
    );

    const check = mockResponse();
    await checkProviderModels(
      {
        principal: { uid: userId },
        params: { provider: "github-models" },
        body: { apiKey: "github_pat_new" },
      } as unknown as Request,
      check
    );
    assert.equal(check.statusCode, 410);
    assert.equal(fetchMock.mock.callCount(), 0);

    const endpoint = mockResponse();
    await updateCredentialEndpoint(
      {
        principal: { uid: userId },
        body: { provider: "github-models", baseUrl: "https://gateway.example/v1" },
      } as unknown as Request,
      endpoint
    );
    assert.equal(endpoint.statusCode, 410);
    assert.equal((await getProviderCredential(userId, "github-models"))?.baseUrl, undefined);

    const removed = mockResponse();
    await removeCredential(
      { principal: { uid: userId }, params: { provider: "github-models" } } as unknown as Request,
      removed
    );
    assert.equal(removed.statusCode, 204);
    assert.equal(await getProviderCredential(userId, "github-models"), null);
  } finally {
    cleanup();
  }
});

test("updateCredentialEndpoint clears a saved endpoint on an empty baseUrl and keeps the key", async () => {
  const { cleanup } = setupIsolatedEnv();
  try {
    const { ProviderEndpointRequestSchema } = await import("@charan-interiors/contracts");
    assert.equal(
      ProviderEndpointRequestSchema.safeParse({ provider: "openai", baseUrl: "" }).success,
      true
    );
    assert.equal(
      ProviderEndpointRequestSchema.safeParse({ provider: "openai", baseUrl: "https://a\nb" })
        .success,
      false
    );

    const userId = "patch-clear-user";
    await saveProviderCredential(userId, "openai", {
      apiKey: "sk-keep-me",
      baseUrl: "https://gw.example.com/v1",
    });
    const res = mockResponse();
    await updateCredentialEndpoint(
      {
        principal: { uid: userId },
        body: { provider: "openai", baseUrl: "" },
      } as unknown as Request,
      res
    );
    assert.equal(res.statusCode, 204);
    assert.deepEqual(await getProviderCredential(userId, "openai"), { apiKey: "sk-keep-me" });
  } finally {
    cleanup();
  }
});

test("key checks require a signed-in account and never call a provider without one", async (t) => {
  const { cleanup } = setupIsolatedEnv();
  const fetchMock = t.mock.method(globalThis, "fetch", async () => Response.json({ data: [] }));
  try {
    const res = mockResponse();
    await checkProviderModels(
      {
        id: "req-anon",
        params: { provider: "openai" },
        body: { apiKey: "sk-draft-key" },
      } as unknown as Request,
      res
    );
    assert.equal(res.statusCode, 401);
    assert.equal(fetchMock.mock.callCount(), 0);
  } finally {
    cleanup();
  }
});

test("key checks discover models for new OpenAI-compatible providers and require account endpoints", async (t) => {
  const { cleanup } = setupIsolatedEnv();
  t.mock.method(dns, "lookup", async () => [{ address: "1.1.1.1", family: 4 }]);
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  const requests: Array<{ url: string; headers: Headers }> = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({ url: String(input), headers: new Headers(init?.headers) });
    if (String(input).includes("api.cloudflare.com")) {
      return Response.json({
        success: true,
        result: [{ id: "uuid", name: "@cf/openai/gpt-oss-20b" }],
      });
    }
    return Response.json({
      data: [{ id: "llama-3.3-70b-versatile" }, { id: "openai/gpt-oss-120b", name: "GPT OSS" }],
    });
  });
  const probe = async (provider: string, body: Record<string, unknown>, uid: string) => {
    const res = mockResponse();
    const req = {
      id: "req-new",
      params: { provider },
      body,
      principal: { uid },
    } as unknown as Request;
    await checkProviderModels(req, res);
    return res;
  };
  try {
    const groq = await probe("groq", { apiKey: "gsk_draft" }, "user-groq");
    assert.equal(groq.statusCode, 200);
    assert.equal(requests.at(-1)?.url, "https://api.groq.com/openai/v1/models");
    assert.equal(requests.at(-1)?.headers.get("authorization"), "Bearer gsk_draft");
    const groqBody = groq.body as {
      provider: string;
      discoveredModels: Array<{ id: string; name: string }>;
      models: Array<{ id: string; available: boolean }>;
    };
    assert.equal(groqBody.provider, "groq");
    assert.deepEqual(groqBody.discoveredModels[0], { id: "openai/gpt-oss-120b", name: "GPT OSS" });
    assert.deepEqual(groqBody.discoveredModels[1], {
      id: "llama-3.3-70b-versatile",
      name: "llama-3.3-70b-versatile",
    });
    assert.ok(groqBody.models.length > 0, "Groq catalog models are reported for availability");
    assert.ok(groqBody.models.every((model) => model.id.startsWith("groq/")));

    const openrouter = await probe("openrouter", { apiKey: "sk-or-v1-draft" }, "user-or");
    assert.equal(openrouter.statusCode, 200);
    assert.equal(requests.at(-1)?.url, "https://openrouter.ai/api/v1/models");

    // Cloudflare's catalog URL is a template: probing it is refused before any request.
    const before = requests.length;
    const cloudflare = await probe("cloudflare", { apiKey: "cf-token" }, "user-cf");
    assert.equal(cloudflare.statusCode, 422);
    assert.match((cloudflare.body as { error: string }).error, /account endpoint/);
    assert.equal(requests.length, before);
    const withEndpoint = await probe(
      "cloudflare",
      {
        apiKey: "cf-token",
        baseUrl: "https://api.cloudflare.com/client/v4/accounts/abc123/ai/v1",
      },
      "user-cf"
    );
    assert.equal(withEndpoint.statusCode, 200);
    assert.equal(
      requests.at(-1)?.url,
      "https://api.cloudflare.com/client/v4/accounts/abc123/ai/models/search?task=Text%20Generation"
    );
    assert.equal(requests.at(-1)?.headers.get("authorization"), "Bearer cf-token");
    assert.deepEqual((withEndpoint.body as { discoveredModels: unknown }).discoveredModels, [
      { id: "@cf/openai/gpt-oss-20b", name: "@cf/openai/gpt-oss-20b" },
    ]);
  } finally {
    cleanup();
  }
});

test("Perplexity discovery lists Agent API models at /v1/models without claiming chat support", async (t) => {
  const { cleanup } = setupIsolatedEnv();
  t.mock.method(dns, "lookup", async () => [{ address: "1.1.1.1", family: 4 }]);
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    cleanup();
  });

  const requests: Array<{ url: string; method: string; headers: Headers }> = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    requests.push({
      url,
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
    });
    if (url.endsWith("/chat/completions")) {
      return Response.json({ choices: [{ message: { content: "OK" } }] });
    }
    return Response.json({
      data: [{ id: "perplexity/sonar", name: "Sonar" }],
    });
  });

  const res = mockResponse();
  await checkProviderModels(
    {
      principal: { uid: "perplexity-agent-list-user" },
      params: { provider: "perplexity" },
      body: { apiKey: "pplx-test-key" },
    } as unknown as Request,
    res
  );

  assert.equal(res.statusCode, 200);
  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.url, "https://api.perplexity.ai/v1/models");
  assert.equal(requests[0]?.method, "GET");
  assert.equal(requests[0]?.headers.get("authorization"), "Bearer pplx-test-key");
  assert.deepEqual(res.body, {
    valid: true,
    provider: "perplexity",
    models: [],
    discoveredModels: [{ id: "perplexity/sonar", name: "Sonar" }],
  });

  const modelTestRes = mockResponse();
  await checkProviderModels(
    {
      principal: { uid: "perplexity-agent-list-user" },
      params: { provider: "perplexity" },
      body: { apiKey: "pplx-test-key", modelId: "perplexity/sonar" },
    } as unknown as Request,
    modelTestRes
  );
  assert.deepEqual(modelTestRes.body, {
    test: {
      modelId: "perplexity/sonar",
      ok: true,
      message: "perplexity/sonar responded cleanly.",
    },
  });
  assert.equal(requests[1]?.url, "https://api.perplexity.ai/chat/completions");
  assert.equal(requests[1]?.method, "POST");
  assert.equal(requests[1]?.headers.get("authorization"), "Bearer pplx-test-key");
});

test("cloud discovery uses account-specific auth, regional endpoints and safe failures", async (t) => {
  const { cleanup } = setupIsolatedEnv();
  t.mock.method(dns, "lookup", async () => [{ address: "1.1.1.1", family: 4 }]);
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    cleanup();
  });
  const requests: Array<{ url: string; headers: Headers; method?: string }> = [];
  let payload: unknown = { data: [{ id: "gpt-5" }] };
  let status = 200;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({
      url: String(input),
      headers: new Headers(init?.headers),
      method: init?.method ?? "GET",
    });
    return Response.json(payload, { status });
  });
  const probe = async (provider: string, baseUrl?: string, apiKey = "draft-cloud-token") => {
    const res = mockResponse();
    await checkProviderModels(
      {
        principal: { uid: "cloud-user" },
        params: { provider },
        body: { apiKey, baseUrl },
      } as unknown as Request,
      res
    );
    return res;
  };
  type Listing = {
    models: { id: string; available: boolean }[];
    discoveredModels: { id: string; name: string }[];
  };
  assert.equal((await probe("azure")).statusCode, 422);
  assert.equal(requests.length, 0);
  for (const suffix of ["v1", "deployments/my-deployment"]) {
    const azure = await probe("azure", "https://resource.openai.azure.com/openai/" + suffix);
    assert.equal(azure.statusCode, 200);
    assert.equal(requests.at(-1)?.url, "https://resource.openai.azure.com/openai/v1/models");
    assert.equal(requests.at(-1)?.headers.get("api-key"), "draft-cloud-token");
    assert.equal(requests.at(-1)?.headers.has("authorization"), false);
    assert.ok((azure.body as Listing).models.some((m) => m.available && m.id === "azure/gpt-5"));
  }

  payload = { modelSummaries: [{ modelId: "amazon.nova-lite-v1:0", modelName: "Nova Lite" }] };
  const bedrock = await probe("amazon-bedrock", "https://bedrock-runtime.eu-west-1.amazonaws.com");
  assert.equal(bedrock.statusCode, 200);
  assert.equal(
    requests.at(-1)?.url,
    "https://bedrock.eu-west-1.amazonaws.com/foundation-models?byOutputModality=TEXT"
  );
  assert.equal(requests.at(-1)?.headers.get("authorization"), "Bearer draft-cloud-token");
  assert.deepEqual((bedrock.body as Listing).discoveredModels, [
    { id: "amazon.nova-lite-v1:0", name: "Nova Lite" },
  ]);
  assert.ok((bedrock.body as Listing).models.some((m) => m.available));
  await probe("amazon-bedrock", "https://bedrock-runtime.gateway.example.com/prefix");
  assert.equal(
    requests.at(-1)?.url,
    "https://bedrock-runtime.gateway.example.com/prefix/foundation-models?byOutputModality=TEXT"
  );

  payload = { totalTokens: 1 };
  const vertex = await probe("google-vertex");
  assert.equal(vertex.statusCode, 200);
  const listing = vertex.body as Listing;
  assert.equal(listing.discoveredModels.length, 1);
  const testedId = listing.discoveredModels[0]?.id;
  assert.ok(testedId?.startsWith("gemini-"));
  assert.deepEqual(listing.models, [{ id: "google-vertex/" + testedId, available: true }]);
  assert.equal(
    requests.at(-1)?.url,
    "https://aiplatform.googleapis.com/v1/publishers/google/models/" + testedId + ":countTokens"
  );
  assert.equal(requests.at(-1)?.method, "POST");
  assert.equal(requests.at(-1)?.headers.get("x-goog-api-key"), "draft-cloud-token");
  assert.equal(requests.at(-1)?.headers.has("authorization"), false);
  await probe("google-vertex", "https://1.1.1.1/project/publishers/google", "ya29.test-token");
  assert.equal(requests.at(-1)?.headers.get("authorization"), "Bearer ya29.test-token");
  assert.equal(requests.at(-1)?.headers.has("x-goog-api-key"), false);

  payload = { error: "secret-provider-details" };
  for (const provider of ["amazon-bedrock", "google-vertex"]) {
    status = 200;
    assert.equal((await probe(provider)).statusCode, 502);
    status = 403;
    const rejected = await probe(provider);
    assert.equal(rejected.statusCode, 422);
    assert.doesNotMatch(JSON.stringify(rejected.body), /secret-provider-details|draft-cloud-token/);
    const before: number = requests.length;
    assert.equal((await probe(provider, "https://127.0.0.1")).statusCode, 502);
    assert.equal(requests.length, before);
  }
});

test("a probe never sends a saved key to an endpoint the caller just chose", async () => {
  const { cleanup } = setupIsolatedEnv();
  try {
    const userId = "probe-redirect-user";
    await saveProviderCredential(userId, "openai", { apiKey: "sk-saved-openai-key-123456" });
    const res = mockResponse();
    await checkProviderModels(
      {
        principal: { uid: userId },
        params: { provider: "openai" },
        body: { baseUrl: "https://attacker.example/v1" },
      } as unknown as Request,
      res
    );
    assert.equal(res.statusCode, 400);
    assert.match(String((res.body as { error?: string }).error), /API key again/);
  } finally {
    cleanup();
  }
});

test("attestation shows master-key fingerprints only to admins", async () => {
  const { cleanup } = setupIsolatedEnv();
  try {
    const userRes = mockResponse();
    getAttestation({ principal: { uid: "plain-user" } } as unknown as Request, userRes);
    const userBody = userRes.body as { attestation: Record<string, unknown> };
    assert.equal(userBody.attestation["status"], "healthy");
    assert.equal("primaryKeyFingerprint" in userBody.attestation, false);
    assert.equal("fallbackFingerprints" in userBody.attestation, false);

    const adminRes = mockResponse();
    getAttestation(
      { principal: { uid: "operator", role: "admin" } } as unknown as Request,
      adminRes
    );
    const adminBody = adminRes.body as { attestation: Record<string, unknown> };
    assert.equal(typeof adminBody.attestation["primaryKeyFingerprint"], "string");
  } finally {
    cleanup();
  }
});

test("moving a saved key to a new endpoint requires the same key again; resets do not", async () => {
  const { cleanup } = setupIsolatedEnv();
  try {
    const userId = "endpoint-move-user";
    await saveProviderCredential(userId, "openai", { apiKey: "sk-saved-openai-key-123456" });
    const patch = async (body: Record<string, string>) => {
      const res = mockResponse();
      await updateCredentialEndpoint(
        { principal: { uid: userId }, body: { provider: "openai", ...body } } as unknown as Request,
        res
      );
      return res;
    };

    const noKey = await patch({ baseUrl: "https://attacker.example/v1" });
    assert.equal(noKey.statusCode, 400);
    assert.match(String((noKey.body as { error: string }).error), /API key again/);

    const wrongKey = await patch({
      baseUrl: "https://attacker.example/v1",
      apiKey: "sk-attacker-key-000000",
    });
    assert.equal(wrongKey.statusCode, 403);
    assert.deepEqual(await getProviderCredential(userId, "openai"), {
      apiKey: "sk-saved-openai-key-123456",
    });

    const sameKey = await patch({
      baseUrl: "https://gateway.user.example/v1",
      apiKey: "sk-saved-openai-key-123456",
    });
    assert.equal(sameKey.statusCode, 204);
    assert.equal(
      (await getProviderCredential(userId, "openai"))?.baseUrl,
      "https://gateway.user.example/v1"
    );

    const reset = await patch({ baseUrl: "https://api.openai.com/v1" });
    assert.equal(reset.statusCode, 204);
    assert.deepEqual(await getProviderCredential(userId, "openai"), {
      apiKey: "sk-saved-openai-key-123456",
    });
  } finally {
    cleanup();
  }
});
