import React from "react";
import { useNavigate } from "react-router-dom";
import { ProjectsScreen } from "./ProjectsScreen";
import { ProjectsPageErrorBoundary } from "./ErrorBoundary";

export const ProjectsPageContent: React.FC = () => {
  const navigate = useNavigate();
  return (
    // Same themed surface the screen gets inside the chat workspace, so the
    // standalone /projects route follows the selected color theme too.
    <div data-chat-surface="opencode" className="w-full h-dvh bg-[var(--surface-base,#ffffff)]">
      <ProjectsScreen
        onOpenProviders={() => navigate("/chat?view=customize&category=Providers")}
        onOpenProjects={() => navigate("/projects")}
        onOpenPlugins={() => navigate("/chat?view=plugins")}
        onOpenBenchmarks={() => navigate("/chat?view=benchmarks")}
        onOpenArtifacts={() => navigate("/chat?view=artifacts")}
      />
    </div>
  );
};

export const ProjectsPage: React.FC = () => {
  return (
    <ProjectsPageErrorBoundary>
      <ProjectsPageContent />
    </ProjectsPageErrorBoundary>
  );
};

export default ProjectsPage;
