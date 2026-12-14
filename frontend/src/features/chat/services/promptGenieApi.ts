import {
  ChatPreferencesSchema,
  PromptGenieDefaultsResponseSchema,
  PromptGenieResponseSchema,
  type ChatPreferences,
  type PromptGenieDefaultsResponse,
  type PromptGeniePreferences,
  type PromptGenieRequest,
  type PromptGenieResponse,
  type UpdateChatPreferencesRequest,
} from "@charan-interiors/contracts";
import { authenticatedChatFetch } from "../../../app/api/chatApi";
import { getSupabaseAccessToken } from "../../../app/integrations/supabaseAuth";

const UPGRADE_PATH = "/api/chat/prompt-genie/upgrade";
const DEFAULTS_PATH = "/api/chat/prompt-genie/defaults";
const PREFERENCES_PATH = "/api/chat/preferences";

export interface PromptGenieApiDeps {
  getAccessToken?: typeof getSupabaseAccessToken | undefined;
  fetcher?: typeof fetch | undefined;
}

export class PromptGenieApiError extends Error {
  readonly status: number;
  readonly code?: string | undefined;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "PromptGenieApiError";
    this.status = status;
    this.code = code;
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

export async function upgradePromptWithGenieApi(
  params: {
    request: PromptGenieRequest;
    extraHeaders?: Record<string, string> | undefined;
    expectedUserId?: string | undefined;
    signal?: AbortSignal | undefined;
  },
  deps: PromptGenieApiDeps = {}
): Promise<PromptGenieResponse> {
  const headers = new Headers(params.extraHeaders);
  headers.set("Content-Type", "application/json");
  const response = await authenticatedChatFetch(
    UPGRADE_PATH,
    {
      method: "POST",
      headers,
      body: JSON.stringify(params.request),
      signal: params.signal,
    },
    params.expectedUserId,
    deps.getAccessToken ?? getSupabaseAccessToken,
    deps.fetcher ?? fetch
  );
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) {
    const message =
      typeof payload?.error === "string" && payload.error.trim()
        ? payload.error
        : `Prompt Genie failed (${response.status}).`;
    const code = typeof payload?.code === "string" ? payload.code : undefined;
    throw new PromptGenieApiError(message, response.status, code);
  }
  const parsed = PromptGenieResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new PromptGenieApiError("Prompt Genie returned an unreadable response.", 502);
  }
  return parsed.data;
}

export async function fetchPromptGenieDefaults(
  options?: { signal?: AbortSignal | undefined },
  deps: Pick<PromptGenieApiDeps, "fetcher"> = {}
): Promise<PromptGenieDefaultsResponse> {
  const fetcher = deps.fetcher ?? fetch;
  const response = await fetcher(DEFAULTS_PATH, {
    method: "GET",
    signal: options?.signal,
  });
  const payload = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new PromptGenieApiError(
      `Could not load Prompt Genie defaults (${response.status}).`,
      response.status
    );
  }
  const parsed = PromptGenieDefaultsResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new PromptGenieApiError("Prompt Genie defaults response was not readable.", 502);
  }
  return parsed.data;
}

export async function fetchPromptGeniePreferences(
  expectedUserId?: string,
  deps: PromptGenieApiDeps = {}
): Promise<PromptGeniePreferences | null> {
  const response = await authenticatedChatFetch(
    PREFERENCES_PATH,
    { method: "GET" },
    expectedUserId,
    deps.getAccessToken ?? getSupabaseAccessToken,
    deps.fetcher ?? fetch
  );
  if (!response.ok) {
    throw new PromptGenieApiError(
      `Could not load Prompt Genie preferences (${response.status}).`,
      response.status
    );
  }
  const payload = (await response.json().catch(() => null)) as unknown;
  const parsed = ChatPreferencesSchema.safeParse(payload);
  if (!parsed.success) {
    throw new PromptGenieApiError("Prompt Genie preferences response was not readable.", 502);
  }
  return parsed.data.promptGenie ?? null;
}

export async function savePromptGeniePreferences(
  promptGenie: PromptGeniePreferences,
  expectedUserId?: string,
  deps: PromptGenieApiDeps = {}
): Promise<ChatPreferences> {
  const body: UpdateChatPreferencesRequest = { promptGenie };
  const response = await authenticatedChatFetch(
    PREFERENCES_PATH,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    expectedUserId,
    deps.getAccessToken ?? getSupabaseAccessToken,
    deps.fetcher ?? fetch
  );
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) {
    const message =
      typeof payload?.error === "string" && payload.error.trim()
        ? payload.error
        : `Could not save Prompt Genie preferences (${response.status}).`;
    throw new PromptGenieApiError(message, response.status);
  }
  const parsed = ChatPreferencesSchema.safeParse(payload);
  if (!parsed.success) {
    throw new PromptGenieApiError("Saved preferences response was not readable.", 502);
  }
  return parsed.data;
}
