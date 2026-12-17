import React, { useState } from "react";
import type {
  FlashcardRateResponse,
  FsrsIntervalPreviewMap,
  LearnerFlashcard,
  ReviewRating,
} from "@charan-interiors/contracts";
import { FlashcardReviewCard } from "./FlashcardReviewCard";

export interface FlashcardReviewSessionProps {
  dueCard: LearnerFlashcard;
  intervalPreviews?: FsrsIntervalPreviewMap | undefined;
  onReveal: (cardId: string) => Promise<string>;
  onRate: (cardId: string, rating: ReviewRating) => Promise<FlashcardRateResponse>;
}

/** Reviews due cards one at a time: each rating is saved, then the next due card shows. */
export const FlashcardReviewSession: React.FC<FlashcardReviewSessionProps> = ({
  dueCard,
  intervalPreviews,
  onReveal,
  onRate,
}) => {
  const [current, setCurrent] = useState({ card: dueCard, previews: intervalPreviews, round: 0 });
  const [reviewed, setReviewed] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const handleRate = (cardId: string, rating: ReviewRating) => {
    setError(null);
    onRate(cardId, rating).then(
      (response) => {
        setReviewed((count) => count + 1);
        if (response.nextDueCard) {
          setCurrent((prev) => ({
            card: response.nextDueCard!,
            previews: response.intervalPreviews,
            round: prev.round + 1,
          }));
        }
      },
      (failure: unknown) =>
        setError(failure instanceof Error ? failure.message : "Could not save your rating.")
    );
  };

  return (
    <div data-testid="flashcard-review-session">
      <FlashcardReviewCard
        key={`${current.card.id}-${current.round}`}
        cards={[current.card]}
        intervalPreviewsByCardId={
          current.previews ? { [current.card.id]: current.previews } : undefined
        }
        onReveal={onReveal}
        onRate={handleRate}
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
