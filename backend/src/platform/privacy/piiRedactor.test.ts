import assert from "node:assert/strict";
import test from "node:test";
import { passesLuhnCheck, redactPiiForProvider, restoreRedactedPii } from "./piiRedactor.js";

test("redactPiiForProvider masks emails, Indian PAN, Aadhaar, phones, and Luhn-valid cards deterministically", () => {
  const sample = [
    "Contact priya.sharma@example.in or +91 98765 43210.",
    "Repeat email: priya.sharma@example.in.",
    "PAN: ABCDE1234F, Aadhaar: 2345 6789 0123.",
    "Test Visa: 4111-1111-1111-1111, non-card ID: 1234567890123456.",
  ].join("\n");

  const result = redactPiiForProvider(sample);
  assert.ok(!result.redactedText.includes("priya.sharma@example.in"));
  assert.ok(!result.redactedText.includes("98765 43210"));
  assert.ok(!result.redactedText.includes("ABCDE1234F"));
  assert.ok(!result.redactedText.includes("2345 6789 0123"));
  assert.ok(!result.redactedText.includes("4111-1111-1111-1111"));
  // Non-Luhn 16-digit ID is preserved rather than false-positived as a payment card.
  assert.ok(result.redactedText.includes("1234567890123456"));

  assert.equal(result.counts.EMAIL, 1);
  assert.equal(result.counts.PHONE, 1);
  assert.equal(result.counts.PAN, 1);
  assert.equal(result.counts.AADHAAR, 1);
  assert.equal(result.counts.CARD, 1);

  const restored = restoreRedactedPii(result.redactedText, result.replacements);
  assert.equal(restored, sample);
});

test("passesLuhnCheck distinguishes valid card numbers from random digit strings", () => {
  assert.equal(passesLuhnCheck("4111 1111 1111 1111"), true);
  assert.equal(passesLuhnCheck("4111 1111 1111 1112"), false);
  assert.equal(passesLuhnCheck("12345"), false);
});
