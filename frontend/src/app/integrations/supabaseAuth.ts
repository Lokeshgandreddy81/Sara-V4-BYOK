import type { AuthChangeEvent, User } from "@supabase/supabase-js";
import { requireSupabase, supabase } from "./supabaseClient";

function authCallbackUrl(nextPath: string): string {
  const url = new URL("/auth/callback", window.location.origin);
  url.searchParams.set("next", nextPath);
  return url.toString();
}

export function subscribeToChatAuth(
  callback: (user: User | null, event: AuthChangeEvent) => void
): () => void {
  const isMockAuthEnabled = import.meta.env.DEV && import.meta.env.VITE_E2E_MOCK_AUTH === "true";
  if (isMockAuthEnabled && window.localStorage.getItem("sara-e2e-signed-out") !== "true") {
    callback(
      {
        id: "e2e-sara-mobile-user",
        email: "mobile.audit@example.test",
      } as User,
      "INITIAL_SESSION"
    );
    return () => undefined;
  }
  if (!supabase) {
    callback(null, "INITIAL_SESSION");
    return () => undefined;
  }

  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    callback(session?.user ?? null, event);
  });
  return () => data.subscription.unsubscribe();
}

/** True when `storage` holds a Supabase session (its `sb-<project>-auth-token` key). */
export function storageHasAuthSession(storage: Pick<Storage, "length" | "key">): boolean {
  for (let index = 0; index < storage.length; index += 1) {
    if (/^sb-.+-auth-token$/.test(storage.key(index) ?? "")) return true;
  }
  return false;
}

/**
 * True when this browser holds a saved sign-in, read straight from storage so the first frame can
 * tell a returning user from a visitor before Supabase finishes restoring (and maybe refreshing)
 * the session. A hint for what to draw while waiting, never a substitute for the real check.
 */
export function hasStoredAuthSession(): boolean {
  try {
    const isMockAuthEnabled = import.meta.env.DEV && import.meta.env.VITE_E2E_MOCK_AUTH === "true";
    if (isMockAuthEnabled) return window.localStorage.getItem("sara-e2e-signed-out") !== "true";
    return storageHasAuthSession(window.localStorage);
  } catch {
    return false; // Storage unavailable: treat as a visitor.
  }
}

export async function signInForChat(): Promise<void> {
  const { error } = await requireSupabase().auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: authCallbackUrl("/chat"), scopes: "openid email profile" },
  });
  if (error) throw error;
}

export async function requestPasswordReset(email: string): Promise<void> {
  const { error } = await requireSupabase().auth.resetPasswordForEmail(email, {
    redirectTo: authCallbackUrl("/reset-password?mode=update"),
  });
  if (error) throw error;
}

export async function updatePassword(password: string): Promise<void> {
  const { error } = await requireSupabase().auth.updateUser({ password });
  if (error) throw error;
}

export async function getSupabaseAccessToken(): Promise<string | null> {
  const isMockAuthEnabled = import.meta.env.DEV && import.meta.env.VITE_E2E_MOCK_AUTH === "true";
  if (isMockAuthEnabled && window.localStorage.getItem("sara-e2e-signed-out") !== "true") {
    return "e2e-mock-access-token";
  }
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.access_token ?? null;
}

export async function logout(): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
