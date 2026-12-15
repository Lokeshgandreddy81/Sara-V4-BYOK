import { z } from "zod";
import { PROVIDER_IDS } from "../types/models.js";

export const PROMPT_GENIE_BUILTIN_PRESET_IDS = [
  "balanced",
  "structured",
  "concise",
  "code_spec",
  "swarm_ready",
] as const;

export const PROMPT_GENIE_PRESET_IDS = [...PROMPT_GENIE_BUILTIN_PRESET_IDS, "custom"] as const;

export const PROMPT_GENIE_MAX_DRAFT_LENGTH = 20_000;
export const PROMPT_GENIE_MAX_CUSTOM_INSTRUCTION_LENGTH = 16_000;
export const PROMPT_GENIE_MAX_TEMPLATE_OVERRIDE_LENGTH = 16_000;
export const PROMPT_GENIE_MAX_CUSTOM_PRESETS = 20;
export const PROMPT_GENIE_MAX_ATTACHMENTS = 10;
export const PROMPT_GENIE_MAX_QUOTES = 5;
export const PROMPT_GENIE_MAX_QUOTE_PREVIEW_LENGTH = 240;
export const PROMPT_GENIE_MAX_CLARIFICATIONS = 3;
export const PROMPT_GENIE_MAX_IMPROVEMENT_TAGS = 3;
export const PROMPT_GENIE_MAX_LOCKED_SEGMENTS = 8;
export const PROMPT_GENIE_MAX_LOCKED_SEGMENT_LENGTH = 4_000;
export const PROMPT_GENIE_MAX_MISS_NOTE_LENGTH = 300;

export const PROMPT_GENIE_MISS_REASONS = [
  "too_verbose",
  "missed_constraint",
  "wrong_format",
  "ignored_attachment",
  "too_shallow",
] as const;

export const PromptGenieBuiltInPresetIdSchema = z.enum(PROMPT_GENIE_BUILTIN_PRESET_IDS);
export const PromptGeniePresetIdSchema = z.enum(PROMPT_GENIE_PRESET_IDS);
export const PromptGenieMissReasonSchema = z.enum(PROMPT_GENIE_MISS_REASONS);

export const PromptGenieMissFeedbackSchema = z.object({
  reason: PromptGenieMissReasonSchema,
  note: z.string().trim().min(1).max(PROMPT_GENIE_MAX_MISS_NOTE_LENGTH).optional(),
});

export const PromptGenieAttachmentMetaSchema = z.object({
  name: z.string().trim().min(1).max(160),
  mimeType: z.string().trim().min(1).max(120).optional(),
  size: z.number().int().nonnegative().max(500_000_000).optional(),
});

export const PromptGenieQuoteMetaSchema = z.object({
  textPreview: z.string().trim().min(1).max(PROMPT_GENIE_MAX_QUOTE_PREVIEW_LENGTH),
  sourceLabel: z.string().trim().min(1).max(120).optional(),
});

export const PromptGenieWorkspaceContextSchema = z.object({
  projectName: z.string().trim().min(1).max(120).optional(),
  chapterTitle: z.string().trim().min(1).max(160).optional(),
  activeTeamName: z.string().trim().min(1).max(80).optional(),
  activeTeamRoles: z.array(z.string().trim().min(1).max(60)).max(12).optional(),
});

export const PromptGenieComposerContextSchema = z.object({
  swarmMode: z.enum(["auto", "swarm", "off", "plan"]).optional(),
  sandboxPolicy: z.enum(["ask", "auto"]).optional(),
  hasAttachments: z.boolean().optional(),
  quoteCount: z.number().int().nonnegative().max(50).optional(),
  includeAttachedContext: z.boolean().optional(),
  attachments: z
    .array(PromptGenieAttachmentMetaSchema)
    .max(PROMPT_GENIE_MAX_ATTACHMENTS)
    .optional(),
  quotes: z.array(PromptGenieQuoteMetaSchema).max(PROMPT_GENIE_MAX_QUOTES).optional(),
  workspaceContext: PromptGenieWorkspaceContextSchema.optional(),
});

export const PromptGenieRequestSchema = z
  .object({
    draftPrompt: z
      .string()
      .min(1, "Draft prompt cannot be empty.")
      .max(PROMPT_GENIE_MAX_DRAFT_LENGTH, "Draft prompt exceeds the 20,000 character limit.")
      .refine((value) => value.trim().length > 0, "Draft prompt cannot be empty."),
    presetId: PromptGeniePresetIdSchema.default("balanced"),
    customInstruction: z
      .string()
      .trim()
      .max(
        PROMPT_GENIE_MAX_CUSTOM_INSTRUCTION_LENGTH,
        "Custom instruction exceeds the 16,000 character limit."
      )
      .optional(),
    userTemplateOverride: z
      .string()
      .trim()
      .max(
        PROMPT_GENIE_MAX_TEMPLATE_OVERRIDE_LENGTH,
        "Template override exceeds the 16,000 character limit."
      )
      .optional(),
    providerId: z.enum(PROVIDER_IDS).optional(),
    modelId: z.string().trim().min(1).max(200).optional(),
    customModel: z.string().trim().min(1).max(200).optional(),
    composerContext: PromptGenieComposerContextSchema.optional(),
    lockedSegments: z
      .array(
        z
          .string()
          .min(1)
          .max(PROMPT_GENIE_MAX_LOCKED_SEGMENT_LENGTH)
          .refine((value) => value.trim().length > 0, "Locked segment cannot be blank.")
      )
      .max(PROMPT_GENIE_MAX_LOCKED_SEGMENTS)
      .optional(),
    missFeedback: PromptGenieMissFeedbackSchema.optional(),
  })
  .superRefine((request, context) => {
    if (request.modelId === "custom-model" && (!request.customModel || !request.providerId)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Custom model upgrades require both customModel and providerId.",
        path: ["customModel"],
      });
    }
    if (request.customModel && !request.providerId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "customModel requires providerId.",
        path: ["providerId"],
      });
    }
  });

