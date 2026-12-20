import crypto from "node:crypto";
import { Router, type Request, type Response, type NextFunction } from "express";
import { asyncHandler } from "../http/middleware/asyncHandler.js";
import { ScheduledTaskService } from "../../domains/scheduled/application/scheduledTaskService.js";
import { cleanupAbandonedUploads } from "../storage/supabaseStorage.js";
import { logEvent } from "../observability/logger.js";
import { ConversationRepository } from "../../domains/conversations/repositories/conversationRepository.js";

export function requireCronSecret(req: Request, res: Response, next: NextFunction): void {
  const expectedSecret = process.env["CRON_SECRET"]?.trim();
  if (!expectedSecret) {
    res.status(401).json({ error: "Unauthorized: CRON_SECRET is not configured." });
    return;
  }

  let providedSecret: string | undefined;
  const authHeader = req.headers["authorization"];
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    providedSecret = authHeader.slice("Bearer ".length).trim();
  }
  if (!providedSecret && typeof req.headers["x-cron-secret"] === "string") {
    providedSecret = (req.headers["x-cron-secret"] as string).trim();
  }

  if (!providedSecret) {
    res.status(401).json({ error: "Unauthorized: Missing cron secret." });
    return;
  }

  const expectedBuffer = Buffer.from(expectedSecret);
  const providedBuffer = Buffer.from(providedSecret);

  const expectedHash = crypto.createHash("sha256").update(expectedBuffer).digest();
  const providedHash = crypto.createHash("sha256").update(providedBuffer).digest();

  const isMatch =
    crypto.timingSafeEqual(expectedHash, providedHash) &&
    expectedBuffer.length === providedBuffer.length;

  if (!isMatch) {
    res.status(401).json({ error: "Unauthorized: Invalid cron secret." });
    return;
  }

  next();
}

export async function handleScheduledTasksCron(_req: Request, res: Response): Promise<void> {
  const service = new ScheduledTaskService();
  const maxTasksEnv = process.env["CRON_MAX_TASKS"]?.trim();
  const maxTasks = maxTasksEnv ? Math.max(1, parseInt(maxTasksEnv, 10) || 10) : 10;
  const timeBudgetMs = 25_000; // 25s budget ensures clean return before serverless/proxy timeouts
  const startTime = Date.now();

  let executedCount = 0;
  while (executedCount < maxTasks) {
    const elapsed = Date.now() - startTime;
    const remainingMs = timeBudgetMs - elapsed;
    if (remainingMs <= 3_000) {
      break;
    }
    const hasMore = await service.executeNext(Date.now(), remainingMs - 2_000);
    if (!hasMore) {
      break;
    }
    executedCount += 1;
  }

  const durationMs = Date.now() - startTime;
  logEvent("Cron scheduled-tasks tick completed", {
    tasksProcessed: executedCount,
    durationMs,
    maxTasks,
  });

  res.status(200).json({
    status: "ok",
    tasksProcessed: executedCount,
    executed: executedCount > 0,
    durationMs,
    timestamp: new Date().toISOString(),
  });
}

export async function handleUploadCleanupCron(_req: Request, res: Response): Promise<void> {
  let deleted = 0;
  try {
    deleted = await cleanupAbandonedUploads({
      olderThanMs: 24 * 60 * 60 * 1000,
      maxDeletes: 1000,
      preservedPaths: await new ConversationRepository().getReferencedUploadPaths(),
    });
  } catch (error) {
    logEvent("Cron upload cleanup warning", {
      errorType: error instanceof Error ? error.name : "UnknownError",
      message: error instanceof Error ? error.message : String(error),
    });
  }
  res.status(200).json({
    status: "ok",
    deleted,
    timestamp: new Date().toISOString(),
  });
}

export const cronRouter = Router();

cronRouter.use(requireCronSecret);

cronRouter.get("/scheduled-tasks", asyncHandler(handleScheduledTasksCron));
cronRouter.post("/scheduled-tasks", asyncHandler(handleScheduledTasksCron));

cronRouter.get("/upload-cleanup", asyncHandler(handleUploadCleanupCron));
cronRouter.post("/upload-cleanup", asyncHandler(handleUploadCleanupCron));
