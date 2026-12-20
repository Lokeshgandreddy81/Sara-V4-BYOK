import test from "node:test";
import assert from "node:assert/strict";
import {
  DPDP_POLICY_VERSION,
  PRIVACY_PREFERENCES_STORAGE_KEY,
  createDefaultPrivacyPreferences,
  loadPrivacyPreferences,
  setPiiRedactionEnabled,
  updateDpdpConsent,
  type StorageLike,
} from "./privacyPreferences";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

test("createDefaultPrivacyPreferences returns safe opt-in defaults", () => {
  const defaults = createDefaultPrivacyPreferences();
  assert.equal(defaults.redactPiiBeforeProvider, false);
  assert.equal(defaults.dpdpConsentGranted, false);
  assert.equal(defaults.dpdpConsentVersion, DPDP_POLICY_VERSION);
  assert.equal(defaults.dpdpConsentUpdatedAt, null);
  assert.equal(defaults.purposes.analyticsTelemetry, false);
});

test("setPiiRedactionEnabled persists redaction toggle cleanly", () => {
  const storage = createMemoryStorage();
  const initial = loadPrivacyPreferences(storage);
  const updated = setPiiRedactionEnabled(initial, true, storage);
  assert.equal(updated.redactPiiBeforeProvider, true);

  const reloaded = loadPrivacyPreferences(storage);
  assert.equal(reloaded.redactPiiBeforeProvider, true);
});

test("updateDpdpConsent records consent status, timestamp, and purposes", () => {
  const storage = createMemoryStorage();
  const initial = loadPrivacyPreferences(storage);
  const granted = updateDpdpConsent(
    initial,
    {
      granted: true,
      purposes: { analyticsTelemetry: true },
      nowMs: 1_766_230_000_000,
    },
    storage
  );
  assert.equal(granted.dpdpConsentGranted, true);
  assert.equal(granted.dpdpConsentUpdatedAt, 1_766_230_000_000);
  assert.equal(granted.purposes.analyticsTelemetry, true);

  const withdrawn = updateDpdpConsent(
    granted,
    { granted: false, nowMs: 1_766_230_100_000 },
    storage
  );
  assert.equal(withdrawn.dpdpConsentGranted, false);
  assert.equal(withdrawn.dpdpConsentUpdatedAt, 1_766_230_100_000);
});

test("loadPrivacyPreferences falls back to defaults on corrupted JSON", () => {
  const storage = createMemoryStorage();
  storage.setItem(PRIVACY_PREFERENCES_STORAGE_KEY, "{not-valid-json");
  const loaded = loadPrivacyPreferences(storage);
  assert.equal(loaded.redactPiiBeforeProvider, false);
  assert.equal(loaded.dpdpConsentGranted, false);
});
