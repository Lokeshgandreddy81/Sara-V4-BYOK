import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { workspaceAt } from "../../../platform/sandbox/workspace.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { MODEL_REGISTRY, type ProviderId } from "@charan-interiors/contracts";
import { BUILTIN_SUBAGENT_SPECS, READING_TOOL_NAMES } from "./subagentBuiltinTypes.js";
import { EFFORT_LEVELS, type Effort } from "./specialistBudget.js";
import { isSpecialistReadingEnabled } from "./subagentToolPolicy.js";
import type { SubagentPatchPreview } from "./subagentPatchPreview.js";
import { resolveCatalogModelPricing } from "./swarmModelTier.js";
import { editDistance } from "./toolCallRepair.js";

const execFileAsync = promisify(execFile);

export const SUBAGENT_MODEL_TIERS = ["inherit", "flash_lite", "flash", "pro"] as const;
export type SubagentModelTier = (typeof SUBAGENT_MODEL_TIERS)[number];

export const SUBAGENT_WORKSPACE_MODES = ["inherit", "snapshot", "worktree"] as const;
export type SubagentWorkspaceMode = (typeof SUBAGENT_WORKSPACE_MODES)[number];
/** Earlier names, still accepted: "branch" was a copy, "share" a Git worktree. */
const LEGACY_WORKSPACE_MODES: Record<string, SubagentWorkspaceMode> = {
  branch: "snapshot",
  share: "worktree",
};
export const SUBAGENT_WORKSPACE_DESCRIPTION =
  "Workspace mode: inherit (default; works directly in your directory), snapshot (a copy of " +
  "your files including uncommitted ones), or worktree (a Git worktree at your HEAD; " +
  "uncommitted files are not included; falls back to snapshot outside a Git repository). " +
  "Changes in snapshot/worktree workspaces are exported for review when the worker is removed.";

export interface SubagentWorkspaceProvenance {
  requestedMode: SubagentWorkspaceMode;
  /** The mode actually used; differs from requestedMode only after a fallback. */
  mode: SubagentWorkspaceMode;
  basePath: string;
  gitRepository: boolean;
  baseRevision?: string;
  /** How the parent's uncommitted (modified or untracked) files reach this workspace. */
  uncommittedChanges: "shared" | "copied" | "excluded";
  parentModifiedFiles?: number;
  parentUntrackedFiles?: number;
  /** Snapshot only: files left out by the copy limits. */
  skippedFiles?: number;
  fallback?: {
    from: "worktree";
    reason: "not_a_git_repository" | "no_commits" | "worktree_failed";
  };
}

export type SubagentStatus = "queued" | "running" | "idle" | "completed" | "failed" | "killed";

export interface SubagentDefinition {
  name: string;
  description: string;
  systemPrompt: string;
  enableWriteTools: boolean;
  enableMcpTools: boolean;
  enableSubagentTools: boolean;
  defaultModelTier?: SubagentModelTier;
  builtinToolNames?: readonly string[];
  isBuiltin?: boolean;
  skillName?: string | undefined;
  isSkillAgent?: boolean | undefined;
}

export interface SkillSubagentSpecInput {
  name: string;
  description: string;
  tools: readonly string[];
  systemPrompt: string;
  skillName?: string | undefined;
}

export interface SubagentWorkspaceHandle {
  mode: SubagentWorkspaceMode;
  workspaceDir: string;
  isolatedRootDir?: string;
  isGitWorktree?: boolean;
  provenance: SubagentWorkspaceProvenance;
}

export interface SubagentLogEntry {
  timestamp: number;
  event: "invoked" | "messaged" | "interrupted" | "completed" | "failed" | "killed";
  detail: string;
}

export interface SubagentDecisionAxis {
  axisId: string;
  question: string;
  allowedPositions: string[];
}

export interface SubagentAssessment {
  axisId?: string;
  axisPosition?: string;
  confidence?: "high" | "medium" | "low";
  hasBlockingGap: boolean;
  blockingGapReason?: string;
}

export interface SubagentRecord {
  conversationId: string;
  parentConversationId: string;
  parentAgentId: string | null;
  typeName: string;
  role: string;
  modelTier: SubagentModelTier;
  /** Left out when no effort was chosen. */
  effort?: Effort;
  resolvedModel: string;
  providerId?: ProviderId;
  catalogModelId?: string;
  pricingStatus?: "estimated" | "unpriced" | "partial";
  pricingVersion?: string;
  estimatedCostUsd?: number;
  unpricedTokens?: number;
  billedCostUsd?: number;
  workspaceMode: SubagentWorkspaceMode;
  workspaceDir: string;
  workspaceProvenance?: SubagentWorkspaceProvenance;
  isolatedRootDir?: string;
  isGitWorktree?: boolean;
  status: SubagentStatus;
  depth: number;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
  summary?: string;
  error?: string;
  handoffFrom?: string[];
  decisionAxis?: SubagentDecisionAxis;
  assessment?: SubagentAssessment;
  /** Workspace reader types: each cited span, checked against the workspace at a revision. */
  evidence?: RepositoryCitation[];
  /** Document analysts: each cited page, checked against the attached documents. */
  documentEvidence?: Array<{
    citation: string;
    document: string;
    startPage: number;
    endPage: number;
    verified: boolean;
  }>;
  /** Preview-gated implementers: isolated changes and command checks awaiting user review. */
  patchPreview?: SubagentPatchPreview;
  patchExportError?: string;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  subtreeStillRunning?: boolean | undefined;
  descendantIds: string[];
  logs: SubagentLogEntry[];
}

