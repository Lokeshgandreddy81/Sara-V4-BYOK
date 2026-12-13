#!/usr/bin/env node
/**
 * Regenerates Sara's offline models.dev snapshot.
 *
 * The app never calls models.dev at runtime: this script turns the public catalog into a
 * deterministic, reviewed JSON file that `@charan-interiors/contracts` imports. Everything read
 * from models.dev is treated as untrusted data and validated before it is written.
 */
import console from "node:console";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const MODELS_DEV_URL = "https://models.dev/api.json";
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_OUTPUT = path.join(
  repoRoot,
  "packages/contracts/src/types/modelsDevCatalog.generated.json"
);

/**
 * models.dev provider ID → Sara provider. Order sets the output order. Entries for providers
 * Sara does not list yet are harmless: the contracts merge keeps only known provider IDs.
 */
const PROVIDERS = [
  {
    source: "anthropic",
    provider: "anthropic",
    protocol: "anthropic-messages",
    env: "ANTHROPIC_API_KEY",
  },
  {
    source: "openai",
    provider: "openai",
    protocol: "openai-chat-completions",
    env: "OPENAI_API_KEY",
  },
  {
    source: "google",
    provider: "google",
    protocol: "gemini-generate-content",
    env: "GEMINI_API_KEY",
  },
  {
    source: "deepseek",
    provider: "deepseek",
    protocol: "openai-chat-completions",
    env: "DEEPSEEK_API_KEY",
  },
  {
    source: "moonshotai",
    provider: "kimi",
    protocol: "openai-chat-completions",
    env: "MOONSHOT_API_KEY",
  },
  {
    source: "alibaba",
    provider: "qwen",
    protocol: "openai-chat-completions",
    env: "DASHSCOPE_API_KEY",
  },
  { source: "xai", provider: "xai", protocol: "openai-chat-completions", env: "XAI_API_KEY" },
  {
    source: "openrouter",
    provider: "openrouter",
    protocol: "openai-chat-completions",
    env: "OPENROUTER_API_KEY",
  },
  { source: "groq", provider: "groq", protocol: "openai-chat-completions", env: "GROQ_API_KEY" },
  {
    source: "mistral",
    provider: "mistral",
    protocol: "openai-chat-completions",
    env: "MISTRAL_API_KEY",
  },
  {
    source: "togetherai",
    provider: "together",
    protocol: "openai-chat-completions",
    env: "TOGETHER_API_KEY",
  },
  {
    source: "fireworks-ai",
    provider: "fireworks",
    protocol: "openai-chat-completions",
    env: "FIREWORKS_API_KEY",
  },
  {
    source: "perplexity",
    provider: "perplexity",
    protocol: "openai-chat-completions",
    env: "PERPLEXITY_API_KEY",
  },
  {
    source: "cohere",
    provider: "cohere",
    protocol: "openai-chat-completions",
    env: "COHERE_API_KEY",
  },
  {
    source: "nebius",
    provider: "nebius",
    protocol: "openai-chat-completions",
    env: "NEBIUS_API_KEY",
  },
  {
    source: "novita-ai",
    provider: "novita",
    protocol: "openai-chat-completions",
    env: "NOVITA_API_KEY",
  },
  {
    source: "nvidia",
    provider: "nvidia",
    protocol: "openai-chat-completions",
    env: "NVIDIA_API_KEY",
  },
  {
    source: "cloudflare-workers-ai",
    provider: "cloudflare",
    protocol: "openai-chat-completions",
    env: "CLOUDFLARE_API_TOKEN",
  },
  {
    source: "ollama-cloud",
    provider: "ollama",
    protocol: "openai-chat-completions",
    env: "OLLAMA_API_KEY",
  },
  {
    source: "azure",
    provider: "azure",
    protocol: "openai-chat-completions",
    env: "AZURE_OPENAI_API_KEY",
    // Azure OpenAI chat completions serve OpenAI-family deployments only.
    include: (id) => !id.startsWith("claude-"),
  },
  {
    source: "google-vertex",
    provider: "google-vertex",
    protocol: "gemini-generate-content",
    env: "GOOGLE_VERTEX_ACCESS_TOKEN",
    // Partner models on Vertex use other APIs; Sara's Vertex adapter speaks Gemini only.
    include: (id) => id.startsWith("gemini-"),
  },
  {
    source: "amazon-bedrock",
    provider: "amazon-bedrock",
    protocol: "bedrock-converse",
    env: "AWS_BEARER_TOKEN_BEDROCK",
  },
];

const MAX_ID_LENGTH = 120;
const MAX_NAME_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 200;
const MIN_CONTEXT_TOKENS = 8192;
const KNOWN_INPUTS = ["text", "image", "video", "audio"];

function usage() {
  return `Usage: node scripts/sync-models-dev.mjs [--input <api.json>] [--output <file>] [--reviewed-at <YYYY-MM-DD>]

Regenerates packages/contracts/src/types/modelsDevCatalog.generated.json from models.dev.

  --input <file>        Read a saved models.dev api.json instead of fetching ${MODELS_DEV_URL}
  --output <file>       Write somewhere other than the contracts snapshot
  --reviewed-at <date>  Date recorded on every entry (default: today, UTC)
  --help                Show this message`;
}

