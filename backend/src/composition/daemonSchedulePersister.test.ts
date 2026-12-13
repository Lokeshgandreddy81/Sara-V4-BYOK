import assert from "node:assert/strict";
import test from "node:test";
import type { ChatRequest } from "@charan-interiors/contracts";
import type { ScheduleRecord } from "../domains/chat/application/subagentScheduleTools.js";
import { ConversationRepository } from "../domains/conversations/repositories/conversationRepository.js";
import { ScheduledTaskService } from "../domains/scheduled/application/scheduledTaskService.js";
import { ScheduledTaskRepository } from "../domains/scheduled/repositories/scheduledTaskRepository.js";
import { DaemonScheduleLinkRepository } from "../domains/chat/repositories/daemonScheduleLinkRepository.js";
import { openChatDatabase } from "../platform/database/chatDatabase.js";
import { createDaemonSchedulePersister } from "./daemonSchedulePersister.js";

const schedule: ScheduleRecord = {
  scheduleId: "schedule-1",
  kind: "cron",
  prompt: "Check the service.",
  cronExpression: "30 9 * * 1-5",
  isDaemon: true,
  iterationsFired: 0,
  status: "active",
  createdAt: Date.now(),
};
const context = { userId: "owner", conversationId: "thread-1" };

for (const { selection, provider } of [
  // The upstream name "anthropic/claude-sonnet-5" is itself another provider's catalog ID.
  { selection: { model: "openrouter/anthropic/claude-sonnet-5" }, provider: "openrouter" },
  {
    selection: { model: "custom-model", customProvider: "azure", customModel: "prod-deploy" },
    provider: "azure",
  },
] as const) {
  test(`daemon persists and runs the original ${provider} selection`, async (t) => {
    const db = openChatDatabase(":memory:");
    t.after(() => db.close());
    const tasks = new ScheduledTaskRepository(db);
    const requests: ChatRequest[] = [];
    const service = new ScheduledTaskService(
      tasks,
      new ConversationRepository(db),
      async (request, options) => {
        assert.equal(options?.injectedApiKey, "test-provider-key");
        requests.push(request);
        return {
          content: "Done.",
          thinkingTime: "1s",
          stepTitle: "Complete",
          stepDescription: "",
          thoughtDetails: [],
          modelUsed: request.customModel ?? request.model,
          providerUsed: provider,
        };
      },
      async (userId, selectedProvider) => {
        assert.equal(userId, context.userId);
        assert.equal(selectedProvider, provider);
        return {
          apiKey: "test-provider-key",
          baseUrl: "https://provider.example.com",
        };
      }
    );
    const persist = createDaemonSchedulePersister(
      () => service,
      () => new DaemonScheduleLinkRepository(db)
    );
    const persisted = await persist(schedule, { ...context, scheduledModel: selection });
    assert.ok(persisted);
    const dueAt = Date.now() - 1_000;
    db.prepare("UPDATE scheduled_tasks SET next_run_at = ? WHERE id = ?").run(
      dueAt,
      persisted.taskId
    );
    assert.equal(await service.executeNext(), true);
    const runs = await tasks.listRuns(context.userId, persisted.taskId);
    assert.equal(runs[0]?.status, "succeeded");
    assert.equal(runs[0]?.providerUsed, provider);
    assert.deepEqual(requests, [
      { ...selection, messages: [{ role: "user", content: schedule.prompt }], effort: "Medium" },
    ]);
  });
}

test("daemon rejects missing, incomplete or unknown selections before insert", async (t) => {
  const db = openChatDatabase(":memory:");
  t.after(() => db.close());
  const tasks = new ScheduledTaskRepository(db);
  const service = new ScheduledTaskService(tasks, new ConversationRepository(db));
  const persist = createDaemonSchedulePersister(
    () => service,
    () => new DaemonScheduleLinkRepository(db)
  );
  await assert.rejects(persist(schedule, context), /selected model/);
  await assert.rejects(
    persist(schedule, { ...context, scheduledModel: { model: "custom-model" } }),
    /selected model/
  );
  await assert.rejects(
    persist(schedule, { ...context, scheduledModel: { model: "unknown-model" } }),
    /UNKNOWN_MODEL/
  );
  assert.deepEqual(await tasks.list(context.userId), []);
});

test("daemon refuses a cadence it cannot store exactly and creates no task", async (t) => {
  const db = openChatDatabase(":memory:");
  t.after(() => db.close());
  const tasks = new ScheduledTaskRepository(db);
  const service = new ScheduledTaskService(tasks, new ConversationRepository(db));
  const persist = createDaemonSchedulePersister(
    () => service,
    () => new DaemonScheduleLinkRepository(db)
  );
  await assert.rejects(
    persist(
      { ...schedule, cronExpression: "*/15 * * * *" },
      { ...context, scheduledModel: { model: "openrouter/anthropic/claude-sonnet-5" } }
    ),
    /cannot be saved as a recurring task/
  );
  assert.deepEqual(await tasks.list(context.userId), []);
});
