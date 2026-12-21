import { normalizeChapterDocumentId } from "./chapterIndexClient";

export interface LinkedThreadDocument {
  documentId: string;
  documentTitle: string;
  pageCount?: number;
  chapterCount?: number;
  hybridRagIndexed?: boolean;
  updatedAt: number;
}

export interface LinkThreadDocumentInput {
  documentId: string;
  documentTitle: string;
  pageCount?: number;
  chapterCount?: number;
  hybridRagIndexed?: boolean;
  updatedAt?: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const THREAD_DOCUMENT_LINKS_EVENT = "sara:thread-document-links-changed";
const STORAGE_KEY_PREFIX = "sara:thread-doc-links:v1:";
const MAX_STORED_LINKS_PER_USER = 200;

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== "undefined" && "localStorage" in globalThis) {
      return globalThis.localStorage ?? null;
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return null;
}

function getStorageKey(userId: string): string {
  return `${STORAGE_KEY_PREFIX}${encodeURIComponent(userId.trim())}`;
}

function normalizeConversationId(conversationId: string | null | undefined): string | null {
  if (!conversationId) return null;
  const trimmed = conversationId.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeUserId(userId: string | null | undefined): string | null {
  if (!userId) return null;
  const trimmed = userId.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function sanitizePositiveInt(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.floor(value);
}

function sanitizeLinkedDocument(raw: unknown): LinkedThreadDocument | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const candidate = raw as Record<string, unknown>;
  const safeDocumentId = normalizeChapterDocumentId(
    typeof candidate.documentId === "string" ? candidate.documentId : undefined
  );
  if (!safeDocumentId) return null;

  const rawTitle = typeof candidate.documentTitle === "string" ? candidate.documentTitle.trim() : "";
  const documentTitle = (rawTitle || safeDocumentId).slice(0, 300);
  const pageCount = sanitizePositiveInt(candidate.pageCount);
  const chapterCount = sanitizePositiveInt(candidate.chapterCount);
  const updatedAt =
    typeof candidate.updatedAt === "number" && Number.isFinite(candidate.updatedAt) && candidate.updatedAt > 0
      ? Math.floor(candidate.updatedAt)
      : Date.now();

  return {
    documentId: safeDocumentId,
    documentTitle,
    ...(pageCount !== undefined ? { pageCount } : {}),
    ...(chapterCount !== undefined ? { chapterCount } : {}),
    ...(typeof candidate.hybridRagIndexed === "boolean"
      ? { hybridRagIndexed: candidate.hybridRagIndexed }
      : {}),
    updatedAt,
  };
}

function readLinksMap(userId: string, storage: StorageLike | null): Record<string, LinkedThreadDocument> {
  if (!storage) return {};
  const key = getStorageKey(userId);
  try {
    const raw = storage.getItem(key);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      storage.removeItem(key);
      return {};
    }
    const clean: Record<string, LinkedThreadDocument> = {};
    for (const [convId, entry] of Object.entries(parsed as Record<string, unknown>)) {
      const safeConvId = normalizeConversationId(convId);
      if (!safeConvId) continue;
      const sanitized = sanitizeLinkedDocument(entry);
      if (sanitized) {
        clean[safeConvId] = sanitized;
      }
    }
    return clean;
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore secondary storage errors
    }
    return {};
  }
}

function writeLinksMap(
  userId: string,
  map: Record<string, LinkedThreadDocument>,
  storage: StorageLike | null
): void {
  if (!storage) return;
  const key = getStorageKey(userId);
  const entries = Object.entries(map);
  if (entries.length === 0) {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore storage errors
    }
    return;
  }

  // Keep most recently updated entries bounded
  const boundedEntries =
    entries.length > MAX_STORED_LINKS_PER_USER
      ? entries
          .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
          .slice(0, MAX_STORED_LINKS_PER_USER)
      : entries;

  const boundedMap: Record<string, LinkedThreadDocument> = Object.fromEntries(boundedEntries);
  try {
    storage.setItem(key, JSON.stringify(boundedMap));
  } catch {
    // Ignore quota/security storage errors
  }
}

function notifyLinksChanged(userId: string, conversationId: string): void {
  try {
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      window.dispatchEvent(
        new CustomEvent(THREAD_DOCUMENT_LINKS_EVENT, {
          detail: { userId, conversationId },
        })
      );
    }
  } catch {
    // Ignore non-browser environments
  }
}

export function listLinkedDocuments(
  userId: string | null | undefined,
  storage: StorageLike | null = getDefaultStorage()
): Record<string, LinkedThreadDocument> {
  const safeUserId = normalizeUserId(userId);
  if (!safeUserId) return {};
  return readLinksMap(safeUserId, storage);
}

export function getLinkedDocument(
  userId: string | null | undefined,
  conversationId: string | null | undefined,
  storage: StorageLike | null = getDefaultStorage()
): LinkedThreadDocument | null {
  const safeUserId = normalizeUserId(userId);
  const safeConvId = normalizeConversationId(conversationId);
  if (!safeUserId || !safeConvId) return null;
  const map = readLinksMap(safeUserId, storage);
  return map[safeConvId] ?? null;
}

export function linkDocumentToThread(
  userId: string | null | undefined,
  conversationId: string | null | undefined,
  meta: LinkThreadDocumentInput,
  storage: StorageLike | null = getDefaultStorage()
): LinkedThreadDocument | null {
  const safeUserId = normalizeUserId(userId);
  const safeConvId = normalizeConversationId(conversationId);
  if (!safeUserId || !safeConvId) return null;

  const sanitized = sanitizeLinkedDocument({
    ...meta,
    updatedAt: meta.updatedAt ?? Date.now(),
  });
  if (!sanitized) return null;

  const map = readLinksMap(safeUserId, storage);
  map[safeConvId] = sanitized;
  writeLinksMap(safeUserId, map, storage);
  notifyLinksChanged(safeUserId, safeConvId);
  return sanitized;
}

export function unlinkDocumentFromThread(
  userId: string | null | undefined,
  conversationId: string | null | undefined,
  storage: StorageLike | null = getDefaultStorage()
): boolean {
  const safeUserId = normalizeUserId(userId);
  const safeConvId = normalizeConversationId(conversationId);
  if (!safeUserId || !safeConvId) return false;

  const map = readLinksMap(safeUserId, storage);
  if (!(safeConvId in map)) return false;

  delete map[safeConvId];
  writeLinksMap(safeUserId, map, storage);
  notifyLinksChanged(safeUserId, safeConvId);
  return true;
}
