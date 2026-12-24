import crypto from "node:crypto";
import { logEvent, redactSecretsString } from "./logger.js";
import { scrubTelemetryValue } from "./secretScrubber.js";
import { trackPendingTelemetry } from "./serverlessFlush.js";

/**
 * Lightweight, zero-dependency OpenTelemetry GenAI Semantic Conventions (`gen_ai.*`) tracer
 * with OTLP/HTTP JSON (`v1/traces`) export.
 *
 * Compatible with Langfuse, Grafana Tempo, Honeycomb, Datadog, Jaeger, and Braintrust whenever
 * `OTEL_EXPORTER_OTLP_ENDPOINT` is configured. Never records prompt text, completions, or API keys.
 */

export interface GenAiSpanStartOptions {
  operationName: "chat" | "chat_stream" | "tool_turn";
  providerName: string;
  requestModel: string;
  conversationId?: string;
  traceId?: string;
  parentSpanId?: string;
  attributes?: Record<string, string | number | boolean>;
}

export interface GenAiSpanEndOptions {
  responseModel?: string;
  inputTokens?: number;
  outputTokens?: number;
  cachedTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
  finishReason?: string;
  error?: unknown;
}

export interface OtlpAttribute {
  key: string;
  value:
    | { stringValue: string }
    | { intValue: string }
    | { doubleValue: number }
    | { boolValue: boolean };
}

export interface OtlpSpanRecord {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: 3; // SPAN_KIND_CLIENT
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: OtlpAttribute[];
  status: {
    code: 1 | 2; // 1 = OK, 2 = ERROR
    message?: string;
  };
}

export interface OtlpTraceExportPayload {
  resourceSpans: Array<{
    resource: { attributes: OtlpAttribute[] };
    scopeSpans: Array<{
      scope: { name: string; version: string };
      spans: OtlpSpanRecord[];
    }>;
  }>;
}

type SpanSink = (span: OtlpSpanRecord) => void;
let testSpanSink: SpanSink | null = null;

/** Test hook to capture completed spans without network I/O. */
export function setGenAiSpanSinkForTests(sink: SpanSink | null): void {
  testSpanSink = sink;
}

function toOtlpAttribute(key: string, value: string | number | boolean): OtlpAttribute {
  if (typeof value === "boolean") return { key, value: { boolValue: value } };
  if (typeof value === "number") {
    return Number.isSafeInteger(value)
      ? { key, value: { intValue: String(value) } }
      : { key, value: { doubleValue: value } };
  }
  return { key, value: { stringValue: value } };
}

function nowUnixNano(): string {
  return (BigInt(Date.now()) * 1_000_000n).toString();
}

export function generateTraceId(): string {
  return crypto.randomBytes(16).toString("hex");
}

export function generateSpanId(): string {
  return crypto.randomBytes(8).toString("hex");
}

/**
 * Parses standard `OTEL_EXPORTER_OTLP_HEADERS` (`key1=val1,key2=val2`) into a header map.
 */
export function parseOtlpHeaders(raw: string | undefined): Record<string, string> {
  if (!raw?.trim()) return {};
  const headers: Record<string, string> = {};
  for (const entry of raw.split(",")) {
    const eqIndex = entry.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = entry.slice(0, eqIndex).trim();
    const val = entry.slice(eqIndex + 1).trim();
    if (key && val) {
      headers[key] = decodeURIComponent(val);
    }
  }
  return headers;
}

export function resolveOtlpTracesEndpoint(): string | null {
  const explicitTraces = process.env["OTEL_EXPORTER_OTLP_TRACES_ENDPOINT"]?.trim();
  if (explicitTraces) return explicitTraces;
  const base = process.env["OTEL_EXPORTER_OTLP_ENDPOINT"]?.trim();
  if (!base) return null;
  return base.endsWith("/v1/traces") ? base : `${base.replace(/\/+$/, "")}/v1/traces`;
}

export function buildOtlpExportPayload(spans: OtlpSpanRecord[]): OtlpTraceExportPayload {
  const serviceName = process.env["OTEL_SERVICE_NAME"]?.trim() || "sara-v4-backend";
  const environment = process.env["NODE_ENV"]?.trim() || "development";
  return {
    resourceSpans: [
      {
        resource: {
          attributes: [
            toOtlpAttribute("service.name", serviceName),
            toOtlpAttribute("deployment.environment.name", environment),
          ],
        },
        scopeSpans: [
          {
            scope: {
              name: "sara.genai.tracer",
              version: "1.0.0",
            },
            spans,
          },
        ],
      },
    ],
  };
}

