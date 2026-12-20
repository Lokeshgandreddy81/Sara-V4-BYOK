import crypto from "node:crypto";
import { MCP_OAUTH_RETURN_PATH } from "@charan-interiors/contracts";
import { OAuthStateError, openState, sealState } from "./oauthState.js";
import type { McpOAuthGrant } from "./connectorVault.js";
import { safeFetchExternal } from "../../../platform/security/safeFetch.js";
import { buildStatelessMcpHeaders } from "../../../platform/mcp/statelessMcpHeaders.js";

/**
 * OAuth sign-in to a user's MCP server, per the MCP authorization spec: protected-resource
 * metadata → authorization-server metadata → dynamic client registration → authorization code
 * with PKCE (S256) → token, and refresh before use. Every request goes through the injected
 * fetch, which callers bind to the SSRF-guarded public-HTTPS fetch.
 */

export type OAuthFetch = (url: string, init: RequestInit) => Promise<Response>;

export class McpOAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McpOAuthError";
  }
}

const STATE_TTL_MS = 10 * 60_000;
const STATE_PURPOSE = "mcp-oauth-state:v1";
const REQUEST_TIMEOUT_MS = 10_000;
const METADATA_SELF_CHECK_TIMEOUT_MS = 3_000;
const METADATA_SELF_CHECK_CACHE_TTL_MS = 5 * 60_000;
const MAX_JSON_BYTES = 256 * 1024;

const verifiedMetadataDocs = new WeakMap<OAuthFetch, Map<string, number>>();

export interface McpOAuthServerMetadata {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint?: string;
  scope?: string;
  resource: string;
  /** RFC 9207 authorization server issuer identifier, when advertised in AS metadata. */
  issuer?: string;
  /** The server accepts a Client ID Metadata Document URL as `client_id` (no registration). */
  clientIdMetadataDocumentSupported?: boolean;
  /**
   * Google issues refresh tokens only for `access_type=offline` (and, on a repeat sign-in, only
   * with `prompt=consent`), not for the standard `offline_access` scope.
   */
  googleOfflineAccess?: boolean;
}

export interface McpOAuthState {
  uid: string;
  name: string;
  url: string;
  catalogId?: string;
  redirectUri: string;
  verifier: string;
  clientId: string;
  clientSecret?: string;
  tokenEndpoint: string;
  resource: string;
  /** Expected RFC 9207 issuer identifier captured during authorization discovery. */
  issuer?: string;
  exp: number;
}

/**
 * RFC 9207 Authorization Server Issuer Identification check on OAuth callbacks to prevent
 * authorization server mix-up attacks.
 */
export function validateOAuthCallbackIssuer(
  state: McpOAuthState,
  callbackIss: string | undefined
): void {
  const received = callbackIss?.trim();
  if (!received) return;
  if (!state.issuer) {
    throw new McpOAuthError(
      "Sign-in callback included an unexpected issuer parameter (RFC 9207 mismatch)."
    );
  }
  if (received !== state.issuer) {
    throw new McpOAuthError(
      "Sign-in callback issuer did not match the expected authorization server (RFC 9207)."
    );
  }
}

function httpsUrl(raw: unknown, what: string): string {
  if (typeof raw !== "string") throw new McpOAuthError(`The server's ${what} is missing.`);
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new McpOAuthError(`The server's ${what} is not a valid URL.`);
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new McpOAuthError(`The server's ${what} must be a plain HTTPS URL.`);
  }
  return parsed.toString();
}

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  if (!res.body) return null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_JSON_BYTES) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
    const text = Buffer.concat(chunks, totalBytes).toString("utf8");
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

async function getJson(
  url: string,
  fetchImpl: OAuthFetch,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json", "MCP-Protocol-Version": "2025-06-18" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      return null;
    }
    return await readJson(res);
  } catch {
    return null;
  }
}

/** `resource_metadata` from a 401's `WWW-Authenticate: Bearer resource_metadata="…"`. */
async function probeResourceMetadataUrl(
  mcpUrl: string,
  fetchImpl: OAuthFetch
): Promise<{ url?: string; scope?: string }> {
  try {
    const res = await fetchImpl(mcpUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...buildStatelessMcpHeaders({ method: "initialize" }),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "sara", version: "1.0.0" },
        },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    await res.body?.cancel().catch(() => undefined);
    const header = res.headers.get("www-authenticate") ?? "";
    const url = /resource_metadata="([^"]+)"/i.exec(header)?.[1];
    const scope = /scope="([^"]+)"/i.exec(header)?.[1];
    return { ...(url ? { url } : {}), ...(scope ? { scope } : {}) };
  } catch {
    return {};
  }
}

