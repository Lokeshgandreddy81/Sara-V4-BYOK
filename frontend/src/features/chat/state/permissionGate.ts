import type {
  ChatElicitationField,
  ChatPermissionActionKind,
  ChatPermissionRequest,
} from "@charan-interiors/contracts";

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
  const form = raw.form === undefined ? undefined : parseElicitationFields(raw.form);
  // A form that doesn't parse would let "Allow" submit nothing: refuse the whole prompt.
  if (form === null) return null;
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
    ...(raw.oneTime === true ? { oneTime: true } : {}),
    ...(raw.needsUser === true ? { needsUser: true } : {}),
    ...(form ? { form: { fields: form } } : {}),
  };
}

function text(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * Re-checks a connector form's fields from the stream: only the shapes Sara can render, at most
 * 24 fields and 50 options. A malformed form drops the whole form, so the prompt can't submit.
 */
export function parseElicitationFields(raw: unknown): ChatElicitationField[] | null {
  if (!raw || typeof raw !== "object") return null;
  const fields = (raw as { fields?: unknown }).fields;
  if (!Array.isArray(fields) || fields.length === 0 || fields.length > 24) return null;
  const parsed: ChatElicitationField[] = [];
  for (const entry of fields) {
    if (!entry || typeof entry !== "object") return null;
    const f = entry as Record<string, unknown>;
    const name = text(f.name, 100);
    if (!name) return null;
    const base = {
      name,
      required: f.required === true,
      ...(text(f.title, 200) ? { title: text(f.title, 200)! } : {}),
      ...(text(f.description, 200) ? { description: text(f.description, 200)! } : {}),
    };
    switch (f.kind) {
      case "text": {
        const format =
          f.format === "email" ||
          f.format === "uri" ||
          f.format === "date" ||
          f.format === "date-time"
            ? f.format
            : undefined;
        parsed.push({
          ...base,
          kind: "text",
          ...(format ? { format } : {}),
          ...(num(f.minLength) !== undefined ? { minLength: num(f.minLength)! } : {}),
          ...(num(f.maxLength) !== undefined ? { maxLength: num(f.maxLength)! } : {}),
          ...(typeof f.default === "string" ? { default: f.default } : {}),
        });
        break;
      }
      case "number":
        parsed.push({
          ...base,
          kind: "number",
          integer: f.integer === true,
          ...(num(f.minimum) !== undefined ? { minimum: num(f.minimum)! } : {}),
          ...(num(f.maximum) !== undefined ? { maximum: num(f.maximum)! } : {}),
          ...(num(f.default) !== undefined ? { default: num(f.default)! } : {}),
        });
        break;
      case "boolean":
        parsed.push({
          ...base,
          kind: "boolean",
          ...(typeof f.default === "boolean" ? { default: f.default } : {}),
        });
        break;
      case "choice": {
        if (!Array.isArray(f.options) || f.options.length === 0 || f.options.length > 50) {
          return null;
        }
        const options: Array<{ value: string; label: string }> = [];
        for (const option of f.options) {
          const o = option && typeof option === "object" ? (option as Record<string, unknown>) : {};
          if (typeof o.value !== "string") return null;
          options.push({ value: o.value, label: text(o.label, 200) ?? o.value });
        }
        const multiple = f.multiple === true;
        const fallback = multiple
          ? Array.isArray(f.default)
            ? f.default.filter((v): v is string => typeof v === "string")
            : undefined
          : typeof f.default === "string"
            ? f.default
            : undefined;
        parsed.push({
          ...base,
          kind: "choice",
          multiple,
          options,
          ...(num(f.minItems) !== undefined ? { minItems: num(f.minItems)! } : {}),
          ...(num(f.maxItems) !== undefined ? { maxItems: num(f.maxItems)! } : {}),
          ...(fallback !== undefined ? { default: fallback } : {}),
        });
        break;
      }
      default:
        return null;
    }
  }
  return parsed;
}

/** Returns a concise human-readable pill label for a consequential action category. */
export function formatPermissionActionKindLabel(kind: ChatPermissionActionKind): string {
  return KIND_LABELS[kind];
}

/** Evaluates whether a permission request can proceed without prompting the user. */
export function shouldAutoApprovePermission(
  policy: SandboxPolicyMode,
  threadApprovedKinds: ReadonlySet<ChatPermissionActionKind>,
  { actionKind, needsUser }: Pick<ChatPermissionRequest, "actionKind" | "needsUser">
): boolean {
  return !needsUser && (policy === "auto" || threadApprovedKinds.has(actionKind));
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
