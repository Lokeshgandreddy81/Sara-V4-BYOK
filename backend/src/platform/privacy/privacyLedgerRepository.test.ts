import test from "node:test";
import assert from "node:assert/strict";
import { InMemoryPrivacyLedgerBackend } from "./privacyLedgerRepository.js";

test("InMemoryPrivacyLedgerBackend records consents, tracks withdrawals, and appends immutable audit logs", async () => {
  const ledger = new InMemoryPrivacyLedgerBackend();

  const granted = await ledger.recordConsent({
    userId: "user-1",
    purpose: "byok_inference",
    policyVersion: "2026-12-20-dpdp-v1",
    status: "granted",
    nowMs: 1_766_230_000_000,
    requestId: "req-1",
  });
  assert.equal(granted.status, "granted");
  assert.equal(granted.withdrawnAt, null);

  const withdrawn = await ledger.recordConsent({
    userId: "user-1",
    purpose: "byok_inference",
    policyVersion: "2026-12-20-dpdp-v1",
    status: "withdrawn",
    nowMs: 1_766_230_100_000,
    requestId: "req-2",
  });
  assert.equal(withdrawn.status, "withdrawn");
  assert.equal(withdrawn.withdrawnAt, 1_766_230_100_000);

  const consents = await ledger.listConsents("user-1");
  assert.equal(consents.length, 1);
  assert.equal(consents[0]?.status, "withdrawn");

  const otherConsents = await ledger.listConsents("user-2");
  assert.equal(otherConsents.length, 0);

  const audits = await ledger.listAuditLogs("user-1");
  assert.equal(audits.length, 2);
  assert.equal(audits[0]?.action, "dpdp_consent_withdrawn");
  assert.equal(audits[1]?.action, "dpdp_consent_granted");
});
