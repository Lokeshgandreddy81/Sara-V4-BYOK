import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { FlashcardDueQueueItem, ReviewRating } from "@charan-interiors/contracts";
import { flashcardViewKey } from "../../state/flashcardsMessage";
import { rateFlashcard, revealFlashcard, updateFlashcard } from "../../state/learningCardsApi";
import { notifyFlashcardsUpdated, type DueFlashcards } from "../../state/useFlashcards";
import { useModalFocusTrap } from "../../hooks/useModalFocusTrap";
import { FlashcardReviewCard } from "./FlashcardReviewCard";

export interface DueFlashcardsModalProps {
  isOpen: boolean;
  userId?: string | null;
  /** From `useDueFlashcards`. */
  due: DueFlashcards;
  onClose: () => void;
  onOpenSourcePage?: ((pageNumber: number, documentHash?: string) => void) | undefined;
}

/** Reviews the due cards of all chats and documents, one at a time. */
export const DueFlashcardsModal: React.FC<DueFlashcardsModalProps> = ({ isOpen, ...props }) =>
  isOpen ? <DueReview {...props} /> : null;

const DueReview: React.FC<Omit<DueFlashcardsModalProps, "isOpen">> = ({
  userId,
  due,
  onClose,
  onOpenSourcePage,
}) => {
  // Cards that are dealt with, as they were shown. One that comes back has another key.
  const [doneKeys, setDoneKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [shownKey, setShownKey] = useState<string | null>(null);
  const [isRating, setIsRating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What was loaded before the last rating doesn't have a card yet that comes back.
  const [outdated, setOutdated] = useState<DueFlashcards | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocusTrap(true, dialogRef, onClose);
  // Not the first button, so that the space bar turns the card.
  useEffect(() => dialogRef.current?.focus(), []);

  const keyOf = (item: FlashcardDueQueueItem) => flashcardViewKey(item.card);
  const items = (due.queue?.dueCards ?? []).filter((item) => !doneKeys.has(keyOf(item)));
  // The list can change while the learner thinks about a card.
  const active = items.find((item) => keyOf(item) === shownKey) ?? items[0];

  const finish = (item: FlashcardDueQueueItem) => {
    const next = items.find((other) => other !== item);
    setDoneKeys((done) => new Set(done).add(keyOf(item)));
    setShownKey(next ? keyOf(next) : null);
    setOutdated(due);
    notifyFlashcardsUpdated();
  };

  const handleRate = async (item: FlashcardDueQueueItem, rating: ReviewRating) => {
    if (isRating) return;
    setIsRating(true);
    setError(null);
    try {
      await rateFlashcard(item.conversationId, item.card, rating, userId ?? undefined);
      finish(item);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save your rating.");
    } finally {
      setIsRating(false);
    }
  };

  const isLoading = !active && (due === outdated || (!due.queue && !due.error));
  const shownError = error ?? due.error;
  return createPortal(
    <div
      data-chat-surface="opencode"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Due flashcards review"
        data-testid="due-flashcards-modal"
        tabIndex={-1}
        className="max-h-full w-full max-w-xl overflow-y-auto rounded-2xl border border-[var(--border-weak)] bg-[var(--surface-base)] p-5 shadow-xl outline-none!"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="m-0 font-serif text-[18px] font-normal text-[var(--text-strong)]">
              Due Review
            </h2>
            {active && (
              <p className="m-0 truncate text-[12px] text-[var(--text-muted)]">
                {active.deckTitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close due flashcards"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {isLoading && (
          <p className="py-6 text-center text-[13px] text-[var(--text-muted)]">
            Loading due flashcards…
          </p>
        )}

        {shownError && (
          <p role="alert" className="mb-3 text-[12.5px] text-red-700">
            {shownError}
          </p>
        )}

        {active && (
          <FlashcardReviewCard
            key={keyOf(active)}
            cards={[active.card]}
            autoAdvanceOnRate={false}
            sessionProgress={{
              current: doneKeys.size + 1,
              total: doneKeys.size + items.length,
              remaining: items.length,
            }}
            intervalPreviewsByCardId={{ [active.card.id]: active.intervalPreviews }}
            onReveal={(cardId) =>
              revealFlashcard(active.conversationId, cardId, userId ?? undefined)
            }
            onRate={(_cardId, rating) => void handleRate(active, rating)}
            onUpdateCard={async (cardId, updates) => {
              await updateFlashcard(
                cardId,
                { conversationId: active.conversationId, ...updates },
                userId ?? undefined
              );
              notifyFlashcardsUpdated();
            }}
            onArchiveCard={async (cardId) => {
              await updateFlashcard(
                cardId,
                { conversationId: active.conversationId, archived: true },
                userId ?? undefined
              );
              finish(active);
            }}
            onOpenSourcePage={
              onOpenSourcePage
                ? (page, docHash) => {
                    onClose();
                    onOpenSourcePage(page, docHash);
                  }
                : undefined
            }
          />
        )}

        {!active && !isLoading && !shownError && (
          <div className="py-6 text-center">
            <p className="text-[14px] font-medium text-[var(--text-strong)]">
              All due cards reviewed.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-3 cursor-pointer rounded-full border-0 bg-[var(--surface-inset)] px-4 py-1.5 text-[12px] font-medium text-[var(--text-strong)] hover:opacity-90"
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
