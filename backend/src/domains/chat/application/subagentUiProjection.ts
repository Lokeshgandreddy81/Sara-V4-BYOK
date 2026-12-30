import { randomUUID } from "node:crypto";
import {
  CHAT_SWARM_LIMITS,
  ChatSubagentAccountingSchema,
  SubagentAttemptRecordSchema,
  SubagentContextManifestSchema,
  SubagentEffectiveAccessSchema,
  SubagentRunMetadataSchema,
  SubagentSteeringReceiptSchema,
} from "@charan-interiors/contracts";
import type {
  ChatAgentMessage,
  ChatAgentToolEvent,
  ChatProgressEvent,
  ChatSubagentNode,
  ChatSubagentStatus,
  ChatSubagentAccounting,
  ChatSwarmPhase,
  ChatSwarmState,
  SubagentAttemptRecord,
  SubagentContextManifest,
  SubagentEffectiveAccess,
  SubagentRunMetadata,
  SubagentSteeringReceipt,
} from "@charan-interiors/contracts";
import {
  SubagentRunRepository,
  type SubagentRunTranscriptMessage,
} from "../repositories/subagentRunRepository.js";
import { MAX_EARLIER_AGENTS, threadToSave, type AgentThreadMessage } from "./agentThread.js";
import { SUBAGENT_WORKER_ID, subagentLeaseExpiry } from "./subagentWorkerLease.js";
import { redactSecretsString } from "../../../platform/observability/logger.js";

const MAX_NODE_STEERING_RECEIPTS = 50;
const MAX_NODE_ATTEMPTS = 30;

/** Child session details shown in the inspector and persisted as run metadata. */
export interface SubagentSessionDetails {
  contextManifest?: SubagentContextManifest | undefined;
  effectiveAccess?: SubagentEffectiveAccess | undefined;
  steeringReceipts?: SubagentSteeringReceipt[] | undefined;
  attempts?: SubagentAttemptRecord[] | undefined;
}

/**
 * Validates session details against the shared schemas. Unknown keys (such as a
 * server `basePath`) are stripped, and an invalid field is dropped on its own.
 */
export function sanitizeSubagentSessionDetails(
  input: SubagentSessionDetails
): Partial<Pick<ChatSubagentNode, keyof SubagentSessionDetails>> {
  const contextManifest = input.contextManifest
    ? SubagentContextManifestSchema.safeParse(input.contextManifest)
    : undefined;
  const effectiveAccess = input.effectiveAccess
    ? SubagentEffectiveAccessSchema.safeParse(input.effectiveAccess)
    : undefined;
  const steeringReceipts = input.steeringReceipts
    ?.slice(-MAX_NODE_STEERING_RECEIPTS)
    .map((receipt) => SubagentSteeringReceiptSchema.safeParse(receipt))
    .flatMap((parsed) => (parsed.success ? [parsed.data] : []));
  const attempts = input.attempts
    ?.slice(-MAX_NODE_ATTEMPTS)
    .map((attempt) => SubagentAttemptRecordSchema.safeParse(attempt))
    .flatMap((parsed) => (parsed.success ? [parsed.data] : []));
  return {
    ...(contextManifest?.success ? { contextManifest: contextManifest.data } : {}),
    ...(effectiveAccess?.success ? { effectiveAccess: effectiveAccess.data } : {}),
    ...(steeringReceipts?.length ? { steeringReceipts } : {}),
    ...(attempts?.length ? { attempts } : {}),
  };
}

/** Run metadata for a projected node; each field is validated on its own. */
function nodeRunMetadata(node: ChatSubagentNode): SubagentRunMetadata {
  const candidate: Record<string, unknown> = {
    modelId: node.modelId,
    catalogModelId: node.catalogModelId,
    providerId: node.providerId,
    usage: node.usage,
    pricingStatus: node.pricingStatus,
    pricingVersion: node.pricingVersion,
    estimatedCostUsd: node.estimatedCostUsd,
    unpricedTokens: node.unpricedTokens,
    billedCostUsd: node.billedCostUsd,
    contextManifest: node.contextManifest,
    effectiveAccess: node.effectiveAccess,
    steeringReceipts: node.steeringReceipts,
  };
  const metadata: Record<string, unknown> = {};
  const shape = SubagentRunMetadataSchema.shape;
  for (const [key, value] of Object.entries(candidate)) {
    if (value === undefined) continue;
    const parsed = shape[key as keyof typeof shape].safeParse(value);
    if (parsed.success && parsed.data !== undefined) metadata[key] = parsed.data;
  }
  return metadata as SubagentRunMetadata;
}

