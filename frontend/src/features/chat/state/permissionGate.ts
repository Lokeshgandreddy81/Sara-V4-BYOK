import type { ChatPermissionActionKind, ChatPermissionRequest } from "@charan-interiors/contracts";

export type SandboxPolicyMode = "ask" | "auto";
export type PermissionDecision = "approve_once" | "approve_thread" | "decline";

const VALID_KINDS = new Set<ChatPermissionActionKind>([
  "workspace_write",
  "project_mutation",
  "chapter_mutation",
  "bulk_mutation",
  "external_call",
  "sandbox_exec",
]);

const KIND_LABELS: Record<ChatPermissionActionKind, string> = {
  workspace_write: "Workspace write",
  project_mutation: "Project mutation",
  chapter_mutation: "Chapter edit",
  bulk_mutation: "Bulk mutation",
  external_call: "External call",
  sandbox_exec: "Sandbox command",
};

/** Parses and validates a permission confirmation payload from SSE progress events. */
export function parseChatPermissionRequest(
  raw: Record<string, unknown>
): ChatPermissionRequest | null {
  if (raw.type !== "permission") return null;
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  const title = typeof raw.title === "string" ? raw.title.replace(/\s+/g, " ").trim() : "";
  const actionKind =
    typeof raw.actionKind === "string" &&
    VALID_KINDS.has(raw.actionKind as ChatPermissionActionKind)
      ? (raw.actionKind as ChatPermissionActionKind)
      : null;
  const target = typeof raw.target === "string" ? raw.target.replace(/\s+/g, " ").trim() : "";
  const summary = typeof raw.summary === "string" ? raw.summary.replace(/\s+/g, " ").trim() : "";
  if (!/^[a-z0-9][a-z0-9_-]{0,48}$/i.test(id) || !title || !actionKind || !target || !summary) {
    return null;
  }
  const details = Array.isArray(raw.details)
    ? raw.details
        .filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
        .map((item) => item.replace(/\s+/g, " ").trim().slice(0, 160))
        .slice(0, 5)
    : undefined;
  const sandboxScope =
    raw.sandboxScope === "workspace" ||
    raw.sandboxScope === "read_only" ||
    raw.sandboxScope === "external"
      ? raw.sandboxScope
      : undefined;
  const effort =
    typeof raw.effort === "string" && raw.effort.trim()
      ? raw.effort.trim().slice(0, 32)
      : undefined;
  // Set when a subagent (not Sara) is asking; the UI shows the prompt on that agent too.
  const subagentId =
    typeof raw.subagentId === "string" && raw.subagentId.trim()
      ? raw.subagentId.trim().slice(0, 200)
      : undefined;
  const subagentName =
    subagentId && typeof raw.subagentName === "string" && raw.subagentName.trim()
      ? raw.subagentName.replace(/\s+/g, " ").trim().slice(0, 100)
      : undefined;
  return {
    id,
    title: title.slice(0, 100),
    actionKind,
    target: target.slice(0, 120),
    summary: summary.slice(0, 240),
    ...(details && details.length > 0 ? { details } : {}),
    ...(sandboxScope ? { sandboxScope } : {}),
    ...(effort ? { effort } : {}),
    ...(subagentId ? { subagentId } : {}),
    ...(subagentName ? { subagentName } : {}),
  };
}

/** Returns a concise human-readable pill label for a consequential action category. */
export function formatPermissionActionKindLabel(kind: ChatPermissionActionKind): string {
  return KIND_LABELS[kind];
}

/** Evaluates whether a permission request can proceed without prompting the user. */
export function shouldAutoApprovePermission(
  policy: SandboxPolicyMode,
  threadApprovedKinds: ReadonlySet<ChatPermissionActionKind>,
  actionKind: ChatPermissionActionKind
): boolean {
  return policy === "auto" || threadApprovedKinds.has(actionKind);
}

/** Formats an explicit follow-up prompt recording the user's approval or decline decision. */
export function buildPermissionDecisionPrompt(
  request: ChatPermissionRequest,
  decision: PermissionDecision
): string {
  if (decision === "decline") {
    return `Declined "${request.title}" targeting ${request.target}. Do not perform this action; suggest a safer read-only alternative.`;
  }
  const scopeLabel = decision === "approve_thread" ? "for this thread" : "once";
  return `Approved (${scopeLabel}) "${request.title}" targeting ${request.target}. Proceed cleanly with this action.`;
}
