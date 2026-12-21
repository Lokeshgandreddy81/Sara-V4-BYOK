import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Brain,
  Check,
  ChevronDown,
  Download,
  Eye,
  KeyRound,
  MoreHorizontal,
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

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: "Preference",
  fact: "Fact",
  project: "Project",
  workflow: "Workflow",
  general: "General",
};

const SOURCE_OPTIONS: ReadonlyArray<{
  value: "all" | "manual" | "auto" | "tool" | "import";
  label: string;
}> = [
  { value: "all", label: "All sources" },
  { value: "manual", label: "Manual" },
  { value: "auto", label: "Auto-captured" },
  { value: "tool", label: "Tool" },
  { value: "import", label: "Imported" },
];

const STARTER_MEMORIES: ReadonlyArray<{
  category: MemoryCategory;
  content: string;
  tags: string;
  label: string;
}> = [
  {
    label: "Concise replies",
    category: "preference",
    content: "Keep responses concise with clear bullet points and lead with the answer.",
    tags: "style, formatting",
  },
  {
    label: "Strict TypeScript",
    category: "project",
    content: "Always use strict TypeScript with explicit types and no unnecessary `any`.",
    tags: "typescript, code-style",
  },
  {
    label: "Confirm destructive steps",
    category: "workflow",
    content: "Ask for confirmation before destructive commands, deletes, or force pushes.",
    tags: "safety, git",
  },
];

interface DropdownOption<T extends string> {
  value: T;
  label: string;
}

interface DropdownSelectProps<T extends string> {
  value: T;
  options: ReadonlyArray<DropdownOption<T>>;
  onChange: (value: T) => void;
  ariaLabel: string;
  dataTestId?: string;
  size?: "sm" | "md";
  align?: "left" | "right";
  className?: string;
}

