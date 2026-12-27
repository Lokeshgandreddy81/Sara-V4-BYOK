import type { ChatAgentToolEvent, ProviderId } from "@charan-interiors/contracts";
import { formatSteeringNotes } from "./activeRunSteering.js";
import { createDoomLoopGuard, type DoomLoopGuard } from "./doomLoopGuard.js";
import { imagesMayBeSent } from "../../../platform/privacy/providerPiiBoundary.js";
import { imageBlocks } from "../../../platform/sandbox/toolImage.js";
import { spillOversizedToolOutput } from "./toolOutputSpill.js";
import { checkToolCall, repairToolCall } from "./toolCallRepair.js";
import { createToolOrder, type ToolPlace } from "./toolOrder.js";
import { previewToolInput, previewToolOutput } from "./toolPresentation.js";
import type { RunPermissionCoordinator } from "./toolPermissionGate.js";
import { classifyProviderFailure } from "../providers/providerErrors.js";
import {
  accumulateToolTurnUsage,
  clearOldToolResults,
  compactHistoryOnContextOverflow,
  contextBudgetForWindow,
  createToolConcurrencyQueue,
  runTurnWithResilience,
  toAbortError,
} from "./agentLoopResilience.js";
import {
  abortedToolTurnResult,
  type SwarmToolCall,
  type SwarmToolStreamEvent,
  type SwarmToolTurnAdapter,
  type SwarmToolTurnDefinition,
  type SwarmToolTurnMessage,
  type SwarmToolTurnResult,
  type SwarmToolTurnUsage,
  type ToolLoopImage,
  type ToolLoopResult,
} from "./swarmToolTurnAdapter.js";

export interface ProviderToolTrace {
  /** The model's id for this call, so traces recorded during execution can be matched. */
  toolCallId?: string;
  toolName: string;
  input: Record<string, unknown>;
  output: string;
  isError: boolean;
  terminatesTurn?: boolean;
}

export interface ProviderToolLoopOptions {
  adapter: SwarmToolTurnAdapter;
  messages: Array<{ role: "user" | "assistant"; content: unknown }>;
  systemInstruction: string;
  conversationId: string;
  tools: readonly unknown[];
  /** Tools that the model may call but is not shown, because it finds them by searching. */
  unlistedTools?: readonly unknown[] | undefined;
  maxTokens?: number;
  reserveModelCall?: import("./specialistBudget.js").ReserveModelCall;
  /**
   * Model turns that may use tools (default 20). A run that needs more still gets to answer, and
   * a message from the user allows as many again.
   */
  maxIterations?: number;
  /**
   * When to stop working and write the answer, as a `Date.now()` time. It must leave the model
   * enough time to write before `signal` ends the run.
   */
  stopWorkAt?: number | undefined;
  signal?: AbortSignal;
  preloadSkills?: Array<{ name: string; body: string }>;
  onActivity?: (summary: string) => void;
  onDelta?: ((delta: string) => void) | undefined;
  onReasoningDelta?: ((delta: string) => void) | undefined;
  /** The model stopped thinking: it wrote text, called a tool, or ended its turn. */
  onReasoningEnd?: (() => void) | undefined;
  onToolEvent?: ((event: ChatAgentToolEvent) => void) | undefined;
  stream?: boolean | undefined;
  agentId?: string | undefined;
  workspaceDir?: string | undefined;
  maxConcurrentTools?: number | undefined;
  permissionCoordinator?: RunPermissionCoordinator | undefined;
  doomLoopGuard?: DoomLoopGuard | undefined;
  disableDoomLoopGuard?: boolean | undefined;
  onContextOverflowCompact?:
    ((history: SwarmToolTurnMessage[]) => Promise<SwarmToolTurnMessage[] | null>) | undefined;
  disableAutoContinue?: boolean | undefined;
  /** Old tool results are cleared above this size. Default: from the model's context window. */
  contextBudgetTokens?: number | undefined;
  maxOutputContinuations?: number | undefined;
  sleep?: ((ms: number, signal?: AbortSignal) => Promise<void>) | undefined;
  consumeSteeringNotes?: () => string[];
  /** Aborted while a message from the user is waiting. Without it, one sent too late is not read. */
  steeringArrived?: (() => AbortSignal) | undefined;
  onSteeringRead?: ((notes: string[]) => void) | undefined;
  consumePendingNotifications?: () => string[];
  waitForPendingWakeup?: (signal?: AbortSignal) => Promise<string[] | null>;
  /** Whether subagents this run started are still working. */
  hasPendingWork?: (() => boolean) | undefined;
  /** Whether little of the token or cost budget is left, so the run should answer now. */
  isBudgetLow?: (() => boolean) | undefined;
  registerHistoryAccessor?: (
    accessor: () => Array<{ role: "user" | "assistant"; content: unknown }>
  ) => void;
  executeCustomTool: (
    name: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
    context?: ProviderToolExecutionContext
  ) => Promise<ToolLoopResult> | ToolLoopResult;
}