const TERMINAL_SUBAGENT_STATUSES = new Set<ChatSubagentStatus>([
  "completed",
  "failed",
  "cancelled",
  "timed_out",
  "aborted",
  "closed",
  "released",
]);

export interface SubagentUiPersistenceConfig {
  repository?: SubagentRunRepository | undefined;
  userId: string;
  conversationId: string;
}

export interface SubagentUiProjector {
  ensureStarted: (goal?: string) => void;
  setGoal: (goal: string) => void;
  setPhase: (phase: ChatSwarmPhase) => void;
  upsertAgent: (
    agent: ChatSubagentAccounting &
      SubagentSessionDetails & {
        id: string;
        name: string;
        role: string;
        objective: string;
        status: ChatSubagentStatus;
        /** The agent that started this one. Left out for the agents of the lead. */
        parentAgentId?: string;
        handoffFrom?: string[];
        startedAt?: number;
        durationMs?: number;
        summary?: string;
        currentAction?: string;
        /** The whole conversation of the agent so far, to be saved with it. */
        transcript?: readonly SubagentRunTranscriptMessage[];
        /** Saved with the agent, so that later answers still know its type. */
        customType?: SubagentRunMetadata["customType"];
        skipPersistence?: boolean;
      }
  ) => void;
  /** Adds or advances a steering receipt on a projected child and persists it. */
  recordSteeringReceipt: (agentId: string, receipt: SubagentSteeringReceipt) => void;
  appendMessage: (message: {
    id?: string;
    from: string;
    to: string;
    round?: number;
    content: string;
    kind?: ChatAgentMessage["kind"];
    status?: ChatAgentMessage["status"];
    handoffContracts?: ChatAgentMessage["handoffContracts"];
  }) => void;
  recordToolEvent: (event: ChatAgentToolEvent) => void;
  /** Saves what an agent read and wrote, once its run is saved. */
  saveThread: (agentId: string, thread: AgentThreadMessage[]) => void;
  finalize: (outcome?: "completed" | "failed" | "cancelled") => ChatSwarmState | undefined;
  flushPersistence: () => Promise<void>;
  getSnapshot: () => ChatSwarmState | undefined;
}

