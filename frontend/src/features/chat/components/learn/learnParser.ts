export type LearnTarget = "instructions" | "skill";

export interface LearnDraftPayload {
  title: string;
  summary?: string;
  recommendedTarget: LearnTarget;
  rule: string;
}

export interface ParsedLearnContent {
  prose: string;
  draft: LearnDraftPayload | null;
  isPartialFence: boolean;
}

const DRAFT_FENCE_RE = /```sara-learn-draft[ \t]*\r?\n([\s\S]*?)```/i;
const PARTIAL_FENCE_RE = /```sara-learn-draft\b[\s\S]*$/i;

function clamp(raw: unknown, max: number): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

/** Rough client-side token estimate (~4 chars/token) to keep global prompts lean. */
export function estimateRuleTokens(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return Math.max(1, Math.round(cleaned.length / 4));
}

function parseDraftJson(rawJson: string): LearnDraftPayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.trim());
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  const rule = clamp(record["rule"], 2400);
  if (!rule) return null;
  const title = clamp(record["title"], 120) ?? "Reusable guidance";
  const summary = clamp(record["summary"], 220);
  const recommendedTarget: LearnTarget =
    record["recommendedTarget"] === "skill" ? "skill" : "instructions";
  return {
    title,
    ...(summary ? { summary } : {}),
    recommendedTarget,
    rule,
  };
}

/**
 * Extracts an optional fenced `sara-learn-draft` block from an assistant reply,
 * falling back cleanly to ordinary markdown when absent or malformed.
 */
export function parseLearnContent(content: string): ParsedLearnContent {
  if (!content || !content.includes("sara-learn-draft")) {
    return { prose: content, draft: null, isPartialFence: false };
  }

  let prose = content;
  let draft: LearnDraftPayload | null = null;
  const match = prose.match(DRAFT_FENCE_RE);
  if (match && match[1] !== undefined) {
    const parsed = parseDraftJson(match[1]);
    if (parsed) {
      draft = parsed;
      prose = prose.replace(match[0], "").trim();
    }
  }

  let isPartialFence = false;
  if (!draft && !match && PARTIAL_FENCE_RE.test(prose)) {
    isPartialFence = true;
    prose = prose.replace(PARTIAL_FENCE_RE, "").trim();
  }

  return { prose, draft, isPartialFence };
}

/** Converts a rule draft into a valid kebab-case Skill name. */
export function toSkillSlug(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "learned-guidance";
}

/** Formats a LearnDraftPayload as minimal SKILL.md frontmatter + body. */
export function formatLearnSkillMarkdown(draft: LearnDraftPayload, ruleText: string): string {
  const description = (draft.summary || draft.title).replace(/"/g, "'").slice(0, 200);
  return [
    "---",
    `name: ${toSkillSlug(draft.title)}`,
    `description: "${description}"`,
    "---",
    "",
    `# ${draft.title}`,
    "",
    ruleText.trim(),
    "",
  ].join("\n");
}
