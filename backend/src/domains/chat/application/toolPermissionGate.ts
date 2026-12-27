import { randomUUID } from "node:crypto";
import type {
  ChatElicitationField,
  ChatElicitationValue,
  ChatPermissionActionKind,
  ChatPermissionRequest,
} from "@charan-interiors/contracts";
import { sitesOf } from "../../../platform/sandbox/networkAccess.js";
import { patchedPaths } from "../../../platform/sandbox/patchFormat.js";
import { safeSecretEquals } from "./activeRunSteering.js";
import { isCodingProcessRunnerEnabled } from "./codingChallengesTools.js";
import { validateElicitationValues } from "./elicitationForm.js";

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

export type ToolPermissionDecision =
  | { decision: "allow"; formValues?: Record<string, ChatElicitationValue> }
  | { decision: "deny"; reason: string };

export type PermissionRememberScope = "once" | "session";

/** `invalid_form`: the answers don't fit the form; the request stays open for another try. */
export type ResolvePermissionStatus = "resolved" | "not_found" | "unauthorized" | "invalid_form";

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
  /**
   * Where a connector's own questions go when tool calls are not asked about (Auto mode): the
   * user approved Sara's tools in advance, not a connector's confirmation, so a person must still
   * answer it. Defaults to `onAskPermission`.
   */
  onAskServer?: ((req: ChatPermissionRequest) => void) | undefined;
  /**
   * Whether the run came across a web address instead of making it up. Pages at such addresses
   * open without asking.
   */
  isKnownLink?: ((url: string) => boolean) | undefined;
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
  formValues?: Record<string, unknown> | undefined;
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
  formValues?: Record<string, unknown> | undefined;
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
  /**
   * Asks the user to confirm one action a connector itself asked about mid-call (MCP form
   * elicitation, for example Gmail before sending). Always asks, never remembered, and false
   * when no one can answer.
   */
  confirmServerAction: (request: {
    server: string;
    tool: string;
    message: string;
    signal?: AbortSignal | undefined;
  }) => Promise<boolean>;
  /**
   * Shows the user a form a connector sent mid-call (MCP form elicitation) and returns their
   * checked answers, or `decline`. Never remembered; `decline` when no one can answer.
   */
  requestServerForm: (request: {
    server: string;
    tool: string;
    message: string;
    fields: ChatElicitationField[];
    signal?: AbortSignal | undefined;
  }) => Promise<
    { action: "accept"; content: Record<string, ChatElicitationValue> } | { action: "decline" }
  >;
  resolvePermissionDecision: (params: CoordinatorResolveParams) => ResolvePermissionStatus;
  getSessionRules: () => readonly PermissionRule[];
  /** Whether the user has allowed a command of this run to reach each of these sites. */
  hasAllowedSites: (sites: readonly string[]) => boolean;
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

export type RegisteredToolCategory =
  "read_only" | "orchestration_control" | "workspace_write" | "sandbox_exec" | "external_call";

/**
 * Single authoritative, case-normalized tool classification registry.
 * Every built-in tool name is registered once in lowercase so casing aliases
 * (e.g. `Read`/`read`, `Bash`/`bash`) resolve deterministically.
 */
