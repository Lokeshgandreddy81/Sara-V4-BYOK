import { patchedPaths } from "../../../platform/sandbox/patchFormat.js";
import { redactSecretsString } from "../../../platform/observability/logger.js";
import { sanitizeTraceSegment } from "./toolTrace.js";

/**
 * What a reader may see of a tool call. Tool inputs and results are data written for the model:
 * raw JSON, file contents, and in study modes the answers. So nothing is shown by default, and
 * each tool below names the one part of its input that says what the call is about.
 */
const TARGET_KEYS: Readonly<Record<string, readonly string[]>> = {
  web_search: ["query"],
  web_fetch: ["url"],
  search_project_knowledge: ["query"],
  find_connector_tools: ["query"],
  memory_search: ["query"],
  Read: ["path"],
  Write: ["path"],
  Edit: ["path"],
  Glob: ["pattern"],
  Grep: ["pattern"],
  Bash: ["command"],
  run_script: [],
  BashSession: ["id"],
  SendUserFile: ["title", "path"],
  Skill: ["skill"],
  read_skill: ["name", "skill"],
  read_file: ["path"],
  search_files: ["query", "pattern"],
  search_documents: ["query"],
  read_document_pages: ["document"],
  browser_navigate: ["url"],
  generate_image: ["prompt"],
  lookup_roadmap_node: ["topic", "query"],
  lookup_benchmark_data: ["query", "modelId"],
  open_workspace_panel: ["title"],
  embed_knowledge_block: ["title"],
};

const SHOWS_COMMAND = new Set(["Bash"]);
const MAX_COMMAND_CHARS = 400;
const MAX_OUTPUT_CHARS = 800;
const MAX_MESSAGE_CHARS = 200;
const MAX_LISTED_RESULTS = 8;

export interface ToolInputPreview {
  target?: string;
  input?: string;
}

export function previewToolInput(
  toolName: string,
  input: Record<string, unknown>
): ToolInputPreview {
  if (toolName === "run_script") {
    const code = typeof input["code"] === "string" ? input["code"].trim() : "";
    return code ? { input: cutAtLine(redactSecretsString(code), MAX_COMMAND_CHARS) } : {};
  }
  if (toolName === "ApplyPatch") {
    const files = typeof input["patch"] === "string" ? patchedPaths(input["patch"]) : [];
    const target = sanitizeTraceSegment(files.join(", "), { trusted: true, maxLength: 120 });
    return target ? { target } : {};
  }
  for (const key of TARGET_KEYS[toolName] ?? []) {
    const value = input[key];
    const target = sanitizeTraceSegment(value, { trusted: true, maxLength: 120 });
    if (!target) continue;
    return {
      target,
      ...(SHOWS_COMMAND.has(toolName) && typeof value === "string"
        ? { input: cutAtLine(redactSecretsString(value.trim()), MAX_COMMAND_CHARS) }
        : {}),
    };
  }
  return {};
}

/** Cuts long text after a whole line, or a whole word when the first line is already too long. */
function cutAtLine(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const kept = text.slice(0, maxChars - 2);
  const end = Math.max(kept.lastIndexOf("\n"), 0) || Math.max(kept.lastIndexOf(" "), 0);
  return `${kept.slice(0, end || kept.length).trimEnd()}\n…`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseJson(text: string): unknown {
  if (!/^[[{]/.test(text)) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** The sentence inside an error, which may be wrapped in JSON by the provider that sent it. */
function errorMessage(output: string): string | undefined {
  const text = output.replace(/^(?:Error:\s*)+/i, "").trim();
  const start = text.indexOf("{");
  const parsed = parseJson(text) ?? (start > 0 ? parseJson(text.slice(start)) : undefined);
  if (isRecord(parsed)) {
    const nested = isRecord(parsed["error"]) ? parsed["error"]["message"] : parsed["error"];
    const message = [nested, parsed["message"], parsed["reason"]].find(
      (value) => typeof value === "string"
    );
    return sanitizeTraceSegment(message, { maxLength: MAX_MESSAGE_CHARS }) ?? undefined;
  }
  if (/^[[{<]/.test(text)) return undefined;
  const firstLine = text.split("\n").find((line) => line.trim());
  return sanitizeTraceSegment(firstLine, { maxLength: MAX_MESSAGE_CHARS }) ?? undefined;
}

/** `1. Title\nURL\nsnippet` blocks, as the search tools write them, become `Title — site` lines. */
function searchResults(output: string): string | undefined {
  const results = [...output.matchAll(/^\d+\. (.+)\n(https?:\/\/\S+)/gm)].map((match) => {
    const site = URL.canParse(match[2]!) ? new URL(match[2]!).hostname.replace(/^www\./, "") : "";
    const title = sanitizeTraceSegment(match[1], { trusted: true, maxLength: 80 });
    return [title, site].filter(Boolean).join(" — ");
  });
  if (results.length === 0) return undefined;
  const more = results.length - MAX_LISTED_RESULTS;
  return [...results.slice(0, MAX_LISTED_RESULTS), ...(more > 0 ? [`and ${more} more`] : [])].join(
    "\n"
  );
}

/** The title of the page, which `web_fetch` puts on the first line. */
function openedPage(output: string): string | undefined {
  const title = output.slice(0, output.indexOf("\n"));
  return sanitizeTraceSegment(title, { trusted: true, maxLength: 120 }) ?? undefined;
}

export function previewToolOutput(
  toolName: string,
  output: string,
  isError: boolean
): string | undefined {
  const text = output.trim();
  if (!text || !(toolName in TARGET_KEYS)) return undefined;
  if (toolName === "Bash" || toolName === "BashSession") {
    return cutAtLine(redactSecretsString(text), MAX_OUTPUT_CHARS);
  }
  if (isError) return errorMessage(text);
  if (toolName === "web_search") return searchResults(text);
  return toolName === "web_fetch" ? openedPage(text) : undefined;
}
