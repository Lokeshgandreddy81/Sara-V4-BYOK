import type { LiveChatActivity, LiveChatProgress } from "../components/thinkingProgress";
import type { TurnRetryState } from "./turnPhase";
import type { ChatClarificationRequest, ChatPermissionRequest } from "@charan-interiors/contracts";
import type { ChatRunExecutionContext, ChatRunExecutionRequest } from "./chatRunExecutor";
import type { ChatAttachmentFile } from "../../../app/files/chatAttachments";
import type { AiModelId, EffortLevel, SwarmMode } from "../components/chatTypes";
import { chatConversationStore } from "./chatConversationStore";

export type ChatRunStatus = "streaming" | "completed" | "stopped" | "error";

export interface ActiveConversationRun {
  runKey: string;
  conversationId: string | null;
  isTemporaryChat: boolean;
  ownerUserId: string | null;
  abortController: AbortController;
  status: ChatRunStatus;
  streamSettled: boolean;
  streamingContent: string;
  thinkingProgress: LiveChatProgress | null;
  clarificationRequest: ChatClarificationRequest | null;
  permissionRequest: ChatPermissionRequest | null;
  visualRepairStatus: string | null;
  imageUploadProgress: { messageId: string; total: number; completed: number } | null;
  saveMessageWarning: string | null;
  isResponding: boolean;
  elapsedSeconds: number;
  error: string | null;
  retry: TurnRetryState | null;
  startedAt: number;
  hasUnreadCompletion: boolean;
  queuedMessages: QueuedChatMessage[];
  pendingDispatch: QueuedChatMessage | null;
  backendRunId: string | null;
  steerToken: string | null;
  /** Messages passed on to this run that Sara has not read yet. */
  waitingNotes: QueuedChatMessage[];
  /** The question got no answer because the server has no key for this model. */
  modelWithoutKey?: AiModelId;
}

export interface QueuedChatMessage {
  id: string;
  text: string;
  model: AiModelId;
  effort?: EffortLevel;
  swarmMode?: SwarmMode;
  attachments: ChatAttachmentFile[];
  queuedAt: number;
}

export const MAX_QUEUED_FOLLOW_UPS = 3;

export type QueueMessageResult = "queued" | "full" | "no_active_run";

export type SendQueuedNowResult =
  | { ok: true; dispatch: QueuedChatMessage | null; waitingForSettlement: boolean }
  | { ok: false; reason: "missing_run" | "missing_message" | "dispatch_pending" };

export type StartChatRunResult =
  | { ok: true; run: ActiveConversationRun }
  | { ok: false; reason: "capacity" | "already_active" | "identity_mismatch" };

export const MAX_CONCURRENT_CLIENT_STREAMS = 3;
export const MAX_SETTLED_RUNS = 20;

/**
 * Whether the run has written text and done nothing else. Starting it over then loses no work, and
 * a new message is answered sooner than by waiting for the text to end.
 */
export function hasOnlyWrittenText(run: ActiveConversationRun): boolean {
  const progress = run.thinkingProgress;
  const didWork =
    progress?.mode === "swarm" ||
    progress?.activities?.some((activity) => activity.kind !== "thought");
  return Boolean(run.streamingContent.trim()) && !didWork;
}

/** The server tidies up a message before Sara reads it, so only the words are compared. */
function hasSameWords(first: string, second: string): boolean {
  const words = (text: string) => text.replace(/[\s\p{Cc}]+/gu, " ").trim();
  return words(first) === words(second);
}

/** Whether a thought got longer and nothing else changed. */
function onlyThoughtsGrew(before: LiveChatProgress | null, after: LiveChatProgress): boolean {
  if (before?.mode !== "status" || after.mode !== "status" || before.summary !== after.summary) {
    return false;
  }
  const previous = before.activities ?? [];
  const next = after.activities ?? [];
  return (
    previous.length === next.length &&
    next.every((activity, index) => {
      const old = previous[index]!;
      return (
        activity === old ||
        (activity.kind === "thought" && activity.id === old.id && activity.status === old.status)
      );
    })
  );
}

export class ChatRunStore {
  private readonly runs = new Map<string, ActiveConversationRun>();
  private readonly aliases = new Map<string, string>();
  private readonly listeners = new Set<() => void>();
  private readonly contentListeners = new Set<() => void>();
  private snapshot: readonly ActiveConversationRun[] = [];
  private identity: string | null | undefined;
  private identityController = new AbortController();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  subscribeContent = (listener: () => void): (() => void) => {
    this.contentListeners.add(listener);
    return () => this.contentListeners.delete(listener);
  };

