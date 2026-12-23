import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { User } from "@supabase/supabase-js";
import {
  logout,
  signInForChat,
  subscribeToChatAuth,
  getSupabaseAccessToken,
} from "../integrations/supabaseAuth";
import { ChatAuthContext, type ChatIdentity } from "./chatAuthState";
import { chatRunStore, chatConversationStore, chatRunUiStore } from "../../features/chat/publicApi";
import { endChatSession } from "./chatSignOut";
import { syncPiiRedactionFromAccount } from "../../features/customize/publicApi";

// A development-only identity for UI audits. Vite replaces DEV with false in
// production builds, so this path cannot be enabled by production env values.
const isMockAuthEnabled = import.meta.env.DEV && import.meta.env.VITE_E2E_MOCK_AUTH === "true";
const mockIdentity: ChatIdentity = {
  uid: "e2e-sara-mobile-user",
  email: "mobile.audit@example.test",
  displayName: "Alexandra Mobile Audit",
  role: "user",
};

function isMockSignedOut(): boolean {
  return isMockAuthEnabled && window.localStorage.getItem("sara-e2e-signed-out") === "true";
}

function toIdentity(user: User | null): ChatIdentity | null {
  return user
    ? {
        uid: user.id,
        email: user.email ?? null,
        displayName:
          typeof user.user_metadata["full_name"] === "string"
            ? user.user_metadata["full_name"]
            : typeof user.user_metadata["name"] === "string"
              ? user.user_metadata["name"]
              : null,
        role: user.app_metadata["role"] === "admin" ? "admin" : "user",
      }
    : null;
}

export const ChatAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<ChatIdentity | null>(
    isMockAuthEnabled && !isMockSignedOut() ? mockIdentity : null
  );
  const [loading, setLoading] = useState(!isMockAuthEnabled);
  const [signInError, setSignInError] = useState<string | null>(null);

  useEffect(() => {
    const userId = user?.uid ?? null;
    chatRunStore.setIdentity(userId);
    chatConversationStore.setIdentity(userId);
    chatRunUiStore.setIdentity(userId);
  }, [user?.uid]);

  // The redaction setting lives on the account and can change on another device: bring this
  // device's copy up to date on sign-in and whenever the tab comes back into view.
  useEffect(() => {
    const userId = user?.uid;
    if (!userId || isMockAuthEnabled) return;
    void syncPiiRedactionFromAccount(userId);
    const resync = () => {
      if (document.visibilityState === "visible") void syncPiiRedactionFromAccount(userId);
    };
    document.addEventListener("visibilitychange", resync);
    return () => document.removeEventListener("visibilitychange", resync);
  }, [user?.uid]);

  useEffect(() => {
    if (isMockAuthEnabled) {
      setUser(isMockSignedOut() ? null : mockIdentity);
      setLoading(false);
      return;
    }
    return subscribeToChatAuth((supabaseUser) => {
      setUser(toIdentity(supabaseUser));
      setLoading(false);
    });
  }, []);

  const signIn = useCallback(async () => {
    if (isMockAuthEnabled) {
      window.localStorage.removeItem("sara-e2e-signed-out");
      setUser(mockIdentity);
      return;
    }
    try {
      setSignInError(null);
      await signInForChat();
    } catch (error) {
      setSignInError(error instanceof Error ? error.message : "Sign-in failed. Please try again.");
    }
  }, []);

  const signOut = useCallback(async () => {
    setSignInError(null);
    if (isMockAuthEnabled) {
      await endChatSession(async () => {
        window.localStorage.setItem("sara-e2e-signed-out", "true");
      });
      setUser(null);
      return;
    }
    try {
      await endChatSession(logout);
    } catch (error) {
      setSignInError(error instanceof Error ? error.message : "Sign-out failed. Please try again.");
    } finally {
      setUser(null);
    }
  }, []);

  const getIdToken = useCallback(() => getSupabaseAccessToken(), []);
  const value = useMemo(
    () => ({
      user,
      loading,
      signInError,
      signIn,
      signOut,
      getIdToken,
    }),
    [user, loading, signInError, signIn, signOut, getIdToken]
  );

  return <ChatAuthContext.Provider value={value}>{children}</ChatAuthContext.Provider>;
};
