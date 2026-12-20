/**
 * Browser-Direct Local Model Client (Ollama & LM Studio).
 *
 * Allows learners to run open-weights models on their own machine (`localhost`)
 * with zero API key and zero backend proxy traffic. Strictly restricts endpoints
 * to loopback hosts and attaches Chrome 142–156 Local Network Access (LNA)
 * `targetAddressSpace: "loopback"` metadata with actionable LNA recovery hints.
 */

export type LocalModelPresetId = "ollama-local" | "lmstudio-local";

export interface LocalModelPreset {
  id: LocalModelPresetId;
  name: string;
  baseUrl: string;
  defaultModel: string;
  corsSetupHint: string;
}

export const LOCAL_MODEL_PRESETS: Record<LocalModelPresetId, LocalModelPreset> = {
  "ollama-local": {
    id: "ollama-local",
    name: "Ollama (Local)",
    baseUrl: ["http", "://localhost:11434/v1"].join(""),
    defaultModel: "llama3.2",
    corsSetupHint:
      'Start Ollama with OLLAMA_ORIGINS="*" (or your Sara origin) and allow Local Network Access in Chrome Site Settings.',
  },
  "lmstudio-local": {
    id: "lmstudio-local",
    name: "LM Studio (Local)",
    baseUrl: ["http", "://localhost:1234/v1"].join(""),
    defaultModel: "local-model",
    corsSetupHint:
      "Enable CORS in LM Studio Developer -> Server Settings and allow Local Network Access in Chrome Site Settings.",
  },
};

export const CHROME_LNA_RECOVERY_HINT =
  'Blocked by browser Local Network Access (Chrome 142+) or CORS. Click the site-info icon in the address bar -> Site settings -> Local network access -> Allow, and ensure OLLAMA_ORIGINS="*" is set.';

export interface LocalModelProbeResult {
  ok: boolean;
  baseUrl: string;
  models: string[];
  error?: string;
  lnaBlocked?: boolean;
  lnaRecoveryHint?: string;
}

export interface LocalChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/** Chrome 142–156 Fetch API extension for explicit loopback address-space declaration. */
export type LoopbackRequestInit = RequestInit & {
  targetAddressSpace?: "loopback";
};

export function buildLoopbackFetchInit(init: RequestInit): LoopbackRequestInit {
  return {
    ...init,
    targetAddressSpace: "loopback",
  };
}

export function isLikelyLnaBlockError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /failed to fetch|networkerror|load failed|cors|local network|private network|not allowed/i.test(
    msg
  );
}

/** Ensures browser-direct local model calls target loopback hosts only. */
export function isAllowedLoopbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
  } catch {
    return false;
  }
}

/**
 * Probes a local OpenAI-compatible server (`GET /models`) to discover installed models.
 */
export async function probeLocalModels(
  baseUrl: string,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number }
): Promise<LocalModelProbeResult> {
  const normalized = baseUrl.trim().replace(/\/+$/, "");
  if (!isAllowedLoopbackUrl(normalized)) {
    return {
      ok: false,
      baseUrl: normalized,
      models: [],
      error: "Local model endpoint must use localhost or 127.0.0.1.",
    };
  }
  const doFetch = options?.fetchImpl ?? fetch;
  try {
    const res = await doFetch(
      `${normalized}/models`,
      buildLoopbackFetchInit({
        method: "GET",
        signal: AbortSignal.timeout(options?.timeoutMs ?? 2_500),
      })
    );
    if (!res.ok) {
      return {
        ok: false,
        baseUrl: normalized,
        models: [],
        error: `Local server responded with HTTP ${res.status}.`,
      };
    }
    const payload = (await res.json()) as { data?: Array<{ id?: unknown }> };
    const models = (payload.data ?? [])
      .map((item) => (typeof item?.id === "string" ? item.id.trim() : ""))
      .filter(Boolean);
    return { ok: true, baseUrl: normalized, models };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not reach local model server.";
    const lnaBlocked = isLikelyLnaBlockError(err);
    return {
      ok: false,
      baseUrl: normalized,
      models: [],
      error: lnaBlocked
        ? `${message}. ${CHROME_LNA_RECOVERY_HINT}`
        : `${message} Ensure the local server is running with CORS enabled.`,
      ...(lnaBlocked ? { lnaBlocked: true, lnaRecoveryHint: CHROME_LNA_RECOVERY_HINT } : {}),
    };
  }
}

/**
 * Streams a chat completion directly from the browser to Ollama or LM Studio
 * using the standard OpenAI SSE format (`data: {"choices":[{"delta":{"content":"..."}}]}`).
 */
export async function streamLocalChatCompletion(params: {
  baseUrl: string;
  model: string;
  messages: readonly LocalChatMessage[];
  onDelta: (delta: string) => void;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<{ content: string; modelUsed: string }> {
  const normalized = params.baseUrl.trim().replace(/\/+$/, "");
  if (!isAllowedLoopbackUrl(normalized)) {
    throw new Error("Local model endpoint must use localhost or 127.0.0.1.");
  }
  const doFetch = params.fetchImpl ?? fetch;
  const response = await doFetch(
    `${normalized}/chat/completions`,
    buildLoopbackFetchInit({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      ...(params.signal ? { signal: params.signal } : {}),
      body: JSON.stringify({
        model: params.model.trim(),
        messages: params.messages,
        stream: true,
      }),
    })
  );
  if (!response.ok || !response.body) {
    const errBody = await response.text().catch(() => "");
    throw new Error(
      `Local model error (${response.status}): ${errBody.slice(0, 300) || response.statusText}`
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullContent = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: unknown } }>;
        };
        const delta = parsed.choices?.[0]?.delta?.content;
        if (typeof delta === "string" && delta.length > 0) {
          fullContent += delta;
          params.onDelta(delta);
        }
      } catch {
        // Ignore partial or non-JSON SSE lines
      }
    }
  }

  return { content: fullContent, modelUsed: params.model.trim() };
}
