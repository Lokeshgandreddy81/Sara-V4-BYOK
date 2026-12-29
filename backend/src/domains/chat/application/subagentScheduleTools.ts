import { randomUUID } from "node:crypto";
import type { ScheduledTaskInput } from "@charan-interiors/contracts";

export const SCHEDULE_TOOL_DEFINITION = {
  name: "schedule",
  description:
    "Schedule a one-shot timer (DurationSeconds) or recurring 5-field cron job (CronExpression) that wakes the agent via Prompt. One-shot timers with TimerCondition cancel early when a matching message arrives.",
  input_schema: {
    type: "object",
    properties: {
      Prompt: {
        type: "string",
        description: "Message delivered as a wakeup notification when the timer or cron fires.",
      },
      DurationSeconds: {
        type: "number",
        minimum: 0.01,
        maximum: 86400,
        description:
          "Seconds to wait for a one-shot timer (mutually exclusive with CronExpression).",
      },
      CronExpression: {
        type: "string",
        description: "Standard 5-field cron expression (mutually exclusive with DurationSeconds).",
      },
      TimerCondition: {
        type: "string",
        description:
          "Timer only: 'never' (default), 'any' (cancel on any subagent/swarm message), or a senderId.",
      },
      MaxIterations: {
        type: "integer",
        minimum: 1,
        description: "Cron only: maximum number of triggers before stopping.",
      },
      ExactTiming: {
        type: "boolean",
        description: "Cron only: fire at exact wall-clock boundary without jitter.",
      },
      IsDaemon: {
        type: "boolean",
        description:
          "Cron only: mark as standing job (retained past turn cleanup if host supports it).",
      },
    },
    required: ["Prompt"],
  },
} as const;

export const MANAGE_SCHEDULES_TOOL_DEFINITION = {
  name: "manage_schedules",
  description:
    "List, pause or cancel timers and cron schedules in the current conversation, including " +
    "recurring tasks saved from it (IsDaemon). Cancel deletes the saved task; pause stops it " +
    "until the user resumes it from Scheduled tasks.",
  input_schema: {
    type: "object",
    properties: {
      Action: {
        type: "string",
        enum: ["list", "cancel", "pause", "cancel_all"],
        description: "Action to perform.",
      },
      ScheduleId: {
        type: "string",
        description: "Target scheduleId when Action is 'cancel' or 'pause'.",
      },
    },
    required: ["Action"],
  },
} as const;

export interface ScheduleRecord {
  scheduleId: string;
  kind: "timer" | "cron";
  prompt: string;
  timerCondition?: string;
  cronExpression?: string;
  maxIterations?: number;
  isDaemon?: boolean;
  persistedTaskId?: string;
  iterationsFired: number;
  status: "active" | "fired" | "cancelled_early" | "cancelled" | "completed";
  createdAt: number;
  nextFireAt?: number;
}

/** The catalog selection, never a provider's possibly ambiguous upstream name. */
export type ScheduledModel = Pick<ScheduledTaskInput, "model" | "customModel" | "customProvider">;

export interface DaemonCronPersistContext {
  userId?: string | undefined;
  scheduledModel?: ScheduledModel | undefined;
  conversationId: string;
}

export type DaemonSchedulePersister = (
  schedule: ScheduleRecord,
  context: DaemonCronPersistContext
) => Promise<{ taskId: string } | null>;

let defaultDaemonSchedulePersister: DaemonSchedulePersister | null = null;

/**
 * Registers the host persister used to materialize `IsDaemon: true` cron jobs
 * into durable scheduled tasks without introducing cross-domain imports in chat.
 */
export function setDefaultDaemonSchedulePersister(persister: DaemonSchedulePersister | null): void {
  defaultDaemonSchedulePersister = persister;
}

export function getDefaultDaemonSchedulePersister(): DaemonSchedulePersister | null {
  return defaultDaemonSchedulePersister;
}

