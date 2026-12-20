import type { Request, Response, NextFunction } from "express";
import { AppError } from "../../errors/errors.js";
import { logger, redactSecretsString } from "../../observability/logger.js";
import { reportServerError } from "../../observability/errorReporter.js";
import { sanitizeLogUrl } from "./requestLogger.js";

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const requestId = req.id ?? "unknown";
  const safeUrl = sanitizeLogUrl(req.originalUrl || req.url);

  if (err instanceof AppError) {
    const safeAppMessage = redactSecretsString(err.message);
    logger.warn({
      requestId,
      statusCode: err.statusCode,
      errorType: err.name,
      failureCategory: err.statusCode < 500 ? "client_error" : "server_error",
    });
    if (err.statusCode >= 500) {
      reportServerError(err, {
        requestId,
        method: req.method,
        url: safeUrl,
        statusCode: err.statusCode,
      });
    }
    res.status(err.statusCode).json({
      error: safeAppMessage,
      requestId,
      statusCode: err.statusCode,
    });
    return;
  }

  const statusCode =
    typeof (err as { status?: number })?.status === "number"
      ? (err as { status: number }).status
      : 500;
  const safeMessage = redactSecretsString(
    err instanceof Error ? err.message : "Internal Server Error"
  );

  logger.error({
    requestId,
    url: safeUrl,
    method: req.method,
    errorType: err instanceof Error ? err.name : "UnknownError",
    errorMessage: safeMessage,
    statusCode,
    failureCategory: statusCode < 500 ? "client_error" : "server_error",
  });

  if (statusCode >= 500) {
    reportServerError(err, {
      requestId,
      method: req.method,
      url: safeUrl,
      statusCode,
    });
  }

  // Never return raw 500 errors to client responses to prevent internal or upstream secret leakage
  const clientMessage = statusCode >= 500 ? "Internal Server Error" : safeMessage;

  res.status(statusCode).json({
    error: clientMessage,
    requestId,
    statusCode,
  });
}
