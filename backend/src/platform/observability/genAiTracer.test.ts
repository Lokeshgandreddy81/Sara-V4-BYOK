import assert from "node:assert/strict";
import test from "node:test";
import {
  buildOtlpExportPayload,
  parseOtlpHeaders,
  resolveOtlpTracesEndpoint,
  setGenAiSpanSinkForTests,
  startGenAiSpan,
  type OtlpSpanRecord,
} from "./genAiTracer.js";

test("genAiTracer emits W3C trace/span IDs and OTel gen_ai.* semantic convention attributes", () => {
  const captured: OtlpSpanRecord[] = [];
  setGenAiSpanSinkForTests((span) => captured.push(span));

  try {
    const span = startGenAiSpan({
      operationName: "chat_stream",
      providerName: "anthropic",
      requestModel: "claude-sonnet-5-5",
      conversationId: "conv-42",
    });

    assert.match(span.traceId, /^[0-9a-f]{32}$/);
    assert.match(span.spanId, /^[0-9a-f]{16}$/);

    const finished = span.end({
      responseModel: "claude-sonnet-5-5",
      inputTokens: 1200,
      outputTokens: 340,
      cachedTokens: 900,
      cacheWriteTokens: 300,
      reasoningTokens: 150,
      finishReason: "END_TURN",
    });

    assert.equal(captured.length, 1);
    assert.equal(finished.name, "chat_stream claude-sonnet-5-5");
    assert.equal(finished.status.code, 1);
    assert.equal(finished.kind, 3);

    const byKey = new Map(finished.attributes.map((a) => [a.key, a.value]));
    assert.deepEqual(byKey.get("gen_ai.operation.name"), { stringValue: "chat_stream" });
    assert.deepEqual(byKey.get("gen_ai.provider.name"), { stringValue: "anthropic" });
    assert.deepEqual(byKey.get("gen_ai.request.model"), { stringValue: "claude-sonnet-5-5" });
    assert.deepEqual(byKey.get("gen_ai.conversation.id"), { stringValue: "conv-42" });
    assert.deepEqual(byKey.get("gen_ai.usage.input_tokens"), { intValue: "2400" });
    assert.deepEqual(byKey.get("gen_ai.usage.output_tokens"), { intValue: "340" });
    assert.deepEqual(byKey.get("gen_ai.usage.cache_read.input_tokens"), { intValue: "900" });
    assert.deepEqual(byKey.get("gen_ai.usage.cache_write.input_tokens"), { intValue: "300" });
    assert.deepEqual(byKey.get("gen_ai.usage.reasoning.output_tokens"), { intValue: "150" });
    assert.deepEqual(byKey.get("gen_ai.response.finish_reasons"), { stringValue: "END_TURN" });
  } finally {
    setGenAiSpanSinkForTests(null);
  }
});

test("genAiTracer records error status and redacts leaked secrets from error messages", () => {
  const captured: OtlpSpanRecord[] = [];
  setGenAiSpanSinkForTests((span) => captured.push(span));

  try {
    const span = startGenAiSpan({
      operationName: "chat",
      providerName: "openai",
      requestModel: "gpt-6.2-sol",
    });
    const finished = span.end({
      error: new Error("Auth failed for key sk-secret1234567890abcdef123456"),
    });

    assert.equal(finished.status.code, 2);
    assert.ok(!finished.status.message?.includes("sk-secret1234567890abcdef123456"));
    const errorAttr = finished.attributes.find((a) => a.key === "error.type");
    assert.deepEqual(errorAttr?.value, { stringValue: "Error" });
  } finally {
    setGenAiSpanSinkForTests(null);
  }
});

test("parseOtlpHeaders, resolveOtlpTracesEndpoint, and buildOtlpExportPayload follow OTLP/HTTP spec", () => {
  const origBase = process.env["OTEL_EXPORTER_OTLP_ENDPOINT"];
  const origTraces = process.env["OTEL_EXPORTER_OTLP_TRACES_ENDPOINT"];
  try {
    delete process.env["OTEL_EXPORTER_OTLP_TRACES_ENDPOINT"];
    process.env["OTEL_EXPORTER_OTLP_ENDPOINT"] = "https://cloud.langfuse.com/api/public/otel/";
    assert.equal(
      resolveOtlpTracesEndpoint(),
      "https://cloud.langfuse.com/api/public/otel/v1/traces"
    );

    const headers = parseOtlpHeaders("Authorization=Basic%20abc123,x-honeycomb-team=team-key");
    assert.deepEqual(headers, {
      Authorization: "Basic abc123",
      "x-honeycomb-team": "team-key",
    });

    const span = startGenAiSpan({
      operationName: "chat",
      providerName: "google",
      requestModel: "gemini-4-argon",
    }).end({ inputTokens: 10, outputTokens: 5 });

    const payload = buildOtlpExportPayload([span]);
    assert.equal(payload.resourceSpans.length, 1);
    assert.equal(payload.resourceSpans[0]?.scopeSpans[0]?.spans.length, 1);
  } finally {
    if (origBase === undefined) delete process.env["OTEL_EXPORTER_OTLP_ENDPOINT"];
    else process.env["OTEL_EXPORTER_OTLP_ENDPOINT"] = origBase;
    if (origTraces === undefined) delete process.env["OTEL_EXPORTER_OTLP_TRACES_ENDPOINT"];
    else process.env["OTEL_EXPORTER_OTLP_TRACES_ENDPOINT"] = origTraces;
  }
});
