import { randomUUID } from "node:crypto";
import type {
  ProviderId,
  SelectiveRerunMemberResult,
  SelectiveRerunResponse,
  TeamPreset,
  TeamPresetMember,
} from "@charan-interiors/contracts";
import { generateMultiProviderChat } from "../providers/llm.service.js";
import type {
  StoredSubagentRun,
  SubagentRunRepository,
} from "../repositories/subagentRunRepository.js";
import {
  createSpecialistBudget,
  type SpecialistBudgetOptions,
  type SpecialistUsage,
} from "./specialistBudget.js";
import { BUILTIN_SUBAGENT_SPECS } from "./subagentBuiltinTypes.js";
import {
  calculateCallCostAccounting,
  resolveCatalogModelPricing,
  type ModelPricingRates,
} from "./swarmModelTier.js";
import type { ResolvedTeamMemberRoute } from "./teamRouting.js";
import { readConfiguredSpendBounds } from "./workspaceSpend.js";

export class SelectiveRerunError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "SelectiveRerunError";
    this.statusCode = statusCode;
  }
}

const BUILTIN_SPEC_BY_NAME = new Map<string, (typeof BUILTIN_SUBAGENT_SPECS)[number]>(
  BUILTIN_SUBAGENT_SPECS.map((spec) => [spec.name, spec])
);
const TOOL_OR_WORKSPACE_MEMBER_TYPES = new Set([
  "repo-reader",
  "doc-analyst",
  "browser",
  "implementer",
]);
const DEFAULT_RERUN_MAX_OUTPUT_TOKENS = 4_096;

/**
 * Whether a member type can't do its work in a rerun, which is a single text turn without tools.
 * The general types may be able to look things up in a full run, but a correction works from what
 * is already there.
 */
export function isToolOrWorkspaceMemberType(typeName: string): boolean {
  const normalized = typeName.trim().toLowerCase();
  if (TOOL_OR_WORKSPACE_MEMBER_TYPES.has(normalized)) return true;
  const spec = BUILTIN_SPEC_BY_NAME.get(normalized);
  return Boolean(
    spec && (spec.enableWriteTools || spec.enableMcpTools || spec.builtinToolNames?.length)
  );
}

/**
 * Lists any members scheduled for selective re-execution whose type requires tools or
 * a workspace. Settled siblings that are reused untouched are not checked here.
 */
export function findUnsupportedSelectiveRerunMembers(
  entries: readonly SelectiveRerunPlanEntry[]
): TeamPresetMember[] {
  return entries
    .filter((entry) => isToolOrWorkspaceMemberType(entry.member.typeName))
    .map((entry) => entry.member);
}

export function formatUnsupportedSelectiveRerunError(members: readonly TeamPresetMember[]): string {
  const labels = members.map(
    (member) => `"${member.name}" (${member.id}, type: ${member.typeName})`
  );
  return `Selective re-execution runs single-turn text completions and cannot silently downgrade tool or workspace specialists: ${labels.join(", ")}. Run a full team turn instead.`;
}

export type SelectiveRerunReason =
  "stopped" | "failed" | "disputed" | "missing" | "downstream" | "settled";

export interface SelectiveRerunPlanEntry {
  member: TeamPresetMember;
  action: "rerun" | "reused";
  reason: SelectiveRerunReason;
  previousRun: StoredSubagentRun | null;
}

export interface SelectiveRerunPlan {
  /** Members to re-execute in topological `handoffFrom` dependency order. */
  rerunOrder: SelectiveRerunPlanEntry[];
  /** Settled siblings whose persisted results are preserved without re-running or re-billing. */
  reusedMembers: SelectiveRerunPlanEntry[];
  /** Any requested disputed IDs that did not match a team member or prior run. */
  invalidDisputedIds: string[];
  /** Members whose latest run is still queued or running; re-running them would duplicate live work. */
  activeMemberIds: string[];
}

const STOPPED_STATUSES = new Set(["cancelled", "aborted"]);
const FAILED_STATUSES = new Set(["failed", "timed_out"]);
const ACTIVE_STATUSES = new Set(["queued", "running"]);

