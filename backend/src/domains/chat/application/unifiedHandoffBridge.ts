import { TYPED_HANDOFF_LIMITS } from "@charan-interiors/contracts";
import type { TypedHandoffContract } from "@charan-interiors/contracts";
import type { EvidenceLedger } from "./evidenceLedger.js";
import type {
  SubagentAssessment,
  SubagentDecisionAxis,
  SubagentRecord,
} from "./subagentPrimitives.js";

const MAX_HANDOFF_UPSTREAMS = 8;
/** How much a specialist gets to read of the reports it builds on. Each has an equal share. */
export const MAX_HANDOFF_CHARS = 24_000;
const MIN_HANDOFF_EXCERPT_CHARS = 900;
const MAX_BRIEF_CHARS = 5_600;

function escapeAngleBrackets(value: string): string {
  return value.replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function normalizeHandoffIds(raw: unknown, maxSources = MAX_HANDOFF_UPSTREAMS): string[] {
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(
      raw
        .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
        .map((id) => id.trim())
    ),
  ].slice(0, maxSources);
}

const VAGUE_SUMMARY_RE =
  /^(?:done|completed|finished|ok|okay|all set|looks good|no issues|updated|implemented)\.?$/i;

export interface HandoffValidationResult {
  valid: boolean;
  repaired: boolean;
  reasons: string[];
  contract: TypedHandoffContract;
}

/**
 * Builds a typed, lossless handoff contract from a settled SubagentRecord and optional EvidenceLedger.
 */
export function buildTypedHandoffContract(params: {
  record: SubagentRecord;
  evidenceLedger?: EvidenceLedger | undefined;
  evidenceSlotIndex?: number | undefined;
  nextOwner?: string | undefined;
  goal?: string | undefined;
}): TypedHandoffContract {
  const { record, evidenceLedger, evidenceSlotIndex, nextOwner, goal } = params;
  const rawSummary = (record.summary ?? "").trim();
  const lines = rawSummary
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*]\s+/, "").trim())
    .filter(Boolean);

  const findings = lines.slice(0, 6).map((line) => line.slice(0, 260));
  const verifiedFacts: string[] = [];
  const citations = new Set<string>();
  const artifacts = new Set<string>();
  const openQuestions: string[] = [];

  if (record.evidence) {
    for (const ev of record.evidence) {
      if (ev.verified) {
        citations.add(ev.citation);
        verifiedFacts.push(`${ev.citation} (${ev.path}:${ev.startLine}-${ev.endLine})`);
      }
    }
  }
  if (record.documentEvidence) {
    for (const doc of record.documentEvidence) {
      if (doc.verified) {
        citations.add(doc.citation);
        verifiedFacts.push(`${doc.citation} (${doc.document} p.${doc.startPage}-${doc.endPage})`);
      }
    }
  }
  if (evidenceLedger && evidenceSlotIndex !== undefined) {
    for (const rec of evidenceLedger.forSlot(evidenceSlotIndex)) {
      if (rec.status === "ok") {
        citations.add(rec.id);
        verifiedFacts.push(`[${rec.id}] ${rec.sourceLabel}: ${rec.excerpt.slice(0, 140)}`);
      }
    }
  }
  if (record.patchPreview?.changedFiles) {
    for (const f of record.patchPreview.changedFiles) {
      artifacts.add(f.path);
    }
  }
  if (record.assessment?.hasBlockingGap && record.assessment.blockingGapReason) {
    openQuestions.push(record.assessment.blockingGapReason.slice(0, 220));
  }

  const confidence: "high" | "medium" | "low" =
    record.assessment?.confidence ??
    (verifiedFacts.length > 0 && !record.assessment?.hasBlockingGap
      ? "high"
      : findings.length > 0
        ? "medium"
        : "low");

  return {
    goal: (goal ?? `${record.role} (${record.typeName})`).slice(0, 200),
    findings,
    verifiedFacts: verifiedFacts.slice(0, 8),
    openQuestions: openQuestions.slice(0, 4),
    artifacts: [...artifacts].slice(0, 12),
    citations: [...citations].slice(0, 16),
    confidence,
    nextOwner: (nextOwner ?? "Lead").slice(0, 100),
  };
}

