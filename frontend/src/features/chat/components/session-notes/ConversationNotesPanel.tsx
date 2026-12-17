import React, { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import type { ConversationNote, SessionNote } from "@charan-interiors/contracts";
import { fetchConversationNote, saveConversationNote } from "../../state/conversationNotesApi";
import { SessionNotesCard } from "./SessionNotesCard";
import type { SessionNotesErrorState } from "./sessionNotesCardUtils";

export interface ConversationNotesPanelProps {
  conversationId: string;
  conversationTitle: string;
  userId?: string | undefined;
  /** Bumped by "Add to Notes" so an open panel reloads the appended note. */
  refreshKey?: number | undefined;
  onClose: () => void;
}

function toSessionNote(note: ConversationNote, conversationId: string, title: string): SessionNote {
  return {
    id: `notes-${conversationId}`,
    conversationId,
    title,
    content: note.content,
    highlights: [],
    revision: note.revision,
    createdAt: note.updatedAt ?? 0,
    updatedAt: note.updatedAt ?? 0,
  };
}

/**
 * The conversation's notes (LearnHarness Session Notes): one editable Markdown document
 * beside the chat, autosaved, with conflict recovery. Nothing here is sent to a model.
 */
export const ConversationNotesPanel: React.FC<ConversationNotesPanelProps> = ({
  conversationId,
  conversationTitle,
  userId,
  refreshKey = 0,
  onClose,
}) => {
  const [note, setNote] = useState<ConversationNote | null>(null);
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [error, setError] = useState<SessionNotesErrorState | null>(null);
  const [pendingDraft, setPendingDraft] = useState<{ content: string; revision: string | null }>();

  const load = useCallback(async () => {
    setReloading(true);
    try {
      setNote(await fetchConversationNote(conversationId, userId));
      setError(null);
    } catch (loadError) {
      setError({ kind: "read", message: (loadError as Error).message });
    } finally {
      setReloading(false);
    }
  }, [conversationId, userId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const save = useCallback(
    async (content: string, expectedRevision: string | null) => {
      setSaving(true);
      setPendingDraft({ content, revision: expectedRevision });
      try {
        const outcome = await saveConversationNote(
          conversationId,
          content,
          expectedRevision,
          userId
        );
        if (outcome.status === "conflict") {
          setError({ kind: "conflict" });
          return;
        }
        setNote(outcome.note);
        setError(null);
      } catch (saveError) {
        setError({ kind: "save", message: (saveError as Error).message });
      } finally {
        setSaving(false);
      }
    },
    [conversationId, userId]
  );

  return (
    <aside
      data-testid="conversation-notes-panel"
      aria-label="Notes"
      className="fixed inset-y-0 right-0 z-[60] flex w-full max-w-[440px] flex-col border-l border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] shadow-[0_0_24px_rgba(0,0,0,0.08)]"
    >
      <header className="flex items-center justify-between gap-3 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-4 py-3">
        <h2 className="font-serif text-[18px] font-medium tracking-tight text-[var(--text-strong,#161616)]">
          Notes
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close notes"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted,#737373)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
        >
          <X size={15} strokeWidth={2} aria-hidden="true" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {note ? (
          <SessionNotesCard
            note={toSessionNote(note, conversationId, conversationTitle)}
            initialEditing
            saving={saving}
            reloading={reloading}
            error={error}
            onSave={save}
            onRetryLoad={() => void load()}
            onRetrySave={() => {
              if (pendingDraft) void save(pendingDraft.content, pendingDraft.revision);
            }}
            onLoadSaved={async () => {
              await load();
            }}
          />
        ) : error ? (
          <div role="alert" className="text-[13px] text-[var(--text-muted,#5c5c5c)]">
            {error.message ?? "Could not load your notes."}{" "}
            <button type="button" className="underline cursor-pointer" onClick={() => void load()}>
              Try again
            </button>
          </div>
        ) : (
          <p className="text-[13px] text-[var(--text-muted,#737373)]">Loading notes…</p>
        )}
      </div>
    </aside>
  );
};
