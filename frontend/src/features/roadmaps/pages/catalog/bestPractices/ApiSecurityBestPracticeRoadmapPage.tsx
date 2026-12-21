import React from "react";
import { ShieldCheck } from "lucide-react";
import { BestPracticeRoadmapPage } from "../../../components/BestPracticeRoadmapPage";
import {
  API_SECURITY_CONTINUE_LEARNING,
  API_SECURITY_MARKERS,
  API_SECURITY_METRICS,
  API_SECURITY_RELATED_ROADMAPS,
  API_SECURITY_SECTIONS,
} from "./apiSecurityBestPracticeData";

export interface ApiSecurityBestPracticeRoadmapPageProps {
  onBack?: () => void;
  backLabel?: string;
  onSelectRoadmap?: (roadmapId: string) => void;
}

export const ApiSecurityBestPracticeRoadmapPage: React.FC<
  ApiSecurityBestPracticeRoadmapPageProps
> = (props) => (
  <BestPracticeRoadmapPage
    roadmapId="best-practice-api-security"
    title="API Security Best Practices"
    badgeIcon={<ShieldCheck size={14} className="text-emerald-700" />}
    sections={API_SECURITY_SECTIONS}
    markers={API_SECURITY_MARKERS}
    metrics={API_SECURITY_METRICS}
    relatedRoadmaps={API_SECURITY_RELATED_ROADMAPS}
    continueLearning={API_SECURITY_CONTINUE_LEARNING}
    {...props}
  />
);

export default ApiSecurityBestPracticeRoadmapPage;