  getSnapshot = (): readonly ActiveConversationRun[] => this.snapshot;

  getStreamingContent = (runKey: string): string =>
    this.runs.get(this.resolveKey(runKey))?.streamingContent ?? "";

  getStreamingActivities = (runKey: string): readonly LiveChatActivity[] | undefined =>
    this.runs.get(this.resolveKey(runKey))?.thinkingProgress?.activities;

  getWaitingNotes = (runKey: string): readonly QueuedChatMessage[] | undefined =>
    this.runs.get(this.resolveKey(runKey))?.waitingNotes;

  getRun(runKey: string): ActiveConversationRun | undefined {
    return this.runs.get(this.resolveKey(runKey));
  }

  getIdentitySignal(ownerUserId: string | null): AbortSignal | undefined {
    if (this.identity !== undefined && this.identity !== ownerUserId) return AbortSignal.abort();
    return this.identityController.signal;
  }

  executeRun(request: ChatRunExecutionRequest): Promise<void> {
    return import("./chatRunExecutor").then(({ executeChatRun }) => executeChatRun(request));
  }

  isCurrentIdentity(ownerUserId: string | null): boolean {
    return this.identity === undefined || this.identity === ownerUserId;
  }

  setIdentity(userId: string | null): void {
    if (this.identity === userId) return;
    this.identityController.abort();
    this.identityController = new AbortController();
    for (const run of this.runs.values()) run.abortController.abort();
    this.runs.clear();
    this.aliases.clear();
    this.identity = userId;
    this.publish();
  }

  startRun(input: {
    runKey: string;
    conversationId?: string | null;
    isTemporaryChat?: boolean;
    ownerUserId: string | null;
    abortController?: AbortController;
    startedAt?: number;
  }): StartChatRunResult {
    if (this.identity !== undefined && this.identity !== input.ownerUserId) {
      return { ok: false, reason: "identity_mismatch" };
    }
    const resolvedRunKey = this.resolveKey(input.runKey);
    const existingRun = this.runs.get(resolvedRunKey);
    if (existingRun && !existingRun.streamSettled) {
      return { ok: false, reason: "already_active" };
    }
    if (this.activeCount() >= MAX_CONCURRENT_CLIENT_STREAMS) {
      return { ok: false, reason: "capacity" };
    }
    const run: ActiveConversationRun = {
      runKey: resolvedRunKey,
      conversationId: input.conversationId ?? null,
      isTemporaryChat: input.isTemporaryChat ?? false,
      ownerUserId: input.ownerUserId,
      abortController: input.abortController ?? new AbortController(),
      status: "streaming",
      streamSettled: false,
      streamingContent: "",
      thinkingProgress: null,
      clarificationRequest: null,
      permissionRequest: null,
      visualRepairStatus: null,
      imageUploadProgress: null,
      saveMessageWarning: null,
      isResponding: false,
      elapsedSeconds: 0,
      error: null,
      retry: null,
      startedAt: input.startedAt ?? Date.now(),
      hasUnreadCompletion: false,
      queuedMessages: existingRun?.queuedMessages ?? [],
      pendingDispatch: existingRun?.pendingDispatch ?? null,
      backendRunId: null,
      steerToken: null,
      waitingNotes: [],
    };
    this.runs.set(resolvedRunKey, run);
    this.publish();
    return { ok: true, run };
  }

  updateRun(
    runKey: string,
    update: (run: ActiveConversationRun) => ActiveConversationRun
  ): boolean {
    const resolvedRunKey = this.resolveKey(runKey);
    const current = this.runs.get(resolvedRunKey);
    if (!current || current.status !== "streaming") return false;
    const updated = update(current);
    if (updated.runKey !== current.runKey || updated.ownerUserId !== current.ownerUserId)
      return false;
    this.runs.set(resolvedRunKey, updated);
    this.publish();
    return true;
  }

  appendContent(runKey: string, delta: string): boolean {
    if (!delta) return false;
    const resolvedRunKey = this.resolveKey(runKey);
    const current = this.runs.get(resolvedRunKey);
    if (!current || current.status !== "streaming") return false;
    this.runs.set(resolvedRunKey, {
      ...current,
      streamingContent: current.streamingContent + delta,
    });
    this.publishContent();
    return true;
  }