function clampHandoffItems(items: readonly string[], max: number): string[] {
  return items
    .map((item) => item.trim().slice(0, TYPED_HANDOFF_LIMITS.itemChars))
    .filter(Boolean)
    .slice(0, max);
}

/** Bounds a contract to TYPED_HANDOFF_LIMITS so it always fits the persisted swarm schema. */
export function clampHandoffContract(contract: TypedHandoffContract): TypedHandoffContract {
  return {
    goal: contract.goal.slice(0, TYPED_HANDOFF_LIMITS.goal),
    findings: clampHandoffItems(contract.findings, TYPED_HANDOFF_LIMITS.findings),
    verifiedFacts: clampHandoffItems(contract.verifiedFacts, TYPED_HANDOFF_LIMITS.verifiedFacts),
    openQuestions: clampHandoffItems(contract.openQuestions, TYPED_HANDOFF_LIMITS.openQuestions),
    artifacts: clampHandoffItems(contract.artifacts, TYPED_HANDOFF_LIMITS.artifacts),
    citations: clampHandoffItems(contract.citations, TYPED_HANDOFF_LIMITS.citations),
    confidence: contract.confidence,
    nextOwner: contract.nextOwner.slice(0, TYPED_HANDOFF_LIMITS.nextOwner),
  };
}

/**
 * Validates and auto-repairs vague or ungrounded handoffs before they poison downstream synthesis.
 */
export function validateAndRepairHandoffContract(
  contract: TypedHandoffContract,
  options?: {
    evidenceLedger?: EvidenceLedger | undefined;
    /** Reject (`valid: false`) a handoff with vague findings and no verified fact or citation. */
    strictGrounding?: boolean | undefined;
  }
): HandoffValidationResult {
  const reasons: string[] = [];
  let repaired = false;
  const next: TypedHandoffContract = {
    ...contract,
    findings: [...contract.findings],
    verifiedFacts: [...contract.verifiedFacts],
    openQuestions: [...contract.openQuestions],
    artifacts: [...contract.artifacts],
    citations: [...contract.citations],
  };

  if (options?.evidenceLedger) {
    const validCitations: string[] = [];
    for (const cit of next.citations) {
      if (cit.startsWith("ev_")) {
        const rec = options.evidenceLedger.get(cit);
        if (rec && rec.status === "ok") {
          validCitations.push(cit);
        } else {
          reasons.push(`Removed unverified evidence reference ${cit}`);
          repaired = true;
        }
      } else {
        validCitations.push(cit);
      }
    }
    next.citations = validCitations;
  }

  const hasVagueFindings =
    next.findings.length === 0 ||
    next.findings.every((f) => f.trim().length < 8 || VAGUE_SUMMARY_RE.test(f.trim()));

  if (hasVagueFindings) {
    if (next.verifiedFacts.length > 0) {
      next.findings = next.verifiedFacts.slice(0, 3).map((fact) => `Verified: ${fact}`);
      reasons.push("Auto-repaired vague findings from verifiedFacts");
      repaired = true;
    } else {
      reasons.push("Handoff lacks concrete findings or verified facts");
      if (next.confidence !== "low") {
        next.confidence = "low";
        repaired = true;
      }
      if (!next.openQuestions.some((q) => /ungrounded|missing/i.test(q))) {
        next.openQuestions.unshift(
          "Upstream handoff lacked grounded findings; verify before relying."
        );
        repaired = true;
      }
    }
  }

  if (
    next.verifiedFacts.length === 0 &&
    next.citations.length === 0 &&
    next.confidence === "high"
  ) {
    next.confidence = "medium";
    reasons.push("Downgraded confidence from high to medium due to missing citations");
    repaired = true;
  }

  // Strict grounding rejects only a handoff with nothing to stand on: vague findings and no
  // verified fact or citation. Concrete but uncited analysis passes, flagged by its confidence.
  const valid =
    !options?.strictGrounding ||
    !hasVagueFindings ||
    next.verifiedFacts.length > 0 ||
    next.citations.length > 0;

  return {
    valid,
    repaired,
    reasons,
    contract: clampHandoffContract(next),
  };
}

