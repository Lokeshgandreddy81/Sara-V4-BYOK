import { z } from "zod";

const NonWhitespaceStringSchema = z
  .string()
  .regex(/\S/, "Value must contain at least one non-whitespace character.");

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export const SafeHttpUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2_048)
  .refine(isSafeHttpUrl, "URL must use http:// or https://.");

export const WorkspaceLabDockModeSchema = z.enum(["coding", "debug", "sql", "draw"]);

export const WorkspaceArtifactFormatSchema = z.enum(["mermaid", "html", "composite"]);

export const RoadmapDiffNodeSummarySchema = z
  .object({
    id: z.string().trim().min(1).max(200),
    title: z.string().trim().min(1).max(300),
    stageContext: z.string().trim().min(1).max(300).optional(),
  })
  .strict();

export const RoadmapDiffWorkspacePanelPayloadSchema = z
  .object({
    kind: z.literal("roadmap_diff"),
    leftRoadmapId: z.string().trim().min(1).max(120),
    rightRoadmapId: z.string().trim().min(1).max(120),
    title: z.string().trim().min(1).max(300).optional(),
    leftTitle: z.string().trim().min(1).max(300).optional(),
    rightTitle: z.string().trim().min(1).max(300).optional(),
    sharedNodes: z.array(RoadmapDiffNodeSummarySchema).max(200).optional(),
    leftOnlyNodes: z.array(RoadmapDiffNodeSummarySchema).max(200).optional(),
    rightOnlyNodes: z.array(RoadmapDiffNodeSummarySchema).max(200).optional(),
    recommendedNextNodes: z.array(RoadmapDiffNodeSummarySchema).max(12).optional(),
  })
  .strict();

export const LabDockWorkspacePanelPayloadSchema = z
  .object({
    kind: z.literal("lab_dock"),
    mode: WorkspaceLabDockModeSchema,
    targetId: z.string().trim().min(1).max(200),
    title: z.string().trim().min(1).max(300).optional(),
  })
  .strict();

export const DocumentWorkspacePanelPayloadSchema = z
  .object({
    kind: z.literal("document"),
    title: z.string().trim().min(1).max(300),
    chapterId: z.string().trim().min(1).max(200).optional(),
    fileName: z.string().trim().min(1).max(300).optional(),
    page: z.number().int().min(1).max(10_000).optional(),
    highlightText: z.string().trim().min(1).max(4_000).optional(),
    excerpt: z.string().trim().min(1).max(16_000).optional(),
    mimeType: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const ArtifactWorkspacePanelPayloadSchema = z
  .object({
    kind: z.literal("artifact"),
    artifactId: z.string().trim().min(1).max(200).optional(),
    format: WorkspaceArtifactFormatSchema,
    title: z.string().trim().min(1).max(300),
    source: NonWhitespaceStringSchema.max(200_000),
  })
  .strict();

export const ConnectorFeedItemSchema = z
  .object({
    id: z.string().trim().min(1).max(200),
    label: z.string().trim().min(1).max(400),
    status: z.string().trim().min(1).max(120).optional(),
    detail: z.string().trim().min(1).max(2_000).optional(),
    url: SafeHttpUrlSchema.optional(),
  })
  .strict();

export const ConnectorFeedWorkspacePanelPayloadSchema = z
  .object({
    kind: z.literal("connector_feed"),
    connectorId: z.string().trim().min(1).max(120),
    title: z.string().trim().min(1).max(300),
    summary: z.string().trim().min(1).max(2_000).optional(),
    items: z.array(ConnectorFeedItemSchema).max(100),
  })
  .strict();

export const WorkspacePanelPayloadSchema = z.discriminatedUnion("kind", [
  RoadmapDiffWorkspacePanelPayloadSchema,
  LabDockWorkspacePanelPayloadSchema,
  DocumentWorkspacePanelPayloadSchema,
  ArtifactWorkspacePanelPayloadSchema,
  ConnectorFeedWorkspacePanelPayloadSchema,
]);
