import type { EnvelopeParseStatus } from "@charan-interiors/contracts";
import type { VerificationSkippedReason, VerificationTriggerReason } from "./verificationGate.js";

export type SupervisionMode = "active" | "shadow" | "disabled";

export type SpecialistOutcome =
  | "completed"
  | "released_aborted"
  | "released_already_settled"
  | "released_abort_ignored"
  | "failed"
  | "timed_out"
  | "cancelled";

export type TokenSavingsBasis =
  | "pre_first_token"
  | "stream_chars_ratio"
  | "generation_window_ratio"
  | "total_duration_fallback"
  | "unavailable";

export interface ShadowCounterfactual {
  decisionOffsetMs: number;
  triggerSlotIndex: number;
  postDecisionElapsedMs: number;
  charsObservedAtDecision: number | null;
  estimatedOutputTokensSaved: number | null;
  estimateBasis: TokenSavingsBasis;
}

export interface SpecialistTelemetry {
  slotIndex: number;
  outcome: SpecialistOutcome;
  startedAtOffsetMs: number;
  firstTokenOffsetMs: number | null;
  endedAtOffsetMs: number;
  charsObservedTotal: number | null;
  usageReported: boolean;
  inputTokens: number | null;
  outputTokens: number | null;
  shadowCounterfactual: ShadowCounterfactual | null;
  parseStatus: EnvelopeParseStatus | null;
  ungroundedEvidenceClaimsDowngraded: number;
}

export interface SwarmToolTelemetry {
  available: boolean;
  workspaceFileCountBucket: "0" | "1-5" | "6-30" | "31+";
  callsAttempted: number;
  callsSucceeded: number;
  callsEmpty: number;
  callsFailed: number;
  callsAborted: number;
  coalescedHits: number;
  forcedWrapUpSlots: number;
  ungroundedClaimsDowngraded: number;
  supervisionAbortedMidToolLoop: number;
  toolElapsedTotalMs: number;
}

export interface SwarmRunTelemetry {
  schemaVersion: 1;
  runId: string;
  recordedAtIso: string;
  provider: string;
  model: string;
  toolsEnabled: boolean;
  supervisionMode: SupervisionMode;
  totalElapsedMs: number;
  hitRequestTimeout: boolean;
  fallbackPlanUsed: boolean;
  orchestrationMode?: "fixed" | "dynamic_lead";
  leadTurns?: number;
  dynamicSpawns?: number;
  waitCalls?: number;
  interleavedLeadToolCalls?: number;
  conflictHintsSurfaced?: number;
  fastTierCalls?: number;
  tierFallbacks?: number;
  followupCalls?: number;
  handoffSpawns?: number;
  queuedHandoffs?: number;
  resumedThreads?: number;
  peerBoardNotes?: number;
  scratchWrites?: number;
  closedAgents?: number;
  blackboardNotes?: number;
  waitAnyResolutions?: number;
  duplicateSpawnsBlocked?: number;
  stalledFollowupsDetected?: number;
  priorDigestReused?: boolean;
  subagentRetries?: number;
  circuitBreakerTripped?: boolean;
  directBypass?: boolean;
  /** Run start to the first answer delta (or to the answer, when nothing streamed). */
  ttftMs?: number;
  /** Accepted handoff contracts (valid as-is or repaired) and refused handoff requests. */
  handoffCompleteness?: {
    total: number;
    valid: number;
    repaired: number;
    rejected: number;
  };
  /** Correction passes triggered by verification: audit issues, or conflict reconciliation. */
  verifierReworkRounds?: number;
  plannedSpecialistCount: number;
  totalModelCalls: number;
  usage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    callsWithUsage: number;
    callsMissingUsage: number;
  };
  phases: {
    planningMs: number;
    specialistsWallClockMs: number;
    supervisionCumulativeMs: number;
    supervisionBlockingTailMs: number;
    peerReviewMs: number;
    handoffRepliesMs: number;
    synthesisMs: number;
  };
  specialists: SpecialistTelemetry[];
  tools: SwarmToolTelemetry;
  supervision: {
    checksQueued: number;
    checksStarted: number;
    checksCompleted: number;
    checksAbortedOnPhaseClose: number;
    checksSkippedStale: number;
    inputTokens: number;
    outputTokens: number;
    callsMissingUsage: number;
    releasesAttempted: number;
    releasesEffective: number;
    releaseTriggerLagMs: number[];
    activeSavedCriticalPath: boolean | null;
    counterfactualCriticalPathSavedMs: number | null;
    counterfactualOutputTokensSaved: number | null;
  };
  verification: {
    triggered: boolean;
    triggerReasons: VerificationTriggerReason[];
    skippedReason: VerificationSkippedReason | null;
    ran: boolean;
    outcome: "clean" | "issues_found" | "failed" | "timed_out" | "skipped";
    issuesCount: number;
    parseStatus: EnvelopeParseStatus | null;
    elapsedMs: number;
    inputTokens: number | null;
    outputTokens: number | null;
  };
}

