import type {
  ChatClarificationRequest,
  ChatPermissionActionKind,
  ChatPermissionRequest,
  ChatProgressEvent,
  ChatProgressTask,
} from "@charan-interiors/contracts";
import { createLeakedMarkupFilter } from "./leakedMarkup.js";
import { createThoughtActivity } from "./thoughtActivity.js";

const TAGS = {
  plan: { open: "<sara_plan>", close: "</sara_plan>" },
  task: { open: "<sara_task>", close: "</sara_task>" },
  clarification: { open: "<sara_clarify>", close: "</sara_clarify>" },
  permission: { open: "<sara_permission>", close: "</sara_permission>" },
  legacy: { open: "<sara_progress>", close: "</sara_progress>" },
} as const;

type MetadataTag = keyof typeof TAGS;
type Mode = "text" | "metadata" | "discard";

const MAX_FRAME_LENGTH = 8_192;
const MAX_TASKS = 8;
const MAX_PROGRESS_EVENTS = 24;
const MAX_LEGACY_UPDATES = 3;

/** Whether the end of `text` is inside a code block or inline code, where a tag is an example. */
function endsInsideCode(text: string): boolean {
  let fence: string | null = null;
  const lines = text.split("\n");
  const lastLine = lines.pop() ?? "";
  for (const line of lines) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (!marker) continue;
    if (!fence) fence = marker;
    else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
  }
  return fence !== null || (lastLine.split("`").length - 1) % 2 === 1;
}

function findOpenTag(
  text: string,
  answerSoFar: string
): { index: number; tag: MetadataTag } | null {
  let earliest: { index: number; tag: MetadataTag } | null = null;
  for (const tag of Object.keys(TAGS) as MetadataTag[]) {
    let index = text.indexOf(TAGS[tag].open);
    while (index >= 0) {
      if (earliest && index >= earliest.index) break;
      if (!endsInsideCode(answerSoFar + text.slice(0, index))) {
        earliest = { index, tag };
        break;
      }
      index = text.indexOf(TAGS[tag].open, index + TAGS[tag].open.length);
    }
  }
  return earliest;
}

function findPartialOpenTagSuffix(text: string): number | null {
  const start = text.lastIndexOf("<");
  if (start < 0) return null;
  const suffix = text.slice(start);
  return Object.values(TAGS).some(({ open }) => open.startsWith(suffix)) ? start : null;
}

function normalizePlan(raw: string): ChatProgressTask[] | null {
  try {
    const parsed = JSON.parse(raw) as { tasks?: unknown };
    if (
      !Array.isArray(parsed.tasks) ||
      parsed.tasks.length < 2 ||
      parsed.tasks.length > MAX_TASKS
    ) {
      return null;
    }
    const tasks: ChatProgressTask[] = [];
    const ids = new Set<string>();
    for (const value of parsed.tasks) {
      if (!value || typeof value !== "object") return null;
      const candidate = value as Record<string, unknown>;
      const id = typeof candidate.id === "string" ? candidate.id.trim().toLowerCase() : "";
      const title =
        typeof candidate.title === "string"
          ? candidate.title.replace(/\s+/g, " ").trim().slice(0, 80)
          : "";
      if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(id) || title.length < 3 || ids.has(id)) return null;
      ids.add(id);
      tasks.push({ id, title, status: "pending" });
    }
    return tasks;
  } catch {
    return null;
  }
}

function parseTaskUpdate(
  raw: string
): { taskId: string; status: "in_progress" | "completed" } | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const taskId = typeof parsed.id === "string" ? parsed.id.trim().toLowerCase() : "";
    const status = parsed.status;
    if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(taskId)) return null;
    if (status !== "in_progress" && status !== "completed") return null;
    return { taskId, status };
  } catch {
    return null;
  }
}

function normalizeClarification(raw: string): ChatClarificationRequest | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      !Array.isArray(parsed.questions) ||
      parsed.questions.length < 1 ||
      parsed.questions.length > 3
    ) {
      return null;
    }
    const questionIds = new Set<string>();
    const questions = parsed.questions.map((value) => {
      if (!value || typeof value !== "object") throw new Error("Invalid question");
      const question = value as Record<string, unknown>;
      const id = typeof question.id === "string" ? question.id.trim().toLowerCase() : "";
      const prompt =
        typeof question.prompt === "string"
          ? question.prompt.replace(/\s+/g, " ").trim().slice(0, 180)
          : "";
      if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(id) || prompt.length < 8 || questionIds.has(id)) {
        throw new Error("Invalid question");
      }
      questionIds.add(id);
      if (
        !Array.isArray(question.options) ||
        question.options.length < 2 ||
        question.options.length > 5
      ) {
        throw new Error("Invalid options");
      }
      const optionIds = new Set<string>();
      const options = question.options.map((optionValue) => {
        if (!optionValue || typeof optionValue !== "object") throw new Error("Invalid option");
        const option = optionValue as Record<string, unknown>;
        const optionId = typeof option.id === "string" ? option.id.trim().toLowerCase() : "";
        const label =
          typeof option.label === "string"
            ? option.label.replace(/\s+/g, " ").trim().slice(0, 80)
            : "";
        const description =
          typeof option.description === "string"
            ? option.description.replace(/\s+/g, " ").trim().slice(0, 120)
            : undefined;
        if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(optionId) || !label || optionIds.has(optionId)) {
          throw new Error("Invalid option");
        }
        optionIds.add(optionId);
        return { id: optionId, label, ...(description ? { description } : {}) };
      });
      return { id, prompt, options };
    });
    const title =
      typeof parsed.title === "string" ? parsed.title.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    return { ...(title ? { title } : {}), questions };
  } catch {
    return null;
  }
}

