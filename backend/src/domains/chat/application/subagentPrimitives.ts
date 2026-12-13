import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { MODEL_REGISTRY, type ProviderId } from "@charan-interiors/contracts";
import { BUILTIN_SUBAGENT_SPECS } from "./subagentBuiltinTypes.js";
import { resolveCatalogModelPricing } from "./swarmModelTier.js";

const execFileAsync = promisify(execFile);

export const SUBAGENT_MODEL_TIERS = ["inherit", "flash_lite", "flash", "pro"] as const;
export type SubagentModelTier = (typeof SUBAGENT_MODEL_TIERS)[number];

export const SUBAGENT_WORKSPACE_MODES = ["inherit", "branch", "share"] as const;
export type SubagentWorkspaceMode = (typeof SUBAGENT_WORKSPACE_MODES)[number];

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
}

export interface SubagentLogEntry {
  timestamp: number;
  event: "invoked" | "messaged" | "completed" | "failed" | "killed";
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
    "Define a custom subagent type for this conversation that can then be invoked with invoke_subagent.",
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
    "Launch a background subagent with its own conversationId. Runs asynchronously and notifies the parent when complete (no polling needed). You may invoke multiple subagents in parallel in a single turn.",
  input_schema: {
    type: "object",
    properties: {
      TypeName: {
        type: "string",
        description:
          "Type name of the subagent to invoke. Built-in types: self, research, planner, ai-architect, deployment-expert, performance-optimizer (aliases like explore -> research and general -> self are also supported, or any custom name from define_subagent).",
      },
      Role: {
        type: "string",
        description: "A 2-5 word job title describing the subagent's role.",
      },
      Prompt: {
        type: "string",
        description: "Clear, actionable task description and expected output.",
      },
      Model: {
        type: "string",
        enum: [...SUBAGENT_MODEL_TIERS],
        description:
          "Model tier for the subagent: inherit, flash_lite, flash, or pro (defaults to the type's default, e.g. flash for browser).",
      },
      Workspace: {
        type: "string",
        enum: [...SUBAGENT_WORKSPACE_MODES],
        description:
          "Workspace mode: inherit (default), branch (isolated clone), or share (shared working copy).",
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
    },
    required: ["TypeName", "Role", "Prompt"],
  },
} as const;

export const SEND_MESSAGE_TOOL_DEFINITION = {
  name: "send_message",
  description:
    "Send a follow-up message to an existing subagent by conversationId to continue its work in the same conversation context (steers active turns, or optionally switches TypeName/Model when idle).",
  input_schema: {
    type: "object",
    properties: {
      Recipient: {
        type: "string",
        description: "Conversation ID of the target subagent.",
      },
      Message: {
        type: "string",
        description: "Content of the message to deliver.",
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

export const MANAGE_SUBAGENTS_TOOL_DEFINITION = {
  name: "manage_subagents",
  description:
    "Manage direct subagents of this conversation: 'list' active subagents, 'kill' specific ones, or 'kill_all'. Killing deletes branched/shared workspaces while preserving logs.",
  input_schema: {
    type: "object",
    properties: {
      Action: {
        type: "string",
        enum: ["list", "kill", "kill_all"],
        description: "Management action to perform.",
      },
      ConversationIds: {
        type: "array",
        items: { type: "string" },
        description: "Subagent conversation IDs to kill (required for Action='kill').",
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
  if (raw === "branch" || raw === "share" || raw === "inherit") {
    return raw;
  }
  return "inherit";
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

export function createDefaultSubagentDefinitions(): SubagentDefinition[] {
  return BUILTIN_SUBAGENT_SPECS.map((spec) => ({
    name: spec.name,
    description: spec.description,
    systemPrompt: spec.systemPrompt,
    enableWriteTools: spec.enableWriteTools,
    enableMcpTools: spec.enableMcpTools,
    enableSubagentTools: spec.enableSubagentTools,
    defaultModelTier: spec.defaultModelTier,
    builtinToolNames: spec.builtinToolNames,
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
        builtinToolNames: [],
        isBuiltin: false,
        isSkillAgent: true,
        ...(skillName ? { skillName } : {}),
      };
      this.definitions.set(name, definition);
      registered.push(definition);
    }

    return registered;
  }

  formatAvailableTypesSummary(options?: { includeBuiltins?: boolean }): string {
    const includeBuiltins = options?.includeBuiltins === true;
    return [...this.definitions.values()]
      .filter((def) => includeBuiltins || !def.isBuiltin)
      .sort((a, b) => a.name.localeCompare(b.name))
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

async function copyWorkspaceSnapshot(srcDir: string, destDir: string): Promise<void> {
  let fileCount = 0;
  let totalBytes = 0;

  const walk = async (src: string, dest: string): Promise<void> => {
    let entries;
    try {
      entries = await fs.readdir(src, { withFileTypes: true });
    } catch {
      return;
    }
    await fs.mkdir(dest, { recursive: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink() || IGNORED_COPY_NAMES.has(entry.name)) continue;
      if (entry.name.toLowerCase().startsWith(".env")) continue;
      const srcPath = path.join(src, entry.name);
      const destPath = path.join(dest, entry.name);
      if (entry.isDirectory()) {
        await walk(srcPath, destPath);
      } else if (entry.isFile()) {
        const stat = await fs.stat(srcPath);
        if (fileCount >= MAX_BRANCH_COPY_FILES || totalBytes + stat.size > MAX_BRANCH_COPY_BYTES) {
          continue;
        }
        fileCount += 1;
        totalBytes += stat.size;
        await fs.copyFile(srcPath, destPath);
      }
    }
  };

  await walk(srcDir, destDir);
}

async function hasGitRepo(dir: string): Promise<boolean> {
  try {
    const stat = await fs.stat(path.join(dir, ".git"));
    return stat.isDirectory() || stat.isFile();
  } catch {
    return false;
  }
}

/**
 * Provisions a workspace directory for a subagent according to Workspace mode:
 * - "inherit": shares parentWorkspaceDir directly (not deleted on kill).
 * - "branch": isolated workspace copy seeded from parentWorkspaceDir (deleted on kill).
 * - "share": isolated working copy via git worktree when parent is a git repo,
 *   or seeded working copy when not (deleted on kill).
 */
export async function prepareSubagentWorkspace(params: {
  mode: SubagentWorkspaceMode;
  parentBaseDir: string;
  parentWorkspaceDir: string;
  subagentConversationId: string;
}): Promise<SubagentWorkspaceHandle> {
  if (params.mode === "inherit") {
    await fs.mkdir(params.parentWorkspaceDir, { recursive: true });
    return {
      mode: "inherit",
      workspaceDir: params.parentWorkspaceDir,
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

  if (params.mode === "share" && (await hasGitRepo(params.parentWorkspaceDir))) {
    try {
      await execFileAsync(
        "git",
        ["-C", params.parentWorkspaceDir, "worktree", "add", "--detach", workspaceDir],
        { timeout: 10_000 }
      );
      return {
        mode: "share",
        workspaceDir,
        isolatedRootDir,
        isGitWorktree: true,
      };
    } catch {
      // Fall back to snapshot copy when repo has no commits or worktree fails
    }
  }

  await fs.mkdir(workspaceDir, { recursive: true });
  await copyWorkspaceSnapshot(params.parentWorkspaceDir, workspaceDir);
  return {
    mode: params.mode,
    workspaceDir,
    isolatedRootDir,
    isGitWorktree: false,
  };
}

/**
 * Cleans up an isolated ("branch" or "share") subagent workspace on kill.
 * Never deletes a shared "inherit" workspace.
 */
export async function cleanupSubagentWorkspace(
  handle: Pick<
    SubagentWorkspaceHandle,
    "mode" | "workspaceDir" | "isolatedRootDir" | "isGitWorktree"
  >,
  parentWorkspaceDir?: string
): Promise<void> {
  if (handle.mode === "inherit" || !handle.isolatedRootDir) {
    return;
  }
  if (handle.isGitWorktree && parentWorkspaceDir) {
    try {
      await execFileAsync(
        "git",
        ["-C", parentWorkspaceDir, "worktree", "remove", "--force", handle.workspaceDir],
        { timeout: 10_000 }
      );
    } catch {
      // Proceed to filesystem cleanup
    }
  }
  await fs.rm(handle.isolatedRootDir, { recursive: true, force: true });
}
