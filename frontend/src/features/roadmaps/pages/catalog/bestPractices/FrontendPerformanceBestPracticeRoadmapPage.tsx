import React from "react";
import { Gauge } from "lucide-react";
import { BestPracticeRoadmapPage } from "../../../components/BestPracticeRoadmapPage";
import {
  FRONTEND_PERFORMANCE_CONTINUE_LEARNING,
  FRONTEND_PERFORMANCE_MARKERS,
  FRONTEND_PERFORMANCE_METRICS,
  FRONTEND_PERFORMANCE_RELATED_ROADMAPS,
  FRONTEND_PERFORMANCE_SECTIONS,
} from "./frontendPerformanceBestPracticeData";

export interface FrontendPerformanceBestPracticeRoadmapPageProps {
  onBack?: () => void;
  backLabel?: string;
  onSelectRoadmap?: (roadmapId: string) => void;
}

export const FrontendPerformanceBestPracticeRoadmapPage: React.FC<
  FrontendPerformanceBestPracticeRoadmapPageProps
> = (props) => (
  <BestPracticeRoadmapPage
    roadmapId="best-practice-frontend-performance"
    title="Frontend Performance"
    badgeIcon={<Gauge size={14} className="text-emerald-700" />}
    sections={FRONTEND_PERFORMANCE_SECTIONS}
    markers={FRONTEND_PERFORMANCE_MARKERS}
    metrics={FRONTEND_PERFORMANCE_METRICS}
    relatedRoadmaps={FRONTEND_PERFORMANCE_RELATED_ROADMAPS}
    continueLearning={FRONTEND_PERFORMANCE_CONTINUE_LEARNING}
    {...props}
  />
);

export default FrontendPerformanceBestPracticeRoadmapPage;
