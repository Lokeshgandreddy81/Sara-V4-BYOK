import assert from "node:assert/strict";
import test from "node:test";
import { ScheduledTaskService } from "./scheduledTaskService.js";
import type { ScheduledTaskRecord } from "@charan-interiors/contracts";
import type { ChatRequest } from "@charan-interiors/contracts";
import type { ProcessChatOptions } from "../../chat/application/chat.service.js";
import type { StoredMessage } from "../../conversations/repositories/conversationRepository.js";

type TaskRepositoryDouble = ConstructorParameters<typeof ScheduledTaskService>[0];
type ConversationRepositoryDouble = ConstructorParameters<typeof ScheduledTaskService>[1];
type GeneratorDouble = ConstructorParameters<typeof ScheduledTaskService>[2];
type CredentialLoaderDouble = ConstructorParameters<typeof ScheduledTaskService>[3];
type AppendedMessage = Omit<StoredMessage, "id" | "createdAt"> & { id?: string };

interface MockTask extends ScheduledTaskRecord {
  userId: string;
  conversationId?: string | null;
}

test("ScheduledTaskService - Autonomous background execution with credential vault and notifications", async (t) => {
  await t.test("1. Successfully retrieves user credential from vault and runs task", async () => {
    let loadedUserId = "";
    let loadedProvider = "";
    let generatedWithKey = "";
    let generatedSignal: AbortSignal | undefined;
    let persistedConversation = false;

    const mockTasksRepo = {
      enqueueDueRuns: () => 1,
      claimNextRun: () => ({
        id: "run-1",
        taskId: "task-1",
        userId: "user-123",
        trigger: "scheduled" as const,
        status: "running" as const,
        scheduledFor: Date.now(),
        createdAt: Date.now(),
        startedAt: Date.now(),
        finishedAt: null,
        output: null,
        error: null,
        modelUsed: null,
        providerUsed: null,
        conversationId: null,
      }),
      getForExecution: (_id: string): MockTask => ({
        id: "task-1",
        userId: "user-123",
        title: "Daily Standup Summary",
        prompt: "Summarize today's tickets",
        icon: "⏱️",
        frequency: "daily",
        time: "09:00",
        timezone: "UTC",
        isActive: true,
        model: "claude-opus-5.5",
        effort: "Medium",
        notifications: "Important updates",
        startInNewChat: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        lastRunAt: null,
        nextRunAt: null,
        conversationId: null,
      }),
      setConversationId: () => {},
      finishRun: (params: { status: string; output?: string; conversationId?: string }) => {
        assert.equal(params.status, "succeeded");
        assert.equal(params.output, "Summary generated successfully");
        assert.equal(params.conversationId, "conv-1");
      },
    } as unknown as TaskRepositoryDouble;

    const mockConversationsRepo = {
      get: () => null,
      create: () => ({ id: "conv-1" }),
      appendMessage: (_userId: string, convId: string) => {
        persistedConversation = true;
        assert.equal(convId, "conv-1");
      },
    } as unknown as ConversationRepositoryDouble;

    const mockGenerateChat = async (_payload: ChatRequest, options?: ProcessChatOptions) => {
      generatedWithKey = options?.injectedApiKey ?? "";
      generatedSignal = options?.signal;
      return {
        content: "Summary generated successfully",
        modelUsed: "claude-sonnet-4.6",
        providerUsed: "anthropic" as const,
      };
    };

    const mockLoadCredential = (userId: string, provider: string) => {
      loadedUserId = userId;
      loadedProvider = provider;
      return { apiKey: "sk-ant-test-key-12345", baseUrl: "https://api.anthropic.com" };
    };

    const service = new ScheduledTaskService(
      mockTasksRepo,
      mockConversationsRepo,
      mockGenerateChat as unknown as GeneratorDouble,
      mockLoadCredential as unknown as CredentialLoaderDouble
    );

    const executed = await service.executeNext();
    assert.equal(executed, true);
    assert.equal(loadedUserId, "user-123");
    assert.equal(loadedProvider, "anthropic");
    assert.equal(generatedWithKey, "sk-ant-test-key-12345");
    assert.ok(generatedSignal instanceof AbortSignal);
    assert.equal(generatedSignal.aborted, false);
    assert.equal(persistedConversation, true);
  });

  await t.test(
    "2. Missing API key triggers actionable error and persists failure notification to conversation",
    async () => {
      let finishedStatus = "";
      let finishedError = "";
      let finishedConversationId: string | undefined;
      const appendedMessages: AppendedMessage[] = [];

      const mockTasksRepo = {
        enqueueDueRuns: () => 1,
        claimNextRun: () => ({
          id: "run-2",
          taskId: "task-2",
          userId: "user-456",
          trigger: "scheduled" as const,
          status: "running" as const,
          scheduledFor: Date.now(),
          createdAt: Date.now(),
          startedAt: Date.now(),
          finishedAt: null,
          output: null,
          error: null,
          modelUsed: null,
          providerUsed: null,
          conversationId: null,
        }),
        getForExecution: (_id: string): MockTask => ({
          id: "task-2",
          userId: "user-456",
          title: "Market Report",
          prompt: "Analyze latest market stats",
          icon: "📊",
          frequency: "daily",
          time: "08:00",
          timezone: "UTC",
          isActive: true,
          model: "gpt-6-astra",
          effort: "High",
          notifications: "Important updates",
          startInNewChat: false,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          lastRunAt: null,
          nextRunAt: null,
          conversationId: null,
        }),
        setConversationId: () => {},
        finishRun: (params: { status: string; error?: string; conversationId?: string }) => {
          finishedStatus = params.status;
          finishedError = params.error || "";
          finishedConversationId = params.conversationId;
        },
      } as unknown as TaskRepositoryDouble;

      const mockConversationsRepo = {
        get: () => null,
        create: () => ({ id: "conv-missing-key" }),
        appendMessage: (_userId: string, _convId: string, msg: AppendedMessage) => {
          appendedMessages.push(msg);
        },
      } as unknown as ConversationRepositoryDouble;

      const mockLoadCredential = () => null; // Missing key

      const service = new ScheduledTaskService(
        mockTasksRepo,
        mockConversationsRepo,
        (async (_payload: ChatRequest, _options?: ProcessChatOptions) => {
          throw new Error("not expected");
        }) as unknown as GeneratorDouble,
        mockLoadCredential as unknown as CredentialLoaderDouble
      );

      const executed = await service.executeNext();
      assert.equal(executed, true);
      assert.equal(finishedStatus, "failed");
      assert.match(
        finishedError,
        /Connect your OpenAI key in Customize → Providers to run this task/
      );
      assert.equal(finishedConversationId, "conv-missing-key");
      assert.equal(appendedMessages.length, 2);
      // User message
      assert.equal(appendedMessages[0]!.role, "user");
      assert.equal(appendedMessages[0]!.content, "Analyze latest market stats");
      // Assistant actionable notification message
      assert.equal(appendedMessages[1]!.role, "assistant");
      assert.equal(appendedMessages[1]!.status, "interrupted");
      assert.match(appendedMessages[1]!.content, /⚠️ Scheduled task "Market Report" could not run/);
      assert.match(appendedMessages[1]!.content, /Customize → Providers/);
    }
  );

  await t.test(
    "3. Revoked / rejected API key triggers actionable error and persists failure notification",
    async () => {
      let finishedStatus = "";
      let finishedError = "";
      const appendedMessages: AppendedMessage[] = [];

      const mockTasksRepo = {
        enqueueDueRuns: () => 1,
        claimNextRun: () => ({
          id: "run-3",
          taskId: "task-3",
          userId: "user-789",
          trigger: "scheduled" as const,
          status: "running" as const,
          scheduledFor: Date.now(),
          createdAt: Date.now(),
          startedAt: Date.now(),
          finishedAt: null,
          output: null,
          error: null,
          modelUsed: null,
          providerUsed: null,
          conversationId: null,
        }),
        getForExecution: (_id: string): MockTask => ({
          id: "task-3",
          userId: "user-789",
          title: "Daily Briefing",
          prompt: "Give me the morning briefing",
          icon: "⏱️",
          frequency: "weekdays",
          time: "07:30",
          timezone: "UTC",
          isActive: true,
          model: "claude-opus-5.5",
          effort: "Medium",
          notifications: "Failed runs only", // specifically wants failure alerts
          startInNewChat: false,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          lastRunAt: null,
          nextRunAt: null,
          conversationId: null,
        }),
        setConversationId: () => {},
        finishRun: (params: { status: string; error?: string; conversationId?: string }) => {
          finishedStatus = params.status;
          finishedError = params.error || "";
        },
      } as unknown as TaskRepositoryDouble;

      const mockConversationsRepo = {
        get: () => null,
        create: () => ({ id: "conv-revoked-key" }),
        appendMessage: (_userId: string, _convId: string, msg: AppendedMessage) => {
          appendedMessages.push(msg);
        },
      } as unknown as ConversationRepositoryDouble;

      // Upstream 401 Unauthorized / revoked key error
      const mockGenerateChat = async () => {
        throw new Error("HTTP 401 Unauthorized: invalid x-api-key");
      };

      const mockLoadCredential = () => ({ apiKey: "sk-ant-revoked-key" });

      const service = new ScheduledTaskService(
        mockTasksRepo,
        mockConversationsRepo,
        mockGenerateChat as unknown as GeneratorDouble,
        mockLoadCredential as unknown as CredentialLoaderDouble
      );

      const executed = await service.executeNext();
      assert.equal(executed, true);
      assert.equal(finishedStatus, "failed");
      assert.match(
        finishedError,
        /The provider rejected this API key\. Check the key and selected provider in Customize → Providers/
      );
      assert.equal(appendedMessages.length, 2);
      assert.match(appendedMessages[1]!.content, /The provider rejected this API key/);
    }
  );

  await t.test("4. 'Failed runs only' does not spam conversation on success", async () => {
    let conversationCreated = false;

    const mockTasksRepo = {
      enqueueDueRuns: () => 1,
      claimNextRun: () => ({
        id: "run-4",
        taskId: "task-4",
        userId: "user-silent",
        trigger: "scheduled" as const,
        status: "running" as const,
        scheduledFor: Date.now(),
        createdAt: Date.now(),
        startedAt: Date.now(),
        finishedAt: null,
        output: null,
        error: null,
        modelUsed: null,
        providerUsed: null,
        conversationId: null,
      }),
      getForExecution: (_id: string): MockTask => ({
        id: "task-4",
        userId: "user-silent",
        title: "Silent Standup",
        prompt: "Run silent check",
        icon: "⏱️",
        frequency: "daily",
        time: "09:00",
        timezone: "UTC",
        isActive: true,
        model: "claude-opus-5.5",
        effort: "Medium",
        notifications: "Failed runs only",
        startInNewChat: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        lastRunAt: null,
        nextRunAt: null,
        conversationId: null,
      }),
      finishRun: (params: { status: string; conversationId?: string }) => {
        assert.equal(params.status, "succeeded");
        assert.equal(params.conversationId, undefined);
      },
    } as unknown as TaskRepositoryDouble;

    const mockConversationsRepo = {
      create: () => {
        conversationCreated = true;
        return { id: "conv-should-not-exist" };
      },
    } as unknown as ConversationRepositoryDouble;

    const service = new ScheduledTaskService(
      mockTasksRepo,
      mockConversationsRepo,
      (async (_payload: ChatRequest, _options?: ProcessChatOptions) => ({
        content: "Success",
        thinkingTime: "1s",
        stepTitle: "",
        stepDescription: "",
        thoughtDetails: [],
        modelUsed: "claude-sonnet-4.6",
        providerUsed: "anthropic",
      })) as unknown as GeneratorDouble,
      (() => ({ apiKey: "sk-ant-valid" })) as unknown as CredentialLoaderDouble
    );

    const executed = await service.executeNext();
    assert.equal(executed, true);
    assert.equal(conversationCreated, false);
  });

  await t.test(
    "5. Timed-out provider generation persists timeout message instead of generic error",
    async () => {
      let finishedStatus = "";
      let finishedError = "";
      const appendedMessages: AppendedMessage[] = [];

      const mockTasksRepo = {
        enqueueDueRuns: () => 1,
        claimNextRun: () => ({
          id: "run-5",
          taskId: "task-5",
          userId: "user-timeout",
          trigger: "scheduled" as const,
          status: "running" as const,
          scheduledFor: Date.now(),
          createdAt: Date.now(),
          startedAt: Date.now(),
          finishedAt: null,
          output: null,
          error: null,
          modelUsed: null,
          providerUsed: null,
          conversationId: null,
        }),
        getForExecution: (_id: string): MockTask => ({
          id: "task-5",
          userId: "user-timeout",
          title: "Slow Task",
          prompt: "Run slow check",
          icon: "⏱️",
          frequency: "daily",
          time: "09:00",
          timezone: "UTC",
          isActive: true,
          model: "claude-opus-5.5",
          effort: "Medium",
          notifications: "Failed runs only",
          startInNewChat: false,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          lastRunAt: null,
          nextRunAt: null,
          conversationId: null,
        }),
        setConversationId: () => {},
        finishRun: (params: { status: string; error?: string }) => {
          finishedStatus = params.status;
          finishedError = params.error || "";
        },
      } as unknown as TaskRepositoryDouble;

      const mockConversationsRepo = {
        get: () => null,
        create: () => ({ id: "conv-timeout" }),
        appendMessage: (_userId: string, _convId: string, msg: AppendedMessage) => {
          appendedMessages.push(msg);
        },
      } as unknown as ConversationRepositoryDouble;

      const mockGenerateChat = async () => {
        const timeoutErr = new Error("The operation was aborted due to timeout");
        timeoutErr.name = "TimeoutError";
        throw timeoutErr;
      };

      const service = new ScheduledTaskService(
        mockTasksRepo,
        mockConversationsRepo,
        mockGenerateChat as unknown as GeneratorDouble,
        (() => ({ apiKey: "sk-ant-valid" })) as unknown as CredentialLoaderDouble
      );

      const executed = await service.executeNext();
      assert.equal(executed, true);
      assert.equal(finishedStatus, "failed");
      assert.equal(
        finishedError,
        "This model took too long to respond. Try again or choose another model."
      );
      assert.equal(appendedMessages.length, 2);
      assert.match(appendedMessages[1]!.content, /This model took too long to respond/);
    }
  );

  await t.test(
    "6. Rejects insecure headerBaseUrl and settles runs when task is missing or setConversationId fails",
    async () => {
      let createCalled = false;
      const settledMissing: Array<{ status: string; error?: string }> = [];
      const settledThrow: Array<{ status: string; error?: string }> = [];

      const baseInput = {
        title: "Security Check",
        prompt: "Check status",
        icon: "⏱️",
        frequency: "daily" as const,
        time: "09:00",
        timezone: "UTC",
        isActive: true,
        model: "gpt-6-astra",
        effort: "Medium" as const,
        notifications: "Failed runs only" as const,
        startInNewChat: false,
      };

      const service = new ScheduledTaskService(
        {
          create: () => {
            createCalled = true;
            return {};
          },
          get: () => baseInput,
          update: () => null,
        } as unknown as TaskRepositoryDouble,
        {} as unknown as ConversationRepositoryDouble,
        (() => {
          throw new Error("not expected");
        }) as unknown as GeneratorDouble,
        (() => null) as unknown as CredentialLoaderDouble
      );

      await assert.rejects(
        () => service.create("user-url", baseInput, "http://insecure.example.com/v1"),
        /Provider URL must use HTTPS/
      );
      await assert.rejects(
        () => service.update("user-url", "task-1", baseInput, "https://user:pass@proxy.test/v1"),
        /Provider URL must not contain credentials/
      );
      assert.equal(createCalled, false);

      // Deleted task after claim still settles the run as failed instead of leaving it running
      const missingTaskService = new ScheduledTaskService(
        {
          enqueueDueRuns: () => 0,
          claimNextRun: () => ({
            id: "run-missing-task",
            taskId: "task-gone",
            userId: "user-1",
            trigger: "scheduled" as const,
            status: "running" as const,
            scheduledFor: Date.now(),
            createdAt: Date.now(),
            startedAt: Date.now(),
            finishedAt: null,
            output: null,
            error: null,
            modelUsed: null,
            providerUsed: null,
            conversationId: null,
          }),
          getForExecution: () => null,
          finishRun: (params: { status: string; error?: string }) => {
            settledMissing.push(params);
          },
        } as unknown as TaskRepositoryDouble,
        {} as unknown as ConversationRepositoryDouble,
        (() => {
          throw new Error("not expected");
        }) as unknown as GeneratorDouble,
        (() => null) as unknown as CredentialLoaderDouble
      );

      assert.equal(await missingTaskService.executeNext(), true);
      assert.equal(settledMissing.length, 1);
      assert.equal(settledMissing[0]?.status, "failed");
      assert.match(settledMissing[0]?.error || "", /no longer exists/i);

      // Throwing setConversationId in failure path must not skip finishRun
      const throwLinkService = new ScheduledTaskService(
        {
          enqueueDueRuns: () => 0,
          claimNextRun: () => ({
            id: "run-link-throw",
            taskId: "task-link-throw",
            userId: "user-1",
            trigger: "scheduled" as const,
            status: "running" as const,
            scheduledFor: Date.now(),
            createdAt: Date.now(),
            startedAt: Date.now(),
            finishedAt: null,
            output: null,
            error: null,
            modelUsed: null,
            providerUsed: null,
            conversationId: null,
          }),
          getForExecution: () => ({
            id: "task-link-throw",
            userId: "user-1",
            title: "Link Failure",
            prompt: "Run check",
            icon: "⏱️",
            frequency: "daily",
            time: "09:00",
            timezone: "UTC",
            isActive: true,
            model: "gpt-6-astra",
            effort: "Medium",
            notifications: "Failed runs only",
            startInNewChat: false,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            lastRunAt: null,
            nextRunAt: null,
            conversationId: null,
          }),
          setConversationId: () => {
            throw new Error("SQLite write error");
          },
          finishRun: (params: { status: string; error?: string }) => {
            settledThrow.push(params);
          },
        } as unknown as TaskRepositoryDouble,
        {
          get: () => null,
          create: () => ({ id: "conv-link-throw" }),
          appendMessage: () => {},
        } as unknown as ConversationRepositoryDouble,
        (() => {
          throw new Error("upstream failed");
        }) as unknown as GeneratorDouble,
        (() => ({ apiKey: "test-provider-key" })) as unknown as CredentialLoaderDouble
      );

      assert.equal(await throwLinkService.executeNext(), true);
      assert.equal(settledThrow.length, 1);
      assert.equal(settledThrow[0]?.status, "failed");
    }
  );
});

