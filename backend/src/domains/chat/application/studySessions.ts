import {
  FlashcardsConversationSnapshotSchema,
  TeachbackSessionStateSchema,
  TeachingPracticeSessionStateSchema,
  type CodingChallenge,
  type CodingGradeResult,
  type DebugLabChallenge,
  type DebugLabGradeResult,
  type FlashcardsConversationSnapshot,
  type SqlChallenge,
  type SqlGradeResult,
  type TeachbackSessionState,
  type TeachingPracticeSessionState,
} from "@charan-interiors/contracts";
import {
  StudyStateRepository,
  type StudyStateKind,
  type StudyStateOwner,
} from "../repositories/studyStateRepository.js";
import { ExerciseStore, type ExerciseGrade, type ExerciseSnapshot } from "./exerciseStore.js";
import { FlashcardsStore } from "./flashcardsStore.js";
import { TeachbackSessionStore } from "./teachbackTools.js";
import { TeachingPracticeSessionStore } from "./teachingPracticeState.js";

export type { StudyStateOwner };

/**
 * What a study mode keeps for a conversation. The database has the only copy, so a restart,
 * another server and two requests at the same time all work with the same state.
 */
export interface StudySessions<Store> {
  /** The stored state. Changes to this store aren't kept. */
  read(owner: StudyStateOwner): Promise<Store>;
  /**
   * Keeps what `change` does to the store. It runs again if another request changed the stored
   * state in the meantime, so it must not have any other effect.
   */
  change<Result>(
    owner: StudyStateOwner,
    change: (store: Store) => Result | Promise<Result>
  ): Promise<Result>;
  delete(owner: StudyStateOwner): Promise<void>;
}

function studySessions<State extends { updatedAt: number }, Store>(params: {
  kind: StudyStateKind<State>;
  open: (state: State | null) => Store;
  close: (store: Store, owner: StudyStateOwner) => State | null;
}): StudySessions<Store> {
  const { kind, open, close } = params;
  return {
    read: async (owner) =>
      open(await new StudyStateRepository(kind).get(owner.userId, owner.conversationId)),
    change: (owner, change) =>
      new StudyStateRepository(kind).change(owner.userId, owner.conversationId, async (state) => {
        const store = open(state);
        const result = await change(store);
        return { next: close(store, owner), result };
      }),
    delete: ({ userId, conversationId }) =>
      new StudyStateRepository(kind).delete(userId, conversationId),
  };
}

function exerciseSessions<Exercise extends { id: string }, Grade extends ExerciseGrade>(
  keyPrefix: string
): StudySessions<ExerciseStore<Exercise, Grade>> {
  return studySessions<ExerciseSnapshot<Exercise, Grade>, ExerciseStore<Exercise, Grade>>({
    kind: {
      table: "coding_challenge_sessions",
      keyPrefix,
      isReplaceable: true,
      parse: (stored, { userId, conversationId }) => {
        const snapshot = stored as ExerciseSnapshot<Exercise, Grade>;
        const isOwn = snapshot.ownerId === userId && snapshot.conversationId === conversationId;
        return snapshot.version === 1 && isOwn && Array.isArray(snapshot.records) ? snapshot : null;
      },
    },
    open: (snapshot) => {
      const store = new ExerciseStore<Exercise, Grade>();
      if (snapshot) store.restore(snapshot);
      return store;
    },
    close: (store, { userId, conversationId }) => store.snapshot(userId, conversationId),
  });
}

export const codingSessions = exerciseSessions<CodingChallenge, CodingGradeResult>("");
export const debugSessions = exerciseSessions<DebugLabChallenge, DebugLabGradeResult>("debug:");
export const sqlSessions = exerciseSessions<SqlChallenge, SqlGradeResult>("sql:");

const FLASHCARDS: StudyStateKind<FlashcardsConversationSnapshot> = {
  // Cards are kept for years: what can't be read is reported, never replaced.
  table: "flashcards_sessions",
  parse: (stored, { userId, conversationId }) => {
    const { data } = FlashcardsConversationSnapshotSchema.safeParse(stored);
    return data?.ownerId === userId && data.conversationId === conversationId
      ? (data as FlashcardsConversationSnapshot)
      : null;
  },
};

export const flashcardSessions = studySessions<FlashcardsConversationSnapshot, FlashcardsStore>({
  kind: FLASHCARDS,
  open: (snapshot) => {
    const store = new FlashcardsStore();
    if (snapshot) store.restoreConversationSnapshot(snapshot);
    return store;
  },
  close: (store, { userId, conversationId }) =>
    store.exportConversationSnapshot(userId, conversationId),
});

/** The cards of all conversations and documents of a user. */
export function listFlashcardSnapshots(userId: string): Promise<FlashcardsConversationSnapshot[]> {
  return new StudyStateRepository(FLASHCARDS).listByUser(userId);
}

export const teachbackSessions = studySessions<TeachbackSessionState, TeachbackSessionStore>({
  kind: {
    table: "teaching_practice_sessions",
    keyPrefix: "teachback:",
    isReplaceable: true,
    parse: (stored, { conversationId }) => {
      const { data } = TeachbackSessionStateSchema.safeParse(stored);
      return data?.conversationId === conversationId ? (data as TeachbackSessionState) : null;
    },
  },
  open: (session) => {
    const store = new TeachbackSessionStore();
    if (session) store.restore(session);
    return store;
  },
  close: (store) => store.current ?? null,
});

/** /teaching, /practice and /diagnose. */
export const lessonSessions = studySessions<
  TeachingPracticeSessionState,
  TeachingPracticeSessionStore
>({
  kind: {
    table: "teaching_practice_sessions",
    isReplaceable: true,
    parse: (stored, { conversationId }) => {
      const { data } = TeachingPracticeSessionStateSchema.safeParse(stored);
      return data?.conversationId === conversationId
        ? (data as TeachingPracticeSessionState)
        : null;
    },
  },
  open: (session) => {
    const store = new TeachingPracticeSessionStore();
    if (session) store.restore(session);
    return store;
  },
  close: (store, { conversationId }) => store.get(conversationId) ?? null,
});

/** Forgets the exercises and lessons of a deleted chat. The learner goes on reviewing its cards. */
export async function deleteStudySessions(owner: StudyStateOwner): Promise<void> {
  const sessions = [codingSessions, debugSessions, sqlSessions, teachbackSessions, lessonSessions];
  await Promise.all(sessions.map((kind) => kind.delete(owner)));
}
