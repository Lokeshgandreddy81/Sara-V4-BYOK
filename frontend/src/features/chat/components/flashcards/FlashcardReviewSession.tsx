import React, { useState } from "react";
import type {
  FsrsIntervalPreviewMap,
  LearnerFlashcard,
  ReviewRating,
} from "@charan-interiors/contracts";
import { flashcardViewKey } from "../../state/flashcardsMessage";
import { FlashcardReviewCard } from "./FlashcardReviewCard";

export interface FlashcardReviewSessionProps {
  /** The card to review now. Without one, everything is reviewed. */
  dueCard: LearnerFlashcard | undefined;
  totalDue?: number | undefined;
  intervalPreviews?: FsrsIntervalPreviewMap | undefined;
  onReveal: (cardId: string) => Promise<string>;
  /** Saves the rating. The next card then comes in as `dueCard`. */
  onRate: (card: LearnerFlashcard, rating: ReviewRating) => Promise<void>;
}

/** Reviews the due cards of a chat one at a time. */
export const FlashcardReviewSession: React.FC<FlashcardReviewSessionProps> = ({
  dueCard,
  totalDue = 0,
  intervalPreviews,
  onReveal,
  onRate,
}) => {
  const [reviewed, setReviewed] = useState(0);
  const [isRating, setIsRating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Nothing was due when the chat was opened.
  if (!dueCard && reviewed === 0) return null;

  const handleRate = async (rating: ReviewRating) => {
    if (!dueCard || isRating) return;
    setIsRating(true);
    setError(null);
    try {
      await onRate(dueCard, rating);
      setReviewed((count) => count + 1);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save your rating.");
    } finally {
      setIsRating(false);
    }
  };

  // A card that comes back is still open, although it isn't due yet.
  const remaining = dueCard ? Math.max(1, totalDue) : 0;
  return (
    <div data-testid="flashcard-review-session">
      <FlashcardReviewCard
        key={dueCard ? flashcardViewKey(dueCard) : "complete"}
        cards={dueCard ? [dueCard] : []}
        autoAdvanceOnRate={false}
        sessionProgress={{
          current: reviewed + 1,
          total: reviewed + remaining,
          remaining,
        }}
        intervalPreviewsByCardId={
          dueCard && intervalPreviews ? { [dueCard.id]: intervalPreviews } : undefined
        }
        onReveal={onReveal}
        onRate={(_cardId, rating) => void handleRate(rating)}
      />
      {reviewed > 0 && (
        <p className="m-0 mt-1.5 text-[11px] tabular-nums text-[var(--text-muted,#737373)]">
          {reviewed} reviewed this session
        </p>
      )}
      {error && (
        <p role="alert" className="m-0 mt-1.5 text-[12px] text-red-700">
          {error}
        </p>
      )}
    </div>
  );
};
