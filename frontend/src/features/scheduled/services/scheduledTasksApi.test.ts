import assert from "node:assert/strict";
import test from "node:test";
import type { ScheduledTaskRecord, ScheduledTaskRunRecord } from "@charan-interiors/contracts";
import type { ScheduledTask } from "../components/scheduledTypes";
import {
  createScheduledTask,
  deleteScheduledTask,
  listScheduledTaskRuns,
  listScheduledTasks,
  normalizeTimeForSelection,
  resolveModelCreator,
  runScheduledTask,
  ScheduledCredentialRequiredError,
  scheduledModelName,
  taskInput,
  updateScheduledTask,
} from "./scheduledTasksApi";

const taskRecord: ScheduledTaskRecord = {
  id: "task-a",
  title: "Account task",
  prompt: "Summarize my day.",
  icon: "⏱️",
  frequency: "daily",
  time: "09:00",
  timezone: "UTC",
  isActive: true,
  createdAt: 1,
  updatedAt: 1,
  lastRunAt: null,
  nextRunAt: null,
  notifications: "Important updates",
  startInNewChat: false,
  model: "gpt-6-astra",
  effort: "Medium",
};

const runRecord: ScheduledTaskRunRecord = {
  id: "run-a",
  taskId: taskRecord.id,
  trigger: "manual",
  status: "succeeded",
  scheduledFor: null,
  createdAt: 1,
  startedAt: 1,
  finishedAt: 2,
  output: "Done.",
  error: null,
  modelUsed: taskRecord.model,
  providerUsed: "openai",
  conversationId: null,
};

const task: ScheduledTask = {
  id: taskRecord.id,
  title: taskRecord.title,
  prompt: taskRecord.prompt,
  icon: taskRecord.icon,
  frequency: taskRecord.frequency,
  time: "9:00 AM",
  timezone: taskRecord.timezone,
  isActive: true,
  createdAt: taskRecord.createdAt,
  notifications: taskRecord.notifications,
  startInNewChat: taskRecord.startInNewChat,
  model: taskRecord.model,
  effort: taskRecord.effort,
};

async function withBrowserStorage<T>(
  run: (entries: Map<string, string>) => Promise<T>
): Promise<T> {
  const previousStorage = globalThis.localStorage;
  const entries = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    },
  });
  try {
    return await run(entries);
  } finally {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: previousStorage,
    });
  }
}

test("every scheduled task request carries the account that initiated it", async () => {
  await withBrowserStorage(async () => {
    const previousFetch = globalThis.fetch;
    const captured: Array<{ path: string; method: string; expectedUserId: string | null }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? "GET";
      captured.push({
        path,
        method,
        expectedUserId: new Headers(init?.headers).get("X-Expected-User-Id"),
      });
      if (method === "DELETE") return new Response(null, { status: 204 });
      if (path.endsWith("/runs")) return Response.json({ runs: [runRecord] });
      if (path.includes("/runs/")) return Response.json({ run: runRecord });
      if (path.endsWith("/run")) {
        return Response.json({ run: { ...runRecord, status: "running", output: null } });
      }
      if (method === "GET") return Response.json({ tasks: [taskRecord] });
      return Response.json({ task: taskRecord });
    }) as typeof fetch;

    try {
      const userId = "scheduled-account-a";
      assert.deepEqual(await listScheduledTasks(userId), [task]);
      assert.deepEqual(await createScheduledTask(userId, taskInput(task)), task);
      assert.deepEqual(await updateScheduledTask(userId, task.id, task), task);
      await deleteScheduledTask(userId, task.id);
      assert.deepEqual(await listScheduledTaskRuns(userId, task.id), [runRecord]);
      assert.deepEqual(await runScheduledTask(userId, task.id), runRecord);

      assert.equal(captured.length, 7);
      assert.deepEqual(
        captured.map(({ method, expectedUserId }) => ({ method, expectedUserId })),
        ["GET", "POST", "PUT", "DELETE", "GET", "POST", "GET"].map((method) => ({
          method,
          expectedUserId: userId,
        }))
      );
      assert.equal(captured[6]?.path, "/api/scheduled-tasks/runs/run-a");
    } finally {
      globalThis.fetch = previousFetch;
    }
  });
});

