import test from "node:test";
import assert from "node:assert/strict";
import { MODEL_REGISTRY } from "@charan-interiors/contracts";
import {
  resolveSwarmModelTier,
  isUnsupportedSwarmTierModelError,
  resolveSameProviderFallbackModel,
  resolveCatalogModelPricing,
  calculateCallCostAccounting,
  accumulateSubagentAccounting,
  estimateRunCostUsd,
} from "./swarmModelTier.js";
import { resolveSubagentModelTarget } from "./subagentPrimitives.js";
import { createSwarmToolSession } from "./swarmToolSession.js";
import { EvidenceLedger } from "./evidenceLedger.js";
import type { SwarmToolTurnAdapter } from "./swarmToolTurnAdapter.js";

const base = {
  phase: "subagent" as const,
  archetype: "explorer" as const,
  selectedProvider: "anthropic" as const,
  selectedModel: "claude-sonnet-5.5",
  env: {} as Record<string, string | undefined>,
};

test("model tiering stays on the selected model when the feature flag is off", () => {
  assert.deepEqual(
    resolveSwarmModelTier({ ...base, env: { SWARM_FAST_MODEL_ANTHROPIC: "claude-haiku-5.5" } }),
    {
      modelId: "claude-sonnet-5.5",
      tier: "selected",
      fallbackReason: "disabled",
    }
  );
});

test("enabled fast tier accepts only a verified chat model from the selected provider", () => {
  const resolution = resolveSwarmModelTier({
    ...base,
    env: {
      SWARM_MODEL_TIERING_ENABLED: "true",
      SWARM_FAST_MODEL_ANTHROPIC: "claude-haiku-5.5",
    },
  });
  assert.deepEqual(resolution, { modelId: "claude-haiku-5.5", tier: "fast" });

  const mismatch = resolveSwarmModelTier({
    ...base,
    env: {
      SWARM_MODEL_TIERING_ENABLED: "true",
      SWARM_FAST_MODEL_ANTHROPIC: "gemini-3.8-flash",
    },
  });
  assert.equal(mismatch.modelId, base.selectedModel);
  assert.equal(mismatch.fallbackReason, "invalid_fast_model");
});

test("missing, unavailable, and custom-model overrides safely retain the selected model", () => {
  const enabledEnv = { SWARM_MODEL_TIERING_ENABLED: "true" };
  assert.equal(
    resolveSwarmModelTier({ ...base, env: enabledEnv }).fallbackReason,
    "missing_fast_model"
  );

  const unavailable = resolveSwarmModelTier({
    ...base,
    env: { ...enabledEnv, SWARM_FAST_MODEL_ANTHROPIC: "anthropic-model-does-not-exist" },
  });
  assert.equal(unavailable.modelId, base.selectedModel);
  assert.equal(unavailable.fallbackReason, "invalid_fast_model");

  const custom = resolveSwarmModelTier({
    ...base,
    selectedModel: "custom-model",
    env: { ...enabledEnv, SWARM_FAST_MODEL_ANTHROPIC: "claude-haiku-5.5" },
  });
  assert.equal(custom.modelId, "custom-model");
  assert.equal(custom.fallbackReason, "invalid_fast_model");
});

test("only model or provider unsupported errors qualify for same-provider fallback", () => {
  assert.equal(isUnsupportedSwarmTierModelError(new Error("UNKNOWN_MODEL: not in catalog")), true);
  assert.equal(
    isUnsupportedSwarmTierModelError(new Error("The provider does not support this model")),
    true
  );
  assert.equal(isUnsupportedSwarmTierModelError(new Error("rate limit exceeded")), false);
});

test("same-provider fallback returns a catalog id that credential resolution accepts", () => {
  for (const currentModelId of ["claude-sonnet-5.5", "claude-sonnet-5-5"]) {
    const fallback = resolveSameProviderFallbackModel({ currentModelId, provider: "anthropic" });
    assert.ok(fallback, `expected a sibling for ${currentModelId}`);
    const entry = MODEL_REGISTRY[fallback];
    assert.ok(entry, `${fallback} must be a MODEL_REGISTRY key, not an upstream id`);
    assert.equal(entry.provider, "anthropic");
    assert.notEqual(entry.upstreamModelId, "claude-sonnet-5-5");
  }
});

function fakeAdapter(modelUsed: string, calls: string[]): SwarmToolTurnAdapter {
  return {
    providerId: "anthropic",
    modelUsed,
    runToolTurn: async () => {
      calls.push(modelUsed);
      return {
        text: "done",
        toolCalls: [],
        stopReason: "end_turn",
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      };
    },
  };
}

function sessionRequest(modelId: string) {
  return {
    params: { modelId },
    runId: "run-tier",
    slotIndex: 0,
    messages: [{ role: "user" as const, content: "Check the plan." }],
    systemPrompt: "Assignment: check the plan.",
    allowedCapabilities: [],
    signal: new AbortController().signal,
    evidenceLedger: new EvidenceLedger(0, () => 1),
    remainingBudgetMs: () => 42_000,
  };
}

