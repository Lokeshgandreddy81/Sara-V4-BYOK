import type { NextFunction, Request, Response } from "express";

const pendingFlushes = new Set<Promise<unknown>>();

type WaitUntilFn = (promise: Promise<unknown>) => void;

let cachedWaitUntil: WaitUntilFn | null | undefined;

async function resolveVercelWaitUntil(): Promise<WaitUntilFn | null> {
  if (cachedWaitUntil !== undefined) return cachedWaitUntil;
  try {
    const modName = "@vercel/functions";
    const mod = (await import(modName)) as { waitUntil?: WaitUntilFn };
    cachedWaitUntil = typeof mod.waitUntil === "function" ? mod.waitUntil : null;
  } catch {
    cachedWaitUntil = null;
  }
  return cachedWaitUntil;
}

/**
 * Registers an in-flight telemetry/Sentry export promise so serverless
 * shutdown hooks can flush it before the container freezes.
 */
export function trackPendingTelemetry(promise: Promise<unknown>): void {
  pendingFlushes.add(promise);
  void promise.finally(() => {
    pendingFlushes.delete(promise);
  });
}

export async function flushPendingTelemetry(timeoutMs = 400): Promise<void> {
  if (pendingFlushes.size === 0) return;
  const snapshot = Array.from(pendingFlushes);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.allSettled(snapshot),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Express middleware that hooks both `finish` and `close` (including premature
 * SSE disconnects) to flush pending OTel/Sentry exports inside Vercel's
 * `waitUntil()` with a 400ms ceiling so telemetry is never dropped on freeze.
 */
export function serverlessTelemetryFlushMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  let flushed = false;
  const triggerFlush = () => {
    if (flushed) return;
    flushed = true;
    const flushPromise = flushPendingTelemetry(400);
    void resolveVercelWaitUntil().then((waitUntil) => {
      if (waitUntil) {
        waitUntil(flushPromise);
      }
    });
  };
  res.once("finish", triggerFlush);
  res.once("close", triggerFlush);
  next();
}
