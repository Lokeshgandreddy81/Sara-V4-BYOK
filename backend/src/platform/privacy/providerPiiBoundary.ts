/**
 * Provider PII boundary: when a user turns on "Redact PII before provider", personal identifiers are
 * replaced with vault placeholders on the wire to the model provider and restored on the way back.
 *
 * The vault is a transport concern. Everything inside Sara (memories, retrieval, tool inputs and
 * results, stored records) holds real values; only provider request bodies carry placeholders.
 * Egress is tokenized once, in `fetchProvider`. Ingress is restored where model output is read: JSON
 * responses in `fetchProvider`, streamed output in the model clients that parse it.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { AppError } from "../errors/errors.js";
import type { EphemeralPiiVault } from "./streamingPiiDetokenizer.js";

export type ProviderPiiVault = EphemeralPiiVault;

interface ProviderPiiScope {
  vault: ProviderPiiVault;
  /** The user agreed to send images this request; images cannot be redacted. */
  allowUnredactedImages: boolean;
}

const vaultScope = new AsyncLocalStorage<ProviderPiiScope>();

/** Runs `fn` so that every provider call it makes, however deeply nested, passes through `vault`. */
export function runWithProviderPiiVault<T>(
  vault: ProviderPiiVault,
  fn: () => T,
  options: { allowUnredactedImages?: boolean } = {}
): T {
  return vaultScope.run(
    { vault, allowUnredactedImages: options.allowUnredactedImages === true },
    fn
  );
}

export function activeProviderPiiVault(): ProviderPiiVault | undefined {
  return vaultScope.getStore()?.vault;
}

/** Whether the user agreed, for the current request, to send images that cannot be redacted. */
export function unredactedImagesAllowed(): boolean {
  return vaultScope.getStore()?.allowUnredactedImages === true;
}

/** False while personal details are redacted and the user did not agree to send images as they are. */
export function imagesMayBeSent(): boolean {
  return !activeProviderPiiVault() || unredactedImagesAllowed();
}

/** Request header the client sends while "Redact PII before provider" is on. */
export const PII_REDACTION_HEADER = "x-sara-redact-pii";
/** Request header the client sends after the user agreed to send images that cannot be redacted. */
export const UNREDACTED_IMAGES_CONSENT_HEADER = "x-sara-allow-unredacted-images";
export const UNREDACTED_IMAGES_CONSENT_REQUIRED = "PII_IMAGES_NEED_CONSENT";
/** The redaction setting could not be read, so a request carrying images was not sent. */
export const PII_SETTING_UNAVAILABLE = "PII_SETTING_UNAVAILABLE";

/**
 * Thrown when a redacting request would send images the user did not agree to send, including
 * images Sara makes itself (scanned PDF pages). The client asks and retries with consent.
 */
export class ProviderImagesNeedConsentError extends AppError {
  readonly code = UNREDACTED_IMAGES_CONSENT_REQUIRED;
  constructor() {
    super(
      "PII redaction is on, and this needs to send images, which can't be redacted. Confirm sending them as they are.",
      409
    );
    this.name = "ProviderImagesNeedConsentError";
  }
}

const IMAGE_BLOCK_TYPES = new Set(["image", "image_url", "input_image", "document"]);

/** Whether a provider request body holds image or document bytes in any provider's format. */
export function providerPayloadCarriesImages(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(providerPayloadCarriesImages);
  if (!isPlainObject(value)) return false;
  const type = value["type"];
  if (typeof type === "string" && IMAGE_BLOCK_TYPES.has(type)) {
    // A plain-text document block is text, and is redacted like any other text.
    const source = value["source"];
    return !(type === "document" && isPlainObject(source) && source["type"] === "text");
  }
  if (isPlainObject(value["inlineData"]) || isPlainObject(value["inline_data"])) return true;
  if (isPlainObject(value["fileData"]) || isPlainObject(value["image"])) return true;
  return Object.entries(value).some(
    ([key, entry]) => key !== "tools" && providerPayloadCarriesImages(entry)
  );
}

/** Request-body fields that carry user images to a provider (chat turns, chapter pages, receipts). */
const IMAGE_BODY_FIELDS = ["images", "imagePages", "photos"] as const;

/** Images are pixels: they cannot be redacted, so a redacting request may carry them only with consent. */
export function requestCarriesImages(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const record = body as Record<string, unknown>;
  return IMAGE_BODY_FIELDS.some((field) => {
    const value = record[field];
    return Array.isArray(value) && value.length > 0;
  });
}

