import {
  DEFAULT_GOAL_BUDGET_TOKENS,
  MAX_GOAL_NOTE_CHARS,
  MAX_GOAL_OBJECTIVE_CHARS,
  type GoalCommand,
  type GoalState,
} from "../types/goalMode.js";

const LEGACY_GOAL_PREFIX_RE =
  /^Run autonomously and verify each step until this goal is completely finished:\s*/i;

/**
 * Parses a Codex-style `/goal` slash command:
 * - `/goal` or `/goal status` -> inspect status (or open composer drafting when no goal exists)
 * - `/goal pause` -> pause active goal
 * - `/goal resume` -> resume paused/blocked/budget_limited goal
 * - `/goal clear` -> remove thread goal
 * - `/goal edit <text>` -> update objective text
 * - `/goal <objective>` -> set or replace thread goal
 *
 * Returns null when the input is not a `/goal` command.
 */
export function parseGoalCommand(input: string): GoalCommand | null {
  const trimmed = input.trim();
  const match = /^\/goal(?:\s+([\s\S]*))?$/i.exec(trimmed);
  if (!match) return null;

  const rest = (match[1] ?? "").trim();
  if (!rest || /^status$/i.test(rest)) return { kind: "status" };
  if (/^pause$/i.test(rest)) return { kind: "pause" };
  if (/^resume$/i.test(rest)) return { kind: "resume" };
  if (/^clear$/i.test(rest)) return { kind: "clear" };

  const editMatch = /^edit(?:\s+([\s\S]*))?$/i.exec(rest);
  if (editMatch) {
    const objective = (editMatch[1] ?? "").trim().slice(0, MAX_GOAL_OBJECTIVE_CHARS);
    return objective ? { kind: "edit", objective } : { kind: "open_composer" };
  }

  return { kind: "set", objective: rest.slice(0, MAX_GOAL_OBJECTIVE_CHARS) };
}

/** Strips legacy boilerplate goal prefix if present so chat bubbles stay clean. */
export function stripLegacyGoalPrefix(text: string): string {
  return text.replace(LEGACY_GOAL_PREFIX_RE, "").trim();
}

export function createGoalState(
  objective: string,
  now = Date.now(),
  id = `goal_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`
): GoalState {
  const cleanObjective = objective.trim().slice(0, MAX_GOAL_OBJECTIVE_CHARS);
  return {
    id,
    objective: cleanObjective,
    status: "active",
    turnsUsed: 0,
    tokensUsed: 0,
    budgetTokens: DEFAULT_GOAL_BUDGET_TOKENS,
    createdAt: now,
    updatedAt: now,
  };
}

export function formatGoalTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return "0";
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(tokens >= 10_000 ? 0 : 1)}k`;
  return String(Math.round(tokens));
}

export interface ParsedGoalStatusMarker {
  cleanText: string;
  reportedStatus?: "complete" | "blocked";
  note?: string;
}

const GOAL_STATUS_MARKER_RE = /\n?\[\[GOAL_(COMPLETE|BLOCKED)(?::\s*([^\]]*))?\]\]\s*$/i;

/**
 * Strips a trailing structured `[[GOAL_COMPLETE: evidence]]` or `[[GOAL_BLOCKED: reason]]`
 * marker emitted by the model and extracts its status update. Never mutates objective or clears.
 */
export function extractGoalStatusMarker(text: string): ParsedGoalStatusMarker {
  const match = GOAL_STATUS_MARKER_RE.exec(text);
  if (!match) return { cleanText: text };
  const rawKind = (match[1] ?? "").toLowerCase();
  const reportedStatus = rawKind === "complete" ? "complete" : "blocked";
  const note = (match[2] ?? "").trim().slice(0, MAX_GOAL_NOTE_CHARS);
  const cleanText = text.slice(0, match.index).trimEnd();
  return {
    cleanText,
    reportedStatus,
    ...(note ? { note } : {}),
  };
}

export function advanceGoalAfterTurn(
  goal: GoalState,
  deltaTokens: number,
  options?: {
    reportedStatus?: "complete" | "blocked" | undefined;
    note?: string | undefined;
    now?: number | undefined;
  }
): GoalState {
  const safeDelta = Number.isFinite(deltaTokens) && deltaTokens > 0 ? Math.round(deltaTokens) : 0;
  const nextTokens = goal.tokensUsed + safeDelta;
  const nextTurns = goal.turnsUsed + 1;
  const budget = goal.budgetTokens ?? DEFAULT_GOAL_BUDGET_TOKENS;
  const now = options?.now ?? Date.now();

  let nextStatus = goal.status;
  if (options?.reportedStatus === "complete") {
    nextStatus = "complete";
  } else if (options?.reportedStatus === "blocked") {
    nextStatus = "blocked";
  } else if (goal.status === "active" && nextTokens >= budget) {
    nextStatus = "budget_limited";
  }

  return {
    ...goal,
    status: nextStatus,
    turnsUsed: nextTurns,
    tokensUsed: nextTokens,
    ...(options?.note ? { lastNote: options.note.slice(0, MAX_GOAL_NOTE_CHARS) } : {}),
    updatedAt: now,
  };
}
