export type RoadmapResourceKind = "roadmap" | "official" | "docs" | "article" | "video" | "course";

export interface RoadmapFreeResource {
  kind: RoadmapResourceKind;
  title: string;
  url?: string;
  roadmapId?: string;
}

export interface RoadmapNodeGuide {
  description: string;
  resources: readonly RoadmapFreeResource[];
}

export type RoleNodeGuideMap = Record<string, RoadmapNodeGuide>;
