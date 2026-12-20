import assert from "node:assert/strict";
import test from "node:test";
import { getCatalogConnector } from "@charan-interiors/contracts";
import {
  CLIENT_METADATA_PATH,
  buildAuthorizeUrl,
  clientMetadataDocument,
  discoverMcpOAuth,
  exchangeMcpOAuthCode,
  metadataDocumentClientId,
  openOAuthState,
  registerMcpOAuthClient,
  sealOAuthState,
  type McpOAuthState,
} from "./mcpOAuth.js";

const metadata = {
  authorizationEndpoint: "https://login.example.com/authorize",
  tokenEndpoint: "https://login.example.com/token",
  resource: "https://mcp.example.com/",
};

function authorize(resource: string): URL {
  return new URL(
    buildAuthorizeUrl({
      metadata: { ...metadata, resource },
      clientId: "client-1",
      redirectUri: "https://sara.example.com/chat",
      challenge: "challenge",
      state: "state",
    })
  );
}

test("the resource indicator is sent unless the server refuses it (empty resource)", async () => {
  assert.equal(authorize(metadata.resource).searchParams.get("resource"), metadata.resource);
  assert.equal(authorize("").searchParams.has("resource"), false);

  const forms: URLSearchParams[] = [];
  const fetchImpl = async (_url: string, init: RequestInit) => {
    forms.push(new URLSearchParams(String(init.body)));
    return Response.json({ access_token: "access-1" });
  };
  const state: McpOAuthState = {
    uid: "u1",
    name: "Semgrep",
    url: "https://mcp.example.com/mcp",
    redirectUri: "https://sara.example.com/chat",
    verifier: "verifier",
    clientId: "client-1",
    tokenEndpoint: metadata.tokenEndpoint,
    resource: "",
    exp: Date.now() + 60_000,
  };
  const grant = await exchangeMcpOAuthCode(state, "code-1", fetchImpl);
  assert.equal(forms[0]?.has("resource"), false);
  assert.equal(grant.resource, undefined);
});

test("Semgrep is marked as refusing resource indicators", () => {
  assert.equal(getCatalogConnector("semgrep")?.omitResourceIndicator, true);
});

test("Asana's empty scope list sends no scope parameter at all", () => {
  assert.deepEqual(getCatalogConnector("asana")?.oauthScopes, []);
  const url = new URL(
    buildAuthorizeUrl({
      metadata: { ...metadata, scope: "" },
      clientId: "client-1",
      redirectUri: "https://sara.example.com/chat",
      challenge: "challenge",
      state: "state",
    })
  );
  assert.equal(url.searchParams.has("scope"), false);
});

test("a service that hasn't approved Sara's return address says so plainly", async () => {
  const refused = async () =>
    Response.json(
      { error: "invalid_redirect_uri", error_description: "not in the allowlist" },
      { status: 400 }
    );
  await assert.rejects(
    registerMcpOAuthClient(
      { ...metadata, registrationEndpoint: "https://login.example.com/register" },
      "https://sara.example.com/chat",
      refused
    ),
    /hasn't approved Sara/
  );
});

test("a service that registers only approved apps (403) says so plainly", async () => {
  await assert.rejects(
    registerMcpOAuthClient(
      { ...metadata, registrationEndpoint: "https://login.example.com/register" },
      "https://sara.example.com/chat",
      async () => new Response("Forbidden", { status: 403 })
    ),
    /hasn't approved Sara/
  );
});

test("metadataDocumentClientId caches verified metadata documents per fetcher within TTL", async () => {
  const origin = "https://sara.example.com";
  const redirectUri = `${origin}/chat?view=customize&category=Connectors`;
  let fetches = 0;
  const fetchImpl = async (url: string) => {
    fetches += 1;
    assert.equal(url, `${origin}${CLIENT_METADATA_PATH}`);
    return Response.json(clientMetadataDocument(origin));
  };
  const cimdMetadata = { ...metadata, clientIdMetadataDocumentSupported: true };
  const first = await metadataDocumentClientId(cimdMetadata, redirectUri, fetchImpl, 1_000);
  const second = await metadataDocumentClientId(cimdMetadata, redirectUri, fetchImpl, 60_000);
  const afterExpiry = await metadataDocumentClientId(cimdMetadata, redirectUri, fetchImpl, 400_000);
  assert.equal(first, `${origin}${CLIENT_METADATA_PATH}`);
  assert.equal(second, first);
  assert.equal(afterExpiry, first);
  assert.equal(fetches, 2);
});