function wellKnown(base: URL, suffix: string, withPath: boolean): string {
  const path = withPath ? base.pathname.replace(/\/+$/, "") : "";
  return `${base.origin}/.well-known/${suffix}${path === "/" ? "" : path}`;
}

/** Finds where and how to sign in for an MCP server. Defaults to SSRF-hardened safeFetchExternal. */
export async function discoverMcpOAuth(
  mcpUrl: string,
  fetchImpl: OAuthFetch = (url, init) =>
    safeFetchExternal(
      url,
      init as unknown as Parameters<typeof safeFetchExternal>[1]
    ) as unknown as Promise<Response>
): Promise<McpOAuthServerMetadata> {
  const server = new URL(mcpUrl);
  const probe = await probeResourceMetadataUrl(mcpUrl, fetchImpl);

  let resourceMetadata: Record<string, unknown> | null = null;
  const prmCandidates = [
    ...(probe.url ? [httpsUrl(probe.url, "resource metadata URL")] : []),
    wellKnown(server, "oauth-protected-resource", true),
    wellKnown(server, "oauth-protected-resource", false),
  ];
  for (const candidate of [...new Set(prmCandidates)]) {
    resourceMetadata = await getJson(candidate, fetchImpl);
    if (resourceMetadata) break;
  }

  const servers = resourceMetadata?.["authorization_servers"];
  const issuer = new URL(
    httpsUrl(
      Array.isArray(servers) && servers[0] ? servers[0] : server.origin,
      "authorization server"
    )
  );
  const hasPath = issuer.pathname.replace(/\/+$/, "") !== "";
  const asCandidates = hasPath
    ? [
        wellKnown(issuer, "oauth-authorization-server", true),
        wellKnown(issuer, "openid-configuration", true),
        `${issuer.toString().replace(/\/+$/, "")}/.well-known/openid-configuration`,
      ]
    : [
        wellKnown(issuer, "oauth-authorization-server", false),
        wellKnown(issuer, "openid-configuration", false),
      ];
  let metadata: Record<string, unknown> | null = null;
  for (const candidate of asCandidates) {
    metadata = await getJson(candidate, fetchImpl);
    if (metadata) break;
  }
  if (!metadata) {
    throw new McpOAuthError("This server doesn't publish OAuth sign-in details.");
  }

  const methods = metadata["code_challenge_methods_supported"];
  if (Array.isArray(methods) && !methods.includes("S256")) {
    throw new McpOAuthError("This server doesn't support secure (PKCE S256) sign-in.");
  }
  const scopes = resourceMetadata?.["scopes_supported"];
  const resourceScope =
    probe.scope ??
    (Array.isArray(scopes) && scopes.every((s) => typeof s === "string") && scopes.length
      ? scopes.join(" ")
      : undefined);
  // Ask for a refresh token where the server supports it, so the user isn't sent back to sign
  // in every time the access token expires (about an hour for most providers).
  const asScopes = metadata["scopes_supported"];
  const offlineScope =
    Array.isArray(asScopes) &&
    asScopes.includes("offline_access") &&
    !resourceScope?.split(" ").includes("offline_access");
  const scope = offlineScope
    ? [resourceScope, "offline_access"].filter(Boolean).join(" ")
    : resourceScope;
  let issuerHost = issuer.hostname;
  if (typeof metadata["issuer"] === "string") {
    try {
      issuerHost = new URL(metadata["issuer"]).hostname;
    } catch {
      // Ignore malformed issuer metadata and keep the discovered authorization server host.
    }
  }
  const googleOfflineAccess = issuerHost === "accounts.google.com";
  const resource =
    typeof resourceMetadata?.["resource"] === "string"
      ? httpsUrl(resourceMetadata["resource"], "resource identifier")
      : mcpUrl;
  return {
    authorizationEndpoint: httpsUrl(metadata["authorization_endpoint"], "authorization endpoint"),
    tokenEndpoint: httpsUrl(metadata["token_endpoint"], "token endpoint"),
    ...(metadata["registration_endpoint"]
      ? {
          registrationEndpoint: httpsUrl(
            metadata["registration_endpoint"],
            "registration endpoint"
          ),
        }
      : {}),
    ...(scope ? { scope } : {}),
    resource,
    ...(metadata["client_id_metadata_document_supported"] === true
      ? { clientIdMetadataDocumentSupported: true }
      : {}),
    ...(googleOfflineAccess ? { googleOfflineAccess: true } : {}),
  };
}