/** Passed to `executeCustomTool` so a tool can give up its concurrency slot while it blocks. */
export interface ProviderToolExecutionContext {
  /** The model's id for this call; the same id the loop's tool events carry. */
  toolCallId: string;
  /**
   * Runs `task` without holding a tool slot (for example while waiting on a user approval),
   * then takes a slot again before returning. Rejects if the run aborts while re-queued.
   */
  withoutToolSlot: <T>(task: () => Promise<T>) => Promise<T>;
  /**
   * Runs another tool for this one, as if the model had called it: with the same checks, approvals
   * and rows in the chat. Its result is whole, and does not go to the model.
   */
  callTool: (
    call: { name: string; input: Record<string, unknown> },
    options: { signal: AbortSignal; isAllowed: (toolName: string) => boolean }
  ) => Promise<ToolLoopResult>;
}

export interface ProviderToolLoopResult {
  finalText: string;
  iterations: number;
  toolTraces: ProviderToolTrace[];
  stopReason: string;
  modelUsed: string;
  providerUsed: ProviderId;
  usage?: SwarmToolTurnUsage;
  streamedDelta?: boolean;
  awaitingClarification?: boolean;
  /** Set when the run produced nothing to show: why, in `EMPTY_PROVIDER_RESPONSE` terms. */
  emptyReason?: string;
}

/** A tool that calls others: which ones it may use, and the order of its calls. */
interface CallingTool {
  isAllowed: (toolName: string) => boolean;
  placeFor: (toolName: string) => ToolPlace;
}

interface SettledToolOutcome {
  trace: ProviderToolTrace;
  result: Record<string, unknown>;
  images?: readonly ToolLoopImage[] | undefined;
  /** What the tool called in turn. */
  nested?: ProviderToolTrace[];
}

const DEFAULT_MAX_OUTPUT_CONTINUATIONS = 2;
const MAX_EMPTY_POST_TOOL_RECOVERIES = 2;
const SENTENCE_END = /[.!?:…。！？]["'”’)\]*_]*\s*$/;
const AUTO_CONTINUE_PROMPT =
  "Your previous response reached the output token limit. Continue directly from where you stopped without repeating earlier sections.";
const EMPTY_MAX_TOKENS_CONTINUE_PROMPT =
  "Your previous turn reached the output token limit before producing a visible response or tool call. Execute your next required tool call or deliver a concise complete response now.";
const EMPTY_POST_TOOL_CONTINUE_PROMPT =
  "You executed tools above without calling the next required tool or returning a response to the user. Continue now: run any remaining needed tools (including `ask_question` if clarification/approval is required before proceeding), update `todowrite` statuses as tasks finish, and deliver your response.";

/** Why a run has to stop using tools and answer. */
type WrapUpReason = "steps" | "time" | "budget";

const WRITE_THE_ANSWER =
  "Write your final answer now, from what you already have. Start with what you found or finished. Then say plainly what is not done or not checked. Do not announce further steps.";
const WRAP_UP_PROMPTS: Record<WrapUpReason, string> = {
  steps: `You have used every step this run allows, so no more tools can run. ${WRITE_THE_ANSWER}`,
  time: `This run is out of time, so no more tools can run, and anything that was still working has been stopped. ${WRITE_THE_ANSWER}`,
  budget: `This run has almost used up its token budget, so no more tools can run. ${WRITE_THE_ANSWER}`,
};
const WRAP_UP_RETRY_PROMPT =
  "That reply held no answer. No tool can run any more. Write your final answer now, as text only.";
const WRAP_UP_TEXTS: ReadonlySet<unknown> = new Set([
  ...Object.values(WRAP_UP_PROMPTS),
  WRAP_UP_RETRY_PROMPT,
]);
/** Whether a message only told the model to finish. It is no longer true in a later run. */
export const isWrapUpPrompt = (content: unknown): boolean => WRAP_UP_TEXTS.has(content);
const WRAP_UP_ACTIVITY: Record<WrapUpReason, string> = {
  steps: "Out of steps, writing the answer",
  time: "Out of time, writing the answer",
  budget: "Out of token budget, writing the answer",
};
const WRAP_UP_LIMITS: Record<WrapUpReason, string> = {
  steps: "reaching the step limit",
  time: "running out of time",
  budget: "reaching its token budget",
};
/** Text that comes with a tool call and is no longer than this leads up to the call. */
const LONGEST_REMARK_CHARS = 300;
/** For a model without vision, so that it does not describe a picture it never saw. */
const CANNOT_SEE =
  "[You cannot see pictures. Say so if the answer depends on what this one shows.]";
const IMAGE_WITHHELD =
  "[Not shown: the user has personal details redacted, which is not possible in a picture. Say so if the answer depends on it.]";
/** How long a tool that was told to stop has to say how far it got. */
const TOOL_STOP_GRACE_MS = 500;

/**
 * A wrap-up turn from a provider that ignores `toolChoice: "none"`. The calls never run, and a
 * remark that leads up to one is not an answer.
 */
function textOnlyTurn(turn: SwarmToolTurnResult): SwarmToolTurnResult {
  if (turn.toolCalls.length === 0) return turn;
  const text = turn.text.trim().length > LONGEST_REMARK_CHARS ? turn.text : "";
  return { ...turn, text, toolCalls: [], stopReason: "end_turn" };
}

/** Waits for a tool, but not past the deadline: a tool can ignore the signal it was given. */
async function untilDeadline<T>(work: Promise<T>, deadline: AbortSignal): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onDeadline = () => {};
  const tooLate = new Promise<never>((_resolve, reject) => {
    onDeadline = () => {
      timer = setTimeout(() => reject(toAbortError(deadline)), TOOL_STOP_GRACE_MS);
    };
    if (deadline.aborted) onDeadline();
    else deadline.addEventListener("abort", onDeadline, { once: true });
  });
  try {
    return await Promise.race([work, tooLate]);
  } finally {
    clearTimeout(timer);
    deadline.removeEventListener("abort", onDeadline);
  }
}

