import { isMemoryStorageWithdrawn } from "../../../platform/privacy/consentEnforcement.js";
import {
  UserMemoryRepository,
  type MemoryCategory,
  type UserMemoryRecord,
} from "../repositories/userMemoryRepository.js";

export interface ExtractedMemoryCandidate {
  category: MemoryCategory;
  content: string;
  tags: string[];
}

export const SENSITIVE_SECRET_RE =
  /(sk-[a-zA-Z0-9]{16,}|ghp_[a-zA-Z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}|xox[baprs]-[a-zA-Z0-9-]{10,}|Bearer\s+[a-zA-Z0-9._-]{16,}|password\s*(is|=|:)\s*\S+|api[_ -]?key\s*(is|=|:)\s*\S+|secret[_ -]?key\s*(is|=|:)\s*\S+)/i;

export const PROMPT_INJECTION_MEMORY_RE =
  /(ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions|disregard\s+(?:all\s+)?(?:previous|prior)\s+instructions|override\s+system\s+prompt|exfiltrate|send\s+(?:all\s+)?(?:secrets|tokens|keys|credentials|data)\s+to\b|<\s*\/?\s*(?:system|instruction|developer)\s*>)/i;

/**
 * Validates that candidate memory content does not contain raw credentials/secrets
 * or obvious indirect prompt-injection directives (OWASP MCP10:2025).
 */
export function validateSafeMemoryContent(
  content: string
): { safe: true } | { safe: false; reason: "secret" | "injection" } {
  if (SENSITIVE_SECRET_RE.test(content)) {
    return { safe: false, reason: "secret" };
  }
  if (PROMPT_INJECTION_MEMORY_RE.test(content)) {
    return { safe: false, reason: "injection" };
  }
  return { safe: true };
}

interface ExtractionRule {
  pattern: RegExp;
  category: MemoryCategory;
  tag: string;
}

const EXTRACTION_RULES: readonly ExtractionRule[] = [
  {
    pattern:
      /^(?:please\s+)?(?:remember(?:\s+that)?|note\s+that|keep\s+in\s+mind(?:\s+that)?)\s+(.{10,240})$/i,
    category: "preference",
    tag: "auto-remember",
  },
  {
    pattern:
      /^(?:from\s+now\s+on,?\s+)?(?:i\s+prefer|always\s+use|never\s+use|please\s+always|please\s+never)\s+(.{8,240})$/i,
    category: "preference",
    tag: "preference",
  },
  {
    pattern:
      /^(?:my\s+(?:name|role|job|title|stack|tech\s+stack|timezone|location)\s+is|i\s+work\s+(?:as|at|on)|i\s+am\s+(?:a|an|building|working\s+on))\s+(.{6,240})$/i,
    category: "fact",
    tag: "profile",
  },
  {
    pattern:
      /^(?:our\s+(?:project|repo|team|app|codebase)|my\s+(?:project|repo|app|codebase))\s+(?:is|uses|runs|targets)\s+(.{6,240})$/i,
    category: "project",
    tag: "project",
  },
  {
    pattern: /^(?:my\s+workflow\s+is|whenever\s+i\s+ask\s+for)\s+(.{10,240})$/i,
    category: "workflow",
    tag: "workflow",
  },
];

/**
 * Deterministically extracts durable user preferences, project facts, and workflow rules
 * from a chat message without extra LLM calls, while filtering out questions and secrets.
 */
export function extractDurableMemoriesFromMessage(userMessage: string): ExtractedMemoryCandidate[] {
  const trimmed = userMessage.trim();
  if (trimmed.length < 14 || trimmed.length > 4_000) return [];
  if (SENSITIVE_SECRET_RE.test(trimmed)) return [];

  const sentences = trimmed
    .split(/(?<=[.!])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 14 && s.length <= 260 && !s.endsWith("?"));

  const results: ExtractedMemoryCandidate[] = [];
  const seen = new Set<string>();

  for (const sentence of sentences) {
    if (SENSITIVE_SECRET_RE.test(sentence)) continue;
    for (const rule of EXTRACTION_RULES) {
      if (!rule.pattern.test(sentence)) continue;
      const normalized = sentence.replace(/\s+/g, " ").trim();
      const key = normalized.toLowerCase();
      if (seen.has(key)) break;
      seen.add(key);
      results.push({
        category: rule.category,
        content: normalized,
        tags: ["auto", rule.tag],
      });
      break;
    }
    if (results.length >= 3) break;
  }

  return results;
}

/**
 * Captures durable memories from a user chat turn when the user has auto-capture enabled.
 * Safe and best-effort: never throws or interrupts chat execution.
 */
export async function captureAutoMemoriesForTurn(
  userId: string | null | undefined,
  userMessage: string | undefined,
  conversationId?: string | undefined,
  repo?: UserMemoryRepository | undefined
): Promise<UserMemoryRecord[]> {
  if (!userId || !userMessage?.trim()) return [];
  try {
    if (await isMemoryStorageWithdrawn(userId)) return [];
    const memoryRepo = repo ?? new UserMemoryRepository();
    const settings = await memoryRepo.getSettings(userId);
    if (!settings.autoCaptureEnabled) return [];

    const candidates = extractDurableMemoriesFromMessage(userMessage);
    if (candidates.length === 0) return [];

    const saved: UserMemoryRecord[] = [];
    for (const candidate of candidates) {
      saved.push(
        await memoryRepo.save(userId, {
          category: candidate.category,
          content: candidate.content,
          tags: candidate.tags,
          source: "auto",
          ...(conversationId ? { sourceConversationId: conversationId } : {}),
        })
      );
    }
    return saved;
  } catch {
    return [];
  }
}
