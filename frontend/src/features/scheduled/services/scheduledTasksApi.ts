import {
  MODEL_REGISTRY,
  loadModelCatalog,
  type ScheduledTaskInput,
  type ScheduledTaskRecord,
  type ScheduledTaskRunRecord,
} from "@charan-interiors/contracts";
import type { ScheduledTask, TaskFrequency } from "../components/scheduledTypes";
import { getSupabaseAccessToken } from "../../../app/integrations/supabaseAuth";

const LEGACY_TASKS_KEY = "shoebox_scheduled_tasks";
const IMPORT_MARKER_KEY = "shoebox_scheduled_tasks_imported_v1";
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function scheduledModelName(id: string): string {
  return MODEL_REGISTRY[id]?.name ?? id;
}

export function resolveModelCreator(modelId: string): string {
  if (!modelId) return "openai";
  const meta = MODEL_REGISTRY[modelId];

  if (meta?.upstreamModelId) {
    const prefix = meta.upstreamModelId.split("/")[0]?.toLowerCase();
    if (prefix && prefix !== "custom-model") {
      if (prefix === "nvidia") return "nvidia";
      if (prefix === "anthropic") return "anthropic";
      if (prefix === "openai") return "openai";
      if (prefix === "google") return "google";
      if (prefix === "meta") return "meta";
      if (prefix === "deepseek") return "deepseek";
      if (prefix === "mistral") return "mistral";
      if (prefix === "recursive") return "recursive";
      if (prefix === "moonshot" || prefix === "kimi") return "kimi";
      if (prefix === "alibaba" || prefix === "qwen") return "alibaba";
      if (prefix === "xai") return "xai";
    }
  }

  if (meta?.provider && meta.provider !== "custom") {
    if (meta.provider === "anthropic") return "anthropic";
    if (meta.provider === "openai") return "openai";
    if (meta.provider === "google") return "google";
    if (meta.provider === "deepseek") return "deepseek";
    if (meta.provider === "kimi") return "kimi";
    if (meta.provider === "qwen") return "alibaba";
    if (meta.provider === "xai") return "xai";
  }

  const id = modelId.toLowerCase();
  if (id.includes("nemotron") || id.includes("nvidia")) return "nvidia";
  if (id.includes("claude") || id.includes("anthropic") || id.includes("muse")) return "anthropic";
  if (id.includes("gpt") || id.includes("openai")) return "openai";
  if (id.includes("gemini") || id.includes("google")) return "google";
  if (id.includes("deepseek")) return "deepseek";
  if (id.includes("kimi") || id.includes("moonshot")) return "kimi";
  if (id.includes("qwen") || id.includes("alibaba")) return "alibaba";
  if (id.includes("grok") || id.includes("xai")) return "xai";
  if (id.includes("flint") || id.includes("recursive")) return "recursive";
  if (id.includes("llama") || id.includes("meta")) return "meta";
  if (id.includes("mistral")) return "mistral";

  return "openai";
}

