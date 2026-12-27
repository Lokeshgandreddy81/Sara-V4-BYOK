import React, { useEffect } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useLocation,
  useNavigate,
  useNavigationType,
} from "react-router-dom";
import { AppProvider, useAppContext } from "./features/chapters/publicApi";
import { ChatAuthProvider } from "./app/auth/ChatAuthContext";
import { useChatAuth } from "./app/auth/useChatAuth";
import { RequireAuth } from "./app/auth/RequireAuth";
import { PageRoute } from "./app/components/PageRoute";
import { BootScreen } from "./app/components/BootScreen";
import { hasStoredAuthSession } from "./app/integrations/supabaseAuth";
import { lazyWithRetry } from "./app/components/lazyWithRetry";

import { LandingPageSkeleton } from "./features/marketing/pages/LandingPage/loading";
import { ResultsPageSkeleton } from "./features/chapters/pages/ResultsPage/loading";
import { RoadmapPageSkeleton } from "./features/roadmaps/pages/RoadmapPage/loading";
import { BenchmarksPageSkeleton } from "./features/benchmarks/pages/BenchmarksPage/loading";
import { ProjectsPageSkeleton } from "./features/projects/pages/ProjectsPage/loading";
import { ScheduledPageSkeleton } from "./features/scheduled/pages/ScheduledPage/loading";
import { CodingAgentsPageSkeleton } from "./features/benchmarks/pages/CodingAgentsPage/loading";

const LandingPage = lazyWithRetry(() =>
  import("./features/marketing/pages/LandingPage").then(({ LandingPage }) => ({
    default: LandingPage,
  }))
);
const FeaturesPage = lazyWithRetry(() =>
  import("./features/marketing/publicApi").then(({ FeaturesPage }) => ({
    default: FeaturesPage,
  }))
);
const PricingPage = lazyWithRetry(() =>
  import("./features/marketing/publicApi").then(({ PricingPage }) => ({
    default: PricingPage,
  }))
);
const InsightsPage = lazyWithRetry(() =>
  import("./features/marketing/publicApi").then(({ InsightsPage }) => ({
    default: InsightsPage,
  }))
);
const DocsPage = lazyWithRetry(() =>
  import("./features/marketing/publicApi").then(({ DocsPage }) => ({
    default: DocsPage,
  }))
);
const ResultsPage = lazyWithRetry(() =>
  import("./features/chapters/pages/ResultsPage").then(({ ResultsPage }) => ({
    default: ResultsPage,
  }))
);
const RoadmapPage = lazyWithRetry(() =>
  import("./features/roadmaps/pages/RoadmapPage").then(({ RoadmapPage }) => ({
    default: RoadmapPage,
  }))
);
const BenchmarksPage = lazyWithRetry(() =>
  import("./features/benchmarks/pages/BenchmarksPage").then(({ BenchmarksPage }) => ({
    default: BenchmarksPage,
  }))
);
const loadChatPage = () => import("./features/chat/pages/ChatPage");
const ChatPage = lazyWithRetry(() =>
  loadChatPage().then((mod) => ({ default: mod.ChatPage ?? mod.default }))
);
// Opening /chat directly, or / as a returning user (who is sent on to /chat): fetch the chat
// chunk alongside the session and profile checks instead of after them, so the boot screen
// rarely has to show. A failure here is ignored; the lazy route retries and recovers on its own.
if (
  typeof window !== "undefined" &&
  (window.location.pathname.startsWith("/chat") ||
    (window.location.pathname === "/" && hasStoredAuthSession()))
) {
  void loadChatPage().catch(() => undefined);
}
const ProjectsPage = lazyWithRetry(() =>
  import("./features/projects/pages/ProjectsPage").then(({ ProjectsPage }) => ({
    default: ProjectsPage,
  }))
);
const ScheduledPage = lazyWithRetry(() =>
  import("./features/scheduled/pages/ScheduledPage").then(({ ScheduledPage }) => ({
    default: ScheduledPage,
  }))
);
const CodingAgentsPage = lazyWithRetry(() =>
  import("./features/benchmarks/pages/CodingAgentsPage").then(({ CodingAgentsPage }) => ({
    default: CodingAgentsPage,
  }))
);
const AuthPage = lazyWithRetry(() =>
  import("./features/auth").then(({ AuthPage }) => ({ default: AuthPage }))
);
const OnboardingPage = lazyWithRetry(() =>
  import("./features/onboarding").then(({ OnboardingPage }) => ({ default: OnboardingPage }))
);
const AuthCallbackPage = lazyWithRetry(() =>
  import("./features/auth").then(({ AuthCallbackPage }) => ({
    default: AuthCallbackPage,
  }))
);
const ResetPasswordPage = lazyWithRetry(() =>
  import("./features/auth").then(({ ResetPasswordPage }) => ({
    default: ResetPasswordPage,
  }))
);
const PrivacyPolicyPage = lazyWithRetry(() =>
  import("./features/legal").then(({ PrivacyPolicyPage }) => ({
    default: PrivacyPolicyPage,
  }))
);
const TermsOfServicePage = lazyWithRetry(() =>
  import("./features/legal").then(({ TermsOfServicePage }) => ({
    default: TermsOfServicePage,
  }))
);