  /** Like text, a growing thought only updates the answer, not everything around it. */
  updateProgress(runKey: string, thinkingProgress: LiveChatProgress): boolean {
    const resolvedRunKey = this.resolveKey(runKey);
    const current = this.runs.get(resolvedRunKey);
    if (!current || current.status !== "streaming") return false;
    this.runs.set(resolvedRunKey, { ...current, thinkingProgress });
    if (onlyThoughtsGrew(current.thinkingProgress, thinkingProgress)) this.publishContent();
    else this.publish();
    return true;
  }

  updateElapsed(runKey: string, now = Date.now()): boolean {
    return this.updateRun(runKey, (run) => ({
      ...run,
      elapsedSeconds: Math.max(0, (now - run.startedAt) / 1000),
    }));
  }

  promoteDraft(draftKey: string, conversationId: string): boolean {
    const currentKey = this.resolveKey(draftKey);
    const run = this.runs.get(currentKey);
    const targetKey = this.resolveKey(conversationId);
    if (!run || !conversationId || this.runs.has(targetKey)) return false;
    this.runs.delete(currentKey);
    this.runs.set(targetKey, { ...run, runKey: targetKey, conversationId: targetKey });
    this.aliases.set(currentKey, targetKey);
    this.aliases.set(draftKey, targetKey);
    this.publish();
    return true;
  }

  completeRun(runKey: string, viewedRunKey: string): boolean {
    return this.finishRun(runKey, "completed", viewedRunKey);
  }

  setSaveMessageWarning(runKey: string, warning: string): boolean {
    const resolvedRunKey = this.resolveKey(runKey);
    const run = this.runs.get(resolvedRunKey);
    if (
      !run ||
      (run.status !== "completed" && run.status !== "stopped" && run.status !== "error")
    ) {
      return false;
    }
    this.runs.set(resolvedRunKey, { ...run, saveMessageWarning: warning });
    this.publish();
    return true;
  }

  clearSaveMessageWarning(runKey: string): boolean {
    const resolvedRunKey = this.resolveKey(runKey);
    const run = this.runs.get(resolvedRunKey);
    if (!run || !run.saveMessageWarning) return false;
    this.runs.set(resolvedRunKey, { ...run, saveMessageWarning: null });
    this.publish();
    return true;
  }

  setRetry(runKey: string, retry: TurnRetryState | null): boolean {
    const resolvedRunKey = this.resolveKey(runKey);
    const run = this.runs.get(resolvedRunKey);
    if (!run || run.status !== "streaming") return false;
    this.runs.set(resolvedRunKey, { ...run, retry });
    this.publish();
    return true;
  }

  failRun(runKey: string, error: string): boolean {
    const resolvedRunKey = this.resolveKey(runKey);
    const run = this.runs.get(resolvedRunKey);
    if (!run || run.status !== "streaming") return false;
    this.runs.set(resolvedRunKey, {
      ...run,
      status: "error",
      error,
      retry: null,
      hasUnreadCompletion: false,
    });
    this.publish();
    return true;
  }

  stopRun(runKey: string): boolean {
    const resolvedRunKey = this.resolveKey(runKey);
    const run = this.runs.get(resolvedRunKey);
    if (!run || run.status !== "streaming") return false;
    run.abortController.abort();
    this.runs.set(resolvedRunKey, { ...run, status: "stopped", retry: null });
    this.publish();
    return true;
  }

  settleRun(runKey: string): boolean {
    const resolvedRunKey = this.resolveKey(runKey);
    const run = this.runs.get(resolvedRunKey);
    if (!run || run.streamSettled) return false;
    this.runs.set(resolvedRunKey, {
      ...run,
      streamSettled: true,
      // What Sara did not get to read is still to be sent.
      queuedMessages: [...run.waitingNotes, ...run.queuedMessages],
      waitingNotes: [],
    });
    this.pruneSettledRuns();
    this.publish();
    return true;
  }

  enqueueMessage(runKey: string, message: Omit<QueuedChatMessage, "queuedAt">): QueueMessageResult {
    const resolvedRunKey = this.resolveKey(runKey);
    const run = this.runs.get(resolvedRunKey);
    if (!run || (run.status !== "streaming" && run.status !== "completed") || run.streamSettled) {
      return "no_active_run";
    }
    if (run.queuedMessages.length >= MAX_QUEUED_FOLLOW_UPS) return "full";
    this.runs.set(resolvedRunKey, {
      ...run,
      queuedMessages: [...run.queuedMessages, { ...message, queuedAt: Date.now() }],
    });
    this.publish();
    return "queued";
  }

