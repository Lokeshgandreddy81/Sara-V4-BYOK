import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSubagentToolCoordinator } from "./subagentExecutor.js";
import {
  createSpecialistBudget,
  thinkingRoomTokens,
  withThinkingRoom,
} from "./specialistBudget.js";
import { runProviderToolLoop } from "./providerToolLoop.js";

test("one slot and ten tokens admit only A across queued, new and legacy calls", async () => {
  const dir = await mkdtemp(join(tmpdir(), "sara-budget-"));
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const coordinator = createSubagentToolCoordinator({
    conversationId: "budget",
    apiKey: "fixture",
    upstreamModelId: "claude-sonnet-4-5",
    sandboxBaseDir: dir,
    parentWorkspaceDir: join(dir, "workspace"),
    baseSubagentTools: [],
    maxRunTokens: 10,
    maxConcurrentSubagents: 1,
    runToolLoop: async ({ maxTokens }) => {
      calls++;
      assert.equal(maxTokens, 10);
      await blocked;
      return { finalText: "Done.", usage: { inputTokens: 5, outputTokens: 5, totalTokens: 10 } };
    },
    executeSandboxTool: async () => ({ content: "" }),
  });
  try {
    for (const Role of ["A", "B"])
      await coordinator.executeTool("invoke_subagent", {
        Role,
        Prompt: "Read the supplied context.",
      });
    assert.deepEqual(
      coordinator.listDirectRecords().map((r) => r.status),
      ["running", "queued"]
    );
    assert.deepEqual(
      coordinator.getSwarmStateSnapshot()?.agents.map((r) => r.status),
      ["running", "queued"]
    );
    release();
    for (let i = 0; i < 100 && coordinator.hasActiveSubagents(); i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(
      coordinator.listDirectRecords().map((r) => r.status),
      ["completed", "failed"]
    );
    assert.equal(
      (await coordinator.executeTool("invoke_subagent", { Role: "C", Prompt: "Check." })).isError,
      true
    );
    assert.equal(
      (await coordinator.executeTool("Subagent", { role: "D", prompt: "Check." })).isError,
      true
    );
    assert.equal(calls, 1);
    assert.equal(coordinator.getBudgetSnapshot().tokensUsed, 10);
  } finally {
    release();
    await coordinator.dispose();
    await rm(dir, { recursive: true, force: true });
  }
});

test("a model gets more room the deeper the user wants it to think", () => {
  const claude = { modelId: "claude-sonnet-5.5", providerId: "anthropic" as const };
  const rooms = ([undefined, "Medium", "High", "Max"] as const).map(
    (effort) => withThinkingRoom(claude, 4_000, effort) - 4_000
  );
  assert.equal(rooms[0], rooms[1]);
  assert.ok(rooms[1]! < rooms[2]! && rooms[2]! < rooms[3]!);
  // OpenRouter refuses a request that the account's credit could not cover.
  assert.equal(thinkingRoomTokens("Max", "openrouter"), thinkingRoomTokens(undefined));
});

test("in-flight reservations share capacity and release it on failure", async () => {
  const run = createSpecialistBudget(() => ({ tokens: 10, usd: 1 }));
  const limits: number[] = [];
  const first = run(
    "fixture",
    8,
    () => {},
    async (cap) => {
      limits.push(cap);
      throw Error("fixture failure");
    }
  );
  const second = run(
    "fixture",
    8,
    () => {},
    async (cap) => {
      limits.push(cap);
      return { usage: { totalTokens: 1 } };
    }
  );
  await assert.rejects(first, /fixture failure/);
  await second;
  await run(
    "fixture",
    10,
    () => {},
    async (cap) => {
      limits.push(cap);
      return { usage: { totalTokens: 1 } };
    }
  );
  assert.deepEqual(limits, [8, 2, 10]);
});

test("each provider retry and continuation reserves again and charges only actual usage", async () => {
  let used = 0;
  const run = createSpecialistBudget(() => ({ tokens: 10 - used, usd: 1 }));
  const limits: number[] = [];
  await assert.rejects(
    run(
      "fixture",
      4096,
      (usage) => {
        used += usage.totalTokens ?? 0;
      },
      (maxTokens, reserveModelCall) =>
        runProviderToolLoop({
          maxTokens,
          reserveModelCall,
          conversationId: "fixture",
          messages: [{ role: "user", content: "Read" }],
          systemInstruction: "Read",
          tools: [],
          executeCustomTool: () => ({ content: "" }),
          sleep: async () => {},
          adapter: {
            providerId: "google",
            modelUsed: "fixture",
            async runToolTurn({ maxOutputTokens }) {
              limits.push(maxOutputTokens!);
              if (limits.length === 1) throw new Error("HTTP 503 Service Unavailable");
              const totalTokens = limits.length === 2 ? 7 : 3;
              return {
                text: "Continue",
                toolCalls: [],
                stopReason: "max_tokens",
                usage: { inputTokens: 0, outputTokens: totalTokens, totalTokens },
              };
            },
          },
        })
    ),
    /budget limit/
  );
  assert.deepEqual(limits, [10, 10, 3]);
  assert.equal(used, 10);
});

test("hard-dollar mode stops unpriced custom entries unless an explicit rate bound is supplied", async () => {
  let called = 0;
  const strict = createSpecialistBudget(() => ({ tokens: 50_000, usd: 1 }), {
    hardDollarMode: true,
  });
  await assert.rejects(
    strict(
      { modelId: "kimi-k3.1-pro", providerId: "custom" },
      1000,
      () => {},
      async () => {
        called += 1;
        return { usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 } };
      }
    ),
    /Hard-dollar budget mode stopped/
  );
  assert.equal(called, 0);

  const boundRequests: string[] = [];
  const bounded = createSpecialistBudget(() => ({ tokens: 50_000, usd: 0.01 }), {
    hardDollarMode: true,
    requestUnknownRateBound: ({ modelId, providerId }) => {
      boundRequests.push(`${providerId}:${modelId}`);
      return { inputUsdPerMillion: 10, outputUsdPerMillion: 5000 };
    },
  });
  let observedCap = 0;
  await bounded(
    { modelId: "custom-model", catalogModelId: "custom-model", providerId: "custom" },
    4000,
    () => {},
    async (cap) => {
      observedCap = cap;
      return { usage: { inputTokens: 10, outputTokens: 1, totalTokens: 11 } };
    }
  );
  assert.deepEqual(boundRequests, ["custom:custom-model"]);
  assert.equal(observedCap, 2);
});