function DropdownSelect<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  dataTestId,
  size = "md",
  align = "right",
  className = "",
}: DropdownSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const selected = options.find((opt) => opt.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const heightCls = size === "sm" ? "h-7 px-2.5 text-[11px]" : "h-8 px-3 text-[12px]";

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        data-testid={dataTestId}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex ${heightCls} items-center justify-between gap-2 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#f7f7f8)] font-medium text-[var(--text-strong,#171717)] transition-colors hover:bg-[var(--surface-inset,#efefef)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400/50 cursor-pointer whitespace-nowrap`}
      >
        <span>{selected?.label ?? value}</span>
        <ChevronDown
          size={13}
          strokeWidth={1.75}
          className={`text-[var(--text-muted,#737373)] transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute top-[calc(100%+6px)] z-50 min-w-[160px] rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] p-1 shadow-[0_8px_28px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.06)] ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`flex h-8 w-full items-center justify-between gap-2 rounded-lg border-0 px-2.5 text-left text-[12px] transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-[var(--surface-inset,#f0f0f0)] font-medium text-[var(--text-strong,#171717)]"
                    : "bg-transparent font-normal text-[var(--text-weak,#525252)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#171717)]"
                }`}
              >
                <span>{opt.label}</span>
                {isSelected && (
                  <Check
                    size={13}
                    strokeWidth={2}
                    className="shrink-0 text-[var(--text-strong,#171717)]"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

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
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const actionsMenuRef = useRef<HTMLDivElement | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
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

  useEffect(() => {
    if (!actionsMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(event.target as Node)) {
        setActionsMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
        setActionsMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [actionsMenuOpen]);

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
    setActionsMenuOpen(false);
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

  const categoryOptions = useMemo(
    () => CATEGORIES.map((cat) => ({ value: cat, label: CATEGORY_LABELS[cat] })),
    []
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
              : `Moved ${count} memor${count === 1 ? "y" : "ies"} to ${CATEGORY_LABELS[bulkCategory]}.`;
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
    setActionsMenuOpen(false);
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
    setActionsMenuOpen(false);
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
      <div className="mx-auto mt-8 flex w-full max-w-4xl flex-col items-center justify-center rounded-3xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#f7f7f8)] p-12 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--surface-inset,#ececec)] text-[var(--text-weak,#525252)]">
          <KeyRound size={22} strokeWidth={1.6} />
        </div>
        <h2 className="m-0 font-serif text-[21px] font-normal text-[var(--text-strong,#171717)]">
          Sign in to manage persistent memories
        </h2>
        <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-[var(--text-muted,#737373)]">
          Inspect, search, edit, and delete what Sara remembers across your conversations and
          projects.
        </p>
        <button
          type="button"
          onClick={onSignIn}
          className="mt-5 cursor-pointer rounded-full border-0 bg-[var(--text-strong,#171717)] px-5 py-2 text-[12px] font-medium text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-90"
        >
          Sign in
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto mt-6 flex w-full max-w-5xl flex-col gap-5">
      {/* Hidden file input for backup import */}
      <input
        ref={importInputRef}
        type="file"
        accept="application/json,.json"
        onChange={(e) => void handleImportFile(e)}
        className="hidden"
      />

      {/* Composer Card */}
      <form
        onSubmit={(e) => void handleAdd(e)}
        className="rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] p-4 sm:p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] flex flex-col gap-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--text-strong,#171717)]">
            <Brain size={15} strokeWidth={1.75} className="text-[var(--text-muted,#737373)]" />
            <span>Add a memory</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoCaptureEnabled}
            disabled={savingSettings}
            onClick={() => void handleToggleAutoCapture(!autoCaptureEnabled)}
            className="inline-flex items-center gap-2.5 border-0 bg-transparent p-0 text-[12px] text-[var(--text-weak,#525252)] cursor-pointer disabled:opacity-50"
          >
            <span>Auto-capture from chat</span>
            <span
              aria-hidden="true"
              className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full transition-colors ${
                autoCaptureEnabled
                  ? "bg-[var(--text-strong,#171717)]"
                  : "bg-[var(--border-weak,rgba(0,0,0,0.16))]"
              }`}
            >
              <span
                className={`inline-block h-[14px] w-[14px] rounded-full bg-[var(--surface-base,#ffffff)] shadow-xs transition-transform ${
                  autoCaptureEnabled ? "translate-x-[16px]" : "translate-x-[2px]"
                }`}
              />
            </span>
          </button>
        </div>

        <textarea
          rows={2}
          value={newContent}
          onChange={(e) => setNewContent(e.target.value)}
          placeholder="e.g. Always format daily briefings with concise bullets and highlight blockers first."
          className="w-full resize-none rounded-xl border border-transparent bg-[var(--surface-raised,#f5f5f5)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--text-strong,#171717)] placeholder:text-[var(--text-muted,#8a8a8a)] outline-none transition-colors focus:border-[var(--border-weak,rgba(0,0,0,0.16))] focus:bg-[var(--surface-base,#ffffff)]"
        />

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={newTags}
            onChange={(e) => setNewTags(e.target.value)}
            placeholder="Tags (comma-separated, optional)"
            className="h-8 flex-1 min-w-[180px] rounded-full border border-transparent bg-[var(--surface-raised,#f5f5f5)] px-3.5 text-[12px] text-[var(--text-strong,#171717)] placeholder:text-[var(--text-muted,#8a8a8a)] outline-none transition-colors focus:border-[var(--border-weak,rgba(0,0,0,0.16))] focus:bg-[var(--surface-base,#ffffff)]"
          />
          <DropdownSelect
            ariaLabel="Memory category"
            value={newCategory}
            options={categoryOptions}
            onChange={setNewCategory}
            align="right"
          />
          <button
            type="submit"
            disabled={saving || !newContent.trim()}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border-0 bg-[var(--text-strong,#171717)] px-4 text-[12px] font-medium text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-90 disabled:opacity-35 cursor-pointer"
          >
            <Plus size={13} strokeWidth={2} />
            <span>{saving ? "Saving..." : "Save memory"}</span>
          </button>
        </div>
      </form>

      {/* Search & Filter Controls */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search
              size={14}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted,#8a8a8a)]"
            />
            <input
              type="search"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Search memories by keyword, concept, or #tag..."
              aria-label="Search memories"
              className="h-9 w-full rounded-full border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#f7f7f8)] pl-9 pr-4 text-[12.5px] text-[var(--text-strong,#171717)] placeholder:text-[var(--text-muted,#8a8a8a)] outline-none transition-colors focus:bg-[var(--surface-base,#ffffff)] focus:border-[var(--border-weak,rgba(0,0,0,0.2))]"
            />
          </div>

          <DropdownSelect
            ariaLabel="Filter memories by source"
            dataTestId="memory-filter-source"
            value={sourceFilter}
            options={SOURCE_OPTIONS}
            onChange={setSourceFilter}
            align="right"
          />

          <button
            type="button"
            data-testid="memory-trash-toggle"
            onClick={() => {
              const next = !trashOpen;
              setTrashOpen(next);
              if (next) void loadTrash();
            }}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors cursor-pointer ${
              trashOpen
                ? "border-transparent bg-[var(--text-strong,#171717)] text-[var(--surface-base,#ffffff)]"
                : "border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#f7f7f8)] text-[var(--text-weak,#525252)] hover:bg-[var(--surface-inset,#efefef)] hover:text-[var(--text-strong,#171717)]"
            }`}
          >
            <Trash2 size={12.5} strokeWidth={1.75} />
            <span>Trash</span>
          </button>

          <div ref={actionsMenuRef} className="relative">
            <button
              type="button"
              aria-label="More memory actions"
              aria-haspopup="menu"
              aria-expanded={actionsMenuOpen}
              onClick={() => setActionsMenuOpen((prev) => !prev)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#f7f7f8)] text-[var(--text-weak,#525252)] transition-colors hover:bg-[var(--surface-inset,#efefef)] hover:text-[var(--text-strong,#171717)] cursor-pointer"
            >
              <MoreHorizontal size={14} strokeWidth={1.75} />
            </button>
            {actionsMenuOpen && (
              <div
                role="menu"
                aria-label="Memory backup and cleanup actions"
                className="absolute right-0 top-[calc(100%+6px)] z-50 w-56 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] p-1 shadow-[0_8px_28px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.06)]"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleExport("json")}
                  className="flex h-8 w-full items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 text-left text-[12px] text-[var(--text-weak,#525252)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#171717)] cursor-pointer"
                >
                  <Download
                    size={13}
                    strokeWidth={1.75}
                    className="text-[var(--text-muted,#737373)]"
                  />
                  <span>Export backup (JSON)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleExport("markdown")}
                  className="flex h-8 w-full items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 text-left text-[12px] text-[var(--text-weak,#525252)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#171717)] cursor-pointer"
                >
                  <Download
                    size={13}
                    strokeWidth={1.75}
                    className="text-[var(--text-muted,#737373)]"
                  />
                  <span>Export backup (Markdown)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="memory-export-filtered-json"
                  onClick={() => void handleExportFiltered("json")}
                  className="flex h-8 w-full items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 text-left text-[12px] text-[var(--text-weak,#525252)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#171717)] cursor-pointer"
                >
                  <Download
                    size={13}
                    strokeWidth={1.75}
                    className="text-[var(--text-muted,#737373)]"
                  />
                  <span>Export filtered (JSON)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="memory-export-filtered-md"
                  onClick={() => void handleExportFiltered("markdown")}
                  className="flex h-8 w-full items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 text-left text-[12px] text-[var(--text-weak,#525252)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#171717)] cursor-pointer"
                >
                  <Download
                    size={13}
                    strokeWidth={1.75}
                    className="text-[var(--text-muted,#737373)]"
                  />
                  <span>Export filtered (MD)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setActionsMenuOpen(false);
                    importInputRef.current?.click();
                  }}
                  className="flex h-8 w-full items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 text-left text-[12px] text-[var(--text-weak,#525252)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#171717)] cursor-pointer"
                >
                  <Upload
                    size={13}
                    strokeWidth={1.75}
                    className="text-[var(--text-muted,#737373)]"
                  />
                  <span>Import backup (JSON)</span>
                </button>
                <div className="my-1 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleClearAutoMemories()}
                  className="flex h-8 w-full items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 text-left text-[12px] text-rose-700 hover:bg-rose-500/10 cursor-pointer"
                >
                  <Trash2 size={13} strokeWidth={1.75} />
                  <span>Clear auto-captured</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Category Pills Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex flex-wrap items-center gap-0.5 rounded-full bg-[var(--surface-raised,#f3f3f4)] p-0.5">
              {(["all", ...CATEGORIES] as const).map((cat) => {
                const isActive = categoryFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`rounded-full border-0 px-3 py-1 text-[11.5px] font-medium transition-colors cursor-pointer ${
                      isActive
                        ? "bg-[var(--text-strong,#171717)] text-[var(--surface-base,#ffffff)]"
                        : "bg-transparent text-[var(--text-weak,#525252)] hover:text-[var(--text-strong,#171717)]"
                    }`}
                  >
                    {cat === "all" ? "All" : CATEGORY_LABELS[cat]}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              data-testid="memory-filter-pinned"
              onClick={() => setPinnedOnly((v) => !v)}
              className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
                pinnedOnly
                  ? "border-transparent bg-[var(--text-strong,#171717)] text-[var(--surface-base,#ffffff)]"
                  : "border-[var(--border-weak,rgba(0,0,0,0.08))] bg-transparent text-[var(--text-weak,#525252)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#171717)]"
              }`}
            >
              <Pin size={11} strokeWidth={1.75} />
              <span>Pinned</span>
            </button>

            {tagFilter && (
              <button
                type="button"
                data-testid="memory-active-tag-filter"
                onClick={() => setTagFilter(null)}
                className="inline-flex h-7 items-center gap-1 rounded-full border-0 bg-[var(--text-strong,#171717)] px-2.5 text-[11.5px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90 cursor-pointer"
              >
                <span>#{tagFilter}</span>
                <X size={11} />
              </button>
            )}
          </div>

          <span className="text-[11.5px] tabular-nums text-[var(--text-muted,#737373)]">
            {filtered.length} {filtered.length === 1 ? "memory" : "memories"}
          </span>
        </div>
      </div>

      {/* Collapsible Live Prompt Injection Preview */}
      <div
        data-testid="memory-injection-preview"
        className="rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] overflow-hidden"
      >
        <button
          type="button"
          onClick={() => setPreviewOpen((prev) => !prev)}
          aria-expanded={previewOpen}
          className="flex w-full items-center justify-between gap-3 border-0 bg-transparent px-4 py-3 text-left transition-colors hover:bg-[var(--surface-raised,#f7f7f8)] cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Eye
              size={14}
              strokeWidth={1.75}
              className="shrink-0 text-[var(--text-muted,#737373)]"
            />
            <div className="min-w-0">
              <span className="text-[12.5px] font-medium text-[var(--text-strong,#171717)]">
                Test prompt injection
              </span>
              <span className="ml-2 hidden text-[11.5px] text-[var(--text-muted,#737373)] sm:inline">
                Inspect the exact context block Sara injects for any prompt
              </span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {injectionPreview && (
              <span className="rounded-full bg-[var(--surface-inset,#efefef)] px-2 py-0.5 text-[10.5px] font-mono tabular-nums text-[var(--text-weak,#525252)]">
                {injectionPreview.matchedCount}/{injectionPreview.totalMemories} ·{" "}
                {injectionPreview.injectedChars} chars
              </span>
            )}
            <ChevronDown
              size={14}
              className={`text-[var(--text-muted,#737373)] transition-transform duration-150 ${
                previewOpen ? "rotate-180" : ""
              }`}
            />
          </div>
        </button>

        {previewOpen && (
          <div className="border-t border-[var(--border-weak,rgba(0,0,0,0.06))] px-4 py-3.5 space-y-3">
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
                    if (!res.ok)
                      throw new Error(body.error || "Could not preview memory injection.");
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
                    setError(
                      err instanceof Error ? err.message : "Could not preview memory injection."
                    )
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
                placeholder="Enter a test prompt (or leave blank for default context)..."
                className="h-8 flex-1 min-w-[200px] rounded-full border border-transparent bg-[var(--surface-raised,#f5f5f5)] px-3.5 text-[12px] text-[var(--text-strong,#171717)] placeholder:text-[var(--text-muted,#8a8a8a)] outline-none focus:border-[var(--border-weak,rgba(0,0,0,0.16))] focus:bg-[var(--surface-base,#ffffff)]"
              />
              <button
                type="submit"
                data-testid="memory-preview-submit"
                disabled={previewLoading}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border-0 bg-[var(--text-strong,#171717)] px-3.5 text-[11.5px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                <Eye size={12} />
                <span>{previewLoading ? "Previewing..." : "Preview"}</span>
              </button>
              {injectionPreview && (
                <button
                  type="button"
                  onClick={() => setInjectionPreview(null)}
                  className="inline-flex h-8 items-center rounded-full border-0 bg-[var(--surface-raised,#f5f5f5)] px-3 text-[11.5px] text-[var(--text-weak,#525252)] hover:bg-[var(--surface-inset,#ececec)] cursor-pointer"
                >
                  Clear
                </button>
              )}
            </form>

            {injectionPreview && (
              <div className="space-y-2">
                {injectionPreview.memories.length === 0 ? (
                  <p className="m-0 text-[12px] text-[var(--text-muted,#737373)]">
                    No memories would be injected for this prompt.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      {injectionPreview.memories.map((m) => (
                        <span
                          key={m.id}
                          className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-raised,#f3f3f4)] px-2.5 py-0.5 text-[10.5px] text-[var(--text-weak,#525252)]"
                        >
                          {m.isPinned && <Pin size={9} />}
                          <span className="font-mono text-[var(--text-muted,#737373)]">
                            {CATEGORY_LABELS[m.category]}
                          </span>
                          <span className="max-w-[220px] truncate">{m.content}</span>
                        </span>
                      ))}
                    </div>
                    <pre
                      data-testid="memory-preview-block"
                      className="m-0 max-h-48 overflow-auto rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.06))] bg-[var(--surface-raised,#f7f7f8)] p-3 font-mono text-[11px] text-[var(--text-weak,#525252)] whitespace-pre-wrap"
                    >
                      {injectionPreview.promptBlock}
                    </pre>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Banners */}
      {duplicates.length > 0 && (
        <div
          role="status"
          data-testid="memory-duplicates-banner"
          className="flex flex-col gap-2 rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#f7f7f8)] px-4 py-3 text-[12px] text-[var(--text-strong,#171717)]"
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
                className="flex flex-col gap-1.5 rounded-xl bg-[var(--surface-base,#ffffff)] p-2.5 text-[11.5px]"
              >
                <div className="text-[11px] text-[var(--text-muted,#737373)]">{d.reason}</div>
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
                    className="rounded-full border-0 bg-[var(--text-strong,#171717)] px-2.5 py-1 text-[10.5px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90 cursor-pointer disabled:opacity-50"
                  >
                    {busyA ? "Merging..." : "Merge (Keep A)"}
                  </button>
                  <button
                    type="button"
                    disabled={busyA || busyB}
                    onClick={() => void handleMergeDuplicate(memB.id, memA.id)}
                    className="rounded-full border-0 bg-[var(--surface-raised,#f3f3f4)] px-2.5 py-1 text-[10.5px] font-medium text-[var(--text-strong,#171717)] hover:bg-[var(--surface-inset,#e9e9ea)] cursor-pointer disabled:opacity-50"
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
          className="flex flex-col gap-2 rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#f7f7f8)] px-4 py-3 text-[12px] text-[var(--text-strong,#171717)]"
        >
          <div className="flex items-center gap-1.5 font-medium">
            <AlertTriangle size={14} className="shrink-0 text-[var(--text-muted,#737373)]" />
            <span>
              {conflicts.length} potential memory conflict{conflicts.length === 1 ? "" : "s"}{" "}
              detected — resolve below:
            </span>
          </div>
          {conflicts.slice(0, 3).map((c) => {
            const memA = memories.find((m) => m.id === c.memoryAId);
            const memB = memories.find((m) => m.id === c.memoryBId);
            return (
              <div
                key={`${c.memoryAId}-${c.memoryBId}`}
                className="flex flex-col gap-1.5 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.06))] bg-[var(--surface-base,#ffffff)] px-3 py-2 text-[11.5px]"
              >
                <div className="font-medium text-[var(--text-weak,#525252)]">{c.reason}</div>
                {memA && memB && (
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--surface-raised,#f7f7f8)] px-2.5 py-1.5">
                      <span className="truncate" title={memA.content}>
                        A: {memA.content}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleResolveConflict(memA.id, memB.id)}
                        className="shrink-0 rounded-full border-0 bg-[var(--text-strong,#171717)] px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90 cursor-pointer"
                      >
                        Keep A
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--surface-raised,#f7f7f8)] px-2.5 py-1.5">
                      <span className="truncate" title={memB.content}>
                        B: {memB.content}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleResolveConflict(memB.id, memA.id)}
                        className="shrink-0 rounded-full border-0 bg-[var(--text-strong,#171717)] px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90 cursor-pointer"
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
          className="flex flex-col gap-2 rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#f7f7f8)] px-4 py-3 text-[12px] text-[var(--text-strong,#171717)]"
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
                className="rounded-full border-0 bg-[var(--text-strong,#171717)] px-3 py-1 text-[11px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {confirmingImport ? "Importing..." : "Confirm Import"}
              </button>
              <button
                type="button"
                onClick={() => setPendingImport(null)}
                className="rounded-full border-0 bg-[var(--surface-base,#ffffff)] px-3 py-1 text-[11px] font-medium text-[var(--text-weak,#525252)] hover:bg-[var(--surface-inset,#ececec)] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-3 text-[11.5px] text-[var(--text-muted,#737373)] tabular-nums">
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
          className="rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] p-4 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-medium text-[var(--text-strong,#171717)]">
              Recently Deleted (<span className="tabular-nums">{trashItems.length}</span>)
            </span>
            <div className="flex items-center gap-1.5">
              {trashItems.length > 0 && (
                <button
                  type="button"
                  data-testid="memory-empty-trash"
                  onClick={() => void handleEmptyTrash()}
                  className="rounded-full border-0 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-500/15 cursor-pointer"
                >
                  Empty Trash
                </button>
              )}
              <button
                type="button"
                onClick={() => setTrashOpen(false)}
                className="rounded-full border-0 bg-[var(--surface-raised,#f5f5f5)] px-2.5 py-1 text-[11px] text-[var(--text-weak,#525252)] hover:bg-[var(--surface-inset,#ececec)] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
          {loadingTrash ? (
            <p className="m-0 text-[12px] text-[var(--text-muted,#737373)]">
              Loading deleted memories...
            </p>
          ) : trashItems.length === 0 ? (
            <p className="m-0 text-[12px] text-[var(--text-muted,#737373)]">Trash is empty.</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {trashItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface-raised,#f7f7f8)] px-3 py-2 text-[12px]"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[var(--text-strong,#171717)]">{item.content}</div>
                    <div className="text-[10.5px] text-[var(--text-muted,#737373)] tabular-nums">
                      {CATEGORY_LABELS[item.category]} · deleted{" "}
                      {new Date(item.deletedAt).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid={`memory-trash-restore-${item.id}`}
                    onClick={() => void handleRestoreFromTrash(item.id)}
                    className="shrink-0 rounded-full border-0 bg-[var(--text-strong,#171717)] px-2.5 py-1 text-[10.5px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90 cursor-pointer"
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
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#f7f7f8)] px-4 py-2.5 text-[12px] text-[var(--text-strong,#171717)]"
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
              className="rounded-full border-0 bg-[var(--text-strong,#171717)] px-3 py-1 text-[11px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90 cursor-pointer disabled:opacity-50"
            >
              {restoringDeleted ? "Restoring..." : "Undo"}
            </button>
            <button
              type="button"
              onClick={() => setLastDeleted(null)}
              className="rounded-full border-0 bg-[var(--surface-base,#ffffff)] px-2.5 py-1 text-[11px] text-[var(--text-weak,#525252)] hover:bg-[var(--surface-inset,#ececec)] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {backupNotice && (
        <div
          role="status"
          className="rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#f7f7f8)] px-4 py-2.5 text-[12px] text-[var(--text-strong,#171717)]"
        >
          {backupNotice}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-500/25 bg-rose-500/10 px-4 py-2.5 text-[12.5px] text-rose-700"
        >
          {error}
        </div>
      )}

      {/* Bulk Selection Action Bar */}
      {selectedIds.size > 0 && (
        <div
          data-testid="memory-bulk-bar"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#f7f7f8)] px-4 py-2.5 text-[11.5px]"
        >
          <div className="flex items-center gap-2">
            <span className="font-medium text-[var(--text-strong,#171717)] tabular-nums">
              {selectedIds.size} selected
            </span>
            <button
              type="button"
              onClick={selectAllVisible}
              className="rounded-full border-0 bg-[var(--surface-base,#ffffff)] px-2.5 py-1 text-[11px] text-[var(--text-weak,#525252)] hover:text-[var(--text-strong,#171717)] cursor-pointer"
            >
              Select all ({filtered.length})
            </button>
            <button
              type="button"
              onClick={clearSelection}
              className="rounded-full border-0 bg-transparent px-2 py-1 text-[11px] text-[var(--text-muted,#737373)] hover:text-[var(--text-strong,#171717)] cursor-pointer"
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
              className="rounded-full border-0 bg-[var(--surface-base,#ffffff)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-strong,#171717)] hover:bg-[var(--surface-inset,#ececec)] disabled:opacity-50 cursor-pointer"
            >
              Pin
            </button>
            <button
              type="button"
              data-testid="memory-bulk-unpin"
              disabled={bulkBusy}
              onClick={() => void handleBulkAction("unpin")}
              className="rounded-full border-0 bg-[var(--surface-base,#ffffff)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-strong,#171717)] hover:bg-[var(--surface-inset,#ececec)] disabled:opacity-50 cursor-pointer"
            >
              Unpin
            </button>
            <DropdownSelect
              ariaLabel="Bulk recategorize target"
              dataTestId="memory-bulk-category"
              value={bulkCategory}
              options={categoryOptions}
              onChange={setBulkCategory}
              size="sm"
              align="right"
            />
            <button
              type="button"
              data-testid="memory-bulk-recategorize"
              disabled={bulkBusy}
              onClick={() => void handleBulkAction("recategorize")}
              className="rounded-full border-0 bg-[var(--text-strong,#171717)] px-2.5 py-1 text-[11px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              Move
            </button>
            <button
              type="button"
              data-testid="memory-bulk-delete"
              disabled={bulkBusy}
              onClick={() => void handleBulkAction("delete")}
              className="rounded-full border-0 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-500/15 disabled:opacity-50 cursor-pointer"
            >
              Delete
            </button>
          </div>
        </div>
      )}

      {/* Memory List */}
      {loading ? (
        <div className="rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.06))] bg-[var(--surface-raised,#f7f7f8)] p-10 text-center text-[12.5px] text-[var(--text-muted,#737373)]">
          Loading saved memories...
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-6 py-12 text-center">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--surface-inset,#ededed)] text-[var(--text-muted,#737373)]">
            <Brain size={18} strokeWidth={1.6} />
          </div>
          <p className="m-0 text-[13.5px] font-medium text-[var(--text-strong,#171717)]">
            {effectiveQuery ? `No memories matched "${effectiveQuery}"` : "No saved memories yet"}
          </p>
          <p className="mt-1 mb-0 max-w-sm text-[12.5px] text-[var(--text-muted,#737373)]">
            {effectiveQuery
              ? "Try a different keyword or clear your filters."
              : "Add a preference above, ask Sara to remember something in chat, or start from an example:"}
          </p>
          {!effectiveQuery && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {STARTER_MEMORIES.map((starter) => (
                <button
                  key={starter.label}
                  type="button"
                  onClick={() => {
                    setNewCategory(starter.category);
                    setNewContent(starter.content);
                    setNewTags(starter.tags);
                  }}
                  className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-3 text-[11.5px] font-medium text-[var(--text-weak,#525252)] transition-colors hover:bg-[var(--surface-inset,#efefef)] hover:text-[var(--text-strong,#171717)] cursor-pointer"
                >
                  <Plus size={11} strokeWidth={2} />
                  <span>{starter.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {filtered.map((mem) => {
            const isEditing = editingId === mem.id;
            return (
              <section
                key={mem.id}
                className="rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.07))] bg-[var(--surface-base,#ffffff)] px-4 py-3.5 sm:px-5 transition-colors hover:border-[var(--border-weak,rgba(0,0,0,0.14))]"
              >
                {isEditing ? (
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <DropdownSelect
                        ariaLabel="Edit memory category"
                        value={editCategory}
                        options={categoryOptions}
                        onChange={setEditCategory}
                        align="left"
                      />
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleSaveEdit(mem.id)}
                          disabled={saving || !editContent.trim()}
                          className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-[var(--text-strong,#171717)] px-3.5 text-[11.5px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90 cursor-pointer disabled:opacity-40"
                        >
                          <Check size={12} />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-[var(--surface-raised,#f5f5f5)] px-3 text-[11.5px] text-[var(--text-weak,#525252)] hover:bg-[var(--surface-inset,#ececec)] cursor-pointer"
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
                      className="w-full resize-none rounded-xl border border-transparent bg-[var(--surface-raised,#f5f5f5)] px-3 py-2 text-[13px] text-[var(--text-strong,#171717)] outline-none focus:border-[var(--border-weak,rgba(0,0,0,0.16))] focus:bg-[var(--surface-base,#ffffff)]"
                    />
                    <input
                      type="text"
                      value={editTags}
                      onChange={(e) => setEditTags(e.target.value)}
                      placeholder="Tags (comma-separated)"
                      className="h-8 rounded-full border border-transparent bg-[var(--surface-raised,#f5f5f5)] px-3.5 text-[12px] text-[var(--text-strong,#171717)] outline-none focus:border-[var(--border-weak,rgba(0,0,0,0.16))] focus:bg-[var(--surface-base,#ffffff)]"
                    />
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-3.5">
                    <input
                      type="checkbox"
                      data-testid="memory-select-checkbox"
                      aria-label={`Select memory ${mem.id}`}
                      checked={selectedIds.has(mem.id)}
                      onChange={() => toggleSelect(mem.id)}
                      className="mt-1 h-4 w-4 shrink-0 rounded accent-neutral-800 cursor-pointer"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-[var(--surface-inset,#efefef)] px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--text-strong,#171717)]">
                          {CATEGORY_LABELS[mem.category]}
                        </span>
                        {mem.isPinned && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-raised,#f3f3f4)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-weak,#525252)]">
                            <Pin size={9} strokeWidth={2} />
                            Pinned
                          </span>
                        )}
                        {mem.source && mem.source !== "manual" && (
                          <span className="rounded-full bg-[var(--surface-raised,#f3f3f4)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted,#737373)] capitalize">
                            {mem.source}
                          </span>
                        )}
                        {conflictingIds.has(mem.id) && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#f7f7f8)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-strong,#171717)]">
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
                                  ? "bg-[var(--text-strong,#171717)] text-[var(--surface-base,#ffffff)] font-medium"
                                  : "bg-[var(--surface-raised,#f3f3f4)] text-[var(--text-muted,#737373)] hover:text-[var(--text-strong,#171717)]"
                              }`}
                            >
                              #{tag}
                            </button>
                          );
                        })}
                        {typeof mem.semanticScore === "number" && effectiveQuery && (
                          <span className="text-[10px] font-mono tabular-nums text-[var(--text-muted,#8a8a8a)]">
                            RRF {mem.score?.toFixed(4)} · sem {mem.semanticScore.toFixed(2)}
                          </span>
                        )}
                      </div>
                      <p className="m-0 text-[13px] leading-relaxed text-[var(--text-strong,#171717)]">
                        {mem.content}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        title={mem.isPinned ? "Unpin memory" : "Pin memory"}
                        onClick={() => void handleTogglePin(mem)}
                        className={`flex h-8 w-8 items-center justify-center rounded-lg border-0 bg-transparent cursor-pointer transition-colors ${
                          mem.isPinned
                            ? "text-[var(--text-strong,#171717)] hover:bg-[var(--surface-raised,#f3f3f4)]"
                            : "text-[var(--text-muted,#8a8a8a)] hover:bg-[var(--surface-raised,#f3f3f4)] hover:text-[var(--text-strong,#171717)]"
                        }`}
                      >
                        <Pin size={13} strokeWidth={1.75} />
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
                        className="flex h-8 w-8 items-center justify-center rounded-lg border-0 bg-transparent text-[var(--text-muted,#8a8a8a)] hover:bg-[var(--surface-raised,#f3f3f4)] hover:text-[var(--text-strong,#171717)] cursor-pointer transition-colors"
                      >
                        <Pencil size={13} strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        title="Delete memory"
                        onClick={() => void handleDelete(mem.id)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border-0 bg-transparent text-[var(--text-muted,#8a8a8a)] hover:bg-rose-500/10 hover:text-rose-700 cursor-pointer transition-colors"
                      >
                        <Trash2 size={13} strokeWidth={1.75} />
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