const VALID_PERMISSION_KINDS = new Set<ChatPermissionActionKind>([
  "workspace_write",
  "project_mutation",
  "chapter_mutation",
  "bulk_mutation",
  "external_call",
  "sandbox_exec",
]);

function normalizePermission(raw: string): ChatPermissionRequest | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const id = typeof parsed.id === "string" ? parsed.id.trim().toLowerCase() : "";
    const title =
      typeof parsed.title === "string"
        ? parsed.title.replace(/\s+/g, " ").trim().slice(0, 100)
        : "";
    const actionKind =
      typeof parsed.actionKind === "string" &&
      VALID_PERMISSION_KINDS.has(parsed.actionKind as ChatPermissionActionKind)
        ? (parsed.actionKind as ChatPermissionActionKind)
        : null;
    const target =
      typeof parsed.target === "string"
        ? parsed.target.replace(/\s+/g, " ").trim().slice(0, 120)
        : "";
    const summary =
      typeof parsed.summary === "string"
        ? parsed.summary.replace(/\s+/g, " ").trim().slice(0, 240)
        : "";
    if (!/^[a-z0-9][a-z0-9_-]{0,48}$/.test(id) || !title || !actionKind || !target || !summary) {
      return null;
    }
    const details = Array.isArray(parsed.details)
      ? parsed.details
          .filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
          .map((item) => item.replace(/\s+/g, " ").trim().slice(0, 160))
          .slice(0, 5)
      : undefined;
    const sandboxScope =
      parsed.sandboxScope === "workspace" ||
      parsed.sandboxScope === "read_only" ||
      parsed.sandboxScope === "external"
        ? parsed.sandboxScope
        : undefined;
    const effort =
      typeof parsed.effort === "string" ? parsed.effort.trim().slice(0, 32) : undefined;
    return {
      id,
      title,
      actionKind,
      target,
      summary,
      ...(details && details.length > 0 ? { details } : {}),
      ...(sandboxScope ? { sandboxScope } : {}),
      ...(effort ? { effort } : {}),
    };
  } catch {
    return null;
  }
}

/** Splits text into its leading JSON object and what follows it, once that object is complete. */
function splitLeadingJsonObject(text: string): { json: string; rest: string } | null {
  const start = text.search(/\S/);
  if (start < 0 || text[start] !== "{") return null;
  let depth = 0;
  let inString = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (char === "\\") index += 1;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return { json: text.slice(start, index + 1), rest: text.slice(index + 1) };
      }
    }
  }
  return null;
}

/**
 * Finds where the answer resumes after a tag the model forgot to close. Null while the text so
 * far could still be metadata, or the start of its closing tag.
 */
function recoverUnclosedTag(text: string): { json: string; answer: string } | null {
  const split = splitLeadingJsonObject(text);
  if (!split) return null;
  const rest = split.rest.trimStart();
  if (!rest || /^<\/?[a-z_]*$/i.test(rest)) return null;
  return { json: split.json, answer: rest.replace(/^<\/sara_[a-z]+>/i, "") };
}

/**
 * Removes model-authored progress metadata and leaked markup from answer text, and emits only
 * validated events. `hideThoughtText` is for study modes, where a thought gives the answer away.
 */