test("ScheduledTaskService rejects placeholder API keys before touching the vault", async () => {
  let credentialLoads = 0;
  let creates = 0;
  const service = new ScheduledTaskService(
    { create: async () => (creates += 1) } as unknown as TaskRepositoryDouble,
    {} as unknown as ConversationRepositoryDouble,
    (async () => {
      throw new Error("generator must not run");
    }) as unknown as GeneratorDouble,
    (async () => {
      credentialLoads += 1;
      return null;
    }) as unknown as CredentialLoaderDouble
  );

  await assert.rejects(
    service.create("user-1", {
      title: "Digest",
      prompt: "Summarize",
      icon: "⏱️",
      frequency: "daily",
      time: "09:00",
      timezone: "UTC",
      isActive: true,
      model: "claude-sonnet-5.5",
      effort: "Medium",
      notifications: "Important updates",
      startInNewChat: false,
      apiKey: "YOUR_API_KEY",
    } as never),
    (error: unknown) => (error as { statusCode?: number }).statusCode === 400
  );
  assert.equal(credentialLoads, 0);
  assert.equal(creates, 0);
});

test("custom-model tasks persist customModel/customProvider and run on that provider's key", async () => {
  const { openChatDatabase } = await import("../../../platform/database/chatDatabase.js");
  const { ScheduledTaskRepository } = await import("../repositories/scheduledTaskRepository.js");
  const db = openChatDatabase(":memory:");
  try {
    const tasks = new ScheduledTaskRepository(db);
    const loadedProviders: string[] = [];
    let generatedPayload: ChatRequest | undefined;
    let generatedKey: string | undefined;
    const service = new ScheduledTaskService(
      tasks,
      {} as unknown as ConversationRepositoryDouble,
      (async (payload: ChatRequest, options?: ProcessChatOptions) => {
        generatedPayload = payload;
        generatedKey = options?.injectedApiKey;
        return { content: "ok", modelUsed: "deepseek-chat", providerUsed: "deepseek" };
      }) as unknown as GeneratorDouble,
      (async (_userId: string, provider: string) => {
        loadedProviders.push(provider);
        return provider === "deepseek" ? { apiKey: "sk-deepseek-user-key" } : null;
      }) as unknown as CredentialLoaderDouble
    );

    const created = await service.create("user-custom", {
      title: "Custom digest",
      prompt: "Summarize",
      icon: "⏱️",
      frequency: "daily",
      time: "09:00",
      timezone: "UTC",
      isActive: true,
      model: "custom-model",
      customModel: "deepseek-chat",
      customProvider: "deepseek",
      effort: "Medium",
      notifications: "Failed runs only",
      startInNewChat: false,
    });
    assert.equal(created.customModel, "deepseek-chat");
    assert.equal(created.customProvider, "deepseek");

    const listed = await service.list("user-custom");
    assert.equal(listed[0]?.customProvider, "deepseek");

    await service.runNow("user-custom", created.id);
    assert.equal(await service.executeNext(), true);
    assert.ok(loadedProviders.length > 0);
    assert.ok(loadedProviders.every((provider) => provider === "deepseek"));
    assert.equal(generatedKey, "sk-deepseek-user-key");
    assert.equal(generatedPayload?.model, "custom-model");
    assert.equal(generatedPayload?.customModel, "deepseek-chat");
    assert.equal(generatedPayload?.customProvider, "deepseek");
  } finally {
    db.close();
  }
});