export const DEFINE_SUBAGENT_TOOL_DEFINITION = {
  name: "define_subagent",
  description:
    "Define a subagent type of your own for this conversation, to start with invoke_subagent. It can look at the same things as the built-in type `self`.",
  input_schema: {
    type: "object",
    properties: {
      Name: {
        type: "string",
        description:
          "Unique name used to invoke the subagent (lowercase letters, digits, '-' or '_').",
      },
      Description: {
        type: "string",
        description: "What this subagent does and when it should be used.",
      },
      SystemPrompt: {
        type: "string",
        description: "System prompt for the subagent.",
      },
      EnableSubagentTools: {
        type: "boolean",
        description: "Grant tools to define and invoke its own subagents.",
      },
    },
    required: ["Name", "Description", "SystemPrompt"],
  },
} as const;

export const INVOKE_SUBAGENT_TOOL_DEFINITION = {
  name: "invoke_subagent",
  description:
    "Start a subagent that works on its own in the background. You get its report when it is done, so there is no need to poll. Start several in one turn to have them work side by side.",
  input_schema: {
    type: "object",
    properties: {
      TypeName: {
        type: "string",
        description:
          "The type of subagent to start: one of the available types, or a name from define_subagent.",
      },
      Role: {
        type: "string",
        description: "A 2-5 word job title describing the subagent's role.",
      },
      Prompt: {
        type: "string",
        description:
          "The task, with everything the subagent has to know, since it does not see this conversation unless you set ShareConversation. Say what its report should contain.",
      },
      ShareConversation: {
        type: "boolean",
        description:
          "Also show the subagent what was said in this conversation, without tool results. Use it when the task depends on more of the conversation than you can put into Prompt. Leave it off otherwise, because it costs tokens and distracts.",
      },
      Model: {
        type: "string",
        enum: [...SUBAGENT_MODEL_TIERS],
        description:
          "Model tier for the subagent: inherit, flash_lite, flash, or pro (defaults to the type's default, e.g. flash for browser).",
      },
      Effort: {
        type: "string",
        enum: [...EFFORT_LEVELS],
        description:
          "How deeply the subagent thinks. Leave it out for the effort that the user chose. Set it only when the user asks for more or less thinking, or lower it for a simple lookup.",
      },
      Workspace: {
        type: "string",
        enum: [...SUBAGENT_WORKSPACE_MODES],
        description: SUBAGENT_WORKSPACE_DESCRIPTION,
      },
      HandoffFrom: {
        type: "array",
        items: { type: "string" },
        description:
          "Optional conversationIds of up to 8 completed upstream subagents whose findings and scratchpad files should be handed off to this specialist.",
      },
      AllowPartialHandoff: {
        type: "boolean",
        description:
          "When true (default), proceed with available upstream findings and explicit gap notes if some HandoffFrom subagents failed or are still settling.",
      },
      DecisionAxis: {
        type: "object",
        description:
          "Optional decision axis so multiple specialists take an explicit, comparable position.",
        properties: {
          axisId: { type: "string" },
          question: { type: "string" },
          allowedPositions: { type: "array", items: { type: "string" } },
        },
        required: ["axisId", "question", "allowedPositions"],
      },
      TeamMemberId: {
        type: "string",
        description:
          "Optional member ID from the active team preset to apply its configured BYOK model and provider route.",
      },
    },
    required: ["TypeName", "Role", "Prompt"],
  },
} as const;

export const SEND_MESSAGE_TOOL_DEFINITION = {
  name: "send_message",
  description:
    "Send a message to a subagent you started. It still knows everything it did. One that works reads the message at its next step; one that has finished starts working again.",
  input_schema: {
    type: "object",
    properties: {
      Recipient: {
        type: "string",
        description: "Conversation ID of the subagent.",
      },
      Message: {
        type: "string",
        description: "Content of the message to deliver.",
      },
      Interrupt: {
        type: "boolean",
        description:
          "Stop what the subagent is doing right now, so that it reads the message at once. Use it when its current work has become pointless.",
      },
      TypeName: {
        type: "string",
        description:
          "Optional subagent type name to switch the recipient to before delivering this follow-up (when idle/completed).",
      },
      Model: {
        type: "string",
        enum: [...SUBAGENT_MODEL_TIERS],
        description:
          "Optional model tier override (inherit, flash_lite, flash, or pro) for this follow-up (when idle/completed).",
      },
    },
    required: ["Recipient", "Message"],
  },
} as const;

/** `send_message` as a specialist gets it: to its lead and to the agents beside it. */
export const SPECIALIST_SEND_MESSAGE_TOOL_DEFINITION = {
  name: "send_message",
  description:
    "Tell the lead, or an agent that works beside you, something before your report: a finding that changes their work, or a problem that stops yours. Do not use it for progress or for results that can wait for your report. Go on working afterwards. An answer reaches you by itself, if there is one.",
  input_schema: {
    type: "object",
    properties: {
      Recipient: {
        type: "string",
        description: "'lead' for whoever started you, or the role or ID of another agent.",
      },
      Message: {
        type: "string",
        description: "What the recipient needs to know, in full. It does not see your work.",
      },
    },
    required: ["Recipient", "Message"],
  },
} as const;

/** For a specialist that may start agents of its own, which it can write to as well. */
export const MANAGER_SEND_MESSAGE_TOOL_DEFINITION = {
  ...SEND_MESSAGE_TOOL_DEFINITION,
  description: `${SEND_MESSAGE_TOOL_DEFINITION.description} You can also tell the lead, or an agent that works beside you, something that cannot wait for your report.`,
  input_schema: {
    ...SEND_MESSAGE_TOOL_DEFINITION.input_schema,
    properties: {
      ...SEND_MESSAGE_TOOL_DEFINITION.input_schema.properties,
      Recipient: {
        type: "string",
        description:
          "Conversation ID of a subagent you started, 'lead' for whoever started you, or the role or ID of an agent that works beside you.",
      },
    },
  },
} as const;