export const PromptGenieUsageSchema = z.object({
  inputTokens: z.number().int().nonnegative().optional(),
  outputTokens: z.number().int().nonnegative().optional(),
  totalTokens: z.number().int().nonnegative().optional(),
  cachedTokens: z.number().int().nonnegative().optional(),
  latencyMs: z.number().int().nonnegative().max(300_000).optional(),
});

export const PromptGenieClarificationChipSchema = z.object({
  id: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(48),
  suggestion: z.string().trim().min(1).max(200),
});

export const PromptGenieResponseSchema = z.object({
  upgradedPrompt: z.string().min(1).max(40_000),
  originalPrompt: z.string().min(1).max(PROMPT_GENIE_MAX_DRAFT_LENGTH),
  appliedPresetId: PromptGeniePresetIdSchema,
  notes: z.array(z.string().trim().min(1).max(160)).max(3).optional(),
  improvementTags: z
    .array(z.string().trim().min(1).max(32))
    .max(PROMPT_GENIE_MAX_IMPROVEMENT_TAGS)
    .optional(),
  clarifications: z
    .array(PromptGenieClarificationChipSchema)
    .max(PROMPT_GENIE_MAX_CLARIFICATIONS)
    .optional(),
  swarmStructured: z.boolean().optional(),
  providerId: z.enum(PROVIDER_IDS),
  modelId: z.string().min(1).max(200),
  usage: PromptGenieUsageSchema.optional(),
});

export const PromptGenieCustomPresetSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/, "Preset ID may only contain letters, numbers, ., _, and -.")
    .refine(
      (value) => value !== "." && value !== ".." && !value.includes(".."),
      "Invalid preset ID."
    ),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(240).optional().default(""),
  instruction: z.string().trim().min(1).max(PROMPT_GENIE_MAX_CUSTOM_INSTRUCTION_LENGTH),
});

export const PromptGeniePreferencesSchema = z.object({
  defaultPresetId: PromptGeniePresetIdSchema.default("balanced"),
  defaultCustomPresetId: z.string().trim().min(1).max(64).nullable().optional(),
  preferredProviderId: z.enum(PROVIDER_IDS).nullable().optional(),
  preferredModelId: z.string().trim().min(1).max(200).nullable().optional(),
  customSystemTemplate: z
    .string()
    .max(PROMPT_GENIE_MAX_TEMPLATE_OVERRIDE_LENGTH)
    .nullable()
    .optional()
    .default(null),
  customPresets: z
    .array(PromptGenieCustomPresetSchema)
    .max(PROMPT_GENIE_MAX_CUSTOM_PRESETS)
    .refine(
      (presets) => new Set(presets.map((preset) => preset.id)).size === presets.length,
      "Custom preset IDs must be unique."
    )
    .default([]),
});

export const PromptGeniePresetMetadataSchema = z.object({
  id: PromptGenieBuiltInPresetIdSchema,
  label: z.string().trim().min(1).max(60),
  description: z.string().trim().min(1).max(240),
  template: z.string().trim().min(1).max(PROMPT_GENIE_MAX_TEMPLATE_OVERRIDE_LENGTH),
});

export const PromptGenieDefaultsResponseSchema = z.object({
  defaultPresetId: PromptGenieBuiltInPresetIdSchema,
  defaultTemplate: z.string().trim().min(1).max(PROMPT_GENIE_MAX_TEMPLATE_OVERRIDE_LENGTH),
  presets: z.array(PromptGeniePresetMetadataSchema).min(1),
});

export type PromptGenieBuiltInPresetId = z.infer<typeof PromptGenieBuiltInPresetIdSchema>;
export type PromptGeniePresetId = z.infer<typeof PromptGeniePresetIdSchema>;
export type PromptGenieMissReason = z.infer<typeof PromptGenieMissReasonSchema>;
export type PromptGenieMissFeedback = z.infer<typeof PromptGenieMissFeedbackSchema>;
export type PromptGenieAttachmentMeta = z.infer<typeof PromptGenieAttachmentMetaSchema>;
export type PromptGenieQuoteMeta = z.infer<typeof PromptGenieQuoteMetaSchema>;
export type PromptGenieWorkspaceContext = z.infer<typeof PromptGenieWorkspaceContextSchema>;
export type PromptGenieComposerContext = z.infer<typeof PromptGenieComposerContextSchema>;
export type PromptGenieRequest = z.infer<typeof PromptGenieRequestSchema>;
export type PromptGenieUsage = z.infer<typeof PromptGenieUsageSchema>;
export type PromptGenieClarificationChip = z.infer<typeof PromptGenieClarificationChipSchema>;
export type PromptGenieResponse = z.infer<typeof PromptGenieResponseSchema>;
export type PromptGenieCustomPreset = z.infer<typeof PromptGenieCustomPresetSchema>;
export type PromptGeniePreferences = z.infer<typeof PromptGeniePreferencesSchema>;
export type PromptGeniePresetMetadata = z.infer<typeof PromptGeniePresetMetadataSchema>;
export type PromptGenieDefaultsResponse = z.infer<typeof PromptGenieDefaultsResponseSchema>;
