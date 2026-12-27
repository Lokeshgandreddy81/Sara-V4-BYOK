import path from "node:path";
import { PROVIDER_CATALOG } from "@charan-interiors/contracts";
import { isValidApiKey, normalizeBaseUrl } from "../../../platform/config/index.js";
import { imagesMayBeSent } from "../../../platform/privacy/providerPiiBoundary.js";
import { canShowImage, type ToolImage } from "../../../platform/sandbox/toolImage.js";
import { workspaceAt } from "../../../platform/sandbox/workspace.js";
import { fetchProvider } from "../providers/llm.service.js";
import type { ToolLoopResult } from "./swarmToolTurnAdapter.js";

export const GENERATE_IMAGE_TOOL_NAME = "generate_image";

const ASPECT_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4"] as const;
type AspectRatio = (typeof ASPECT_RATIOS)[number];
const MAX_SOURCES = 4;
const MAX_PROMPT_CHARS = 8_000;
const TIMEOUT_MS = 180_000;
const GOOGLE_IMAGE_MODEL = "gemini-nano-banana-3";
const OPENAI_IMAGE_MODEL = "gpt-image-2.6-flare";
/** OpenAI recommends these three sizes. */
const OPENAI_SIZES: Record<AspectRatio, string> = {
  "1:1": "1024x1024",
  "16:9": "1536x1024",
  "4:3": "1536x1024",
  "9:16": "1024x1536",
  "3:4": "1024x1536",
};
const EXTENSIONS: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
};

/** A key of the user that can make pictures. Never one that belongs to the host. */
export interface ImageCredential {
  provider: "google" | "openai";
  apiKey: string;
  baseUrl?: string | undefined;
}

/** The first key that can make pictures: the one in use, or one the user approved as a fallback. */
export function findImageCredential(
  candidates: ReadonlyArray<{
    provider: string | undefined;
    apiKey?: string | undefined;
    baseUrl?: string | undefined;
  }>
): ImageCredential | undefined {
  for (const { provider, apiKey, baseUrl } of candidates) {
    if ((provider === "google" || provider === "openai") && isValidApiKey(apiKey?.trim())) {
      return { provider, apiKey: apiKey!.trim(), baseUrl };
    }
  }
  return undefined;
}

export const GENERATE_IMAGE_TOOL_DEFINITION = {
  name: GENERATE_IMAGE_TOOL_NAME,
  description:
    "Makes a picture from a description, or changes existing pictures, and saves it in the workspace. It runs on the user's own key and costs them money, so make one picture unless they asked for more.",
  input_schema: {
    type: "object",
    properties: {
      prompt: {
        type: "string",
        description:
          "What the picture shows: subject, setting, style, light, and any text in quotes. For a change, what to change and what to keep.",
      },
      filename: {
        type: "string",
        description: "Where to save it in the workspace, such as lamp.png.",
      },
      aspectRatio: { type: "string", enum: ASPECT_RATIOS },
      sources: {
        type: "array",
        maxItems: MAX_SOURCES,
        items: { type: "string" },
        description:
          "Pictures to change or to go by: files of the workspace, or attachment-1, attachment-2 and so on for the pictures in the user's message.",
      },
    },
    required: ["prompt"],
  },
} as const;

const recordOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};
const listOf = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.map(recordOf) : [];

const FAILURES: Record<number, string> = {
  400: "The provider refused this request. It may not allow this picture, so try another description",
  401: "The key was not accepted",
  403: "The key may not make pictures",
  404: "The provider does not offer this at the address of the key",
  429: "The key has reached its limit",
};

/**
 * Makes one picture with the user's own key. Requests go through `fetchProvider`, so the address
 * stays protected against requests into private networks.
 */