test("legacy scheduled tasks stay reserved to the account that begins import", async () => {
  await withBrowserStorage(async (entries) => {
    const previousFetch = globalThis.fetch;
    const requestedPaths: string[] = [];
    entries.set(
      "shoebox_scheduled_tasks",
      JSON.stringify([
        {
          id: "legacy-task",
          title: "Legacy task",
          prompt: "Review updates.",
          frequency: "daily",
          time: "9:00 AM",
        },
      ])
    );
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      requestedPaths.push(`${init?.method ?? "GET"} ${path}`);
      if (path.endsWith("/import")) return Response.json({ imported: 1, skipped: 0 });
      return Response.json({ tasks: [] });
    }) as typeof fetch;

    try {
      await listScheduledTasks("scheduled-account-a");
      await listScheduledTasks("scheduled-account-b");

      assert.deepEqual(requestedPaths, [
        "POST /api/scheduled-tasks/import",
        "GET /api/scheduled-tasks",
        "GET /api/scheduled-tasks",
      ]);
      assert.equal(
        entries.get("shoebox_scheduled_tasks_imported_v1"),
        "complete:scheduled-account-a"
      );
      assert.equal(entries.has("shoebox_scheduled_tasks"), false);
    } finally {
      globalThis.fetch = previousFetch;
    }
  });
});

test("failed legacy import remains retryable only by its reserved account", async () => {
  await withBrowserStorage(async (entries) => {
    const previousFetch = globalThis.fetch;
    let importAttempts = 0;
    const requestedPaths: string[] = [];
    entries.set(
      "shoebox_scheduled_tasks",
      JSON.stringify([
        {
          id: "legacy-task",
          title: "Legacy task",
          prompt: "Review updates.",
          frequency: "daily",
          time: "9:00 AM",
        },
      ])
    );
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      requestedPaths.push(`${init?.method ?? "GET"} ${path}`);
      if (path.endsWith("/import")) {
        importAttempts += 1;
        if (importAttempts === 1)
          return Response.json({ error: "Temporarily unavailable." }, { status: 503 });
        return Response.json({ imported: 1, skipped: 0 });
      }
      return Response.json({ tasks: [] });
    }) as typeof fetch;

    try {
      await assert.rejects(listScheduledTasks("scheduled-account-a"), /Temporarily unavailable/);
      await listScheduledTasks("scheduled-account-b");
      await listScheduledTasks("scheduled-account-a");

      assert.equal(importAttempts, 2);
      assert.deepEqual(requestedPaths, [
        "POST /api/scheduled-tasks/import",
        "GET /api/scheduled-tasks",
        "POST /api/scheduled-tasks/import",
        "GET /api/scheduled-tasks",
      ]);
      assert.equal(
        entries.get("shoebox_scheduled_tasks_imported_v1"),
        "complete:scheduled-account-a"
      );
    } finally {
      globalThis.fetch = previousFetch;
    }
  });
});

test("normalizeTimeForSelection standardizes user and template times to 15-minute intervals", () => {
  assert.equal(normalizeTimeForSelection(""), "9:00 AM");
  assert.equal(normalizeTimeForSelection("09:00 AM"), "9:00 AM");
  assert.equal(normalizeTimeForSelection("09:15 am"), "9:15 AM");
  assert.equal(normalizeTimeForSelection("12:00 PM"), "12:00 PM");
  assert.equal(normalizeTimeForSelection("12:45 AM"), "12:45 AM");
  assert.equal(normalizeTimeForSelection("  4:30 pm "), "4:30 PM");
  assert.equal(normalizeTimeForSelection("11:45 PM"), "11:45 PM");
});

test("resolveModelCreator accurately maps model identifiers to creator logos", () => {
  assert.equal(resolveModelCreator("gpt-6-astra"), "openai");
  assert.equal(resolveModelCreator("claude-opus-5.5"), "anthropic");
  assert.equal(resolveModelCreator("gemini-4-argon"), "google");
  assert.equal(resolveModelCreator("deepseek-v4-pro"), "deepseek");
  assert.equal(resolveModelCreator("grok-4.7"), "xai");
  assert.equal(resolveModelCreator("nemotron-5"), "nvidia");
  assert.equal(resolveModelCreator("qwen-3-max"), "alibaba");
});

test("scheduledModelName returns human-readable model name or fallback", () => {
  assert.ok(typeof scheduledModelName("gpt-6-astra") === "string");
  assert.ok(scheduledModelName("gpt-6-astra").length > 0);
  assert.equal(scheduledModelName("unknown-model-xyz"), "unknown-model-xyz");
});

