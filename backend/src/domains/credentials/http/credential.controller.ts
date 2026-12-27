import crypto from "node:crypto";
import type { Request, Response } from "express";
import {
  PROVIDER_CATALOG,
  PROVIDER_IDS,
  isProviderRetired,
  type ProviderCredentialRequest,
  type ProviderEndpointRequest,
  type ProviderId,
} from "@charan-interiors/contracts";
import {
  deleteProviderCredential,
  listProviderCredentials,
  saveProviderCredential,
  getProviderCredential,
  updateProviderEndpoint,
  CredentialDecryptionError,
  getVaultAttestationFingerprint,
  verifyVaultHealth,
} from "../application/credentialVault.js";
import { MODEL_REGISTRY } from "@charan-interiors/contracts";
import { sameEndpoint } from "../application/requestCredential.js";
import { isValidApiKey } from "../../../platform/config/index.js";
import {
  fetchProvider,
  generateMultiProviderChat,
  normalizeBaseUrl,
} from "../../chat/providers/llm.service.js";
import { actionableProviderError } from "../../chat/providers/providerErrors.js";

type GoogleProbeResponse = {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: unknown }> };
    finishReason?: unknown;
  }>;
  promptFeedback?: { blockReason?: unknown };
};

const GOOGLE_PROBE_FINISH_REASONS = new Set([
  "STOP",
  "MAX_TOKENS",
  "SAFETY",
  "RECITATION",
  "LANGUAGE",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "MALFORMED_FUNCTION_CALL",
  "OTHER",
]);
const GOOGLE_PROBE_BLOCK_REASONS = new Set([
  "BLOCK_REASON_UNSPECIFIED",
  "SAFETY",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "IMAGE_SAFETY",
  "OTHER",
]);

/** Convert Google's diagnostic fields into safe, actionable probe output. */
export function parseGoogleModelProbeResponse(
  payload: unknown,
  modelName: string
): { ok: boolean; message: string; finishReason?: string; blockReason?: string } {
  const response = payload && typeof payload === "object" ? (payload as GoogleProbeResponse) : {};
  const candidate = Array.isArray(response.candidates) ? response.candidates[0] : undefined;
  const finishReason =
    typeof candidate?.finishReason === "string" &&
    GOOGLE_PROBE_FINISH_REASONS.has(candidate.finishReason)
      ? candidate.finishReason
      : undefined;
  const blockReason =
    typeof response.promptFeedback?.blockReason === "string" &&
    GOOGLE_PROBE_BLOCK_REASONS.has(response.promptFeedback.blockReason)
      ? response.promptFeedback.blockReason
      : undefined;
  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  const generatedText = parts
    .map((part) =>
      part && typeof part === "object" && typeof part.text === "string" ? part.text : ""
    )
    .join("")
    .trim();

  if (blockReason) {
    return {
      ok: false,
      message:
        "Google blocked the test prompt before generating a response. Check the model’s safety settings and try again.",
      ...(finishReason ? { finishReason } : {}),
      blockReason,
    };
  }
  if (
    finishReason &&
    ["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII"].includes(finishReason)
  ) {
    return {
      ok: false,
      message: "Google stopped the test response because of a safety or content filter.",
      finishReason,
    };
  }
  if (generatedText) {
    return {
      ok: true,
      message: `${modelName} generated a test response successfully.`,
      ...(finishReason ? { finishReason } : {}),
    };
  }
  if (finishReason === "MAX_TOKENS") {
    return {
      ok: false,
      message:
        "Google used the model’s output budget before returning visible text. Try again, or check whether this model needs a larger output budget.",
      finishReason,
    };
  }
  return {
    ok: false,
    message:
      "Google accepted the request but returned no visible text. The model may not support text output for this request.",
    ...(finishReason ? { finishReason } : {}),
  };
}

function getAuthenticatedUid(req: Request, res: Response): string | null {
  const uid = req.principal?.uid;
  if (!uid) {
    res
      .status(401)
      .json({ error: "Unauthorized: Missing user authentication.", requestId: req.id });
    return null;
  }
  return uid;
}

