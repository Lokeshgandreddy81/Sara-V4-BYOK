import { randomBytes } from "node:crypto";
import { redactSecretsString } from "./logger.js";
import { scrubTelemetryValue } from "./secretScrubber.js";
import { trackPendingTelemetry } from "./serverlessFlush.js";

export interface ParsedSentryDsn {
  envelopeUrl: string;
  publicKey: string;
  projectId: string;
  host: string;
}

export interface ServerErrorReportContext {
  requestId?: string | undefined;
  method?: string | undefined;
  url?: string | undefined;
  statusCode?: number | undefined;
  environment?: string | undefined;
  release?: string | undefined;
  tags?: Record<string, string> | undefined;
}

const SENTRY_EXPORT_TIMEOUT_MS = 2_500;

/**
 * Parses a standard Sentry DSN (`https://<publicKey>@<host>/<projectId>`)
 * into an Envelope API endpoint. Returns `null` if unset or malformed.
 */
export function parseSentryDsn(rawDsn: string | undefined): ParsedSentryDsn | null {
  const trimmed = rawDsn?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const publicKey = parsed.username.trim();
    const pathSegments = parsed.pathname.split("/").filter(Boolean);
    const projectId = pathSegments.at(-1)?.trim() ?? "";
    if (!publicKey || !projectId || !/^\d+$/.test(projectId)) return null;
    const basePath = pathSegments.slice(0, -1).join("/");
    const prefix = basePath ? `/${basePath}` : "";
    return {
      envelopeUrl: `${parsed.protocol}//${parsed.host}${prefix}/api/${projectId}/envelope/`,
      publicKey,
      projectId,
      host: parsed.host,
    };
  } catch {
    return null;
  }
}

/**
 * Builds a Sentry Envelope payload (header + item header + event JSON) with all secrets
 * redacted and zero raw prompt/body PII.
 */
export function buildSentryEnvelope(
  err: unknown,
  dsn: ParsedSentryDsn,
  context: ServerErrorReportContext = {}
): { eventId: string; body: string; authHeader: string } {
  const eventId = randomBytes(16).toString("hex");
  const nowIso = new Date().toISOString();
  const errorName = err instanceof Error && err.name ? err.name : "ServerError";
  const rawMessage = err instanceof Error ? err.message : String(err ?? "Unknown server error");
  const safeMessage = redactSecretsString(rawMessage).slice(0, 1_000);
  const safeStack =
    err instanceof Error && typeof err.stack === "string"
      ? redactSecretsString(err.stack).slice(0, 4_000)
      : undefined;

  const eventPayload = scrubTelemetryValue({
    event_id: eventId,
    timestamp: nowIso,
    level: "error",
    platform: "node",
    environment:
      context.environment?.trim() ||
      process.env["SENTRY_ENVIRONMENT"]?.trim() ||
      process.env["NODE_ENV"]?.trim() ||
      "production",
    ...(context.release?.trim() || process.env["SENTRY_RELEASE"]?.trim()
      ? { release: context.release?.trim() || process.env["SENTRY_RELEASE"]?.trim() }
      : {}),
    exception: {
      values: [
        {
          type: errorName,
          value: safeMessage,
        },
      ],
    },
    tags: {
      service: "sara-v4-backend",
      ...(context.requestId ? { request_id: context.requestId } : {}),
      ...(context.method ? { http_method: context.method } : {}),
      ...(typeof context.statusCode === "number"
        ? { http_status: String(context.statusCode) }
        : {}),
      ...(context.tags ?? {}),
    },
    extra: {
      ...(context.url ? { url: context.url } : {}),
      ...(safeStack ? { stack: safeStack } : {}),
    },
  });

  const envelopeHeader = JSON.stringify({
    event_id: eventId,
    sent_at: nowIso,
    dsn: `https://${dsn.publicKey}@${dsn.host}/${dsn.projectId}`,
  });
  const itemHeader = JSON.stringify({ type: "event", content_type: "application/json" });
  const body = `${envelopeHeader}\n${itemHeader}\n${JSON.stringify(eventPayload)}`;
  const authHeader = `Sentry sentry_version=7, sentry_key=${dsn.publicKey}, sentry_client=sara-v4-error-reporter/1.0`;
  return { eventId, body, authHeader };
}

/**
 * Fire-and-forget server error reporter. Zero-overhead no-op when `SENTRY_DSN` is unset.
 */
export function reportServerError(
  err: unknown,
  context: ServerErrorReportContext = {},
  options?: { dsn?: string; fetchImpl?: typeof fetch }
): string | null {
  const parsed = parseSentryDsn(options?.dsn ?? process.env["SENTRY_DSN"]);
  if (!parsed) return null;
  const { eventId, body, authHeader } = buildSentryEnvelope(err, parsed, context);
  const doFetch = options?.fetchImpl ?? fetch;
  const pending = doFetch(parsed.envelopeUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-sentry-envelope",
      "X-Sentry-Auth": authHeader,
    },
    body,
    signal: AbortSignal.timeout(SENTRY_EXPORT_TIMEOUT_MS),
  }).catch(() => {
    // Error reporting must never crash or block request handling.
  });
  trackPendingTelemetry(pending);
  return eventId;
}
