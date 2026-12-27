export interface CodingChallengeDraft {
  code: string;
  language: string;
}

export type CodingChallengeDraftPatch = Partial<CodingChallengeDraft>;

export interface CodingChallengeDraftConversationIdentity {
  isTemporaryChat: boolean;
  conversationId: string | null;
  temporaryRunKey: string | null;
}

export function getCodingChallengeDraftConversationKey(
  identity: CodingChallengeDraftConversationIdentity
): string {
  return JSON.stringify([
    identity.isTemporaryChat ? "temporary" : "saved",
    identity.isTemporaryChat ? identity.temporaryRunKey : identity.conversationId,
  ]);
}

export function shouldRenderInlineCodingChallenge(
  challengeId: string,
  activeWorkspaceChallengeId?: string | null
): boolean {
  return challengeId !== activeWorkspaceChallengeId;
}

function getDraftKey(conversationId: string | null, challengeId: string): string {
  return JSON.stringify([conversationId, challengeId]);
}

/** In-memory owner for one editable coding draft per conversation and challenge. */
export class CodingChallengeDraftStore {
  private readonly drafts = new Map<string, CodingChallengeDraft>();
  private readonly listeners = new Map<string, Set<() => void>>();

  getDraft(
    conversationId: string | null,
    challengeId: string,
    fallback: CodingChallengeDraft
  ): CodingChallengeDraft {
    return this.drafts.get(getDraftKey(conversationId, challengeId)) ?? fallback;
  }

  updateDraft(
    conversationId: string | null,
    challengeId: string,
    fallback: CodingChallengeDraft,
    patch: CodingChallengeDraftPatch
  ): void {
    const key = getDraftKey(conversationId, challengeId);
    const current = this.drafts.get(key) ?? fallback;
    const next = { ...current, ...patch };
    if (current.code === next.code && current.language === next.language) return;

    this.drafts.set(key, next);
    this.listeners.get(key)?.forEach((listener) => listener());
  }

  subscribe(conversationId: string | null, challengeId: string, listener: () => void): () => void {
    const key = getDraftKey(conversationId, challengeId);
    const listeners = this.listeners.get(key) ?? new Set<() => void>();
    listeners.add(listener);
    this.listeners.set(key, listeners);

    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.listeners.delete(key);
    };
  }
}