/** A recurring task saved from a daemon schedule in this conversation. */
export interface DurableScheduleEntry {
  scheduleId: string;
  taskId: string;
  prompt: string;
  status: "active" | "paused";
}

/**
 * Durable side of `manage_schedules`: survives the chat turn and server
 * restarts. `cancel`/`pause` return null when the conversation has no saved
 * task for that schedule.
 */
export interface DaemonScheduleDirectory {
  list(userId: string, conversationId: string): Promise<DurableScheduleEntry[]>;
  cancel(
    userId: string,
    conversationId: string,
    scheduleId: string
  ): Promise<{ taskId: string } | null>;
  pause(
    userId: string,
    conversationId: string,
    scheduleId: string
  ): Promise<{ taskId: string } | null>;
}

let defaultDaemonScheduleDirectory: DaemonScheduleDirectory | null = null;

export function setDefaultDaemonScheduleDirectory(directory: DaemonScheduleDirectory | null): void {
  defaultDaemonScheduleDirectory = directory;
}

export function getDefaultDaemonScheduleDirectory(): DaemonScheduleDirectory | null {
  return defaultDaemonScheduleDirectory;
}

interface InternalScheduleEntry {
  record: ScheduleRecord;
  timerHandle: ReturnType<typeof setTimeout> | null;
}

function parseCronField(field: string, min: number, max: number): Set<number> | null {
  const values = new Set<number>();
  for (const part of field.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) return null;
    const [rangePart, stepPart] = trimmed.split("/");
    if (!rangePart || trimmed.split("/").length > 2) return null;
    const step = stepPart === undefined ? 1 : Number(stepPart);
    if (!Number.isInteger(step) || step <= 0) return null;

    let start = min;
    let end = max;
    if (rangePart !== "*") {
      if (rangePart.includes("-")) {
        const [a, b] = rangePart.split("-").map(Number);
        if (
          a === undefined ||
          b === undefined ||
          !Number.isInteger(a) ||
          !Number.isInteger(b) ||
          a < min ||
          b > max ||
          a > b
        ) {
          return null;
        }
        start = a;
        end = b;
      } else {
        const single = Number(rangePart);
        if (!Number.isInteger(single) || single < min || single > max) return null;
        start = single;
        end = stepPart === undefined ? single : max;
      }
    }
    for (let v = start; v <= end; v += step) {
      values.add(v);
    }
  }
  return values.size > 0 ? values : null;
}

export function parseCronExpression(expr: string): {
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
} | null {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const minutes = parseCronField(parts[0]!, 0, 59);
  const hours = parseCronField(parts[1]!, 0, 23);
  const daysOfMonth = parseCronField(parts[2]!, 1, 31);
  const months = parseCronField(parts[3]!, 1, 12);
  const rawDow = parseCronField(parts[4]!, 0, 7);
  if (!minutes || !hours || !daysOfMonth || !months || !rawDow) return null;
  const daysOfWeek = new Set<number>();
  for (const d of rawDow) {
    daysOfWeek.add(d === 7 ? 0 : d);
  }
  return { minutes, hours, daysOfMonth, months, daysOfWeek };
}

export function computeNextCronFireMs(expr: string, fromMs = Date.now()): number | null {
  const parsed = parseCronExpression(expr);
  if (!parsed) return null;
  const cursor = new Date(fromMs);
  cursor.setSeconds(0, 0);
  cursor.setMinutes(cursor.getMinutes() + 1);

  // Search up to 366 days ahead (in minutes)
  const maxSteps = 366 * 24 * 60;
  for (let i = 0; i < maxSteps; i += 1) {
    if (
      parsed.minutes.has(cursor.getMinutes()) &&
      parsed.hours.has(cursor.getHours()) &&
      parsed.daysOfMonth.has(cursor.getDate()) &&
      parsed.months.has(cursor.getMonth() + 1) &&
      parsed.daysOfWeek.has(cursor.getDay())
    ) {
      return cursor.getTime();
    }
    cursor.setMinutes(cursor.getMinutes() + 1);
  }
  return null;
}