  removeQueuedMessage(runKey: string, messageId: string): QueuedChatMessage | null {
    const resolvedRunKey = this.resolveKey(runKey);
    const run = this.runs.get(resolvedRunKey);
    if (!run) return null;
    const message = run.queuedMessages.find((item) => item.id === messageId);
    if (!message) return null;
    this.runs.set(resolvedRunKey, {
      ...run,
      queuedMessages: run.queuedMessages.filter((item) => item.id !== messageId),
    });
    this.publish();
    return message;
  }

  clearQueuedMessages(runKey: string): QueuedChatMessage[] {
    const resolvedRunKey = this.resolveKey(runKey);
    const run = this.runs.get(resolvedRunKey);
    if (!run || run.queuedMessages.length === 0) return [];
    this.runs.set(resolvedRunKey, { ...run, queuedMessages: [] });
    this.publish();
    return [...run.queuedMessages];
  }

  requestSendNow(runKey: string, messageId: string): SendQueuedNowResult {
    const resolvedRunKey = this.resolveKey(runKey);
    const run = this.runs.get(resolvedRunKey);
    if (!run) return { ok: false, reason: "missing_run" };
    if (run.pendingDispatch) return { ok: false, reason: "dispatch_pending" };
    const dispatch = run.queuedMessages.find((item) => item.id === messageId);
    if (!dispatch) return { ok: false, reason: "missing_message" };
    const queuedMessages = run.queuedMessages.filter((item) => item.id !== messageId);
    if (run.streamSettled) {
      this.runs.set(resolvedRunKey, { ...run, queuedMessages });
      this.publish();
      return { ok: true, dispatch, waitingForSettlement: false };
    }
    run.abortController.abort();
    this.runs.set(resolvedRunKey, {
      ...run,
      ...(run.status === "streaming" ? { status: "stopped" as const } : {}),
      queuedMessages,
      pendingDispatch: dispatch,
    });
    this.publish();
    return { ok: true, dispatch: null, waitingForSettlement: true };
  }

  /**
   * Takes a message out of the queue to pass it on to the running answer. It waits beside the
   * answer until Sara has read it, and goes back to the queue if that never happens.
   */
  passOnMessage(runKey: string, messageId: string): QueuedChatMessage | null {
    const run = this.getRun(runKey);
    if (!run || run.status !== "streaming" || run.streamSettled) return null;
    const message = run.queuedMessages.find((item) => item.id === messageId);
    if (!message) return null;
    this.runs.set(run.runKey, {
      ...run,
      queuedMessages: run.queuedMessages.filter((item) => item !== message),
      waitingNotes: [...run.waitingNotes, message],
    });
    this.publish();
    return message;
  }

  /** Puts a message back in the queue that the run did not take. */
  takeBackMessage(runKey: string, messageId: string): boolean {
    const run = this.getRun(runKey);
    const message = run?.waitingNotes.find((item) => item.id === messageId);
    if (!run || !message) return false;
    this.runs.set(run.runKey, {
      ...run,
      queuedMessages: [message, ...run.queuedMessages],
      waitingNotes: run.waitingNotes.filter((item) => item !== message),
    });
    this.publish();
    return true;
  }

  markNoteRead(runKey: string, text: string): boolean {
    const run = this.getRun(runKey);
    const read = run?.waitingNotes.find((note) => hasSameWords(note.text, text));
    if (!run || !read) return false;
    this.runs.set(run.runKey, {
      ...run,
      waitingNotes: run.waitingNotes.filter((note) => note !== read),
    });
    this.publish();
    return true;
  }

  takePendingDispatch(runKey: string): QueuedChatMessage | null {
    const resolvedRunKey = this.resolveKey(runKey);
    const run = this.runs.get(resolvedRunKey);
    if (!run?.streamSettled || !run.pendingDispatch) return null;
    const dispatch = run.pendingDispatch;
    this.runs.set(resolvedRunKey, { ...run, pendingDispatch: null });
    this.publish();
    return dispatch;
  }

  takeNextCompletedMessage(runKey: string): QueuedChatMessage | null {
    const resolvedRunKey = this.resolveKey(runKey);
    const run = this.runs.get(resolvedRunKey);
    if (!run || !run.streamSettled || run.status !== "completed" || run.pendingDispatch) {
      return null;
    }
    const [dispatch, ...queuedMessages] = run.queuedMessages;
    if (!dispatch) return null;
    this.runs.set(resolvedRunKey, { ...run, queuedMessages });
    this.publish();
    return dispatch;
  }

