import React from "react";
import { GitPullRequest } from "lucide-react";
import { BestPracticeRoadmapPage } from "../../../components/BestPracticeRoadmapPage";
import {
  CODE_REVIEW_CONTINUE_LEARNING,
  CODE_REVIEW_MARKERS,
  CODE_REVIEW_METRICS,
  CODE_REVIEW_RELATED_ROADMAPS,
  CODE_REVIEW_SECTIONS,
} from "./codeReviewBestPracticeData";

export interface CodeReviewBestPracticeRoadmapPageProps {
  onBack?: () => void;
  backLabel?: string;
  onSelectRoadmap?: (roadmapId: string) => void;
}

export const CodeReviewBestPracticeRoadmapPage: React.FC<CodeReviewBestPracticeRoadmapPageProps> = (
  props
) => (
  <BestPracticeRoadmapPage
    roadmapId="best-practice-code-review"
    title="Code Review Best Practices"
    badgeIcon={<GitPullRequest size={14} className="text-emerald-700" />}
    sections={CODE_REVIEW_SECTIONS}
    markers={CODE_REVIEW_MARKERS}
    metrics={CODE_REVIEW_METRICS}
    relatedRoadmaps={CODE_REVIEW_RELATED_ROADMAPS}
    continueLearning={CODE_REVIEW_CONTINUE_LEARNING}
    {...props}
  />
);

export default CodeReviewBestPracticeRoadmapPage;
