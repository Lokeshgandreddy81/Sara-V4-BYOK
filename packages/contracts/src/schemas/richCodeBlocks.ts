import { z } from "zod";
import {
  RICH_CODE_BLOCK_FAMILIES,
  RICH_CODE_BLOCK_KINDS,
  RICH_CODE_BLOCK_LANGUAGES,
  RICH_CODE_BLOCK_SOURCE_LIMITS,
  RICH_CODE_BLOCK_SVG_LIMIT,
  type RichCodeBlockFamily,
  type RichCodeBlockLanguage,
  type RichCodeBlockSettings,
} from "../types/richCodeBlocks.js";

export const RichCodeBlockKindSchema = z.enum(RICH_CODE_BLOCK_KINDS);
export const RichCodeBlockFamilySchema = z.enum(RICH_CODE_BLOCK_FAMILIES);
export const RichCodeBlockLanguageSchema = z.enum(RICH_CODE_BLOCK_LANGUAGES);

export const RichCodeBlockSettingsSchema = z
  .object({
    version: z.literal(1),
    revision: z.number().int().nonnegative().refine(Number.isSafeInteger, {
      message: "Revision must be a safe non-negative integer.",
    }),
    chemicalStructures: z.boolean(),
    musicalNotation: z.boolean(),
    technicalDiagrams: z.boolean(),
  })
  .strict();

export const RichCodeBlockChangeSchema = z
  .object({
    family: RichCodeBlockFamilySchema,
    enabled: z.boolean(),
  })
  .strict();

export const RichCodeBlockAppearanceSchema = z
  .object({
    theme: z.enum(["light", "dark", "auto"]),
    scale: z.number().finite().positive().max(10).optional(),
    fontSizeEm: z.number().finite().positive().max(5).optional(),
    preserveColors: z.boolean().optional(),
    adaptNeutralInk: z.boolean().optional(),
    adaptTikzBlue: z.boolean().optional(),
  })
  .strict();

export const TexDiagnosticSchema = z
  .object({
    severity: z.enum(["error", "warning"]),
    message: z.string().min(1).max(4096),
    line: z.number().int().positive().optional(),
    excerpt: z.string().max(1000).optional(),
    sourceLine: z.string().max(1000).optional(),
    agreesWithSource: z.boolean().optional(),
  })
  .strict();

export const RichCodeBlockPayloadSchema = z
  .object({
    kind: RichCodeBlockKindSchema,
    source: z.string().min(1, "Source must not be empty.").max(RICH_CODE_BLOCK_SVG_LIMIT),
    renderedSvg: z.string().max(RICH_CODE_BLOCK_SVG_LIMIT).optional(),
    label: z.string().trim().min(1).max(200).optional(),
    appearance: RichCodeBlockAppearanceSchema.optional(),
    diagnostics: z.array(TexDiagnosticSchema).max(50).optional(),
    incomplete: z.boolean().optional(),
  })
  .strict()
  .superRefine((payload, ctx) => {
    const byteLength = new TextEncoder().encode(payload.source).byteLength;
    const limit = RICH_CODE_BLOCK_SOURCE_LIMITS[payload.kind];
    if (byteLength > limit) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["source"],
        message: `${payload.kind} source exceeds the ${limit / 1024} KiB limit.`,
      });
    }
    if (!payload.source.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["source"],
        message: `Empty ${payload.kind} source.`,
      });
    }
    if (
      payload.renderedSvg !== undefined &&
      new TextEncoder().encode(payload.renderedSvg).byteLength > RICH_CODE_BLOCK_SVG_LIMIT
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["renderedSvg"],
        message: "Rendered SVG exceeds the 2 MiB limit.",
      });
    }
  });

/**
 * Ported from `learnharness/plugins/rich-code-blocks/src/contract.ts`.
 * Legacy v1 `inkColor` is accepted during read but deliberately omitted from the
 * returned object so theme Text owns neutral ink.
 */
export function parseRichCodeBlockSettings(value: unknown): RichCodeBlockSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid Rich code blocks settings.");
  }
  const record = value as Record<string, unknown>;
  if (record.version !== 1) {
    throw new Error(
      "Unsupported Rich code blocks settings version; the saved file has not been changed."
    );
  }
  const allowedKeys = new Set(["version", "revision", "inkColor", ...RICH_CODE_BLOCK_FAMILIES]);
  if (Object.keys(record).some((key) => !allowedKeys.has(key))) {
    throw new Error("Unknown Rich code blocks settings fields.");
  }
  if (
    !Number.isSafeInteger(record.revision) ||
    (record.revision as number) < 0 ||
    RICH_CODE_BLOCK_FAMILIES.some((key) => typeof record[key] !== "boolean")
  ) {
    throw new Error("Invalid Rich code blocks settings.");
  }
  return {
    version: 1,
    revision: record.revision as number,
    chemicalStructures: record.chemicalStructures as boolean,
    musicalNotation: record.musicalNotation as boolean,
    technicalDiagrams: record.technicalDiagrams as boolean,
  };
}

export function parseRichCodeBlockChange(value: unknown): {
  family: RichCodeBlockFamily;
  enabled: boolean;
} {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("A family and boolean enabled value are required.");
  }
  const record = value as Record<string, unknown>;
  if (
    Object.keys(record).length !== 2 ||
    !RICH_CODE_BLOCK_FAMILIES.includes(record.family as RichCodeBlockFamily) ||
    typeof record.enabled !== "boolean"
  ) {
    throw new Error("A known family and boolean enabled value are required.");
  }
  return { family: record.family as RichCodeBlockFamily, enabled: record.enabled };
}

export function checkRichCodeBlockSource(language: RichCodeBlockLanguage, source: string): void {
  const limit = RICH_CODE_BLOCK_SOURCE_LIMITS[language];
  if (new TextEncoder().encode(source).byteLength > limit) {
    throw new Error(`${language} source exceeds the ${limit / 1024} KiB limit.`);
  }
  if (!source.trim()) {
    throw new Error(`Empty ${language} source.`);
  }
}

export function checkRichCodeBlockSvgSize(svg: string): void {
  if (new TextEncoder().encode(svg).byteLength > RICH_CODE_BLOCK_SVG_LIMIT) {
    throw new Error("Rendered SVG exceeds the 2 MiB limit.");
  }
}
