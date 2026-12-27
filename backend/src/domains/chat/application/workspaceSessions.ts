import type {
  ChatSubagentStatus,
  SubagentAttemptRecord,
  WorkspaceChildSession,
} from "@charan-interiors/contracts";
import type {
  StoredSubagentRun,
  WorkspaceSubagentRunEntry,
} from "../repositories/subagentRunRepository.js";
import type { SubagentPatchPreview } from "./subagentPatchPreview.js";

export type WorkspaceStatusBucket = WorkspaceChildSession["statusBucket"];

const ACTIVE_STATUSES = new Set<ChatSubagentStatus>(["queued", "running", "idle"]);
const FINISHED_STATUSES = new Set<ChatSubagentStatus>(["completed", "closed", "released"]);

/** Follow-up replies are stored as their own rows but belong to the original child. */
export function isFollowUpRun(run: Pick<StoredSubagentRun, "id">): boolean {
  return run.id.startsWith("followup-");
}

/** A team member that was run again has a row of its own, under the attempt that it replaces. */
export function isRerun(run: Pick<StoredSubagentRun, "id">): boolean {
  return run.id.startsWith("rerun-");
}

/** Whether another agent started it. */
export function isNestedAgent(run: Pick<StoredSubagentRun, "id" | "parentAgentId">): boolean {
  return Boolean(run.parentAgentId) && !isFollowUpRun(run) && !isRerun(run);
}

/**
 * Sorts a child into one workspace bucket. A pending permission prompt or an
 * unreviewed patch outranks the run status; an unknown status is interrupted.
 */
export function classifyWorkspaceStatusBucket(
  status: ChatSubagentStatus,
  pending: { hasPendingPermission?: boolean; hasPendingPatch?: boolean } = {}
): WorkspaceStatusBucket {
  if (pending.hasPendingPermission || pending.hasPendingPatch) return "awaiting_approval";
  if (ACTIVE_STATUSES.has(status)) return "active";
  if (FINISHED_STATUSES.has(status)) return "finished";
  return "interrupted";
}

/** In-app link that reopens a child in its conversation (relative, never a server path). */
export function buildWorkspaceDeepLink(target: {
  conversationId: string;
  parentRunId?: string | null | undefined;
  childId: string;
}): string {
  return (
    `/chat?conversation=${encodeURIComponent(target.conversationId)}` +
    (target.parentRunId ? `&run=${encodeURIComponent(target.parentRunId)}` : "") +
    `&child=${encodeURIComponent(target.childId)}`
  );
}

/** Files of a patch still waiting for review, or null when nothing awaits a decision. */
export function pendingPatchReview(
  preview: SubagentPatchPreview | null | undefined
): { digest: string; filesCount: number } | null {
  // A revision request hands the patch back to the child, so it waits on the agent, not the user.
  if (!preview || preview.applied || preview.rejected || preview.revisionRequest) return null;
  const applied = new Set(preview.appliedFiles ?? []);
  const filesCount = preview.changedFiles.filter((file) => !applied.has(file.path)).length;
  return filesCount > 0 ? { digest: preview.digest, filesCount } : null;
}

const ATTEMPT_STATUSES = new Set<SubagentAttemptRecord["status"]>([
  "queued",
  "running",
  "idle",
  "closed",
  "aborted",
  "completed",
  "released",
  "failed",
  "timed_out",
  "cancelled",
]);

/** Root run plus its follow-ups and retries, oldest first, numbered from 1. */
export function buildAttemptRecords(
  runs: readonly StoredSubagentRun[],
  rootId: string
): SubagentAttemptRecord[] {
  return [...runs]
    .sort((a, b) => a.startedAt - b.startedAt || a.updatedAt - b.updatedAt)
    .slice(0, 30)
    .map((run, index) => ({
      id: run.id,
      attemptNumber: index + 1,
      kind: run.id === rootId ? "initial" : isFollowUpRun(run) ? "followup" : "retry",
      status: ATTEMPT_STATUSES.has(run.status as SubagentAttemptRecord["status"])
        ? (run.status as SubagentAttemptRecord["status"])
        : "aborted",
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      ...(run.metadata.modelId ? { modelId: run.metadata.modelId } : {}),
      ...(run.metadata.providerId ? { providerId: run.metadata.providerId } : {}),
      ...(run.summary ? { summary: run.summary.slice(0, 1_000) } : {}),
      ...(run.error ? { error: run.error.slice(0, 1_000) } : {}),
    }));
}

/** Projects a stored run into the client-facing workspace list item. */
export function toWorkspaceChildSession(
  entry: WorkspaceSubagentRunEntry,
  overlay: {
    ownerId: string;
    hasPendingPermission: boolean;
    pendingPatch: { digest: string; filesCount: number } | null;
    attemptCount: number;
  }
): WorkspaceChildSession {
  const { run } = entry;
  const statusBucket = classifyWorkspaceStatusBucket(run.status, {
    hasPendingPermission: overlay.hasPendingPermission,
    hasPendingPatch: overlay.pendingPatch !== null,
  });
  const status = ATTEMPT_STATUSES.has(run.status as SubagentAttemptRecord["status"])
    ? (run.status as WorkspaceChildSession["status"])
    : "aborted";
  return {
    id: run.id,
    conversationId: run.conversationId,
    conversationTitle: entry.conversationTitle,
    projectId: entry.projectId,
    ownerId: overlay.ownerId,
    parentRunId: run.parentRunId,
    parentAgentId: run.parentAgentId,
    role: run.role,
    typeName: run.typeName,
    objective: run.objective,
    status,
    statusBucket,
    ...(statusBucket === "awaiting_approval"
      ? {
          awaitingApprovalReason: overlay.hasPendingPermission
            ? ("permission" as const)
            : ("patch_review" as const),
        }
      : {}),
    ...(overlay.pendingPatch
      ? {
          pendingPatchDigest: overlay.pendingPatch.digest,
          pendingPatchFilesCount: overlay.pendingPatch.filesCount,
        }
      : {}),
    ...(run.metadata.modelId ? { modelId: run.metadata.modelId } : {}),
    ...(run.metadata.providerId ? { providerId: run.metadata.providerId } : {}),
    ...(run.metadata.catalogModelId ? { catalogModelId: run.metadata.catalogModelId } : {}),
    ...(run.metadata.contextManifest ? { contextManifest: run.metadata.contextManifest } : {}),
    ...(run.metadata.effectiveAccess ? { effectiveAccess: run.metadata.effectiveAccess } : {}),
    steeringReceiptsCount: run.metadata.steeringReceipts?.length ?? 0,
    attemptCount: Math.max(1, overlay.attemptCount),
    toolEventsCount: run.toolEvents.length,
    startedAt: run.startedAt,
    updatedAt: run.updatedAt,
    finishedAt: run.finishedAt,
    summary: run.summary,
    error: run.error,
    deepLink: buildWorkspaceDeepLink({
      conversationId: run.conversationId,
      parentRunId: run.parentRunId,
      childId: run.id,
    }),
  };
}
