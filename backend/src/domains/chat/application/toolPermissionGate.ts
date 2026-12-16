import { randomUUID } from "node:crypto";
import type { ChatPermissionActionKind, ChatPermissionRequest } from "@charan-interiors/contracts";
import { safeSecretEquals } from "./activeRunSteering.js";

export type PermissionEffect = "allow" | "deny" | "ask";

export interface PermissionRule {
  action: string;
  resource: string;
  effect: PermissionEffect;
  exact?: boolean;
}

export type PermissionPolicy =
  | { readonly kind: "rules"; readonly rules: readonly PermissionRule[] }
  | {
      readonly kind: "override";
      readonly base: PermissionPolicy;
      readonly next: readonly PermissionRule[];
    }
  | {
      readonly kind: "fallback";
      readonly base: PermissionPolicy;
      readonly secondary: PermissionPolicy;
    };

export type PermissionSandboxScope = "workspace" | "read_only" | "external";

export interface ClassifiedToolAction {
  action: string;
  resource: string;
  actionKind: ChatPermissionActionKind;
  sandboxScope: PermissionSandboxScope;
  summary: string;
}

export type ToolPermissionDecision = { decision: "allow" } | { decision: "deny"; reason: string };

export type PermissionRememberScope = "once" | "session";

export type ResolvePermissionStatus = "resolved" | "not_found" | "unauthorized";

export interface LayeredPermissionPolicyInput {
  defaults?: readonly PermissionRule[] | undefined;
  agentRole?: readonly PermissionRule[] | undefined;
  denyOverrides?: readonly PermissionRule[] | undefined;
  sessionApprovals?: readonly PermissionRule[] | undefined;
}

export interface CreateRunPermissionCoordinatorParams {
  runId: string;
  ownerId: string;
  steerToken?: string | undefined;
  rules?: readonly PermissionRule[] | undefined;
  defaultRules?: readonly PermissionRule[] | undefined;
  denyRules?: readonly PermissionRule[] | undefined;
  onAskPermission?: ((req: ChatPermissionRequest) => void) | undefined;
  approvalTimeoutMs?: number | undefined;
}

export interface ResolveRunPermissionParams {
  runId: string;
  ownerId: string;
  steerToken?: string | undefined;
  authenticatedBySession?: boolean | undefined;
  permissionId: string;
  approved: boolean;
  rememberScope?: PermissionRememberScope | undefined;
}

export interface PendingRunPermissionRecord {
  runId: string;
  ownerId: string;
  permissionId: string;
  request: ChatPermissionRequest;
  action: string;
  resource: string;
  target: string;
  createdAt: number;
}

export interface CoordinatorResolveParams {
  runId?: string | undefined;
  ownerId?: string | undefined;
  permissionId: string;
  approved: boolean;
  rememberScope?: PermissionRememberScope | undefined;
}

export interface RunPermissionCoordinator {
  readonly runId: string;
  readonly ownerId: string;
  /** True when an `ask` can reach the user; otherwise every `ask` is denied. */
  readonly interactive: boolean;
  /**
   * `alwaysAsk` ignores allow rules (including Auto mode) and asks the user
   * unless a deny rule matches or the user already approved this exact
   * resource for the session.
   */
  evaluateToolCall: (
    toolName: string,
    input: Record<string, unknown>,
    options?: {
      signal?: AbortSignal | undefined;
      alwaysAsk?: boolean | undefined;
      subagentId?: string | undefined;
      subagentName?: string | undefined;
      onApprovalStateChange?: ((state: "waiting_approval" | "running") => void) | undefined;
    }
  ) => Promise<ToolPermissionDecision>;
  resolvePermissionDecision: (params: CoordinatorResolveParams) => ResolvePermissionStatus;
  getSessionRules: () => readonly PermissionRule[];
  dispose: () => void;
}

const DEFAULT_APPROVAL_TIMEOUT_MS = 5 * 60_000;
const WINDOWS_PATH_RE = /^(?:[a-z][a-z0-9-]{1,62}:)?(?:[A-Za-z]:[\\/]|\/\/|\\\\)/;

const PATH_ACTIONS = new Set([
  "read_only",
  "workspace_write",
  "read",
  "write",
  "edit",
  "external_directory",
]);

const READ_ONLY_TOOLS = new Set([
  "Read",
  "read",
  "read_file",
  "list_files",
  "search_files",
  "Glob",
  "glob",
  "grep",
  "Grep",
  "Skill",
  "skill",
  "read_skill",
  "web_search",
  "load_ui_schema",
  "read_scratch",
  "list_scratch",
  "swarm_board_read",
  "read_board",
]);

