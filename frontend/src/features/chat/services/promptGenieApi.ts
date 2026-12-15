import {
  ChatPreferencesSchema,
  PROMPT_GENIE_MAX_ATTACHMENTS,
  PROMPT_GENIE_MAX_QUOTES,
  PROMPT_GENIE_MAX_QUOTE_PREVIEW_LENGTH,
  PromptGenieDefaultsResponseSchema,
  PromptGenieResponseSchema,
  type ChatPreferences,
  type PromptGenieComposerContext,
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

function sanitizeClientAttachmentName(rawName: string): string {
  const normalized = rawName.replace(/[\r\n\t\0]+/g, " ").replace(/\\/g, "/");
  const base = normalized.split("/").filter(Boolean).pop() ?? normalized;
  return base.trim().slice(0, 120) || "attachment";
}

function normalizeInlineText(raw: string, maxLength: number): string {
  return raw
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, maxLength);
}

export interface BuildComposerContextInput {
  swarmMode?: "auto" | "swarm" | "off" | "plan" | undefined;
  sandboxPolicy?: "ask" | "auto" | undefined;
  includeAttachedContext: boolean;
  attachments?: readonly {
    name: string;
    mimeType?: string | undefined;
    size?: number | undefined;
  }[];
  quotes?: readonly { text: string; sourceLabel?: string | undefined }[];
  projectName?: string | null | undefined;
  chapterTitle?: string | null | undefined;
  activeTeamName?: string | null | undefined;
  activeTeamRoles?: readonly string[] | undefined;
}

export function buildPromptGenieComposerContext(
  input: BuildComposerContextInput
): PromptGenieComposerContext {
  const attachmentsRaw = input.attachments ?? [];
  const quotesRaw = input.quotes ?? [];

  const base: PromptGenieComposerContext = {
    ...(input.swarmMode ? { swarmMode: input.swarmMode } : {}),
    ...(input.sandboxPolicy ? { sandboxPolicy: input.sandboxPolicy } : {}),
    hasAttachments: attachmentsRaw.length > 0,
    quoteCount: Math.min(50, quotesRaw.length),
    includeAttachedContext: input.includeAttachedContext,
  };

  if (!input.includeAttachedContext) {
    return base;
  }

  const attachments = attachmentsRaw.slice(0, PROMPT_GENIE_MAX_ATTACHMENTS).map((item) => {
    const name = sanitizeClientAttachmentName(item.name);
    const mimeType = item.mimeType ? normalizeInlineText(item.mimeType, 120) : undefined;
    const size =
      typeof item.size === "number" && Number.isFinite(item.size) && item.size >= 0
        ? Math.min(500_000_000, Math.floor(item.size))
        : undefined;
    return {
      name,
      ...(mimeType ? { mimeType } : {}),
      ...(size !== undefined ? { size } : {}),
    };
  });

  const quotes = quotesRaw
    .slice(0, PROMPT_GENIE_MAX_QUOTES)
    .map((quote) => {
      const textPreview = normalizeInlineText(quote.text, PROMPT_GENIE_MAX_QUOTE_PREVIEW_LENGTH);
      if (!textPreview) return null;
      const sourceLabel = quote.sourceLabel
        ? normalizeInlineText(quote.sourceLabel, 120)
        : undefined;
      return {
        textPreview,
        ...(sourceLabel ? { sourceLabel } : {}),
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  const projectName = input.projectName ? normalizeInlineText(input.projectName, 120) : undefined;
  const chapterTitle = input.chapterTitle
    ? normalizeInlineText(input.chapterTitle, 160)
    : undefined;
  const activeTeamName = input.activeTeamName
    ? normalizeInlineText(input.activeTeamName, 80)
    : undefined;
  const activeTeamRoles = (input.activeTeamRoles ?? [])
    .map((role) => normalizeInlineText(role, 60))
    .filter(Boolean)
    .slice(0, 12);

  const hasWorkspaceContext = Boolean(
    projectName || chapterTitle || activeTeamName || activeTeamRoles.length > 0
  );

  return {
    ...base,
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(quotes.length > 0 ? { quotes } : {}),
    ...(hasWorkspaceContext
      ? {
          workspaceContext: {
            ...(projectName ? { projectName } : {}),
            ...(chapterTitle ? { chapterTitle } : {}),
            ...(activeTeamName ? { activeTeamName } : {}),
            ...(activeTeamRoles.length > 0 ? { activeTeamRoles } : {}),
          },
        }
      : {}),
  };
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
