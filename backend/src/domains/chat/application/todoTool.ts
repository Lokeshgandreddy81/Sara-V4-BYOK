import {
  MAX_PLAN_TASKS,
  type ChatProgressEvent,
  type ChatProgressTask,
  type ChatTaskStatus,
} from "@charan-interiors/contracts";

export const TODO_STATUSES = ["pending", "in_progress", "completed", "cancelled"] as const;
export type TodoStatus = (typeof TODO_STATUSES)[number];

const MAX_TODO_ID_LENGTH = 32;
const MAX_PROGRESS_TITLE_LENGTH = 80;
const MIN_TODO_CONTENT_LENGTH = 3;
const SLUG_ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const VALID_TODO_STATUS_SET = new Set<string>(TODO_STATUSES);

export interface TodoItem {
  id: string;
  content: string;
  status: TodoStatus;
}

export interface ExecuteTodoWriteOptions {
  previousIds?: ReadonlySet<string> | undefined;
  onProgress?: ((event: ChatProgressEvent) => void) | undefined;
}

export interface TodoToolResult {
  content: string;
  isError?: boolean;
  todos?: TodoItem[];
  activeIds?: string[];
}

export const TODO_WRITE_TOOL_DEFINITION = {
  name: "todowrite",
  description:
    "Create and update a structured todo list for the current task. Send the full list on every call (it replaces the previous list). Mark items in_progress when starting and completed when done; pass an empty array to clear.",
  input_schema: {
    type: "object",
    properties: {
      todos: {
        type: "array",
        minItems: 0,
        maxItems: MAX_PLAN_TASKS,
        description: `The updated todo list (0 to ${MAX_PLAN_TASKS} items; empty array clears all todos).`,
        items: {
          type: "object",
          properties: {
            id: {
              type: "string",
              description:
                "Optional stable slug identifier matching ^[a-z0-9][a-z0-9_-]{0,31}$ (auto-generated when omitted).",
            },
            content: {
              type: "string",
              description: "Brief description of the task (minimum 3 characters).",
            },
            status: {
              type: "string",
              enum: [...TODO_STATUSES],
              description:
                "Current status of the task: pending, in_progress, completed, or cancelled.",
            },
          },
          required: ["content", "status"],
        },
      },
    },
    required: ["todos"],
  },
} as const;

function toSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .replace(/[-_]+$/, "")
    .slice(0, MAX_TODO_ID_LENGTH)
    .replace(/[-_]+$/, "");
}

/**
 * Normalizes a todo item's identifier into a valid progress-task slug matching
 * `/^[a-z0-9][a-z0-9_-]{0,31}$/`, falling back to the content slug or `todo-<n>`.
 */
export function normalizeTodoId(rawId: unknown, content: string, index: number): string {
  if (typeof rawId === "string") {
    const trimmed = rawId.trim().toLowerCase();
    if (SLUG_ID_RE.test(trimmed)) {
      return trimmed;
    }
    const slugFromRaw = toSlug(trimmed);
    if (SLUG_ID_RE.test(slugFromRaw)) {
      return slugFromRaw;
    }
  }

  const slugFromContent = toSlug(content);
  if (SLUG_ID_RE.test(slugFromContent)) {
    return slugFromContent;
  }

  const safeIndex = Number.isFinite(index) && index >= 0 ? Math.trunc(index) + 1 : 1;
  return `todo-${safeIndex}`.slice(0, MAX_TODO_ID_LENGTH);
}

function ensureUniqueTodoId(baseId: string, usedIds: Set<string>): string {
  if (!usedIds.has(baseId)) {
    usedIds.add(baseId);
    return baseId;
  }
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const suffixText = `-${suffix}`;
    const prefix = baseId
      .slice(0, Math.max(1, MAX_TODO_ID_LENGTH - suffixText.length))
      .replace(/[-_]+$/, "");
    const candidate = `${prefix || "todo"}${suffixText}`;
    if (!usedIds.has(candidate) && SLUG_ID_RE.test(candidate)) {
      usedIds.add(candidate);
      return candidate;
    }
  }
  const fallback = `todo-${usedIds.size + 1}`.slice(0, MAX_TODO_ID_LENGTH);
  usedIds.add(fallback);
  return fallback;
}

function mapTodoStatusToTaskStatus(status: TodoStatus): ChatTaskStatus {
  return status === "cancelled" ? "completed" : status;
}

