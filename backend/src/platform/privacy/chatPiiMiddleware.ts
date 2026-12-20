import {
  redactPiiForProvider,
  type PiiCategory,
} from "./piiRedactor.js";

export interface RedactableChatMessage {
  role: string;
  content: string;
}

export interface RedactableContextFile {
  name?: string;
  content?: string;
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

function emptyCounts(): Record<PiiCategory, number> {
  return {
    EMAIL: 0,
    PHONE: 0,
    AADHAAR: 0,
    PAN: 0,
    CARD: 0,
    SSN: 0,
  };
}

export function mergePiiSummaries(
  a: ChatPiiRedactionSummary,
  b: ChatPiiRedactionSummary
): ChatPiiRedactionSummary {
  const counts = emptyCounts();
  for (const key of Object.keys(counts) as PiiCategory[]) {
    counts[key] = a.counts[key] + b.counts[key];
  }
  return {
    totalRedacted: a.totalRedacted + b.totalRedacted,
    counts,
  };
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
  const counts = emptyCounts();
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

/**
 * Deterministically redacts PII inside attached context files (`payload.context.projectFiles`,
 * supporting both raw string entries and `{ name, content }` objects) before sending to
 * third-party BYOK LLM providers.
 */
export function redactChatContextFilesForProvider<T extends string | RedactableContextFile>(
  files: readonly T[]
): {
  files: T[];
  summary: ChatPiiRedactionSummary;
} {
  const counts = emptyCounts();
  let totalRedacted = 0;

  const redactedFiles = files.map((file): T => {
    if (typeof file === "string") {
      if (file.length === 0) return file;
      const result = redactPiiForProvider(file);
      if (result.replacements.length === 0) return file;
      totalRedacted += result.replacements.length;
      for (const key of Object.keys(counts) as PiiCategory[]) {
        counts[key] += result.counts[key];
      }
      return result.redactedText as T;
    }
    if (typeof file.content !== "string" || file.content.length === 0) {
      return file;
    }
    const result = redactPiiForProvider(file.content);
    if (result.replacements.length === 0) {
      return file;
    }
    totalRedacted += result.replacements.length;
    for (const key of Object.keys(counts) as PiiCategory[]) {
      counts[key] += result.counts[key];
    }
    return {
      ...(file as RedactableContextFile),
      content: result.redactedText,
    } as T;
  });

  return {
    files: redactedFiles,
    summary: {
      totalRedacted,
      counts,
    },
  };
}