function matchLatestRunForMember(
  member: TeamPresetMember,
  priorRuns: readonly StoredSubagentRun[]
): StoredSubagentRun | null {
  const memberIdLower = member.id.toLowerCase();
  const memberNameLower = member.name.toLowerCase();
  const memberRoleLower = member.role.toLowerCase();

  const sortNewest = (a: StoredSubagentRun, b: StoredSubagentRun) =>
    b.updatedAt - a.updatedAt || b.startedAt - a.startedAt || b.id.localeCompare(a.id);

  // 1. Exact teamMemberId metadata match (strongest signal).
  const byMetadata = priorRuns
    .filter((run) => run.metadata.teamMemberId?.toLowerCase() === memberIdLower)
    .sort(sortNewest);
  if (byMetadata[0]) return byMetadata[0];

  // 2. Direct run ID match.
  const byRunId = priorRuns
    .filter((run) => run.id.toLowerCase() === memberIdLower)
    .sort(sortNewest);
  if (byRunId[0]) return byRunId[0];

  // 3. Exact role or name match (for runs persisted before teamMemberId metadata).
  const byRoleOrName = priorRuns
    .filter((run) => {
      const roleLower = run.role.trim().toLowerCase();
      return roleLower === memberRoleLower || roleLower === memberNameLower;
    })
    .sort(sortNewest);
  return byRoleOrName[0] ?? null;
}

/**
 * Computes which team members must re-execute (stopped, failed, disputed, missing, plus
 * every member downstream of them via `handoffFrom`) and which settled siblings can be
 * reused untouched. Returns the re-run list in topological dependency order.
 */
