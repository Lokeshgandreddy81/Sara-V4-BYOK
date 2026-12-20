import {
  LOCAL_CONVERSATIONS_STORAGE_KEY,
  loadLocalConversations,
  saveLocalConversations,
  type PersistedLocalConversation,
  type StorageLike,
} from "./localModelStorage";

/**
 * Zero-dependency IndexedDB store for local Ollama / LM Studio chats (P0-9).
 *
 * Eliminates the 5 MB `localStorage` quota ceiling while seamlessly migrating
 * any legacy `localStorage` local conversations on first read.
 */

const DB_NAME = "sara-local-chats-db";
const DB_VERSION = 1;
const STORE_NAME = "conversations";

function hasIndexedDb(): boolean {
  return typeof globalThis !== "undefined" && typeof globalThis.indexedDB !== "undefined";
}

function openLocalChatDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDb()) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = globalThis.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("updatedAt", "updatedAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB"));
  });
}

async function putAllInIdb(conversations: readonly PersistedLocalConversation[]): Promise<void> {
  const db = await openLocalChatDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      for (const conv of conversations) {
        store.put(conv);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
    });
  } finally {
    db.close();
  }
}

/**
 * Loads all persisted local-model conversations from IndexedDB, automatically
 * migrating any legacy `localStorage` entries on first open and clearing the
 * legacy key once safely stored.
 */
export async function loadLocalConversationsIdb(
  legacyStorage?: StorageLike | null
): Promise<PersistedLocalConversation[]> {
  if (!hasIndexedDb()) {
    return loadLocalConversations(legacyStorage);
  }
  try {
    const legacy = loadLocalConversations(legacyStorage);
    if (legacy.length > 0) {
      await putAllInIdb(legacy);
      try {
        if (typeof window !== "undefined" && window.localStorage) {
          window.localStorage.removeItem(LOCAL_CONVERSATIONS_STORAGE_KEY);
        }
      } catch {
        // Ignore storage cleanup errors
      }
    }

    const db = await openLocalChatDb();
    try {
      const items = await new Promise<PersistedLocalConversation[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve((req.result as PersistedLocalConversation[]) ?? []);
        req.onerror = () => reject(req.error ?? new Error("IndexedDB read failed"));
      });
      return items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    } finally {
      db.close();
    }
  } catch {
    return loadLocalConversations(legacyStorage);
  }
}

export async function upsertLocalConversationIdb(
  conversation: PersistedLocalConversation,
  legacyStorage?: StorageLike | null
): Promise<PersistedLocalConversation[]> {
  if (!hasIndexedDb()) {
    const existing = loadLocalConversations(legacyStorage).filter((c) => c.id !== conversation.id);
    return saveLocalConversations([conversation, ...existing], legacyStorage);
  }
  try {
    await putAllInIdb([conversation]);
    return loadLocalConversationsIdb(legacyStorage);
  } catch {
    const existing = loadLocalConversations(legacyStorage).filter((c) => c.id !== conversation.id);
    return saveLocalConversations([conversation, ...existing], legacyStorage);
  }
}

export async function deleteLocalConversationIdb(conversationId: string): Promise<void> {
  if (!hasIndexedDb()) return;
  try {
    const db = await openLocalChatDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(conversationId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IndexedDB delete failed"));
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore errors in restricted browser modes
  }
}