export const MANAGE_SUBAGENTS_TOOL_DEFINITION = {
  name: "manage_subagents",
  description:
    "Manage direct subagents of this conversation: 'types' lists every specialist type with the tools it would actually get, 'list' shows active subagents, 'preview' returns an implementer's diff, test command results and provenance, 'apply' requests explicit user approval to apply a reviewed previewed patch to the parent workspace, 'interrupt' ends the current work of specific ones, which keep what they know and can be messaged again, 'kill' stops specific ones for good, 'kill_all' stops all. Killing exports and removes snapshot/worktree workspaces while preserving logs.",
  input_schema: {
    type: "object",
    properties: {
      Action: {
        type: "string",
        enum: ["types", "list", "preview", "apply", "interrupt", "kill", "kill_all"],
        description: "Management action to perform.",
      },
      ConversationIds: {
        type: "array",
        items: { type: "string" },
        description:
          "Subagent conversation IDs (required for 'interrupt' and 'kill'; single target ID for 'apply', optional filter for 'preview').",
      },
    },
    required: ["Action"],
  },
} as const;

export const CORE_SUBAGENT_TOOLS = [
  DEFINE_SUBAGENT_TOOL_DEFINITION,
  INVOKE_SUBAGENT_TOOL_DEFINITION,
  SEND_MESSAGE_TOOL_DEFINITION,
  MANAGE_SUBAGENTS_TOOL_DEFINITION,
] as const;

const SAFE_TYPE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const SAFE_SEGMENT_RE = /^[a-zA-Z0-9._-]+$/;

export const SUBAGENT_TYPE_ALIASES: Readonly<Record<string, string>> = {
  explore: "research",
  explorer: "research",
  researcher: "research",
  auditor: "research",
  analyst: "research",
  investigator: "research",
  general: "self",
  "general-purpose": "self",
  general_purpose: "self",
  default: "self",
  specialist: "self",
  worker: "self",
  assistant: "self",
  critic: "self",
  reviewer: "self",
  plan: "planner",
  modeler: "planner",
  strategist: "planner",
  architect: "ai-architect",
  architecture: "ai-architect",
  security: "ai-architect",
  "security-auditor": "ai-architect",
  deploy: "deployment-expert",
  deployment: "deployment-expert",
  devops: "deployment-expert",
  sre: "deployment-expert",
  reliability: "deployment-expert",
  chaos: "deployment-expert",
  perf: "performance-optimizer",
  performance: "performance-optimizer",
  ux: "performance-optimizer",
  frontend: "performance-optimizer",
  optimizer: "performance-optimizer",
};
const IGNORED_COPY_NAMES = new Set([".git", "node_modules", ".next", "dist"]);
const MAX_BRANCH_COPY_FILES = 250;
const MAX_BRANCH_COPY_BYTES = 10 * 1024 * 1024;
function normalizeSkillAgentName(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (SAFE_TYPE_NAME_RE.test(trimmed)) {
    return trimmed;
  }
  const slug = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return SAFE_TYPE_NAME_RE.test(slug) ? slug : null;
}

export function normalizeSubagentTypeName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return SAFE_TYPE_NAME_RE.test(trimmed) ? trimmed : null;
}

export function isSubagentModelTier(raw: unknown): raw is SubagentModelTier {
  return typeof raw === "string" && (SUBAGENT_MODEL_TIERS as readonly string[]).includes(raw);
}

/** The closest known type or alias to a mistyped TypeName, if one is near enough. */
export function suggestSubagentType(raw: string, typeNames: readonly string[]): string | null {
  const needle = raw.trim().toLowerCase();
  if (!needle) return null;
  const candidates = [...typeNames, ...Object.keys(SUBAGENT_TYPE_ALIASES)];
  let best: { name: string; distance: number } | null = null;
  for (const candidate of candidates) {
    const lower = candidate.toLowerCase();
    const distance =
      lower.startsWith(needle) || needle.startsWith(lower) ? 1 : editDistance(needle, lower);
    if (distance <= 2 && (!best || distance < best.distance)) best = { name: candidate, distance };
  }
  if (!best) return null;
  return SUBAGENT_TYPE_ALIASES[best.name.toLowerCase()] ?? best.name;
}

export interface RepositoryCitation {
  citation: string;
  path: string;
  startLine: number;
  endLine: number;
  verified: boolean;
  /** The workspace's base commit, when it is a Git checkout. */
  revision?: string;
}

export interface RepositoryCitationCheck {
  verified: string[];
  unverified: string[];
  evidence: RepositoryCitation[];
}

const CITATION_RE = /([A-Za-z0-9_@./-]*[A-Za-z0-9_-]\.[A-Za-z0-9]+):(\d+)(?:-(\d+))?/g;

/**
 * Checks `path:line` / `path:start-end` citations against the workspace: the
 * file must exist inside it and every cited line must be within the file.
 */
