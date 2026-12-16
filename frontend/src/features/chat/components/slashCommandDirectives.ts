export type SlashDirectiveId =
  "btw" | "goal" | "browser" | "grill-me" | "teamwork" | "learn" | "boost" | "review" | "diff";

export const SLASH_DIRECTIVE_IDS: readonly SlashDirectiveId[] = [
  "btw",
  "goal",
  "browser",
  "grill-me",
  "teamwork",
  "learn",
  "boost",
  "review",
  "diff",
] as const;

export interface SlashDirectivePromptResult {
  text: string;
  cursor: number;
  recommendedSwarmMode?: "auto" | "plan" | "swarm";
  recommendedReasoningBoost?: boolean;
  recommendedAutoApprove?: boolean;
}

const DIRECTIVE_PREFIXES: Record<Exclude<SlashDirectiveId, "btw">, string> = {
  goal: "Run autonomously and verify each step until this goal is completely finished:\n",
  browser: "Use web/browser tools to complete this task:\n",
  "grill-me":
    "Interview me with focused questions to align on requirements and edge cases before planning:\n",
  teamwork: "Coordinate a multi-agent team to divide and verify this task in parallel:\n",
  learn: "Save this correction or setup as reusable guidance for future tasks:\n",
  boost: "Think deeply, plan strategically, and rigorously verify every step before concluding:\n",
  review: "Review the recent changes for bugs, edge cases, security issues, and code quality:\n",
  diff: "Summarize and inspect all recent file changes and patches:\n",
};

const BTW_EMPTY_WRAPPER = "Quick side question (keep the main thread focused): ";
const BTW_PREFIX = "Quick side question (keep the main thread focused):\n";

function buildPrefixedPrompt(prefix: string, trimmedDraft: string): string {
  if (!trimmedDraft) {
    return prefix;
  }
  if (trimmedDraft.startsWith(prefix.trimEnd())) {
    return trimmedDraft;
  }
  return `${prefix}${trimmedDraft}`;
}

export function buildSlashDirectivePrompt(
  id: SlashDirectiveId,
  existingDraft: string
): SlashDirectivePromptResult {
  const trimmedDraft = existingDraft.trim();

  switch (id) {
    case "btw": {
      const text = trimmedDraft
        ? trimmedDraft.startsWith(BTW_PREFIX.trimEnd())
          ? trimmedDraft
          : `${BTW_PREFIX}${trimmedDraft}`
        : BTW_EMPTY_WRAPPER;
      return {
        text,
        cursor: text.length,
      };
    }

    case "goal": {
      const text = buildPrefixedPrompt(DIRECTIVE_PREFIXES.goal, trimmedDraft);
      return {
        text,
        cursor: text.length,
        recommendedSwarmMode: "auto",
        recommendedReasoningBoost: true,
        recommendedAutoApprove: true,
      };
    }

    case "browser": {
      const text = buildPrefixedPrompt(DIRECTIVE_PREFIXES.browser, trimmedDraft);
      return {
        text,
        cursor: text.length,
        recommendedSwarmMode: "auto",
      };
    }

    case "grill-me": {
      const text = buildPrefixedPrompt(DIRECTIVE_PREFIXES["grill-me"], trimmedDraft);
      return {
        text,
        cursor: text.length,
        recommendedSwarmMode: "plan",
      };
    }

    case "teamwork": {
      const text = buildPrefixedPrompt(DIRECTIVE_PREFIXES.teamwork, trimmedDraft);
      return {
        text,
        cursor: text.length,
        recommendedSwarmMode: "swarm",
      };
    }

    case "learn": {
      const text = buildPrefixedPrompt(DIRECTIVE_PREFIXES.learn, trimmedDraft);
      return {
        text,
        cursor: text.length,
      };
    }

    case "boost": {
      const text = buildPrefixedPrompt(DIRECTIVE_PREFIXES.boost, trimmedDraft);
      return {
        text,
        cursor: text.length,
        recommendedSwarmMode: "auto",
        recommendedReasoningBoost: true,
      };
    }

    case "review": {
      const text = buildPrefixedPrompt(DIRECTIVE_PREFIXES.review, trimmedDraft);
      return {
        text,
        cursor: text.length,
        recommendedSwarmMode: "plan",
      };
    }

    case "diff": {
      const text = buildPrefixedPrompt(DIRECTIVE_PREFIXES.diff, trimmedDraft);
      return {
        text,
        cursor: text.length,
        recommendedSwarmMode: "plan",
      };
    }
  }
}
