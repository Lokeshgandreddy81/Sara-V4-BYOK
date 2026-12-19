export interface CapabilityIndexModel {
  name: string;
  creator: string;
  color: string;
  value: number;
}

export interface CapabilityIndexConfig {
  id: string;
  tabLabel: string;
  title: string;
  evaluations: string;
  totalModels: number;
  models: CapabilityIndexModel[];
}

function rankModels(models: CapabilityIndexModel[]): CapabilityIndexModel[] {
  return [...models].sort((a, b) => b.value - a.value);
}

function gemini4NeonCapabilityModels(
  values: readonly [number, number, number, number]
): CapabilityIndexModel[] {
  return (["xhigh", "high", "medium", "low"] as const).map((effort, index) => ({
    name: `Gemini 4 Neon (${effort})`,
    creator: "google",
    color: "#34A853",
    value: values[index]!,
  }));
}

function geminiHeliumCapabilityModels(
  values: readonly [number, number, number, number, number]
): CapabilityIndexModel[] {
  return (["xhigh", "high", "medium", "low", "minimal"] as const).map((effort, index) => ({
    name: `Gemini Helium (${effort})`,
    creator: "google",
    color: "#34A853",
    value: values[index]!,
  }));
}

function gpt62CapabilityModels(
  astra: readonly [number, number, number, number, number],
  sol: readonly [number, number, number, number, number]
): CapabilityIndexModel[] {
  const efforts = ["max", "xhigh", "high", "medium", "low"] as const;
  return [
    ...efforts.map((effort, index) => ({
      name: `GPT-6.2 Astra (${effort})`,
      creator: "openai",
      color: "#1f1f1f",
      value: astra[index]!,
    })),
    ...efforts.map((effort, index) => ({
      name: `GPT-6.2 Sol (${effort})`,
      creator: "openai",
      color: "#1f1f1f",
      value: sol[index]!,
    })),
  ];
}

function gpt63AstraCapabilityModels(
  values: readonly [number, number, number, number, number, number]
): CapabilityIndexModel[] {
  const efforts = ["persistent", "max", "xhigh", "high", "medium", "low"] as const;
  return efforts.map((effort, index) => ({
    name: `GPT-6.3 Astra (${effort})`,
    creator: "openai",
    color: "#1f1f1f",
    value: values[index]!,
  }));
}

/**
 * Artificial Analysis Capability Indexes (extracted from artificialanalysis.ai /models)
 * Each index combines domain-specific evaluations; bars are sorted by weightedIndex descending.
 */