test("OAuth metadata reads stop and cancel when a response exceeds the size limit", async () => {
  let cancelled = 0;
  let maxChunksRead = 0;
  const fetchImpl = async (_url: string, init: RequestInit) => {
    if (init.method === "POST") return new Response(null, { status: 401 });
    let chunksRead = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksRead += 1;
        maxChunksRead = Math.max(maxChunksRead, chunksRead);
        controller.enqueue(new Uint8Array(64 * 1024));
      },
      cancel() {
        cancelled += 1;
      },
    });
    return new Response(body, { status: 200 });
  };

  await assert.rejects(
    discoverMcpOAuth("https://mcp.example.com/mcp", fetchImpl),
    /doesn't publish OAuth sign-in details/
  );
  assert.ok(cancelled > 0, "oversized response bodies are cancelled");
  assert.ok(maxChunksRead <= 6, `read only enough chunks to cross the limit: ${maxChunksRead}`);
});

test("openOAuthState rejects states with missing required fields or non-HTTPS token endpoints", () => {
  const priorKey = process.env["SARA_VAULT_ENCRYPTION_KEY"];
  process.env["SARA_VAULT_ENCRYPTION_KEY"] = "a".repeat(64);
  try {
    const badTokenEndpoint = sealOAuthState(
      {
        uid: "u1",
        name: "Test",
        url: "https://mcp.example.com/mcp",
        redirectUri: "https://sara.example.com/chat?view=customize&category=Connectors",
        verifier: "verifier",
        clientId: "client-1",
        tokenEndpoint: "http://evil.example.com/token",
        resource: "",
      },
      1_000
    );
    assert.throws(() => openOAuthState(badTokenEndpoint, 2_000), /sign-in link is invalid/);

    const missingUid = sealOAuthState(
      {
        uid: "",
        name: "Test",
        url: "https://mcp.example.com/mcp",
        redirectUri: "https://sara.example.com/chat?view=customize&category=Connectors",
        verifier: "verifier",
        clientId: "client-1",
        tokenEndpoint: "https://login.example.com/token",
        resource: "",
      },
      1_000
    );
    assert.throws(() => openOAuthState(missingUid, 2_000), /sign-in link is invalid/);
  } finally {
    if (priorKey === undefined) delete process.env["SARA_VAULT_ENCRYPTION_KEY"];
    else process.env["SARA_VAULT_ENCRYPTION_KEY"] = priorKey;
  }
});

test("validateOAuthCallbackIssuer enforces RFC 9207 issuer matching on OAuth callbacks", async () => {
  const { validateOAuthCallbackIssuer } = await import("./mcpOAuth.js");
  const baseState: McpOAuthState = {
    uid: "u1",
    name: "Linear",
    url: "https://mcp.linear.app/mcp",
    redirectUri: "https://sara.example.com/chat",
    verifier: "verifier",
    clientId: "client-1",
    tokenEndpoint: "https://api.linear.app/oauth/token",
    resource: "https://mcp.linear.app/",
    issuer: "https://api.linear.app",
    exp: Date.now() + 60_000,
  };

  assert.doesNotThrow(() => validateOAuthCallbackIssuer(baseState, "https://api.linear.app"));
  assert.doesNotThrow(() => validateOAuthCallbackIssuer(baseState, undefined));
  assert.throws(
    () => validateOAuthCallbackIssuer(baseState, "https://evil.example.com"),
    /RFC 9207/
  );
  const { issuer: _omitted, ...withoutIssuer } = baseState;
  assert.throws(
    () => validateOAuthCallbackIssuer(withoutIssuer, "https://evil.example"),
    /RFC 9207/
  );
});
