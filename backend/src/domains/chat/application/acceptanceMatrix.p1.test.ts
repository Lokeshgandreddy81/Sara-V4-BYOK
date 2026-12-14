import assert from "node:assert/strict";
import test from "node:test";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import {
  fetchProvider,
  generateMultiProviderChat,
  generateMultiProviderChatStream,
} from "../providers/llm.service.js";
import {
  SUBAGENT_INTERRUPTED_ERROR,
  SubagentRunRepository,
} from "../repositories/subagentRunRepository.js";
import {
  getBackgroundRunCheckpoint,
  recoverInterruptedBackgroundRuns,
  writeBackgroundRunCheckpoint,
} from "./backgroundChatRunManager.js";
import {
  PUBLIC_MOCK_PROVIDER_URLS,
  createChaosFetchMock,
  createFakeClock,
  createIsolatedChaosEnv,
  createSeededRng,
} from "./chaosHarness.js";
import {
  ProviderCircuitBreaker,
  resolveCrossProviderFallbackTarget,
} from "./providerCircuitBreaker.js";
import { createSubagentToolCoordinator } from "./subagentExecutor.js";
import { resolveSubagentModel } from "./subagentPrimitives.js";

function seedConversation(
  db: ReturnType<typeof openChatDatabase>,
  id: string,
  userId = "user-a"
): void {
  db.prepare(
    "INSERT INTO conversations (id, user_id, title, model, created_at, updated_at) VALUES (?, ?, 'Chaos Matrix', 'gpt-6.2-astra', 1000, 1000)"
  ).run(id, userId);
}

