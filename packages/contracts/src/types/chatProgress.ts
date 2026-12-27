import type {
  ChatSubagentAccounting,
  SubagentAttemptRecord,
  SubagentContextManifest,
  SubagentEffectiveAccess,
  SubagentSteeringReceipt,
} from "../schemas/index.js";

export type ChatTaskStatus = "pending" | "in_progress" | "completed";

/** The longest plan Sara may write, and the app shows. */
export const MAX_PLAN_TASKS = 12;

export interface ChatProgressTask {
  id: string;
  title: string;
  status: ChatTaskStatus;
}

export type ChatSubagentStatus =
  | "queued"
  | "running"
  | "waiting_approval"
  | "idle"
  | "closed"
  | "aborted"
  | "completed"
  | "released"
  | "failed"
  | "timed_out"
  | "cancelled"
  | "unknown";
/** Bounded history shared by the live projection, client and conversation archive. */
export const CHAT_SWARM_LIMITS = {
  agents: 48,
  messages: 96,
  toolEvents: 192,
  handoffFrom: 8,
} as const;

/** Bounds every producer clamps a TypedHandoffContract to, and every reader validates against. */
export const TYPED_HANDOFF_LIMITS = {
  goal: 200,
  nextOwner: 100,
  itemChars: 400,
  findings: 6,
  verifiedFacts: 8,
  openQuestions: 4,
  artifacts: 12,
  citations: 16,
} as const;

/** What a saved message keeps of the steps behind it. Saving an over-long step would be refused. */
export const CHAT_ACTIVITY_LIMITS = {
  activities: 60,
  id: 96,
  summary: 180,
  phase: 48,
  toolName: 80,
  target: 160,
  input: 400,
  output: 800,
  thoughtText: 6_000,
} as const;

export const CHAT_AGENT_ARCHETYPES = ["explorer", "analyst", "critic", "planner"] as const;
export type ChatAgentArchetype = (typeof CHAT_AGENT_ARCHETYPES)[number];
export type ChatSubagentReviewStatus = "pending" | "completed" | "failed" | "not_required";

export type ClaimBasis = "tool_evidence" | "user_context" | "reasoning" | "assumption";
export type ConfidenceLevel = "high" | "medium" | "low";
export type EnvelopeParseStatus = "strict_json" | "repaired_json" | "prose_fallback";
/** `connectors`: the user's own MCP servers and web search key, each call approval-gated. */
export type CapabilityId = "workspace_files" | "connectors";

export interface PlannedDecisionAxis {
  axisId: string;
  question: string;
  allowedPositions: string[];
}

export interface SpecialistClaim {
  claim: string;
  basis: ClaimBasis;
  confidence: ConfidenceLevel;
  evidenceRefs?: string[];
}

export interface SpecialistEnvelope {
  confidence: ConfidenceLevel;
  unverifiedAssumptionsCount: number;
  ungroundedEvidenceClaimsDowngraded?: number;
  hasBlockingGap: boolean;
  axisPosition: { axisId: string; position: string } | null;
  headline: string;
  conclusion: string;
  keyPoints: SpecialistClaim[];
  assumptions: string[];
  gaps: string[];
  parseStatus: EnvelopeParseStatus;
  rawFallbackText?: string;
}

export interface ChatAgentToolSummary {
  calls: number;
  grounded: number;
  partialEvidence: boolean;
}

export type ChatSwarmPhase =
  | "planning"
  | "spawning"
  | "deliberating"
  | "handoffs"
  | "verifying"
  | "synthesizing"
  | "completed"
  | "failed"
  | "cancelled";

export type ChatSubagentUsage = NonNullable<ChatSubagentAccounting["usage"]>;

export interface ChatSubagentNode extends ChatSubagentAccounting {
  id: string;
  name: string;
  role: string;
  objective: string;
  doNotCover?: string[];
  /** The agent that started this one. Left out for the agents of the lead. */
  parentAgentId?: string;
  handoffFrom?: string[];
  scratchFiles?: string[];
  archetype?: ChatAgentArchetype;
  allowedCapabilities?: CapabilityId[];
  decisionAxis?: PlannedDecisionAxis | null;
  delegatedInstruction?: string;
  status: ChatSubagentStatus;
  /** Live tool/step narration shown in the dock/inspector (e.g. "Reading auth.ts…"). */
  currentAction?: string;
  /** Epoch milliseconds when this agent began its current run. */
  startedAt?: number;
  specialistResult?: SpecialistEnvelope;
  reviewStatus?: ChatSubagentReviewStatus;
  recoveryStatus?: "primary_model" | "transient_retry";
  toolSummary?: ChatAgentToolSummary;
  summary?: string;
  releaseReason?: string;
  durationMs?: number;
  contextManifest?: SubagentContextManifest;
  effectiveAccess?: SubagentEffectiveAccess;
  steeringReceipts?: SubagentSteeringReceipt[];
  attempts?: SubagentAttemptRecord[];
}

export interface ChatAgentContextMessage {
  role: "user" | "assistant";
  content: string;
}

export type ChatAgentMessageKind =
  | "update"
  | "verification"
  | "followup"
  | "handoff"
  | "reconciliation"
  | "decision"
  | "finding"
  | "blocker"
  | "artifact"
  | "question";

export interface TypedHandoffContract {
  goal: string;
  findings: string[];
  verifiedFacts: string[];
  openQuestions: string[];
  artifacts: string[];
  citations: string[];
  confidence: ConfidenceLevel;
  nextOwner: string;
}

