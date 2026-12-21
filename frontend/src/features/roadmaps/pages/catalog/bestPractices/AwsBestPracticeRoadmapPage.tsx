import React from "react";
import { ShieldCheck } from "lucide-react";
import { BestPracticeRoadmapPage } from "../../../components/BestPracticeRoadmapPage";
import {
  AWS_BEST_PRACTICE_CONTINUE_LEARNING,
  AWS_BEST_PRACTICE_MARKERS,
  AWS_BEST_PRACTICE_METRICS,
  AWS_BEST_PRACTICE_RELATED_ROADMAPS,
  AWS_BEST_PRACTICE_SECTIONS,
} from "./awsBestPracticeData";

export interface AwsBestPracticeRoadmapPageProps {
  onBack?: () => void;
  backLabel?: string;
  onSelectRoadmap?: (roadmapId: string) => void;
}

export const AwsBestPracticeRoadmapPage: React.FC<AwsBestPracticeRoadmapPageProps> = (props) => (
  <BestPracticeRoadmapPage
    roadmapId="best-practice-aws"
    title="AWS Best Practices"
    badgeIcon={<ShieldCheck size={14} className="text-emerald-700" />}
    sections={AWS_BEST_PRACTICE_SECTIONS}
    markers={AWS_BEST_PRACTICE_MARKERS}
    metrics={AWS_BEST_PRACTICE_METRICS}
    relatedRoadmaps={AWS_BEST_PRACTICE_RELATED_ROADMAPS}
    continueLearning={AWS_BEST_PRACTICE_CONTINUE_LEARNING}
    {...props}
  />
);

export default AwsBestPracticeRoadmapPage;
