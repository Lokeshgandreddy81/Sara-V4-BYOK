import { useCallback, useEffect, useState } from "react";
import type {
  FlashcardDueQueueResponse,
  FlashcardsMetadata,
  LearnerFlashcard,
  ReviewRating,
} from "@charan-interiors/contracts";
import { fetchDueFlashcards, fetchFlashcardDeck, rateFlashcard } from "./learningCardsApi";

const UPDATED_EVENT = "sara:flashcards-updated";
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/** Tells everything that shows cards or counts them that they are different now. */
export function notifyFlashcardsUpdated(): void {
  window.dispatchEvent(new CustomEvent(UPDATED_EVENT));
}

/** Loads after each change. Only the last answer counts, so that an old one can't undo it. */
function loadAfterUpdates<Data>(
  load: () => Promise<Data>,
  show: (data: Data) => void,
  // What is shown stays until the next change.
  fail: (error: unknown) => void = () => undefined
) {
  let latest = 0;
  const reload = () => {
    latest += 1;
    const request = latest;
    load().then(
      (data) => {
        if (request === latest) show(data);
      },
      (error: unknown) => {
        if (request === latest) fail(error);
      }
    );
  };
  window.addEventListener(UPDATED_EVENT, reload);
  const stop = () => {
    latest = -1;
    window.removeEventListener(UPDATED_EVENT, reload);
  };
  return { reload, stop };
}

/** Another object after every load, also after one that failed. */
export interface DueFlashcards {
  /** What was loaded last. */
  queue: FlashcardDueQueueResponse | null;
  error: string | null;
}

const NOT_LOADED: DueFlashcards = { queue: null, error: null };

/** The due cards of all chats and documents, kept up to date. */
export function useDueFlashcards(userId: string | undefined): DueFlashcards {
  const [loaded, setLoaded] = useState<{ userId: string; due: DueFlashcards } | null>(null);
  useEffect(() => {
    if (!userId) return;
    const { reload, stop } = loadAfterUpdates(
      () => fetchDueFlashcards(userId),
      (queue) => setLoaded({ userId, due: { queue, error: null } }),
      (error) =>
        setLoaded((previous) => ({
          userId,
          due: {
            queue: previous?.userId === userId ? previous.due.queue : null,
            error: error instanceof Error ? error.message : "Could not load the due cards.",
          },
        }))
    );
    reload();
    return stop;
  }, [userId]);

  const due = loaded && loaded.userId === userId ? loaded.due : NOT_LOADED;
  const nextDue = due.queue?.nextDue;
  useEffect(() => {
    if (!nextDue) return;
    // A little later, so that the server's clock agrees that the card is due.
    const wait = Math.max(5_000, nextDue - Date.now() + 1_000);
    if (wait > MAX_TIMEOUT_MS) return;
    const timer = window.setTimeout(notifyFlashcardsUpdated, wait);
    return () => window.clearTimeout(timer);
  }, [nextDue]);
  return due;
}

/**
 * The cards of a chat as they are now. `stored` is what its last answer says about them, which is
 * out of date as soon as a card is rated; it is shown until the current state is loaded.
 */
export function useFlashcardDeck(
  userId: string | undefined,
  conversationId: string | undefined,
  stored: FlashcardsMetadata | undefined
) {
  const storedKey = stored && conversationId ? `${conversationId} ${JSON.stringify(stored)}` : "";
  const [current, setCurrent] = useState<{ storedKey: string; deck: FlashcardsMetadata } | null>(
    null
  );
  useEffect(() => {
    if (!storedKey || !conversationId) return;
    const { stop } = loadAfterUpdates(
      () => fetchFlashcardDeck(conversationId, userId),
      (deck) => {
        if (deck) setCurrent({ storedKey, deck });
      }
    );
    // An answer with other cards than before also changes how many are due.
    notifyFlashcardsUpdated();
    return stop;
  }, [conversationId, storedKey, userId]);

  const deck = current?.storedKey === storedKey ? current.deck : stored;
  const rate = useCallback(
    async (card: LearnerFlashcard, rating: ReviewRating) => {
      if (!conversationId) throw new Error("Flashcards need a saved conversation.");
      const { stats, nextDueCard, intervalPreviews } = await rateFlashcard(
        conversationId,
        card,
        rating,
        userId
      );
      if (deck) {
        const { dueCard: _rated, intervalPreviews: _previews, ...rest } = deck;
        setCurrent({
          storedKey,
          deck: {
            ...rest,
            stats,
            dueCount: stats.dueNow,
            ...(nextDueCard ? { dueCard: nextDueCard } : {}),
            ...(intervalPreviews ? { intervalPreviews } : {}),
          },
        });
      }
      notifyFlashcardsUpdated();
    },
    [conversationId, deck, storedKey, userId]
  );
  return { deck, rate };
}