export interface ScheduleCoordinator {
  executeScheduleTool: (input: Record<string, unknown>) => { content: string; isError?: boolean };
  executeManageSchedulesTool: (input: Record<string, unknown>) => {
    content: string;
    isError?: boolean;
  };
  onIncomingSenderMessage: (senderId: string) => void;
  hasActiveSchedules: () => boolean;
  /** Keeps active schedule timers ref'd while a caller awaits wakeup; returns release fn. */
  holdTimersRef: () => () => void;
  listSchedules: () => ScheduleRecord[];
  /** Records the saved task on the live entry (listSchedules returns copies). */
  markPersisted: (scheduleId: string, taskId: string) => void;
  dispose: () => void;
}

export function createScheduleCoordinator(params: {
  onFire: (notification: string, schedule: ScheduleRecord) => void;
  now?: () => number;
}): ScheduleCoordinator {
  const now = params.now ?? Date.now;
  const entries = new Map<string, InternalScheduleEntry>();
  let disposed = false;
  let timerRefHolders = 0;

  const syncTimerRefs = () => {
    for (const entry of entries.values()) {
      if (entry.record.status !== "active" || !entry.timerHandle) continue;
      if (timerRefHolders > 0) entry.timerHandle.ref?.();
      else entry.timerHandle.unref?.();
    }
  };

  const armCronIteration = (entry: InternalScheduleEntry, exactTiming: boolean) => {
    if (disposed || entry.record.status !== "active" || !entry.record.cronExpression) return;
    const nextMs = computeNextCronFireMs(entry.record.cronExpression, now());
    if (nextMs === null) {
      entry.record.status = "completed";
      return;
    }
    const jitterMs = exactTiming ? 0 : Math.floor(Math.random() * 500);
    const delayMs = Math.max(10, nextMs - now() + jitterMs);
    entry.record.nextFireAt = nextMs + jitterMs;

    entry.timerHandle = setTimeout(() => {
      entry.timerHandle = null;
      if (disposed || entry.record.status !== "active") return;
      entry.record.iterationsFired += 1;
      params.onFire(
        `[Scheduled Cron ${entry.record.scheduleId} (#${entry.record.iterationsFired})]:\n${entry.record.prompt}`,
        { ...entry.record }
      );
      if (
        entry.record.maxIterations !== undefined &&
        entry.record.iterationsFired >= entry.record.maxIterations
      ) {
        entry.record.status = "completed";
        delete entry.record.nextFireAt;
      } else {
        armCronIteration(entry, exactTiming);
      }
    }, delayMs);
    if (timerRefHolders > 0) entry.timerHandle.ref?.();
    else entry.timerHandle.unref?.();
  };

  const executeScheduleTool = (
    input: Record<string, unknown>
  ): { content: string; isError?: boolean } => {
    if (disposed) {
      return { content: "Error: Schedule coordinator is disposed.", isError: true };
    }
    const prompt =
      typeof input["Prompt"] === "string" ? input["Prompt"].trim().slice(0, 4_000) : "";
    if (!prompt) {
      return { content: "Error: Prompt is required.", isError: true };
    }

    const hasDuration = input["DurationSeconds"] !== undefined;
    const hasCron =
      typeof input["CronExpression"] === "string" && input["CronExpression"].trim().length > 0;
    if (hasDuration === hasCron) {
      return {
        content: "Error: Provide exactly one of DurationSeconds or CronExpression.",
        isError: true,
      };
    }

    const scheduleId = `sched-${randomUUID().slice(0, 8)}`;

    if (hasDuration) {
      const durationSec = Number(input["DurationSeconds"]);
      if (!Number.isFinite(durationSec) || durationSec <= 0 || durationSec > 86_400) {
        return {
          content: "Error: DurationSeconds must be a finite number between 0 and 86400.",
          isError: true,
        };
      }
      const rawCondition =
        typeof input["TimerCondition"] === "string" && input["TimerCondition"].trim()
          ? input["TimerCondition"].trim()
          : "never";
      const delayMs = Math.max(1, Math.round(durationSec * 1_000));
      const createdAt = now();
      const record: ScheduleRecord = {
        scheduleId,
        kind: "timer",
        prompt,
        timerCondition: rawCondition,
        iterationsFired: 0,
        status: "active",
        createdAt,
        nextFireAt: createdAt + delayMs,
      };
      const entry: InternalScheduleEntry = { record, timerHandle: null };
      entry.timerHandle = setTimeout(() => {
        entry.timerHandle = null;
        if (disposed || entry.record.status !== "active") return;
        entry.record.iterationsFired = 1;
        entry.record.status = "fired";
        delete entry.record.nextFireAt;
        params.onFire(`[Timer ${scheduleId} fired]:\n${prompt}`, { ...entry.record });
      }, delayMs);
      if (timerRefHolders > 0) entry.timerHandle.ref?.();
      else entry.timerHandle.unref?.();
      entries.set(scheduleId, entry);

      return {
        content: JSON.stringify({
          scheduleId,
          kind: "timer",
          status: "active",
          durationSeconds: durationSec,
          timerCondition: rawCondition,
        }),
      };
    }

    const cronExpr = String(input["CronExpression"]).trim();
    if (!parseCronExpression(cronExpr)) {
      return {
        content: `Error: Invalid 5-field CronExpression '${cronExpr}'.`,
        isError: true,
      };
    }
    const maxIterations =
      typeof input["MaxIterations"] === "number" &&
      Number.isInteger(input["MaxIterations"]) &&
      input["MaxIterations"] >= 1
        ? input["MaxIterations"]
        : undefined;
    const exactTiming = input["ExactTiming"] === true;
    const isDaemon = input["IsDaemon"] === true;

    const record: ScheduleRecord = {
      scheduleId,
      kind: "cron",
      prompt,
      cronExpression: cronExpr,
      ...(maxIterations !== undefined ? { maxIterations } : {}),
      ...(isDaemon ? { isDaemon: true } : {}),
      iterationsFired: 0,
      status: "active",
      createdAt: now(),
    };
    const entry: InternalScheduleEntry = { record, timerHandle: null };
    entries.set(scheduleId, entry);
    armCronIteration(entry, exactTiming);

    return {
      content: JSON.stringify({
        scheduleId,
        kind: "cron",
        status: entry.record.status,
        cronExpression: cronExpr,
        ...(maxIterations !== undefined ? { maxIterations } : {}),
        ...(isDaemon ? { isDaemon: true } : {}),
      }),
    };
  };

  const cancelEntry = (entry: InternalScheduleEntry, status: "cancelled" | "cancelled_early") => {
    if (entry.timerHandle) {
      clearTimeout(entry.timerHandle);
      entry.timerHandle = null;
    }
    if (entry.record.status === "active") {
      entry.record.status = status;
      delete entry.record.nextFireAt;
    }
  };

  const executeManageSchedulesTool = (
    input: Record<string, unknown>
  ): { content: string; isError?: boolean } => {
    const action = input["Action"];
    if (action === "list") {
      return {
        content: JSON.stringify({
          schedules: [...entries.values()].map((e) => ({ ...e.record })),
        }),
      };
    }
    if (action === "cancel" || action === "pause") {
      // In-chat timers cannot be suspended, so pausing stops the local timer.
      const id = typeof input["ScheduleId"] === "string" ? input["ScheduleId"].trim() : "";
      const entry = id ? entries.get(id) : undefined;
      if (!entry) {
        return { content: `Error: Schedule '${id}' not found.`, isError: true };
      }
      cancelEntry(entry, "cancelled");
      return { content: JSON.stringify({ ok: true, scheduleId: id, status: entry.record.status }) };
    }
    if (action === "cancel_all") {
      const cancelledIds: string[] = [];
      for (const entry of entries.values()) {
        if (entry.record.status === "active") {
          cancelEntry(entry, "cancelled");
          cancelledIds.push(entry.record.scheduleId);
        }
      }
      return { content: JSON.stringify({ ok: true, cancelledIds }) };
    }
    return {
      content: `Error: Unknown manage_schedules Action '${String(action ?? "")}'.`,
      isError: true,
    };
  };

  const onIncomingSenderMessage = (senderId: string) => {
    if (disposed) return;
    for (const entry of entries.values()) {
      if (entry.record.kind !== "timer" || entry.record.status !== "active") continue;
      const cond = entry.record.timerCondition;
      if (!cond || cond === "never") continue;
      if (cond === "any" || cond === senderId) {
        cancelEntry(entry, "cancelled_early");
      }
    }
  };

  return {
    executeScheduleTool,
    executeManageSchedulesTool,
    onIncomingSenderMessage,
    hasActiveSchedules: () => [...entries.values()].some((e) => e.record.status === "active"),
    holdTimersRef: () => {
      timerRefHolders += 1;
      syncTimerRefs();
      let released = false;
      return () => {
        if (released) return;
        released = true;
        timerRefHolders = Math.max(0, timerRefHolders - 1);
        syncTimerRefs();
      };
    },
    listSchedules: () => [...entries.values()].map((e) => ({ ...e.record })),
    markPersisted: (scheduleId, taskId) => {
      const entry = entries.get(scheduleId);
      if (entry) entry.record.persistedTaskId = taskId;
    },
    dispose: () => {
      disposed = true;
      for (const entry of entries.values()) {
        cancelEntry(entry, "cancelled");
      }
    },
  };
}

