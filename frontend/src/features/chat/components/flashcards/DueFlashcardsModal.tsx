import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { FlashcardDueQueueItem, ReviewRating } from "@charan-interiors/contracts";
import {
  fetchDueFlashcards,
  rateFlashcard,
  revealFlashcard,
  updateFlashcard,
} from "../../state/learningCardsApi";
import { FlashcardReviewCard } from "./FlashcardReviewCard";

export interface DueFlashcardsModalProps {
  isOpen: boolean;
  userId?: string | null;
  onClose: () => void;
  onOpenSourcePage?: ((pageNumber: number, documentHash?: string) => void) | undefined;
}

/**
 * Focused cross-book / cross-thread FSRS-6 due review modal backed by
 * `GET /api/chat/flashcards/due` (zero `back` pre-reveal).
 */
export const DueFlashcardsModal: React.FC<DueFlashcardsModalProps> = ({
  isOpen,
  userId,
  onClose,
  onOpenSourcePage,
}) => {
  const [items, setItems] = useState<FlashcardDueQueueItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [isRating, setIsRating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setCurrentIndex(0);
    void fetchDueFlashcards(userId ?? undefined)
      .then((res) => {
        if (!cancelled) setItems(res.dueCards);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load due queue.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, userId]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const active = items[currentIndex];
  const notifyUpdated = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("sara:flashcards-updated"));
    }
  };

  const handleRate = (cardId: string, rating: ReviewRating) => {
    if (!active || isRating) return;
    setIsRating(true);
    setError(null);
    void rateFlashcard(active.conversationId, cardId, rating, userId ?? undefined)
      .then(() => {
        notifyUpdated();
        setCurrentIndex((prev) => prev + 1);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Could not save review.");
      })
      .finally(() => {
        setIsRating(false);
      });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Due flashcards review"
      data-testid="due-flashcards-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl border border-[var(--border-weak)] bg-[var(--surface-base)] p-5 shadow-xl"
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

        {loading && (
          <p className="py-6 text-center text-[13px] text-[var(--text-muted)]">
            Loading due flashcards…
          </p>
        )}

        {!loading && error && (
          <p role="alert" className="mb-3 text-[12.5px] text-red-700">
            {error}
          </p>
        )}

        {!loading && active && (
          <FlashcardReviewCard
            key={active.card.id}
            cards={[active.card]}
            autoAdvanceOnRate={false}
            sessionProgress={{
              current: currentIndex + 1,
              total: items.length,
              remaining: Math.max(0, items.length - currentIndex),
            }}
            intervalPreviewsByCardId={{ [active.card.id]: active.intervalPreviews }}
            onReveal={(cardId) =>
              revealFlashcard(active.conversationId, cardId, userId ?? undefined)
            }
            onRate={handleRate}
            onUpdateCard={async (cardId, updates) => {
              const res = await updateFlashcard(
                cardId,
                { conversationId: active.conversationId, ...updates },
                userId ?? undefined
              );
              setItems((prev) =>
                prev.map((item) => (item.card.id === cardId ? { ...item, card: res.card } : item))
              );
              notifyUpdated();
            }}
            onArchiveCard={async (cardId) => {
              await updateFlashcard(
                cardId,
                { conversationId: active.conversationId, archived: true },
                userId ?? undefined
              );
              notifyUpdated();
              setCurrentIndex((prev) => prev + 1);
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

        {!loading && !active && !error && (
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
    </div>
  );
};