export function getAttestation(req: Request, res: Response): void {
  const uid = getAuthenticatedUid(req, res);
  if (!uid) return;
  const { primaryKeyFingerprint, fallbackFingerprints, ...summary } =
    getVaultAttestationFingerprint();
  const health = verifyVaultHealth();
  // Key fingerprints describe the server's master keys, so only operators may see them.
  const attestation =
    req.principal?.role === "admin"
      ? { ...summary, primaryKeyFingerprint, fallbackFingerprints }
      : summary;
  res.json({ attestation, health });
}

export async function listCredentials(req: Request, res: Response): Promise<void> {
  const uid = getAuthenticatedUid(req, res);
  if (!uid) return;
  const unavailableProviders: ProviderId[] = [];
  const providers = await listProviderCredentials(uid, unavailableProviders);
  // Saved endpoint overrides sync across devices. API keys are never returned.
  const baseUrls: Partial<Record<ProviderId, string>> = {};
  // How each credential was connected (OAuth sign-in only); the issued key itself stays sealed.
  const connections: Partial<Record<ProviderId, { method: string; connectedAt: number }>> = {};
  for (const provider of providers) {
    const credential = await getProviderCredential(uid, provider);
    const baseUrl = credential?.baseUrl?.trim();
    if (baseUrl) baseUrls[provider] = baseUrl;
    if (credential?.authKind === "oauth" && credential.oauth) {
      connections[provider] = {
        method: credential.oauth.method,
        connectedAt: credential.oauth.connectedAt,
      };
    }
  }
  res.json({ providers, unavailableProviders, baseUrls, connections });
}

/**
 * Resolves the key and endpoint for a live model probe: a draft key from the body, else the
 * caller's vault key at its saved endpoint. Nothing is persisted.
 */
async function resolveProbeCredential(
  req: Request,
  res: Response,
  uid: string,
  provider: ProviderId
): Promise<{ apiKey: string; baseUrl: string } | null> {
  const body = req.body as { apiKey?: unknown; baseUrl?: unknown } | undefined;
  const draftKey = typeof body?.apiKey === "string" ? body.apiKey.trim() : "";
  const draftBaseUrl = typeof body?.baseUrl === "string" ? body.baseUrl.trim() : "";
  const { name: providerName, defaultBaseUrl, requiresBaseUrl } = PROVIDER_CATALOG[provider];
  let saved: Awaited<ReturnType<typeof getProviderCredential>> = null;
  try {
    saved = await getProviderCredential(uid, provider);
  } catch (err) {
    if (!(err instanceof CredentialDecryptionError)) throw err;
    if (!draftKey) {
      res.status(422).json({
        error: `Your saved ${providerName} key could not be read. Re-enter it to continue.`,
        requestId: req.id,
      });
      return null;
    }
  }
  const apiKey = draftKey || saved?.apiKey;
  if (!isValidApiKey(apiKey)) {
    res.status(400).json({ error: `Enter a valid ${providerName} API key.` });
    return null;
  }

  let baseUrl: string;
  try {
    baseUrl = normalizeBaseUrl(draftBaseUrl || saved?.baseUrl || defaultBaseUrl);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Provider base URL is invalid.",
    });
    return null;
  }
  // A saved key is only ever tested against its saved endpoint; another endpoint needs the key
  // typed again, so a session alone can never send the stored key to a new host.
  if (!draftKey && !sameEndpoint(baseUrl, saved?.baseUrl, provider)) {
    res.status(400).json({
      error: `Enter your ${providerName} API key again to verify it against a different endpoint.`,
    });
    return null;
  }
  const usesCatalogEndpoint = baseUrl === normalizeBaseUrl(defaultBaseUrl);
  // Account-scoped providers publish only a URL template; probing it would always fail.
  if (requiresBaseUrl && usesCatalogEndpoint) {
    res.status(422).json({
      error: `${providerName} needs your account endpoint. Add it before verifying the key.`,
    });
    return null;
  }
  return { apiKey, baseUrl };
}

