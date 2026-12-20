import test from "node:test";
import assert from "node:assert/strict";
import {
  isPiiRedactionHeaderEnabled,
  mergePiiSummaries,
  redactChatContextFilesForProvider,
  redactChatMessagesForProvider,
} from "./chatPiiMiddleware.js";

test("isPiiRedactionHeaderEnabled parses truthy and falsy header values", () => {
  assert.equal(isPiiRedactionHeaderEnabled("1"), true);
  assert.equal(isPiiRedactionHeaderEnabled("true"), true);
  assert.equal(isPiiRedactionHeaderEnabled("YES"), true);
  assert.equal(isPiiRedactionHeaderEnabled(" on "), true);
  assert.equal(isPiiRedactionHeaderEnabled("0"), false);
  assert.equal(isPiiRedactionHeaderEnabled("false"), false);
  assert.equal(isPiiRedactionHeaderEnabled(""), false);
  assert.equal(isPiiRedactionHeaderEnabled(undefined), false);
});

test("redactChatMessagesForProvider masks PII across messages while preserving metadata", () => {
  const input = [
    {
      role: "user",
      content: "Email me at lokesh@example.com or call +91 98765 43210. PAN: ABCDE1234F.",
      sequence: 1,
    },
    {
      role: "assistant",
      content: "Sure, I can help with that.",
      sequence: 2,
    },
    {
      role: "user",
      content: "Aadhaar is 2345 6789 0123.",
      sequence: 3,
    },
  ];

  const { messages, summary } = redactChatMessagesForProvider(input);
  assert.equal(messages.length, 3);
  const [first, second, third] = messages;
  assert.ok(first && second && third);
  assert.equal(first.sequence, 1);
  assert.ok(!first.content.includes("lokesh@example.com"));
  assert.ok(!first.content.includes("98765 43210"));
  assert.ok(!first.content.includes("ABCDE1234F"));
  assert.ok(first.content.includes("[REDACTED_EMAIL_1]"));
  assert.ok(first.content.includes("[REDACTED_PAN_1]"));
  assert.equal(second.content, "Sure, I can help with that.");
  assert.ok(third.content.includes("[REDACTED_AADHAAR_1]"));
  assert.equal(summary.counts.EMAIL, 1);
  assert.equal(summary.counts.PHONE, 1);
  assert.equal(summary.counts.PAN, 1);
  assert.equal(summary.counts.AADHAAR, 1);
  assert.equal(summary.totalRedacted, 4);
});

test("redactChatContextFilesForProvider masks PII in attached files and merges summaries", () => {
  const { files, summary } = redactChatContextFilesForProvider([
    {
      name: "resume.txt",
      content: "Contact: founder@tosara.in, PAN ABCDE1234F",
    },
    {
      name: "notes.txt",
      content: "No sensitive data here.",
    },
  ]);

  const [first, second] = files;
  assert.ok(first && second);
  assert.equal(first.name, "resume.txt");
  assert.ok(!first.content?.includes("founder@tosara.in"));
  assert.ok(first.content?.includes("[REDACTED_EMAIL_1]"));
  assert.ok(first.content?.includes("[REDACTED_PAN_1]"));
  assert.equal(second.content, "No sensitive data here.");
  assert.equal(summary.totalRedacted, 2);

  const merged = mergePiiSummaries(summary, {
    totalRedacted: 1,
    counts: { EMAIL: 1, PHONE: 0, AADHAAR: 0, PAN: 0, CARD: 0, SSN: 0 },
  });
  assert.equal(merged.totalRedacted, 3);
  assert.equal(merged.counts.EMAIL, 2);
});