test("taskInput transforms scheduled task draft into valid API payload", () => {
  const weeklyDraft: ScheduledTask = {
    id: "draft-1",
    title: "Weekly Planning",
    prompt: "Generate my weekly summary.",
    icon: "🎉",
    frequency: "weekly",
    time: "10:15 AM",
    dayOfWeek: "Friday",
    timezone: "America/New_York",
    isActive: true,
    createdAt: 1000,
    notifications: "Important updates",
    startInNewChat: true,
    model: "claude-opus-5.5",
    effort: "High",
  };

  const payload = taskInput(weeklyDraft);
  assert.equal(payload.title, "Weekly Planning");
  assert.equal(payload.prompt, "Generate my weekly summary.");
  assert.equal(payload.icon, "🎉");
  assert.equal(payload.frequency, "weekly");
  assert.equal(payload.time, "10:15");
  assert.equal(payload.dayOfWeek, 5); // Friday = 5
  assert.equal(payload.model, "claude-opus-5.5");
  assert.equal(payload.effort, "High");
  assert.equal(payload.startInNewChat, true);
});

test("custom-model tasks keep their model id and provider through a pause/resume round trip", async () => {
  await withBrowserStorage(async () => {
    const previousFetch = globalThis.fetch;
    const customRecord: ScheduledTaskRecord = {
      ...taskRecord,
      model: "custom-model",
      customModel: "deepseek/deepseek-v4",
      customProvider: "deepseek",
    };
    const bodies: unknown[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.body) bodies.push(JSON.parse(String(init.body)));
      return (init?.method ?? "GET") === "GET"
        ? Response.json({ tasks: [customRecord] })
        : Response.json({ task: customRecord });
    }) as typeof fetch;
    try {
      const [loaded] = await listScheduledTasks("scheduled-account-a");
      assert.equal(loaded?.customModel, "deepseek/deepseek-v4");
      assert.equal(loaded?.customProvider, "deepseek");
      await updateScheduledTask("scheduled-account-a", loaded!.id, { ...loaded!, isActive: false });
      assert.deepEqual(
        bodies.map((body) => {
          const { model, customModel, customProvider, isActive } = body as Record<string, unknown>;
          return { model, customModel, customProvider, isActive };
        }),
        [
          {
            model: "custom-model",
            customModel: "deepseek/deepseek-v4",
            customProvider: "deepseek",
            isActive: false,
          },
        ]
      );
    } finally {
      globalThis.fetch = previousFetch;
    }
  });
});

test("catalog-model tasks never send stale custom model fields", () => {
  const payload = taskInput({
    ...task,
    model: "gpt-6-astra",
    customModel: "leftover/model",
    customProvider: "deepseek",
  });
  assert.equal("customModel" in payload, false);
  assert.equal("customProvider" in payload, false);
});

test("saving a task never sends the session key and reports when a saved key is required", async () => {
  await withBrowserStorage(async () => {
    const previousFetch = globalThis.fetch;
    const sent: Array<{ key: string | null; baseUrl: string | null; isActive: boolean }> = [];
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const body = JSON.parse(String(init?.body)) as { isActive: boolean };
      sent.push({
        key: headers.get("x-provider-key"),
        baseUrl: headers.get("x-provider-base-url"),
        isActive: body.isActive,
      });
      if (body.isActive) {
        return Response.json(
          { error: "MISSING_API_KEY:openai:Save your OpenAI key in Customize → Providers." },
          { status: 409 }
        );
      }
      return Response.json({ task: { ...taskRecord, isActive: false } }, { status: 201 });
    }) as typeof fetch;
    try {
      const providerHeaders = {
        "x-provider-key": "sk-session-only-key",
        "X-Provider-Key": "sk-session-only-key",
        "x-provider-base-url": "https://api.example.com/v1",
      };
      await assert.rejects(
        createScheduledTask("scheduled-account-a", taskInput(task), providerHeaders),
        (error: unknown) =>
          error instanceof ScheduledCredentialRequiredError &&
          error.message === "Save your OpenAI key in Customize → Providers."
      );
      await assert.rejects(
        updateScheduledTask("scheduled-account-a", task.id, task, providerHeaders),
        ScheduledCredentialRequiredError
      );
      const paused = await createScheduledTask(
        "scheduled-account-a",
        { ...taskInput(task), isActive: false },
        providerHeaders
      );
      assert.equal(paused.isActive, false);
      assert.deepEqual(sent, [
        { key: null, baseUrl: "https://api.example.com/v1", isActive: true },
        { key: null, baseUrl: "https://api.example.com/v1", isActive: true },
        { key: null, baseUrl: "https://api.example.com/v1", isActive: false },
      ]);
    } finally {
      globalThis.fetch = previousFetch;
    }
  });
});
