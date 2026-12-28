import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive,
  ArrowRight,
  CheckCircle2,
  Eye,
  HelpCircle,
  Layers,
  Pencil,
  RotateCcw,
} from "lucide-react";
import type {
  Flashcard,
  FsrsIntervalPreviewMap,
  LearnerFlashcard,
  ReviewRating,
} from "@charan-interiors/contracts";
import { REVIEW_RATING_LABELS, REVIEW_RATINGS } from "@charan-interiors/contracts";
import { ExerciseText } from "../TextWithCodeBlocks";

export type ReviewableFlashcard = Flashcard | (LearnerFlashcard & { back?: string | undefined });

export interface FlashcardReviewCardProps {
  cards: readonly ReviewableFlashcard[];
  sessionProgress?: { current: number; total: number; remaining: number } | undefined;
  intervalPreviewsByCardId?: Readonly<Record<string, FsrsIntervalPreviewMap>> | undefined;
  practiceMode?: boolean | undefined;
  autoAdvanceOnRate?: boolean | undefined;
  initialFlipped?: boolean | undefined;
  initialShowHint?: boolean | undefined;
  onReveal?: ((cardId: string) => Promise<string>) | undefined;
  onRate?: ((cardId: string, rating: ReviewRating) => void) | undefined;
  onUpdateCard?: (
    cardId: string,
    updates: { front: string; back: string; hint?: string | null }
  ) => Promise<void>;
  onArchiveCard?: ((cardId: string) => Promise<void>) | undefined;
  onOpenSourcePage?: ((pageNumber: number, documentHash?: string) => void) | undefined;
  onComplete?: (() => void) | undefined;
}

