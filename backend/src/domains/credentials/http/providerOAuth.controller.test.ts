import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { Request, Response as ExpressResponse } from "express";
import { PROVIDER_OAUTH_RETURN_PATH } from "@charan-interiors/contracts";
import { completeProviderSignIn, startProviderSignIn } from "./providerOAuth.controller.js";
import { connectorNetwork } from "./connector.controller.js";
import { listCredentials, updateCredentialEndpoint } from "./credential.controller.js";
import { getProviderCredential } from "../application/credentialVault.js";
import { resolveRequestProviderCredential } from "../application/requestCredential.js";
import { openProviderOAuthState } from "../application/providerOAuth.js";

const APP = "https://sara.example.com";
const REDIRECT = `${APP}${PROVIDER_OAUTH_RETURN_PATH}`;
const EXCHANGE_URL = "https://openrouter.ai/api/v1/auth/keys";

function isolatedEnv() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "provider-oauth-test-"));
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
  params: Record<string, string> = { provider: "openrouter" },
  origin = APP
) {
  return {
    get: (header: string) => (header.toLowerCase() === "origin" ? origin : undefined),
    ...(uid ? { principal: { uid } } : {}),
    headers: {},
    body,
    params,
    id: "req-1",
  } as unknown as Request;
}

/** A fake OpenRouter key exchange that records what Sara sent. */
function fakeOpenRouter(reply: () => Response) {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  connectorNetwork.oauthFetch = async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
    return reply();
  };
  return calls;
}

async function startSignIn(uid: string): Promise<{ url: URL; state: string }> {
  const res = mockResponse();
  await startProviderSignIn(request(uid, { redirectUri: REDIRECT }), res);
  assert.equal(res.statusCode, 200);
  const url = new URL((res.body as { authorizeUrl: string }).authorizeUrl);
  return { url, state: url.searchParams.get("state") ?? "" };
}

test("OpenRouter sign-in: PKCE start, account-bound state, key saved to the vault only", async () => {
  const cleanup = isolatedEnv();
  try {
    const uid = "user-openrouter-oauth-1";
    const issuedKey = "sk-or-v1-issued-by-signin";
    const calls = fakeOpenRouter(() =>
      Response.json({ key: issuedKey, user_id: "or-user-42" }, { status: 200 })
    );

    const { url, state } = await startSignIn(uid);
    assert.equal(url.origin + url.pathname, "https://openrouter.ai/auth");
    assert.equal(url.searchParams.get("callback_url"), REDIRECT);
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("key_label"), "Sara");
    assert.doesNotMatch(state, /user-openrouter-oauth-1/);

    const other = mockResponse();
    await completeProviderSignIn(request("someone-else", { code: "code-1", state }), other);
    assert.equal(other.statusCode, 403);
    assert.equal(calls.length, 0, "a foreign account's state must not reach OpenRouter");

    const done = mockResponse();
    await completeProviderSignIn(request(uid, { code: "code-1", state }), done);
    assert.equal(done.statusCode, 200);
    assert.deepEqual(done.body, { connected: true, provider: "openrouter" });
    assert.doesNotMatch(JSON.stringify(done.body), /sk-or/);

    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, EXCHANGE_URL);
    const verifier = String(calls[0]?.body["code_verifier"]);
    assert.equal(calls[0]?.body["code"], "code-1");
    assert.equal(
      crypto.createHash("sha256").update(verifier).digest("base64url"),
      url.searchParams.get("code_challenge")
    );

    const saved = await getProviderCredential(uid, "openrouter");
    assert.equal(saved?.apiKey, issuedKey);
    assert.equal(saved?.authKind, "oauth");
    assert.equal(saved?.oauth?.method, "oauth_pkce");
    assert.equal(saved?.oauth?.accountId, "or-user-42");
    assert.equal(saved?.baseUrl, undefined);

    const listed = mockResponse();
    await listCredentials(request(uid), listed);
    const body = listed.body as {
      providers: string[];
      connections: Record<string, { method: string; connectedAt: number }>;
    };
    assert.ok(body.providers.includes("openrouter"));
    assert.equal(body.connections["openrouter"]?.method, "oauth_pkce");
    assert.doesNotMatch(JSON.stringify(listed.body), /sk-or|or-user-42/);

    // The signed-in key is pinned to OpenRouter: no endpoint move, and no header redirect.
    const moved = mockResponse();
    await updateCredentialEndpoint(
      request(uid, {
        provider: "openrouter",
        baseUrl: "https://gateway.example.com/v1",
        apiKey: issuedKey,
      }),
      moved
    );
    assert.equal(moved.statusCode, 409);
    assert.equal((await getProviderCredential(uid, "openrouter"))?.baseUrl, undefined);

    const resolved = await resolveRequestProviderCredential(
      {
        principal: { uid },
        headers: { "x-provider-base-url": "https://attacker.example.com/v1" },
      } as unknown as Request,
      { model: "custom-model", customProvider: "openrouter" }
    );
    assert.deepEqual(resolved, { apiKey: issuedKey, baseUrl: undefined });
  } finally {
    cleanup();
  }
});

