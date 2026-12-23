import {
  MODEL_REGISTRY,
  PROVIDER_CATALOG,
  getModelMeta,
  type ProviderId,
  type ScheduledTaskInput,
  type ScheduledTaskRecord,
  type ScheduledTaskRunRecord,
  type UpdateScheduledTaskRequest,
  type ImportScheduledTasksRequest,
} from "@charan-interiors/contracts";
import {
  CHAT_GENERATION_TIMEOUT_MS,
  processChat,
  runScheduledCustomWorkflow,
} from "../../chat/application/chat.service.js";
import {
  actionableProviderError,
  classifyProviderFailure,
} from "../../chat/providers/providerErrors.js";
import { ConversationRepository } from "../../conversations/repositories/conversationRepository.js";
import {
  CredentialDecryptionError,
  getProviderCredential,
  getSiblingOpenRouterKey,
  type ProviderCredential,
} from "../../credentials/application/credentialVault.js";
import {
  getInstalledPluginInstructions,
  resolveScheduledUserConnectors,
} from "../../credentials/application/connectorVault.js";
import { isValidApiKey, normalizeBaseUrl } from "../../../platform/config/index.js";
import { logEvent, redactSecretsString } from "../../../platform/observability/logger.js";
import { AppError } from "../../../platform/errors/errors.js";
import { runInAccountPiiScope } from "../../../platform/privacy/accountPiiRedaction.js";
import {
  ScheduledTaskRepository,
  type ClaimedScheduledRun,
  type ScheduledTaskForExecution,
} from "../repositories/scheduledTaskRepository.js";

type ChatGenerator = typeof processChat;

type TaskModel = Pick<ScheduledTaskInput, "model" | "customModel" | "customProvider">;

/** Custom-model tasks run on their `customProvider`; catalog tasks on the model's provider. */
function taskProvider(task: TaskModel): ProviderId {
  return task.model === "custom-model"
    ? task.customProvider || "custom"
    : getModelMeta(task.model).provider;
}

/** Reject placeholder or malformed keys before comparing a request with the saved credential. */
function assertValidSuppliedApiKey(apiKey: string): void {
  if (!isValidApiKey(apiKey)) {
    throw new AppError("Enter a valid provider API key, not a placeholder value.", 400);
  }
}
type CredentialLoader = typeof getProviderCredential;
type PluginInstructionsLoader = typeof getInstalledPluginInstructions;
type ScheduledConnectorsLoader = typeof resolveScheduledUserConnectors;

export class ScheduledTaskService {
  constructor(
    private readonly tasks = new ScheduledTaskRepository(),
    private readonly conversations = new ConversationRepository(),
    private readonly generateChat: ChatGenerator = processChat,
    private readonly loadCredential: CredentialLoader = getProviderCredential,
    private readonly loadPluginInstructions: PluginInstructionsLoader = getInstalledPluginInstructions,
    private readonly loadScheduledConnectors: ScheduledConnectorsLoader = resolveScheduledUserConnectors
  ) {}

  async list(userId: string): Promise<ScheduledTaskRecord[]> {
    return await this.tasks.list(userId);
  }

  private async resolveScheduledCredential(
    userId: string,
    task: TaskModel,
    rawApiKey?: string,
    rawBaseUrl?: string
  ): Promise<ProviderCredential | null> {
    const provider = taskProvider(task);
    const validatedBaseUrl =
      rawBaseUrl && rawBaseUrl.trim().length > 0 ? normalizeBaseUrl(rawBaseUrl) : undefined;
    const suppliedKey = rawApiKey?.trim();
    if (suppliedKey) assertValidSuppliedApiKey(suppliedKey);
    const existing = await this.loadCredential(userId, provider);
    // A queued job can only use the saved credential. Legacy clients may echo
    // it, but scheduling never grants permission to change account settings.
    const effectiveBaseUrl = existing?.baseUrl || PROVIDER_CATALOG[provider].defaultBaseUrl;
    const mismatch =
      "Save your provider key and endpoint in Customize → Providers before scheduling a task.";
    if (validatedBaseUrl && validatedBaseUrl !== effectiveBaseUrl.replace(/\/+$/, "")) {
      throw new AppError(mismatch, 400);
    }
    const siblingKey = existing?.apiKey
      ? undefined
      : await getSiblingOpenRouterKey(userId, provider, effectiveBaseUrl, this.loadCredential);
    const credential = siblingKey
      ? { apiKey: siblingKey, baseUrl: PROVIDER_CATALOG.openrouter.defaultBaseUrl }
      : existing;
    if (suppliedKey && suppliedKey !== credential?.apiKey) {
      throw new AppError(mismatch, 400);
    }
    return credential;
  }

