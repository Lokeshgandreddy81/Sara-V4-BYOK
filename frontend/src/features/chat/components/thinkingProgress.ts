import type {
  ChatAgentArchetype,
  ChatAgentMessage,
  ChatAgentToolEvent,
  ChatClarificationRequest,
  ChatProgressTask,
  ChatSubagentNode,
  ChatSwarmPhase,
  ChatSwarmState,
  ConfidenceLevel,
  EnvelopeParseStatus,
  PlannedDecisionAxis,
  SpecialistEnvelope,
} from "@charan-interiors/contracts";
import {
  CHAT_ACTIVITY_LIMITS,
  CHAT_AGENT_ARCHETYPES,
  CHAT_SWARM_LIMITS,
  ChatSubagentAccountingSchema,
  MAX_PLAN_TASKS,
  TypedHandoffContractSchema,
} from "@charan-interiors/contracts";
import { isLiveSubagentStatus } from "../state/workspaceNavigation";

export interface LiveChatActivity {
  id: string;
  /** `note`: a message the user sent while Sara was working, at the point where Sara read it. */
  kind: "wait" | "agent" | "tool" | "thought" | "note";
  summary: string;
  phase?: string;
  status?: "active" | "completed" | "failed";
  toolName?: string;
  target?: string;
  input?: string;
  output?: string;
  /** What the model was thinking, as far as it has been sent, or what the user wrote. */
  text?: string;
  /** How much of the answer was written when this began. */
  textOffset?: number;
  /** Milliseconds from the start of the run to the start of this. */
  startedAtMs?: number;
  durationMs?: number;
}

export type LiveChatProgress =
  | { mode: "status"; summary: string; activities?: LiveChatActivity[] }
  | { mode: "tasks"; tasks: ChatProgressTask[]; activities?: LiveChatActivity[] }
  /** `tasks`: the plan that the agents work on, if Sara made one. */
  | {
      mode: "swarm";
      swarm: ChatSwarmState;
      tasks?: ChatProgressTask[];
      activities?: LiveChatActivity[];
    };

/** The plan of a run, also while agents work on it. */
export function planTasks(progress: LiveChatProgress | null): ChatProgressTask[] | undefined {
  return progress && progress.mode !== "status" ? progress.tasks : undefined;
}

const isOver = (phase: ChatSwarmPhase) =>
  phase === "completed" || phase === "cancelled" || phase === "failed";

/** The team of a run that was stopped or broke off. Nobody works any more. */
export function endSwarm(swarm: ChatSwarmState, outcome: "cancelled" | "failed"): ChatSwarmState {
  return reconcileTerminalSwarm(swarm, isOver(swarm.phase) ? swarm.phase : outcome);
}

function reconcileTerminalSwarm(swarm: ChatSwarmState, phase: ChatSwarmPhase): ChatSwarmState {
  if (!isOver(phase)) return { ...swarm, phase };
  const agentStatus =
    phase === "completed" ? "completed" : phase === "cancelled" ? "cancelled" : "failed";
  const eventStatus =
    phase === "completed" ? "completed" : phase === "cancelled" ? "failed" : "failed";
  return {
    ...swarm,
    phase,
    agents: swarm.agents.map((agent) =>
      isLiveSubagentStatus(agent.status) ? { ...agent, status: agentStatus } : agent
    ),
    toolEvents: swarm.toolEvents.map((event) =>
      event.status === "running" ? { ...event, status: eventStatus } : event
    ),
  };
}

function safeActivitySummary(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\p{Cc}/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(?:[A-Za-z]:\\|\/)(?:[^\s/\\]+[\\/])+[^\s]*/g, "workspace file")
    .slice(0, 180);
}

function safeActivityDetail(value: unknown, maxLen = 600): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.trim().slice(0, maxLen);
  return cleaned || undefined;
}

const MAX_THOUGHT_CHARS = 12_000;

function joinThought(before: string | undefined, next: string | undefined): string | undefined {
  return next ? `${before ?? ""}${next}`.slice(0, MAX_THOUGHT_CHARS) : before;
}

function safeCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : undefined;
}

/** Ends steps that a stopped or broken run left open, without claiming they finished. */
export function settleActivities(activities: readonly LiveChatActivity[]): LiveChatActivity[] {
  return activities.map((activity) => {
    if (activity.status !== "active") return activity;
    const { status: _status, ...rest } = activity;
    return activity.kind === "thought" ? { ...rest, status: "completed" } : rest;
  });
}

/** Drops the oldest steps over the limit. What the user said goes last. */
function newestActivities(
  activities: readonly LiveChatActivity[],
  limit: number
): LiveChatActivity[] {
  let surplus = activities.length - limit;
  return activities.filter((activity) => activity.kind === "note" || surplus-- <= 0).slice(-limit);
}

/**
 * The steps as they are saved with the message. The server refuses a message whose steps are over
 * the limits, so long ones are cut here rather than losing the answer.
 */
export function activitiesToSave(activities: readonly LiveChatActivity[]): LiveChatActivity[] {
  return newestActivities(settleActivities(activities), CHAT_ACTIVITY_LIMITS.activities).map(
    (activity) => ({
      ...activity,
      ...(activity.text && activity.text.length > CHAT_ACTIVITY_LIMITS.thoughtText
        ? { text: `${activity.text.slice(0, CHAT_ACTIVITY_LIMITS.thoughtText - 1)}…` }
        : {}),
    })
  );
}

