export const PROVIDER_IDS = [
  "anthropic",
  "openai",
  "google",
  "deepseek",
  "kimi",
  "qwen",
  "xai",
  "openrouter",
  "groq",
  "mistral",
  "together",
  "fireworks",
  "perplexity",
  "cohere",
  "nebius",
  "novita",
  "nvidia",
  "cloudflare",
  "ollama",
  "github-models",
  "azure",
  "google-vertex",
  "amazon-bedrock",
  "custom",
] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];

/**
 * How a user can connect a provider: paste an API key, sign in through the provider's OAuth PKCE
 * page, or approve a device code. Every provider supports `api_key`.
 */
export type ProviderAuthMethod = "api_key" | "oauth_pkce" | "oauth_device";

/** Where a provider OAuth sign-in returns: the Providers tab of Customize. */
export const PROVIDER_OAUTH_RETURN_PATH = "/chat?view=customize&category=Providers";

export interface ProviderMetadata {
  id: ProviderId;
  name: string;
  tagline: string;
  envKeyName: string;
  /** Representative key text for discovery/search only; never use it to validate credentials. */
  keySample: string;
  keyPlaceholder: string;
  docsUrl: string;
  defaultBaseUrl: string;
  /**
   * App-side single-turn swarm tool support, separate from upstream tool availability. Only set
   * it where a backend swarm tool adapter speaks the provider's tool-calling API.
   */
  supportsSwarmTools?: boolean;
  /**
   * The default endpoint is account-specific (for example a Cloudflare account ID), so a
   * request needs the user's saved endpoint; `defaultBaseUrl` only shows its shape.
   */
  requiresBaseUrl?: boolean;
  /** Connection methods beyond the API key; omitted means `["api_key"]` only. */
  authMethods?: readonly ProviderAuthMethod[];
  /** The upstream provider no longer accepts new connections; kept for legacy credential cleanup. */
  retired?: boolean;
  /** Model list semantics are not necessarily the same as Sara's chat API support. */
  modelListKind?: "chat" | "agent";
}

export type InputModality = "text" | "image" | "video" | "audio";
export type ModelApiProtocol =
  | "openai-chat-completions"
  | "anthropic-messages"
  | "gemini-generate-content"
  | "bedrock-converse"
  | "user-configured-provider-native";

export interface ModelMetadata {
  id: string;
  name: string;
  provider: ProviderId;
  upstreamModelId: string;
  envKeyName: string;
  tag?: string;
  description?: string;
  isFree?: boolean;
  isChatModel?: boolean;
  /** API protocol used by the backend adapter for this model. */
  apiProtocol: ModelApiProtocol;
  contextWindowTokens?: number;
  maxOutputTokens?: number | null;
  /** Inputs documented by the upstream provider, regardless of app-side support. */
  upstreamInputModalities?: InputModality[];
  /** Inputs implemented by this application's request path. */
  inputModalities?: InputModality[];
  /** Upstream reasoning capability; does not guarantee a user-facing effort control. */
  supportsReasoning?: boolean;
  supportsVision?: boolean;
  pricing?: { inputUsdPerMillion: number; outputUsdPerMillion: number };
  /** Internal ID of the active model that replaces an obsolete saved selection. */
  legacySuccessorId?: string;
  /** Upstream provider tool-call capability; app integration is a separate capability. */
  supportsTools?: boolean;
  catalogStatus?:
    "verified" | "restricted" | "unavailable" | "user-configured" | "legacy" | "unconfirmed";
  sourceUrl?: string;
  reviewedAt?: string;
}