const ORCHESTRATION_CONTROL_TOOLS = new Set([
  "define_subagent",
  "invoke_subagent",
  "send_message",
  "manage_subagents",
  "swarm",
  "swarm_board_post",
  "ask_question",
  "manage_schedules",
  "Subagent",
  "post_note",
  "todowrite",
]);

const WORKSPACE_WRITE_TOOLS = new Set([
  "Write",
  "write",
  "Edit",
  "edit",
  "MultiEdit",
  "write_scratch",
  "SendUserFile",
]);

const SANDBOX_EXEC_TOOLS = new Set(["Bash", "bash"]);

const READ_ONLY_MUTATION_SUFFIXES = [
  "_get",
  "_list",
  "_read",
  "_search",
  "_inspect",
  "_view",
  "_health",
  "_status",
];

/** Input key that turns `browser_navigate` into a whole-origin approval request. */
export const BROWSER_ORIGIN_APPROVAL_KEY = "origin";

const EXTERNAL_TOOL_EXACT = new Set([
  "browser_navigate",
  "browser_click",
  "browser_type",
  "browser_snapshot",
  "browser_screenshot",
  "browser_upload",
  "web_fetch",
  "fetch",
  "http_request",
  "generate_image",
]);

export const DEFAULT_PERMISSION_RULES: readonly PermissionRule[] = [
  { action: "read_only", resource: "*", effect: "allow" },
  { action: "orchestration_control", resource: "*", effect: "allow" },
  { action: "workspace_write", resource: "*", effect: "ask" },
  { action: "sandbox_exec", resource: "*", effect: "ask" },
  { action: "external_call", resource: "*", effect: "ask" },
  { action: "project_mutation", resource: "*", effect: "ask" },
  { action: "chapter_mutation", resource: "*", effect: "ask" },
  { action: "bulk_mutation", resource: "*", effect: "ask" },
];

export const AUTO_PERMISSION_RULES: readonly PermissionRule[] = [
  { action: "read_only", resource: "*", effect: "allow" },
  { action: "orchestration_control", resource: "*", effect: "allow" },
  { action: "workspace_write", resource: "*", effect: "allow" },
  { action: "sandbox_exec", resource: "*", effect: "allow" },
  { action: "external_call", resource: "*", effect: "allow" },
  { action: "project_mutation", resource: "*", effect: "allow" },
  { action: "chapter_mutation", resource: "*", effect: "allow" },
  { action: "bulk_mutation", resource: "*", effect: "allow" },
];

export const emptyPermissionPolicy: PermissionPolicy = { kind: "rules", rules: [] };

/**
 * Returns true when filesystem path rules for `action` should match case-insensitively
 * (macOS/Windows hosts or Windows-formatted paths).
 */
export function ignoresCaseForAction(action: string, resource?: string): boolean {
  if (!PATH_ACTIONS.has(action)) return false;
  return (
    process.platform === "darwin" ||
    process.platform === "win32" ||
    (resource !== undefined && WINDOWS_PATH_RE.test(resource))
  );
}

/**
 * Matches `input` against a wildcard glob pattern (`*`, `**\/`, `?`, trailing ` *`).
 * Path separators are normalized to `/` across platforms.
 */
