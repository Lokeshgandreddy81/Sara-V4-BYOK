import {
  confirmUnredactedImages,
  fetchAccountProviders,
  getProviderChatRequestConfig,
  loadPrivacyPreferences,
  mayBeSent,
} from "../../customize/publicApi";
import {
  embedStoredDocument,
  getLinkedDocument,
  linkDocumentToThread,
  normalizeChapterDocumentId,
} from "../../chapters/publicApi";
import {
  authenticatedChatFetch,
  cancelActiveRun,
  consumeChatStream,
  formatChatRequestError,
  StreamEndedEarlyError,
} from "../../../app/api/chatApi";
import {
  earlierPhotos,
  photosOf,
  filesForMessage,
  rememberText,
  storeText,
  textToSend,
  type AttachedFile,
} from "../../../app/files/attachedFiles";
import {
  chatImageAttachments,
  isPdfFile,
  requestBytes,
  type ChatAttachmentFile,
} from "../../../app/files/chatAttachments";
import { base64ToBlob, uploadBlobForProcessing } from "../../../app/files/storageUploads";
import type {
  ChatConversation,
  ChatMessage,
  ChatQuote,
  ChatSource,
  AiModelId,
  EffortLevel,
  SwarmMode,
  ResponseVersion,
} from "../components/chatTypes";
import { attachRegeneratedVersions } from "./responseVersions";
import { buildRequestMessages } from "./requestMessages";
import type {
  ChatClarificationRequest,
  ChatExecutionTrace,
  ComputedRow,
  GoalState,
  PracticeAttemptSubmission,
  QuestionAnswerSubmission,
  ChatRequest,
  TokenUsage,
} from "@charan-interiors/contracts";
import { keepSkillsForSavedConversation, type SkillItem } from "../../skills/publicApi";
import { chatToolSelectionRequestFields, moveChatToolSelection } from "./chatToolSelection";
import {
  chatRunStore,
  createQueuedRunRequest,
  pendingUserMessageSaves,
} from "../state/chatRunStore";
export { createQueuedRunRequest, pendingUserMessageSaves };
import type { QueuedChatMessage } from "../state/chatRunStore";
import { chatConversationStore, isDraftConversationId } from "../state/chatConversationStore";
import { chatRunUiStore } from "../state/chatRunUiStore";
import type { SandboxPolicyMode } from "./permissionGate";
import { alignToFinalText } from "../components/answerTimeline";
import {
  activitiesToSave,
  applyChatProgressEvent,
  endSwarm,
  extractVisualRepairStatus,
  getInitialChatProgress,
  parseChatClarificationRequest,
  parseChatPermissionRequest,
  planTasks,
  resolveClarificationAssistantContent,
  retainProgressOnPermissionPause,
  retainTaskProgressOnPause,
  settleActivities,
  type LiveChatProgress,
} from "../components/thinkingProgress";
import { parseTokenUsage } from "./contextCompaction";
import {
  parseChatModeMetadata,
  pickChatModeMetadata,
  textToSave,
  type ChatModeMetadata,
} from "./modeMetadata";

function deriveInitialConversationTitle(rawText: string, maxLength: number): string {
  const cleaned =
    rawText
      .replace(/^\/(?:grill-me|learn|teachback|practice|debug|review|boost|browser?)\b\s*/i, "")
      .trim() || rawText.trim();
  if (!cleaned) return "New chat";
  if (maxLength <= 24) {
    return cleaned.slice(0, maxLength) + (cleaned.length > maxLength ? "..." : "");
  }
  return cleaned.slice(0, maxLength);
}

function parseExecutionTrace(raw: unknown): ChatExecutionTrace | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const isInt = (v: unknown): v is number =>
    typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
  const trace: ChatExecutionTrace = {
    ...(isInt(r.durationMs) ? { durationMs: r.durationMs } : {}),
    ...(isInt(r.toolCallsCount) ? { toolCallsCount: r.toolCallsCount } : {}),
    ...(isInt(r.stepsCount) ? { stepsCount: r.stepsCount } : {}),
    ...(isInt(r.modelCallsCount) ? { modelCallsCount: r.modelCallsCount } : {}),
  };
  return Object.keys(trace).length > 0 ? trace : undefined;
}

export interface ChatRunExecutionContext {
  activeConversation: ChatConversation | null;
  activeConversationId: string;
  conversations: ChatConversation[];
  docTitle: string;
  enabledSkills: SkillItem[];
  isTemporaryChat: boolean;
  temporaryMessages: ChatMessage[];
  temporaryRunKey: string;
  user: { uid: string } | null;
  chapters: ComputedRow[];
  sandboxPolicy?: SandboxPolicyMode;
}

export interface ChatRunExecutionRequest extends ChatRunExecutionContext {
  text: string;
  model: AiModelId;
  effort?: EffortLevel;
  swarmMode?: SwarmMode;
  sideQuestion?: boolean;
  /** /side on a lesson: the lesson conversation the side question reads. */
  sideParentConversationId?: string;
  /** Side questions the teacher has not seen yet. */
  sideExchanges?: Array<{ question: string; answer: string }>;
  /** Structured answer to the open /teaching question, graded server-side. */
  questionAnswer?: QuestionAnswerSubmission;
  /** Structured attempt on the active /practice problem, formatted server-side. */
  practiceAttempt?: PracticeAttemptSubmission;
  /** The roadmap node a node action was clicked on (catalog ids; validated server-side). */
  roadmapAnchor?: ChatRequest["roadmapAnchor"];
  /** Sticky slash-command mode for this message; "default" leaves the mode (the pill's exit). */
  chatMode?: ChatRequest["chatMode"];
  /** Active Codex-style persistent thread goal carried across turns. */
  goal?: GoalState;
  /** Structured `/grill-me` read-only alignment interview flag. */
  grillMeMode?: boolean;
  /** Structured `/learn` rule/skill draft capture flag. */
  learnMode?: boolean;
  reviewMode?: boolean;
  boostMode?: boolean;
  browserMode?: boolean;
  teamPresetId?: string;
  priorMessagesOverride?: ChatMessage[];
  priorVersions?: ResponseVersion[];
  attachments?: ChatAttachmentFile[];
  quotes?: ChatQuote[];
  /** Explicit target used by background queue dispatch; selection must not retarget it. */
  dispatchRunKey?: string;
}

const ACTIVE_STREAM_RESUME_PREFIX = "sara:active-stream:";

export interface ResumableChatRunPointer {
  runId: string;
  steerToken: string;
  lastEventId: string;
  conversationId: string;
  startedAt: number;
  /** The bubble showing this run as failed, which the recovered answer replaces. */
  failedMessageId?: string;
}

function saveResumableChatRun(pointer: ResumableChatRunPointer): void {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return;
    window.sessionStorage.setItem(
      `${ACTIVE_STREAM_RESUME_PREFIX}${pointer.conversationId}`,
      JSON.stringify(pointer)
    );
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

const MAX_STOPPED_RUN_TOMBSTONES = 100;
const userStoppedRunIds = new Set<string>();

export function markRunStoppedByUser(runId: string): void {
  if (!runId) return;
  userStoppedRunIds.add(runId);
  if (userStoppedRunIds.size > MAX_STOPPED_RUN_TOMBSTONES) {
    const oldest = userStoppedRunIds.values().next().value;
    if (oldest !== undefined) userStoppedRunIds.delete(oldest);
  }
}

export function wasRunStoppedByUser(runId: string): boolean {
  return Boolean(runId && userStoppedRunIds.has(runId));
}

export function clearResumableChatRun(conversationId: string): void {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return;
    window.sessionStorage.removeItem(`${ACTIVE_STREAM_RESUME_PREFIX}${conversationId}`);
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Coalesces bursty SSE event-id writes onto the next macrotask so a token-heavy
 * stream does not issue one synchronous sessionStorage write per event, while
 * still persisting every cursor before it can be superseded (a dropped cursor
 * would replay already-applied events on reload).
 */
function createThrottledResumableChatRunSaver(delayMs = 0) {
  let latestPointer: ResumableChatRunPointer | null = null;
  let pendingWrite: ReturnType<typeof setTimeout> | null = null;

  const writeNow = () => {
    pendingWrite = null;
    if (latestPointer) saveResumableChatRun(latestPointer);
  };

  return {
    schedule(pointer: ResumableChatRunPointer) {
      latestPointer = pointer;
      if (pendingWrite === null) {
        pendingWrite = setTimeout(writeNow, delayMs);
      }
    },
    flush() {
      if (pendingWrite !== null) {
        clearTimeout(pendingWrite);
        pendingWrite = null;
      }
      if (latestPointer) saveResumableChatRun(latestPointer);
    },
  };
}

const TEXT_BATCH_HIDDEN_TAB_MS = 120;

/**
 * Groups the text of rapid SSE events into one store update per frame, so a fast model does not
 * trigger a render per token. Pacing what the reader sees is the job of `usePacedText`.
 */
export function createStreamTextBatcher(
  onFlush: (chunk: string) => void,
  hiddenTabMs = TEXT_BATCH_HIDDEN_TAB_MS
) {
  let pending = "";
  let frame: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const unschedule = () => {
    if (frame !== null) window.cancelAnimationFrame(frame);
    if (timer !== null) clearTimeout(timer);
    frame = null;
    timer = null;
  };

  const flush = () => {
    unschedule();
    if (!pending) return;
    const chunk = pending;
    pending = "";
    onFlush(chunk);
  };

  return {
    queue: (delta: string, flushNow = false) => {
      if (!delta) return;
      pending += delta;
      if (
        flushNow ||
        typeof window === "undefined" ||
        typeof window.requestAnimationFrame !== "function"
      ) {
        flush();
        return;
      }
      if (frame !== null) return;
      frame = window.requestAnimationFrame(flush);
      // Hidden tabs get no frames, and the store must still receive the text.
      timer = setTimeout(flush, hiddenTabMs);
    },
    flush,
    cancel: () => {
      unschedule();
      pending = "";
    },
    getPending: () => pending,
  };
}

function createStreamProgressBatcher(
  onFlush: (progress: LiveChatProgress) => void,
  cadenceMs = 32
) {
  let pendingProgress: LiveChatProgress | null = null;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let lastFlushedAt = 0;

  const flush = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (!pendingProgress) return;
    const next = pendingProgress;
    pendingProgress = null;
    lastFlushedAt = Date.now();
    onFlush(next);
  };

  const cancel = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    pendingProgress = null;
  };

  const schedule = (progress: LiveChatProgress) => {
    pendingProgress = progress;
    const elapsed = Date.now() - lastFlushedAt;
    if (elapsed >= cadenceMs) {
      flush();
      return;
    }
    if (timerId === null) {
      timerId = setTimeout(flush, cadenceMs - elapsed);
    }
  };

  return { schedule, flush, cancel };
}

/**
 * The steps of a run that is over. With `streamed` and `final`, their places in the text are
 * fitted to the final answer.
 */
function finishedActivities(
  progress: LiveChatProgress,
  streamed = "",
  final = streamed
): Pick<ChatMessage, "activities"> {
  if (!progress.activities?.length) return {};
  return { activities: alignToFinalText(settleActivities(progress.activities), streamed, final) };
}

/** The plan of a run that is over, as it is kept with the answer. */
function planOf(progress: LiveChatProgress): Pick<ChatMessage, "taskPlan"> {
  const tasks = planTasks(progress);
  return tasks ? { taskPlan: tasks } : {};
}

/** What the answer keeps of a run that was stopped or broke off. */
function unfinishedWork(
  progress: LiveChatProgress,
  outcome: "cancelled" | "failed"
): Pick<ChatMessage, "activities" | "taskPlan" | "swarmState"> {
  return {
    ...finishedActivities(progress),
    ...planOf(progress),
    ...(progress.mode === "swarm" ? { swarmState: endSwarm(progress.swarm, outcome) } : {}),
  };
}

/** Stable stored ID for a run's reply, so retried or resumed saves never duplicate it. */
export function assistantMessageIdForRun(runId: string): string {
  return `assistant-${runId}`.slice(0, 100);
}

function parseStreamSources(raw: unknown): ChatSource[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is { title: string; url?: unknown; snippet?: unknown } =>
      Boolean(item && typeof item === "object" && typeof item.title === "string")
    )
    .map((item) => ({
      title: item.title,
      ...(typeof item.url === "string" ? { url: item.url } : {}),
      ...(typeof item.snippet === "string" ? { snippet: item.snippet } : {}),
    }));
}

/**
 * Saves a finished assistant reply (answer, sources, usage, trace, task plan
 * and swarm state with its child references) under the run's stable ID, then
 * adopts the stored ID locally. Saving the same run twice returns the first
 * copy. Returns false when the reply is not in chat history.
 */
