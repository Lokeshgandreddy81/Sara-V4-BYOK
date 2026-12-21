import test from "node:test";
import assert from "node:assert/strict";
import type { ChatRequest } from "@charan-interiors/contracts";
import { SpendCircuitBreaker } from "../../../platform/billing/spendCircuitBreaker.js";
import { InMemoryCheckpointStore } from "../../../platform/cron/durableStepRunner.js";
import {
  runAgentSwarmOrchestration,
  type AgentSwarmPlan,
  type SwarmLlmDeps,
} from "./agentSwarmOrchestrator.js";
import { SwarmSpendCapExceededError } from "./swarmProductionGuard.js";

const SAMPLE_PAYLOAD: ChatRequest = {
  model: "claude-sonnet-4-6",
  swarmMode: "swarm",
  messages: [{ role: "user", content: "Compare Postgres and SQLite for multi-region writes." }],
};

const SAMPLE_PLAN: AgentSwarmPlan = {
  mode: "swarm",
  goal: "Compare Postgres and SQLite for multi-region writes",
  planningFallback: false,
  specialists: [
    {
      id: "arch",
      name: "Architect",
      role: "Distributed storage",
      objective: "Evaluate replication and consistency models.",
    },
    {
      id: "ops",
      name: "SRE",
      role: "Operations",
      objective: "Evaluate failover latency and operational cost.",
    },
  ],
};

function specialistEnvelope(headline: string): string {
  return JSON.stringify({
    confidence: "high",
    hasBlockingGap: false,
    axisPosition: null,
    headline,
    conclusion: `${headline} conclusion.`,
    keyPoints: [{ claim: headline, basis: "reasoning", confidence: "high", evidenceRefs: [] }],
    assumptions: [],
    gaps: [],
  });
}

test("runAgentSwarmOrchestration enforces per-step INR spend circuit breaker mid-run", async () => {
  const breaker = new SpendCircuitBreaker();
  // Allow only 1 step (~130 paise), block subsequent specialist/synthesis calls.
  breaker.updateUserLimits("spend-user", {
    perRunCapPaise: 150,
    dailyCapPaise: 500,
    monthlyCapPaise: 1000,
  });

  let modelCalls = 0;
  const deps: SwarmLlmDeps = {
    generateChat: async () => {
      modelCalls += 1;
      return {
        text: specialistEnvelope(`Specialist ${modelCalls}`),
        modelUsed: "claude-sonnet-4-6",
        providerUsed: "anthropic",
      };
    },
    generateChatStream: async () => {
      modelCalls += 1;
      return {
        text: "Final synthesis",
        modelUsed: "claude-sonnet-4-6",
        providerUsed: "anthropic",
      };
    },
    toolsAvailable: false,
  };

  await assert.rejects(
    () =>
      runAgentSwarmOrchestration({
        payload: SAMPLE_PAYLOAD,
        baseParams: { modelId: "claude-sonnet-4-6" },
        systemInstruction: "You are Sara.",
        plan: SAMPLE_PLAN,
        userId: "spend-user",
        spendCircuitBreaker: breaker,
        deps,
        resolveSupervisionMode: () => "disabled",
      }),
    (err: unknown) => err instanceof SwarmSpendCapExceededError && err.code === "SPEND_CAP_EXCEEDED"
  );

  // Circuit breaker halted before all 3 calls (2 specialists + synthesis) could run.
  assert.ok(modelCalls <= 1, `Expected <= 1 upstream call before halt, got ${modelCalls}`);
});

test("runAgentSwarmOrchestration reuses DurableStepRunner checkpoints on resume without re-billing specialists", async () => {
  const checkpoints = new InMemoryCheckpointStore();
  let specialistCalls = 0;
  let synthesisCalls = 0;

  const deps: SwarmLlmDeps = {
    generateChat: async () => {
      specialistCalls += 1;
      return {
        text: specialistEnvelope(`Checkpointed finding ${specialistCalls}`),
        modelUsed: "claude-sonnet-4-6",
        providerUsed: "anthropic",
      };
    },
    generateChatStream: async (params, onDelta) => {
      if (params.systemInstruction.includes("Your sole responsibility:")) {
        specialistCalls += 1;
        const text = specialistEnvelope(`Checkpointed finding ${specialistCalls}`);
        onDelta(text);
        return {
          text,
          modelUsed: "claude-sonnet-4-6",
          providerUsed: "anthropic",
        };
      }
      synthesisCalls += 1;
      onDelta("Synthesized answer");
      return {
        text: "Synthesized answer",
        modelUsed: "claude-sonnet-4-6",
        providerUsed: "anthropic",
      };
    },
    toolsAvailable: false,
  };

  const first = await runAgentSwarmOrchestration({
    payload: SAMPLE_PAYLOAD,
    baseParams: { modelId: "claude-sonnet-4-6" },
    systemInstruction: "You are Sara.",
    plan: SAMPLE_PLAN,
    runId: "swarm-resume-test-1",
    stepCheckpoints: checkpoints,
    deps,
    onDelta: () => undefined,
    resolveSupervisionMode: () => "disabled",
  });
  assert.equal(first.text, "Synthesized answer");
  assert.equal(specialistCalls, 2);
  assert.equal(synthesisCalls, 1);

  // Resume with the same runId and checkpoint store: specialist steps are served from cache.
  const second = await runAgentSwarmOrchestration({
    payload: SAMPLE_PAYLOAD,
    baseParams: { modelId: "claude-sonnet-4-6" },
    systemInstruction: "You are Sara.",
    plan: SAMPLE_PLAN,
    runId: "swarm-resume-test-1",
    stepCheckpoints: checkpoints,
    deps,
    onDelta: () => undefined,
    resolveSupervisionMode: () => "disabled",
  });
  assert.equal(second.text, "Synthesized answer");
  assert.equal(specialistCalls, 2, "Specialists must not re-run when checkpoints exist");
  assert.equal(synthesisCalls, 2);
});
