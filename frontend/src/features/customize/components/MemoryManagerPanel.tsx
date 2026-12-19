import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Brain,
  Check,
  Download,
  Eye,
  KeyRound,
  Pencil,
  Pin,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { authenticatedChatFetch } from "../../../app/api/chatApi";

export type MemoryCategory = "preference" | "fact" | "project" | "workflow" | "general";

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  content: string;
  tags: string[];
  isPinned?: boolean;
  source?: "manual" | "auto" | "tool" | "import";
  score?: number;
  bm25Score?: number;
  semanticScore?: number;
  createdAt: number;
  updatedAt: number;
}

export interface MemoryConflictPair {
  memoryAId: string;
  memoryBId: string;
  category: MemoryCategory;
  reason: string;
  overlapTokens: string[];
}

export interface MemoryDuplicatePair {
  memoryAId: string;
  memoryBId: string;
  category: MemoryCategory;
  similarity: number;
  reason: string;
}

interface ImportDryRunPreview {
  memories: { total: number; toAdd: number; toUpdate: number; skipped: number };
  customWorkflows: { total: number; toAdd: number; toUpdate: number; skipped: number };
  willRestoreSettings: boolean;
  willRestoreBudget: boolean;
}

const CATEGORIES: readonly MemoryCategory[] = [
  "preference",
  "fact",
  "project",
  "workflow",
  "general",
];

interface MemoryManagerPanelProps {
  userId?: string | undefined;
  searchQuery?: string;
  onSignIn: () => void;
}

