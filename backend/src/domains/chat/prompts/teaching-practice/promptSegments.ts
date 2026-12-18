import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RICH_CODE_BLOCK_INSTRUCTIONS, type PromptAgent } from "@charan-interiors/contracts";

/**
 * Pure prompt-segment grammar + loader mirroring learnharness
 * (`src/core/prompt-segments.ts` and `src/agent/prompt-segments.ts`).
 *
 * Path grammar:
 * - "system-prompt.md" (shared teaching base — composed for prober & teacher, NEVER practice)
 * - "prober/<fragment>", "teacher/<fragment>", "practice/<fragment>", "diagnoser/<fragment>",
 *   "shared/<fragment>"
 *   where <fragment> is numeric-prefixed + .md (e.g. 20-teaching.md).
 */
export const FRAGMENT_RE = /^\d+-[\w.-]+\.md$/;

export const SAVED_SESSION_EVIDENCE_FILE = "18-saved-session-evidence.md";
export const SAVED_SESSION_EVIDENCE_SEGMENT = `shared/${SAVED_SESSION_EVIDENCE_FILE}`;

/**
 * Curated shared fragments composed by the PRACTICE agent (matches
 * learnharness/src/agent/prompt-segments.ts PRACTICE_SHARED_FRAGMENTS verbatim).
 * Teaching base (`system-prompt.md`) and question/confidence/learner-file
 * mechanics stay strictly excluded from practice.
 */
export const PRACTICE_SHARED_FRAGMENTS: readonly string[] = [
  "10-voice.md",
  "15-accuracy.md",
  "16-mental-model.md",
  "17-learning-evidence.md",
  SAVED_SESSION_EVIDENCE_FILE,
  "35-side-conversations.md",
  "40-formatting.md",
] as const;

export interface PromptSegmentSource {
  path: string;
  shared: boolean;
  file: string;
}

export interface PromptSegmentInfo {
  path: string;
  sourceText: string;
  overrideText: string | null;
  enabled: boolean;
  shared: boolean;
}

export interface ComposeTeachingPracticePromptOptions {
  overrides?: Record<string, string> | undefined;
  switches?: Record<string, boolean> | undefined;
  hasSessionMemory?: boolean | undefined;
  topic?: string | undefined;
  promptsDir?: string | undefined;
  /** Add the rendered notation blocks (smiles, abc) Sara can draw in replies. */
  notationBlocks?: boolean | undefined;
}

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

function resolveDefaultPromptsDir(): string {
  const candidates = [
    MODULE_DIR,
    path.resolve(MODULE_DIR, "../src/domains/chat/prompts/teaching-practice"),
    path.resolve(process.cwd(), "backend/src/domains/chat/prompts/teaching-practice"),
    path.resolve(process.cwd(), "src/domains/chat/prompts/teaching-practice"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "system-prompt.md"))) {
      return candidate;
    }
  }
  return MODULE_DIR;
}

/**
 * Validate a segment path against the mirror-layout rules:
 * POSIX-relative, no traversal, no nesting, numeric-prefixed .md or "system-prompt.md".
 */
export function isValidSegmentPath(segmentPath: string): boolean {
  if (segmentPath === "system-prompt.md") return true;
  const match = /^(prober|teacher|practice|diagnoser|shared)\/([\w.-]+\.md)$/.exec(segmentPath);
  if (!match || match[2] === undefined) return false;
  return FRAGMENT_RE.test(match[2]);
}

/**
 * List source segments for one agent in deterministic composition order:
 * - prober / teacher / diagnoser: system-prompt.md -> <agent>/*.md (sorted) -> shared/*.md (sorted)
 * - practice: NO system-prompt.md -> practice/*.md (sorted) -> allowlisted shared/*.md (sorted)
 */