export interface SwarmTelemetrySink {
  record: (record: SwarmRunTelemetry) => void | Promise<void>;
}

export type SupervisionModeSetting = "auto" | SupervisionMode;

export function resolveSupervisionMode(
  runId: string,
  options: {
    setting?: SupervisionModeSetting;
    shadowSampleRate?: number;
  } = {}
): SupervisionMode {
  const setting = options.setting ?? readSupervisionSetting();
  if (setting !== "auto") return setting;

  const configuredRate = options.shadowSampleRate ?? readShadowSampleRate();
  const sampleRate = Number.isFinite(configuredRate)
    ? Math.min(1, Math.max(0, configuredRate))
    : 0.2;
  return fnv1a(runId) / 0x1_0000_0000 < sampleRate ? "shadow" : "active";
}

function readSupervisionSetting(): SupervisionModeSetting {
  const setting = process.env["SWARM_SUPERVISION_MODE"];
  return setting === "active" || setting === "shadow" || setting === "disabled" ? setting : "auto";
}

function readShadowSampleRate(): number {
  const raw = process.env["SWARM_SHADOW_SAMPLE_RATE"];
  if (raw === undefined || raw.trim() === "") return 0.2;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0.2;
}

function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function estimateShadowCounterfactual(params: {
  decisionOffsetMs: number;
  triggerSlotIndex: number;
  startedAtOffsetMs: number;
  firstTokenOffsetMs: number | null;
  endedAtOffsetMs: number;
  charsObservedAtDecision: number | null;
  charsObservedTotal: number | null;
  outputTokens: number | null;
}): ShadowCounterfactual {
  const postDecisionElapsedMs = Math.max(0, params.endedAtOffsetMs - params.decisionOffsetMs);
  let estimateBasis: TokenSavingsBasis = "unavailable";
  let estimatedOutputTokensSaved: number | null = null;

  if (params.outputTokens !== null) {
    if (params.firstTokenOffsetMs !== null && params.decisionOffsetMs < params.firstTokenOffsetMs) {
      estimateBasis = "pre_first_token";
      estimatedOutputTokensSaved = params.outputTokens;
    } else if (params.firstTokenOffsetMs === null && params.charsObservedTotal !== null) {
      estimateBasis = "pre_first_token";
      estimatedOutputTokensSaved = params.outputTokens;
    } else if (
      params.charsObservedAtDecision !== null &&
      params.charsObservedTotal !== null &&
      params.charsObservedTotal > 0
    ) {
      estimateBasis = "stream_chars_ratio";
      const postDecisionCharacters = Math.max(
        0,
        params.charsObservedTotal - params.charsObservedAtDecision
      );
      estimatedOutputTokensSaved =
        (params.outputTokens * postDecisionCharacters) / params.charsObservedTotal;
    } else if (params.firstTokenOffsetMs !== null) {
      estimateBasis = "generation_window_ratio";
      const generationDuration = Math.max(0, params.endedAtOffsetMs - params.firstTokenOffsetMs);
      estimatedOutputTokensSaved =
        generationDuration === 0
          ? 0
          : (params.outputTokens * postDecisionElapsedMs) / generationDuration;
    } else {
      estimateBasis = "total_duration_fallback";
      const totalDuration = Math.max(0, params.endedAtOffsetMs - params.startedAtOffsetMs);
      estimatedOutputTokensSaved =
        totalDuration === 0 ? 0 : (params.outputTokens * postDecisionElapsedMs) / totalDuration;
    }
  }

  return {
    decisionOffsetMs: params.decisionOffsetMs,
    triggerSlotIndex: params.triggerSlotIndex,
    postDecisionElapsedMs,
    charsObservedAtDecision: params.charsObservedAtDecision,
    estimatedOutputTokensSaved,
    estimateBasis,
  };
}

export function counterfactualCriticalPathSavedMs(specialists: SpecialistTelemetry[]): number {
  if (specialists.length === 0) return 0;
  const actualSpecialistsEndMs = Math.max(
    ...specialists.map((specialist) => specialist.endedAtOffsetMs)
  );
  const counterfactualSpecialistsEndMs = Math.max(
    ...specialists.map((specialist) =>
      Math.min(
        specialist.endedAtOffsetMs,
        specialist.shadowCounterfactual?.decisionOffsetMs ?? Number.POSITIVE_INFINITY
      )
    )
  );
  return Math.max(0, actualSpecialistsEndMs - counterfactualSpecialistsEndMs);
}