export async function generateImage(params: {
  prompt: string;
  aspectRatio?: string | undefined;
  sources?: readonly ToolImage[] | undefined;
  credential: ImageCredential | undefined;
  signal: AbortSignal;
}): Promise<ToolImage> {
  const { prompt, credential, sources = [] } = params;
  if (!credential) {
    throw new Error("Making pictures needs the user's own Google or OpenAI key.");
  }
  if (sources.length > 0 && !imagesMayBeSent()) {
    throw new Error(
      "Personal details are being redacted, which is not possible in pictures, so none was sent."
    );
  }
  const { provider, apiKey } = credential;
  const baseUrl = normalizeBaseUrl(
    credential.baseUrl?.trim() || PROVIDER_CATALOG[provider].defaultBaseUrl
  );
  const aspectRatio = ASPECT_RATIOS.find((ratio) => ratio === params.aspectRatio);
  const request =
    provider === "google"
      ? {
          url: `${baseUrl}/interactions`,
          headers: { "x-goog-api-key": apiKey, "Api-Revision": "2026-05-20" },
          body: {
            model: GOOGLE_IMAGE_MODEL,
            input: [
              { type: "text", text: prompt },
              ...sources.map(({ mimeType, base64Data }) => ({
                type: "image",
                mime_type: mimeType,
                data: base64Data,
              })),
            ],
            ...(aspectRatio
              ? { response_format: { type: "image", aspect_ratio: aspectRatio } }
              : {}),
            store: false,
          },
        }
      : {
          url: `${baseUrl}/images/${sources.length > 0 ? "edits" : "generations"}`,
          headers: { Authorization: `Bearer ${apiKey}` },
          body: {
            model: OPENAI_IMAGE_MODEL,
            prompt,
            ...(aspectRatio ? { size: OPENAI_SIZES[aspectRatio] } : {}),
            ...(sources.length > 0
              ? {
                  images: sources.map(({ mimeType, base64Data }) => ({
                    image_url: `data:${mimeType};base64,${base64Data}`,
                  })),
                  store: false,
                }
              : {}),
          },
        };
  const response = await fetchProvider(request.url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...request.headers },
    body: JSON.stringify(request.body),
    signal: AbortSignal.any([params.signal, AbortSignal.timeout(TIMEOUT_MS)]),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    // The reply can repeat parts of the request, so only its status is passed on.
    throw new Error(
      `${FAILURES[response.status] ?? "The provider could not make the picture"} (${provider}, status ${response.status}).`
    );
  }
  const reply = recordOf(await response.json());
  const made =
    provider === "google"
      ? listOf(reply["steps"])
          .filter((step) => step["type"] === "model_output")
          .flatMap((step) => listOf(step["content"]))
          .filter((block) => block["type"] === "image")
          .at(-1)
      : listOf(reply["data"])[0];
  const base64Data = made?.[provider === "google" ? "data" : "b64_json"];
  if (typeof base64Data !== "string" || !base64Data) {
    throw new Error("The provider sent no picture. It may not allow this one.");
  }
  const mimeType = made?.["mime_type"];
  return { mimeType: typeof mimeType === "string" ? mimeType : "image/png", base64Data };
}

/** Where a picture is saved. Its ending always says what kind of picture it is. */
function fileNameFor(rawName: unknown, mimeType: string): string {
  const name = typeof rawName === "string" && rawName.trim() ? rawName.trim() : "picture";
  const { dir, name: stem } = path.posix.parse(name.replace(/\\/g, "/"));
  return path.posix.join(dir, `${stem}${EXTENSIONS[mimeType] ?? ".png"}`);
}

/** Runs `generate_image`. The caller decides whether the user is also given the picture. */
export async function executeGenerateImage(
  input: Record<string, unknown>,
  context: {
    credential: ImageCredential | undefined;
    workspaceDir: string;
    /** The pictures in the user's message. */
    attached?: readonly ToolImage[] | undefined;
    readFile: (filePath: string) => Promise<ToolLoopResult>;
    signal: AbortSignal;
  }
): Promise<(ToolLoopResult & { filePath: string }) | { content: string; isError: true }> {
  try {
    const prompt = typeof input["prompt"] === "string" ? input["prompt"].trim() : "";
    if (!prompt) throw new Error("prompt is required.");
    const sources: ToolImage[] = [];
    const names = Array.isArray(input["sources"]) ? input["sources"].slice(0, MAX_SOURCES) : [];
    for (const name of names.map(String)) {
      const attachment = /^attachment-(\d+)$/.exec(name);
      const image = attachment
        ? context.attached?.[Number(attachment[1]) - 1]
        : (await context.readFile(name)).images?.[0];
      if (!image) throw new Error(`${name} is not a picture that can be used.`);
      sources.push(image);
    }
    const workspace = await workspaceAt(context.workspaceDir, { create: true });
    if (!workspace) throw new Error("There is no workspace to save the picture in.");
    // Checked before anything is paid for.
    const target = workspace.locate(fileNameFor(input["filename"], "image/png"));
    if (target.area !== "workspace") throw new Error("Skills are read-only.");

    const image = await generateImage({
      prompt: prompt.slice(0, MAX_PROMPT_CHARS),
      aspectRatio: typeof input["aspectRatio"] === "string" ? input["aspectRatio"] : undefined,
      sources,
      credential: context.credential,
      signal: context.signal,
    });
    const filePath = fileNameFor(target.path, image.mimeType);
    await workspace.write(filePath, Buffer.from(image.base64Data, "base64"));
    return {
      content: `Picture saved as ${filePath}.`,
      filePath,
      ...(canShowImage(image) ? { images: [image] } : {}),
    };
  } catch (error) {
    if (context.signal.aborted) throw error;
    return {
      content: `Error: ${error instanceof Error ? error.message : "The picture could not be made."}`,
      isError: true,
    };
  }
}