export function normalizeTimeForSelection(time: string): string {
  if (!time) return "9:00 AM";
  const match = /^0?(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(time.trim());
  if (!match) return time;
  const h = Number(match[1]);
  const m = match[2];
  const p = match[3].toUpperCase();
  return `${h}:${m} ${p}`;
}

function toDisplayTime(time: string): string {
  const [hourText, minute] = time.split(":");
  const hour = Number(hourText);
  return `${hour % 12 || 12}:${minute} ${hour < 12 ? "AM" : "PM"}`;
}

function toApiTime(time: string): string {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(time.trim());
  if (!match) return "09:00";
  let hour = Number(match[1]) % 12;
  if (match[3]?.toUpperCase() === "PM") hour += 12;
  return `${String(hour).padStart(2, "0")}:${match[2]}`;
}

function formatRunTime(epoch: number | null, timezone: string): string | undefined {
  if (epoch === null) return undefined;
  return new Intl.DateTimeFormat(undefined, {
    timeZone: timezone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(epoch);
}

function fromApiTask(task: ScheduledTaskRecord): ScheduledTask {
  return {
    id: task.id,
    title: task.title,
    prompt: task.prompt,
    icon: task.icon,
    frequency: task.frequency,
    time: toDisplayTime(task.time),
    timezone: task.timezone,
    ...(task.dayOfWeek === undefined ? {} : { dayOfWeek: DAYS[task.dayOfWeek] }),
    ...(task.dayOfMonth === undefined ? {} : { dayOfMonth: task.dayOfMonth }),
    isActive: task.isActive,
    createdAt: task.createdAt,
    ...(task.lastRunAt === null ? {} : { lastRun: formatRunTime(task.lastRunAt, task.timezone) }),
    ...(task.nextRunAt === null ? {} : { nextRun: formatRunTime(task.nextRunAt, task.timezone) }),
    notifications: task.notifications,
    startInNewChat: task.startInNewChat,
    model: task.model,
    ...(task.customModel ? { customModel: task.customModel } : {}),
    ...(task.customProvider ? { customProvider: task.customProvider } : {}),
    effort: task.effort,
    ...(task.customWorkflowId ? { customWorkflowId: task.customWorkflowId } : {}),
    ...(task.customWorkflowTarget ? { customWorkflowTarget: task.customWorkflowTarget } : {}),
  };
}

function toApiTask(task: ScheduledTask): ScheduledTaskInput {
  const dayOfWeek = task.dayOfWeek ? DAYS.indexOf(task.dayOfWeek) : -1;
  return {
    title: task.title,
    prompt: task.prompt,
    icon: task.icon,
    frequency: task.frequency,
    time: toApiTime(task.time),
    timezone: task.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    ...(task.frequency === "weekly" ? { dayOfWeek: Math.max(0, dayOfWeek) } : {}),
    ...(task.frequency === "monthly"
      ? { dayOfMonth: task.dayOfMonth ?? getDayOfMonth(task.createdAt, task.timezone || "UTC") }
      : {}),
    isActive: task.isActive,
    model: task.model || "gpt-6-astra",
    ...(task.model === "custom-model" && task.customModel
      ? { customModel: task.customModel, customProvider: task.customProvider }
      : {}),
    effort: task.effort || "Medium",
    notifications: task.notifications || "Important updates",
    startInNewChat: task.startInNewChat || false,
    ...(task.apiKey ? { apiKey: task.apiKey } : {}),
    ...(task.customWorkflowId ? { customWorkflowId: task.customWorkflowId } : {}),
    ...(task.customWorkflowTarget ? { customWorkflowTarget: task.customWorkflowTarget } : {}),
  };
}

function getDayOfMonth(epoch: number, timezone: string): number {
  const day = new Intl.DateTimeFormat("en-US", { timeZone: timezone, day: "numeric" }).format(
    epoch
  );
  return Number(day);
}

function legacyModel(value: unknown): string {
  if (typeof value === "string" && MODEL_REGISTRY[value]?.isChatModel) return value;
  const name = typeof value === "string" ? value.toLowerCase() : "";
  if (name.includes("claude")) return "claude-opus-5.5";
  if (name.includes("gemini")) return "google/gemini-4-carbon";
  if (name.includes("deepseek")) return "deepseek-v4-pro";
  if (name.includes("grok")) return "grok-4.7";
  return "gpt-6-astra";
}

function legacyFrequency(value: unknown): TaskFrequency {
  if (value === "weekdays" || value === "weekly" || value === "monthly") return value;
  if (value === "custom") return "monthly";
  return "daily";
}

function legacyWeekday(value: unknown): number {
  if (typeof value === "number" && value >= 0 && value <= 6) return value;
  if (typeof value === "string") {
    const index = DAYS.findIndex((day) => day.toLowerCase() === value.toLowerCase());
    if (index >= 0) return index;
  }
  return 1;
}

function legacyInput(raw: unknown, timezone: string) {
  if (!raw || typeof raw !== "object") return null;
  const task = raw as Record<string, unknown>;
  const id = typeof task.id === "string" ? task.id : "";
  const createdAt = typeof task.createdAt === "number" ? task.createdAt : Date.now();
  const frequency = legacyFrequency(task.frequency);
  const displayTime = typeof task.time === "string" ? task.time : "9:00 AM";
  const model = legacyModel(task.model);
  return {
    legacyId: id || `legacy-${createdAt}-${String(task.title || "task")}`,
    createdAt,
    legacyFrequency: task.frequency === "custom" ? "custom" : undefined,
    title: typeof task.title === "string" && task.title.trim() ? task.title : "Scheduled task",
    prompt:
      typeof task.prompt === "string" && task.prompt.trim()
        ? task.prompt
        : "Review my updates and summarize what needs attention.",
    icon: typeof task.icon === "string" ? task.icon : "⏱️",
    frequency,
    time: toApiTime(displayTime),
    timezone,
    ...(frequency === "weekly" ? { dayOfWeek: legacyWeekday(task.dayOfWeek) } : {}),
    ...(frequency === "monthly"
      ? {
          dayOfMonth:
            typeof task.dayOfMonth === "number"
              ? task.dayOfMonth
              : getDayOfMonth(createdAt, timezone),
        }
      : {}),
    isActive: typeof task.isActive === "boolean" ? task.isActive : true,
    model,
    effort: task.effort === "Low" || task.effort === "High" ? task.effort : "Medium",
    notifications:
      task.notifications === "Failed runs only" ? "Failed runs only" : "Important updates",
    startInNewChat: Boolean(task.startInNewChat),
  };
}

/** The task needs a provider key saved in Customize → Providers before it can run. */
export class ScheduledCredentialRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScheduledCredentialRequiredError";
  }
}

/**
 * Saving or activating a task never sends the browser's session key: scheduled
 * runs only use keys saved in the vault, and the server never stores a header key.
 */
function withoutSessionKey(headers?: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers ?? {}).filter(([name]) => name.toLowerCase() !== "x-provider-key")
  );
}

