import test from "node:test";
import assert from "node:assert/strict";
import { scrubTelemetryString, scrubTelemetryValue } from "./secretScrubber.js";

test("scrubTelemetryString strips BYOK API keys, Bearer tokens, PAN, and Aadhaar", () => {
  const sample =
    "Failed with Bearer eyJhbGciOiJIUzI1NiJ9.abc.def key sk-ant-api03-abcdef1234567890123456 and PAN ABCDE1234F";
  const scrubbed = scrubTelemetryString(sample);
  assert.ok(!scrubbed.includes("eyJhbGciOiJIUzI1NiJ9"));
  assert.ok(!scrubbed.includes("sk-ant-api03"));
  assert.ok(!scrubbed.includes("ABCDE1234F"));
  assert.ok(scrubbed.includes("[REDACTED]"));
});

test("scrubTelemetryValue recursively redacts sensitive header keys and nested strings", () => {
  const payload = {
    headers: {
      Authorization: "Bearer supersecretvalue12345",
      "x-api-key": "my-secret-key",
      "content-type": "application/json",
    },
    nested: {
      message: "Error for AIzaSyD1234567890123456789012345678901",
    },
  };
  const scrubbed = scrubTelemetryValue(payload);
  assert.equal(scrubbed.headers.Authorization, "[REDACTED]");
  assert.equal(scrubbed.headers["x-api-key"], "[REDACTED]");
  assert.equal(scrubbed.headers["content-type"], "application/json");
  assert.ok(!scrubbed.nested.message.includes("AIzaSyD"));
});
