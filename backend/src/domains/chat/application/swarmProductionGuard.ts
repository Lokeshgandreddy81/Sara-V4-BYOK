import { AppError } from "../../../platform/errors/errors.js";
import {
  defaultSpendCircuitBreaker,
  estimateStepCostPaise,
  type SpendCircuitBreaker,
  type SpendReservationReason,
} from "../../../platform/billing/spendCircuitBreaker.js";
import {
  DurableStepRunner,
  type DurableStepCheckpointStore,
} from "../../../platform/cron/durableStepRunner.js";
import type { LlmGenerateParams } from "../providers/llm.service.js";
import type { AgentSessionRequest, SwarmLlmDeps } from "./agentSwarmOrchestrator.js";
import type { SwarmToolTurnAdapter } from "./swarmToolTurnAdapter.js";

export class SwarmSpendCapExceededError extends AppError {
  readonly code = "SPEND_CAP_EXCEEDED" as const;
  readonly reason: SpendReservationReason;

  constructor(reason: SpendReservationReason) {
    super(
      `Swarm run halted by INR spend circuit breaker (${reason}).`,
      402
    );
    this.name = "SwarmSpendCapExceededError";
    this.reason = reason;
  }
}

function estimateParamsInputChars(params: Pick<LlmGenerateParams, "messages" | "systemInstruction">): number {
  let chars = typeof params.systemInstruction === "string" ? params.systemInstruction.length : 0;
  if (Array.isArray(params.messages)) {
    for (const msg of params.messages) {
      if (typeof msg.content === "string") chars += msg.content.length;
    }
  }
  return chars;
}

export class SwarmSpendGuard {
  private readonly userId: string;
  private readonly breaker: SpendCircuitBreaker;
  private runSpentPaise = 0;
  private reservationQueue: Promise<void> = Promise.resolve();

  constructor(params: { userId: string; breaker?: SpendCircuitBreaker }) {
    this.userId = params.userId;
    this.breaker = params.breaker ?? defaultSpendCircuitBreaker;
  }

  getRunSpentPaise(): number {
    return this.runSpentPaise;
  }

  async reserveStep(params: { inputChars: number; outputTokens?: number }): Promise<number> {
    const execute = async (): Promise<number> => {
      const estimatedPaise = estimateStepCostPaise({
        inputTokens: Math.max(100, Math.ceil(params.inputChars / 4)),
        outputTokens: params.outputTokens ?? 1000,
        inputUsdPerMillion: 3,
        outputUsdPerMillion: 15,
      });
      const reservation = await this.breaker.checkAndReservePersistent({
        userId: this.userId,
        estimatedPaise,
        runSpentPaise: this.runSpentPaise,
      });
      if (!reservation.allowed) {
        throw new SwarmSpendCapExceededError(reservation.reason);
      }
      this.runSpentPaise += reservation.reservedPaise;
      return reservation.reservedPaise;
    };
    const next = this.reservationQueue.then(execute, execute);
    this.reservationQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }
}

export function wrapSwarmDepsWithSpendGuard(
  deps: SwarmLlmDeps,
  guard: SwarmSpendGuard
): SwarmLlmDeps {
  return {
    ...deps,
    generateChat: async (params: LlmGenerateParams) => {
      await guard.reserveStep({
        inputChars: estimateParamsInputChars(params),
        outputTokens: params.maxOutputTokens ?? 1000,
      });
      return deps.generateChat(params);
    },
    generateChatStream: async (params: LlmGenerateParams, onDelta: (delta: string) => void) => {
      await guard.reserveStep({
        inputChars: estimateParamsInputChars(params),
        outputTokens: params.maxOutputTokens ?? 1500,
      });
      return deps.generateChatStream(params, onDelta);
    },
    ...(deps.runAgentSession
      ? {
          runAgentSession: async (request: AgentSessionRequest) => {
            await guard.reserveStep({
              inputChars: estimateParamsInputChars(request.params),
              outputTokens: request.params.maxOutputTokens ?? 1000,
            });
            return deps.runAgentSession!(request);
          },
        }
      : {}),
  };
}

function estimateToolTurnInputChars(
  turnParams: Pick<
    import("./swarmToolTurnAdapter.js").SwarmToolTurnParams,
    "systemPrompt" | "messages"
  >
): number {
  let chars = typeof turnParams.systemPrompt === "string" ? turnParams.systemPrompt.length : 0;
  for (const msg of turnParams.messages) {
    if (typeof msg.content === "string") {
      chars += msg.content.length;
    } else if (Array.isArray(msg.content)) {
      chars += JSON.stringify(msg.content).length;
    }
  }
  return chars;
}

export function wrapSwarmAdapterWithSpendGuard(
  adapter: SwarmToolTurnAdapter,
  guard: SwarmSpendGuard
): SwarmToolTurnAdapter {
  return {
    ...adapter,
    runToolTurn: async (turnParams) => {
      await guard.reserveStep({
        inputChars: estimateToolTurnInputChars(turnParams),
        outputTokens: turnParams.maxOutputTokens ?? 1000,
      });
      return adapter.runToolTurn(turnParams);
    },
    ...(adapter.streamToolTurn
      ? {
          streamToolTurn: async (turnParams, onEvent) => {
            await guard.reserveStep({
              inputChars: estimateToolTurnInputChars(turnParams),
              outputTokens: turnParams.maxOutputTokens ?? 1500,
            });
            return adapter.streamToolTurn!(turnParams, onEvent);
          },
        }
      : {}),
  };
}

export function createSwarmDurableRunner(params: {
  runId: string;
  parentTraceparent?: string | null;
  checkpoints?: DurableStepCheckpointStore;
}): DurableStepRunner {
  return new DurableStepRunner({
    runId: params.runId,
    ...(params.parentTraceparent ? { parentTraceparent: params.parentTraceparent } : {}),
    ...(params.checkpoints ? { checkpoints: params.checkpoints } : {}),
  });
}