test("ScheduledTaskInputSchema requires customModel and customProvider for custom-model", async () => {
  const { ScheduledTaskInputSchema } = await import("@charan-interiors/contracts");
  const base = {
    title: "t",
    prompt: "p",
    frequency: "daily",
    time: "09:00",
    timezone: "UTC",
    model: "custom-model",
  };
  assert.equal(ScheduledTaskInputSchema.safeParse(base).success, false);
  assert.equal(
    ScheduledTaskInputSchema.safeParse({ ...base, customModel: "x", customProvider: "openai" })
      .success,
    true
  );
});

test("ScheduledTaskService runs as autonomous unattended agent with run-to-run history, web search, MCP connectors, and plugins", async () => {
  let capturedPayload: ChatRequest | undefined;
  let capturedOptions: ProcessChatOptions | undefined;

  const mockTasksRepo = {
    enqueueDueRuns: () => 1,
    claimNextRun: () => ({
      id: "run-auto-1",
      taskId: "task-auto-1",
      userId: "user-auto",
      trigger: "scheduled" as const,
      status: "running" as const,
      scheduledFor: Date.now(),
      createdAt: Date.now(),
      startedAt: Date.now(),
      finishedAt: null,
      output: null,
      error: null,
      modelUsed: null,
      providerUsed: null,
      conversationId: "conv-existing",
    }),
    getForExecution: (): MockTask => ({
      id: "task-auto-1",
      userId: "user-auto",
      title: "Morning AI Briefing",
      prompt: "Check overnight updates since yesterday's briefing",
      icon: "🛰️",
      frequency: "daily",
      time: "08:00",
      timezone: "UTC",
      isActive: true,
      model: "claude-opus-5.5",
      effort: "Medium",
      notifications: "Important updates",
      startInNewChat: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      lastRunAt: null,
      nextRunAt: null,
      conversationId: "conv-existing",
    }),
    setConversationId: () => {},
    finishRun: () => {},
  } as unknown as TaskRepositoryDouble;

  const mockConversationsRepo = {
    get: async (_userId: string, convId: string) => ({
      id: convId,
      messages: [
        { role: "user", content: "Yesterday's prompt" },
        { role: "assistant", content: "Yesterday's briefing highlighted Release 2.1." },
      ],
    }),
    create: () => ({ id: "conv-should-not-create" }),
    appendMessage: () => {},
  } as unknown as ConversationRepositoryDouble;

  const mockWebSearchFn = async () => [];
  const mockLoadConnectors = async () => ({
    webSearchFn: mockWebSearchFn,
    mcpServers: [{ name: "github", url: "https://mcp.example.com/github" }],
    installedPluginIds: ["deep-research"],
    pluginInstructions: "Follow deep-research protocol.",
  });

  const service = new ScheduledTaskService(
    mockTasksRepo,
    mockConversationsRepo,
    (async (payload: ChatRequest, options?: ProcessChatOptions) => {
      capturedPayload = payload;
      capturedOptions = options;
      return {
        content: "Today's delta briefing",
        modelUsed: "claude-opus-5.5",
        providerUsed: "anthropic" as const,
      };
    }) as unknown as GeneratorDouble,
    (() => ({ apiKey: "sk-ant-valid-key" })) as unknown as CredentialLoaderDouble,
    (async () => undefined) as ConstructorParameters<typeof ScheduledTaskService>[4],
    mockLoadConnectors as unknown as ConstructorParameters<typeof ScheduledTaskService>[5]
  );

  assert.equal(await service.executeNext(), true);
  assert.equal(capturedPayload?.conversationId, "conv-existing");
  assert.equal(capturedPayload?.messages.length, 3);
  assert.equal(capturedPayload?.messages[0]?.content, "Yesterday's prompt");
  assert.equal(
    capturedPayload?.messages[1]?.content,
    "Yesterday's briefing highlighted Release 2.1."
  );
  assert.equal(
    capturedPayload?.messages[2]?.content,
    "Check overnight updates since yesterday's briefing"
  );
  assert.equal(capturedOptions?.userId, "user-auto");
  assert.equal(capturedOptions?.unattendedReadOnly, true);
  assert.equal(capturedOptions?.webSearchFn, mockWebSearchFn);
  assert.equal(capturedOptions?.mcpServers?.length, 1);
  assert.deepEqual(capturedOptions?.installedPluginIds, ["deep-research"]);
  assert.equal(capturedOptions?.pluginInstructions, "Follow deep-research protocol.");
});

