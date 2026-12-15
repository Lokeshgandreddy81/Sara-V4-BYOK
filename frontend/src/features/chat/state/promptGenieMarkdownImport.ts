export const PROMPT_GENIE_MARKDOWN_MAX_BYTES = 128 * 1024;
export const PROMPT_GENIE_ALLOWED_MARKDOWN_EXTENSIONS = [".md", ".markdown", ".txt"] as const;

export type MarkdownImportResult =
  | {
      ok: true;
      content: string;
      suggestedName: string;
      fileName: string;
      charCount: number;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Estimates approximate LLM token count from character length for live UI telemetry.
 */
export function estimatePromptTokens(text: string): number {
  const trimmedLength = text.trim().length;
  if (trimmedLength === 0) return 0;
  return Math.max(1, Math.ceil(trimmedLength / 4));
}

export function isSupportedMarkdownFileName(fileName: string): boolean {
  const lower = fileName.trim().toLowerCase();
  return PROMPT_GENIE_ALLOWED_MARKDOWN_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function derivePresetNameFromMarkdown(content: string, fileName: string): string {
  const headingMatch = content.match(/^\s{0,3}#\s+([^\n#][^\n]*)$/m);
  if (headingMatch?.[1]) {
    const cleanHeading = headingMatch[1].trim().slice(0, 80);
    if (cleanHeading.length > 0) return cleanHeading;
  }

  const stem = fileName
    .trim()
    .replace(/\.(md|markdown|txt)$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return stem || "Imported preset";
}

/**
 * Validates and normalizes imported Markdown/text prompt content without silent truncation.
 */
export function parseMarkdownImportText(options: {
  rawText: string;
  fileName: string;
  byteSize?: number | undefined;
  maxChars: number;
}): MarkdownImportResult {
  const { rawText, fileName, byteSize, maxChars } = options;

  if (!isSupportedMarkdownFileName(fileName)) {
    return {
      ok: false,
      error: "Please choose a .md, .markdown, or .txt file.",
    };
  }

  if (typeof byteSize === "number" && byteSize > PROMPT_GENIE_MARKDOWN_MAX_BYTES) {
    return {
      ok: false,
      error: `File "${fileName}" exceeds the 128 KB import limit.`,
    };
  }

  const normalized = rawText
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .trim();
  if (!normalized) {
    return {
      ok: false,
      error: `File "${fileName}" is empty.`,
    };
  }

  if (normalized.length > maxChars) {
    return {
      ok: false,
      error: `"${fileName}" has ${normalized.length.toLocaleString("en-US")} characters, exceeding the ${maxChars.toLocaleString("en-US")}-character limit.`,
    };
  }

  return {
    ok: true,
    content: normalized,
    suggestedName: derivePresetNameFromMarkdown(normalized, fileName),
    fileName,
    charCount: normalized.length,
  };
}

/**
 * Formats a compact single-line preview snippet for preset cards, stripping redundant leading
 * `# Title` headings and basic Markdown syntax noise.
 */
export function formatPresetPreviewSnippet(
  description: string | undefined,
  instruction: string,
  presetName: string
): string {
  const cleanDescription = description?.trim();
  if (cleanDescription) return cleanDescription;

  const lines = instruction
    .replace(/\r\n?/g, "\n")
    .trim()
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) return "";

  const normalizedName = presetName.trim().toLowerCase();
  const firstHeading = lines[0]?.match(/^#{1,6}\s+(.+)$/);
  if (
    firstHeading?.[1] &&
    firstHeading[1].trim().toLowerCase() === normalizedName &&
    lines.length > 1
  ) {
    lines.shift();
  }

  return lines
    .join(" ")
    .replace(/^#{1,6}\s+/, "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Reads a browser File selected via file input or drag-and-drop and validates it.
 */
export async function readMarkdownImportFile(
  file: File,
  maxChars: number
): Promise<MarkdownImportResult> {
  if (!isSupportedMarkdownFileName(file.name)) {
    return {
      ok: false,
      error: "Please choose a .md, .markdown, or .txt file.",
    };
  }
  if (file.size > PROMPT_GENIE_MARKDOWN_MAX_BYTES) {
    return {
      ok: false,
      error: `File "${file.name}" exceeds the 128 KB import limit.`,
    };
  }
  const rawText = await file.text();
  return parseMarkdownImportText({
    rawText,
    fileName: file.name,
    byteSize: file.size,
    maxChars,
  });
}