const HomeRoute: React.FC<{ allowChatClose?: boolean }> = ({ allowChatClose = false }) => {
  const { user, loading } = useChatAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const isChatCloseLanding =
    allowChatClose && navigationType === "REPLACE" && location.state?.source === "chat-close";

  useEffect(() => {
    if (!user || !isChatCloseLanding) return;

    // Safari can keep this in-app landing route mounted while its tab is in the background.
    const resumeChat = () => {
      if (document.visibilityState === "visible") {
        navigate("/chat", { replace: true });
      }
    };

    window.addEventListener("focus", resumeChat);
    document.addEventListener("visibilitychange", resumeChat);
    return () => {
      window.removeEventListener("focus", resumeChat);
      document.removeEventListener("visibilitychange", resumeChat);
    };
  }, [isChatCloseLanding, navigate, user]);

  // A returning user is about to be sent to /chat: wait on the same quiet boot screen the chat
  // uses, not the black landing-page skeleton, so opening Sara never flashes dark.
  if (loading) return hasStoredAuthSession() ? <BootScreen /> : <LandingPageSkeleton />;
  if (user && !isChatCloseLanding) {
    return <Navigate to="/chat" replace />;
  }

  return (
    <PageRoute name="Home" fallback={<LandingPageSkeleton />}>
      <LandingPage />
    </PageRoute>
  );
};

export const AppShell: React.FC = () => {
  const { engineOutput } = useAppContext();

  return (
    <>
      <Routes>
        <Route
          path="/sign-in"
          element={
            <PageRoute name="Sign in" fallback={<div className="min-h-screen bg-white" />}>
              <AuthPage />
            </PageRoute>
          }
        />
        <Route path="/create-account" element={<Navigate to="/sign-in" replace />} />
        <Route path="/verify-email" element={<Navigate to="/sign-in" replace />} />
        <Route path="/auth/confirm" element={<Navigate to="/sign-in" replace />} />
        <Route
          path="/auth/callback"
          element={
            <PageRoute
              name="Finishing sign in"
              fallback={<div className="min-h-screen bg-white" />}
            >
              <AuthCallbackPage />
            </PageRoute>
          }
        />
        <Route
          path="/reset-password"
          element={
            <PageRoute name="Reset password" fallback={<div className="min-h-dvh bg-white" />}>
              <ResetPasswordPage />
            </PageRoute>
          }
        />
        <Route path="/login" element={<Navigate to="/sign-in" replace />} />
        <Route path="/signup" element={<Navigate to="/sign-in" replace />} />
        <Route
          path="/privacy"
          element={
            <PageRoute name="Privacy Policy" fallback={<div className="h-screen h-dvh bg-black" />}>
              <PrivacyPolicyPage />
            </PageRoute>
          }
        />
        <Route path="/privacy-policy" element={<Navigate to="/privacy" replace />} />
        <Route
          path="/terms"
          element={
            <PageRoute
              name="Terms of Service"
              fallback={<div className="h-screen h-dvh bg-black" />}
            >
              <TermsOfServicePage />
            </PageRoute>
          }
        />
        <Route path="/terms-of-service" element={<Navigate to="/terms" replace />} />
        <Route path="/" element={<HomeRoute />} />
        <Route path="/welcome" element={<HomeRoute allowChatClose />} />
        <Route
          path="/features"
          element={
            <PageRoute name="Product" fallback={<LandingPageSkeleton />}>
              <FeaturesPage />
            </PageRoute>
          }
        />
        <Route
          path="/pricing"
          element={
            <PageRoute name="Pricing" fallback={<LandingPageSkeleton />}>
              <PricingPage />
            </PageRoute>
          }
        />
        <Route
          path="/docs"
          element={
            <PageRoute name="Docs" fallback={<LandingPageSkeleton />}>
              <DocsPage />
            </PageRoute>
          }
        />
        <Route element={<RequireAuth />}>
          <Route
            path="/onboarding"
            element={
              <PageRoute name="Onboarding" fallback={<div className="min-h-dvh bg-white" />}>
                <OnboardingPage />
              </PageRoute>
            }
          />
          <Route
            path="/insights"
            element={
              <PageRoute name="Insights" fallback={<LandingPageSkeleton />}>
                <InsightsPage />
              </PageRoute>
            }
          />
          <Route
            path="/results"
            element={
              <PageRoute name="Results" fallback={<ResultsPageSkeleton />}>
                <ResultsPage />
              </PageRoute>
            }
          />
          <Route
            path="/roadmap"
            element={
              <PageRoute name="Roadmap" fallback={<RoadmapPageSkeleton />}>
                <RoadmapPage />
              </PageRoute>
            }
          />
          <Route
            path="/benchmarks"
            element={
              <PageRoute name="Benchmarks" fallback={<BenchmarksPageSkeleton />}>
                <BenchmarksPage />
              </PageRoute>
            }
          />
          <Route
            path="/chat"
            element={
              <PageRoute name="Chat" fallback={<BootScreen />}>
                <ChatPage chapters={engineOutput.computedRows} />
              </PageRoute>
            }
          />
          <Route
            path="/projects"
            element={
              <PageRoute name="Projects" fallback={<ProjectsPageSkeleton />}>
                <ProjectsPage />
              </PageRoute>
            }
          />
          <Route
            path="/scheduled"
            element={
              <PageRoute name="Scheduled tasks" fallback={<ScheduledPageSkeleton />}>
                <ScheduledPage />
              </PageRoute>
            }
          />
          <Route path="/image-arena" element={<Navigate to="/benchmarks" replace />} />
          <Route
            path="/coding-agents"
            element={
              <PageRoute name="Coding agents" fallback={<CodingAgentsPageSkeleton />}>
                <CodingAgentsPage />
              </PageRoute>
            }
          />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
};

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <ChatAuthProvider>
          <AppShell />
        </ChatAuthProvider>
      </AppProvider>
    </BrowserRouter>
  );
}