export function computeSelectiveRerunPlan(
  teamPreset: TeamPreset,
  priorRuns: readonly StoredSubagentRun[],
  disputedIds: readonly string[] = []
): SelectiveRerunPlan {
  const normalizedDisputed = new Set(
    disputedIds.map((id) => id.trim().toLowerCase()).filter(Boolean)
  );
  const matchedDisputed = new Set<string>();

  const priorByMemberId = new Map<string, StoredSubagentRun | null>();
  for (const member of teamPreset.members) {
    priorByMemberId.set(member.id, matchLatestRunForMember(member, priorRuns));
  }

  const reasonByMemberId = new Map<string, SelectiveRerunReason>();
  const rerunSet = new Set<string>();
  const activeMemberIds = teamPreset.members
    .filter((member) => ACTIVE_STATUSES.has(priorByMemberId.get(member.id)?.status ?? ""))
    .map((member) => member.id);

  // Step 1: Identify seed members (disputed, missing, stopped, or failed).
  for (const member of teamPreset.members) {
    const previousRun = priorByMemberId.get(member.id) ?? null;
    const memberIdLower = member.id.toLowerCase();
    const runIdLower = previousRun?.id.toLowerCase();
    const isDisputed =
      normalizedDisputed.has(memberIdLower) ||
      (runIdLower !== undefined && normalizedDisputed.has(runIdLower));

    if (isDisputed) {
      if (normalizedDisputed.has(memberIdLower)) matchedDisputed.add(memberIdLower);
      if (runIdLower && normalizedDisputed.has(runIdLower)) matchedDisputed.add(runIdLower);
      rerunSet.add(member.id);
      reasonByMemberId.set(member.id, "disputed");
    } else if (!previousRun) {
      rerunSet.add(member.id);
      reasonByMemberId.set(member.id, "missing");
    } else if (STOPPED_STATUSES.has(previousRun.status)) {
      rerunSet.add(member.id);
      reasonByMemberId.set(member.id, "stopped");
    } else if (FAILED_STATUSES.has(previousRun.status)) {
      rerunSet.add(member.id);
      reasonByMemberId.set(member.id, "failed");
    } else {
      reasonByMemberId.set(member.id, "settled");
    }
  }

  const invalidDisputedIds = disputedIds.filter(
    (raw) => raw.trim() !== "" && !matchedDisputed.has(raw.trim().toLowerCase())
  );

  // Step 2: Propagate downstream through `handoffFrom` edges (BFS closure).
  const dependentsBySource = new Map<string, string[]>();
  for (const member of teamPreset.members) {
    for (const sourceId of member.handoffFrom ?? []) {
      const list = dependentsBySource.get(sourceId) ?? [];
      list.push(member.id);
      dependentsBySource.set(sourceId, list);
    }
  }

  const queue = Array.from(rerunSet);
  while (queue.length > 0) {
    const currentId = queue.shift()!;
    for (const dependentId of dependentsBySource.get(currentId) ?? []) {
      if (!rerunSet.has(dependentId)) {
        rerunSet.add(dependentId);
        reasonByMemberId.set(dependentId, "downstream");
        queue.push(dependentId);
      }
    }
  }

  // Step 3: Topologically sort the re-run subset respecting `handoffFrom` edges.
  const memberById = new Map(teamPreset.members.map((m) => [m.id, m]));
  const inDegree = new Map<string, number>();
  for (const id of rerunSet) {
    const member = memberById.get(id)!;
    const rerunDeps = (member.handoffFrom ?? []).filter((dep) => rerunSet.has(dep));
    inDegree.set(id, rerunDeps.length);
  }

  const ready: string[] = [];
  for (const member of teamPreset.members) {
    if (rerunSet.has(member.id) && (inDegree.get(member.id) ?? 0) === 0) {
      ready.push(member.id);
    }
  }

  const sortedRerunIds: string[] = [];
  while (ready.length > 0) {
    const id = ready.shift()!;
    sortedRerunIds.push(id);
    for (const dependentId of dependentsBySource.get(id) ?? []) {
      if (!rerunSet.has(dependentId)) continue;
      const nextDeg = (inDegree.get(dependentId) ?? 0) - 1;
      inDegree.set(dependentId, nextDeg);
      if (nextDeg === 0) {
        ready.push(dependentId);
      }
    }
  }
  // Defensive fallback if any malformed legacy row bypassed schema validation.
  for (const member of teamPreset.members) {
    if (rerunSet.has(member.id) && !sortedRerunIds.includes(member.id)) {
      sortedRerunIds.push(member.id);
    }
  }

  const rerunOrder: SelectiveRerunPlanEntry[] = sortedRerunIds.map((id) => ({
    member: memberById.get(id)!,
    action: "rerun",
    reason: reasonByMemberId.get(id) ?? "downstream",
    previousRun: priorByMemberId.get(id) ?? null,
  }));

  const reusedMembers: SelectiveRerunPlanEntry[] = teamPreset.members
    .filter((member) => !rerunSet.has(member.id))
    .map((member) => ({
      member,
      action: "reused",
      reason: "settled",
      previousRun: priorByMemberId.get(member.id) ?? null,
    }));

  return { rerunOrder, reusedMembers, invalidDisputedIds, activeMemberIds };
}

function toReusedMemberResult(entry: SelectiveRerunPlanEntry): SelectiveRerunMemberResult {
  const run = entry.previousRun;
  const meta = run?.metadata;
  return {
    memberId: entry.member.id,
    name: entry.member.name,
    role: entry.member.role,
    action: "reused",
    reason: "settled",
    ...(run?.id ? { subagentId: run.id } : {}),
    status: run?.status && run.status !== "unknown" ? run.status : "completed",
    ...(meta?.providerId ? { providerId: meta.providerId } : {}),
    ...(meta?.modelId ? { modelId: meta.modelId } : {}),
    ...(meta?.catalogModelId ? { catalogModelId: meta.catalogModelId } : {}),
    summary: run?.summary ?? null,
    error: run?.error ?? null,
    ...(meta?.usage ? { usage: meta.usage } : {}),
    ...(meta?.pricingStatus ? { pricingStatus: meta.pricingStatus } : {}),
    ...(meta?.estimatedCostUsd !== undefined ? { estimatedCostUsd: meta.estimatedCostUsd } : {}),
  };
}

