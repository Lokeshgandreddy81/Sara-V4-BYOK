export type BrowserRunStatus = "completed" | "partial" | "blocked";

export interface BrowserSource {
  title: string;
  url: string;
  hostname: string;
  displayUrl?: string;
  note?: string;
}

export interface BrowserBriefPayload {
  title: string;
  status: BrowserRunStatus;
  summary: string;
  actions: string[];
  sources: BrowserSource[];
  note?: string;
}

export interface ParsedBrowserContent {
  prose: string;
  brief: BrowserBriefPayload | null;
  isPartialFence: boolean;
}

const BRIEF_FENCE_RE = /```sara-browser-brief[ \t]*\r?\n([\s\S]*?)```/i;
const PARTIAL_FENCE_RE = /```sara-browser-brief\b[\s\S]*$/i;

function clamp(raw: unknown, max: number): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

/** Allows only http/https URLs to prevent javascript:/data: injection in source links. */
export function sanitizeBrowserUrl(
  raw: unknown
): { url: string; hostname: string; displayUrl: string } | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const hostname = parsed.hostname.replace(/^www\./i, "");
    if (!hostname) return null;
    const cleanPath = parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/$/, "");
    const displayUrl = `${hostname}${cleanPath}`.slice(0, 48);
    return { url: parsed.toString(), hostname, displayUrl };
  } catch {
    return null;
  }
}

function normalizeStatus(raw: unknown): BrowserRunStatus {
  if (raw === "partial" || raw === "incomplete") return "partial";
  if (raw === "blocked" || raw === "failed" || raw === "error") return "blocked";
  return "completed";
}

function parseBriefJson(rawJson: string): BrowserBriefPayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.trim());
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  const summary = clamp(record["summary"], 600);
  if (!summary) return null;

  const rawActions = Array.isArray(record["actions"]) ? record["actions"] : [];
  const actions: string[] = [];
  for (const item of rawActions.slice(0, 10)) {
    const text = clamp(item, 220);
    if (text) actions.push(text);
  }

  const rawSources = Array.isArray(record["sources"]) ? record["sources"] : [];
  const sources: BrowserSource[] = [];
  for (const item of rawSources.slice(0, 12)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const s = item as Record<string, unknown>;
    const safe = sanitizeBrowserUrl(s["url"]);
    if (!safe) continue;
    const title = clamp(s["title"], 140) ?? safe.hostname;
    const note = clamp(s["note"], 240);
    sources.push({
      title,
      url: safe.url,
      hostname: safe.hostname,
      displayUrl: safe.displayUrl,
      ...(note ? { note } : {}),
    });
  }

  const title = clamp(record["title"], 120) ?? "Browser run summary";
  const note = clamp(record["note"], 320);

  return {
    title,
    status: normalizeStatus(record["status"]),
    summary,
    actions,
    sources,
    ...(note ? { note } : {}),
  };
}

/**
 * Extracts an optional fenced `sara-browser-brief` block from an assistant reply,
 * falling back cleanly to ordinary markdown when absent or malformed.
 */
export function parseBrowserContent(content: string): ParsedBrowserContent {
  if (!content || !content.includes("sara-browser-brief")) {
    return { prose: content, brief: null, isPartialFence: false };
  }

  let prose = content;
  let brief: BrowserBriefPayload | null = null;
  const match = prose.match(BRIEF_FENCE_RE);
  if (match && match[1] !== undefined) {
    const parsed = parseBriefJson(match[1]);
    if (parsed) {
      brief = parsed;
      prose = prose.replace(match[0], "").trim();
    }
  }

  let isPartialFence = false;
  if (!brief && !match && PARTIAL_FENCE_RE.test(prose)) {
    isPartialFence = true;
    prose = prose.replace(PARTIAL_FENCE_RE, "").trim();
  }

  return { prose, brief, isPartialFence };
}

export function formatBrowserMarkdown(brief: BrowserBriefPayload): string {
  const lines = [`# ${brief.title}`, `Status: ${brief.status}`, "", brief.summary];
  if (brief.actions.length > 0) {
    lines.push("", "## Actions");
    for (const action of brief.actions) lines.push(`- ${action}`);
  }
  if (brief.sources.length > 0) {
    lines.push("", "## Sources");
    for (const s of brief.sources) {
      lines.push(`- [${s.title}](${s.url})${s.note ? ` — ${s.note}` : ""}`);
    }
  }
  if (brief.note) lines.push("", `**Note:** ${brief.note}`);
  return lines.join("\n");
}
