import {
  redactPiiForProvider,
  type PiiCategory,
} from "./piiRedactor.js";

export interface RedactableChatMessage {
  role: string;
  content: string;
}

export interface ChatPiiRedactionSummary {
  totalRedacted: number;
  counts: Record<PiiCategory, number>;
}

const TRUTHY_HEADER_VALUES = new Set(["1", "true", "yes", "on"]);

export function isPiiRedactionHeaderEnabled(
  headerValue: string | undefined | null
): boolean {
  if (!headerValue) return false;
  return TRUTHY_HEADER_VALUES.has(headerValue.trim().toLowerCase());
}

/**
 * Deterministically redacts PII across chat messages before forwarding to a
 * third-party BYOK LLM provider. Preserves all extra message properties.
 */
export function redactChatMessagesForProvider<T extends RedactableChatMessage>(
  messages: readonly T[]
): {
  messages: T[];
  summary: ChatPiiRedactionSummary;
} {
  const counts: Record<PiiCategory, number> = {
    EMAIL: 0,
    PHONE: 0,
    AADHAAR: 0,
    PAN: 0,
    CARD: 0,
    SSN: 0,
  };
  let totalRedacted = 0;

  const redactedMessages = messages.map((message) => {
    if (typeof message.content !== "string" || message.content.length === 0) {
      return message;
    }
    const result = redactPiiForProvider(message.content);
    if (result.replacements.length === 0) {
      return message;
    }
    totalRedacted += result.replacements.length;
    for (const key of Object.keys(counts) as PiiCategory[]) {
      counts[key] += result.counts[key];
    }
    return {
      ...message,
      content: result.redactedText,
    };
  });

  return {
    messages: redactedMessages,
    summary: {
      totalRedacted,
      counts,
    },
  };
}
