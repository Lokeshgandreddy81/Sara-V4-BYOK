export type DraftLintIssueCode =
  | "underspecified"
  | "conflicting_directives"
  | "unreferenced_attachment"
  | "missing_acceptance_criteria";

export interface DraftLintIssue {
  code: DraftLintIssueCode;
  message: string;
}

export interface DraftLintQuickFix {
  id: string;
  code: DraftLintIssueCode;
  label: string;
  summary: string;
  appendText: string;
}

export interface DraftLintResult {
  status: "empty" | "ready" | "needs_clarity";
  issues: DraftLintIssue[];
  quickFixes: DraftLintQuickFix[];
}

export interface DraftLintContext {
  attachmentNames?: readonly string[];
}

const MAX_LINT_FIXES = 3;

const BREVITY_PATTERN =
  /\b(one[- ]liner|ultra[- ]?brief|very\s+brief|brief|concise|short\s+summary|tl;?dr|under\s+\d+\s+(?:words|lines|bullets))\b/i;

const EXHAUSTIVE_PATTERN =
  /\b(comprehensive|deep[- ]dive|exhaustive|in\s+full\s+detail|detailed\s+(?:report|analysis|breakdown)|thorough\s+guide|complete\s+step-by-step)\b/i;

const ATTACHMENT_REFERENCE_PATTERN =
  /\b(attach(?:ed|ment|ments)?|file|files|doc(?:ument)?|pdf|csv|xlsx|json|image|screenshot|upload(?:ed)?|spreadsheet|spec)\b/i;

const CODE_TASK_VERB_PATTERN =
  /\b(build|implement|refactor|fix|create|add|write|migrate|update|debug)\b/i;

const CODE_DOMAIN_PATTERN =
  /\b(api|endpoint|component|function|module|schema|script|dashboard|feature|bug|service|route|hook|modal|query|sql|test|database|auth|pipeline)\b/i;

const ACCEPTANCE_CRITERIA_PATTERN =
  /\b(test|tests|unit\s+test|verify|verification|accept(?:ance)?|criteria|edge\s+case|format|output|return|constraint|must|should\s+not|error\s+handling|types?)\b/i;

const CONCRETE_OUTPUT_PATTERN =
  /\b(table|json|markdown|bullet|bullets|checklist|summary|email|diff|code|script|sql|diagram|plan|outline|list|csv)\b/i;

function sanitizeAttachmentLabel(rawName: string): string {
  const normalized = rawName.replace(/[\r\n\t\0]+/g, " ").replace(/\\/g, "/");
  const base = normalized.split("/").filter(Boolean).pop() ?? normalized;
  return base.trim().slice(0, 80) || "attached file";
}

function referencesAnyAttachment(draft: string, attachmentNames: readonly string[]): boolean {
  if (ATTACHMENT_REFERENCE_PATTERN.test(draft)) return true;
  const lowerDraft = draft.toLowerCase();
  return attachmentNames.some((rawName) => {
    const clean = sanitizeAttachmentLabel(rawName).toLowerCase();
    if (!clean) return false;
    const stem = clean.replace(/\.[^.]+$/, "");
    return lowerDraft.includes(clean) || (stem.length >= 3 && lowerDraft.includes(stem));
  });
}

export function analyzeDraftPrompt(
  rawDraft: string,
  context: DraftLintContext = {}
): DraftLintResult {
  const trimmed = rawDraft.trim();
  if (!trimmed) {
    return { status: "empty", issues: [], quickFixes: [] };
  }

  const issues: DraftLintIssue[] = [];
  const quickFixes: DraftLintQuickFix[] = [];
  const words = trimmed.split(/\s+/).filter(Boolean);
  const attachmentNames = (context.attachmentNames ?? []).filter((name) => name.trim().length > 0);

  if (words.length < 4 && !CONCRETE_OUTPUT_PATTERN.test(trimmed)) {
    issues.push({
      code: "underspecified",
      message: "Draft is very short and does not specify the target output format.",
    });
    quickFixes.push({
      id: "specify-output-format",
      code: "underspecified",
      label: "Specify output format",
      summary: "Clarify expected structure and constraints.",
      appendText: "Output format: concise structured checklist with clear next steps.",
    });
  }

  if (BREVITY_PATTERN.test(trimmed) && EXHAUSTIVE_PATTERN.test(trimmed)) {
    issues.push({
      code: "conflicting_directives",
      message: "Draft asks for both a brief summary and an exhaustive deep dive.",
    });
    quickFixes.push({
      id: "resolve-length-conflict",
      code: "conflicting_directives",
      label: "Resolve length conflict",
      summary: "Ask for a short summary first, then structured details.",
      appendText: "Lead with a 3-bullet executive summary, followed by concise supporting details.",
    });
  }

  if (attachmentNames.length > 0 && !referencesAnyAttachment(trimmed, attachmentNames)) {
    const primaryName = sanitizeAttachmentLabel(attachmentNames[0]);
    issues.push({
      code: "unreferenced_attachment",
      message: `Attached file (${primaryName}) is not referenced in the prompt.`,
    });
    quickFixes.push({
      id: "reference-attachment",
      code: "unreferenced_attachment",
      label: "Reference attached file",
      summary: `Ground the answer in ${primaryName}.`,
      appendText: `Use the attached file \`${primaryName}\` as primary context.`,
    });
  }

  if (
    words.length >= 4 &&
    CODE_TASK_VERB_PATTERN.test(trimmed) &&
    CODE_DOMAIN_PATTERN.test(trimmed) &&
    !ACCEPTANCE_CRITERIA_PATTERN.test(trimmed)
  ) {
    issues.push({
      code: "missing_acceptance_criteria",
      message: "Engineering prompt has no verification or acceptance criteria.",
    });
    quickFixes.push({
      id: "add-acceptance-criteria",
      code: "missing_acceptance_criteria",
      label: "Add acceptance criteria",
      summary: "Include edge cases and verification checks.",
      appendText: "Include edge-case handling and deterministic verification tests.",
    });
  }

  return {
    status: issues.length > 0 ? "needs_clarity" : "ready",
    issues,
    quickFixes: quickFixes.slice(0, MAX_LINT_FIXES),
  };
}

export function applyDraftLintQuickFix(draft: string, fix: DraftLintQuickFix): string {
  const trimmed = draft.trimEnd();
  if (!trimmed) return fix.appendText;
  if (trimmed.includes(fix.appendText)) return draft;
  return `${trimmed}\n\n${fix.appendText}`;
}