/** Where Sara serves its OAuth Client ID Metadata Document, on the app's own origin. */
export const CLIENT_METADATA_PATH = "/api/oauth/client-metadata.json";

/** Sara's Client ID Metadata Document for one app origin: its URL is its client ID. */
export function clientMetadataDocument(origin: string): Record<string, unknown> {
  return {
    client_id: `${origin}${CLIENT_METADATA_PATH}`,
    client_name: "Sara",
    client_uri: origin,
    redirect_uris: [`${origin}${MCP_OAUTH_RETURN_PATH}`],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
}

/**
 * The client ID to sign in with when the server accepts a Client ID Metadata Document: the
 * document's URL on the redirect's origin. Some servers (Vercel) refuse dynamic registration for
 * every client they have not reviewed but accept this. It needs a public HTTPS origin, and the
 * document is read back first, so a deployment that cannot serve it falls back to registration.
 */
export async function metadataDocumentClientId(
  metadata: McpOAuthServerMetadata,
  redirectUri: string,
  fetchImpl: OAuthFetch,
  now = Date.now()
): Promise<string | null> {
  if (!metadata.clientIdMetadataDocumentSupported) return null;
  const redirect = new URL(redirectUri);
  if (redirect.protocol !== "https:") return null;
  const documentUrl = `${redirect.origin}${CLIENT_METADATA_PATH}`;
  const cacheKey = `${documentUrl}|${redirectUri}`;
  const perFetchCache = verifiedMetadataDocs.get(fetchImpl);
  const cachedUntil = perFetchCache?.get(cacheKey);
  if (cachedUntil !== undefined && cachedUntil > now) return documentUrl;
  const document = await getJson(documentUrl, fetchImpl, METADATA_SELF_CHECK_TIMEOUT_MS);
  const redirects = document?.["redirect_uris"];
  const verified =
    document?.["client_id"] === documentUrl &&
    Array.isArray(redirects) &&
    redirects.includes(redirectUri);
  if (!verified) return null;
  const nextCache = perFetchCache ?? new Map<string, number>();
  nextCache.set(cacheKey, now + METADATA_SELF_CHECK_CACHE_TTL_MS);
  if (!perFetchCache) verifiedMetadataDocs.set(fetchImpl, nextCache);
  return documentUrl;
}

/** Registers Sara as a public OAuth client for this user's redirect URI (RFC 7591). */
export async function registerMcpOAuthClient(
  metadata: McpOAuthServerMetadata,
  redirectUri: string,
  fetchImpl: OAuthFetch
): Promise<{ clientId: string; clientSecret?: string }> {
  if (!metadata.registrationEndpoint) {
    throw new McpOAuthError(
      "This server doesn't allow automatic app registration, so Sara can't sign in to it yet."
    );
  }
  const res = await fetchImpl(metadata.registrationEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_name: "Sara",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      ...(metadata.scope ? { scope: metadata.scope } : {}),
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const body = await readJson(res);
  const clientId = body?.["client_id"];
  if (!res.ok || typeof clientId !== "string" || !clientId) {
    // Some services accept sign-in only to return addresses (Intercom) or apps (Figma: 403) they
    // have approved.
    if (body?.["error"] === "invalid_redirect_uri" || res.status === 403) {
      throw new McpOAuthError(
        "This service hasn't approved Sara for sign-in yet, so it can't start. Sara's team has to ask the service to allow it."
      );
    }
    throw new McpOAuthError("The server refused to register Sara for sign-in.");
  }
  const clientSecret = body?.["client_secret"];
  return {
    clientId,
    ...(typeof clientSecret === "string" && clientSecret ? { clientSecret } : {}),
  };
}

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function buildAuthorizeUrl(params: {
  metadata: McpOAuthServerMetadata;
  clientId: string;
  redirectUri: string;
  challenge: string;
  state: string;
}): string {
  const url = new URL(params.metadata.authorizationEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("code_challenge", params.challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", params.state);
  // An empty resource means the server refuses resource indicators (see omitResourceIndicator).
  if (params.metadata.resource) url.searchParams.set("resource", params.metadata.resource);
  if (params.metadata.scope) url.searchParams.set("scope", params.metadata.scope);
  if (params.metadata.googleOfflineAccess) {
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
  }
  return url.toString();
}

/**
 * Seals the pending sign-in into `state` (AES-256-GCM under the vault key), so any server
 * instance can finish it and nothing about it is readable or forgeable outside Sara.
 */
export function sealOAuthState(state: Omit<McpOAuthState, "exp">, now = Date.now()): string {
  return sealState(STATE_PURPOSE, { ...state }, STATE_TTL_MS, now);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function openOAuthState(sealed: string, now = Date.now()): McpOAuthState {
  let record: Record<string, unknown>;
  try {
    record = openState(STATE_PURPOSE, sealed, now);
  } catch (error) {
    throw new McpOAuthError(
      error instanceof OAuthStateError ? error.message : "This sign-in link is invalid."
    );
  }
  if (
    !isNonEmptyString(record["uid"]) ||
    !isNonEmptyString(record["name"]) ||
    !isNonEmptyString(record["url"]) ||
    !isNonEmptyString(record["redirectUri"]) ||
    !isNonEmptyString(record["verifier"]) ||
    !isNonEmptyString(record["clientId"]) ||
    !isNonEmptyString(record["tokenEndpoint"]) ||
    typeof record["resource"] !== "string" ||
    (record["catalogId"] !== undefined && typeof record["catalogId"] !== "string") ||
    (record["clientSecret"] !== undefined && typeof record["clientSecret"] !== "string")
  ) {
    throw new McpOAuthError("This sign-in link is invalid.");
  }
  try {
    httpsUrl(record["tokenEndpoint"], "token endpoint");
  } catch {
    throw new McpOAuthError("This sign-in link is invalid.");
  }
  return record as unknown as McpOAuthState;
}

async function requestToken(
  tokenEndpoint: string,
  form: Record<string, string>,
  fetchImpl: OAuthFetch
): Promise<{ accessToken: string; refreshToken?: string; expiresAt?: number }> {
  const res = await fetchImpl(tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const body = await readJson(res);
  const accessToken = body?.["access_token"];
  if (!res.ok || typeof accessToken !== "string" || !accessToken) {
    throw new McpOAuthError("The server did not issue an access token.");
  }
  const refreshToken = body?.["refresh_token"];
  const expiresIn = body?.["expires_in"];
  return {
    accessToken,
    ...(typeof refreshToken === "string" && refreshToken ? { refreshToken } : {}),
    ...(typeof expiresIn === "number" && expiresIn > 0
      ? { expiresAt: Date.now() + expiresIn * 1000 }
      : {}),
  };
}

function clientForm(clientId: string, clientSecret?: string): Record<string, string> {
  return { client_id: clientId, ...(clientSecret ? { client_secret: clientSecret } : {}) };
}

export async function exchangeMcpOAuthCode(
  state: McpOAuthState,
  code: string,
  fetchImpl: OAuthFetch
): Promise<McpOAuthGrant> {
  const tokens = await requestToken(
    state.tokenEndpoint,
    {
      grant_type: "authorization_code",
      code,
      redirect_uri: state.redirectUri,
      code_verifier: state.verifier,
      ...(state.resource ? { resource: state.resource } : {}),
      ...clientForm(state.clientId, state.clientSecret),
    },
    fetchImpl
  );
  return {
    ...tokens,
    tokenEndpoint: state.tokenEndpoint,
    clientId: state.clientId,
    ...(state.clientSecret ? { clientSecret: state.clientSecret } : {}),
    ...(state.resource ? { resource: state.resource } : {}),
  };
}

/** True when the access token expires within the next minute. */
export function grantNeedsRefresh(grant: McpOAuthGrant, now = Date.now()): boolean {
  return typeof grant.expiresAt === "number" && grant.expiresAt - now < 60_000;
}

export async function refreshMcpOAuthGrant(
  grant: McpOAuthGrant,
  fetchImpl: OAuthFetch
): Promise<McpOAuthGrant> {
  if (!grant.refreshToken) throw new McpOAuthError("Sign-in expired. Reconnect this server.");
  const tokens = await requestToken(
    grant.tokenEndpoint,
    {
      grant_type: "refresh_token",
      refresh_token: grant.refreshToken,
      ...(grant.resource ? { resource: grant.resource } : {}),
      ...clientForm(grant.clientId, grant.clientSecret),
    },
    fetchImpl
  );
  const { expiresAt: _oldExpiry, invalid: _oldInvalid, ...stable } = grant;
  return {
    ...stable,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken ?? grant.refreshToken,
    ...(tokens.expiresAt ? { expiresAt: tokens.expiresAt } : {}),
  };
}