export function createChatProgressDeltaHandler(
  onDelta: (delta: string) => void,
  onProgress?: (event: ChatProgressEvent) => void,
  options: { hideThoughtText?: boolean } = {}
): { push: (delta: string) => void; finish: () => void; content: () => string } {
  let buffer = "";
  let answer = "";
  let mode: Mode = "text";
  let metadataTag: MetadataTag | null = null;
  let frame = "";
  let planIds = new Set<string>();
  let nextTaskIndex = 0;
  let activeTaskId: string | null = null;
  let progressEvents = 0;
  let legacyUpdates = 0;
  let clarificationRequested = false;
  let permissionRequested = false;

  const pushAnswer = (text: string) => {
    if (!text) return;
    answer += text;
    onDelta(text);
  };

  const thought = createThoughtActivity({ onProgress, hideText: options.hideThoughtText });

  const processMetadata = (tag: MetadataTag, raw: string) => {
    if (progressEvents >= MAX_PROGRESS_EVENTS) return;
    if (tag === "plan") {
      if (planIds.size) return;
      const tasks = normalizePlan(raw);
      if (!tasks) return;
      planIds = new Set(tasks.map((task) => task.id));
      onProgress?.({ type: "plan", tasks });
      progressEvents += 1;
      return;
    }
    if (tag === "task") {
      if (!planIds.size) return;
      const update = parseTaskUpdate(raw);
      if (!update || !planIds.has(update.taskId)) return;
      const orderedTaskId = [...planIds][nextTaskIndex];
      if (update.taskId !== orderedTaskId) return;
      if (update.status === "in_progress") {
        if (activeTaskId && activeTaskId !== update.taskId) return;
        if (activeTaskId === update.taskId) return;
        activeTaskId = update.taskId;
      } else {
        if (activeTaskId !== update.taskId) return;
        activeTaskId = null;
        nextTaskIndex += 1;
      }
      onProgress?.({ type: "task", taskId: update.taskId, status: update.status });
      progressEvents += 1;
      return;
    }
    if (tag === "clarification") {
      if (clarificationRequested || permissionRequested || answer.trim()) return;
      const clarification = normalizeClarification(raw);
      if (!clarification) return;
      clarificationRequested = true;
      onProgress?.({ type: "clarification", ...clarification });
      progressEvents += 1;
      return;
    }
    if (tag === "permission") {
      if (permissionRequested || clarificationRequested) return;
      const permission = normalizePermission(raw);
      if (!permission) return;
      permissionRequested = true;
      onProgress?.({ type: "permission", ...permission });
      progressEvents += 1;
      return;
    }
    if (tag === "legacy" && legacyUpdates < MAX_LEGACY_UPDATES) {
      const summary = raw.replace(/\s+/g, " ").trim().slice(0, 180);
      if (!summary) return;
      const kind = legacyUpdates === 0 && answer.length === 0 ? "approach" : "step";
      onProgress?.({ type: "status", summary, kind });
      legacyUpdates += 1;
      progressEvents += 1;
    }
  };

  const readText = (delta: string) => {
    thought.end();
    buffer += delta;
    while (buffer) {
      if (mode === "discard") {
        buffer = "";
        return;
      }
      if (mode === "text") {
        const match = findOpenTag(buffer, answer);
        if (match) {
          pushAnswer(buffer.slice(0, match.index));
          buffer = buffer.slice(match.index + TAGS[match.tag].open.length);
          metadataTag = match.tag;
          frame = "";
          mode = "metadata";
          continue;
        }
        const partialTagStart = findPartialOpenTagSuffix(buffer);
        if (partialTagStart !== null) {
          pushAnswer(buffer.slice(0, partialTagStart));
          buffer = buffer.slice(partialTagStart);
          return;
        }
        pushAnswer(buffer);
        buffer = "";
        return;
      }

      const close = metadataTag ? TAGS[metadataTag].close : "";
      const closeAt = close ? buffer.indexOf(close) : -1;
      if (closeAt >= 0) {
        if (mode === "metadata") processMetadata(metadataTag!, frame + buffer.slice(0, closeAt));
        buffer = buffer.slice(closeAt + close.length);
        frame = "";
        metadataTag = null;
        mode = clarificationRequested || permissionRequested ? "discard" : "text";
        continue;
      }

      if (mode === "metadata") {
        if (frame.length + buffer.length > MAX_FRAME_LENGTH) {
          mode = "text";
          frame = "";
          metadataTag = null;
          buffer = "";
          continue;
        }
        let retained = 0;
        for (let size = Math.min(close.length - 1, buffer.length); size > 0; size -= 1) {
          if (close.startsWith(buffer.slice(-size))) {
            retained = size;
            break;
          }
        }
        frame += buffer.slice(0, buffer.length - retained);
        buffer = retained ? buffer.slice(-retained) : "";
        const recovered = recoverUnclosedTag(frame + buffer);
        if (!recovered) return;
        processMetadata(metadataTag!, recovered.json);
        frame = "";
        metadataTag = null;
        mode = clarificationRequested || permissionRequested ? "discard" : "text";
        buffer = recovered.answer;
        continue;
      }

      buffer = buffer.slice(-Math.max(0, close.length - 1));
      return;
    }
  };

  const filter = createLeakedMarkupFilter({ onText: readText, onThinking: thought.push });

  return {
    push: filter.push,
    finish: () => {
      filter.finish();
      thought.end();
      if (mode === "text" && buffer.length > 0) {
        pushAnswer(buffer);
      } else if (mode === "metadata" && !/^\s*(?:\{|$)/.test(frame + buffer)) {
        // Prose inside a tag that never closed: the first line is the status, the rest is answer.
        pushAnswer((frame + buffer).trimStart().replace(/^[^\n]*\n?/, ""));
      }
      buffer = "";
      frame = "";
    },
    content: () => answer,
  };
}

/** Strips <sara_plan>, <sara_task>, <sara_clarify>, and legacy progress tags for non-streaming responses. */
export function stripChatProgressMetadata(rawText: string): string {
  const handler = createChatProgressDeltaHandler(() => undefined);
  if (rawText) handler.push(rawText);
  handler.finish();
  return handler.content();
}
