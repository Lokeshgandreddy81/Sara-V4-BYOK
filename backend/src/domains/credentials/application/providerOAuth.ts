import type { ProviderId } from "@charan-interiors/contracts";
import { isValidApiKey } from "../../../platform/config/index.js";
import { createPkcePair, type OAuthFetch } from "./mcpOAuth.js";
import { OAuthStateError, openState, sealState } from "./oauthState.js";

/**
 * Provider sign-in with OAuth PKCE (specs/subscription-oauth-connect). Phase 1 has one provider,
 * OpenRouter, whose documented flow needs no app registration or client secret and exchanges the
 * code for a key billed to the user's own OpenRouter account.
 */

export class ProviderOAuthError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 422 | 502 = 422
  ) {
    super(message);
    this.name = "ProviderOAuthError";
  }
}

const STATE_PURPOSE = "provider-oauth-state:v1";
/** OpenRouter authorization codes expire after 10 minutes. */
const STATE_TTL_MS = 10 * 60_000;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 64 * 1024;

const OPENROUTER_AUTHORIZE_URL = "https://openrouter.ai/auth";
const OPENROUTER_EXCHANGE_URL = "https://openrouter.ai/api/v1/auth/keys";

export type PkceProviderId = Extract<ProviderId, "openrouter">;

export function isPkceProvider(provider: string): provider is PkceProviderId {
  return provider === "openrouter";
}

export interface ProviderOAuthState {
  uid: string;
  provider: PkceProviderId;
  verifier: string;
  redirectUri: string;
  exp: number;
}

/** Builds OpenRouter's sign-in URL with a fresh PKCE pair sealed into `state`. */
export function startProviderOAuth(params: {
  uid: string;
  provider: PkceProviderId;
  redirectUri: string;
  now?: number;
}): { authorizeUrl: string } {
  const { verifier, challenge } = createPkcePair();
  const state = sealState(
    STATE_PURPOSE,
    { uid: params.uid, provider: params.provider, verifier, redirectUri: params.redirectUri },
    STATE_TTL_MS,
    params.now
  );
  const url = new URL(OPENROUTER_AUTHORIZE_URL);
  url.searchParams.set("callback_url", params.redirectUri);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", state);
  url.searchParams.set("key_label", "Sara");
  return { authorizeUrl: url.toString() };
}

export function openProviderOAuthState(sealed: string, now = Date.now()): ProviderOAuthState {
  let record: Record<string, unknown>;
  try {
    record = openState(STATE_PURPOSE, sealed, now);
  } catch (error) {
    throw new ProviderOAuthError(
      error instanceof OAuthStateError ? error.message : "This sign-in link is invalid.",
      400
    );
  }
  const nonEmpty = (value: unknown) => typeof value === "string" && value.trim().length > 0;
  if (
    !nonEmpty(record["uid"]) ||
    typeof record["provider"] !== "string" ||
    !isPkceProvider(record["provider"]) ||
    !nonEmpty(record["verifier"]) ||
    !nonEmpty(record["redirectUri"])
  ) {
    throw new ProviderOAuthError("This sign-in link is invalid.", 400);
  }
  return record as unknown as ProviderOAuthState;
}

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  const text = await res.text();
  if (text.length > MAX_RESPONSE_BYTES) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Exchanges the returned code (with the sealed PKCE verifier) for the user's OpenRouter key.
 * `fetchImpl` must be the DNS-pinned public-HTTPS fetch. The key is returned to the caller for
 * the vault only; it is never logged or sent to the browser.
 */
export async function exchangeProviderOAuthCode(
  state: ProviderOAuthState,
  code: string,
  fetchImpl: OAuthFetch
): Promise<{ apiKey: string; accountId?: string }> {
  let res: Response;
  try {
    res = await fetchImpl(OPENROUTER_EXCHANGE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        code,
        code_verifier: state.verifier,
        code_challenge_method: "S256",
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ProviderOAuthError("Couldn't reach OpenRouter to finish signing in. Try again.", 502);
  }
  const body = await readJson(res).catch(() => null);
  if (!res.ok) {
    // Never reflect the provider's body: it is not ours to show and may echo request details.
    throw new ProviderOAuthError(
      res.status === 400 || res.status === 403
        ? "OpenRouter didn't accept this sign-in (it may have expired). Start it again."
        : "OpenRouter couldn't finish the sign-in. Try again.",
      res.status >= 500 ? 502 : 422
    );
  }
  const apiKey = typeof body?.["key"] === "string" ? body["key"].trim() : "";
  if (!isValidApiKey(apiKey)) {
    throw new ProviderOAuthError("OpenRouter didn't return a usable key. Try again.", 502);
  }
  const accountId = body?.["user_id"];
  return {
    apiKey,
    ...(typeof accountId === "string" && accountId.trim() ? { accountId: accountId.trim() } : {}),
  };
}
