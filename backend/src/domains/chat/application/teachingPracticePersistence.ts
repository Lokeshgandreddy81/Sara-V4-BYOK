import { TeachingPracticeStateRepository } from "../repositories/teachingPracticeStateRepository.js";
import { teachingPracticeSessionStore } from "./teachingPracticeState.js";

/**
 * /teaching and /practice state outlives the process: it is loaded from the database
 * before a turn and saved after it. The database copy wins over the in-memory cache so
 * that several server instances (or a restart) see the same phase, plan and open question.
 */
export async function loadTeachingPracticeState(
  userId: string | undefined,
  conversationId: string | undefined,
  repository: TeachingPracticeStateRepository = new TeachingPracticeStateRepository()
): Promise<void> {
  if (!userId || !conversationId) return;
  try {
    const stored = await repository.get(userId, conversationId);
    if (stored) teachingPracticeSessionStore.restore(stored);
  } catch (error) {
    console.warn("[teaching-practice] could not load session state", error);
  }
}

export async function saveTeachingPracticeState(
  userId: string | undefined,
  conversationId: string | undefined,
  repository: TeachingPracticeStateRepository = new TeachingPracticeStateRepository()
): Promise<void> {
  if (!userId || !conversationId) return;
  const state = teachingPracticeSessionStore.get(conversationId);
  if (!state) return;
  try {
    await repository.save(userId, state);
  } catch (error) {
    console.warn("[teaching-practice] could not save session state", error);
  }
}
