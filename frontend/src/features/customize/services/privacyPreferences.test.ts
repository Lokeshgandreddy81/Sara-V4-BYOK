import test from "node:test";
import assert from "node:assert/strict";
import {
  applyPiiRedactionHeader,
  confirmUnredactedImages,
  isUnredactedImagesConsentRequired,
  rememberPiiRedactionOn,
  shouldCheckAccountBeforeSendingImages,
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

test("the redaction header is sent only while redaction is on", () => {
  const storage = createMemoryStorage();
  const off = new Headers();
  applyPiiRedactionHeader(off, storage);
  assert.equal(off.get("X-Sara-Redact-Pii"), "0");

  setPiiRedactionEnabled(loadPrivacyPreferences(storage), true, storage);
  const on = new Headers();
  applyPiiRedactionHeader(on, storage);
  assert.equal(on.get("X-Sara-Redact-Pii"), "1");
});

test("images are sent under redaction only after the user agrees, and never asked about otherwise", () => {
  const storage = createMemoryStorage();
  const questions: string[] = [];
  const answer = (reply: boolean) => (message: string) => {
    questions.push(message);
    return reply;
  };

  assert.equal(
    confirmUnredactedImages(new Headers(), 2, { storage, confirm: answer(false) }),
    true
  );
  assert.equal(questions.length, 0, "redaction off: no question");

  setPiiRedactionEnabled(loadPrivacyPreferences(storage), true, storage);
  assert.equal(
    confirmUnredactedImages(new Headers(), 0, { storage, confirm: answer(false) }),
    true
  );
  assert.equal(questions.length, 0, "no images: no question");

  const declined = new Headers();
  assert.equal(confirmUnredactedImages(declined, 2, { storage, confirm: answer(false) }), false);
  assert.equal(declined.get("X-Sara-Allow-Unredacted-Images"), null);
  assert.match(questions[0]!, /these 2 images/);

  const agreed = new Headers();
  assert.equal(
    confirmUnredactedImages(agreed, 1, {
      storage,
      confirm: answer(true),
      subject: "the scanned pages of this PDF",
    }),
    true
  );
  assert.equal(agreed.get("X-Sara-Allow-Unredacted-Images"), "1");
  assert.match(questions[1]!, /the scanned pages of this PDF/);
});

test("the server's consent answer is recognised by its code", () => {
  assert.equal(isUnredactedImagesConsentRequired({ code: "PII_IMAGES_NEED_CONSENT" }), true);
  assert.equal(isUnredactedImagesConsentRequired({ error: "Other" }), false);
  assert.equal(isUnredactedImagesConsentRequired(null), false);
});

test("images approved in the composer are not asked about again when the request is sent", () => {
  const storage = createMemoryStorage();
  setPiiRedactionEnabled(loadPrivacyPreferences(storage), true, storage);
  const questions: string[] = [];
  const yes = (message: string) => {
    questions.push(message);
    return true;
  };
  const no = (message: string) => {
    questions.push(message);
    return false;
  };
  const photo = { id: "att-photo-1" };
  const pageImage = {};

  assert.equal(confirmUnredactedImages(new Headers(), [photo], { storage, confirm: no }), false);
  assert.equal(confirmUnredactedImages(new Headers(), [photo], { storage, confirm: yes }), true);
  const sent = new Headers();
  assert.equal(confirmUnredactedImages(sent, [photo], { storage, confirm: no }), true);
  assert.equal(sent.get("X-Sara-Allow-Unredacted-Images"), "1", "approved earlier: header set");
  assert.equal(questions.length, 2, "no third question for the approved photo");

  assert.equal(
    confirmUnredactedImages(new Headers(), [photo, pageImage], { storage, confirm: no }),
    false
  );
  assert.match(questions[2]!, /this image/, "asks only about the image not yet approved");
});

test("a device whose copy says off learns from the server that redaction is on", () => {
  const storage = createMemoryStorage();
  rememberPiiRedactionOn(storage);
  assert.equal(loadPrivacyPreferences(storage).redactPiiBeforeProvider, true);
});

test("images are held for an account check only while this device's copy says off", () => {
  const storage = createMemoryStorage();
  assert.equal(shouldCheckAccountBeforeSendingImages(0, storage), false, "no images: send");
  assert.equal(shouldCheckAccountBeforeSendingImages(2, storage), true, "copy off: check first");
  rememberPiiRedactionOn(storage);
  assert.equal(shouldCheckAccountBeforeSendingImages(2, storage), false, "copy on: ask directly");
});
