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
      <div className="w-full max-w-lg rounded-2xl border border-neutral-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-neutral-100 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-neutral-100 text-neutral-800">
              <Brain size={15} />
            </span>
            <div>
              <h2
                id="save-to-memory-title"
                className="text-sm font-semibold text-neutral-900 leading-tight"
              >
                Save to Persistent Memory
              </h2>
              <p className="text-[11px] text-neutral-500">
                From {sourceRole === "user" ? "your message" : "Sara's reply"} · Edit before saving
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close save to memory modal"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 transition-colors cursor-pointer disabled:opacity-50"
          >
            <X size={15} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          <div>
            <label
              htmlFor="save-memory-content"
              className="block text-xs font-medium text-neutral-700 mb-1.5"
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
              className="w-full rounded-xl border border-neutral-200 bg-neutral-50/50 px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:bg-white focus:outline-none resize-y"
              maxLength={2000}
              required
            />
            <div className="mt-1 flex items-center justify-between text-[11px] text-neutral-400">
              <span>Included automatically in relevant future conversations</span>
              <span>{content.length}/2000</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="save-memory-category"
                className="block text-xs font-medium text-neutral-700 mb-1.5"
              >
                Category
              </label>
              <select
                id="save-memory-category"
                data-testid="save-memory-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as MemoryCategory)}
                className="w-full rounded-lg border border-neutral-200 bg-white px-2.5 py-2 text-xs text-neutral-900 focus:border-neutral-400 focus:outline-none"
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
                className="block text-xs font-medium text-neutral-700 mb-1.5"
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
                className="w-full rounded-lg border border-neutral-200 bg-white px-2.5 py-2 text-xs text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200/60 bg-rose-50/70 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="rounded-full border border-neutral-200/60 bg-white px-3.5 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="save-memory-submit"
              disabled={isSaving || !content.trim()}
              className="inline-flex items-center gap-1.5 rounded-full border-0 bg-neutral-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 transition-colors cursor-pointer disabled:opacity-50"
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
