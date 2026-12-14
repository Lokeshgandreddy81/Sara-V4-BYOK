import type { ProviderId, TeamPreset } from "@charan-interiors/contracts";

/**
 * Resolved per-member BYOK provider route for a team preset run.
 * Every member's provider credential is validated before any provider call runs.
 */
export interface ResolvedTeamMemberRoute {
  memberId: string;
  name: string;
  typeName: string;
  role: string;
  providerId: ProviderId;
  upstreamModelId: string;
  catalogModelId?: string;
  apiKey: string;
  baseUrl: string;
  inheritedParent: boolean;
}

/**
 * Formats the active team preset and its resolved member routes into a system
 * instruction section so the lead coordinator invokes each member with its
 * `TeamMemberId`, `TypeName`, `Role`, `Workspace`, and `HandoffFrom` edges.
 */
export function buildTeamPresetSystemInstruction(
  teamPreset: TeamPreset,
  routes?: readonly ResolvedTeamMemberRoute[]
): string {
  const routeByMemberId = new Map((routes ?? []).map((route) => [route.memberId, route]));
  const lines = [
    "<active_team_preset>",
    `Saved team preset active: "${teamPreset.name}".`,
    ...(teamPreset.description ? [`Description: ${teamPreset.description}`] : []),
    "Use `invoke_subagent` to delegate to these configured team members, passing `TeamMemberId` so each specialist runs on its assigned BYOK model and provider route.",
    "Respect each member's `HandoffFrom` dependencies (wait for upstream members to finish before launching dependent members with their conversationIds).",
    "Members:",
  ];

  for (const member of teamPreset.members) {
    const route = routeByMemberId.get(member.id);
    const modelTag = route
      ? `${route.providerId}/${route.catalogModelId ?? route.upstreamModelId}`
      : member.customModel
        ? `${member.providerId ?? "custom"}/${member.customModel}`
        : member.modelId
          ? `${member.providerId ?? "catalog"}/${member.modelId}`
          : "inherit";
    const workspacePart = member.workspaceMode ? ` | Workspace=${member.workspaceMode}` : "";
    const handoffPart = member.handoffFrom?.length
      ? ` | HandoffFrom=[${member.handoffFrom.join(", ")}]`
      : "";
    lines.push(
      `- TeamMemberId="${member.id}" | Name="${member.name}" | TypeName="${member.typeName}" | Role="${member.role}" | Model=${modelTag}${workspacePart}${handoffPart}`
    );
    lines.push(`  Objective: ${member.objective}`);
  }
  lines.push("</active_team_preset>");
  return lines.join("\n");
}

/**
 * Matches an `invoke_subagent` call to a resolved team member route.
 * - If `teamMemberId` is provided, requires an exact (case-insensitive) memberId match.
 * - Otherwise matches unambiguously by member `name` or `role`, or by unique `typeName`.
 */
export function matchTeamMemberRoute(
  routes: readonly ResolvedTeamMemberRoute[] | undefined,
  query: {
    teamMemberId?: unknown;
    role?: string;
    typeName?: string;
  }
): { matched?: ResolvedTeamMemberRoute; explicitNotFound?: string } {
  const rawId = typeof query.teamMemberId === "string" ? query.teamMemberId.trim() : "";
  if (!routes || routes.length === 0) {
    if (rawId) {
      return {
        explicitNotFound: `No active team preset is configured for TeamMemberId '${rawId.slice(0, 64)}'.`,
      };
    }
    return {};
  }

  if (rawId) {
    const lowerId = rawId.toLowerCase();
    const byId = routes.find((route) => route.memberId.toLowerCase() === lowerId);
    if (!byId) {
      const available = routes.map((route) => route.memberId).join(", ");
      return {
        explicitNotFound: `Unknown TeamMemberId '${rawId.slice(0, 64)}'. Available team members: ${available}.`,
      };
    }
    return { matched: byId };
  }

  const normalizedRole = query.role?.trim().toLowerCase() ?? "";
  if (normalizedRole) {
    const byNameOrRole = routes.filter(
      (route) =>
        route.name.toLowerCase() === normalizedRole ||
        route.role.toLowerCase() === normalizedRole ||
        route.memberId.toLowerCase() === normalizedRole
    );
    if (byNameOrRole.length === 1 && byNameOrRole[0]) {
      return { matched: byNameOrRole[0] };
    }
  }

  const normalizedType = query.typeName?.trim().toLowerCase() ?? "";
  if (normalizedType) {
    const byType = routes.filter((route) => route.typeName.toLowerCase() === normalizedType);
    if (byType.length === 1 && byType[0]) {
      return { matched: byType[0] };
    }
  }

  return {};
}