async function parseResponse<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const rawError =
      typeof body.error === "string" ? body.error : "Scheduled tasks request failed.";
    if (rawError.startsWith("MISSING_API_KEY:")) {
      throw new ScheduledCredentialRequiredError(rawError.split(":").slice(2).join(":"));
    }
    throw new Error(rawError);
  }
  return body as T;
}

async function scheduledFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  expectedUserId: string
): Promise<Response> {
  const token = await getSupabaseAccessToken().catch(() => null);
  const headers = new Headers(init.headers);
  headers.set("X-Expected-User-Id", expectedUserId);
  if (token) {
    if (!headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    return fetch(input, { ...init, headers });
  }
  return fetch(input, { ...init, headers });
}

async function ensureLegacyImport(userId: string): Promise<void> {
  const importedBy = localStorage.getItem(IMPORT_MARKER_KEY);
  // A single browser's old task list belongs to the account that first claims it.
  if (importedBy === "imported" || importedBy?.startsWith("complete:")) return;
  if (importedBy && importedBy !== `pending:${userId}`) return;
  let legacy: unknown[] = [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(LEGACY_TASKS_KEY) || "[]");
    if (Array.isArray(parsed)) legacy = parsed;
  } catch {
    // Keep malformed local data untouched; there is nothing safe to import.
  }
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  if (legacy.length) await loadModelCatalog();
  const tasks = legacy.map((task) => legacyInput(task, timezone)).filter((task) => task !== null);
  if (tasks.length > 0) {
    if (!importedBy) localStorage.setItem(IMPORT_MARKER_KEY, `pending:${userId}`);
    if (localStorage.getItem(IMPORT_MARKER_KEY) !== `pending:${userId}`) {
      throw new Error("Could not reserve browser-saved tasks for this account.");
    }
    const response = await scheduledFetch(
      "/api/scheduled-tasks/import",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tasks }),
      },
      userId
    );
    await parseResponse(response);
    localStorage.removeItem(LEGACY_TASKS_KEY);
    localStorage.setItem(IMPORT_MARKER_KEY, `complete:${userId}`);
  } else {
    localStorage.setItem(IMPORT_MARKER_KEY, `complete:${userId}`);
  }
}

