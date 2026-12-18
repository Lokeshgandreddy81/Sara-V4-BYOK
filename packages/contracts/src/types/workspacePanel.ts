export type WorkspacePanelKind =
  "roadmap_diff" | "lab_dock" | "document" | "artifact" | "connector_feed";

export type WorkspaceLabDockMode = "coding" | "debug" | "sql" | "draw";

export type WorkspaceArtifactFormat = "mermaid" | "html" | "composite";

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

export type WorkspacePanelPayload =
  | RoadmapDiffWorkspacePanelPayload
  | LabDockWorkspacePanelPayload
  | DocumentWorkspacePanelPayload
  | ArtifactWorkspacePanelPayload
  | ConnectorFeedWorkspacePanelPayload;
