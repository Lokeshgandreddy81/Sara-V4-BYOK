import { FlashcardsMetadataSchema, type FlashcardsMetadata } from "@charan-interiors/contracts";
import type { ChatMessage } from "../components/chatTypes";

/** Validates `flashcards` metadata from a stream `done` event or persisted message. */
export function parseFlashcardsMetadata(raw: unknown): FlashcardsMetadata | undefined {
  if (raw === undefined || raw === null) return undefined;
  const parsed = FlashcardsMetadataSchema.safeParse(raw);
  return parsed.success ? (parsed.data as FlashcardsMetadata) : undefined;
}

/**
 * True on the assistant message where this deck (or its card count / due count snapshot)
 * first appeared, so `FlashcardDeckSummary` renders once instead of repeating under every reply.
 */
export function introducesFlashcardsDeck(messages: readonly ChatMessage[], index: number): boolean {
  const deck = messages[index]?.flashcards?.deck;
  if (!deck) return false;
  const fingerprint = `${deck.id}:${deck.cardIds.length}:${deck.updatedAt}`;
  for (let i = index - 1; i >= 0; i -= 1) {
    const previous = messages[i];
    if (previous?.role !== "assistant" || !previous.flashcards?.deck) continue;
    const prevDeck = previous.flashcards.deck;
    return `${prevDeck.id}:${prevDeck.cardIds.length}:${prevDeck.updatedAt}` !== fingerprint;
  }
  return true;
}

/**
 * True on the assistant message where this due flashcard first appeared,
 * so the review card renders once per card transition instead of repeating on follow-ups.
 */
export function introducesDueFlashcard(messages: readonly ChatMessage[], index: number): boolean {
  const dueCardId = messages[index]?.flashcards?.dueCard?.id;
  if (!dueCardId) return false;
  for (let i = index - 1; i >= 0; i -= 1) {
    const previous = messages[i];
    if (previous?.role !== "assistant" || !previous.flashcards) continue;
    return previous.flashcards.dueCard?.id !== dueCardId;
  }
  return true;
}