/** The output limits that `count` calls get when they all start before the first one ends. */
async function limitsForParallelCalls(
  count: number,
  modelId: string,
  remaining: Parameters<typeof createSpecialistBudget>[0]
): Promise<number[]> {
  const run = createSpecialistBudget(remaining, { concurrentCalls: count });
  let release!: () => void;
  const allStarted = new Promise<void>((resolve) => {
    release = resolve;
  });
  const limits: number[] = [];
  await Promise.all(
    Array.from({ length: count }, () =>
      run(
        modelId,
        4_096,
        () => {},
        async (limit) => {
          limits.push(limit);
          if (limits.length === count) release();
          await allStarted;
          return {};
        }
      )
    )
  );
  return limits;
}

test("a model that thinks gets room for it, but never at another specialist's expense", async () => {
  const cheap = await limitsForParallelCalls(8, "claude-haiku-5.5", () => ({
    tokens: 1_000_000,
    usd: 2,
  }));
  assert.deepEqual(new Set(cheap), new Set([withThinkingRoom("claude-haiku-5.5", 4_096)]));
  assert.ok(cheap[0]! >= 16_000);

  // At $20 per million output tokens, one dollar buys 50,000.
  const expensive = await limitsForParallelCalls(8, "claude-opus-5.5", () => ({
    tokens: 1_000_000,
    usd: 1,
  }));
  assert.ok(expensive.every((limit) => limit > 6_200 && limit <= 6_250));

  const almostUsedUp = await limitsForParallelCalls(2, "claude-opus-5.5", () => ({
    tokens: 1_000_000,
    usd: 0.2,
  }));
  assert.ok(almostUsedUp.every((limit) => limit >= 4_096));
});

test("a run may use fewer tokens of a model whose price is unknown", async () => {
  const remaining = () => ({ tokens: 1_000_000, unpricedTokens: 3_000, usd: 2 });
  assert.deepEqual(await limitsForParallelCalls(1, "fixture", remaining), [3_000]);
  assert.ok((await limitsForParallelCalls(1, "claude-haiku-5.5", remaining))[0]! > 3_000);
});
