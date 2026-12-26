import { redactSecretsString } from "../../../platform/observability/logger.js";

export type ProviderFailureCategory =
  | "authentication"
  | "rate_limit"
  | "timeout"
  | "cancelled"
  | "malformed_stream"
  | "network"
  | "provider_unavailable"
  | "invalid_request"
  | "unknown";

/**
 * The provider accepted the request and then went quiet for longer than Sara waits. Asking again
 * would only repeat the wait, so callers must not retry it.
 */
export class ProviderStalledError extends Error {
  readonly code = "ETIMEDOUT";

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ProviderStalledError";
  }
}

/** Longest `Retry-After` worth waiting for while the user watches; beyond it, fail at once. */
export const MAX_RETRY_AFTER_MS = 20_000;

/** An error response from a provider, with what the retry layer needs to decide what to do. */
export class ProviderHttpError extends Error {
  readonly status: number;
  readonly retryAfterMs: number | undefined;

  constructor(label: string, response: Response, body: string) {
    super(
      `${label} API error (${response.status}): ${redactSecretsString(body || response.statusText)}`
    );
    this.name = "ProviderHttpError";
    this.status = response.status;
    this.retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"));
  }
}

function parseRetryAfterMs(header: string | null): number | undefined {
  const value = header?.trim();
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return seconds >= 0 ? seconds * 1_000 : undefined;
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}

const TIMEOUT_CODES = new Set([
  "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);
const CONNECTION_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "EAI_AGAIN",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "ENOTFOUND",
  "EPIPE",
  "UND_ERR_SOCKET",
]);

/** Undici hides the real reason ("fetch failed", "terminated") in `cause`, so read the chain. */
function networkFailureKind(error: unknown): "timeout" | "network" | undefined {
  let cause: unknown = error;
  for (let depth = 0; depth < 4 && cause instanceof Error; depth += 1) {
    const code = (cause as Error & { code?: unknown }).code;
    if (typeof code === "string") {
      if (TIMEOUT_CODES.has(code)) return "timeout";
      if (CONNECTION_CODES.has(code)) return "network";
    }
    cause = cause.cause;
  }
  return undefined;
}

const DROPPED_CONNECTION_RE =
  /^terminated$|other side closed|premature close|socket hang up|connection (?:reset|closed)/i;

/** Classify a failure into a low-cardinality diagnostic value without retaining its text. */
export function classifyProviderFailure(error: unknown, timedOut = false): ProviderFailureCategory {
  if (timedOut) return "timeout";
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : String(error ?? "");
  const sanitized = redactSecretsString(message).toLowerCase();
  if (/malformed streaming data|unreadable response stream/.test(sanitized)) {
    return "malformed_stream";
  }
  if (/timed?\s*out|timeout|etimedout/.test(sanitized) || name === "TimeoutError") return "timeout";
  if (/aborterror|cancelled|canceled/.test(sanitized) || name === "AbortError") return "cancelled";
  const networkKind = networkFailureKind(error);
  if (networkKind) return networkKind;

  const details =
    error && typeof error === "object"
      ? (error as { status?: unknown; statusCode?: unknown })
      : undefined;
  const structuredStatus =
    typeof details?.status === "number"
      ? details.status
      : typeof details?.statusCode === "number"
        ? details.statusCode
        : undefined;
  const parsedStatus = Number(
    sanitized.match(/(?:error\s*\(|http\s+|status(?:\s+code)?\s*[:=]?\s*)(\d{3})\)?/)?.[1]
  );
  const status = structuredStatus ?? (parsedStatus || undefined);
  if (
    status === 401 ||
    status === 403 ||
    /missing_api_key:|api_key_invalid|invalid[\s_-]*api[\s_-]*key|authentication_error|permission_(?:denied|error)|unauthenticated/.test(
      sanitized
    )
  ) {
    return "authentication";
  }
  if (
    status === 429 ||
    /rate[\s_-]*limit|quota|resource_exhausted|too many requests/.test(sanitized)
  ) {
    return "rate_limit";
  }
  if (status === 408 || status === 504) return "timeout";
  if (status && status >= 500) return "provider_unavailable";
  if (/api_error|overloaded_error|server_error|service_unavailable/.test(sanitized)) {
    return "provider_unavailable";
  }
  if (
    status === 400 ||
    status === 404 ||
    /unknown_model:|missing_custom_model:|invalid[\s_-]*request|not found|not supported|context (?:length|window|limit)|prompt is too long|input token count|must use https|must not contain credentials|valid hostname|valid url|private or local network|cannot be empty/.test(
      sanitized
    )
  ) {
    return "invalid_request";
  }
  if (
    /fetch failed|network|socket|dns|econnreset|econnrefused|enotfound/.test(sanitized) ||
    DROPPED_CONNECTION_RE.test(sanitized)
  ) {
    return "network";
  }
  return "unknown";
}