export async function verifyRepositoryCitations(
  workspaceDir: string,
  text: string,
  revision?: string
): Promise<RepositoryCitationCheck> {
  const workspace = await workspaceAt(workspaceDir).catch(() => null);
  const lineCounts = new Map<string, number | null>();
  const verified = new Set<string>();
  const unverified = new Set<string>();
  const evidence: RepositoryCitation[] = [];
  for (const match of text.matchAll(CITATION_RE)) {
    const [citation, rawPath, start, end] = match;
    const relative = rawPath!.replace(/^\.\//, "");
    let lines = lineCounts.get(relative);
    if (lines === undefined) {
      const bytes = await workspace?.read(relative).catch(() => null);
      lines = bytes
        ? bytes
            .toString("utf8")
            .replace(/\r?\n$/, "")
            .split(/\r?\n/).length
        : null;
      lineCounts.set(relative, lines);
    }
    const first = Number(start);
    const last = end ? Number(end) : first;
    const ok = lines !== null && first >= 1 && last >= first && last <= lines;
    if (!verified.has(citation) && !unverified.has(citation)) {
      evidence.push({
        citation,
        path: relative,
        startLine: first,
        endLine: last,
        verified: ok,
        ...(ok && revision ? { revision } : {}),
      });
    }
    (ok ? verified : unverified).add(citation);
  }
  return { verified: [...verified], unverified: [...unverified], evidence: evidence.slice(0, 50) };
}

/** One line appended to a repo-reader's findings so the lead knows what was checked. */
export function describeCitationCheck(
  check: RepositoryCitationCheck,
  baseRevision?: string
): string {
  const at = baseRevision ? ` at ${baseRevision.slice(0, 12)}` : "";
  if (check.verified.length === 0 && check.unverified.length === 0) {
    return "[Citation check: no path:line citations found; treat these findings as unverified.]";
  }
  const total = check.verified.length + check.unverified.length;
  const missing = check.unverified.length
    ? `; not found in the workspace: ${check.unverified.slice(0, 8).join(", ")}`
    : "";
  return `[Citation check: ${check.verified.length}/${total} citations verified${at}${missing}.]`;
}

export function normalizeSubagentModelTier(raw: unknown): SubagentModelTier {
  if (raw === "flash_lite" || raw === "flash" || raw === "pro" || raw === "inherit") {
    return raw;
  }
  return "inherit";
}

const AUTO_FAST_TIER_SUBAGENT_TYPES = new Set(["research", "planner"]);

/**
 * Opt-out fast-tier routing for read-only exploration/planning subagents when the caller
 * does not explicitly specify a `Model` tier. Set `SARA_SUBAGENT_AUTO_FAST_TIER=false` to disable.
 */
export function resolveDefaultSubagentTier(params: {
  typeName: string;
  definitionDefaultTier?: SubagentModelTier | undefined;
  env?: Record<string, string | undefined> | undefined;
}): SubagentModelTier {
  if (params.definitionDefaultTier && params.definitionDefaultTier !== "inherit") {
    return params.definitionDefaultTier;
  }
  const env = params.env ?? process.env;
  if (env["SARA_SUBAGENT_AUTO_FAST_TIER"]?.trim().toLowerCase() === "false") {
    return "inherit";
  }
  return AUTO_FAST_TIER_SUBAGENT_TYPES.has(params.typeName.trim().toLowerCase())
    ? "flash"
    : "inherit";
}

export function normalizeSubagentWorkspaceMode(raw: unknown): SubagentWorkspaceMode {
  if (typeof raw !== "string") return "inherit";
  if ((SUBAGENT_WORKSPACE_MODES as readonly string[]).includes(raw)) {
    return raw as SubagentWorkspaceMode;
  }
  return LEGACY_WORKSPACE_MODES[raw] ?? "inherit";
}

export function inferProviderFromModel(upstreamOrId: string): ProviderId {
  const direct = MODEL_REGISTRY[upstreamOrId];
  if (direct) return direct.provider;
  const byUpstream = Object.values(MODEL_REGISTRY).find(
    (model) => model.upstreamModelId === upstreamOrId
  );
  if (byUpstream) return byUpstream.provider;
  if (/claude/i.test(upstreamOrId)) return "anthropic";
  if (/gemini/i.test(upstreamOrId)) return "google";
  if (/gpt/i.test(upstreamOrId)) return "openai";
  if (/grok/i.test(upstreamOrId)) return "xai";
  if (/deepseek/i.test(upstreamOrId)) return "deepseek";
  if (/kimi/i.test(upstreamOrId)) return "kimi";
  if (/qwen/i.test(upstreamOrId)) return "qwen";
  return "anthropic";
}

export interface SubagentModelResolution {
  upstreamModelId: string;
  catalogModelId?: string;
  providerId: ProviderId;
  pricingStatus: "estimated" | "unpriced";
  pricingVersion?: string;
}

/**
 * Resolves a subagent model tier ("inherit" | "flash_lite" | "flash" | "pro")
 * to an upstream model ID plus its catalog identity and pricing metadata.
 */
export function resolveSubagentModelTarget(params: {
  tier: SubagentModelTier;
  parentUpstreamModelId: string;
  parentCatalogModelId?: string | undefined;
  provider?: ProviderId | undefined;
  env?: Record<string, string | undefined>;
}): SubagentModelResolution {
  const provider =
    params.provider ??
    inferProviderFromModel(params.parentCatalogModelId ?? params.parentUpstreamModelId);
  const resolveEntry = (
    upstreamModelId: string,
    catalogModelId?: string
  ): SubagentModelResolution => {
    const pricing = resolveCatalogModelPricing({
      modelId: upstreamModelId,
      catalogModelId,
      providerId: provider,
    });
    return {
      upstreamModelId,
      providerId: pricing.providerId ?? provider,
      ...(pricing.catalogModelId ? { catalogModelId: pricing.catalogModelId } : {}),
      pricingStatus: pricing.pricingStatus,
      ...(pricing.pricingVersion ? { pricingVersion: pricing.pricingVersion } : {}),
    };
  };

  if (params.tier === "inherit") {
    return resolveEntry(params.parentUpstreamModelId, params.parentCatalogModelId);
  }

  const env = params.env ?? process.env;
  const envKey =
    params.tier === "flash_lite"
      ? "SUBAGENT_MODEL_FLASH_LITE"
      : params.tier === "flash"
        ? "SUBAGENT_MODEL_FLASH"
        : "SUBAGENT_MODEL_PRO";
  const override = env[envKey]?.trim();
  // Overrides only apply when they target the parent's provider: the run only holds that
  // provider's BYOK credential, so a cross-provider override would silently misroute.
  if (override) {
    const direct = MODEL_REGISTRY[override];
    const providerMatch =
      direct && direct.provider === provider
        ? direct
        : Object.values(MODEL_REGISTRY).find(
            (model) => model.provider === provider && model.upstreamModelId === override
          );
    if (providerMatch) {
      return resolveEntry(providerMatch.upstreamModelId, providerMatch.id);
    }
    if (!direct && inferProviderFromModel(override) === provider) {
      return resolveEntry(override);
    }
  }

  const candidates = Object.values(MODEL_REGISTRY)
    .filter(
      (model) =>
        model.provider === provider &&
        model.isChatModel === true &&
        model.catalogStatus === "verified" &&
        model.supportsTools !== false
    )
    .sort(
      (a, b) => (a.pricing?.inputUsdPerMillion ?? 999) - (b.pricing?.inputUsdPerMillion ?? 999)
    );

  if (candidates.length === 0) {
    return resolveEntry(params.parentUpstreamModelId, params.parentCatalogModelId);
  }

  if (params.tier === "flash_lite") {
    const lite = candidates.find((m) => /lite|mini|nano|haiku/i.test(m.id));
    const picked = lite ?? candidates[0]!;
    return resolveEntry(picked.upstreamModelId, picked.id);
  }
  if (params.tier === "flash") {
    const fast = candidates.find((m) => /flash|haiku|fast/i.test(m.id) || m.tag === "Fast");
    const picked = fast ?? candidates[0]!;
    return resolveEntry(picked.upstreamModelId, picked.id);
  }
  const pro =
    [...candidates]
      .reverse()
      .find((m) => /pro|opus|fable|astra|top|frontier/i.test(`${m.id} ${m.tag ?? ""}`)) ??
    candidates[candidates.length - 1]!;
  return resolveEntry(pro.upstreamModelId, pro.id);
}

/**
 * Resolves Antigravity model tier ("inherit" | "flash_lite" | "flash" | "pro")
 * to an upstream model ID compatible with the parent's provider.
 */
export function resolveSubagentModel(params: {
  tier: SubagentModelTier;
  parentUpstreamModelId: string;
  parentCatalogModelId?: string | undefined;
  provider?: ProviderId | undefined;
  env?: Record<string, string | undefined>;
}): string {
  return resolveSubagentModelTarget(params).upstreamModelId;
}

/** The tools of a type without a narrow job of its own. */
const generalToolNames = () => (isSpecialistReadingEnabled() ? READING_TOOL_NAMES : []);

export function createDefaultSubagentDefinitions(): SubagentDefinition[] {
  const generalAccess = isSpecialistReadingEnabled()
    ? "Reads the workspace, attached documents and the web."
    : "Sees only what you pass on to it.";
  return BUILTIN_SUBAGENT_SPECS.map((spec) => ({
    name: spec.name,
    description: spec.builtinToolNames ? spec.description : `${spec.description} ${generalAccess}`,
    systemPrompt: spec.systemPrompt,
    enableWriteTools: spec.enableWriteTools,
    enableMcpTools: spec.enableMcpTools,
    enableSubagentTools: spec.enableSubagentTools,
    defaultModelTier: spec.defaultModelTier,
    builtinToolNames: spec.builtinToolNames ?? generalToolNames(),
    isBuiltin: true,
  }));
}

export class SubagentTypeRegistry {
  private readonly definitions = new Map<string, SubagentDefinition>();

  constructor(initial: readonly SubagentDefinition[] = createDefaultSubagentDefinitions()) {
    for (const def of initial) {
      this.definitions.set(def.name, { ...def });
    }
  }

  define(input: {
    Name: unknown;
    Description: unknown;
    SystemPrompt: unknown;
    EnableSubagentTools?: unknown;
  }): { ok: true; definition: SubagentDefinition } | { ok: false; error: string } {
    const name = normalizeSubagentTypeName(input.Name);
    if (!name) {
      return {
        ok: false,
        error:
          "Invalid Name: must start with alphanumeric and contain only a-z, A-Z, 0-9, '-', '_'.",
      };
    }
    const description =
      typeof input.Description === "string" ? input.Description.trim().slice(0, 2_000) : "";
    const systemPrompt =
      typeof input.SystemPrompt === "string" ? input.SystemPrompt.trim().slice(0, 12_000) : "";
    if (!description || !systemPrompt) {
      return { ok: false, error: "Description and SystemPrompt must be non-empty strings." };
    }
    const existing = this.definitions.get(name);
    if (existing?.isBuiltin) {
      return { ok: false, error: `Cannot overwrite built-in subagent type '${name}'.` };
    }
    const definition: SubagentDefinition = {
      name,
      description,
      systemPrompt,
      enableWriteTools: false,
      enableMcpTools: false,
      enableSubagentTools: input.EnableSubagentTools === true,
      builtinToolNames: generalToolNames(),
      isBuiltin: false,
    };
    this.definitions.set(name, definition);
    return { ok: true, definition };
  }

  registerSkillAgents(agents: ReadonlyArray<SkillSubagentSpecInput>): SubagentDefinition[] {
    const builtinLowerNames = new Set(
      [...this.definitions.values()]
        .filter((def) => def.isBuiltin)
        .map((def) => def.name.toLowerCase())
    );
    const registered: SubagentDefinition[] = [];

    for (const agent of agents) {
      const name = normalizeSkillAgentName(agent.name);
      if (!name) continue;
      if (builtinLowerNames.has(name.toLowerCase())) continue;
      const existing = this.definitions.get(name);
      if (existing?.isBuiltin) continue;

      const skillName =
        typeof agent.skillName === "string" && agent.skillName.trim()
          ? agent.skillName.trim().slice(0, 120)
          : undefined;
      const description =
        (typeof agent.description === "string" ? agent.description.trim().slice(0, 2_000) : "") ||
        (skillName
          ? `Specialist subagent provided by skill '${skillName}'.`
          : "Skill-defined specialist subagent.");
      const systemPrompt =
        (typeof agent.systemPrompt === "string"
          ? agent.systemPrompt.trim().slice(0, 12_000)
          : "") || description;

      const definition: SubagentDefinition = {
        name,
        description,
        systemPrompt,
        enableWriteTools: false,
        enableMcpTools: false,
        enableSubagentTools: false,
        builtinToolNames: generalToolNames(),
        isBuiltin: false,
        isSkillAgent: true,
        ...(skillName ? { skillName } : {}),
      };
      this.definitions.set(name, definition);
      registered.push(definition);
    }

    return registered;
  }

  /** One line for each type that `isUsable` lets through: built-in ones first, then by name. */
  formatAvailableTypesSummary(
    isUsable: (definition: SubagentDefinition) => boolean = () => true
  ): string {
    return [...this.definitions.values()]
      .filter(isUsable)
      .sort(
        (a, b) =>
          Number(b.isBuiltin ?? false) - Number(a.isBuiltin ?? false) ||
          a.name.localeCompare(b.name)
      )
      .map((def) => {
        const summary = def.description.replace(/\s+/g, " ").trim().slice(0, 240);
        return `- ${def.name}: ${summary}`;
      })
      .join("\n");
  }

  get(typeName: string): SubagentDefinition | undefined {
    const trimmed = typeName.trim();
    if (!trimmed) return undefined;
    const exact = this.definitions.get(trimmed);
    if (exact) return exact;
    const lower = trimmed.toLowerCase();
    for (const [key, def] of this.definitions.entries()) {
      if (key.toLowerCase() === lower) return def;
    }
    const aliased = SUBAGENT_TYPE_ALIASES[lower];
    return aliased ? this.definitions.get(aliased) : undefined;
  }

  list(): SubagentDefinition[] {
    return [...this.definitions.values()];
  }
}

function assertSafeSegment(raw: string, label: string): string {
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed === "." ||
    trimmed === ".." ||
    trimmed.includes("..") ||
    !SAFE_SEGMENT_RE.test(trimmed)
  ) {
    throw new Error(`Invalid ${label} for subagent workspace.`);
  }
  return trimmed;
}