function addActivity(
  current: LiveChatProgress | null,
  item: LiveChatActivity
): LiveChatProgress | null {
  if (!current) return current;
  const activities = current.activities ?? [];
  const existingIndex = activities.findIndex((activity) => activity.id === item.id);
  const nextActivities =
    existingIndex >= 0
      ? activities.map((activity, index) =>
          index === existingIndex
            ? {
                ...activity,
                ...item,
                // Where and when a step began is settled by its first event.
                textOffset: activity.textOffset ?? item.textOffset,
                startedAtMs: activity.startedAtMs ?? item.startedAtMs,
                text: item.kind === "note" ? item.text : joinThought(activity.text, item.text),
                input: item.input ?? activity.input,
                output: item.output ?? activity.output,
                target: item.target ?? activity.target,
                toolName: item.toolName ?? activity.toolName,
                durationMs: item.durationMs ?? activity.durationMs,
              }
            : activity
        )
      : newestActivities([...activities, item], 120);
  return { ...current, activities: nextActivities };
}

/** The next state of the same run. The steps so far stay, and so does the plan under the agents. */
function continueRun<T extends LiveChatProgress>(current: LiveChatProgress | null, next: T): T {
  const tasks = next.mode === "swarm" ? planTasks(current) : undefined;
  return {
    ...next,
    ...(tasks ? { tasks } : {}),
    ...(current?.activities?.length ? { activities: current.activities } : {}),
  };
}

const SWARM_PHASES = new Set<ChatSwarmPhase>([
  "planning",
  "spawning",
  "deliberating",
  "handoffs",
  "verifying",
  "synthesizing",
  "completed",
  "failed",
  "cancelled",
]);
const SUBAGENT_STATUSES = new Set([
  "queued",
  "running",
  "waiting_approval",
  "idle",
  "closed",
  "aborted",
  "completed",
  "released",
  "failed",
  "timed_out",
  "cancelled",
]);
const REVIEW_STATUSES = new Set(["pending", "completed", "failed", "not_required"]);
const AGENT_MESSAGE_KINDS = new Set<NonNullable<ChatAgentMessage["kind"]>>([
  "update",
  "verification",
  "followup",
  "handoff",
  "reconciliation",
  "decision",
  "finding",
  "blocker",
  "artifact",
  "question",
]);
const CURRENT_ACTION_MAX_CHARS = 200;

function normalizeAgentMessageKind(value: unknown): ChatAgentMessage["kind"] | undefined {
  return typeof value === "string" &&
    AGENT_MESSAGE_KINDS.has(value as NonNullable<ChatAgentMessage["kind"]>)
    ? (value as NonNullable<ChatAgentMessage["kind"]>)
    : undefined;
}

/** Invalid contracts are dropped one by one; they never discard the message that carries them. */
function normalizeHandoffContracts(value: unknown): ChatAgentMessage["handoffContracts"] {
  if (!Array.isArray(value)) return undefined;
  const contracts = value.slice(0, CHAT_SWARM_LIMITS.handoffFrom).flatMap((item) => {
    const parsed = TypedHandoffContractSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
  return contracts.length > 0 ? contracts : undefined;
}

function normalizeCurrentAction(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value
    .replace(/\p{Cc}/gu, " ")
    .trim()
    .slice(0, CURRENT_ACTION_MAX_CHARS);
  return text || undefined;
}
const AGENT_ARCHETYPES = new Set<ChatAgentArchetype>(CHAT_AGENT_ARCHETYPES);

function normalizeDecisionAxis(value: unknown): PlannedDecisionAxis | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const axis = value as Record<string, unknown>;
  if (
    typeof axis.axisId !== "string" ||
    typeof axis.question !== "string" ||
    !Array.isArray(axis.allowedPositions)
  )
    return null;
  const allowedPositions = axis.allowedPositions
    .filter(
      (position): position is string => typeof position === "string" && Boolean(position.trim())
    )
    .slice(0, 4)
    .map((position) => position.slice(0, 48));
  return allowedPositions.length >= 2
    ? { axisId: axis.axisId.slice(0, 48), question: axis.question.slice(0, 180), allowedPositions }
    : null;
}

function normalizeSpecialistEnvelope(value: unknown): SpecialistEnvelope | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const envelope = value as Record<string, unknown>;
  const confidence = envelope.confidence;
  const parseStatus = envelope.parseStatus;
  if (
    (confidence !== "high" && confidence !== "medium" && confidence !== "low") ||
    (parseStatus !== "strict_json" &&
      parseStatus !== "repaired_json" &&
      parseStatus !== "prose_fallback") ||
    typeof envelope.headline !== "string" ||
    typeof envelope.conclusion !== "string" ||
    typeof envelope.hasBlockingGap !== "boolean" ||
    !Array.isArray(envelope.keyPoints) ||
    !Array.isArray(envelope.assumptions) ||
    !Array.isArray(envelope.gaps)
  )
    return null;
  const keyPoints = envelope.keyPoints.slice(0, 5).flatMap((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const point = value as Record<string, unknown>;
    if (
      typeof point.claim !== "string" ||
      (point.basis !== "tool_evidence" &&
        point.basis !== "user_context" &&
        point.basis !== "reasoning" &&
        point.basis !== "assumption") ||
      (point.confidence !== "high" && point.confidence !== "medium" && point.confidence !== "low")
    )
      return [];
    const evidenceRefs = Array.isArray(point.evidenceRefs)
      ? point.evidenceRefs
          .filter((ref): ref is string => typeof ref === "string" && Boolean(ref.trim()))
          .slice(0, 8)
      : undefined;
    return [
      {
        claim: point.claim.slice(0, 220),
        basis: point.basis as SpecialistEnvelope["keyPoints"][number]["basis"],
        confidence: point.confidence as ConfidenceLevel,
        ...(evidenceRefs && evidenceRefs.length > 0 ? { evidenceRefs } : {}),
      },
    ];
  });
  const cleanStrings = (items: unknown[], limit: number) =>
    items
      .filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
      .slice(0, limit)
      .map((item) => item.trim().slice(0, 220));
  const rawAxis = envelope.axisPosition;
  const axisPosition =
    rawAxis && typeof rawAxis === "object" && !Array.isArray(rawAxis)
      ? (rawAxis as Record<string, unknown>)
      : null;
  const normalized: SpecialistEnvelope = {
    confidence: confidence as ConfidenceLevel,
    unverifiedAssumptionsCount: Math.max(0, Number(envelope.unverifiedAssumptionsCount) || 0),
    hasBlockingGap: envelope.hasBlockingGap,
    axisPosition:
      axisPosition &&
      typeof axisPosition.axisId === "string" &&
      typeof axisPosition.position === "string"
        ? { axisId: axisPosition.axisId.slice(0, 48), position: axisPosition.position.slice(0, 48) }
        : null,
    headline: envelope.headline.slice(0, 180),
    conclusion: envelope.conclusion.slice(0, 900),
    keyPoints,
    assumptions: cleanStrings(envelope.assumptions, 4),
    gaps: cleanStrings(envelope.gaps, 3),
    parseStatus: parseStatus as EnvelopeParseStatus,
    ...(parseStatus === "prose_fallback" && typeof envelope.rawFallbackText === "string"
      ? { rawFallbackText: envelope.rawFallbackText.slice(0, 4_000) }
      : {}),
  };
  return normalized;
}

