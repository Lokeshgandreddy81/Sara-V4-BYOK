import assert from "node:assert/strict";
import test from "node:test";
import {
  getModelMeta,
  getChatModels,
  getChatModelsForProvider,
  modelSupportsInput,
  getUnsupportedInputMessage,
  PROVIDER_CATALOG,
  PROVIDER_IDS,
  ACTIVE_PROVIDER_IDS,
  isProviderRetired,
  MODEL_REGISTRY,
  DEFAULT_MODEL_ID,
  resolveLiveModelId,
  CURATED_MODEL_IDS,
  PROVIDER_OAUTH_RETURN_PATH,
  providerAuthMethods,
  type ProviderId,
} from "../index.js";
import modelsDevSnapshot from "./modelsDevCatalog.generated.json" with { type: "json" };
import {
  CreateConversationRequestSchema,
  ProviderOAuthCompleteRequestSchema,
  ProviderOAuthStartRequestSchema,
} from "../schemas/index.js";

test("PROVIDER_CATALOG: validates completeness and consistency across all provider IDs", () => {
  for (const id of PROVIDER_IDS) {
    const provider = PROVIDER_CATALOG[id];
    assert.ok(provider, `Provider metadata must exist for ID: ${id}`);
    assert.equal(provider.id, id);
    assert.ok(provider.name.trim().length > 0, `Provider ${id} must have a non-empty name`);
    assert.ok(provider.tagline.trim().length > 0, `Provider ${id} must have a non-empty tagline`);
    assert.ok(
      provider.envKeyName.trim().length > 0,
      `Provider ${id} must have a non-empty envKeyName`
    );
    assert.ok(provider.docsUrl.startsWith("https://"), `Provider ${id} must have a secure docsUrl`);
    assert.ok(
      provider.defaultBaseUrl.startsWith("https://"),
      `Provider ${id} must have a secure defaultBaseUrl`
    );
  }
});

test("PROVIDER_IDS: keeps Milestone 1 providers stable and the custom endpoint last", () => {
  const original: Record<string, string> = {
    anthropic: "https://api.anthropic.com/v1",
    openai: "https://api.openai.com/v1",
    google: "https://generativelanguage.googleapis.com/v1beta",
    deepseek: "https://api.deepseek.com",
    kimi: "https://api.moonshot.ai/v1",
    qwen: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
    xai: "https://api.x.ai/v1",
    custom: "https://openrouter.ai/api/v1",
  };
  for (const [id, baseUrl] of Object.entries(original)) {
    assert.ok((PROVIDER_IDS as readonly string[]).includes(id), `${id} must stay a provider`);
    assert.equal(PROVIDER_CATALOG[id as ProviderId].defaultBaseUrl, baseUrl);
  }
  assert.equal(PROVIDER_IDS[PROVIDER_IDS.length - 1], "custom");
  assert.equal(new Set(PROVIDER_IDS).size, PROVIDER_IDS.length);
  assert.ok(PROVIDER_IDS.length >= 20, "Expected OpenCode-scale provider coverage");
  const names = PROVIDER_IDS.map((id) => PROVIDER_CATALOG[id].name);
  assert.equal(new Set(names).size, names.length, "Provider names must be distinguishable");
});

test("retired providers remain addressable for cleanup but have no selectable chat models", () => {
  assert.ok(PROVIDER_IDS.includes("github-models"));
  assert.equal(isProviderRetired("github-models"), true);
  assert.equal(ACTIVE_PROVIDER_IDS.includes("github-models"), false);
  assert.deepEqual(getChatModelsForProvider("github-models"), []);
  assert.ok(getChatModels().every((model) => !isProviderRetired(model.provider)));
});

