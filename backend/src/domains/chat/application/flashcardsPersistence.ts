import { FlashcardsStateRepository } from "../repositories/flashcardsStateRepository.js";
import { flashcardsStore } from "./flashcardsStore.js";

/**
 * /flashcards state outlives the process: load from the database before a turn or
 * reveal/rate action and save back after mutations.
 */
export async function loadFlashcardsState(
  userId: string | undefined,
  conversationId: string | undefined,
  repository: FlashcardsStateRepository = new FlashcardsStateRepository()
): Promise<void> {
  if (!userId || !conversationId) return;
  try {
    const stored = await repository.get(userId, conversationId);
    if (stored) flashcardsStore.restoreConversationSnapshot(stored);
  } catch (error) {
    console.warn("[flashcards] could not load session state", error);
  }
}

export async function saveFlashcardsState(
  userId: string | undefined,
  conversationId: string | undefined,
  repository: FlashcardsStateRepository = new FlashcardsStateRepository()
): Promise<void> {
  if (!userId || !conversationId) return;
  const snapshot = flashcardsStore.exportConversationSnapshot(userId, conversationId);
  if (!snapshot) return;
  try {
    await repository.save(userId, snapshot);
  } catch (error) {
    console.warn("[flashcards] could not save session state", error);
  }
}
