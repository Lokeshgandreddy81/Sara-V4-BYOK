import { clearProviderSessionState } from "../../features/customize/publicApi";

/**
 * Ends a chat session. Per-account provider state (connected providers, discovered models) is
 * dropped before the remote logout runs, so it never outlives the session even when logout fails.
 * Provider keys themselves only ever live in the server-side vault.
 */
export async function endChatSession(logout: () => Promise<void>): Promise<void> {
  clearProviderSessionState();
  await logout();
}
