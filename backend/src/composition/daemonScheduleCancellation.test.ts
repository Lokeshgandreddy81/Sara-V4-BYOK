import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSubagentToolCoordinator } from "../domains/chat/application/subagentExecutor.js";
import { DaemonScheduleLinkRepository } from "../domains/chat/repositories/daemonScheduleLinkRepository.js";
import { ConversationRepository } from "../domains/conversations/repositories/conversationRepository.js";
import { ScheduledTaskService } from "../domains/scheduled/application/scheduledTaskService.js";
import { ScheduledTaskRepository } from "../domains/scheduled/repositories/scheduledTaskRepository.js";
import { openChatDatabase, type ChatDatabase } from "../platform/database/chatDatabase.js";
import {
  createDaemonScheduleDirectory,
  createDaemonSchedulePersister,
} from "./daemonSchedulePersister.js";

const MODEL = "openrouter/anthropic/claude-sonnet-5";
const USER = "owner";
const CONVERSATION = "thread-1";
const FAR_FUTURE = Date.now() + 40 * 24 * 60 * 60_000;

/** One server process: its own database handle, services and chat turn. */
function boot(file: string, userId = USER, conversationId = CONVERSATION) {
  const db: ChatDatabase = openChatDatabase(file);
  const tasks = new ScheduledTaskRepository(db);
  const prompts: string[] = [];
  const service = new ScheduledTaskService(
    tasks,
    new ConversationRepository(db),
    async (request) => {
      prompts.push(String(request.messages.at(-1)?.content ?? ""));
      return {
        content: "Done.",
        thinkingTime: "1s",
        stepTitle: "Complete",
        stepDescription: "",
        thoughtDetails: [],
        modelUsed: MODEL,
        providerUsed: "openrouter",
      };
    },
    async () => ({ apiKey: "test-provider-key", baseUrl: "https://provider.example.com" })
  );
  const links = new DaemonScheduleLinkRepository(db);
  const turn = createSubagentToolCoordinator({
    upstreamModelId: "anthropic/claude-sonnet-5",
    scheduledModel: { model: MODEL },
    conversationId,
    userId,
    apiKey: "sk-test",
    baseSubagentTools: [],
    runToolLoop: async () => ({ finalText: "unused" }),
    executeSandboxTool: async () => ({ content: "unused" }),
    persistDaemonCron: createDaemonSchedulePersister(
      () => service,
      () => links
    ),
    daemonScheduleDirectory: createDaemonScheduleDirectory(
      () => service,
      () => links
    ),
  });
  const stop = async () => {
    await turn.dispose();
    db.close();
  };
  return { db, tasks, service, links, turn, prompts, stop };
}

async function scheduleDaemon(
  turn: ReturnType<typeof boot>["turn"],
  prompt: string
): Promise<{ scheduleId: string; persistedTaskId: string }> {
  const result = await turn.executeTool("schedule", {
    Prompt: prompt,
    CronExpression: "30 9 * * *",
    IsDaemon: true,
  });
  const parsed = JSON.parse(result.content) as { scheduleId: string; persistedTaskId?: string };
  assert.ok(parsed.persistedTaskId, result.content);
  return { scheduleId: parsed.scheduleId, persistedTaskId: parsed.persistedTaskId };
}

const databaseFile = (t: { after: (fn: () => void) => void }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daemon-cancel-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "chat.db");
};

test("cancelling a daemon schedule after a restart stops its saved task from running", async (t) => {
  const file = databaseFile(t);
  const first = boot(file);
  const cancelled = await scheduleDaemon(first.turn, "Audit error budgets");
  const kept = await scheduleDaemon(first.turn, "Summarise open incidents");
  await first.stop();

  // Restart: a new process with no in-chat schedules left.
  const second = boot(file);
  t.after(() => second.stop());
  const listed = JSON.parse(
    (await second.turn.executeTool("manage_schedules", { Action: "list" })).content
  ) as { schedules: unknown[]; savedTasks: Array<{ scheduleId: string; status: string }> };
  assert.deepEqual(listed.schedules, []);
  assert.deepEqual(
    listed.savedTasks.map(({ scheduleId, status }) => ({ scheduleId, status })),
    [
      { scheduleId: cancelled.scheduleId, status: "active" },
      { scheduleId: kept.scheduleId, status: "active" },
    ]
  );

  const result = await second.turn.executeTool("manage_schedules", {
    Action: "cancel",
    ScheduleId: cancelled.scheduleId,
  });
  assert.equal(result.isError, undefined);
  assert.deepEqual(JSON.parse(result.content), {
    ok: true,
    scheduleId: cancelled.scheduleId,
    savedTask: {
      scheduleId: cancelled.scheduleId,
      taskId: cancelled.persistedTaskId,
      status: "deleted",
    },
  });
  assert.equal(await second.service.get(USER, cancelled.persistedTaskId), null);

  // Every saved task is now due; only the one still scheduled may run.
  assert.equal(await second.service.executeNext(FAR_FUTURE), true);
  assert.equal(await second.service.executeNext(FAR_FUTURE), false);
  assert.deepEqual(second.prompts, ["Summarise open incidents"]);
  assert.deepEqual(
    (await second.links.listByConversation(USER, CONVERSATION)).map((link) => link.scheduleId),
    [kept.scheduleId]
  );
});

