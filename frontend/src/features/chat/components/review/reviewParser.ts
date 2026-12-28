export type ReviewVerdict = "approve" | "approve_with_notes" | "changes_requested";
export type ReviewSeverity = "blocking" | "warning" | "nit";

export interface ReviewFinding {
  id: string;
  severity: ReviewSeverity;
  title: string;
  location?: string;
  detail?: string;
  suggestion?: string;
}

export interface ReviewReportPayload {
  title: string;
  verdict: ReviewVerdict;
  summary?: string;
  scope?: string;
  findings: ReviewFinding[];
}

export interface ParsedReviewContent {
  prose: string;
  report: ReviewReportPayload | null;
  isPartialFence: boolean;
}

const REPORT_FENCE_RE = /```sara-review-report[ \t]*\r?\n([\s\S]*?)```/i;
const PARTIAL_FENCE_RE = /```sara-review-report\b[\s\S]*$/i;

const SEVERITY_ORDER: Record<ReviewSeverity, number> = {
  blocking: 0,
  warning: 1,
  nit: 2,
};

function clamp(raw: unknown, max: number): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

function normalizeSeverity(raw: unknown): ReviewSeverity {
  if (raw === "blocking" || raw === "high" || raw === "critical" || raw === "error") {
    return "blocking";
  }
  if (raw === "nit" || raw === "low" || raw === "info" || raw === "style") {
    return "nit";
  }
  return "warning";
}

function normalizeVerdict(raw: unknown, findings: ReviewFinding[]): ReviewVerdict {
  if (raw === "approve" || raw === "approve_with_notes" || raw === "changes_requested") {
    return raw;
  }
  if (findings.some((f) => f.severity === "blocking")) return "changes_requested";
  if (findings.length > 0) return "approve_with_notes";
  return "approve";
}

function parseReportJson(rawJson: string): ReviewReportPayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.trim());
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;

  const rawFindings = Array.isArray(record["findings"]) ? record["findings"] : [];
  const findings: ReviewFinding[] = [];
  for (let i = 0; i < Math.min(rawFindings.length, 24); i++) {
    const item = rawFindings[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const f = item as Record<string, unknown>;
    const title = clamp(f["title"], 160);
    if (!title) continue;
    const id = clamp(f["id"], 24) ?? `R${i + 1}`;
    const location = clamp(f["location"], 160);
    const detail = clamp(f["detail"], 800);
    const suggestion = clamp(f["suggestion"], 600);
    findings.push({
      id,
      severity: normalizeSeverity(f["severity"]),
      title,
      ...(location ? { location } : {}),
      ...(detail ? { detail } : {}),
      ...(suggestion ? { suggestion } : {}),
    });
  }

  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const title = clamp(record["title"], 120) ?? "Code review";
  const summary = clamp(record["summary"], 420);
  const scope = clamp(record["scope"], 120);
  const verdict = normalizeVerdict(record["verdict"], findings);

  return {
    title,
    verdict,
    ...(summary ? { summary } : {}),
    ...(scope ? { scope } : {}),
    findings,
  };
}

/**
 * Extracts an optional fenced `sara-review-report` block from an assistant reply,
 * falling back cleanly to ordinary markdown when absent or malformed.
 */
export function parseReviewContent(content: string): ParsedReviewContent {
  if (!content || !content.includes("sara-review-report")) {
    return { prose: content, report: null, isPartialFence: false };
  }

  let prose = content;
  let report: ReviewReportPayload | null = null;
  const match = prose.match(REPORT_FENCE_RE);
  if (match && match[1] !== undefined) {
    const parsed = parseReportJson(match[1]);
    if (parsed) {
      report = parsed;
      prose = prose.replace(match[0], "").trim();
    }
  }

  let isPartialFence = false;
  if (!report && !match && PARTIAL_FENCE_RE.test(prose)) {
    isPartialFence = true;
    prose = prose.replace(PARTIAL_FENCE_RE, "").trim();
  }

  return { prose, report, isPartialFence };
}

export function countFindingsBySeverity(findings: readonly ReviewFinding[]): Record<ReviewSeverity, number> {
  const counts: Record<ReviewSeverity, number> = { blocking: 0, warning: 0, nit: 0 };
  for (const f of findings) counts[f.severity] += 1;
  return counts;
}

export function formatFindingFixPrompt(finding: ReviewFinding): string {
  const loc = finding.location ? ` (${finding.location})` : "";
  const extra = finding.suggestion ? `\nSuggested direction: ${finding.suggestion}` : "";
  return `Fix review finding ${finding.id}${loc}: ${finding.title}.${extra}`;
}

export function formatFixBlockingPrompt(findings: readonly ReviewFinding[]): string {
  const list = findings
    .map((f) => `- ${f.id}${f.location ? ` (${f.location})` : ""}: ${f.title}`)
    .join("\n");
  return `Fix these blocking review findings cleanly with minimal changes:\n${list}`;
}

export function formatFixRemainingPrompt(findings: readonly ReviewFinding[]): string {
  const list = findings
    .map((f) => `- [${f.severity}] ${f.id}${f.location ? ` (${f.location})` : ""}: ${f.title}`)
    .join("\n");
  return `Address these remaining review findings with minimal changes:\n${list}`;
}

export function formatReportMarkdown(
  report: ReviewReportPayload,
  resolvedIds?: ReadonlySet<string>
): string {
  const lines = [`# ${report.title}`, `Verdict: ${report.verdict.replace(/_/g, " ")}`];
  if (report.scope) lines.push(`Scope: ${report.scope}`);
  if (report.summary) lines.push("", report.summary);
  if (report.findings.length > 0) {
    lines.push("");
    for (const f of report.findings) {
      const done = resolvedIds?.has(f.id) ? "x" : " ";
      const loc = f.location ? ` (\`${f.location}\`)` : "";
      lines.push(`- [${done}] **[${f.severity.toUpperCase()}] ${f.id}:** ${f.title}${loc}`);
      if (f.detail) lines.push(`  ${f.detail}`);
      if (f.suggestion) lines.push(`  *Suggestion:* ${f.suggestion}`);
    }
  }
  return lines.join("\n");
}