export const MemoryManagerPanel: React.FC<MemoryManagerPanelProps> = ({
  userId,
  searchQuery = "",
  onSignIn,
}) => {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<"all" | MemoryCategory>("all");
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<"all" | "manual" | "auto" | "tool" | "import">(
    "all"
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkCategory, setBulkCategory] = useState<MemoryCategory>("general");
  const [localSearch, setLocalSearch] = useState("");
  const [newContent, setNewContent] = useState("");
  const [newCategory, setNewCategory] = useState<MemoryCategory>("preference");
  const [newTags, setNewTags] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [editCategory, setEditCategory] = useState<MemoryCategory>("general");
  const [editTags, setEditTags] = useState("");
  const [autoCaptureEnabled, setAutoCaptureEnabled] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [conflicts, setConflicts] = useState<MemoryConflictPair[]>([]);
  const [duplicates, setDuplicates] = useState<MemoryDuplicatePair[]>([]);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [mergingDupKey, setMergingDupKey] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [lastDeleted, setLastDeleted] = useState<{ id: string; content: string } | null>(null);
  const [restoringDeleted, setRestoringDeleted] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [trashItems, setTrashItems] = useState<Array<MemoryItem & { deletedAt: number }>>([]);
  const [loadingTrash, setLoadingTrash] = useState(false);
  const [previewQuery, setPreviewQuery] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [injectionPreview, setInjectionPreview] = useState<{
    query: string;
    matchedCount: number;
    totalMemories: number;
    injectedChars: number;
    maxChars: number;
    memories: MemoryItem[];
    promptBlock: string;
  } | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    fileName: string;
    payload: Record<string, unknown>;
    preview: ImportDryRunPreview;
  } | null>(null);
  const [confirmingImport, setConfirmingImport] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const effectiveQuery = (localSearch || searchQuery).trim();

  const loadMemories = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const qs = effectiveQuery ? `?q=${encodeURIComponent(effectiveQuery)}` : "";
      const res = await authenticatedChatFetch(`/api/chat/memories${qs}`);
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not load memories.");
      }
      const data = (await res.json()) as {
        memories?: MemoryItem[];
        settings?: { autoCaptureEnabled?: boolean };
        conflicts?: MemoryConflictPair[];
        duplicates?: MemoryDuplicatePair[];
      };
      setMemories(Array.isArray(data.memories) ? data.memories : []);
      setConflicts(Array.isArray(data.conflicts) ? data.conflicts : []);
      setDuplicates(Array.isArray(data.duplicates) ? data.duplicates : []);
      if (typeof data.settings?.autoCaptureEnabled === "boolean") {
        setAutoCaptureEnabled(data.settings.autoCaptureEnabled);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load memories.");
    } finally {
      setLoading(false);
    }
  }, [userId, effectiveQuery]);

  useEffect(() => {
    void loadMemories();
  }, [loadMemories]);

  const handleExport = async (format: "json" | "markdown") => {
    setError(null);
    setBackupNotice(null);
    try {
      const res = await authenticatedChatFetch(`/api/chat/data/export?format=${format}`);
      if (!res.ok) throw new Error("Export failed.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download =
        format === "markdown" ? "sara-workspace-backup.md" : "sara-workspace-backup.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed.");
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setBackupNotice(null);
    setPendingImport(null);
    try {
      const parsed = JSON.parse(await file.text()) as Record<string, unknown>;
      const res = await authenticatedChatFetch("/api/chat/data/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...parsed, dryRun: true }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Import preview failed.");
      }
      const data = (await res.json()) as {
        dryRun?: boolean;
        preview?: ImportDryRunPreview;
      };
      if (data.preview) {
        setPendingImport({ fileName: file.name, payload: parsed, preview: data.preview });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not preview backup JSON.");
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport || confirmingImport) return;
    setConfirmingImport(true);
    setError(null);
    setBackupNotice(null);
    try {
      const res = await authenticatedChatFetch("/api/chat/data/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...pendingImport.payload, dryRun: false }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Import failed.");
      }
      const data = (await res.json()) as {
        importedMemories?: number;
        importedWorkflows?: number;
      };
      setPendingImport(null);
      setBackupNotice(
        `Imported ${data.importedMemories ?? 0} memories and ${data.importedWorkflows ?? 0} custom workflows.`
      );
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not import backup JSON.");
    } finally {
      setConfirmingImport(false);
    }
  };

  const filtered = useMemo(
    () =>
      memories.filter((item) => {
        if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
        if (pinnedOnly && !item.isPinned) return false;
        if (sourceFilter !== "all" && (item.source ?? "manual") !== sourceFilter) return false;
        if (tagFilter && !item.tags.some((t) => t.toLowerCase() === tagFilter.toLowerCase())) {
          return false;
        }
        return true;
      }),
    [memories, categoryFilter, pinnedOnly, sourceFilter, tagFilter]
  );

  const handleMergeDuplicate = async (keepId: string, dropId: string) => {
    const key = `${keepId}:${dropId}`;
    setMergingDupKey(key);
    setError(null);
    setBackupNotice(null);
    try {
      const res = await authenticatedChatFetch("/api/chat/memories/merge-duplicate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keepId, dropId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not merge duplicate memories.");
      }
      setBackupNotice("Merged duplicate memories and combined their tags.");
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not merge duplicate memories.");
    } finally {
      setMergingDupKey(null);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedIds(new Set(filtered.map((m) => m.id)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleBulkAction = async (action: "delete" | "pin" | "unpin" | "recategorize") => {
    if (selectedIds.size === 0 || bulkBusy) return;
    setBulkBusy(true);
    setError(null);
    setBackupNotice(null);
    try {
      const res = await authenticatedChatFetch("/api/chat/memories/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: Array.from(selectedIds),
          action,
          ...(action === "recategorize" ? { category: bulkCategory } : {}),
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Bulk memory action failed.");
      }
      const data = (await res.json()) as { affected?: number; affectedCount?: number };
      const count = data.affected ?? data.affectedCount ?? 0;
      const label =
        action === "delete"
          ? `Deleted ${count} memor${count === 1 ? "y" : "ies"}.`
          : action === "pin"
            ? `Pinned ${count} memor${count === 1 ? "y" : "ies"}.`
            : action === "unpin"
              ? `Unpinned ${count} memor${count === 1 ? "y" : "ies"}.`
              : `Recategorized ${count} memor${count === 1 ? "y" : "ies"} to ${bulkCategory}.`;
      setBackupNotice(label);
      clearSelection();
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bulk memory action failed.");
    } finally {
      setBulkBusy(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const tags = newTags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await authenticatedChatFetch("/api/chat/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: newContent.trim(), category: newCategory, tags }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not save memory.");
      }
      setNewContent("");
      setNewTags("");
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save memory.");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (memoryId: string) => {
    if (!editContent.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const tags = editTags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await authenticatedChatFetch(
        `/api/chat/memories/${encodeURIComponent(memoryId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: editContent.trim(), category: editCategory, tags }),
        }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not update memory.");
      }
      setEditingId(null);
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update memory.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (memoryId: string) => {
    setError(null);
    const target = memories.find((item) => item.id === memoryId);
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
      setLastDeleted({ id: memoryId, content: target?.content ?? "Memory" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete memory.");
    }
  };

  const loadTrash = useCallback(async () => {
    if (!userId) return;
    setLoadingTrash(true);
    try {
      const res = await authenticatedChatFetch("/api/chat/memories/trash");
      if (!res.ok) return;
      const data = (await res.json()) as {
        trash?: Array<MemoryItem & { deletedAt: number }>;
      };
      setTrashItems(Array.isArray(data.trash) ? data.trash : []);
    } catch {
      // Ignore transient trash load errors.
    } finally {
      setLoadingTrash(false);
    }
  }, [userId]);

  const handleRestoreFromTrash = async (memoryId: string) => {
    setError(null);
    try {
      const res = await authenticatedChatFetch(
        `/api/chat/memories/${encodeURIComponent(memoryId)}/restore`,
        { method: "POST" }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not restore memory.");
      }
      setTrashItems((prev) => prev.filter((item) => item.id !== memoryId));
      setBackupNotice("Restored memory from trash.");
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not restore memory.");
    }
  };

  const handleEmptyTrash = async () => {
    setError(null);
    try {
      const res = await authenticatedChatFetch("/api/chat/memories/trash", {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Could not empty trash.");
      setTrashItems([]);
      setBackupNotice("Emptied recently deleted memories.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not empty trash.");
    }
  };

  const handleRestoreDeleted = async () => {
    if (!lastDeleted) return;
    setRestoringDeleted(true);
    setError(null);
    try {
      const res = await authenticatedChatFetch(
        `/api/chat/memories/${encodeURIComponent(lastDeleted.id)}/restore`,
        { method: "POST" }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not restore deleted memory.");
      }
      setLastDeleted(null);
      setBackupNotice("Restored deleted memory.");
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not restore deleted memory.");
    } finally {
      setRestoringDeleted(false);
    }
  };

  const handleExportFiltered = async (format: "json" | "markdown") => {
    setError(null);
    setBackupNotice(null);
    try {
      const params = new URLSearchParams({ format, download: "1" });
      if (effectiveQuery) params.set("q", effectiveQuery);
      if (categoryFilter !== "all") params.set("category", categoryFilter);
      if (sourceFilter !== "all") params.set("source", sourceFilter);
      if (pinnedOnly) params.set("pinned", "1");
      if (tagFilter) params.set("tag", tagFilter);
      const res = await authenticatedChatFetch(`/api/chat/memories?${params.toString()}`);
      if (!res.ok) throw new Error("Filtered export failed.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download =
        format === "markdown" ? "sara-memories-filtered.md" : "sara-memories-filtered.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Filtered export failed.");
    }
  };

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
        throw new Error(body.error || "Could not update auto-memory setting.");
      }
      setAutoCaptureEnabled(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update auto-memory setting.");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTogglePin = async (mem: MemoryItem) => {
    setError(null);
    try {
      const res = await authenticatedChatFetch(`/api/chat/memories/${encodeURIComponent(mem.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPinned: !mem.isPinned }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not update pin state.");
      }
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update pin state.");
    }
  };

  const handleClearAutoMemories = async () => {
    setError(null);
    setBackupNotice(null);
    try {
      const res = await authenticatedChatFetch("/api/chat/memories/auto", { method: "DELETE" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not clear auto-captured memories.");
      }
      const data = (await res.json()) as { deletedCount?: number };
      setBackupNotice(`Cleared ${data.deletedCount ?? 0} unpinned auto-captured memories.`);
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not clear auto-captured memories.");
    }
  };

  const handleResolveConflict = async (keepId: string, dropId: string) => {
    setError(null);
    setBackupNotice(null);
    try {
      const res = await authenticatedChatFetch("/api/chat/memories/resolve-conflict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keepId, dropId, pinKept: true }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not resolve conflict.");
      }
      setBackupNotice("Conflict resolved: kept selected memory (pinned) and removed stale entry.");
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not resolve conflict.");
    }
  };

  const conflictingIds = useMemo(() => {
    const ids = new Set<string>();
    for (const c of conflicts) {
      ids.add(c.memoryAId);
      ids.add(c.memoryBId);
    }
    return ids;
  }, [conflicts]);

  if (!userId) {
    return (
      <div className="mx-auto mt-8 flex w-full max-w-7xl flex-col items-center justify-center rounded-3xl bg-neutral-50/60 p-10 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-neutral-100 text-neutral-600">
          <KeyRound size={22} />
        </div>
        <h2 className="font-serif text-[20px] font-normal text-neutral-900">
          Sign in to manage persistent memories
        </h2>
        <p className="mt-1 max-w-md text-[13px] text-neutral-500">
          Inspect, search, edit, and delete what Sara remembers across your conversations and
          projects.
        </p>
        <button
          type="button"
          onClick={onSignIn}
          className="mt-5 cursor-pointer rounded-full border-0 bg-neutral-700 px-4 py-1.5 text-[11.5px] font-medium text-white hover:bg-neutral-800"
        >
          Sign in
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto mt-8 flex w-full max-w-7xl flex-col gap-5">
      {/* Add Memory Form */}
      <form
        onSubmit={(e) => void handleAdd(e)}
        className="rounded-2xl bg-white p-4 sm:p-5 flex flex-col gap-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[13.5px] font-medium text-neutral-900">
            <Brain size={16} className="text-neutral-600" />
            <span>Add a persistent memory</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 text-[11.5px] text-neutral-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoCaptureEnabled}
                disabled={savingSettings}
                onChange={(e) => void handleToggleAutoCapture(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-neutral-800 cursor-pointer"
              />
              <span>Auto-capture durable preferences from chat</span>
            </label>
            <select
              aria-label="Memory category"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
              className="h-8 rounded-lg bg-neutral-100 px-2.5 text-[12px] text-neutral-800 outline-none border-0"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
        </div>
        <textarea
          rows={2}
          value={newContent}
          onChange={(e) => setNewContent(e.target.value)}
          placeholder="e.g. Always format daily briefings with concise bullets and highlight blockers first."
          className="w-full rounded-xl bg-neutral-100 px-3 py-2 text-[12.5px] text-neutral-900 placeholder:text-neutral-400 outline-none border-0 resize-none"
        />
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={newTags}
            onChange={(e) => setNewTags(e.target.value)}
            placeholder="Tags (comma-separated, optional)"
            className="h-9 flex-1 min-w-[200px] rounded-xl bg-neutral-100 px-3 text-[12px] text-neutral-800 placeholder:text-neutral-400 outline-none border-0"
          />
          <button
            type="submit"
            disabled={saving || !newContent.trim()}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border-0 bg-neutral-700 px-4 text-[12px] font-medium text-white hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
          >
            <Plus size={14} />
            <span>{saving ? "Saving..." : "Save memory"}</span>
          </button>
        </div>
      </form>

      {/* Hybrid Search, Category Filter & Backup Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 bg-neutral-100 p-0.5 rounded-full">
            {(["all", ...CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer border-0 ${
                  categoryFilter === cat
                    ? "bg-neutral-700 text-white"
                    : "text-neutral-600 hover:text-neutral-900"
                }`}
              >
                {cat === "all" ? "All" : cat}
              </button>
            ))}
          </div>
          <button
            type="button"
            data-testid="memory-filter-pinned"
            onClick={() => setPinnedOnly((v) => !v)}
            className={`inline-flex h-8 items-center gap-1 rounded-full border-0 px-3 text-[11px] font-medium transition-colors cursor-pointer ${
              pinnedOnly
                ? "bg-neutral-700 text-white"
                : "bg-neutral-100 text-neutral-600 hover:text-neutral-900"
            }`}
          >
            <Pin size={11} />
            <span>Pinned only</span>
          </button>
          <select
            aria-label="Filter memories by source"
            data-testid="memory-filter-source"
            value={sourceFilter}
            onChange={(e) =>
              setSourceFilter(e.target.value as "all" | "manual" | "auto" | "tool" | "import")
            }
            className="h-8 rounded-full bg-neutral-100 px-3 text-[11px] font-medium text-neutral-700 outline-none border-0"
          >
            <option value="all">All sources</option>
            <option value="manual">Manual</option>
            <option value="auto">Auto</option>
            <option value="tool">Tool</option>
            <option value="import">Import</option>
          </select>
          {tagFilter && (
            <button
              type="button"
              data-testid="memory-active-tag-filter"
              onClick={() => setTagFilter(null)}
              className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-neutral-700 px-3 text-[11px] font-medium text-white hover:bg-neutral-800 cursor-pointer"
            >
              <span>#{tagFilter}</span>
              <X size={11} />
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExport("json")}
            className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-neutral-100 px-3 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200 cursor-pointer"
          >
            <Download size={12} />
            <span>Export JSON</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExport("markdown")}
            className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-neutral-100 px-3 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200 cursor-pointer"
          >
            <Download size={12} />
            <span>Export MD</span>
          </button>
          <button
            type="button"
            data-testid="memory-export-filtered-md"
            onClick={() => void handleExportFiltered("markdown")}
            className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-neutral-100 px-3 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200 cursor-pointer"
            title="Export only currently filtered memories as Markdown"
          >
            <Download size={12} />
            <span>Filtered MD</span>
          </button>
          <button
            type="button"
            data-testid="memory-export-filtered-json"
            onClick={() => void handleExportFiltered("json")}
            className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-neutral-100 px-3 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200 cursor-pointer"
            title="Export only currently filtered memories as JSON"
          >
            <Download size={12} />
            <span>Filtered JSON</span>
          </button>
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-neutral-100 px-3 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200 cursor-pointer"
          >
            <Upload size={12} />
            <span>Import JSON</span>
          </button>
          <button
            type="button"
            data-testid="memory-trash-toggle"
            onClick={() => {
              const next = !trashOpen;
              setTrashOpen(next);
              if (next) void loadTrash();
            }}
            className={`inline-flex h-8 items-center gap-1 rounded-full border-0 px-3 text-[11px] font-medium cursor-pointer ${
              trashOpen
                ? "bg-neutral-700 text-white"
                : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200"
            }`}
          >
            <Trash2 size={12} />
            <span>Trash</span>
          </button>
          <button
            type="button"
            onClick={() => void handleClearAutoMemories()}
            className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-neutral-100 px-3 text-[11px] font-medium text-neutral-700 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
          >
            <Trash2 size={12} />
            <span>Clear auto</span>
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
          <div className="relative flex items-center">
            <Search size={13} className="absolute left-2.5 text-neutral-400 pointer-events-none" />
            <input
              type="search"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Hybrid semantic + BM25 search..."
              aria-label="Search memories"
              className="h-8 w-56 rounded-xl bg-neutral-100 pl-8 pr-3 text-[12px] text-neutral-900 placeholder:text-neutral-400 outline-none border-0"
            />
          </div>
        </div>
      </div>

      {/* Live Prompt Injection Preview */}
      <div
        data-testid="memory-injection-preview"
        className="rounded-2xl border border-neutral-200/70 bg-white p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Eye size={14} className="text-neutral-600" />
            <div>
              <h3 className="m-0 text-[12.5px] font-medium text-neutral-900">
                Live Prompt Injection Preview
              </h3>
              <p className="m-0 text-[11px] text-neutral-500">
                Test any sample prompt to see the exact memories and context block Sara injects.
              </p>
            </div>
          </div>
          {injectionPreview && (
            <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[10.5px] font-mono text-neutral-600">
              {injectionPreview.matchedCount}/{injectionPreview.totalMemories} memories ·{" "}
              {injectionPreview.injectedChars}/{injectionPreview.maxChars} chars
            </span>
          )}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPreviewLoading(true);
            setError(null);
            void authenticatedChatFetch("/api/chat/memories/preview", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ query: previewQuery.trim(), limit: 10 }),
            })
              .then(async (res) => {
                const body = (await res.json().catch(() => ({}))) as {
                  error?: string;
                  query?: string;
                  matchedCount?: number;
                  totalMemories?: number;
                  injectedChars?: number;
                  maxChars?: number;
                  memories?: MemoryItem[];
                  promptBlock?: string;
                };
                if (!res.ok) throw new Error(body.error || "Could not preview memory injection.");
                setInjectionPreview({
                  query: body.query ?? "",
                  matchedCount: body.matchedCount ?? 0,
                  totalMemories: body.totalMemories ?? 0,
                  injectedChars: body.injectedChars ?? 0,
                  maxChars: body.maxChars ?? 2000,
                  memories: Array.isArray(body.memories) ? body.memories : [],
                  promptBlock: body.promptBlock ?? "",
                });
              })
              .catch((err) =>
                setError(err instanceof Error ? err.message : "Could not preview memory injection.")
              )
              .finally(() => setPreviewLoading(false));
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <input
            type="text"
            data-testid="memory-preview-query"
            value={previewQuery}
            onChange={(e) => setPreviewQuery(e.target.value)}
            placeholder="Enter a test prompt (or leave blank for default pinned/recent context)..."
            className="h-8 flex-1 min-w-[220px] rounded-xl bg-neutral-100 px-3 text-[12px] text-neutral-900 placeholder:text-neutral-400 outline-none border-0"
          />
          <button
            type="submit"
            data-testid="memory-preview-submit"
            disabled={previewLoading}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border-0 bg-neutral-700 px-3.5 text-[11.5px] font-medium text-white hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
          >
            <Eye size={12} />
            <span>{previewLoading ? "Previewing..." : "Preview Injection"}</span>
          </button>
          {injectionPreview && (
            <button
              type="button"
              onClick={() => setInjectionPreview(null)}
              className="inline-flex h-8 items-center rounded-full border-0 bg-neutral-100 px-3 text-[11px] text-neutral-600 hover:bg-neutral-200 cursor-pointer"
            >
              Clear
            </button>
          )}
        </form>
        {injectionPreview && (
          <div className="space-y-2 pt-1">
            {injectionPreview.memories.length === 0 ? (
              <p className="m-0 text-[11.5px] text-neutral-500">
                No memories would be injected for this prompt.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {injectionPreview.memories.map((m) => (
                    <span
                      key={m.id}
                      className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2.5 py-0.5 text-[10.5px] text-neutral-700"
                    >
                      {m.isPinned && <Pin size={9} className="text-neutral-700" />}
                      <span className="font-mono text-neutral-500">[{m.category}]</span>
                      <span className="max-w-[220px] truncate">{m.content}</span>
                    </span>
                  ))}
                </div>
                <pre
                  data-testid="memory-preview-block"
                  className="m-0 max-h-48 overflow-auto rounded-xl bg-neutral-50 border border-neutral-200/70 p-3 text-[11px] font-mono text-neutral-700 whitespace-pre-wrap"
                >
                  {injectionPreview.promptBlock}
                </pre>
              </>
            )}
          </div>
        )}
      </div>

      {duplicates.length > 0 && (
        <div
          role="status"
          data-testid="memory-duplicates-banner"
          className="rounded-2xl border border-neutral-200/60 bg-neutral-50/80 px-4 py-3 text-[12px] text-neutral-800 flex flex-col gap-2"
        >
          <div className="font-medium">
            {duplicates.length} near-duplicate memor{duplicates.length === 1 ? "y" : "ies"} detected
            — merge to combine tags:
          </div>
          {duplicates.slice(0, 3).map((d) => {
            const memA = memories.find((m) => m.id === d.memoryAId);
            const memB = memories.find((m) => m.id === d.memoryBId);
            if (!memA || !memB) return null;
            const busyA = mergingDupKey === `${memA.id}:${memB.id}`;
            const busyB = mergingDupKey === `${memB.id}:${memA.id}`;
            return (
              <div
                key={`${d.memoryAId}-${d.memoryBId}`}
                className="flex flex-col gap-1.5 rounded-lg bg-white/80 p-2.5 text-[11.5px] text-neutral-800"
              >
                <div className="text-[11px] text-neutral-600">{d.reason}</div>
                <div className="grid gap-1 sm:grid-cols-2">
                  <div className="truncate">
                    <strong>A:</strong> {memA.content}
                  </div>
                  <div className="truncate">
                    <strong>B:</strong> {memB.content}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busyA || busyB}
                    onClick={() => void handleMergeDuplicate(memA.id, memB.id)}
                    className="rounded-full border-0 bg-neutral-700 px-2.5 py-1 text-[10.5px] font-medium text-white hover:bg-neutral-800 cursor-pointer disabled:opacity-50"
                  >
                    {busyA ? "Merging..." : "Merge (Keep A)"}
                  </button>
                  <button
                    type="button"
                    disabled={busyA || busyB}
                    onClick={() => void handleMergeDuplicate(memB.id, memA.id)}
                    className="rounded-full border-0 bg-neutral-100 px-2.5 py-1 text-[10.5px] font-medium text-neutral-800 hover:bg-neutral-200 cursor-pointer disabled:opacity-50"
                  >
                    {busyB ? "Merging..." : "Merge (Keep B)"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {conflicts.length > 0 && (
        <div
          role="status"
          className="rounded-2xl border border-neutral-200/70 bg-neutral-50/80 px-4 py-3 text-[12px] text-neutral-800 flex flex-col gap-2"
        >
          <div className="flex items-center gap-1.5 font-medium text-neutral-900">
            <AlertTriangle size={14} className="shrink-0 text-neutral-500" />
            <span>
              {conflicts.length} potential memory conflict{conflicts.length === 1 ? "" : "s"}{" "}
              detected — resolve directly below:
            </span>
          </div>
          {conflicts.slice(0, 3).map((c) => {
            const memA = memories.find((m) => m.id === c.memoryAId);
            const memB = memories.find((m) => m.id === c.memoryBId);
            return (
              <div
                key={`${c.memoryAId}-${c.memoryBId}`}
                className="rounded-xl border border-neutral-200/60 bg-white px-3 py-2 text-[11.5px] text-neutral-800 flex flex-col gap-1.5"
              >
                <div className="font-medium text-neutral-700">{c.reason}</div>
                {memA && memB && (
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-neutral-50/90 px-2.5 py-1.5">
                      <span className="truncate" title={memA.content}>
                        A: {memA.content}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleResolveConflict(memA.id, memB.id)}
                        className="shrink-0 rounded-full border-0 bg-neutral-700 px-2.5 py-0.5 text-[10.5px] font-medium text-white hover:bg-neutral-800 cursor-pointer"
                      >
                        Keep A
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-neutral-50/90 px-2.5 py-1.5">
                      <span className="truncate" title={memB.content}>
                        B: {memB.content}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleResolveConflict(memB.id, memA.id)}
                        className="shrink-0 rounded-full border-0 bg-neutral-700 px-2.5 py-0.5 text-[10.5px] font-medium text-white hover:bg-neutral-800 cursor-pointer"
                      >
                        Keep B
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {pendingImport && (
        <div
          role="region"
          aria-label="Import dry-run preview"
          className="rounded-2xl border border-neutral-200/60 bg-neutral-50/80 px-4 py-3 text-[12px] text-neutral-900 flex flex-col gap-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">
              Dry-run preview for <span className="font-mono">{pendingImport.fileName}</span> (no
              changes saved yet)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={confirmingImport}
                onClick={() => void handleConfirmImport()}
                className="rounded-full border-0 bg-neutral-700 px-3 py-1 text-[11px] font-medium text-white hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
              >
                {confirmingImport ? "Importing..." : "Confirm Import"}
              </button>
              <button
                type="button"
                onClick={() => setPendingImport(null)}
                className="rounded-full border-0 bg-white px-3 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-100 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-3 text-[11.5px] text-neutral-600 tabular-nums">
            <span>
              Memories: <strong>+{pendingImport.preview.memories.toAdd}</strong> new ·{" "}
              <strong>~{pendingImport.preview.memories.toUpdate}</strong> update ·{" "}
              {pendingImport.preview.memories.skipped} skipped
            </span>
            <span>
              Custom workflows: <strong>+{pendingImport.preview.customWorkflows.toAdd}</strong> new
              · <strong>~{pendingImport.preview.customWorkflows.toUpdate}</strong> update ·{" "}
              {pendingImport.preview.customWorkflows.skipped} skipped
            </span>
            {pendingImport.preview.willRestoreSettings && <span>Restores memory settings</span>}
            {pendingImport.preview.willRestoreBudget && <span>Restores BYOK budget settings</span>}
          </div>
        </div>
      )}

      {trashOpen && (
        <div
          data-testid="memory-trash-panel"
          className="rounded-2xl border border-neutral-200/60 bg-white p-4 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-medium text-neutral-900">
              Recently Deleted (<span className="tabular-nums">{trashItems.length}</span>)
            </span>
            <div className="flex items-center gap-1.5">
              {trashItems.length > 0 && (
                <button
                  type="button"
                  data-testid="memory-empty-trash"
                  onClick={() => void handleEmptyTrash()}
                  className="rounded-full border-0 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
                >
                  Empty Trash
                </button>
              )}
              <button
                type="button"
                onClick={() => setTrashOpen(false)}
                className="rounded-full border-0 bg-neutral-100 px-2.5 py-1 text-[11px] text-neutral-600 hover:bg-neutral-200 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
          {loadingTrash ? (
            <p className="m-0 text-[11.5px] text-neutral-500">Loading deleted memories...</p>
          ) : trashItems.length === 0 ? (
            <p className="m-0 text-[11.5px] text-neutral-500">Trash is empty.</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {trashItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-neutral-50 px-3 py-2 text-[12px]"
                >
                  <div className="min-w-0">
                    <div className="truncate text-neutral-800">{item.content}</div>
                    <div className="text-[10.5px] text-neutral-400 capitalize tabular-nums">
                      {item.category} · deleted {new Date(item.deletedAt).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid={`memory-trash-restore-${item.id}`}
                    onClick={() => void handleRestoreFromTrash(item.id)}
                    className="shrink-0 rounded-full border-0 bg-neutral-700 px-2.5 py-1 text-[10.5px] font-medium text-white hover:bg-neutral-800 cursor-pointer"
                  >
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {lastDeleted && (
        <div
          role="status"
          data-testid="memory-undo-delete-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-neutral-200/60 bg-neutral-50 px-4 py-2.5 text-[12px] text-neutral-800"
        >
          <span className="truncate">
            Deleted: <strong>{lastDeleted.content}</strong>
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="memory-undo-delete-btn"
              disabled={restoringDeleted}
              onClick={() => void handleRestoreDeleted()}
              className="rounded-full border-0 bg-neutral-700 px-3 py-1 text-[11px] font-medium text-white hover:bg-neutral-800 cursor-pointer disabled:opacity-50"
            >
              {restoringDeleted ? "Restoring..." : "Undo"}
            </button>
            <button
              type="button"
              onClick={() => setLastDeleted(null)}
              className="rounded-full border-0 bg-white px-2.5 py-1 text-[11px] text-neutral-600 hover:bg-neutral-200 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {backupNotice && (
        <div
          role="status"
          className="rounded-2xl border border-neutral-200/70 bg-neutral-50/80 px-4 py-2.5 text-[12.5px] text-neutral-800"
        >
          {backupNotice}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200/60 bg-rose-50/60 px-4 py-2.5 text-[12.5px] text-rose-700"
        >
          {error}
        </div>
      )}

      {/* Bulk Selection Action Bar */}
      {selectedIds.size > 0 && (
        <div
          data-testid="memory-bulk-bar"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-neutral-200/60 bg-neutral-50 px-4 py-2.5 text-[11.5px]"
        >
          <div className="flex items-center gap-2">
            <span className="font-medium text-neutral-900">{selectedIds.size} selected</span>
            <button
              type="button"
              onClick={selectAllVisible}
              className="rounded-full border-0 bg-white px-2.5 py-1 text-[11px] text-neutral-700 hover:bg-neutral-200 cursor-pointer"
            >
              Select all ({filtered.length})
            </button>
            <button
              type="button"
              onClick={clearSelection}
              className="rounded-full border-0 bg-transparent px-2 py-1 text-[11px] text-neutral-500 hover:text-neutral-900 cursor-pointer"
            >
              Clear
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="memory-bulk-pin"
              disabled={bulkBusy}
              onClick={() => void handleBulkAction("pin")}
              className="rounded-full border-0 bg-white px-2.5 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
            >
              Pin
            </button>
            <button
              type="button"
              data-testid="memory-bulk-unpin"
              disabled={bulkBusy}
              onClick={() => void handleBulkAction("unpin")}
              className="rounded-full border-0 bg-white px-2.5 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
            >
              Unpin
            </button>
            <select
              aria-label="Bulk recategorize target"
              data-testid="memory-bulk-category"
              value={bulkCategory}
              onChange={(e) => setBulkCategory(e.target.value as MemoryCategory)}
              className="h-7 rounded-full bg-white px-2.5 text-[11px] text-neutral-700 outline-none border-0"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <button
              type="button"
              data-testid="memory-bulk-recategorize"
              disabled={bulkBusy}
              onClick={() => void handleBulkAction("recategorize")}
              className="rounded-full border-0 bg-neutral-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
            >
              Move
            </button>
            <button
              type="button"
              data-testid="memory-bulk-delete"
              disabled={bulkBusy}
              onClick={() => void handleBulkAction("delete")}
              className="rounded-full border-0 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-800 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
            >
              Delete
            </button>
          </div>
        </div>
      )}

      {/* Memory List */}
      {loading ? (
        <div className="rounded-2xl bg-neutral-50/70 p-8 text-center text-[12.5px] text-neutral-500">
          Loading saved memories...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-3xl bg-neutral-50/60 p-10 text-center">
          <Brain size={22} className="mx-auto mb-2 text-neutral-400" />
          <p className="text-[13px] text-neutral-600">
            {effectiveQuery
              ? `No memories matched "${effectiveQuery}".`
              : "No saved memories yet. Add one above or ask Sara to remember a preference in chat."}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {filtered.map((mem) => {
            const isEditing = editingId === mem.id;
            return (
              <section key={mem.id} className="rounded-2xl bg-white px-4 py-3.5 sm:px-5">
                {isEditing ? (
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <select
                        value={editCategory}
                        onChange={(e) => setEditCategory(e.target.value as MemoryCategory)}
                        className="h-8 rounded-lg bg-neutral-100 px-2.5 text-[12px] text-neutral-800 outline-none border-0"
                      >
                        {CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleSaveEdit(mem.id)}
                          disabled={saving || !editContent.trim()}
                          className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-neutral-700 px-3 text-[11.5px] font-medium text-white hover:bg-neutral-800 cursor-pointer"
                        >
                          <Check size={12} />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-neutral-100 px-3 text-[11.5px] text-neutral-600 hover:bg-neutral-200 cursor-pointer"
                        >
                          <X size={12} />
                          <span>Cancel</span>
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="w-full rounded-xl bg-neutral-100 px-3 py-2 text-[12.5px] text-neutral-900 outline-none border-0 resize-none"
                    />
                    <input
                      type="text"
                      value={editTags}
                      onChange={(e) => setEditTags(e.target.value)}
                      placeholder="Tags (comma-separated)"
                      className="h-8 rounded-xl bg-neutral-100 px-3 text-[12px] text-neutral-800 outline-none border-0"
                    />
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-4">
                    <input
                      type="checkbox"
                      data-testid="memory-select-checkbox"
                      aria-label={`Select memory ${mem.id}`}
                      checked={selectedIds.has(mem.id)}
                      onChange={() => toggleSelect(mem.id)}
                      className="mt-1 h-4 w-4 shrink-0 rounded accent-neutral-800 cursor-pointer"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[10.5px] font-medium text-neutral-700">
                          {mem.category}
                        </span>
                        {mem.isPinned && (
                          <span className="rounded-full bg-neutral-200/80 px-2 py-0.5 text-[10px] font-medium text-neutral-800">
                            Pinned
                          </span>
                        )}
                        {mem.source && mem.source !== "manual" && (
                          <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-600 capitalize">
                            {mem.source}
                          </span>
                        )}
                        {conflictingIds.has(mem.id) && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-neutral-200/70 bg-neutral-50 px-2 py-0.5 text-[10px] font-medium text-neutral-700">
                            <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                            Conflict
                          </span>
                        )}
                        {mem.tags.map((tag) => {
                          const isActiveTag =
                            tagFilter !== null && tagFilter.toLowerCase() === tag.toLowerCase();
                          return (
                            <button
                              key={tag}
                              type="button"
                              data-testid={`memory-tag-${tag}`}
                              onClick={() => setTagFilter(isActiveTag ? null : tag)}
                              className={`rounded-full border-0 px-2 py-0.5 text-[10.5px] cursor-pointer transition-colors ${
                                isActiveTag
                                  ? "bg-neutral-700 text-white font-medium"
                                  : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200 hover:text-neutral-900"
                              }`}
                            >
                              #{tag}
                            </button>
                          );
                        })}
                        {typeof mem.semanticScore === "number" && effectiveQuery && (
                          <span className="text-[10px] font-mono text-neutral-400">
                            RRF {mem.score?.toFixed(4)} · sem {mem.semanticScore.toFixed(2)}
                          </span>
                        )}
                      </div>
                      <p className="m-0 text-[13px] leading-relaxed text-neutral-800">
                        {mem.content}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        title={mem.isPinned ? "Unpin memory" : "Pin memory"}
                        onClick={() => void handleTogglePin(mem)}
                        className={`flex h-8 w-8 items-center justify-center rounded-lg border-0 bg-transparent cursor-pointer ${
                          mem.isPinned
                            ? "text-neutral-800 hover:bg-neutral-100"
                            : "text-neutral-400 hover:bg-neutral-100 hover:text-neutral-800"
                        }`}
                      >
                        <Pin size={13} />
                      </button>
                      <button
                        type="button"
                        title="Edit memory"
                        onClick={() => {
                          setEditingId(mem.id);
                          setEditContent(mem.content);
                          setEditCategory(mem.category);
                          setEditTags(mem.tags.join(", "));
                        }}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border-0 bg-transparent text-neutral-400 hover:bg-neutral-100 hover:text-neutral-800 cursor-pointer"
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        title="Delete memory"
                        onClick={() => void handleDelete(mem.id)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border-0 bg-transparent text-neutral-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
