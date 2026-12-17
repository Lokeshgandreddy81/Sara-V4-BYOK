import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Edit3,
  Eye,
  RotateCcw,
  Save,
  Sparkles,
  StickyNote,
  X,
} from "lucide-react";
import {
  SESSION_NOTES_AUTOSAVE_MS,
  SESSION_NOTES_CONFLICT_MESSAGE,
  type SessionNote,
} from "@charan-interiors/contracts";
import {
  formatNoteFilename,
  formatNoteForExport,
  getNoteErrorHeading,
  getNoteStatusLabel,
  parseNoteMarkdownBlocks,
  type SessionNotesErrorState,
} from "./sessionNotesCardUtils";

export interface SessionNotesCardProps {
  note: SessionNote;
  initialEditing?: boolean | undefined;
  saving?: boolean | undefined;
  reloading?: boolean | undefined;
  error?: SessionNotesErrorState | null | undefined;
  autosaveMs?: number | undefined;
  onSave?:
    ((nextContent: string, expectedRevision: string | null) => void | Promise<void>) | undefined;
  onRetryLoad?: (() => void) | undefined;
  onRetrySave?: (() => void) | undefined;
  onLoadSaved?: ((draft: string) => void | Promise<void>) | undefined;
  onRemoveHighlight?: ((highlightId: string) => void) | undefined;
}

