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
  totalDue?: number | undefined;
  intervalPreviews?: FsrsIntervalPreviewMap | undefined;
  onReveal: (cardId: string) => Promise<string>;
  onRate: (cardId: string, rating: ReviewRating) => Promise<FlashcardRateResponse>;
}

/** Reviews due cards one at a time: each rating is saved, then the next due card shows. */
export const FlashcardReviewSession: React.FC<FlashcardReviewSessionProps> = ({
  dueCard,
  totalDue,
  intervalPreviews,
  onReveal,
  onRate,
}) => {
  const initialTotal = Math.max(1, totalDue ?? 1);
  const [current, setCurrent] = useState({ card: dueCard, previews: intervalPreviews, round: 0 });
  const [reviewed, setReviewed] = useState(0);
  const [remainingDue, setRemainingDue] = useState(initialTotal);
  const [sessionComplete, setSessionComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRate = (cardId: string, rating: ReviewRating) => {
    setError(null);
    onRate(cardId, rating).then(
      (response) => {
        setReviewed((count) => count + 1);
        const nextRemaining =
          typeof response.stats?.dueNow === "number"
            ? response.stats.dueNow
            : Math.max(0, remainingDue - 1);
        setRemainingDue(nextRemaining);
        if (response.nextDueCard) {
          setCurrent((prev) => ({
            card: response.nextDueCard!,
            previews: response.intervalPreviews,
            round: prev.round + 1,
          }));
        } else {
          setSessionComplete(true);
        }
      },
      (failure: unknown) =>
        setError(failure instanceof Error ? failure.message : "Could not save your rating.")
    );
  };

  const totalCards = Math.max(initialTotal, reviewed + remainingDue);
  const currentNumber = Math.min(totalCards, reviewed + 1);

  return (
    <div data-testid="flashcard-review-session">
      <FlashcardReviewCard
        key={sessionComplete ? "complete" : `${current.card.id}-${current.round}`}
        cards={sessionComplete ? [] : [current.card]}
        sessionProgress={{
          current: currentNumber,
          total: totalCards,
          remaining: Math.max(0, remainingDue),
        }}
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