test("OpenRouter sign-in refuses foreign redirects, unknown providers and signed-out callers", async () => {
  const cleanup = isolatedEnv();
  try {
    for (const redirectUri of [
      "https://evil.example.com" + PROVIDER_OAUTH_RETURN_PATH,
      `${APP}/chat?view=customize&category=Connectors`,
      `${REDIRECT}#x`,
    ]) {
      const res = mockResponse();
      await startProviderSignIn(request("u1", { redirectUri }), res);
      assert.equal(res.statusCode, 400, redirectUri);
    }

    const unknown = mockResponse();
    await startProviderSignIn(
      request("u1", { redirectUri: REDIRECT }, { provider: "anthropic" }),
      unknown
    );
    assert.equal(unknown.statusCode, 404);

    const signedOut = mockResponse();
    await startProviderSignIn(request(undefined, { redirectUri: REDIRECT }), signedOut);
    assert.equal(signedOut.statusCode, 401);
  } finally {
    cleanup();
  }
});

test("OpenRouter sign-in failures save nothing and never echo the provider's reply", async () => {
  const cleanup = isolatedEnv();
  try {
    const cases: Array<{ reply: () => Response; status: number }> = [
      {
        reply: () => Response.json({ error: "code sk-or-secret-echo invalid" }, { status: 403 }),
        status: 422,
      },
      { reply: () => Response.json({ key: "" }, { status: 200 }), status: 502 },
      { reply: () => new Response("<html>down</html>", { status: 503 }), status: 502 },
    ];
    for (const [index, { reply, status }] of cases.entries()) {
      const uid = `user-openrouter-fail-${index}`;
      fakeOpenRouter(reply);
      const { state } = await startSignIn(uid);
      const res = mockResponse();
      await completeProviderSignIn(request(uid, { code: "code-x", state }), res);
      assert.equal(res.statusCode, status);
      assert.doesNotMatch(JSON.stringify(res.body), /sk-or-secret-echo|html/);
      assert.equal(await getProviderCredential(uid, "openrouter"), null);
    }

    connectorNetwork.oauthFetch = async () => {
      throw new Error("ECONNRESET");
    };
    const { state } = await startSignIn("user-openrouter-offline");
    const offline = mockResponse();
    await completeProviderSignIn(request("user-openrouter-offline", { code: "c", state }), offline);
    assert.equal(offline.statusCode, 502);
  } finally {
    cleanup();
  }
});

test("OpenRouter sign-in state expires after 10 minutes and rejects tampering", async () => {
  const cleanup = isolatedEnv();
  try {
    const { state } = await startSignIn("user-openrouter-expiry");
    assert.equal(openProviderOAuthState(state).uid, "user-openrouter-expiry");
    assert.throws(() => openProviderOAuthState(state, Date.now() + 11 * 60_000), /took too long/);
    const tampered = state.slice(0, -2) + (state.endsWith("A") ? "BB" : "AA");
    assert.throws(() => openProviderOAuthState(tampered), /invalid/);

    const res = mockResponse();
    await completeProviderSignIn(
      request("user-openrouter-expiry", { code: "c", state: tampered }),
      res
    );
    assert.equal(res.statusCode, 400);
  } finally {
    cleanup();
  }
});