  /**
   * An active task runs unattended, so it needs a key saved in the vault. A key
   * sent only for this session is never stored, so it cannot activate a task.
   */
  private async checkCredentialForTask(
    userId: string,
    task: TaskModel & { isActive: boolean; customWorkflowId?: string | null | undefined },
    apiKey?: string,
    headerBaseUrl?: string
  ): Promise<void> {
    if (task.customWorkflowId?.trim()) {
      return;
    }
    if (!task.isActive) {
      if (apiKey || headerBaseUrl) {
        await this.resolveScheduledCredential(userId, task, apiKey, headerBaseUrl);
      }
      return;
    }
    const saved = await this.resolveScheduledCredential(userId, task, apiKey, headerBaseUrl);
    if (!saved || !isValidApiKey(saved.apiKey)) {
      const provider = taskProvider(task);
      throw new AppError(
        `MISSING_API_KEY:${provider}:Save your ${PROVIDER_CATALOG[provider].name} key in ` +
          "Customize → Providers before turning on a scheduled task. Scheduled runs only use " +
          "saved keys, and a key used just for this session is never saved for them.",
        409
      );
    }
  }

  async create(
    userId: string,
    input: ScheduledTaskInput,
    headerBaseUrl?: string
  ): Promise<ScheduledTaskRecord> {
    this.assertModel(input.model);
    const { apiKey, ...task } = input;
    await this.checkCredentialForTask(userId, task, apiKey, headerBaseUrl);
    return await this.tasks.create(userId, task);
  }

  async update(
    userId: string,
    id: string,
    input: UpdateScheduledTaskRequest,
    headerBaseUrl?: string
  ): Promise<ScheduledTaskRecord | null> {
    this.assertModel(input.model);
    if (!(await this.tasks.get(userId, id))) return null;
    const { apiKey, ...task } = input;
    await this.checkCredentialForTask(userId, task, apiKey, headerBaseUrl);
    return await this.tasks.update(userId, id, task);
  }

  async get(userId: string, id: string): Promise<ScheduledTaskRecord | null> {
    return await this.tasks.get(userId, id);
  }

  /** Stops future runs while keeping the task, so the user can resume it later. */
  async pause(userId: string, id: string): Promise<ScheduledTaskRecord | null> {
    const current = await this.tasks.get(userId, id);
    if (!current) return null;
    if (!current.isActive) return current;
    const {
      id: _id,
      createdAt: _c,
      updatedAt: _u,
      lastRunAt: _l,
      nextRunAt: _n,
      ...input
    } = current;
    return await this.tasks.update(userId, id, { ...input, isActive: false });
  }

  async delete(userId: string, id: string): Promise<boolean> {
    return await this.tasks.delete(userId, id);
  }

  async import(userId: string, input: ImportScheduledTasksRequest) {
    const tasks: ImportScheduledTasksRequest["tasks"] = [];
    for (const { apiKey, ...task } of input.tasks) {
      this.assertModel(task.model);
      if (apiKey) await this.resolveScheduledCredential(userId, task, apiKey);
      tasks.push(task);
    }
    return await this.tasks.import(userId, { tasks });
  }

  async runNow(
    userId: string,
    taskId: string,
    credential?: { apiKey?: string; baseUrl?: string }
  ): Promise<ScheduledTaskRunRecord | null> {
    const task = await this.tasks.get(userId, taskId);
    if (!task) return null;
    if (task.customWorkflowId?.trim()) {
      return await this.tasks.createManualRun(userId, taskId);
    }
    const provider = taskProvider(task);
    const saved = await this.resolveScheduledCredential(
      userId,
      task,
      credential?.apiKey,
      credential?.baseUrl
    );
    if (!saved || !isValidApiKey(saved.apiKey)) {
      throw new Error(
        `MISSING_API_KEY:${provider}:Connect your ${PROVIDER_CATALOG[provider].name} key in Customize → Providers to run this task.`
      );
    }
    return await this.tasks.createManualRun(userId, taskId);
  }

  async getRun(userId: string, runId: string): Promise<ScheduledTaskRunRecord | null> {
    return await this.tasks.getRun(userId, runId);
  }

  async listRuns(userId: string, taskId: string): Promise<ScheduledTaskRunRecord[] | null> {
    if (!(await this.tasks.get(userId, taskId))) return null;
    return await this.tasks.listRuns(userId, taskId);
  }

  async recoverAfterRestart(): Promise<void> {
    await this.tasks.recoverLeases();
  }

