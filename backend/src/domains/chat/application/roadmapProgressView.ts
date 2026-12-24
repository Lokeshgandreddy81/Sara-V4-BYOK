/**
 * The learner's progress as the live catalog sees it (specs/roadmaps-fsrs-sync, I1/I2).
 *
 * Stored rows keep the node id they were written under. After a rename, a learner can have a row
 * under the old id (from before) and one under the new id (from after). Every reader goes through
 * here so both rows count as one node:
 * - status comes from whichever row was written last (`updatedAt`);
 * - the provisional /diagnose record comes from whichever row was diagnosed last, so a newer
 *   status-only row never hides an older diagnosis;
 * - rows for unknown or retired nodes are left out (filtered, never deleted).
 */
import type { RoadmapNodeProgress } from "@charan-interiors/contracts";
import type { RoadmapNodeProgressRepository } from "../repositories/roadmapNodeProgressRepository.js";
import { resolveCatalogNodeId } from "./knowledgeGroundingTools.js";

type AliasMap = Record<string, Record<string, string | null>>;

function diagnosisOf(row: RoadmapNodeProgress): Partial<RoadmapNodeProgress> {
  if (row.diagnosedAt === undefined) return {};
  return {
    diagnosedAt: row.diagnosedAt,
    ...(row.diagnosisGap ? { diagnosisGap: row.diagnosisGap } : {}),
    ...(row.diagnosisNextStep ? { diagnosisNextStep: row.diagnosisNextStep } : {}),
  };
}

/** Folds stored rows into one entry per live node id. `aliasMap` is for tests. */
export function mergeRoadmapProgressRows(
  roadmapId: string,
  rows: readonly RoadmapNodeProgress[],
  aliasMap?: AliasMap
): Map<string, RoadmapNodeProgress> {
  const byNode = new Map<string, RoadmapNodeProgress>();
  for (const row of rows) {
    const liveId = resolveCatalogNodeId(roadmapId, row.nodeId, aliasMap);
    if (!liveId) continue;
    const existing = byNode.get(liveId);
    if (!existing) {
      byNode.set(liveId, { ...row, nodeId: liveId });
      continue;
    }
    const statusSource = row.updatedAt > existing.updatedAt ? row : existing;
    const diagnosisSource = (row.diagnosedAt ?? -1) > (existing.diagnosedAt ?? -1) ? row : existing;
    byNode.set(liveId, {
      nodeId: liveId,
      status: statusSource.status,
      updatedAt: statusSource.updatedAt,
      ...diagnosisOf(diagnosisSource),
    });
  }
  return byNode;
}

/** Every live node's progress for one roadmap. */
export async function loadLiveRoadmapProgress(
  repo: RoadmapNodeProgressRepository,
  userId: string,
  roadmapId: string,
  aliasMap?: AliasMap
): Promise<RoadmapNodeProgress[]> {
  const rows = await repo.list(userId, roadmapId);
  return [...mergeRoadmapProgressRows(roadmapId, rows, aliasMap).values()];
}

/** One live node's progress, including rows stored under its old ids. */
export async function loadLiveNodeProgress(
  repo: RoadmapNodeProgressRepository,
  userId: string,
  roadmapId: string,
  liveNodeId: string,
  aliasMap?: AliasMap
): Promise<RoadmapNodeProgress | null> {
  const rows = await repo.list(userId, roadmapId);
  return mergeRoadmapProgressRows(roadmapId, rows, aliasMap).get(liveNodeId) ?? null;
}
