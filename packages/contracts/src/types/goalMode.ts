/**
 * Durable thread-scoped `/goal` lifecycle state modeled after OpenAI Codex.
 *
 * Authority boundary:
 * - User owns creating, editing, pausing, resuming, and clearing a goal.
 * - Model may only report status updates (`complete` / `blocked`) with a short note.
 */
export type GoalStatus = "active" | "paused" | "complete" | "blocked" | "budget_limited";

export interface GoalState {
  id: string;
  objective: string;
  status: GoalStatus;
  turnsUsed: number;
  tokensUsed: number;
  /** Optional token budget for the goal; defaults to DEFAULT_GOAL_BUDGET_TOKENS on creation. */
  budgetTokens?: number | undefined;
  /** Short evidence or blocker note reported on the latest status update. */
  lastNote?: string | undefined;
  createdAt: number;
  updatedAt: number;
}

export type GoalCommand =
  | { kind: "status" }
  | { kind: "pause" }
  | { kind: "resume" }
  | { kind: "clear" }
  | { kind: "edit"; objective: string }
  | { kind: "set"; objective: string }
  | { kind: "open_composer" };

export const DEFAULT_GOAL_BUDGET_TOKENS = 250_000;
export const MAX_GOAL_OBJECTIVE_CHARS = 2_000;
export const MAX_GOAL_NOTE_CHARS = 500;