export async function checkGoogleModelAccess(req: Request, res: Response): Promise<void> {
  const uid = getAuthenticatedUid(req, res);
  if (!uid) return;
  await probeGoogleModels(req, res, uid);
}

async function probeGoogleModels(req: Request, res: Response, uid: string): Promise<void> {
  const credential = await resolveProbeCredential(req, res, uid, "google");
  if (!credential) return;
  const { apiKey, baseUrl } = credential;
  const body = req.body as { modelId?: unknown } | undefined;
  const modelId = typeof body?.modelId === "string" ? body.modelId : undefined;
  if (modelId) {
    const model = MODEL_REGISTRY[modelId];
    if (!model || model.provider !== "google" || !model.isChatModel) {
      res.status(400).json({ error: "Choose a supported Google chat model to test." });
      return;
    }

    try {
      const response = await fetchProvider(
        `${baseUrl}/models/${encodeURIComponent(model.upstreamModelId)}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: "Reply with OK." }] }],
            // Google counts internal thinking tokens against this limit too. A
            // small probe budget can end a reasoning model's response before it
            // emits visible text, so keep the probe budget aligned with real use.
            generationConfig: { maxOutputTokens: 1024 },
          }),
          signal: AbortSignal.timeout(15_000),
        }
      );
      if (!response.ok) {
        const message =
          response.status === 401 || response.status === 403
            ? "Google rejected this key for the selected model. Check project access and API setup."
            : response.status === 404
              ? "Google does not expose this model to the key’s project or region."
              : response.status === 429
                ? "Google accepted the key but its quota or rate limit blocked this test."
                : response.status >= 500
                  ? "Google’s generation service is temporarily unavailable. Try again shortly."
                  : "Google rejected the test request. Check model access and API setup.";
        res.status(200).json({ test: { modelId, ok: false, message } });
        return;
      }
      const payload = (await response.json()) as GoogleProbeResponse;
      const result = parseGoogleModelProbeResponse(payload, model.name);
      res.status(200).json({
        test: {
          modelId,
          ...result,
        },
      });
    } catch (error) {
      const timedOut =
        error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      res.status(200).json({
        test: {
          modelId,
          ok: false,
          message: timedOut
            ? "The model test timed out. Try again or check Google’s service status."
            : "Could not reach Google for this model test. Check your connection and retry.",
        },
      });
    }
    return;
  }

  const available = new Set<string>();
  let pageToken: string | undefined;
  try {
    // Google paginates the model catalog. Bound pagination to protect this user-facing check.
    for (let page = 0; page < 3; page += 1) {
      const url = new URL(`${baseUrl}/models`);
      url.searchParams.set("pageSize", "1000");
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const response = await fetchProvider(url.toString(), {
        headers: { "x-goog-api-key": apiKey },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        // Never reflect Google's response body: it can include sensitive request details.
        const rejectedKey = [400, 401, 403].includes(response.status);
        res.status(rejectedKey ? 422 : 502).json({
          error: rejectedKey
            ? "Google rejected this key or the Generative Language API is not enabled for its project."
            : "Google could not list models right now. Try again shortly.",
        });
        return;
      }
      const payload = (await response.json()) as {
        models?: Array<{ name?: unknown; supportedGenerationMethods?: unknown }>;
        nextPageToken?: unknown;
      };
      if (!Array.isArray(payload.models)) {
        res
          .status(502)
          .json({ error: "Google returned an unreadable model catalog. Try again shortly." });
        return;
      }
      for (const model of payload.models ?? []) {
        if (
          typeof model.name === "string" &&
          Array.isArray(model.supportedGenerationMethods) &&
          model.supportedGenerationMethods.includes("generateContent")
        ) {
          available.add(model.name.replace(/^models\//, ""));
        }
      }
      pageToken = typeof payload.nextPageToken === "string" ? payload.nextPageToken : undefined;
      if (!pageToken) break;
    }
  } catch {
    res
      .status(502)
      .json({ error: "Could not check Google model access. Check your connection and retry." });
    return;
  }

  const models = Object.values(MODEL_REGISTRY)
    .filter((model) => model.provider === "google" && model.isChatModel)
    .map((model) => ({ id: model.id, available: available.has(model.upstreamModelId) }));
  const discoveredModels = [...available]
    .sort((a, b) => a.localeCompare(b))
    .slice(0, 200)
    .map((id) => ({ id, name: id }));
  res.json({ valid: true, provider: "google", models, discoveredModels });
}

/**
 * Verify a provider API key + base URL live against the upstream `/models` API
 * and return discovered live models plus matching catalog availability.
 */
export async function checkProviderModels(req: Request, res: Response): Promise<void> {
  const uid = getAuthenticatedUid(req, res);
  if (!uid) return;
  const provider = req.params["provider"] as ProviderId;
  if (!PROVIDER_IDS.includes(provider)) {
    res.status(400).json({ error: "Invalid provider specified.", requestId: req.id });
    return;
  }
  if (isProviderRetired(provider)) {
    res
      .status(410)
      .json({ error: `${PROVIDER_CATALOG[provider].name} has been retired.`, requestId: req.id });
    return;
  }
  if (provider === "google") await probeGoogleModels(req, res, uid);
  else await probeProviderModels(req, res, uid, provider);
}

/** Cloud discovery uses the same account, region and credentials as chat. */
function modelListRequest(provider: ProviderId, baseUrl: string, key: string) {
  let url = baseUrl + "/models";
  const headers: Record<string, string> = {};
  if (provider === "azure") {
    headers["api-key"] = key;
    // Both classic deployment bases and v1 bases list offerings on the v1 API.
    const resource = baseUrl.replace(/\/deployments(?:\/[^/]*)?$/i, "");
    url = resource.replace(/\/openai$/i, "/openai/v1") + "/models";
  } else if (provider === "anthropic") {
    headers["x-api-key"] = key;
    headers["anthropic-version"] = "2023-06-01";
  } else {
    headers["Authorization"] = "Bearer " + key;
    if (provider === "amazon-bedrock") {
      // ListFoundationModels is a control-plane operation. Never rewrite a custom gateway.
      const endpoint = new URL(baseUrl);
      if (/^bedrock-runtime\.[a-z0-9-]+\.amazonaws\.com(?:\.cn)?$/.test(endpoint.hostname)) {
        endpoint.hostname = endpoint.hostname.replace("bedrock-runtime.", "bedrock.");
      }
      url = endpoint.href.replace(/\/$/, "") + "/foundation-models?byOutputModality=TEXT";
    } else if (provider === "cloudflare" && baseUrl.endsWith("/ai/v1")) {
      url = baseUrl.slice(0, -3) + "/models/search?task=Text%20Generation";
    } else if (provider === "perplexity") {
      url = baseUrl.replace(/\/+$/, "").replace(/\/v1$/i, "") + "/v1/models";
    }
  }
  return { url, headers };
}

type ListEntry = { id?: unknown; name?: unknown; display_name?: unknown };

function modelListEntries(provider: ProviderId, payload: unknown): ListEntry[] | null {
  const body = payload as {
    data?: ListEntry[];
    models?: ListEntry[];
    result?: ListEntry[];
    success?: boolean;
    modelSummaries?: Array<{ modelId?: unknown; modelName?: unknown }>;
  } | null;
  if (provider === "amazon-bedrock") {
    return Array.isArray(body?.modelSummaries)
      ? body.modelSummaries.map((model) => ({ id: model?.modelId, name: model?.modelName }))
      : null;
  }
  if (provider === "cloudflare") {
    if (body?.success === false) return null;
    // Workers AI expects the model name (@cf/...), not the internal UUID, for chat.
    if (Array.isArray(body?.result)) return body.result.map((model) => ({ id: model?.name }));
  }
  if (Array.isArray(body?.data)) return body.data;
  if (Array.isArray(body?.models)) return body.models;
  return null;
}

/** Express mode has no list operation. Check a stable Flash model without generating tokens.
 * Report only the tested model so unknown availability stays unknown in the UI. */
async function probeVertexCatalog(res: Response, baseUrl: string, key: string): Promise<void> {
  const models = Object.values(MODEL_REGISTRY).filter(
    (model) => model.provider === "google-vertex" && model.isChatModel
  );
  const candidate =
    models.find((model) => /^gemini-[\d.]+-flash(-lite)?$/.test(model.upstreamModelId)) ??
    models[0];
  if (!candidate) {
    res.status(502).json({ error: "No Vertex chat model is configured for verification." });
    return;
  }
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (key.startsWith("ya29.")) headers["Authorization"] = "Bearer " + key;
  else headers["x-goog-api-key"] = key;
  const response = await fetchProvider(
    baseUrl + "/models/" + encodeURIComponent(candidate.upstreamModelId) + ":countTokens",
    {
      method: "POST",
      headers,
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "OK" }] }] }),
      signal: AbortSignal.timeout(10_000),
    }
  );
  if (!response.ok) {
    const rejected = [400, 401, 403, 404].includes(response.status);
    res.status(rejected ? 422 : 502).json({
      error: rejected
        ? "Vertex could not verify this key. Check the endpoint and model access, or test a specific model."
        : "Vertex could not check model access right now. Try again shortly.",
    });
    return;
  }
  const payload = (await response.json()) as { totalTokens?: unknown };
  if (typeof payload?.totalTokens !== "number" || payload.totalTokens < 1) {
    res.status(502).json({ error: "Vertex returned an unreadable token count." });
    return;
  }
  res.json({
    valid: true,
    provider: "google-vertex",
    models: [{ id: candidate.id, available: true }],
    discoveredModels: [{ id: candidate.upstreamModelId, name: candidate.name }],
  });
}

async function probeProviderModels(
  req: Request,
  res: Response,
  uid: string,
  provider: Exclude<ProviderId, "google">
): Promise<void> {
  const credential = await resolveProbeCredential(req, res, uid, provider);
  if (!credential) return;
  const { apiKey, baseUrl } = credential;
  const body = req.body as { modelId?: unknown } | undefined;
  const modelId = typeof body?.modelId === "string" ? body.modelId.trim() : undefined;
  if (modelId) {
    const registered = MODEL_REGISTRY[modelId];
    const isRegisteredForProvider =
      registered &&
      registered.provider === provider &&
      registered.isChatModel &&
      registered.id !== "custom-model";
    const displayName = isRegisteredForProvider ? registered.name : modelId;
    try {
      const reply = await generateMultiProviderChat({
        modelId: isRegisteredForProvider ? registered.id : "custom-model",
        ...(!isRegisteredForProvider ? { customModel: modelId, customProvider: provider } : {}),
        injectedApiKey: apiKey,
        injectedBaseUrl: baseUrl,
        messages: [{ role: "user", content: "Reply with OK." }],
        systemInstruction: "You are a connectivity test. Reply concisely with OK.",
        maxOutputTokens: 256,
        signal: AbortSignal.timeout(15_000),
      });
      res.status(200).json({
        test: {
          modelId,
          ok: reply.text.trim().length > 0,
          message:
            reply.text.trim().length > 0
              ? `${displayName} responded cleanly.`
              : `${displayName} returned an empty response.`,
        },
      });
    } catch (error) {
      res.status(200).json({
        test: {
          modelId,
          ok: false,
          message: actionableProviderError(error instanceof Error ? error.message : String(error)),
        },
      });
    }
    return;
  }

  const cleanKey = apiKey.replace(/[^\x21-\x7E]/g, "");
  try {
    if (provider === "google-vertex") {
      return await probeVertexCatalog(res, baseUrl, cleanKey);
    }
    const { url, headers } = modelListRequest(provider, baseUrl, cleanKey);
    const response = await fetchProvider(url, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const providerName = PROVIDER_CATALOG[provider].name;
      const rejectedKey = [401, 403].includes(response.status);
      const badEndpoint = response.status === 404;
      res.status(rejectedKey || badEndpoint ? 422 : 502).json({
        error: rejectedKey
          ? `${providerName} rejected this API key. Check that the key is active and has permissions.`
          : badEndpoint
            ? `Could not find the model catalog at ${PROVIDER_CATALOG[provider].name}. Check the base URL.`
            : `${providerName} could not list models right now (HTTP ${response.status}). Try again shortly.`,
      });
      return;
    }

    const rawEntries = modelListEntries(provider, await response.json().catch(() => null));
    if (!rawEntries) {
      res.status(502).json({
        error: `${PROVIDER_CATALOG[provider].name} returned an unreadable model catalog.`,
      });
      return;
    }

    const NON_CHAT_MODEL_RE =
      /(?:^|\/|-|_)(?:embed|embedding|rerank|moderation|guardrail|tts|whisper|transcrib|audio-only|speech|imagen|flux|dall-e|sdxl|stable-diffusion|veo|sora|kling|hy-mt)(?:$|\/|-|_|\d)/i;

    const discoveredMap = new Map<
      string,
      { id: string; name: string; isFree?: boolean; supportsImages?: boolean }
    >();
    for (const entry of rawEntries) {
      if (!entry || typeof entry.id !== "string" || !entry.id.trim()) continue;
      const id = entry.id.trim();
      const record = entry as Record<string, unknown>;
      const arch = record.architecture as
        { input_modalities?: unknown; output_modalities?: unknown } | undefined;
      if (provider === "openrouter" || provider === "custom") {
        if (NON_CHAT_MODEL_RE.test(id)) continue;
        if (Array.isArray(arch?.output_modalities) && !arch.output_modalities.includes("text")) {
          continue;
        }
      }
      const pricing = record.pricing as { prompt?: unknown; completion?: unknown } | undefined;
      const isFree =
        id.endsWith(":free") ||
        (pricing?.prompt !== undefined &&
          pricing?.completion !== undefined &&
          Number(pricing.prompt) === 0 &&
          Number(pricing.completion) === 0);
      const supportsImages = Array.isArray(arch?.input_modalities)
        ? arch.input_modalities.includes("image")
        : undefined;
      const displayName =
        typeof entry.display_name === "string" && entry.display_name.trim()
          ? entry.display_name.trim()
          : typeof entry.name === "string" && entry.name.trim()
            ? entry.name.trim()
            : id;
      if (!discoveredMap.has(id)) {
        discoveredMap.set(id, {
          id,
          name: displayName,
          ...(provider === "openrouter" || provider === "custom" ? { isFree } : {}),
          ...(supportsImages !== undefined ? { supportsImages } : {}),
        });
      }
    }

    const models =
      PROVIDER_CATALOG[provider].modelListKind === "agent"
        ? []
        : Object.values(MODEL_REGISTRY)
            .filter(
              (model) =>
                model.provider === provider && model.isChatModel && model.id !== "custom-model"
            )
            .map((model) => ({
              id: model.id,
              available: discoveredMap.has(model.upstreamModelId),
            }));
    const discoveredModels = [...discoveredMap.values()]
      .sort(
        (a, b) =>
          Number(Boolean(b.isFree)) - Number(Boolean(a.isFree)) || a.name.localeCompare(b.name)
      )
      .slice(0, 250);

    res.json({ valid: true, provider, models, discoveredModels });
  } catch {
    res.status(502).json({
      error: `Could not reach ${PROVIDER_CATALOG[provider].name}. Check the endpoint and your network, then retry.`,
    });
  }
}

export async function putCredential(req: Request, res: Response): Promise<void> {
  const uid = getAuthenticatedUid(req, res);
  if (!uid) return;
  const body = req.body as ProviderCredentialRequest;
  if (isProviderRetired(body.provider)) {
    res.status(410).json({ error: `${PROVIDER_CATALOG[body.provider].name} has been retired.` });
    return;
  }
  const apiKey = body.apiKey.trim();
  if (!isValidApiKey(apiKey)) {
    res.status(400).json({
      error: `Enter a valid ${PROVIDER_CATALOG[body.provider].name} API key.`,
      requestId: req.id,
    });
    return;
  }
  const clearBaseUrl = body.baseUrl === null || body.baseUrl?.trim() === "";
  let baseUrl: string | undefined;
  if (typeof body.baseUrl === "string" && !clearBaseUrl) {
    try {
      baseUrl = normalizeBaseUrl(body.baseUrl);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Provider base URL is invalid.",
      });
      return;
    }
  }
  if (baseUrl === undefined && !clearBaseUrl) {
    try {
      baseUrl = (await getProviderCredential(uid, body.provider))?.baseUrl;
    } catch (err) {
      // Replacing a key is also the recovery path for an entry encrypted by a lost key.
      if (!(err instanceof CredentialDecryptionError)) throw err;
    }
  }
  await saveProviderCredential(uid, body.provider, {
    apiKey,
    ...(baseUrl ? { baseUrl } : {}),
  });
  res.status(204).end();
}

export async function updateCredentialEndpoint(req: Request, res: Response): Promise<void> {
  const uid = getAuthenticatedUid(req, res);
  if (!uid) return;
  const body = req.body as ProviderEndpointRequest;
  if (isProviderRetired(body.provider)) {
    res.status(410).json({ error: `${PROVIDER_CATALOG[body.provider].name} has been retired.` });
    return;
  }
  let baseUrl: string | undefined;
  try {
    baseUrl = body.baseUrl ? normalizeBaseUrl(body.baseUrl) : undefined;
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Provider base URL is invalid.",
    });
    return;
  }
  // Resetting to the provider's own default sends the key nowhere new, so it is a clear.
  if (baseUrl && baseUrl === normalizeBaseUrl(PROVIDER_CATALOG[body.provider].defaultBaseUrl)) {
    baseUrl = undefined;
  }
  try {
    // A new destination needs the saved key typed again: a session token alone must never be
    // able to move a stored key to a host its holder controls.
    if (baseUrl) {
      const providerName = PROVIDER_CATALOG[body.provider].name;
      const signedIn = await getProviderCredential(uid, body.provider);
      // A key issued by a provider sign-in belongs to that provider's own endpoint only.
      if (signedIn?.authKind === "oauth") {
        res.status(409).json({
          error: `This ${providerName} connection came from signing in, so it only works with ${providerName}. Disconnect it and save an API key to use another endpoint.`,
          requestId: req.id,
        });
        return;
      }
      const suppliedKey = body.apiKey?.trim();
      if (!suppliedKey) {
        res.status(400).json({
          error: `Enter your ${providerName} API key again to change the endpoint.`,
          requestId: req.id,
        });
        return;
      }
      const existing = await getProviderCredential(uid, body.provider);
      if (!existing) {
        res.status(404).json({ error: "No saved provider credential exists." });
        return;
      }
      if (!sameSecret(suppliedKey, existing.apiKey.trim())) {
        res.status(403).json({
          error: `That key does not match your saved ${providerName} key. Save the new key with the endpoint instead.`,
          requestId: req.id,
        });
        return;
      }
    }
    const updated = await updateProviderEndpoint(uid, body.provider, baseUrl);
    if (!updated) {
      res.status(404).json({ error: "No saved provider credential exists." });
      return;
    }
    res.status(204).end();
  } catch (err) {
    if (err instanceof CredentialDecryptionError) {
      res.status(422).json({
        error:
          "Existing credential cannot be decrypted (key mismatch or corrupted data). Please re-enter the API key.",
      });
      return;
    }
    throw err;
  }
}

/** Constant-time comparison so response timing never reveals how much of a key matched. */
function sameSecret(a: string, b: string): boolean {
  const left = crypto.createHash("sha256").update(a).digest();
  const right = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(left, right);
}

export async function removeCredential(req: Request, res: Response): Promise<void> {
  const uid = getAuthenticatedUid(req, res);
  if (!uid) return;
  const provider = req.params["provider"] as ProviderId;
  if (!PROVIDER_IDS.includes(provider)) {
    res.status(400).json({ error: "Invalid provider specified.", requestId: req.id });
    return;
  }
  await deleteProviderCredential(uid, provider);
  res.status(204).end();
}

export { getProviderCredential };
