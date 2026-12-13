import type { NextFunction, Request, Response } from "express";
import type {
  ImportScheduledTasksRequest,
  ScheduledTaskInput,
  UpdateScheduledTaskRequest,
} from "@charan-interiors/contracts";
import { ScheduledTaskService } from "../application/scheduledTaskService.js";
import {
  InvalidBaseUrlError,
  normalizeBaseUrl,
  sanitizeApiKey,
} from "../../../platform/config/index.js";
import { redactSecretsString } from "../../../platform/observability/logger.js";
import { CredentialDecryptionError } from "../../credentials/application/credentialVault.js";

const scheduledTasks = new ScheduledTaskService();
/**
 * Scheduled tasks run unattended with the owner's vault credentials, so every route needs a
 * verified principal in every environment; there is no shared anonymous task bucket.
 */
function getUserId(req: Request, res: Response): string | null {
  const uid = req.principal?.uid;
  if (!uid) {
    res.status(401).json({ error: "Sign in to manage scheduled tasks.", requestId: req.id });
    return null;
  }
  return uid;
}

function handleKnownRequestError(error: unknown, req: Request, res: Response, next: NextFunction) {
  if (
    error instanceof InvalidBaseUrlError ||
    (error instanceof Error && error.message.startsWith("UNKNOWN_MODEL:"))
  ) {
    res.status(400).json({ error: redactSecretsString(error.message), requestId: req.id });
    return;
  }
  next(error);
}

function extractHeaderCredential(req: Request): {
  headerApiKey: string | undefined;
  headerBaseUrl: string | undefined;
} {
  const rawKey = Array.isArray(req.headers["x-provider-key"])
    ? req.headers["x-provider-key"][0]
    : req.headers["x-provider-key"];
  const headerApiKey = sanitizeApiKey(rawKey);

  const rawUrl = Array.isArray(req.headers["x-provider-base-url"])
    ? req.headers["x-provider-base-url"][0]
    : req.headers["x-provider-base-url"];
  const headerBaseUrl =
    typeof rawUrl === "string" && rawUrl.trim().length > 0 ? normalizeBaseUrl(rawUrl) : undefined;

  return { headerApiKey, headerBaseUrl };
}

export async function listScheduledTasks(req: Request, res: Response): Promise<void> {
  const userId = getUserId(req, res);
  if (!userId) return;
  res.json({ tasks: await scheduledTasks.list(userId) });
}

export async function createScheduledTask(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const userId = getUserId(req, res);
  if (!userId) return;
  try {
    const { headerBaseUrl } = extractHeaderCredential(req);
    const task = await scheduledTasks.create(userId, req.body as ScheduledTaskInput, headerBaseUrl);
    res.status(201).json({ task });
  } catch (error) {
    handleKnownRequestError(error, req, res, next);
  }
}

export async function updateScheduledTask(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const userId = getUserId(req, res);
  if (!userId) return;
  try {
    const { headerBaseUrl } = extractHeaderCredential(req);
    const task = await scheduledTasks.update(
      userId,
      req.params["id"]!,
      req.body as UpdateScheduledTaskRequest,
      headerBaseUrl
    );
    if (!task) {
      res.status(404).json({ error: "Scheduled task not found.", requestId: req.id });
      return;
    }
    res.json({ task });
  } catch (error) {
    handleKnownRequestError(error, req, res, next);
  }
}

export async function deleteScheduledTask(req: Request, res: Response): Promise<void> {
  const userId = getUserId(req, res);
  if (!userId) return;
  if (!(await scheduledTasks.delete(userId, req.params["id"]!))) {
    res.status(404).json({ error: "Scheduled task not found.", requestId: req.id });
    return;
  }
  res.status(204).end();
}

export async function importScheduledTasks(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const userId = getUserId(req, res);
  if (!userId) return;
  try {
    res.json(await scheduledTasks.import(userId, req.body as ImportScheduledTasksRequest));
  } catch (error) {
    handleKnownRequestError(error, req, res, next);
  }
}

export async function queueScheduledTaskRun(req: Request, res: Response): Promise<void> {
  const userId = getUserId(req, res);
  if (!userId) return;
  try {
    const { headerApiKey, headerBaseUrl } = extractHeaderCredential(req);
    const run = await scheduledTasks.runNow(
      userId,
      req.params["id"]!,
      headerApiKey || headerBaseUrl
        ? {
            ...(headerApiKey ? { apiKey: headerApiKey } : {}),
            ...(headerBaseUrl ? { baseUrl: headerBaseUrl } : {}),
          }
        : undefined
    );
    if (!run) {
      res.status(404).json({ error: "Scheduled task not found.", requestId: req.id });
      return;
    }
    // Instantly trigger execution in the background so the user gets near-immediate results
    void scheduledTasks.executeNext().catch(() => {});
    res.status(202).json({ run });
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : "Scheduled task execution failed.";
    if (error instanceof CredentialDecryptionError) {
      res.status(500).json({
        error: "The saved provider key could not be opened. Re-enter it in Customize → Providers.",
        code: "PROVIDER_CREDENTIAL_UNAVAILABLE",
        requestId: req.id,
      });
      return;
    }
    const safeMessage = redactSecretsString(rawMessage);
    if (safeMessage.startsWith("MISSING_API_KEY:")) {
      res.status(401).json({ error: safeMessage, requestId: req.id });
      return;
    }
    res.status(400).json({ error: safeMessage, requestId: req.id });
  }
}

export async function getScheduledTaskRun(req: Request, res: Response): Promise<void> {
  const userId = getUserId(req, res);
  if (!userId) return;
  const run = await scheduledTasks.getRun(userId, req.params["runId"]!);
  if (!run) {
    res.status(404).json({ error: "Scheduled task run not found.", requestId: req.id });
    return;
  }
  res.json({ run });
}

export async function listScheduledTaskRuns(req: Request, res: Response): Promise<void> {
  const userId = getUserId(req, res);
  if (!userId) return;
  const runs = await scheduledTasks.listRuns(userId, req.params["id"]!);
  if (!runs) {
    res.status(404).json({ error: "Scheduled task not found.", requestId: req.id });
    return;
  }
  res.json({ runs });
}

export { scheduledTasks as scheduledTaskService };