function isInsideRoot(root: string, target: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel === "" || (!rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel));
}

interface SnapshotManifestEntry {
  size: number;
  mtimeMs: number;
  sha256?: string;
}

export async function copyWorkspaceSnapshot(
  srcDir: string,
  destDir: string,
  baseDestDir?: string
): Promise<{ manifest: Record<string, SnapshotManifestEntry>; skippedFiles: number }> {
  let fileCount = 0;
  let totalBytes = 0;
  let skippedFiles = 0;
  const manifest: Record<string, SnapshotManifestEntry> = {};

  const walk = async (src: string, dest: string, baseDest?: string): Promise<void> => {
    let entries;
    try {
      entries = await fs.readdir(src, { withFileTypes: true });
    } catch {
      return;
    }
    await fs.mkdir(dest, { recursive: true });
    if (baseDest) await fs.mkdir(baseDest, { recursive: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink() || IGNORED_COPY_NAMES.has(entry.name)) continue;
      if (entry.name.toLowerCase().startsWith(".env")) continue;
      const srcPath = path.join(src, entry.name);
      const destPath = path.join(dest, entry.name);
      const basePath = baseDest ? path.join(baseDest, entry.name) : undefined;
      if (entry.isDirectory()) {
        await walk(srcPath, destPath, basePath);
      } else if (entry.isFile()) {
        const stat = await fs.stat(srcPath);
        if (fileCount >= MAX_BRANCH_COPY_FILES || totalBytes + stat.size > MAX_BRANCH_COPY_BYTES) {
          skippedFiles += 1;
          continue;
        }
        fileCount += 1;
        totalBytes += stat.size;
        const bytes = await fs.readFile(srcPath);
        const hash = createHash("sha256").update(bytes).digest("hex");
        await fs.writeFile(destPath, bytes);
        if (basePath) await fs.writeFile(basePath, bytes);
        const copied = await fs.stat(destPath);
        manifest[path.relative(destDir, destPath).split(path.sep).join("/")] = {
          size: copied.size,
          mtimeMs: copied.mtimeMs,
          sha256: hash,
        };
      }
    }
  };

  await walk(srcDir, destDir, baseDestDir);
  return { manifest, skippedFiles };
}