export interface MonitoredWorkerSnapshot {
  id: string;
  name: string;
  updatedAt: number;
  state: string;
}

export interface SwarmStallMonitor {
  start: () => void;
  dispose: () => void;
}

/**
 * Periodic stall watchdog (swarm_monitor equivalent):
 * Checks active subagents/swarm workers and notifies the coordinator if a worker
 * stays busy past `stallThresholdMs` without progress.
 */
export function createSwarmStallMonitor(params: {
  getActiveWorkers: () => MonitoredWorkerSnapshot[];
  onStallDetected: (worker: MonitoredWorkerSnapshot, stalledMs: number) => void;
  checkIntervalMs?: number;
  stallThresholdMs?: number;
  now?: () => number;
}): SwarmStallMonitor {
  const checkIntervalMs = params.checkIntervalMs ?? 10_000;
  const stallThresholdMs = params.stallThresholdMs ?? 25_000;
  const now = params.now ?? Date.now;
  const reportedUpdatedAt = new Map<string, number>();
  let intervalHandle: ReturnType<typeof setInterval> | null = null;
  let disposed = false;

  const tick = () => {
    if (disposed) return;
    const workers = params.getActiveWorkers();
    const activeIds = new Set(workers.map((w) => w.id));
    for (const id of [...reportedUpdatedAt.keys()]) {
      if (!activeIds.has(id)) reportedUpdatedAt.delete(id);
    }

    const currentMs = now();
    for (const worker of workers) {
      const elapsed = currentMs - worker.updatedAt;
      if (elapsed >= stallThresholdMs && reportedUpdatedAt.get(worker.id) !== worker.updatedAt) {
        reportedUpdatedAt.set(worker.id, worker.updatedAt);
        params.onStallDetected(worker, elapsed);
      }
    }
  };

  return {
    start: () => {
      if (disposed || intervalHandle) return;
      intervalHandle = setInterval(tick, checkIntervalMs);
      intervalHandle.unref?.();
    },
    dispose: () => {
      disposed = true;
      if (intervalHandle) {
        clearInterval(intervalHandle);
        intervalHandle = null;
      }
      reportedUpdatedAt.clear();
    },
  };
}

