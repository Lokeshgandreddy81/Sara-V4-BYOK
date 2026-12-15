import { ALL_CODING_AGENT_MODELS, resolveCodingAgentToModelIds } from "./codingAgentBenchmarks";
import { ARTIFICIAL_ANALYSIS_CODING_AGENT_LEADERBOARD } from "./aaCodingAgentLeaderboard";
import { BENCHMARK_MODELS } from "./benchmarkModels";
import type { FilterableModel } from "../ui/ChartCardControls";

export interface CodingAgentTokenUsageModel extends FilterableModel {
  modelColor: string;
  modelLines: string[];
  providerDisplay?: string;
  totalTokens: number;
  catalogModelIds: string[];
}

const normalizedModelName = (value: string) =>
  value
    .toLowerCase()
    .replace(/\b(?:default\s+fallback|with\s+fallback|fallback)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const CATALOG_NAME_ALIASES: Record<string, string> = {
  "mistral large 4": "mistral large 4 preview",
};

const wrapModelLabel = (value: string, maxLength = 15) => {
  const words = value.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";

  for (const word of words) {
    if (line && `${line} ${word}`.length > maxLength) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }

  if (line) lines.push(line);
  return lines;
};

export const catalogIdsForArtificialAnalysisRow = (
  agent: string,
  configuration: string,
  modelNames: string[]
) => {
  if (agent === "Devin Fusion CLI") {
    return resolveCodingAgentToModelIds("devin-fusion-opus-luna");
  }

  const normalizedConfiguration = normalizedModelName(configuration);
  const exactMatches = BENCHMARK_MODELS.filter(
    (model) => normalizedModelName(model.name) === normalizedConfiguration
  ).map((model) => model.id);
  if (exactMatches.length > 0) return exactMatches;

  const normalizedNames = new Set(
    modelNames.map((name) =>
      normalizedModelName(CATALOG_NAME_ALIASES[normalizedModelName(name)] ?? name)
    )
  );
  return BENCHMARK_MODELS.filter((model) =>
    normalizedNames.has(normalizedModelName(model.name))
  ).map((model) => model.id);
};

const modelLinesFor = (configuration: string, modelBase: string) => {
  const details = configuration.includes(" + ")
    ? configuration.split(" + ")
    : configuration
        .slice(modelBase.length)
        .replace(/[()]/g, "")
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean);
  const lines = configuration.includes(" + ") ? details : [modelBase, ...details];
  return lines.flatMap((line) => wrapModelLabel(line)).slice(0, 3);
};

const AGENT_BRANDING_FALLBACKS: Record<
  string,
  { creatorName: string; modelColor: string; providerDisplay?: string }
> = {
  "GitHub Copilot": { creatorName: "GitHub", modelColor: "#181717", providerDisplay: "[GitHub]" },
  ZCode: { creatorName: "Z AI", modelColor: "#1C7FF8", providerDisplay: "(Z.ai)" },
};

export const CODING_AGENT_TOKEN_USAGE_MODELS: CodingAgentTokenUsageModel[] =
  ARTIFICIAL_ANALYSIS_CODING_AGENT_LEADERBOARD.map((row) => {
    const configuration = row.label.replace(`${row.agent} - `, "");
    const modelBase = configuration.split(" (")[0] ?? configuration;
    const modelNames = configuration.includes(" + ") ? configuration.split(" + ") : [modelBase];
    const representative = ALL_CODING_AGENT_MODELS.find((model) => model.agentName === row.agent);
    const fallback = AGENT_BRANDING_FALLBACKS[row.agent];

    return {
      id: row.id,
      name: configuration,
      agentName: row.agent,
      creatorName: representative?.creatorName ?? fallback?.creatorName ?? row.agent,
      modelColor: representative?.modelColor ?? fallback?.modelColor ?? "#64748B",
      modelLines: modelLinesFor(configuration, modelBase).slice(0, 3),
      providerDisplay: representative?.providerDisplay ?? fallback?.providerDisplay,
      totalTokens: row.totalTokens / 1_000_000,
      catalogModelIds: catalogIdsForArtificialAnalysisRow(row.agent, configuration, modelNames),
    };
  });

export const DEFAULT_CODING_AGENT_TOKEN_USAGE_MODEL_IDS = [...CODING_AGENT_TOKEN_USAGE_MODELS]
  .sort((a, b) => b.totalTokens - a.totalTokens)
  .slice(0, 18)
  .map((model) => model.id);

export const filterCodingAgentTokenUsageModels = (
  models: CodingAgentTokenUsageModel[],
  selectedModelIds: string[]
) =>
  models
    .filter((model) => selectedModelIds.includes(model.id))
    .sort((a, b) => b.totalTokens - a.totalTokens);
