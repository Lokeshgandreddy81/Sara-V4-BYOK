import React, { useCallback, useEffect, useMemo, useState } from "react";
import { KeyRound, Pin, Plus, Trash2 } from "lucide-react";
import { authenticatedChatFetch } from "../../../app/api/chatApi";
import { InkSwitch } from "./InkSwitch";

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

const CARD =
  "divide-y divide-[color-mix(in_srgb,var(--border-weak)_45%,transparent)] overflow-hidden rounded-2xl border-0 bg-[var(--surface-raised)]";
const SECTION_TITLE = "m-0 px-1 text-[11.5px] font-medium tracking-wide text-[var(--text-muted)]";
const ROW_TITLE = "text-[13.5px] font-medium leading-snug text-[var(--text-strong)]";
const ROW_NOTE = "m-0 mt-0.5 text-[12px] leading-snug text-[var(--text-muted)]";
const DANGER_TEXT = "text-rose-600 [[data-color-scheme='dark']_&]:text-rose-400";

export interface MemoryManagerPanelProps {
  userId?: string | undefined;
  searchQuery?: string;
  onSignIn: () => void;
  /** Optional preloaded state (used for tests / static previews). */
  initialMemories?: MemoryItem[] | undefined;
  initialAutoCapture?: boolean | undefined;
}