type ToolResult = { content: string; isError?: boolean };

interface DurableAck {
  scheduleId: string;
  taskId?: string;
  status: "deleted" | "paused" | "failed";
  error?: string;
}

const durableError = (err: unknown) =>
  err instanceof Error ? err.message : "The saved recurring task could not be updated.";

/**
 * `manage_schedules` with cancellation propagated to recurring tasks saved
 * from this conversation, so stopping a daemon schedule also stops its durable
 * job — including ones created in earlier turns or before a restart.
 */
export async function executeManageSchedulesWithDurable(params: {
  coordinator: ScheduleCoordinator;
  directory: DaemonScheduleDirectory | null;
  userId?: string | undefined;
  conversationId: string;
  input: Record<string, unknown>;
}): Promise<ToolResult> {
  const { coordinator, directory, userId, conversationId, input } = params;
  if (!directory || !userId) return coordinator.executeManageSchedulesTool(input);
  const action = input["Action"];

  if (action === "list") {
    const local = coordinator.listSchedules();
    try {
      const durable = await directory.list(userId, conversationId);
      return { content: JSON.stringify({ schedules: local, savedTasks: durable }) };
    } catch (err) {
      return {
        content: JSON.stringify({ schedules: local, savedTasksError: durableError(err) }),
      };
    }
  }

  if (action === "cancel" || action === "pause") {
    const id = typeof input["ScheduleId"] === "string" ? input["ScheduleId"].trim() : "";
    const hasLocal = Boolean(id) && coordinator.listSchedules().some((s) => s.scheduleId === id);
    const local = hasLocal
      ? coordinator.executeManageSchedulesTool({ Action: action, ScheduleId: id })
      : null;
    let ack: DurableAck | null = null;
    if (id) {
      try {
        const done = await directory[action](userId, conversationId, id);
        if (done) {
          ack = {
            scheduleId: id,
            taskId: done.taskId,
            status: action === "cancel" ? "deleted" : "paused",
          };
        }
      } catch (err) {
        ack = { scheduleId: id, status: "failed", error: durableError(err) };
      }
    }
    if (!local && !ack) {
      return { content: `Error: Schedule '${id}' not found.`, isError: true };
    }
    const localStatus =
      local && !local.isError
        ? (JSON.parse(local.content) as { status?: string }).status
        : undefined;
    const failed = ack?.status === "failed";
    return {
      content: JSON.stringify({
        ok: !failed,
        scheduleId: id,
        ...(localStatus ? { status: localStatus } : {}),
        ...(ack ? { savedTask: ack } : {}),
      }),
      ...(failed ? { isError: true } : {}),
    };
  }

  if (action === "cancel_all") {
    const local = JSON.parse(coordinator.executeManageSchedulesTool(input).content) as {
      cancelledIds: string[];
    };
    const savedTasks: DurableAck[] = [];
    let listError: string | undefined;
    try {
      for (const entry of await directory.list(userId, conversationId)) {
        try {
          const done = await directory.cancel(userId, conversationId, entry.scheduleId);
          if (done)
            savedTasks.push({
              scheduleId: entry.scheduleId,
              taskId: done.taskId,
              status: "deleted",
            });
        } catch (err) {
          savedTasks.push({
            scheduleId: entry.scheduleId,
            status: "failed",
            error: durableError(err),
          });
        }
      }
    } catch (err) {
      listError = durableError(err);
    }
    const failed = Boolean(listError) || savedTasks.some((ack) => ack.status === "failed");
    return {
      content: JSON.stringify({
        ok: !failed,
        cancelledIds: local.cancelledIds,
        savedTasks,
        ...(listError ? { savedTasksError: listError } : {}),
      }),
      ...(failed ? { isError: true } : {}),
    };
  }

  return coordinator.executeManageSchedulesTool(input);
}
