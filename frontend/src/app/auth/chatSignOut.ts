import { clearMemoryKeys } from "../../features/customize/publicApi";

/**
 * Ends a chat session. Provider keys live only in JS memory, so they are dropped before the
 * remote logout runs: they never outlive the session, even when logout fails.
 */
export async function endChatSession(logout: () => Promise<void>): Promise<void> {
  clearMemoryKeys();
  await logout();
}