test("swarm tool session runs on request.params.modelId when it differs from the lead model", async () => {
  const calls: string[] = [];
  const builtFor: string[] = [];
  const session = createSwarmToolSession({
    adapter: fakeAdapter("claude-sonnet-5-5", calls),
    adapterForModel: (modelId) => {
      builtFor.push(modelId);
      return fakeAdapter(MODEL_REGISTRY[modelId]!.upstreamModelId, calls);
    },
    tools: [],
  });

  const fast = await session.run(sessionRequest("claude-haiku-5.5"));
  assert.deepEqual(builtFor, ["claude-haiku-5.5"]);
  assert.equal(fast.modelUsed, "claude-haiku-5-5");
  assert.deepEqual([...new Set(calls)], ["claude-haiku-5-5"]);

  // The lead model, cross-provider ids, and unknown ids keep the bound adapter.
  for (const modelId of ["claude-sonnet-5.5", "gpt-6.2-astra", "not-a-model"]) {
    calls.length = 0;
    const result = await session.run(sessionRequest(modelId));
    assert.equal(result.modelUsed, "claude-sonnet-5-5");
    assert.deepEqual([...new Set(calls)], ["claude-sonnet-5-5"]);
  }
  assert.deepEqual(builtFor, ["claude-haiku-5.5"]);
});

test("catalog pricing scopes identical upstream names by provider and keeps unpriced models separate", () => {
  const kimi = resolveCatalogModelPricing({ modelId: "kimi-k3.1-pro", providerId: "kimi" });
  const azure = resolveCatalogModelPricing({ modelId: "kimi-k3.1-pro", providerId: "azure" });
  const custom = resolveCatalogModelPricing({ modelId: "kimi-k3.1-pro", providerId: "custom" });

  assert.equal(kimi.providerId, "kimi");
  assert.equal(kimi.catalogModelId, "kimi-k3.1-pro");
  assert.equal(kimi.pricingStatus, "estimated");
  assert.ok(kimi.pricingVersion);
  assert.equal(kimi.pricing?.inputUsdPerMillion, 2);

  assert.equal(azure.providerId, "azure");
  assert.equal(azure.catalogModelId, "azure/kimi-k3.1-pro");
  assert.equal(azure.pricingStatus, "estimated");
  assert.ok(azure.pricingVersion);
  assert.equal(azure.pricing?.inputUsdPerMillion, 2.3);

  assert.equal(custom.providerId, "custom");
  assert.equal(custom.catalogModelId, undefined);
  assert.equal(custom.pricingStatus, "unpriced");
  assert.equal(custom.pricing, undefined);

  assert.notEqual(
    estimateRunCostUsd({
      modelId: "kimi-k3.1-pro",
      providerId: "kimi",
      inputTokens: 1_000_000,
      outputTokens: 0,
    }),
    estimateRunCostUsd({
      modelId: "kimi-k3.1-pro",
      providerId: "azure",
      inputTokens: 1_000_000,
      outputTokens: 0,
    })
  );

  const ambiguous = resolveCatalogModelPricing({ modelId: "deepseek/deepseek-r1-0528" });
  assert.equal(ambiguous.pricingStatus, "unpriced");
  assert.equal(ambiguous.ambiguous, true);

  const unpricedCatalog = resolveCatalogModelPricing({
    modelId: "gpt-6-luna",
    providerId: "openai",
  });
  assert.equal(unpricedCatalog.catalogModelId, "gpt-6-luna");
  assert.equal(unpricedCatalog.pricingStatus, "unpriced");

  const azureLuna = resolveCatalogModelPricing({
    modelId: "gpt-6-luna",
    providerId: "azure",
  });
  assert.equal(azureLuna.catalogModelId, "azure/gpt-6-luna");
  assert.equal(azureLuna.pricingStatus, "estimated");

  const target = resolveSubagentModelTarget({
    tier: "inherit",
    parentUpstreamModelId: "kimi-k3.1-pro",
    provider: "azure",
  });
  assert.equal(target.providerId, "azure");
  assert.equal(target.catalogModelId, "azure/kimi-k3.1-pro");
  assert.equal(target.pricingStatus, "estimated");
  assert.ok(target.pricingVersion);

  const pricedCall = calculateCallCostAccounting({
    modelId: "kimi-k3.1-pro",
    providerId: "azure",
    inputTokens: 1_000_000,
    outputTokens: 0,
    billedCostUsd: 2.1,
  });
  const unpricedCall = calculateCallCostAccounting({
    modelId: "kimi-k3.1-pro",
    providerId: "custom",
    inputTokens: 400,
    outputTokens: 100,
  });
  assert.equal(unpricedCall.estimatedCostUsd, undefined);
  assert.equal(unpricedCall.unpricedTokens, 500);
  const partial = accumulateSubagentAccounting(pricedCall, unpricedCall);
  assert.equal(partial.pricingStatus, "partial");
  assert.equal(partial.usage?.totalTokens, 1_000_500);
  assert.equal(partial.estimatedCostUsd, 2.3);
  assert.equal(partial.unpricedTokens, 500);
  assert.equal(partial.billedCostUsd, undefined);
});