const PERSISTENCE_TIMEOUT_MS = 15_000;
/** A textbook has megabytes of text. Without an answer by then, it goes along with the question. */
const TEXT_STORE_TIMEOUT_MS = 45_000;
const PDF_UPLOAD_TIMEOUT_MS = 10 * 60_000;
/** The server takes 4 MiB, and a request holds a little more than messages and files. */
const MAX_REQUEST_BYTES = 4_000_000;
/** Three missed server heartbeats (one every 15s) mean the connection is dead. */
const STREAM_EVENT_IDLE_TIMEOUT_MS = 45_000;
/**
 * Last-resort stop. Longer than the server's own ten-minute run budget, so a run that uses it up
 * ends with the server's explanation rather than a bare client-side abort.
 */
const MAX_RUN_WALL_CLOCK_MS = 660_000;
/** Longest wait with no sign of life at all, including while attachments upload. */
const RUN_SILENCE_TIMEOUT_MS = 195_000;
const RECONNECT_CONNECT_TIMEOUT_MS = 15_000;
/** Reconnects in a row before giving up: about 30 seconds offline, given the delays below. */
const MAX_RECONNECT_ATTEMPTS = 6;
const MAX_RECONNECT_DELAY_MS = 8_000;
/** Longest wait for the chat stream's response headers (they precede any model work). */
const STREAM_FIRST_RESPONSE_TIMEOUT_MS = 45_000;
const RECONNECT_TIMEOUT_MESSAGE = "Reconnect timed out while waiting for server response.";

export class StreamFirstResponseTimeoutError extends Error {
  constructor() {
    super("Sara's server didn't respond. Check your connection and try again.");
    this.name = "StreamFirstResponseTimeoutError";
  }
}
const NON_RETRYABLE_RECONNECT_STATUSES = new Set([400, 401, 403, 404, 410]);

function sleepWithAbortSignal(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function createBoundedConnectSignal(
  parentSignal: AbortSignal,
  timeoutMs: number = RECONNECT_CONNECT_TIMEOUT_MS
) {
  const connectController = new AbortController();
  let timedOut = false;
  const onParentAbort = () => connectController.abort(parentSignal.reason);
  if (parentSignal.aborted) {
    connectController.abort(parentSignal.reason);
  } else {
    parentSignal.addEventListener("abort", onParentAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    connectController.abort("reconnect_timeout");
  }, timeoutMs);
  return {
    signal: connectController.signal,
    didTimeout: () => timedOut && !parentSignal.aborted,
    onSuccess: () => {
      clearTimeout(timer);
      // Keep parentSignal -> connectController forwarding active so Stop cancels the SSE body.
    },
    onError: () => {
      clearTimeout(timer);
      parentSignal.removeEventListener("abort", onParentAbort);
    },
  };
}

export async function fetchWithBoundedConnectTimeout(
  fetchFn: (signal: AbortSignal) => Promise<Response>,
  parentSignal: AbortSignal,
  timeoutMs: number = RECONNECT_CONNECT_TIMEOUT_MS
): Promise<Response> {
  if (parentSignal.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
  const connect = createBoundedConnectSignal(parentSignal, timeoutMs);
  try {
    const response = await fetchFn(connect.signal);
    connect.onSuccess();
    return response;
  } catch (err) {
    connect.onError();
    if (connect.didTimeout()) {
      throw new Error(RECONNECT_TIMEOUT_MESSAGE);
    }
    throw err;
  }
}

export async function attemptReconnectStream(params: {
  startAttempt: number;
  maxAttempts: number;
  signal: AbortSignal;
  isCurrentIdentity: () => boolean;
  onRetryState: (retry: { attempt: number; message: string; nextAt: number } | null) => void;
  fetchAttempt: (attemptSignal: AbortSignal) => Promise<Response>;
  originalError: unknown;
  baseDelayMs?: number;
  connectTimeoutMs?: number;
}): Promise<{ response: Response; nextAttempt: number }> {
  const baseDelayMs = params.baseDelayMs ?? 1_000;
  const connectTimeoutMs = params.connectTimeoutMs ?? RECONNECT_CONNECT_TIMEOUT_MS;
  let attempt = params.startAttempt;

  while (attempt < params.maxAttempts) {
    if (params.signal.aborted || !params.isCurrentIdentity()) {
      params.onRetryState(null);
      throw new DOMException("Aborted", "AbortError");
    }
    const delayMs = Math.min(MAX_RECONNECT_DELAY_MS, baseDelayMs * 2 ** attempt);
    params.onRetryState({
      attempt: attempt + 1,
      message: "Connection interrupted — reconnecting to active run…",
      nextAt: Date.now() + delayMs,
    });
    await sleepWithAbortSignal(delayMs, params.signal);
    try {
      const response = await fetchWithBoundedConnectTimeout(
        params.fetchAttempt,
        params.signal,
        connectTimeoutMs
      );
      if (response.ok) {
        params.onRetryState(null);
        return { response, nextAttempt: attempt };
      }
      await response.body?.cancel().catch(() => undefined);
      if (NON_RETRYABLE_RECONNECT_STATUSES.has(response.status)) {
        params.onRetryState(null);
        throw params.originalError;
      }
    } catch (reconnectErr: unknown) {
      const isAbort = reconnectErr instanceof Error && reconnectErr.name === "AbortError";
      if (isAbort || params.signal.aborted || !params.isCurrentIdentity()) {
        params.onRetryState(null);
        throw reconnectErr;
      }
      if (reconnectErr === params.originalError) {
        throw reconnectErr;
      }
    }
    attempt += 1;
  }

  params.onRetryState(null);
  throw params.originalError;
}

function createBoundedIdentitySignal(
  ownerUserId: string | null,
  timeoutMs: number = PERSISTENCE_TIMEOUT_MS
): { signal: AbortSignal; cleanup: () => void } {
  const identitySignal = chatRunStore.getIdentitySignal(ownerUserId);
  const controller = new AbortController();
  if (identitySignal?.aborted) {
    controller.abort(identitySignal.reason);
    return { signal: controller.signal, cleanup: () => undefined };
  }
  const onIdentityAbort = () => controller.abort(identitySignal?.reason);
  identitySignal?.addEventListener("abort", onIdentityAbort, { once: true });
  const timer = setTimeout(() => controller.abort("persistence_timeout"), timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      identitySignal?.removeEventListener("abort", onIdentityAbort);
    },
  };
}

async function awaitBounded(promise: Promise<unknown>, timeoutMs: number = PERSISTENCE_TIMEOUT_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      promise.catch(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function persistAssistantCompletion(params: {
  conversationId: string;
  userUid: string;
  ownerUserId: string | null;
  runId: string;
  localMessageId: string;
  message: ChatMessage;
  fallbackModel: AiModelId;
  getAccessToken?: Parameters<typeof authenticatedChatFetch>[3];
  fetcher?: typeof fetch;
  timeoutMs?: number;
}): Promise<boolean> {
  const { message } = params;
  const content = textToSave(message);
  if (!content) return false;
  const { signal, cleanup } = createBoundedIdentitySignal(
    params.ownerUserId,
    params.timeoutMs ?? PERSISTENCE_TIMEOUT_MS
  );
  try {
    const response = await authenticatedChatFetch(
      `/api/conversations/${encodeURIComponent(params.conversationId)}/messages`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: assistantMessageIdForRun(params.runId),
          role: "assistant",
          content,
          metadata: {
            model: message.model ?? params.fallbackModel,
            ...(message.reasoning ? { reasoning: message.reasoning } : {}),
            ...(message.thinkingTime ? { thinkingTime: message.thinkingTime } : {}),
            ...(message.actionChips ? { actionChips: message.actionChips } : {}),
            ...(message.sources?.length ? { sources: message.sources } : {}),
            ...(message.usage ? { usage: message.usage } : {}),
            ...(message.executionTrace ? { executionTrace: message.executionTrace } : {}),
            ...(message.swarmState ? { swarmState: message.swarmState } : {}),
            ...(message.taskPlan ? { taskPlan: message.taskPlan } : {}),
            ...(message.activities?.length
              ? { activities: activitiesToSave(message.activities) }
              : {}),
            ...pickChatModeMetadata(message),
          },
        }),
        signal,
      },
      params.userUid,
      params.getAccessToken,
      params.fetcher
    );
    if (!response.ok) return false;
    const saved = (await response.json().catch(() => null)) as {
      message?: { id?: string; sequence?: number };
    } | null;
    const savedId = saved?.message?.id;
    const savedSequence = saved?.message?.sequence;
    if (savedId && chatRunStore.isCurrentIdentity(params.ownerUserId)) {
      chatConversationStore.setConversations((prev) =>
        prev.map((conv) =>
          conv.id === params.conversationId
            ? {
                ...conv,
                messages: conv.messages.map((m) =>
                  m.id === params.localMessageId
                    ? {
                        ...m,
                        id: savedId,
                        renderKey: m.renderKey ?? m.id,
                        ...(typeof savedSequence === "number" ? { sequence: savedSequence } : {}),
                      }
                    : m
                ),
              }
            : conv
        )
      );
    }
    return true;
  } catch (error: unknown) {
    console.warn("Assistant response could not be saved to conversation history:", error);
    return false;
  } finally {
    cleanup();
  }
}

/**
 * Settles a run and dispatches at most one queued follow-up: a "Send now"
 * dispatch first, otherwise the next queued message after a completed run.
 * Without an execution context the message is restored to the composer as
 * an explicit draft instead of being dropped.
 */
export function settleRunAndDispatchQueued(
  runKey: string,
  base: ChatRunExecutionContext | null | undefined
): void {
  chatRunStore.settleRun(runKey);
  const queued =
    chatRunStore.takePendingDispatch(runKey) ?? chatRunStore.takeNextCompletedMessage(runKey);
  if (!queued) return;
  const nextRequest = base ? createQueuedRunRequest(base, runKey, queued) : null;
  if (nextRequest) {
    void chatRunStore.executeRun(nextRequest);
    return;
  }
  chatRunUiStore.dispatch({ type: "restore_composer", prompt: queued.text });
}

const UNSAVED_REPLY_WARNING = "Your reply is visible here, but could not be saved to chat history.";

