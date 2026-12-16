import type { ChatMessage } from "./chatTypes";

export interface ScrubberTurn {
  /** Primary DOM message ID to jump to when clicked (user prompt, or fallback assistant message). */
  id: string;
  /** All message IDs belonging to this Q&A turn (used by scroll-spy). */
  messageIds: string[];
  turnNumber: number;
  speaker: "You" | "Sara";
  promptPreview: string;
  replyPreview: string | null;
  timestamp?: string;
}

export type ScrubberDashTier = "hovered" | "neighbor" | "active" | "idle";

const CODE_FENCE_PATTERN = /```([a-zA-Z0-9_-]*)\n[\s\S]*?(?:```|$)/g;

/**
 * Strips noisy markdown / visual code fences into a concise single-line preview for the scrubber card.
 */
export function summarizeScrubberText(rawContent: string, maxLength = 180): string {
  if (!rawContent) return "";

  const normalized = rawContent
    .replace(CODE_FENCE_PATTERN, (_, lang: string) => {
      const tag = lang.trim().toLowerCase();
      if (!tag) return " [code] ";
      if (tag === "mermaid") return " [diagram] ";
      if (tag.startsWith("sara-ui")) return " [visual] ";
      return ` [${tag}] `;
    })
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/(\*\*|__|~~|`)/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 1).replace(/[.,;:!?…\s]+$/u, "")}…`;
}

export function formatScrubberTimestamp(raw?: string | number | null): string | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (typeof raw === "string" && /^\d{1,2}:\d{2}(\s?[AP]M)?$/i.test(raw.trim())) {
    return raw.trim();
  }
  const parsed = typeof raw === "number" ? new Date(raw) : new Date(raw);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return parsed.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatAttachmentFallback(message: ChatMessage): string {
  const count = message.attachments?.length ?? 0;
  if (count === 0) return "";
  if (count === 1) return message.attachments?.[0]?.name || "Attached file";
  return `${count} attached files`;
}

/** Below this many turns the rail is a lone dash that reads as a glitch, not navigation. */
export const MIN_SCRUBBER_TURNS = 3;

/**
 * Groups linear chat messages into Antigravity-style Q&A turn markers so each dash
 * targets a question and tracks its trailing answer(s).
 */
export function buildScrubberTurns(messages: readonly ChatMessage[]): ScrubberTurn[] {
  const turns: ScrubberTurn[] = [];

  for (const message of messages) {
    if (message.role === "user") {
      const promptText =
        summarizeScrubberText(message.content) || formatAttachmentFallback(message) || "Prompt";
      turns.push({
        id: message.id,
        messageIds: [message.id],
        turnNumber: turns.length + 1,
        speaker: "You",
        promptPreview: promptText,
        replyPreview: null,
        timestamp: formatScrubberTimestamp(message.timestamp),
      });
      continue;
    }

    const currentTurn = turns[turns.length - 1];
    const replySummary = summarizeScrubberText(message.content, 120);

    if (currentTurn && currentTurn.speaker === "You") {
      currentTurn.messageIds.push(message.id);
      if (!currentTurn.replyPreview && replySummary) {
        currentTurn.replyPreview = replySummary;
      }
      if (!currentTurn.timestamp && message.timestamp) {
        currentTurn.timestamp = formatScrubberTimestamp(message.timestamp);
      }
      continue;
    }

    turns.push({
      id: message.id,
      messageIds: [message.id],
      turnNumber: turns.length + 1,
      speaker: "Sara",
      promptPreview: replySummary || (message.isThinking ? "Thinking…" : "Response"),
      replyPreview: null,
      timestamp: formatScrubberTimestamp(message.timestamp),
    });
  }

  return turns;
}

export interface TurnLayoutRect {
  top: number;
  bottom: number;
}

/**
 * Computes which Q&A turn currently occupies the user's reading focus line.
 */
export function resolveActiveScrubberTurnId(
  turns: readonly ScrubberTurn[],
  rectsByMessageId: ReadonlyMap<string, TurnLayoutRect>,
  viewportTop: number,
  viewportHeight: number,
  isNearBottom: boolean
): string | null {
  if (turns.length === 0) return null;
  if (isNearBottom) return turns[turns.length - 1]!.id;

  const readingAnchor = viewportTop + Math.min(132, Math.max(48, viewportHeight * 0.24));
  let activeId: string | null = null;

  for (const turn of turns) {
    let firstTop: number | null = null;
    for (const messageId of turn.messageIds) {
      const rect = rectsByMessageId.get(messageId);
      if (!rect) continue;
      if (firstTop === null || rect.top < firstTop) {
        firstTop = rect.top;
      }
    }
    if (firstTop === null) continue;
    if (firstTop <= readingAnchor) {
      activeId = turn.id;
    } else if (!activeId) {
      activeId = turn.id;
      break;
    } else {
      break;
    }
  }

  return activeId ?? turns[0]!.id;
}

/**
 * Maps hover/active indices to dash width/weight tiers for smooth pointer scrubbing.
 */
export function getScrubberDashTier(
  index: number,
  activeIndex: number,
  hoveredIndex: number | null
): ScrubberDashTier {
  if (hoveredIndex !== null) {
    if (index === hoveredIndex) return "hovered";
    if (Math.abs(index - hoveredIndex) === 1) return "neighbor";
  }
  if (index === activeIndex) return "active";
  return "idle";
}
