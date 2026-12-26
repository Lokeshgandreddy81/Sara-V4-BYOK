import { useEffect, useRef, useState } from "react";
import { PROVIDER_CATALOG, type ProviderId } from "@charan-interiors/contracts";
import {
  completeProviderOAuth,
  readProviderOAuthReturn,
  stripProviderOAuthReturn,
  takeReturnAfterSignIn,
} from "./providerOAuth";

/** Phase 1 has one sign-in provider; its return carries no provider id of its own. */
const SIGN_IN_PROVIDER: ProviderId = "openrouter";

export interface ProviderSignInNotice {
  tone: "success" | "error";
  text: string;
}

/**
 * Finishes a provider sign-in when OpenRouter sends the user back to the Providers page, then
 * refreshes the account's saved providers. Runs once per page load.
 */
export function useProviderOAuthReturn(
  userId: string | undefined,
  onConnected: (provider: ProviderId) => Promise<unknown> | void
): { notice: ProviderSignInNotice | null; busy: boolean; provider: ProviderId } {
  const handled = useRef(false);
  const [notice, setNotice] = useState<ProviderSignInNotice | null>(null);
  const [busy, setBusy] = useState(false);
  const onConnectedRef = useRef(onConnected);
  useEffect(() => {
    onConnectedRef.current = onConnected;
  }, [onConnected]);

  useEffect(() => {
    if (!userId || handled.current) return;
    const returned = readProviderOAuthReturn(window.location.search);
    if (!returned) return;
    handled.current = true;
    // Drop the single-use code from the address bar before anything else can read or replay it.
    window.history.replaceState(
      window.history.state,
      "",
      stripProviderOAuthReturn(window.location.href)
    );
    const returnTo = takeReturnAfterSignIn();
    const name = PROVIDER_CATALOG[SIGN_IN_PROVIDER].name;
    if (returned.error || !returned.code || !returned.state) {
      setNotice({ tone: "error", text: `Signing in to ${name} was not completed.` });
      return;
    }
    setBusy(true);
    void completeProviderOAuth(userId, SIGN_IN_PROVIDER, returned.code, returned.state)
      .then(async () => {
        await onConnectedRef.current(SIGN_IN_PROVIDER);
        if (returnTo) {
          window.location.replace(returnTo);
          return;
        }
        setNotice({ tone: "success", text: `Connected with your ${name} account.` });
      })
      .catch((error: unknown) =>
        setNotice({
          tone: "error",
          text: error instanceof Error ? error.message : "Couldn't finish signing in.",
        })
      )
      .finally(() => setBusy(false));
  }, [userId]);

  return { notice, busy, provider: SIGN_IN_PROVIDER };
}
