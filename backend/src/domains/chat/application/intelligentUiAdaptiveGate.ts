import { MODEL_REGISTRY, PROVIDER_IDS, type ProviderId } from "@charan-interiors/contracts";

function parseAllowlist(value: string | undefined, caseSensitive = false): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => (caseSensitive ? entry : entry.toLowerCase()))
  );
}

/**
 * Dynamic adaptive presentation prompting is enabled by default for all valid chat models,
 * with an explicit `flag === "false"|"0"` kill-switch and optional user/provider/model allowlists.
 */
export function isIntelligentUiAdaptiveEnabled(input: {
  flag: string | undefined;
  userIds: string | undefined;
  providers: string | undefined;
  models: string | undefined;
  userId: string | null | undefined;
  modelId: string;
  customProvider?: string | undefined;
}): boolean {
  if (/^(?:false|0)$/i.test(input.flag?.trim() ?? "")) return false;

  const model = MODEL_REGISTRY[input.modelId];
  if (!model?.isChatModel) return false;
  const provider =
    input.modelId === "custom-model" ? (input.customProvider ?? model.provider) : model.provider;
  if (!PROVIDER_IDS.includes(provider as ProviderId)) return false;

  const hasExplicitAllowlist = Boolean(
    input.userIds?.trim() || input.providers?.trim() || input.models?.trim()
  );
  if (!hasExplicitAllowlist) {
    return true;
  }

  const userId = input.userId?.trim();
  const userAllowlist = parseAllowlist(input.userIds, true);
  if (
    input.userIds?.trim() &&
    (!userId || (!userAllowlist.has(userId) && !userAllowlist.has("*")))
  ) {
    return false;
  }

  const providerAllowlist = parseAllowlist(input.providers);
  if (input.providers?.trim() && !providerAllowlist.has(provider.toLowerCase())) {
    return false;
  }

  const modelAllowlist = parseAllowlist(input.models);
  if (input.models?.trim() && !modelAllowlist.has(`${provider}:${input.modelId}`.toLowerCase())) {
    return false;
  }

  return true;
}

export type IntelligentUiPromptMode = "progressive" | "full";

/**
 * `INTELLIGENT_UI_PROMPT_MODE`. `progressive` (default) sends a compact format index plus the
 * `load_ui_schema` tool and a lean visual protocol whenever the tool loop runs. `full` restores
 * the complete inline format contracts on every turn. Turns without the tool loop always use
 * the full contracts, because they cannot load schemas on demand.
 */
export function resolveIntelligentUiPromptMode(flag: string | undefined): IntelligentUiPromptMode {
  return /^full$/i.test(flag?.trim() ?? "") ? "full" : "progressive";
}
