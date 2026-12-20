import assert from "node:assert/strict";
import test from "node:test";
import { buildSentryEnvelope, parseSentryDsn, reportServerError } from "./errorReporter.js";

test("parseSentryDsn parses valid Sentry DSNs and rejects malformed values", () => {
  const parsed = parseSentryDsn("http://abc123def@localhost:9000/450123456");
  assert.deepEqual(parsed, {
    envelopeUrl: "http://localhost:9000/api/450123456/envelope/",
    publicKey: "abc123def",
    projectId: "450123456",
    host: "localhost:9000",
  });

  assert.equal(parseSentryDsn(undefined), null);
  assert.equal(parseSentryDsn(""), null);
  assert.equal(parseSentryDsn("not-a-url"), null);
  assert.equal(parseSentryDsn("http://localhost:9000/not-numeric"), null);
});

test("buildSentryEnvelope redacts leaked API keys and formats 3-line Sentry envelope", () => {
  const dsn = parseSentryDsn("http://pubKey99@localhost:9000/42")!;
  const err = new Error("Upstream failed with sk-ant-api03-secretTokenValue1234567890abcdef");
  const envelope = buildSentryEnvelope(err, dsn, {
    requestId: "req-123",
    method: "POST",
    url: "/api/chat/stream",
    statusCode: 500,
    environment: "production",
  });

  assert.equal(envelope.eventId.length, 32);
  assert.ok(envelope.authHeader.includes("sentry_key=pubKey99"));
  const lines = envelope.body.split("\n");
  assert.equal(lines.length, 3);
  assert.ok(!envelope.body.includes("sk-ant-api03-secretTokenValue1234567890abcdef"));
  const payload = JSON.parse(lines[2]!) as {
    tags: Record<string, string>;
    exception: { values: Array<{ value: string }> };
  };
  assert.equal(payload.tags["request_id"], "req-123");
  assert.equal(payload.tags["http_status"], "500");
  assert.ok(payload.exception.values[0]!.value.includes("[REDACTED]"));
});

test("reportServerError is a zero-op when SENTRY_DSN is unset and posts envelope when set", async () => {
  const prev = process.env["SENTRY_DSN"];
  delete process.env["SENTRY_DSN"];
  try {
    assert.equal(reportServerError(new Error("boom")), null);

    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};
    const eventId = reportServerError(
      new Error("db failed"),
      { requestId: "req-9", statusCode: 500 },
      {
        dsn: "http://key123@localhost:9000/999",
        fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
          capturedUrl = String(url);
          capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
          return new Response("{}", { status: 200 });
        }) as typeof fetch,
      }
    );
    assert.ok(eventId && eventId.length === 32);
    assert.equal(capturedUrl, "http://localhost:9000/api/999/envelope/");
    assert.equal(capturedHeaders["Content-Type"], "application/x-sentry-envelope");
  } finally {
    if (prev !== undefined) process.env["SENTRY_DSN"] = prev;
  }
});