export function formatTypedHandoffContract(contract: TypedHandoffContract): string {
  const lines: string[] = [
    `Goal: ${escapeAngleBrackets(contract.goal)}`,
    `Confidence: ${contract.confidence} | NextOwner: ${escapeAngleBrackets(contract.nextOwner)}`,
  ];
  if (contract.findings.length > 0) {
    lines.push(
      `Findings:\n${contract.findings.map((f) => `- ${escapeAngleBrackets(f)}`).join("\n")}`
    );
  }
  if (contract.verifiedFacts.length > 0) {
    lines.push(
      `Verified Facts:\n${contract.verifiedFacts.map((v) => `- ${escapeAngleBrackets(v)}`).join("\n")}`
    );
  }
  if (contract.artifacts.length > 0) {
    lines.push(`Artifacts: ${contract.artifacts.map(escapeAngleBrackets).join(", ")}`);
  }
  if (contract.citations.length > 0) {
    lines.push(`Citations: ${contract.citations.map(escapeAngleBrackets).join(", ")}`);
  }
  if (contract.openQuestions.length > 0) {
    lines.push(
      `Open Questions:\n${contract.openQuestions.map((q) => `- ${escapeAngleBrackets(q)}`).join("\n")}`
    );
  }
  return lines.join("\n");
}

/**
 * Builds an untrusted, bounded handoff block from upstream subagent records so downstream
 * specialists inherit typed contracts, verified facts, citations, and explicit partial-coverage gap notes.
 */
export function buildStructuredHandoffBlock(params: {
  handoffIds: readonly string[];
  getRecord: (id: string) => SubagentRecord | undefined;
  /** The whole report. Without it, the record's summary is passed on. */
  getReport?: ((id: string) => string | undefined) | undefined;
  allowPartial?: boolean | undefined;
  evidenceLedger?: EvidenceLedger | undefined;
  nextOwner?: string | undefined;
  strictGrounding?: boolean | undefined;
}):
  | {
      ok: true;
      context: string;
      resolvedIds: string[];
      missingIds: string[];
      contracts: Record<string, TypedHandoffContract>;
    }
  | { ok: false; error: string } {
  const {
    handoffIds,
    getRecord,
    getReport,
    allowPartial = true,
    evidenceLedger,
    nextOwner,
    strictGrounding = false,
  } = params;
  if (handoffIds.length === 0) {
    return { ok: true, context: "", resolvedIds: [], missingIds: [], contracts: {} };
  }

  const sections: string[] = [];
  const resolvedIds: string[] = [];
  const missing: string[] = [];
  const contracts: Record<string, TypedHandoffContract> = {};

  for (const id of handoffIds) {
    const rec = getRecord(id);
    if (!rec) {
      missing.push(`${id} (not found)`);
      continue;
    }
    if (rec.status === "completed" && rec.summary?.trim()) {
      const rawContract = buildTypedHandoffContract({
        record: rec,
        evidenceLedger,
        nextOwner,
      });
      const validation = validateAndRepairHandoffContract(rawContract, {
        evidenceLedger,
        strictGrounding,
      });
      if (!validation.valid) {
        if (allowPartial) {
          missing.push(
            `${rec.role} (ungrounded handoff rejected: ${validation.reasons.join("; ")})`
          );
          continue;
        }
        return {
          ok: false,
          error: `Upstream subagent '${id}' produced an ungrounded handoff: ${validation.reasons.join("; ")}`,
        };
      }
      contracts[id] = validation.contract;
      resolvedIds.push(id);
      const formattedContract = formatTypedHandoffContract(validation.contract);
      const heading = `### ${escapeAngleBrackets(rec.role)} (${rec.typeName}, id=${rec.conversationId})\n${formattedContract}\nReport:\n`;
      const report = escapeAngleBrackets(getReport?.(id)?.trim() || rec.summary.trim());
      const room = Math.floor(MAX_HANDOFF_CHARS / handoffIds.length) - heading.length;
      sections.push(`${heading}${report.slice(0, Math.max(MIN_HANDOFF_EXCERPT_CHARS, room))}`);
    } else if (allowPartial) {
      missing.push(`${rec.role} (${rec.status}${rec.error ? `: ${rec.error.slice(0, 120)}` : ""})`);
    } else {
      return {
        ok: false,
        error: `Upstream subagent '${id}' is not completed (status=${rec.status}).`,
      };
    }
  }

  if (resolvedIds.length === 0 && !allowPartial) {
    return {
      ok: false,
      error: "None of the requested HandoffFrom subagents have completed findings.",
    };
  }

  if (missing.length > 0) {
    sections.push(
      `[Partial Handoff Coverage Gap]\nUnavailable upstream specialists: ${escapeAngleBrackets(missing.join(", "))}. Treat these areas as unverified gaps.`
    );
  }

  const body = sections.join("\n\n").slice(0, MAX_HANDOFF_CHARS);
  return {
    ok: true,
    context: body ? `\n\n<handoff_context>\n${body}\n</handoff_context>` : "",
    resolvedIds,
    missingIds: missing,
    contracts,
  };
}