export function matchWildcard(input: string, pattern: string, ignoreCase = false): boolean {
  const normalizedInput = input.replaceAll("\\", "/");
  const normalizedPattern = pattern.replaceAll("\\", "/");

  let regexSource = "^";
  let i = 0;
  while (i < normalizedPattern.length) {
    if (i === normalizedPattern.length - 2 && normalizedPattern.slice(i) === " *") {
      regexSource += "( .*)?";
      i += 2;
      continue;
    }
    if (normalizedPattern.startsWith("**/", i) && (i === 0 || normalizedPattern[i - 1] === "/")) {
      regexSource += "(?:.*/)?";
      i += 3;
      continue;
    }
    const ch = normalizedPattern[i]!;
    if (ch === "*") {
      while (i + 1 < normalizedPattern.length && normalizedPattern[i + 1] === "*") {
        i += 1;
      }
      regexSource += ".*";
    } else if (ch === "?") {
      regexSource += ".";
    } else {
      regexSource += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
    i += 1;
  }
  regexSource += "$";

  const flags = process.platform === "win32" || ignoreCase ? "si" : "s";
  return new RegExp(regexSource, flags).test(normalizedInput);
}

function isPolicyEmpty(policy: PermissionPolicy): boolean {
  return policy.kind === "rules" && policy.rules.length === 0;
}

function matchesRule(rule: PermissionRule, action: string, resource: string): boolean {
  if (!matchWildcard(action, rule.action)) return false;
  const ignoreCase = ignoresCaseForAction(action, resource);
  if (rule.exact) {
    const normalizedInput = resource.replaceAll("\\", "/");
    const normalizedPattern = rule.resource.replaceAll("\\", "/");
    if (process.platform === "win32" || ignoreCase) {
      return normalizedInput.toLowerCase() === normalizedPattern.toLowerCase();
    }
    return normalizedInput === normalizedPattern;
  }
  return matchWildcard(resource, rule.resource, ignoreCase);
}

function matchLastRule(
  rules: readonly PermissionRule[],
  action: string,
  resource: string
): PermissionRule | undefined {
  for (let i = rules.length - 1; i >= 0; i -= 1) {
    const rule = rules[i];
    if (rule && matchesRule(rule, action, resource)) {
      return rule;
    }
  }
  return undefined;
}

function evaluatePolicyRule(
  policy: PermissionPolicy,
  action: string,
  resource: string
): PermissionRule | undefined {
  switch (policy.kind) {
    case "rules":
      return matchLastRule(policy.rules, action, resource);
    case "override":
      return (
        matchLastRule(policy.next, action, resource) ??
        evaluatePolicyRule(policy.base, action, resource)
      );
    case "fallback": {
      const primary = evaluatePolicyRule(policy.base, action, resource);
      if (primary !== undefined && primary.effect !== "ask") {
        return primary;
      }
      return evaluatePolicyRule(policy.secondary, action, resource) ?? primary;
    }
  }
}

/** Builds a permission policy from one or more ordered rulesets (last-match-wins). */
export function createPolicyFromRules(
  ...rulesets: ReadonlyArray<ReadonlyArray<PermissionRule>>
): PermissionPolicy {
  return { kind: "rules", rules: rulesets.flat() };
}

/** Layers last-match-wins override rules on top of `base`. */
export function overridePolicy(
  base: PermissionPolicy,
  ...rulesets: ReadonlyArray<ReadonlyArray<PermissionRule>>
): PermissionPolicy {
  const next = rulesets.flat();
  if (next.length === 0) return base;
  if (base.kind === "rules") {
    return { kind: "rules", rules: [...base.rules, ...next] };
  }
  return { kind: "override", base, next };
}

/** Settles `"ask"` outcomes using `secondary`; `"deny"` and `"allow"` from `base` cannot be overridden. */
export function fallbackPolicy(
  base: PermissionPolicy,
  secondary: PermissionPolicy
): PermissionPolicy {
  if (isPolicyEmpty(base)) return secondary;
  if (isPolicyEmpty(secondary)) return base;
  return { kind: "fallback", base, secondary };
}

/** Evaluates a policy for `(action, resource)`, failing closed to `"ask"` when no rule matches. */
export function evaluatePolicy(
  policy: PermissionPolicy,
  action: string,
  resource: string
): PermissionRule {
  return evaluatePolicyRule(policy, action, resource) ?? { action, resource: "*", effect: "ask" };
}

/** Combines evaluations across multiple resources using lattice precedence (`deny > ask > allow`). */
export function evaluatePolicyAll(
  policy: PermissionPolicy,
  action: string,
  resources: ReadonlyArray<string>
): PermissionEffect {
  const effects = resources.map((resource) => evaluatePolicy(policy, action, resource).effect);
  if (effects.includes("deny")) return "deny";
  if (effects.includes("ask")) return "ask";
  return "allow";
}

/**
 * Composes standard Sara policy layers:
 * `defaults -> agentRole -> denyOverrides` (last-match-wins) with `sessionApprovals` as fallback.
 * Any `deny` in `defaults`, `agentRole`, or `denyOverrides` can never be bypassed by `sessionApprovals`,
 * and `denyOverrides` always beats `allow`/`ask` in lower layers.
 */
export function buildLayeredPermissionPolicy(
  layers: LayeredPermissionPolicyInput
): PermissionPolicy {
  const defaultsPolicy = createPolicyFromRules(layers.defaults ?? DEFAULT_PERMISSION_RULES);
  const rolePolicy = layers.agentRole?.length
    ? overridePolicy(defaultsPolicy, layers.agentRole)
    : defaultsPolicy;
  const denyOnly = (layers.denyOverrides ?? []).filter((rule) => rule.effect === "deny");
  const basePolicy = denyOnly.length > 0 ? overridePolicy(rolePolicy, denyOnly) : rolePolicy;
  const sessionPolicy = createPolicyFromRules(layers.sessionApprovals ?? []);
  return fallbackPolicy(basePolicy, sessionPolicy);
}

/** Evaluates ordered permission layers directly for `(action, resource)`. */
export function evaluatePolicyLayers(
  layers: LayeredPermissionPolicyInput,
  action: string,
  resource: string
): PermissionRule {
  return evaluatePolicy(buildLayeredPermissionPolicy(layers), action, resource);
}

function firstString(input: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = input[key];
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.length > 0) return trimmed;
    }
  }
  return undefined;
}