const RATING_TONE_CLASSES: Readonly<Record<ReviewRating, string>> = {
  1: "border-rose-500/35 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20",
  2: "border-amber-500/35 bg-amber-500/10 text-amber-500 hover:bg-amber-500/20",
  3: "border-emerald-500/35 bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20",
  4: "border-sky-500/35 bg-sky-500/10 text-sky-500 hover:bg-sky-500/20",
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
  autoAdvanceOnRate = true,
  initialFlipped = false,
  initialShowHint = false,
  onReveal,
  onRate,
  onUpdateCard,
  onArchiveCard,
  onOpenSourcePage,
  onComplete,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flipped, setFlipped] = useState(initialFlipped);
  const [showHint, setShowHint] = useState(initialShowHint);
  const [completed, setCompleted] = useState(cards.length === 0);
  const [revealedBack, setRevealedBack] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [revealError, setRevealError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [draftFront, setDraftFront] = useState("");
  const [draftBack, setDraftBack] = useState("");
  const [draftHint, setDraftHint] = useState("");
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);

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

  const handleStartEdit = useCallback(async () => {
    if (!currentCard || !onUpdateCard) return;
    setRevealError(null);
    let backText = displayedBack;
    if (backText === null && onReveal) {
      setRevealing(true);
      try {
        backText = await onReveal(currentCard.id);
        setRevealedBack(backText);
      } catch (err) {
        setRevealError(err instanceof Error ? err.message : "Could not load answer to edit.");
        return;
      } finally {
        setRevealing(false);
      }
    }
    setDraftFront(currentCard.front);
    setDraftBack(backText ?? "");
    setDraftHint(currentCard.hint ?? "");
    setIsEditing(true);
  }, [currentCard, displayedBack, onReveal, onUpdateCard]);

  const handleSaveEdit = useCallback(async () => {
    if (!currentCard || !onUpdateCard || isSavingEdit) return;
    const nextFront = draftFront.trim();
    const nextBack = draftBack.trim();
    if (!nextFront || !nextBack) return;
    setIsSavingEdit(true);
    setRevealError(null);
    try {
      await onUpdateCard(currentCard.id, {
        front: nextFront,
        back: nextBack,
        hint: draftHint.trim() || null,
      });
      setRevealedBack(nextBack);
      setIsEditing(false);
    } catch (err) {
      setRevealError(err instanceof Error ? err.message : "Could not save edits.");
    } finally {
      setIsSavingEdit(false);
    }
  }, [currentCard, draftBack, draftFront, draftHint, isSavingEdit, onUpdateCard]);

  const advance = useCallback(() => {
    const step = advanceFlashcardQueue(currentIndex, cards.length);
    setFlipped(false);
    setShowHint(false);
    setRevealedBack(null);
    setRevealError(null);
    setIsEditing(false);
    if (step.completed) {
      setCompleted(true);
      onComplete?.();
    } else {
      setCurrentIndex(step.nextIndex);
    }
  }, [currentIndex, cards.length, onComplete]);

  const handleArchive = useCallback(async () => {
    if (!currentCard || !onArchiveCard || isArchiving) return;
    setIsArchiving(true);
    setRevealError(null);
    try {
      await onArchiveCard(currentCard.id);
      advance();
    } catch (err) {
      setRevealError(err instanceof Error ? err.message : "Could not archive card.");
    } finally {
      setIsArchiving(false);
    }
  }, [advance, currentCard, isArchiving, onArchiveCard]);

  const handleRate = useCallback(
    (rating: ReviewRating) => {
      if (!currentCard || !flipped || practiceMode) return;
      onRate?.(currentCard.id, rating);
      if (autoAdvanceOnRate) {
        advance();
      }
    },
    [currentCard, flipped, practiceMode, autoAdvanceOnRate, onRate, advance]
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
      // A card behind a dialog must not be turned or rated along with the one in it.
      const dialog = document.querySelector('[aria-modal="true"]');
      if (dialog && !dialog.contains(cardRef.current)) return;
      if (event.code === "Space" || event.key === " ") {
        if (target?.closest("button")) return;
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
      ref={cardRef}
      data-testid="flashcard-review-card"
      data-card-id={currentCard.id}
      data-flipped={flipped ? "true" : "false"}
      className="rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] p-4 shadow-xs"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)]">
            <Layers size={11.5} strokeWidth={1.9} aria-hidden="true" />
            <span>{practiceMode ? "Practice" : "Review"}</span>
          </span>
          {currentCard.propositionName && (
            <span className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[11px] text-[var(--text-muted,#737373)]">
              {currentCard.propositionName}
            </span>
          )}
          {currentCard.sourcePageNumber &&
            (onOpenSourcePage ? (
              <button
                type="button"
                data-testid="flashcard-source-page-link"
                title={currentCard.sourceExcerpt || `Open page ${currentCard.sourcePageNumber}`}
                onClick={() =>
                  onOpenSourcePage(currentCard.sourcePageNumber!, currentCard.sourceDocumentHash)
                }
                className="inline-flex cursor-pointer items-center gap-0.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] tabular-nums hover:text-[var(--text-strong,#161616)]"
              >
                p. {currentCard.sourcePageNumber}
                <ArrowRight size={10} aria-hidden="true" />
              </button>
            ) : (
              <span
                data-testid="flashcard-source-page-pill"
                title={currentCard.sourceExcerpt || undefined}
                className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted,#737373)] tabular-nums"
              >
                p. {currentCard.sourcePageNumber}
              </span>
            ))}
        </div>
        <div className="inline-flex items-center gap-1">
          {onUpdateCard && !isEditing && (
            <button
              type="button"
              data-testid="flashcard-edit-btn"
              aria-label="Edit flashcard"
              title="Edit flashcard"
              onClick={() => void handleStartEdit()}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
            >
              <Pencil size={12} aria-hidden="true" />
            </button>
          )}
          {onArchiveCard && (
            <button
              type="button"
              data-testid="flashcard-archive-btn"
              aria-label="Archive flashcard"
              title="Archive card"
              disabled={isArchiving}
              onClick={() => void handleArchive()}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-rose-700 disabled:opacity-40"
            >
              <Archive size={12} aria-hidden="true" />
            </button>
          )}
          <span
            data-testid="flashcard-due-counter"
            className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-muted,#737373)] tabular-nums"
          >
            {displayCurrent} / {displayTotal} · {displayRemaining} remaining
          </span>
        </div>
      </div>

      <div className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] p-4">
        {isEditing ? (
          <div data-testid="flashcard-inline-editor" className="space-y-2.5">
            <div>
              <label className="mb-1 block text-[10.5px] font-medium text-[var(--text-muted)]">
                Question
              </label>
              <textarea
                rows={2}
                value={draftFront}
                onChange={(event) => setDraftFront(event.target.value)}
                className="w-full rounded-lg border border-[var(--border-weak)] bg-[var(--surface-raised)] px-2.5 py-1.5 text-[13px] text-[var(--text-strong)] outline-none focus:border-[var(--text-muted)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] font-medium text-[var(--text-muted)]">
                Answer
              </label>
              <textarea
                rows={2}
                value={draftBack}
                onChange={(event) => setDraftBack(event.target.value)}
                className="w-full rounded-lg border border-[var(--border-weak)] bg-[var(--surface-raised)] px-2.5 py-1.5 text-[13px] text-[var(--text-strong)] outline-none focus:border-[var(--text-muted)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] font-medium text-[var(--text-muted)]">
                Hint (optional)
              </label>
              <input
                type="text"
                value={draftHint}
                onChange={(event) => setDraftHint(event.target.value)}
                className="w-full rounded-lg border border-[var(--border-weak)] bg-[var(--surface-raised)] px-2.5 py-1.5 text-[12px] text-[var(--text-strong)] outline-none focus:border-[var(--text-muted)]"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="cursor-pointer rounded-full border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-weak)] hover:text-[var(--text-strong)]"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="flashcard-save-edit-btn"
                disabled={isSavingEdit || !draftFront.trim() || !draftBack.trim()}
                onClick={() => void handleSaveEdit()}
                className="cursor-pointer rounded-full border-0 bg-[var(--text-strong)] px-3 py-1 text-[11.5px] font-medium text-[var(--surface-base)] disabled:opacity-40"
              >
                {isSavingEdit ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted,#737373)]">
              Question
            </div>
            <div
              data-testid="flashcard-front"
              className="mt-1.5 whitespace-pre-wrap text-[14px] leading-relaxed text-[var(--text-strong,#161616)]"
            >
              <ExerciseText text={currentCard.front} />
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
                  <div
                    data-testid="flashcard-hint"
                    className="mt-2 rounded-lg bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-xs text-[var(--text-muted,#737373)]"
                  >
                    <ExerciseText text={currentCard.hint} />
                  </div>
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
                  <ExerciseText text={displayedBack ?? "Answer unavailable."} />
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
          </>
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