export function normalizeChatSwarmState(value: unknown): ChatSwarmState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.swarmId !== "string" ||
    !candidate.swarmId.trim() ||
    typeof candidate.goal !== "string" ||
    typeof candidate.phase !== "string" ||
    !SWARM_PHASES.has(candidate.phase as ChatSwarmPhase) ||
    (candidate.planningFallback !== undefined && typeof candidate.planningFallback !== "boolean") ||
    !Array.isArray(candidate.agents) ||
    candidate.agents.length > CHAT_SWARM_LIMITS.agents
  ) {
    return null;
  }

  const agents: ChatSubagentNode[] = [];
  for (const rawAgent of candidate.agents) {
    if (!rawAgent || typeof rawAgent !== "object" || Array.isArray(rawAgent)) return null;
    const agent = rawAgent as Record<string, unknown>;
    if (
      typeof agent.id !== "string" ||
      !agent.id.trim() ||
      typeof agent.name !== "string" ||
      typeof agent.role !== "string" ||
      typeof agent.objective !== "string" ||
      (agent.delegatedInstruction !== undefined &&
        typeof agent.delegatedInstruction !== "string") ||
      typeof agent.status !== "string" ||
      !SUBAGENT_STATUSES.has(agent.status) ||
      (agent.reviewStatus !== undefined &&
        (typeof agent.reviewStatus !== "string" || !REVIEW_STATUSES.has(agent.reviewStatus)))
    ) {
      return null;
    }
    const decisionAxis =
      agent.decisionAxis === null ? null : normalizeDecisionAxis(agent.decisionAxis);
    const specialistResult = normalizeSpecialistEnvelope(agent.specialistResult);
    const toolSummaryCandidate = agent.toolSummary;
    let toolSummary: ChatSubagentNode["toolSummary"];
    if (
      toolSummaryCandidate &&
      typeof toolSummaryCandidate === "object" &&
      !Array.isArray(toolSummaryCandidate)
    ) {
      const summary = toolSummaryCandidate as Record<string, unknown>;
      if (
        typeof summary.calls === "number" &&
        Number.isInteger(summary.calls) &&
        summary.calls > 0 &&
        summary.calls <= 100 &&
        typeof summary.grounded === "number" &&
        Number.isInteger(summary.grounded) &&
        summary.grounded >= 0 &&
        summary.grounded <= summary.calls &&
        typeof summary.partialEvidence === "boolean"
      ) {
        toolSummary = {
          calls: summary.calls,
          grounded: summary.grounded,
          partialEvidence: summary.partialEvidence,
        };
      }
    }
    // Invalid optional accounting must not discard the worker's terminal result.
    const accounting = ChatSubagentAccountingSchema.safeParse(agent);
    agents.push({
      ...(accounting.success ? accounting.data : {}),
      id: agent.id,
      name: agent.name,
      role: agent.role,
      objective: agent.objective,
      ...(Array.isArray(agent.doNotCover)
        ? {
            doNotCover: agent.doNotCover
              .filter((item): item is string => typeof item === "string")
              .slice(0, 4)
              .map((item) => item.slice(0, 160)),
          }
        : {}),
      ...(typeof agent.parentAgentId === "string" && agent.parentAgentId.trim()
        ? { parentAgentId: agent.parentAgentId.trim().slice(0, 96) }
        : {}),
      ...(Array.isArray(agent.handoffFrom)
        ? {
            handoffFrom: agent.handoffFrom
              .filter((item): item is string => typeof item === "string")
              .slice(0, CHAT_SWARM_LIMITS.handoffFrom)
              .map((item) => item.trim().slice(0, 96))
              .filter(Boolean),
          }
        : {}),
      ...(Array.isArray(agent.scratchFiles)
        ? {
            scratchFiles: agent.scratchFiles
              .filter((item): item is string => typeof item === "string")
              .slice(0, 8)
              .map((item) => item.trim().slice(0, 160))
              .filter(Boolean),
          }
        : {}),
      ...(typeof agent.archetype === "string" &&
      AGENT_ARCHETYPES.has(agent.archetype as ChatAgentArchetype)
        ? { archetype: agent.archetype as ChatAgentArchetype }
        : {}),
      ...(decisionAxis !== null
        ? { decisionAxis }
        : agent.decisionAxis === null
          ? { decisionAxis: null }
          : {}),
      ...(typeof agent.delegatedInstruction === "string"
        ? { delegatedInstruction: agent.delegatedInstruction.slice(0, 4_000) }
        : {}),
      status: agent.status as ChatSubagentNode["status"],
      ...(typeof agent.reviewStatus === "string"
        ? { reviewStatus: agent.reviewStatus as NonNullable<ChatSubagentNode["reviewStatus"]> }
        : {}),
      ...(normalizeCurrentAction(agent.currentAction) !== undefined
        ? { currentAction: normalizeCurrentAction(agent.currentAction)! }
        : {}),
      ...(agent.recoveryStatus === "primary_model" || agent.recoveryStatus === "transient_retry"
        ? { recoveryStatus: agent.recoveryStatus }
        : {}),
      ...(typeof agent.summary === "string" ? { summary: agent.summary.slice(0, 4_000) } : {}),
      ...(specialistResult ? { specialistResult } : {}),
      ...(toolSummary ? { toolSummary } : {}),
      ...(typeof agent.releaseReason === "string"
        ? { releaseReason: agent.releaseReason.slice(0, 280) }
        : {}),
      ...(typeof agent.durationMs === "number" &&
      Number.isFinite(agent.durationMs) &&
      agent.durationMs >= 0
        ? { durationMs: agent.durationMs }
        : {}),
      ...(typeof agent.startedAt === "number" &&
      Number.isFinite(agent.startedAt) &&
      agent.startedAt >= 0
        ? { startedAt: agent.startedAt }
        : {}),
    });
  }

  const delegatedContext: NonNullable<ChatSwarmState["delegatedContext"]> = [];
  if (candidate.delegatedContext !== undefined) {
    if (!Array.isArray(candidate.delegatedContext) || candidate.delegatedContext.length > 10)
      return null;
    for (const rawMessage of candidate.delegatedContext) {
      if (!rawMessage || typeof rawMessage !== "object" || Array.isArray(rawMessage)) return null;
      const message = rawMessage as Record<string, unknown>;
      if (
        (message.role !== "user" && message.role !== "assistant") ||
        typeof message.content !== "string"
      )
        return null;
      delegatedContext.push({ role: message.role, content: message.content.slice(0, 40_000) });
    }
  }
  if (candidate.toolsAvailable !== undefined && typeof candidate.toolsAvailable !== "boolean")
    return null;

  if (!Array.isArray(candidate.messages) || candidate.messages.length > CHAT_SWARM_LIMITS.messages)
    return null;
  const messages: ChatAgentMessage[] = [];
  for (const rawMessage of candidate.messages) {
    if (!rawMessage || typeof rawMessage !== "object" || Array.isArray(rawMessage)) return null;
    const message = rawMessage as Record<string, unknown>;
    if (
      typeof message.id !== "string" ||
      typeof message.from !== "string" ||
      typeof message.to !== "string" ||
      typeof message.round !== "number" ||
      !Number.isInteger(message.round) ||
      message.round < 1 ||
      typeof message.content !== "string" ||
      (message.status !== undefined &&
        message.status !== "sent" &&
        message.status !== "completed" &&
        message.status !== "failed")
    ) {
      return null;
    }
    messages.push({
      id: message.id,
      from: message.from,
      to: message.to,
      round: message.round,
      content: message.content.slice(0, 1_000),
      ...(normalizeAgentMessageKind(message.kind)
        ? { kind: normalizeAgentMessageKind(message.kind)! }
        : {}),
      ...(message.status === "sent" || message.status === "completed" || message.status === "failed"
        ? { status: message.status }
        : {}),
      ...(normalizeHandoffContracts(message.handoffContracts)
        ? { handoffContracts: normalizeHandoffContracts(message.handoffContracts)! }
        : {}),
    });
  }

  const toolEvents: ChatAgentToolEvent[] = [];
  if (candidate.toolEvents !== undefined) {
    if (
      !Array.isArray(candidate.toolEvents) ||
      candidate.toolEvents.length > CHAT_SWARM_LIMITS.toolEvents
    )
      return null;
    for (const rawToolEvent of candidate.toolEvents) {
      if (!rawToolEvent || typeof rawToolEvent !== "object" || Array.isArray(rawToolEvent))
        return null;
      const event = rawToolEvent as Record<string, unknown>;
      if (
        typeof event.id !== "string" ||
        typeof event.agentId !== "string" ||
        typeof event.toolName !== "string" ||
        typeof event.summary !== "string" ||
        (event.status !== "running" && event.status !== "completed" && event.status !== "failed")
      )
        return null;
      const target = typeof event.target === "string" ? event.target.trim().slice(0, 120) : "";
      const input = typeof event.input === "string" ? event.input.trim().slice(0, 400) : "";
      const output = typeof event.output === "string" ? event.output.trim().slice(0, 800) : "";
      const trimmedId = event.id.trim().slice(0, 120);
      if (!trimmedId) return null;
      toolEvents.push({
        id: trimmedId,
        agentId: event.agentId.slice(0, 120),
        toolName: event.toolName.slice(0, 80),
        status: event.status,
        summary: event.summary.slice(0, 240),
        ...(typeof event.durationMs === "number" &&
        Number.isFinite(event.durationMs) &&
        event.durationMs >= 0
          ? { durationMs: Math.round(event.durationMs) }
          : {}),
        ...(target ? { target } : {}),
        ...(input ? { input } : {}),
        ...(output ? { output } : {}),
      });
    }
  }

  const rawDigest = candidate.digest;
  const digest =
    rawDigest && typeof rawDigest === "object" && !Array.isArray(rawDigest)
      ? (() => {
          const d = rawDigest as Record<string, unknown>;
          const agreedDecisions = Array.isArray(d.agreedDecisions)
            ? d.agreedDecisions
                .flatMap((item) => {
                  if (!item || typeof item !== "object" || Array.isArray(item)) return [];
                  const rec = item as Record<string, unknown>;
                  if (typeof rec.topic !== "string" || typeof rec.decision !== "string") return [];
                  const topic = rec.topic.trim().slice(0, 80);
                  const decision = rec.decision.trim().slice(0, 240);
                  return topic && decision ? [{ topic, decision }] : [];
                })
                .slice(0, 6)
            : [];
          const unresolvedCaveats = Array.isArray(d.unresolvedCaveats)
            ? d.unresolvedCaveats
                .filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
                .map((item) => item.trim().slice(0, 200))
                .slice(0, 6)
            : [];
          const agentTakeaways: NonNullable<ChatSwarmState["digest"]>["agentTakeaways"] =
            Array.isArray(d.agentTakeaways)
              ? d.agentTakeaways
                  .flatMap((item): NonNullable<ChatSwarmState["digest"]>["agentTakeaways"] => {
                    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
                    const rec = item as Record<string, unknown>;
                    if (typeof rec.title !== "string" || typeof rec.takeaway !== "string")
                      return [];
                    const title = rec.title.trim().slice(0, 80);
                    const takeaway = rec.takeaway.trim().slice(0, 240);
                    if (!title || !takeaway) return [];
                    return [
                      {
                        title,
                        takeaway,
                        ...(rec.archetype === "explorer" ||
                        rec.archetype === "analyst" ||
                        rec.archetype === "critic" ||
                        rec.archetype === "planner"
                          ? { archetype: rec.archetype }
                          : {}),
                        ...(typeof rec.decisionAxis === "string"
                          ? { decisionAxis: rec.decisionAxis }
                          : {}),
                        ...(rec.confidence === "high" ||
                        rec.confidence === "medium" ||
                        rec.confidence === "low"
                          ? { confidence: rec.confidence }
                          : {}),
                      },
                    ];
                  })
                  .slice(0, CHAT_SWARM_LIMITS.agents)
              : [];
          return agreedDecisions.length || unresolvedCaveats.length || agentTakeaways.length
            ? { agreedDecisions, agentTakeaways, unresolvedCaveats }
            : undefined;
        })()
      : undefined;

  return {
    swarmId: candidate.swarmId,
    goal: candidate.goal.slice(0, 160),
    phase: candidate.phase as ChatSwarmPhase,
    ...(typeof candidate.planningFallback === "boolean"
      ? { planningFallback: candidate.planningFallback }
      : {}),
    ...(candidate.delegatedContext !== undefined ? { delegatedContext } : {}),
    ...(typeof candidate.toolsAvailable === "boolean"
      ? { toolsAvailable: candidate.toolsAvailable }
      : {}),
    agents,
    messages,
    toolEvents,
    ...(digest ? { digest } : {}),
  };
}

