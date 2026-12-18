import React, { useState } from "react";
import { LoaderCircle, Lock, ShieldCheck, TriangleAlert } from "lucide-react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { saveUserProfile } from "../../../app/profile/profileApi";
import { saveFirstChatGreeting } from "../../../app/profile/firstChatGreeting";
import {
  FIRST_SKIPPABLE_STEP,
  INTEREST_LABELS,
  ONBOARDING_STEPS,
  USAGE_OPTIONS,
  WORK_OPTIONS,
  buildCompletionPatch,
  buildSkipPatch,
  canContinue,
  emptyDraft,
  type OnboardingDraft,
} from "../onboardingSteps";

export interface OnboardingOutletContext {
  markOnboardingDone: () => void;
}

const STEP_COPY = {
  account: {
    title: "Let’s set up your account",
    hint: "Tell us a little about you to get started.",
  },
  notice: {
    title: "A few things to know before you start",
    hint: "Sara is an AI assistant. Keep these in mind as you use it.",
  },
  usage: {
    title: "How do you plan to use Sara?",
    hint: "This helps us tailor your first experience.",
  },
  work: {
    title: "What best describes your work?",
    hint: "Sara will pitch examples and depth to match.",
  },
  interests: {
    title: "What would you like help with?",
    hint: "Pick as many as you like. You can change this later.",
  },
} as const;

const NOTICE_POINTS = [
  {
    icon: TriangleAlert,
    title: "Sara can make mistakes",
    body: "Responses may be inaccurate or incomplete. Check important facts, code and figures before relying on them.",
  },
  {
    icon: Lock,
    title: "Don’t share sensitive information",
    body: "Avoid entering passwords, financial details or other private data you wouldn’t want stored.",
  },
  {
    icon: ShieldCheck,
    title: "Your data, your control",
    body: "You can review or delete your chats at any time.",
  },
] as const;

const chipClass = (selected: boolean) =>
  `rounded-full border px-4 py-2 text-[14px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 ${
    selected
      ? "border-neutral-900 bg-neutral-900 text-white"
      : "border-neutral-300 bg-white text-neutral-800 hover:border-neutral-400 hover:bg-neutral-50"
  }`;

// Global mobile CSS turns every link into a 44px inline-flex tap target; keep in-sentence links inline.
const inlineLinkClass = "!inline !min-h-0 !min-w-0 text-neutral-900 underline underline-offset-2";

const inputClass =
  "h-12 w-full rounded-lg border border-neutral-300 bg-white px-4 text-[15px] text-neutral-900 outline-none transition-colors placeholder:text-neutral-400 focus:border-neutral-900";

const CheckRow: React.FC<{
  checked: boolean;
  onChange: (value: boolean) => void;
  children: React.ReactNode;
}> = ({ checked, onChange, children }) => (
  <label className="flex cursor-pointer items-start gap-3 text-[14px] leading-6 text-neutral-700">
    <input
      type="checkbox"
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
      className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-neutral-900"
    />
    <span>{children}</span>
  </label>
);

