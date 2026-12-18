import assert from "node:assert/strict";
import test from "node:test";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { MissingOnboardingConsentError, UserProfileRepository } from "./userProfileRepository.js";

const CONSENT = {
  ageConfirmedAt: "2026-12-18T00:00:00.000Z",
  termsAcceptedAt: "2026-12-18T00:00:00.000Z",
};

test("an account with no profile row needs onboarding", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const profile = await new UserProfileRepository(db).get("new-user");
    assert.equal(profile.needsOnboarding, true);
    assert.equal(profile.onboardingCompletedAt, null);
    assert.equal(profile.displayName, "");
  } finally {
    db.close();
  }
});

test("partial saves keep the account in onboarding until completed", async () => {
  const db = openChatDatabase(":memory:");
  const repo = new UserProfileRepository(db);
  try {
    const partial = await repo.save("u1", { displayName: "Asha" });
    assert.equal(partial.displayName, "Asha");
    assert.equal(partial.needsOnboarding, true);

    const done = await repo.save("u1", {
      profession: "Developer",
      answers: { ...CONSENT, goals: ["Write code", "Learn something"] },
      complete: true,
    });
    assert.equal(done.displayName, "Asha");
    assert.equal(done.profession, "Developer");
    assert.deepEqual(done.answers, { ...CONSENT, goals: ["Write code", "Learn something"] });
    assert.equal(done.needsOnboarding, false);
    assert.equal(done.onboardingSkipped, false);
  } finally {
    db.close();
  }
});

test("skipping completes onboarding and is recorded", async () => {
  const db = openChatDatabase(":memory:");
  const repo = new UserProfileRepository(db);
  try {
    const profile = await repo.save("u1", { answers: CONSENT, complete: true, skipped: true });
    assert.equal(profile.needsOnboarding, false);
    assert.equal(profile.onboardingSkipped, true);
  } finally {
    db.close();
  }
});

test("a completed profile cannot be reopened and profiles are owner-scoped", async () => {
  const db = openChatDatabase(":memory:");
  const repo = new UserProfileRepository(db);
  try {
    const first = await repo.save("u1", { answers: CONSENT, complete: true });
    const later = await repo.save("u1", { complete: false, displayName: "Renamed" });
    assert.equal(later.onboardingCompletedAt, first.onboardingCompletedAt);
    assert.equal(later.needsOnboarding, false);
    assert.equal(later.displayName, "Renamed");

    const stranger = await repo.get("u2");
    assert.equal(stranger.needsOnboarding, true);
    assert.equal(stranger.displayName, "");
  } finally {
    db.close();
  }
});

test("later saves merge answers instead of dropping earlier ones", async () => {
  const db = openChatDatabase(":memory:");
  const repo = new UserProfileRepository(db);
  try {
    await repo.save("u1", { answers: CONSENT, complete: true });
    const updated = await repo.save("u1", { answers: { goals: ["Write code"] } });
    assert.deepEqual(updated.answers, { ...CONSENT, goals: ["Write code"] });
  } finally {
    db.close();
  }
});

test("onboarding cannot be completed without age and terms consent", async () => {
  const db = openChatDatabase(":memory:");
  const repo = new UserProfileRepository(db);
  try {
    await assert.rejects(repo.save("u1", { complete: true }), MissingOnboardingConsentError);
    await assert.rejects(
      repo.save("u1", { complete: true, answers: { ageConfirmedAt: CONSENT.ageConfirmedAt } }),
      MissingOnboardingConsentError
    );
    assert.equal((await repo.get("u1")).needsOnboarding, true);
    // Consent saved earlier counts when completing later.
    await repo.save("u1", { answers: CONSENT });
    assert.equal((await repo.save("u1", { complete: true })).needsOnboarding, false);
  } finally {
    db.close();
  }
});
