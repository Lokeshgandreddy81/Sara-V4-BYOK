import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ChatProgressEvent, ChatRequest } from "@charan-interiors/contracts";
import { processChatStream } from "../application/chat.service.js";
import {
  injectActiveRunSteering,
  registerActiveChatRun,
} from "../application/activeRunSteering.js";
import {
  DEFAULT_BENCHMARK_EPOCH_MS,
  DEFAULT_BENCHMARK_SEED,
  FakeBenchmarkClock,
} from "./fakeClock.js";
import {
  aggregateModeMetrics,
  scoreBenchmarkCallCost,
  type BenchmarkRunSample,
  type ModeBenchmarkSummary,
} from "./metrics.js";
import {
  BENCHMARK_ANTHROPIC_BASE_URL,
  BENCHMARK_OPENAI_BASE_URL,
  installOfflineBenchmarkTransport,
  type MockProviderReply,
} from "./mockProviderTransport.js";
import {
  BENCHMARK_MODE_TO_SWARM_MODE,
  OFFLINE_BENCHMARK_WORKLOADS,
  evaluateWorkloadAcceptance,
  type BenchmarkMode,
  type BenchmarkWorkloadFixture,
} from "./workloadFixtures.js";

export interface OfflineBenchmarkSuiteOptions {
  seed?: number;
  epochMs?: number;
  modes?: readonly BenchmarkMode[];
  workloads?: readonly BenchmarkWorkloadFixture[];
  /** Test-only negative-check hook: suppresses mid-run steering delivery. */
  disableSteeringDelivery?: boolean;
}

export interface OfflineBenchmarkReport {
  schemaVersion: "1.0";
  seed: number;
  epochMs: number;
  modes: Record<BenchmarkMode, ModeBenchmarkSummary>;
  samples: BenchmarkRunSample[];
  liveProviderMatrixStatus: {
    status: "blocked";
    reason: string;
    requiredEnvFile: "backend/.byok-live.env";
  };
}

const ALL_MODES: readonly BenchmarkMode[] = ["direct", "auto", "swarm"];

function hasToolNamed(body: Record<string, unknown>, toolName: string): boolean {
  const tools = body.tools;
  if (!Array.isArray(tools)) return false;
  return tools.some((tool) => {
    if (!tool || typeof tool !== "object") return false;
    const record = tool as Record<string, unknown>;
    if (record.name === toolName) return true;
    const fn = record.function as Record<string, unknown> | undefined;
    return fn?.name === toolName;
  });
}

function isSwarmPlannerRequest(bodyStr: string): boolean {
  return bodyStr.includes("Return ONLY JSON using this schema:") && bodyStr.includes("specialists");
}

/** A turn of Teamwork's dynamic lead: its tool loop over spawn_agent, wait_agent and friends. */
function isDynamicLeadTurn(body: Record<string, unknown>): boolean {
  return hasToolNamed(body, "spawn_agent") && hasToolNamed(body, "wait_agent");
}

/** A dynamic-lead specialist, which must answer with a JSON findings envelope. */
function isSpecialistRequest(bodyStr: string): boolean {
  return (
    bodyStr.includes("specialist, titled") ||
    bodyStr.includes("formatting the final specialist result")
  );
}

function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { name?: unknown; message?: unknown; cause?: unknown };
  if (err.name === "AbortError") return true;
  if (typeof err.message === "string" && /abort|cancel/i.test(err.message)) return true;
  return err.cause ? isAbortError(err.cause) : false;
}