export const SessionNotesCard: React.FC<SessionNotesCardProps> = ({
  note,
  initialEditing = false,
  saving = false,
  reloading = false,
  error = null,
  autosaveMs = SESSION_NOTES_AUTOSAVE_MS,
  onSave,
  onRetryLoad,
  onRetrySave,
  onLoadSaved,
  onRemoveHighlight,
}) => {
  const [isEditing, setIsEditing] = useState<boolean>(initialEditing);
  const [draft, setDraft] = useState<string>(note.content);
  const [copiedMarkdown, setCopiedMarkdown] = useState<boolean>(false);
  const [copiedConflictDraft, setCopiedConflictDraft] = useState<boolean>(false);
  const [showConflictDraftFallback, setShowConflictDraftFallback] = useState<boolean>(false);
  const [confirmingLoadSaved, setConfirmingLoadSaved] = useState<boolean>(false);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isDirty = draft !== note.content;
  const isConflict = error?.kind === "conflict";

  useEffect(() => {
    if (!isDirty && !isConflict) {
      setDraft(note.content);
    }
  }, [note.content, note.revision, isDirty, isConflict]);

  useEffect(() => {
    if (!isEditing || !onSave || !isDirty || isConflict || saving) return;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      void onSave(draft, note.revision);
    }, autosaveMs);
    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [autosaveMs, draft, isConflict, isDirty, isEditing, note.revision, onSave, saving]);

  const blocks = useMemo(
    () => parseNoteMarkdownBlocks(isEditing ? draft : note.content),
    [draft, isEditing, note.content]
  );

  const sectionCount = useMemo(() => blocks.filter((b) => b.type === "heading").length, [blocks]);

  const statusLabel = getNoteStatusLabel({
    saving,
    dirty: isDirty,
    reloading,
    copied: copiedMarkdown,
  });

  const handleManualSave = () => {
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    if (!onSave || isConflict) return;
    void onSave(draft, note.revision);
  };

  const handleCancelEdit = () => {
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    setDraft(note.content);
    setIsEditing(false);
  };

  const handleCopyMarkdown = async () => {
    const markdown = formatNoteForExport({ ...note, content: isEditing ? draft : note.content });
    try {
      await navigator.clipboard?.writeText(markdown);
      setCopiedMarkdown(true);
      setTimeout(() => setCopiedMarkdown(false), 1800);
    } catch {
      // Clipboard unavailable in non-secure context; ignore gracefully.
    }
  };

  const handleDownloadMarkdown = () => {
    const markdown = formatNoteForExport({ ...note, content: isEditing ? draft : note.content });
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = formatNoteFilename(note.title);
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyConflictDraft = async () => {
    try {
      if (!navigator.clipboard?.writeText) {
        setShowConflictDraftFallback(true);
        return;
      }
      await navigator.clipboard.writeText(draft);
      setCopiedConflictDraft(true);
    } catch {
      setShowConflictDraftFallback(true);
    }
  };

  const conflictMessage = error?.message?.trim() || SESSION_NOTES_CONFLICT_MESSAGE;

  return (
    <section
      data-testid="session-notes-card"
      data-note-id={note.id}
      className="my-2 rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-base,#ffffff)] p-4 text-[13px] text-[var(--text-strong,#161616)] shadow-sm"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-700">
            <StickyNote size={14} strokeWidth={2} aria-hidden="true" />
          </span>
          <h3 className="truncate text-[14px] font-semibold tracking-tight text-[var(--text-strong,#161616)]">
            {note.title}
          </h3>
          {note.topic && (
            <span
              data-testid="session-notes-topic"
              className="inline-flex items-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#f5f5f5)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-weak,#525252)]"
            >
              {note.topic}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {sectionCount > 0 && (
            <span
              data-testid="session-notes-section-count"
              className="inline-flex items-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-white px-2 py-0.5 text-[11px] text-[var(--text-muted,#737373)]"
            >
              {sectionCount} {sectionCount === 1 ? "section" : "sections"}
            </span>
          )}
          {note.highlights.length > 0 && (
            <span
              data-testid="session-notes-highlight-count"
              className="inline-flex items-center rounded-full border border-amber-200/80 bg-amber-50/70 px-2 py-0.5 text-[11px] font-medium text-amber-800"
            >
              {note.highlights.length} {note.highlights.length === 1 ? "highlight" : "highlights"}
            </span>
          )}
          <span
            role="status"
            data-testid="session-notes-status"
            className="inline-flex items-center rounded-full bg-[var(--surface-inset,#f5f5f5)] px-2 py-0.5 text-[11px] text-[var(--text-weak,#525252)]"
          >
            {statusLabel}
          </span>
        </div>
      </div>

      {/* Action Toolbar */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="session-notes-edit-toggle"
            onClick={() => setIsEditing((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-white px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-strong,#161616)] hover:bg-neutral-100 cursor-pointer"
          >
            {isEditing ? (
              <>
                <Eye size={12} aria-hidden="true" />
                <span>Preview</span>
              </>
            ) : (
              <>
                <Edit3 size={12} aria-hidden="true" />
                <span>Edit</span>
              </>
            )}
          </button>
          {isEditing && onSave && (
            <>
              <button
                type="button"
                data-testid="session-notes-save-button"
                disabled={saving || isConflict || !isDirty}
                onClick={handleManualSave}
                className="inline-flex items-center gap-1.5 rounded-full bg-neutral-900 px-3 py-1 text-[11.5px] font-medium text-white hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                <Save size={12} aria-hidden="true" />
                <span>{saving ? "Saving…" : "Save"}</span>
              </button>
              <button
                type="button"
                data-testid="session-notes-cancel-button"
                onClick={handleCancelEdit}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-white px-2.5 py-1 text-[11.5px] text-[var(--text-weak,#525252)] hover:bg-neutral-100 cursor-pointer"
              >
                <X size={12} aria-hidden="true" />
                <span>Cancel</span>
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="session-notes-copy-button"
            onClick={() => void handleCopyMarkdown()}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-white px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-weak,#525252)] hover:bg-neutral-100 hover:text-[var(--text-strong,#161616)] cursor-pointer"
          >
            {copiedMarkdown ? (
              <Check size={12} aria-hidden="true" />
            ) : (
              <Copy size={12} aria-hidden="true" />
            )}
            <span>{copiedMarkdown ? "Copied" : "Copy Markdown"}</span>
          </button>
          <button
            type="button"
            data-testid="session-notes-export-button"
            onClick={handleDownloadMarkdown}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-white px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-weak,#525252)] hover:bg-neutral-100 hover:text-[var(--text-strong,#161616)] cursor-pointer"
          >
            <Download size={12} aria-hidden="true" />
            <span>Export .md</span>
          </button>
        </div>
      </div>

      {/* Conflict / Read / Save Error Banner (LearnHarness parity) */}
      {error && (
        <div
          role="alert"
          data-testid="session-notes-error-banner"
          data-error-kind={error.kind}
          className="mt-3 rounded-xl border border-amber-300 bg-amber-50/80 p-3 text-[12px] text-amber-950"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle
              size={15}
              className="mt-0.5 shrink-0 text-amber-700"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="font-medium leading-snug">
                {error.kind === "conflict"
                  ? copiedConflictDraft
                    ? `Draft copied. ${conflictMessage}`
                    : conflictMessage
                  : getNoteErrorHeading(error.kind)}
              </p>
              {error.kind !== "conflict" && error.message && (
                <p className="text-[11.5px] text-amber-900/90">{error.message}</p>
              )}

              {error.kind === "conflict" ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="session-notes-copy-draft"
                      onClick={() => void handleCopyConflictDraft()}
                      className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-950 hover:bg-amber-100 cursor-pointer"
                    >
                      <Copy size={11} aria-hidden="true" />
                      <span>Copy draft</span>
                    </button>
                    {onLoadSaved && !confirmingLoadSaved && (
                      <button
                        type="button"
                        data-testid="session-notes-load-saved"
                        onClick={() => setConfirmingLoadSaved(true)}
                        className="inline-flex items-center gap-1 rounded-full bg-amber-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-amber-800 cursor-pointer"
                      >
                        <RotateCcw size={11} aria-hidden="true" />
                        <span>Load saved note</span>
                      </button>
                    )}
                  </div>

                  {confirmingLoadSaved && onLoadSaved && (
                    <div
                      data-testid="session-notes-load-saved-confirm"
                      className="rounded-lg border border-amber-300/80 bg-white/90 p-2.5 text-[11.5px] text-amber-950 space-y-2"
                    >
                      <p>
                        Copy anything you want to keep. Loading the saved note replaces only this
                        unsaved draft; it does not write to the file.
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="session-notes-replace-draft"
                          disabled={reloading}
                          onClick={() => {
                            setConfirmingLoadSaved(false);
                            void onLoadSaved(draft);
                          }}
                          className="rounded-full bg-neutral-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-neutral-800 disabled:opacity-45 cursor-pointer"
                        >
                          Replace draft with saved note
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmingLoadSaved(false)}
                          className="rounded-full border border-neutral-300 bg-white px-2.5 py-1 text-[11px] text-neutral-700 hover:bg-neutral-100 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {showConflictDraftFallback && (
                    <textarea
                      readOnly
                      aria-label="Unsaved draft copy"
                      value={draft}
                      rows={4}
                      className="w-full rounded-lg border border-amber-300 bg-white p-2 font-mono text-[11.5px] text-neutral-900"
                    />
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  {error.kind === "read" && onRetryLoad && (
                    <button
                      type="button"
                      data-testid="session-notes-retry-load"
                      onClick={onRetryLoad}
                      className="rounded-full bg-neutral-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-neutral-800 cursor-pointer"
                    >
                      Retry load
                    </button>
                  )}
                  {error.kind === "save" && onRetrySave && (
                    <button
                      type="button"
                      data-testid="session-notes-retry-save"
                      onClick={onRetrySave}
                      className="rounded-full bg-neutral-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-neutral-800 cursor-pointer"
                    >
                      Retry save
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Highlight Chips */}
      {note.highlights.length > 0 && (
        <div
          data-testid="session-notes-highlights"
          className="mt-3 flex flex-wrap items-center gap-1.5"
        >
          {note.highlights.map((highlight) => (
            <span
              key={highlight.id}
              data-testid={`session-notes-highlight-${highlight.id}`}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-amber-200/90 bg-amber-50/70 px-2.5 py-1 text-[11.5px] text-amber-950"
            >
              <Sparkles size={11} className="shrink-0 text-amber-600" aria-hidden="true" />
              {highlight.label && (
                <span className="shrink-0 rounded-full bg-amber-200/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-900">
                  {highlight.label}
                </span>
              )}
              <span className="truncate">{highlight.text}</span>
              {onRemoveHighlight && (
                <button
                  type="button"
                  aria-label={`Remove highlight: ${highlight.text}`}
                  onClick={() => onRemoveHighlight(highlight.id)}
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-amber-700 hover:bg-amber-200/70 cursor-pointer"
                >
                  <X size={10} aria-hidden="true" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {/* Editor or Structured Markdown Preview */}
      <div className="mt-3">
        {isEditing ? (
          <textarea
            data-testid="session-notes-editor"
            aria-label="Session notes"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={10}
            spellCheck={true}
            placeholder="Write structured Markdown notes (# headings, lists, fenced code, > callouts)…"
            className="w-full rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-raised,#fafafa)] p-3 font-mono text-[12px] leading-relaxed text-[var(--text-strong,#161616)] focus:border-neutral-400 focus:outline-none"
          />
        ) : blocks.length === 0 ? (
          <p
            data-testid="session-notes-empty"
            className="rounded-xl border border-dashed border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-3 py-4 text-center text-[12px] text-[var(--text-muted,#737373)]"
          >
            No notes yet. Click Edit to start writing structured Markdown notes.
          </p>
        ) : (
          <div
            data-testid="session-notes-preview"
            className="space-y-2.5 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] p-3.5 leading-relaxed"
          >
            {blocks.map((block, index) => {
              if (block.type === "heading") {
                const headingClasses =
                  block.level === 1
                    ? "text-[16px] font-semibold tracking-tight text-neutral-950"
                    : block.level === 2
                      ? "text-[14px] font-semibold text-neutral-900 pt-1"
                      : "text-[13px] font-semibold text-neutral-800";
                return (
                  <div
                    key={index}
                    role="heading"
                    aria-level={block.level}
                    className={headingClasses}
                  >
                    {block.text}
                  </div>
                );
              }
              if (block.type === "code") {
                return (
                  <div key={index} className="overflow-hidden rounded-lg bg-neutral-900">
                    {block.language && (
                      <div className="border-b border-neutral-800 px-3 py-1 font-mono text-[10px] uppercase tracking-wide text-neutral-400">
                        {block.language}
                      </div>
                    )}
                    <pre className="overflow-auto p-3 font-mono text-[11.5px] leading-relaxed text-neutral-100">
                      <code>{block.code}</code>
                    </pre>
                  </div>
                );
              }
              if (block.type === "blockquote") {
                return (
                  <blockquote
                    key={index}
                    className="border-l-2 border-amber-400 bg-amber-50/50 px-3 py-1.5 text-[12.5px] text-neutral-800 rounded-r-lg"
                  >
                    {block.lines.join(" ")}
                  </blockquote>
                );
              }
              if (block.type === "list") {
                return block.ordered ? (
                  <ol key={index} className="list-decimal space-y-1 pl-5 text-[12.5px]">
                    {block.items.map((item, itemIdx) => (
                      <li key={itemIdx}>{item}</li>
                    ))}
                  </ol>
                ) : (
                  <ul key={index} className="list-disc space-y-1 pl-5 text-[12.5px]">
                    {block.items.map((item, itemIdx) => (
                      <li key={itemIdx}>{item}</li>
                    ))}
                  </ul>
                );
              }
              if (block.type === "table") {
                return (
                  <div key={index} className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-[12px]">
                      <thead>
                        <tr className="border-b border-neutral-200 bg-white">
                          {block.headers.map((header, hIdx) => (
                            <th key={hIdx} className="px-2.5 py-1.5 font-semibold text-neutral-900">
                              {header}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {block.rows.map((row, rIdx) => (
                          <tr key={rIdx} className="border-b border-neutral-100">
                            {row.map((cell, cIdx) => (
                              <td key={cIdx} className="px-2.5 py-1.5 text-neutral-700">
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              }
              if (block.type === "hr") {
                return <hr key={index} className="border-neutral-200" />;
              }
              return (
                <p key={index} className="text-[12.5px] text-neutral-800">
                  {block.text}
                </p>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