const CANONICAL_TOOL_REGISTRY: ReadonlyMap<string, RegisteredToolCategory> = new Map([
  // Read-only workspace, skill, board, and knowledge inspection tools
  ["read", "read_only"],
  ["read_file", "read_only"],
  ["list_files", "read_only"],
  ["search_files", "read_only"],
  ["list_documents", "read_only"],
  ["search_documents", "read_only"],
  ["read_document_pages", "read_only"],
  ["glob", "read_only"],
  ["grep", "read_only"],
  ["skill", "read_only"],
  ["read_skill", "read_only"],
  ["web_search", "read_only"],
  ["load_ui_schema", "read_only"],
  ["read_scratch", "read_only"],
  ["list_scratch", "read_only"],
  ["read_artifact", "read_only"],
  ["swarm_board_read", "read_only"],
  ["read_board", "read_only"],
  ["lookup_roadmap_node", "read_only"],
  ["lookup_benchmark_data", "read_only"],
  ["embed_knowledge_block", "read_only"],
  ["open_workspace_panel", "read_only"],
  ["compare_roadmaps", "read_only"],
  ["memory_search", "read_only"],
  ["search_project_knowledge", "read_only"],
  ["list_plugin_workflows", "read_only"],
  ["find_connector_tools", "read_only"],
  ["run_plugin_workflow", "read_only"],
  ["run_custom_workflow", "read_only"],
  // Orchestration & agent coordination tools
  ["define_subagent", "orchestration_control"],
  ["invoke_subagent", "orchestration_control"],
  ["send_message", "orchestration_control"],
  ["manage_subagents", "orchestration_control"],
  ["swarm", "orchestration_control"],
  ["swarm_board_post", "orchestration_control"],
  ["ask_question", "orchestration_control"],
  ["manage_schedules", "orchestration_control"],
  ["subagent", "orchestration_control"],
  ["post_note", "orchestration_control"],
  ["todowrite", "orchestration_control"],
  ["memory_save", "orchestration_control"],
  ["memory_delete", "orchestration_control"],
  ["publish_artifact", "orchestration_control"],
  ["suggest_connector", "orchestration_control"],
  // Can do nothing but call other tools, each of which asks as it always does
  ["run_script", "orchestration_control"],
  // Study tools: they change nothing but the learner's own lesson, cards and exercises in Sara
  ["probe", "orchestration_control"],
  ["recall", "orchestration_control"],
  ["probe_done", "orchestration_control"],
  ["plan_init", "orchestration_control"],
  ["quiz", "orchestration_control"],
  ["explain", "orchestration_control"],
  ["problem", "orchestration_control"],
  ["conclude", "orchestration_control"],
  ["diagnose_verdict", "orchestration_control"],
  ["generate_flashcards", "orchestration_control"],
  ["review_flashcard", "orchestration_control"],
  ["start_teachback_session", "orchestration_control"],
  ["record_teachback_probe", "orchestration_control"],
  ["emit_teachback_verdict", "orchestration_control"],
  ["pose_coding_challenge", "orchestration_control"],
  ["grade_coding_submission", "orchestration_control"],
  ["pose_debug_challenge", "orchestration_control"],
  ["grade_debug_patch", "orchestration_control"],
  ["reveal_debug_fix", "orchestration_control"],
  ["pose_sql_challenge", "orchestration_control"],
  ["grade_sql_query", "orchestration_control"],
  ["reveal_sql_solution", "orchestration_control"],
  // Workspace write tools
  ["write", "workspace_write"],
  ["edit", "workspace_write"],
  ["applypatch", "workspace_write"],
  ["multiedit", "workspace_write"],
  ["write_scratch", "workspace_write"],
  ["senduserfile", "workspace_write"],
  // Sandbox execution tools
  ["bash", "sandbox_exec"],
  ["bashsession", "sandbox_exec"],
  // External network / browser / media tools
  ["browser_navigate", "external_call"],
  ["browser_click", "external_call"],
  ["browser_type", "external_call"],
  ["browser_snapshot", "external_call"],
  ["browser_screenshot", "external_call"],
  ["browser_upload", "external_call"],
  ["web_fetch", "external_call"],
  ["fetch", "external_call"],
  ["http_request", "external_call"],
  ["generate_image", "external_call"],
]);

export function lookupRegisteredToolCategory(toolName: string): RegisteredToolCategory | undefined {
  return CANONICAL_TOOL_REGISTRY.get(toolName.trim().toLowerCase());
}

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
  const lower = toolName.trim().toLowerCase();
  if (lower.startsWith("mcp_") || lower.startsWith("mcp__")) return true;
  if (lookupRegisteredToolCategory(lower) === "external_call") return true;
  return (
    lower.startsWith("browser_") ||
    lower.startsWith("http_") ||
    lower.startsWith("fetch_") ||
    lower.startsWith("api_")
  );
}