export const MemoryManagerPanel: React.FC<MemoryManagerPanelProps> = ({
  userId,
  searchQuery = "",
  onSignIn,
  initialMemories,
  initialAutoCapture,
}) => {
  const [memories, setMemories] = useState<MemoryItem[]>(initialMemories ?? []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoCaptureEnabled, setAutoCaptureEnabled] = useState(initialAutoCapture ?? true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newContent, setNewContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const loadMemories = useCallback(async () => {
    if (!userId || initialMemories !== undefined) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authenticatedChatFetch("/api/chat/memories", {}, userId);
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
  }, [userId, initialMemories]);

  useEffect(() => {
    void loadMemories();
  }, [loadMemories]);

  const handleToggleAutoCapture = async (next: boolean) => {
    setSavingSettings(true);
    setError(null);
    try {
      const res = await authenticatedChatFetch(
        "/api/chat/memories/settings",
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ autoCaptureEnabled: next }),
        },
        userId
      );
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
      const res = await authenticatedChatFetch(
        "/api/chat/memories",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: newContent.trim(), category: "general", tags: [] }),
        },
        userId
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not save memory.");
      }
      const data = (await res.json().catch(() => null)) as { memory?: MemoryItem } | null;
      setNewContent("");
      setAdding(false);
      if (data?.memory) {
        setMemories((prev) => [data.memory!, ...prev]);
      } else {
        await loadMemories();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save memory.");
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (memory: MemoryItem) => {
    setError(null);
    const nextPinned = !memory.isPinned;
    try {
      const res = await authenticatedChatFetch(
        `/api/chat/memories/${encodeURIComponent(memory.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isPinned: nextPinned }),
        },
        userId
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not update memory.");
      }
      setMemories((prev) =>
        prev.map((item) => (item.id === memory.id ? { ...item, isPinned: nextPinned } : item))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update memory.");
    }
  };

  const handleDelete = async (memoryId: string) => {
    setError(null);
    try {
      const res = await authenticatedChatFetch(
        `/api/chat/memories/${encodeURIComponent(memoryId)}`,
        { method: "DELETE" },
        userId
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
      const res = await authenticatedChatFetch(
        "/api/chat/memories/bulk",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            memoryIds: memories.map((m) => m.id),
            action: "delete",
          }),
        },
        userId
      );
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

  const visibleMemories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? memories.filter(
          (m) =>
            m.content.toLowerCase().includes(q) ||
            m.category.toLowerCase().includes(q) ||
            m.tags.some((t) => t.toLowerCase().includes(q))
        )
      : memories;
    return [...filtered].sort((a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)));
  }, [memories, searchQuery]);

  if (!userId && initialMemories === undefined) {
    return (
      <div className="mx-auto mt-10 flex w-full max-w-[680px] flex-col items-center justify-center rounded-2xl bg-[var(--surface-raised)] px-6 py-16 text-center">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--surface-inset)] text-[var(--text-muted)]">
          <KeyRound size={18} strokeWidth={1.7} />
        </div>
        <h2 className="m-0 font-serif text-[20px] font-normal text-[var(--text-strong)]">
          Sign in to manage memory
        </h2>
        <button
          type="button"
          onClick={onSignIn}
          className="mt-4 cursor-pointer rounded-full border-0 bg-[var(--text-strong)] px-4 py-1.5 text-[12px] font-medium text-[var(--surface-base)] transition-opacity hover:opacity-90"
        >
          Sign in
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label="Memory settings"
      className="mx-auto mt-5 flex w-full max-w-[680px] flex-col gap-5"
    >
      {/* Block 1: Auto-save toggle */}
      <div className={CARD}>
        <div className="flex items-center justify-between gap-4 px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className={ROW_TITLE}>Auto-save memories</div>
            <p className={ROW_NOTE}>Capture key facts from chats automatically.</p>
          </div>
          <InkSwitch
            checked={autoCaptureEnabled}
            onToggle={() => void handleToggleAutoCapture(!autoCaptureEnabled)}
            label="Auto-save memories"
            disabled={savingSettings}
          />
        </div>
      </div>

      {error && (
        <div role="alert" className={`rounded-2xl bg-rose-500/10 px-4 py-2.5 text-[12.5px] ${DANGER_TEXT}`}>
          {error}
        </div>
      )}

      {/* Block 2: Saved memories */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <h2 className={SECTION_TITLE}>
            Saved memories
            {memories.length > 0 ? ` · ${memories.length}` : ""}
          </h2>
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border-0 bg-[var(--surface-raised)] px-3 text-[12px] font-medium text-[var(--text-strong)] transition-colors hover:bg-[var(--surface-inset)]"
          >
            <Plus size={13} strokeWidth={2} aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>

        {adding && (
          <form onSubmit={(e) => void handleAdd(e)} className="flex items-center gap-2 py-0.5">
            <input
              type="text"
              autoFocus
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="What should Sara remember?"
              aria-label="New memory"
              className="h-9 flex-1 rounded-xl border-0 bg-[var(--surface-raised)] px-3.5 text-[13px] text-[var(--text-strong)] placeholder:text-[var(--text-muted)] outline-none focus-visible:ring-1 focus-visible:ring-[var(--border-weak)]"
            />
            <button
              type="submit"
              disabled={saving || !newContent.trim()}
              className="h-9 cursor-pointer rounded-full border-0 bg-[var(--text-strong)] px-4 text-[12px] font-medium text-[var(--surface-base)] transition-opacity hover:opacity-90 disabled:opacity-35"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </form>
        )}

        <div className={CARD}>
          {loading ? (
            <div className="px-4 py-8 text-center text-[13px] text-[var(--text-muted)]">
              Loading…
            </div>
          ) : visibleMemories.length === 0 ? (
            <div className="px-4 py-9 text-center text-[13px] text-[var(--text-muted)]">
              {searchQuery.trim() ? "No matching memories." : "No saved memories yet."}
            </div>
          ) : (
            visibleMemories.map((mem) => (
              <div
                key={mem.id}
                className="group flex items-start justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-inset)]/45"
              >
                <div className="min-w-0 flex-1">
                  <p className="m-0 text-[13.5px] leading-relaxed text-[var(--text-strong)]">
                    {mem.content}
                  </p>
                  {mem.isPinned && (
                    <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                      <Pin size={10.5} strokeWidth={2} aria-hidden="true" />
                      Pinned
                    </span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-0.5 pt-0.5 opacity-60 transition-opacity group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                  <button
                    type="button"
                    aria-label={mem.isPinned ? "Unpin memory" : "Pin memory"}
                    title={mem.isPinned ? "Unpin" : "Pin"}
                    onClick={() => void handleTogglePin(mem)}
                    className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent transition-colors hover:bg-[var(--surface-inset)] ${
                      mem.isPinned
                        ? "text-[var(--text-strong)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                    }`}
                  >
                    <Pin size={13.5} strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    aria-label="Delete memory"
                    title="Delete"
                    onClick={() => void handleDelete(mem.id)}
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-[var(--text-muted)] transition-colors hover:bg-rose-500/10 hover:text-rose-600 [[data-color-scheme='dark']_&]:hover:text-rose-400"
                  >
                    <Trash2 size={13.5} strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Quiet footer: recall-consent note left, Delete all right */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-0.5">
          <span className="text-[11px] text-[var(--text-muted)] opacity-75">
            Pause memory recall in Privacy settings.
          </span>
          {memories.length > 0 &&
            (!confirmClearAll ? (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className={`cursor-pointer rounded-full border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium ${DANGER_TEXT} transition-colors hover:bg-rose-500/10`}
              >
                Delete all
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={clearingAll}
                  onClick={() => setConfirmClearAll(false)}
                  className="cursor-pointer rounded-full border-0 bg-[var(--surface-raised)] px-3 py-1 text-[11.5px] font-medium text-[var(--text-weak)] hover:bg-[var(--surface-inset)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={clearingAll}
                  onClick={() => void handleDeleteAll()}
                  className="cursor-pointer rounded-full border-0 bg-rose-600 px-3 py-1 text-[11.5px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                >
                  {clearingAll ? "Deleting…" : "Confirm delete all"}
                </button>
              </div>
            ))}
        </div>
      </div>
    </section>
  );
};
