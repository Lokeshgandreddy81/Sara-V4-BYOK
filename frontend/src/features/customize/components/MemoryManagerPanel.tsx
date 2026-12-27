import React, { useCallback, useEffect, useState } from "react";
import { KeyRound, Plus, Trash2 } from "lucide-react";
import { authenticatedChatFetch } from "../../../app/api/chatApi";

export type MemoryCategory = "preference" | "fact" | "project" | "workflow" | "general";

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  content: string;
  tags: string[];
  isPinned?: boolean;
  source?: "manual" | "auto" | "tool" | "import";
  createdAt: number;
  updatedAt: number;
}

interface MemoryManagerPanelProps {
  userId?: string | undefined;
  searchQuery?: string;
  onSignIn: () => void;
}

export const MemoryManagerPanel: React.FC<MemoryManagerPanelProps> = ({ userId, onSignIn }) => {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoCaptureEnabled, setAutoCaptureEnabled] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newContent, setNewContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const loadMemories = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authenticatedChatFetch("/api/chat/memories");
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not load memories.");
      }
      const data = (await res.json()) as {
        memories?: MemoryItem[];
        settings?: { autoCaptureEnabled?: boolean };
      };
      setMemories(Array.isArray(data.memories) ? data.memories : []);
      if (typeof data.settings?.autoCaptureEnabled === "boolean") {
        setAutoCaptureEnabled(data.settings.autoCaptureEnabled);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load memories.");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadMemories();
  }, [loadMemories]);

  const handleToggleAutoCapture = async (next: boolean) => {
    setSavingSettings(true);
    setError(null);
    try {
      const res = await authenticatedChatFetch("/api/chat/memories/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoCaptureEnabled: next }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not update setting.");
      }
      setAutoCaptureEnabled(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update setting.");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await authenticatedChatFetch("/api/chat/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: newContent.trim(), category: "general", tags: [] }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not save memory.");
      }
      setNewContent("");
      setAdding(false);
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save memory.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (memoryId: string) => {
    setError(null);
    try {
      const res = await authenticatedChatFetch(
        `/api/chat/memories/${encodeURIComponent(memoryId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not delete memory.");
      }
      setMemories((prev) => prev.filter((item) => item.id !== memoryId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete memory.");
    }
  };

  const handleDeleteAll = async () => {
    if (memories.length === 0 || clearingAll) return;
    setClearingAll(true);
    setError(null);
    try {
      const res = await authenticatedChatFetch("/api/chat/memories/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: memories.map((m) => m.id),
          action: "delete",
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not delete memories.");
      }
      setMemories([]);
      setConfirmClearAll(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete memories.");
    } finally {
      setClearingAll(false);
    }
  };

  if (!userId) {
    return (
      <div className="mt-8 flex w-full max-w-2xl flex-col items-center justify-center py-16 text-center">
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface-inset)] text-[var(--text-weak)]">
          <KeyRound size={20} strokeWidth={1.6} />
        </div>
        <h2 className="m-0 font-serif text-[20px] font-normal text-[var(--text-strong)]">
          Sign in to manage memory
        </h2>
        <button
          type="button"
          onClick={onSignIn}
          className="mt-4 cursor-pointer rounded-full border-0 bg-[var(--text-strong)] px-4 py-1.5 text-[12px] font-medium text-[var(--surface-base)] hover:opacity-90"
        >
          Sign in
        </button>
      </div>
    );
  }

  return (
    <div className="mt-6 flex w-full max-w-2xl flex-col gap-6">
      {/* ChatGPT-style master toggle */}
      <div className="flex items-center justify-between gap-6 border-b border-[var(--border-weak)] pb-5">
        <div className="min-w-0">
          <div className="text-[14px] font-medium text-[var(--text-strong)]">
            Reference saved memories
          </div>
          <div className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
            Let Sara save and use memories when responding.
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={autoCaptureEnabled}
          aria-label="Reference saved memories"
          disabled={savingSettings}
          onClick={() => void handleToggleAutoCapture(!autoCaptureEnabled)}
          className={`relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full border-0 p-0 transition-colors cursor-pointer disabled:opacity-50 ${
            autoCaptureEnabled ? "bg-[var(--text-strong)]" : "bg-[var(--border-weak)]"
          }`}
        >
          <span
            aria-hidden="true"
            className={`inline-block h-[18px] w-[18px] rounded-full bg-[var(--surface-base)] shadow-xs transition-transform ${
              autoCaptureEnabled ? "translate-x-[20px]" : "translate-x-[2px]"
            }`}
          />
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-rose-500/10 px-3.5 py-2 text-[12.5px] text-rose-700">
          {error}
        </div>
      )}

      {/* Saved memories list */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="m-0 text-[14px] font-medium text-[var(--text-strong)]">Saved memories</h2>
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full border-0 bg-transparent px-2.5 py-1 text-[12.5px] text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] cursor-pointer transition-colors"
          >
            <Plus size={13} strokeWidth={2} />
            <span>Add</span>
          </button>
        </div>

        {adding && (
          <form onSubmit={(e) => void handleAdd(e)} className="flex items-center gap-2">
            <input
              type="text"
              autoFocus
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="What should Sara remember?"
              aria-label="New memory"
              className="h-9 flex-1 rounded-xl border border-[var(--border-weak)] bg-[var(--surface-base)] px-3.5 text-[13px] text-[var(--text-strong)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--text-muted)]"
            />
            <button
              type="submit"
              disabled={saving || !newContent.trim()}
              className="h-9 rounded-full border-0 bg-[var(--text-strong)] px-4 text-[12px] font-medium text-[var(--surface-base)] disabled:opacity-30 cursor-pointer"
            >
              {saving ? "Saving..." : "Save"}
            </button>
          </form>
        )}

        <div className="overflow-hidden rounded-2xl border border-[var(--border-weak)] bg-[var(--surface-base)]">
          {loading ? (
            <div className="px-4 py-8 text-center text-[13px] text-[var(--text-muted)]">
              Loading...
            </div>
          ) : memories.length === 0 ? (
            <div className="px-4 py-10 text-center text-[13px] text-[var(--text-muted)]">
              No saved memories yet.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-weak)]">
              {memories.map((mem) => (
                <div
                  key={mem.id}
                  className="flex items-center justify-between gap-4 px-4 py-3.5 transition-colors hover:bg-[var(--surface-raised)]"
                >
                  <p className="m-0 text-[13.5px] leading-relaxed text-[var(--text-strong)]">
                    {mem.content}
                  </p>
                  <button
                    type="button"
                    aria-label="Delete memory"
                    onClick={() => void handleDelete(mem.id)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-0 bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-rose-600 cursor-pointer transition-colors"
                  >
                    <Trash2 size={15} strokeWidth={1.6} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ChatGPT-style Delete all footer */}
        {memories.length > 0 && (
          <div className="flex items-center justify-end gap-2 pt-1">
            {!confirmClearAll ? (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="rounded-full border border-rose-500/30 bg-transparent px-4 py-1.5 text-[12.5px] font-medium text-rose-600 transition-colors hover:bg-rose-500/10 cursor-pointer"
              >
                Delete all
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={clearingAll}
                  onClick={() => setConfirmClearAll(false)}
                  className="rounded-full border-0 bg-[var(--surface-inset)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--text-weak)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={clearingAll}
                  onClick={() => void handleDeleteAll()}
                  className="rounded-full border-0 bg-rose-600 px-4 py-1.5 text-[12.5px] font-medium text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {clearingAll ? "Deleting..." : "Confirm delete all"}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