function buildMemberRerunPrompt(params: {
  entry: SelectiveRerunPlanEntry;
  instruction?: string | undefined;
  outputsByMemberId: ReadonlyMap<
    string,
    { name: string; role: string; summary: string; reused: boolean }
  >;
}): string {
  const { entry, instruction, outputsByMemberId } = params;
  const sections: string[] = [
    `You are "${entry.member.name}" (${entry.member.role}, type: ${entry.member.typeName}).`,
    `Objective: ${entry.member.objective}`,
    `Selective re-execution reason: ${entry.reason}.`,
  ];

  if (instruction?.trim()) {
    sections.push(`Reviewer / user correction:\n${instruction.trim()}`);
  }

  if (entry.previousRun) {
    const priorNote =
      entry.previousRun.error?.trim() ||
      entry.previousRun.summary?.trim() ||
      `Prior status: ${entry.previousRun.status}`;
    sections.push(`Previous attempt (${entry.previousRun.status}):\n${priorNote}`);
  }

  const handoffIds = entry.member.handoffFrom ?? [];
  if (handoffIds.length > 0) {
    const handoffLines = handoffIds.map((depId) => {
      const dep = outputsByMemberId.get(depId);
      if (!dep) return `- ${depId}: (no output available)`;
      const tag = dep.reused ? "preserved settled sibling" : "freshly re-executed";
      return `- ${dep.name} (${dep.role}, ${tag}):\n${dep.summary}`;
    });
    sections.push(`Upstream handoffs:\n${handoffLines.join("\n")}`);
  }

  sections.push(
    "Provide a concise, grounded, updated finding addressing your objective and any correction above. You cannot look anything up in this pass, so work from the material above and say what would have to be checked again."
  );
  return sections.join("\n\n");
}

function buildVerifierPrompt(params: {
  teamPreset: TeamPreset;
  instruction?: string | undefined;
  reusedMembers: readonly SelectiveRerunMemberResult[];
  rerunMembers: readonly SelectiveRerunMemberResult[];
}): string {
  const { teamPreset, instruction, reusedMembers, rerunMembers } = params;
  const lines: string[] = [
    `Team "${teamPreset.name}" completed a selective re-execution.`,
    "Synthesize and verify the updated team conclusion using the freshly re-executed specialist outputs together with the preserved settled siblings.",
  ];
  if (instruction?.trim()) {
    lines.push(`User correction / focus:\n${instruction.trim()}`);
  }
  if (reusedMembers.length > 0) {
    lines.push(
      "Preserved settled siblings (unchanged, not re-run):\n" +
        reusedMembers
          .map((m) => `- ${m.name} (${m.role}): ${m.summary?.trim() || "(no summary)"}`)
          .join("\n")
    );
  }
  lines.push(
    "Freshly re-executed members:\n" +
      rerunMembers
        .map(
          (m) =>
            `- ${m.name} (${m.role}, reason=${m.reason}, status=${m.status}): ${m.summary?.trim() || m.error?.trim() || "(no output)"}`
        )
        .join("\n")
  );
  lines.push(
    "Return a clear, verified conclusion noting what changed from the re-executed members and confirming consistency with the settled siblings."
  );
  return lines.join("\n\n");
}

export interface SelectiveRerunBudgetOptions {
  maxRunTokens?: number | undefined;
  maxRunCostUsd?: number | undefined;
  hardDollarMode?: boolean | undefined;
  env?: Record<string, string | undefined> | undefined;
  requestUnknownRateBound?: SpecialistBudgetOptions["requestUnknownRateBound"];
}

export interface ExecuteSelectiveRerunParams {
  userId: string;
  conversationId: string;
  parentRunId: string;
  teamPreset: TeamPreset;
  plan: SelectiveRerunPlan;
  /** Validated in-memory BYOK routes resolved via `resolveTeamPresetMemberCredentials`. */
  routesByMemberId: ReadonlyMap<string, ResolvedTeamMemberRoute>;
  /** Validated in-memory BYOK credential for the lead verifier/synthesis call. */
  leadModel: {
    modelId: string;
    customModel?: string | undefined;
    customProvider?: ProviderId | undefined;
    effort?: string | undefined;
    apiKey: string;
    baseUrl?: string | undefined;
  };
  instruction?: string | undefined;
  subagentRunRepository: SubagentRunRepository;
  budget?: SelectiveRerunBudgetOptions | undefined;
  signal?: AbortSignal | undefined;
}

