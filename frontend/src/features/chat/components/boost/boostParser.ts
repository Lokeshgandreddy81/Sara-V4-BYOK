export type BoostConfidence = "high" | "medium" | "low";
export type BoostCheckStatus = "verified" | "caution" | "open";

export interface BoostCheck {
  status: BoostCheckStatus;
  label: string;
  note?: string;
}

export interface BoostBriefPayload {
  title: string;
  confidence: BoostConfidence;
  conclusion: string;
  checks: BoostCheck[];
  assumptions: string[];
  nextStep?: string;
}

export interface ParsedBoostContent {
  prose: string;
  brief: BoostBriefPayload | null;
  isPartialFence: boolean;
}

const BRIEF_FENCE_RE = /```sara-boost-brief[ \t]*\r?\n([\s\S]*?)```/i;
const PARTIAL_FENCE_RE = /```sara-boost-brief\b[\s\S]*$/i;

function clamp(raw: unknown, max: number): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

function normalizeConfidence(raw: unknown): BoostConfidence {
  if (raw === "high" || raw === "low") return raw;
  return "medium";
}

function normalizeCheckStatus(raw: unknown): BoostCheckStatus {
  if (raw === "verified" || raw === "pass" || raw === "passed") return "verified";
  if (raw === "caution" || raw === "warn" || raw === "warning" || raw === "partial") {
    return "caution";
  }
  return "open";
}

function parseBriefJson(rawJson: string): BoostBriefPayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.trim());
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  const conclusion = clamp(record["conclusion"], 600);
  if (!conclusion) return null;

  const rawChecks = Array.isArray(record["checks"]) ? record["checks"] : [];
  const checks: BoostCheck[] = [];
  for (let i = 0; i < Math.min(rawChecks.length, 10); i++) {
    const item = rawChecks[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const c = item as Record<string, unknown>;
    const label = clamp(c["label"], 140);
    if (!label) continue;
    const note = clamp(c["note"], 300);
    checks.push({
      status: normalizeCheckStatus(c["status"]),
      label,
      ...(note ? { note } : {}),
    });
  }

  const rawAssumptions = Array.isArray(record["assumptions"]) ? record["assumptions"] : [];
  const assumptions: string[] = [];
  for (const item of rawAssumptions.slice(0, 6)) {
    const text = clamp(item, 220);
    if (text) assumptions.push(text);
  }

  const title = clamp(record["title"], 120) ?? "Verified summary";
  const nextStep = clamp(record["nextStep"], 220);

  return {
    title,
    confidence: normalizeConfidence(record["confidence"]),
    conclusion,
    checks,
    assumptions,
    ...(nextStep ? { nextStep } : {}),
  };
}

/**
 * Extracts an optional fenced `sara-boost-brief` block from an assistant reply,
 * falling back cleanly to ordinary markdown when absent or malformed.
 */
export function parseBoostContent(content: string): ParsedBoostContent {
  if (!content || !content.includes("sara-boost-brief")) {
    return { prose: content, brief: null, isPartialFence: false };
  }

  let prose = content;
  let brief: BoostBriefPayload | null = null;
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

export function formatBoostMarkdown(brief: BoostBriefPayload): string {
  const lines = [
    `# ${brief.title}`,
    `Confidence: ${brief.confidence}`,
    "",
    brief.conclusion,
  ];
  if (brief.checks.length > 0) {
    lines.push("", "## Verification checks");
    for (const c of brief.checks) {
      const marker = c.status === "verified" ? "[x]" : c.status === "caution" ? "[!]" : "[ ]";
      lines.push(`- ${marker} **${c.label}**${c.note ? ` — ${c.note}` : ""}`);
    }
  }
  if (brief.assumptions.length > 0) {
    lines.push("", "## Key assumptions");
    for (const a of brief.assumptions) lines.push(`- ${a}`);
  }
  if (brief.nextStep) lines.push("", `**Next step:** ${brief.nextStep}`);
  return lines.join("\n");
}