/** Convert upstream errors into safe guidance without exposing provider response bodies. */
export function actionableProviderError(message: string): string {
  const sanitized = redactSecretsString(message);
  if (sanitized.startsWith("MODE_UNAVAILABLE:")) return sanitized.slice("MODE_UNAVAILABLE:".length);
  if (sanitized.startsWith("MISSING_API_KEY:")) return sanitized;
  if (sanitized.startsWith("UNKNOWN_MODEL:") || sanitized.startsWith("MISSING_CUSTOM_MODEL:"))
    return sanitized;
  if (sanitized.startsWith("EMPTY_PROVIDER_RESPONSE:")) {
    if (/^EMPTY_PROVIDER_RESPONSE:google:PROMPT_BLOCKED:SAFETY\b/.test(sanitized)) {
      return "Google blocked this prompt under its safety settings. Rephrase the request and try again.";
    }
    if (/^EMPTY_PROVIDER_RESPONSE:google:PROMPT_BLOCKED:[A-Z0-9_]+$/.test(sanitized)) {
      return "Google did not return an answer because it blocked the prompt. Rephrase the request and try again.";
    }
    const finishReason = sanitized.match(
      /^EMPTY_PROVIDER_RESPONSE:google:FINISH_REASON:([A-Z0-9_]+)$/
    )?.[1];
    if (finishReason === "MAX_TOKENS") {
      return "Google stopped before returning visible text because the response reached its output limit. Ask for a shorter answer and try again.";
    }
    if (finishReason === "SAFETY") {
      return "Google blocked the response under its safety settings. Rephrase the request and try again.";
    }
    if (finishReason) {
      return `Google finished generation (${finishReason}) without returning visible text. Retry, or choose another model if this continues.`;
    }
    const compatibleFinishReason = sanitized
      .match(/^EMPTY_PROVIDER_RESPONSE:[a-z0-9_-]+:FINISH_REASON:([A-Z0-9_]+)$/i)?.[1]
      ?.toUpperCase();
    if (compatibleFinishReason === "MAX_TOKENS" || compatibleFinishReason === "LENGTH") {
      return "The provider stopped before returning visible text because the response reached its output limit. Ask for a shorter answer and try again.";
    }
    if (
      compatibleFinishReason === "SAFETY" ||
      compatibleFinishReason === "CONTENT_FILTER" ||
      compatibleFinishReason === "CONTENT_FILTERED" ||
      compatibleFinishReason === "REFUSAL"
    ) {
      return "The provider blocked this response under its safety settings. Rephrase the request and try again.";
    }
    if (compatibleFinishReason) {
      return `The provider finished generation (${compatibleFinishReason}) without returning visible text. Retry, or choose another model if this continues.`;
    }
    return "The selected provider returned an empty response. Check the model and endpoint configuration, then retry.";
  }
  if (sanitized.includes("does not support image analysis")) {
    return sanitized;
  }

  if (/only available on agentic harnesses/i.test(sanitized)) {
    return "This model's free OpenRouter endpoint is limited to supported agentic apps and cannot be used in standard chat. Choose another model.";
  }

  if (/provider returned malformed streaming data/i.test(sanitized)) {
    return "The provider returned an unreadable response stream. Retry, or choose another model if this keeps happening.";
  }

  if (
    /maximum context(?: length| window)?|context (?:length|window|limit)|prompt is too long|input.{0,40}(?:too long|token count|exceeds? the maximum)|too many tokens/i.test(
      sanitized
    )
  ) {
    return "This conversation and its attached context exceed the provider's model limit. Remove older messages or attachments, or choose a model with a larger context window.";
  }

  if (/provider returned error/i.test(sanitized) && /\b404\b|not found/i.test(sanitized)) {
    return "This model's OpenRouter provider is currently unavailable. Choose another model and try again later.";
  }

  if (/provider(?: base)? url (?:must|cannot)|private or local network address/i.test(sanitized)) {
    return "The configured provider endpoint URL is invalid or points to a restricted local network address. Check the endpoint in Customize → Providers.";
  }

  const status =
    sanitized.match(/(?:error\s*\(|HTTP\s+|status(?:\s+code)?\s*[:=]?\s*)(\d{3})\)?/i)?.[1] ||
    sanitized.match(
      /\b(400|401|403|404|408|429|5\d\d)\s+(?:Bad Request|Unauthorized|Forbidden|Not Found|Request Timeout|Too Many Requests|Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)\b/i
    )?.[1];
  if (/permission_(?:denied|error)/i.test(sanitized)) {
    return "This API key may not have access to the selected model. Check that the model is enabled for your provider account and API tier, or choose a model available to your key.";
  }
  if (
    status === "401" ||
    status === "403" ||
    /api_key_invalid|invalid[\s_-]*api[\s_-]*key|authentication_error|unauthenticated/i.test(
      sanitized
    )
  ) {
    return "The provider rejected this API key. Check the key and selected provider in Customize → Providers, then verify the connection.";
  }
  if (
    status === "429" ||
    /rate[\s_-]*limit|quota|resource_exhausted|too many requests/i.test(sanitized)
  ) {
    return "The provider rate limit or quota was reached. Wait briefly, check your provider quota and billing, then retry.";
  }
  if (
    status === "408" ||
    status === "504" ||
    /timed?\s*out|timeout|etimedout|aborterror|provider stream stalled/i.test(sanitized)
  ) {
    return "The provider took too long to respond. Retry, or choose a faster model if this keeps happening.";
  }
  if (
    (status && Number(status) >= 500) ||
    /api_error|overloaded_error|server_error|service_unavailable/i.test(sanitized)
  ) {
    return "The provider is temporarily unavailable. Retry in a moment or check the provider’s status page.";
  }
  if (status === "400" || status === "404" || /invalid[\s_-]*request_error/i.test(sanitized)) {
    if (/model|not found/i.test(sanitized))
      return "Your provider could not use this model with the current API key. Model availability varies by account, region, and API tier; check your provider access or choose another model.";
    return "The provider rejected this model request. Check that the model ID is valid for the selected provider and endpoint.";
  }
  if (DROPPED_CONNECTION_RE.test(sanitized)) {
    return "The connection to the provider dropped before it answered. Retry in a moment.";
  }
  if (/fetch failed|network|socket|dns|econnreset|econnrefused|enotfound/i.test(sanitized)) {
    return "Could not reach the provider. Check the endpoint and your network connection, then retry.";
  }
  return "The provider request failed. Check the provider key, endpoint, and model selection, then retry.";
}