  clearUploadProgress(runKey: string): boolean {
    const resolvedRunKey = this.resolveKey(runKey);
    const run = this.runs.get(resolvedRunKey);
    if (!run || run.imageUploadProgress === null) return false;
    this.runs.set(resolvedRunKey, { ...run, imageUploadProgress: null });
    this.publish();
    return true;
  }

  /** Clears any active clarification card even after the turn's stream has completed. */
  clearClarificationRequest(runKey: string): boolean {
    const resolvedRunKey = this.resolveKey(runKey);
    const run = this.runs.get(resolvedRunKey);
    if (!run || run.clarificationRequest === null) return false;
    this.runs.set(resolvedRunKey, { ...run, clarificationRequest: null });
    this.publish();
    return true;
  }

  clearUnread(runKey: string): boolean {
    const resolvedRunKey = this.resolveKey(runKey);
    const run = this.runs.get(resolvedRunKey);
    if (!run?.hasUnreadCompletion) return false;
    this.runs.set(resolvedRunKey, { ...run, hasUnreadCompletion: false });
    this.publish();
    return true;
  }

  private finishRun(
    runKey: string,
    status: "completed" | "error",
    viewedRunKey: string | null
  ): boolean {
    const resolvedRunKey = this.resolveKey(runKey);
    const run = this.runs.get(resolvedRunKey);
    if (!run || run.status !== "streaming") return false;
    this.runs.set(resolvedRunKey, {
      ...run,
      status,
      streamSettled: false,
      hasUnreadCompletion:
        status === "completed" &&
        this.resolveKey(runKey) !== (viewedRunKey === null ? null : this.resolveKey(viewedRunKey)),
    });
    this.publish();
    return true;
  }

  private activeCount(): number {
    return [...this.runs.values()].filter((run) => !run.streamSettled).length;
  }

  private pruneSettledRuns(): void {
    const settledKeys: string[] = [];
    for (const [key, run] of this.runs) {
      if (run.streamSettled) settledKeys.push(key);
    }
    if (settledKeys.length <= MAX_SETTLED_RUNS) return;
    const evictCount = settledKeys.length - MAX_SETTLED_RUNS;
    const evicted = new Set(settledKeys.slice(0, evictCount));
    for (const key of evicted) {
      this.runs.delete(key);
    }
    for (const [alias, target] of this.aliases) {
      if (evicted.has(this.resolveKey(target))) {
        this.aliases.delete(alias);
      }
    }
  }

  private resolveKey(runKey: string): string {
    let resolved = runKey;
    const visited = new Set<string>();
    while (this.aliases.has(resolved) && !visited.has(resolved)) {
      visited.add(resolved);
      resolved = this.aliases.get(resolved)!;
    }
    return resolved;
  }

  private publishContent(): void {
    for (const listener of this.contentListeners) listener();
  }

  private publish(): void {
    this.snapshot = [...this.runs.values()];
    for (const listener of this.listeners) listener();
    this.publishContent();
  }
}

export const chatRunStore = new ChatRunStore();

export const pendingUserMessageSaves = new Map<
  string,
  { conversationId: string; persistedId: Promise<string | null> }
>();

export function createQueuedRunRequest(
  base: ChatRunExecutionContext,
  runKey: string,
  queued: QueuedChatMessage
): ChatRunExecutionRequest | null {
  const run = chatRunStore.getRun(runKey);
  if (!run || !chatRunStore.isCurrentIdentity(run.ownerUserId)) return null;
  const snapshot = chatConversationStore.getSnapshot();
  const conversation =
    snapshot.conversations.find(
      (item) => item.id === run.conversationId || item.id === run.runKey
    ) ?? null;
  const temporary = run.isTemporaryChat;
  const messages = temporary
    ? [...snapshot.temporaryMessages]
    : [...(conversation?.messages ?? [])];
  return {
    ...base,
    activeConversation: conversation,
    activeConversationId: temporary ? "" : (run.conversationId ?? run.runKey),
    conversations: [...snapshot.conversations],
    isTemporaryChat: temporary,
    temporaryMessages: [...snapshot.temporaryMessages],
    temporaryRunKey: temporary ? run.runKey : base.temporaryRunKey,
    user: run.ownerUserId ? { uid: run.ownerUserId } : null,
    text: queued.text,
    model: queued.model,
    effort: queued.effort,
    ...(queued.swarmMode ? { swarmMode: queued.swarmMode } : {}),
    attachments: [...queued.attachments],
    priorMessagesOverride: messages,
    dispatchRunKey: run.runKey,
  };
}
