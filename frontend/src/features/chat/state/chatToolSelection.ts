import { useSyncExternalStore } from "react";
import { getCatalogPlugin } from "@charan-interiors/contracts";

/**
 * Plugins and connectors the user switched off for one chat from the composer's + menu. Every
 * installed plugin and connected server stays on by default, so an empty selection means "all
 * on" and nothing about the account changes: this only trims what a single chat's requests use.
 */

/** Entry sent to the server to switch web search off; MCP server names can never start with "@". */
export const WEB_SEARCH_OFF_KEY = "@web-search";

export interface ChatToolSelection {
  disabledPluginIds: readonly string[];
  disabledConnectors: readonly string[];
}

const STORAGE_KEY = "sara:chat-tool-selection:v1";
const MAX_CHATS_KEPT = 200;
const MAX_DISABLED_CONNECTORS = 40;
const NONE: ChatToolSelection = Object.freeze({ disabledPluginIds: [], disabledConnectors: [] });
const FALLBACK_CONVERSATION = "__default__";

let cache: Map<string, ChatToolSelection> | null = null;
const listeners = new Set<() => void>();

function sanitizePluginIds(entries: readonly string[]): string[] {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const id of entries) {
    if (seen.has(id) || !getCatalogPlugin(id)) continue;
    seen.add(id);
    clean.push(id);
  }
  return clean;
}

function sanitizeConnectors(entries: readonly string[]): string[] {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const name of entries) {
    if (!name || seen.has(name)) continue;
    seen.add(name);
    clean.push(name);
    if (clean.length >= MAX_DISABLED_CONNECTORS) break;
  }
  return clean;
}

function readAll(): Map<string, ChatToolSelection> {
  if (cache) return cache;
  cache = new Map();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object") {
      for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
        const record = value as Partial<Record<keyof ChatToolSelection, unknown>> | null;
        const strings = (entry: unknown): string[] =>
          Array.isArray(entry)
            ? entry.filter((item): item is string => typeof item === "string")
            : [];
        const next = {
          disabledPluginIds: sanitizePluginIds(strings(record?.disabledPluginIds)),
          disabledConnectors: sanitizeConnectors(strings(record?.disabledConnectors)),
        };
        if (next.disabledPluginIds.length > 0 || next.disabledConnectors.length > 0) {
          cache.set(id, next);
        }
      }
    }
  } catch {
    // Unreadable or unavailable storage: start with everything on.
  }
  return cache;
}

function persist(all: Map<string, ChatToolSelection>) {
  // Oldest entries fall away first (Map keeps insertion order).
  while (all.size > MAX_CHATS_KEPT) {
    const oldest = all.keys().next().value;
    if (oldest === undefined) break;
    all.delete(oldest);
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(all)));
  } catch {
    // Storage full or blocked: the choice still holds for this page load.
  }
}

function keyFor(conversationId: string | null | undefined): string {
  return conversationId || FALLBACK_CONVERSATION;
}

export function getChatToolSelection(conversationId: string | null | undefined): ChatToolSelection {
  return readAll().get(keyFor(conversationId)) ?? NONE;
}

function update(
  conversationId: string | null | undefined,
  field: keyof ChatToolSelection,
  id: string,
  disabled: boolean
) {
  const all = readAll();
  const key = keyFor(conversationId);
  const current = all.get(key) ?? NONE;
  const without = current[field].filter((entry) => entry !== id);
  const nextList = disabled ? [...without, id] : without;
  const next: ChatToolSelection = { ...current, [field]: nextList };
  all.delete(key);
  if (next.disabledPluginIds.length > 0 || next.disabledConnectors.length > 0) all.set(key, next);
  persist(all);
  for (const listener of listeners) listener();
}

export function setPluginDisabledForChat(
  conversationId: string | null | undefined,
  pluginId: string,
  disabled: boolean
) {
  update(conversationId, "disabledPluginIds", pluginId, disabled);
}

export function setConnectorDisabledForChat(
  conversationId: string | null | undefined,
  connector: string,
  disabled: boolean
) {
  update(conversationId, "disabledConnectors", connector, disabled);
}

/** Keeps a chat's switches when its client-side draft id is replaced by the server's id. */
export function moveChatToolSelection(
  fromConversationId: string | null | undefined,
  toConversationId: string
) {
  const all = readAll();
  const fromKey = keyFor(fromConversationId);
  const selection = all.get(fromKey);
  if (!selection || fromKey === toConversationId) return;
  all.delete(fromKey);
  all.set(toConversationId, selection);
  persist(all);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useChatToolSelection(conversationId: string | null | undefined): ChatToolSelection {
  return useSyncExternalStore(
    subscribe,
    () => getChatToolSelection(conversationId),
    () => NONE
  );
}

/** Request fields for the chat API; empty when nothing is switched off. */
export function chatToolSelectionRequestFields(
  ...conversationIds: Array<string | null | undefined>
): { disabledPluginIds?: string[]; disabledConnectors?: string[] } {
  const selection = conversationIds
    .map((id) => getChatToolSelection(id))
    .find((entry) => entry.disabledPluginIds.length > 0 || entry.disabledConnectors.length > 0);
  if (!selection) return {};
  const disabledPluginIds = sanitizePluginIds(selection.disabledPluginIds);
  const disabledConnectors = sanitizeConnectors(selection.disabledConnectors);
  return {
    ...(disabledPluginIds.length > 0 ? { disabledPluginIds } : {}),
    ...(disabledConnectors.length > 0 ? { disabledConnectors } : {}),
  };
}
