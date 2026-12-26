import { PROVIDER_OAUTH_RETURN_PATH, type ProviderId } from "@charan-interiors/contracts";
import { authenticatedChatFetch } from "../../../app/api/chatApi";

/**
 * Provider sign-in (OAuth PKCE) from the Providers page. The browser only carries the code and
 * sealed state back to Sara; the key the provider issues never reaches this page.
 */

type Fetcher = typeof authenticatedChatFetch;

async function errorFrom(response: Response, fallback: string): Promise<Error> {
  try {
    const payload = (await response.json()) as { error?: unknown };
    if (typeof payload.error === "string" && payload.error.trim()) return new Error(payload.error);
  } catch {
    // Non-JSON error body: use the fallback.
  }
  return new Error(fallback);
}

export function providerOAuthRedirectUri(origin: string = window.location.origin): string {
  return `${origin}${PROVIDER_OAUTH_RETURN_PATH}`;
}

/** Asks Sara to start sign-in and returns the provider's sign-in page to open. */
export async function startProviderOAuth(
  userId: string,
  provider: ProviderId,
  redirectUri: string = providerOAuthRedirectUri(),
  fetcher: Fetcher = authenticatedChatFetch
): Promise<string> {
  const response = await fetcher(
    `/api/credentials/${encodeURIComponent(provider)}/oauth/start`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ redirectUri }),
    },
    userId
  );
  if (!response.ok) throw await errorFrom(response, "Couldn't start signing in.");
  const payload = (await response.json()) as { authorizeUrl?: unknown };
  if (typeof payload.authorizeUrl !== "string" || !payload.authorizeUrl.startsWith("https://")) {
    throw new Error("Sara returned an invalid sign-in address.");
  }
  return payload.authorizeUrl;
}

/** Sends the returned code and state to Sara, which saves the issued key to the vault. */
export async function completeProviderOAuth(
  userId: string,
  provider: ProviderId,
  code: string,
  state: string,
  fetcher: Fetcher = authenticatedChatFetch
): Promise<void> {
  const response = await fetcher(
    `/api/credentials/${encodeURIComponent(provider)}/oauth/complete`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, state }),
    },
    userId
  );
  if (!response.ok) throw await errorFrom(response, "Couldn't finish signing in.");
}

const RETURN_TO_KEY = "sara_after_provider_sign_in";

/** Signing in always ends on the Providers page. This remembers the chat it was started from. */
export function returnHereAfterSignIn(): void {
  try {
    sessionStorage.setItem(RETURN_TO_KEY, window.location.pathname + window.location.search);
  } catch {
    // Without storage, the user goes back to the chat themselves.
  }
}

/** The page to go back to, once. Only ever a page of this app. */
export function takeReturnAfterSignIn(): string | null {
  try {
    const path = sessionStorage.getItem(RETURN_TO_KEY);
    sessionStorage.removeItem(RETURN_TO_KEY);
    return path && /^\/(?![/\\])/.test(path) ? path : null;
  } catch {
    return null;
  }
}

/** Sign-in return parameters on the Providers page URL, if this page load is one. */
export function readProviderOAuthReturn(search: string): {
  code?: string;
  state?: string;
  error?: string;
} | null {
  const params = new URLSearchParams(search);
  // Only our own return target counts, so a Connectors sign-in return is left to that panel.
  if (params.get("view") !== "customize" || params.get("category") !== "Providers") return null;
  const code = params.get("code") ?? undefined;
  const state = params.get("state") ?? undefined;
  const error = params.get("error_description") ?? params.get("error") ?? undefined;
  if (!code && !error) return null;
  return {
    ...(code ? { code } : {}),
    ...(state ? { state } : {}),
    ...(error ? { error } : {}),
  };
}

/** The current URL without sign-in return parameters, so a reload can't replay the code. */
export function stripProviderOAuthReturn(href: string): string {
  const url = new URL(href);
  for (const key of ["code", "state", "error", "error_description"]) url.searchParams.delete(key);
  return url.pathname + url.search + url.hash;
}