function isValidRateBound(bound: unknown): bound is ModelPricingRates {
  if (!bound || typeof bound !== "object") return false;
  const candidate = bound as Record<string, unknown>;
  return (
    typeof candidate["inputUsdPerMillion"] === "number" &&
    Number.isFinite(candidate["inputUsdPerMillion"]) &&
    candidate["inputUsdPerMillion"] >= 0 &&
    typeof candidate["outputUsdPerMillion"] === "number" &&
    Number.isFinite(candidate["outputUsdPerMillion"]) &&
    candidate["outputUsdPerMillion"] >= 0
  );
}

function isBudgetGateMessage(message: string): boolean {
  return (
    message.startsWith("Hard-dollar budget mode stopped:") ||
    message.startsWith("Run budget limit reached")
  );
}

/**
 * Executes only the members in `plan.rerunOrder` (in topological handoff order) using
 * freshly resolved BYOK credentials, enforces shared run spend bounds and hard-dollar
 * mode, persists each new attempt in `subagent_runs`, and runs one dependent
 * verifier/synthesis conclusion call. Settled siblings are never called or re-billed.
 */
export async function executeSelectiveRerun(
  params: ExecuteSelectiveRerunParams
): Promise<SelectiveRerunResponse> {
  const {
    userId,
    conversationId,
    parentRunId,
    teamPreset,
    plan,
    routesByMemberId,
    leadModel,
    instruction,
    subagentRunRepository,
    budget,
    signal,
  } = params;

  const reusedResults = plan.reusedMembers.map(toReusedMemberResult);

  if (plan.rerunOrder.length === 0) {
    return {
      conversationId,
      teamPresetId: teamPreset.id,
      parentRunId,
      rerunMembers: [],
      reusedMembers: reusedResults,
      verifierConclusion: null,
      reexecutedCount: 0,
      reusedCount: reusedResults.length,
    };
  }

  const unsupportedMembers = findUnsupportedSelectiveRerunMembers(plan.rerunOrder);
  if (unsupportedMembers.length > 0) {
    throw new SelectiveRerunError(400, formatUnsupportedSelectiveRerunError(unsupportedMembers));
  }

  const configuredBounds = readConfiguredSpendBounds(budget?.env);
  const maxRunTokens = budget?.maxRunTokens ?? configuredBounds.maxRunTokens;
  const maxUnpricedRunTokens =
    budget?.maxRunTokens ?? configuredBounds.maxUnpricedRunTokens ?? maxRunTokens;
  const maxRunCostUsd = budget?.maxRunCostUsd ?? configuredBounds.maxRunCostUsd;
  const hardDollarMode = budget?.hardDollarMode ?? configuredBounds.hardDollarMode;

  const leadModelForPricing = leadModel.customModel?.trim() || leadModel.modelId;
  const leadCatalogModelId = leadModel.customModel ? undefined : leadModel.modelId;
  const leadBudgetTarget = {
    modelId: leadModelForPricing,
    ...(leadCatalogModelId ? { catalogModelId: leadCatalogModelId } : {}),
    ...(leadModel.customProvider ? { providerId: leadModel.customProvider } : {}),
  };

  // Pre-flight hard-dollar check across every scheduled member and the lead verifier
  // before any provider call is made.
  const preflightBounds = new Map<string, ModelPricingRates>();
  if (hardDollarMode) {
    const targetsToCheck: Array<{
      key: string;
      modelId: string;
      catalogModelId?: string;
      providerId?: ProviderId;
    }> = [];
    for (const entry of plan.rerunOrder) {
      const route = routesByMemberId.get(entry.member.id);
      if (!route) {
        throw new Error(
          `Missing validated BYOK route for team member "${entry.member.name}" (${entry.member.id}).`
        );
      }
      targetsToCheck.push({
        key: `${route.providerId}:${route.catalogModelId ?? ""}:${route.upstreamModelId}`,
        modelId: route.upstreamModelId,
        ...(route.catalogModelId ? { catalogModelId: route.catalogModelId } : {}),
        providerId: route.providerId,
      });
    }
    targetsToCheck.push({
      key: `${leadBudgetTarget.providerId ?? ""}:${leadBudgetTarget.catalogModelId ?? ""}:${leadBudgetTarget.modelId}`,
      ...leadBudgetTarget,
    });

    for (const target of targetsToCheck) {
      const resolution = resolveCatalogModelPricing(target);
      if (resolution.pricing || preflightBounds.has(target.key)) continue;
      const bound = budget?.requestUnknownRateBound
        ? await budget.requestUnknownRateBound({
            modelId: target.modelId,
            ...((resolution.catalogModelId ?? target.catalogModelId)
              ? { catalogModelId: resolution.catalogModelId ?? target.catalogModelId }
              : {}),
            ...((resolution.providerId ?? target.providerId)
              ? { providerId: resolution.providerId ?? target.providerId }
              : {}),
          })
        : null;
      if (!isValidRateBound(bound)) {
        const label =
          (resolution.providerId ?? target.providerId)
            ? `${resolution.providerId ?? target.providerId}/${target.modelId}`
            : target.modelId;
        throw new SelectiveRerunError(
          400,
          `Hard-dollar budget mode stopped: rate for unpriced model '${label}' is unknown and no bound was provided.`
        );
      }
      preflightBounds.set(target.key, bound);
    }
  }

  let cumulativeTokens = 0;
  let cumulativeUnpricedTokens = 0;
  let cumulativeCostUsd = 0;

  const runBudgeted = createSpecialistBudget(
    () => ({
      tokens: Math.max(0, maxRunTokens - cumulativeTokens),
      unpricedTokens: Math.max(0, maxUnpricedRunTokens - cumulativeUnpricedTokens),
      usd: Math.max(0, maxRunCostUsd - cumulativeCostUsd),
    }),
    {
      hardDollarMode,
      requestUnknownRateBound: async (target) => {
        const key = `${target.providerId ?? ""}:${target.catalogModelId ?? ""}:${target.modelId}`;
        const cached = preflightBounds.get(key);
        if (cached) return cached;
        return budget?.requestUnknownRateBound ? budget.requestUnknownRateBound(target) : null;
      },
    }
  );

  const assertWithinRunBounds = (stage: string) => {
    const usedUnpriced = cumulativeUnpricedTokens > maxUnpricedRunTokens;
    if (usedUnpriced || cumulativeTokens > maxRunTokens || cumulativeCostUsd > maxRunCostUsd) {
      const tokenLimit = usedUnpriced ? maxUnpricedRunTokens : maxRunTokens;
      throw new SelectiveRerunError(
        400,
        `Run budget limit reached (${cumulativeTokens}/${tokenLimit} tokens, $${cumulativeCostUsd.toFixed(4)}/$${maxRunCostUsd.toFixed(2)} USD). Stopped after ${stage}.`
      );
    }
  };

  // Track latest outputs per member ID so downstream re-runs receive both preserved
  // settled sibling outputs and freshly re-executed upstream outputs.
  const outputsByMemberId = new Map<
    string,
    { name: string; role: string; summary: string; reused: boolean }
  >();
  for (const reused of plan.reusedMembers) {
    outputsByMemberId.set(reused.member.id, {
      name: reused.member.name,
      role: reused.member.role,
      summary: reused.previousRun?.summary?.trim() || "(settled without summary)",
      reused: true,
    });
  }

  const rerunResults: SelectiveRerunMemberResult[] = [];

  for (const entry of plan.rerunOrder) {
    const route = routesByMemberId.get(entry.member.id);
    if (!route) {
      throw new Error(
        `Missing validated BYOK route for team member "${entry.member.name}" (${entry.member.id}).`
      );
    }

    const subagentId = `rerun-${randomUUID().slice(0, 12)}`;
    const startedAt = Date.now();
    const prompt = buildMemberRerunPrompt({ entry, instruction, outputsByMemberId });
    const systemInstruction = `You are a specialist member (${entry.member.role}) of team "${teamPreset.name}". Deliver accurate, concise findings for your assigned objective.`;

    const modelIdForCall = route.catalogModelId ?? "custom-model";
    const memberTarget = {
      modelId: route.upstreamModelId,
      ...(route.catalogModelId ? { catalogModelId: route.catalogModelId } : {}),
      providerId: route.providerId,
    };
    let resolvedMemberBound: ModelPricingRates | undefined;
    let memberCallStarted = false;

    try {
      const generated = await runBudgeted(
        memberTarget,
        DEFAULT_RERUN_MAX_OUTPUT_TOKENS,
        (usage: SpecialistUsage, bound?: ModelPricingRates) => {
          resolvedMemberBound = bound;
          const callAccounting = calculateCallCostAccounting({
            modelId: route.upstreamModelId,
            catalogModelId: route.catalogModelId,
            providerId: route.providerId,
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
            totalTokens: usage.totalTokens,
            billedCostUsd: usage.billedCostUsd,
            rateBound: bound,
          });
          cumulativeTokens += callAccounting.usage.totalTokens;
          cumulativeUnpricedTokens += callAccounting.unpricedTokens;
          cumulativeCostUsd += callAccounting.billedCostUsd ?? callAccounting.estimatedCostUsd ?? 0;
        },
        async (maxOutputTokens, _reserve, bound) => {
          resolvedMemberBound = bound;
          memberCallStarted = true;
          return generateMultiProviderChat({
            modelId: modelIdForCall,
            ...(route.catalogModelId
              ? {}
              : { customModel: route.upstreamModelId, customProvider: route.providerId }),
            messages: [{ role: "user", content: prompt }],
            systemInstruction,
            effort: leadModel.effort,
            maxOutputTokens,
            injectedApiKey: route.apiKey,
            injectedBaseUrl: route.baseUrl,
            signal,
          });
        }
      );

      const finishedAt = Date.now();
      const accounting = calculateCallCostAccounting({
        modelId: generated.modelUsed,
        catalogModelId: route.catalogModelId,
        providerId: route.providerId,
        inputTokens: generated.usage?.inputTokens,
        outputTokens: generated.usage?.outputTokens,
        totalTokens: generated.usage?.totalTokens,
        rateBound: resolvedMemberBound,
      });

      // Persist the new attempt without ever storing route credentials in metadata.
      await subagentRunRepository.upsertRun(userId, {
        id: subagentId,
        conversationId,
        parentRunId,
        parentAgentId: entry.previousRun?.id ?? null,
        role: entry.member.role,
        typeName: entry.member.typeName,
        objective: entry.member.objective,
        status: "completed",
        summary: generated.text,
        messages: [
          { role: "user", content: prompt, createdAt: startedAt },
          { role: "assistant", content: generated.text, createdAt: finishedAt },
        ],
        startedAt,
        updatedAt: finishedAt,
        finishedAt,
        metadata: {
          teamPresetId: teamPreset.id,
          teamMemberId: entry.member.id,
          providerId: route.providerId,
          modelId: generated.modelUsed,
          ...(route.catalogModelId ? { catalogModelId: route.catalogModelId } : {}),
          usage: accounting.usage,
          pricingStatus: accounting.pricingStatus,
          ...(accounting.pricingVersion ? { pricingVersion: accounting.pricingVersion } : {}),
          ...(accounting.estimatedCostUsd !== undefined
            ? { estimatedCostUsd: accounting.estimatedCostUsd }
            : {}),
          ...(accounting.unpricedTokens > 0 ? { unpricedTokens: accounting.unpricedTokens } : {}),
          contextManifest: {
            ...(entry.member.workspaceMode ? { workspaceMode: entry.member.workspaceMode } : {}),
            ...(entry.member.handoffFrom?.length ? { handoffFrom: entry.member.handoffFrom } : {}),
            delegatedInstruction: (instruction?.trim() || entry.member.objective).slice(0, 4_000),
          },
        },
      });

      outputsByMemberId.set(entry.member.id, {
        name: entry.member.name,
        role: entry.member.role,
        summary: generated.text,
        reused: false,
      });

      rerunResults.push({
        memberId: entry.member.id,
        name: entry.member.name,
        role: entry.member.role,
        action: "rerun",
        reason: entry.reason,
        subagentId,
        ...(entry.previousRun?.id ? { previousSubagentId: entry.previousRun.id } : {}),
        status: "completed",
        providerId: route.providerId,
        modelId: generated.modelUsed,
        ...(route.catalogModelId ? { catalogModelId: route.catalogModelId } : {}),
        summary: generated.text,
        error: null,
        usage: accounting.usage,
        pricingStatus: accounting.pricingStatus,
        ...(accounting.estimatedCostUsd !== undefined
          ? { estimatedCostUsd: accounting.estimatedCostUsd }
          : {}),
      });

      assertWithinRunBounds(`re-executing "${entry.member.name}"`);
    } catch (error) {
      if (error instanceof SelectiveRerunError) throw error;
      const message = error instanceof Error ? error.message : String(error ?? "Execution failed");
      if (!memberCallStarted && isBudgetGateMessage(message)) {
        throw new SelectiveRerunError(400, message);
      }
      const finishedAt = Date.now();
      await subagentRunRepository.upsertRun(userId, {
        id: subagentId,
        conversationId,
        parentRunId,
        parentAgentId: entry.previousRun?.id ?? null,
        role: entry.member.role,
        typeName: entry.member.typeName,
        objective: entry.member.objective,
        status: "failed",
        error: message.slice(0, 1_000),
        startedAt,
        updatedAt: finishedAt,
        finishedAt,
        metadata: {
          teamPresetId: teamPreset.id,
          teamMemberId: entry.member.id,
          providerId: route.providerId,
          modelId: route.upstreamModelId,
          ...(route.catalogModelId ? { catalogModelId: route.catalogModelId } : {}),
        },
      });
      throw error;
    }
  }

  // Run one dependent verifier/synthesis conclusion call combining preserved settled
  // siblings with the freshly re-executed members.
  const verifierPrompt = buildVerifierPrompt({
    teamPreset,
    instruction,
    reusedMembers: reusedResults,
    rerunMembers: rerunResults,
  });
  let verifierGenerated: Awaited<ReturnType<typeof generateMultiProviderChat>>;
  try {
    verifierGenerated = await runBudgeted(
      leadBudgetTarget,
      DEFAULT_RERUN_MAX_OUTPUT_TOKENS,
      (usage: SpecialistUsage, bound?: ModelPricingRates) => {
        const callAccounting = calculateCallCostAccounting({
          modelId: leadBudgetTarget.modelId,
          catalogModelId: leadBudgetTarget.catalogModelId,
          providerId: leadBudgetTarget.providerId,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          totalTokens: usage.totalTokens,
          billedCostUsd: usage.billedCostUsd,
          rateBound: bound,
        });
        cumulativeTokens += callAccounting.usage.totalTokens;
        cumulativeUnpricedTokens += callAccounting.unpricedTokens;
        cumulativeCostUsd += callAccounting.billedCostUsd ?? callAccounting.estimatedCostUsd ?? 0;
      },
      async (maxOutputTokens) =>
        generateMultiProviderChat({
          modelId: leadModel.modelId,
          ...(leadModel.customModel ? { customModel: leadModel.customModel } : {}),
          ...(leadModel.customProvider ? { customProvider: leadModel.customProvider } : {}),
          messages: [{ role: "user", content: verifierPrompt }],
          systemInstruction:
            "You are the team verifier and synthesizer. Reconcile freshly re-executed specialist outputs with preserved settled siblings into one clear, verified conclusion.",
          effort: leadModel.effort,
          maxOutputTokens,
          injectedApiKey: leadModel.apiKey,
          injectedBaseUrl: leadModel.baseUrl,
          signal,
        })
    );
  } catch (error) {
    if (error instanceof SelectiveRerunError) throw error;
    const message = error instanceof Error ? error.message : String(error ?? "Verifier failed");
    if (isBudgetGateMessage(message)) {
      throw new SelectiveRerunError(400, message);
    }
    throw error;
  }

  return {
    conversationId,
    teamPresetId: teamPreset.id,
    parentRunId,
    rerunMembers: rerunResults,
    reusedMembers: reusedResults,
    verifierConclusion: verifierGenerated.text,
    reexecutedCount: rerunResults.length,
    reusedCount: reusedResults.length,
  };
}
