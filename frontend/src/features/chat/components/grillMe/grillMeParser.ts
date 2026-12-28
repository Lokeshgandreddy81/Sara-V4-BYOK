export interface GrillMeOption {
  id: string;
  label: string;
  description?: string;
  recommended?: boolean;
}

export interface GrillMeQuestionPayload {
  questionNumber: number;
  estimatedTotal?: number;
  topic?: string;
  question: string;
  rationale?: string;
  options: GrillMeOption[];
}

export interface GrillMeDecision {
  id: string;
  area: string;
  choice: string;
  rationale?: string;
}

export interface GrillMeBriefPayload {
  title: string;
  decisions: GrillMeDecision[];
  assumptions?: string[];
  deferred?: string[];
}

export interface ParsedGrillMeContent {
  /** Remaining prose after stripping valid structured grill-me fenced blocks. */
  prose: string;
  question: GrillMeQuestionPayload | null;
  brief: GrillMeBriefPayload | null;
  /** True when the message contains a streaming/unclosed grill-me fence. */
  isPartialFence: boolean;
}

const QUESTION_FENCE_RE = /```sara-grill-question[ \t]*\r?\n([\s\S]*?)```/i;
const BRIEF_FENCE_RE = /```sara-grill-brief[ \t]*\r?\n([\s\S]*?)```/i;
const PARTIAL_FENCE_RE = /```sara-grill-(?:question|brief)\b[\s\S]*$/i;

const MAX_STR = 600;
const MAX_OPTIONS = 5;
const MAX_DECISIONS = 20;
const MAX_LIST_ITEMS = 12;

function clampString(raw: unknown, max = MAX_STR): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

function clampStringArray(raw: unknown, maxItems = MAX_LIST_ITEMS): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: string[] = [];
  for (const item of raw) {
    const cleaned = clampString(item, 280);
    if (cleaned) out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out.length > 0 ? out : undefined;
}

function parseQuestionJson(rawJson: string): GrillMeQuestionPayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.trim());
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  const question = clampString(record["question"], 360);
  if (!question) return null;

  const rawOptions = record["options"];
  if (!Array.isArray(rawOptions) || rawOptions.length < 2) return null;

  const options: GrillMeOption[] = [];
  for (let i = 0; i < rawOptions.length && options.length < MAX_OPTIONS; i += 1) {
    const entry = rawOptions[i];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const opt = entry as Record<string, unknown>;
    const label = clampString(opt["label"], 180);
    if (!label) continue;
    const id = clampString(opt["id"], 16) ?? String(options.length + 1);
    const description = clampString(opt["description"], 260);
    const recommended = opt["recommended"] === true;
    options.push({
      id,
      label,
      ...(description ? { description } : {}),
      ...(recommended ? { recommended: true } : {}),
    });
  }
  if (options.length < 2) return null;

  // Ensure at most one recommended badge; default to first option if none marked.
  let seenRecommended = false;
  for (const opt of options) {
    if (opt.recommended) {
      if (seenRecommended) {
        delete opt.recommended;
      } else {
        seenRecommended = true;
      }
    }
  }
  if (!seenRecommended && options[0]) {
    options[0].recommended = true;
  }

  const rawNum = Number(record["questionNumber"]);
  const questionNumber =
    Number.isFinite(rawNum) && rawNum >= 1 ? Math.min(Math.floor(rawNum), 50) : 1;
  const rawTotal = Number(record["estimatedTotal"]);
  const estimatedTotal =
    Number.isFinite(rawTotal) && rawTotal >= questionNumber
      ? Math.min(Math.floor(rawTotal), 50)
      : undefined;
  const topic = clampString(record["topic"], 80);
  const rationale = clampString(record["rationale"], 260);

  return {
    questionNumber,
    ...(estimatedTotal ? { estimatedTotal } : {}),
    ...(topic ? { topic } : {}),
    question,
    ...(rationale ? { rationale } : {}),
    options,
  };
}

function parseBriefJson(rawJson: string): GrillMeBriefPayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.trim());
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  const title = clampString(record["title"], 160) ?? "Alignment Brief";

  const rawDecisions = record["decisions"];
  if (!Array.isArray(rawDecisions) || rawDecisions.length === 0) return null;

  const decisions: GrillMeDecision[] = [];
  for (let i = 0; i < rawDecisions.length && decisions.length < MAX_DECISIONS; i += 1) {
    const entry = rawDecisions[i];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const dec = entry as Record<string, unknown>;
    const area = clampString(dec["area"], 80);
    const choice = clampString(dec["choice"], 240);
    if (!area || !choice) continue;
    const id = clampString(dec["id"], 16) ?? `Q${decisions.length + 1}`;
    const rationale = clampString(dec["rationale"], 240);
    decisions.push({
      id,
      area,
      choice,
      ...(rationale ? { rationale } : {}),
    });
  }
  if (decisions.length === 0) return null;

  const assumptions = clampStringArray(record["assumptions"]);
  const deferred = clampStringArray(record["deferred"]);

  return {
    title,
    decisions,
    ...(assumptions ? { assumptions } : {}),
    ...(deferred ? { deferred } : {}),
  };
}

/**
 * Extracts optional structured `/grill-me` question or alignment brief blocks
 * from an assistant message, falling back cleanly to ordinary markdown.
 */
export function parseGrillMeContent(content: string): ParsedGrillMeContent {
  if (!content || !content.includes("sara-grill-")) {
    return { prose: content, question: null, brief: null, isPartialFence: false };
  }

  let prose = content;
  let question: GrillMeQuestionPayload | null = null;
  let brief: GrillMeBriefPayload | null = null;

  const qMatch = prose.match(QUESTION_FENCE_RE);
  if (qMatch && qMatch[1] !== undefined) {
    const parsedQ = parseQuestionJson(qMatch[1]);
    if (parsedQ) {
      question = parsedQ;
      prose = prose.replace(qMatch[0], "").trim();
    }
  }

  const bMatch = prose.match(BRIEF_FENCE_RE);
  if (bMatch && bMatch[1] !== undefined) {
    const parsedB = parseBriefJson(bMatch[1]);
    if (parsedB) {
      brief = parsedB;
      prose = prose.replace(bMatch[0], "").trim();
    }
  }

  let isPartialFence = false;
  if (!question && !brief && !qMatch && !bMatch && PARTIAL_FENCE_RE.test(prose)) {
    isPartialFence = true;
    prose = prose.replace(PARTIAL_FENCE_RE, "").trim();
  }

  return { prose, question, brief, isPartialFence };
}

/**
 * Formats an Alignment Brief into clean copyable Markdown for specs or PRs.
 */
export function formatGrillMeBriefMarkdown(brief: GrillMeBriefPayload): string {
  const lines: string[] = [`## ${brief.title} — Alignment Brief`, ""];
  for (const decision of brief.decisions) {
    const suffix = decision.rationale ? ` — ${decision.rationale}` : "";
    lines.push(`- **${decision.id} · ${decision.area}:** ${decision.choice}${suffix}`);
  }
  if (brief.assumptions?.length) {
    lines.push("", "### Assumptions", ...brief.assumptions.map((a) => `- ${a}`));
  }
  if (brief.deferred?.length) {
    lines.push("", "### Deferred / Out of Scope", ...brief.deferred.map((d) => `- ${d}`));
  }
  return lines.join("\n");
}
