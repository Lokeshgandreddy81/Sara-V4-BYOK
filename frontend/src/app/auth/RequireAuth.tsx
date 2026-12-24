import React from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { BootScreen } from "../components/BootScreen";
import { useOnboardingStatus } from "../profile/useOnboardingStatus";
import { useChatAuth } from "./useChatAuth";

const ONBOARDING_PATH = "/onboarding";

export const RequireAuth: React.FC = () => {
  const { user, loading } = useChatAuth();
  const location = useLocation();
  const { status, markDone } = useOnboardingStatus(user?.uid ?? null);

  if (loading || (user && status === "loading")) return <BootScreen />;
  if (!user) return <Navigate to="/sign-in" state={{ from: location }} replace />;

  const onOnboarding = location.pathname === ONBOARDING_PATH;
  // Only accounts created after launch (no completed profile) are sent here.
  if (status === "needed" && !onOnboarding) {
    return <Navigate to={ONBOARDING_PATH} replace />;
  }
  if (status === "done" && onOnboarding) return <Navigate to="/chat" replace />;

  return <Outlet context={{ markOnboardingDone: markDone }} />;
};