const CONFLICT_SIGNAL_RE =
  /\b(conflict|contradict|disagree|however|caveat|blocker|blocking gap|risk|cannot verify|unverified|do not recommend|avoid)\b/i;
const EXPLICIT_AXIS_POSITION_RE = /(?:^|\n)\s*(?:axis[_\s]?position|position)\s*:\s*([^\n]+)/i;
const EXPLICIT_CONFIDENCE_RE = /(?:^|\n)\s*confidence\s*:\s*(high|medium|low)\b/i;
const EXPLICIT_BLOCKING_GAP_RE =
  /(?:^|\n)\s*(?:blocking[_\s]?gap|has[_\s]?blocking[_\s]?gap)\s*:\s*([^\n]+)/i;
const IMPLICIT_BLOCKING_GAP_RE =
  /\b(blocking gap|blocked by|cannot proceed without|missing required|unverified blocker)\b/i;

function matchAllowedPosition(
  candidateText: string,
  allowedPositions: readonly string[]
): string | undefined {
  const normalized = candidateText.trim().toLowerCase();
  if (!normalized) return undefined;
  const sorted = [...allowedPositions].sort((a, b) => b.length - a.length);
  for (const pos of sorted) {
    const posLower = pos.trim().toLowerCase();
    if (!posLower) continue;
    if (normalized === posLower || normalized.includes(posLower)) {
      return pos.trim();
    }
  }
  return undefined;
}

/**
 * Deterministically extracts structured assessment signals (`axisPosition`, `confidence`,
 * `hasBlockingGap`) from a specialist's final text.
 */
export function extractSubagentAssessment(
  summary: string,
  decisionAxis?: SubagentDecisionAxis
): SubagentAssessment {
  const text = summary.trim();
  let axisPosition: string | undefined;

  if (decisionAxis && decisionAxis.allowedPositions.length > 0) {
    const explicitPos = EXPLICIT_AXIS_POSITION_RE.exec(text)?.[1];
    if (explicitPos) {
      axisPosition = matchAllowedPosition(explicitPos, decisionAxis.allowedPositions);
    }
    if (!axisPosition) {
      const lower = text.toLowerCase();
      const matched = decisionAxis.allowedPositions.filter((pos) => {
        const token = pos.trim().toLowerCase();
        return token.length > 0 && lower.includes(token);
      });
      if (matched.length === 1) {
        axisPosition = matched[0]!.trim();
      }
    }
  }

  const rawConfidence = EXPLICIT_CONFIDENCE_RE.exec(text)?.[1]?.toLowerCase();
  const confidence: "high" | "medium" | "low" | undefined =
    rawConfidence === "high" || rawConfidence === "medium" || rawConfidence === "low"
      ? rawConfidence
      : undefined;

  let hasBlockingGap = false;
  let blockingGapReason: string | undefined;
  const explicitGap = EXPLICIT_BLOCKING_GAP_RE.exec(text)?.[1]?.trim();
  if (explicitGap) {
    const lowerGap = explicitGap.toLowerCase();
    if (!/^(none|no|false|n\/a|nil|null)\b/.test(lowerGap)) {
      hasBlockingGap = true;
      blockingGapReason = explicitGap.slice(0, 220);
    }
  } else if (IMPLICIT_BLOCKING_GAP_RE.test(text)) {
    hasBlockingGap = true;
    blockingGapReason = text.replace(/\s+/g, " ").slice(0, 180);
  }

  return {
    ...(decisionAxis?.axisId ? { axisId: decisionAxis.axisId } : {}),
    ...(axisPosition ? { axisPosition } : {}),
    ...(confidence ? { confidence } : {}),
    hasBlockingGap,
    ...(blockingGapReason ? { blockingGapReason } : {}),
  };
}

