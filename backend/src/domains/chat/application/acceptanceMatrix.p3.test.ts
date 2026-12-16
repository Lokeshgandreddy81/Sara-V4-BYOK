import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { fetchProvider } from "../providers/llm.service.js";
import { SubagentRunRepository } from "../repositories/subagentRunRepository.js";
import {
  clearInMemoryReplaysForTest,
  createChatStreamReplay,
  settleReplayDiskWritesForTest,
  subscribeChatStreamReplay,
  type BufferedSseEvent,
} from "./chatStreamReplay.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
import {
  PUBLIC_MOCK_PROVIDER_URLS,
  createChaosFetchMock,
  createFakeClock,
  createIsolatedChaosEnv,
} from "./chaosHarness.js";
import { createSpecialistBudget } from "./specialistBudget.js";
import { createSubagentToolCoordinator } from "./subagentExecutor.js";

function seedConversation(
  db: ReturnType<typeof openChatDatabase>,
  id: string,
  userId = "user-a"
): void {
  db.prepare(
    "INSERT INTO conversations (id, user_id, title, model, created_at, updated_at) VALUES (?, ?, 'P3 Matrix', 'gpt-6.2-astra', 1000, 1000)"
  ).run(id, userId);
}

test("Item 20 P3 / Invariant 4: two tabs and mid-stream reconnect observe at most one terminal done event with zero duplicate tokens", async () => {
  const env = createIsolatedChaosEnv("sara-item20-p3-replay-");
  const replayDir = path.join(env.rootDir, "replays");
  fs.mkdirSync(replayDir, { recursive: true });

  try {
    const runId = "run-two-tabs-001";
    const handle = createChatStreamReplay({
      runId,
      ownerId: "user-a",
      steerToken: "steer-tok-p3",
      persistDir: replayDir,
    });

    const tabAEvents: BufferedSseEvent[] = [];
    const tabBEvents: BufferedSseEvent[] = [];

    // Tab A attaches live at the start.
    const subA = subscribeChatStreamReplay({
      runId,
      ownerId: "user-a",
      steerToken: "steer-tok-p3",
      lastEventId: 0,
      persistDir: replayDir,
      onEvent: (evt) => {
        if (evt) tabAEvents.push(evt);
      },
    });
    assert.equal(subA.status, "ok");

    handle.record("step", { stepTitle: "Analyzing risks" });
    handle.record("token", { delta: "First part. " });

    // Tab B attaches mid-stream at Last-Event-ID = 1 (after step, before token).
    const subB = subscribeChatStreamReplay({
      runId,
      ownerId: "user-a",
      steerToken: "steer-tok-p3",
      lastEventId: 1,
      persistDir: replayDir,
      onEvent: (evt) => {
        if (evt) tabBEvents.push(evt);
      },
    });
    assert.equal(subB.status, "ok");
    for (const evt of subB.replayed) tabBEvents.push(evt);

    handle.record("token", { delta: "Second part." });
    handle.record("done", {
      messageId: `assistant-${runId}`,
      content: "First part. Second part.",
    });
    handle.finish();

    if (subA.status === "ok") subA.unsubscribe();
    if (subB.status === "ok") subB.unsubscribe();

    // Both tabs see exactly one terminal `done` event.
    assert.equal(tabAEvents.filter((e) => e.event === "done").length, 1);
    assert.equal(tabBEvents.filter((e) => e.event === "done").length, 1);
    // Tab B started at cursor 1, so it must NOT replay event #1 (`step`).
    assert.equal(
      tabBEvents.some((e) => e.id <= 1),
      false
    );

    // Simulate process restart + Tab B reconnecting from Last-Event-ID = 3 (right before `done`).
    await settleReplayDiskWritesForTest();
    clearInMemoryReplaysForTest();
    const reconnected = subscribeChatStreamReplay({
      runId,
      ownerId: "user-a",
      steerToken: "steer-tok-p3",
      lastEventId: 3,
      persistDir: replayDir,
      onEvent: () => undefined,
    });
    assert.equal(reconnected.status, "ok");
    if (reconnected.status === "ok") {
      assert.equal(reconnected.finished, true);
      assert.deepEqual(
        reconnected.replayed.map((e) => e.event),
        ["done"]
      );
      const doneData = reconnected.replayed[0]?.data;
      assert.ok(isRecord(doneData));
      assert.equal(doneData["messageId"], `assistant-${runId}`);
    }

    // Wrong owner is rejected.
    const crossUser = subscribeChatStreamReplay({
      runId,
      ownerId: "user-b",
      steerToken: "steer-tok-p3",
      lastEventId: 0,
      persistDir: replayDir,
      onEvent: () => undefined,
    });
    assert.equal(crossUser.status, "unauthorized");
  } finally {
    clearInMemoryReplaysForTest();
    env.restore();
  }
});

