import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { RoadmapsScreen } from "./RoadmapsScreen";
import { RoadmapPageErrorBoundary } from "./ErrorBoundary";

export const RoadmapPageContent: React.FC = () => {
  const navigate = useNavigate();
  const { search } = useLocation();

  React.useEffect(() => {
    // Keep deep-link params (?roadmap=frontend&topic=react) through the redirect.
    const params = new URLSearchParams(search);
    params.set("view", "roadmaps");
    navigate(`/chat?${params.toString()}`, { replace: true });
  }, [navigate, search]);

  return <RoadmapsScreen isEmbedded={true} />;
};

export const RoadmapPage: React.FC = () => {
  return (
    <RoadmapPageErrorBoundary>
      <RoadmapPageContent />
    </RoadmapPageErrorBoundary>
  );
};

export default RoadmapPage;