export const OnboardingPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useChatAuth();
  const { markOnboardingDone } = useOutletContext<OnboardingOutletContext>();
  const [stepIndex, setStepIndex] = useState(0);
  const [draft, setDraft] = useState<OnboardingDraft>(() => emptyDraft(user?.displayName ?? ""));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const step = ONBOARDING_STEPS[stepIndex] ?? "account";
  const isLast = stepIndex === ONBOARDING_STEPS.length - 1;
  const canSkip = stepIndex >= FIRST_SKIPPABLE_STEP;
  const copy = STEP_COPY[step];
  const update = (patch: Partial<OnboardingDraft>) =>
    setDraft((current) => ({ ...current, ...patch }));

  const finish = async (patch: ReturnType<typeof buildCompletionPatch>) => {
    setSaving(true);
    setError(null);
    try {
      await saveUserProfile(patch, user?.uid);
      if (user?.uid) {
        saveFirstChatGreeting(user.uid, { name: draft.displayName.trim() });
      }
      markOnboardingDone();
      navigate("/chat", { replace: true });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save. Please retry.");
      setSaving(false);
    }
  };

  const next = () => {
    if (!canContinue(step, draft)) return;
    if (step === "notice") update({ noticeAcknowledged: true });
    if (isLast) void finish(buildCompletionPatch(draft));
    else setStepIndex((index) => index + 1);
  };

  const toggleInterest = (label: string) =>
    update({
      interests: draft.interests.includes(label)
        ? draft.interests.filter((item) => item !== label)
        : [...draft.interests, label],
    });

  const primaryLabel =
    step === "notice" ? "Acknowledge & continue" : isLast ? "Get started" : "Continue";

  return (
    <main className="flex min-h-dvh w-full flex-col bg-white text-neutral-900">
      <header className="flex items-center justify-between px-6 py-5 sm:px-10">
        <span className="inline-flex items-center gap-2.5">
          <img src="/logos/brand-logo.png" alt="" className="h-8 w-8 object-contain" />
          <img
            src="/logos/sara.png"
            alt="Sara"
            className="h-[18px] w-auto object-contain brightness-0"
          />
        </span>
        <span className="text-[13px] tabular-nums text-neutral-500" aria-live="polite">
          Step {stepIndex + 1} of {ONBOARDING_STEPS.length}
        </span>
      </header>
      <div
        className="mx-6 flex gap-1.5 sm:mx-10"
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={ONBOARDING_STEPS.length}
        aria-valuenow={stepIndex + 1}
        aria-label="Onboarding progress"
      >
        {ONBOARDING_STEPS.map((id, index) => (
          <span
            key={id}
            className={`h-1 flex-1 rounded-full transition-colors ${index <= stepIndex ? "bg-neutral-900" : "bg-neutral-200"}`}
          />
        ))}
      </div>

      <div className="flex flex-1 justify-center px-6 pb-10 pt-[12vh]">
        <form
          className="w-full max-w-[520px]"
          onSubmit={(event) => {
            event.preventDefault();
            next();
          }}
        >
          <h1 className="m-0 font-serif text-[32px] font-normal leading-[1.1] tracking-tight text-balance text-neutral-950 sm:text-[38px]">
            {copy.title}
          </h1>
          <p className="mt-3 text-[15px] leading-6 text-neutral-600">{copy.hint}</p>

          <div className="mt-8">
            {step === "account" && (
              <div className="flex flex-col gap-5">
                <label className="flex flex-col gap-2 text-[14px] font-medium text-neutral-800">
                  Full name
                  <input
                    autoFocus
                    value={draft.fullName}
                    maxLength={120}
                    autoComplete="name"
                    onChange={(event) => update({ fullName: event.target.value })}
                    placeholder="Your full name"
                    className={inputClass}
                  />
                </label>
                <label className="flex flex-col gap-2 text-[14px] font-medium text-neutral-800">
                  What should Sara call you?
                  <input
                    value={draft.displayName}
                    maxLength={80}
                    autoComplete="given-name"
                    onChange={(event) => update({ displayName: event.target.value })}
                    placeholder="e.g. your first name"
                    className={inputClass}
                  />
                </label>
                <div className="mt-1 flex flex-col gap-3">
                  <CheckRow
                    checked={draft.ageConfirmed}
                    onChange={(value) => update({ ageConfirmed: value })}
                  >
                    I confirm that I am at least 18 years old.
                  </CheckRow>
                  <CheckRow
                    checked={draft.termsAccepted}
                    onChange={(value) => update({ termsAccepted: value })}
                  >
                    I agree to Sara’s{" "}
                    <Link to="/terms" target="_blank" className={inlineLinkClass}>
                      Terms of Service
                    </Link>{" "}
                    and{" "}
                    <Link to="/privacy" target="_blank" className={inlineLinkClass}>
                      Privacy Policy
                    </Link>
                    .
                  </CheckRow>
                </div>
              </div>
            )}

            {step === "notice" && (
              <ul className="m-0 flex list-none flex-col gap-3 p-0">
                {NOTICE_POINTS.map(({ icon: Icon, ...point }) => (
                  <li
                    key={point.title}
                    className="flex gap-3 rounded-xl border border-neutral-200 px-4 py-4"
                  >
                    <Icon
                      size={18}
                      aria-hidden="true"
                      className="mt-0.5 shrink-0 text-neutral-500"
                    />
                    <span>
                      <span className="block text-[15px] font-medium text-neutral-900">
                        {point.title}
                      </span>
                      <span className="mt-1 block text-[14px] leading-6 text-neutral-600">
                        {point.body}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {step === "notice" && (
              <p className="mt-4 text-[13px] leading-5 text-neutral-500">
                Read the{" "}
                <Link to="/privacy" target="_blank" className={inlineLinkClass}>
                  Privacy Policy
                </Link>{" "}
                for how your data is handled.
              </p>
            )}

            {step === "usage" && (
              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label="How you plan to use Sara"
              >
                {USAGE_OPTIONS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={draft.usage === option}
                    onClick={() => update({ usage: option })}
                    className={chipClass(draft.usage === option)}
                  >
                    {option}
                  </button>
                ))}
              </div>
            )}

            {step === "work" && (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap gap-2" role="group" aria-label="Your work">
                  {WORK_OPTIONS.map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={draft.work === option}
                      onClick={() => update({ work: option })}
                      className={chipClass(draft.work === option)}
                    >
                      {option}
                    </button>
                  ))}
                </div>
                {draft.work === "Other" && (
                  <label className="flex flex-col gap-2 text-[14px] font-medium text-neutral-800">
                    Describe your work
                    <input
                      autoFocus
                      value={draft.customWork}
                      maxLength={120}
                      onChange={(event) => update({ customWork: event.target.value })}
                      placeholder="e.g. Chef, Lawyer, Nurse"
                      className={inputClass}
                    />
                  </label>
                )}
              </div>
            )}

            {step === "interests" && (
              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label="What you want help with"
              >
                {INTEREST_LABELS.map((label) => (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={draft.interests.includes(label)}
                    onClick={() => toggleInterest(label)}
                    className={chipClass(draft.interests.includes(label))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {error && (
            <p
              role="alert"
              className="mt-5 rounded-md border border-red-200 bg-red-50 px-3.5 py-3 text-[13px] leading-5 text-red-800"
            >
              {error}
            </p>
          )}

          <div className="mt-10 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {stepIndex > 0 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setStepIndex((index) => index - 1)}
                  className="h-11 cursor-pointer rounded-full border border-neutral-300 bg-white px-5 text-[14px] font-medium text-neutral-800 transition-colors hover:bg-neutral-50 disabled:opacity-60"
                >
                  Back
                </button>
              )}
              {canSkip && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void finish(buildSkipPatch(draft))}
                  className="h-11 cursor-pointer rounded-full border-0 bg-transparent px-3 text-[14px] text-neutral-500 transition-colors hover:text-neutral-900 disabled:opacity-60"
                >
                  Skip for now
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={saving || !canContinue(step, draft)}
              className="inline-flex h-11 min-w-[120px] cursor-pointer items-center justify-center gap-2 rounded-full border-0 bg-neutral-900 px-6 text-[14px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? <LoaderCircle size={16} className="animate-spin" /> : null}
              {primaryLabel}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
};