export const PROVIDER_CATALOG: Record<ProviderId, ProviderMetadata> = {
  anthropic: {
    id: "anthropic",
    name: "Anthropic",
    tagline: "Frontier reasoning and coding intelligence with Claude",
    envKeyName: "ANTHROPIC_API_KEY",
    keySample: "sk-ant-",
    keyPlaceholder: "sk-ant-api03-...",
    docsUrl: "https://console.anthropic.com/settings/keys",
    defaultBaseUrl: "https://api.anthropic.com/v1",
    supportsSwarmTools: true,
  },
  openai: {
    id: "openai",
    name: "OpenAI",
    tagline: "High-compute general reasoning and frontier GPT models",
    envKeyName: "OPENAI_API_KEY",
    keySample: "sk-",
    keyPlaceholder: "sk-proj-...",
    docsUrl: "https://platform.openai.com/api-keys",
    defaultBaseUrl: "https://api.openai.com/v1",
    supportsSwarmTools: true,
  },
  google: {
    id: "google",
    name: "Google Gemini",
    tagline: "Low-latency multimodal synthesis and long-context models",
    envKeyName: "GEMINI_API_KEY",
    keySample: "AIza",
    keyPlaceholder: "AIzaSy...",
    docsUrl: "https://aistudio.google.com/app/apikey",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
  },
  deepseek: {
    id: "deepseek",
    name: "DeepSeek",
    tagline: "High-efficiency open-weights reasoning and fast inference",
    envKeyName: "DEEPSEEK_API_KEY",
    keySample: "sk-",
    keyPlaceholder: "DeepSeek key · sk-...",
    docsUrl: "https://platform.deepseek.com/api_keys",
    defaultBaseUrl: "https://api.deepseek.com",
    supportsSwarmTools: true,
  },
  kimi: {
    id: "kimi",
    name: "Kimi (Moonshot AI)",
    tagline: "Frontier reasoning and multimodal models from Moonshot AI",
    envKeyName: "MOONSHOT_API_KEY",
    keySample: "sk-",
    keyPlaceholder: "Moonshot key · sk-...",
    docsUrl: "https://platform.kimi.ai/docs/api/chat",
    defaultBaseUrl: "https://api.moonshot.ai/v1",
    supportsSwarmTools: true,
  },
  qwen: {
    id: "qwen",
    name: "Qwen (Alibaba Cloud)",
    tagline: "Multilingual reasoning, coding, and multimodal models",
    envKeyName: "DASHSCOPE_API_KEY",
    keySample: "sk-",
    keyPlaceholder: "DashScope key · sk-...",
    docsUrl: "https://help.aliyun.com/en/model-studio/get-api-key",
    defaultBaseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
    supportsSwarmTools: true,
  },
  xai: {
    id: "xai",
    name: "xAI (Grok)",
    tagline: "Real-time reasoning and deep analytical synthesis with Grok",
    envKeyName: "XAI_API_KEY",
    keySample: "xai-",
    keyPlaceholder: "xai-...",
    docsUrl: "https://console.x.ai/",
    defaultBaseUrl: "https://api.x.ai/v1",
    supportsSwarmTools: true,
  },
  openrouter: {
    id: "openrouter",
    name: "OpenRouter (all models)",
    tagline: "Hundreds of hosted models through one OpenRouter key",
    envKeyName: "OPENROUTER_API_KEY",
    keySample: "sk-or-",
    keyPlaceholder: "sk-or-v1-...",
    docsUrl: "https://openrouter.ai/keys",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    supportsSwarmTools: true,
    // OpenRouter's documented PKCE sign-in issues a key billed to the user's own account.
    authMethods: ["api_key", "oauth_pkce"],
  },
  groq: {
    id: "groq",
    name: "Groq",
    tagline: "Very low-latency inference for open-weights models",
    envKeyName: "GROQ_API_KEY",
    keySample: "gsk_",
    keyPlaceholder: "gsk_...",
    docsUrl: "https://console.groq.com/keys",
    defaultBaseUrl: "https://api.groq.com/openai/v1",
    supportsSwarmTools: true,
  },
  mistral: {
    id: "mistral",
    name: "Mistral AI",
    tagline: "Mistral, Magistral, and Codestral models",
    envKeyName: "MISTRAL_API_KEY",
    keySample: "",
    keyPlaceholder: "Mistral API key",
    docsUrl: "https://console.mistral.ai/api-keys",
    defaultBaseUrl: "https://api.mistral.ai/v1",
    supportsSwarmTools: true,
  },
  together: {
    id: "together",
    name: "Together AI",
    tagline: "Serverless open-weights models at scale",
    envKeyName: "TOGETHER_API_KEY",
    keySample: "",
    keyPlaceholder: "Together API key",
    docsUrl: "https://api.together.ai/settings/api-keys",
    defaultBaseUrl: "https://api.together.xyz/v1",
    supportsSwarmTools: true,
  },
  fireworks: {
    id: "fireworks",
    name: "Fireworks AI",
    tagline: "Fast serverless inference for open models",
    envKeyName: "FIREWORKS_API_KEY",
    keySample: "fw_",
    keyPlaceholder: "fw_...",
    docsUrl: "https://fireworks.ai/account/api-keys",
    defaultBaseUrl: "https://api.fireworks.ai/inference/v1",
    supportsSwarmTools: true,
  },
  perplexity: {
    id: "perplexity",
    name: "Perplexity",
    tagline: "Search-grounded Sonar models",
    envKeyName: "PERPLEXITY_API_KEY",
    keySample: "pplx-",
    keyPlaceholder: "pplx-...",
    docsUrl: "https://www.perplexity.ai/settings/api",
    defaultBaseUrl: "https://api.perplexity.ai",
    modelListKind: "agent",
  },
  cohere: {
    id: "cohere",
    name: "Cohere",
    tagline: "Command models for retrieval and enterprise workloads",
    envKeyName: "COHERE_API_KEY",
    keySample: "",
    keyPlaceholder: "Cohere API key",
    docsUrl: "https://dashboard.cohere.com/api-keys",
    defaultBaseUrl: "https://api.cohere.ai/compatibility/v1",
  },
  nebius: {
    id: "nebius",
    name: "Nebius Token Factory",
    tagline: "Open-weights models hosted in Nebius AI Cloud",
    envKeyName: "NEBIUS_API_KEY",
    keySample: "",
    keyPlaceholder: "Nebius API key",
    docsUrl: "https://tokenfactory.nebius.com/",
    defaultBaseUrl: "https://api.tokenfactory.nebius.com/v1",
  },
  novita: {
    id: "novita",
    name: "Novita AI",
    tagline: "Low-cost hosted open-weights models",
    envKeyName: "NOVITA_API_KEY",
    keySample: "sk_",
    keyPlaceholder: "sk_...",
    docsUrl: "https://novita.ai/settings/key-management",
    defaultBaseUrl: "https://api.novita.ai/openai",
  },
  nvidia: {
    id: "nvidia",
    name: "NVIDIA NIM",
    tagline: "NVIDIA-hosted NIM endpoints for open models",
    envKeyName: "NVIDIA_API_KEY",
    keySample: "nvapi-",
    keyPlaceholder: "nvapi-...",
    docsUrl: "https://build.nvidia.com/",
    defaultBaseUrl: "https://integrate.api.nvidia.com/v1",
  },
  cloudflare: {
    id: "cloudflare",
    name: "Cloudflare Workers AI",
    tagline: "Models served on Cloudflare's global network",
    envKeyName: "CLOUDFLARE_API_TOKEN",
    keySample: "",
    keyPlaceholder: "Cloudflare API token",
    docsUrl: "https://dash.cloudflare.com/profile/api-tokens",
    defaultBaseUrl: "https://api.cloudflare.com/client/v4/accounts/ACCOUNT_ID/ai/v1",
    requiresBaseUrl: true,
  },
  ollama: {
    id: "ollama",
    name: "Ollama Cloud",
    tagline: "Open models hosted by Ollama",
    envKeyName: "OLLAMA_API_KEY",
    keySample: "",
    keyPlaceholder: "Ollama API key",
    docsUrl: "https://ollama.com/settings/keys",
    defaultBaseUrl: "https://ollama.com/v1",
  },
  "github-models": {
    id: "github-models",
    name: "GitHub Models",
    tagline: "Models from the GitHub Models catalog with a GitHub token",
    envKeyName: "GITHUB_TOKEN",
    keySample: "github_pat_",
    keyPlaceholder: "github_pat_...",
    docsUrl: "https://github.com/settings/personal-access-tokens",
    defaultBaseUrl: "https://models.github.ai/inference",
    retired: true,
  },
  azure: {
    id: "azure",
    name: "Azure OpenAI",
    tagline: "OpenAI models deployed in your Azure subscription",
    envKeyName: "AZURE_OPENAI_API_KEY",
    keySample: "",
    keyPlaceholder: "Azure OpenAI key",
    docsUrl: "https://learn.microsoft.com/en-us/azure/ai-foundry/openai/reference",
    defaultBaseUrl: "https://RESOURCE_NAME.openai.azure.com/openai/v1",
    requiresBaseUrl: true,
  },
  "google-vertex": {
    id: "google-vertex",
    name: "Google Vertex AI",
    tagline: "Gemini models through your Google Cloud project",
    envKeyName: "GOOGLE_VERTEX_API_KEY",
    keySample: "AIza",
    keyPlaceholder: "Vertex API key (AIza...) or access token (ya29...)",
    docsUrl: "https://cloud.google.com/vertex-ai/generative-ai/docs/start/api-keys",
    // Vertex express mode: global, key-authenticated. Project endpoints work as an override.
    defaultBaseUrl: "https://aiplatform.googleapis.com/v1/publishers/google",
  },
  "amazon-bedrock": {
    id: "amazon-bedrock",
    name: "Amazon Bedrock",
    tagline: "Foundation models in your AWS account through the Converse API",
    envKeyName: "AWS_BEARER_TOKEN_BEDROCK",
    keySample: "ABSK",
    keyPlaceholder: "Bedrock API key (ABSK...)",
    docsUrl: "https://docs.aws.amazon.com/bedrock/latest/userguide/api-keys.html",
    // Region-specific; the endpoint override selects another region.
    defaultBaseUrl: "https://bedrock-runtime.us-east-1.amazonaws.com",
  },
  custom: {
    id: "custom",
    name: "OpenRouter",
    tagline: "Access OpenRouter models with your API key",
    envKeyName: "OPENROUTER_API_KEY",
    keySample: "sk-or-",
    keyPlaceholder: "sk-or-v1-...",
    docsUrl: "https://openrouter.ai/keys",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    supportsSwarmTools: true,
  },
};