test("pausing keeps the saved task but stops its next execution", async (t) => {
  const file = databaseFile(t);
  const first = boot(file);
  const daemon = await scheduleDaemon(first.turn, "Audit error budgets");
  await first.stop();

  const second = boot(file);
  t.after(() => second.stop());
  const result = await second.turn.executeTool("manage_schedules", {
    Action: "pause",
    ScheduleId: daemon.scheduleId,
  });
  assert.equal(result.isError, undefined);
  assert.deepEqual(JSON.parse(result.content).savedTask, {
    scheduleId: daemon.scheduleId,
    taskId: daemon.persistedTaskId,
    status: "paused",
  });
  const task = await second.service.get(USER, daemon.persistedTaskId);
  assert.equal(task?.isActive, false);
  assert.equal(task?.nextRunAt, null);
  assert.equal(await second.service.executeNext(FAR_FUTURE), false);
  const listed = JSON.parse(
    (await second.turn.executeTool("manage_schedules", { Action: "list" })).content
  ) as { savedTasks: Array<{ status: string }> };
  assert.deepEqual(
    listed.savedTasks.map((entry) => entry.status),
    ["paused"]
  );
});

test("cancel_all removes this conversation's saved tasks only, and never another user's", async (t) => {
  const file = databaseFile(t);
  const owner = boot(file);
  const ownLocal = await scheduleDaemon(owner.turn, "Audit error budgets");
  const other = boot(file, "intruder");
  const otherDaemon = await scheduleDaemon(other.turn, "Intruder job");
  const elsewhere = boot(file, USER, "thread-2");
  const elsewhereDaemon = await scheduleDaemon(elsewhere.turn, "Other thread job");
  t.after(async () => {
    await other.stop();
    await elsewhere.stop();
  });

  // Another user cannot reach the owner's saved task by its schedule ID.
  const refused = await other.turn.executeTool("manage_schedules", {
    Action: "cancel",
    ScheduleId: ownLocal.scheduleId,
  });
  assert.equal(refused.isError, true);
  assert.ok(await owner.service.get(USER, ownLocal.persistedTaskId));

  const result = await owner.turn.executeTool("manage_schedules", { Action: "cancel_all" });
  assert.equal(result.isError, undefined);
  assert.deepEqual(JSON.parse(result.content), {
    ok: true,
    cancelledIds: [ownLocal.scheduleId],
    savedTasks: [
      { scheduleId: ownLocal.scheduleId, taskId: ownLocal.persistedTaskId, status: "deleted" },
    ],
  });
  assert.equal(await owner.service.get(USER, ownLocal.persistedTaskId), null);
  assert.ok(await owner.service.get(USER, elsewhereDaemon.persistedTaskId));
  assert.ok(await other.service.get("intruder", otherDaemon.persistedTaskId));
  await owner.stop();
});

test("a saved task whose link cannot be written is removed instead of left uncancellable", async (t) => {
  const db = openChatDatabase(":memory:");
  t.after(() => db.close());
  const tasks = new ScheduledTaskRepository(db);
  const service = new ScheduledTaskService(
    tasks,
    new ConversationRepository(db),
    undefined,
    async () => ({ apiKey: "test-provider-key", baseUrl: "https://provider.example.com" })
  );
  const persist = createDaemonSchedulePersister(
    () => service,
    () => ({
      link: async () => {
        throw new Error("link store unavailable");
      },
    })
  );
  await assert.rejects(
    persist(
      {
        scheduleId: "sched-1",
        kind: "cron",
        prompt: "Audit error budgets",
        cronExpression: "30 9 * * *",
        isDaemon: true,
        iterationsFired: 0,
        status: "active",
        createdAt: Date.now(),
      },
      { userId: USER, conversationId: CONVERSATION, scheduledModel: { model: MODEL } }
    ),
    /link store unavailable/
  );
  assert.deepEqual(await tasks.list(USER), []);
});