export const CAPABILITY_INDEXES: CapabilityIndexConfig[] = [
  {
    id: "financeAndAccounting",
    tabLabel: "Finance & Accounting",
    title: "Sara Analysis Finance & Accounting Index",
    evaluations:
      "Incorporates 5 evaluations: AA-Briefcase v1.1, AA-Omniscience v1.1, HLE-Diamond, AutomationBench-AA, GDP.pdf",
    totalModels: 279,
    models: rankModels([
      ...gpt63AstraCapabilityModels([60, 61, 60, 60, 55, 47]),
      ...gemini4NeonCapabilityModels([65, 63, 60, 55]),
      ...geminiHeliumCapabilityModels([64, 60, 55, 47, 41]),
      {
        name: "Claude Fable 5.2 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 65,
      },
      {
        name: "Gemini 4 Carbon (high)",
        creator: "google",
        color: "#34A853",
        value: 63,
      },
      {
        name: "Claude Opus 5.5 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 59,
      },
      ...gpt62CapabilityModels([61, 60, 59, 55, 45], [57, 55, 55, 52, 42]),
      {
        name: "Claude Sonnet 5.5 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 57,
      },
      {
        name: "Claude Fable 5.1 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 56,
      },
      { name: "GPT-6 Astra (max)", creator: "openai", color: "#1f1f1f", value: 55 },
      {
        name: "Muse Wonder Full (max)",
        creator: "meta",
        color: "#0089f4",
        value: 55,
      },
      { name: "GPT-6.1 Sol (max)", creator: "openai", color: "#1f1f1f", value: 54 },
      { name: "Gemini 4 Argon (high)", creator: "google", color: "#34A853", value: 54 },
      { name: "Kimi K3.1 Pro", creator: "kimi", color: "#047AFE", value: 54 },
      { name: "Grok 4.7 (xhigh)", creator: "xai", color: "#736cd3", value: 52 },
      { name: "Muse Wonder (max)", creator: "meta", color: "#0089f4", value: 51 },
      { name: "Muse Wonder (high)", creator: "meta", color: "#0089f4", value: 50 },
      { name: "Gemini 3.8 Flash (high)", creator: "google", color: "#34A853", value: 47 },
      { name: "MiMo-V2.6-Pro", creator: "xiaomi", color: "#ff6900", value: 46 },
      { name: "Qwen3.8 Max (0902)", creator: "alibaba", color: "#ff7018", value: 46 },
      { name: "Mistral 5 Flash (Max)", creator: "mistral", color: "#f32e02", value: 48 },
      { name: "Mistral 5 Nano (Max)", creator: "mistral", color: "#f32e02", value: 46 },
      { name: "DeepSeek V4.1 Flash 1214 (Max)", creator: "deepseek", color: "#2243e6", value: 45 },
      { name: "Step 5 Preview", creator: "stepfun", color: "#00F5E7", value: 45 },
      { name: "DeepSeek V4.1 Flash 1017 (max)", creator: "deepseek", color: "#2243e6", value: 42 },
      { name: "DeepSeek V4.1 Flash 1017 (high)", creator: "deepseek", color: "#2243e6", value: 39 },
      {
        name: "DeepSeek V4.1 Flash 1017 (non-reasoning)",
        creator: "deepseek",
        color: "#2243e6",
        value: 37,
      },
      { name: "DeepSeek V4 Pro 0813 (max)", creator: "deepseek", color: "#2243e6", value: 30 },
      { name: "DeepSeek V4 Pro 0813 (high)", creator: "deepseek", color: "#2243e6", value: 28 },
      {
        name: "DeepSeek V4 Pro 0813 (non-reasoning)",
        creator: "deepseek",
        color: "#2243e6",
        value: 20,
      },
      { name: "GLM-5.3 (max)", creator: "zai", color: "#1c7ff8", value: 45 },
      { name: "Claude Haiku 5.5 (max)", creator: "anthropic", color: "#cc785c", value: 44 },
      { name: "Muse Spark Open (xhigh)", creator: "meta", color: "#0089f4", value: 43 },
      { name: "GLM-5.3-Flash", creator: "zai", color: "#1c7ff8", value: 42 },
      { name: "GPT-6 Luna (max)", creator: "openai", color: "#1f1f1f", value: 40 },
      { name: "Mistral Large 4 Preview", creator: "mistral", color: "#f32e02", value: 38 },
      { name: "Qwen3.8 27B (xhigh)", creator: "alibaba", color: "#ff7018", value: 34 },
      { name: "Beam 1.0", creator: "reflection", color: "#195428", value: 33 },
      { name: "K2 Horizon 375B A23B", creator: "ifm", color: "#1521a9", value: 32 },
      { name: "MiniMax-M3", creator: "minimax", color: "#EB3568", value: 30 },
      { name: "Inkling (xhigh)", creator: "thinking-machines", color: "#676767", value: 29 },
      { name: "Nemotron 3.5 Super VL", creator: "nvidia", color: "#76b900", value: 27 },
    ]),
  },
  {
    id: "strategyAndOps",
    tabLabel: "Strategy & Ops",
    title: "Sara Analysis Strategy & Ops Index",
    evaluations:
      "Incorporates 4 evaluations: AutomationBench-AA, AA-Briefcase v1.1, AA-Omniscience v1.1, GDP.pdf",
    totalModels: 279,
    models: rankModels([
      ...gpt63AstraCapabilityModels([63, 63, 63, 62, 58, 50]),
      ...gemini4NeonCapabilityModels([64, 62, 59, 55]),
      ...geminiHeliumCapabilityModels([66, 62, 56, 47, 42]),
      {
        name: "Claude Fable 5.2 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 67,
      },
      {
        name: "Gemini 4 Carbon (high)",
        creator: "google",
        color: "#34A853",
        value: 61,
      },
      {
        name: "Claude Opus 5.5 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 61,
      },
      ...gpt62CapabilityModels([63, 62, 62, 57, 49], [59, 58, 58, 56, 48]),
      {
        name: "Claude Fable 5.1 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 60,
      },
      {
        name: "Claude Sonnet 5.5 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 60,
      },
      {
        name: "Muse Wonder Full (max)",
        creator: "meta",
        color: "#0089f4",
        value: 58,
      },
      { name: "GPT-6 Astra (max)", creator: "openai", color: "#1f1f1f", value: 57 },
      { name: "GPT-6.1 Sol (max)", creator: "openai", color: "#1f1f1f", value: 57 },
      { name: "Kimi K3.1 Pro", creator: "kimi", color: "#047AFE", value: 57 },
      { name: "Gemini 4 Argon (high)", creator: "google", color: "#34A853", value: 56 },
      { name: "Muse Wonder (max)", creator: "meta", color: "#0089f4", value: 54 },
      { name: "Muse Wonder (high)", creator: "meta", color: "#0089f4", value: 54 },
      { name: "Mistral 5 Flash (Max)", creator: "mistral", color: "#f32e02", value: 55 },
      { name: "Grok 4.7 (xhigh)", creator: "xai", color: "#736cd3", value: 54 },
      { name: "DeepSeek V4.1 Flash 1214 (Max)", creator: "deepseek", color: "#2243e6", value: 53 },
      { name: "Mistral 5 Nano (Max)", creator: "mistral", color: "#f32e02", value: 51 },
      { name: "DeepSeek V4.1 Flash 1017 (max)", creator: "deepseek", color: "#2243e6", value: 49 },
      { name: "DeepSeek V4.1 Flash 1017 (high)", creator: "deepseek", color: "#2243e6", value: 48 },
      {
        name: "DeepSeek V4.1 Flash 1017 (non-reasoning)",
        creator: "deepseek",
        color: "#2243e6",
        value: 40,
      },
      { name: "DeepSeek V4 Pro 0813 (max)", creator: "deepseek", color: "#2243e6", value: 41 },
      { name: "DeepSeek V4 Pro 0813 (high)", creator: "deepseek", color: "#2243e6", value: 37 },
      {
        name: "DeepSeek V4 Pro 0813 (non-reasoning)",
        creator: "deepseek",
        color: "#2243e6",
        value: 28,
      },
      { name: "Gemini 3.8 Flash (high)", creator: "google", color: "#34A853", value: 48 },
      { name: "MiMo-V2.6-Pro", creator: "xiaomi", color: "#ff6900", value: 48 },
      { name: "GLM-5.3 (max)", creator: "zai", color: "#1c7ff8", value: 48 },
      { name: "Qwen3.8 Max (0902)", creator: "alibaba", color: "#ff7018", value: 47 },
      { name: "Step 5 Preview", creator: "stepfun", color: "#00F5E7", value: 47 },
      { name: "GPT-6 Luna (max)", creator: "openai", color: "#1f1f1f", value: 46 },
      { name: "GLM-5.3-Flash", creator: "zai", color: "#1c7ff8", value: 45 },
      { name: "Muse Spark Open (xhigh)", creator: "meta", color: "#0089f4", value: 43 },
      { name: "Mistral Large 4 Preview", creator: "mistral", color: "#f32e02", value: 42 },
      { name: "Claude Haiku 5.5 (max)", creator: "anthropic", color: "#cc785c", value: 40 },
      { name: "Qwen3.8 27B (xhigh)", creator: "alibaba", color: "#ff7018", value: 37 },
      { name: "Beam 1.0", creator: "reflection", color: "#195428", value: 35 },
      { name: "K2 Horizon 375B A23B", creator: "ifm", color: "#1521a9", value: 32 },
      { name: "MiniMax-M3", creator: "minimax", color: "#EB3568", value: 25 },
      { name: "Inkling (xhigh)", creator: "thinking-machines", color: "#676767", value: 23 },
      { name: "Nemotron 3.5 Super VL", creator: "nvidia", color: "#76b900", value: 23 },
    ]),
  },
  {
    id: "legal",
    tabLabel: "Legal",
    title: "Sara Analysis Legal Index",
    evaluations:
      "Incorporates 5 evaluations: AA-Omniscience v1.1, AA-Briefcase v1.1, HLE-Diamond, GDP.pdf, AutomationBench-AA",
    totalModels: 279,
    models: rankModels([
      ...gpt63AstraCapabilityModels([59, 58, 58, 57, 53, 46]),
      ...gemini4NeonCapabilityModels([64, 63, 60, 55]),
      ...geminiHeliumCapabilityModels([63, 60, 55, 45, 38]),
      {
        name: "Claude Fable 5.2 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 63,
      },
      {
        name: "Gemini 4 Carbon (high)",
        creator: "google",
        color: "#34A853",
        value: 62,
      },
      {
        name: "Claude Opus 5.5 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 58,
      },
      ...gpt62CapabilityModels([59, 57, 56, 53, 46], [55, 53, 51, 49, 40]),
      {
        name: "Claude Fable 5.1 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 60,
      },
      { name: "Gemini 4 Argon (high)", creator: "google", color: "#34A853", value: 60 },
      { name: "GPT-6 Astra (max)", creator: "openai", color: "#1f1f1f", value: 59 },
      { name: "GPT-6.1 Sol (max)", creator: "openai", color: "#1f1f1f", value: 58 },
      {
        name: "Claude Sonnet 5.5 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 56,
      },
      { name: "Kimi K3.1 Pro", creator: "kimi", color: "#047AFE", value: 56 },
      {
        name: "Muse Wonder Full (max)",
        creator: "meta",
        color: "#0089f4",
        value: 51,
      },
      { name: "Grok 4.7 (xhigh)", creator: "xai", color: "#736cd3", value: 54 },
      { name: "Muse Wonder (max)", creator: "meta", color: "#0089f4", value: 47 },
      { name: "Muse Wonder (high)", creator: "meta", color: "#0089f4", value: 46 },
      { name: "Gemini 3.8 Flash (high)", creator: "google", color: "#34A853", value: 52 },
      { name: "Step 5 Preview", creator: "stepfun", color: "#00F5E7", value: 46 },
      { name: "Qwen3.8 Max (0902)", creator: "alibaba", color: "#ff7018", value: 46 },
      { name: "MiMo-V2.6-Pro", creator: "xiaomi", color: "#ff6900", value: 45 },
      { name: "Muse Spark Open (xhigh)", creator: "meta", color: "#0089f4", value: 45 },
      { name: "Claude Haiku 5.5 (max)", creator: "anthropic", color: "#cc785c", value: 42 },
      { name: "Mistral 5 Flash (Max)", creator: "mistral", color: "#f32e02", value: 44 },
      { name: "GLM-5.3 (max)", creator: "zai", color: "#1c7ff8", value: 42 },
      { name: "DeepSeek V4.1 Flash 1214 (Max)", creator: "deepseek", color: "#2243e6", value: 40 },
      { name: "Mistral 5 Nano (Max)", creator: "mistral", color: "#f32e02", value: 39 },
      { name: "DeepSeek V4.1 Flash 1017 (max)", creator: "deepseek", color: "#2243e6", value: 38 },
      { name: "DeepSeek V4.1 Flash 1017 (high)", creator: "deepseek", color: "#2243e6", value: 34 },
      {
        name: "DeepSeek V4.1 Flash 1017 (non-reasoning)",
        creator: "deepseek",
        color: "#2243e6",
        value: 32,
      },
      { name: "DeepSeek V4 Pro 0813 (max)", creator: "deepseek", color: "#2243e6", value: 28 },
      { name: "DeepSeek V4 Pro 0813 (high)", creator: "deepseek", color: "#2243e6", value: 26 },
      {
        name: "DeepSeek V4 Pro 0813 (non-reasoning)",
        creator: "deepseek",
        color: "#2243e6",
        value: 19,
      },
      { name: "GPT-6 Luna (max)", creator: "openai", color: "#1f1f1f", value: 40 },
      { name: "GLM-5.3-Flash", creator: "zai", color: "#1c7ff8", value: 40 },
      { name: "Mistral Large 4 Preview", creator: "mistral", color: "#f32e02", value: 37 },
      { name: "Beam 1.0", creator: "reflection", color: "#195428", value: 35 },
      { name: "Qwen3.8 27B (xhigh)", creator: "alibaba", color: "#ff7018", value: 35 },
      { name: "K2 Horizon 375B A23B", creator: "ifm", color: "#1521a9", value: 32 },
      { name: "MiniMax-M3", creator: "minimax", color: "#EB3568", value: 32 },
      { name: "Inkling (xhigh)", creator: "thinking-machines", color: "#676767", value: 31 },
      { name: "Nemotron 3.5 Super VL", creator: "nvidia", color: "#76b900", value: 28 },
    ]),
  },
  {
    id: "healthcareAndMedical",
    tabLabel: "Healthcare & Medical",
    title: "Sara Analysis Healthcare & Medical Index",
    evaluations:
      "Incorporates 5 evaluations: AA-Omniscience v1.1, AA-Briefcase v1.1, MLCR-AA, AutomationBench-AA, HLE-Diamond",
    totalModels: 84,
    models: rankModels([
      ...gemini4NeonCapabilityModels([60, 59, 56, 51]),
      {
        name: "Claude Mythos 5.2 (cyber-frontier)",
        creator: "anthropic",
        color: "#cc785c",
        value: 68,
      },
      {
        name: "Gemini 4 Carbon (high)",
        creator: "google",
        color: "#34A853",
        value: 57,
      },
      {
        name: "Claude Opus 5.5 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 58,
      },
      {
        name: "Claude Fable 5.2 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 65,
      },
      ...gpt62CapabilityModels([57, 55, 54, 50, 42], [53, 52, 51, 48, 41]),
      {
        name: "Claude Sonnet 5.5 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 58,
      },
      {
        name: "Claude Fable 5.1 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 58,
      },
      { name: "GPT-6 Astra (max)", creator: "openai", color: "#1f1f1f", value: 52 },
      { name: "GPT-6.1 Sol (max)", creator: "openai", color: "#1f1f1f", value: 51 },
      { name: "Kimi K3.1 Pro", creator: "kimi", color: "#047AFE", value: 51 },
      { name: "Grok 4.7 (xhigh)", creator: "xai", color: "#736cd3", value: 47 },
      { name: "GLM-5.3 (max)", creator: "zai", color: "#1c7ff8", value: 47 },
      { name: "GLM-5.3-Flash", creator: "zai", color: "#1c7ff8", value: 45 },
      { name: "Claude Haiku 5.5 (max)", creator: "anthropic", color: "#cc785c", value: 44 },
      { name: "MiMo-V2.6-Pro", creator: "xiaomi", color: "#ff6900", value: 42 },
      { name: "Gemini 3.8 Flash (high)", creator: "google", color: "#34A853", value: 42 },
      { name: "Qwen3.8 Max (0902)", creator: "alibaba", color: "#ff7018", value: 41 },
      { name: "Mistral 5 Flash (Max)", creator: "mistral", color: "#f32e02", value: 46 },
      { name: "DeepSeek V4.1 Flash 1214 (Max)", creator: "deepseek", color: "#2243e6", value: 44 },
      { name: "Step 5 Preview", creator: "stepfun", color: "#00F5E7", value: 41 },
      { name: "DeepSeek V4.1 Flash 1017 (max)", creator: "deepseek", color: "#2243e6", value: 41 },
      { name: "GPT-6 Luna (max)", creator: "openai", color: "#1f1f1f", value: 37 },
      { name: "Qwen3.8 27B (xhigh)", creator: "alibaba", color: "#ff7018", value: 34 },
      { name: "K2 Horizon 375B A23B", creator: "ifm", color: "#1521a9", value: 31 },
      { name: "MiniMax-M3", creator: "minimax", color: "#EB3568", value: 30 },
      { name: "Inkling (xhigh)", creator: "thinking-machines", color: "#676767", value: 25 },
    ]),
  },
  {
    id: "engineering",
    tabLabel: "Engineering",
    title: "Sara Analysis Engineering Index",
    evaluations:
      "Incorporates 7 evaluations: AA-Omniscience v1.1, CritPt v2 (Hard Subset), Terminal-Bench-Science 0.1, HLE-Diamond, Terminal-Bench 4.1, FrontierCode-AA 2.0, AA-Briefcase v1.1",
    totalModels: 279,
    models: rankModels([
      ...gpt63AstraCapabilityModels([67, 68, 66, 65, 60, 49]),
      ...geminiHeliumCapabilityModels([59, 55, 47, 34, 29]),
      {
        name: "Claude Fable 5.2 (xhigh)",
        creator: "anthropic",
        color: "#cc785c",
        value: 70,
      },
      {
        name: "Claude Fable 5.2 (high)",
        creator: "anthropic",
        color: "#cc785c",
        value: 70,
      },
      { name: "Gemini 4 Neon (xhigh)", creator: "google", color: "#34A853", value: 67 },
      {
        name: "Claude Fable 5.2 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 73,
      },
      {
        name: "GPT-6 Cyber",
        creator: "openai",
        color: "#1f1f1f",
        value: 64,
      },
      {
        name: "Gemini 4 Carbon (high)",
        creator: "google",
        color: "#34A853",
        value: 65,
      },
      {
        name: "Claude Opus 5.5 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 65,
      },
      { name: "GPT-6.2 Astra (max)", creator: "openai", color: "#1f1f1f", value: 67 },
      {
        name: "Claude Sonnet 5.5 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 58,
      },
      {
        name: "Muse Wonder Full (max)",
        creator: "meta",
        color: "#0089f4",
        value: 52,
      },
      {
        name: "Claude Fable 5.1 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 56,
      },
      { name: "Gemini 4 Argon (high)", creator: "google", color: "#34A853", value: 55 },
      { name: "GPT-6.2 Sol (max)", creator: "openai", color: "#1f1f1f", value: 61 },
      { name: "GPT-6 Astra (max)", creator: "openai", color: "#1f1f1f", value: 55 },
      { name: "Kimi K3.1 Pro", creator: "kimi", color: "#047AFE", value: 55 },
      { name: "GPT-6.1 Sol (max)", creator: "openai", color: "#1f1f1f", value: 54 },
      { name: "Muse Wonder (max)", creator: "meta", color: "#0089f4", value: 49 },
      { name: "Grok 4.7 (xhigh)", creator: "xai", color: "#736cd3", value: 47 },
      { name: "GLM-5.3 (max)", creator: "zai", color: "#1c7ff8", value: 47 },
      { name: "MiMo-V2.6-Pro", creator: "xiaomi", color: "#ff6900", value: 47 },
      { name: "Qwen3.8 Max (0902)", creator: "alibaba", color: "#ff7018", value: 46 },
      { name: "DeepSeek V4.1 Flash 1214 (Max)", creator: "deepseek", color: "#2243e6", value: 45 },
      { name: "Mistral 5 Flash (Max)", creator: "mistral", color: "#f32e02", value: 45 },
      { name: "Step 5 Preview", creator: "stepfun", color: "#00F5E7", value: 45 },
      { name: "Claude Haiku 5.5 (max)", creator: "anthropic", color: "#cc785c", value: 45 },
      { name: "Mistral 5 Nano (Max)", creator: "mistral", color: "#f32e02", value: 41 },
      { name: "GLM-5.3-Flash", creator: "zai", color: "#1c7ff8", value: 44 },
      { name: "Gemini 3.8 Flash (high)", creator: "google", color: "#34A853", value: 43 },
      { name: "Muse Spark Open (xhigh)", creator: "meta", color: "#0089f4", value: 40 },
      { name: "Mistral Large 4 Preview", creator: "mistral", color: "#f32e02", value: 38 },
      { name: "GPT-6 Luna (max)", creator: "openai", color: "#1f1f1f", value: 37 },
      { name: "Qwen3.8 27B (xhigh)", creator: "alibaba", color: "#ff7018", value: 33 },
      { name: "K2 Horizon 375B A23B", creator: "ifm", color: "#1521a9", value: 33 },
      { name: "MiniMax-M3", creator: "minimax", color: "#EB3568", value: 31 },
      { name: "Beam 1.0", creator: "reflection", color: "#195428", value: 31 },
      { name: "Nemotron 3.5 Super VL", creator: "nvidia", color: "#76b900", value: 30 },
      { name: "Inkling (xhigh)", creator: "thinking-machines", color: "#676767", value: 28 },
    ]),
  },
  {
    id: "economics",
    tabLabel: "Economics",
    title: "Sara Analysis Economics Index",
    evaluations:
      "Incorporates 4 evaluations: AA-Omniscience v1.1, AA-Briefcase v1.1, HLE-Diamond, GDP.pdf",
    totalModels: 279,
    models: rankModels([
      ...gpt63AstraCapabilityModels([62, 62, 61, 59, 54, 46]),
      ...geminiHeliumCapabilityModels([62, 58, 53, 44, 38]),
      { name: "Gemini 4 Neon (xhigh)", creator: "google", color: "#34A853", value: 62 },
      {
        name: "Claude Fable 5.2 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 67,
      },
      {
        name: "Gemini 4 Carbon (high)",
        creator: "google",
        color: "#34A853",
        value: 60,
      },
      {
        name: "Claude Opus 5.5 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 60,
      },
      { name: "GPT-6.2 Astra (max)", creator: "openai", color: "#1f1f1f", value: 61 },
      {
        name: "Claude Fable 5.1 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 63,
      },
      {
        name: "Claude Sonnet 5.5 (max with fallback)",
        creator: "anthropic",
        color: "#cc785c",
        value: 61,
      },
      {
        name: "Muse Wonder Full (max)",
        creator: "meta",
        color: "#0089f4",
        value: 61,
      },
      { name: "Gemini 4 Argon (high)", creator: "google", color: "#34A853", value: 60 },
      { name: "GPT-6.2 Sol (max)", creator: "openai", color: "#1f1f1f", value: 57 },
      { name: "GPT-6 Astra (max)", creator: "openai", color: "#1f1f1f", value: 60 },
      { name: "GPT-6.1 Sol (max)", creator: "openai", color: "#1f1f1f", value: 59 },
      { name: "Kimi K3.1 Pro", creator: "kimi", color: "#047AFE", value: 59 },
      { name: "Muse Wonder (max)", creator: "meta", color: "#0089f4", value: 58 },
      { name: "Grok 4.7 (xhigh)", creator: "xai", color: "#736cd3", value: 56 },
      { name: "MiMo-V2.6-Pro", creator: "xiaomi", color: "#ff6900", value: 53 },
      { name: "Step 5 Preview", creator: "stepfun", color: "#00F5E7", value: 53 },
      { name: "Gemini 3.8 Flash (high)", creator: "google", color: "#34A853", value: 52 },
      { name: "Qwen3.8 Max (0902)", creator: "alibaba", color: "#ff7018", value: 52 },
      { name: "GLM-5.3 (max)", creator: "zai", color: "#1c7ff8", value: 51 },
      { name: "Claude Haiku 5.5 (max)", creator: "anthropic", color: "#cc785c", value: 51 },
      { name: "Muse Spark Open (xhigh)", creator: "meta", color: "#0089f4", value: 51 },
      { name: "GLM-5.3-Flash", creator: "zai", color: "#1c7ff8", value: 49 },
      { name: "Mistral 5 Flash (Max)", creator: "mistral", color: "#f32e02", value: 45 },
      { name: "GPT-6 Luna (max)", creator: "openai", color: "#1f1f1f", value: 45 },
      { name: "MiniMax-M3", creator: "minimax", color: "#EB3568", value: 44 },
      { name: "DeepSeek V4.1 Flash 1214 (Max)", creator: "deepseek", color: "#2243e6", value: 43 },
      { name: "Mistral 5 Nano (Max)", creator: "mistral", color: "#f32e02", value: 43 },
      { name: "Mistral Large 4 Preview", creator: "mistral", color: "#f32e02", value: 44 },
      { name: "Qwen3.8 27B (xhigh)", creator: "alibaba", color: "#ff7018", value: 43 },
      { name: "K2 Horizon 375B A23B", creator: "ifm", color: "#1521a9", value: 42 },
      { name: "Beam 1.0", creator: "reflection", color: "#195428", value: 40 },
      { name: "Inkling (xhigh)", creator: "thinking-machines", color: "#676767", value: 38 },
      { name: "Nemotron 3.5 Super VL", creator: "nvidia", color: "#76b900", value: 38 },
    ]),
  },
];