async function hasGitRepo(dir: string): Promise<boolean> {
  try {
    const stat = await fs.stat(path.join(dir, ".git"));
    return stat.isDirectory() || stat.isFile();
  } catch {
    return false;
  }
}

async function git(dir: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", ["-C", dir, ...args], {
    timeout: 10_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return stdout;
}

/** Paths named by `git status --porcelain=v1 -z`, with untracked ones flagged. */
function parsePorcelain(output: string): Array<{ path: string; untracked: boolean }> {
  const tokens = output.split("\0");
  const entries: Array<{ path: string; untracked: boolean }> = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    if (token.length < 4) continue;
    const status = token.slice(0, 2);
    entries.push({ path: token.slice(3), untracked: status === "??" });
    if (status.includes("R") || status.includes("C")) {
      const original = tokens[index + 1];
      if (original) entries.push({ path: original, untracked: false });
      index += 1;
    }
  }
  return entries;
}

async function readGitState(dir: string): Promise<{
  gitRepository: boolean;
  baseRevision?: string;
  modifiedFiles?: number;
  untrackedFiles?: number;
}> {
  if (!(await hasGitRepo(dir))) return { gitRepository: false };
  let baseRevision: string | undefined;
  try {
    baseRevision = (await git(dir, ["rev-parse", "--verify", "HEAD"])).trim() || undefined;
  } catch {
    baseRevision = undefined;
  }
  try {
    const entries = parsePorcelain(await git(dir, ["status", "--porcelain=v1", "-z", "-uall"]));
    return {
      gitRepository: true,
      ...(baseRevision ? { baseRevision } : {}),
      modifiedFiles: entries.filter((entry) => !entry.untracked).length,
      untrackedFiles: entries.filter((entry) => entry.untracked).length,
    };
  } catch {
    return { gitRepository: true, ...(baseRevision ? { baseRevision } : {}) };
  }
}

const PROVENANCE_FILE = "workspace.json";
const SNAPSHOT_MANIFEST_FILE = "snapshot-manifest.json";

