import { z } from "zod";
import {
  DEFAULT_GOAL_BUDGET_TOKENS,
  MAX_GOAL_NOTE_CHARS,
  MAX_GOAL_OBJECTIVE_CHARS,
} from "../types/goalMode.js";

export const GoalStatusSchema = z.enum([
  "active",
  "paused",
  "complete",
  "blocked",
  "budget_limited",
]);

export const GoalStateSchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    objective: z.string().trim().min(1).max(MAX_GOAL_OBJECTIVE_CHARS),
    status: GoalStatusSchema,
    turnsUsed: z.number().int().min(0).max(10_000).default(0),
    tokensUsed: z.number().int().min(0).max(100_000_000).default(0),
    budgetTokens: z
      .number()
      .int()
      .min(1_000)
      .max(10_000_000)
      .default(DEFAULT_GOAL_BUDGET_TOKENS)
      .optional(),
    lastNote: z.string().trim().max(MAX_GOAL_NOTE_CHARS).optional(),
    createdAt: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative(),
  })
  .strict();

export type ParsedGoalState = z.infer<typeof GoalStateSchema>;
