import { z } from "zod";

/**
 * Server-synced roadmap node progress (specs/roadmaps-fsrs-sync, T3).
 *
 * `status` is what the learner declared; it is never evidence of mastery (I9). The diagnosis
 * fields are written only by the server's /diagnose verdict path (I6, C3), so no client request
 * schema carries them.
 */
export const RoadmapNodeStatusSchema = z.enum(["todo", "in_progress", "completed", "skipped"]);
export type RoadmapNodeStatus = z.infer<typeof RoadmapNodeStatusSchema>;

export const RoadmapIdSchema = z.string().trim().min(1).max(200);
export const RoadmapNodeIdSchema = z.string().trim().min(1).max(300);

export const RoadmapNodeProgressSchema = z.object({
  nodeId: RoadmapNodeIdSchema,
  status: RoadmapNodeStatusSchema,
  updatedAt: z.number().int().nonnegative(),
  diagnosedAt: z.number().int().nonnegative().optional(),
  diagnosisGap: z.string().max(500).optional(),
  diagnosisNextStep: z.string().max(500).optional(),
});
export type RoadmapNodeProgress = z.infer<typeof RoadmapNodeProgressSchema>;

export const RoadmapProgressResponseSchema = z.object({
  roadmapId: RoadmapIdSchema,
  nodes: z.array(RoadmapNodeProgressSchema),
});
export type RoadmapProgressResponse = z.infer<typeof RoadmapProgressResponseSchema>;

/** PUT /chat/roadmaps/:roadmapId/nodes/:nodeId — status only; extra keys are rejected. */
export const SetRoadmapNodeStatusRequestSchema = z
  .object({
    status: RoadmapNodeStatusSchema,
    clientUpdatedAt: z.number().int().nonnegative().optional(),
  })
  .strict();
export type SetRoadmapNodeStatusRequest = z.infer<typeof SetRoadmapNodeStatusRequestSchema>;

export const SetRoadmapNodeStatusResponseSchema = z.object({
  result: z.enum(["applied", "stale"]),
  node: RoadmapNodeProgressSchema,
});
export type SetRoadmapNodeStatusResponse = z.infer<typeof SetRoadmapNodeStatusResponseSchema>;

export const MAX_ROADMAP_PROGRESS_IMPORT_ENTRIES = 5_000;

/** POST /chat/roadmaps/progress/import — one-time upload of this browser's saved statuses. */
export const ImportRoadmapProgressRequestSchema = z
  .object({
    entries: z
      .array(
        z
          .object({
            roadmapId: RoadmapIdSchema,
            nodeId: RoadmapNodeIdSchema,
            status: RoadmapNodeStatusSchema,
            clientUpdatedAt: z.number().int().nonnegative().optional(),
          })
          .strict()
      )
      .max(MAX_ROADMAP_PROGRESS_IMPORT_ENTRIES),
    /** Saved roadmaps this browser keeps local-only (chapter-PDF roadmaps): counted, never sent. */
    localOnlyRoadmapCount: z.number().int().nonnegative().max(100_000).optional(),
  })
  .strict();
export type ImportRoadmapProgressRequest = z.infer<typeof ImportRoadmapProgressRequestSchema>;

export const ImportRoadmapProgressResponseSchema = z.object({
  imported: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  rejected: z.number().int().nonnegative(),
});
export type ImportRoadmapProgressResponse = z.infer<typeof ImportRoadmapProgressResponseSchema>;