function classifyReadOnlyResource(toolName: string, input: Record<string, unknown>): string {
  const lower = toolName.trim().toLowerCase();
  if (lower === "skill" || lower === "read_skill") {
    return firstString(input, ["skill", "name", "skillId", "path"]) ?? "skill";
  }
  if (lower === "web_search") {
    return firstString(input, ["query", "url"]) ?? "web_search";
  }
  if (lower === "load_ui_schema") {
    return firstString(input, ["schema", "kind", "name", "type"]) ?? "ui_schema";
  }
  if (lower === "lookup_roadmap_node") {
    return firstString(input, ["topic", "query", "nodeId", "roadmapId"]) ?? "roadmaps";
  }
  if (lower === "lookup_benchmark_data") {
    return (
      firstString(input, ["modelId", "evaluationId", "query", "model", "evaluation", "creator"]) ??
      "benchmarks"
    );
  }
  if (lower === "embed_knowledge_block") {
    return (
      firstString(input, ["roadmapId", "sectionQuery", "evaluationId", "view", "query", "kind"]) ??
      "knowledge_block"
    );
  }
  if (lower === "open_workspace_panel") {
    return firstString(input, ["panel", "view", "topicId", "roadmapId", "title"]) ?? "workspace";
  }
  if (lower === "compare_roadmaps") {
    return (
      firstString(input, ["leftId", "rightId", "roadmapA", "roadmapB", "query"]) ??
      "compare_roadmaps"
    );
  }
  if (lower === "memory_search" || lower === "search_project_knowledge") {
    return firstString(input, ["query", "projectId"]) ?? lower;
  }
  if (lower === "list_plugin_workflows") {
    return "installed_plugins";
  }
  if (lower === "run_plugin_workflow" || lower === "run_custom_workflow") {
    return firstString(input, ["target", "workflowId", "pluginId"]) ?? lower;
  }
  if (lower === "swarm_board_read" || lower === "read_board") {
    return firstString(input, ["from", "channel"]) ?? "swarm_board";
  }
  if (lower === "glob" || lower === "grep" || lower === "search_files") {
    return firstString(input, ["path", "pattern", "glob", "query", "directory", "dir"]) ?? "*";
  }
  if (lower === "list_scratch") {
    return firstString(input, ["fromAgentId", "agentId", "path"]) ?? ".";
  }
  if (
    lower === "list_documents" ||
    lower === "search_documents" ||
    lower === "read_document_pages"
  ) {
    return firstString(input, ["document"]) ?? "attached_documents";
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
  const lower = toolName.trim().toLowerCase();
  const registeredCategory = lookupRegisteredToolCategory(lower);

  if (lower === "bashsession") {
    const id = firstString(input, ["id"]) ?? "command";
    const typed = firstString(input, ["input"]);
    // Whoever types into a command can make it do anything. Looking at one that was approved, or
    // stopping it, needs no second approval.
    return typed
      ? {
          action: "sandbox_exec",
          resource: `${id}: ${typed}`,
          actionKind: "sandbox_exec",
          sandboxScope: "workspace",
          summary: `Type into ${normalizeSingleLine(id, 40)}: ${normalizeSingleLine(typed, 160)}`,
        }
      : {
          action: "read_only",
          resource: id,
          actionKind: "sandbox_exec",
          sandboxScope: "read_only",
          summary: `Follow ${normalizeSingleLine(id, 40)}.`,
        };
  }

  if (lower === "applypatch") {
    const files = patchedPaths(firstString(input, ["patch", "input"]) ?? "").join(", ");
    return {
      action: "workspace_write",
      resource: files || toolName,
      actionKind: "workspace_write",
      sandboxScope: "workspace",
      summary: `Change workspace files: ${normalizeSingleLine(files || "none named", 200)}`,
    };
  }

  if (registeredCategory === "read_only") {
    const resource = classifyReadOnlyResource(toolName, input);
    const actionKind: ChatPermissionActionKind =
      lower === "web_search" ? "external_call" : "sandbox_exec";
    return {
      action: "read_only",
      resource,
      actionKind,
      sandboxScope: "read_only",
      summary:
        lower === "web_search"
          ? `Perform read-only web search for "${normalizeSingleLine(resource, 120)}".`
          : `Inspect read-only resource "${normalizeSingleLine(resource, 120)}" via ${toolName}.`,
    };
  }

  if (lower === "run_workflow") {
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

  if (
    (lower === "grade_coding_submission" || lower === "grade_debug_patch") &&
    isCodingProcessRunnerEnabled()
  ) {
    return {
      action: "sandbox_exec",
      resource: toolName,
      actionKind: "sandbox_exec",
      sandboxScope: "workspace",
      summary: "Run the tests of this exercise, which can start a program on the server.",
    };
  }

  if (lower === "schedule") {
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

  if (registeredCategory === "orchestration_control") {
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

  if (lower === "apply_subagent_patch") {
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

  if (registeredCategory === "workspace_write") {
    const resource =
      firstString(input, ["path", "file_path", "filePath", "target", "filename"]) ?? toolName;
    let summary: string;
    if (lower === "senduserfile") {
      summary = `Deliver workspace file "${normalizeSingleLine(resource, 120)}" to the user.`;
    } else if (lower === "write_scratch") {
      summary = `Write isolated scratch artifact "${normalizeSingleLine(resource, 120)}".`;
    } else if (lower === "edit" || lower === "multiedit") {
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

  if (registeredCategory === "sandbox_exec") {
    const command = firstString(input, ["command", "cmd"]) ?? "bash";
    // The same command can do something else in another folder.
    const folder = firstString(input, ["workdir"]);
    const resource = folder ? `${command} (in ${folder})` : command;
    return {
      action: "sandbox_exec",
      resource,
      actionKind: "sandbox_exec",
      sandboxScope: "workspace",
      summary: `Execute sandbox command: ${normalizeSingleLine(resource, 160)}`,
    };
  }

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

  if (lower === "web_fetch") {
    // Approving one page for the rest of the run covers its site. The whole address is shown,
    // because it is what the site gets to see.
    const url = firstString(input, ["url"]) ?? "";
    return {
      action: "external_call",
      resource: URL.canParse(url) ? new URL(url).origin : url || toolName,
      actionKind: "external_call",
      sandboxScope: "external",
      summary: `Open and read ${normalizeSingleLine(url, 200)}`,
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
      return toolName === "BashSession" ? "Type into a running command" : "Run sandbox command";
    case "project_mutation":
      return "Update project";
    case "chapter_mutation":
      return "Edit chapter";
    case "bulk_mutation":
      return "Apply bulk update";
    case "external_call":
      if (toolName === "browser_navigate") return "Allow browsing this site";
      if (toolName === "web_fetch") return "Open a web page";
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

/** The prompt for a connector's own mid-call question: named for the server, one time only. */
function buildServerRequest(
  source: { server: string; tool: string; message: string },
  kind: "confirm" | "form"
): ChatPermissionRequest {
  const id = `perm-${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const server = normalizeSingleLine(source.server, 60) || "Connector";
  return {
    id,
    title: normalizeSingleLine(
      kind === "form" ? `${server} needs some information` : `${server} asks you to confirm`,
      100
    ),
    actionKind: "external_call",
    target: normalizeSingleLine(`${server}: ${source.tool}`, 120),
    summary:
      normalizeSingleLine(source.message, 240) ||
      (kind === "form"
        ? `${server} asks for details before ${source.tool}.`
        : `${server} wants your confirmation before ${source.tool}.`),
    details: [
      `Asked by ${server} itself, for this one call.`,
      ...(kind === "form" ? ["Never enter passwords, keys or tokens here."] : []),
    ],
    sandboxScope: "external",
    oneTime: true,
    needsUser: true,
  };
}

/** The action of a command that reaches a site. No mode allows it by itself, not even Auto. */
const REACH_SITE = "sandbox_network";

/** The question about a command that wants to reach sites. They come first, so none is cut off. */
function withSites(
  request: ChatPermissionRequest,
  command: string,
  sites: readonly string[],
  isNewSite: boolean
): ChatPermissionRequest {
  return {
    ...request,
    title: "Let a command use the internet",
    target: normalizeSingleLine(sites.join(", "), 120),
    summary: normalizeSingleLine(`Reach ${sites.join(", ")} with: ${command}`, 240),
    sandboxScope: "external",
    ...(isNewSite ? { needsUser: true } : {}),
  };
}

interface PendingPermissionEntry {
  request: ChatPermissionRequest;
  /** The sites that the user allows along with the action. */
  sites?: readonly string[] | undefined;
  form?: readonly ChatElicitationField[] | undefined;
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
    rememberScope: PermissionRememberScope,
    formValues?: Record<string, unknown>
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
  return entry.resolvePending(
    params.permissionId,
    params.approved,
    params.rememberScope ?? "once",
    params.formValues
  );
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
  const allowedSites = new Set<string>();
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
    rememberScope: PermissionRememberScope,
    formValues?: Record<string, unknown>
  ): ResolvePermissionStatus => {
    const entry = pending.get(permissionId);
    if (!entry) return "not_found";
    let checked: Record<string, ChatElicitationValue> | undefined;
    if (approved && entry.form) {
      const result = validateElicitationValues(entry.form, formValues ?? {});
      if (!result.ok) return "invalid_form";
      checked = result.content;
    }
    pending.delete(permissionId);
    entry.cleanup();

    if (approved) {
      if (checked) {
        entry.settle({ decision: "allow", formValues: checked });
        return "resolved";
      }
      if (rememberScope === "session" && !entry.request.oneTime) {
        sessionApprovals.push({
          action: entry.action,
          resource: entry.resource,
          effect: "allow",
          exact: true,
        });
        for (const site of entry.sites ?? []) {
          sessionApprovals.push({
            action: REACH_SITE,
            resource: site,
            effect: "allow",
            exact: true,
          });
        }
      }
      for (const site of entry.sites ?? []) allowedSites.add(site);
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

  /** Sends one request to the user and waits for the answer, a timeout, or an abort. */
  const waitForUser = (
    request: ChatPermissionRequest,
    action: string,
    resource: string,
    options?: {
      signal?: AbortSignal | undefined;
      onApprovalStateChange?: ((state: "waiting_approval" | "running") => void) | undefined;
      form?: readonly ChatElicitationField[] | undefined;
      sites?: readonly string[] | undefined;
    },
    ask: ((req: ChatPermissionRequest) => void) | undefined = params.onAskPermission
  ): Promise<ToolPermissionDecision> => {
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
        ...(options?.form ? { form: options.form } : {}),
        sites: options?.sites,
        action: action,
        resource: resource,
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
        ask?.(request);
      } catch (err) {
        if (pending.delete(request.id)) {
          cleanup();
          const message = err instanceof Error ? err.message : "Permission prompt callback failed.";
          settle({ decision: "deny", reason: message });
        }
      }
    });
  };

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

      let sites: string[] = [];
      if (toolName.trim().toLowerCase() === "bash") {
        try {
          sites = sitesOf(input);
        } catch (error) {
          return { decision: "deny", reason: (error as Error).message };
        }
      }
      const siteRules = evaluatePolicyAll(currentPolicy(), REACH_SITE, sites);
      const isNewSite = siteRules !== "allow";

      if (options?.alwaysAsk && matched.effect !== "deny") {
        const remembered = evaluatePolicyRule(
          createPolicyFromRules(sessionApprovals),
          classified.action,
          classified.resource
        );
        if (remembered?.effect === "allow") return { decision: "allow" };
      } else if (matched.effect === "allow" && !isNewSite) {
        return { decision: "allow" };
      } else if (
        matched.effect === "ask" &&
        toolName === "web_fetch" &&
        params.isKnownLink?.(String(input["url"]))
      ) {
        return { decision: "allow" };
      }

      if (matched.effect === "deny") {
        return {
          decision: "deny",
          reason: `Permission denied by policy for ${classified.action} (${normalizeSingleLine(classified.resource, 120)}).`,
        };
      }

      if (siteRules === "deny") {
        return {
          decision: "deny",
          reason: `Commands may not reach ${normalizeSingleLine(sites.join(", "), 120)}.`,
        };
      }

      const ask = params.onAskPermission ?? (isNewSite ? params.onAskServer : undefined);
      if (!ask) {
        return {
          decision: "deny",
          reason: `Permission required for ${classified.action} (${normalizeSingleLine(classified.resource, 120)}), but no interactive approval handler is available.`,
        };
      }

      const request = buildPermissionRequest(toolName, classified, {
        subagentId: options?.subagentId,
        subagentName: options?.subagentName,
      });

      return waitForUser(
        sites.length > 0 ? withSites(request, classified.resource, sites, isNewSite) : request,
        classified.action,
        classified.resource,
        { ...options, sites },
        ask
      );
    },

    async confirmServerAction(confirmation): Promise<boolean> {
      const askServer = params.onAskServer ?? params.onAskPermission;
      if (disposed || confirmation.signal?.aborted || !askServer) return false;
      const request = buildServerRequest(confirmation, "confirm");
      // A resource unique to this request, so nothing can approve a later one.
      const decision = await waitForUser(
        request,
        "external_call",
        `confirmation:${request.id}`,
        { signal: confirmation.signal },
        askServer
      );
      return decision.decision === "allow";
    },

    async requestServerForm(form) {
      const askServer = params.onAskServer ?? params.onAskPermission;
      if (disposed || form.signal?.aborted || !askServer) return { action: "decline" };
      const request: ChatPermissionRequest = {
        ...buildServerRequest(form, "form"),
        form: { fields: form.fields },
      };
      const decision = await waitForUser(
        request,
        "external_call",
        `form:${request.id}`,
        { signal: form.signal, form: form.fields },
        askServer
      );
      return decision.decision === "allow" && decision.formValues
        ? { action: "accept", content: decision.formValues }
        : { action: "decline" };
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
        resolveParams.rememberScope ?? "once",
        resolveParams.formValues
      );
    },

    hasAllowedSites: (sites) =>
      sites.every(
        (site) =>
          allowedSites.has(site) ||
          evaluatePolicy(currentPolicy(), REACH_SITE, site).effect === "allow"
      ),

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