function toProgressTitle(content: string): string {
  return Array.from(content).slice(0, MAX_PROGRESS_TITLE_LENGTH).join("").trimEnd();
}

/** Summarizes todo counts and currently active (`in_progress`) items for tool output. */
export function summarizeTodos(todos: readonly Pick<TodoItem, "content" | "status">[]): string {
  if (todos.length === 0) return "Todos cleared";
  const count = (status: TodoStatus) => todos.filter((todo) => todo.status === status).length;
  const counts = [
    `${count("completed")}/${todos.length} completed`,
    ...(["in_progress", "pending", "cancelled"] as const).flatMap((status) => {
      const value = count(status);
      return value > 0 ? [`${value} ${status.replace("_", " ")}`] : [];
    }),
  ].join(", ");
  const active = todos
    .filter((todo) => todo.status === "in_progress")
    .map((todo) => JSON.stringify(todo.content));
  return `Todos updated: ${counts}${active.length > 0 ? `. In progress: ${active.join(", ")}` : ""}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Validates and applies a `todowrite` tool call, emitting structured `plan` and `task`
 * `ChatProgressEvent` updates when `options.onProgress` is provided.
 */
export function executeTodoWrite(
  input: Record<string, unknown>,
  options?: ExecuteTodoWriteOptions
): TodoToolResult {
  if (!isPlainObject(input)) {
    return { isError: true, content: "Error: todowrite input must be a JSON object." };
  }

  const rawTodos = input["todos"];
  if (!Array.isArray(rawTodos)) {
    return { isError: true, content: "Error: todos must be an array." };
  }

  if (rawTodos.length > MAX_PLAN_TASKS) {
    return {
      isError: true,
      content: `Error: todos cannot contain more than ${MAX_PLAN_TASKS} items (received ${rawTodos.length}).`,
    };
  }

  if (rawTodos.length === 0) {
    return {
      content: summarizeTodos([]),
      todos: [],
      activeIds: [],
    };
  }

  const usedIds = new Set<string>();
  const normalizedTodos: TodoItem[] = [];

  for (let index = 0; index < rawTodos.length; index += 1) {
    const rawItem = rawTodos[index];
    if (!isPlainObject(rawItem)) {
      return {
        isError: true,
        content: `Error: todo at index ${index} must be an object.`,
      };
    }

    if (rawItem["id"] !== undefined && typeof rawItem["id"] !== "string") {
      return {
        isError: true,
        content: `Error: todo id at index ${index} must be a string when provided.`,
      };
    }

    if (typeof rawItem["content"] !== "string") {
      return {
        isError: true,
        content: `Error: todo content at index ${index} must be a string.`,
      };
    }

    const content = rawItem["content"].replace(/\s+/g, " ").trim();
    if (content.length < MIN_TODO_CONTENT_LENGTH) {
      return {
        isError: true,
        content: `Error: todo content at index ${index} must be at least ${MIN_TODO_CONTENT_LENGTH} characters.`,
      };
    }

    const rawStatus = rawItem["status"];
    if (typeof rawStatus !== "string" || !VALID_TODO_STATUS_SET.has(rawStatus)) {
      return {
        isError: true,
        content: `Error: todo status at index ${index} must be one of ${TODO_STATUSES.join(", ")}.`,
      };
    }

    const status = rawStatus as TodoStatus;
    const baseId = normalizeTodoId(rawItem["id"], content, index);
    const id = ensureUniqueTodoId(baseId, usedIds);
    normalizedTodos.push({ id, content, status });
  }

  const tasks: ChatProgressTask[] = normalizedTodos.map((item) => ({
    id: item.id,
    title: toProgressTitle(item.content),
    status: mapTodoStatusToTaskStatus(item.status),
  }));

  const activeIds = normalizedTodos.map((item) => item.id);
  const previousIds = options?.previousIds;
  const samePlanIds =
    previousIds !== undefined &&
    previousIds.size === activeIds.length &&
    activeIds.every((id) => previousIds.has(id));

  if (options?.onProgress) {
    if (!samePlanIds) {
      options.onProgress({ type: "plan", tasks });
    }
    for (const task of tasks) {
      if (task.status === "in_progress" || task.status === "completed") {
        options.onProgress({
          type: "task",
          taskId: task.id,
          status: task.status,
        });
      }
    }
  }

  return {
    content: summarizeTodos(normalizedTodos),
    todos: normalizedTodos,
    activeIds,
  };
}
