import assert from "node:assert/strict";
import test from "node:test";
import type { Request, Response } from "express";
import {
  createCloudProcessingConsentGuard,
  createMemoryStorageConsentGuard,
  DPDP_AGE_ATTESTATION_PURPOSE,
  DPDP_BYOK_INFERENCE_PURPOSE,
  DPDP_CONSENT_REQUIRED_CODE,
  DPDP_MEMORY_CONSENT_REQUIRED_CODE,
  DPDP_MEMORY_STORAGE_PURPOSE,
  DPDP_UNDER_18_BLOCKED_CODE,
  isMemoryStorageWithdrawn,
} from "./consentEnforcement.js";
import { InMemoryPrivacyLedgerBackend } from "./privacyLedgerRepository.js";

function invokeGuard(
  guard: (req: Request, res: Response, next: () => void) => Promise<void>,
  uid?: string
): Promise<{ passed: boolean; status: number; body: Record<string, unknown> | null }> {
  return new Promise((resolve) => {
    let status = 200;
    let body: Record<string, unknown> | null = null;
    const req = { principal: uid ? { uid } : undefined, id: "req_test" } as unknown as Request;
    const res = {
      status(code: number) {
        status = code;
        return this;
      },
      json(payload: Record<string, unknown>) {
        body = payload;
        resolve({ passed: false, status, body });
        return this;
      },
    } as unknown as Response;
    void guard(req, res, () => resolve({ passed: true, status, body }));
  });
}

test("cloud processing guard allows accounts with no recorded decision", async () => {
  const ledger = new InMemoryPrivacyLedgerBackend();
  const guard = createCloudProcessingConsentGuard(() => ledger);
  const result = await invokeGuard(guard, "u-new");
  assert.equal(result.passed, true);
});

test("cloud processing guard blocks under-18 accounts with DPDP_UNDER_18_BLOCKED", async () => {
  const ledger = new InMemoryPrivacyLedgerBackend();
  await ledger.recordConsent({
    userId: "u-minor",
    purpose: DPDP_AGE_ATTESTATION_PURPOSE,
    policyVersion: "v1",
    status: "withdrawn",
  });
  const guard = createCloudProcessingConsentGuard(() => ledger);
  const result = await invokeGuard(guard, "u-minor");
  assert.equal(result.passed, false);
  assert.equal(result.status, 403);
  assert.equal(result.body?.["code"], DPDP_UNDER_18_BLOCKED_CODE);
});

test("cloud processing guard blocks withdrawn byok_inference and unblocks on re-grant", async () => {
  const ledger = new InMemoryPrivacyLedgerBackend();
  const guard = createCloudProcessingConsentGuard(() => ledger);

  await ledger.recordConsent({
    userId: "u-1",
    purpose: DPDP_BYOK_INFERENCE_PURPOSE,
    policyVersion: "v1",
    status: "withdrawn",
    nowMs: 100,
  });
  const blocked = await invokeGuard(guard, "u-1");
  assert.equal(blocked.passed, false);
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body?.["code"], DPDP_CONSENT_REQUIRED_CODE);

  await ledger.recordConsent({
    userId: "u-1",
    purpose: DPDP_BYOK_INFERENCE_PURPOSE,
    policyVersion: "v1",
    status: "granted",
    nowMs: 200,
  });
  const allowed = await invokeGuard(guard, "u-1");
  assert.equal(allowed.passed, true);
});

test("memory storage guard blocks writes only when memory_storage is withdrawn", async () => {
  const ledger = new InMemoryPrivacyLedgerBackend();
  const guard = createMemoryStorageConsentGuard(() => ledger);

  assert.equal((await invokeGuard(guard, "u-mem")).passed, true);
  assert.equal(await isMemoryStorageWithdrawn("u-mem", ledger), false);

  await ledger.recordConsent({
    userId: "u-mem",
    purpose: DPDP_MEMORY_STORAGE_PURPOSE,
    policyVersion: "v1",
    status: "withdrawn",
  });
  const blocked = await invokeGuard(guard, "u-mem");
  assert.equal(blocked.passed, false);
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body?.["code"], DPDP_MEMORY_CONSENT_REQUIRED_CODE);
  assert.equal(await isMemoryStorageWithdrawn("u-mem", ledger), true);
});