test("Item 20 P1 / Invariant 1: provider 5xx, 429, timeout, malformed SSE, and mid-stream disconnect never silently transfer providers or models", async (t) => {
  const clock = createFakeClock(1_760_000_000_000);
  clock.installOnDate(t);
  clock.installFastBackoffTimers(t);

  const prevEnv = {
    GEMINI_API_KEY: process.env["GEMINI_API_KEY"],
    ANTHROPIC_API_KEY: process.env["ANTHROPIC_API_KEY"],
    OPENROUTER_API_KEY: process.env["OPENROUTER_API_KEY"],
  };
  process.env["GEMINI_API_KEY"] = "AIzaHostFallbackMustNeverBeUsed";
  process.env["ANTHROPIC_API_KEY"] = "sk-ant-host-fallback-must-never-be-used";
  process.env["OPENROUTER_API_KEY"] = "sk-or-host-fallback-must-never-be-used";

  try {
    // 1. Sustained 5xx (fetchProvider retries once on 5xx, then returns 503).
    {
      const harness = createChaosFetchMock(
        [
          { kind: "http_error", status: 502 },
          { kind: "http_error", status: 503 },
        ],
        { clock }
      );
      harness.install(t);
      await assert.rejects(
        generateMultiProviderChat({
          modelId: "gpt-6.2-astra",
          systemInstruction: "You are a concise assistant.",
          messages: [{ role: "user", content: "Status check" }],
          injectedApiKey: "sk-openai-user-only",
          injectedBaseUrl: PUBLIC_MOCK_PROVIDER_URLS.openai,
        }),
        /503|upstream|OpenAI|error|unavailable/i
      );
      assert.equal(harness.calls.length, 2);
      assert.equal(clock.now(), 1_760_000_000_350);
      harness.assertOnlyAllowedOrigins([PUBLIC_MOCK_PROVIDER_URLS.openai]);
      harness.assertOnlyAllowedModels(["gpt-6.2-astra"]);
    }

    // 2. Provider 429 rate limit never falls back to another provider or model.
    {
      const harness = createChaosFetchMock(
        [{ kind: "http_error", status: 429, retryAfterSeconds: 30 }],
        { clock }
      );
      harness.install(t);
      await assert.rejects(
        generateMultiProviderChat({
          modelId: "gpt-6.2-astra",
          systemInstruction: "You are a concise assistant.",
          messages: [{ role: "user", content: "Rate limit check" }],
          injectedApiKey: "sk-openai-user-only",
          injectedBaseUrl: PUBLIC_MOCK_PROVIDER_URLS.openai,
        }),
        /429|rate|limit/i
      );
      assert.equal(harness.calls.length, 1);
      harness.assertOnlyAllowedOrigins([PUBLIC_MOCK_PROVIDER_URLS.openai]);
      harness.assertOnlyAllowedModels(["gpt-6.2-astra"]);
    }

    // 3. Deterministic timeout never falls back to another provider or model.
    {
      const harness = createChaosFetchMock([{ kind: "timeout" }], { clock });
      harness.install(t);
      await assert.rejects(
        generateMultiProviderChat({
          modelId: "gpt-6.2-astra",
          systemInstruction: "You are a concise assistant.",
          messages: [{ role: "user", content: "Timeout check" }],
          injectedApiKey: "sk-openai-user-only",
          injectedBaseUrl: PUBLIC_MOCK_PROVIDER_URLS.openai,
        }),
        /timeout/i
      );
      assert.equal(harness.calls.length, 1);
      harness.assertOnlyAllowedOrigins([PUBLIC_MOCK_PROVIDER_URLS.openai]);
      harness.assertOnlyAllowedModels(["gpt-6.2-astra"]);
    }

    // 4. Malformed SSE fails closed and stays bound to configured origin/model with no silent fallback.
    {
      const harness = createChaosFetchMock([{ kind: "malformed_sse" }], { clock });
      harness.install(t);
      const deltas: string[] = [];
      await assert.rejects(
        generateMultiProviderChatStream(
          {
            modelId: "gpt-6.2-astra",
            systemInstruction: "You are a concise assistant.",
            messages: [{ role: "user", content: "Malformed SSE check" }],
            injectedApiKey: "sk-openai-user-only",
            injectedBaseUrl: PUBLIC_MOCK_PROVIDER_URLS.openai,
          },
          (d) => deltas.push(d)
        ),
        /malformed streaming data/i
      );
      assert.equal(harness.calls.length, 1);
      harness.assertOnlyAllowedOrigins([PUBLIC_MOCK_PROVIDER_URLS.openai]);
      harness.assertOnlyAllowedModels(["gpt-6.2-astra"]);
    }

    // 5. Mid-stream disconnect preserves partial output without calling any fallback provider.
    {
      const harness = createChaosFetchMock(
        [{ kind: "mid_stream_disconnect", partialDelta: "Halfway..." }],
        { clock }
      );
      harness.install(t);
      const deltas: string[] = [];
      const result = await generateMultiProviderChatStream(
        {
          modelId: "gpt-6.2-astra",
          systemInstruction: "You are a concise assistant.",
          messages: [{ role: "user", content: "Disconnect check" }],
          injectedApiKey: "sk-openai-user-only",
          injectedBaseUrl: PUBLIC_MOCK_PROVIDER_URLS.openai,
        },
        (d) => deltas.push(d)
      );
      assert.deepEqual(deltas, ["Halfway..."]);
      assert.equal(result.text, "Halfway...");
      assert.equal(harness.calls.length, 1);
      harness.assertOnlyAllowedOrigins([PUBLIC_MOCK_PROVIDER_URLS.openai]);
      harness.assertOnlyAllowedModels(["gpt-6.2-astra"]);
    }
  } finally {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("Item 20 P1 / Invariant 1: mid-run 401/missing key, circuit breaker, and SSRF guards prevent unintended provider transfers", async (t) => {
  const clock = createFakeClock(1_760_000_050_000);
  clock.installOnDate(t);

  // 1. Mid-run 401 (revoked/missing key) on Anthropic never transfers and never opens circuit breaker.
  const breaker = new ProviderCircuitBreaker({ failureThreshold: 2 });
  const harness = createChaosFetchMock(
    [
      { kind: "anthropic_json_ok", content: "Turn 1 ok", model: "claude-sonnet-5-5" },
      {
        kind: "http_error",
        status: 401,
        body: {
          type: "error",
          error: { type: "authentication_error", message: "invalid x-api-key" },
        },
      },
    ],
    { clock }
  );
  harness.install(t);

  const turn1 = await generateMultiProviderChat({
    modelId: "claude-sonnet-5.5",
    systemInstruction: "You are a concise assistant.",
    messages: [{ role: "user", content: "Turn 1" }],
    injectedApiKey: "sk-ant-user-only",
    injectedBaseUrl: PUBLIC_MOCK_PROVIDER_URLS.anthropic,
  });
  assert.equal(turn1.text, "Turn 1 ok");

  await assert.rejects(
    generateMultiProviderChat({
      modelId: "claude-sonnet-5.5",
      systemInstruction: "You are a concise assistant.",
      messages: [{ role: "user", content: "Turn 2" }],
      injectedApiKey: "sk-ant-user-only",
      injectedBaseUrl: PUBLIC_MOCK_PROVIDER_URLS.anthropic,
    }),
    /401|key|auth/i
  );
  breaker.recordFailure("anthropic", {
    userId: "user-a",
    now: clock.now(),
    category: "authentication",
  });
  assert.equal(breaker.getState("anthropic", { userId: "user-a", now: clock.now() }).open, false);
  harness.assertOnlyAllowedOrigins([PUBLIC_MOCK_PROVIDER_URLS.anthropic]);
  harness.assertOnlyAllowedModels(["claude-sonnet-5-5"]);

  // 2. Open circuit breaker with no user-approved fallbacks returns null (no silent fallback).
  breaker.recordFailure("openai", { userId: "user-a", now: clock.now(), category: "rate_limit" });
  breaker.recordFailure("openai", { userId: "user-a", now: clock.now(), category: "rate_limit" });
  assert.equal(breaker.getState("openai", { userId: "user-a", now: clock.now() }).open, true);
  assert.equal(
    resolveCrossProviderFallbackTarget({
      primaryProvider: "openai",
      candidates: [],
      circuitBreaker: breaker,
      userId: "user-a",
      now: clock.now(),
    }),
    null
  );

  // Cross-provider SUBAGENT_MODEL_* override is ignored.
  assert.equal(
    resolveSubagentModel({
      tier: "flash",
      parentUpstreamModelId: "claude-sonnet-5-5",
      provider: "anthropic",
      env: { SUBAGENT_MODEL_FLASH: "gpt-6.2-astra" },
    }),
    "claude-haiku-5-5"
  );

  // 3. Strict SSRF & HTTPS guards reject private IPs and plaintext HTTP before fetch is called.
  const callsBeforeSsrf = harness.calls.length;
  for (const blockedUrl of [
    "https://127.0.0.1/v1/chat/completions",
    "https://10.0.0.1/v1/chat/completions",
    "http://93.184.216.34/v1/chat/completions",
  ]) {
    await assert.rejects(
      fetchProvider(blockedUrl, { method: "POST", body: "{}" }),
      /HTTPS|private|local|blocked|URL/i
    );
  }
  assert.equal(harness.calls.length, callsBeforeSsrf);
});

test("Item 20 P1 / Invariant 5: expired worker leases, DB reopen (server restart), and crash checkpoints settle every run to a persisted terminal state", async (t) => {
  const env = createIsolatedChaosEnv("sara-item20-p1-inv5-");
  const clock = createFakeClock(1_760_000_100_000);
  clock.installOnDate(t);

  try {
    const db1 = openChatDatabase(env.dbPath);
    const repo1 = new SubagentRunRepository(db1);
    seedConversation(db1, "conv-restart", "user-a");
    seedConversation(db1, "conv-other", "user-b");

    // Create queued + running rows with worker leases expiring at T + 30_000,
    // plus one healthy row expiring at T + 90_000 and one already-completed row.
    await repo1.upsertRun("user-a", {
      id: "child-queued-expired",
      conversationId: "conv-restart",
      parentRunId: "parent-run-1",
      role: "Queued Worker",
      status: "queued",
      startedAt: clock.now(),
      updatedAt: clock.now(),
      workerId: "worker-dead-1",
      leaseExpiresAt: clock.now() + 30_000,
    });
    await repo1.upsertRun("user-a", {
      id: "child-running-expired",
      conversationId: "conv-restart",
      parentRunId: "parent-run-1",
      role: "Running Worker",
      status: "running",
      cancelRequested: true,
      startedAt: clock.now(),
      updatedAt: clock.now(),
      workerId: "worker-dead-1",
      leaseExpiresAt: clock.now() + 30_000,
    });
    await repo1.upsertRun("user-a", {
      id: "child-running-healthy",
      conversationId: "conv-restart",
      parentRunId: "parent-run-2",
      role: "Healthy Worker",
      status: "running",
      startedAt: clock.now(),
      updatedAt: clock.now(),
      workerId: "worker-live-2",
      leaseExpiresAt: clock.now() + 90_000,
    });
    await repo1.upsertRun("user-a", {
      id: "child-already-done",
      conversationId: "conv-restart",
      parentRunId: "parent-run-1",
      role: "Settled Worker",
      status: "completed",
      summary: "Already done before restart.",
      startedAt: clock.now(),
      updatedAt: clock.now(),
      finishedAt: clock.now(),
    });

    // Write a running background checkpoint owned by a dead process.
    writeBackgroundRunCheckpoint(
      {
        runId: "parent-run-1",
        ownerId: "user-a",
        conversationId: "conv-restart",
        model: "gpt-6.2-astra",
        status: "running",
        phase: "executing",
        lastEventSeq: 12,
        processPid: 999_999,
        startedAt: clock.now(),
        updatedAt: clock.now(),
        recoverable: true,
      },
      env.checkpointDir
    );

    // Simulate process crash + server restart: close SQLite and advance fake clock past lease expiry.
    db1.close();
    clock.advance(45_000);

    const db2 = openChatDatabase(env.dbPath);
    try {
      const repo2 = new SubagentRunRepository(db2);
      const settledCount = await repo2.reconcileStaleActiveRuns({ now: clock.now() });
      assert.equal(settledCount, 2);

      const recoveredCheckpoints = recoverInterruptedBackgroundRuns({
        checkpointDir: env.checkpointDir,
      });
      assert.equal(recoveredCheckpoints.length, 1);
      const checkpointResult = getBackgroundRunCheckpoint({
        checkpointDir: env.checkpointDir,
        runId: "parent-run-1",
        ownerId: "user-a",
      });
      assert.equal(checkpointResult.status, "ok");
      if (checkpointResult.status === "ok") {
        assert.equal(checkpointResult.checkpoint.status, "interrupted");
        assert.equal(checkpointResult.checkpoint.finishedAt, clock.now());
      }

      const queuedRow = await repo2.getRun("user-a", "child-queued-expired");
      const runningRow = await repo2.getRun("user-a", "child-running-expired");
      const healthyRow = await repo2.getRun("user-a", "child-running-healthy");
      const doneRow = await repo2.getRun("user-a", "child-already-done");

      assert.equal(queuedRow?.status, "aborted");
      assert.equal(queuedRow?.error, SUBAGENT_INTERRUPTED_ERROR);
      assert.equal(queuedRow?.finishedAt, clock.now());

      assert.equal(runningRow?.status, "aborted");
      assert.equal(runningRow?.error, SUBAGENT_INTERRUPTED_ERROR);
      assert.equal(runningRow?.finishedAt, clock.now());
      assert.equal(runningRow?.cancelRequested, false);

      assert.equal(healthyRow?.status, "running");
      assert.equal(doneRow?.status, "completed");
      assert.equal(doneRow?.summary, "Already done before restart.");

      // Owner isolation: user-b cannot read user-a's runs.
      assert.equal(await repo2.getRun("user-b", "child-running-expired"), null);

      // Internal worker/lease/server-path fields must never be exposed on StoredSubagentRun.
      for (const run of [queuedRow, runningRow, healthyRow, doneRow]) {
        assert.ok(run);
        const serialized = JSON.stringify(run);
        for (const forbidden of [
          "worker_id",
          "workerId",
          "heartbeat_at",
          "heartbeatAt",
          "lease_expires_at",
          "leaseExpiresAt",
          "basePath",
        ]) {
          assert.equal(
            serialized.includes(forbidden),
            false,
            `StoredSubagentRun leaked forbidden internal field "${forbidden}"`
          );
        }
      }
    } finally {
      db2.close();
    }
  } finally {
    env.restore();
  }
});

test("Item 20 P1 / Invariant 5: specialist runs under scripted 429, timeout, and success all end in persisted terminal states", async (t) => {
  const env = createIsolatedChaosEnv("sara-item20-p1-coord-");
  const clock = createFakeClock(1_760_000_200_000);
  clock.installOnDate(t);
  const rng = createSeededRng(20261214);
  const db = openChatDatabase(env.dbPath);

  try {
    seedConversation(db, "conv-terminal", "user-a");
    const repo = new SubagentRunRepository(db);
    const parentRunId = `parent-${Math.floor(rng() * 1_000_000)}`;

    const harness = createChaosFetchMock(
      [
        { kind: "http_error", status: 429, retryAfterSeconds: 5 },
        { kind: "http_error", status: 429, retryAfterSeconds: 5 },
        { kind: "timeout" },
        { kind: "openai_json_ok", content: "Survivor completed cleanly.", model: "gpt-6.2-astra" },
      ],
      { clock }
    );
    harness.install(t);

    const coordinator = createSubagentToolCoordinator({
      userId: "user-a",
      runId: parentRunId,
      conversationId: "conv-terminal",
      upstreamModelId: "gpt-6.2-astra",
      providerId: "openai",
      apiKey: "sk-openai-user-only",
      baseUrl: PUBLIC_MOCK_PROVIDER_URLS.openai,
      sandboxBaseDir: env.sandboxBaseDir,
      subagentPersistence: {
        repository: repo,
        userId: "user-a",
        conversationId: "conv-terminal",
      },
      baseSubagentTools: [],
      executeSandboxTool: async () => ({ content: "ok" }),
      runToolLoop: async ({ baseUrl, model }) => {
        const response = await fetchProvider(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model, messages: [{ role: "user", content: "work" }] }),
        });
        if (!response.ok) {
          throw new Error(`Provider failed with status ${response.status}`);
        }
        const json = (await response.json()) as {
          choices: Array<{ message: { content: string } }>;
        };
        return { finalText: json.choices[0]?.message.content ?? "" };
      },
    });

    try {
      for (const spec of [
        { role: "RateLimited", prompt: "Trigger 429 fault" },
        { role: "TimedOut", prompt: "Trigger timeout fault" },
        { role: "Survivor", prompt: "Complete cleanly" },
      ]) {
        const launch = await coordinator.executeTool("invoke_subagent", {
          Role: spec.role,
          Prompt: spec.prompt,
          Model: "inherit",
        });
        assert.equal(
          launch.isError,
          undefined,
          `Unexpected error launching ${spec.role}: ${launch.content}`
        );
      }

      while (coordinator.hasActiveSubagents()) {
        await coordinator.waitForPendingWakeup();
      }
    } finally {
      await coordinator.dispose();
    }

    const persisted = await repo.listByParentRun("user-a", parentRunId);
    assert.equal(persisted.length, 3);
    const terminalStatuses = new Set(["completed", "failed", "aborted", "cancelled"]);
    for (const row of persisted) {
      assert.ok(
        terminalStatuses.has(row.status),
        `Expected terminal status for ${row.role}, got ${row.status}`
      );
      assert.notEqual(row.finishedAt, null, `Expected non-null finishedAt for ${row.role}`);
    }
    assert.equal(persisted.filter((r) => r.status === "completed").length, 1);
    assert.equal(persisted.filter((r) => r.status === "failed").length, 2);

    // Zero unintended provider transfers across all specialist executions (only configured OpenAI origin & same-provider models).
    harness.assertOnlyAllowedOrigins([PUBLIC_MOCK_PROVIDER_URLS.openai]);
    harness.assertOnlyAllowedModels(["gpt-6.2-astra", "openai/gpt-5.4-mini"]);
  } finally {
    db.close();
    env.restore();
  }
});