function normalizeSingleLine(text: string, maxLength: number): string {
  return text.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function isReadOnlyPrefixedTool(toolName: string): boolean {
  const lower = toolName.toLowerCase();
  return READ_ONLY_MUTATION_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

function isExternalTool(toolName: string): boolean {
  if (toolName.startsWith("mcp_") || toolName.startsWith("mcp__")) return true;
  if (EXTERNAL_TOOL_EXACT.has(toolName)) return true;
  const lower = toolName.toLowerCase();
  return (
    lower.startsWith("browser_") ||
    lower.startsWith("http_") ||
    lower.startsWith("fetch_") ||
    lower.startsWith("api_")
  );
}

function classifyReadOnlyResource(toolName: string, input: Record<string, unknown>): string {
  if (toolName === "Skill" || toolName === "skill" || toolName === "read_skill") {
    return firstString(input, ["skill", "name", "skillId", "path"]) ?? "skill";
  }
  if (toolName === "web_search") {
    return firstString(input, ["query", "url"]) ?? "web_search";
  }
  if (toolName === "load_ui_schema") {
    return firstString(input, ["schema", "kind", "name", "type"]) ?? "ui_schema";
  }
  if (toolName === "swarm_board_read" || toolName === "read_board") {
    return firstString(input, ["from", "channel"]) ?? "swarm_board";
  }
  if (
    toolName === "Glob" ||
    toolName === "glob" ||
    toolName === "grep" ||
    toolName === "Grep" ||
    toolName === "search_files"
  ) {
    return firstString(input, ["path", "pattern", "glob", "query", "directory", "dir"]) ?? "*";
  }
  if (toolName === "list_scratch") {
    return firstString(input, ["fromAgentId", "agentId", "path"]) ?? ".";
  }
  return (
    firstString(input, [
      "path",
      "file_path",
      "filePath",
      "target",
      "filename",
      "directory",
      "dir",
    ]) ?? "."
  );
}

function classifyScopedEntityTool(
  toolName: string,
  input: Record<string, unknown>,
  config: {
    entityLabel: "project" | "chapter";
    mutationKind: "project_mutation" | "chapter_mutation";
    resourceKeys: readonly string[];
  }
): ClassifiedToolAction {
  const resource = firstString(input, config.resourceKeys) ?? toolName;
  if (isReadOnlyPrefixedTool(toolName)) {
    return {
      action: "read_only",
      resource,
      actionKind: "sandbox_exec",
      sandboxScope: "read_only",
      summary: `Inspect ${config.entityLabel} resource "${normalizeSingleLine(resource, 120)}" via ${toolName}.`,
    };
  }
  const actionKind: ChatPermissionActionKind = toolName.toLowerCase().includes("bulk")
    ? "bulk_mutation"
    : config.mutationKind;
  return {
    action: actionKind,
    resource,
    actionKind,
    sandboxScope: "workspace",
    summary: `Mutate ${config.entityLabel} data (${normalizeSingleLine(resource, 120)}) via ${toolName}.`,
  };
}

/**
 * Classifies a tool invocation into a permission action, resource target, contract actionKind,
 * sandboxScope, and concise human-readable summary.
 */
export function classifyToolAction(
  toolName: string,
  input: Record<string, unknown> = {}
): ClassifiedToolAction {
  if (READ_ONLY_TOOLS.has(toolName)) {
    const resource = classifyReadOnlyResource(toolName, input);
    const actionKind: ChatPermissionActionKind =
      toolName === "web_search" ? "external_call" : "sandbox_exec";
    return {
      action: "read_only",
      resource,
      actionKind,
      sandboxScope: "read_only",
      summary:
        toolName === "web_search"
          ? `Perform read-only web search for "${normalizeSingleLine(resource, 120)}".`
          : `Inspect read-only resource "${normalizeSingleLine(resource, 120)}" via ${toolName}.`,
    };
  }

  if (toolName === "run_workflow") {
    // Arbitrary Python execution is code execution, not mere orchestration.
    const resource = firstString(input, ["Description", "ScriptPath"]) ?? "python workflow";
    return {
      action: "sandbox_exec",
      resource,
      actionKind: "sandbox_exec",
      sandboxScope: "workspace",
      summary: `Run Python workflow: ${normalizeSingleLine(resource, 160)}`,
    };
  }

  if (toolName === "schedule") {
    // Creating persistent recurring schedules is a state-mutating action and
    // must require explicit user approval rather than auto-allow.
    const resource =
      firstString(input, ["CronExpression", "DurationSeconds", "Prompt"]) ?? "schedule";
    return {
      action: "workspace_write",
      resource,
      actionKind: "workspace_write",
      sandboxScope: "workspace",
      summary: "Schedule workflow: " + normalizeSingleLine(resource, 160),
    };
  }

  if (ORCHESTRATION_CONTROL_TOOLS.has(toolName)) {
    const resource =
      firstString(input, [
        "TypeName",
        "Role",
        "name",
        "Recipient",
        "Description",
        "title",
        "to",
        "action",
      ]) ?? toolName;
    return {
      action: "orchestration_control",
      resource,
      actionKind: "external_call",
      sandboxScope: "workspace",
      summary: `Coordinate orchestration action (${normalizeSingleLine(resource, 120)}) via ${toolName}.`,
    };
  }

  if (toolName === "apply_subagent_patch") {
    const patchId = firstString(input, ["patchId"]) ?? "subagent-patch";
    const role = firstString(input, ["role"]) ?? "implementer";
    const changed = typeof input["changedCount"] === "number" ? input["changedCount"] : 0;
    const deleted = typeof input["deletedCount"] === "number" ? input["deletedCount"] : 0;
    const baseRevision = firstString(input, ["baseRevision"]);
    const testSummary = firstString(input, ["testSummary"]);
    const revSuffix = baseRevision ? ` from ${baseRevision.slice(0, 12)}` : "";
    const testSuffix = testSummary ? `; ${testSummary}` : "";
    return {
      action: "workspace_write",
      resource: patchId,
      actionKind: "workspace_write",
      sandboxScope: "workspace",
      summary: `Apply ${normalizeSingleLine(role, 40)} preview (${changed} changed, ${deleted} deleted${revSuffix}${testSuffix}) to parent workspace.`,
    };
  }

  if (WORKSPACE_WRITE_TOOLS.has(toolName)) {
    const resource =
      firstString(input, ["path", "file_path", "filePath", "target", "filename"]) ?? toolName;
    let summary: string;
    if (toolName === "SendUserFile") {
      summary = `Deliver workspace file "${normalizeSingleLine(resource, 120)}" to the user.`;
    } else if (toolName === "write_scratch") {
      summary = `Write isolated scratch artifact "${normalizeSingleLine(resource, 120)}".`;
    } else if (toolName === "Edit" || toolName === "edit" || toolName === "MultiEdit") {
      summary = `Modify workspace file "${normalizeSingleLine(resource, 120)}".`;
    } else {
      summary = `Write workspace file "${normalizeSingleLine(resource, 120)}".`;
    }
    return {
      action: "workspace_write",
      resource,
      actionKind: "workspace_write",
      sandboxScope: "workspace",
      summary,
    };
  }

  if (SANDBOX_EXEC_TOOLS.has(toolName)) {
    const resource = firstString(input, ["command", "cmd"]) ?? "bash";
    return {
      action: "sandbox_exec",
      resource,
      actionKind: "sandbox_exec",
      sandboxScope: "workspace",
      summary: `Execute sandbox command: ${normalizeSingleLine(resource, 160)}`,
    };
  }

  const lower = toolName.toLowerCase();
  if (lower.startsWith("project_")) {
    return classifyScopedEntityTool(toolName, input, {
      entityLabel: "project",
      mutationKind: "project_mutation",
      resourceKeys: ["projectId", "project_id", "id", "name", "title", "target", "path"],
    });
  }

  if (lower.startsWith("chapter_")) {
    return classifyScopedEntityTool(toolName, input, {
      entityLabel: "chapter",
      mutationKind: "chapter_mutation",
      resourceKeys: ["chapterId", "chapter_id", "id", "title", "chapterTitle", "target", "path"],
    });
  }

  if (lower.startsWith("bulk_") || lower.endsWith("_bulk")) {
    const resource = firstString(input, ["target", "id", "path", "scope"]) ?? toolName;
    return {
      action: "bulk_mutation",
      resource,
      actionKind: "bulk_mutation",
      sandboxScope: "workspace",
      summary: `Perform bulk mutation on "${normalizeSingleLine(resource, 120)}" via ${toolName}.`,
    };
  }

  const browserOrigin =
    toolName === "browser_navigate" ? firstString(input, [BROWSER_ORIGIN_APPROVAL_KEY]) : undefined;
  if (browserOrigin) {
    return {
      action: "external_call",
      resource: browserOrigin,
      actionKind: "external_call",
      sandboxScope: "external",
      summary: `Let the browser specialist open, read and interact with pages on ${normalizeSingleLine(browserOrigin, 120)} for the rest of this run.`,
    };
  }

  if (isExternalTool(toolName)) {
    const isMcp = toolName.startsWith("mcp_") || toolName.startsWith("mcp__");
    const url = firstString(input, ["url", "endpoint", "target", "path"]);
    const resource = isMcp ? toolName : (url ?? toolName);
    const contextSuffix = isMcp && url ? ` (${normalizeSingleLine(url, 80)})` : "";
    return {
      action: "external_call",
      resource,
      actionKind: "external_call",
      sandboxScope: "external",
      summary: `Call external tool "${normalizeSingleLine(resource, 120)}"${contextSuffix}.`,
    };
  }

  const fallbackResource = firstString(input, ["target", "path", "url", "id", "name"]) ?? toolName;
  return {
    action: "external_call",
    resource: fallbackResource,
    actionKind: "external_call",
    sandboxScope: "external",
    summary: `Execute tool "${toolName}" targeting "${normalizeSingleLine(fallbackResource, 120)}".`,
  };
}

function titleForAction(classified: ClassifiedToolAction, toolName: string): string {
  switch (classified.action) {
    case "read_only":
      return toolName === "web_search" ? "Web search" : "Read workspace resource";
    case "orchestration_control":
      return "Coordinate orchestration";
    case "workspace_write":
      if (toolName === "apply_subagent_patch") return "Apply previewed patch";
      return toolName === "SendUserFile" ? "Send workspace file" : "Write workspace file";
    case "sandbox_exec":
      return "Run sandbox command";
    case "project_mutation":
      return "Update project";
    case "chapter_mutation":
      return "Edit chapter";
    case "bulk_mutation":
      return "Apply bulk update";
    case "external_call":
      if (toolName === "browser_navigate") return "Allow browsing this site";
      return toolName.startsWith("mcp_") || toolName.startsWith("mcp__")
        ? "Call external MCP tool"
        : "Call external service";
    default:
      return normalizeSingleLine(`Approve ${toolName}`, 100) || "Approve tool action";
  }
}

function buildPermissionRequest(
  toolName: string,
  classified: ClassifiedToolAction,
  subagent?: { subagentId?: string | undefined; subagentName?: string | undefined }
): ChatPermissionRequest {
  const id = `perm-${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const title =
    normalizeSingleLine(titleForAction(classified, toolName), 100) || "Confirm tool action";
  const target = normalizeSingleLine(classified.resource || toolName, 120) || "workspace";
  const summary = normalizeSingleLine(classified.summary, 240) || `${title}: ${target}`;
  const details = [
    normalizeSingleLine(`Tool: ${toolName}`, 160),
    normalizeSingleLine(`Action: ${classified.action}`, 160),
  ];

  return {
    id,
    title,
    actionKind: classified.actionKind,
    target,
    summary,
    details,
    sandboxScope: classified.sandboxScope,
    ...(subagent?.subagentId ? { subagentId: subagent.subagentId } : {}),
    ...(subagent?.subagentName ? { subagentName: subagent.subagentName } : {}),
  };
}

interface PendingPermissionEntry {
  request: ChatPermissionRequest;
  action: string;
  resource: string;
  target: string;
  createdAt: number;
  settle: (decision: ToolPermissionDecision) => void;
  cleanup: () => void;
}

interface ActivePermissionRunEntry {
  runId: string;
  ownerId: string;
  steerToken?: string | undefined;
  resolvePending: (
    permissionId: string,
    approved: boolean,
    rememberScope: PermissionRememberScope
  ) => ResolvePermissionStatus;
  disposePending: () => void;
  hasPending: () => boolean;
  listPending: () => PendingRunPermissionRecord[];
}

const activePermissionRuns = new Map<string, ActivePermissionRunEntry>();

/**
 * Resolves a pending permission prompt on an active run after verifying run ownership.
 */
export function resolveRunPermission(params: ResolveRunPermissionParams): ResolvePermissionStatus {
  const entry = activePermissionRuns.get(params.runId);
  if (!entry) return "not_found";
  if (entry.ownerId !== params.ownerId) return "unauthorized";
  if (entry.steerToken) {
    if (params.steerToken !== undefined) {
      if (!safeSecretEquals(entry.steerToken, params.steerToken)) {
        return "unauthorized";
      }
    } else if (!params.authenticatedBySession) {
      return "unauthorized";
    }
  }
  return entry.resolvePending(params.permissionId, params.approved, params.rememberScope ?? "once");
}

/** True while the owner's active run is waiting on a permission prompt. */
export function hasPendingRunPermission(ownerId: string, runId: string): boolean {
  const entry = activePermissionRuns.get(runId);
  return entry !== undefined && entry.ownerId === ownerId && entry.hasPending();
}

/** Lists pending permission prompts owned by `ownerId` (optionally scoped to one `runId`). */
export function listPendingRunPermissions(
  ownerId: string,
  runId?: string
): PendingRunPermissionRecord[] {
  const results: PendingRunPermissionRecord[] = [];
  if (runId !== undefined) {
    const entry = activePermissionRuns.get(runId);
    if (entry && entry.ownerId === ownerId) {
      results.push(...entry.listPending());
    }
  } else {
    for (const entry of activePermissionRuns.values()) {
      if (entry.ownerId === ownerId) {
        results.push(...entry.listPending());
      }
    }
  }
  results.sort((a, b) => b.createdAt - a.createdAt);
  return results;
}

/** Alias for `resolveRunPermission`. */
export const resolvePermissionDecision = resolveRunPermission;

/**
 * Creates a host-enforced, run-scoped permission coordinator supporting layered rules
 * (`defaults -> agentRole -> denyOverrides` + session fallback approvals), interactive `ask`
 * suspension with `AbortSignal` + timeout cleanup, and owner-verified resolution.
 */
export function createRunPermissionCoordinator(
  params: CreateRunPermissionCoordinatorParams
): RunPermissionCoordinator {
  const timeoutMs =
    typeof params.approvalTimeoutMs === "number" && params.approvalTimeoutMs > 0
      ? params.approvalTimeoutMs
      : DEFAULT_APPROVAL_TIMEOUT_MS;

  const sessionApprovals: PermissionRule[] = [];
  const pending = new Map<string, PendingPermissionEntry>();
  let disposed = false;

  const currentPolicy = (): PermissionPolicy =>
    buildLayeredPermissionPolicy({
      defaults: params.defaultRules ?? DEFAULT_PERMISSION_RULES,
      agentRole: params.rules,
      denyOverrides: params.denyRules,
      sessionApprovals,
    });

  const resolvePending = (
    permissionId: string,
    approved: boolean,
    rememberScope: PermissionRememberScope
  ): ResolvePermissionStatus => {
    const entry = pending.get(permissionId);
    if (!entry) return "not_found";
    pending.delete(permissionId);
    entry.cleanup();

    if (approved) {
      if (rememberScope === "session") {
        sessionApprovals.push({
          action: entry.action,
          resource: entry.resource,
          effect: "allow",
          exact: true,
        });
      }
      entry.settle({ decision: "allow" });
    } else {
      entry.settle({
        decision: "deny",
        reason: `User declined permission for ${entry.action} (${entry.target}).`,
      });
    }
    return "resolved";
  };

  const disposePending = (): void => {
    if (disposed) return;
    disposed = true;
    for (const [permissionId, entry] of pending.entries()) {
      pending.delete(permissionId);
      entry.cleanup();
      entry.settle({
        decision: "deny",
        reason: "Permission request cancelled because the run ended.",
      });
    }
  };

  const previousEntry = activePermissionRuns.get(params.runId);
  if (previousEntry) {
    previousEntry.disposePending();
  }

  const registryEntry: ActivePermissionRunEntry = {
    runId: params.runId,
    ownerId: params.ownerId,
    ...(params.steerToken ? { steerToken: params.steerToken } : {}),
    resolvePending,
    disposePending,
    hasPending: () => pending.size > 0,
    listPending: () =>
      Array.from(pending.entries()).map(([permissionId, entry]) => ({
        runId: params.runId,
        ownerId: params.ownerId,
        permissionId,
        request: entry.request,
        action: entry.action,
        resource: entry.resource,
        target: entry.target,
        createdAt: entry.createdAt,
      })),
  };
  activePermissionRuns.set(params.runId, registryEntry);

  return {
    runId: params.runId,
    ownerId: params.ownerId,
    interactive: Boolean(params.onAskPermission),

    async evaluateToolCall(
      toolName: string,
      input: Record<string, unknown>,
      options?: {
        signal?: AbortSignal | undefined;
        alwaysAsk?: boolean | undefined;
        subagentId?: string | undefined;
        subagentName?: string | undefined;
        onApprovalStateChange?: ((state: "waiting_approval" | "running") => void) | undefined;
      }
    ): Promise<ToolPermissionDecision> {
      if (disposed) {
        return { decision: "deny", reason: "Permission coordinator is disposed." };
      }
      if (options?.signal?.aborted) {
        return { decision: "deny", reason: "Tool permission check aborted." };
      }

      const classified = classifyToolAction(toolName, input);
      const matched = evaluatePolicy(currentPolicy(), classified.action, classified.resource);

      if (options?.alwaysAsk && matched.effect !== "deny") {
        const remembered = evaluatePolicyRule(
          createPolicyFromRules(sessionApprovals),
          classified.action,
          classified.resource
        );
        if (remembered?.effect === "allow") return { decision: "allow" };
      } else if (matched.effect === "allow") {
        return { decision: "allow" };
      }

      if (matched.effect === "deny") {
        return {
          decision: "deny",
          reason: `Permission denied by policy for ${classified.action} (${normalizeSingleLine(classified.resource, 120)}).`,
        };
      }

      if (!params.onAskPermission) {
        return {
          decision: "deny",
          reason: `Permission required for ${classified.action} (${normalizeSingleLine(classified.resource, 120)}), but no interactive approval handler is available.`,
        };
      }

      const request = buildPermissionRequest(toolName, classified, {
        subagentId: options?.subagentId,
        subagentName: options?.subagentName,
      });

      return new Promise<ToolPermissionDecision>((resolve) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const signal = options?.signal;
        let markedWaiting = false;

        const settle = (decision: ToolPermissionDecision): void => {
          if (settled) return;
          settled = true;
          resolve(decision);
        };

        const cleanup = (): void => {
          if (timer !== undefined) {
            clearTimeout(timer);
            timer = undefined;
          }
          if (signal) {
            signal.removeEventListener("abort", onAbort);
          }
          if (markedWaiting) {
            markedWaiting = false;
            try {
              options?.onApprovalStateChange?.("running");
            } catch {
              // Ignore state callback errors during cleanup.
            }
          }
        };

        const onAbort = (): void => {
          if (!pending.delete(request.id)) return;
          cleanup();
          settle({
            decision: "deny",
            reason: "Permission request aborted.",
          });
        };

        pending.set(request.id, {
          request,
          action: classified.action,
          resource: classified.resource,
          target: request.target,
          createdAt: Date.now(),
          settle,
          cleanup,
        });

        if (signal) {
          signal.addEventListener("abort", onAbort, { once: true });
        }

        timer = setTimeout(() => {
          if (!pending.delete(request.id)) return;
          cleanup();
          settle({
            decision: "deny",
            reason: `Permission request timed out waiting for approval (${request.target}).`,
          });
        }, timeoutMs);

        try {
          markedWaiting = true;
          options?.onApprovalStateChange?.("waiting_approval");
          params.onAskPermission?.(request);
        } catch (err) {
          if (pending.delete(request.id)) {
            cleanup();
            const message =
              err instanceof Error ? err.message : "Permission prompt callback failed.";
            settle({ decision: "deny", reason: message });
          }
        }
      });
    },

    resolvePermissionDecision(resolveParams: CoordinatorResolveParams): ResolvePermissionStatus {
      if (resolveParams.runId !== undefined && resolveParams.runId !== params.runId) {
        return "not_found";
      }
      if (resolveParams.ownerId !== undefined && resolveParams.ownerId !== params.ownerId) {
        return "unauthorized";
      }
      return resolvePending(
        resolveParams.permissionId,
        resolveParams.approved,
        resolveParams.rememberScope ?? "once"
      );
    },

    getSessionRules(): readonly PermissionRule[] {
      return [...sessionApprovals];
    },

    dispose(): void {
      disposePending();
      if (activePermissionRuns.get(params.runId) === registryEntry) {
        activePermissionRuns.delete(params.runId);
      }
    },
  };
}
