import { createHash } from "node:crypto";

/**
 * Providers think out of sight unless asked for a readable summary. The summary costs nothing
 * extra and does not change the answer, but a provider may refuse to give one: OpenAI does for an
 * organization that is not verified. The answer matters more, so a refusal is followed by the same
 * request without the option, and remembered so later turns skip the wasted attempt.
 */
const REFUSAL = /reasoning[._ ]summar|organization must be verified|thinking|includeThoughts/i;
const ASK_AGAIN_AFTER_MS = 6 * 60 * 60_000;
const MAX_REMEMBERED = 500;
const refusedAt = new Map<string, number>();

function keyFor(apiKey: string, modelId: string): string {
  return createHash("sha256").update(`${apiKey}\n${modelId}`).digest("hex");
}

function wasRefused(key: string): boolean {
  const at = refusedAt.get(key);
  return at !== undefined && Date.now() - at < ASK_AGAIN_AFTER_MS;
}

function rememberRefusal(key: string): void {
  refusedAt.delete(key);
  refusedAt.set(key, Date.now());
  const oldest = refusedAt.keys().next();
  if (refusedAt.size > MAX_REMEMBERED && !oldest.done) refusedAt.delete(oldest.value);
}

export async function fetchWithVisibleThinking(params: {
  apiKey: string;
  modelId: string;
  /** False when this model has no thinking to show. */
  available: boolean;
  send: (showThinking: boolean) => Promise<Response>;
}): Promise<Response> {
  const key = keyFor(params.apiKey, params.modelId);
  if (!params.available || wasRefused(key)) return params.send(false);
  const response = await params.send(true);
  if (response.status !== 400 && response.status !== 403) return response;
  const reason = await response
    .clone()
    .text()
    .catch(() => "");
  if (!REFUSAL.test(reason)) return response;
  rememberRefusal(key);
  return params.send(false);
}

/**
 * Claude models from version 5 on think by default, and take `adaptive` as another name for that.
 * Older ones either refuse it or would start thinking, which costs more than was asked for.
 */
export function claudeThinksByDefault(modelId: string): boolean {
  const version = /(?:^|[./])claude-[a-z]+-(\d+)(?:-|$)/i.exec(modelId)?.[1];
  return version !== undefined && version.length < 3 && Number(version) >= 5;
}

/** Gemini has thought summaries from 2.5 on. Its image and speech models refuse the option. */
export function geminiShowsThoughts(modelId: string): boolean {
  const version = /(?:^|\/)gemini-(\d+(?:\.\d+)?)/i.exec(modelId)?.[1];
  return Number(version) >= 2.5 && !/image|tts|audio|live/i.test(modelId);
}