export function getResumableChatRun(conversationId: string): ResumableChatRunPointer | null {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(`${ACTIVE_STREAM_RESUME_PREFIX}${conversationId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ResumableChatRunPointer>;
    if (
      typeof parsed.runId === "string" &&
      typeof parsed.steerToken === "string" &&
      typeof parsed.lastEventId === "string" &&
      typeof parsed.startedAt === "number" &&
      Date.now() - parsed.startedAt < 1_800_000
    ) {
      return {
        runId: parsed.runId,
        steerToken: parsed.steerToken,
        lastEventId: parsed.lastEventId,
        conversationId,
        startedAt: parsed.startedAt,
        ...(typeof parsed.failedMessageId === "string"
          ? { failedMessageId: parsed.failedMessageId }
          : {}),
      };
    }
    window.sessionStorage.removeItem(`${ACTIVE_STREAM_RESUME_PREFIX}${conversationId}`);
    return null;
  } catch {
    return null;
  }
}

function printDevTimingReport() {
  if (!import.meta.env.DEV) return;
  try {
    const sendMark = performance.getEntriesByName("chat:send-click").pop();
    const userMsgMark = performance.getEntriesByName("chat:user-message-rendered").pop();
    const convCreatedMark = performance.getEntriesByName("chat:conversation-created").pop();
    const headersMark = performance.getEntriesByName("chat:stream-headers-received").pop();
    const firstTokenMark = performance.getEntriesByName("chat:first-token-rendered").pop();
    const base = sendMark ? sendMark.startTime : 0;
    const formatDelta = (mark?: PerformanceEntry) =>
      mark ? `${(mark.startTime - base).toFixed(1)} ms` : "N/A";
    const formatAbs = (mark?: PerformanceEntry) =>
      mark ? `${mark.startTime.toFixed(1)} ms` : "N/A";
    console.table([
      {
        Milestone: "1. Send Click",
        "Elapsed from Send": "0.0 ms",
        "Mark Timestamp": formatAbs(sendMark),
      },
      {
        Milestone: "2. User Message Rendered",
        "Elapsed from Send": formatDelta(userMsgMark),
        "Mark Timestamp": formatAbs(userMsgMark),
      },
      {
        Milestone: "3. Conversation Created",
        "Elapsed from Send": formatDelta(convCreatedMark),
        "Mark Timestamp": formatAbs(convCreatedMark),
      },
      {
        Milestone: "4. Stream Headers Received",
        "Elapsed from Send": formatDelta(headersMark),
        "Mark Timestamp": formatAbs(headersMark),
      },
      {
        Milestone: "5. First Token Rendered",
        "Elapsed from Send": formatDelta(firstTokenMark),
        "Mark Timestamp": formatAbs(firstTokenMark),
      },
    ]);
  } catch (err) {
    console.warn("Failed to generate chat latency table:", err);
  }
}

export function stripSupersededTrailingUserMessages(
  messages: readonly ChatMessage[]
): ChatMessage[] {
  let end = messages.length;
  while (end > 0) {
    const candidate = messages[end - 1];
    if (!candidate || candidate.role !== "user") break;
    if (candidate.attachments?.length || candidate.quotes?.length) break;
    end -= 1;
  }
  return end === messages.length ? [...messages] : messages.slice(0, end);
}

export function findReusableUnansweredUserMessage(params: {
  priorMessages: readonly ChatMessage[];
  text: string;
  hasOverridesOrAttachments: boolean;
}): ChatMessage | null {
  if (params.hasOverridesOrAttachments) return null;
  const last = params.priorMessages[params.priorMessages.length - 1];
  if (!last || last.role !== "user") return null;
  if (last.attachments?.length || last.quotes?.length) return null;
  return last.content.trim() === params.text.trim() ? last : null;
}

/** What is saved about a file, next to the message it was sent with. */
function toSavedAttachment(file: AttachedFile) {
  const { id, name, size, type, mimeType, storagePath, documentHash } = file;
  return { id, name, size, type, mimeType, storagePath, documentHash };
}

export async function executeChatRun(request: ChatRunExecutionRequest): Promise<void> {
  const {
    text,
    model,
    effort = "Medium",
    swarmMode,
    teamPresetId,
    priorMessagesOverride,
    priorVersions,
    attachments = [],
    quotes = [],
    ...context
  } = request;
  const {
    activeConversation,
    activeConversationId,
    conversations,
    docTitle,
    enabledSkills,
    isTemporaryChat,
    temporaryMessages,
    temporaryRunKey,
    user,
    chapters,
  } = context;
  let targetId =
    request.dispatchRunKey && !isTemporaryChat ? request.dispatchRunKey : activeConversationId;
  const existingTarget = conversations.find((conversation) => conversation.id === targetId);
  const isEmptyLocalDraft = Boolean(
    targetId && isDraftConversationId(targetId) && existingTarget?.messages.length === 0
  );
  const startsNewConversation = Boolean(
    !request.dispatchRunKey &&
    !isTemporaryChat &&
    (!targetId || !existingTarget || isEmptyLocalDraft)
  );
  if (startsNewConversation && !(targetId && isDraftConversationId(targetId))) {
    targetId = `draft:${crypto.randomUUID()}`;
  }
  let runKey = request.dispatchRunKey ?? (isTemporaryChat ? temporaryRunKey : targetId);
  if (!runKey) {
    runKey = `draft:${crypto.randomUUID()}`;
    targetId = runKey;
  }
  // Ask before anything is uploaded: with PII redaction on, images still go out as they are.
  const privacyHeaders = new Headers();
  const newPhotos = photosOf(attachments);
  if (!confirmUnredactedImages(privacyHeaders, newPhotos)) {
    chatRunUiStore.dispatch({ type: "restore_composer", prompt: text });
    return;
  }
  chatRunUiStore.dispatch({ type: "dismiss_diagram" });
  const ownerUserId = user?.uid ?? null;
  const controller = new AbortController();
  const startedAt = Date.now();
  const runStart = chatRunStore.startRun({
    runKey,
    conversationId: isTemporaryChat || isDraftConversationId(runKey) ? null : runKey,
    isTemporaryChat,
    ownerUserId,
    abortController: controller,
    startedAt,
  });
  if (!runStart.ok) {
    chatRunUiStore.dispatch({ type: "restore_composer", prompt: text });
    return;
  }
  chatRunStore.updateRun(runKey, (run) => ({
    ...run,
    thinkingProgress: getInitialChatProgress(),
    clarificationRequest: null,
    visualRepairStatus: null,
    imageUploadProgress: null,
    saveMessageWarning: null,
    isResponding: false,
  }));
  let requestProgress: LiveChatProgress = getInitialChatProgress();
  const generationStartMs = startedAt;
  chatRunStore.updateElapsed(runKey, startedAt + 1000);
  let gaveUpReason: string | null = null;
  let lostRunPointer: ResumableChatRunPointer | null = null;
  const giveUp = (reason: string) => {
    gaveUpReason = reason;
    controller.abort();
    // Nobody is waiting for this answer any more, so stop it spending the user's key.
    const run = chatRunStore.getRun(runKey);
    if (!run?.backendRunId) return;
    void cancelActiveRun({
      runId: run.backendRunId,
      steerToken: run.steerToken,
      ...(ownerUserId ? { expectedUserId: ownerUserId } : {}),
    });
  };
  const giveUpOnSilence = () =>
    giveUp("Sara didn't respond for over three minutes. Check your connection, then retry.");
  const wallClockTimeoutId = setTimeout(
    () => giveUp("This answer took too long. Retry, or choose a faster model."),
    MAX_RUN_WALL_CLOCK_MS
  );
  let requestTimeoutId = setTimeout(giveUpOnSilence, RUN_SILENCE_TIMEOUT_MS);
  const resetRequestTimeout = () => {
    clearTimeout(requestTimeoutId);
    requestTimeoutId = setTimeout(giveUpOnSilence, RUN_SILENCE_TIMEOUT_MS);
  };
  const stoppedForIdentityChange = () => {
    if (chatRunStore.isCurrentIdentity(ownerUserId)) return false;
    clearTimeout(requestTimeoutId);
    clearTimeout(wallClockTimeoutId);
    return true;
  };
  let pendingStreamMessageId: string | null = null;
  let streamedAssistantMessage: ChatMessage | null = null;
  let userMessageSavePromise: Promise<void> | null = null;
  let userMessageWasSaved = false;
  let flushPendingStreamText = () => {};
  let cancelPendingStreamText = () => {};

  try {
    if (import.meta.env.DEV) {
      performance.clearMarks("chat:send-click");
      performance.clearMarks("chat:user-message-rendered");
      performance.clearMarks("chat:conversation-created");
      performance.clearMarks("chat:stream-headers-received");
      performance.clearMarks("chat:first-token-rendered");
      performance.mark("chat:send-click");
    }
    chatRunUiStore.dispatch({ type: "clear_retry_error" });
    const priorMessages =
      priorMessagesOverride ??
      (isTemporaryChat ? temporaryMessages : existingTarget?.messages || []);
    const reusableUserMessage = findReusableUnansweredUserMessage({
      priorMessages,
      text,
      hasOverridesOrAttachments: Boolean(
        priorMessagesOverride ||
        startsNewConversation ||
        attachments.length > 0 ||
        quotes.length > 0
      ),
    });
    const reusingLastUserMessage = reusableUserMessage !== null;
    const userMessage: ChatMessage = reusableUserMessage ?? {
      id: `msg-u-${crypto.randomUUID()}`,
      role: "user",
      content: text,
      timestamp: new Date().toISOString(),
      ...(quotes.length > 0 ? { quotes } : {}),
      ...(attachments.length > 0 ? { attachments: filesForMessage(attachments) } : {}),
    };
    const optimisticAssistantMessage: ChatMessage = {
      id: `msg-a-${Date.now()}`,
      role: "assistant",
      content: "",
      timestamp: new Date().toISOString(),
      isStreaming: true,
      model,
      ...(priorVersions && priorVersions.length > 0
        ? {
            versions: priorVersions,
            activeVersionIndex: priorVersions.length - 1,
          }
        : {}),
    };
    pendingStreamMessageId = optimisticAssistantMessage.id;
    streamedAssistantMessage = optimisticAssistantMessage;
    const imageCount = newPhotos.filter((photo) => !photo.storagePath).length;
    if (imageCount > 0) {
      chatRunStore.updateRun(runKey, (run) => ({
        ...run,
        imageUploadProgress: { messageId: userMessage.id, total: imageCount, completed: 0 },
      }));
    }

    const isNewConversation = startsNewConversation;
    if (isTemporaryChat) {
      chatConversationStore.setTemporaryMessages((prev) => {
        const base = priorMessagesOverride ?? prev;
        return reusingLastUserMessage
          ? [...base, optimisticAssistantMessage]
          : [...base, userMessage, optimisticAssistantMessage];
      });
      if (import.meta.env.DEV) {
        requestAnimationFrame(() => performance.mark("chat:user-message-rendered"));
      }
    } else if (startsNewConversation) {
      const tempId = targetId;
      const inheritedProjectId = activeConversation?.projectId ?? null;
      const newConv: ChatConversation = {
        id: tempId,
        title: deriveInitialConversationTitle(text, 24),
        model,
        ...(inheritedProjectId ? { projectId: inheritedProjectId } : {}),
        messages: [...(priorMessagesOverride ?? []), userMessage, optimisticAssistantMessage],
      };
      // Optimistic update: make user message and thinking state immediately visible on screen (<16ms)
      chatConversationStore.setConversations((prev) => [
        newConv,
        ...prev.filter((c) => c.id !== tempId),
      ]);
      chatConversationStore.setActiveConversationId(tempId);
      if (import.meta.env.DEV) {
        requestAnimationFrame(() => performance.mark("chat:user-message-rendered"));
      }

      if (user) {
        let createdRealId: string | null = null;
        const createConnect = createBoundedConnectSignal(controller.signal, PERSISTENCE_TIMEOUT_MS);
        try {
          const created = await authenticatedChatFetch(
            "/api/conversations",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                title: deriveInitialConversationTitle(text, 200),
                model,
                ...(inheritedProjectId ? { projectId: inheritedProjectId } : {}),
              }),
              signal: createConnect.signal,
            },
            user.uid
          );
          createConnect.onError();
          if (created.ok) {
            const data = (await created.json()) as { conversation: { id: string } };
            createdRealId = data.conversation.id;
            if (import.meta.env.DEV) {
              performance.mark("chat:conversation-created");
            }
          } else {
            throw new Error("Failed to create conversation.");
          }
        } catch {
          createConnect.onError();
          if (stoppedForIdentityChange()) return;
          // Roll back the draft if the server could not create its persisted conversation.
          chatConversationStore.setConversations((prev) => prev.filter((c) => c.id !== tempId));
          chatConversationStore.setActiveConversationId((prev) => (prev === tempId ? "" : prev));
          chatRunUiStore.dispatch({ type: "restore_composer", prompt: text });
          return;
        }

        if (stoppedForIdentityChange()) return;

        if (createdRealId) {
          const realId = createdRealId;
          moveChatToolSelection(tempId, realId);
          if (activeConversationId !== tempId) moveChatToolSelection(activeConversationId, realId);
          // Before the chat opens under its new ID, because opening it loads its skills.
          await keepSkillsForSavedConversation(
            activeConversationId || "guest-chat",
            realId,
            enabledSkills,
            user.uid
          ).catch(() => {
            chatRunStore.updateRun(runKey, (run) => ({
              ...run,
              saveMessageWarning:
                "The skills you chose are used for this message, but could not be saved for this chat.",
            }));
          });
          if (stoppedForIdentityChange()) return;
          targetId = realId;
          chatRunStore.promoteDraft(runKey, realId);
          runKey = realId;
          // Swap temporary client ID to real server ID without losing messages or stream state
          chatConversationStore.setConversations((prev) =>
            prev.map((c) => (c.id === tempId ? { ...c, id: realId } : c))
          );
          chatConversationStore.setActiveConversationId((prev) =>
            prev === tempId ? realId : prev
          );
        }
      }
    } else {
      chatConversationStore.setConversations((prev) =>
        prev.map((conv) => {
          if (conv.id === targetId) {
            const baseMessages = priorMessagesOverride ?? conv.messages;
            const isFirst = baseMessages.length === 0;
            return {
              ...conv,
              model,
              title: isFirst ? deriveInitialConversationTitle(text, 24) : conv.title,
              messages: reusingLastUserMessage
                ? [...baseMessages, optimisticAssistantMessage]
                : [...baseMessages, userMessage, optimisticAssistantMessage],
            };
          }
          return conv;
        })
      );
      if (import.meta.env.DEV) {
        requestAnimationFrame(() => performance.mark("chat:user-message-rendered"));
      }
    }
    if (import.meta.env.DEV && !isNewConversation) {
      performance.mark("chat:conversation-created");
    }
    if (!reusingLastUserMessage && user && !isTemporaryChat && !isDraftConversationId(targetId)) {
      const currentTargetId = targetId;
      const currentClientId = userMessage.id;
      const savePayload = {
        id: currentClientId,
        role: "user" as const,
        content: text,
        ...(userMessage.attachments?.length
          ? {
              metadata: {
                attachments: userMessage.attachments.map(toSavedAttachment),
              },
            }
          : {}),
      };

      userMessageSavePromise = (async () => {
        if (stoppedForIdentityChange()) return;

        // Pre-existing empty conversation title update if needed
        if (
          !isNewConversation &&
          (!activeConversation || activeConversation.messages.length === 0)
        ) {
          const titleSignal = createBoundedIdentitySignal(ownerUserId, PERSISTENCE_TIMEOUT_MS);
          try {
            const titleResponse = await authenticatedChatFetch(
              `/api/conversations/${encodeURIComponent(currentTargetId)}`,
              {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ title: deriveInitialConversationTitle(text, 200) }),
                signal: titleSignal.signal,
              },
              user.uid
            );
            if (!titleResponse.ok) {
              chatRunStore.updateRun(runKey, (run) => ({
                ...run,
                saveMessageWarning:
                  "This chat's title could not be updated, but your message is still being sent.",
              }));
            }
          } catch (e) {
            if (!controller.signal.aborted) {
              chatRunStore.updateRun(runKey, (run) => ({
                ...run,
                saveMessageWarning:
                  "This chat's title could not be updated, but your message is still being sent.",
              }));
            }
            console.warn("Failed to update conversation title:", e);
          } finally {
            titleSignal.cleanup();
          }
        }

        const attemptSave = async () => {
          const saveSignal = createBoundedIdentitySignal(ownerUserId, PERSISTENCE_TIMEOUT_MS);
          try {
            const res = await authenticatedChatFetch(
              `/api/conversations/${encodeURIComponent(currentTargetId)}/messages`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(savePayload),
                signal: saveSignal.signal,
              },
              user.uid
            );
            if (!res.ok) {
              throw new Error(`Failed to save user message: HTTP ${res.status}`);
            }
            return res;
          } finally {
            saveSignal.cleanup();
          }
        };

        let res: Response | null = null;
        try {
          res = await attemptSave();
        } catch (err) {
          if (controller.signal.aborted || stoppedForIdentityChange()) return;
          console.warn("User message save failed, retrying in 1s...", err);
          await new Promise((resolve) => setTimeout(resolve, 1000));
          if (controller.signal.aborted || stoppedForIdentityChange()) return;
          try {
            res = await attemptSave();
          } catch (retryErr) {
            console.warn("User message save failed after retry:", retryErr);
            if (!stoppedForIdentityChange()) {
              chatRunStore.updateRun(runKey, (run) => ({
                ...run,
                saveMessageWarning: "User message could not be saved to conversation history.",
              }));
            }
            return;
          }
        }

        if (res && res.ok && !stoppedForIdentityChange()) {
          userMessageWasSaved = true;
          try {
            const savedData = (await res.json()) as {
              message?: { id?: string };
            };
            if (stoppedForIdentityChange()) return;
            const savedId = savedData.message?.id;
            if (savedId) {
              chatRunStore.updateRun(runKey, (run) => ({
                ...run,
                imageUploadProgress:
                  run.imageUploadProgress?.messageId === currentClientId
                    ? { ...run.imageUploadProgress, messageId: savedId }
                    : run.imageUploadProgress,
              }));
              userMessage.id = savedId;
              chatConversationStore.setConversations((prev) =>
                prev.map((conv) =>
                  conv.id === currentTargetId
                    ? {
                        ...conv,
                        messages: conv.messages.map((m) =>
                          m.id === currentClientId
                            ? { ...m, id: savedId, renderKey: m.renderKey ?? m.id }
                            : m
                        ),
                      }
                    : conv
                )
              );
            }
          } catch (e) {
            console.warn("Error parsing saved message response:", e);
          }
        }
      })();
      const pendingUserMessageSave = {
        conversationId: currentTargetId,
        persistedId: userMessageSavePromise.then(() =>
          userMessageWasSaved ? userMessage.id : null
        ),
      };
      pendingUserMessageSaves.set(currentClientId, pendingUserMessageSave);
      if (pendingUserMessageSaves.size > 100) {
        const oldestPendingSaveId = pendingUserMessageSaves.keys().next().value;
        if (oldestPendingSaveId) {
          pendingUserMessageSaves.delete(oldestPendingSaveId);
        }
      }
    }

    // Resolve BYOK credentials for the selected model
    const providerConfig = getProviderChatRequestConfig(model, user?.uid ?? null);
    const { providerName, modelName } = providerConfig;

    const isSavedChat = Boolean(
      user && !isTemporaryChat && targetId && !isDraftConversationId(targetId)
    );
    const sentMessages = reusingLastUserMessage
      ? priorMessages
      : [...stripSupersededTrailingUserMessages(priorMessages), userMessage];
    const files = sentMessages.flatMap((message) => message.attachments ?? []);
    rememberText(attachments);

    const uploads = new Map<string, { mimeType: string; storagePath: string }>();
    let lastSave = Promise.resolve();
    /** Saves with the message where its files are. One save at a time, each with all that is known. */
    const saveUploads = (warning: string) => {
      lastSave = lastSave.then(async () => {
        if (!isSavedChat || !user || !userMessageSavePromise) return;
        await awaitBounded(userMessageSavePromise, PERSISTENCE_TIMEOUT_MS);
        if (!userMessageWasSaved) return;
        const withUploads = (userMessage.attachments ?? []).map((file) => {
          const upload = uploads.get(file.id ?? "");
          // The photo can be loaded from there now, so its data needn't stay in memory.
          return upload ? { ...file, ...upload, base64Data: undefined } : file;
        });
        const saveSignal = createBoundedIdentitySignal(ownerUserId, PERSISTENCE_TIMEOUT_MS);
        const isSaved = await authenticatedChatFetch(
          `/api/conversations/${encodeURIComponent(targetId)}/messages/${encodeURIComponent(userMessage.id)}/attachments`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ attachments: withUploads.map(toSavedAttachment) }),
            signal: saveSignal.signal,
          },
          user.uid
        ).then(
          (saveResponse) => saveResponse.ok,
          () => false
        );
        saveSignal.cleanup();
        if (!chatRunStore.isCurrentIdentity(ownerUserId)) return;
        if (!isSaved) {
          chatRunStore.updateRun(runKey, (run) => ({ ...run, saveMessageWarning: warning }));
          return;
        }
        chatConversationStore.setConversations((previous) =>
          previous.map((conversation) =>
            conversation.id === targetId
              ? {
                  ...conversation,
                  messages: conversation.messages.map((message) =>
                    message.id === userMessage.id
                      ? { ...message, attachments: withUploads }
                      : message
                  ),
                }
              : conversation
          )
        );
      });
      return lastSave;
    };

    const uploadPhoto = async (photo: AttachedFile) => {
      const mimeType = photo.mimeType || photo.type || "image/jpeg";
      if (photo.storagePath) return { name: photo.name, mimeType, storagePath: photo.storagePath };
      const [image] = chatImageAttachments([{ ...photo, id: photo.id ?? "" }]);
      const storagePath = await uploadBlobForProcessing(
        base64ToBlob(image!.base64Data, image!.mimeType),
        photo.name || "chat-image",
        "image",
        user?.uid,
        controller.signal
      );
      return { name: photo.name, mimeType: image!.mimeType, storagePath };
    };
    const oldPhotos = earlierPhotos(
      priorMessages.flatMap((message) => message.attachments ?? []),
      model,
      newPhotos.length
    ).filter(mayBeSent);
    confirmUnredactedImages(privacyHeaders, oldPhotos);

    const storeSignal = createBoundedConnectSignal(controller.signal, TEXT_STORE_TIMEOUT_MS);
    const [newImages, oldImages, storedDocuments] = await Promise.all([
      Promise.all(
        newPhotos.map(async (photo) => {
          const image = await uploadPhoto(photo);
          if (!photo.storagePath) {
            uploads.set(photo.id ?? "", image);
            chatRunStore.updateRun(runKey, (run) => ({
              ...run,
              imageUploadProgress: run.imageUploadProgress
                ? { ...run.imageUploadProgress, completed: uploads.size }
                : null,
            }));
          }
          return image;
        })
      ),
      Promise.all(
        oldPhotos.map(async (photo) => ({ ...(await uploadPhoto(photo)), isEarlier: true }))
      ),
      isSavedChat && user ? storeText(files, user.uid, storeSignal.signal) : [],
    ]);
    storeSignal.onError();
    if (controller.signal.aborted) throw new DOMException("Upload cancelled", "AbortError");
    if (!chatRunStore.isCurrentIdentity(ownerUserId)) return;

    // The server deletes photos after the answer that no saved message has.
    if (uploads.size > 0) {
      await saveUploads("Your images were sent, but couldn’t be saved to this message’s history.");
    }
    if (isSavedChat && user) {
      const uploadPdfs = async () => {
        const pdfs = attachments.filter(
          (file) => file.previewUrl && !file.storagePath && isPdfFile(file)
        );
        const uploadSignal = createBoundedIdentitySignal(ownerUserId, PDF_UPLOAD_TIMEOUT_MS);
        await Promise.all(
          pdfs.map(async (pdf) => {
            try {
              const blob = await (await fetch(pdf.previewUrl!)).blob();
              const storagePath = await uploadBlobForProcessing(
                blob,
                pdf.name || "document.pdf",
                "pdf",
                user.uid,
                uploadSignal.signal
              );
              uploads.set(pdf.id, { mimeType: "application/pdf", storagePath });
            } catch {
              // The answer needs only the text. The file itself is for opening it again later.
            }
          })
        );
        uploadSignal.cleanup();
        if (pdfs.some((pdf) => uploads.has(pdf.id))) {
          await saveUploads("Your PDF was sent, but couldn’t be saved to this message’s history.");
        }
      };
      void uploadPdfs();
      for (const documentId of storedDocuments) {
        void embedStoredDocument(documentId, user.uid).then((status) => {
          const linked = getLinkedDocument(user.uid, targetId);
          if (status?.mode !== "hybrid" || linked?.documentId !== documentId) return;
          linkDocumentToThread(user.uid, targetId, { ...linked, hybridRagIndexed: true });
        });
      }
    }
    const isGoalDirective =
      request.goal?.status === "active" ||
      text.startsWith(
        "Run autonomously and verify each step until this goal is completely finished:"
      );
    const isTeamworkDirective = text.startsWith(
      "Coordinate a multi-agent team to divide and verify this task in parallel:"
    );
    const isGrillMeDirective =
      Boolean(request.grillMeMode) ||
      /^\/grill-me(?:\s|$)/i.test(text.trim()) ||
      text.startsWith(
        "Interview me with focused questions to align on requirements and edge cases before planning:"
      );
    const isLearnDirective =
      Boolean(request.learnMode) ||
      /^\/learn(?:\s|$)/i.test(text.trim()) ||
      text.startsWith("Save this correction or setup as reusable guidance for future tasks:");
    const isReviewDirective =
      Boolean(request.reviewMode) ||
      /^\/review(?:\s|$)/i.test(text.trim()) ||
      text.startsWith(
        "Review the recent changes for bugs, edge cases, security issues, and code quality:"
      );
    const isPlanDirective =
      text.startsWith(
        "Create a step-by-step plan with checkpoints and wait for approval before executing:"
      ) ||
      isGrillMeDirective ||
      isReviewDirective ||
      text.startsWith("Summarize and inspect all recent file changes and patches:");
    const isBoostDirective =
      Boolean(request.boostMode) ||
      /^\/boost(?:\s|$)/i.test(text.trim()) ||
      text.startsWith(
        "Think deeply, plan strategically, and rigorously verify every step before concluding:"
      );
    const isBrowserDirective =
      Boolean(request.browserMode) ||
      /^\/browser?(?:\s|$)/i.test(text.trim()) ||
      text.startsWith("Use web/browser tools to complete this task:");
    const isBrowserOrBoostDirective = isBrowserDirective || isBoostDirective;
    const effectiveSwarmMode = isTeamworkDirective
      ? "swarm"
      : isPlanDirective
        ? "plan"
        : isGoalDirective || isBrowserOrBoostDirective
          ? swarmMode === "plan" || swarmMode === "off"
            ? "auto"
            : swarmMode
          : swarmMode;
    const effectiveEffort =
      (isGoalDirective || isBoostDirective) &&
      (effort === "Low" || effort === "Medium" || !effort)
        ? "High"
        : effort;
    const requestMessages = buildRequestMessages(sentMessages);
    const body = JSON.stringify({
      // The server only knows the chats it has saved.
      ...(targetId && !isTemporaryChat && !isDraftConversationId(targetId)
        ? { conversationId: targetId }
        : {}),
      messages: requestMessages,
      context: {
        docTitle,
        ...(() => {
          const linkedDoc =
            !isTemporaryChat && targetId
              ? getLinkedDocument(ownerUserId || "guest", targetId)
              : null;
          const activePdf = [...attachments].reverse().find(isPdfFile);
          const resolvedDocumentId =
            linkedDoc?.documentId ||
            normalizeChapterDocumentId(
              activePdf?.documentHash || activePdf?.storagePath || activePdf?.id || activePdf?.name
            );
          return resolvedDocumentId ? { documentId: resolvedDocumentId } : {};
        })(),
        projectFiles: textToSend(
          files,
          isSavedChat ? ownerUserId : null,
          MAX_REQUEST_BYTES - requestBytes(JSON.stringify(requestMessages))
        ),
        chapters: chapters.slice(0, 20).map((chapter) => ({
          title: chapter.merchant || `Chapter ${chapter.row}`,
          summary: chapter.category || "",
          pageRange: `Page ${chapter.printed_total || 1}`,
        })),
      },
      ...(newImages.length + oldImages.length > 0 ? { images: [...newImages, ...oldImages] } : {}),
      model,
      ...providerConfig.customModelFields,
      effort: effectiveEffort,
      ...(effectiveSwarmMode ? { swarmMode: effectiveSwarmMode } : {}),
      ...(request.sideQuestion ? { sideQuestion: true } : {}),
      ...(request.sideParentConversationId
        ? { chatMode: "side" as const, sideParentConversationId: request.sideParentConversationId }
        : {}),
      ...(request.sideExchanges?.length ? { sideExchanges: request.sideExchanges } : {}),
      ...(request.questionAnswer ? { questionAnswer: request.questionAnswer } : {}),
      ...(request.practiceAttempt ? { practiceAttempt: request.practiceAttempt } : {}),
      ...(request.roadmapAnchor ? { roadmapAnchor: request.roadmapAnchor } : {}),
      ...(request.chatMode ? { chatMode: request.chatMode } : {}),
      ...(isGoalDirective ? { goalMode: true } : {}),
      ...(isGrillMeDirective ? { grillMeMode: true } : {}),
      ...(isLearnDirective ? { learnMode: true } : {}),
      ...(isReviewDirective ? { reviewMode: true } : {}),
      ...(isBoostDirective ? { boostMode: true } : {}),
      ...(isBrowserDirective ? { browserMode: true } : {}),
      ...(request.goal?.status === "active" ? { goal: request.goal } : {}),
      ...(teamPresetId ? { teamPresetId } : {}),
      packageSkillIds: enabledSkills.map((skill) => skill.id),
      ...chatToolSelectionRequestFields(targetId, activeConversationId),
    });
    const backendRunId = crypto.randomUUID();
    const steerToken = crypto.randomUUID();
    chatRunStore.updateRun(runKey, (run) => ({
      ...run,
      backendRunId,
      steerToken,
    }));
    const requestHeaders = new Headers(providerConfig.headers);
    requestHeaders.set("X-Chat-Run-Id", backendRunId);
    requestHeaders.set("X-Chat-Run-Token", steerToken);
    requestHeaders.set(
      "X-Sara-Permission-Mode",
      isGoalDirective ? "auto" : (request.sandboxPolicy ?? "ask")
    );
    if (loadPrivacyPreferences().redactPiiBeforeProvider) {
      requestHeaders.set("X-Sara-Redact-Pii", "1");
    }
    privacyHeaders.forEach((value, name) => requestHeaders.set(name, value));
    const requestInit = {
      method: "POST",
      headers: requestHeaders,
      signal: controller.signal,
      body,
    };
    const TRANSIENT_STATUSES = new Set([502, 503, 504]);
    const MAX_STREAM_RETRIES = 2;
    const sleepWithAbort = (ms: number, signal: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        if (signal.aborted) {
          reject(new DOMException("Aborted", "AbortError"));
          return;
        }
        const onAbort = () => {
          window.clearTimeout(timer);
          reject(new DOMException("Aborted", "AbortError"));
        };
        const timer = window.setTimeout(() => {
          signal.removeEventListener("abort", onAbort);
          resolve();
        }, ms);
        signal.addEventListener("abort", onAbort, { once: true });
      });

    let response!: Response;
    for (let attempt = 0; attempt <= MAX_STREAM_RETRIES; attempt += 1) {
      try {
        // The server sends SSE headers before any model work, so a request that
        // has no response after STREAM_FIRST_RESPONSE_TIMEOUT_MS is hung: fail it
        // with a clear message instead of leaving the spinner up for minutes.
        response = await fetchWithBoundedConnectTimeout(
          (signal) =>
            user
              ? authenticatedChatFetch("/api/chat/stream", { ...requestInit, signal }, user.uid)
              : fetch("/api/chat/stream", { ...requestInit, signal }),
          controller.signal,
          STREAM_FIRST_RESPONSE_TIMEOUT_MS
        ).catch((error: unknown) => {
          if (error instanceof Error && error.message === RECONNECT_TIMEOUT_MESSAGE) {
            throw new StreamFirstResponseTimeoutError();
          }
          throw error;
        });
        if (
          TRANSIENT_STATUSES.has(response.status) &&
          attempt < MAX_STREAM_RETRIES &&
          !controller.signal.aborted
        ) {
          const delayMs = 2000 * (attempt + 1);
          const statusMsg = `Upstream temporarily unavailable (${response.status}).`;
          chatRunStore.setRetry(runKey, {
            attempt: attempt + 1,
            message: statusMsg,
            nextAt: Date.now() + delayMs,
          });
          await sleepWithAbort(delayMs, controller.signal);
          chatRunStore.setRetry(runKey, null);
          continue;
        }
        break;
      } catch (fetchErr: unknown) {
        if (fetchErr instanceof Error && fetchErr.name === "AbortError") {
          throw fetchErr;
        }
        // Re-sending the POST could start a second run on a server that is still
        // working on the first, so a hung request is reported, not retried.
        if (fetchErr instanceof StreamFirstResponseTimeoutError) {
          throw fetchErr;
        }
        if (attempt < MAX_STREAM_RETRIES && !controller.signal.aborted) {
          const delayMs = 2000 * (attempt + 1);
          const errMsg =
            fetchErr instanceof Error ? fetchErr.message : "Network connection interrupted.";
          chatRunStore.setRetry(runKey, {
            attempt: attempt + 1,
            message: errMsg,
            nextAt: Date.now() + delayMs,
          });
          await sleepWithAbort(delayMs, controller.signal);
          chatRunStore.setRetry(runKey, null);
          continue;
        }
        throw fetchErr;
      }
    }
    chatRunStore.setRetry(runKey, null);
    if (import.meta.env.DEV) {
      performance.mark("chat:stream-headers-received");
    }
    if (!chatRunStore.isCurrentIdentity(ownerUserId)) return;
    if (response.ok) {
      const msgId = optimisticAssistantMessage.id;
      pendingStreamMessageId = msgId;
      let assistantMessage = optimisticAssistantMessage;
      streamedAssistantMessage = assistantMessage;
      const updateAssistant = (patch: Partial<ChatMessage>) => {
        if (!chatRunStore.isCurrentIdentity(ownerUserId)) return;
        assistantMessage = { ...assistantMessage, ...patch };
        streamedAssistantMessage = assistantMessage;
        if (isTemporaryChat)
          chatConversationStore.setTemporaryMessages((prev) =>
            prev.map((m) => (m.id === msgId ? assistantMessage : m))
          );
        else
          chatConversationStore.setConversations((prev) =>
            prev.map((conv) =>
              conv.id === targetId
                ? {
                    ...conv,
                    messages: conv.messages.map((m) => (m.id === msgId ? assistantMessage : m)),
                  }
                : conv
            )
          );
      };
      const progressBatcher = createStreamProgressBatcher((nextProgress) => {
        if (!chatRunStore.isCurrentIdentity(ownerUserId)) return;
        chatRunStore.updateProgress(runKey, nextProgress);
      });
      const textBatcher = createStreamTextBatcher((chunk) => {
        if (!chatRunStore.isCurrentIdentity(ownerUserId)) return;
        chatRunStore.appendContent(runKey, chunk);
      });
      flushPendingStreamText = textBatcher.flush;
      cancelPendingStreamText = () => {
        textBatcher.cancel();
        progressBatcher.cancel();
      };
      const queueStreamText = textBatcher.queue;
      let firstTokenAt: number | null = null;
      let clarificationReceived = false;
      let clarificationRequestCaptured: ChatClarificationRequest | null = null;
      let permissionReceived = false;
      let streamUsage: TokenUsage | undefined;
      let streamExecutionTrace: ChatExecutionTrace | undefined;
      let streamModeMetadata: ChatModeMetadata = {};
      let streamSources: ChatSource[] = [];
      const streamReasoning = "";
      let lastEventId = "0";
      let runEnded = false;
      const handleDelta = (delta: string) => {
        if (!delta || !chatRunStore.isCurrentIdentity(ownerUserId)) return;
        if (firstTokenAt === null) {
          firstTokenAt = Date.now();
          if (import.meta.env.DEV) {
            requestAnimationFrame(() => {
              performance.mark("chat:first-token-rendered");
              printDevTimingReport();
            });
          }
          const elapsedThinking = Math.max(1, Math.ceil((firstTokenAt - generationStartMs) / 1000));
          chatRunStore.updateRun(runKey, (run) => ({
            ...run,
            elapsedSeconds: elapsedThinking,
            isResponding: true,
          }));
          updateAssistant({ thinkingTime: `${elapsedThinking}s` });
          queueStreamText(delta, true);
          return;
        }
        queueStreamText(delta);
      };
      const handleStreamEvent = (event: { type: string; data: Record<string, unknown> }) => {
        resetRequestTimeout();
        if (!chatRunStore.isCurrentIdentity(ownerUserId)) return;
        if (event.type === "error") {
          runEnded = true;
          return;
        }
        if (event.type === "ai-sdk-ui" && event.data.type === "reset-step") {
          textBatcher.cancel();
          const nextContent = typeof event.data.content === "string" ? event.data.content : "";
          chatRunStore.updateRun(runKey, (run) => ({ ...run, streamingContent: nextContent }));
          updateAssistant({ content: nextContent });
          return;
        }
        if (event.type === "done") {
          runEnded = true;
          progressBatcher.cancel();
          streamUsage = parseTokenUsage(event.data.usage) ?? streamUsage;
          streamExecutionTrace =
            parseExecutionTrace(event.data.executionTrace) ?? streamExecutionTrace;
          streamModeMetadata = {
            ...streamModeMetadata,
            ...parseChatModeMetadata(event.data),
          };
          if (Array.isArray(event.data.sources)) {
            streamSources = parseStreamSources(event.data.sources);
          }
          requestProgress =
            applyChatProgressEvent(requestProgress, {
              type: "done",
              swarmState: event.data.swarmState,
            }) ?? requestProgress;
          if (requestProgress.mode === "swarm") {
            chatRunStore.updateRun(runKey, (run) => ({
              ...run,
              thinkingProgress: requestProgress,
            }));
          }
          return;
        }
        if (event.type !== "progress") return;
        const repairStatus = extractVisualRepairStatus(event);
        if (repairStatus) {
          chatRunStore.updateRun(runKey, (run) => ({
            ...run,
            visualRepairStatus: repairStatus,
          }));
        }
        const clarification = parseChatClarificationRequest(event.data);
        if (clarification) {
          progressBatcher.cancel();
          clarificationReceived = true;
          clarificationRequestCaptured = clarification;
          const preservedTaskProgress = retainTaskProgressOnPause(requestProgress);
          // The question replaces the live status, but the steps before it stay in the answer.
          updateAssistant(finishedActivities(requestProgress));
          chatRunStore.updateRun(runKey, (run) => ({
            ...run,
            clarificationRequest: clarification,
            permissionRequest: null,
            thinkingProgress: preservedTaskProgress,
            visualRepairStatus: null,
            isResponding: true,
          }));
          return;
        }
        const permission = parseChatPermissionRequest(event.data);
        if (permission) {
          progressBatcher.cancel();
          permissionReceived = true;
          const preservedProgress = retainProgressOnPermissionPause(requestProgress);
          requestProgress = preservedProgress ?? requestProgress;
          chatRunStore.updateRun(runKey, (run) => ({
            ...run,
            permissionRequest: permission,
            thinkingProgress: preservedProgress,
            visualRepairStatus: null,
            // A live swarm keeps working while one agent waits, so its panel must not
            // collapse as if Sara had started answering.
            isResponding: preservedProgress?.mode === "swarm" ? run.isResponding : true,
          }));
          return;
        }
        requestProgress = applyChatProgressEvent(requestProgress, event.data) ?? requestProgress;
        progressBatcher.schedule(requestProgress);
        if (event.data.kind === "note") {
          // Shown in its place in the answer before it stops waiting below it.
          progressBatcher.flush();
          chatRunStore.markNoteRead(runKey, String(event.data.delta ?? ""));
        }
      };

      const resumePointerSaver = createThrottledResumableChatRunSaver();
      let activeResponse = response;
      let finalResponseContent = "";
      let connectionWasLive = false;
      for (let resumeAttempt = 0; resumeAttempt <= MAX_RECONNECT_ATTEMPTS; resumeAttempt += 1) {
        try {
          finalResponseContent = await consumeChatStream(
            activeResponse,
            handleDelta,
            handleStreamEvent,
            {
              onEventId: (id) => {
                lastEventId = id;
                if (!isTemporaryChat && targetId) {
                  resumePointerSaver.schedule({
                    runId: backendRunId,
                    steerToken,
                    lastEventId: id,
                    conversationId: targetId,
                    startedAt,
                  });
                }
              },
              onEventActivity: () => {
                connectionWasLive = true;
                resetRequestTimeout();
              },
              idleTimeoutMs: STREAM_EVENT_IDLE_TIMEOUT_MS,
              eventIdleTimeoutMs: STREAM_EVENT_IDLE_TIMEOUT_MS,
              initialContent:
                (chatRunStore.getRun(runKey)?.streamingContent || assistantMessage.content) +
                textBatcher.getPending(),
              signal: controller.signal,
            }
          );
          chatRunStore.setRetry(runKey, null);
          break;
        } catch (streamErr: unknown) {
          resumePointerSaver.flush();
          // Limits reconnects in a row, not over a whole run: a long answer on a flaky network,
          // or behind a proxy that caps connection time, may need many.
          if (connectionWasLive) resumeAttempt = 0;
          connectionWasLive = false;
          const isAbort = streamErr instanceof Error && streamErr.name === "AbortError";
          const connectionLost =
            !isAbort &&
            !runEnded &&
            !controller.signal.aborted &&
            chatRunStore.isCurrentIdentity(ownerUserId);
          if (!connectionLost) throw streamErr;
          // The server is still writing this answer. Unless a reconnect gets through, leave a
          // pointer behind so reopening the chat can collect it.
          if (user && !isTemporaryChat && !isDraftConversationId(targetId)) {
            lostRunPointer = {
              runId: backendRunId,
              steerToken,
              lastEventId,
              conversationId: targetId,
              startedAt,
              failedMessageId: msgId,
            };
          }
          if (resumeAttempt >= MAX_RECONNECT_ATTEMPTS) throw new StreamEndedEarlyError();
          const resumeUrl = `/api/chat/runs/${encodeURIComponent(backendRunId)}/events`;
          const { response: resumedResponse, nextAttempt } = await attemptReconnectStream({
            startAttempt: resumeAttempt,
            maxAttempts: MAX_RECONNECT_ATTEMPTS,
            signal: controller.signal,
            isCurrentIdentity: () => chatRunStore.isCurrentIdentity(ownerUserId),
            onRetryState: (retry) => chatRunStore.setRetry(runKey, retry),
            originalError: new StreamEndedEarlyError(),
            fetchAttempt: (attemptSignal) => {
              const resumeInit: RequestInit = {
                method: "GET",
                headers: new Headers({
                  "Last-Event-ID": lastEventId,
                  "X-Chat-Run-Token": steerToken,
                }),
                signal: attemptSignal,
              };
              return user
                ? authenticatedChatFetch(resumeUrl, resumeInit, user.uid)
                : fetch(resumeUrl, resumeInit);
            },
          });
          lostRunPointer = null;
          resumeAttempt = nextAttempt;
          if (lastEventId === "0") {
            textBatcher.cancel();
            chatRunStore.updateRun(runKey, (run) => ({ ...run, streamingContent: "" }));
            updateAssistant({ content: "" });
          }
          activeResponse = resumedResponse;
        }
      }
      flushPendingStreamText();
      progressBatcher.cancel();
      const streamedText = chatRunStore.getRun(runKey)?.streamingContent ?? "";
      const resolvedResponseContent = clarificationReceived
        ? resolveClarificationAssistantContent(finalResponseContent, clarificationRequestCaptured)
        : finalResponseContent;
      if (resolvedResponseContent !== assistantMessage.content) {
        updateAssistant({ content: resolvedResponseContent });
      }
      if (!chatRunStore.isCurrentIdentity(ownerUserId)) return;
      if (
        !clarificationReceived &&
        permissionReceived &&
        !resolvedResponseContent.trim() &&
        requestProgress.mode !== "tasks"
      ) {
        pendingStreamMessageId = null;
        if (isTemporaryChat) {
          chatConversationStore.setTemporaryMessages((prev) =>
            prev.filter((message) => message.id !== msgId)
          );
        } else {
          chatConversationStore.setConversations((prev) =>
            prev.map((conversation) =>
              conversation.id === targetId
                ? {
                    ...conversation,
                    messages: conversation.messages.filter((message) => message.id !== msgId),
                  }
                : conversation
            )
          );
        }
        chatRunStore.updateRun(runKey, (run) => ({ ...run, isResponding: false }));
        const snapshot = chatConversationStore.getSnapshot();
        const viewedRunKey = snapshot.isTemporaryChat
          ? snapshot.temporaryRunKey
          : snapshot.activeConversationId;
        chatRunStore.completeRun(runKey, viewedRunKey);
        if (userMessageSavePromise) {
          await awaitBounded(userMessageSavePromise, PERSISTENCE_TIMEOUT_MS);
        }
        return;
      }
      const isUnexpectedEmptyResponse =
        !clarificationReceived &&
        !permissionReceived &&
        !resolvedResponseContent.trim() &&
        requestProgress.mode !== "tasks" &&
        requestProgress.mode !== "swarm" &&
        Object.keys(streamModeMetadata).length === 0;
      if (isUnexpectedEmptyResponse) {
        const emptyFallback =
          "The model returned an empty response. Retry, or switch models if this keeps happening.";
        updateAssistant({
          content: emptyFallback,
          isStreaming: false,
          generationStatus: "error",
          timestamp: new Date().toISOString(),
          model,
        });
        pendingStreamMessageId = null;
        chatRunStore.updateRun(runKey, (run) => ({ ...run, isResponding: false }));
        const snapshot = chatConversationStore.getSnapshot();
        const viewedRunKey = snapshot.isTemporaryChat
          ? snapshot.temporaryRunKey
          : snapshot.activeConversationId;
        chatRunStore.failRun(runKey, emptyFallback);
        if (userMessageSavePromise) {
          await awaitBounded(userMessageSavePromise, PERSISTENCE_TIMEOUT_MS);
        }
        void viewedRunKey;
        return;
      }
      const elapsedThinking = firstTokenAt
        ? Math.max(1, Math.ceil((firstTokenAt - generationStartMs) / 1000))
        : Math.max(1, Math.ceil((Date.now() - generationStartMs) / 1000));
      const totalElapsedSec = Math.max(0.25, (Date.now() - generationStartMs) / 1000);
      const outputTokens = streamUsage?.outputTokens;
      const tokensPerSecond =
        typeof outputTokens === "number" && outputTokens > 0
          ? Math.round(outputTokens / totalElapsedSec)
          : undefined;
      const completedMeta: Partial<ChatMessage> = {
        isStreaming: false,
        timestamp: new Date().toISOString(),
        thinkingTime: `${elapsedThinking}s`,
        model,
        ...(tokensPerSecond ? { tokensPerSecond } : {}),
        ...(streamSources.length > 0 ? { sources: streamSources } : {}),
        ...(streamReasoning ? { reasoning: streamReasoning } : {}),
        ...(streamUsage ? { usage: streamUsage } : {}),
        ...(streamExecutionTrace ? { executionTrace: streamExecutionTrace } : {}),
        ...streamModeMetadata,
        ...planOf(requestProgress),
        ...(requestProgress.mode === "swarm" ? { swarmState: requestProgress.swarm } : {}),
        ...finishedActivities(requestProgress, streamedText, resolvedResponseContent),
      };
      const withVersions = attachRegeneratedVersions(
        { ...assistantMessage, ...completedMeta },
        priorVersions,
        model
      );
      updateAssistant({
        ...completedMeta,
        ...(withVersions.versions ? { versions: withVersions.versions } : {}),
        ...(typeof withVersions.activeVersionIndex === "number"
          ? { activeVersionIndex: withVersions.activeVersionIndex }
          : {}),
      });
      pendingStreamMessageId = null;
      chatRunStore.updateRun(runKey, (run) => ({ ...run, isResponding: false }));
      const snapshot = chatConversationStore.getSnapshot();
      const viewedRunKey = snapshot.isTemporaryChat
        ? snapshot.temporaryRunKey
        : snapshot.activeConversationId;
      chatRunStore.completeRun(runKey, viewedRunKey);
      if (userMessageSavePromise) {
        await awaitBounded(userMessageSavePromise, PERSISTENCE_TIMEOUT_MS);
      }
      if (
        user &&
        !isTemporaryChat &&
        !isDraftConversationId(targetId) &&
        textToSave(assistantMessage)
      ) {
        const saved = await persistAssistantCompletion({
          conversationId: targetId,
          userUid: user.uid,
          ownerUserId,
          runId: backendRunId,
          localMessageId: msgId,
          message: assistantMessage,
          fallbackModel: model,
        });
        if (!saved && chatRunStore.isCurrentIdentity(ownerUserId)) {
          chatRunStore.setSaveMessageWarning(runKey, UNSAVED_REPLY_WARNING);
        }
      }
    } else {
      const errData = await response.json().catch(() => ({}));
      if (!chatRunStore.isCurrentIdentity(ownerUserId)) return;
      if (
        response.status === 401 &&
        typeof errData.error === "string" &&
        errData.error.startsWith("MISSING_API_KEY:")
      ) {
        // No made-up answer: the chat offers what can be done below the question.
        const withoutAnswer = (messages: readonly ChatMessage[]) =>
          messages.filter(({ id }) => id !== optimisticAssistantMessage.id);
        if (isTemporaryChat) chatConversationStore.setTemporaryMessages(withoutAnswer);
        else {
          chatConversationStore.setConversations((prev) =>
            prev.map((conv) =>
              conv.id === targetId ? { ...conv, messages: withoutAnswer(conv.messages) } : conv
            )
          );
        }
        chatRunStore.updateRun(runKey, (run) => ({ ...run, modelWithoutKey: model }));
        if (user) void fetchAccountProviders(user.uid);
        pendingStreamMessageId = null;
        const { temporaryRunKey: temporaryKey, activeConversationId: activeId } =
          chatConversationStore.getSnapshot();
        chatRunStore.completeRun(runKey, isTemporaryChat ? temporaryKey : activeId);
        return;
      }
      const validationDetails = Array.isArray(errData.details)
        ? errData.details
            .map((detail: { path?: unknown; message?: unknown }) =>
              [detail.path, detail.message].filter(Boolean).join(": ")
            )
            .filter(Boolean)
            .join("; ")
        : "";
      throw new Error(
        [formatChatRequestError(errData, response.status), validationDetails]
          .filter(Boolean)
          .join("\n")
      );
    }
  } catch (error: unknown) {
    if (!chatRunStore.isCurrentIdentity(ownerUserId)) return;
    flushPendingStreamText();
    const streamedSoFar = chatRunStore.getRun(runKey)?.streamingContent;
    if (
      streamedAssistantMessage &&
      streamedSoFar &&
      streamedSoFar !== streamedAssistantMessage.content
    ) {
      streamedAssistantMessage = { ...streamedAssistantMessage, content: streamedSoFar };
    }
    chatRunStore.updateRun(runKey, (run) => ({ ...run, clarificationRequest: null }));
    const elapsedSeconds = Math.max(1, Math.ceil((Date.now() - generationStartMs) / 1000));
    if (chatRunStore.getRun(runKey)?.status === "stopped") {
      if (streamedAssistantMessage) {
        if (!streamedAssistantMessage.content.trim() && requestProgress.mode !== "swarm") {
          if (isTemporaryChat) {
            chatConversationStore.setTemporaryMessages((previous) =>
              previous.filter((message) => message.id !== streamedAssistantMessage?.id)
            );
          } else {
            chatConversationStore.setConversations((previous) =>
              previous.map((conversation) =>
                conversation.id === targetId
                  ? {
                      ...conversation,
                      messages: conversation.messages.filter(
                        (message) => message.id !== streamedAssistantMessage?.id
                      ),
                    }
                  : conversation
              )
            );
          }
          return;
        }
        const stoppedMessage: ChatMessage = {
          ...streamedAssistantMessage,
          isStreaming: false,
          timestamp: new Date().toISOString(),
          generationStatus: "stopped",
          thinkingTime: streamedAssistantMessage.thinkingTime ?? `${elapsedSeconds}s`,
          ...unfinishedWork(requestProgress, "cancelled"),
          retryPayload: {
            prompt: text,
            model,
            effort,
            attachments,
            ...(swarmMode ? { swarmMode } : {}),
          },
        };
        if (isTemporaryChat) {
          chatConversationStore.setTemporaryMessages((prev) =>
            prev.map((message) => (message.id === stoppedMessage.id ? stoppedMessage : message))
          );
        } else {
          chatConversationStore.setConversations((prev) =>
            prev.map((conversation) =>
              conversation.id === targetId
                ? {
                    ...conversation,
                    messages: conversation.messages.map((message) =>
                      message.id === stoppedMessage.id ? stoppedMessage : message
                    ),
                  }
                : conversation
            )
          );
          if (user && !isDraftConversationId(targetId) && stoppedMessage.content) {
            const persistStopped = async () => {
              if (userMessageSavePromise) {
                await awaitBounded(userMessageSavePromise, PERSISTENCE_TIMEOUT_MS);
              }
              const stoppedSignal = createBoundedIdentitySignal(
                ownerUserId,
                PERSISTENCE_TIMEOUT_MS
              );
              try {
                await authenticatedChatFetch(
                  `/api/conversations/${encodeURIComponent(targetId)}/messages`,
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      role: "assistant",
                      content: stoppedMessage.content,
                      metadata: {
                        thinkingTime: stoppedMessage.thinkingTime,
                        ...(stoppedMessage.taskPlan ? { taskPlan: stoppedMessage.taskPlan } : {}),
                        ...(stoppedMessage.activities?.length
                          ? { activities: activitiesToSave(stoppedMessage.activities) }
                          : {}),
                        ...(stoppedMessage.swarmState
                          ? { swarmState: stoppedMessage.swarmState }
                          : {}),
                      },
                    }),
                    signal: stoppedSignal.signal,
                  },
                  user.uid
                ).catch(() => undefined);
              } finally {
                stoppedSignal.cleanup();
              }
            };
            void persistStopped();
          }
        }
      }
      return;
    }
    const errorMessage =
      gaveUpReason ??
      (lostRunPointer
        ? "The connection to Sara was lost. Reload the page to pick up the answer, or retry."
        : error instanceof Error
          ? error.name === "AbortError"
            ? "The chat request was cancelled. Please try again."
            : error.message
          : "Chat service unavailable. Please try again.");

    const errorAssistantMessage: ChatMessage = {
      ...(streamedAssistantMessage ?? {}),
      id: pendingStreamMessageId ?? streamedAssistantMessage?.id ?? `msg-a-${Date.now()}`,
      role: "assistant",
      content: streamedAssistantMessage?.content
        ? `${streamedAssistantMessage.content}\n\n_Response stopped early: ${errorMessage}_`
        : `I couldn’t get a response from the model. ${errorMessage}`,
      timestamp: new Date().toISOString(),
      isStreaming: false,
      generationStatus: "error",
      ...unfinishedWork(
        requestProgress,
        error instanceof Error && error.name === "AbortError" ? "cancelled" : "failed"
      ),
      retryPayload: {
        prompt: text,
        model,
        effort,
        attachments,
        ...(swarmMode ? { swarmMode } : {}),
      },
    };

    if (pendingStreamMessageId) {
      if (isTemporaryChat) {
        chatConversationStore.setTemporaryMessages((prev) =>
          prev.map((message) =>
            message.id === pendingStreamMessageId ? errorAssistantMessage : message
          )
        );
      } else {
        chatConversationStore.setConversations((prev) =>
          prev.map((conv) =>
            conv.id === targetId
              ? {
                  ...conv,
                  messages: conv.messages.map((message) =>
                    message.id === pendingStreamMessageId ? errorAssistantMessage : message
                  ),
                }
              : conv
          )
        );
      }
    }
    if (
      user &&
      !isTemporaryChat &&
      !isDraftConversationId(targetId) &&
      requestProgress.mode === "swarm" &&
      errorAssistantMessage.content
    ) {
      if (userMessageSavePromise) {
        await awaitBounded(userMessageSavePromise, PERSISTENCE_TIMEOUT_MS);
      }
      const errSaveSignal = createBoundedIdentitySignal(ownerUserId, PERSISTENCE_TIMEOUT_MS);
      try {
        await authenticatedChatFetch(
          `/api/conversations/${encodeURIComponent(targetId)}/messages`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              role: "assistant",
              content: errorAssistantMessage.content,
              metadata: {
                generationStatus: "error",
                swarmState: errorAssistantMessage.swarmState,
                ...(errorAssistantMessage.taskPlan
                  ? { taskPlan: errorAssistantMessage.taskPlan }
                  : {}),
                ...(errorAssistantMessage.activities?.length
                  ? { activities: activitiesToSave(errorAssistantMessage.activities) }
                  : {}),
                thinkingTime: `${elapsedSeconds}s`,
              },
            }),
            signal: errSaveSignal.signal,
          },
          user.uid
        ).catch(() => undefined);
      } finally {
        errSaveSignal.cleanup();
      }
    }
    chatRunStore.failRun(runKey, errorMessage);
  } finally {
    if (!isTemporaryChat && targetId) {
      // An aborted run was stopped, timed out or belongs to someone who signed out.
      if (lostRunPointer && !controller.signal.aborted) saveResumableChatRun(lostRunPointer);
      else clearResumableChatRun(targetId);
    }
    cancelPendingStreamText();
    if (requestTimeoutId) clearTimeout(requestTimeoutId);
    clearTimeout(wallClockTimeoutId);
    if (chatRunStore.isCurrentIdentity(ownerUserId)) {
      chatRunStore.clearUploadProgress(runKey);
      const run = chatRunStore.getRun(runKey);
      if (run?.status === "streaming") {
        chatRunStore.failRun(runKey, run.error ?? "The chat stream ended before completion.");
      }
      settleRunAndDispatchQueued(runKey, request);
    }
  }
}

/**
 * Re-attaches to a still-running (or recently completed) decoupled backend run after a full
 * browser reload using the sessionStorage pointer and `GET /api/chat/runs/:runId/events`.
 */
export async function resumeActiveChatRun(params: {
  conversationId: string;
  user: { uid: string } | null;
  model: AiModelId;
  fetcher?: typeof fetch;
  getAccessToken?: Parameters<typeof authenticatedChatFetch>[3];
  /** Current page context, read at settlement, for dispatching queued follow-ups. */
  getExecutionContext?: () => ChatRunExecutionContext;
  connectTimeoutMs?: number;
}): Promise<boolean> {
  const {
    conversationId,
    user,
    model,
    fetcher = fetch,
    getAccessToken,
    connectTimeoutMs = RECONNECT_CONNECT_TIMEOUT_MS,
  } = params;
  const settleAndDispatch = () =>
    settleRunAndDispatchQueued(conversationId, params.getExecutionContext?.() ?? null);
  if (!conversationId || isDraftConversationId(conversationId)) return false;
  const existingRun = chatRunStore.getRun(conversationId);
  if (existingRun && !existingRun.streamSettled) return false;

  const pointer = getResumableChatRun(conversationId);
  if (!pointer) return false;
  if (wasRunStoppedByUser(pointer.runId)) {
    clearResumableChatRun(conversationId);
    return false;
  }

  const ownerUserId = user?.uid ?? null;
  const controller = new AbortController();
  const resumeWallClockTimeoutId: ReturnType<typeof setTimeout> = setTimeout(
    () => controller.abort(),
    MAX_RUN_WALL_CLOCK_MS
  );
  let resumeTimeoutId = setTimeout(() => controller.abort(), RUN_SILENCE_TIMEOUT_MS);
  const resetResumeTimeout = () => {
    clearTimeout(resumeTimeoutId);
    resumeTimeoutId = setTimeout(() => controller.abort(), RUN_SILENCE_TIMEOUT_MS);
  };
  const resumeUrl = `/api/chat/runs/${encodeURIComponent(pointer.runId)}/events`;
  const resumeHeaders = new Headers({
    "Last-Event-ID": pointer.lastEventId,
    "X-Chat-Run-Token": pointer.steerToken,
    // Progress lives only in memory, so a reload asks for the retained
    // progress events up to the cursor as well (never earlier tokens).
    "X-Rehydrate-Progress": "1",
  });
  const resumeCursor = Number(pointer.lastEventId) || 0;
  let savedCursor = resumeCursor;
  let currentEventId = Number.POSITIVE_INFINITY;

  try {
    let response: Response;
    const initialConnect = createBoundedConnectSignal(controller.signal, connectTimeoutMs);
    try {
      const init: RequestInit = {
        method: "GET",
        headers: resumeHeaders,
        signal: initialConnect.signal,
      };
      response = user
        ? await authenticatedChatFetch(resumeUrl, init, user.uid, getAccessToken, fetcher)
        : await fetcher(resumeUrl, init);
      initialConnect.onSuccess();
    } catch {
      initialConnect.onError();
      return false;
    }

    if (!response.ok) {
      if (response.status === 404) {
        const planConnect = createBoundedConnectSignal(controller.signal, connectTimeoutMs);
        try {
          const planUrl = `/api/chat/runs/${encodeURIComponent(pointer.runId)}/resume-plan`;
          const planInit: RequestInit = {
            method: "GET",
            headers: { "X-Chat-Run-Token": pointer.steerToken },
            signal: planConnect.signal,
          };
          const planRes = user
            ? await authenticatedChatFetch(planUrl, planInit, user.uid, getAccessToken, fetcher)
            : await fetcher(planUrl, planInit);
          planConnect.onError();
          if (planRes.ok) {
            const planData = (await planRes.json()) as {
              recoverable?: boolean;
              resumePrompt?: string;
              completedSubagents?: number;
            };
            if (planData.recoverable && typeof planData.resumePrompt === "string") {
              const noticeMsg: ChatMessage = {
                id: `msg-a-interrupted-${Date.now()}`,
                role: "assistant",
                content: `**Run interrupted on server restart** (${planData.completedSubagents ?? 0} settled specialist ${(planData.completedSubagents ?? 0) === 1 ? "finding" : "findings"} preserved). Click **Retry** to continue from the saved checkpoint without re-running completed specialists.`,
                timestamp: new Date().toISOString(),
                isStreaming: false,
                generationStatus: "error",
                model,
                retryPayload: {
                  prompt: planData.resumePrompt,
                  model,
                  effort: "Medium",
                  attachments: [],
                },
              };
              chatConversationStore.setConversations((prev) =>
                prev.map((conv) =>
                  conv.id === conversationId
                    ? { ...conv, messages: [...conv.messages, noticeMsg] }
                    : conv
                )
              );
            }
          }
        } catch {
          planConnect.onError();
          // Best-effort checkpoint recovery check.
        }
      }
      if (response.status === 404 || response.status === 403 || response.status === 400) {
        clearResumableChatRun(conversationId);
      }
      return false;
    }

    const runStart = chatRunStore.startRun({
      runKey: conversationId,
      conversationId,
      isTemporaryChat: false,
      ownerUserId,
      abortController: controller,
      startedAt: pointer.startedAt,
    });
    if (!runStart.ok) return false;

    chatRunStore.updateRun(conversationId, (run) => ({
      ...run,
      backendRunId: pointer.runId,
      steerToken: pointer.steerToken,
      thinkingProgress: getInitialChatProgress(),
      clarificationRequest: null,
      permissionRequest: null,
      visualRepairStatus: null,
      isResponding: false,
    }));

    const existingConversation = chatConversationStore
      .getSnapshot()
      .conversations.find((conv) => conv.id === conversationId);
    const lastMessage = existingConversation?.messages?.at(-1);
    const seedExisting =
      lastMessage?.role === "assistant" &&
      (lastMessage.isStreaming ||
        !lastMessage.generationStatus ||
        lastMessage.generationStatus === "stopped");
    const failedCopy =
      lastMessage && lastMessage.id === pointer.failedMessageId ? lastMessage : undefined;
    const replacesLast = seedExisting || failedCopy !== undefined;
    const msgId = replacesLast && lastMessage ? lastMessage.id : `msg-a-resumed-${Date.now()}`;
    let assistantMessage: ChatMessage =
      seedExisting && lastMessage
        ? { ...lastMessage, isStreaming: true, model: lastMessage.model ?? model }
        : {
            id: msgId,
            role: "assistant",
            // The failed bubble ends with an error note, so continue from the text itself.
            content: failedCopy ? (existingRun?.streamingContent ?? "") : "",
            timestamp: new Date().toISOString(),
            isStreaming: true,
            model,
          };
    if (!replacesLast) {
      chatConversationStore.setConversations((prev) =>
        prev.map((conv) =>
          conv.id === conversationId
            ? { ...conv, messages: [...conv.messages, assistantMessage] }
            : conv
        )
      );
    } else {
      chatConversationStore.setConversations((prev) =>
        prev.map((conv) =>
          conv.id === conversationId
            ? {
                ...conv,
                messages: conv.messages.map((m) => (m.id === msgId ? assistantMessage : m)),
              }
            : conv
        )
      );
    }

    const updateAssistant = (patch: Partial<ChatMessage>) => {
      if (!chatRunStore.isCurrentIdentity(ownerUserId)) return;
      assistantMessage = { ...assistantMessage, ...patch };
      chatConversationStore.setConversations((prev) =>
        prev.map((conv) =>
          conv.id === conversationId
            ? {
                ...conv,
                messages: conv.messages.map((m) => (m.id === msgId ? assistantMessage : m)),
              }
            : conv
        )
      );
    };

    if (assistantMessage.content) {
      chatRunStore.updateRun(conversationId, (run) => ({
        ...run,
        streamingContent: assistantMessage.content,
      }));
    }
    const resumeProgressBatcher = createStreamProgressBatcher((nextProgress) => {
      if (!chatRunStore.isCurrentIdentity(ownerUserId)) return;
      chatRunStore.updateProgress(conversationId, nextProgress);
    });
    const resumeTextBatcher = createStreamTextBatcher((chunk) => {
      if (!chatRunStore.isCurrentIdentity(ownerUserId)) return;
      chatRunStore.appendContent(conversationId, chunk);
    });
    const resumePointerSaver = createThrottledResumableChatRunSaver();
    let hasResponded = false;
    let runEnded = false;
    let requestProgress: LiveChatProgress = getInitialChatProgress();
    let streamUsage: TokenUsage | undefined;
    let streamExecutionTrace: ChatExecutionTrace | undefined;
    let streamModeMetadata: ChatModeMetadata = {};
    let streamSources: ChatSource[] = [];
    let doneEventId: number | null = null;
    let clarificationReceived = false;
    let clarificationRequestCaptured: ChatClarificationRequest | null = null;

    const handleResumeDelta = (delta: string) => {
      if (!delta || !chatRunStore.isCurrentIdentity(ownerUserId)) return;
      if (!hasResponded) {
        hasResponded = true;
        chatRunStore.updateRun(conversationId, (run) => ({ ...run, isResponding: true }));
        resumeTextBatcher.queue(delta, true);
        return;
      }
      resumeTextBatcher.queue(delta);
    };

    const handleResumeEvent = (event: { type: string; data: Record<string, unknown> }) => {
      resetResumeTimeout();
      if (!chatRunStore.isCurrentIdentity(ownerUserId)) return;
      if (event.type === "error") {
        runEnded = true;
        return;
      }
      if (event.type === "done") {
        runEnded = true;
        resumeProgressBatcher.cancel();
        if (Number.isFinite(currentEventId)) doneEventId = currentEventId;
        streamUsage = parseTokenUsage(event.data.usage) ?? streamUsage;
        streamExecutionTrace =
          parseExecutionTrace(event.data.executionTrace) ?? streamExecutionTrace;
        streamModeMetadata = {
          ...streamModeMetadata,
          ...parseChatModeMetadata(event.data),
        };
        if (Array.isArray(event.data.sources)) {
          streamSources = parseStreamSources(event.data.sources);
        }
        requestProgress =
          applyChatProgressEvent(requestProgress, {
            type: "done",
            swarmState: event.data.swarmState,
          }) ?? requestProgress;
        if (requestProgress.mode === "swarm") {
          chatRunStore.updateRun(conversationId, (run) => ({
            ...run,
            thinkingProgress: requestProgress,
          }));
        }
        return;
      }
      if (event.type !== "progress") return;
      if (currentEventId <= resumeCursor) {
        // Rehydration: rebuild progress only. Prompts and repair notices
        // from before the disconnect were already handled or expired.
        if (parseChatClarificationRequest(event.data) || parseChatPermissionRequest(event.data))
          return;
        requestProgress = applyChatProgressEvent(requestProgress, event.data) ?? requestProgress;
        resumeProgressBatcher.schedule(requestProgress);
        return;
      }
      const repairStatus = extractVisualRepairStatus(event);
      if (repairStatus) {
        chatRunStore.updateRun(conversationId, (run) => ({
          ...run,
          visualRepairStatus: repairStatus,
        }));
      }
      const clarification = parseChatClarificationRequest(event.data);
      if (clarification) {
        resumeProgressBatcher.cancel();
        clarificationReceived = true;
        clarificationRequestCaptured = clarification;
        const preservedTaskProgress = retainTaskProgressOnPause(requestProgress);
        updateAssistant(finishedActivities(requestProgress));
        chatRunStore.updateRun(conversationId, (run) => ({
          ...run,
          clarificationRequest: clarification,
          permissionRequest: null,
          thinkingProgress: preservedTaskProgress,
          visualRepairStatus: null,
          isResponding: true,
        }));
        return;
      }
      const permission = parseChatPermissionRequest(event.data);
      if (permission) {
        resumeProgressBatcher.cancel();
        const preservedProgress = retainProgressOnPermissionPause(requestProgress);
        requestProgress = preservedProgress ?? requestProgress;
        chatRunStore.updateRun(conversationId, (run) => ({
          ...run,
          permissionRequest: permission,
          thinkingProgress: preservedProgress,
          visualRepairStatus: null,
          // A live swarm keeps working while one agent waits, so its panel must not
          // collapse as if Sara had started answering.
          isResponding: preservedProgress?.mode === "swarm" ? run.isResponding : true,
        }));
        return;
      }
      requestProgress = applyChatProgressEvent(requestProgress, event.data) ?? requestProgress;
      resumeProgressBatcher.schedule(requestProgress);
      if (event.data.kind === "note") {
        resumeProgressBatcher.flush();
        chatRunStore.markNoteRead(conversationId, String(event.data.delta ?? ""));
      }
    };

    try {
      let activeResumeResponse = response;
      let finalContent = "";
      let connectionWasLive = false;
      for (
        let reconnectAttempt = 0;
        reconnectAttempt <= MAX_RECONNECT_ATTEMPTS;
        reconnectAttempt += 1
      ) {
        try {
          finalContent = await consumeChatStream(
            activeResumeResponse,
            handleResumeDelta,
            handleResumeEvent,
            {
              onEventId: (id) => {
                const numericId = Number(id);
                currentEventId = Number.isFinite(numericId) ? numericId : Number.POSITIVE_INFINITY;
                // Rehydrated events sit at or before the cursor; never move it back.
                if (currentEventId <= savedCursor) return;
                if (Number.isFinite(numericId)) savedCursor = numericId;
                resumePointerSaver.schedule({ ...pointer, lastEventId: id });
              },
              onEventActivity: () => {
                connectionWasLive = true;
                resetResumeTimeout();
              },
              idleTimeoutMs: STREAM_EVENT_IDLE_TIMEOUT_MS,
              eventIdleTimeoutMs: STREAM_EVENT_IDLE_TIMEOUT_MS,
              initialContent:
                (chatRunStore.getRun(conversationId)?.streamingContent ||
                  assistantMessage.content) + resumeTextBatcher.getPending(),
              signal: controller.signal,
            }
          );
          chatRunStore.setRetry(conversationId, null);
          break;
        } catch (streamErr: unknown) {
          resumePointerSaver.flush();
          // As in executeChatRun: the limit is for reconnects in a row.
          if (connectionWasLive) reconnectAttempt = 0;
          connectionWasLive = false;
          const isAbort = streamErr instanceof Error && streamErr.name === "AbortError";
          const canReconnect =
            !isAbort &&
            !runEnded &&
            !controller.signal.aborted &&
            reconnectAttempt < MAX_RECONNECT_ATTEMPTS &&
            chatRunStore.isCurrentIdentity(ownerUserId);
          if (!canReconnect) {
            throw streamErr;
          }
          const { response: reconnected, nextAttempt } = await attemptReconnectStream({
            startAttempt: reconnectAttempt,
            maxAttempts: MAX_RECONNECT_ATTEMPTS,
            signal: controller.signal,
            isCurrentIdentity: () => chatRunStore.isCurrentIdentity(ownerUserId),
            onRetryState: (retry) => chatRunStore.setRetry(conversationId, retry),
            originalError: new StreamEndedEarlyError(),
            fetchAttempt: (attemptSignal) => {
              const reconnectInit: RequestInit = {
                method: "GET",
                headers: new Headers({
                  "Last-Event-ID": String(savedCursor),
                  "X-Chat-Run-Token": pointer.steerToken,
                }),
                signal: attemptSignal,
              };
              return user
                ? authenticatedChatFetch(
                    resumeUrl,
                    reconnectInit,
                    user.uid,
                    getAccessToken,
                    fetcher
                  )
                : fetcher(resumeUrl, reconnectInit);
            },
          });
          reconnectAttempt = nextAttempt;
          activeResumeResponse = reconnected;
        }
      }
      resumeTextBatcher.flush();
      resumeProgressBatcher.cancel();
      const streamedText = chatRunStore.getRun(conversationId)?.streamingContent ?? "";
      // Stream settled: persist the final cursor before the recovery pointer
      // is cleared, otherwise a fast resume leaves a stale lastEventId behind.
      resumePointerSaver.flush();

      const elapsedSec = Math.max(1, Math.ceil((Date.now() - pointer.startedAt) / 1000));
      const rawResolved =
        finalContent ||
        chatRunStore.getRun(conversationId)?.streamingContent ||
        assistantMessage.content;
      const resolvedContent = clarificationReceived
        ? resolveClarificationAssistantContent(rawResolved, clarificationRequestCaptured)
        : rawResolved;
      updateAssistant({
        content: resolvedContent,
        isStreaming: false,
        timestamp: new Date().toISOString(),
        thinkingTime: `${elapsedSec}s`,
        ...(streamSources.length > 0 ? { sources: streamSources } : {}),
        ...(streamUsage ? { usage: streamUsage } : {}),
        ...(streamExecutionTrace ? { executionTrace: streamExecutionTrace } : {}),
        ...streamModeMetadata,
        ...planOf(requestProgress),
        ...(requestProgress.mode === "swarm" ? { swarmState: requestProgress.swarm } : {}),
        ...finishedActivities(requestProgress, streamedText, resolvedContent),
      });

      chatRunStore.updateRun(conversationId, (run) => ({
        ...run,
        isResponding: false,
        permissionRequest: null,
        visualRepairStatus: null,
      }));
      const snapshot = chatConversationStore.getSnapshot();
      const viewedRunKey = snapshot.isTemporaryChat
        ? snapshot.temporaryRunKey
        : snapshot.activeConversationId;
      chatRunStore.completeRun(conversationId, viewedRunKey);
      // Save before dropping the recovery pointer: once it is gone, a reload
      // can no longer recover this reply.
      const saved =
        !user || !textToSave(assistantMessage)
          ? true
          : await persistAssistantCompletion({
              conversationId,
              userUid: user.uid,
              ownerUserId,
              runId: pointer.runId,
              localMessageId: msgId,
              message: assistantMessage,
              fallbackModel: model,
              getAccessToken,
              fetcher,
            });
      if (saved) {
        clearResumableChatRun(conversationId);
      } else {
        chatRunStore.setSaveMessageWarning(conversationId, UNSAVED_REPLY_WARNING);
        // Rewind to just before `done` so the next reload replays the final
        // answer and retries the (idempotent) save.
        if (doneEventId !== null) {
          saveResumableChatRun({ ...pointer, lastEventId: String(Math.max(0, doneEventId - 1)) });
        }
      }
      settleAndDispatch();
      return true;
    } catch (err) {
      resumeTextBatcher.flush();
      resumeProgressBatcher.cancel();
      resumePointerSaver.flush();
      const streamedSoFar =
        chatRunStore.getRun(conversationId)?.streamingContent || assistantMessage.content;
      if (chatRunStore.getRun(conversationId)?.status === "stopped") {
        clearResumableChatRun(conversationId);
        updateAssistant({
          content: streamedSoFar,
          isStreaming: false,
          generationStatus: "stopped",
          ...unfinishedWork(requestProgress, "cancelled"),
        });
        settleAndDispatch();
        return false;
      }
      const message = err instanceof Error ? err.message : "Resumed stream interrupted.";
      updateAssistant({
        isStreaming: false,
        generationStatus: "error",
        ...unfinishedWork(requestProgress, "failed"),
        content:
          streamedSoFar ||
          (runEnded
            ? `I couldn’t get a response from the model. ${message}`
            : "The previous response was interrupted. Reload to resume."),
      });
      chatRunStore.updateRun(conversationId, (run) => ({
        ...run,
        isResponding: false,
        permissionRequest: null,
        clarificationRequest: null,
        visualRepairStatus: null,
      }));
      chatRunStore.failRun(conversationId, message);
      // After a transient failure, keep the pointer so reopening the chat can try again.
      if (runEnded) clearResumableChatRun(conversationId);
      else
        saveResumableChatRun({
          ...pointer,
          lastEventId: String(savedCursor),
          failedMessageId: msgId,
        });
      settleAndDispatch();
      return false;
    } finally {
      resumeTextBatcher.cancel();
      resumeProgressBatcher.cancel();
    }
  } finally {
    clearTimeout(resumeTimeoutId);
    clearTimeout(resumeWallClockTimeoutId);
  }
}
