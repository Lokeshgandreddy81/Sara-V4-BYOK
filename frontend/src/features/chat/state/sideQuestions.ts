import type { ChatConversation, ChatMessage } from "../components/chatTypes";
import { pickChatModeMetadata } from "./modeMetadata";

/**
 * /side, as in LearnHarness: a side question opens its own thread beside the lesson.
 * A separate helper answers it with the lesson quoted read-only, and the teacher sees
 * the new exchanges with the learner's next lesson message.
 */

export function parseSideCommand(text: string): { question: string } | null {
  const match = text.trim().match(/^\/side(?:\s+([\s\S]*))?$/i);
  if (!match) return null;
  return { question: match[1]?.trim() ?? "" };
}

/** The lesson's messages as the side thread shows them: text only, no live cards. */
export function lessonMessagesForSideThread(messages: readonly ChatMessage[]): ChatMessage[] {
  return messages.map((message) => {
    const copy: ChatMessage = { ...message };
    for (const key of Object.keys(pickChatModeMetadata(message))) {
      delete (copy as unknown as Record<string, unknown>)[key];
    }
    return copy;
  });
}

export interface SideExchange {
  question: string;
  answer: string;
}

/**
 * Side exchanges the teacher has not seen yet. `delivered` counts, per side thread,
 * how many of its own messages were already handed over.
 */
export function collectSideExchanges(
  threads: readonly ChatConversation[],
  delivered: Readonly<Record<string, number>>
): { exchanges: SideExchange[]; delivered: Record<string, number> } {
  const exchanges: SideExchange[] = [];
  const next: Record<string, number> = { ...delivered };
  for (const thread of threads) {
    const own = thread.messages.slice(thread.sideParentMessageCount ?? 0);
    let index = delivered[thread.id] ?? 0;
    while (index < own.length) {
      const question = own[index];
      const answer = own[index + 1];
      if (question?.role !== "user") {
        index += 1;
        continue;
      }
      if (answer?.role !== "assistant" || answer.isStreaming) break;
      exchanges.push({ question: question.content, answer: answer.content });
      index += 2;
    }
    next[thread.id] = index;
  }
  return { exchanges, delivered: next };
}
