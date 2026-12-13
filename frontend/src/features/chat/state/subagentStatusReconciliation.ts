import type { ChatSubagentNode } from "@charan-interiors/contracts";
import type { PersistedSubagentRun } from "../../../app/api/chatApi";
import type { ChatMessage } from "../components/chatTypes";

export function reconcileSubagentSnapshotStatus(
  agent: ChatSubagentNode,
  persistedRun: PersistedSubagentRun | undefined,
  snapshotUpdatedAt: number,
  isLive: boolean
): ChatSubagentNode {
  if (!persistedRun || isLive || persistedRun.updatedAt <= snapshotUpdatedAt) return agent;
  return {
    ...agent,
    status: persistedRun.status,
    ...(persistedRun.summary ? { summary: persistedRun.summary } : {}),
  };
}

// Message sequences order snapshots in one conversation. Child rows use their
// own clock, so compare the winning snapshot's server timestamp with updatedAt.
export function latestSwarmSnapshot(messages: readonly ChatMessage[], swarmId: string) {
  let message: ChatMessage | undefined;
  let updatedAt = 0;
  for (const candidate of messages) {
    if (candidate.swarmState?.swarmId !== swarmId) continue;
    const parsed = Date.parse(candidate.timestamp ?? "");
    const time = Number.isFinite(parsed) ? parsed : 0;
    const older =
      message?.sequence != null &&
      candidate.sequence != null &&
      candidate.sequence !== message.sequence
        ? candidate.sequence < message.sequence
        : time < updatedAt;
    if (older) continue;
    message = candidate;
    updatedAt = time;
  }
  return { message, updatedAt };
}

export function mergePersistedSubagentRuns(
  existing: Record<string, PersistedSubagentRun>,
  incoming: readonly PersistedSubagentRun[]
): Record<string, PersistedSubagentRun> {
  const result = { ...existing };
  for (const run of incoming) {
    // A historical reply is a separate attempt. Keep its durable ID and make
    // the newest transcript available from the original inspector on reload.
    const key = run.id.startsWith("followup-") && run.parentAgentId ? run.parentAgentId : run.id;
    const current = result[key];
    if (
      !current ||
      run.updatedAt > current.updatedAt ||
      (run.updatedAt === current.updatedAt && run.id >= current.id)
    )
      result[key] = run;
  }
  return result;
}