test("PROVIDER_CATALOG: account-specific endpoints are flagged instead of silently used", () => {
  assert.equal(PROVIDER_CATALOG.cloudflare.requiresBaseUrl, true);
  for (const id of PROVIDER_IDS) {
    const { defaultBaseUrl, requiresBaseUrl } = PROVIDER_CATALOG[id];
    assert.doesNotThrow(() => new URL(defaultBaseUrl), `${id} default endpoint must parse`);
    if (/ACCOUNT_ID|\{|\$/.test(defaultBaseUrl)) {
      assert.equal(requiresBaseUrl, true, `${id} has a placeholder endpoint`);
    }
  }
});

test("providerAuthMethods: every provider takes an API key; only sanctioned sign-ins are listed", () => {
  for (const id of PROVIDER_IDS) {
    const methods = providerAuthMethods(id);
    assert.equal(methods[0], "api_key", `${id} must keep the API-key flow first`);
    assert.equal(new Set(methods).size, methods.length, `${id} lists a method twice`);
  }
  assert.deepEqual(providerAuthMethods("openrouter"), ["api_key", "oauth_pkce"]);
  // Phase 1 enables no device flow and no consumer-subscription sign-in (see
  // specs/subscription-oauth-connect/choices.md D-1 and D-2).
  const signIns = PROVIDER_IDS.filter((id) => providerAuthMethods(id).length > 1);
  assert.deepEqual(signIns, ["openrouter"]);
  assert.equal(
    PROVIDER_IDS.some((id) => providerAuthMethods(id).includes("oauth_device")),
    false
  );
});

test("provider OAuth request schemas bound their inputs and the return path targets Providers", () => {
  assert.equal(PROVIDER_OAUTH_RETURN_PATH, "/chat?view=customize&category=Providers");
  assert.equal(
    ProviderOAuthStartRequestSchema.safeParse({ redirectUri: "https://sara.example/chat" }).success,
    true
  );
  assert.equal(
    ProviderOAuthStartRequestSchema.safeParse({ redirectUri: "not a url" }).success,
    false
  );
  assert.equal(
    ProviderOAuthCompleteRequestSchema.safeParse({ code: "c", state: "s" }).success,
    true
  );
  assert.equal(
    ProviderOAuthCompleteRequestSchema.safeParse({ code: "", state: "s" }).success,
    false
  );
  assert.equal(
    ProviderOAuthCompleteRequestSchema.safeParse({ code: "c", state: "x".repeat(8193) }).success,
    false
  );
});

test("model catalog IDs are unique and verified entries have complete model facts", () => {
  const ids = Object.values(MODEL_REGISTRY).map((model) => model.id);
  assert.equal(new Set(ids).size, ids.length, "Catalog IDs must be unique");

  for (const model of Object.values(MODEL_REGISTRY)) {
    assert.ok(model.id.trim(), "Every model needs an internal ID");
    assert.ok(model.name.trim(), `${model.id} needs a display name`);
    assert.ok(model.upstreamModelId.trim(), `${model.id} needs an upstream ID`);
    assert.ok(model.sourceUrl?.startsWith("https://"), `${model.id} needs source provenance`);
    if (model.catalogStatus === "verified" && model.isChatModel) {
      assert.ok(model.contextWindowTokens, `${model.id} needs a context limit`);
      assert.ok("maxOutputTokens" in model, `${model.id} needs an output-limit value`);
      assert.equal(typeof model.supportsVision, "boolean", `${model.id} needs a vision flag`);
      assert.equal(typeof model.supportsReasoning, "boolean", `${model.id} needs a reasoning flag`);
    }
    if (model.pricing) {
      assert.ok(model.pricing.inputUsdPerMillion >= 0, `${model.id} input price must be valid`);
      assert.ok(model.pricing.outputUsdPerMillion >= 0, `${model.id} output price must be valid`);
    }
  }
});

test("default conversation model exists and legacy IDs resolve to selectable successors", () => {
  const schemaDefault = CreateConversationRequestSchema.parse({}).model;
  assert.equal(schemaDefault, DEFAULT_MODEL_ID);
  assert.ok(MODEL_REGISTRY[DEFAULT_MODEL_ID]?.isChatModel);

  for (const model of Object.values(MODEL_REGISTRY)) {
    if (model.catalogStatus !== "legacy") continue;
    assert.ok(model.legacySuccessorId, `${model.id} needs a successor`);
    const successor = MODEL_REGISTRY[model.legacySuccessorId!];
    assert.ok(successor, `${model.id} successor must exist`);
    assert.equal(successor.catalogStatus, "verified");
    assert.equal(successor.isChatModel, true);
    assert.equal(resolveLiveModelId(model.id), successor.id);
  }
});

test("getModelMeta: accurately retrieves known catalog models and provides safe fallback for unknown models", () => {
  // Known Anthropic model
  const claude = getModelMeta("claude-opus-5.5");
  assert.equal(claude.id, "claude-opus-5.5");
  assert.equal(claude.provider, "anthropic");
  assert.equal(claude.apiProtocol, "anthropic-messages");
  assert.equal(claude.isChatModel, true);

  // Known Google model
  const gemini = getModelMeta("gemini-3.8-flash");
  assert.equal(gemini.id, "gemini-3.8-flash");
  assert.equal(gemini.provider, "google");
  assert.equal(gemini.apiProtocol, "gemini-generate-content");

  // Known OpenAI model
  const gpt = getModelMeta("gpt-6-astra");
  assert.equal(gpt.id, "gpt-6-astra");
  assert.equal(gpt.provider, "openai");
  assert.equal(gpt.apiProtocol, "openai-chat-completions");

  // Unknown model fallback: defaults safely to Gemini flash with text and image modalities
  const fallback = getModelMeta("unrecognized-custom-ai-v99");
  assert.equal(fallback.id, "unrecognized-custom-ai-v99");
  assert.equal(fallback.name, "unrecognized-custom-ai-v99");
  assert.equal(fallback.provider, "google");
  assert.equal(fallback.upstreamModelId, "gemini-3.8-flash");
  assert.equal(fallback.envKeyName, "GEMINI_API_KEY");
  assert.equal(fallback.isChatModel, true);
  assert.deepEqual(fallback.inputModalities, ["text", "image"]);
});

test("getChatModels & getChatModelsForProvider: correctly filters chat-capable models", () => {
  const allChatModels = getChatModels();
  assert.ok(allChatModels.length > 5, "Expected multiple chat models in catalog");
  assert.ok(allChatModels.every((m) => m.isChatModel === true));

  const anthropicChat = getChatModelsForProvider("anthropic");
  assert.ok(anthropicChat.length > 0);
  assert.ok(anthropicChat.every((m) => m.provider === "anthropic" && m.isChatModel === true));

  const googleChat = getChatModelsForProvider("google");
  assert.ok(googleChat.length > 0);
  assert.ok(googleChat.every((m) => m.provider === "google" && m.isChatModel === true));
});

test("modelSupportsInput & getUnsupportedInputMessage: validates input modalities and user feedback", () => {
  assert.equal(modelSupportsInput("gemini-3.8-flash", "text"), true);
  assert.equal(modelSupportsInput("gemini-3.8-flash", "image"), true);

  // DeepSeek reasoning models accept text
  assert.equal(modelSupportsInput("deepseek-v4-pro", "text"), true);

  // Unsupported video feedback
  const videoError = getUnsupportedInputMessage("claude-opus-5.5", "video");
  assert.ok(videoError.includes("does not support video input"));
});

test("MODEL_REGISTRY: merges the models.dev snapshot at OpenCode scale", () => {
  const chatModels = getChatModels();
  assert.ok(chatModels.length >= 150, `Expected 150+ chat models, got ${chatModels.length}`);
  for (const model of Object.values(MODEL_REGISTRY)) {
    assert.ok(
      (PROVIDER_IDS as readonly string[]).includes(model.provider),
      `${model.id} references unknown provider ${model.provider}`
    );
  }
  const providersWithModels = new Set(chatModels.map((model) => model.provider));
  assert.ok(providersWithModels.size >= 15, "Most providers should ship catalog models");
});

test("MODEL_REGISTRY: curated Sara entries are never replaced or duplicated by generated data", () => {
  assert.ok(CURATED_MODEL_IDS.includes(DEFAULT_MODEL_ID));
  for (const id of ["claude-opus-5.5", "gpt-6-astra", "gemini-3.8-flash", "custom-model"]) {
    assert.ok(CURATED_MODEL_IDS.includes(id), `${id} must stay curated`);
    assert.notEqual(MODEL_REGISTRY[id]?.sourceUrl, "https://models.dev");
  }
  const curatedUpstream = new Set(
    CURATED_MODEL_IDS.map(
      (id) => `${MODEL_REGISTRY[id]!.provider}/${MODEL_REGISTRY[id]!.upstreamModelId}`
    )
  );
  for (const model of Object.values(MODEL_REGISTRY)) {
    if (model.sourceUrl !== "https://models.dev") continue;
    assert.ok(!CURATED_MODEL_IDS.includes(model.id), `${model.id} overrode a curated entry`);
    assert.ok(
      !curatedUpstream.has(`${model.provider}/${model.upstreamModelId}`),
      `${model.id} duplicates a curated upstream model`
    );
  }
  // Sonnet's curated price and modalities survive a snapshot entry for the same upstream ID.
  const sonnet = MODEL_REGISTRY["claude-sonnet-5.5"]!;
  assert.deepEqual(sonnet.pricing, { inputUsdPerMillion: 2, outputUsdPerMillion: 10 });
  assert.deepEqual(sonnet.inputModalities, ["text", "image"]);
});

test("MODEL_REGISTRY: generated models can never unlock the host free-tier key", () => {
  const generated = Object.values(MODEL_REGISTRY).filter(
    (model) => model.sourceUrl === "https://models.dev"
  );
  assert.ok(generated.length > 0);
  for (const model of generated) {
    assert.notEqual(model.isFree, true, `${model.id} must not be treated as a free model`);
    assert.notEqual(model.provider, "custom");
    assert.notEqual(model.apiProtocol, "user-configured-provider-native");
    if (model.maxOutputTokens && model.contextWindowTokens) {
      assert.ok(
        model.maxOutputTokens <= model.contextWindowTokens / 2,
        `${model.id} must leave room for the prompt after reserving output`
      );
    }
  }
  // Snapshot entries with $0 pricing (for example OpenRouter ":free" routes) stay BYOK-only.
  const zeroPriced = (modelsDevSnapshot.models as Array<Record<string, unknown>>).filter(
    (raw) =>
      (raw["pricing"] as { inputUsdPerMillion?: number } | undefined)?.inputUsdPerMillion === 0
  );
  assert.ok(zeroPriced.length > 0, "Fixture expectation: the snapshot has $0 routes");
  for (const raw of zeroPriced) {
    const model = MODEL_REGISTRY[raw["id"] as string];
    if (model) assert.notEqual(model.isFree, true);
  }
});
