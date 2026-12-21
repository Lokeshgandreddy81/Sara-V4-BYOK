import type { FlashcardsConversationSnapshot } from "@charan-interiors/contracts";
import { FlashcardsStateRepository } from "../repositories/flashcardsStateRepository.js";
import { flashcardsStore } from "./flashcardsStore.js";

/**
 * Loads all persisted /flashcards snapshots for a user directly from the database
 * (never relying on the single-process in-memory singleton).
 */
export async function listFlashcardsSnapshotsForUser(
  userId: string | undefined,
  repository: FlashcardsStateRepository = new FlashcardsStateRepository()
): Promise<FlashcardsConversationSnapshot[]> {
  if (!userId) return [];
  try {
    return await repository.listByUser(userId);
  } catch (error) {
    console.warn("[flashcards] could not list user snapshots", error);
    return [];
  }
}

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
