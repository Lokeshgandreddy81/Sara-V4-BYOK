import { isDraftConversationId } from "./chatConversationStore";

/**
 * What people typed and haven't sent yet, for each chat, until they close the tab. `scopeId` is the
 * composer's `draftScopeId`. Only `saved:<chat>` is stored: nothing of a temporary chat may be, and
 * a side question can belong to one.
 */
function draftKey(userId: string | null, scopeId: string): string | null {
  if (!scopeId.startsWith("saved:")) return null;
  const chatId = scopeId.slice("saved:".length);
  // A new chat has another ID each time until it is saved.
  return `sara_draft:${userId ?? ""}:${isDraftConversationId(chatId) ? "new" : chatId}`;
}

export function readComposerDraft(userId: string | null, scopeId: string): string {
  const key = draftKey(userId, scopeId);
  try {
    return (key && globalThis.sessionStorage?.getItem(key)) || "";
  } catch {
    return "";
  }
}

export function saveComposerDraft(userId: string | null, scopeId: string, text: string): void {
  const key = draftKey(userId, scopeId);
  if (!key) return;
  try {
    if (text) globalThis.sessionStorage?.setItem(key, text);
    else globalThis.sessionStorage?.removeItem(key);
  } catch {
    // Storage is full or switched off: the draft lives as long as the composer.
  }
}