test("isReadOnlyMcpToolName permits read tools and blocks mutating tools for unattended runs", async () => {
  const { isReadOnlyMcpToolName } = await import("../../chat/application/chat.service.js");
  assert.equal(isReadOnlyMcpToolName("github_list_issues"), true);
  assert.equal(isReadOnlyMcpToolName("slack_search_messages"), true);
  assert.equal(isReadOnlyMcpToolName("gmail_get_thread"), true);
  assert.equal(isReadOnlyMcpToolName("gmail_send_message"), false);
  assert.equal(isReadOnlyMcpToolName("github_create_issue"), false);
  assert.equal(isReadOnlyMcpToolName("linear_delete_issue"), false);
  assert.equal(isReadOnlyMcpToolName("slack_post_message"), false);
});

test("ScheduledTaskService executes bound custom workflow without requiring a provider API key", async () => {
  const { CustomWorkflowRepository } =
    await import("../../chat/repositories/customWorkflowRepository.js");
  const { WorkflowRunRepository } =
    await import("../../chat/repositories/workflowRunRepository.js");
  const wfRepo = new CustomWorkflowRepository();
  const wf = await wfRepo.create("user-w9-sched", {
    name: "Daily Status Digest",
    description: "Synthesizes a recurring status brief.",
    steps: [
      {
        id: "step-1",
        kind: "synthesize",
        title: "Compile digest",
        queryTemplate: "Daily brief for {{target}}",
      },
    ],
  });

  const task: MockTask & { customWorkflowId: string; customWorkflowTarget: string } = {
    id: "task-wf-1",
    userId: "user-w9-sched",
    title: "Daily Status Digest",
    prompt: "Run daily digest",
    icon: "⚡",
    frequency: "daily",
    time: "09:00",
    timezone: "UTC",
    isActive: true,
    model: "claude-opus-5.5",
    effort: "Medium",
    notifications: "Failed runs only",
    startInNewChat: false,
    customWorkflowId: wf.id,
    customWorkflowTarget: "Sara V4 Release",
    createdAt: Date.now() - 10_000,
    updatedAt: Date.now() - 10_000,
    lastRunAt: null,
    nextRunAt: Date.now() - 1_000,
  };
  const run = {
    id: "run-wf-1",
    taskId: task.id,
    userId: task.userId,
    trigger: "scheduled" as const,
    status: "running" as const,
    scheduledFor: Date.now() - 1_000,
    startedAt: Date.now(),
    finishedAt: null,
    conversationId: null,
    output: null,
    error: null,
    modelUsed: null,
    providerUsed: null,
    createdAt: Date.now(),
  };

  let finishedInput: Record<string, unknown> | null = null;
  let claimed = false;
  const mockTasksRepo = {
    enqueueDueRuns: () => 1,
    claimNextRun: () => {
      if (claimed) return null;
      claimed = true;
      return run;
    },
    getForExecution: () => task,
    setConversationId: () => {},
    finishRun: (input: Record<string, unknown>) => {
      finishedInput = input;
    },
  } as unknown as TaskRepositoryDouble;

  const mockConversationsRepo = {
    get: async () => null,
    save: async () => undefined,
  } as unknown as ConversationRepositoryDouble;

  const service = new ScheduledTaskService(
    mockTasksRepo,
    mockConversationsRepo,
    (async () => {
      throw new Error("Should not call chat generator when customWorkflowId is bound");
    }) as unknown as GeneratorDouble,
    (() => null) as unknown as CredentialLoaderDouble,
    (async () => undefined) as ConstructorParameters<typeof ScheduledTaskService>[4],
    (async () => ({})) as unknown as ConstructorParameters<typeof ScheduledTaskService>[5]
  );

  try {
    assert.equal(await service.executeNext(), true);
    assert.equal(finishedInput?.["status"], "succeeded");
    assert.equal(finishedInput?.["modelUsed"], "custom-workflow");
    assert.equal(finishedInput?.["providerUsed"], "workflow");
    const renderedOutput = String(finishedInput?.["output"] ?? "");
    assert.match(renderedOutput, /Daily Status Digest/);
    assert.match(renderedOutput, /Compile digest/);
    assert.match(renderedOutput, /Ready to synthesize response following Daily Status Digest/);
    assert.doesNotMatch(renderedOutput, /_No output_/);

    const runRepo = new WorkflowRunRepository();
    const loggedRuns = await runRepo.listRuns("user-w9-sched", { limit: 5 });
    assert.ok(
      loggedRuns.some((r) => r.workflowId === wf.id && r.trigger === "scheduled"),
      "Expected scheduled workflow run to be logged in WorkflowRunRepository"
    );
  } finally {
    await wfRepo.delete("user-w9-sched", wf.id);
  }
});

