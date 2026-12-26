import { isLiveSubagentStatus } from "../state/workspaceNavigation";
import type { LiveChatActivity, LiveChatProgress } from "./thinkingProgress";
import { describeTool, isRawData, isShownElsewhere, summarizeTools } from "./toolLabels";

/**
 * An answer in the order it happened: passages of text, with the work done between them and what
 * the user said meanwhile.
 */
export type AnswerPart =
  | { type: "text"; key: string; start: number; end: number }
  | { type: "work"; key: string; at: number; activities: LiveChatActivity[] }
  | { type: "note"; key: string; text: string };

interface CodeBlockRange {
  start: number;
  end: number;
}

function findCodeBlocks(content: string): CodeBlockRange[] {
  const blocks: CodeBlockRange[] = [];
  let open: { start: number; marker: string } | null = null;
  for (const match of content.matchAll(/^ {0,3}(`{3,}|~{3,}).*$/gm)) {
    const marker = match[1]!;
    if (!open) {
      open = { start: match.index, marker };
    } else if (marker[0] === open.marker[0] && marker.length >= open.marker.length) {
      blocks.push({ start: open.start, end: match.index + match[0].length });
      open = null;
    }
  }
  if (open) blocks.push({ start: open.start, end: Infinity });
  return blocks;
}

/**
 * The nearest place at or before `offset` where the text can be split without breaking a
 * paragraph or a code block in two. Only looks back, so a split never moves as text arrives.
 */
function splitPoint(content: string, offset: number, codeBlocks: CodeBlockRange[]): number {
  const at = Math.min(offset, content.length);
  if (at === 0) return 0;
  const codeBlock = codeBlocks.find((block) => block.start < at && at < block.end);
  if (codeBlock) return codeBlock.start;
  // The text may have arrived only up to the first of the two line breaks.
  const atParagraphEnd = "\n\n".startsWith(content.slice(at, at + 2));
  if (atParagraphEnd || content.slice(0, at).endsWith("\n\n")) return at;
  const paragraph = content.lastIndexOf("\n\n", at - 1);
  return paragraph < 0 ? 0 : paragraph + 2;
}

/** The steps that belong in the answer: agents, plans and questions have places of their own. */
export function isAnswerStep(activity: LiveChatActivity): boolean {
  if (activity.kind === "tool") return !isShownElsewhere(activity.toolName);
  return activity.kind === "thought" || activity.kind === "note";
}

/**
 * Splits `content` wherever Sara stopped writing to think or use a tool. `shownLength` is how
 * much of the text is on screen, so a step appears only after the words that came before it.
 */
export function arrangeAnswer(
  content: string,
  activities: readonly LiveChatActivity[],
  shownLength = content.length
): AnswerPart[] {
  const parts: AnswerPart[] = [];
  const codeBlocks = activities.length > 0 ? findCodeBlocks(content) : [];
  let textStart = 0;
  /** Work and notes so far, which is what the parts are numbered by. */
  let breaks = 0;
  for (const activity of activities) {
    if (!isAnswerStep(activity)) continue;
    const at = Math.max(textStart, splitPoint(content, activity.textOffset ?? 0, codeBlocks));
    if (content.slice(0, at).trimEnd().length > shownLength) break;
    const hasTextBefore = Boolean(content.slice(textStart, at).trim());
    const last = parts.at(-1);
    if (activity.kind !== "note" && last?.type === "work" && !hasTextBefore) {
      last.activities.push(activity);
      continue;
    }
    if (hasTextBefore) {
      parts.push({ type: "text", key: `text-${breaks}`, start: textStart, end: at });
    }
    parts.push(
      activity.kind === "note"
        ? { type: "note", key: `note-${breaks}`, text: activity.text ?? "" }
        : { type: "work", key: `work-${breaks}`, at, activities: [activity] }
    );
    breaks += 1;
    textStart = at;
  }
  if (content.slice(textStart, shownLength).trim()) {
    parts.push({ type: "text", key: `text-${breaks}`, start: textStart, end: shownLength });
  }
  return parts;
}

/**
 * Fits recorded places to the saved text, which can differ from what was streamed: a visual may
 * have been repaired. Text before the first difference is the same, so places there still hold.
 */
export function alignToFinalText(
  activities: readonly LiveChatActivity[],
  streamed: string,
  final: string
): LiveChatActivity[] {
  if (final.startsWith(streamed)) return [...activities];
  let same = 0;
  while (same < streamed.length && streamed[same] === final[same]) same += 1;
  return activities.map((activity) =>
    (activity.textOffset ?? 0) > same ? { ...activity, textOffset: same } : activity
  );
}

/** The latest title a model gave its own reasoning, as OpenAI and Gemini summaries do. */
export function thoughtTitle(text: string | undefined): string | null {
  const titles = text?.match(/^(?:\*\*[^*\n]{3,80}\*\*|#{1,6} [^\n]{3,80})\s*$/gm);
  const title = titles
    ?.at(-1)
    ?.replace(/^#+ |\*\*/g, "")
    .trim();
  return title || null;
}

/** What is going on right now, for the line above the work. Null between steps. */
export function currentStep(activities: readonly LiveChatActivity[]): {
  label: string;
  target?: string;
} | null {
  const active = activities
    .filter((activity) => activity.status === "active" && activity.kind === "tool")
    .at(-1);
  if (active) return describeTool(active);
  const last = activities.at(-1);
  if (last?.kind !== "thought") return null;
  const title = thoughtTitle(last.text);
  if (title) return { label: title };
  return last.status === "active" ? { label: "Thinking" } : null;
}

/** How long a stretch of work took. The first one also counts the wait before it. */
function workSeconds(activities: readonly LiveChatActivity[], isFirst: boolean): number | null {
  const timed = activities.filter((activity) => activity.startedAtMs !== undefined);
  if (timed.length === 0) return null;
  const start = isFirst ? 0 : Math.min(...timed.map((activity) => activity.startedAtMs!));
  const end = Math.max(...timed.map((item) => item.startedAtMs! + (item.durationMs ?? 0)));
  return Math.max(1, Math.round((end - start) / 1000));
}

export function formatSeconds(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const rest = seconds % 60;
  return rest ? `${Math.floor(seconds / 60)}m ${rest}s` : `${Math.floor(seconds / 60)}m`;
}

/** One line for work that is over: "Thought for 8s · Searched the web". */
export function finishedStep(
  activities: readonly LiveChatActivity[],
  isFirst: boolean
): { label: string; target?: string } {
  const tools = activities.filter((activity) => activity.kind === "tool");
  const thought = activities.some((activity) => activity.kind === "thought");
  if (tools.length === 1 && !thought) return describeTool(tools[0]!);
  const seconds = workSeconds(activities, isFirst);
  const thinking = thought
    ? seconds === null
      ? "Thought it through"
      : `Thought for ${formatSeconds(seconds)}`
    : "";
  const toolSummary = summarizeTools(tools) || (tools.length > 0 ? "Tried another way" : "");
  return { label: [thinking, toolSummary].filter(Boolean).join(" · ") };
}

/** What the run is doing between steps, when that adds something to "Thinking". */
export function statusText(progress: LiveChatProgress | null | undefined): string | null {
  if (progress?.mode === "swarm") {
    const { length } = progress.swarm.agents.filter((agent) => isLiveSubagentStatus(agent.status));
    return length > 0 ? `Waiting for ${length} ${length === 1 ? "subagent" : "subagents"}` : null;
  }
  if (progress?.mode !== "status" || progress.summary === "Preparing your response") return null;
  const text = progress.summary.replace(/(?:\.{3}|…)$/, "").trim();
  return text && !isRawData(text) ? text : null;
}
