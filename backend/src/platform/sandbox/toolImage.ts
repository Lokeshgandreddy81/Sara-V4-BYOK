/** A picture that a tool shows to the model. */
export interface ToolImage {
  mimeType: string;
  base64Data: string;
}

/** Providers take pictures of up to 5 MB, and base64 makes them a third larger. */
export const MAX_IMAGE_BYTES = 3_750_000;
/** The kinds of pictures that every provider reads. */
const READABLE_TYPES: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

export const canShowImage = ({ mimeType, base64Data }: ToolImage) =>
  READABLE_TYPES.has(mimeType) &&
  base64Data.length > 0 &&
  base64Data.length <= Math.ceil(MAX_IMAGE_BYTES / 3) * 4;

/**
 * What a tool showed, as Anthropic-shaped blocks that each provider's adapter converts. They go
 * after all tool results of a message, because providers want those first and together.
 */
export function imageBlocks(
  toolName: string,
  images: readonly ToolImage[] | undefined
): Array<Record<string, unknown>> {
  if (!images?.length) return [];
  return [
    { type: "text", text: `Shown by ${toolName}:` },
    ...images.map(({ mimeType, base64Data }) => ({
      type: "image",
      source: { type: "base64", media_type: mimeType, data: base64Data },
    })),
  ];
}