  async executeNext(
    now = Date.now(),
    maxDurationMs = CHAT_GENERATION_TIMEOUT_MS
  ): Promise<boolean> {
    await this.tasks.enqueueDueRuns(now);
    const run = await this.tasks.claimNextRun(now, 5 * 60_000);
    if (!run) return false;
    await this.execute(run, maxDurationMs);
    return true;
  }

  private assertModel(modelId: string): void {
    if (!MODEL_REGISTRY[modelId]?.isChatModel) {
      const safeModelId = redactSecretsString(
        String(modelId)
          .replace(/[^\x21-\x7E]/g, "")
          .slice(0, 64)
      );
      throw new Error(`UNKNOWN_MODEL:${safeModelId}:Choose a model from the available model list.`);
    }
  }

  private async execute(
    run: ClaimedScheduledRun,
    maxDurationMs = CHAT_GENERATION_TIMEOUT_MS
  ): Promise<void> {
    const task = await this.tasks.getForExecution(run.taskId);
    if (!task) {
      try {
        await this.tasks.finishRun({
          runId: run.id,
          taskId: run.taskId,
          status: "failed",
          finishedAt: Date.now(),
          error: "Scheduled task no longer exists.",
        });
      } catch {
        // Best-effort cleanup if task/run was already removed.
      }
      return;
    }
    // No request is in flight here, so the account's saved privacy setting decides redaction.
    await runInAccountPiiScope(task.userId, () => this.executeTask(run, task, maxDurationMs));
  }

  private async executeTask(
    run: ClaimedScheduledRun,
    task: ScheduledTaskForExecution,
    maxDurationMs: number
  ): Promise<void> {
    const timeoutSignal = AbortSignal.timeout(maxDurationMs);

    try {
      if (task.customWorkflowId?.trim()) {
        const connectors: Awaited<ReturnType<ScheduledConnectorsLoader>> =
          await this.loadScheduledConnectors(task.userId).catch(() => ({
            mcpServers: [],
            installedPluginIds: [],
          }));
        const wfResult = await runScheduledCustomWorkflow({
          userId: task.userId,
          workflowId: task.customWorkflowId.trim(),
          target: task.customWorkflowTarget?.trim() || task.prompt,
          ...(connectors.webSearchFn ? { webSearchFn: connectors.webSearchFn } : {}),
          ...(connectors.mcpServers?.length ? { mcpServers: connectors.mcpServers } : {}),
          signal: timeoutSignal,
        });
        if (!wfResult.ok) {
          throw new Error(wfResult.error || "Bound custom workflow execution failed.");
        }
        let conversationId: string | null = null;
        if (task.notifications === "Important updates") {
          conversationId = await this.persistAndLinkConversation(task, wfResult.output, false);
        }
        await this.tasks.finishRun({
          runId: run.id,
          taskId: task.id,
          status: "succeeded",
          finishedAt: Date.now(),
          output: wfResult.output,
          modelUsed: "custom-workflow",
          providerUsed: "workflow",
          ...(conversationId ? { conversationId } : {}),
        });
        return;
      }
      const model = MODEL_REGISTRY[task.model];
      if (!model?.isChatModel) throw new Error("The selected model is no longer available.");
      const provider = taskProvider(task);
      const credential = await this.resolveScheduledCredential(task.userId, task);
      if (!credential || !isValidApiKey(credential.apiKey)) {
        throw new Error(
          `MISSING_API_KEY:${provider}:Connect your ${PROVIDER_CATALOG[provider].name} key in Customize → Providers to run this task.`
        );
      }

      // Autonomous unattended agent run: carry forward recent run-to-run history (when
      // continuing the same conversation) and wire the user's web search, read-only MCP
      // connectors, and installed plugin workflows under strict unattendedReadOnly mode.
      let priorMessages: Array<{ role: "user" | "assistant"; content: string }> = [];
      if (!task.startInNewChat && task.conversationId) {
        try {
          const existing = await this.conversations.get(task.userId, task.conversationId);
          if (existing?.messages?.length) {
            priorMessages = existing.messages
              .filter(
                (m): m is typeof m & { role: "user" | "assistant" } =>
                  (m.role === "user" || m.role === "assistant") && m.content.trim().length > 0
              )
              .slice(-10)
              .map((m) => ({ role: m.role, content: m.content }));
          }
        } catch {
          // Best-effort history continuity; run still succeeds without prior turns.
        }
      }
      const connectors: Awaited<ReturnType<ScheduledConnectorsLoader>> =
        await this.loadScheduledConnectors(task.userId).catch(() => ({
          mcpServers: [],
          installedPluginIds: [],
        }));
      const pluginInstructions =
        (await this.loadPluginInstructions(task.userId)) ?? connectors.pluginInstructions;
      const response = await this.generateChat(
        {
          ...(task.conversationId ? { conversationId: task.conversationId } : {}),
          messages: [...priorMessages, { role: "user", content: task.prompt }],
          model: task.model,
          ...(task.customModel ? { customModel: task.customModel } : {}),
          ...(task.customProvider ? { customProvider: task.customProvider } : {}),
          effort: task.effort,
        },
        {
          injectedApiKey: credential.apiKey,
          injectedBaseUrl: credential.baseUrl,
          signal: timeoutSignal,
          userId: task.userId,
          unattendedReadOnly: true,
          usageConversationId: task.conversationId || `scheduled-${task.id}-${run.id}`,
          ...(connectors.webSearchFn ? { webSearchFn: connectors.webSearchFn } : {}),
          ...(connectors.mcpServers.length ? { mcpServers: connectors.mcpServers } : {}),
          ...(connectors.installedPluginIds.length
            ? { installedPluginIds: connectors.installedPluginIds }
            : {}),
          ...(pluginInstructions ? { pluginInstructions } : {}),
        }
      );
      let conversationId: string | null = null;
      if (task.notifications === "Important updates") {
        conversationId = await this.persistAndLinkConversation(task, response.content, false);
      }
      await this.tasks.finishRun({
        runId: run.id,
        taskId: task.id,
        status: "succeeded",
        finishedAt: Date.now(),
        output: response.content,
        modelUsed: response.modelUsed,
        providerUsed: response.providerUsed,
        ...(conversationId ? { conversationId } : {}),
      });
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : "Scheduled task failed.";
      const failureCategory = classifyProviderFailure(error, timeoutSignal.aborted);
      logEvent("Scheduled task run failed", {
        taskId: task.id,
        runId: run.id,
        provider: taskProvider(task),
        model: task.model,
        failureCategory,
        errorType: error instanceof Error ? error.name : "UnknownError",
      });
      const safeMessage =
        error instanceof CredentialDecryptionError
          ? "The saved provider key could not be opened. Re-enter it in Customize → Providers."
          : failureCategory === "timeout"
            ? "This model took too long to respond. Try again or choose another model."
            : rawMessage.startsWith("MISSING_API_KEY:")
              ? rawMessage.split(":").slice(2).join(":")
              : actionableProviderError(rawMessage);

      let conversationId: string | null = null;
      if (task.notifications === "Important updates" || task.notifications === "Failed runs only") {
        conversationId = await this.persistAndLinkConversation(task, safeMessage, true);
      }

      await this.tasks.finishRun({
        runId: run.id,
        taskId: task.id,
        status: "failed",
        finishedAt: Date.now(),
        error: safeMessage.slice(0, 4_000),
        ...(conversationId ? { conversationId } : {}),
      });
    }
  }

