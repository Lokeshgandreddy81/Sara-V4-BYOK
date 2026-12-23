import assert from "node:assert/strict";
import test from "node:test";
import { saveAccountPiiRedaction, syncPiiRedactionFromAccount } from "./privacyAccountSync";
import {
  loadPrivacyPreferences,
  PII_REDACTION_PURPOSE,
  setPiiRedactionEnabled,
  type StorageLike,
} from "./privacyPreferences";

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
  };
}

/** A fake account: GET lists the saved consents, POST saves one. */
function fakeAccount(saved: Array<{ purpose: string; status: string }>, ok = true) {
  const posted: unknown[] = [];
  const fetcher = async (_path: string, init: RequestInit) => {
    if (!ok) return new Response("{}", { status: 503 });
    if (init.method === "POST") {
      const body = JSON.parse(String(init.body)) as { purpose: string; status: string };
      posted.push(body);
      saved = [...saved.filter((r) => r.purpose !== body.purpose), body];
      return new Response("{}", { status: 201 });
    }
    return Response.json({ consents: saved });
  };
  return { fetcher, posted };
}

test("the account's saved choice replaces this device's copy, in both directions", async () => {
  const storage = memoryStorage();
  const on = fakeAccount([{ purpose: PII_REDACTION_PURPOSE, status: "granted" }]);
  assert.equal(await syncPiiRedactionFromAccount("u1", { fetcher: on.fetcher, storage }), true);
  assert.equal(loadPrivacyPreferences(storage).redactPiiBeforeProvider, true);

  const off = fakeAccount([{ purpose: PII_REDACTION_PURPOSE, status: "withdrawn" }]);
  assert.equal(await syncPiiRedactionFromAccount("u1", { fetcher: off.fetcher, storage }), false);
  assert.equal(loadPrivacyPreferences(storage).redactPiiBeforeProvider, false);
  assert.deepEqual([...on.posted, ...off.posted], [], "a saved choice is never overwritten");
});

test("an account with no saved choice takes this device's, if it was on", async () => {
  const storage = memoryStorage();
  setPiiRedactionEnabled(loadPrivacyPreferences(storage), true, storage);
  const account = fakeAccount([{ purpose: "byok_inference", status: "granted" }]);
  assert.equal(
    await syncPiiRedactionFromAccount("u1", { fetcher: account.fetcher, storage }),
    true
  );
  assert.equal(account.posted.length, 1);
  assert.deepEqual(
    { ...(account.posted[0] as object), policyVersion: undefined },
    { purpose: PII_REDACTION_PURPOSE, policyVersion: undefined, status: "granted" }
  );

  const fresh = fakeAccount([]);
  assert.equal(
    await syncPiiRedactionFromAccount("u2", { fetcher: fresh.fetcher, storage: memoryStorage() }),
    false
  );
  assert.deepEqual(fresh.posted, [], "off locally and unset on the account: nothing saved");
});

test("an unreachable account leaves this device's copy alone", async () => {
  const storage = memoryStorage();
  setPiiRedactionEnabled(loadPrivacyPreferences(storage), true, storage);
  const down = fakeAccount([], false);
  assert.equal(await syncPiiRedactionFromAccount("u1", { fetcher: down.fetcher, storage }), null);
  assert.equal(loadPrivacyPreferences(storage).redactPiiBeforeProvider, true);
  assert.equal(await saveAccountPiiRedaction("u1", false, down.fetcher), false);
});