function exportSpanAsync(span: OtlpSpanRecord): void {
  if (testSpanSink) {
    testSpanSink(span);
  }
  const endpoint = resolveOtlpTracesEndpoint();
  if (!endpoint) return;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...parseOtlpHeaders(process.env["OTEL_EXPORTER_OTLP_HEADERS"]),
  };
  const payload = scrubTelemetryValue(buildOtlpExportPayload([span]));

  const pending = fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(5_000),
  }).catch((err: unknown) => {
    logEvent("WARN OTLP gen_ai span export failed", {
      error: err instanceof Error ? redactSecretsString(err.message) : "UnknownError",
    });
  });
  trackPendingTelemetry(pending);
}

export interface ActiveGenAiSpan {
  readonly traceId: string;
  readonly spanId: string;
  end: (options?: GenAiSpanEndOptions) => OtlpSpanRecord;
}

export function startGenAiSpan(options: GenAiSpanStartOptions): ActiveGenAiSpan {
  const traceId = options.traceId ?? generateTraceId();
  const spanId = generateSpanId();
  const startTimeUnixNano = nowUnixNano();
  let ended = false;

  const baseAttributes: OtlpAttribute[] = [
    toOtlpAttribute("gen_ai.operation.name", options.operationName),
    toOtlpAttribute("gen_ai.provider.name", options.providerName),
    toOtlpAttribute("gen_ai.request.model", options.requestModel),
  ];

  if (options.conversationId?.trim()) {
    baseAttributes.push(toOtlpAttribute("gen_ai.conversation.id", options.conversationId.trim()));
  }

  if (options.attributes) {
    for (const [key, val] of Object.entries(options.attributes)) {
      const safeVal = typeof val === "string" ? (scrubTelemetryValue(val) as string) : val;
      baseAttributes.push(toOtlpAttribute(key, safeVal));
    }
  }

  return {
    traceId,
    spanId,
    end(endOptions: GenAiSpanEndOptions = {}): OtlpSpanRecord {
      const attrs = [...baseAttributes];
      if (endOptions.responseModel) {
        attrs.push(toOtlpAttribute("gen_ai.response.model", endOptions.responseModel));
      }
      const hasInput =
        typeof endOptions.inputTokens === "number" && Number.isFinite(endOptions.inputTokens);
      const hasCacheRead =
        typeof endOptions.cachedTokens === "number" && Number.isFinite(endOptions.cachedTokens);
      const hasCacheWrite =
        typeof endOptions.cacheWriteTokens === "number" &&
        Number.isFinite(endOptions.cacheWriteTokens);
      if (hasInput) {
        // Anthropic reports uncached input_tokens separately from cache_read/cache_creation;
        // OTel GenAI semconv defines gen_ai.usage.input_tokens as total input tokens.
        const totalInput =
          options.providerName === "anthropic"
            ? endOptions.inputTokens! +
              (hasCacheRead ? endOptions.cachedTokens! : 0) +
              (hasCacheWrite ? endOptions.cacheWriteTokens! : 0)
            : endOptions.inputTokens!;
        attrs.push(toOtlpAttribute("gen_ai.usage.input_tokens", totalInput));
      }
      if (typeof endOptions.outputTokens === "number" && Number.isFinite(endOptions.outputTokens)) {
        attrs.push(toOtlpAttribute("gen_ai.usage.output_tokens", endOptions.outputTokens));
      }
      if (hasCacheRead) {
        attrs.push(
          toOtlpAttribute("gen_ai.usage.cache_read.input_tokens", endOptions.cachedTokens!)
        );
      }
      if (hasCacheWrite) {
        attrs.push(
          toOtlpAttribute("gen_ai.usage.cache_write.input_tokens", endOptions.cacheWriteTokens!)
        );
      }
      if (
        typeof endOptions.reasoningTokens === "number" &&
        Number.isFinite(endOptions.reasoningTokens)
      ) {
        attrs.push(
          toOtlpAttribute("gen_ai.usage.reasoning.output_tokens", endOptions.reasoningTokens)
        );
      }
      if (endOptions.finishReason) {
        attrs.push(toOtlpAttribute("gen_ai.response.finish_reasons", endOptions.finishReason));
      }

      let status: OtlpSpanRecord["status"] = { code: 1 };
      if (endOptions.error !== undefined) {
        const errorType =
          endOptions.error instanceof Error ? endOptions.error.name : "UnknownError";
        const errorMsg =
          endOptions.error instanceof Error
            ? redactSecretsString(endOptions.error.message).slice(0, 256)
            : "Unknown error";
        attrs.push(toOtlpAttribute("error.type", errorType));
        status = { code: 2, message: errorMsg };
      }

      const record: OtlpSpanRecord = {
        traceId,
        spanId,
        ...(options.parentSpanId ? { parentSpanId: options.parentSpanId } : {}),
        name: `${options.operationName} ${options.requestModel}`,
        kind: 3,
        startTimeUnixNano,
        endTimeUnixNano: nowUnixNano(),
        attributes: attrs,
        status,
      };

      if (!ended) {
        ended = true;
        exportSpanAsync(record);
      }
      return record;
    },
  };
}