/** Where a removed workspace's changed files are exported for review. */
export function subagentWorkspaceExportDir(isolatedRootDir: string): string {
  return path.join(
    path.dirname(path.dirname(isolatedRootDir)),
    "subagent-exports",
    path.basename(isolatedRootDir)
  );
}

/** The provenance without server paths, for tool results and the model. */
export function describeSubagentWorkspace(
  provenance: SubagentWorkspaceProvenance
): Omit<SubagentWorkspaceProvenance, "basePath"> {
  const { basePath: _basePath, ...rest } = provenance;
  return rest;
}

/**
 * Provisions a subagent workspace. Every mode records where it came from and
 * how the parent's uncommitted files were treated:
 * - "inherit": the parent's directory itself; edits land there directly.
 * - "snapshot": a copy of the parent's files, uncommitted ones included
 *   (`.git`, `node_modules`, `.next`, `dist`, `.env*` and symlinks are not
 *   copied; files past the copy limits are counted as skipped).
 * - "worktree": a detached Git worktree at the parent's HEAD. Uncommitted and
 *   untracked parent files are excluded. A non-Git parent, a repository with
 *   no commits, or a failed `git worktree add` falls back to "snapshot" and
 *   records why.
 * Isolated workspaces are removed on kill only after their changes are exported.
 */
export async function prepareSubagentWorkspace(params: {
  mode: SubagentWorkspaceMode;
  parentBaseDir: string;
  parentWorkspaceDir: string;
  subagentConversationId: string;
  captureBase?: boolean | undefined;
}): Promise<SubagentWorkspaceHandle> {
  const basePath = path.resolve(params.parentWorkspaceDir);
  if (params.mode === "inherit") {
    await fs.mkdir(params.parentWorkspaceDir, { recursive: true });
    const state = await readGitState(params.parentWorkspaceDir);
    return {
      mode: "inherit",
      workspaceDir: params.parentWorkspaceDir,
      provenance: {
        requestedMode: "inherit",
        mode: "inherit",
        basePath,
        gitRepository: state.gitRepository,
        ...(state.baseRevision ? { baseRevision: state.baseRevision } : {}),
        uncommittedChanges: "shared",
        ...(state.modifiedFiles !== undefined ? { parentModifiedFiles: state.modifiedFiles } : {}),
        ...(state.untrackedFiles !== undefined
          ? { parentUntrackedFiles: state.untrackedFiles }
          : {}),
      },
    };
  }

  const safeId = assertSafeSegment(params.subagentConversationId, "subagentConversationId");
  const subagentsRoot = path.resolve(params.parentBaseDir, "subagents");
  const isolatedRootDir = path.resolve(subagentsRoot, safeId);
  if (!isInsideRoot(subagentsRoot, isolatedRootDir)) {
    throw new Error("Subagent workspace escapes sandbox root.");
  }

  const workspaceDir = path.join(isolatedRootDir, "workspace");
  await fs.mkdir(isolatedRootDir, { recursive: true });
  const state = await readGitState(params.parentWorkspaceDir);
  const parentCounts = {
    ...(state.modifiedFiles !== undefined ? { parentModifiedFiles: state.modifiedFiles } : {}),
    ...(state.untrackedFiles !== undefined ? { parentUntrackedFiles: state.untrackedFiles } : {}),
  };
  const save = async (handle: SubagentWorkspaceHandle) => {
    await fs.writeFile(
      path.join(isolatedRootDir, PROVENANCE_FILE),
      JSON.stringify(handle.provenance, null, 2)
    );
    return handle;
  };

  let fallback: SubagentWorkspaceProvenance["fallback"];
  if (params.mode === "worktree") {
    if (!state.gitRepository) {
      fallback = { from: "worktree", reason: "not_a_git_repository" };
    } else if (!state.baseRevision) {
      fallback = { from: "worktree", reason: "no_commits" };
    } else {
      try {
        await git(params.parentWorkspaceDir, [
          "worktree",
          "add",
          "--detach",
          workspaceDir,
          state.baseRevision,
        ]);
        return await save({
          mode: "worktree",
          workspaceDir,
          isolatedRootDir,
          isGitWorktree: true,
          provenance: {
            requestedMode: "worktree",
            mode: "worktree",
            basePath,
            gitRepository: true,
            baseRevision: state.baseRevision,
            uncommittedChanges: "excluded",
            ...parentCounts,
          },
        });
      } catch {
        fallback = { from: "worktree", reason: "worktree_failed" };
      }
    }
  }

  await fs.mkdir(workspaceDir, { recursive: true });
  const baseDir = params.captureBase ? path.join(isolatedRootDir, "base") : undefined;
  const { manifest, skippedFiles } = await copyWorkspaceSnapshot(
    params.parentWorkspaceDir,
    workspaceDir,
    baseDir
  );
  await fs.writeFile(path.join(isolatedRootDir, SNAPSHOT_MANIFEST_FILE), JSON.stringify(manifest));
  return await save({
    mode: "snapshot",
    workspaceDir,
    isolatedRootDir,
    isGitWorktree: false,
    provenance: {
      requestedMode: params.mode,
      mode: "snapshot",
      basePath,
      gitRepository: state.gitRepository,
      ...(state.baseRevision ? { baseRevision: state.baseRevision } : {}),
      uncommittedChanges: "copied",
      ...parentCounts,
      skippedFiles,
      ...(fallback ? { fallback } : {}),
    },
  });
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}

async function exists(file: string): Promise<boolean> {
  return await fs.stat(file).then(
    (stat) => stat.isFile(),
    () => false
  );
}

