import { useEffect, useMemo, useState } from "react";
import { fetchUserProfile } from "./profileApi";

export type OnboardingStatus = "loading" | "needed" | "done";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const doneKey = (userId: string) => `sara_onboarding_done_v1_${userId}`;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** True when this device has already seen the server confirm onboarding is done. */
export function readCachedOnboardingDone(
  userId: string,
  storage: StorageLike | null = defaultStorage()
): boolean {
  try {
    return storage?.getItem(doneKey(userId)) === "1";
  } catch {
    return false;
  }
}

export function writeCachedOnboardingDone(
  userId: string,
  done: boolean,
  storage: StorageLike | null = defaultStorage()
): void {
  try {
    if (done) storage?.setItem(doneKey(userId), "1");
    else storage?.removeItem(doneKey(userId));
  } catch {
    // Storage unavailable: the next load waits for the server again.
  }
}

/**
 * Server-decided onboarding state for the signed-in user. Fails open: if the
 * profile cannot be read, the user is treated as done so nobody is locked out.
 *
 * Returning users start as "done" from a per-device cache, so the app opens
 * without waiting on the profile request; the request still runs and corrects
 * the cache (and redirects) if the server says otherwise.
 */
export function useOnboardingStatus(userId: string | null): {
  status: OnboardingStatus;
  markDone: () => void;
} {
  const [state, setState] = useState<{ userId: string | null; status: OnboardingStatus }>({
    userId: null,
    status: "loading",
  });
  const cachedDone = useMemo(() => (userId ? readCachedOnboardingDone(userId) : false), [userId]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void fetchUserProfile(userId).then((profile) => {
      if (cancelled) return;
      const status: OnboardingStatus = profile?.needsOnboarding ? "needed" : "done";
      // Only a real server answer updates the cache; a failed read stays fail-open
      // for this load without teaching the device anything.
      if (profile) writeCachedOnboardingDone(userId, status === "done");
      setState({ userId, status });
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const status: OnboardingStatus = !userId
    ? "done"
    : state.userId === userId
      ? state.status
      : cachedDone
        ? "done"
        : "loading";
  return {
    status,
    markDone: () => {
      if (userId) writeCachedOnboardingDone(userId, true);
      setState({ userId, status: "done" });
    },
  };
}
