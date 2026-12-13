import { ScheduledTaskInputSchema, type ScheduledTaskInput } from "@charan-interiors/contracts";
import {
  parseCronExpression,
  type DaemonScheduleDirectory,
  type DaemonSchedulePersister,
  type ScheduleRecord,
  type ScheduledModel,
} from "../domains/chat/application/subagentScheduleTools.js";
import { ScheduledTaskService } from "../domains/scheduled/application/scheduledTaskService.js";
import { DaemonScheduleLinkRepository } from "../domains/chat/repositories/daemonScheduleLinkRepository.js";

type CronRecurrence = Pick<
  ScheduledTaskInput,
  "frequency" | "time" | "timezone" | "dayOfWeek" | "dayOfMonth"
>;

/** In-chat cron schedules fire on this process's wall clock (see computeNextCronFireMs). */
export function inChatCronTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

const UNREPRESENTABLE_CRON =
  "This cron cadence cannot be saved as a recurring task. Durable schedules support one time of day " +
  "(a single minute and hour) every day, on weekdays, on one weekday, or on one day of the month " +
  "(1-28). The schedule still runs in this chat.";

const sameSet = (set: Set<number>, values: number[]) =>
  set.size === values.length && values.every((value) => set.has(value));
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

/**
 * Maps a cron expression onto a scheduled-task recurrence only when every
 * occurrence is preserved exactly; anything else is rejected rather than
 * silently changing the cadence.
 */
export function exactRecurrenceFromCron(
  cronExpression: string,
  timezone: string = inChatCronTimezone()
): CronRecurrence {
  const parsed = parseCronExpression(cronExpression);
  if (!parsed) throw new Error("Invalid cron expression.");
  if (
    parsed.minutes.size !== 1 ||
    parsed.hours.size !== 1 ||
    !sameSet(parsed.months, range(1, 12))
  ) {
    throw new Error(UNREPRESENTABLE_CRON);
  }
  const minute = [...parsed.minutes][0]!;
  const hour = [...parsed.hours][0]!;
  const time = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  const everyDayOfMonth = sameSet(parsed.daysOfMonth, range(1, 31));
  const everyWeekday = sameSet(parsed.daysOfWeek, range(0, 6));

  if (everyDayOfMonth && everyWeekday) return { frequency: "daily", time, timezone };
  if (everyDayOfMonth && sameSet(parsed.daysOfWeek, range(1, 5))) {
    return { frequency: "weekdays", time, timezone };
  }
  if (everyDayOfMonth && parsed.daysOfWeek.size === 1) {
    return { frequency: "weekly", time, timezone, dayOfWeek: [...parsed.daysOfWeek][0]! };
  }
  // Monthly tasks clamp day 29-31 to the month's last day; cron skips those
  // months instead, so only days 1-28 match exactly.
  if (everyWeekday && parsed.daysOfMonth.size === 1) {
    const dayOfMonth = [...parsed.daysOfMonth][0]!;
    if (dayOfMonth <= 28) return { frequency: "monthly", time, timezone, dayOfMonth };
  }
  throw new Error(UNREPRESENTABLE_CRON);
}

/**
 * Converts an in-conversation daemon cron `ScheduleRecord` into a persistent `ScheduledTaskInput`.
 */
export function cronScheduleToTaskInput(
  schedule: ScheduleRecord,
  selection?: ScheduledModel
): ScheduledTaskInput {
  if (!schedule.cronExpression) throw new Error("Cron schedules need a cron expression.");
  const recurrence = exactRecurrenceFromCron(schedule.cronExpression);
  const singleLineTitle = schedule.prompt.replace(/\s+/g, " ").trim().slice(0, 80);
  const result = ScheduledTaskInputSchema.safeParse({
    title: singleLineTitle || "Daemon schedule",
    prompt: schedule.prompt,
    icon: "⏱️",
    ...recurrence,
    isActive: true,
    model: selection?.model,
    ...(selection?.model === "custom-model"
      ? { customModel: selection.customModel, customProvider: selection.customProvider }
      : {}),
    effort: "Medium",
    notifications: "Important updates",
    startInNewChat: true,
  });
  if (!result.success) {
    throw new Error("Cannot save this schedule. Check the selected model and schedule settings.");
  }
  return result.data;
}

/**
 * Composition-layer adapter that bridges `schedule({ CronExpression, IsDaemon: true })`
 * to `ScheduledTaskService` so recurring daemon jobs survive past chat request disposal.
 */
export function createDaemonSchedulePersister(
  getService: () => Pick<ScheduledTaskService, "create" | "delete"> = () =>
    new ScheduledTaskService(),
  getLinks: () => Pick<DaemonScheduleLinkRepository, "link"> = () =>
    new DaemonScheduleLinkRepository()
): DaemonSchedulePersister {
  return async (schedule, context) => {
    if (!schedule.isDaemon || schedule.kind !== "cron" || !context.userId) {
      return null;
    }
    const input = cronScheduleToTaskInput(schedule, context.scheduledModel);
    const service = getService();
    const created = await service.create(context.userId, input);
    try {
      await getLinks().link(context.userId, {
        scheduleId: schedule.scheduleId,
        conversationId: context.conversationId,
        taskId: created.id,
        prompt: schedule.prompt,
      });
    } catch (err) {
      // A task the chat can no longer find would be impossible to cancel from it.
      await service.delete(context.userId, created.id).catch(() => undefined);
      throw err;
    }
    return { taskId: created.id };
  };
}

/**
 * Durable side of `manage_schedules`: finds the tasks saved from a
 * conversation and pauses or deletes them, dropping links whose task the user
 * already deleted from Scheduled tasks.
 */
export function createDaemonScheduleDirectory(
  getService: () => Pick<ScheduledTaskService, "get" | "pause" | "delete"> = () =>
    new ScheduledTaskService(),
  getLinks: () => DaemonScheduleLinkRepository = () => new DaemonScheduleLinkRepository()
): DaemonScheduleDirectory {
  const findLink = async (userId: string, conversationId: string, scheduleId: string) =>
    (await getLinks().listByConversation(userId, conversationId)).find(
      (link) => link.scheduleId === scheduleId
    );
  return {
    async list(userId, conversationId) {
      const service = getService();
      const entries = [];
      for (const link of await getLinks().listByConversation(userId, conversationId)) {
        const task = await service.get(userId, link.taskId);
        if (!task) {
          await getLinks().remove(userId, conversationId, link.scheduleId);
          continue;
        }
        entries.push({
          scheduleId: link.scheduleId,
          taskId: link.taskId,
          prompt: link.prompt,
          status: task.isActive ? ("active" as const) : ("paused" as const),
        });
      }
      return entries;
    },
    async cancel(userId, conversationId, scheduleId) {
      const link = await findLink(userId, conversationId, scheduleId);
      if (!link) return null;
      await getService().delete(userId, link.taskId);
      await getLinks().remove(userId, conversationId, scheduleId);
      return { taskId: link.taskId };
    },
    async pause(userId, conversationId, scheduleId) {
      const link = await findLink(userId, conversationId, scheduleId);
      if (!link) return null;
      if (!(await getService().pause(userId, link.taskId))) {
        await getLinks().remove(userId, conversationId, scheduleId);
        return null;
      }
      return { taskId: link.taskId };
    },
  };
}
