import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Eye, HelpCircle, Layers, RotateCcw } from "lucide-react";
import type {
  Flashcard,
  FsrsIntervalPreviewMap,
  LearnerFlashcard,
  ReviewRating,
} from "@charan-interiors/contracts";
import { REVIEW_RATING_LABELS, REVIEW_RATINGS } from "@charan-interiors/contracts";

export type ReviewableFlashcard = Flashcard | (LearnerFlashcard & { back?: string | undefined });

export interface FlashcardReviewCardProps {
  cards: readonly ReviewableFlashcard[];
  sessionProgress?: { current: number; total: number; remaining: number } | undefined;
  intervalPreviewsByCardId?: Readonly<Record<string, FsrsIntervalPreviewMap>> | undefined;
  practiceMode?: boolean | undefined;
  initialFlipped?: boolean | undefined;
  initialShowHint?: boolean | undefined;
  onReveal?: ((cardId: string) => Promise<string>) | undefined;
  onRate?: ((cardId: string, rating: ReviewRating) => void) | undefined;
  onComplete?: (() => void) | undefined;
}

const RATING_TONE_CLASSES: Readonly<Record<ReviewRating, string>> = {
  1: "border-rose-500/40 bg-rose-500/10 text-rose-700 hover:bg-rose-500/20",
  2: "border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20",
  3: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20",
  4: "border-sky-500/40 bg-sky-500/10 text-sky-700 hover:bg-sky-500/20",
};

/**
 * Pure helper for advancing the review queue index and detecting completion.
 */
export function advanceFlashcardQueue(
  currentIndex: number,
  totalCards: number
): { nextIndex: number; completed: boolean } {
  const nextIndex = currentIndex + 1;
  return {
    nextIndex,
    completed: nextIndex >= totalCards,
  };
}

/**
 * Interactive Flashcard Review card matching learnharness/plugins/flashcards/src/review.js:
 * - Front/back flip ("Reveal answer"), supporting learner-safe cards without `back` via `onReveal`
 * - Optional hint toggle
 * - 4-button FSRS rating bar (Again / Hard / Good / Easy) with next-interval previews & 1-4 shortcuts
 * - Due-queue progress counter and practice-mode read-only banner
 */
