import assert from "node:assert/strict";
import test from "node:test";
import {
  FIRST_SKIPPABLE_STEP,
  ONBOARDING_STEPS,
  buildCompletionPatch,
  buildSkipPatch,
  canContinue,
  emptyDraft,
  resolvedWork,
} from "./onboardingSteps";

const NOW = new Date("2026-12-18T10:00:00.000Z");

test("the first name is suggested from the full name", () => {
  assert.equal(emptyDraft("Asha Rao").displayName, "Asha");
  assert.equal(emptyDraft("").displayName, "");
});

test("account step needs both names plus age and terms confirmation", () => {
  const filled = { ...emptyDraft("Asha Rao"), ageConfirmed: true, termsAccepted: true };
  assert.equal(canContinue("account", filled), true);
  assert.equal(canContinue("account", { ...filled, ageConfirmed: false }), false);
  assert.equal(canContinue("account", { ...filled, termsAccepted: false }), false);
  assert.equal(canContinue("account", { ...filled, displayName: " " }), false);
  assert.equal(canContinue("account", { ...filled, fullName: "" }), false);
});

test("age, terms and notice come before anything can be skipped", () => {
  assert.deepEqual(ONBOARDING_STEPS.slice(0, FIRST_SKIPPABLE_STEP), ["account", "notice"]);
});

test("usage, work and interests each need an answer; 'Other' uses the typed text", () => {
  const draft = emptyDraft();
  assert.equal(canContinue("usage", draft), false);
  assert.equal(canContinue("usage", { ...draft, usage: "Work" }), true);
  assert.equal(canContinue("work", { ...draft, work: "Other" }), false);
  assert.equal(resolvedWork({ ...draft, work: "Other", customWork: " Chef " }), "Chef");
  assert.equal(canContinue("interests", { ...draft, interests: ["Write code"] }), true);
});

test("completion patch records consent timestamps and answers", () => {
  const patch = buildCompletionPatch(
    {
      ...emptyDraft("Asha Rao"),
      ageConfirmed: true,
      termsAccepted: true,
      noticeAcknowledged: true,
      usage: "Work",
      work: "Software engineering",
      interests: ["Write code"],
    },
    NOW
  );
  assert.deepEqual(patch, {
    complete: true,
    displayName: "Asha",
    profession: "Software engineering",
    answers: {
      fullName: "Asha Rao",
      ageConfirmedAt: NOW.toISOString(),
      termsAcceptedAt: NOW.toISOString(),
      noticeAcknowledgedAt: NOW.toISOString(),
      usage: "Work",
      goals: ["Write code"],
    },
  });
});

test("skip keeps what was entered and records the skip", () => {
  const patch = buildSkipPatch({ ...emptyDraft("Asha"), ageConfirmed: true }, NOW);
  assert.equal(patch.skipped, true);
  assert.equal(patch.complete, true);
  assert.equal(patch.displayName, "Asha");
  assert.equal(patch.answers?.["ageConfirmedAt"], NOW.toISOString());
});