function validTasks(value: unknown): ChatProgressTask[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_PLAN_TASKS) return null;
  const ids = new Set<string>();
  const tasks: ChatProgressTask[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const candidate = item as Record<string, unknown>;
    if (
      typeof candidate.id !== "string" ||
      !/^[a-z0-9][a-z0-9_-]{0,31}$/i.test(candidate.id) ||
      typeof candidate.title !== "string" ||
      candidate.title.trim().length < 3 ||
      ids.has(candidate.id)
    ) {
      return null;
    }
    ids.add(candidate.id);
    tasks.push({
      id: candidate.id,
      title: candidate.title.trim().slice(0, 80),
      status: "pending",
    });
  }
  return tasks;
}

export function applyChatProgressEvent(
  current: LiveChatProgress | null,
  raw: Record<string, unknown>
): LiveChatProgress | null {
  if (raw.type === "clarification") return current;
  if (raw.type === "activity") {
    const kind = raw.kind;
    const status = raw.status;
    if (
      kind !== "wait" &&
      kind !== "agent" &&
      kind !== "tool" &&
      kind !== "thought" &&
      kind !== "note"
    ) {
      return current;
    }
    if (
      status !== undefined &&
      status !== "active" &&
      status !== "completed" &&
      status !== "failed"
    ) {
      return current;
    }
    const summary = safeActivitySummary(raw.summary);
    if (!summary) return current;
    const activities = current?.activities ?? [];
    const fallbackBase = `${kind}:${summary}:${typeof raw.phase === "string" ? raw.phase : ""}`;
    const existingSame = activities.filter(
      (a) => a.id.startsWith("activity-auto:") && a.kind === kind && a.summary === summary
    ).length;
    const id =
      typeof raw.id === "string" && raw.id.trim()
        ? raw.id.slice(0, 96)
        : `activity-auto:${fallbackBase.slice(0, 80)}:${existingSame}`;
    const input = safeActivityDetail(raw.input, 400);
    const output = safeActivityDetail(raw.output, 800);
    const target = safeActivityDetail(raw.target, 160);
    const toolName = safeActivityDetail(raw.toolName, 80);
    const durationMs = safeCount(raw.durationMs);
    const textOffset = safeCount(raw.textOffset);
    const startedAtMs = safeCount(raw.startedAtMs);
    const hasText = kind === "thought" || kind === "note";
    const text = hasText && typeof raw.delta === "string" ? raw.delta : undefined;
    return addActivity(current, {
      id,
      kind,
      summary,
      ...(typeof raw.phase === "string" ? { phase: raw.phase.slice(0, 48) } : {}),
      ...(status ? { status } : {}),
      ...(toolName ? { toolName } : {}),
      ...(target ? { target } : {}),
      ...(input ? { input } : {}),
      ...(output ? { output } : {}),
      ...(text ? { text } : {}),
      ...(textOffset !== undefined ? { textOffset } : {}),
      ...(startedAtMs !== undefined ? { startedAtMs } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
    });
  }
  if (raw.type === "swarm_started") {
    const swarmId = typeof raw.swarmId === "string" ? raw.swarmId : "";
    const goal = typeof raw.goal === "string" ? raw.goal : "";
    const agents = Array.isArray(raw.agents) ? raw.agents : [];
    const swarm = normalizeChatSwarmState({
      swarmId,
      goal,
      phase: "planning",
      ...(typeof raw.planningFallback === "boolean"
        ? { planningFallback: raw.planningFallback }
        : {}),
      ...(Array.isArray(raw.delegatedContext) ? { delegatedContext: raw.delegatedContext } : {}),
      ...(typeof raw.toolsAvailable === "boolean" ? { toolsAvailable: raw.toolsAvailable } : {}),
      agents,
      messages: [],
      toolEvents: [],
    });
    if (!swarm) return current;
    return continueRun(current, {
      mode: "swarm",
      swarm,
    });
  }
  if (raw.type === "done") {
    const swarm = normalizeChatSwarmState(raw.swarmState);
    if (swarm) {
      const terminalPhase =
        swarm.phase === "failed" || swarm.phase === "cancelled" ? swarm.phase : "completed";
      return continueRun(current, {
        mode: "swarm",
        swarm: reconcileTerminalSwarm(swarm, terminalPhase),
      });
    }
    if (current && current.mode === "swarm") {
      return continueRun(current, {
        mode: "swarm",
        swarm: reconcileTerminalSwarm(current.swarm, "completed"),
      });
    }
    return current;
  }
  if (raw.type === "swarm_phase") {
    if (!current || current.mode !== "swarm" || current.swarm.swarmId !== raw.swarmId) {
      return current;
    }
    const phase = raw.phase as ChatSwarmPhase;
    if (!SWARM_PHASES.has(phase)) return current;
    return continueRun(current, {
      mode: "swarm",
      swarm: reconcileTerminalSwarm(current.swarm, phase),
    });
  }
  if (raw.type === "swarm_agent_update") {
    if (!current || current.mode !== "swarm" || current.swarm.swarmId !== raw.swarmId) {
      return current;
    }
    const rawAgent = raw.agent as Record<string, unknown> | undefined;
    const rawId = typeof rawAgent?.id === "string" ? rawAgent.id.trim() : "";
    if (!rawId) return current;
    const existing = current.swarm.agents.find((a) => a.id === rawId);
    const candidate = existing ? { ...existing, ...rawAgent, id: rawId } : rawAgent;
    const normalized = normalizeChatSwarmState({
      swarmId: current.swarm.swarmId,
      goal: current.swarm.goal,
      phase: current.swarm.phase,
      agents: [candidate],
      messages: [],
    });
    const updated = normalized?.agents[0];
    if (!updated?.id) return current;
    const exists = Boolean(existing);
    if (!exists && current.swarm.agents.length >= CHAT_SWARM_LIMITS.agents) return current;
    const agents = exists
      ? current.swarm.agents.map((a) => {
          if (a.id !== updated.id) return a;
          const merged = { ...a, ...updated };
          if (updated.status === "running" && rawAgent?.summary === undefined) {
            delete merged.summary;
          }
          // Agent updates carry the full node: a missing currentAction means the step ended.
          if (rawAgent?.currentAction === undefined) {
            delete merged.currentAction;
          }
          return merged;
        })
      : [...current.swarm.agents, updated];
    return continueRun(current, {
      mode: "swarm",
      swarm: { ...current.swarm, agents },
    });
  }
  if (raw.type === "swarm_message") {
    if (!current || current.mode !== "swarm" || current.swarm.swarmId !== raw.swarmId) {
      return current;
    }
    const rawMsg = raw.message as Record<string, unknown> | undefined;
    if (
      !rawMsg ||
      typeof rawMsg.id !== "string" ||
      !rawMsg.id.trim() ||
      typeof rawMsg.from !== "string" ||
      typeof rawMsg.to !== "string" ||
      typeof rawMsg.content !== "string"
    ) {
      return current;
    }
    const validKind = normalizeAgentMessageKind(rawMsg.kind);
    const handoffContracts = normalizeHandoffContracts(rawMsg.handoffContracts);
    const validStatus =
      rawMsg.status === "sent" || rawMsg.status === "completed" || rawMsg.status === "failed"
        ? rawMsg.status
        : undefined;
    const msg: ChatAgentMessage = {
      id: rawMsg.id.trim().slice(0, 120),
      from:
        rawMsg.from
          .replace(/\p{Cc}/gu, " ")
          .trim()
          .slice(0, 80) || "Specialist",
      to:
        rawMsg.to
          .replace(/\p{Cc}/gu, " ")
          .trim()
          .slice(0, 80) || "Sara",
      round: Math.max(1, Math.min(20, Math.round(Number(rawMsg.round) || 1))),
      content: rawMsg.content
        .replace(/\p{Cc}/gu, " ")
        .trim()
        .slice(0, 600),
      ...(validKind ? { kind: validKind } : {}),
      ...(validStatus ? { status: validStatus } : {}),
      ...(handoffContracts ? { handoffContracts } : {}),
    };
    const exists = current.swarm.messages.some((m) => m.id === msg.id);
    let nextMessages: ChatAgentMessage[];
    if (exists) {
      nextMessages = current.swarm.messages.map((message) =>
        message.id === msg.id ? { ...message, ...msg } : message
      );
    } else {
      nextMessages = [...current.swarm.messages];
      if (nextMessages.length >= CHAT_SWARM_LIMITS.messages) {
        const evictIndex = nextMessages.findIndex(
          (message) => !message.kind || message.kind === "update"
        );
        nextMessages.splice(evictIndex >= 0 ? evictIndex : 0, 1);
      }
      nextMessages.push(msg);
    }
    return continueRun(current, {
      mode: "swarm",
      swarm: {
        ...current.swarm,
        messages: nextMessages,
      },
    });
  }
  if (raw.type === "swarm_tool_update") {
    if (!current || current.mode !== "swarm" || current.swarm.swarmId !== raw.swarmId)
      return current;
    if (current.swarm.toolsAvailable === false) return current;
    const candidate = raw.toolEvent;
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return current;
    const rawToolEvent = candidate as Record<string, unknown>;
    if (
      typeof rawToolEvent.id !== "string" ||
      !rawToolEvent.id ||
      typeof rawToolEvent.agentId !== "string" ||
      !rawToolEvent.agentId ||
      typeof rawToolEvent.toolName !== "string" ||
      !rawToolEvent.toolName ||
      typeof rawToolEvent.summary !== "string" ||
      (rawToolEvent.status !== "running" &&
        rawToolEvent.status !== "completed" &&
        rawToolEvent.status !== "failed")
    )
      return current;
    const event: ChatAgentToolEvent = {
      id: rawToolEvent.id,
      agentId: rawToolEvent.agentId,
      toolName: rawToolEvent.toolName.slice(0, 80),
      status: rawToolEvent.status,
      summary: rawToolEvent.summary.slice(0, 240),
      ...(typeof rawToolEvent.durationMs === "number" &&
      Number.isFinite(rawToolEvent.durationMs) &&
      rawToolEvent.durationMs >= 0
        ? { durationMs: rawToolEvent.durationMs }
        : {}),
    };
    const target =
      typeof rawToolEvent.target === "string" ? rawToolEvent.target.trim().slice(0, 120) : "";
    const input =
      typeof rawToolEvent.input === "string" ? rawToolEvent.input.trim().slice(0, 400) : "";
    const output =
      typeof rawToolEvent.output === "string" ? rawToolEvent.output.trim().slice(0, 800) : "";
    const trimmedId = event.id.trim().slice(0, 120);
    if (!trimmedId) return current;
    const boundedEvent: ChatAgentToolEvent = {
      id: trimmedId,
      agentId: typeof event.agentId === "string" ? event.agentId.slice(0, 120) : "",
      toolName: typeof event.toolName === "string" ? event.toolName.slice(0, 80) : "",
      status: event.status,
      summary: typeof event.summary === "string" ? event.summary.slice(0, 240) : "",
      ...(typeof event.durationMs === "number" && Number.isFinite(event.durationMs)
        ? { durationMs: Math.max(0, Math.round(event.durationMs)) }
        : {}),
      ...(target ? { target } : {}),
      ...(input ? { input } : {}),
      ...(output ? { output } : {}),
    };
    const exists = current.swarm.toolEvents.some((toolEvent) => toolEvent.id === boundedEvent.id);
    return continueRun(current, {
      mode: "swarm",
      swarm: {
        ...current.swarm,
        toolEvents: exists
          ? current.swarm.toolEvents.map((toolEvent) =>
              toolEvent.id === boundedEvent.id ? { ...toolEvent, ...boundedEvent } : toolEvent
            )
          : [...current.swarm.toolEvents, boundedEvent].slice(-CHAT_SWARM_LIMITS.toolEvents),
      },
    });
  }
  if (raw.type === "plan") {
    const tasks = validTasks(raw.tasks);
    if (!tasks) return current;
    return current?.mode === "swarm"
      ? { ...current, tasks }
      : continueRun(current, { mode: "tasks", tasks });
  }

  if (raw.type === "task") {
    if (!current || current.mode === "status" || !current.tasks) return current;
    const taskId = typeof raw.taskId === "string" ? raw.taskId : "";
    const status = raw.status;
    if (status !== "in_progress" && status !== "completed") return current;
    const taskIndex = current.tasks.findIndex((task) => task.id === taskId);
    if (taskIndex < 0) return current;
    const task = current.tasks[taskIndex]!;
    if (status === "in_progress" && task.status === "completed") return current;
    return {
      ...current,
      tasks: current.tasks.map((t) => (t.id === taskId ? { ...t, status } : t)),
    };
  }

  const summary = typeof raw.summary === "string" ? raw.summary.replace(/\s+/g, " ").trim() : "";
  if (
    !summary ||
    (raw.type === "status" && (current?.mode === "tasks" || current?.mode === "swarm"))
  ) {
    return current;
  }
  return continueRun(current, { mode: "status", summary: summary.slice(0, 180) });
}

export function parseChatClarificationRequest(
  raw: Record<string, unknown>
): ChatClarificationRequest | null {
  if (raw.type !== "clarification" || !Array.isArray(raw.questions)) return null;
  if (raw.questions.length < 1 || raw.questions.length > 3) return null;
  const questions: ChatClarificationRequest["questions"] = [];
  const questionIds = new Set<string>();
  for (const value of raw.questions) {
    if (!value || typeof value !== "object") return null;
    const item = value as Record<string, unknown>;
    const id = typeof item.id === "string" ? item.id : "";
    const prompt = typeof item.prompt === "string" ? item.prompt.trim() : "";
    if (!/^[a-z0-9][a-z0-9_-]{0,31}$/i.test(id) || prompt.length < 2 || questionIds.has(id)) {
      return null;
    }
    if (!Array.isArray(item.options) || item.options.length < 2 || item.options.length > 5) {
      return null;
    }
    const optionIds = new Set<string>();
    const options: ChatClarificationRequest["questions"][number]["options"] = [];
    for (const rawOption of item.options) {
      if (!rawOption || typeof rawOption !== "object") return null;
      const option = rawOption as Record<string, unknown>;
      const optionId = typeof option.id === "string" ? option.id : "";
      const label = typeof option.label === "string" ? option.label : "";
      const description = typeof option.description === "string" ? option.description : undefined;
      if (
        !/^[a-z0-9][a-z0-9_-]{0,31}$/i.test(optionId) ||
        !label.trim() ||
        optionIds.has(optionId)
      ) {
        return null;
      }
      optionIds.add(optionId);
      options.push({
        id: optionId,
        label: label.slice(0, 80),
        ...(description ? { description: description.slice(0, 120) } : {}),
      });
    }
    questionIds.add(id);
    questions.push({ id, prompt: prompt.slice(0, 180), options });
  }
  const title = typeof raw.title === "string" ? raw.title.slice(0, 80) : undefined;
  return { ...(title ? { title } : {}), questions };
}

export { parseChatPermissionRequest } from "../state/permissionGate";

export function getInitialChatProgress(): LiveChatProgress {
  return { mode: "status", summary: "Preparing your response" };
}

/**
 * Preserves an active todowrite task plan across clarification or permission pauses
 * so the plan remains visible while awaiting user input.
 */
export function retainTaskProgressOnPause(
  progress: LiveChatProgress | null
): LiveChatProgress | null {
  if (progress?.mode === "tasks") return progress;
  const tasks = planTasks(progress);
  return tasks ? continueRun(progress, { mode: "tasks", tasks }) : null;
}

/**
 * A permission prompt pauses one tool call, not the run: a swarm keeps its live agents on
 * screen (siblings are still working, and the asking agent shows its approval inline), and a
 * task plan stays visible as on any pause.
 */
export function retainProgressOnPermissionPause(
  progress: LiveChatProgress | null
): LiveChatProgress | null {
  return progress?.mode === "swarm" ? progress : retainTaskProgressOnPause(progress);
}

/**
 * Ensures a clarification turn retains a readable assistant message in history even
 * when ask_question was called with no surrounding prose or returned the tool-loop sentinel.
 */
export function resolveClarificationAssistantContent(
  streamedContent: string,
  clarification: ChatClarificationRequest | null
): string {
  if (!clarification) return streamedContent;
  const trimmed = streamedContent.trim();
  if (trimmed && trimmed !== "Task completed.") {
    return streamedContent;
  }
  const heading = clarification.title?.trim() || "Clarifying questions";
  const bullets = clarification.questions.map((question) => `- ${question.prompt}`).join("\n");
  return bullets ? `**${heading}**\n\n${bullets}` : heading;
}

export function isComparisonWorkspaceStage(progress: LiveChatProgress | null): boolean {
  if (progress?.mode !== "status") return false;
  return /^(building comparison workspace|checking comparison format|repairing comparison format)$/i.test(
    progress.summary
  );
}

/**
 * Extracts a user-visible visual repair status from an SSE progress event
 * emitted by backend bounded repair (e.g. "Repairing visual formatting…").
 */
export function extractVisualRepairStatus(event: {
  type: string;
  data: Record<string, unknown>;
}): string | null {
  if (event.type !== "progress") return null;
  if (event.data.type !== "status") return null;
  const summary =
    typeof event.data.summary === "string" ? event.data.summary.replace(/\s+/g, " ").trim() : "";
  if (!summary || !/repair/i.test(summary)) return null;
  return summary.slice(0, 180);
}