test("scheduled runs follow the account's PII redaction setting, since no browser request is in flight", async () => {
  process.env["BYOK_ENCRYPTION_KEY"] ??= Buffer.alloc(32, 3).toString("base64");
  const { openChatDatabase } = await import("../../../platform/database/chatDatabase.js");
  const { ScheduledTaskRepository } = await import("../repositories/scheduledTaskRepository.js");
  const { getPrivacyLedger } = await import("../../../platform/privacy/privacyLedgerRepository.js");
  const { PII_REDACTION_PURPOSE } =
    await import("../../../platform/privacy/accountPiiRedaction.js");
  const { activeProviderPiiVault } =
    await import("../../../platform/privacy/providerPiiBoundary.js");
  const userId = "user-scheduled-redaction";
  const db = openChatDatabase(":memory:");
  try {
    const seen: Array<string | null> = [];
    const service = new ScheduledTaskService(
      new ScheduledTaskRepository(db),
      {} as unknown as ConversationRepositoryDouble,
      (async () => {
        seen.push(activeProviderPiiVault()?.tokenize("priya@example.in") ?? null);
        return { content: "ok", modelUsed: "deepseek-chat", providerUsed: "deepseek" };
      }) as unknown as GeneratorDouble,
      (async () => ({ apiKey: "sk-deepseek-user-key" })) as unknown as CredentialLoaderDouble
    );
    const created = await service.create(userId, {
      title: "Digest",
      prompt: "Summarize",
      icon: "⏱️",
      frequency: "daily",
      time: "09:00",
      timezone: "UTC",
      isActive: true,
      model: "custom-model",
      customModel: "deepseek-chat",
      customProvider: "deepseek",
      effort: "Medium",
      notifications: "Failed runs only",
      startInNewChat: false,
    });

    await service.runNow(userId, created.id);
    assert.equal(await service.executeNext(), true);
    await getPrivacyLedger().recordConsent({
      userId,
      purpose: PII_REDACTION_PURPOSE,
      policyVersion: "test",
      status: "granted",
    });
    await service.runNow(userId, created.id);
    assert.equal(await service.executeNext(), true);

    assert.equal(seen[0], null, "setting off: the run is not redacted");
    assert.match(String(seen[1]), /^⟦SARA_PII:EMAIL_[a-p]+⟧$/, "setting on: the run is redacted");
  } finally {
    db.close();
  }
});
