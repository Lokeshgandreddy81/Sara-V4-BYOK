import type { ChatMessage } from "../components/chatTypes";

export const TURN_DIFF_ROW_LIMIT = 5;

export interface TurnDiffItem {
  id: string;
  messageId: string;
  title: string;
  kind: "code" | "visual" | "file";
  language?: string;
  linesAdded: number;
  linesRemoved?: number;
  preview: string;
}

const FENCE_RE = /^```([^\n]*)\n([\s\S]*?)^```/gm;

function labelVisualFence(rawLanguage: string): { kind: "visual" | "code"; title: string } {
  const lang = rawLanguage.trim().toLowerCase();
  if (lang === "mermaid") return { kind: "visual", title: "Mermaid diagram" };
  if (lang.startsWith("sara-ui:")) {
    const type = lang.slice("sara-ui:".length) || "visual";
    return { kind: "visual", title: `Interactive ${type}` };
  }
  const clean = lang.split(/\s+/)[0] || "snippet";
  return { kind: "code", title: `${clean.toUpperCase()} block` };
}

const turnDiffCache = new WeakMap<ChatMessage, TurnDiffItem[]>();

export function extractTurnDiffs(message: ChatMessage): TurnDiffItem[] {
  if (message.role !== "assistant" || message.isStreaming) return [];
  const cached = turnDiffCache.get(message);
  if (cached) return cached;

  const items: TurnDiffItem[] = [];
  const seenTitles = new Set<string>();

  if (message.content) {
    FENCE_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    let index = 0;
    while ((match = FENCE_RE.exec(message.content)) !== null) {
      index += 1;
      const rawLang = (match[1] ?? "").trim();
      const body = match[2] ?? "";
      const lines = body.split("\n");
      if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
      const langLower = rawLang.toLowerCase().split(/\s+/)[0] ?? "";
      const isDiff = langLower === "diff" || langLower === "patch" || langLower === "udiff";
      let linesAdded = Math.max(1, lines.length);
      let linesRemoved: number | undefined;
      if (isDiff) {
        const added = lines.filter(
          (line) => line.startsWith("+") && !line.startsWith("+++")
        ).length;
        const removed = lines.filter(
          (line) => line.startsWith("-") && !line.startsWith("---")
        ).length;
        linesAdded = added;
        if (removed > 0) linesRemoved = removed;
      }
      const { kind, title } = labelVisualFence(rawLang);
      const numberedTitle = `${title} #${index}`;
      items.push({
        id: `${message.id}-diff-${index}`,
        messageId: message.id,
        title: numberedTitle,
        kind,
        ...(rawLang ? { language: rawLang.split(/\s+/)[0] } : {}),
        linesAdded,
        ...(linesRemoved !== undefined ? { linesRemoved } : {}),
        preview: body.trimEnd(),
      });
      seenTitles.add(numberedTitle.toLowerCase());
    }
  }

  for (const agent of message.swarmState?.agents ?? []) {
    for (const file of agent.scratchFiles ?? []) {
      const key = file.toLowerCase();
      if (seenTitles.has(key)) continue;
      seenTitles.add(key);
      items.push({
        id: `${message.id}-scratch-${agent.id}-${items.length + 1}`,
        messageId: message.id,
        title: file,
        kind: "file",
        linesAdded: 1,
        preview: `Scratch file written by ${agent.name}: ${file}`,
      });
    }
  }

  turnDiffCache.set(message, items);
  return items;
}

export function collectConversationTurnDiffs(messages: readonly ChatMessage[]): TurnDiffItem[] {
  const all: TurnDiffItem[] = [];
  for (const message of messages) {
    all.push(...extractTurnDiffs(message));
  }
  return all;
}