async function runSingleWorkload(params: {
  mode: BenchmarkMode;
  workload: BenchmarkWorkloadFixture;
  clock: FakeBenchmarkClock;
  disableSteeringDelivery?: boolean;
}): Promise<BenchmarkRunSample> {
  const { mode, workload, clock, disableSteeringDelivery } = params;
  const controller = new AbortController();
  const runId = `bench_${mode}_${workload.id}`;
  const steerToken = `bench-steer-token-${mode}-${workload.id}`;
  const userId = `bench-offline-user:${mode}:${workload.id}`;

  let firstEvidenceAtMs: number | null = null;
  let steeringInjectedAtMs: number | null = null;
  let steeringDeliveredAtMs: number | null = null;

  const registeredRun = registerActiveChatRun({
    runId,
    ownerId: userId,
    steerToken,
    onCancel: () => controller.abort(),
  });

  const consumeSteeringNotes = (): string[] => {
    if (disableSteeringDelivery) {
      return [];
    }
    const notes = registeredRun.steering.consumeSteeringNotes();
    if (notes.length > 0 && steeringInjectedAtMs !== null && steeringDeliveredAtMs === null) {
      steeringDeliveredAtMs = clock.now();
    }
    return notes;
  };

  const runStartMs = clock.now();
  const baseUrl =
    workload.providerId === "anthropic" ? BENCHMARK_ANTHROPIC_BASE_URL : BENCHMARK_OPENAI_BASE_URL;

  let dynamicLeadTurns = 0;
  const transport = installOfflineBenchmarkTransport({
    clock,
    responder: ({ body, callIndex }): MockProviderReply => {
      const cancelSettlementDelayMs = workload.cancelProbe?.settlementDelayMs ?? 15;
      const bodyStr = JSON.stringify(body);

      // Explicit swarm planner call: return valid parsePlannerResponse JSON with >= 2 specialists
      // so the real planner path succeeds without falling back to a default plan.
      if (
        mode === "swarm" &&
        !hasToolNamed(body, "invoke_subagent") &&
        isSwarmPlannerRequest(bodyStr)
      ) {
        return {
          text: JSON.stringify({
            mode: "swarm",
            goal: workload.title,
            decisionAxis: null,
            specialists: [
              {
                id: "researcher",
                name: "Researcher",
                role: "Researcher",
                objective: `Analyze core requirements for: ${workload.title}`,
                doNotCover: [],
                allowedCapabilities: [],
                decisionAxis: null,
              },
              {
                id: "reviewer",
                name: "Reviewer",
                role: "Reviewer",
                objective: `Verify risks and edge cases for: ${workload.title}`,
                doNotCover: [],
                allowedCapabilities: [],
                decisionAxis: null,
              },
            ],
          }),
          inputTokens: Math.round(workload.mockUsage.inputTokens * 0.4),
          outputTokens: 80,
          latencyProfile: workload.latencyProfile,
          generationChunks: 2,
          cancelSettlementDelayMs,
        };
      }

      // Teamwork's dynamic lead (the product default): spawn two specialists, wait for them, then
      // answer. Only the lead's own turns carry spawn_agent and wait_agent.
      if (mode === "swarm" && isDynamicLeadTurn(body)) {
        dynamicLeadTurns += 1;
        if (dynamicLeadTurns === 1) {
          return {
            text: "Launching a researcher and a reviewer.",
            inputTokens: Math.round(workload.mockUsage.inputTokens * 0.45),
            outputTokens: 70,
            latencyProfile: workload.latencyProfile,
            generationChunks: 2,
            cancelSettlementDelayMs,
            toolCalls: [
              {
                id: `bench_spawn_researcher_${workload.id}`,
                name: "spawn_agent",
                input: {
                  title: "Researcher",
                  objective: `Analyze core requirements for: ${workload.title}`,
                },
              },
              {
                id: `bench_spawn_reviewer_${workload.id}`,
                name: "spawn_agent",
                input: {
                  title: "Reviewer",
                  objective: `Verify risks and edge cases for: ${workload.title}`,
                },
              },
            ],
          };
        }
        if (dynamicLeadTurns === 2) {
          return {
            text: "",
            inputTokens: Math.round(workload.mockUsage.inputTokens * 0.3),
            outputTokens: 20,
            latencyProfile: workload.latencyProfile,
            generationChunks: 1,
            cancelSettlementDelayMs,
            toolCalls: [
              { id: `bench_wait_${workload.id}`, name: "wait_agent", input: { mode: "all" } },
            ],
          };
        }
      }

      if (mode === "swarm" && isSpecialistRequest(bodyStr)) {
        return {
          text: JSON.stringify({
            confidence: "high",
            hasBlockingGap: false,
            axisPosition: null,
            headline: `Findings for ${workload.title}`,
            conclusion: "The assignment was analyzed within its bounds.",
            keyPoints: [
              { claim: "Scoped analysis completed.", basis: "reasoning", confidence: "high" },
            ],
            assumptions: [],
            gaps: [],
          }),
          inputTokens: Math.round(workload.mockUsage.inputTokens * 0.35),
          outputTokens: 120,
          latencyProfile: workload.latencyProfile,
          generationChunks: 2,
          cancelSettlementDelayMs,
        };
      }

      // In auto/swarm modes, if invoke_subagent is offered on call 0 for multi-step workloads,
      // delegate once so subagentExecutor + fetchProvider are genuinely exercised offline
      // and a genuine second primary turn calls consumeSteeringNotes() mid-run.
      const shouldDelegate =
        callIndex === 0 &&
        mode !== "direct" &&
        !workload.cancelProbe &&
        (mode === "swarm" ||
          workload.category === "multi_angle_synthesis" ||
          workload.category === "workspace_evidence" ||
          workload.category === "steering_control") &&
        hasToolNamed(body, "invoke_subagent");

      if (shouldDelegate) {
        return {
          text: "",
          inputTokens: Math.round(workload.mockUsage.inputTokens * 0.45),
          outputTokens: 60,
          latencyProfile: workload.latencyProfile,
          generationChunks: 2,
          cancelSettlementDelayMs,
          toolCalls: [
            {
              id: `bench_call_${mode}_${workload.id}`,
              name: "invoke_subagent",
              input: {
                role: "Researcher",
                type: "research",
                objective: `Gather evidence for: ${workload.title}`,
              },
            },
          ],
        };
      }

      // Behavior-dependent steering response: only include the expected steering keyword
      // when the injected steering note actually reached this provider request body.
      let replyText = workload.mockOutputByMode[mode];
      if (workload.steeringProbe && bodyStr.includes(workload.steeringProbe.note)) {
        replyText = `${replyText} Applied live steering: ${workload.steeringProbe.expectedKeyword} verification enabled.`;
      }

      return {
        text: replyText,
        inputTokens: workload.mockUsage.inputTokens,
        outputTokens: workload.mockUsage.outputTokens,
        latencyProfile: workload.latencyProfile,
        generationChunks: 4,
        cancelSettlementDelayMs,
      };
    },
    onStage: (event) => {
      // Mid-call steering injection on call 0 TTFB
      if (
        workload.steeringProbe &&
        event.callIndex === 0 &&
        event.stage === "ttfb" &&
        steeringInjectedAtMs === null
      ) {
        steeringInjectedAtMs = event.clockMs;
        injectActiveRunSteering({
          runId,
          ownerId: userId,
          steerToken,
          note: workload.steeringProbe.note,
        });
      }

      // Mid-call cancel interruption during generation chunks (or once abortAfterMs elapses)
      if (
        workload.cancelProbe &&
        !controller.signal.aborted &&
        (event.stage === "chunk" ||
          (event.stage === "ttfb" && event.elapsedMs >= workload.cancelProbe.abortAfterMs))
      ) {
        if (event.elapsedMs >= workload.cancelProbe.abortAfterMs || event.chunkIndex >= 2) {
          controller.abort();
        }
      }
    },
  });

  let outputText = "";
  let cancelled = false;
  let planningFallback = false;

  const onProgress = (event: ChatProgressEvent) => {
    if (firstEvidenceAtMs !== null) return;
    if (
      event.type === "swarm_agent_update" ||
      event.type === "swarm_tool_update" ||
      event.type === "swarm_message" ||
      event.type === "activity"
    ) {
      firstEvidenceAtMs = clock.now();
    }
  };

  try {
    const request: ChatRequest = {
      conversationId: `bench-conv-${mode}-${workload.id}`,
      messages: [{ role: "user", content: workload.prompt }],
      model: workload.model,
      ...(workload.customModel ? { customModel: workload.customModel } : {}),
      ...(workload.customProvider ? { customProvider: workload.customProvider } : {}),
      effort: workload.effort,
      swarmMode: BENCHMARK_MODE_TO_SWARM_MODE[mode],
    };

    const result = await processChatStream(
      request,
      {
        injectedApiKey: "sk-bench-offline-key-00000000000000000000",
        injectedBaseUrl: baseUrl,
        ...(workload.customProvider ? { customProvider: workload.customProvider } : {}),
        signal: controller.signal,
        userId,
        runId,
        steerToken,
        permissionMode: "auto",
        onProgress,
        steering: { ...registeredRun.steering, consumeSteeringNotes },
      },
      () => undefined
    );
    outputText = result.content ?? "";
    planningFallback = Boolean(result.swarmState?.planningFallback);
  } catch (error) {
    if (controller.signal.aborted || isAbortError(error)) {
      cancelled = true;
    } else {
      throw error;
    }
  } finally {
    registeredRun.unregister();
    transport.restore();
  }

  // Time to first evidence strictly from FakeBenchmarkClock (progress event or first call TTFB).
  const firstCompletedCall = transport.calls.find((call) => call.firstByteAtMs !== null);
  const resolvedFirstEvidenceAtMs = firstEvidenceAtMs ?? firstCompletedCall?.firstByteAtMs ?? null;
  const timeToFirstEvidenceMs =
    !cancelled && resolvedFirstEvidenceAtMs !== null
      ? Math.max(0, resolvedFirstEvidenceAtMs - runStartMs)
      : null;

  const totalLatencyMs = clock.elapsedSince(runStartMs);

  const inputTokens = transport.calls.reduce((sum, call) => sum + call.inputTokens, 0);
  const outputTokens = transport.calls.reduce((sum, call) => sum + call.outputTokens, 0);
  const totalTokens = inputTokens + outputTokens;

  const costAccounting = scoreBenchmarkCallCost({
    modelId: workload.customModel ?? workload.model,
    catalogModelId: workload.customModel ? undefined : workload.model,
    providerId: workload.providerId,
    inputTokens,
    outputTokens,
  });

  const abortedCall = transport.calls.find((call) => call.aborted && call.abortedAtMs !== null);
  const cancelLatencyMs =
    abortedCall && abortedCall.abortedAtMs !== null
      ? Math.max(0, abortedCall.finishedAtMs - abortedCall.abortedAtMs)
      : null;

  const steeringLatencyMs =
    steeringInjectedAtMs !== null && steeringDeliveredAtMs !== null
      ? Math.max(0, steeringDeliveredAtMs - steeringInjectedAtMs)
      : null;

  return {
    workloadId: workload.id,
    mode,
    accepted: evaluateWorkloadAcceptance(workload, outputText, cancelled),
    cancelled,
    timeToFirstEvidenceMs,
    totalLatencyMs,
    inputTokens,
    outputTokens,
    totalTokens,
    pricingStatus: costAccounting.pricingStatus,
    estimatedCostUsd: costAccounting.estimatedCostUsd ?? null,
    unpricedTokens: costAccounting.unpricedTokens ?? 0,
    providerCalls: transport.calls.length,
    planningFallback,
    steeringLatencyMs,
    cancelLatencyMs,
    dynamicLeadTurns,
  };
}