export const ACTIVE_PROVIDER_IDS: readonly ProviderId[] = Object.freeze(
  PROVIDER_IDS.filter((provider) => !PROVIDER_CATALOG[provider].retired)
);

export function isProviderRetired(provider: ProviderId): boolean {
  return PROVIDER_CATALOG[provider].retired === true;
}

/** The ways a provider can be connected, always including the API key. */
export function providerAuthMethods(provider: ProviderId): readonly ProviderAuthMethod[] {
  return PROVIDER_CATALOG[provider].authMethods ?? ["api_key"];
}

/** Sara-reviewed models. These always win over the generated models.dev snapshot. */
const CURATED_MODEL_REGISTRY: Record<string, ModelMetadata> = {
  "claude-sonnet-5.5": {
    id: "claude-sonnet-5.5",
    name: "Claude Sonnet 5.5",
    provider: "anthropic",
    upstreamModelId: "claude-sonnet-5-5",
    envKeyName: "ANTHROPIC_API_KEY",
    tag: "Balanced",
    isChatModel: true,
    apiProtocol: "anthropic-messages",
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 128_000,
    upstreamInputModalities: ["text", "image"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 2, outputUsdPerMillion: 10 },
    catalogStatus: "verified",
    sourceUrl: "https://platform.claude.com/docs/en/models/sonnet-5-5/overview",
    reviewedAt: "2026-11-25",
  },
  "claude-haiku-5.5": {
    id: "claude-haiku-5.5",
    name: "Claude Haiku 5.5",
    provider: "anthropic",
    upstreamModelId: "claude-haiku-5-5",
    envKeyName: "ANTHROPIC_API_KEY",
    tag: "Fast",
    isChatModel: true,
    apiProtocol: "anthropic-messages",
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 128_000,
    upstreamInputModalities: ["text", "image"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 0.1, outputUsdPerMillion: 0.5 },
    catalogStatus: "verified",
    sourceUrl: "https://platform.claude.com/docs/en/models/haiku-5-5/overview",
    reviewedAt: "2026-11-25",
  },
  "gpt-6.2-astra": {
    id: "gpt-6.2-astra",
    name: "GPT-6.2 Astra",
    provider: "openai",
    upstreamModelId: "gpt-6.2-astra",
    envKeyName: "OPENAI_API_KEY",
    tag: "Top",
    isChatModel: true,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 1_050_000,
    maxOutputTokens: 128_000,
    upstreamInputModalities: ["text", "image"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 8, outputUsdPerMillion: 40 },
    catalogStatus: "verified",
    sourceUrl: "https://developers.openai.com/api/docs/models/gpt-6.2-astra",
    reviewedAt: "2026-11-25",
  },
  "gpt-6.2-sol": {
    id: "gpt-6.2-sol",
    name: "GPT-6.2 Sol",
    provider: "openai",
    upstreamModelId: "gpt-6.2-sol",
    envKeyName: "OPENAI_API_KEY",
    tag: "Balanced",
    isChatModel: true,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 1_050_000,
    maxOutputTokens: 128_000,
    upstreamInputModalities: ["text", "image"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 2, outputUsdPerMillion: 10 },
    catalogStatus: "verified",
    sourceUrl: "https://developers.openai.com/api/docs/models/gpt-6.2-sol",
    reviewedAt: "2026-11-25",
  },
  "claude-opus-5.5": {
    id: "claude-opus-5.5",
    name: "Claude Opus 5.5",
    provider: "anthropic",
    upstreamModelId: "claude-opus-5-5",
    envKeyName: "ANTHROPIC_API_KEY",
    tag: "Top",
    description: "For complex work and everyday tasks",
    isChatModel: true,
    apiProtocol: "anthropic-messages",
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 128_000,
    upstreamInputModalities: ["text", "image"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 4, outputUsdPerMillion: 20 },
    catalogStatus: "verified",
    sourceUrl: "https://platform.claude.com/docs/en/models/opus-5-5/overview",
    reviewedAt: "2026-10-26",
  },
  "claude-fable-5.2": {
    id: "claude-fable-5.2",
    name: "Claude Fable 5.2",
    provider: "anthropic",
    upstreamModelId: "claude-fable-5-2",
    envKeyName: "ANTHROPIC_API_KEY",
    tag: "Frontier",
    description:
      "Next-gen flagship for complex agentic workflows, software engineering, and multi-step reasoning",
    isChatModel: true,
    apiProtocol: "anthropic-messages",
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 128_000,
    upstreamInputModalities: ["text", "image"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 8, outputUsdPerMillion: 40 },
    catalogStatus: "verified",
    sourceUrl: "https://platform.claude.com/docs/en/models/fable-5-2/overview",
    reviewedAt: "2026-11-10",
  },
  "claude-mythos-5.2": {
    id: "claude-mythos-5.2",
    name: "Claude Mythos 5.2",
    provider: "anthropic",
    upstreamModelId: "claude-mythos-5-2",
    envKeyName: "ANTHROPIC_API_KEY",
    tag: "Restricted",
    description:
      "Frontier architecture tailored for vetted cybersecurity defense and advanced life-sciences research",
    isChatModel: false,
    apiProtocol: "anthropic-messages",
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 128_000,
    upstreamInputModalities: ["text", "image"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 8, outputUsdPerMillion: 40 },
    catalogStatus: "restricted",
    sourceUrl: "https://platform.claude.com/docs/en/models/mythos-5-2/overview",
    reviewedAt: "2026-11-10",
  },
  "claude-fable-5.1": {
    id: "claude-fable-5.1",
    name: "Claude Fable 5.1",
    provider: "anthropic",
    upstreamModelId: "claude-fable-5-1",
    envKeyName: "ANTHROPIC_API_KEY",
    description: "For your toughest challenges",
    isChatModel: true,
    apiProtocol: "anthropic-messages",
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 128_000,
    upstreamInputModalities: ["text", "image"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 10, outputUsdPerMillion: 50 },
    catalogStatus: "verified",
    sourceUrl: "https://platform.claude.com/docs/en/models/fable-5-1/overview",
    reviewedAt: "2026-10-26",
  },
  "gpt-6-astra": {
    id: "gpt-6-astra",
    name: "GPT-6 Astra",
    provider: "openai",
    upstreamModelId: "gpt-6-astra",
    envKeyName: "OPENAI_API_KEY",
    tag: "Max",
    description: "Most capable general reasoning",
    isChatModel: true,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 1_050_000,
    maxOutputTokens: 128_000,
    upstreamInputModalities: ["text", "image"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 10, outputUsdPerMillion: 50 },
    catalogStatus: "verified",
    sourceUrl: "https://developers.openai.com/api/docs/models/gpt-6-astra",
    reviewedAt: "2026-10-26",
  },
  "gemini-4-argon": {
    id: "gemini-4-argon",
    name: "Gemini 4 Argon",
    provider: "google",
    upstreamModelId: "gemini-4-argon",
    envKeyName: "GEMINI_API_KEY",
    tag: "High",
    description: "Retired by Google on December 15, 2026; new API projects cannot call it",
    isChatModel: false,
    apiProtocol: "gemini-generate-content",
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 65_536,
    upstreamInputModalities: ["text", "image", "video", "audio"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 4, outputUsdPerMillion: 20 },
    catalogStatus: "legacy",
    legacySuccessorId: "google/gemini-4-carbon",
    sourceUrl: "https://ai.google.dev/gemini-api/docs/deprecations",
    reviewedAt: "2026-12-25",
  },
  // Keeps its models.dev ID: chats saved before this entry was reviewed already use it.
  "google/gemini-4-carbon": {
    id: "google/gemini-4-carbon",
    name: "Gemini 4 Carbon",
    provider: "google",
    upstreamModelId: "gemini-4-carbon",
    envKeyName: "GEMINI_API_KEY",
    tag: "High",
    description: "Google's most capable reasoning model; needs a paid Gemini API tier",
    isChatModel: true,
    apiProtocol: "gemini-generate-content",
    contextWindowTokens: 1_048_576,
    maxOutputTokens: 65_536,
    upstreamInputModalities: ["text", "image", "video", "audio"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 4, outputUsdPerMillion: 20 },
    catalogStatus: "verified",
    sourceUrl: "https://ai.google.dev/gemini-api/docs/models/gemini-4-carbon",
    reviewedAt: "2026-12-25",
  },
  "gpt-6.1-sol": {
    id: "gpt-6.1-sol",
    name: "GPT-6.1 Sol",
    provider: "openai",
    upstreamModelId: "gpt-6.1-sol",
    envKeyName: "OPENAI_API_KEY",
    tag: "Max",
    isChatModel: true,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 1_050_000,
    maxOutputTokens: 128_000,
    upstreamInputModalities: ["text", "image"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 2, outputUsdPerMillion: 10 },
    catalogStatus: "verified",
    sourceUrl: "https://developers.openai.com/api/docs/models/gpt-6.1-sol",
    reviewedAt: "2026-10-26",
  },
  "grok-4.7": {
    id: "grok-4.7",
    name: "Grok 4.7",
    provider: "xai",
    upstreamModelId: "grok-4.7",
    envKeyName: "XAI_API_KEY",
    tag: "xHigh",
    description: "Chat Completions is a legacy xAI endpoint; Responses API is recommended",
    isChatModel: true,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 500_000,
    maxOutputTokens: null,
    upstreamInputModalities: ["text", "image"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 2, outputUsdPerMillion: 6 },
    catalogStatus: "verified",
    sourceUrl: "https://docs.x.ai/developers/models/grok-4.7",
    reviewedAt: "2026-10-26",
  },
  "deepseek-v4.1-flash": {
    id: "deepseek-v4.1-flash",
    name: "DeepSeek V4.1 Flash",
    provider: "deepseek",
    upstreamModelId: "deepseek-flash",
    envKeyName: "DEEPSEEK_API_KEY",
    tag: "Fast",
    isChatModel: true,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 393_216,
    upstreamInputModalities: ["text", "image"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 0.3, outputUsdPerMillion: 1.2 },
    catalogStatus: "verified",
    sourceUrl: "https://api-docs.deepseek.com/quick_start/pricing/",
    reviewedAt: "2026-11-25",
  },
  "deepseek-v4-pro": {
    id: "deepseek-v4-pro",
    name: "DeepSeek V4 Pro",
    provider: "deepseek",
    upstreamModelId: "deepseek-v4-pro",
    envKeyName: "DEEPSEEK_API_KEY",
    tag: "Top",
    description: "DeepSeek's flagship model for complex reasoning and coding",
    isChatModel: true,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 393_216,
    upstreamInputModalities: ["text"],
    inputModalities: ["text"],
    supportsVision: false,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 1.32, outputUsdPerMillion: 3.96 },
    catalogStatus: "verified",
    sourceUrl: "https://api-docs.deepseek.com/quick_start/pricing/",
    reviewedAt: "2026-11-25",
  },
  "kimi-k3.1-pro": {
    id: "kimi-k3.1-pro",
    name: "Kimi K3.1 Pro",
    provider: "kimi",
    upstreamModelId: "kimi-k3.1-pro",
    envKeyName: "MOONSHOT_API_KEY",
    tag: "Top",
    description: "Moonshot AI's flagship model for advanced reasoning and multimodal tasks",
    isChatModel: true,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 1_048_576,
    maxOutputTokens: null,
    upstreamInputModalities: ["text", "image", "video"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 2, outputUsdPerMillion: 10 },
    catalogStatus: "verified",
    sourceUrl: "https://platform.kimi.ai/docs/guide/kimi-k3-1-pro-quickstart",
    reviewedAt: "2026-11-25",
  },
  "qwen3.8-max": {
    id: "qwen3.8-max",
    name: "Qwen3.8 Max",
    provider: "qwen",
    upstreamModelId: "qwen3.8-max",
    envKeyName: "DASHSCOPE_API_KEY",
    tag: "Top",
    description: "Alibaba Cloud's flagship model for reasoning, coding, and multimodal work",
    isChatModel: true,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 131_072,
    upstreamInputModalities: ["text", "image", "video"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    catalogStatus: "verified",
    sourceUrl: "https://help.aliyun.com/en/model-studio/qwen3-8-max",
    reviewedAt: "2026-10-26",
  },
  "qwen4-max": {
    id: "qwen4-max",
    name: "Qwen4 Max",
    provider: "qwen",
    upstreamModelId: "qwen4-max",
    envKeyName: "DASHSCOPE_API_KEY",
    tag: "Top",
    isChatModel: true,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 262_144,
    upstreamInputModalities: ["text", "image", "video"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    catalogStatus: "verified",
    sourceUrl: "https://help.aliyun.com/en/model-studio/text-generation-model/",
    reviewedAt: "2026-11-25",
  },
  "gpt-6-luna": {
    id: "gpt-6-luna",
    name: "GPT-6 Luna",
    provider: "openai",
    upstreamModelId: "gpt-6-luna",
    envKeyName: "OPENAI_API_KEY",
    isChatModel: true,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 1_050_000,
    maxOutputTokens: 128_000,
    upstreamInputModalities: ["text", "image"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    catalogStatus: "verified",
    sourceUrl: "https://developers.openai.com/api/docs/models/gpt-6-luna",
    reviewedAt: "2026-10-26",
  },
  "gemini-3.8-flash": {
    id: "gemini-3.8-flash",
    name: "Gemini 3.8 Flash",
    provider: "google",
    upstreamModelId: "gemini-3.8-flash",
    envKeyName: "GEMINI_API_KEY",
    tag: "Fast",
    isChatModel: true,
    apiProtocol: "gemini-generate-content",
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 65_536,
    upstreamInputModalities: ["text", "image", "video", "audio"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    catalogStatus: "verified",
    sourceUrl: "https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash",
    reviewedAt: "2026-10-26",
  },
  "gemini-3.5-flash-lite": {
    id: "gemini-3.5-flash-lite",
    name: "Gemini 3.5 Flash-Lite",
    provider: "google",
    upstreamModelId: "gemini-3.5-flash-lite",
    envKeyName: "GEMINI_API_KEY",
    tag: "Free tier",
    description:
      "Free-tier eligible where available; quotas and access depend on your Google AI Studio API key and region",
    isChatModel: true,
    apiProtocol: "gemini-generate-content",
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 65_536,
    upstreamInputModalities: ["text", "image", "video", "audio"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 0.3, outputUsdPerMillion: 2.5 },
    catalogStatus: "verified",
    sourceUrl: "https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite",
    reviewedAt: "2026-10-27",
  },
  "openrouter-nemotron-3.5-lightning-free": {
    id: "openrouter-nemotron-3.5-lightning-free",
    name: "Nemotron 3.5 Lightning (Free)",
    provider: "custom",
    upstreamModelId: "nvidia/nemotron-3.5-lightning:free",
    envKeyName: "OPENROUTER_API_KEY",
    tag: "Free",
    description: "Fast, efficient model for coding, reasoning, and agent tasks",
    isFree: true,
    isChatModel: true,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 32_768,
    upstreamInputModalities: ["text"],
    inputModalities: ["text"],
    supportsVision: false,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0 },
    catalogStatus: "verified",
    sourceUrl: "https://openrouter.ai/nvidia/nemotron-3.5-lightning%3Afree",
    reviewedAt: "2026-10-26",
  },
  "openrouter-nemotron-3-ultra-free": {
    id: "openrouter-nemotron-3-ultra-free",
    name: "Nemotron 3 Ultra (Free)",
    provider: "custom",
    upstreamModelId: "nvidia/nemotron-3-ultra-550b-a55b:free",
    envKeyName: "OPENROUTER_API_KEY",
    tag: "Free",
    description: "Deep reasoning for coding, research, and long-running agent workflows",
    isFree: true,
    isChatModel: true,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 65_536,
    upstreamInputModalities: ["text"],
    inputModalities: ["text"],
    supportsVision: false,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0 },
    catalogStatus: "verified",
    sourceUrl: "https://openrouter.ai/nvidia/nemotron-3-ultra-550b-a55b%3Afree",
    reviewedAt: "2026-10-26",
  },
  "openrouter-inkling-small-free": {
    id: "openrouter-inkling-small-free",
    name: "Inkling Small (Free)",
    provider: "custom",
    upstreamModelId: "thinkingmachines/inkling-small:free",
    envKeyName: "OPENROUTER_API_KEY",
    tag: "Free",
    description:
      "Free endpoint is restricted to supported agentic apps; unavailable in standard chat",
    isFree: true,
    isChatModel: false,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 1_048_576,
    maxOutputTokens: 32_768,
    upstreamInputModalities: ["text", "image", "audio"],
    inputModalities: ["text"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    catalogStatus: "legacy",
    legacySuccessorId: "openrouter-inkling-2-mini",
    sourceUrl: "https://openrouter.ai/api/v1/models",
    reviewedAt: "2026-11-25",
  },
  "openrouter-nemotron-3-super-free": {
    id: "openrouter-nemotron-3-super-free",
    name: "Nemotron 3 Super 120B (Free)",
    provider: "custom",
    upstreamModelId: "nvidia/nemotron-3-super-120b-a12b:free",
    envKeyName: "OPENROUTER_API_KEY",
    tag: "Free",
    description:
      "Disabled in standard chat: OpenRouter reports 0% availability for this free endpoint",
    isFree: true,
    isChatModel: false,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 262_144,
    maxOutputTokens: 32_768,
    upstreamInputModalities: ["text"],
    inputModalities: ["text"],
    supportsVision: false,
    supportsReasoning: true,
    supportsTools: true,
    catalogStatus: "legacy",
    legacySuccessorId: "openrouter-nemotron-3.5-super-vl-free",
    sourceUrl: "https://openrouter.ai/api/v1/models",
    reviewedAt: "2026-11-25",
  },
  "openrouter-flint-v1-free": {
    id: "openrouter-flint-v1-free",
    name: "Flint 1.1 (Free)",
    provider: "custom",
    // OpenRouter replaced v1.0 with this one; the ID stays because saved chats use it.
    upstreamModelId: "recursive/flint-v1.1:free",
    envKeyName: "OPENROUTER_API_KEY",
    tag: "Free",
    description: "A free general-purpose model for chat and problem solving",
    isFree: true,
    isChatModel: true,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 262_144,
    maxOutputTokens: 32_768,
    upstreamInputModalities: ["text"],
    inputModalities: ["text"],
    supportsVision: false,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0 },
    catalogStatus: "verified",
    sourceUrl: "https://openrouter.ai/recursive/flint-v1.1%3Afree",
    reviewedAt: "2026-12-25",
  },
  "openrouter-inkling-2-mini": {
    id: "openrouter-inkling-2-mini",
    name: "Inkling 2 Mini",
    provider: "custom",
    upstreamModelId: "thinkingmachines/inkling-2-mini",
    envKeyName: "OPENROUTER_API_KEY",
    tag: "Low cost",
    isChatModel: true,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 1_048_576,
    maxOutputTokens: 65_536,
    upstreamInputModalities: ["text", "image"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 0.075, outputUsdPerMillion: 0.3 },
    catalogStatus: "verified",
    sourceUrl: "https://openrouter.ai/api/v1/models",
    reviewedAt: "2026-11-25",
  },
  "openrouter-nemotron-3.5-super-vl-free": {
    id: "openrouter-nemotron-3.5-super-vl-free",
    name: "Nemotron 3.5 Super VL (Free)",
    provider: "custom",
    upstreamModelId: "nvidia/nemotron-3.5-super-vl:free",
    envKeyName: "OPENROUTER_API_KEY",
    tag: "Free",
    isFree: true,
    isChatModel: true,
    apiProtocol: "openai-chat-completions",
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 131_072,
    upstreamInputModalities: ["text", "image", "video"],
    inputModalities: ["text", "image"],
    supportsVision: true,
    supportsReasoning: true,
    supportsTools: true,
    pricing: { inputUsdPerMillion: 0, outputUsdPerMillion: 0 },
    catalogStatus: "verified",
    sourceUrl: "https://openrouter.ai/api/v1/models",
    reviewedAt: "2026-11-25",
  },
  "custom-model": {
    id: "custom-model",
    name: "Custom model",
    provider: "custom",
    upstreamModelId: "custom-model",
    envKeyName: "OPENROUTER_API_KEY",
    description: "Use a model ID from the selected provider’s API",
    isChatModel: true,
    apiProtocol: "user-configured-provider-native",
    inputModalities: ["text"],
    catalogStatus: "user-configured",
    sourceUrl: "https://openrouter.ai/docs/api-reference/chat/send-chat-completion",
    reviewedAt: "2026-10-26",
  },
};

const MODEL_API_PROTOCOLS: readonly ModelApiProtocol[] = [
  "openai-chat-completions",
  "anthropic-messages",
  "gemini-generate-content",
  "bedrock-converse",
  "user-configured-provider-native",
];
const SNAPSHOT_INPUT_MODALITIES: readonly InputModality[] = ["text", "image", "video", "audio"];

function isProviderId(value: unknown): value is ProviderId {
  return typeof value === "string" && (PROVIDER_IDS as readonly string[]).includes(value);
}

function snapshotModalities(value: unknown): InputModality[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.every((item) => SNAPSHOT_INPUT_MODALITIES.includes(item as InputModality))
    ? (value as InputModality[])
    : undefined;
}

/**
 * Turns one generated models.dev entry into catalog metadata, or drops it. Entries for
 * providers or protocols Sara does not serve are skipped, and generated models are never
 * marked free: only reviewed, curated entries may carry the Free label.
 */
function fromModelsDevSnapshot(raw: Record<string, unknown>): ModelMetadata | undefined {
  const { id, name, provider, upstreamModelId, envKeyName, apiProtocol } = raw;
  if (
    typeof id !== "string" ||
    typeof name !== "string" ||
    typeof upstreamModelId !== "string" ||
    typeof envKeyName !== "string" ||
    !isProviderId(provider) ||
    provider === "custom" ||
    !MODEL_API_PROTOCOLS.includes(apiProtocol as ModelApiProtocol) ||
    typeof raw["contextWindowTokens"] !== "number"
  ) {
    return undefined;
  }
  const pricing = raw["pricing"] as ModelMetadata["pricing"] | undefined;
  const description = raw["description"];
  const maxOutputTokens = raw["maxOutputTokens"];
  const inputModalities = snapshotModalities(raw["inputModalities"]) ?? ["text"];
  return {
    id,
    name,
    provider,
    upstreamModelId,
    envKeyName,
    ...(typeof description === "string" ? { description } : {}),
    isChatModel: true,
    apiProtocol: apiProtocol as ModelApiProtocol,
    contextWindowTokens: raw["contextWindowTokens"],
    maxOutputTokens: typeof maxOutputTokens === "number" ? maxOutputTokens : null,
    upstreamInputModalities: snapshotModalities(raw["upstreamInputModalities"]) ?? inputModalities,
    inputModalities,
    supportsReasoning: raw["supportsReasoning"] === true,
    supportsVision: inputModalities.includes("image"),
    supportsTools: raw["supportsTools"] === true,
    ...(pricing &&
    Number.isFinite(pricing.inputUsdPerMillion) &&
    Number.isFinite(pricing.outputUsdPerMillion)
      ? { pricing: { ...pricing } }
      : {}),
    catalogStatus: "verified",
    sourceUrl: "https://models.dev",
    ...(typeof raw["reviewedAt"] === "string" ? { reviewedAt: raw["reviewedAt"] } : {}),
  };
}

function mergeModelsDevSnapshot(
  curated: Record<string, ModelMetadata>,
  snapshot: readonly Record<string, unknown>[]
): Record<string, ModelMetadata> {
  const curatedUpstream = new Set(
    Object.values(curated).map((model) => `${model.provider}\u0000${model.upstreamModelId}`)
  );
  const merged: Record<string, ModelMetadata> = { ...curated };
  for (const raw of snapshot) {
    const model = fromModelsDevSnapshot(raw);
    // A curated entry for the same upstream model already carries Sara's reviewed facts.
    if (
      !model ||
      merged[model.id] ||
      curatedUpstream.has(`${model.provider}\u0000${model.upstreamModelId}`)
    ) {
      continue;
    }
    merged[model.id] = model;
  }
  return merged;
}

export const MODEL_REGISTRY: Record<string, ModelMetadata> = { ...CURATED_MODEL_REGISTRY };

let catalogLoaded = false;

export function installModelCatalog(models: readonly Record<string, unknown>[]): void {
  if (catalogLoaded) return;
  Object.assign(MODEL_REGISTRY, mergeModelsDevSnapshot(CURATED_MODEL_REGISTRY, models));
  catalogLoaded = true;
}

export async function loadModelCatalog(): Promise<void> {
  if (catalogLoaded) return;
  const { default: snapshot } = await import("./modelsDevCatalog.generated.json", {
    with: { type: "json" },
  });
  installModelCatalog(snapshot.models);
}

/** IDs of the hand-reviewed Sara catalog, which the generated snapshot can never replace. */
export const CURATED_MODEL_IDS: readonly string[] = Object.keys(CURATED_MODEL_REGISTRY);

export const DEFAULT_MODEL_ID = "gemini-3.8-flash";

/** Resolve saved IDs that remain in stored conversations after a model is retired. */
export function resolveLiveModelId(modelId: string): string {
  const model = MODEL_REGISTRY[modelId];
  return model?.catalogStatus === "legacy" && model.legacySuccessorId
    ? model.legacySuccessorId
    : modelId;
}

export function getChatModels(): ModelMetadata[] {
  return Object.values(MODEL_REGISTRY).filter(
    (model) => model.isChatModel && !isProviderRetired(model.provider)
  );
}

export function getModelMeta(modelId: string): ModelMetadata {
  return (
    MODEL_REGISTRY[modelId] || {
      id: modelId,
      name: modelId,
      provider: "google",
      upstreamModelId: "gemini-3.8-flash",
      envKeyName: "GEMINI_API_KEY",
      isChatModel: true,
      apiProtocol: "gemini-generate-content",
      inputModalities: ["text", "image"],
    }
  );
}

export function modelSupportsInput(modelId: string, modality: InputModality): boolean {
  return getModelMeta(modelId).inputModalities?.includes(modality) ?? false;
}

export function getUnsupportedInputMessage(modelId: string, modality: InputModality): string {
  const model = getModelMeta(modelId);
  if (modality === "image") {
    return `${model.name} does not support image analysis. Select a model that accepts images to analyze image attachments.`;
  }
  return `${model.name} does not support ${modality} input.`;
}

export function getChatModelsForProvider(provider: ProviderId): ModelMetadata[] {
  if (isProviderRetired(provider)) return [];
  return Object.values(MODEL_REGISTRY).filter(
    (model) => model.provider === provider && model.isChatModel
  );
}
