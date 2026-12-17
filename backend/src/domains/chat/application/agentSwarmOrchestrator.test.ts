import test from "node:test";
import assert from "node:assert/strict";
import type { ChatProgressEvent, ChatRequest } from "@charan-interiors/contracts";
import {
  resolveAgentSwarmRoute,
  runAgentSwarmOrchestration,
  type SwarmLlmDeps,
} from "./agentSwarmOrchestrator.js";
import { SwarmBudgetClock } from "./swarmBudgetClock.js";

function makeRequest(overrides?: Partial<ChatRequest>): ChatRequest {
  return {
    model: "gemini-3.8-flash",
    messages: [{ role: "user", content: "Explain Raft consensus." }],
    ...overrides,
  };
}

test("coordinator routes direct and complex prompts without keyword matching", async () => {
  const params = { payload: makeRequest(), baseParams: { modelId: "gemini-3.8-flash" } };
  let directPlannerPrompt = "";
  const routeDirect = await resolveAgentSwarmRoute({
    ...params,
    availableCapabilities: ["workspace_files"],
    workspaceManifest: "private.md — 100 bytes",
    deps: {
      generateChat: async (request) => {
        directPlannerPrompt = request.systemInstruction;
        return {
          text: '{"mode":"direct"}',
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
    },
  });
  assert.deepEqual(routeDirect, { mode: "direct" });
  assert.match(directPlannerPrompt, /Available capabilities: none\./);
  assert.doesNotMatch(directPlannerPrompt, /private\.md/);

  const explicitDelegation = await resolveAgentSwarmRoute({
    ...params,
    payload: makeRequest({
      messages: [{ role: "user", content: "Use separate specialists to assess this launch." }],
    }),
    deps: {
      generateChat: async () => ({
        text: '{"mode":"direct"}',
        modelUsed: "gemini-3.8-flash",
        providerUsed: "google",
      }),
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
    },
  });
  assert.equal(explicitDelegation.mode, "swarm");
  if (explicitDelegation.mode === "swarm") assert.equal(explicitDelegation.planningFallback, true);

  let plannerPrompt = "";
  const routeSwarm = await resolveAgentSwarmRoute({
    ...params,
    payload: makeRequest({
      messages: [
        { role: "user", content: "Compare PostgreSQL and MongoDB for course enrollment." },
      ],
    }),
    availableCapabilities: ["workspace_files"],
    workspaceManifest: "docs/plan.md — 24 bytes",
    deps: {
      toolsAvailable: true,
      generateChat: async (request) => {
        plannerPrompt = request.systemInstruction;
        return {
          text: JSON.stringify({
            mode: "swarm",
            goal: "Recommend a datastore for course enrollment",
            decisionAxis: {
              axisId: "datastore_choice",
              question: "Which datastore should the team choose?",
              allowedPositions: ["postgresql", "mongodb"],
            },
            specialists: [
              {
                id: "data",
                name: "Data modeler",
                role: "Data",
                objective: "Compare data models.",
                doNotCover: ["operational cost comparison"],
                allowedCapabilities: ["workspace_files", "web_research"],
              },
              {
                id: "operations",
                name: "Operations reviewer",
                role: "Ops",
                objective: "Compare operational costs.",
                doNotCover: ["data model comparison"],
              },
            ],
          }),
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
      runAgentSession: async () => {
        throw new Error("The session adapter is not called while planning.");
      },
    },
  });
  assert.equal(routeSwarm.mode, "swarm");
  assert.match(plannerPrompt, /docs\/plan\.md — 24 bytes/);
  if (routeSwarm.mode === "swarm") {
    assert.equal(routeSwarm.specialists.length, 2);
    assert.equal(routeSwarm.specialists[0]?.doNotCover?.[0], "operational cost comparison");
    assert.equal(routeSwarm.specialists[1]?.decisionAxis?.axisId, "datastore_choice");
    assert.deepEqual(routeSwarm.specialists[0]?.allowedCapabilities, ["workspace_files"]);
    assert.deepEqual(routeSwarm.specialists[1]?.allowedCapabilities, []);
    assert.deepEqual(routeSwarm.decisionAxis?.allowedPositions, ["postgresql", "mongodb"]);
  }
});

test("Teamwork planner can grant the user's connectors to the specialists that need them", async () => {
  let plannerPrompt = "";
  const plan = (connectorCapability: boolean) =>
    resolveAgentSwarmRoute({
      payload: makeRequest({
        swarmMode: "swarm",
        messages: [{ role: "user", content: "Triage this week's Linear bugs and research fixes." }],
      }),
      baseParams: { modelId: "claude-sonnet-5" },
      availableCapabilities: connectorCapability ? ["connectors"] : [],
      connectorNames: ["web search", "Linear"],
      deps: {
        toolsAvailable: true,
        generateChat: async (request) => {
          plannerPrompt = request.systemInstruction ?? "";
          return {
            text: JSON.stringify({
              mode: "swarm",
              goal: "Triage bugs",
              decisionAxis: null,
              specialists: [
                {
                  id: "triage",
                  name: "Bug triager",
                  role: "Triage",
                  objective: "List and rank the open Linear bugs.",
                  allowedCapabilities: ["connectors"],
                },
                {
                  id: "writer",
                  name: "Summary writer",
                  role: "Writing",
                  objective: "Write the summary.",
                  allowedCapabilities: [],
                },
              ],
            }),
            modelUsed: "claude-sonnet-5",
            providerUsed: "anthropic",
          };
        },
        generateChatStream: async () => {
          throw new Error("Streaming is not expected in this test.");
        },
        runAgentSession: async () => {
          throw new Error("The session adapter is not called while planning.");
        },
      },
    });

  const granted = await plan(true);
  assert.match(plannerPrompt, /Available capabilities: connectors\./);
  assert.match(plannerPrompt, /connected apps for live data and actions: web search, Linear/);
  assert.equal(granted.mode, "swarm");
  if (granted.mode === "swarm") {
    assert.deepEqual(granted.specialists[0]?.allowedCapabilities, ["connectors"]);
    assert.deepEqual(granted.specialists[1]?.allowedCapabilities, []);
  }

  // Without connectors on the run, a planner that asks for them anyway gets nothing.
  const ungranted = await plan(false);
  assert.doesNotMatch(plannerPrompt, /connected apps/);
  if (ungranted.mode === "swarm") {
    assert.deepEqual(ungranted.specialists[0]?.allowedCapabilities, []);
  }
});

test("planner deadline falls back to Sara's direct route", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  let plannerSignal: AbortSignal | undefined;
  const resultPromise = resolveAgentSwarmRoute({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    budgetClock: new SwarmBudgetClock(() => now, 90_000, 25_000, now),
    deps: {
      generateChat: (params) => {
        plannerSignal = params.signal;
        return new Promise(() => undefined);
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
    },
  });

  context.mock.timers.tick(20_000);
  now = 20_000;
  const result = await resultPromise;
  assert.deepEqual(result, { mode: "direct" });
  assert.equal(plannerSignal?.aborted, true);
});

test("planner retries the selected model when a configured same-provider fast model is unsupported", async () => {
  const names = ["SWARM_MODEL_TIERING_ENABLED", "SWARM_FAST_MODEL_ANTHROPIC"] as const;
  const previous = names.map((name) => process.env[name]);
  process.env["SWARM_MODEL_TIERING_ENABLED"] = "true";
  process.env["SWARM_FAST_MODEL_ANTHROPIC"] = "claude-haiku-5.5";
  const seenModels: string[] = [];
  try {
    const route = await resolveAgentSwarmRoute({
      payload: makeRequest({ swarmMode: "swarm" }),
      baseParams: { modelId: "claude-sonnet-5.5" },
      deps: {
        generateChat: async ({ modelId }) => {
          seenModels.push(modelId);
          if (modelId === "claude-haiku-5.5")
            throw new Error("The provider does not support this model");
          return {
            text: JSON.stringify({
              mode: "swarm",
              goal: "Review the task",
              specialists: [
                { id: "one", name: "One", role: "Reviewer", objective: "Review one." },
                { id: "two", name: "Two", role: "Reviewer", objective: "Review two." },
              ],
            }),
            modelUsed: modelId,
            providerUsed: "anthropic",
          };
        },
        generateChatStream: async () => {
          throw new Error("Streaming is not expected in this test.");
        },
      },
    });
    assert.equal(route.mode, "swarm");
    assert.deepEqual(seenModels, ["claude-haiku-5.5", "claude-sonnet-5.5"]);
    if (route.mode === "swarm") {
      assert.equal(route.planningTelemetry?.fastTierCalls, 1);
      assert.equal(route.planningTelemetry?.tierFallbacks, 1);
      assert.equal(route.planningTelemetry?.totalModelCalls, 2);
    }
  } finally {
    names.forEach((name, index) => {
      const value = previous[index];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    });
  }
});

test("specialist deadline preserves completed envelopes and marks stragglers timed out", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  const budgetClock = new SwarmBudgetClock(() => now, 90_000, 25_000, now);
  const resultPromise = runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    plan: {
      mode: "swarm",
      goal: "Explain Raft",
      specialists: [
        { id: "a", name: "Architect", role: "Protocols", objective: "Explain Raft." },
        { id: "b", name: "Auditor", role: "Risks", objective: "Audit Raft." },
      ],
      planningFallback: false,
    },
    budgetClock,
    resolveSupervisionMode: () => "disabled",
    deps: {
      generateChat: async (params) => {
        if (params.systemInstruction.includes("<multi_agent_swarm_dossier>")) {
          assert.match(params.systemInstruction, /Timed-out Specialist Assignments/);
          assert.match(params.systemInstruction, /Audit Raft\. \(timed out\)/);
          assert.match(params.systemInstruction, /### Headline/);
          return {
            text: "A bounded answer with a coverage caveat.",
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        if (params.systemInstruction.includes("Your sole responsibility: Explain Raft.")) {
          return {
            text: "Architect findings.",
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        if (params.maxOutputTokens === 700) {
          return {
            text: '{"verdict":"clean","issues":[]}',
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        return new Promise(() => undefined);
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
    },
  });

  await new Promise((resolve) => setImmediate(resolve));
  context.mock.timers.tick(55_000);
  now = 55_000;
  const result = await resultPromise;
  assert.equal(result.swarmState.agents.find((agent) => agent.id === "a")?.status, "completed");
  assert.equal(result.swarmState.agents.find((agent) => agent.id === "b")?.status, "timed_out");
});

test("verification skips when its minimum window is unavailable", async () => {
  let now = 0;
  let coordinationCalls = 0;
  const events: ChatProgressEvent[] = [];
  const telemetry: import("./swarmTelemetry.js").SwarmRunTelemetry[] = [];
  const result = await runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    plan: {
      mode: "swarm",
      goal: "Explain Raft",
      specialists: [
        { id: "a", name: "Architect", role: "Protocols", objective: "Explain Raft." },
        { id: "b", name: "Auditor", role: "Risks", objective: "Audit Raft." },
      ],
      planningFallback: false,
    },
    budgetClock: new SwarmBudgetClock(() => now, 90_000, 25_000, now),
    resolveSupervisionMode: () => "disabled",
    telemetrySink: {
      record: (record) => {
        telemetry.push(record);
      },
    },
    onProgress: (event) => events.push(event),
    deps: {
      generateChat: async (params) => {
        if (params.systemInstruction.includes("<multi_agent_swarm_dossier>")) {
          return { text: "Sara's answer.", modelUsed: "gemini-3.8-flash", providerUsed: "google" };
        }
        if (params.systemInstruction.includes("Your sole responsibility:")) {
          if (params.systemInstruction.includes("Explain Raft.")) now = 56_000;
          return {
            text: JSON.stringify({
              confidence: "high",
              hasBlockingGap: true,
              axisPosition: null,
              headline: "Specialist finding",
              conclusion: "Coverage remains incomplete.",
              keyPoints: [],
              assumptions: [],
              gaps: ["A blocking detail remains unresolved."],
            }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        if (params.maxOutputTokens === 700) {
          return {
            text: '{"verdict":"clean","issues":[]}',
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        coordinationCalls += 1;
        return { text: "{}", modelUsed: "gemini-3.8-flash", providerUsed: "google" };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
    },
  });

  assert.equal(coordinationCalls, 0);
  assert.equal(result.swarmState.messages.filter((message) => message.round > 1).length, 0);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(telemetry[0]?.verification.triggered, true);
  assert.equal(telemetry[0]?.verification.skippedReason, "insufficient_budget");
  assert.equal(telemetry[0]?.verification.ran, false);
  assert.equal(
    events.some(
      (event) => event.type === "status" && event.summary === "Cross-checking findings for gaps"
    ),
    false
  );
  assert.equal(
    events.some((event) => event.type === "swarm_phase" && event.phase === "verifying"),
    false
  );
});

test("explicit swarm mode forces a fallback plan; off and voice skip the coordinator", async () => {
  let calls = 0;
  const deps = {
    generateChat: async () => {
      calls += 1;
      throw new Error("Coordinator unavailable");
    },
    generateChatStream: async () => {
      throw new Error("Streaming is not expected in this test.");
    },
  };
  const forced = await resolveAgentSwarmRoute({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    deps,
  });
  assert.equal(forced.mode, "swarm");
  if (forced.mode === "swarm") assert.equal(forced.planningFallback, true);

  const off = await resolveAgentSwarmRoute({
    payload: makeRequest({ swarmMode: "off" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    deps,
  });
  const voice = await resolveAgentSwarmRoute({
    payload: makeRequest({ promptTier: "voice" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    deps,
  });
  assert.deepEqual(off, { mode: "direct" });
  assert.deepEqual(voice, { mode: "direct" });
  assert.equal(calls, 2);
});

test("runAgentSwarmOrchestration skips routine peer chatter and streams synthesis", async () => {
  const events: ChatProgressEvent[] = [];
  const deltas: string[] = [];
  let callCount = 0;
  let streamCallCount = 0;
  const delegatedPrompts: string[] = [];

  const result = await runAgentSwarmOrchestration({
    payload: makeRequest({
      messages: [
        {
          role: "user",
          content: "Release a swarm of specialists to explain Distributed Consensus.",
        },
      ],
    }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    onProgress: (event) => events.push(event),
    onDelta: (delta) => deltas.push(delta),
    deps: {
      generateChat: async (params) => {
        callCount += 1;
        if (params.systemInstruction.includes("request coordinator")) {
          return {
            text: JSON.stringify({
              goal: "Explain Distributed Consensus via specialist swarm",
              specialists: [
                {
                  id: "architect",
                  name: "Systems Architect",
                  role: "Consensus protocols",
                  objective: "Explain Raft leader election and log replication.",
                },
                {
                  id: "auditor",
                  name: "Fault Auditor",
                  role: "Byzantine & crash faults",
                  objective: "Contrast crash-fault vs Byzantine fault tolerance.",
                },
              ],
            }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        if (params.systemInstruction.includes("Round 1 reports")) {
          const isArchitect = params.systemInstruction.includes("Systems Architect");
          return {
            text: JSON.stringify({
              targetAgentId: isArchitect ? "auditor" : "architect",
              message: isArchitect
                ? "Confirming Raft assumes crash-stop, not Byzantine adversaries."
                : "Agreed; PBFT adds O(n^2) message complexity for Byzantine safety.",
            }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        return {
          text: `Specialist brief for ${params.systemInstruction.slice(0, 40)}`,
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async (params, onDelta) => {
        streamCallCount += 1;
        if (
          params.systemInstruction.includes("specialist analyst assigned") &&
          !params.systemInstruction.includes("Round 1 reports")
        ) {
          delegatedPrompts.push(params.systemInstruction);
          const text = `Specialist brief for ${params.systemInstruction.slice(0, 40)}`;
          onDelta(text.slice(0, 28));
          onDelta(text.slice(28));
          return {
            text,
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        onDelta("Synthesized ");
        onDelta("consensus answer.");
        return {
          text: "Synthesized consensus answer.",
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
          finishReason: "STOP",
        };
      },
    },
  });

  // The two prose fallbacks produce no machine-gatable verification trigger.
  assert.equal(callCount, 1);
  assert.equal(streamCallCount, 3);
  assert.equal(result.text, "Synthesized consensus answer.");
  assert.equal(deltas.join(""), "Synthesized consensus answer.");
  assert.equal(result.swarmState.phase, "completed");
  assert.equal(result.swarmState.agents.length, 2);
  assert.ok(result.swarmState.agents.every((a) => a.status === "completed"));
  assert.ok(
    result.swarmState.agents.every((a) => a.specialistResult?.parseStatus === "prose_fallback")
  );
  assert.ok(result.swarmState.agents.every((a) => a.specialistResult?.confidence === "low"));
  assert.ok(
    !events.some(
      (event) =>
        event.type === "swarm_agent_update" &&
        event.agent.status === "running" &&
        event.agent.summary?.includes("Specialist brief")
    ),
    "raw specialist token streams do not reach coordination cards"
  );
  assert.equal(result.swarmState.toolsAvailable, false);
  assert.deepEqual(result.swarmState.delegatedContext, [
    { role: "user", content: "Release a swarm of specialists to explain Distributed Consensus." },
  ]);
  assert.equal(delegatedPrompts.length, 2);
  assert.ok(
    delegatedPrompts.every((prompt) => prompt.includes("Your sole responsibility:")),
    "each specialist model call receives its recorded assignment instruction"
  );
  assert.deepEqual(
    new Set(result.swarmState.agents.map((agent) => agent.delegatedInstruction)),
    new Set(delegatedPrompts)
  );
  assert.ok(result.swarmState.agents.every((a) => a.reviewStatus === "not_required"));
  assert.ok(result.swarmState.agents.every((a) => a.summary?.startsWith("Specialist brief for")));
  assert.equal(result.swarmState.messages.filter((message) => message.round > 1).length, 0);
  const swarmStartedEvents = events.filter((e) => e.type === "swarm_started");
  assert.equal(swarmStartedEvents.length, 1);
  assert.equal(
    swarmStartedEvents[0]?.type === "swarm_started" ? swarmStartedEvents[0].agents.length : -1,
    2
  );
  assert.ok(events.some((e) => e.type === "swarm_phase" && e.phase === "completed"));
  assert.ok(
    !events.some(
      (event) =>
        event.type === "swarm_agent_update" &&
        event.agent.status === "running" &&
        Boolean(event.agent.summary)
    ),
    "specialist cards wait for a complete parsed result instead of showing raw tokens"
  );
});

test("specialist executions overlap instead of running as sequential role prompts", async () => {
  let specialistStarts = 0;
  let releaseWorkers: (() => void) | undefined;
  const workerBarrier = new Promise<void>((resolve) => {
    releaseWorkers = resolve;
  });
  const resultPromise = runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    deps: {
      generateChat: async (params) => {
        if (params.systemInstruction.includes("request coordinator")) {
          return {
            text: JSON.stringify({
              mode: "swarm",
              goal: "Explain consensus",
              specialists: [
                { id: "a", name: "Architect", role: "Protocols", objective: "Explain Raft." },
                { id: "b", name: "Auditor", role: "Risks", objective: "Audit Raft." },
              ],
            }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        if (
          params.systemInstruction.includes("specialist analyst assigned") &&
          !params.systemInstruction.includes("Round 1 reports")
        ) {
          specialistStarts += 1;
          if (specialistStarts === 2) releaseWorkers?.();
          await workerBarrier;
          return {
            text: `Report from worker ${specialistStarts}`,
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        if (params.systemInstruction.includes("Round 1 reports")) {
          return {
            text: JSON.stringify({ targetAgentId: "coordinator", message: "Review checked." }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        return {
          text: "Coordinator synthesis.",
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
    },
  });

  const result = await resultPromise;
  assert.equal(specialistStarts, 2);
  assert.equal(result.swarmState.agents.filter((agent) => agent.status === "completed").length, 2);
});

test("Sara shares a live coordinator update with the tools-only supervision gate enabled", async (context) => {
  const previousToolsOnly = process.env["SWARM_SUPERVISION_TOOLS_ONLY"];
  process.env["SWARM_SUPERVISION_TOOLS_ONLY"] = "true";
  context.after(() => {
    if (previousToolsOnly === undefined) delete process.env["SWARM_SUPERVISION_TOOLS_ONLY"];
    else process.env["SWARM_SUPERVISION_TOOLS_ONLY"] = previousToolsOnly;
  });
  const events: ChatProgressEvent[] = [];
  let releasedSignal: AbortSignal | undefined;
  let telemetry: unknown;
  const result = await runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    plan: {
      mode: "swarm",
      goal: "Compare launch costs",
      planningFallback: false,
      specialists: [
        {
          id: "pricing",
          name: "Pricing specialist",
          role: "Pricing",
          objective: "Compare the launch costs.",
        },
        {
          id: "budget",
          name: "Budget specialist",
          role: "Budget",
          objective: "Assess whether launch costs fit the stated budget.",
        },
      ],
    },
    workspaceManifest: "file\t42\tprivate-file-sentinel.md",
    onProgress: (event) => events.push(event),
    resolveSupervisionMode: () => "active",
    telemetrySink: {
      record: (record) => {
        telemetry = record;
      },
    },
    deps: {
      toolsAvailable: true,
      generateChat: async (params) => {
        if (params.systemInstruction.includes("live swarm supervisor")) {
          return {
            text: JSON.stringify({
              update: "The pricing review covers both options and fits the stated budget.",
              releaseAgentId: "budget",
              reason: "The completed pricing review already evaluates the same budget constraint.",
            }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        return {
          text: "Final answer using the completed pricing review.",
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
      runAgentSession: async ({ agentId, signal, onToolEvent }) => {
        if (agentId === "pricing") {
          return {
            text: "Option A costs $40; option B costs $35 and both fit the $50 budget.",
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        releasedSignal = signal;
        onToolEvent?.({
          toolCallId: "active-tool-call",
          toolName: "read_file",
          status: "running",
          summary: "Reading docs/release.md",
        });
        return new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(signal.reason ?? new Error("Released")), {
            once: true,
          });
        });
      },
    },
  });

  const releasedAgent = result.swarmState.agents.find((agent) => agent.id === "budget");
  assert.equal(releasedAgent?.status, "released");
  assert.equal(
    releasedAgent?.releaseReason,
    "The completed pricing review already evaluates the same budget constraint."
  );
  assert.equal(releasedSignal?.aborted, true);
  assert.equal(
    result.swarmState.agents.find((agent) => agent.id === "pricing")?.status,
    "completed"
  );
  assert.equal(
    result.swarmState.messages.find((message) => message.kind === "update")?.content,
    "The pricing review covers both options and fits the stated budget."
  );
  assert.ok(
    events.some(
      (event) =>
        event.type === "swarm_agent_update" &&
        event.agent.id === "budget" &&
        event.agent.status === "released"
    )
  );
  assert.equal(result.text, "Final answer using the completed pricing review.");
  const recorded = telemetry as {
    specialists: Array<{ outcome: string }>;
    usage: { callsMissingUsage: number };
    supervision: { releasesEffective: number; activeSavedCriticalPath: boolean | null };
    tools: { supervisionAbortedMidToolLoop: number };
  };
  assert.equal(recorded.specialists[1]?.outcome, "released_aborted");
  assert.ok(recorded.usage.callsMissingUsage >= 1);
  assert.equal(recorded.supervision.releasesEffective, 1);
  assert.equal(recorded.supervision.activeSavedCriticalPath, true);
  assert.equal(recorded.tools.supervisionAbortedMidToolLoop, 1);
});

test("tools-only supervision gate skips fixed-mode supervision when tools are absent", async (context) => {
  const previousToolsOnly = process.env["SWARM_SUPERVISION_TOOLS_ONLY"];
  process.env["SWARM_SUPERVISION_TOOLS_ONLY"] = "true";
  context.after(() => {
    if (previousToolsOnly === undefined) delete process.env["SWARM_SUPERVISION_TOOLS_ONLY"];
    else process.env["SWARM_SUPERVISION_TOOLS_ONLY"] = previousToolsOnly;
  });

  let secondStarted!: () => void;
  let finishSecond!: (result: { text: string; modelUsed: string; providerUsed: "google" }) => void;
  const secondIsRunning = new Promise<void>((resolve) => (secondStarted = resolve));
  const secondReport = new Promise<{
    text: string;
    modelUsed: string;
    providerUsed: "google";
  }>((resolve) => (finishSecond = resolve));
  let supervisorCalls = 0;
  let specialistCalls = 0;
  let telemetry: unknown;
  const running = runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    plan: {
      mode: "swarm",
      goal: "Compare two views",
      planningFallback: false,
      specialists: [
        { id: "first", name: "First", role: "Reviewer", objective: "Review first." },
        { id: "second", name: "Second", role: "Reviewer", objective: "Review second." },
      ],
    },
    resolveSupervisionMode: () => "active",
    telemetrySink: {
      record: (record) => {
        telemetry = record;
      },
    },
    deps: {
      toolsAvailable: false,
      generateChat: async (params) => {
        if (params.systemInstruction.includes("live swarm supervisor")) {
          supervisorCalls += 1;
          return { text: "{}", modelUsed: "gemini-3.8-flash", providerUsed: "google" };
        }
        if (specialistCalls < 2) {
          specialistCalls += 1;
          if (specialistCalls === 1)
            return { text: "First report.", modelUsed: "gemini-3.8-flash", providerUsed: "google" };
          secondStarted();
          return secondReport;
        }
        return { text: "Final answer.", modelUsed: "gemini-3.8-flash", providerUsed: "google" };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
    },
  });

  await secondIsRunning;
  finishSecond({ text: "Second report.", modelUsed: "gemini-3.8-flash", providerUsed: "google" });
  await running;
  assert.equal(supervisorCalls, 0);
  assert.equal(
    (telemetry as { supervision: { checksQueued: number } }).supervision.checksQueued,
    0
  );
});

test("a settled specialist phase starts synthesis without waiting for supervision", async () => {
  let resolveFirst!: (value: { text: string; modelUsed: string; providerUsed: "google" }) => void;
  let resolveSecond!: (value: { text: string; modelUsed: string; providerUsed: "google" }) => void;
  let resolveSynthesis!: (value: {
    text: string;
    modelUsed: string;
    providerUsed: "google";
  }) => void;
  let supervisorStarted!: () => void;
  let synthesisStarted!: () => void;
  const firstReport = new Promise<{
    text: string;
    modelUsed: string;
    providerUsed: "google";
  }>((resolve) => (resolveFirst = resolve));
  const secondReport = new Promise<{
    text: string;
    modelUsed: string;
    providerUsed: "google";
  }>((resolve) => (resolveSecond = resolve));
  const synthesis = new Promise<{
    text: string;
    modelUsed: string;
    providerUsed: "google";
  }>((resolve) => (resolveSynthesis = resolve));
  const supervisorCallStarted = new Promise<void>((resolve) => (supervisorStarted = resolve));
  const synthesisCallStarted = new Promise<void>((resolve) => (synthesisStarted = resolve));
  let supervisionSignal: AbortSignal | undefined;
  let telemetry: unknown;

  const run = runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    plan: {
      mode: "swarm",
      goal: "Explain two perspectives",
      planningFallback: false,
      specialists: [
        { id: "first", name: "First", role: "Research", objective: "Explain the first view." },
        {
          id: "second",
          name: "Second",
          role: "Analysis",
          objective: "Explain the second view.",
        },
      ],
    },
    resolveSupervisionMode: () => "active",
    telemetrySink: {
      record: (record) => {
        telemetry = record;
      },
    },
    deps: {
      generateChat: async (params) => {
        if (params.systemInstruction.includes("live swarm supervisor")) {
          supervisionSignal = params.signal;
          supervisorStarted();
          return new Promise((_resolve, reject) => {
            params.signal?.addEventListener(
              "abort",
              () => reject(params.signal?.reason ?? new Error("Supervisor aborted")),
              { once: true }
            );
          });
        }
        if (params.systemInstruction.includes("Review your peer specialists")) {
          return {
            text: '{"targetAgentId":"coordinator","message":"No handoff needed."}',
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        synthesisStarted();
        return synthesis;
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
      runAgentSession: async ({ agentId }) => (agentId === "first" ? firstReport : secondReport),
    },
  });

  const providerResult = {
    modelUsed: "gemini-3.8-flash",
    providerUsed: "google" as const,
  };
  resolveFirst({ ...providerResult, text: "First specialist report." });
  await supervisorCallStarted;
  resolveSecond({ ...providerResult, text: "Second specialist report." });
  const synthesisStartedBeforeTimeout = await Promise.race([
    synthesisCallStarted.then(() => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 100)),
  ]);

  assert.equal(synthesisStartedBeforeTimeout, true);
  assert.equal(supervisionSignal?.aborted, true);
  resolveSynthesis({ ...providerResult, text: "Sara's final answer." });
  const result = await run;
  assert.equal(result.text, "Sara's final answer.");
  assert.ok(result.swarmState.agents.every((agent) => agent.status === "completed"));
  const recorded = telemetry as {
    supervision: { checksAbortedOnPhaseClose: number };
    phases: { supervisionBlockingTailMs: number };
  };
  assert.equal(recorded.supervision.checksAbortedOnPhaseClose, 1);
  assert.equal(recorded.phases.supervisionBlockingTailMs, 0);
});

test("a late supervisor decision cannot release a completed specialist or run stale checks", async () => {
  let resolveFirst!: (value: { text: string; modelUsed: string; providerUsed: "google" }) => void;
  let resolveSecond!: (value: { text: string; modelUsed: string; providerUsed: "google" }) => void;
  let resolveSupervisor!: (value: {
    text: string;
    modelUsed: string;
    providerUsed: "google";
  }) => void;
  let supervisorStarted!: () => void;
  const firstReport = new Promise<{
    text: string;
    modelUsed: string;
    providerUsed: "google";
  }>((resolve) => (resolveFirst = resolve));
  const secondReport = new Promise<{
    text: string;
    modelUsed: string;
    providerUsed: "google";
  }>((resolve) => (resolveSecond = resolve));
  const supervisorCallStarted = new Promise<void>((resolve) => (supervisorStarted = resolve));
  let supervisorCalls = 0;

  const run = runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    plan: {
      mode: "swarm",
      goal: "Explain two perspectives",
      planningFallback: false,
      specialists: [
        { id: "first", name: "First", role: "Research", objective: "Explain the first view." },
        {
          id: "second",
          name: "Second",
          role: "Analysis",
          objective: "Explain the second view.",
        },
      ],
    },
    deps: {
      generateChat: async (params) => {
        if (params.systemInstruction.includes("live swarm supervisor")) {
          supervisorCalls += 1;
          supervisorStarted();
          return new Promise((resolve) => (resolveSupervisor = resolve));
        }
        if (params.systemInstruction.includes("Review your peer specialists")) {
          return {
            text: '{"targetAgentId":"coordinator","message":"No handoff needed."}',
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        return {
          text: "Final answer using both completed reports.",
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
      runAgentSession: async ({ agentId }) => (agentId === "first" ? firstReport : secondReport),
    },
  });

  const providerResult = {
    modelUsed: "gemini-3.8-flash",
    providerUsed: "google" as const,
  };
  resolveFirst({ ...providerResult, text: "First specialist report." });
  await supervisorCallStarted;
  resolveSecond({ ...providerResult, text: "Second specialist report." });
  resolveSupervisor({
    ...providerResult,
    text: '{"update":"","releaseAgentId":"second","reason":"The first report covered it."}',
  });

  const result = await run;
  assert.equal(supervisorCalls, 1);
  assert.equal(
    result.swarmState.agents.find((agent) => agent.id === "second")?.status,
    "completed"
  );
  assert.equal(
    result.swarmState.agents.find((agent) => agent.id === "second")?.summary,
    "Second specialist report."
  );
  assert.equal(
    result.swarmState.messages.some((message) => message.kind === "update"),
    false
  );
  assert.equal(result.text, "Final answer using both completed reports.");
});

test("an injected tool-capable session adapter publishes observed tool lifecycle events", async () => {
  const events: ChatProgressEvent[] = [];
  const sessionIds = new Set<string>();
  const result = await runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    onProgress: (event) => events.push(event),
    deps: {
      toolsAvailable: true,
      generateChat: async (params) => {
        if (params.systemInstruction.includes("request coordinator")) {
          return {
            text: JSON.stringify({
              mode: "swarm",
              goal: "Assess a deployment",
              specialists: [
                { id: "security", name: "Security", role: "Security", objective: "Review risks." },
                {
                  id: "reliability",
                  name: "Reliability",
                  role: "SRE",
                  objective: "Review reliability.",
                },
              ],
            }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        if (params.systemInstruction.includes("Round 1 reports")) {
          return {
            text: JSON.stringify({ targetAgentId: "coordinator", message: "Review complete." }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        return {
          text: "Synthesized answer.",
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
      runAgentSession: async ({ agentId, sessionId, onToolEvent, evidenceLedger, slotIndex }) => {
        sessionIds.add(sessionId);
        evidenceLedger.register({
          slotIndex,
          toolName: "read_file",
          capabilityId: "workspace_files",
          sourceLabel: "docs/plan.md",
          excerpt: "Plan evidence",
          status: "ok",
        });
        onToolEvent?.({
          toolCallId: "call-1",
          toolName: "Search",
          status: "running",
          summary: "Searching.",
        });
        onToolEvent?.({
          toolCallId: "call-1",
          toolName: "Search",
          status: "completed",
          summary: "Search completed.",
          resultStatus: "ok",
          coalescedHit: false,
          durationMs: 25,
        });
        return {
          text: `Verified findings for ${agentId}.`,
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
    },
  });

  assert.equal(sessionIds.size, 2);
  assert.equal(result.swarmState.toolsAvailable, true);
  assert.equal(result.swarmState.toolEvents.length, 2);
  assert.ok(result.swarmState.toolEvents.every((event) => event.status === "completed"));
  assert.ok(result.swarmState.toolEvents.every((event) => event.durationMs === 25));
  assert.ok(result.swarmState.agents.every((agent) => agent.toolSummary?.calls === 1));
  const liveToolUpdates = events.filter((event) => event.type === "swarm_tool_update");
  assert.equal(liveToolUpdates.length, 4);
  const terminalUpdates = liveToolUpdates.filter(
    (event) => event.type === "swarm_tool_update" && event.toolEvent.status === "completed"
  );
  assert.equal(terminalUpdates.length, 2);
  assert.deepEqual(
    new Set(
      terminalUpdates.map((event) => event.type === "swarm_tool_update" && event.toolEvent.agentId)
    ),
    new Set(["security", "reliability"])
  );
});

test("tool-session accounting aggregates turns and keeps partial evidence for Sara", async () => {
  let telemetry: unknown;
  let synthesisPrompt = "";
  const result = await runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    plan: {
      mode: "swarm",
      goal: "Inspect a deployment plan",
      planningFallback: false,
      specialists: [
        { id: "partial", name: "Partial", role: "Reader", objective: "Inspect the plan file." },
        { id: "complete", name: "Complete", role: "Reviewer", objective: "Review the release." },
      ],
    },
    resolveSupervisionMode: () => "disabled",
    telemetrySink: {
      record: (record) => {
        telemetry = record;
      },
    },
    deps: {
      generateChat: async (params) => {
        if (params.systemInstruction.includes("adversarial auditor")) {
          return {
            text: JSON.stringify({ verdict: "clean", issues: [] }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
            usage: { inputTokens: 7, outputTokens: 2, totalTokens: 9 },
          };
        }
        synthesisPrompt = params.systemInstruction;
        return {
          text: "Sara's partial-evidence answer.",
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
          usage: { inputTokens: 11, outputTokens: 3, totalTokens: 14 },
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
      runAgentSession: async ({ agentId, onModelCall, evidenceLedger, slotIndex }) => {
        if (agentId === "partial") {
          onModelCall?.({ inputTokens: 10, outputTokens: 4, totalTokens: 14 });
          onModelCall?.({ inputTokens: 20, outputTokens: 6, totalTokens: 26 });
          evidenceLedger.register({
            slotIndex,
            toolName: "read_file",
            capabilityId: "workspace_files",
            status: "ok",
            sourceLabel: "plans/release.md",
            excerpt: "Keep rollback safe.",
          });
          const error = new Error("tool loop stopped after collecting evidence");
          error.name = "AbortError";
          throw error;
        }
        onModelCall?.({ inputTokens: 30, outputTokens: 8, totalTokens: 38 });
        return {
          text: "The release has a rollback plan.",
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
          usage: { inputTokens: 30, outputTokens: 8, totalTokens: 38 },
        };
      },
    },
  });

  assert.equal(result.text, "Sara's partial-evidence answer.");
  assert.match(synthesisPrompt, /\[Partial Evidence From Released\/Timed-Out Specialists\]/);
  assert.match(synthesisPrompt, /Evidence ID: ev_s0_1/);
  assert.match(synthesisPrompt, /Keep rollback safe\./);
  const record = telemetry as {
    totalModelCalls: number;
    usage: { inputTokens: number; outputTokens: number };
    specialists: Array<{ inputTokens: number | null; outputTokens: number | null }>;
  };
  assert.equal(record.totalModelCalls, 5);
  assert.equal(record.usage.inputTokens, 82);
  assert.equal(record.usage.outputTokens, 24);
  assert.equal(record.specialists[0]?.inputTokens, 30);
  assert.equal(record.specialists[0]?.outputTokens, 10);
  assert.equal(record.specialists[1]?.inputTokens, 30);
  assert.equal(record.specialists[1]?.outputTokens, 8);
});

test("an ungrounded tool claim invokes exactly one conditional verifier", async () => {
  const verificationPrompts: string[] = [];
  let telemetry: unknown;
  const privateSentinel = "PRIVATE_LEDGER_SENTINEL";
  const result = await runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    plan: {
      mode: "swarm",
      goal: "Review workspace evidence",
      planningFallback: false,
      specialists: [
        { id: "one", name: "One", role: "Reader", objective: "Read workspace evidence." },
        { id: "two", name: "Two", role: "Reviewer", objective: "Review the conclusion." },
      ],
    },
    resolveSupervisionMode: () => "disabled",
    telemetrySink: {
      record: (record) => {
        telemetry = record;
      },
    },
    deps: {
      generateChat: async (params) => {
        const userMessage = String(params.messages.at(-1)?.content ?? "");
        if (userMessage.includes("ungrounded_evidence_claim")) {
          verificationPrompts.push(userMessage);
          return {
            text: JSON.stringify({ verdict: "clean", issues: [] }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        return {
          text: "Sara synthesized the review.",
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
      runAgentSession: async ({ agentId, evidenceLedger, slotIndex }) => {
        if (agentId === "one") {
          evidenceLedger.register({
            slotIndex,
            capabilityId: "workspace_files",
            toolName: "read_file",
            sourceLabel: `plans/${privateSentinel}.md`,
            excerpt: privateSentinel,
            status: "ok",
          });
        }
        return {
          text: JSON.stringify({
            confidence: "high",
            hasBlockingGap: false,
            axisPosition: null,
            headline: `${agentId} report`,
            conclusion: "The reviewer checked the conclusion.",
            keyPoints: [
              {
                claim: "The claim cites a fabricated runtime ID.",
                basis: agentId === "one" ? "tool_evidence" : "reasoning",
                confidence: "high",
                ...(agentId === "one" ? { evidenceRefs: ["ev_s0_99"] } : {}),
              },
            ],
            assumptions: [],
            gaps: [],
          }),
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
    },
  });

  assert.equal(result.text, "Sara synthesized the review.");
  assert.equal(verificationPrompts.length, 1);
  assert.match(verificationPrompts[0] ?? "", /ungrounded_evidence_claim/);
  const record = telemetry as {
    verification: { triggerReasons: string[] };
    specialists: Array<{ ungroundedEvidenceClaimsDowngraded: number }>;
  };
  assert.deepEqual(record.verification.triggerReasons, ["ungrounded_evidence_claim"]);
  assert.equal(record.specialists[0]?.ungroundedEvidenceClaimsDowngraded, 1);
  assert.equal(JSON.stringify(telemetry).includes(privateSentinel), false);
});

test("conditional verifier prompt escapes angle brackets from specialist findings", async () => {
  const verificationPrompts: string[] = [];
  let telemetry: unknown;
  const scriptSentinel = "<script>alert(1)</script>";
  const result = await runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    plan: {
      mode: "swarm",
      goal: "Audit the release boundary",
      planningFallback: false,
      specialists: [
        { id: "one", name: "One", role: "Reader", objective: "Read release notes." },
        { id: "two", name: "Two", role: "Reviewer", objective: "Review the conclusion." },
      ],
    },
    resolveSupervisionMode: () => "disabled",
    telemetrySink: {
      record: (record) => {
        telemetry = record;
      },
    },
    deps: {
      generateChat: async (params) => {
        const userMessage = String(params.messages.at(-1)?.content ?? "");
        if (userMessage.includes("ungrounded_evidence_claim")) {
          verificationPrompts.push(userMessage);
          return {
            text: JSON.stringify({ verdict: "clean", issues: [] }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        return {
          text: "Sara synthesized the review.",
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
      runAgentSession: async ({ agentId, evidenceLedger, slotIndex }) => {
        if (agentId === "one") {
          evidenceLedger.register({
            slotIndex,
            capabilityId: "workspace_files",
            toolName: "read_file",
            sourceLabel: "release-notes.md",
            excerpt: scriptSentinel,
            status: "ok",
          });
        }
        return {
          text: JSON.stringify({
            confidence: "high",
            hasBlockingGap: false,
            axisPosition: null,
            headline: "One report",
            conclusion: `The claim cites a fabricated runtime ID ${scriptSentinel}.`,
            keyPoints: [
              {
                claim: `The claim cites a fabricated runtime ID ${scriptSentinel}.`,
                basis: "tool_evidence",
                confidence: "high",
                evidenceRefs: ["ev_s0_99"],
              },
            ],
            assumptions: [],
            gaps: [],
          }),
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
    },
  });

  assert.equal(result.text, "Sara synthesized the review.");
  assert.equal(verificationPrompts.length, 1);
  const prompt = verificationPrompts[0] ?? "";
  assert.match(prompt, /ungrounded_evidence_claim/);
  assert.ok(
    prompt.includes("&lt;script&gt;alert(1)&lt;/script&gt;"),
    "verification prompt must HTML-escape angle brackets from specialist findings"
  );
  assert.ok(
    !prompt.includes("<script>"),
    "verification prompt must not contain raw angle brackets"
  );
});

test("released or timed-out partial evidence stays whole and below the synthesis cap", async () => {
  let synthesisPrompt = "";
  const completedReport = JSON.stringify({
    confidence: "high",
    hasBlockingGap: false,
    axisPosition: null,
    headline: "Completed specialist finding",
    conclusion: "The completed review remains available to Sara.",
    keyPoints: [
      { claim: "A completed result is present.", basis: "reasoning", confidence: "high" },
    ],
    assumptions: [],
    gaps: [],
  });
  await runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    plan: {
      mode: "swarm",
      goal: "Keep partial workspace findings bounded",
      planningFallback: false,
      specialists: [
        { id: "complete", name: "Complete", role: "Reader", objective: "Read the plan." },
        { id: "stopped", name: "Stopped", role: "Auditor", objective: "Inspect adjacent files." },
      ],
    },
    resolveSupervisionMode: () => "disabled",
    deps: {
      generateChat: async (params) => {
        if (params.systemInstruction.includes("Return only JSON matching")) {
          return {
            text: JSON.stringify({ verdict: "clean", issues: [] }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        synthesisPrompt = params.systemInstruction;
        return {
          text: "Bounded synthesis.",
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
      runAgentSession: async ({ agentId, evidenceLedger, slotIndex }) => {
        if (agentId === "complete") {
          return {
            text: completedReport,
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        evidenceLedger.register({
          slotIndex,
          capabilityId: "workspace_files",
          toolName: "read_file",
          sourceLabel: "plans/large.md",
          excerpt: "A".repeat(2_300),
          status: "ok",
        });
        evidenceLedger.register({
          slotIndex,
          capabilityId: "workspace_files",
          toolName: "read_file",
          sourceLabel: "plans/next.md",
          excerpt: "B".repeat(2_300),
          status: "ok",
        });
        const error = new Error("specialist stopped after partial reads");
        error.name = "AbortError";
        throw error;
      },
    },
  });

  const partialSection =
    synthesisPrompt
      .split("[Partial Evidence From Released/Timed-Out Specialists]")[1]
      ?.split("</multi_agent_swarm_dossier>")[0] ?? "";
  assert.ok(partialSection.length > 0);
  assert.ok(
    partialSection.length + "[Partial Evidence From Released/Timed-Out Specialists]".length <= 4_000
  );
  assert.match(synthesisPrompt, /Completed specialist finding/);
  assert.match(partialSection, /ev_s1_1/);
  assert.doesNotMatch(partialSection, /ev_s1_2/);
});

test("one bounded verifier audits a real structured conflict and Sara receives its issue", async () => {
  const events: ChatProgressEvent[] = [];
  const records: import("./swarmTelemetry.js").SwarmRunTelemetry[] = [];
  let verifierCalls = 0;
  let specialistResponses = 0;
  let synthesisPrompt = "";
  const sentinel = "private-audit-detail";
  const axis = {
    axisId: "deployment_timing",
    question: "When should deployment happen?",
    allowedPositions: ["now", "later"],
  };
  const result = await runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    plan: {
      mode: "swarm",
      goal: "Choose deployment timing",
      decisionAxis: axis,
      planningFallback: false,
      specialists: [
        {
          id: "a",
          name: "Release Analyst",
          role: "Release",
          objective: "Assess release readiness.",
          decisionAxis: axis,
        },
        {
          id: "b",
          name: "Risk Analyst",
          role: "Risk",
          objective: "Assess release risk.",
          decisionAxis: axis,
        },
      ],
    },
    resolveSupervisionMode: () => "disabled",
    telemetrySink: {
      record: (record) => {
        records.push(record);
      },
    },
    onProgress: (event) => events.push(event),
    deps: {
      generateChat: async (params) => {
        if (params.maxOutputTokens === 700) {
          verifierCalls += 1;
          return {
            text: JSON.stringify({
              verdict: "issues_found",
              issues: [
                {
                  kind: "contradiction",
                  summary: "The timing recommendations conflict.",
                  affectedSlots: [0, 1],
                  guidanceForSara: sentinel,
                },
              ],
            }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
            usage: { inputTokens: 25, outputTokens: 30, totalTokens: 55 },
          };
        }
        if (params.systemInstruction.includes("<multi_agent_swarm_dossier>")) {
          synthesisPrompt = params.systemInstruction;
          return {
            text: "Recommend staged deployment.",
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        const position = specialistResponses++ === 0 ? "now" : "later";
        return {
          text: JSON.stringify({
            confidence: "high",
            hasBlockingGap: false,
            axisPosition: { axisId: axis.axisId, position },
            headline: `Assess ${position}`,
            conclusion: `Deployment should happen ${position}.`,
            keyPoints: [{ claim: `Timing ${position}`, basis: "reasoning", confidence: "high" }],
            assumptions: [],
            gaps: [],
          }),
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
    },
  });

  assert.equal(verifierCalls, 1);
  assert.match(synthesisPrompt, /The timing recommendations conflict/);
  assert.match(synthesisPrompt, new RegExp(sentinel));
  assert.equal(result.text, "Recommend staged deployment.");
  assert.equal(
    result.swarmState.messages.filter((message) => message.kind === "verification").length,
    1
  );
  assert.equal(records[0]?.verification.outcome, "issues_found");
  assert.equal(records[0]?.verification.issuesCount, 1);
  // One audit with issues drives one correction pass; TTFT is set by the run owner.
  assert.equal(records[0]?.verifierReworkRounds, 1);
  assert.equal(typeof records[0]?.ttftMs, "number");
  assert.ok(records[0]!.ttftMs! >= 0);
  assert.deepEqual(records[0]?.handoffCompleteness, {
    total: 0,
    valid: 0,
    repaired: 0,
    rejected: 0,
  });
  assert.equal(JSON.stringify(records[0]).includes(sentinel), false);
  assert.ok(
    events.some((event) => event.type === "swarm_message" && event.message.kind === "verification")
  );
  assert.ok(
    events.some(
      (event) => event.type === "status" && event.summary === "Cross-checking findings for gaps"
    )
  );
  assert.ok(events.some((event) => event.type === "swarm_phase" && event.phase === "verifying"));
  assert.ok(
    events.some((event) => event.type === "status" && event.summary === "Launching 2 specialists")
  );
  assert.ok(
    events.some(
      (event) =>
        event.type === "activity" &&
        event.kind === "agent" &&
        event.summary === "Release Analyst: Assess release readiness."
    )
  );
  assert.ok(
    events.some(
      (event) => event.type === "status" && event.summary === "Bringing findings together"
    )
  );
});

test("verifier provider failure fails open to Sara synthesis", async () => {
  let synthesisStarted = false;
  let specialistResponses = 0;
  const result = await runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    plan: {
      mode: "swarm",
      goal: "Assess release readiness",
      decisionAxis: { axisId: "release", question: "Release?", allowedPositions: ["now", "later"] },
      planningFallback: false,
      specialists: [
        {
          id: "a",
          name: "A",
          role: "Release",
          objective: "Assess A.",
          decisionAxis: {
            axisId: "release",
            question: "Release?",
            allowedPositions: ["now", "later"],
          },
        },
        {
          id: "b",
          name: "B",
          role: "Risk",
          objective: "Assess B.",
          decisionAxis: {
            axisId: "release",
            question: "Release?",
            allowedPositions: ["now", "later"],
          },
        },
      ],
    },
    resolveSupervisionMode: () => "disabled",
    deps: {
      generateChat: async (params) => {
        if (params.maxOutputTokens === 700) throw new Error("Verifier unavailable");
        if (params.systemInstruction.includes("<multi_agent_swarm_dossier>")) {
          synthesisStarted = true;
          return {
            text: "Partial but useful answer.",
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        const position = specialistResponses++ === 0 ? "now" : "later";
        return {
          text: JSON.stringify({
            confidence: "high",
            hasBlockingGap: false,
            axisPosition: { axisId: "release", position },
            headline: "Finding",
            conclusion: "Conclusion",
            keyPoints: [],
            assumptions: [],
            gaps: [],
          }),
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
    },
  });
  assert.equal(synthesisStarted, true);
  assert.equal(result.text, "Partial but useful answer.");
});

test("verifier timeout aborts its provider call and still reaches synthesis", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  let verifierSignal: AbortSignal | undefined;
  let verifierStarted!: () => void;
  const started = new Promise<void>((resolve) => (verifierStarted = resolve));
  const telemetry: import("./swarmTelemetry.js").SwarmRunTelemetry[] = [];
  const resultPromise = runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    budgetClock: new SwarmBudgetClock(() => now, 90_000, 25_000, now),
    resolveSupervisionMode: () => "disabled",
    telemetrySink: {
      record: (record) => {
        telemetry.push(record);
      },
    },
    plan: {
      mode: "swarm",
      goal: "Assess the recommendation",
      planningFallback: false,
      specialists: [
        { id: "a", name: "Analyst A", role: "Analysis", objective: "Assess A." },
        { id: "b", name: "Analyst B", role: "Analysis", objective: "Assess B." },
      ],
    },
    deps: {
      generateChat: async (params) => {
        if (params.maxOutputTokens === 700) {
          verifierSignal = params.signal;
          verifierStarted();
          return new Promise(() => undefined);
        }
        return {
          text: "Sara's partial answer.",
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
      runAgentSession: async () => ({
        text: JSON.stringify({
          confidence: "low",
          hasBlockingGap: false,
          axisPosition: null,
          headline: "Uncertain finding",
          conclusion: "A key detail needs verification.",
          keyPoints: [],
          assumptions: [],
          gaps: [],
        }),
        modelUsed: "gemini-3.8-flash",
        providerUsed: "google",
      }),
    },
  });

  await started;
  context.mock.timers.tick(15_000);
  now = 15_000;
  const result = await resultPromise;
  assert.equal(verifierSignal?.aborted, true);
  assert.equal(result.text, "Sara's partial answer.");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(telemetry[0]?.verification.outcome, "timed_out");
});

test("runAgentSwarmOrchestration marks a specialist with an empty report as failed", async () => {
  const result = await runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    deps: {
      generateChat: async (params) => {
        if (params.systemInstruction.includes("request coordinator")) {
          return {
            text: JSON.stringify({
              goal: "Explain consensus",
              specialists: [
                { id: "a", name: "Architect", role: "Protocols", objective: "Explain Raft." },
                { id: "b", name: "Auditor", role: "Risks", objective: "Audit Raft." },
              ],
            }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        if (params.systemInstruction.includes("Your sole responsibility: Explain Raft.")) {
          return { text: "  \n", modelUsed: "gemini-3.8-flash", providerUsed: "google" };
        }
        return {
          text: "Specialist findings.",
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
    },
  });

  assert.equal(result.swarmState.agents.find((agent) => agent.id === "a")?.status, "failed");
  assert.equal(
    result.swarmState.agents.find((agent) => agent.id === "a")?.summary,
    "Specialist returned an empty report."
  );
  assert.equal(result.swarmState.agents.find((agent) => agent.id === "b")?.status, "completed");
  assert.equal(result.swarmState.messages.filter((message) => message.round === 1).length, 1);
  assert.match(
    result.swarmState.messages[0]?.content ?? "",
    /### Headline\s+Specialist findings\./
  );
});

test("runAgentSwarmOrchestration identifies when coordinator planning falls back to default specialists", async () => {
  const events: ChatProgressEvent[] = [];
  const result = await runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    onProgress: (event) => events.push(event),
    deps: {
      generateChat: async (params) => {
        if (params.systemInstruction.includes("request coordinator")) {
          throw new Error("Coordinator unavailable");
        }
        if (params.systemInstruction.includes("Round 1 reports")) {
          return {
            text: JSON.stringify({
              targetAgentId: "domain-architect",
              message: "Review completed.",
            }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        return {
          text: "Specialist findings.",
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
    },
  });

  assert.equal(result.swarmState.planningFallback, true);
  assert.ok(
    result.thoughtDetails.includes(
      "Coordinator planning failed validation; used the built-in specialist plan."
    )
  );
  const plannedEvent = events.filter((event) => event.type === "swarm_started").pop();
  assert.equal(
    plannedEvent?.type === "swarm_started" ? plannedEvent.planningFallback : false,
    true
  );
});

test("runAgentSwarmOrchestration emits a terminal failed phase when all specialists fail", async () => {
  const events: ChatProgressEvent[] = [];
  await assert.rejects(
    runAgentSwarmOrchestration({
      payload: makeRequest({ swarmMode: "swarm" }),
      baseParams: { modelId: "gemini-3.8-flash" },
      systemInstruction: "You are Sara.",
      onProgress: (event) => events.push(event),
      deps: {
        generateChat: async (params) => {
          if (params.systemInstruction.includes("request coordinator")) {
            return {
              text: JSON.stringify({
                mode: "swarm",
                goal: "Explain consensus",
                specialists: [
                  { id: "a", name: "Architect", role: "Protocols", objective: "Explain Raft." },
                  { id: "b", name: "Auditor", role: "Risks", objective: "Audit Raft." },
                ],
              }),
              modelUsed: "gemini-3.8-flash",
              providerUsed: "google",
            };
          }
          throw new Error("Provider failed");
        },
        generateChatStream: async () => {
          throw new Error("Streaming is not expected in this test.");
        },
      },
    })
  );
  assert.ok(events.some((event) => event.type === "swarm_phase" && event.phase === "failed"));
});

test("cancelling an active specialist marks it cancelled and ends the swarm without synthesis", async () => {
  const controller = new AbortController();
  const events: ChatProgressEvent[] = [];
  await assert.rejects(
    runAgentSwarmOrchestration({
      payload: makeRequest({ swarmMode: "swarm" }),
      baseParams: { modelId: "gemini-3.8-flash", signal: controller.signal },
      systemInstruction: "You are Sara.",
      onProgress: (event) => events.push(event),
      deps: {
        generateChat: async (params) => {
          if (params.systemInstruction.includes("request coordinator")) {
            return {
              text: JSON.stringify({
                mode: "swarm",
                goal: "Review an incident",
                specialists: [
                  { id: "a", name: "Analyst A", role: "Analysis", objective: "Find causes." },
                  { id: "b", name: "Analyst B", role: "Analysis", objective: "Find impact." },
                ],
              }),
              modelUsed: "gemini-3.8-flash",
              providerUsed: "google",
            };
          }
          throw new Error("Synthesis must not run after cancellation.");
        },
        generateChatStream: async () => {
          throw new Error("Streaming is not expected in this test.");
        },
        runAgentSession: async () => {
          controller.abort();
          const error = new Error("cancelled");
          error.name = "AbortError";
          throw error;
        },
      },
    }),
    /cancelled/i
  );
  assert.ok(
    events.some(
      (event) => event.type === "swarm_agent_update" && event.agent.status === "cancelled"
    )
  );
  assert.ok(events.some((event) => event.type === "swarm_phase" && event.phase === "cancelled"));
  assert.ok(
    !events.some((event) => event.type === "swarm_phase" && event.phase === "synthesizing")
  );
});

test("shadow supervision is invisible and telemetry excludes user and model text", async () => {
  let resolveSecond!: (value: {
    text: string;
    modelUsed: string;
    providerUsed: "google";
    usage: { inputTokens: number; outputTokens: number; totalTokens: number };
  }) => void;
  const second = new Promise<{
    text: string;
    modelUsed: string;
    providerUsed: "google";
    usage: { inputTokens: number; outputTokens: number; totalTokens: number };
  }>((resolve) => (resolveSecond = resolve));
  const events: ChatProgressEvent[] = [];
  const sentinel = "PRIVATE-SWARM-SENTINEL";
  let record: unknown;
  const run = runAgentSwarmOrchestration({
    payload: makeRequest({ messages: [{ role: "user", content: `Question ${sentinel}` }] }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "Sara",
    plan: {
      mode: "swarm",
      goal: "Evaluate two bounded perspectives",
      planningFallback: false,
      specialists: [
        { id: "first", name: "First", role: "Research", objective: "First area." },
        { id: "second", name: "Second", role: "Analysis", objective: "Second area." },
      ],
    },
    resolveSupervisionMode: () => "shadow",
    telemetrySink: {
      record: (value) => {
        record = value;
      },
    },
    onProgress: (event) => events.push(event),
    deps: {
      generateChat: async (params) => {
        if (params.systemInstruction.includes("live swarm supervisor")) {
          return {
            text: JSON.stringify({
              update: `leak ${sentinel}`,
              releaseAgentId: "second",
              reason: `covered ${sentinel}`,
            }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
            usage: { inputTokens: 20, outputTokens: 10, totalTokens: 30 },
          };
        }
        if (params.systemInstruction.includes("Review your peer specialists")) {
          return {
            text: '{"targetAgentId":"coordinator","message":"Review complete."}',
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        return {
          text: `Final response ${sentinel}`,
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
      runAgentSession: async ({ agentId }) =>
        agentId === "first"
          ? {
              text: `First findings ${sentinel}`,
              modelUsed: "gemini-3.8-flash",
              providerUsed: "google",
              usage: { inputTokens: 15, outputTokens: 10, totalTokens: 25 },
            }
          : second,
    },
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  resolveSecond({
    text: `Second findings ${sentinel}`,
    modelUsed: "gemini-3.8-flash",
    providerUsed: "google",
    usage: { inputTokens: 15, outputTokens: 20, totalTokens: 35 },
  });
  const result = await run;
  const telemetryJson = JSON.stringify(record);
  assert.equal(
    result.swarmState.agents.every((agent) => agent.status === "completed"),
    true
  );
  assert.equal(
    events.some(
      (event) =>
        event.type === "swarm_message" &&
        event.message.from === "coordinator" &&
        event.message.kind === "update"
    ),
    false
  );
  assert.equal(telemetryJson.includes(sentinel), false);
  assert.equal(telemetryJson.includes("covered"), false);
  const value = record as {
    supervisionMode: string;
    supervision: { counterfactualCriticalPathSavedMs: number | null };
    specialists: Array<{
      shadowCounterfactual: {
        postDecisionElapsedMs: number;
        estimatedOutputTokensSaved: number | null;
        estimateBasis: string;
      } | null;
    }>;
  };
  assert.equal(value.supervisionMode, "shadow");
  assert.ok((value.specialists[1]?.shadowCounterfactual?.postDecisionElapsedMs ?? 0) > 0);
  assert.equal(
    value.specialists[1]?.shadowCounterfactual?.estimateBasis,
    "total_duration_fallback"
  );
  assert.ok((value.specialists[1]?.shadowCounterfactual?.estimatedOutputTokensSaved ?? 0) > 0);
  assert.equal(typeof value.supervision.counterfactualCriticalPathSavedMs, "number");
});

test("telemetry sink sync and async failures never fail the response", async () => {
  for (const telemetrySink of [
    {
      record: () => {
        throw new Error("sync sink failure");
      },
    },
    {
      record: async () => {
        throw new Error("async sink failure");
      },
    },
  ]) {
    const result = await runAgentSwarmOrchestration({
      payload: makeRequest({ swarmMode: "swarm" }),
      baseParams: { modelId: "gemini-3.8-flash" },
      systemInstruction: "Sara",
      plan: {
        mode: "swarm",
        goal: "Two lenses",
        planningFallback: false,
        specialists: [
          { id: "a", name: "A", role: "One", objective: "First." },
          { id: "b", name: "B", role: "Two", objective: "Second." },
        ],
      },
      resolveSupervisionMode: () => "disabled",
      telemetrySink,
      deps: {
        generateChat: async (params) => {
          if (params.systemInstruction.includes("live swarm supervisor"))
            throw new Error("Disabled supervision should not run.");
          if (params.systemInstruction.includes("Review your peer specialists"))
            return {
              text: '{"targetAgentId":"coordinator","message":"Reviewed."}',
              modelUsed: "gemini-3.8-flash",
              providerUsed: "google",
            };
          return { text: "Final answer.", modelUsed: "gemini-3.8-flash", providerUsed: "google" };
        },
        generateChatStream: async () => {
          throw new Error("Streaming is not expected in this test.");
        },
        runAgentSession: async ({ agentId }) => ({
          text: `Report ${agentId}`,
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        }),
      },
    });
    assert.equal(result.text, "Final answer.");
  }
});

test("structured specialist results reach Sara as formatted findings and retain only parse enums in telemetry", async () => {
  const events: ChatProgressEvent[] = [];
  let verifierInput = "";
  let synthesisInstruction = "";
  let telemetry: unknown;
  const result = await runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "Sara",
    plan: {
      mode: "swarm",
      goal: "Choose a migration approach",
      planningFallback: false,
      decisionAxis: {
        axisId: "migration_timing",
        question: "When should the migration happen?",
        allowedPositions: ["now", "staged", "defer"],
      },
      specialists: [
        {
          id: "reliability",
          name: "Reliability analyst",
          role: "Reliability",
          objective: "Assess rollout risk.",
          doNotCover: ["migration cost, owned by Cost analyst"],
          decisionAxis: {
            axisId: "migration_timing",
            question: "When should the migration happen?",
            allowedPositions: ["now", "staged", "defer"],
          },
        },
        {
          id: "cost",
          name: "Cost analyst",
          role: "Cost",
          objective: "Assess migration cost.",
          doNotCover: ["rollout risk, owned by Reliability analyst"],
          decisionAxis: {
            axisId: "migration_timing",
            question: "When should the migration happen?",
            allowedPositions: ["now", "staged", "defer"],
          },
        },
      ],
    },
    resolveSupervisionMode: () => "disabled",
    telemetrySink: {
      record: (record) => {
        telemetry = record;
      },
    },
    onProgress: (event) => events.push(event),
    deps: {
      generateChat: async (params) => {
        if (params.maxOutputTokens === 700) {
          verifierInput = params.messages.map((message) => message.content).join("\n");
          return {
            text: '{"verdict":"clean","issues":[]}',
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        synthesisInstruction = params.systemInstruction;
        return {
          text: "Recommend a staged rollout.",
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
      runAgentSession: async ({ agentId, params }) => {
        assert.ok(params.systemInstruction.includes("Do not cover these sibling assignments:"));
        assert.ok(params.systemInstruction.includes("Decision axis:"));
        return {
          text: JSON.stringify({
            confidence: "high",
            hasBlockingGap: false,
            axisPosition: {
              axisId: "migration_timing",
              position: agentId === "cost" ? "defer" : "staged",
            },
            headline: `${agentId} supports a staged rollout.`,
            conclusion: "A staged rollout limits operational risk.",
            keyPoints: [
              { claim: "The change can be rolled back.", basis: "reasoning", confidence: "high" },
            ],
            assumptions: ["Monitoring is available."],
            gaps: [],
          }),
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
          usage: { inputTokens: 5, outputTokens: 12, totalTokens: 17 },
        };
      },
    },
  });

  assert.ok(
    result.swarmState.agents.every((agent) => agent.specialistResult?.parseStatus === "strict_json")
  );
  assert.deepEqual(
    result.swarmState.agents.map((agent) => agent.specialistResult?.axisPosition?.position),
    ["staged", "defer"]
  );
  assert.match(verifierInput, /### Headline/);
  assert.equal(
    events.some((event) => event.type === "swarm_message" && event.message.kind === "verification"),
    false
  );
  assert.match(synthesisInstruction, /### Claims/);
  assert.match(synthesisInstruction, /reasoning \| high/);
  assert.doesNotMatch(synthesisInstruction, /"confidence"\s*:/);
  const record = telemetry as { specialists: Array<{ parseStatus: string | null }> };
  assert.deepEqual(
    record.specialists.map((specialist) => specialist.parseStatus),
    ["strict_json", "strict_json"]
  );
});

test("tool telemetry is aggregated, privacy-safe, and counts supervision aborts inside tool work", async () => {
  let telemetry: unknown;
  const sentinelValues = [
    "directory-private-sentinel",
    "filename-private-sentinel",
    "content-private-sentinel",
    "query-private-sentinel",
  ];
  const runResult = await runAgentSwarmOrchestration({
    payload: makeRequest({ swarmMode: "swarm" }),
    baseParams: { modelId: "gemini-3.8-flash" },
    systemInstruction: "You are Sara.",
    workspaceManifest: "file\t120\tfilename-private-sentinel.md",
    plan: {
      mode: "swarm",
      goal: "Check a workspace fixture",
      planningFallback: false,
      specialists: [
        { id: "mixed", name: "Workspace reviewer", role: "Reader", objective: "Inspect files." },
        { id: "loop", name: "Tool runner", role: "Reader", objective: "Check one file." },
      ],
    },
    resolveSupervisionMode: () => "active",
    telemetrySink: {
      record: (record) => {
        telemetry = record;
      },
    },
    deps: {
      toolsAvailable: true,
      generateChat: async (params) => {
        if (params.systemInstruction.includes("live swarm supervisor")) {
          return {
            text: JSON.stringify({
              update: "The completed workspace review covers the remaining check.",
              releaseAgentId: "loop",
              reason: "The review already covered this assignment.",
            }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        if (params.systemInstruction.includes("adversarial auditor")) {
          return {
            text: JSON.stringify({ verdict: "clean", issues: [] }),
            modelUsed: "gemini-3.8-flash",
            providerUsed: "google",
          };
        }
        return {
          text: "Final answer.",
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
      generateChatStream: async () => {
        throw new Error("Streaming is not expected in this test.");
      },
      runAgentSession: async ({
        agentId,
        slotIndex,
        signal,
        evidenceLedger,
        onToolEvent,
        onWrapUp,
      }) => {
        if (agentId === "loop") {
          onToolEvent?.({
            toolCallId: "active-loop-call",
            toolName: "read_file",
            status: "running",
            summary: "Reading docs/plan.md",
          });
          return new Promise((_resolve, reject) => {
            signal?.addEventListener(
              "abort",
              () => {
                evidenceLedger.register({
                  slotIndex,
                  toolName: "read_file",
                  capabilityId: "workspace_files",
                  sourceLabel: sentinelValues[1]!,
                  excerpt: sentinelValues[2]!,
                  status: "aborted",
                });
                onToolEvent?.({
                  toolCallId: "active-loop-call",
                  toolName: "read_file",
                  status: "failed",
                  summary: "Workspace lookup stopped",
                  resultStatus: "aborted",
                  coalescedHit: false,
                  durationMs: 9,
                });
                reject(signal.reason ?? new Error("Released"));
              },
              { once: true }
            );
          });
        }

        const calls = [
          { status: "ok" as const, coalescedHit: false, durationMs: 10 },
          { status: "empty" as const, coalescedHit: false, durationMs: 20 },
          { status: "ok" as const, coalescedHit: true, durationMs: 3 },
          { status: "failed" as const, coalescedHit: false, durationMs: 30 },
        ];
        calls.forEach((call, index) => {
          const toolCallId = `mixed-call-${index}`;
          onToolEvent?.({
            toolCallId,
            toolName: index === 1 ? "search_files" : "read_file",
            status: "running",
            summary: index === 1 ? "Searching workspace" : "Reading docs/plan.md",
          });
          evidenceLedger.register({
            slotIndex,
            toolName: index === 1 ? "search_files" : "read_file",
            capabilityId: "workspace_files",
            sourceLabel: `${sentinelValues[0]}/${sentinelValues[1]}`,
            excerpt: sentinelValues[2]!,
            status: call.status,
          });
          onToolEvent?.({
            toolCallId,
            toolName: index === 1 ? "search_files" : "read_file",
            status: call.status === "failed" ? "failed" : "completed",
            summary: call.status === "ok" ? "Workspace lookup completed" : "Workspace lookup ended",
            resultStatus: call.status,
            coalescedHit: call.coalescedHit,
            durationMs: call.durationMs,
          });
        });
        onWrapUp?.("call_limit");
        return {
          text: JSON.stringify({
            confidence: "high",
            hasBlockingGap: false,
            axisPosition: null,
            headline: "Reviewed workspace evidence.",
            conclusion: "One unsupported claim was safely downgraded.",
            keyPoints: [
              {
                claim: "This fixture claim is ungrounded.",
                basis: "tool_evidence",
                evidenceRefs: ["ev_s8_1"],
                confidence: "high",
              },
            ],
            assumptions: [],
            gaps: [],
          }),
          modelUsed: "gemini-3.8-flash",
          providerUsed: "google",
        };
      },
    },
  });

  const record = telemetry as {
    tools: Record<string, unknown>;
    specialists: Array<{ ungroundedEvidenceClaimsDowngraded: number }>;
  };
  assert.deepEqual(record.tools, {
    available: true,
    workspaceFileCountBucket: "1-5",
    callsAttempted: 5,
    callsSucceeded: 2,
    callsEmpty: 1,
    callsFailed: 1,
    callsAborted: 1,
    coalescedHits: 1,
    forcedWrapUpSlots: 1,
    ungroundedClaimsDowngraded: 1,
    supervisionAbortedMidToolLoop: 1,
    toolElapsedTotalMs: 69,
  });
  assert.equal(record.specialists[0]?.ungroundedEvidenceClaimsDowngraded, 1);
  const serializedTelemetry = JSON.stringify(telemetry);
  for (const sentinel of sentinelValues)
    assert.doesNotMatch(serializedTelemetry, new RegExp(sentinel));
  assert.equal(runResult.swarmState.toolEvents.length, 5);
  assert.equal(
    runResult.swarmState.toolEvents.filter((event) => event.status === "completed").length,
    3
  );
  assert.equal(
    runResult.swarmState.toolEvents.filter((event) => event.status === "failed").length,
    2
  );
  assert.equal(
    runResult.swarmState.toolEvents.some((event) => event.status === "running"),
    false
  );
  assert.equal(runResult.swarmState.agents[0]?.toolSummary?.calls, 4);
});

test("resolveAgentSwarmRoute defers explicit todowrite/invoke_subagent/run_workflow prompts in auto mode to unified tools", async () => {
  let plannerCalls = 0;
  const deps: SwarmLlmDeps = {
    generateChat: async () => {
      plannerCalls += 1;
      return {
        text: JSON.stringify({
          mode: "swarm",
          goal: "Should not run",
          decisionAxis: null,
          specialists: [
            {
              id: "a",
              name: "A",
              role: "A",
              objective: "A",
              doNotCover: [],
              allowedCapabilities: [],
            },
            {
              id: "b",
              name: "B",
              role: "B",
              objective: "B",
              doNotCover: [],
              allowedCapabilities: [],
            },
          ],
        }),
        modelUsed: "gemini-3.8-flash",
        providerUsed: "google",
      };
    },
    generateChatStream: async () => {
      throw new Error("Streaming is not expected.");
    },
  };

  const unifiedRoute = await resolveAgentSwarmRoute({
    payload: makeRequest({
      swarmMode: "auto",
      messages: [
        {
          role: "user",
          content:
            "Use todowrite to track a 3-step plan, then run 2 parallel subagents via invoke_subagent (not the legacy swarm).",
        },
      ],
    }),
    baseParams: { modelId: "gemini-3.8-flash" },
    deps,
  });
  assert.equal(unifiedRoute.mode, "direct");
  assert.equal(plannerCalls, 0);

  const slashSwarmRoute = await resolveAgentSwarmRoute({
    payload: makeRequest({
      swarmMode: "auto",
      messages: [{ role: "user", content: "/swarm Compare queues" }],
    }),
    baseParams: { modelId: "gemini-3.8-flash" },
    deps,
  });
  assert.equal(slashSwarmRoute.mode, "swarm");
});

test("resolveAgentSwarmRoute returns direct in plan mode and retries without responseFormat when JSON mode is unsupported", async () => {
  let plannerCalls = 0;
  const deps: SwarmLlmDeps = {
    generateChat: async (params) => {
      plannerCalls += 1;
      if (params.responseFormat === "json") {
        throw new Error("response_format is unsupported for this model");
      }
      return {
        text: [
          "```json",
          JSON.stringify({
            mode: "swarm",
            goal: "Audit architecture and edge cases",
            decisionAxis: null,
            specialists: [
              {
                id: "architect",
                name: "Architect",
                role: "System structure",
                objective: "Map core components",
                doNotCover: ["edge cases"],
              },
              {
                id: "auditor",
                name: "Auditor",
                role: "Risk review",
                objective: "Check edge cases and failure modes",
                doNotCover: ["system structure"],
              },
            ],
          }),
          "```",
        ].join("\n"),
        modelUsed: "gemini-3.8-flash",
        providerUsed: "google",
      };
    },
    generateChatStream: async () => {
      throw new Error("Streaming is not expected.");
    },
  };

  const planRoute = await resolveAgentSwarmRoute({
    payload: makeRequest({
      swarmMode: "plan",
      messages: [{ role: "user", content: "Plan a refactor of the auth module" }],
    }),
    baseParams: { modelId: "gemini-3.8-flash" },
    deps,
  });
  assert.equal(planRoute.mode, "direct");
  assert.equal(plannerCalls, 0);

  const swarmRoute = await resolveAgentSwarmRoute({
    payload: makeRequest({
      swarmMode: "swarm",
      messages: [{ role: "user", content: "Compare queueing architectures" }],
    }),
    baseParams: { modelId: "gemini-3.8-flash" },
    deps,
  });
  assert.equal(swarmRoute.mode, "swarm");
  if (swarmRoute.mode === "swarm") {
    assert.equal(swarmRoute.planningFallback, false);
    assert.equal(swarmRoute.specialists.length, 2);
  }
  assert.equal(plannerCalls, 2);
});
