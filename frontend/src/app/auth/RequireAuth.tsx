import React from "react";
import { LoaderCircle } from "lucide-react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { SaraLogoMark } from "../../features/benchmarks/publicApi";
import { useOnboardingStatus } from "../profile/useOnboardingStatus";
import { useChatAuth } from "./useChatAuth";

const ONBOARDING_PATH = "/onboarding";

/**
 * One loader for the whole auth + profile wait. It keeps the same label and DOM
 * node across both phases, and its content fades in only after a short delay,
 * so fast loads show nothing but the page background instead of a flash.
 */
const BootLoader: React.FC = () => (
  <div
    role="status"
    aria-live="polite"
    data-testid="boot-loader"
    className="sara-boot-loader flex min-h-full w-full flex-col items-center justify-center gap-3.5 bg-[var(--surface-base,#ffffff)] px-4 text-[var(--text-muted,#737373)]"
  >
    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface-raised,#f5f5f5)] text-[var(--text-strong,#171717)] shadow-xs">
      <SaraLogoMark size={22} color="currentColor" aria-hidden="true" />
    </div>
    <div className="flex items-center gap-2 text-[13px] font-medium tracking-tight text-[var(--text-weak,#525252)]">
      <LoaderCircle aria-hidden="true" className="animate-spin opacity-70" size={14} />
      <span>Loading your workspace</span>
    </div>
  </div>
);

export const RequireAuth: React.FC = () => {
  const { user, loading } = useChatAuth();
  const location = useLocation();
  const { status, markDone } = useOnboardingStatus(user?.uid ?? null);

  if (loading || (user && status === "loading")) return <BootLoader />;
  if (!user) return <Navigate to="/sign-in" state={{ from: location }} replace />;

  const onOnboarding = location.pathname === ONBOARDING_PATH;
  // Only accounts created after launch (no completed profile) are sent here.
  if (status === "needed" && !onOnboarding) {
    return <Navigate to={ONBOARDING_PATH} replace />;
  }
  if (status === "done" && onOnboarding) return <Navigate to="/chat" replace />;

  return <Outlet context={{ markOnboardingDone: markDone }} />;
};
