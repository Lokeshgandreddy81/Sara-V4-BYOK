import type { ChatSubagentNode } from "@charan-interiors/contracts";
import type { PersistedSubagentRun } from "../../../app/api/chatApi";
import type { ChatMessage } from "../components/chatTypes";
import { isLiveSubagentStatus } from "./workspaceNavigation";

export interface AgentTranscriptItem {
  id: string;
  role: "user" | "assistant";
  content: string;
}

export interface AgentTranscript {
  /** The whole report. The agent itself only carries the beginning of a long one. */
  report?: string;
  /** What was said beside the task and the report. */
  followUps: AgentTranscriptItem[];
}

/** How much of a summary has to match for it to be the beginning of a report. */
const SUMMARY_MATCH_CHARS = 200;

/** Follow-ups that went through the chat itself, as they do where nothing is saved. */
function followUpsInChat(name: string, chat: readonly ChatMessage[]): AgentTranscriptItem[] {
  return chat.flatMap((message, index) => {
    const isForAgent =
      message.role === "user" &&
      (message.quotes?.some((quote) => quote.sourceLabel === name) ||
        message.content.startsWith(`@[${name}]`));
    if (!isForAgent) return [];
    const reply = chat[index + 1];
    return [message, ...(reply?.role === "assistant" ? [reply] : [])].map(
      ({ id, role, content }) => ({ id, role, content })
    );
  });
}

/**
 * An agent's conversation, without what its panel already shows: the task, and the report in place
 * of the summary.
 */
export function readAgentTranscript(
  agent: Pick<ChatSubagentNode, "name" | "objective" | "status" | "summary">,
  savedRun: PersistedSubagentRun | undefined,
  chat: readonly ChatMessage[]
): AgentTranscript {
  const mention = `@[${agent.name}]`;
  const textOf = ({ role, content }: AgentTranscriptItem) => {
    const text = content.trim();
    return role === "user" && text.startsWith(mention) ? text.slice(mention.length).trim() : text;
  };
  const saved = (savedRun?.messages ?? []).map(
    ({ id, role, content, createdAt }, index): AgentTranscriptItem => ({
      id: id ?? `persisted-${savedRun!.id}-${index}-${createdAt}`,
      role,
      content,
    })
  );
  const ids = new Set<string>();
  const texts = new Set<string>();
  const items: AgentTranscriptItem[] = [];
  const add = (item: AgentTranscriptItem, isRepeat: boolean) => {
    if (!item.content.trim() || ids.has(item.id) || isRepeat) return;
    ids.add(item.id);
    texts.add(`${item.role}\u0000${textOf(item)}`);
    items.push(item);
  };
  for (const item of saved) add(item, false);
  for (const item of followUpsInChat(agent.name, chat)) {
    add(item, texts.has(`${item.role}\u0000${textOf(item)}`));
  }

  // The panel gets the beginning of a long task.
  const task = agent.objective.trim();
  if (saved.length > 0 && task && items[0]?.role === "user" && textOf(items[0]).startsWith(task)) {
    items.shift();
  }
  const start = (agent.summary ?? "").trim().slice(0, SUMMARY_MATCH_CHARS);
  // Older runs saved a remark along the way, and their report only as the summary.
  const isReportSaved = saved.some(
    (item) => item.role === "assistant" && textOf(item).startsWith(start)
  );
  const report = items.find(({ role }) => role === "assistant");
  if (isLiveSubagentStatus(agent.status) || !isReportSaved || !report) return { followUps: items };
  return { report: report.content, followUps: items.filter((item) => item !== report) };
}
