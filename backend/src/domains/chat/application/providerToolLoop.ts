import type { ChatAgentToolEvent, ProviderId } from "@charan-interiors/contracts";
import { createDoomLoopGuard, type DoomLoopGuard } from "./doomLoopGuard.js";
import { spillOversizedToolOutput } from "./toolOutputSpill.js";
import type { RunPermissionCoordinator } from "./toolPermissionGate.js";
import {
  accumulateToolTurnUsage,
  applyHistoryToolPruning,
  compactHistoryOnContextOverflow,
  runTurnWithResilience,
  toAbortError,
} from "./agentLoopResilience.js";
import type {
  SwarmToolCall,
  SwarmToolStreamEvent,
  SwarmToolTurnAdapter,
  SwarmToolTurnDefinition,
  SwarmToolTurnMessage,
  SwarmToolTurnResult,
  SwarmToolTurnUsage,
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
  maxTokens?: number;
  reserveModelCall?: import("./specialistBudget.js").ReserveModelCall;
  maxIterations?: number;
  signal?: AbortSignal;
  preloadSkills?: Array<{ name: string; body: string }>;
  onActivity?: (summary: string) => void;
  onDelta?: ((delta: string) => void) | undefined;
  onReasoningDelta?: ((delta: string) => void) | undefined;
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
  disableToolPruning?: boolean | undefined;
  pruneKeepRecentTurns?: number | undefined;
  maxOutputContinuations?: number | undefined;
  sleep?: ((ms: number, signal?: AbortSignal) => Promise<void>) | undefined;
  consumeSteeringNotes?: () => string[];
  consumePendingNotifications?: () => string[];
  waitForPendingWakeup?: (signal?: AbortSignal) => Promise<string[] | null>;
  registerHistoryAccessor?: (
    accessor: () => Array<{ role: "user" | "assistant"; content: unknown }>
  ) => void;
  executeCustomTool: (
    name: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
    context?: ProviderToolExecutionContext
  ) =>
    | Promise<{ content: string; isError?: boolean; terminatesTurn?: boolean }>
    | { content: string; isError?: boolean; terminatesTurn?: boolean };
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
}

interface SettledToolOutcome {
  trace: ProviderToolTrace;
  result: Record<string, unknown>;
}

const DEFAULT_MAX_OUTPUT_CONTINUATIONS = 2;
const MAX_EMPTY_POST_TOOL_RECOVERIES = 2;
const DEFAULT_PRUNE_KEEP_RECENT_TURNS = 2;
const DEFAULT_MAX_CONCURRENT_TOOLS = 6;
const AUTO_CONTINUE_PROMPT =
  "Your previous response reached the output token limit. Continue directly from where you stopped without repeating earlier sections.";
const EMPTY_MAX_TOKENS_CONTINUE_PROMPT =
  "Your previous turn reached the output token limit before producing a visible response or tool call. Execute your next required tool call or deliver a concise complete response now.";
const EMPTY_POST_TOOL_CONTINUE_PROMPT =
  "You executed tools above without calling the next required tool or returning a response to the user. Continue now: run any remaining needed tools (including `ask_question` if clarification/approval is required before proceeding), update `todowrite` statuses as tasks finish, and deliver your response.";

function hasSettledToolCall(traces: readonly ProviderToolTrace[], toolName: string): boolean {
  return traces.some((trace) => !trace.isError && trace.toolName === toolName);
}

