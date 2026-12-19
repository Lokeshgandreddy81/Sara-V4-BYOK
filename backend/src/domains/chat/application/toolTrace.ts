/**
 * One trace contract for every tool the lead loop calls: internal tools, connector MCP tools and
 * anything added later. A tool family describes itself with a `ToolTraceSpec`; the loop builds a
 * registry per turn and asks for two lines per call:
 *
 * - Phase 1, `describeToolStart`: the intent, as soon as the input is known
 *   (`Roadmaps -> Looking up "DNS"`, `Connector (GitHub) -> Searching "auth"`).
 * - Phase 2, `extractToolResultTrace`: the resolved path, from a `lookupTrace`/`trace` string
 *   array in the output, or a generic outcome when the output carries none.
 *
 * Every segment is sanitized: tool input comes from the model and connector output from third
 * parties, and both end up in activity rows and `thoughtDetails`.
 */

export const TRACE_SEPARATOR = " -> ";
export const TRACE_MAX_SEGMENTS = 4;
/** Segment cap for text a connector or the model supplies. */
export const TRACE_MAX_SEGMENT_LENGTH = 80;
/** Segment cap for trace lines Sara's own tools word (roadmap node lines reach ~140 chars). */
export const TRACE_MAX_TRUSTED_SEGMENT_LENGTH = 160;

/** How a tool family announces itself in traces. */
export interface ToolTraceSpec {
  /** Who is being asked, e.g. `Roadmaps` or `Connector (GitHub)`. */
  domain: string;
  /** What is being done, e.g. `Looking up` or `Searching`. */
  action: string;
  /** Input keys that name the target, in priority order. */
  targetKeys: readonly string[];
  /**
   * Internal tools word their own result trace. Untrusted (connector) traces are always prefixed
   * with Sara's `domain` label and get the tighter segment cap.
   */
  trusted: boolean;
}

export type ToolTraceRegistry = ReadonlyMap<string, ToolTraceSpec>;

export interface ToolTraceDescriptor {
  domain: string;
  action: string;
  path: string[];
}

// eslint-disable-next-line no-control-regex -- removing control characters is the point
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]+/g;
const URL_PATTERN = /\b(?:https?|wss?|ftp):\/\/[^\s"'<>]+/gi;
const SECRET_PATTERNS: readonly RegExp[] = [
  /\bBearer\s+\S+/gi,
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{8,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{8,}/g,
  /\bxox[abposr]-[A-Za-z0-9-]{8,}/g,
  /\bAKIA[A-Z0-9]{12,}/g,
  /\bAIza[A-Za-z0-9_-]{16,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)?/g,
  /\b[a-f0-9]{32,}\b/gi,
  /(?:token|secret|password|api[_-]?key|access[_-]?key)\s*[:=]\s*\S+/gi,
];
/** Long runs mixing upper case, lower case and digits look like keys; lowercase slugs do not. */
const OPAQUE_RUN = /[A-Za-z0-9_\-+=]{24,}/g;
const STRUCTURAL_CHARS = /[{}[\]<>`]+/g;
const REDACTED = "(redacted)";

function hostOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname || REDACTED;
  } catch {
    return REDACTED;
  }
}

function looksOpaque(run: string): boolean {
  return /[A-Z]/.test(run) && /[a-z]/.test(run) && /[0-9]/.test(run);
}

/**
 * Makes one value safe for a single trace segment: no control characters or line breaks, URLs
 * reduced to their host, secret-shaped values redacted, whitespace collapsed and the length
 * capped. Untrusted text also loses JSON and markup brackets; `trusted` keeps them, because
 * Sara's own lines use them as content (`LCP < 2.5s`). Returns null when nothing is left.
 */
export function sanitizeTraceSegment(
  raw: unknown,
  options: { maxLength?: number; trusted?: boolean } = {}
): string | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const maxLength =
    options.maxLength ??
    (options.trusted ? TRACE_MAX_TRUSTED_SEGMENT_LENGTH : TRACE_MAX_SEGMENT_LENGTH);
  let text = String(raw).replace(CONTROL_CHARS, " ");
  text = text.replace(URL_PATTERN, (match) => hostOf(match));
  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(pattern, REDACTED);
  }
  text = text.replace(OPAQUE_RUN, (run) => (looksOpaque(run) ? REDACTED : run));
  if (!options.trusted) text = text.replace(STRUCTURAL_CHARS, " ");
  text = text.replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (text.length > maxLength) {
    text = `${text.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
  }
  return text;
}

export function createToolTraceRegistry(
  entries: Iterable<readonly [string, ToolTraceSpec]>
): ToolTraceRegistry {
  return new Map(entries);
}

/** Connector MCP tools are named `mcp_<server>_<tool>` (see `mcpToolName`). */
const MCP_TOOL_PREFIX = "mcp_";

const CONNECTOR_TARGET_KEYS = [
  "query",
  "q",
  "search",
  "searchQuery",
  "keywords",
  "title",
  "name",
  "path",
  "filePath",
  "file",
  "repository",
  "repo",
  "project",
  "channel",
  "url",
  "id",
  "key",
] as const;

const CONNECTOR_VERBS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:search|find|query|lookup|lookups)$/, "Searching"],
  [/^list$/, "Listing"],
  [/^(?:get|read|fetch|view|retrieve|describe|show|open|download)$/, "Reading"],
];