function hasSettledToolCall(traces: readonly ProviderToolTrace[], toolName: string): boolean {
  return traces.some((trace) => !trace.isError && trace.toolName === toolName);
}

interface LoopCompletion {
  finalText: string;
  awaitingClarification: boolean;
  /** Sara's own words about a run that ended without an answer. */
  isNotice?: boolean;
}

function resolveLoopCompletion(params: {
  finalText: string;
  /** What the model said along with its last tool calls. */
  lastRemark: string;
  toolTraces: readonly ProviderToolTrace[];
  lastStopReason: string;
  wrapUp: WrapUpReason | undefined;
}): LoopCompletion {
  if (params.finalText.trim().length > 0) {
    return { finalText: params.finalText, awaitingClarification: false };
  }
  if (
    hasSettledToolCall(params.toolTraces, "ask_question") ||
    params.toolTraces.some((trace) => !trace.isError && trace.terminatesTurn === true)
  ) {
    return { finalText: params.lastRemark, awaitingClarification: !params.lastRemark.trim() };
  }
  if (params.toolTraces.length === 0) {
    return { finalText: "", awaitingClarification: false };
  }
  return {
    finalText: describeMissingAnswer(params),
    awaitingClarification: false,
    isNotice: true,
  };
}

function describeMissingAnswer(params: {
  toolTraces: readonly ProviderToolTrace[];
  lastStopReason: string;
  wrapUp: WrapUpReason | undefined;
}): string {
  const planIsOpen = hasOpenTodoItems(params.toolTraces);
  if (params.wrapUp) {
    const limit = WRAP_UP_LIMITS[params.wrapUp];
    return planIsOpen
      ? `Stopped after ${limit} before finishing all planned steps or delivering a final response. Please retry or narrow the request.`
      : `Stopped after ${limit} before a final response was produced. Please retry or narrow the request.`;
  }
  if (params.lastStopReason === "max_tokens") {
    return "The model reached its output token limit before producing a visible response. Please retry or switch to another model.";
  }
  return planIsOpen
    ? "The model recorded plan steps but stopped before completing the remaining steps or asking the next question. Please retry or switch to another model."
    : "The model ran tools but stopped without producing a final response. Please retry or switch to another model.";
}

function hasOpenTodoItems(traces: readonly ProviderToolTrace[]): boolean {
  for (let i = traces.length - 1; i >= 0; i -= 1) {
    const trace = traces[i];
    if (!trace || trace.isError || trace.toolName !== "todowrite") continue;
    const rawTodos = trace.input["todos"];
    if (!Array.isArray(rawTodos)) return false;
    return rawTodos.some((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const status = (item as Record<string, unknown>)["status"];
      return status === "in_progress" || status === "pending";
    });
  }
  return false;
}

