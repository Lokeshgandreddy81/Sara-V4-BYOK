import React, { useEffect, useState } from "react";
import { Brain, Check, Loader2, X } from "lucide-react";
import { authenticatedChatFetch } from "../../../app/api/chatApi";

export type MemoryCategory = "preference" | "fact" | "project" | "workflow" | "general";

const MEMORY_CATEGORIES: Array<{ value: MemoryCategory; label: string }> = [
  { value: "general", label: "General" },
  { value: "fact", label: "Fact" },
  { value: "preference", label: "Preference" },
  { value: "project", label: "Project" },
  { value: "workflow", label: "Workflow" },
];

export interface SaveToMemoryModalProps {
  isOpen: boolean;
  initialContent: string;
  sourceRole: "user" | "assistant";
  userId?: string;
  onClose: () => void;
  onSaved?: () => void;
}

export const SaveToMemoryModal: React.FC<SaveToMemoryModalProps> = ({
  isOpen,
  initialContent,
  sourceRole,
  userId,
  onClose,
  onSaved,
}) => {
  const [content, setContent] = useState("");
  const [category, setCategory] = useState<MemoryCategory>("general");
  const [tagsText, setTagsText] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const trimmed = initialContent.trim();
    setContent(trimmed.length > 2000 ? `${trimmed.slice(0, 1997)}...` : trimmed);
    setCategory(sourceRole === "user" ? "preference" : "fact");
    setTagsText("");
    setError(null);
  }, [isOpen, initialContent, sourceRole]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSaving) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, isSaving, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = content.trim();
    if (!cleaned) {
      setError("Memory content cannot be empty.");
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const tags = tagsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 12);
      const res = await authenticatedChatFetch(
        "/api/chat/memories",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            content: cleaned,
            category,
            tags,
          }),
        },
        userId
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? `Failed to save memory (${res.status}).`);
        return;
      }
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save memory.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-to-memory-title"
      data-testid="save-to-memory-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--surface-inset,#ededed)] text-[var(--text-strong,#161616)]">
              <Brain size={15} />
            </span>
            <div>
              <h2
                id="save-to-memory-title"
                className="text-sm font-semibold text-[var(--text-strong,#161616)] leading-tight"
              >
                Save to Persistent Memory
              </h2>
              <p className="text-[11px] text-[var(--text-muted,#808080)]">
                From {sourceRole === "user" ? "your message" : "Sara's reply"} · Edit before saving
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close save to memory modal"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted,#808080)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer disabled:opacity-50"
          >
            <X size={15} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          <div>
            <label
              htmlFor="save-memory-content"
              className="block text-xs font-medium text-[var(--text-weak,#5c5c5c)] mb-1.5"
            >
              Memory content
            </label>
            <textarea
              id="save-memory-content"
              data-testid="save-memory-content"
              rows={5}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Distill the preference, fact, or project note to remember..."
              className="w-full rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-sm text-[var(--text-strong,#161616)] placeholder:text-[var(--text-muted,#808080)] focus:border-[var(--border-strong,rgba(0,0,0,0.28))] focus:bg-[var(--surface-base,#ffffff)] focus:outline-none resize-y"
              maxLength={2000}
              required
            />
            <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-muted,#808080)]">
              <span>Included automatically in relevant future conversations</span>
              <span>{content.length}/2000</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="save-memory-category"
                className="block text-xs font-medium text-[var(--text-weak,#5c5c5c)] mb-1.5"
              >
                Category
              </label>
              <select
                id="save-memory-category"
                data-testid="save-memory-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as MemoryCategory)}
                className="w-full rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-2 text-xs text-[var(--text-strong,#161616)] focus:border-[var(--border-strong,rgba(0,0,0,0.28))] focus:outline-none"
              >
                {MEMORY_CATEGORIES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="save-memory-tags"
                className="block text-xs font-medium text-[var(--text-weak,#5c5c5c)] mb-1.5"
              >
                Tags (comma-separated)
              </label>
              <input
                id="save-memory-tags"
                data-testid="save-memory-tags"
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="e.g. architecture, typescript"
                className="w-full rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-2 text-xs text-[var(--text-strong,#161616)] placeholder:text-[var(--text-muted,#808080)] focus:border-[var(--border-strong,rgba(0,0,0,0.28))] focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="save-memory-submit"
              disabled={isSaving || !content.trim()}
              className="inline-flex items-center gap-1.5 rounded-full border-0 bg-[var(--text-strong,#171717)] px-3.5 py-1.5 text-xs font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90 transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSaving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
              Save to Memory
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
