import { useCallback, useEffect, useRef, useState } from "react";
import { authenticatedChatFetch } from "../../../app/api/chatApi";

/**
 * Installed plugins live in the signed-in account (server-side), so they follow the user across
 * devices and reach the chat system prompt. Nothing is kept in browser storage.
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

function parseIds(payload: unknown): string[] {
  const ids = (payload as { pluginIds?: unknown } | null)?.pluginIds;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
}

export async function fetchInstalledPlugins(
  userId: string,
  fetcher: Fetcher = authenticatedChatFetch
): Promise<string[]> {
  const response = await fetcher("/api/plugins", {}, userId);
  if (!response.ok) throw await errorFrom(response, "Could not load your plugins.");
  return parseIds(await response.json());
}

export async function saveInstalledPlugins(
  userId: string,
  pluginIds: readonly string[],
  fetcher: Fetcher = authenticatedChatFetch
): Promise<string[]> {
  const response = await fetcher(
    "/api/plugins",
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pluginIds }),
    },
    userId
  );
  if (!response.ok) throw await errorFrom(response, "Could not update your plugins.");
  return parseIds(await response.json());
}

/** Reload before mutating when the page couldn't read its initial snapshot. */
export async function toggleInstalledPlugin(
  userId: string,
  id: string,
  install: boolean,
  fetcher: Fetcher = authenticatedChatFetch
): Promise<string[]> {
  const installed = await fetchInstalledPlugins(userId, fetcher);
  const next = install
    ? [...new Set([...installed, id])]
    : installed.filter((plugin) => plugin !== id);
  return saveInstalledPlugins(userId, next, fetcher);
}

export function useInstalledPlugins(userId: string | undefined) {
  const [installed, setInstalled] = useState<string[]>([]);
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const activeUserIdRef = useRef<string | undefined>(userId);
  const loadedUserIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    activeUserIdRef.current = userId;
    loadedUserIdRef.current = undefined;
    setInstalled([]);
    setError(null);
    setSaving(false);
    if (!userId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    let cancelled = false;
    fetchInstalledPlugins(userId)
      .then((ids) => {
        if (!cancelled) {
          loadedUserIdRef.current = userId;
          setInstalled(ids);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load plugins.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const setPluginInstalled = useCallback(
    async (id: string, install: boolean) => {
      if (!userId || loading || saving) return;
      const requestUserId = userId;
      setSaving(true);
      setError(null);
      try {
        if (loadedUserIdRef.current !== requestUserId) {
          const saved = await toggleInstalledPlugin(requestUserId, id, install);
          if (activeUserIdRef.current === requestUserId) {
            loadedUserIdRef.current = requestUserId;
            setInstalled(saved);
          }
          return;
        }
        const next = install
          ? [...new Set([...installed, id])]
          : installed.filter((plugin) => plugin !== id);
        const saved = await saveInstalledPlugins(requestUserId, next);
        if (activeUserIdRef.current === requestUserId) setInstalled(saved);
      } catch (err) {
        if (activeUserIdRef.current === requestUserId) {
          setError(err instanceof Error ? err.message : "Could not update your plugins.");
        }
      } finally {
        if (activeUserIdRef.current === requestUserId) setSaving(false);
      }
    },
    [userId, installed, loading, saving]
  );

  return { installed, loading, error, saving, setPluginInstalled };
}
