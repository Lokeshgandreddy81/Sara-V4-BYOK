import React from "react";
import { LoaderCircle } from "lucide-react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useOnboardingStatus } from "../profile/useOnboardingStatus";
import { useChatAuth } from "./useChatAuth";

const ONBOARDING_PATH = "/onboarding";

const Spinner: React.FC<{ label: string }> = ({ label }) => (
  <div className="flex min-h-screen items-center justify-center bg-white text-neutral-400">
    <LoaderCircle aria-label={label} className="animate-spin" size={22} />
  </div>
);

export const RequireAuth: React.FC = () => {
  const { user, loading } = useChatAuth();
  const location = useLocation();
  const { status, markDone } = useOnboardingStatus(user?.uid ?? null);

  if (loading) return <Spinner label="Checking your session" />;
  if (!user) return <Navigate to="/sign-in" state={{ from: location }} replace />;
  if (status === "loading") return <Spinner label="Loading your profile" />;

  const onOnboarding = location.pathname === ONBOARDING_PATH;
  // Only accounts created after launch (no completed profile) are sent here.
  if (status === "needed" && !onOnboarding) {
    return <Navigate to={ONBOARDING_PATH} replace />;
  }
  if (status === "done" && onOnboarding) return <Navigate to="/chat" replace />;

  return <Outlet context={{ markOnboardingDone: markDone }} />;
};
