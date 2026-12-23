import assert from "node:assert/strict";
import test from "node:test";
import {
  accountPiiRedaction,
  PII_REDACTION_PURPOSE,
  runInAccountPiiScope,
} from "./accountPiiRedaction.js";
import {
  InMemoryPrivacyLedgerBackend,
  type PrivacyLedgerBackend,
} from "./privacyLedgerRepository.js";
import { activeProviderPiiVault } from "./providerPiiBoundary.js";

process.env["BYOK_ENCRYPTION_KEY"] ??= Buffer.alloc(32, 3).toString("base64");

const broken = {
  latestConsentStatus: async () => {
    throw new Error("database down");
  },
} as unknown as PrivacyLedgerBackend;

async function save(ledger: PrivacyLedgerBackend, status: "granted" | "withdrawn", nowMs?: number) {
  await ledger.recordConsent({
    userId: "u1",
    purpose: PII_REDACTION_PURPOSE,
    policyVersion: "v",
    status,
    ...(nowMs ? { nowMs } : {}),
  });
}

test("every read sees the latest saved choice at once, and other purposes do not count", async () => {
  const ledger = new InMemoryPrivacyLedgerBackend();
  await ledger.recordConsent({
    userId: "u1",
    purpose: "analytics_telemetry",
    policyVersion: "v",
    status: "granted",
  });
  assert.equal(await accountPiiRedaction("u1", ledger), "off", "never set: off");
  await save(ledger, "granted", 1_000);
  assert.equal(await accountPiiRedaction("u1", ledger), "on");
  await save(ledger, "withdrawn", 2_000);
  assert.equal(await accountPiiRedaction("u1", ledger), "off", "no stale value is kept");
});

test("an unreadable ledger is reported as unknown, never as off", async () => {
  assert.equal(await accountPiiRedaction("u1", broken), "unknown");
});

test("concurrent requests share one ledger read", async () => {
  let reads = 0;
  const counting = {
    latestConsentStatus: async () => {
      reads += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return "granted" as const;
    },
  } as unknown as PrivacyLedgerBackend;
  const results = await Promise.all([1, 2, 3].map(() => accountPiiRedaction("u1", counting)));
  assert.deepEqual(results, ["on", "on", "on"]);
  assert.equal(reads, 1);
  await accountPiiRedaction("u1", counting);
  assert.equal(reads, 2, "a later request reads again");
});

test("work with no request in flight is redacted unless the account has it off", async () => {
  const seen = () => activeProviderPiiVault()?.tokenize("a@b.in") ?? null;
  const off = new InMemoryPrivacyLedgerBackend();
  assert.equal(await runInAccountPiiScope("u1", async () => seen(), off), null);
  const on = new InMemoryPrivacyLedgerBackend();
  await save(on, "granted");
  assert.match(
    String(await runInAccountPiiScope("u1", async () => seen(), on)),
    /^⟦SARA_PII:EMAIL_[a-p]+⟧$/
  );
  assert.match(
    String(await runInAccountPiiScope("u1", async () => seen(), broken)),
    /^⟦SARA_PII:EMAIL_/,
    "setting unreadable: redacted to be safe"
  );
});