export function createSubagentUiProjector(params: {
  swarmId?: string;
  defaultGoal?: string;
  onProgress?: ((event: ChatProgressEvent) => void) | undefined;
  persistence?: SubagentUiPersistenceConfig | undefined;
}): SubagentUiProjector {
  const swarmId = params.swarmId ?? `orch-${randomUUID().slice(0, 8)}`;
  let started = false;
  let finalized = false;
  let messageSequence = 0;
  let persistenceRepo = params.persistence?.repository;
  let persistenceChain: Promise<void> = Promise.resolve();
  const state: ChatSwarmState = {
    swarmId,
    goal: (params.defaultGoal || "Orchestrating delegated subagents").slice(0, 160),
    phase: "planning",
    toolsAvailable: true,
    agents: [],
    messages: [],
    toolEvents: [],
  };

  // Serialize best-effort DB writes so child appends observe their parent upsertRun row.
  const enqueuePersistence = (
    task: (repo: SubagentRunRepository, persistence: SubagentUiPersistenceConfig) => Promise<void>
  ): void => {
    const persistence = params.persistence;
    if (!persistence) return;
    persistenceChain = persistenceChain
      .then(async () => {
        persistenceRepo ??= new SubagentRunRepository();
        await task(persistenceRepo, persistence);
      })
      .catch(() => undefined);
  };

  const resolveAgentByIdentifier = (identifier: string): ChatSubagentNode | undefined =>
    state.agents.find((agent) => agent.id === identifier) ??
    state.agents.find((agent) => agent.name === identifier);

  /** Agents whose conversation is saved whole. What is said about them is not added to it. */
  const agentsWithTranscript = new Set<string>();

  const persistAgentNode = (
    node: ChatSubagentNode,
    transcript?: readonly SubagentRunTranscriptMessage[],
    customType?: SubagentRunMetadata["customType"]
  ): void => {
    const now = Date.now();
    const isTerminal = TERMINAL_SUBAGENT_STATUSES.has(node.status);
    const finishedAt = isTerminal
      ? node.startedAt !== undefined && node.durationMs !== undefined
        ? node.startedAt + node.durationMs
        : now
      : null;

    enqueuePersistence(async (repo, persistence) => {
      await repo.upsertRun(persistence.userId, {
        id: node.id,
        conversationId: persistence.conversationId,
        parentRunId: state.swarmId,
        ...(node.parentAgentId ? { parentAgentId: node.parentAgentId } : {}),
        role: node.name,
        typeName: node.role,
        objective: node.objective,
        status: node.status,
        ...(node.status === "running" ||
        node.status === "queued" ||
        node.status === "waiting_approval"
          ? { workerId: SUBAGENT_WORKER_ID, leaseExpiresAt: subagentLeaseExpiry(now) }
          : {}),
        ...(node.startedAt !== undefined ? { startedAt: node.startedAt } : {}),
        updatedAt: now,
        finishedAt,
        ...(node.summary !== undefined
          ? { summary: node.summary }
          : node.status === "running"
            ? { summary: null }
            : {}),
        ...(node.status === "failed" && node.summary !== undefined ? { error: node.summary } : {}),
        ...(transcript ? { messages: [...transcript] } : {}),
        metadata: { ...nodeRunMetadata(node), ...(customType ? { customType } : {}) },
      });
    });
  };

  const ensureStarted = (goal?: string) => {
    if (finalized) return;
    if (goal?.trim()) {
      state.goal = goal.trim().slice(0, 160);
    }
    if (started) return;
    started = true;
    params.onProgress?.({
      type: "swarm_started",
      swarmId: state.swarmId,
      goal: state.goal,
      agents: [],
      toolsAvailable: true,
    });
    params.onProgress?.({
      type: "swarm_phase",
      swarmId: state.swarmId,
      phase: "spawning",
    });
    state.phase = "spawning";
  };

  const setGoal = (goal: string) => {
    if (finalized) return;
    const trimmed = goal.trim().slice(0, 160);
    if (!trimmed) return;
    state.goal = trimmed;
    if (!started) ensureStarted(trimmed);
  };

  const setPhase = (phase: ChatSwarmPhase) => {
    if (!started) ensureStarted();
    if (state.phase === phase) return;
    state.phase = phase;
    params.onProgress?.({
      type: "swarm_phase",
      swarmId: state.swarmId,
      phase,
    });
  };

  const upsertAgent: SubagentUiProjector["upsertAgent"] = (input) => {
    if (finalized) return;
    if (!started) ensureStarted();
    const existingIndex = state.agents.findIndex((a) => a.id === input.id);
    if (existingIndex < 0 && state.agents.length >= CHAT_SWARM_LIMITS.agents) {
      return;
    }

    const accounting = ChatSubagentAccountingSchema.safeParse(input);
    const node: ChatSubagentNode = {
      id: input.id.slice(0, 96),
      name: input.name.slice(0, 80),
      role: input.role.slice(0, 100),
      objective: input.objective.slice(0, 320),
      status: input.status,
      ...(input.parentAgentId ? { parentAgentId: input.parentAgentId.slice(0, 96) } : {}),
      ...(input.handoffFrom?.length
        ? { handoffFrom: input.handoffFrom.slice(0, CHAT_SWARM_LIMITS.handoffFrom) }
        : {}),
      ...(accounting.success ? accounting.data : {}),
      ...(input.startedAt !== undefined ? { startedAt: input.startedAt } : {}),
      ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
      ...(input.summary !== undefined ? { summary: input.summary.slice(0, 4_000) } : {}),
      ...(input.currentAction !== undefined
        ? { currentAction: input.currentAction.slice(0, 140) }
        : {}),
      ...sanitizeSubagentSessionDetails(input),
    };

    if (existingIndex >= 0) {
      const prev = state.agents[existingIndex]!;
      const merged: ChatSubagentNode = { ...prev, ...node };
      if (node.status === "running" && node.summary === undefined) {
        delete merged.summary;
      }
      if (TERMINAL_SUBAGENT_STATUSES.has(node.status)) {
        delete merged.currentAction;
      }
      state.agents[existingIndex] = merged;
    } else {
      state.agents.push(node);
    }

    if (node.status === "running" && state.phase === "spawning") {
      setPhase("deliberating");
    }

    const savedAgent = state.agents[existingIndex >= 0 ? existingIndex : state.agents.length - 1]!;
    params.onProgress?.({
      type: "swarm_agent_update",
      swarmId: state.swarmId,
      agent: savedAgent,
    });
    if (!input.skipPersistence) {
      if (input.transcript) agentsWithTranscript.add(savedAgent.id);
      // The agent goes on writing to its transcript, and saving waits its turn.
      persistAgentNode(savedAgent, input.transcript && [...input.transcript], input.customType);
    }
  };

  const saveThread: SubagentUiProjector["saveThread"] = (runId, thread) => {
    const saved = { messages: threadToSave(thread), savedAt: Date.now() };
    enqueuePersistence((repo, { userId, conversationId }) =>
      repo.saveThread(userId, { conversationId, runId, keep: MAX_EARLIER_AGENTS }, saved)
    );
  };

  const recordSteeringReceipt: SubagentUiProjector["recordSteeringReceipt"] = (
    agentId,
    receipt
  ) => {
    if (finalized) return;
    const index = state.agents.findIndex((agent) => agent.id === agentId);
    const parsed = SubagentSteeringReceiptSchema.safeParse(receipt);
    if (index < 0 || !parsed.success) return;
    const agent = state.agents[index]!;
    const receipts = [...(agent.steeringReceipts ?? [])];
    const existing = receipts.findIndex((item) => item.id === parsed.data.id);
    if (existing >= 0) {
      receipts[existing] = {
        ...receipts[existing]!,
        ...parsed.data,
        createdAt: Math.min(receipts[existing]!.createdAt, parsed.data.createdAt),
      };
    } else {
      receipts.push(parsed.data);
    }
    const updated: ChatSubagentNode = {
      ...agent,
      steeringReceipts: receipts.slice(-MAX_NODE_STEERING_RECEIPTS),
    };
    state.agents[index] = updated;
    params.onProgress?.({ type: "swarm_agent_update", swarmId: state.swarmId, agent: updated });
    const stored = updated.steeringReceipts!.find((item) => item.id === parsed.data.id)!;
    enqueuePersistence((repo, persistence) =>
      repo.appendSteeringReceipt(persistence.userId, agentId, stored)
    );
  };

  const appendMessage: SubagentUiProjector["appendMessage"] = (input) => {
    if (finalized) return;
    if (!started) ensureStarted();
    const suffix = `-msg-${++messageSequence}`;
    const message: ChatAgentMessage = {
      id: input.id?.slice(0, 96) ?? `${swarmId.slice(0, 96 - suffix.length)}${suffix}`,
      from: input.from.slice(0, 80),
      to: input.to.slice(0, 80),
      round: Math.max(1, input.round ?? 1),
      content: input.content.slice(0, 600),
      ...(input.kind ? { kind: input.kind } : { kind: "update" }),
      ...(input.status ? { status: input.status } : { status: "completed" }),
      ...(input.handoffContracts?.length
        ? { handoffContracts: input.handoffContracts.slice(0, CHAT_SWARM_LIMITS.handoffFrom) }
        : {}),
    };
    if (state.messages.length >= CHAT_SWARM_LIMITS.messages) {
      state.messages.shift();
    }
    state.messages.push(message);
    params.onProgress?.({
      type: "swarm_message",
      swarmId: state.swarmId,
      message,
    });

    const fromAgent = resolveAgentByIdentifier(message.from);
    const toAgent = resolveAgentByIdentifier(message.to);
    const createdAt = Date.now();
    if (fromAgent && !agentsWithTranscript.has(fromAgent.id)) {
      enqueuePersistence((repo, persistence) =>
        repo.appendTranscriptMessage(persistence.userId, fromAgent.id, {
          role: "assistant",
          content: message.content,
          createdAt,
        })
      );
    }
    if (toAgent && toAgent.id !== fromAgent?.id && !agentsWithTranscript.has(toAgent.id)) {
      enqueuePersistence((repo, persistence) =>
        repo.appendTranscriptMessage(persistence.userId, toAgent.id, {
          role: "user",
          content: message.content,
          createdAt,
        })
      );
    }
  };

  const recordToolEvent: SubagentUiProjector["recordToolEvent"] = (event) => {
    if (finalized) return;
    if (!started) ensureStarted();
    const trimmedId = event.id.trim().slice(0, 120);
    if (!trimmedId) return;
    const target =
      typeof event.target === "string"
        ? redactSecretsString(event.target).trim().slice(0, 120)
        : "";
    const input =
      typeof event.input === "string" ? redactSecretsString(event.input).trim().slice(0, 400) : "";
    const output =
      typeof event.output === "string"
        ? redactSecretsString(event.output).trim().slice(0, 800)
        : "";
    const toolEvent: ChatAgentToolEvent = {
      id: trimmedId,
      agentId: event.agentId.slice(0, 120),
      toolName: event.toolName.slice(0, 80),
      status: event.status,
      summary: redactSecretsString(event.summary).slice(0, 240),
      ...(typeof event.durationMs === "number" &&
      Number.isFinite(event.durationMs) &&
      event.durationMs >= 0
        ? { durationMs: event.durationMs }
        : {}),
      ...(target ? { target } : {}),
      ...(input ? { input } : {}),
      ...(output ? { output } : {}),
    };
    const existingIndex = state.toolEvents.findIndex((item) => item.id === toolEvent.id);
    if (existingIndex >= 0) {
      state.toolEvents[existingIndex] = toolEvent;
    } else {
      if (state.toolEvents.length >= CHAT_SWARM_LIMITS.toolEvents) {
        state.toolEvents.shift();
      }
      state.toolEvents.push(toolEvent);
    }
    params.onProgress?.({
      type: "swarm_tool_update",
      swarmId: state.swarmId,
      toolEvent,
    });

    const matchedAgent = resolveAgentByIdentifier(toolEvent.agentId);
    if (matchedAgent && (matchedAgent.status === "running" || matchedAgent.status === "queued")) {
      const nextAction =
        toolEvent.status === "running"
          ? (toolEvent.summary || `Running ${toolEvent.toolName}`).slice(0, 140)
          : undefined;
      const agentIdx = state.agents.findIndex((a) => a.id === matchedAgent.id);
      if (agentIdx >= 0) {
        const updatedAgent: ChatSubagentNode = { ...state.agents[agentIdx]! };
        if (nextAction) updatedAgent.currentAction = nextAction;
        else delete updatedAgent.currentAction;
        state.agents[agentIdx] = updatedAgent;
        params.onProgress?.({
          type: "swarm_agent_update",
          swarmId: state.swarmId,
          agent: updatedAgent,
        });
      }
    }
    const targetRunId = matchedAgent?.id ?? toolEvent.agentId;
    enqueuePersistence((repo, persistence) =>
      repo.appendToolEvent(persistence.userId, targetRunId, toolEvent)
    );
  };

  const finalize = (
    outcome: "completed" | "failed" | "cancelled" = "completed"
  ): ChatSwarmState | undefined => {
    if (!started) {
      finalized = true;
      return undefined;
    }
    if (!finalized) {
      finalized = true;
      for (const [index, agent] of state.agents.entries()) {
        if (
          agent.status === "running" ||
          agent.status === "queued" ||
          agent.status === "waiting_approval"
        ) {
          // Previously emitted events and queued writes retain their original status.
          const cancelled: ChatSubagentNode = {
            ...agent,
            status: "cancelled",
            summary: "Parent run ended before this subagent completed.",
          };
          delete cancelled.currentAction;
          state.agents[index] = cancelled;
          params.onProgress?.({
            type: "swarm_agent_update",
            swarmId: state.swarmId,
            agent: cancelled,
          });
          persistAgentNode(cancelled);
        }
      }
      setPhase(outcome);
    }
    return {
      ...state,
      agents: state.agents.map((a) => ({ ...a })),
      messages: state.messages.map((m) => ({ ...m })),
      toolEvents: state.toolEvents.map((e) => ({ ...e })),
    };
  };

  return {
    ensureStarted,
    setGoal,
    setPhase: (phase) => {
      if (!finalized) setPhase(phase);
    },
    upsertAgent,
    recordSteeringReceipt,
    appendMessage,
    recordToolEvent,
    saveThread,
    finalize,
    flushPersistence: () => persistenceChain,
    getSnapshot: () =>
      started
        ? {
            ...state,
            agents: state.agents.map((a) => ({ ...a })),
            messages: state.messages.map((m) => ({ ...m })),
            toolEvents: state.toolEvents.map((e) => ({ ...e })),
          }
        : undefined,
  };
}
