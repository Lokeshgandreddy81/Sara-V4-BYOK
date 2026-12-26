import React from "react";
import { SkillRoadmapPage, type SkillRoadmapPageProps } from "./AiAgentsRoadmapPage";
import {
  GIT_GITHUB_SECTIONS,
  GIT_GITHUB_MARKERS,
  GIT_GITHUB_RELATED_ROADMAPS,
  GIT_GITHUB_CONTINUE_LEARNING,
} from "./gitGithubRoadmapData";

export type GitGithubRoadmapPageProps = Pick<SkillRoadmapPageProps, "onBack" | "onSelectRoadmap">;
export const GitGithubRoadmapPage: React.FC<GitGithubRoadmapPageProps> = (props) => (
  <SkillRoadmapPage
    {...props}
    title="Git & GitHub Roadmap"
    sections={GIT_GITHUB_SECTIONS}
    markers={GIT_GITHUB_MARKERS}
    relatedRoadmaps={GIT_GITHUB_RELATED_ROADMAPS}
    continueLearning={GIT_GITHUB_CONTINUE_LEARNING}
  />
);

export default GitGithubRoadmapPage;