export function listSourceSegments(
  agent: PromptAgent,
  promptsDir = resolveDefaultPromptsDir()
): PromptSegmentSource[] {
  const segments: PromptSegmentSource[] =
    agent === "practice"
      ? []
      : [
          {
            path: "system-prompt.md",
            shared: true,
            file: path.join(promptsDir, "system-prompt.md"),
          },
        ];

  const agentDir = path.join(promptsDir, agent);
  if (fs.existsSync(agentDir)) {
    const fragments = fs
      .readdirSync(agentDir)
      .filter((filename) => FRAGMENT_RE.test(filename))
      .sort();
    for (const filename of fragments) {
      segments.push({
        path: `${agent}/${filename}`,
        shared: false,
        file: path.join(agentDir, filename),
      });
    }
  }

  const sharedDir = path.join(promptsDir, "shared");
  if (fs.existsSync(sharedDir)) {
    const allow = agent === "practice" ? PRACTICE_SHARED_FRAGMENTS : null;
    const sharedFragments = fs
      .readdirSync(sharedDir)
      .filter(
        (filename) => FRAGMENT_RE.test(filename) && (allow === null || allow.includes(filename))
      )
      .sort();
    for (const filename of sharedFragments) {
      segments.push({
        path: `shared/${filename}`,
        shared: true,
        file: path.join(sharedDir, filename),
      });
    }
  }

  return segments;
}

/**
 * Return the effective segment view for one agent with optional override map & switches.
 * `enabled` is true only when `switches[segment.path] === true` AND an override string is present.
 */
export function effectivePromptSegments(
  agent: PromptAgent,
  options?: {
    overrides?: Record<string, string> | undefined;
    switches?: Record<string, boolean> | undefined;
    promptsDir?: string | undefined;
  }
): PromptSegmentInfo[] {
  const switches = options?.switches ?? {};
  const overrides = options?.overrides ?? {};
  return listSourceSegments(agent, options?.promptsDir).map((segment) => {
    let sourceText = "";
    try {
      sourceText = fs.readFileSync(segment.file, "utf-8");
    } catch {
      sourceText = "";
    }
    const rawOverride = isValidSegmentPath(segment.path) ? overrides[segment.path] : undefined;
    const overrideText = typeof rawOverride === "string" ? rawOverride : null;
    return {
      path: segment.path,
      sourceText,
      overrideText,
      enabled: switches[segment.path] === true && overrideText !== null,
      shared: segment.shared,
    };
  });
}

/**
 * Return every known segment path across all three agents, sorted lexicographically.
 */
export function allSegmentPaths(promptsDir?: string): string[] {
  const paths = new Set<string>();
  for (const agent of ["prober", "teacher", "practice", "diagnoser"] as const) {
    for (const segment of listSourceSegments(agent, promptsDir)) {
      paths.add(segment.path);
    }
  }
  return [...paths].sort();
}

/**
 * Compose the full system prompt for `prober`, `teacher`, or `practice` in
 * deterministic discovery order, trimming each segment, filtering empty segments,
 * gating `shared/18-saved-session-evidence.md` on `hasSessionMemory`, and
 * joining with `\n\n---\n\n`.
 */
export function composeTeachingPracticePrompt(
  agent: PromptAgent,
  options: ComposeTeachingPracticePromptOptions = {}
): string {
  const hasSessionMemory = options.hasSessionMemory === true;
  const segments = effectivePromptSegments(agent, {
    overrides: options.overrides,
    switches: options.switches,
    promptsDir: options.promptsDir,
  });

  const parts = segments
    .filter((segment) => hasSessionMemory || segment.path !== SAVED_SESSION_EVIDENCE_SEGMENT)
    .map((segment) =>
      segment.enabled && segment.overrideText !== null ? segment.overrideText : segment.sourceText
    )
    .map((text) => text.trim())
    .filter((text) => text.length > 0);

  // The rendered notation families (LearnHarness rich code blocks). TikZ is not
  // rendered in Sara yet, so the model is not told to use it.
  if (options.notationBlocks) {
    parts.push(
      [
        "# Notation blocks",
        RICH_CODE_BLOCK_INSTRUCTIONS.chemicalStructures,
        RICH_CODE_BLOCK_INSTRUCTIONS.musicalNotation,
      ].join("\n\n")
    );
  }

  const trimmedTopic = options.topic?.trim();
  if (trimmedTopic) {
    parts.push(`# Session Topic\n\nFocus this session on: ${trimmedTopic}`);
  }

  return parts.join("\n\n---\n\n");
}
