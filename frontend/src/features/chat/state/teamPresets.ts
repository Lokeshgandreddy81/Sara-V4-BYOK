import {
  ACTIVE_PROVIDER_IDS,
  CURATED_MODEL_IDS,
  CreateTeamPresetRequestSchema,
  MODEL_REGISTRY,
  PROVIDER_CATALOG,
  TEAM_PRESET_MEMBER_TYPES,
  isProviderRetired,
  type CreateTeamPresetRequest,
  type ModelMetadata,
  type ProviderId,
  type TeamPreset,
  type TeamPresetMember,
  type TeamPresetMemberType,
} from "@charan-interiors/contracts";

export interface TeamPresetMemberDraft {
  id: string;
  name: string;
  typeName: TeamPresetMemberType;
  role: string;
  objective: string;
  workspaceMode: "" | "inherit" | "snapshot" | "worktree";
  providerId: "" | ProviderId;
  modelId: string;
  customModel: string;
  handoffFrom: string[];
}

export interface TeamPresetDraft {
  editingId: string | null;
  name: string;
  description: string;
  projectId: string | null;
  members: TeamPresetMemberDraft[];
}

export const TEAM_MEMBER_TYPE_LABELS: Record<TeamPresetMemberType, string> = {
  self: "Specialist",
  research: "Researcher",
  planner: "Planner",
  "ai-architect": "AI Architect",
  "deployment-expert": "Deployment",
  "performance-optimizer": "Performance",
  "repo-reader": "Repo Reader",
  "doc-analyst": "Doc Analyst",
  browser: "Browser",
  implementer: "Implementer",
};

export const ROUTABLE_PROVIDERS: readonly ProviderId[] = ACTIVE_PROVIDER_IDS;

export function createDefaultMemberDraft(index: number): TeamPresetMemberDraft {
  const suffix = index + 1;
  return {
    id: `member-${suffix}`,
    name: suffix === 1 ? "Researcher" : `Specialist ${suffix}`,
    typeName: suffix === 1 ? "research" : "self",
    role: suffix === 1 ? "Gather verified facts" : "Analyze and review",
    objective:
      suffix === 1
        ? "Collect evidence and verify key claims before handoff."
        : "Review upstream findings and highlight risks or gaps.",
    workspaceMode: "",
    providerId: "",
    modelId: "",
    customModel: "",
    handoffFrom: [],
  };
}

export function createEmptyTeamPresetDraft(projectId: string | null = null): TeamPresetDraft {
  return {
    editingId: null,
    name: "",
    description: "",
    projectId,
    members: [createDefaultMemberDraft(0)],
  };
}

export function teamPresetToDraft(preset: TeamPreset): TeamPresetDraft {
  return {
    editingId: preset.id,
    name: preset.name,
    description: preset.description,
    projectId: preset.projectId,
    members: preset.members.map((member) => ({
      id: member.id,
      name: member.name,
      typeName: member.typeName,
      role: member.role,
      objective: member.objective,
      workspaceMode: member.workspaceMode ?? "",
      providerId: member.providerId ?? "",
      modelId: member.modelId ?? "",
      customModel: member.customModel ?? "",
      handoffFrom: [...(member.handoffFrom ?? [])],
    })),
  };
}

export function getCuratedModelsForProvider(providerId: ProviderId): ModelMetadata[] {
  if (isProviderRetired(providerId)) return [];
  const results: ModelMetadata[] = [];
  for (const id of CURATED_MODEL_IDS) {
    const model = MODEL_REGISTRY[id];
    if (model && model.isChatModel && model.provider === providerId) {
      results.push(model);
    }
  }
  return results;
}

export function formatMemberRouteLabel(
  member: Pick<TeamPresetMember, "providerId" | "modelId" | "customModel">
): string {
  const catalogModel = member.modelId ? MODEL_REGISTRY[member.modelId] : undefined;
  const routeProvider = member.providerId || catalogModel?.provider;
  const providerName = routeProvider
    ? `${PROVIDER_CATALOG[routeProvider]?.name ?? routeProvider}${isProviderRetired(routeProvider) ? " (retired)" : ""}`
    : null;
  if (member.modelId === "custom-model" && member.customModel) {
    return providerName
      ? `${providerName} · ${member.customModel} (custom)`
      : `${member.customModel} (custom)`;
  }
  if (member.modelId) {
    const modelLabel = catalogModel?.name ?? member.modelId;
    const resolvedProvider =
      providerName ??
      (catalogModel
        ? (PROVIDER_CATALOG[catalogModel.provider]?.name ?? catalogModel.provider)
        : null);
    return resolvedProvider ? `${resolvedProvider} · ${modelLabel}` : modelLabel;
  }
  if (providerName) return `${providerName} · default model`;
  return "Inherit run model";
}