export interface ChatAgentMessage {
  id: string;
  from: string;
  to: string;
  round: number;
  content: string;
  kind?: ChatAgentMessageKind;
  status?: "sent" | "completed" | "failed";
  /** One validated contract per upstream specialist, in handoff order (at most `handoffFrom`). */
  handoffContracts?: TypedHandoffContract[];
}

export interface ChatAgentToolEvent {
  id: string;
  agentId: string;
  toolName: string;
  status: "running" | "completed" | "failed";
  summary: string;
  durationMs?: number;
  target?: string;
  input?: string;
  output?: string;
}

export interface ChatSwarmDigest {
  agreedDecisions: Array<{ topic: string; decision: string }>;
  agentTakeaways: Array<{
    title: string;
    archetype?: ChatAgentArchetype;
    decisionAxis?: string;
    confidence?: ConfidenceLevel;
    takeaway: string;
  }>;
  unresolvedCaveats: string[];
}

export interface ChatSwarmState {
  swarmId: string;
  goal: string;
  phase: ChatSwarmPhase;
  planningFallback?: boolean;
  delegatedContext?: ChatAgentContextMessage[];
  toolsAvailable?: boolean;
  agents: ChatSubagentNode[];
  messages: ChatAgentMessage[];
  toolEvents: ChatAgentToolEvent[];
  digest?: ChatSwarmDigest;
}

export interface ChatExecutionTrace {
  durationMs?: number;
  toolCallsCount?: number;
  stepsCount?: number;
  modelCallsCount?: number;
}

export interface ChatClarificationOption {
  id: string;
  label: string;
  description?: string;
}

export interface ChatClarificationQuestion {
  id: string;
  prompt: string;
  options: ChatClarificationOption[];
}

export interface ChatClarificationRequest {
  title?: string;
  questions: ChatClarificationQuestion[];
}

export type ChatPermissionActionKind =
  | "workspace_write"
  | "project_mutation"
  | "chapter_mutation"
  | "bulk_mutation"
  | "external_call"
  | "sandbox_exec";

/**
 * One field of a form a connector asks the user to fill in mid-call (MCP form elicitation).
 * Only flat primitive fields exist, as the MCP spec allows.
 */
export type ChatElicitationField = {
  name: string;
  title?: string;
  description?: string;
  required: boolean;
} & (
  | {
      kind: "text";
      format?: "email" | "uri" | "date" | "date-time";
      minLength?: number;
      maxLength?: number;
      default?: string;
    }
  | { kind: "number"; integer: boolean; minimum?: number; maximum?: number; default?: number }
  | { kind: "boolean"; default?: boolean }
  | {
      kind: "choice";
      options: Array<{ value: string; label: string }>;
      multiple: boolean;
      minItems?: number;
      maxItems?: number;
      default?: string | string[];
    }
);

export type ChatElicitationValue = string | number | boolean | string[];

export interface ChatPermissionRequest {
  id: string;
  title: string;
  actionKind: ChatPermissionActionKind;
  target: string;
  summary: string;
  details?: string[];
  sandboxScope?: "workspace" | "read_only" | "external";
  effort?: string;
  subagentId?: string;
  subagentName?: string;
  /**
   * A connector's own question for this one call: answered once, never remembered, so the
   * prompt offers no "always" choice.
   */
  oneTime?: boolean;
  /**
   * Only the user may answer this. The app must not do it for them, whatever the mode or their
   * earlier answers.
   */
  needsUser?: boolean;
  /** Present when the connector asks for information: approving submits these fields. */
  form?: { fields: ChatElicitationField[] };
}

export type ChatProgressEvent =
  | { type: "plan"; tasks: ChatProgressTask[] }
  | { type: "task"; taskId: string; status: Exclude<ChatTaskStatus, "pending"> }
  | { type: "status"; summary: string; kind: "approach" | "step" }
  | {
      type: "activity";
      id?: string;
      /** `note`: a message from the user, at the point in the run where Sara read it. */
      kind: "wait" | "agent" | "tool" | "thought" | "note";
      summary: string;
      phase?: string;
      status?: "active" | "completed" | "failed";
      toolName?: string;
      /** What the step is about, such as the search words or a file name. */
      target?: string;
      /** The command a tool ran. Other inputs are never sent: they are data, not reading matter. */
      input?: string;
      /** The result in readable words, never the tool's raw data. */
      output?: string;
      /** The next piece of a thought's text, or the whole text of a note. */
      delta?: string;
      /** How much of the answer had been sent when this happened, so the two can be shown in order. */
      textOffset?: number;
      /** Milliseconds since the run began. */
      startedAtMs?: number;
      durationMs?: number;
    }
  | ({ type: "clarification" } & ChatClarificationRequest)
  | ({ type: "permission" } & ChatPermissionRequest)
  | {
      type: "swarm_started";
      swarmId: string;
      goal: string;
      agents: ChatSubagentNode[];
      planningFallback?: boolean;
      delegatedContext?: ChatAgentContextMessage[];
      toolsAvailable?: boolean;
    }
  | { type: "swarm_agent_update"; swarmId: string; agent: ChatSubagentNode }
  | { type: "swarm_tool_update"; swarmId: string; toolEvent: ChatAgentToolEvent }
  | { type: "swarm_message"; swarmId: string; message: ChatAgentMessage }
  | { type: "swarm_phase"; swarmId: string; phase: ChatSwarmPhase };
