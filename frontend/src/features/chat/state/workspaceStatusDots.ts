import type { ChatSubagentStatus } from "@charan-interiors/contracts";
import {
  classifyChildSessionStatusBucket,
  type WorkspaceStatusBucket,
} from "./workspaceNavigation";

/** 6px status dot colours shared by the sidebar, the focus tabs and the agent rows. */
export const WORKSPACE_BUCKET_DOT_CLASSES: Record<WorkspaceStatusBucket, string> = {
  active: "bg-sky-500 animate-pulse motion-reduce:animate-none",
  awaiting_approval: "bg-amber-500 animate-pulse motion-reduce:animate-none",
  interrupted: "bg-rose-500",
  finished: "bg-neutral-400",
};

/**
 * Dot for one agent. Queued and idle share the `active` bucket for filters, but neither is
 * working: queued gets a still grey dot, idle (ready for a follow-up) a still blue one.
 */
export function subagentStatusDotClass(status: ChatSubagentStatus): string {
  if (status === "queued") return "bg-neutral-400";
  if (status === "idle") return "bg-sky-500";
  return WORKSPACE_BUCKET_DOT_CLASSES[classifyChildSessionStatusBucket(status)];
}

/** Dot for a child session row: a pending approval or patch wins over the raw status. */
export function workspaceSessionDotClass(session: {
  status: ChatSubagentStatus;
  statusBucket: WorkspaceStatusBucket;
}): string {
  if (session.statusBucket !== "active") return WORKSPACE_BUCKET_DOT_CLASSES[session.statusBucket];
  return subagentStatusDotClass(session.status);
}