function connectorAction(remoteTool: string): string {
  const words = remoteTool
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
  const verb = words[0] ?? "";
  for (const [pattern, action] of CONNECTOR_VERBS) {
    if (pattern.test(verb)) return action;
  }
  const operation = sanitizeTraceSegment(remoteTool, { maxLength: 40 }) ?? "tool";
  return `Calling ${operation}`;
}

/** The trace spec for one connector (MCP) tool, from the server and remote tool names. */
export function connectorToolTraceSpec(origin: { server: string; tool: string }): ToolTraceSpec {
  const server = sanitizeTraceSegment(origin.server, { maxLength: 40 }) ?? "connector";
  return {
    domain: `Connector (${server})`,
    action: connectorAction(origin.tool),
    targetKeys: CONNECTOR_TARGET_KEYS,
    trusted: false,
  };
}

function specFor(toolName: string, registry: ToolTraceRegistry | undefined): ToolTraceSpec | null {
  const spec = registry?.get(toolName);
  if (spec) return spec;
  if (toolName.startsWith("mcp__")) {
    return connectorToolTraceSpec({ server: "connector", tool: toolName.slice(5) });
  }
  if (toolName.startsWith(MCP_TOOL_PREFIX)) {
    // An MCP tool the registry was not told about: the server is not recoverable from the
    // sanitized name, so name the operation only.
    return connectorToolTraceSpec({ server: "connector", tool: toolName.slice(4) });
  }
  return null;
}

function targetOf(spec: ToolTraceSpec, toolInput: Record<string, unknown> | undefined) {
  if (!toolInput) return null;
  for (const key of spec.targetKeys) {
    const value = toolInput[key];
    const candidate = Array.isArray(value)
      ? value.filter((item) => typeof item === "string").join(", ")
      : value;
    const target = sanitizeTraceSegment(candidate, { maxLength: 60 });
    if (target) return target;
  }
  return null;
}

function intentSegment(spec: ToolTraceSpec, toolInput: Record<string, unknown> | undefined) {
  const target = targetOf(spec, toolInput);
  return target ? `${spec.action} "${target.replace(/"/g, "'")}"` : spec.action;
}

export function formatToolTrace(descriptor: ToolTraceDescriptor): string {
  return [descriptor.domain, descriptor.action, ...descriptor.path]
    .filter(Boolean)
    .slice(0, TRACE_MAX_SEGMENTS)
    .join(TRACE_SEPARATOR);
}

/**
 * Phase 1: the intent line for a call that is starting. Null for tools with no trace spec, so
 * callers keep their own default wording.
 */
export function describeToolStart(
  toolName: string,
  toolInput?: Record<string, unknown>,
  registry?: ToolTraceRegistry
): string | null {
  const spec = specFor(toolName, registry);
  if (!spec) return null;
  return formatToolTrace({ domain: spec.domain, action: intentSegment(spec, toolInput), path: [] });
}

/** Reads a `lookupTrace` or `trace` string array from a JSON tool output, if there is one. */
function outputTraceLines(toolOutput: string | undefined): string[] {
  const text = toolOutput?.trim();
  // A trace is small metadata; skip parsing outputs that are not a JSON object or are huge.
  if (!text || !text.startsWith("{") || text.length > 500_000) return [];
  try {
    const parsed = JSON.parse(text) as { lookupTrace?: unknown; trace?: unknown };
    const lines = Array.isArray(parsed.lookupTrace)
      ? parsed.lookupTrace
      : Array.isArray(parsed.trace)
        ? parsed.trace
        : [];
    return lines.filter((line): line is string => typeof line === "string");
  } catch {
    return [];
  }
}

/**
 * Phase 2: the resolved path for a finished call. Uses the output's own trace when it carries
 * one, otherwise the intent plus a generic outcome. Null for tools with no trace spec.
 */
export function extractToolResultTrace(
  toolName: string,
  toolInput: Record<string, unknown> | undefined,
  toolOutput: string | undefined,
  registry?: ToolTraceRegistry,
  options: { isError?: boolean | undefined } = {}
): string | null {
  const spec = specFor(toolName, registry);
  if (!spec) return null;

  const reported = options.isError
    ? []
    : outputTraceLines(toolOutput)
        .map((line) => sanitizeTraceSegment(line, { trusted: spec.trusted }))
        .filter((line): line is string => Boolean(line));

  if (reported.length > 0) {
    return spec.trusted
      ? reported.slice(0, TRACE_MAX_SEGMENTS).join(TRACE_SEPARATOR)
      : formatToolTrace({ domain: spec.domain, action: "", path: reported });
  }
  return formatToolTrace({
    domain: spec.domain,
    action: intentSegment(spec, toolInput),
    path: [options.isError ? "Failed" : "Done"],
  });
}