async function settleDispatchedTools(
  dispatched: ReadonlyArray<{ callId: string; promise: Promise<SettledToolOutcome> }>,
  signal?: AbortSignal
): Promise<void> {
  if (dispatched.length === 0) return;
  const settleTools = Promise.allSettled(dispatched.map((entry) => entry.promise));
  if (!signal?.aborted) {
    await settleTools;
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      settleTools,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 250);
        if (typeof timer === "object" && timer !== null && "unref" in timer) {
          (timer as { unref?: () => void }).unref?.();
        }
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

function buildToolOutcome(
  call: SwarmToolCall,
  content: string,
  isError: boolean,
  terminatesTurn = false
): SettledToolOutcome {
  return {
    trace: {
      toolCallId: call.id,
      toolName: call.name,
      input: call.input,
      output: content,
      isError,
      ...(terminatesTurn && !isError ? { terminatesTurn: true } : {}),
    },
    result: {
      type: "tool_result",
      tool_use_id: call.id,
      content,
      ...(isError ? { is_error: true } : {}),
    },
  };
}

function toTurnDefinitions(tools: readonly unknown[]): SwarmToolTurnDefinition[] {
  const defs: SwarmToolTurnDefinition[] = [];
  for (const raw of tools) {
    if (!raw || typeof raw !== "object") continue;
    const obj = raw as Record<string, unknown>;
    const name = typeof obj["name"] === "string" ? obj["name"] : "";
    if (!name) continue;
    const description = typeof obj["description"] === "string" ? obj["description"] : "";
    const schema = (obj["inputSchema"] as Record<string, unknown> | undefined) ??
      (obj["input_schema"] as Record<string, unknown> | undefined) ?? {
        type: "object",
        properties: {},
      };
    defs.push({ name, description, inputSchema: schema });
  }
  return defs;
}

function normalizeTurnMessages(
  messages: Array<{ role: "user" | "assistant"; content: unknown }>
): SwarmToolTurnMessage[] {
  return messages.map((msg) => ({
    role: msg.role,
    content:
      typeof msg.content === "string" || Array.isArray(msg.content)
        ? (msg.content as SwarmToolTurnMessage["content"])
        : String(msg.content ?? ""),
  }));
}

/**
 * Provider-neutral tool loop powered by SwarmToolTurnAdapter (Anthropic, Gemini, OpenAI-compatible).
 * Supports streaming with early tool dispatch, permission/doom-loop guards, output spilling,
 * context-overflow pruning/compaction, transient retries, auto-continuation, steering notes,
 * live history accessor, and reactive wakeup.
 *
 * A run that used tools and is out of steps or time gets one more turn, without tools, to answer.
 */
export async function runProviderToolLoop(
  options: ProviderToolLoopOptions
): Promise<ProviderToolLoopResult> {
  const deadline = new AbortController();
  const timer =
    options.stopWorkAt === undefined
      ? undefined
      : setTimeout(
          () => deadline.abort(new Error("Stopped: this run is out of time.")),
          Math.max(0, options.stopWorkAt - Date.now())
        );
  try {
    return await runLoopUntil(deadline.signal, options);
  } finally {
    clearTimeout(timer);
  }
}

async function runLoopUntil(
  deadline: AbortSignal,
  options: ProviderToolLoopOptions
): Promise<ProviderToolLoopResult> {
  const maxIterations = options.maxIterations ?? 20;
  const maxOutputTokens = options.maxTokens ?? 4_096;
  const maxOutputContinuations = Math.max(
    0,
    Math.floor(options.maxOutputContinuations ?? DEFAULT_MAX_OUTPUT_CONTINUATIONS)
  );
  const contextBudgetTokens =
    options.contextBudgetTokens ?? contextBudgetForWindow(options.adapter.contextWindowTokens);
  const agentId = options.agentId ?? "lead";
  const toolQueue = createToolConcurrencyQueue(options.maxConcurrentTools);
  const doomLoopGuard = options.disableDoomLoopGuard
    ? null
    : (options.doomLoopGuard ?? createDoomLoopGuard());
  const turnTools = toTurnDefinitions(options.tools);
  const callableTools = [...turnTools, ...toTurnDefinitions(options.unlistedTools ?? [])];
  const conversationHistory = normalizeTurnMessages(options.messages);
  const toolTraces: ProviderToolTrace[] = [];
  const turnUsages: Array<SwarmToolTurnUsage | null> = [];

  if (options.preloadSkills?.length) {
    for (const [idx, skill] of options.preloadSkills.entries()) {
      const syntheticId = `synthetic-skill-${skill.name}-${Date.now()}-${idx}`;
      conversationHistory.push({
        role: "assistant",
        content: [
          { type: "tool_use", id: syntheticId, name: "Skill", input: { skill: skill.name } },
        ],
      });
      conversationHistory.push({
        role: "user",
        content: [{ type: "tool_result", tool_use_id: syntheticId, content: skill.body }],
      });
      toolTraces.push({
        toolName: "Skill",
        input: { skill: skill.name, explicitlySelected: true },
        output: skill.body,
        isError: false,
      });
    }
  }

  options.registerHistoryAccessor?.(() =>
    conversationHistory.map(({ role, content }) => ({ role, content }))
  );

  const placeInRun = createToolOrder();

  const executeSingleToolCall = async (
    requested: SwarmToolCall,
    startedToolIds: Set<string>,
    toolSignal?: AbortSignal,
    caller?: CallingTool
  ): Promise<SettledToolOutcome> => {
    // The history keeps the call as the model wrote it, which Gemini requires.
    const call = repairToolCall(requested, callableTools);
    if (caller && !caller.isAllowed(call.name)) {
      return buildToolOutcome(call, `Error: ${call.name} has to be called directly.`, true);
    }
    // The chat was told the name as the model wrote it, so it has to hear the right one.
    if (call.name !== requested.name) startedToolIds.delete(call.id);
    // Taken before anything is awaited, so that places follow the order of the calls.
    const place = (caller?.placeFor ?? placeInRun)(call.name);
    try {
      return await executeInPlace(call, place, startedToolIds, toolSignal, caller);
    } finally {
      place.leave();
    }
  };

  const executeInPlace = async (
    call: SwarmToolCall,
    place: ToolPlace,
    startedToolIds: Set<string>,
    toolSignal: AbortSignal | undefined,
    caller: CallingTool | undefined
  ): Promise<SettledToolOutcome> => {
    // `toolSignal` ends with the model's turn, so the user's stop has to reach the tool directly.
    const effectiveSignal = AbortSignal.any(
      [toolSignal, options.signal, deadline].filter((signal) => signal !== undefined)
    );
    const inputPreview = previewToolInput(call.name, call.input);
    if (!startedToolIds.has(call.id)) {
      startedToolIds.add(call.id);
      options.onToolEvent?.({
        id: call.id,
        agentId,
        toolName: call.name,
        status: "running",
        summary: `Running ${call.name}`,
        ...inputPreview,
      });
    }
    const startedAt = Date.now();
    const emitTerminal = (status: "completed" | "failed", summary: string, output?: string) => {
      const outputPreview = output
        ? previewToolOutput(call.name, output, status === "failed")
        : undefined;
      options.onToolEvent?.({
        id: call.id,
        agentId,
        toolName: call.name,
        status,
        summary,
        durationMs: Math.max(0, Date.now() - startedAt),
        ...inputPreview,
        ...(outputPreview ? { output: outputPreview } : {}),
      });
    };

    const neverRan = () => {
      emitTerminal("failed", `${call.name} cancelled`);
      const reason = deadline.aborted
        ? "Not run: this run is out of time."
        : "Tool execution was cancelled.";
      return buildToolOutcome(call, `Error: ${reason}`, true);
    };

    if (effectiveSignal.aborted) return neverRan();

    const { refusal, advice } = checkToolCall(call, callableTools);
    if (refusal) {
      emitTerminal("failed", `${call.name} could not run`);
      return buildToolOutcome(call, `Error: ${refusal}`, true);
    }

    if (doomLoopGuard) {
      const loopCheck = doomLoopGuard.checkBeforeExecute(call.name, call.input);
      if (loopCheck.blocked) {
        const msg = `Error: ${loopCheck.reason ?? `Blocked repetitive call to "${call.name}".`}`;
        emitTerminal("failed", `Blocked repetitive ${call.name} call`);
        return buildToolOutcome(call, msg, true);
      }
    }

    if (options.permissionCoordinator) {
      const decision = await options.permissionCoordinator.evaluateToolCall(call.name, call.input, {
        signal: effectiveSignal,
      });
      if (decision.decision === "deny") {
        emitTerminal("failed", `Permission denied for ${call.name}`);
        const reason = deadline.aborted
          ? "Not run: this run ran out of time before the user approved it."
          : decision.reason;
        return buildToolOutcome(call, `Error: ${reason}`, true);
      }
    }

    // Take a slot before narrating execution, so a queued call never shows as executing.
    const mustQueue = place.isBlocked() || toolQueue.isQueued();
    if (mustQueue) {
      options.onToolEvent?.({
        id: call.id,
        agentId,
        toolName: call.name,
        status: "running",
        summary: `Queued ${call.name}`,
      });
    }
    const slot = { held: false };
    try {
      // Before the slot: the call in front may still need one.
      if (place.isBlocked()) await place.reached(effectiveSignal);
      await toolQueue.acquire(effectiveSignal);
      slot.held = true;
    } catch {
      return neverRan();
    }
    if (mustQueue) {
      options.onToolEvent?.({
        id: call.id,
        agentId,
        toolName: call.name,
        status: "running",
        summary: `Running ${call.name}`,
      });
    }
    const nested: ProviderToolTrace[] = [];
    let nestedCalls = 0;
    const placeInCall = createToolOrder();
    const executionContext: ProviderToolExecutionContext = {
      toolCallId: call.id,
      callTool: async (inner, { signal, isAllowed }) => {
        nestedCalls += 1;
        const outcome = await executeSingleToolCall(
          { id: `${call.id}-${nestedCalls}`, ...inner },
          startedToolIds,
          signal,
          { isAllowed, placeFor: placeInCall }
        );
        nested.push(outcome.trace, ...(outcome.nested ?? []));
        const { output, isError } = outcome.trace;
        return { content: output, ...(isError ? { isError } : {}) };
      },
      withoutToolSlot: async (task) => {
        if (!slot.held) return task();
        slot.held = false;
        toolQueue.release();
        try {
          return await task();
        } finally {
          await toolQueue.acquire(effectiveSignal);
          slot.held = true;
        }
      },
    };
    let result: ToolLoopResult;
    try {
      result = await untilDeadline(
        Promise.resolve(
          options.executeCustomTool(call.name, call.input, effectiveSignal, executionContext)
        ),
        deadline
      );
    } catch (err) {
      const reason = deadline.aborted
        ? "Stopped: this run is out of time. The tool may not have finished."
        : err instanceof Error
          ? err.message
          : "Tool execution failed.";
      result = { content: `Error: ${reason}`, isError: true };
    } finally {
      if (slot.held) {
        slot.held = false;
        toolQueue.release();
      }
    }

    const isError = Boolean(result.isError);
    doomLoopGuard?.recordResult(call.name, call.input, isError);

    let finalContent = result.content;
    if (!caller) {
      const { content } = await spillOversizedToolOutput({
        toolName: call.name,
        output: result.content,
        workspaceDir: options.workspaceDir,
      });
      finalContent = content;
    }
    if (isError && advice) finalContent = `${finalContent}\n${advice}`;
    let images = result.images?.length ? result.images : undefined;
    if (images && !(options.adapter.seesImages && imagesMayBeSent())) {
      finalContent = `${finalContent}\n${options.adapter.seesImages ? IMAGE_WITHHELD : CANNOT_SEE}`;
      images = undefined;
    }

    emitTerminal(
      isError ? "failed" : "completed",
      isError ? `${call.name} failed` : `Completed ${call.name}`,
      result.content
    );
    return {
      ...buildToolOutcome(call, finalContent, isError, Boolean(result.terminatesTurn)),
      images,
      nested,
    };
  };

  let iteration = 0;
  let stepLimit = maxIterations;
  let finalText = "";
  let lastRemark = "";
  let calledTools = false;
  let wrapUp: WrapUpReason | undefined;
  let refusesTextOnly = false;
  let lastStopReason = "end_turn";
  let lastEmptyReason: string | undefined;
  let didStreamDelta = false;
  let continuationsUsed = 0;
  let emptyPostToolRecoveries = 0;
  let pendingPostToolTurn = false;
  const continuationParts: string[] = [];
  let hasAnswerText = false;
  let startsNewPassage = false;
  let endedSentence = false;
  /** The answer was cut off by the output limit, and the next turn only finishes writing it. */
  let continuesAnswer = false;

  /** Text from separate turns is separate paragraphs, however the model spaced it. */
  const emitText = (delta: string): boolean => {
    let text = delta;
    if (startsNewPassage || !hasAnswerText) {
      text = startsNewPassage ? text.trimStart() : text.replace(/^(?:[ \t]*\r?\n)+/, "");
      if (!text.trim()) return false;
      if (startsNewPassage && hasAnswerText) text = `\n\n${text}`;
    }
    startsNewPassage = false;
    hasAnswerText = true;
    endedSentence = SENTENCE_END.test(text);
    options.onReasoningEnd?.();
    options.onDelta?.(text);
    return true;
  };

  const reachedLimit = (): WrapUpReason | undefined => {
    if (iteration >= stepLimit) return "steps";
    if (deadline.aborted) return "time";
    return options.isBudgetLow?.() ? "budget" : undefined;
  };
  const mustWrapUp = () => !wrapUp && calledTools && reachedLimit() !== undefined;

  /** Asks for more, unless the next turn asks for the answer anyway. */
  const askToContinue = (prompt: string) => {
    if (!mustWrapUp()) conversationHistory.push({ role: "user", content: prompt });
  };

  /** Messages taken for this run that the model has not been given yet. */
  let steeringNotes: string[] = [];
  const takeSteeringNotes = () => {
    steeringNotes.push(...(options.consumeSteeringNotes?.() ?? []));
  };

  const startWrapUp = (reason: WrapUpReason) => {
    wrapUp = reason;
    conversationHistory.push({ role: "user", content: WRAP_UP_PROMPTS[reason] });
    options.onActivity?.(WRAP_UP_ACTIVITY[reason]);
    finalText = "";
    continuationParts.length = 0;
    continuationsUsed = 0;
    emptyPostToolRecoveries = 0;
    startsNewPassage = true;
  };

  while (true) {
    if (options.signal?.aborted) break;

    // An answer that was cut off is finished before a message is read.
    if (!continuesAnswer) takeSteeringNotes();
    if (steeringNotes.length > 0) {
      conversationHistory.push({ role: "user", content: formatSteeringNotes(steeringNotes) });
      options.onSteeringRead?.(steeringNotes);
      steeringNotes = [];
      stepLimit = iteration + maxIterations;
      if (wrapUp === "steps") wrapUp = undefined;
    }

    const pendingNotifications = options.consumePendingNotifications?.() ?? [];
    if (pendingNotifications.length > 0) {
      conversationHistory.push({
        role: "user",
        content: pendingNotifications.join("\n\n"),
      });
    }

    // Finishing an answer that was cut off takes no tools, so no limit stands in its way.
    const limit = wrapUp || continuesAnswer ? undefined : reachedLimit();
    if (limit && calledTools) startWrapUp(limit);
    else if (limit === "steps") break;
    continuesAnswer = false;

    const cleared = clearOldToolResults({
      history: conversationHistory,
      systemPrompt: options.systemInstruction,
      tools: turnTools,
      budgetTokens: contextBudgetTokens,
    });
    if (cleared.changed) {
      conversationHistory.splice(0, conversationHistory.length, ...cleared.history);
    }

    iteration += 1;

    let attemptEmittedOutput = false;
    let attemptStreamedText = false;
    let stoppedToAnswer = false;
    let dispatchedInAttempt: Array<{ callId: string; promise: Promise<SettledToolOutcome> }> = [];
    let startedToolIdsInAttempt = new Set<string>();

    const invokeTurn = async (): Promise<SwarmToolTurnResult> => {
      attemptEmittedOutput = false;
      attemptStreamedText = false;
      stoppedToAnswer = false;
      dispatchedInAttempt = [];
      startedToolIdsInAttempt = new Set<string>();

      const reservation = options.reserveModelCall?.(maxOutputTokens);
      const attemptAbort = new AbortController();
      const announcedToolCalls = new Map<string, string>();
      const onParentAbort = () => attemptAbort.abort(options.signal?.reason);
      const onDeadline = () => {
        // The model has shown nothing yet, so the time that is left goes to the answer.
        if (!mustWrapUp() || attemptStreamedText || announcedToolCalls.size > 0) return;
        stoppedToAnswer = true;
        attemptAbort.abort(deadline.reason);
      };
      if (options.signal?.aborted) onParentAbort();
      else options.signal?.addEventListener("abort", onParentAbort, { once: true });
      if (deadline.aborted) onDeadline();
      else deadline.addEventListener("abort", onDeadline, { once: true });

      let result: SwarmToolTurnResult | undefined;
      try {
        const turnParams = {
          messages: [...conversationHistory],
          systemPrompt: options.systemInstruction,
          tools: turnTools,
          ...(wrapUp && !refusesTextOnly ? { toolChoice: "none" as const } : {}),
          signal: attemptAbort.signal,
          maxOutputTokens: reservation?.maxOutputTokens ?? maxOutputTokens,
        };

        const shouldStream = Boolean(
          options.adapter.streamToolTurn &&
          options.stream !== false &&
          (options.stream === true || options.onDelta || options.onToolEvent)
        );
        if (!shouldStream || !options.adapter.streamToolTurn) {
          return (result = await options.adapter.runToolTurn(turnParams));
        }
        return (result = await options.adapter.streamToolTurn(
          turnParams,
          (event: SwarmToolStreamEvent) => {
            if (event.type === "text_delta") {
              if (event.delta.length > 0 && emitText(event.delta)) {
                attemptEmittedOutput = true;
                attemptStreamedText = true;
                didStreamDelta = true;
              }
            } else if (event.type === "reasoning_delta") {
              if (event.delta.length > 0) {
                // A thought is shown between paragraphs, never in the middle of one.
                if (endedSentence) startsNewPassage = true;
                options.onReasoningDelta?.(event.delta);
              }
            } else if (wrapUp) {
              // Some providers call a tool even when told not to. It is neither shown nor run.
            } else if (event.type === "tool_call_start") {
              startedToolIdsInAttempt.add(event.id);
              announcedToolCalls.set(event.id, event.name);
              options.onReasoningEnd?.();
              options.onToolEvent?.({
                id: event.id,
                agentId,
                toolName: event.name,
                status: "running",
                summary: `Preparing ${event.name}`,
              });
            } else if (event.type === "tool_call_ready") {
              const promise = executeSingleToolCall(
                event.toolCall,
                startedToolIdsInAttempt,
                attemptAbort.signal
              );
              dispatchedInAttempt.push({ callId: event.toolCall.id, promise });
            }
          }
        ));
      } catch (err) {
        if (stoppedToAnswer) return (result = abortedToolTurnResult());
        attemptAbort.abort(err instanceof Error ? err : new Error("Stream failed"));
        await settleDispatchedTools(dispatchedInAttempt, attemptAbort.signal);
        throw err;
      } finally {
        options.signal?.removeEventListener("abort", onParentAbort);
        deadline.removeEventListener("abort", onDeadline);
        options.onReasoningEnd?.();
        // A call the model never finished writing will not run; do not leave it "running".
        for (const [id, toolName] of announcedToolCalls) {
          if (dispatchedInAttempt.some((entry) => entry.callId === id)) continue;
          options.onToolEvent?.({
            id,
            agentId,
            toolName,
            status: "failed",
            summary: `${toolName} was cut off before it could run`,
          });
        }
        reservation?.finish(result?.usage);
      }
    };

    const runTurn = () =>
      runTurnWithResilience({
        signal: options.signal,
        sleep: options.sleep,
        hasEmittedOutput: () => attemptEmittedOutput || dispatchedInAttempt.length > 0,
        onContextOverflow: async () => {
          const recovered = await compactHistoryOnContextOverflow({
            history: conversationHistory,
            onCompact: options.onContextOverflowCompact,
          });
          if (recovered.recovered) {
            conversationHistory.splice(0, conversationHistory.length, ...recovered.history);
            return true;
          }
          return false;
        },
        invoke: invokeTurn,
      });

    let turn: SwarmToolTurnResult;
    try {
      turn = await runTurn();
    } catch (err) {
      if (!wrapUp || refusesTextOnly || classifyProviderFailure(err) !== "invalid_request") {
        throw err;
      }
      // This provider does not accept `none`. Ask without it; a call it makes still never runs.
      refusesTextOnly = true;
      turn = await runTurn();
    }
    if (wrapUp) turn = textOnlyTurn(turn);

    turnUsages.push(turn.usage);
    lastEmptyReason = turn.emptyReason;
    // The same name the plain streaming path uses, so the answer gets the same notice.
    lastStopReason = turn.stopReason === "interrupted" ? "STREAM_INTERRUPTED" : turn.stopReason;

    if (options.signal?.aborted || turn.stopReason === "aborted") {
      await settleDispatchedTools(dispatchedInAttempt, options.signal);
      if (stoppedToAnswer && !options.signal?.aborted) continue;
      break;
    }

    if (
      turn.toolCalls.length === 0 &&
      !attemptStreamedText &&
      turn.text.length > 0 &&
      options.onDelta
    ) {
      didStreamDelta = emitText(turn.text) || didStreamDelta;
    }

    if (turn.stopReason !== "tool_use" || turn.toolCalls.length === 0) {
      if (
        turn.stopReason === "max_tokens" &&
        !options.disableAutoContinue &&
        continuationsUsed < maxOutputContinuations &&
        !options.signal?.aborted
      ) {
        if (turn.text) {
          continuationParts.push(turn.text);
        }
        finalText = continuationParts.join("");
        continuationsUsed += 1;
        if (turn.text.trim()) {
          conversationHistory.push({ role: "assistant", content: turn.text });
          conversationHistory.push({ role: "user", content: AUTO_CONTINUE_PROMPT });
          continuesAnswer = true;
        } else {
          askToContinue(wrapUp ? WRAP_UP_RETRY_PROMPT : EMPTY_MAX_TOKENS_CONTINUE_PROMPT);
        }
        continue;
      }
      // From here on, any further text is a new passage rather than the rest of this one.
      startsNewPassage = true;

      if (
        turn.stopReason !== "max_tokens" &&
        !turn.text.trim() &&
        (pendingPostToolTurn || !finalText.trim()) &&
        continuationParts.length === 0 &&
        toolTraces.length > 0 &&
        !hasSettledToolCall(toolTraces, "ask_question") &&
        emptyPostToolRecoveries < MAX_EMPTY_POST_TOOL_RECOVERIES &&
        !options.signal?.aborted
      ) {
        emptyPostToolRecoveries += 1;
        const nudge = hasOpenTodoItems(toolTraces)
          ? `${EMPTY_POST_TOOL_CONTINUE_PROMPT} Note: your todowrite list still has in-progress or pending items.`
          : EMPTY_POST_TOOL_CONTINUE_PROMPT;
        askToContinue(wrapUp ? WRAP_UP_RETRY_PROMPT : nudge);
        continue;
      }

      if (continuationParts.length > 0) {
        if (turn.text) {
          continuationParts.push(turn.text);
        }
        finalText = continuationParts.join("");
      } else if (turn.text) {
        finalText = turn.text;
      }
      if (turn.text.trim()) {
        pendingPostToolTurn = false;
      }

      if (options.signal?.aborted) break;
      const interruptions = [deadline, options.signal, options.steeringArrived?.()].filter(
        (signal) => signal !== undefined
      );
      const wakeupNotifications = wrapUp
        ? null
        : await options.waitForPendingWakeup?.(AbortSignal.any(interruptions));
      if (options.signal?.aborted) break;
      // Out of time or budget, a message has to wait for the next run.
      if (!wrapUp || wrapUp === "steps") takeSteeringNotes();
      if (
        wakeupNotifications?.length ||
        (mustWrapUp() && options.hasPendingWork?.()) ||
        steeringNotes.length > 0
      ) {
        if (turn.text) {
          conversationHistory.push({ role: "assistant", content: turn.text });
        }
        if (wakeupNotifications?.length) {
          conversationHistory.push({ role: "user", content: wakeupNotifications.join("\n\n") });
        }
        pendingPostToolTurn = true;
        continuationParts.length = 0;
        continuationsUsed = 0;
        continue;
      }
      break;
    }

    calledTools = true;
    pendingPostToolTurn = true;
    startsNewPassage = true;
    if (turn.text) lastRemark = turn.text;

    const assistantBlocks: Array<Record<string, unknown>> = [];
    if (turn.text) {
      assistantBlocks.push({ type: "text", text: turn.text });
    }
    for (const call of turn.toolCalls) {
      assistantBlocks.push({
        type: "tool_use",
        id: call.id,
        name: call.name,
        input: call.input,
        ...(call.thoughtSignature ? { thoughtSignature: call.thoughtSignature } : {}),
        ...(call.reasoningContent ? { reasoningContent: call.reasoningContent } : {}),
        ...(call.reasoningDetails ? { reasoningDetails: call.reasoningDetails } : {}),
      });
    }
    conversationHistory.push({ role: "assistant", content: assistantBlocks });

    const byCallId = new Map<string, Array<Promise<SettledToolOutcome>>>();
    for (const entry of dispatchedInAttempt) {
      const queue = byCallId.get(entry.callId);
      if (queue) {
        queue.push(entry.promise);
      } else {
        byCallId.set(entry.callId, [entry.promise]);
      }
    }

    const orderedPromises = turn.toolCalls.map((call) => {
      const alreadyDispatched = byCallId.get(call.id)?.shift();
      if (alreadyDispatched) {
        return alreadyDispatched;
      }
      return executeSingleToolCall(call, startedToolIdsInAttempt);
    });

    const settledTools = await Promise.all(orderedPromises);

    const toolResultBlocks: Array<Record<string, unknown>> = [];
    for (const entry of settledTools) {
      toolTraces.push(entry.trace, ...(entry.nested ?? []));
      toolResultBlocks.push(entry.result);
    }
    for (const { trace, images } of settledTools) {
      toolResultBlocks.push(...imageBlocks(trace.toolName, images));
    }
    conversationHistory.push({ role: "user", content: toolResultBlocks });

    // A posed question (quiz/explain/probe/problem...) hands the turn to the learner.
    if (settledTools.some((entry) => entry.trace.terminatesTurn === true)) {
      break;
    }
  }

  if (options.signal?.aborted) {
    throw toAbortError(options.signal);
  }

  const totalUsage = accumulateToolTurnUsage(turnUsages);
  const completion = resolveLoopCompletion({
    finalText,
    lastRemark,
    toolTraces,
    lastStopReason,
    wrapUp,
  });
  // The reader has only seen the remarks along the way, so the notice has to reach them too.
  if (completion.isNotice && options.onDelta) {
    startsNewPassage = true;
    didStreamDelta = emitText(completion.finalText) || didStreamDelta;
  }

  return {
    finalText: completion.finalText,
    iterations: iteration,
    toolTraces,
    stopReason: lastStopReason,
    modelUsed: options.adapter.modelUsed,
    providerUsed: options.adapter.providerId,
    ...(totalUsage ? { usage: totalUsage } : {}),
    streamedDelta: didStreamDelta,
    ...(completion.awaitingClarification ? { awaitingClarification: true } : {}),
    ...(completion.finalText.trim() || completion.awaitingClarification
      ? {}
      : { emptyReason: lastEmptyReason ?? describeEmptyStop(lastStopReason) }),
  };
}

function describeEmptyStop(stopReason: string): string {
  return stopReason === "max_tokens"
    ? "FINISH_REASON:MAX_TOKENS"
    : "The selected provider returned no text.";
}
