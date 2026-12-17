import {
  CodingChallengeMetadataSchema,
  type CodingChallengeMetadata,
} from "@charan-interiors/contracts";
import type { ChatMessage } from "../components/chatTypes";

/** Validates `coding` metadata from a stream `done` event or persisted message. */
export function parseCodingChallengeMetadata(raw: unknown): CodingChallengeMetadata | undefined {
  if (raw === undefined || raw === null) return undefined;
  const parsed = CodingChallengeMetadataSchema.safeParse(raw);
  return parsed.success ? (parsed.data as CodingChallengeMetadata) : undefined;
}

/**
 * True on the assistant message where this coding challenge ID first appeared,
 * so `CodingChallengeCard` renders once instead of repeating on every follow-up reply.
 */
export function introducesCodingChallenge(
  messages: readonly ChatMessage[],
  index: number
): boolean {
  const challengeId = messages[index]?.coding?.challenge?.id;
  if (!challengeId) return false;
  for (let i = index - 1; i >= 0; i -= 1) {
    const previous = messages[i];
    if (previous?.role !== "assistant" || !previous.coding) continue;
    return previous.coding.challenge?.id !== challengeId;
  }
  return true;
}