  private async persistAndLinkConversation(
    task: NonNullable<Awaited<ReturnType<ScheduledTaskRepository["getForExecution"]>>>,
    output: string,
    isFailure = false
  ): Promise<string | null> {
    try {
      const conversationId = await this.persistConversation(task, output, isFailure);
      if (conversationId && !task.startInNewChat) {
        await this.tasks.setConversationId(task.id, conversationId);
      }
      return conversationId;
    } catch (error) {
      logEvent("Scheduled task conversation link failed", {
        taskId: task.id,
        errorType: error instanceof Error ? error.name : "UnknownError",
      });
      return null;
    }
  }

  private async persistConversation(
    task: NonNullable<Awaited<ReturnType<ScheduledTaskRepository["getForExecution"]>>>,
    output: string,
    isFailure = false
  ): Promise<string | null> {
    try {
      const reusable =
        !task.startInNewChat && task.conversationId
          ? await this.conversations.get(task.userId, task.conversationId)
          : null;
      const conversation =
        reusable ?? (await this.conversations.create(task.userId, task.title, task.model));
      await this.conversations.appendMessage(task.userId, conversation.id, {
        role: "user",
        content: task.prompt,
        status: "complete",
        metadata: { source: "scheduled-task", taskId: task.id },
      });
      await this.conversations.appendMessage(task.userId, conversation.id, {
        role: "assistant",
        content: isFailure
          ? `⚠️ Scheduled task "${task.title}" could not run.\n\n${output}`
          : output,
        status: isFailure ? "interrupted" : "complete",
        metadata: {
          source: "scheduled-task",
          taskId: task.id,
          ...(isFailure ? { failure: true, error: output } : {}),
        },
      });
      return conversation.id;
    } catch (error) {
      logEvent("Scheduled task conversation persistence failed", {
        taskId: task.id,
        errorType: error instanceof Error ? error.name : "UnknownError",
      });
      return null;
    }
  }
}
