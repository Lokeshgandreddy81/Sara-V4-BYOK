import crypto from "node:crypto";
import { getEncryptionKey, secureWipeBuffer } from "./credentialVault.js";
import type { McpOAuthGrant } from "./connectorVault.js";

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
const STATE_AAD = Buffer.from("mcp-oauth-state:v1", "utf8");
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_JSON_BYTES = 256 * 1024;

export interface McpOAuthServerMetadata {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint?: string;
  scope?: string;
  resource: string;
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
  exp: number;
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
  const text = await res.text();
  if (text.length > MAX_JSON_BYTES) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function getJson(
  url: string,
  fetchImpl: OAuthFetch
): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json", "MCP-Protocol-Version": "2025-06-18" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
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

/** Finds where and how to sign in for an MCP server. */
export async function discoverMcpOAuth(
  mcpUrl: string,
  fetchImpl: OAuthFetch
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
    ...(googleOfflineAccess ? { googleOfflineAccess: true } : {}),
  };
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
  url.searchParams.set("resource", params.metadata.resource);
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
  const key = getEncryptionKey();
  try {
    const nonce = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(STATE_AAD);
    const plaintext = Buffer.from(JSON.stringify({ ...state, exp: now + STATE_TTL_MS }), "utf8");
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString("base64url");
  } finally {
    secureWipeBuffer(key);
  }
}

export function openOAuthState(sealed: string, now = Date.now()): McpOAuthState {
  const raw = Buffer.from(sealed, "base64url");
  if (raw.length < 29) throw new McpOAuthError("This sign-in link is invalid.");
  const key = getEncryptionKey();
  let state: McpOAuthState;
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
    decipher.setAAD(STATE_AAD);
    decipher.setAuthTag(raw.subarray(12, 28));
    const plaintext = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
    state = JSON.parse(plaintext.toString("utf8")) as McpOAuthState;
  } catch {
    throw new McpOAuthError("This sign-in link is invalid.");
  } finally {
    secureWipeBuffer(key);
  }
  if (typeof state.exp !== "number" || state.exp < now) {
    throw new McpOAuthError("This sign-in took too long. Start it again.");
  }
  return state;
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
      resource: state.resource,
      ...clientForm(state.clientId, state.clientSecret),
    },
    fetchImpl
  );
  return {
    ...tokens,
    tokenEndpoint: state.tokenEndpoint,
    clientId: state.clientId,
    ...(state.clientSecret ? { clientSecret: state.clientSecret } : {}),
    resource: state.resource,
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