export function buildTeamPresetRequestFromDraft(
  draft: TeamPresetDraft
): { ok: true; payload: CreateTeamPresetRequest } | { ok: false; error: string } {
  const name = draft.name.trim();
  if (!name) {
    return { ok: false, error: "Give the team preset a name." };
  }
  if (draft.members.length === 0) {
    return { ok: false, error: "Add at least one team member." };
  }

  const retiredProviderId = draft.members
    .flatMap((member) => [
      member.providerId || null,
      member.modelId ? (MODEL_REGISTRY[member.modelId]?.provider ?? null) : null,
    ])
    .find((provider): provider is ProviderId => provider !== null && isProviderRetired(provider));
  if (retiredProviderId) {
    return {
      ok: false,
      error: `${PROVIDER_CATALOG[retiredProviderId].name} is retired. Choose an active provider or inherit the run provider.`,
    };
  }

  const members = draft.members.map((member) => {
    const trimmedId = member.id.trim();
    const trimmedName = member.name.trim();
    const trimmedRole = member.role.trim();
    const trimmedObjective = member.objective.trim();
    const trimmedModelId = member.modelId.trim();
    const trimmedCustomModel = member.customModel.trim();
    const handoffFrom = member.handoffFrom.map((id) => id.trim()).filter(Boolean);

    return {
      id: trimmedId,
      name: trimmedName,
      typeName: TEAM_PRESET_MEMBER_TYPES.includes(member.typeName) ? member.typeName : "self",
      role: trimmedRole,
      objective: trimmedObjective,
      ...(member.workspaceMode ? { workspaceMode: member.workspaceMode } : {}),
      ...(member.providerId ? { providerId: member.providerId } : {}),
      ...(trimmedModelId ? { modelId: trimmedModelId } : {}),
      ...(trimmedCustomModel ? { customModel: trimmedCustomModel } : {}),
      ...(handoffFrom.length > 0 ? { handoffFrom } : {}),
    };
  });

  const parsed = CreateTeamPresetRequestSchema.safeParse({
    name,
    description: draft.description.trim(),
    ...(draft.projectId ? { projectId: draft.projectId } : { projectId: null }),
    members,
  });

  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return {
      ok: false,
      error: firstIssue?.message || "Check the team preset fields and try again.",
    };
  }
  return { ok: true, payload: parsed.data };
}

/**
 * Given team members and a set of user-selected disputed member IDs, returns the
 * selected seeds plus all transitive downstream dependents (members whose
 * `handoffFrom` chain reaches a selected member), preserving team order.
 */
export function computeSelectiveRerunPreview(
  members: readonly TeamPresetMember[],
  disputedMemberIds: readonly string[]
): {
  seedIds: string[];
  downstreamIds: string[];
  preservedIds: string[];
} {
  const knownIds = new Set(members.map((member) => member.id));
  const seedSet = new Set(disputedMemberIds.filter((id) => knownIds.has(id)));
  const dependents = new Map<string, string[]>();
  for (const member of members) {
    for (const source of member.handoffFrom ?? []) {
      const list = dependents.get(source) ?? [];
      list.push(member.id);
      dependents.set(source, list);
    }
  }

  const rerunSet = new Set<string>(seedSet);
  const queue = [...seedSet];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const dep of dependents.get(current) ?? []) {
      if (!rerunSet.has(dep)) {
        rerunSet.add(dep);
        queue.push(dep);
      }
    }
  }

  const seedIds: string[] = [];
  const downstreamIds: string[] = [];
  const preservedIds: string[] = [];
  for (const member of members) {
    if (seedSet.has(member.id)) {
      seedIds.push(member.id);
    } else if (rerunSet.has(member.id)) {
      downstreamIds.push(member.id);
    } else {
      preservedIds.push(member.id);
    }
  }
  return { seedIds, downstreamIds, preservedIds };
}
