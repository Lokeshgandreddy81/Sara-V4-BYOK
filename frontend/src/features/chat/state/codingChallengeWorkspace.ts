import type { SanitizedCodingChallenge, CodingGradeResult } from "@charan-interiors/contracts";
import type { ChatMessage } from "../components/chatTypes";

export interface CodingWorkspaceConversationIdentity {
  isTemporaryChat: boolean;
  conversationId: string | null;
  temporaryRunKey: string | null;
}

export interface CodingWorkspaceChallengeTarget {
  messageId: string;
  challenge: SanitizedCodingChallenge;
  grade: CodingGradeResult | null;
}

export function sameCodingWorkspaceConversation(
  left: CodingWorkspaceConversationIdentity,
  right: CodingWorkspaceConversationIdentity
): boolean {
  if (left.isTemporaryChat !== right.isTemporaryChat) return false;
  return left.isTemporaryChat
    ? left.temporaryRunKey === right.temporaryRunKey
    : left.conversationId === right.conversationId;
}

/** Resolve the requested challenge from this conversation only; never substitute another ID. */
export function resolveCodingWorkspaceChallenge(
  messages: readonly ChatMessage[],
  targetId: string
): CodingWorkspaceChallengeTarget | null {
  if (!targetId) return null;

  let matchedMessage: CodingWorkspaceChallengeTarget | null = null;
  let matchedGrade: CodingGradeResult | null = null;

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role !== "assistant" || message.coding?.challenge?.id !== targetId) continue;

    if (!matchedMessage && message.coding?.challenge) {
      matchedMessage = {
        messageId: message.id,
        challenge: message.coding.challenge,
        grade: null,
      };
    }

    const grade = message.coding?.lastGrade;
    if (!matchedGrade && grade?.challengeId === targetId) matchedGrade = grade;
  }

  return matchedMessage ? { ...matchedMessage, grade: matchedGrade } : null;
}
