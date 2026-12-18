import type { UpdateUserProfileRequest } from "@charan-interiors/contracts";

/** Mirrors Claude's first-run flow: account basics, notice, usage, work, interests. */
export type OnboardingStepId = "account" | "notice" | "usage" | "work" | "interests";
export const ONBOARDING_STEPS: readonly OnboardingStepId[] = [
  "account",
  "notice",
  "usage",
  "work",
  "interests",
];

/** Steps before this index are required (age + terms + notice); Skip is offered from here on. */
export const FIRST_SKIPPABLE_STEP = ONBOARDING_STEPS.indexOf("usage");

export const USAGE_OPTIONS = ["Personal", "Work", "School"] as const;

export const WORK_OPTIONS = [
  "Software engineering",
  "Data & analytics",
  "Product & design",
  "Research & science",
  "Education",
  "Business & finance",
  "Marketing & content",
  "Student",
  "Other",
] as const;

export const INTEREST_LABELS = [
  "Learn something new",
  "Write code",
  "Write and edit",
  "Analyze data",
  "Plan a roadmap",
  "Research a topic",
] as const;

export interface OnboardingDraft {
  fullName: string;
  displayName: string;
  ageConfirmed: boolean;
  termsAccepted: boolean;
  noticeAcknowledged: boolean;
  usage: string;
  work: string;
  customWork: string;
  interests: string[];
}

export function emptyDraft(fullName = ""): OnboardingDraft {
  return {
    fullName,
    displayName: fullName.trim().split(/\s+/)[0] ?? "",
    ageConfirmed: false,
    termsAccepted: false,
    noticeAcknowledged: false,
    usage: "",
    work: "",
    customWork: "",
    interests: [],
  };
}

export function resolvedWork(draft: OnboardingDraft): string {
  return draft.work === "Other" ? draft.customWork.trim() : draft.work;
}

export function canContinue(step: OnboardingStepId, draft: OnboardingDraft): boolean {
  switch (step) {
    case "account":
      return (
        draft.fullName.trim().length > 0 &&
        draft.displayName.trim().length > 0 &&
        draft.ageConfirmed &&
        draft.termsAccepted
      );
    case "notice":
      return true;
    case "usage":
      return draft.usage.length > 0;
    case "work":
      return resolvedWork(draft).length > 0;
    case "interests":
      return draft.interests.length > 0;
  }
}

/** Profile patch that finishes onboarding with whatever has been collected. */
export function buildCompletionPatch(
  draft: OnboardingDraft,
  now: Date = new Date()
): UpdateUserProfileRequest {
  const stamp = now.toISOString();
  const answers: Record<string, string | string[]> = {};
  const fullName = draft.fullName.trim();
  if (fullName) answers["fullName"] = fullName;
  if (draft.ageConfirmed) answers["ageConfirmedAt"] = stamp;
  if (draft.termsAccepted) answers["termsAcceptedAt"] = stamp;
  if (draft.noticeAcknowledged) answers["noticeAcknowledgedAt"] = stamp;
  if (draft.usage) answers["usage"] = draft.usage;
  if (draft.interests.length > 0) answers["goals"] = draft.interests;

  const patch: UpdateUserProfileRequest = { complete: true, answers };
  const name = draft.displayName.trim();
  const work = resolvedWork(draft);
  if (name) patch.displayName = name;
  if (work) patch.profession = work;
  return patch;
}

/** Skip (offered only after the required steps): keeps what was entered and records the skip. */
export function buildSkipPatch(
  draft: OnboardingDraft,
  now: Date = new Date()
): UpdateUserProfileRequest {
  return { ...buildCompletionPatch(draft, now), skipped: true };
}