export async function listScheduledTasks(userId: string): Promise<ScheduledTask[]> {
  await ensureLegacyImport(userId);
  const response = await scheduledFetch("/api/scheduled-tasks", {}, userId);
  const body = await parseResponse<{ tasks: ScheduledTaskRecord[] }>(response);
  return body.tasks.map(fromApiTask);
}

export async function createScheduledTask(
  userId: string,
  input: ScheduledTaskInput,
  extraHeaders?: Record<string, string>
): Promise<ScheduledTask> {
  const response = await scheduledFetch(
    "/api/scheduled-tasks",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...withoutSessionKey(extraHeaders) },
      body: JSON.stringify(input),
    },
    userId
  );
  const body = await parseResponse<{ task: ScheduledTaskRecord }>(response);
  return fromApiTask(body.task);
}

export async function updateScheduledTask(
  userId: string,
  id: string,
  task: ScheduledTask,
  extraHeaders?: Record<string, string>
): Promise<ScheduledTask> {
  const response = await scheduledFetch(
    `/api/scheduled-tasks/${encodeURIComponent(id)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...withoutSessionKey(extraHeaders) },
      body: JSON.stringify(toApiTask(task)),
    },
    userId
  );
  const body = await parseResponse<{ task: ScheduledTaskRecord }>(response);
  return fromApiTask(body.task);
}

export async function deleteScheduledTask(userId: string, id: string): Promise<void> {
  const response = await scheduledFetch(
    `/api/scheduled-tasks/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    userId
  );
  if (!response.ok) await parseResponse(response);
}

export async function listScheduledTaskRuns(
  userId: string,
  taskId: string
): Promise<ScheduledTaskRunRecord[]> {
  const response = await scheduledFetch(
    `/api/scheduled-tasks/${encodeURIComponent(taskId)}/runs`,
    {},
    userId
  );
  const body = await parseResponse<{ runs: ScheduledTaskRunRecord[] }>(response);
  return body.runs;
}

export async function runScheduledTask(
  userId: string,
  id: string,
  apiKey?: string,
  baseUrl?: string
): Promise<ScheduledTaskRunRecord> {
  const headers = new Headers();
  if (apiKey) headers.set("x-provider-key", apiKey);
  if (baseUrl) headers.set("x-provider-base-url", baseUrl);
  const response = await scheduledFetch(
    `/api/scheduled-tasks/${encodeURIComponent(id)}/run`,
    { method: "POST", headers },
    userId
  );
  const body = await parseResponse<{ run: ScheduledTaskRunRecord }>(response);
  let run = body.run;
  for (
    let attempt = 0;
    attempt < 120 && (run.status === "queued" || run.status === "running");
    attempt += 1
  ) {
    const delay = attempt === 0 ? 350 : attempt < 3 ? 600 : 1000;
    await new Promise((resolve) => setTimeout(resolve, delay));
    const statusResponse = await scheduledFetch(
      `/api/scheduled-tasks/runs/${encodeURIComponent(run.id)}`,
      {},
      userId
    );
    run = (await parseResponse<{ run: ScheduledTaskRunRecord }>(statusResponse)).run;
  }
  return run;
}

export function taskInput(task: ScheduledTask): ScheduledTaskInput {
  return toApiTask(task);
}

export function scheduledRunMessage(run: ScheduledTaskRunRecord): string {
  if (run.status === "succeeded") return run.output || "The task completed without a response.";
  if (run.status === "failed") return run.error || "The task run failed.";
  return "The task is still running. Check its run history shortly.";
}
