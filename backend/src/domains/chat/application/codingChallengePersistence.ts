import { CodingChallengeStateRepository } from "../repositories/codingChallengeStateRepository.js";
import { codingChallengeStore } from "./codingChallengesTools.js";

/**
 * /coding state outlives the process: load from the database before a turn or
 * submit/reveal action and save back after mutations.
 */
export async function loadCodingChallengeState(
  userId: string | undefined,
  conversationId: string | undefined,
  repository: CodingChallengeStateRepository = new CodingChallengeStateRepository()
): Promise<void> {
  if (!userId || !conversationId) return;
  try {
    const stored = await repository.get(userId, conversationId);
    if (stored) codingChallengeStore.restoreConversationSnapshot(stored);
  } catch (error) {
    console.warn("[coding] could not load session state", error);
  }
}

export async function saveCodingChallengeState(
  userId: string | undefined,
  conversationId: string | undefined,
  repository: CodingChallengeStateRepository = new CodingChallengeStateRepository()
): Promise<void> {
  if (!userId || !conversationId) return;
  const snapshot = codingChallengeStore.exportConversationSnapshot(userId, conversationId);
  if (!snapshot) return;
  try {
    await repository.save(userId, snapshot);
  } catch (error) {
    console.warn("[coding] could not save session state", error);
  }
}
