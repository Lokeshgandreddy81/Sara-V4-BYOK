import assert from "node:assert/strict";
import test from "node:test";
import { readCachedOnboardingDone, writeCachedOnboardingDone } from "./useOnboardingStatus";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

test("a device remembers onboarding is done per user, and forgets it when told", () => {
  const storage = memoryStorage();
  assert.equal(readCachedOnboardingDone("u1", storage), false);
  writeCachedOnboardingDone("u1", true, storage);
  assert.equal(readCachedOnboardingDone("u1", storage), true);
  assert.equal(readCachedOnboardingDone("u2", storage), false);
  writeCachedOnboardingDone("u1", false, storage);
  assert.equal(readCachedOnboardingDone("u1", storage), false);
});

test("unavailable or throwing storage never claims onboarding is done", () => {
  assert.equal(readCachedOnboardingDone("u1", null), false);
  const throwing = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
    removeItem: () => {
      throw new Error("blocked");
    },
  };
  assert.equal(readCachedOnboardingDone("u1", throwing), false);
  assert.doesNotThrow(() => writeCachedOnboardingDone("u1", true, throwing));
});