export const FlashcardReviewCard: React.FC<FlashcardReviewCardProps> = ({
  cards,
  sessionProgress,
  intervalPreviewsByCardId,
  practiceMode = false,
  initialFlipped = false,
  initialShowHint = false,
  onReveal,
  onRate,
  onComplete,
}) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flipped, setFlipped] = useState(initialFlipped);
  const [showHint, setShowHint] = useState(initialShowHint);
  const [completed, setCompleted] = useState(cards.length === 0);
  const [revealedBack, setRevealedBack] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [revealError, setRevealError] = useState<string | null>(null);

  const currentCard = cards[currentIndex];
  const remaining = Math.max(0, cards.length - currentIndex);
  const displayCurrent = sessionProgress ? sessionProgress.current : currentIndex + 1;
  const displayTotal = sessionProgress ? sessionProgress.total : cards.length;
  const displayRemaining = sessionProgress ? sessionProgress.remaining : remaining;
  const previews = currentCard ? intervalPreviewsByCardId?.[currentCard.id] : undefined;
  const displayedBack = currentCard?.back ?? revealedBack;

  const handleReveal = useCallback(async () => {
    if (!currentCard || flipped || revealing) return;
    if (currentCard.back !== undefined || !onReveal) {
      setFlipped(true);
      return;
    }
    setRevealing(true);
    setRevealError(null);
    try {
      const back = await onReveal(currentCard.id);
      setRevealedBack(back);
      setFlipped(true);
    } catch (error) {
      setRevealError(error instanceof Error ? error.message : "Could not reveal answer.");
    } finally {
      setRevealing(false);
    }
  }, [currentCard, flipped, revealing, onReveal]);

  const advance = useCallback(() => {
    const step = advanceFlashcardQueue(currentIndex, cards.length);
    setFlipped(false);
    setShowHint(false);
    setRevealedBack(null);
    setRevealError(null);
    if (step.completed) {
      setCompleted(true);
      onComplete?.();
    } else {
      setCurrentIndex(step.nextIndex);
    }
  }, [currentIndex, cards.length, onComplete]);

  const handleRate = useCallback(
    (rating: ReviewRating) => {
      if (!currentCard || !flipped || practiceMode) return;
      onRate?.(currentCard.id, rating);
      advance();
    },
    [currentCard, flipped, practiceMode, onRate, advance]
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        event.defaultPrevented ||
        event.isComposing ||
        target?.closest("input,textarea,select,a,[contenteditable]:not([contenteditable=false])")
      ) {
        return;
      }
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat) {
        return;
      }
      if (event.code === "Space" || event.key === " ") {
        if (!flipped && !completed) {
          event.preventDefault();
          void handleReveal();
        } else if (practiceMode && flipped && !completed) {
          event.preventDefault();
          advance();
        }
        return;
      }
      if (!practiceMode && flipped && !completed && /^[1-4]$/.test(event.key)) {
        event.preventDefault();
        handleRate(Number(event.key) as ReviewRating);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [flipped, completed, practiceMode, advance, handleRate, handleReveal]);

  if (completed || !currentCard) {
    const completedCount = sessionProgress ? sessionProgress.total : cards.length;
    return (
      <div
        data-testid="flashcard-review-complete"
        className="rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] p-5 text-center"
      >
        <div className="mx-auto mb-2 inline-flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-700">
          <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
        </div>
        <p className="text-sm font-semibold text-[var(--text-strong,#161616)]">
          {practiceMode ? "Practice complete." : "All due cards reviewed."}
        </p>
        <p className="mt-1 text-xs text-[var(--text-muted,#737373)]">
          {completedCount} {completedCount === 1 ? "card" : "cards"} completed in this session.
        </p>
      </div>
    );
  }

  return (
    <div
      data-testid="flashcard-review-card"
      data-card-id={currentCard.id}
      data-flipped={flipped ? "true" : "false"}
      className="rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] p-4 shadow-xs"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)]">
            <Layers size={11.5} strokeWidth={1.9} aria-hidden="true" />
            <span>{practiceMode ? "Practice" : "FSRS Review"}</span>
          </span>
          {currentCard.propositionName && (
            <span className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[11px] text-[var(--text-muted,#737373)]">
              {currentCard.propositionName}
            </span>
          )}
        </div>
        <span
          data-testid="flashcard-due-counter"
          className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-muted,#737373)]"
        >
          {displayCurrent} / {displayTotal} · {displayRemaining} remaining
        </span>
      </div>

      <div className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] p-4">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted,#737373)]">
          Question
        </div>
        <div
          data-testid="flashcard-front"
          className="mt-1.5 whitespace-pre-wrap text-[14px] leading-relaxed text-[var(--text-strong,#161616)]"
        >
          {currentCard.front}
        </div>

        {currentCard.hint && (
          <div className="mt-3">
            <button
              type="button"
              data-testid="flashcard-hint-toggle"
              onClick={() => setShowHint((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-muted,#737373)] transition-colors hover:text-[var(--text-strong,#161616)] cursor-pointer"
            >
              <HelpCircle size={12} strokeWidth={1.9} aria-hidden="true" />
              <span>{showHint ? "Hide hint" : "Show hint"}</span>
            </button>
            {showHint && (
              <p
                data-testid="flashcard-hint"
                className="mt-2 rounded-lg bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-xs text-[var(--text-muted,#737373)]"
              >
                {currentCard.hint}
              </p>
            )}
          </div>
        )}

        {flipped && (
          <div
            data-testid="flashcard-back"
            className="mt-4 border-t border-[var(--border-weak,rgba(0,0,0,0.1))] pt-3"
          >
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted,#737373)]">
              Answer
            </div>
            <div className="mt-1.5 whitespace-pre-wrap text-[14px] leading-relaxed text-[var(--text-strong,#161616)]">
              {displayedBack ?? "Answer unavailable."}
            </div>
          </div>
        )}

        {revealError && (
          <p data-testid="flashcard-reveal-error" className="mt-2 text-xs text-rose-700">
            {revealError}
          </p>
        )}

        {currentCard.tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1">
            {currentCard.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-[var(--surface-raised,#fafafa)] px-2 py-0.5 text-[10.5px] text-[var(--text-muted,#737373)]"
              >
                #{tag}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        {!flipped ? (
          <button
            type="button"
            data-testid="flashcard-reveal-btn"
            disabled={revealing}
            onClick={() => void handleReveal()}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.16))] bg-[var(--surface-base,#ffffff)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-inset,#ededed)] disabled:opacity-60 cursor-pointer"
          >
            <Eye size={13} strokeWidth={1.9} aria-hidden="true" />
            <span>{revealing ? "Revealing..." : "Reveal answer"}</span>
            <kbd className="ml-1 rounded bg-[var(--surface-raised,#fafafa)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted,#737373)]">
              Space
            </kbd>
          </button>
        ) : practiceMode ? (
          <button
            type="button"
            data-testid="flashcard-practice-next-btn"
            onClick={advance}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.16))] bg-[var(--surface-base,#ffffff)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-inset,#ededed)] cursor-pointer"
          >
            <RotateCcw size={12.5} strokeWidth={1.9} aria-hidden="true" />
            <span>Next card</span>
            <kbd className="ml-1 rounded bg-[var(--surface-raised,#fafafa)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted,#737373)]">
              Space
            </kbd>
          </button>
        ) : (
          <div
            data-testid="flashcard-rating-bar"
            role="group"
            aria-label="Rate flashcard recall"
            className="flex flex-wrap items-center gap-2"
          >
            {REVIEW_RATINGS.map((rating) => {
              const label = REVIEW_RATING_LABELS[rating];
              const intervalLabel = previews?.[rating]?.intervalLabel;
              return (
                <button
                  key={rating}
                  type="button"
                  data-testid={`flashcard-rate-${rating}`}
                  onClick={() => handleRate(rating)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${RATING_TONE_CLASSES[rating]}`}
                >
                  <span>{label}</span>
                  {intervalLabel && <span className="opacity-80">· {intervalLabel}</span>}
                  <kbd className="ml-0.5 rounded bg-black/5 px-1 text-[10px] opacity-75">
                    {rating}
                  </kbd>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {practiceMode && (
        <p className="mt-2.5 text-[11px] text-[var(--text-muted,#737373)]">
          Practice mode does not change your review schedule.
        </p>
      )}
    </div>
  );
};