export interface AxisConflictReport {
  axisId: string;
  question: string;
  positions: Array<{
    position: string;
    roles: string[];
    confidences: Array<"high" | "medium" | "low" | "unspecified">;
  }>;
  isContested: boolean;
}

export interface BatchDecisionDiagnostics {
  axisConflicts: AxisConflictReport[];
  blockingGaps: Array<{
    conversationId: string;
    role: string;
    reason: string;
  }>;
  stalled: boolean;
  stallReason?: string;
}

/**
 * Deterministically detects cross-specialist DecisionAxis conflicts, blocking gaps,
 * and convergence stalls across settled subagent records.
 */
export function analyzeBatchDecisionAxes(
  records: readonly SubagentRecord[]
): BatchDecisionDiagnostics {
  const byAxis = new Map<
    string,
    {
      question: string;
      positionBuckets: Map<
        string,
        { roles: string[]; confidences: Array<"high" | "medium" | "low" | "unspecified"> }
      >;
      totalAssigned: number;
      parsedCount: number;
    }
  >();

  const blockingGaps: BatchDecisionDiagnostics["blockingGaps"] = [];
  let failedOrKilledCount = 0;

  for (const rec of records) {
    if (rec.status === "failed" || rec.status === "killed") {
      failedOrKilledCount += 1;
      continue;
    }
    if (rec.status !== "completed") continue;

    const assessment =
      rec.assessment ??
      (rec.summary ? extractSubagentAssessment(rec.summary, rec.decisionAxis) : undefined);

    if (assessment?.hasBlockingGap) {
      blockingGaps.push({
        conversationId: rec.conversationId,
        role: rec.role,
        reason: assessment.blockingGapReason ?? "Blocking gap reported.",
      });
    }

    if (rec.decisionAxis) {
      let bucket = byAxis.get(rec.decisionAxis.axisId);
      if (!bucket) {
        bucket = {
          question: rec.decisionAxis.question,
          positionBuckets: new Map(),
          totalAssigned: 0,
          parsedCount: 0,
        };
        byAxis.set(rec.decisionAxis.axisId, bucket);
      }
      bucket.totalAssigned += 1;
      const pos = assessment?.axisPosition;
      if (pos) {
        bucket.parsedCount += 1;
        let entry = bucket.positionBuckets.get(pos);
        if (!entry) {
          entry = { roles: [], confidences: [] };
          bucket.positionBuckets.set(pos, entry);
        }
        entry.roles.push(rec.role);
        entry.confidences.push(assessment?.confidence ?? "unspecified");
      }
    }
  }

  const axisConflicts: AxisConflictReport[] = [];
  let unparsedAxisStall = false;
  let highConfidenceDeadlock = false;

  for (const [axisId, info] of byAxis.entries()) {
    const positions = [...info.positionBuckets.entries()].map(([position, data]) => ({
      position,
      roles: data.roles,
      confidences: data.confidences,
    }));
    const isContested = positions.length >= 2;
    if (isContested) {
      axisConflicts.push({
        axisId,
        question: info.question,
        positions,
        isContested,
      });
      const highConfSides = positions.filter((p) => p.confidences.includes("high")).length;
      if (highConfSides >= 2) {
        highConfidenceDeadlock = true;
      }
    } else if (info.totalAssigned >= 2 && info.parsedCount === 0) {
      unparsedAxisStall = true;
    }
  }

  let stalled = false;
  let stallReason: string | undefined;
  if (highConfidenceDeadlock) {
    stalled = true;
    stallReason =
      "High-confidence deadlock detected across opposing DecisionAxis positions; reconcile explicitly or surface the trade-off to the user.";
  } else if (unparsedAxisStall) {
    stalled = true;
    stallReason =
      "Specialists assigned to a DecisionAxis did not commit to an allowed position; issue one targeted clarification or synthesize caveats directly.";
  } else if (
    records.length >= 2 &&
    failedOrKilledCount + blockingGaps.length > records.length / 2
  ) {
    stalled = true;
    stallReason = `Majority of specialists (${failedOrKilledCount + blockingGaps.length}/${records.length}) failed or reported blocking gaps; avoid blind retries and synthesize with explicit coverage gaps.`;
  }

  return {
    axisConflicts,
    blockingGaps,
    stalled,
    ...(stallReason ? { stallReason } : {}),
  };
}

