import React, { useEffect, useRef, useState } from "react";
import { Check, Loader2, Sparkles, Trash2, X } from "lucide-react";
import type { FlashcardDraftCard } from "@charan-interiors/contracts";
import {
  draftChapterFlashcards,
  saveChapterFlashcardBatch,
} from "../services/chapterFlashcardsClient";
import { getProviderChatRequestConfig } from "../../customize/publicApi";

export interface ChapterFlashcardDraftSheetProps {
  model: string;
  documentHash: string;
  documentTitle: string;
  chapterTitle: string;
  pageNumber?: number | undefined;
  sourceText: string;
  userId?: string | null;
  onClose: () => void;
  onSaved?: ((savedCount: number, dueNow: number) => void) | undefined;
}

interface EditableDraft extends FlashcardDraftCard {
  key: string;
  keep: boolean;
}

/**
 * In-Chapters draft curation sheet (Rule 12 F3 / Matuschak guard):
 * drafts 3–5 atomic, page-grounded flashcards and requires human Keep/Edit/Drop
 * confirmation before saving into the document-scoped FSRS-6 deck (`doc:<hash>`).
 */
export const ChapterFlashcardDraftSheet: React.FC<ChapterFlashcardDraftSheetProps> = ({
  model,
  documentHash,
  documentTitle,
  chapterTitle,
  pageNumber,
  sourceText,
  userId,
  onClose,
  onSaved,
}) => {
  const [count, setCount] = useState<3 | 5>(3);
  const [drafts, setDrafts] = useState<EditableDraft[]>([]);
  const [isDrafting, setIsDrafting] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedSummary, setSavedSummary] = useState<{ saved: number; dueNow: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const runDraft = (targetCount: 3 | 5) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsDrafting(true);
    setError(null);
    setSavedSummary(null);

    const provider = getProviderChatRequestConfig(model, userId ?? undefined);
    const customFields = provider.customModelFields as {
      customModel?: string;
      customProvider?: string;
    };

    void draftChapterFlashcards(
      {
        model,
        ...(customFields.customModel ? { customModel: customFields.customModel } : {}),
        ...(customFields.customProvider ? { customProvider: customFields.customProvider } : {}),
        documentHash,
        documentTitle,
        chapterTitle,
        ...(pageNumber ? { pageNumber } : {}),
        sourceExcerpt: sourceText.trim().slice(0, 280),
        sourceText: sourceText.trim().slice(0, 12_000),
        count: targetCount,
      },
      userId,
      controller.signal,
      provider.headers
    )
      .then((cards) => {
        if (controller.signal.aborted) return;
        setDrafts(
          cards.map((card, index) => ({
            ...card,
            key: `draft-${Date.now()}-${index}`,
            keep: true,
          }))
        );
        if (cards.length === 0) {
          setError("No atomic flashcards could be drafted from this answer.");
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Could not draft flashcards.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsDrafting(false);
      });
  };

  useEffect(() => {
    runDraft(count);
    return () => {
      abortRef.current?.abort();
    };
    // Run initial draft once on mount; re-drafting uses explicit button triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const keptDrafts = drafts.filter(
    (d) => d.keep && d.front.trim().length > 0 && d.back.trim().length > 0
  );

  const handleSave = async () => {
    if (keptDrafts.length === 0 || isSaving) return;
    setIsSaving(true);
    setError(null);
    try {
      const response = await saveChapterFlashcardBatch(
        {
          documentHash,
          deckTitle: documentTitle.trim().slice(0, 200) || chapterTitle.trim().slice(0, 200),
          topic: chapterTitle.trim().slice(0, 500),
          cards: keptDrafts.map((card) => ({
            front: card.front.trim(),
            back: card.back.trim(),
            ...(card.hint?.trim() ? { hint: card.hint.trim() } : {}),
            ...(card.tags?.length ? { tags: card.tags } : {}),
            ...(card.propositionName?.trim()
              ? { propositionName: card.propositionName.trim() }
              : {}),
            sourceDocumentHash: card.sourceDocumentHash || documentHash,
            ...(card.sourcePageNumber !== undefined
              ? { sourcePageNumber: card.sourcePageNumber }
              : pageNumber !== undefined
                ? { sourcePageNumber: pageNumber }
                : {}),
            ...(card.sourceExcerpt?.trim() ? { sourceExcerpt: card.sourceExcerpt.trim() } : {}),
          })),
        },
        userId
      );
      setSavedSummary({ saved: response.savedCards.length, dueNow: response.stats.dueNow });
      onSaved?.(response.savedCards.length, response.stats.dueNow);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not save curated flashcards.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      data-testid="chapter-flashcard-draft-sheet"
      className="mt-3 rounded-2xl border border-[var(--border-weak)] bg-[var(--surface-raised)] p-3.5 text-[var(--text-strong)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Sparkles size={13} className="shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <span className="truncate text-[12px] font-medium">Review draft flashcards</span>
          {pageNumber ? (
            <span className="rounded-full bg-[var(--surface-inset)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-weak)] tabular-nums">
              p. {pageNumber}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          {([3, 5] as const).map((n) => (
            <button
              key={n}
              type="button"
              disabled={isDrafting || isSaving}
              onClick={() => {
                setCount(n);
                runDraft(n);
              }}
              className={`rounded-full border-0 px-2 py-0.5 text-[11px] font-medium cursor-pointer tabular-nums ${
                count === n
                  ? "bg-[var(--text-strong)] text-[var(--surface-base)]"
                  : "bg-[var(--surface-inset)] text-[var(--text-weak)] hover:text-[var(--text-strong)]"
              }`}
            >
              {n}
            </button>
          ))}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close flashcard drafts"
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {isDrafting && (
        <div className="flex items-center gap-2 py-4 text-[12px] text-[var(--text-weak)]">
          <Loader2 size={13} className="animate-spin" aria-hidden="true" />
          <span>Drafting atomic cards from this explanation…</span>
        </div>
      )}

      {!isDrafting && error && (
        <p role="alert" className="my-2 text-[12px] text-red-700">
          {error}
        </p>
      )}

      {!isDrafting && savedSummary && (
        <div
          data-testid="chapter-flashcard-saved-banner"
          className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[12px] text-emerald-700"
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Check size={13} aria-hidden="true" />
            Saved {savedSummary.saved} {savedSummary.saved === 1 ? "card" : "cards"} ·{" "}
            <span className="tabular-nums">{savedSummary.dueNow} due now</span>
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              data-testid="chapter-flashcard-open-due-btn"
              onClick={() => {
                onClose();
                if (typeof window !== "undefined") {
                  window.dispatchEvent(new CustomEvent("sara:open-due-flashcards"));
                }
              }}
              className="cursor-pointer border-0 bg-transparent text-[11px] font-semibold text-emerald-700 underline underline-offset-2"
            >
              Open Due Review
            </button>
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer border-0 bg-transparent text-[11px] font-medium text-emerald-700 underline underline-offset-2"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {!isDrafting && !savedSummary && drafts.length > 0 && (
        <div className="space-y-2.5">
          {drafts.map((draft) => (
            <div
              key={draft.key}
              className={`rounded-xl border border-[var(--border-weak)] bg-[var(--surface-base)] p-2.5 transition-opacity ${
                draft.keep ? "opacity-100" : "opacity-50"
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[var(--text-weak)]">
                  <input
                    type="checkbox"
                    checked={draft.keep}
                    onChange={(event) =>
                      setDrafts((prev) =>
                        prev.map((item) =>
                          item.key === draft.key ? { ...item, keep: event.target.checked } : item
                        )
                      )
                    }
                    className="h-3.5 w-3.5 accent-[var(--text-strong)]"
                  />
                  <span>Keep</span>
                </label>
                <button
                  type="button"
                  aria-label="Drop draft card"
                  onClick={() => setDrafts((prev) => prev.filter((item) => item.key !== draft.key))}
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-rose-700"
                >
                  <Trash2 size={12} />
                </button>
              </div>
              <input
                type="text"
                aria-label="Flashcard question"
                value={draft.front}
                onChange={(event) =>
                  setDrafts((prev) =>
                    prev.map((item) =>
                      item.key === draft.key ? { ...item, front: event.target.value } : item
                    )
                  )
                }
                placeholder="Front (question)"
                className="mb-1.5 w-full rounded-lg border border-[var(--border-weak)] bg-[var(--surface-raised)] px-2.5 py-1.5 text-[12px] text-[var(--text-strong)] outline-none focus:border-[var(--text-muted)]"
              />
              <textarea
                rows={2}
                aria-label="Flashcard answer"
                value={draft.back}
                onChange={(event) =>
                  setDrafts((prev) =>
                    prev.map((item) =>
                      item.key === draft.key ? { ...item, back: event.target.value } : item
                    )
                  )
                }
                placeholder="Back (concise answer)"
                className="w-full resize-none rounded-lg border border-[var(--border-weak)] bg-[var(--surface-raised)] px-2.5 py-1.5 text-[12px] text-[var(--text-strong)] outline-none focus:border-[var(--text-muted)]"
              />
            </div>
          ))}

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {keptDrafts.length} of {drafts.length} selected
            </span>
            <button
              type="button"
              data-testid="chapter-flashcard-save-btn"
              disabled={keptDrafts.length === 0 || isSaving}
              onClick={() => void handleSave()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 bg-[var(--text-strong)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--surface-base)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isSaving && <Loader2 size={12} className="animate-spin" aria-hidden="true" />}
              <span className="tabular-nums">
                Save {keptDrafts.length} {keptDrafts.length === 1 ? "card" : "cards"}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