const TRUTHY_HEADER_VALUES = new Set(["1", "true", "yes", "on"]);

export function isPiiRedactionHeaderEnabled(headerValue: string | undefined | null): boolean {
  if (!headerValue) return false;
  return TRUTHY_HEADER_VALUES.has(headerValue.trim().toLowerCase());
}

const FALSY_HEADER_VALUES = new Set(["0", "false", "no", "off"]);

/** The browser says redaction is off on this device (it sends "0" rather than nothing). */
export function isPiiRedactionHeaderDisabled(headerValue: string | undefined | null): boolean {
  if (!headerValue) return false;
  return FALSY_HEADER_VALUES.has(headerValue.trim().toLowerCase());
}

/**
 * Keys whose values are never user text: signed or encoded payloads (changing a byte breaks them),
 * identifiers, routing fields and tool schemas.
 */
const OPAQUE_KEYS = new Set([
  "data",
  "bytes",
  "signature",
  "thoughtSignature",
  "thought_signature",
  "encrypted_content",
  "id",
  "tool_use_id",
  "tool_call_id",
  "call_id",
  "model",
  "type",
  "role",
  "media_type",
  "mimeType",
  "mime_type",
  "url",
  "file_id",
  "fileUri",
  "file_uri",
  "tools",
  "functionDeclarations",
  "tool_choice",
  "toolConfig",
  "cache_control",
]);

/** Anthropic replays these blocks verbatim and verifies their signature. */
const SIGNED_BLOCK_TYPES = new Set(["thinking", "redacted_thinking"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** OpenAI-style tool arguments are JSON inside a string; transform the values, not the escapes. */
function transformJsonString(text: string, transform: (text: string) => string): string {
  try {
    return JSON.stringify(transformProviderPayload(JSON.parse(text) as unknown, transform));
  } catch {
    return transform(text);
  }
}

/**
 * Applies `transform` to every user-text string in a provider request or response body, leaving
 * opaque fields, signed reasoning blocks and data URLs byte-identical.
 */
export function transformProviderPayload(
  value: unknown,
  transform: (text: string) => string
): unknown {
  if (typeof value === "string") return value.startsWith("data:") ? value : transform(value);
  if (Array.isArray(value)) return value.map((entry) => transformProviderPayload(entry, transform));
  if (!isPlainObject(value)) return value;
  if (typeof value["type"] === "string" && SIGNED_BLOCK_TYPES.has(value["type"])) return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (OPAQUE_KEYS.has(key)) out[key] = entry;
    else if (key === "arguments" && typeof entry === "string")
      out[key] = transformJsonString(entry, transform);
    else out[key] = transformProviderPayload(entry, transform);
  }
  return out;
}

async function readBodyText(body: NonNullable<RequestInit["body"]>): Promise<string> {
  return typeof body === "string" ? body : new Response(body as BodyInit).text();
}

/** Egress: the request with every user-text value in its body replaced by vault placeholders. */
export async function tokenizeProviderRequest(
  init: RequestInit,
  vault: ProviderPiiVault,
  options: { allowUnredactedImages?: boolean } = {}
): Promise<RequestInit> {
  if (init.body == null) return init;
  const text = await readBodyText(init.body);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    parsed = undefined;
  }
  if (!options.allowUnredactedImages && providerPayloadCarriesImages(parsed)) {
    throw new ProviderImagesNeedConsentError();
  }
  const body =
    parsed === undefined
      ? vault.tokenize(text)
      : JSON.stringify(transformProviderPayload(parsed, vault.tokenize));
  const { duplex: _duplex, ...rest } = init as RequestInit & { duplex?: string };
  return { ...rest, body };
}

/**
 * Ingress for complete JSON responses: placeholders the model wrote become real values before any
 * caller reads them. Streams are left alone; their consumers restore parsed deltas.
 */
export async function restoreProviderJsonResponse(
  response: Response,
  vault: ProviderPiiVault
): Promise<Response> {
  const contentType = response.headers.get("content-type") ?? "";
  if (!response.body || !contentType.toLowerCase().includes("application/json")) return response;
  const text = await response.text();
  let restored: string;
  try {
    restored = JSON.stringify(
      transformProviderPayload(JSON.parse(text) as unknown, vault.detokenizeComplete)
    );
  } catch {
    restored = vault.detokenizeComplete(text);
  }
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  return new Response(restored, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