test("Item 20 P3 / Spend bounds: hard-dollar mode blocks unpriced models pre-flight and releases reservations on 429/timeout/401 faults", async () => {
  let remainingTokens = 10_000;
  const remainingUsd = 0.05;
  const recorded: Array<{ prompt: number; completion: number }> = [];

  const runBudgeted = createSpecialistBudget(
    () => ({ tokens: remainingTokens, usd: remainingUsd }),
    { hardDollarMode: true }
  );

  // 1. Unpriced custom model in hard-dollar mode MUST refuse pre-flight with zero provider calls.
  let unpricedInvokeCalls = 0;
  await assert.rejects(
    runBudgeted(
      { modelId: "custom-unpriced-v9", providerId: "custom" },
      1_000,
      () => undefined,
      async () => {
        unpricedInvokeCalls += 1;
        return { usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 } };
      }
    ),
    /Hard-dollar budget mode stopped.*unpriced/i
  );
  assert.equal(unpricedInvokeCalls, 0);

  // 2. Failed calls (429 / timeout / 401) must release their reservation so surviving calls are not starved.
  for (const faultMessage of ["HTTP 429 rate limit", "TimeoutError", "HTTP 401 invalid_api_key"]) {
    await assert.rejects(
      runBudgeted(
        { modelId: "gpt-6.2-astra", providerId: "openai" },
        4_000,
        (u) => recorded.push({ prompt: u.inputTokens ?? 0, completion: u.outputTokens ?? 0 }),
        async () => {
          throw new Error(faultMessage);
        }
      ),
      new RegExp(faultMessage)
    );
  }
  assert.equal(recorded.length, 0);

  // After 3 failed 4,000-token reservations, the full 10,000-token / $0.05 budget must still be available.
  const survivor = await runBudgeted(
    { modelId: "gpt-6.2-astra", providerId: "openai" },
    4_000,
    (u) => {
      const prompt = u.inputTokens ?? 0;
      const completion = u.outputTokens ?? 0;
      recorded.push({ prompt, completion });
      remainingTokens -= prompt + completion;
    },
    async (maxOutputTokens) => {
      assert.ok(maxOutputTokens > 0, "Reservation leak would have starved surviving specialist");
      return {
        ok: true,
        usage: { inputTokens: 500, outputTokens: 200, totalTokens: 700 },
      };
    }
  );
  assert.equal(survivor.ok, true);
  assert.deepEqual(recorded, [{ prompt: 500, completion: 200 }]);
});

test("Item 20 P3 / Spend bounds: hard-dollar cap hit mid-run blocks further specialists with zero extra provider calls while preserving completed findings", async (t) => {
  const env = createIsolatedChaosEnv("sara-item20-p3-spend-");
  const clock = createFakeClock(1_760_000_500_000);
  clock.installOnDate(t);
  const db = openChatDatabase(env.dbPath);

  try {
    seedConversation(db, "conv-spend-cap", "user-a");
    const repo = new SubagentRunRepository(db);

    const harness = createChaosFetchMock(
      [
        {
          kind: "openai_json_ok",
          content: "Specialist 1 completed within hard-dollar cap.",
          model: "gpt-6.2-astra",
          promptTokens: 60_000,
          completionTokens: 20_000,
        },
        {
          kind: "openai_json_ok",
          content: "Specialist 2 must NEVER be billed once cap is hit.",
          model: "gpt-6.2-astra",
          promptTokens: 5_000,
          completionTokens: 2_000,
        },
      ],
      { clock }
    );
    harness.install(t);

    const coordinator = createSubagentToolCoordinator({
      userId: "user-a",
      runId: "run-spend-cap-1",
      conversationId: "conv-spend-cap",
      upstreamModelId: "gpt-6.2-astra",
      providerId: "openai",
      apiKey: "sk-openai-user-only",
      baseUrl: PUBLIC_MOCK_PROVIDER_URLS.openai,
      sandboxBaseDir: env.sandboxBaseDir,
      maxRunCostUsd: 0.05,
      hardDollarMode: true,
      subagentPersistence: {
        repository: repo,
        userId: "user-a",
        conversationId: "conv-spend-cap",
      },
      baseSubagentTools: [],
      executeSandboxTool: async () => ({ content: "ok" }),
      runToolLoop: async ({ baseUrl, model }) => {
        const response = await fetchProvider(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model, messages: [{ role: "user", content: "work" }] }),
        });
        const json = (await response.json()) as {
          choices: Array<{ message: { content: string } }>;
          usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
        };
        return {
          finalText: json.choices[0]?.message.content ?? "",
          usage: {
            inputTokens: json.usage.prompt_tokens,
            outputTokens: json.usage.completion_tokens,
            totalTokens: json.usage.total_tokens,
          },
        };
      },
    });

    try {
      // Launch Specialist 1 and let it settle and consume the hard-dollar cap.
      const first = await coordinator.executeTool("invoke_subagent", {
        Role: "First Specialist",
        Prompt: "Perform bounded analysis.",
        Model: "inherit",
      });
      assert.equal(first.isError, undefined);
      while (coordinator.hasActiveSubagents()) {
        await coordinator.waitForPendingWakeup();
      }

      const callsAfterFirst = harness.calls.length;
      assert.equal(callsAfterFirst, 1);

      // Launch Specialist 2: hard-dollar cap is exhausted, so it MUST be refused with zero provider calls.
      const second = await coordinator.executeTool("invoke_subagent", {
        Role: "Over-Budget Specialist",
        Prompt: "Should be blocked by hard-dollar budget.",
        Model: "inherit",
      });
      assert.equal(second.isError, true);
      assert.match(second.content, /budget|cost|limit|cap/i);
      assert.equal(
        harness.calls.length,
        callsAfterFirst,
        "Over-budget specialist must make ZERO outbound provider calls"
      );
    } finally {
      await coordinator.dispose();
    }

    // Specialist 1's completed finding is preserved in SubagentRunRepository.
    const runs = await repo.listByParentRun("user-a", "run-spend-cap-1");
    assert.equal(runs.length, 1);
    assert.equal(runs[0]?.status, "completed");
    assert.match(runs[0]?.summary ?? "", /completed within hard-dollar cap/i);
    harness.assertOnlyAllowedOrigins([PUBLIC_MOCK_PROVIDER_URLS.openai]);
  } finally {
    db.close();
    env.restore();
  }
});