/** Files the subagent added, changed or deleted relative to its starting point. */
export async function listSubagentWorkspaceChanges(
  handle: Pick<SubagentWorkspaceHandle, "workspaceDir" | "isolatedRootDir" | "isGitWorktree">
): Promise<{ changed: string[]; deleted: string[] }> {
  const changed = new Set<string>();
  const deleted = new Set<string>();
  if (handle.isGitWorktree) {
    const provenance = handle.isolatedRootDir
      ? await readJson<SubagentWorkspaceProvenance>(
          path.join(handle.isolatedRootDir, PROVENANCE_FILE)
        )
      : null;
    const paths = parsePorcelain(
      await git(handle.workspaceDir, ["status", "--porcelain=v1", "-z", "-uall"])
    ).map((entry) => entry.path);
    if (provenance?.baseRevision) {
      const committed = await git(handle.workspaceDir, [
        "diff",
        "--name-only",
        "-z",
        provenance.baseRevision,
        "HEAD",
      ]);
      paths.push(...committed.split("\0").filter(Boolean));
    }
    for (const relative of paths) {
      if (await exists(path.join(handle.workspaceDir, relative))) changed.add(relative);
      else deleted.add(relative);
    }
  } else {
    const manifest =
      (handle.isolatedRootDir
        ? await readJson<Record<string, SnapshotManifestEntry>>(
            path.join(handle.isolatedRootDir, SNAPSHOT_MANIFEST_FILE)
          )
        : null) ?? {};
    const seen = new Set<string>();
    const walk = async (dir: string): Promise<void> => {
      let entries;
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (entry.isSymbolicLink() || IGNORED_COPY_NAMES.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
        } else if (entry.isFile()) {
          const relative = path.relative(handle.workspaceDir, full).split(path.sep).join("/");
          seen.add(relative);
          const stat = await fs.stat(full);
          const before = manifest[relative];
          if (!before) {
            changed.add(relative);
          } else if (before.sha256) {
            const actualSha = createHash("sha256")
              .update(await fs.readFile(full))
              .digest("hex");
            if (actualSha !== before.sha256) changed.add(relative);
          } else if (before.size !== stat.size || before.mtimeMs !== stat.mtimeMs) {
            changed.add(relative);
          }
        }
      }
    };
    await walk(handle.workspaceDir);
    for (const relative of Object.keys(manifest)) {
      if (!seen.has(relative)) deleted.add(relative);
    }
  }
  return { changed: [...changed].sort(), deleted: [...deleted].sort() };
}

export interface SubagentWorkspaceCleanup {
  /** True once the isolated workspace has been deleted. */
  removed: boolean;
  exportedFiles: number;
  deletedFiles: number;
  /** Set when changes were exported before removal. */
  exportDir?: string;
  /** Set when the workspace was kept because its changes could not be exported. */
  retainedReason?: string;
}

/** Kill-result fields for a cleanup, with the export path relative to the sandbox. */
export function describeSubagentWorkspaceCleanup(
  cleanup: SubagentWorkspaceCleanup,
  sandboxBaseDir: string
): {
  deletedWorkspace: boolean;
  exportedChanges?: { path: string; changedFiles: number; deletedFiles: number };
  workspaceRetained?: string;
} {
  return {
    deletedWorkspace: cleanup.removed,
    ...(cleanup.exportDir
      ? {
          exportedChanges: {
            path: path.relative(sandboxBaseDir, cleanup.exportDir).split(path.sep).join("/"),
            changedFiles: cleanup.exportedFiles,
            deletedFiles: cleanup.deletedFiles,
          },
        }
      : {}),
    ...(cleanup.retainedReason ? { workspaceRetained: cleanup.retainedReason } : {}),
  };
}

/**
 * Removes an isolated ("snapshot" or "worktree") workspace on kill. Changes are
 * exported first to `subagent-exports/<id>` (changed files, `deleted.txt`,
 * `workspace.json`); if they cannot be read or exported the workspace is kept.
 * A shared "inherit" workspace is never touched.
 */
export async function cleanupSubagentWorkspace(
  handle: Pick<
    SubagentWorkspaceHandle,
    "mode" | "workspaceDir" | "isolatedRootDir" | "isGitWorktree"
  >,
  parentWorkspaceDir?: string
): Promise<SubagentWorkspaceCleanup> {
  const kept = { removed: false, exportedFiles: 0, deletedFiles: 0 };
  if (handle.mode === "inherit" || !handle.isolatedRootDir) {
    return kept;
  }
  const isolatedRootDir = handle.isolatedRootDir;
  let result: SubagentWorkspaceCleanup = { ...kept, removed: true };
  try {
    const changes = await listSubagentWorkspaceChanges(handle);
    if (changes.changed.length > 0 || changes.deleted.length > 0) {
      const exportDir = subagentWorkspaceExportDir(isolatedRootDir);
      const filesDir = path.join(exportDir, "files");
      await fs.rm(filesDir, { recursive: true, force: true });
      await fs.rm(path.join(exportDir, "deleted.txt"), { force: true });
      for (const relative of changes.changed) {
        const target = path.resolve(filesDir, relative);
        if (!isInsideRoot(filesDir, target)) throw new Error("Changed path escapes export root.");
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.copyFile(path.join(handle.workspaceDir, relative), target);
      }
      if (changes.deleted.length > 0) {
        await fs.writeFile(path.join(exportDir, "deleted.txt"), `${changes.deleted.join("\n")}\n`);
      }
      const provenance = path.join(isolatedRootDir, PROVENANCE_FILE);
      if (await exists(provenance)) {
        await fs.copyFile(provenance, path.join(exportDir, PROVENANCE_FILE));
      }
      result = {
        removed: true,
        exportedFiles: changes.changed.length,
        deletedFiles: changes.deleted.length,
        exportDir,
      };
    }
  } catch (error) {
    return {
      ...kept,
      retainedReason: `Changes could not be exported, so the workspace was kept: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
  if (handle.isGitWorktree && parentWorkspaceDir) {
    try {
      await git(parentWorkspaceDir, ["worktree", "remove", "--force", handle.workspaceDir]);
    } catch {
      // Proceed to filesystem cleanup
    }
  }
  await fs.rm(isolatedRootDir, { recursive: true, force: true });
  return result;
}