function resolveLoopCompletion(params: {
  finalText: string;
  toolTraces: readonly ProviderToolTrace[];
  lastStopReason: string;
  reachedMaxIterations: boolean;
}): { finalText: string; awaitingClarification: boolean } {
  if (params.finalText.trim().length > 0) {
    return { finalText: params.finalText, awaitingClarification: false };
  }
  if (
    hasSettledToolCall(params.toolTraces, "ask_question") ||
    params.toolTraces.some((trace) => !trace.isError && trace.terminatesTurn === true)
  ) {
    return { finalText: "", awaitingClarification: true };
  }
  if (params.toolTraces.length === 0) {
    return { finalText: "", awaitingClarification: false };
  }
  if (params.reachedMaxIterations && params.lastStopReason === "tool_use") {
    return {
      finalText: hasOpenTodoItems(params.toolTraces)
        ? "Stopped after reaching the step limit before finishing all planned steps or delivering a final response. Please retry or narrow the request."
        : "Stopped after reaching the step limit before a final response was produced. Please retry or narrow the request.",
      awaitingClarification: false,
    };
  }
  if (params.lastStopReason === "max_tokens") {
    return {
      finalText:
        "The model reached its output token limit before producing a visible response. Please retry or switch to another model.",
      awaitingClarification: false,
    };
  }
  return {
    finalText: hasOpenTodoItems(params.toolTraces)
      ? "The model recorded plan steps but stopped before completing the remaining steps or asking the next question. Please retry or switch to another model."
      : "The model ran tools but stopped without producing a final response. Please retry or switch to another model.",
    awaitingClarification: false,
  };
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
 */
export async function runProviderToolLoop(
  options: ProviderToolLoopOptions
): Promise<ProviderToolLoopResult> {
  const maxIterations = options.maxIterations ?? 20;
  const maxOutputTokens = options.maxTokens ?? 4_096;
  const maxOutputContinuations = Math.max(
    0,
    Math.floor(options.maxOutputContinuations ?? DEFAULT_MAX_OUTPUT_CONTINUATIONS)
  );
  const agentId = options.agentId ?? "lead";
  const maxConcurrentTools =
    typeof options.maxConcurrentTools === "number" &&
    Number.isFinite(options.maxConcurrentTools) &&
    options.maxConcurrentTools >= 1
      ? Math.floor(options.maxConcurrentTools)
      : DEFAULT_MAX_CONCURRENT_TOOLS;
  let activeToolCount = 0;
  const toolSlotWaiters: Array<() => void> = [];
  const acquireToolSlot = async (signal?: AbortSignal): Promise<void> => {
    while (activeToolCount >= maxConcurrentTools) {
      if (signal?.aborted) throw toAbortError(signal);
      await new Promise<void>((resolve, reject) => {
        const onWake = () => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        };
        const onAbort = () => {
          const idx = toolSlotWaiters.indexOf(onWake);
          if (idx >= 0) toolSlotWaiters.splice(idx, 1);
          reject(toAbortError(signal));
        };
        toolSlotWaiters.push(onWake);
        signal?.addEventListener("abort", onAbort, { once: true });
      });
    }
    activeToolCount += 1;
  };
  const releaseToolSlot = (): void => {
    activeToolCount = Math.max(0, activeToolCount - 1);
    const next = toolSlotWaiters.shift();
    if (next) next();
  };
  const doomLoopGuard = options.disableDoomLoopGuard
    ? null
    : (options.doomLoopGuard ?? createDoomLoopGuard());
  const turnTools = toTurnDefinitions(options.tools);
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

  const executeSingleToolCall = async (
    call: SwarmToolCall,
    startedToolIds: Set<string>
  ): Promise<SettledToolOutcome> => {
    const inputPreview = (() => {
      try {
        const raw = JSON.stringify(call.input ?? {}, null, 2);
        return raw && raw !== "{}" ? raw.slice(0, 400) : undefined;
      } catch {
        return undefined;
      }
    })();
    if (!startedToolIds.has(call.id)) {
      startedToolIds.add(call.id);
      options.onToolEvent?.({
        id: call.id,
        agentId,
        toolName: call.name,
        status: "running",
        summary: `Running ${call.name}`,
        ...(inputPreview ? { input: inputPreview } : {}),
      });
    }
    const startedAt = Date.now();
    const emitTerminal = (status: "completed" | "failed", summary: string, output?: string) => {
      const outputPreview =
        typeof output === "string" && output.trim() ? output.trim().slice(0, 800) : undefined;
      options.onToolEvent?.({
        id: call.id,
        agentId,
        toolName: call.name,
        status,
        summary,
        durationMs: Math.max(0, Date.now() - startedAt),
        ...(inputPreview ? { input: inputPreview } : {}),
        ...(outputPreview ? { output: outputPreview } : {}),
      });
    };

    if (options.signal?.aborted) {
      emitTerminal("failed", `${call.name} cancelled`);
      return buildToolOutcome(call, "Error: Tool execution was cancelled.", true);
    }

    if (call.inputError === "invalid_arguments") {
      emitTerminal("failed", `Invalid arguments for ${call.name}`);
      return buildToolOutcome(call, "Error: Invalid JSON arguments for tool call.", true);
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
      const decision = await options.permissionCoordinator.evaluateToolCall(
        call.name,
        call.input,
        options.signal ? { signal: options.signal } : undefined
      );
      if (decision.decision === "deny") {
        emitTerminal("failed", `Permission denied for ${call.name}`);
        return buildToolOutcome(call, `Error: ${decision.reason}`, true);
      }
    }

    // Take a slot before narrating execution, so a queued call never shows as executing.
    const mustQueue = activeToolCount >= maxConcurrentTools || toolSlotWaiters.length > 0;
    if (mustQueue) {
      options.onActivity?.(`Queued ${call.name}`);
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
      await acquireToolSlot(options.signal);
      slot.held = true;
    } catch {
      emitTerminal("failed", `${call.name} cancelled`);
      return buildToolOutcome(call, "Error: Tool execution was cancelled.", true);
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
    options.onActivity?.(`Executing ${call.name}`);
    const executionContext: ProviderToolExecutionContext = {
      toolCallId: call.id,
      withoutToolSlot: async (task) => {
        if (!slot.held) return task();
        slot.held = false;
        releaseToolSlot();
        try {
          return await task();
        } finally {
          await acquireToolSlot(options.signal);
          slot.held = true;
        }
      },
    };
    let result: { content: string; isError?: boolean; terminatesTurn?: boolean };
    try {
      result = await options.executeCustomTool(
        call.name,
        call.input,
        options.signal,
        executionContext
      );
    } catch (err) {
      result = {
        content: `Error: ${err instanceof Error ? err.message : "Tool execution failed."}`,
        isError: true,
      };
    } finally {
      if (slot.held) {
        slot.held = false;
        releaseToolSlot();
      }
    }

    const isError = Boolean(result.isError);
    doomLoopGuard?.recordResult(call.name, call.input, isError);

    let finalContent = result.content;
    if (options.workspaceDir?.trim()) {
      const spilled = await spillOversizedToolOutput({
        toolName: call.name,
        output: result.content,
        workspaceDir: options.workspaceDir,
      });
      finalContent = spilled.content;
    }

    emitTerminal(
      isError ? "failed" : "completed",
      isError ? `${call.name} failed` : `Completed ${call.name}`,
      result.content
    );
    return buildToolOutcome(call, finalContent, isError, Boolean(result.terminatesTurn));
  };

  let iteration = 0;
  let finalText = "";
  let lastStopReason = "end_turn";
  let didStreamDelta = false;
  let continuationsUsed = 0;
  let emptyPostToolRecoveries = 0;
  let pendingPostToolTurn = false;
  const continuationParts: string[] = [];

  while (iteration < maxIterations) {
    if (options.signal?.aborted) break;

    const steeringNotes = options.consumeSteeringNotes?.() ?? [];
    if (steeringNotes.length > 0) {
      conversationHistory.push({
        role: "user",
        content: `[Mid-turn steering from user]:\n${steeringNotes.join("\n\n")}`,
      });
      options.onActivity?.(
        `Steered turn: ${steeringNotes[steeringNotes.length - 1]!.slice(0, 90)}`
      );
    }

    const pendingNotifications = options.consumePendingNotifications?.() ?? [];
    if (pendingNotifications.length > 0) {
      conversationHistory.push({
        role: "user",
        content: pendingNotifications.join("\n\n"),
      });
    }

    if (!options.disableToolPruning) {
      const pruned = applyHistoryToolPruning(conversationHistory, {
        keepRecentTurns: options.pruneKeepRecentTurns ?? DEFAULT_PRUNE_KEEP_RECENT_TURNS,
      });
      if (pruned.changed) {
        conversationHistory.splice(0, conversationHistory.length, ...pruned.history);
      }
    }

    iteration += 1;

    let attemptEmittedOutput = false;
    let attemptStreamedText = false;
    let dispatchedInAttempt: Array<{ callId: string; promise: Promise<SettledToolOutcome> }> = [];
    let startedToolIdsInAttempt = new Set<string>();

    const turn = await runTurnWithResilience({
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
      invoke: async (): Promise<SwarmToolTurnResult> => {
        attemptEmittedOutput = false;
        attemptStreamedText = false;
        dispatchedInAttempt = [];
        startedToolIdsInAttempt = new Set<string>();

        const reservation = options.reserveModelCall?.(maxOutputTokens);
        let result: SwarmToolTurnResult | undefined;
        try {
          const turnParams = {
            messages: [...conversationHistory],
            systemPrompt: options.systemInstruction,
            tools: turnTools,
            signal: options.signal ?? new AbortController().signal,
            maxOutputTokens: reservation?.maxOutputTokens ?? maxOutputTokens,
          };

          const shouldStream = Boolean(
            options.adapter.streamToolTurn &&
            options.stream !== false &&
            (options.stream === true || options.onDelta || options.onToolEvent)
          );
          if (shouldStream && options.adapter.streamToolTurn) {
            try {
              return (result = await options.adapter.streamToolTurn(
                turnParams,
                (event: SwarmToolStreamEvent) => {
                  if (event.type === "text_delta") {
                    if (event.delta.length > 0) {
                      attemptEmittedOutput = true;
                      attemptStreamedText = true;
                      didStreamDelta = true;
                      options.onDelta?.(event.delta);
                    }
                  } else if (event.type === "reasoning_delta") {
                    if (event.delta.length > 0) {
                      options.onReasoningDelta?.(event.delta);
                    }
                  } else if (event.type === "tool_call_start") {
                    startedToolIdsInAttempt.add(event.id);
                    options.onToolEvent?.({
                      id: event.id,
                      agentId,
                      toolName: event.name,
                      status: "running",
                      summary: `Running ${event.name}`,
                    });
                  } else if (event.type === "tool_call_ready") {
                    const promise = executeSingleToolCall(event.toolCall, startedToolIdsInAttempt);
                    dispatchedInAttempt.push({ callId: event.toolCall.id, promise });
                  }
                }
              ));
            } catch (err) {
              if (dispatchedInAttempt.length > 0) {
                const settleTools = Promise.allSettled(
                  dispatchedInAttempt.map((entry) => entry.promise)
                );
                if (options.signal?.aborted) {
                  await Promise.race([
                    settleTools,
                    new Promise<void>((resolve) => setTimeout(resolve, 250)),
                  ]);
                } else {
                  await settleTools;
                }
              }
              throw err;
            }
          }

          return (result = await options.adapter.runToolTurn(turnParams));
        } finally {
          reservation?.finish(result?.usage);
        }
      },
    });

    turnUsages.push(turn.usage);
    lastStopReason = turn.stopReason;

    if (options.signal?.aborted || turn.stopReason === "aborted") {
      if (dispatchedInAttempt.length > 0) {
        const settleTools = Promise.allSettled(dispatchedInAttempt.map((entry) => entry.promise));
        if (options.signal?.aborted) {
          await Promise.race([
            settleTools,
            new Promise<void>((resolve) => setTimeout(resolve, 250)),
          ]);
        } else {
          await settleTools;
        }
      }
      break;
    }

    if (
      turn.toolCalls.length === 0 &&
      !attemptStreamedText &&
      turn.text.length > 0 &&
      options.onDelta
    ) {
      didStreamDelta = true;
      options.onDelta(turn.text);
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
        } else {
          conversationHistory.push({ role: "user", content: EMPTY_MAX_TOKENS_CONTINUE_PROMPT });
        }
        continue;
      }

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
        conversationHistory.push({ role: "user", content: nudge });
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

      const wakeupNotifications = options.waitForPendingWakeup
        ? await options.waitForPendingWakeup(options.signal)
        : null;
      if (wakeupNotifications && wakeupNotifications.length > 0 && !options.signal?.aborted) {
        if (turn.text) {
          conversationHistory.push({ role: "assistant", content: turn.text });
        }
        conversationHistory.push({
          role: "user",
          content: wakeupNotifications.join("\n\n"),
        });
        pendingPostToolTurn = true;
        continuationParts.length = 0;
        continuationsUsed = 0;
        continue;
      }
      break;
    }

    pendingPostToolTurn = true;
    if (turn.text) {
      finalText = turn.text;
    }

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
      toolTraces.push(entry.trace);
      toolResultBlocks.push(entry.result);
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
    toolTraces,
    lastStopReason,
    reachedMaxIterations: iteration >= maxIterations,
  });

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
  };
}