/**
 * Executes the full offline Direct vs. Auto vs. Swarm benchmark suite with a fixed seed,
 * a single deterministic FakeBenchmarkClock, isolated temporary storage paths, and zero
 * outbound network calls.
 */
export async function runOfflineBenchmarkSuite(
  options?: OfflineBenchmarkSuiteOptions
): Promise<OfflineBenchmarkReport> {
  const seed = options?.seed ?? DEFAULT_BENCHMARK_SEED;
  const epochMs = options?.epochMs ?? DEFAULT_BENCHMARK_EPOCH_MS;
  const modes = options?.modes ?? ALL_MODES;
  const workloads = options?.workloads ?? OFFLINE_BENCHMARK_WORKLOADS;
  const disableSteeringDelivery = options?.disableSteeringDelivery ?? false;

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "sara-offline-bench-"));
  const prevEnv = {
    CHAT_DB_PATH: process.env.CHAT_DB_PATH,
    SANDBOX_BASE_DIR: process.env.SANDBOX_BASE_DIR,
    KEY_STORAGE_DIR: process.env.KEY_STORAGE_DIR,
    SARA_UNIFIED_ORCHESTRATOR: process.env.SARA_UNIFIED_ORCHESTRATOR,
    SWARM_DYNAMIC_LEAD_ENABLED: process.env.SWARM_DYNAMIC_LEAD_ENABLED,
  };

  process.env.CHAT_DB_PATH = path.join(tmpDir, "chat-bench.sqlite");
  process.env.SANDBOX_BASE_DIR = path.join(tmpDir, "sandbox");
  process.env.KEY_STORAGE_DIR = path.join(tmpDir, "keys");
  process.env.SARA_UNIFIED_ORCHESTRATOR = "true";
  // Swarm mode measures Teamwork as shipped: the dynamic lead (see isDynamicLeadTurn).
  delete process.env.SWARM_DYNAMIC_LEAD_ENABLED;

  const clock = new FakeBenchmarkClock({ epochMs, seed });
  const samples: BenchmarkRunSample[] = [];

  try {
    await fs.mkdir(process.env.SANDBOX_BASE_DIR, { recursive: true });
    await fs.mkdir(process.env.KEY_STORAGE_DIR, { recursive: true });

    for (const mode of modes) {
      for (const workload of workloads) {
        const sample = await runSingleWorkload({
          mode,
          workload,
          clock,
          disableSteeringDelivery,
        });
        samples.push(sample);
      }
    }
  } finally {
    if (prevEnv.CHAT_DB_PATH === undefined) delete process.env.CHAT_DB_PATH;
    else process.env.CHAT_DB_PATH = prevEnv.CHAT_DB_PATH;
    if (prevEnv.SANDBOX_BASE_DIR === undefined) delete process.env.SANDBOX_BASE_DIR;
    else process.env.SANDBOX_BASE_DIR = prevEnv.SANDBOX_BASE_DIR;
    if (prevEnv.KEY_STORAGE_DIR === undefined) delete process.env.KEY_STORAGE_DIR;
    else process.env.KEY_STORAGE_DIR = prevEnv.KEY_STORAGE_DIR;
    if (prevEnv.SWARM_DYNAMIC_LEAD_ENABLED === undefined) {
      delete process.env.SWARM_DYNAMIC_LEAD_ENABLED;
    } else {
      process.env.SWARM_DYNAMIC_LEAD_ENABLED = prevEnv.SWARM_DYNAMIC_LEAD_ENABLED;
    }
    if (prevEnv.SARA_UNIFIED_ORCHESTRATOR === undefined) {
      delete process.env.SARA_UNIFIED_ORCHESTRATOR;
    } else {
      process.env.SARA_UNIFIED_ORCHESTRATOR = prevEnv.SARA_UNIFIED_ORCHESTRATOR;
    }
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }

  const modeSummaries = {
    direct: aggregateModeMetrics(
      "direct",
      samples.filter((s) => s.mode === "direct")
    ),
    auto: aggregateModeMetrics(
      "auto",
      samples.filter((s) => s.mode === "auto")
    ),
    swarm: aggregateModeMetrics(
      "swarm",
      samples.filter((s) => s.mode === "swarm")
    ),
  };

  return {
    schemaVersion: "1.0",
    seed,
    epochMs,
    modes: modeSummaries,
    samples,
    liveProviderMatrixStatus: {
      status: "blocked",
      reason: "T24/R1: Live provider matrix requires authorized keys in backend/.byok-live.env",
      requiredEnvFile: "backend/.byok-live.env",
    },
  };
}
