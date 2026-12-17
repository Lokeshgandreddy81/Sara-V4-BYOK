import { useCallback, useEffect, useState } from "react";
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

export function useInstalledPlugins(userId: string | undefined) {
  const [installed, setInstalled] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setInstalled([]);
    setError(null);
    if (!userId) return;
    let cancelled = false;
    fetchInstalledPlugins(userId)
      .then((ids) => {
        if (!cancelled) setInstalled(ids);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load plugins.");
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const setPluginInstalled = useCallback(
    async (id: string, install: boolean) => {
      if (!userId) return;
      const next = install ? [...new Set([...installed, id])] : installed.filter((p) => p !== id);
      setSaving(true);
      setError(null);
      try {
        setInstalled(await saveInstalledPlugins(userId, next));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not update your plugins.");
      } finally {
        setSaving(false);
      }
    },
    [userId, installed]
  );

  return { installed, error, saving, setPluginInstalled };
}