function parseArgs(argv) {
  const options = { input: undefined, output: DEFAULT_OUTPUT, reviewedAt: undefined, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const value = () => {
      const next = argv[index + 1];
      if (!next || next.startsWith("--")) throw new Error(`${arg} needs a value.`);
      index += 1;
      return next;
    };
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--input") options.input = value();
    else if (arg === "--output") options.output = path.resolve(value());
    else if (arg === "--reviewed-at") options.reviewedAt = value();
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (options.reviewedAt !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(options.reviewedAt)) {
    throw new Error("--reviewed-at must be YYYY-MM-DD.");
  }
  return options;
}

/** Control, zero-width, and bidi-override code points that must never reach the UI. */
function isHiddenCodePoint(code) {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x2028 && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
}

/** Printable text only: models.dev strings end up in the UI. */
function cleanText(value, maxLength) {
  if (typeof value !== "string") return undefined;
  const text = Array.from(value, (char) => (isHiddenCodePoint(char.codePointAt(0)) ? " " : char))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return undefined;
  return text.length > maxLength ? `${text.slice(0, maxLength - 1).trimEnd()}…` : text;
}

function positiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function nonNegativePrice(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value < 100_000
    ? value
    : undefined;
}

function isChatModel(model) {
  const output = model?.modalities?.output;
  return (
    model?.status !== "deprecated" &&
    (model?.type === undefined || model.type === "chat") &&
    Array.isArray(output) &&
    output.length === 1 &&
    output[0] === "text"
  );
}

export function normalizeModel(raw, providerSpec, reviewedAt) {
  if (!raw || typeof raw !== "object" || !isChatModel(raw)) return undefined;
  const upstreamModelId = typeof raw.id === "string" ? raw.id.trim() : "";
  const id = `${providerSpec.provider}/${upstreamModelId}`;
  if (!upstreamModelId || id.length > MAX_ID_LENGTH || !/^[\x21-\x7E]+$/.test(upstreamModelId)) {
    return undefined;
  }
  if (providerSpec.include && !providerSpec.include(upstreamModelId)) return undefined;
  // Context limits gate request sizing. Entries without one, or too small to hold Sara's system
  // prompt (classifiers such as prompt guards), are not usable as chat models.
  const contextWindowTokens = positiveInteger(raw.limit?.context);
  if (!contextWindowTokens || contextWindowTokens < MIN_CONTEXT_TOKENS) return undefined;
  // models.dev often reports a shared budget as output == context. Sara reserves the output
  // limit before sending, so cap it at half the window to always leave room for the prompt.
  const outputLimit = positiveInteger(raw.limit?.output);
  const maxOutputTokens = outputLimit
    ? Math.min(outputLimit, Math.floor(contextWindowTokens / 2))
    : null;

  const upstreamInputs = KNOWN_INPUTS.filter((modality) =>
    Array.isArray(raw.modalities?.input)
      ? raw.modalities.input.includes(modality)
      : modality === "text"
  );
  if (!upstreamInputs.includes("text")) return undefined;
  const supportsVision = upstreamInputs.includes("image");
  const inputPrice = nonNegativePrice(raw.cost?.input);
  const outputPrice = nonNegativePrice(raw.cost?.output);
  const description = cleanText(raw.description, MAX_DESCRIPTION_LENGTH);

  return {
    id,
    name: cleanText(raw.name, MAX_NAME_LENGTH) ?? upstreamModelId,
    provider: providerSpec.provider,
    upstreamModelId,
    envKeyName: providerSpec.env,
    ...(description ? { description } : {}),
    isChatModel: true,
    apiProtocol: providerSpec.protocol,
    contextWindowTokens,
    maxOutputTokens,
    upstreamInputModalities: upstreamInputs,
    // Sara's chat request path implements text and image attachments only.
    inputModalities: supportsVision ? ["text", "image"] : ["text"],
    supportsReasoning: raw.reasoning === true,
    supportsVision,
    supportsTools: raw.tool_call === true,
    ...(inputPrice !== undefined && outputPrice !== undefined
      ? { pricing: { inputUsdPerMillion: inputPrice, outputUsdPerMillion: outputPrice } }
      : {}),
    catalogStatus: "verified",
    sourceUrl: "https://models.dev",
    reviewedAt,
  };
}

export function buildCatalog(api, reviewedAt) {
  if (!api || typeof api !== "object") throw new Error("models.dev payload is not an object.");
  const models = [];
  for (const spec of PROVIDERS) {
    const rawModels = api[spec.source]?.models;
    if (!rawModels || typeof rawModels !== "object") continue;
    const normalized = Object.values(rawModels)
      .map((raw) => normalizeModel(raw, spec, reviewedAt))
      .filter(Boolean)
      .sort((left, right) => left.id.localeCompare(right.id));
    models.push(...normalized);
  }
  const seen = new Set();
  return {
    source: MODELS_DEV_URL,
    reviewedAt,
    models: models.filter((model) => !seen.has(model.id) && seen.add(model.id)),
  };
}

async function loadApi(input) {
  if (input) return JSON.parse(await readFile(path.resolve(input), "utf8"));
  const response = await globalThis.fetch(MODELS_DEV_URL, {
    headers: { accept: "application/json" },
    signal: globalThis.AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`models.dev returned HTTP ${response.status}.`);
  return response.json();
}

async function formatJson(text, filePath) {
  try {
    const prettier = await import("prettier");
    const config = (await prettier.resolveConfig(filePath)) ?? {};
    return await prettier.format(text, { ...config, filepath: filePath });
  } catch {
    return text;
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(usage());
    return;
  }
  const reviewedAt = options.reviewedAt ?? new Date().toISOString().slice(0, 10);
  const catalog = buildCatalog(await loadApi(options.input), reviewedAt);
  const json = await formatJson(`${JSON.stringify(catalog, null, 2)}\n`, options.output);
  await writeFile(options.output, json);
  const counts = new Map();
  for (const model of catalog.models)
    counts.set(model.provider, (counts.get(model.provider) ?? 0) + 1);
  console.log(
    `Wrote ${catalog.models.length} models to ${path.relative(repoRoot, options.output)}`
  );
  for (const [provider, count] of counts) console.log(`  ${provider.padEnd(16)} ${count}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
