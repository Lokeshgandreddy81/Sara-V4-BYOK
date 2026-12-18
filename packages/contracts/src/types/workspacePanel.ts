export type WorkspacePanelKind =
  | "roadmap_diff"
  | "lab_dock"
  | "document"
  | "artifact"
  | "connector_feed"
  | "roadmap_block"
  | "benchmark_board";

export type WorkspaceLabDockMode = "coding" | "debug" | "sql" | "draw";

export type WorkspaceArtifactFormat = "mermaid" | "html" | "composite";

export type KnowledgeBlockPlacement = "inline" | "panel";

export type BenchmarkBoardView =
  "overview" | "leaderboard" | "coding_agents" | "comparator" | "evaluation";

export interface RoadmapDiffNodeSummary {
  id: string;
  title: string;
  stageContext?: string | undefined;
}

export interface RoadmapDiffWorkspacePanelPayload {
  kind: "roadmap_diff";
  leftRoadmapId: string;
  rightRoadmapId: string;
  title?: string | undefined;
  leftTitle?: string | undefined;
  rightTitle?: string | undefined;
  sharedNodes?: RoadmapDiffNodeSummary[] | undefined;
  leftOnlyNodes?: RoadmapDiffNodeSummary[] | undefined;
  rightOnlyNodes?: RoadmapDiffNodeSummary[] | undefined;
  recommendedNextNodes?: RoadmapDiffNodeSummary[] | undefined;
}

export interface LabDockWorkspacePanelPayload {
  kind: "lab_dock";
  mode: WorkspaceLabDockMode;
  targetId: string;
  title?: string | undefined;
}

export interface DocumentWorkspacePanelPayload {
  kind: "document";
  title: string;
  chapterId?: string | undefined;
  fileName?: string | undefined;
  page?: number | undefined;
  highlightText?: string | undefined;
  excerpt?: string | undefined;
  mimeType?: string | undefined;
}

export interface ArtifactWorkspacePanelPayload {
  kind: "artifact";
  artifactId?: string | undefined;
  format: WorkspaceArtifactFormat;
  title: string;
  source: string;
}

export interface ConnectorFeedItem {
  id: string;
  label: string;
  status?: string | undefined;
  detail?: string | undefined;
  url?: string | undefined;
}

export interface ConnectorFeedWorkspacePanelPayload {
  kind: "connector_feed";
  connectorId: string;
  title: string;
  summary?: string | undefined;
  items: ConnectorFeedItem[];
}

export interface RoadmapBlockWorkspacePanelPayload {
  kind: "roadmap_block";
  roadmapId: string;
  sectionQuery?: string | undefined;
  nodeIds?: string[] | undefined;
  title: string;
  placement: KnowledgeBlockPlacement;
}

export interface BenchmarkBoardWorkspacePanelPayload {
  kind: "benchmark_board";
  view: BenchmarkBoardView;
  evaluationId?: string | undefined;
  modelIds?: string[] | undefined;
  title: string;
  placement: KnowledgeBlockPlacement;
}

export type KnowledgeBlockPayload =
  RoadmapBlockWorkspacePanelPayload | BenchmarkBoardWorkspacePanelPayload;

export type WorkspacePanelPayload =
  | RoadmapDiffWorkspacePanelPayload
  | LabDockWorkspacePanelPayload
  | DocumentWorkspacePanelPayload
  | ArtifactWorkspacePanelPayload
  | ConnectorFeedWorkspacePanelPayload
  | RoadmapBlockWorkspacePanelPayload
  | BenchmarkBoardWorkspacePanelPayload;