/**
 * Surfaces explicit dissent, caveat, or blocker signals across completed subagent summaries so
 * the coordinator reconciles or preserves disagreements in synthesis.
 */
export function detectBatchConflicts(records: readonly SubagentRecord[]): string[] {
  const signals: string[] = [];
  for (const rec of records) {
    if (rec.status !== "completed" || !rec.summary?.trim()) continue;
    const text = rec.summary.replace(/\s+/g, " ").trim();
    if (CONFLICT_SIGNAL_RE.test(text)) {
      signals.push(`- ${rec.role} (${rec.typeName}): ${text.slice(0, 180)}`);
    }
  }
  return signals.slice(0, 8);
}

/**
 * Generates a unified convergence & coverage-gap brief once all direct subagents in a batch
 * have settled, giving the coordinator the same synthesis discipline across all engines.
 */
export function buildBatchConvergenceBrief(records: readonly SubagentRecord[]): string {
  if (records.length < 2) return "";
  const settled = records.filter((rec) => rec.status === "completed");
  const failed = records.filter((rec) => rec.status === "failed" || rec.status === "killed");
  const conflicts = detectBatchConflicts(records);
  const diagnostics = analyzeBatchDecisionAxes(records);

  const settledLines = settled.slice(0, 16).map((rec) => {
    const headline = (rec.summary ?? "Completed.").replace(/\s+/g, " ").trim().slice(0, 220);
    return `- ${rec.role} (${rec.typeName}, id=${rec.conversationId}): ${headline}`;
  });

  const axisConflictLines = diagnostics.axisConflicts.map((conflict) => {
    const breakdown = conflict.positions
      .map((p) => `${p.position} [${p.roles.join(", ")}]`)
      .join(" vs ");
    return `- Axis '${conflict.axisId}' (${conflict.question}): ${breakdown}`;
  });

  const blockingGapLines = diagnostics.blockingGaps.map(
    (gap) => `- ${gap.role} (${gap.conversationId}): ${gap.reason}`
  );

  const gapLines = failed.slice(0, 12).map((rec) => {
    const reason = rec.error ? rec.error.replace(/\s+/g, " ").trim().slice(0, 160) : rec.status;
    return `- ${rec.role} (${rec.status}): ${reason}`;
  });

  return [
    "\n\n[Unified Convergence Brief — All Active Subagents Settled]",
    `Completed (${settled.length}/${records.length}):`,
    settledLines.length > 0 ? settledLines.join("\n") : "- None.",
    ...(axisConflictLines.length > 0
      ? ["", "Deterministic Axis Conflicts:", axisConflictLines.join("\n")]
      : []),
    ...(blockingGapLines.length > 0 ? ["", "Blocking Gaps:", blockingGapLines.join("\n")] : []),
    ...(conflicts.length > 0 ? ["", "Conflict & Dissent Signals:", conflicts.join("\n")] : []),
    ...(gapLines.length > 0
      ? ["", `Coverage Gaps / Failed (${failed.length}):`, gapLines.join("\n")]
      : []),
    ...(diagnostics.stalled && diagnostics.stallReason
      ? ["", `[Convergence Stall Alert]: ${diagnostics.stallReason}`]
      : []),
    "",
    "Synthesis rule: Preserve attribution for every completed specialist above; reconcile or explicitly preserve any Conflict & Dissent Signals; explicitly note any failed or cancelled coverage gaps; never invent findings for specialists that did not complete.",
  ]
    .join("\n")
    .slice(0, MAX_BRIEF_CHARS);
}
