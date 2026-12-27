import { canShowImage, type ToolImage } from "../../../platform/sandbox/toolImage.js";
import type { ToolLoopResult } from "./swarmToolTurnAdapter.js";

/** How many pictures of one result the model is shown. */
const MAX_IMAGES_PER_RESULT = 8;

function approxBytes(base64: unknown): string {
  const length = typeof base64 === "string" ? base64.length : 0;
  const kb = Math.max(1, Math.round((length * 3) / 4 / 1024));
  return `${kb} KB`;
}

const recordOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};

/**
 * Turns a connector's `tools/call` result into what the model gets: text as it is, pictures to look
 * at, a note for other binary data, and `structuredContent` when there is nothing else.
 */
export function formatMcpToolResult(callRes: Record<string, unknown>): ToolLoopResult {
  const isError = callRes["isError"] === true;
  const images: ToolImage[] = [];

  const describeBinary = (label: string, mime: string, data: unknown): string => {
    const image = {
      mimeType: mime.toLowerCase(),
      base64Data: typeof data === "string" ? data : "",
    };
    const isShown = images.length < MAX_IMAGES_PER_RESULT && canShowImage(image);
    if (isShown) images.push(image);
    return `[${label} (${mime}, ${approxBytes(data)})${isShown ? "" : "; not shown"}]`;
  };
  const describe = (block: unknown): string => {
    if (!block || typeof block !== "object") return String(block);
    const b = recordOf(block);
    const mime = typeof b["mimeType"] === "string" ? b["mimeType"] : "unknown type";
    switch (b["type"]) {
      case "text":
        return typeof b["text"] === "string" ? b["text"] : "";
      case "image":
        return describeBinary("Image", mime, b["data"]);
      case "audio":
        return describeBinary("Audio", mime, b["data"]);
      case "resource_link": {
        const name = typeof b["name"] === "string" ? b["name"] : "resource";
        return `[Link: ${name} ${typeof b["uri"] === "string" ? b["uri"] : ""}]`.trim();
      }
      case "resource": {
        const resource = recordOf(b["resource"]);
        const uri = typeof resource["uri"] === "string" ? resource["uri"] : "resource";
        if (typeof resource["text"] === "string") return `[${uri}]\n${resource["text"]}`;
        const type = typeof resource["mimeType"] === "string" ? resource["mimeType"] : "binary";
        return describeBinary(`Resource ${uri}`, type, resource["blob"]);
      }
      default:
        return JSON.stringify(block);
    }
  };

  const blocks = Array.isArray(callRes["content"]) ? callRes["content"] : [];
  let content = blocks.map(describe).filter(Boolean).join("\n");
  if (!content.trim() && callRes["structuredContent"] !== undefined) {
    content = JSON.stringify(callRes["structuredContent"]);
  }
  if (!content.trim()) {
    content = isError ? "The tool reported an error without details." : "(no output)";
  }
  return {
    content,
    ...(isError ? { isError: true } : {}),
    ...(images.length > 0 ? { images } : {}),
  };
}
