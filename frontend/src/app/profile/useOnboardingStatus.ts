import { useEffect, useState } from "react";
import { fetchUserProfile } from "./profileApi";

export type OnboardingStatus = "loading" | "needed" | "done";

/**
 * Server-decided onboarding state for the signed-in user. Fails open: if the
 * profile cannot be read, the user is treated as done so nobody is locked out.
 */
export function useOnboardingStatus(userId: string | null): {
  status: OnboardingStatus;
  markDone: () => void;
} {
  const [state, setState] = useState<{ userId: string | null; status: OnboardingStatus }>({
    userId: null,
    status: "loading",
  });

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void fetchUserProfile(userId).then((profile) => {
      if (cancelled) return;
      setState({ userId, status: profile?.needsOnboarding ? "needed" : "done" });
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const status: OnboardingStatus = !userId
    ? "done"
    : state.userId === userId
      ? state.status
      : "loading";
  return { status, markDone: () => setState({ userId, status: "done" }) };
}
