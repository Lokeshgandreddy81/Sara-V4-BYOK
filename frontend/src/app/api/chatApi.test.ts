import assert from "node:assert/strict";
import test from "node:test";
import {
  applyConversationPatch,
  cancelSubagent,
  commentConversationPatch,
  createTeamPreset,
  deleteTeamPreset,
  requestConversationPatchRevision,
  StreamEndedEarlyError,
  StreamStallError,
  consumeChatStream,
  fetchConversationPatchDetail,
  fetchConversationPatches,
  branchConversationSubagent,
  fetchConversationSubagentDetail,
  fetchConversationSubagents,
  fetchTeamPresets,
  fetchWorkspaceApprovals,
  fetchWorkspaceSessions,
  fetchWorkspaceSpend,
  mergePatchPreviewPreservingDiffs,
  rejectConversationPatch,
  rollbackConversationPatch,
  runSelectiveTeamRerun,
  sendSubagentFollowUp,
  updateTeamPreset,
  verifyConversationPatch,
} from "./chatApi";

function sseResponse(events: string[], headers?: HeadersInit): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      for (const event of events) controller.enqueue(encoder.encode(`${event}\n\n`));
      controller.close();
    },
  });
  return new Response(body, { headers });
}

function aiSdkChunk(type: string, fields: Record<string, unknown> = {}): string {
  return `data: ${JSON.stringify({ type, ...fields })}`;
}

test("uses authoritative completed content when it replaces a streamed draft", async () => {
  const deltas: string[] = [];
  const finalContent = '```sara-ui:composite\n{"type":"composite"}\n```';
  const content = await consumeChatStream(
    sseResponse([
      'event: token\ndata: {"delta":"unsupported draft"}',
      `event: done\ndata: ${JSON.stringify({ content: finalContent })}`,
    ]),
    (delta) => deltas.push(delta)
  );

  assert.deepEqual(deltas, ["unsupported draft"]);
  assert.equal(content, finalContent);
});

test("keeps the streamed text when a completion event has no final content", async () => {
  const content = await consumeChatStream(
    sseResponse(['event: token\ndata: {"delta":"answer"}', "event: done\ndata: {}"]),
    () => undefined
  );

  assert.equal(content, "answer");
});

test("accepts non-empty authoritative completion content when no token delta was sent", async () => {
  const finalContent = "The finalized answer arrived in the done event.";
  const content = await consumeChatStream(
    sseResponse([`event: done\ndata: ${JSON.stringify({ content: finalContent })}`]),
    () => undefined
  );

  assert.equal(content, finalContent);
});

test("an answer can be a question card without any text", async () => {
  const done = (data: object) =>
    consumeChatStream(
      sseResponse([`event: done\ndata: ${JSON.stringify({ content: "", ...data })}`]),
      () => undefined
    );
  assert.equal(await done({ teachingPractice: { mode: "teaching" } }), "");
  await assert.rejects(done({}), /empty response/);
});

test("finishes the Sara stream on its terminal event even if the response body stays open", async () => {
  let streamController!: ReadableStreamDefaultController<Uint8Array>;
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller;
        controller.enqueue(
          new TextEncoder().encode(
            `event: token\ndata: ${JSON.stringify({ delta: "Complete answer." })}\n\nevent: done\ndata: ${JSON.stringify({ content: "Complete answer." })}\n\n`
          )
        );
      },
    })
  );

  const result = await Promise.race([
    consumeChatStream(response, () => undefined),
    new Promise<string>((resolve) => setTimeout(() => resolve("timed out"), 1_000)),
  ]);
  if (result === "timed out") streamController.close();
  assert.equal(result, "Complete answer.");
});

test("consumeChatStream rejects truncated Sara SSE streams without event: done", async () => {
  await assert.rejects(
    consumeChatStream(
      sseResponse(['event: token\ndata: {"delta":"Partial answer"}']),
      () => undefined
    ),
    /closed before the answer finished/i
  );
});

test("a reconnect that closes before sending anything does not pass the text so far off as the answer", async () => {
  await assert.rejects(
    consumeChatStream(sseResponse([": open"]), () => undefined, undefined, {
      initialContent: "Half an ans",
    }),
    StreamEndedEarlyError
  );
});

function agUiEvent(type: string, fields: Record<string, unknown> = {}): string {
  return `data: ${JSON.stringify({ type, ...fields })}`;
}

function agUiRun(messageId = "assistant-1"): string[] {
  return [
    agUiEvent("RUN_STARTED", { threadId: "thread-1", runId: "run-1", protocolVersion: "1.0" }),
    agUiEvent("TEXT_MESSAGE_START", { messageId, role: "assistant" }),
    agUiEvent("TEXT_MESSAGE_CONTENT", { messageId, delta: "Hello " }),
    agUiEvent("TEXT_MESSAGE_CONTENT", { messageId, delta: "from AG-UI." }),
    agUiEvent("TEXT_MESSAGE_END", { messageId }),
    agUiEvent("RUN_FINISHED", { threadId: "thread-1", runId: "run-1" }),
  ];
}

test("consumes AG-UI 1.0 run and text events at the existing Sara stream boundary", async () => {
  const deltas: string[] = [];
  const events: string[] = [];
  const content = await consumeChatStream(
    sseResponse(agUiRun()),
    (delta) => deltas.push(delta),
    (event) => events.push(event.type)
  );

  assert.equal(content, "Hello from AG-UI.");
  assert.deepEqual(deltas, ["Hello ", "from AG-UI."]);
  assert.deepEqual(events, ["ag-ui", "ag-ui", "ag-ui", "ag-ui", "ag-ui", "ag-ui"]);
});

test("rejects AG-UI text events before RUN_STARTED and mismatched message IDs", async () => {
  await assert.rejects(
    consumeChatStream(
      sseResponse([agUiEvent("TEXT_MESSAGE_START", { messageId: "m1", role: "assistant" })]),
      () => undefined
    ),
    /Invalid AG-UI stream: the first event must be RUN_STARTED or RUN_ERROR/
  );

  const events = agUiRun();
  events[2] = agUiEvent("TEXT_MESSAGE_CONTENT", { messageId: "other", delta: "bad" });
  await assert.rejects(
    consumeChatStream(sseResponse(events), () => undefined),
    /currently open message/
  );
});

test("rejects AG-UI run ID changes and streams that end before RUN_FINISHED", async () => {
  const mismatchedRun = agUiRun();
  mismatchedRun[5] = agUiEvent("RUN_FINISHED", { threadId: "thread-1", runId: "run-2" });
  await assert.rejects(
    consumeChatStream(sseResponse(mismatchedRun), () => undefined),
    /run ID changed/
  );

  await assert.rejects(
    consumeChatStream(sseResponse(agUiRun().slice(0, 5)), () => undefined),
    /stream ended before RUN_FINISHED/
  );

  const mismatchedThread = agUiRun();
  mismatchedThread[5] = agUiEvent("RUN_FINISHED", { threadId: "thread-2", runId: "run-1" });
  await assert.rejects(
    consumeChatStream(sseResponse(mismatchedThread), () => undefined),
    /thread ID changed/
  );
});

test("surfaces AG-UI RUN_ERROR as a readable failure", async () => {
  await assert.rejects(
    consumeChatStream(
      sseResponse([agUiEvent("RUN_ERROR", { message: "The agent service is unavailable." })]),
      () => undefined
    ),
    /The agent service is unavailable/
  );
});

test("ignores unsupported AG-UI state and tool events without losing assistant text", async () => {
  const events = agUiRun();
  events.splice(
    5,
    0,
    agUiEvent("STATE_SNAPSHOT", { snapshot: { arbitrary: "state" } }),
    agUiEvent("TOOL_CALL_START", { toolCallId: "tool-1", toolCallName: "unsupported" })
  );
  const content = await consumeChatStream(sseResponse(events), () => undefined);

  assert.equal(content, "Hello from AG-UI.");
});

test("rejects a Sara SSE token mixed into an AG-UI run", async () => {
  const events = agUiRun();
  events.splice(2, 0, 'event: token\ndata: {"delta":"legacy"}');

  await assert.rejects(
    consumeChatStream(sseResponse(events), () => undefined),
    /Sara and AG-UI events cannot be mixed/
  );
});

test("does not report interrupted or cancelled AG-UI runs as completed answers", async () => {
  for (const [outcome, message] of [
    [
      {
        type: "interrupt",
        interrupts: [{ id: "approval", reason: "approval", message: "Approve?" }],
      },
      /needs more input/,
    ],
    [{ type: "cancelled" }, /stopped before completing/],
  ] as const) {
    const events = agUiRun();
    events[5] = agUiEvent("RUN_FINISHED", { threadId: "thread-1", runId: "run-1", outcome });
    await assert.rejects(
      consumeChatStream(sseResponse(events), () => undefined),
      message
    );
  }
});

test("consumes AI SDK UI text and validated Sara presentation data", async () => {
  const deltas: string[] = [];
  const payload = {
    type: "composite",
    title: "A useful explanation",
    blocks: [{ kind: "text", title: "First idea", body: "A validated Sara block." }],
    onClick: "must be stripped",
  };
  const content = await consumeChatStream(
    sseResponse(
      [
        aiSdkChunk("start", { messageId: "m1" }),
        aiSdkChunk("text-start", { id: "t1" }),
        aiSdkChunk("text-delta", { id: "t1", delta: "Here is the answer." }),
        aiSdkChunk("text-end", { id: "t1" }),
        aiSdkChunk("data-sara-presentation", { id: "visual-1", data: payload }),
        aiSdkChunk("finish"),
        "data: [DONE]",
      ],
      { "x-vercel-ai-ui-message-stream": "v1" }
    ),
    (delta) => deltas.push(delta)
  );

  assert.match(content, /Here is the answer\./);
  assert.match(content, /sara-ui:composite/);
  assert.match(content, /A validated Sara block\./);
  assert.doesNotMatch(content, /must be stripped|onClick/);
  assert.equal(deltas.join(""), content);
});

test("AI SDK UI invalid visual data degrades to readable text and ignores tools and reasoning", async () => {
  const deltas: string[] = [];
  const content = await consumeChatStream(
    sseResponse(
      [
        aiSdkChunk("start"),
        aiSdkChunk("reasoning-start", { id: "r1" }),
        aiSdkChunk("reasoning-delta", { id: "r1", delta: "private reasoning" }),
        aiSdkChunk("tool-input-available", {
          toolCallId: "t1",
          toolName: "runAnything",
          input: {},
        }),
        aiSdkChunk("text-start", { id: "t1" }),
        aiSdkChunk("text-delta", { id: "t1", delta: "Surrounding answer." }),
        aiSdkChunk("text-end", { id: "t1" }),
        aiSdkChunk("data-sara-presentation", {
          data: { type: "composite", title: "Invalid", blocks: [{ kind: "unknown" }] },
        }),
        aiSdkChunk("finish"),
        "data: [DONE]",
      ],
      { "x-vercel-ai-ui-message-stream": "v1" }
    ),
    (delta) => deltas.push(delta)
  );

  assert.match(content, /Surrounding answer\./);
  assert.match(content, /structured content was invalid/);
  assert.doesNotMatch(content, /private reasoning|runAnything/);
  assert.equal(deltas.join(""), content);
});

test("AI SDK UI reset-step replaces streamed draft text and rejects invalid chunk order", async () => {
  const replacements: string[] = [];
  const content = await consumeChatStream(
    sseResponse(
      [
        aiSdkChunk("start"),
        aiSdkChunk("start-step"),
        aiSdkChunk("text-start", { id: "draft" }),
        aiSdkChunk("text-delta", { id: "draft", delta: "discard this" }),
        aiSdkChunk("text-end", { id: "draft" }),
        aiSdkChunk("reset-step"),
        aiSdkChunk("start-step"),
        aiSdkChunk("text-start", { id: "final" }),
        aiSdkChunk("text-delta", { id: "final", delta: "Keep this." }),
        aiSdkChunk("text-end", { id: "final" }),
        aiSdkChunk("finish"),
        "data: [DONE]",
      ],
      { "x-vercel-ai-ui-message-stream": "v1" }
    ),
    () => undefined,
    (event) => {
      if (event.type === "ai-sdk-ui" && event.data.type === "reset-step") {
        replacements.push(String(event.data.content));
      }
    }
  );

  assert.equal(content, "Keep this.");
  assert.deepEqual(replacements, [""]);
  await assert.rejects(
    consumeChatStream(
      sseResponse(
        [
          aiSdkChunk("text-delta", { id: "missing", delta: "bad" }),
          aiSdkChunk("finish"),
          "data: [DONE]",
        ],
        { "x-vercel-ai-ui-message-stream": "v1" }
      ),
      () => undefined
    ),
    /first message chunk must be start/
  );
});

test("AI SDK UI streams require finish and [DONE] and surface readable failures", async () => {
  const headers = { "x-vercel-ai-ui-message-stream": "v1" };
  await assert.rejects(
    consumeChatStream(
      sseResponse([aiSdkChunk("start"), aiSdkChunk("finish")], headers),
      () => undefined
    ),
    /before finish and \[DONE\]/
  );
  await assert.rejects(
    consumeChatStream(
      sseResponse([aiSdkChunk("error", { errorText: "Provider unavailable." })], headers),
      () => undefined
    ),
    /Provider unavailable/
  );
});

test("fetchConversationSubagents fetches and normalizes persisted runs with auth headers", async () => {
  const calls: Array<{ url: string; method?: string; headers: Headers }> = [];
  const fetcher: typeof fetch = async (input, init) => {
    calls.push({
      url: String(input),
      method: init?.method,
      headers: new Headers(init?.headers),
    });
    return new Response(
      JSON.stringify({
        runs: [
          {
            id: "agent-1",
            conversationId: "conv/1",
            parentRunId: "swarm-1",
            parentAgentId: null,
            role: "Security Auditor",
            typeName: "critic",
            objective: "Audit auth",
            status: "completed",
            toolEvents: [
              {
                id: "evt-1",
                agentId: "agent-1",
                toolName: "Read",
                status: "completed",
                summary: "Read routes.ts",
                durationMs: 14,
              },
            ],
            messages: [
              { role: "user", content: "Check CSRF", createdAt: 100 },
              { role: "assistant", content: "SameSite=Lax is set.", createdAt: 200 },
            ],
            summary: "Auth verified.",
            startedAt: 50,
            updatedAt: 200,
            finishedAt: 200,
          },
        ],
      }),
      { status: 200 }
    );
  };

  const runs = await fetchConversationSubagents(
    "conv/1",
    "user-42",
    async () => "token-abc",
    fetcher
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, "/api/chat/conversations/conv%2F1/subagents");
  assert.equal(calls[0]!.method, "GET");
  assert.equal(calls[0]!.headers.get("Authorization"), "Bearer token-abc");
  assert.equal(calls[0]!.headers.get("X-Expected-User-Id"), "user-42");
  assert.equal(runs.length, 1);
  assert.equal(runs[0]!.id, "agent-1");
  assert.equal(runs[0]!.toolEvents.length, 1);
  assert.equal(runs[0]!.messages.length, 2);
});

test("fetchConversationSubagents returns empty array on 401, 404, missing token, or network failure", async () => {
  const token = async () => "token-abc";

  const unauth = await fetchConversationSubagents(
    "conv-1",
    "user-1",
    token,
    async () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 })
  );
  assert.deepEqual(unauth, []);

  const missing = await fetchConversationSubagents(
    "conv-1",
    "user-1",
    token,
    async () => new Response(JSON.stringify({ error: "Not found" }), { status: 404 })
  );
  assert.deepEqual(missing, []);

  const noToken = await fetchConversationSubagents(
    "conv-1",
    "user-1",
    async () => null,
    async () => {
      throw new Error("should not fetch without token");
    }
  );
  assert.deepEqual(noToken, []);

  const networkFail = await fetchConversationSubagents("conv-1", "user-1", token, async () => {
    throw new Error("ECONNRESET");
  });
  assert.deepEqual(networkFail, []);
});

test("sendSubagentFollowUp posts BYOK headers, model config, and parses steered/queued/replied outcomes", async () => {
  let capturedUrl = "";
  let capturedHeaders = new Headers();
  let capturedBody: Record<string, unknown> = {};
  const fetcher: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    capturedHeaders = new Headers(init?.headers);
    capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(
      JSON.stringify({
        status: "replied",
        reply: "Checked CORS headers too.",
        run: {
          id: "agent-1",
          conversationId: "conv-1",
          parentRunId: "swarm-1",
          parentAgentId: null,
          role: "Security Auditor",
          typeName: "critic",
          objective: "Audit auth",
          status: "completed",
          toolEvents: [],
          messages: [
            { role: "user", content: "Check CORS", createdAt: 10 },
            { role: "assistant", content: "Checked CORS headers too.", createdAt: 20 },
          ],
          startedAt: 1,
          updatedAt: 20,
        },
      }),
      { status: 200 }
    );
  };

  const res = await sendSubagentFollowUp(
    {
      conversationId: "conv-1",
      subagentId: "agent/1",
      message: "Check CORS",
      mode: "continue",
      runId: "run-abc",
      model: "custom-model",
      customModel: "gpt-4.1",
      customProvider: "openai",
      extraHeaders: {
        "x-provider-key": "sk-test-key",
        "x-provider-base-url": "https://api.example.com/v1",
      },
      expectedUserId: "user-9",
    },
    async () => "tok-9",
    fetcher
  );

  assert.equal(capturedUrl, "/api/chat/conversations/conv-1/subagents/agent%2F1/message");
  assert.equal(capturedHeaders.get("Authorization"), "Bearer tok-9");
  assert.equal(capturedHeaders.get("X-Expected-User-Id"), "user-9");
  assert.equal(capturedHeaders.get("x-provider-key"), "sk-test-key");
  assert.equal(capturedHeaders.get("x-provider-base-url"), "https://api.example.com/v1");
  assert.equal(capturedHeaders.get("Content-Type"), "application/json");
  assert.deepEqual(capturedBody, {
    message: "Check CORS",
    mode: "continue",
    runId: "run-abc",
    model: "custom-model",
    customModel: "gpt-4.1",
    customProvider: "openai",
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.status, "replied");
    assert.equal(res.reply, "Checked CORS headers too.");
    assert.equal(res.run?.messages.length, 2);
  }
});

test("sendSubagentFollowUp distinguishes unavailable (404/501) from non-fallback errors", async () => {
  const token = async () => "tok-1";

  const notFound = await sendSubagentFollowUp(
    { conversationId: "conv-1", subagentId: "legacy-node", message: "hi", mode: "steer" },
    token,
    async () => new Response(JSON.stringify({ error: "Subagent run not found." }), { status: 404 })
  );
  assert.deepEqual(notFound, {
    ok: false,
    unavailable: true,
    error: "Subagent run not found.",
  });

  const serverError = await sendSubagentFollowUp(
    { conversationId: "conv-1", subagentId: "agent-1", message: "hi", mode: "steer" },
    token,
    async () => new Response(JSON.stringify({ error: "Provider rate limited." }), { status: 429 })
  );
  assert.deepEqual(serverError, {
    ok: false,
    unavailable: false,
    error: "Provider rate limited.",
  });

  const networkError = await sendSubagentFollowUp(
    { conversationId: "conv-1", subagentId: "agent-1", message: "hi", mode: "steer" },
    token,
    async () => {
      throw new Error("Network down");
    }
  );
  assert.deepEqual(networkError, {
    ok: false,
    unavailable: false,
    error: "Network down",
  });
});

test("sendSubagentFollowUp forwards agentContext when provided for legacy or unpersisted agents", async () => {
  let body: Record<string, unknown> | null = null;
  const res = await sendSubagentFollowUp(
    {
      conversationId: "conv-legacy",
      subagentId: "researcher-1",
      message: "Check queue churn",
      mode: "continue",
      agentContext: {
        name: "Researcher",
        role: "Explorer",
        objective: "Compare queues",
        summary: "Event-driven reduces polling.",
      },
    },
    async () => "tok-1",
    async (_url, init) => {
      body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(
        JSON.stringify({ ok: true, status: "replied", reply: "Detail on churn.", run: null }),
        { status: 200 }
      );
    }
  );
  assert.equal(res.ok, true);
  assert.deepEqual(body?.["agentContext"], {
    name: "Researcher",
    role: "Explorer",
    objective: "Compare queues",
    summary: "Event-driven reduces polling.",
  });
});

test("consumeChatStream aborts immediately on AbortSignal even when reader.cancel hangs", async () => {
  const controller = new AbortController();
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(streamController) {
        streamController.enqueue(
          new TextEncoder().encode('event: token\ndata: {"delta":"Partial"}\n\n')
        );
      },
      cancel() {
        return new Promise<void>(() => undefined);
      },
    })
  );

  setTimeout(() => controller.abort(), 15);
  const startedAt = Date.now();
  await assert.rejects(
    consumeChatStream(
      response,
      () => undefined,
      () => undefined,
      {
        signal: controller.signal,
      }
    ),
    (err: unknown) => err instanceof Error && err.name === "AbortError"
  );
  assert.ok(Date.now() - startedAt < 1_000, "abort should not hang on stalled stream/cancel");
});

test("consumeChatStream throws StreamStallError when no data or heartbeat arrives within idleTimeoutMs", async () => {
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(streamController) {
        streamController.enqueue(
          new TextEncoder().encode('event: token\ndata: {"delta":"Start"}\n\n')
        );
      },
    })
  );

  const startedAt = Date.now();
  await assert.rejects(
    consumeChatStream(
      response,
      () => undefined,
      () => undefined,
      {
        idleTimeoutMs: 40,
      }
    ),
    (err: unknown) => err instanceof StreamStallError && err.name === "StreamStallError"
  );
  assert.ok(Date.now() - startedAt < 500, "stall timeout should fire promptly");
});

test("consumeChatStream fires onActivity on SSE ping comments so keepalives prevent false stalls", async () => {
  let activityCalls = 0;
  const encoder = new TextEncoder();
  const response = new Response(
    new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(encoder.encode(": ping\n\n"));
        await new Promise((r) => setTimeout(r, 25));
        controller.enqueue(encoder.encode(": ping\n\n"));
        await new Promise((r) => setTimeout(r, 25));
        controller.enqueue(
          encoder.encode(
            'event: token\ndata: {"delta":"Done"}\n\nevent: done\ndata: {"content":"Done"}\n\n'
          )
        );
        controller.close();
      },
    })
  );

  let eventActivityCalls = 0;
  const content = await consumeChatStream(
    response,
    () => undefined,
    () => undefined,
    {
      idleTimeoutMs: 60,
      onActivity: () => {
        activityCalls += 1;
      },
      onEventActivity: () => {
        eventActivityCalls += 1;
      },
    }
  );
  assert.equal(content, "Done");
  assert.ok(activityCalls >= 3, `expected at least 3 activity callbacks, got ${activityCalls}`);
  assert.equal(
    eventActivityCalls,
    2,
    "onEventActivity must fire only on real SSE frames (token + done), not : ping keepalives"
  );
});

test("consumeChatStream throws StreamStallError for stalled AI SDK UI streams within idleTimeoutMs", async () => {
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            `${aiSdkChunk("start")}\n\n${aiSdkChunk("text-start", { id: "t1" })}\n\n`
          )
        );
      },
    }),
    { headers: { "x-vercel-ai-ui-message-stream": "v1" } }
  );

  const startedAt = Date.now();
  await assert.rejects(
    consumeChatStream(
      response,
      () => undefined,
      () => undefined,
      {
        idleTimeoutMs: 40,
      }
    ),
    (err: unknown) => err instanceof StreamStallError && err.name === "StreamStallError"
  );
  assert.ok(Date.now() - startedAt < 500, "AI SDK stall timeout should fire promptly");
});

test("cancelSubagent distinguishes a pending stop from worker confirmation", async () => {
  for (const status of ["pending", "cancelled", "already_settled"] as const) {
    assert.equal(
      await cancelSubagent(
        "swarm",
        "agent",
        "owner",
        async () => "token",
        async () => Response.json({ status }, { status: status === "pending" ? 202 : 200 })
      ),
      status
    );
  }
});

test("patch review API helpers call authenticated endpoints, parse payloads, handle conflicts, and retain diffs", async () => {
  const digest = "a".repeat(64);
  const samplePatch = {
    subagentId: "sub-1",
    role: "Implementer",
    typeName: "implementer",
    exportPath: "subagent-exports/sub-1",
    provenance: {
      requestedMode: "worktree" as const,
      mode: "worktree" as const,
      gitRepository: true,
      baseRevision: "abc12345",
    },
    changedFiles: [{ path: "src/a.ts", status: "modified" as const }],
    commandRuns: [{ command: "node --test", exitCode: 0, ranAt: 100 }],
    digest,
    exportedAt: 100,
    applied: false,
  };
  const withDiff = {
    ...samplePatch,
    changedFiles: [
      {
        path: "src/a.ts",
        status: "modified" as const,
        diff: "--- a/src/a.ts\n+++ b/src/a.ts\n-1\n+2",
      },
    ],
  };

  const requests: Array<{ url: string; method?: string; body?: unknown; headers: Headers }> = [];
  const token = async () => "patch-tok";
  const fetcher: typeof fetch = async (input, init) => {
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    requests.push({
      url: String(input),
      method: init?.method,
      body,
      headers: new Headers(init?.headers),
    });
    const url = String(input);
    if (url.endsWith("/patches")) {
      return Response.json({ patches: [samplePatch] });
    }
    if (url.endsWith("/patches/sub%2F1")) {
      return Response.json({ patch: withDiff });
    }
    if (url.endsWith("/apply")) {
      return Response.json({ error: "Parent changed", conflicts: ["src/a.ts"] }, { status: 409 });
    }
    if (url.endsWith("/verify")) {
      return Response.json({
        verification: {
          command: "npm test",
          exitCode: 0,
          passed: true,
          verifiedAt: 200,
          patchDigest: digest,
          basis: "parent",
        },
        patch: samplePatch,
      });
    }
    if (url.endsWith("/comments")) {
      return Response.json({
        comment: { id: "c1", body: "Looks clean", filePath: "src/a.ts", createdAt: 300 },
        patch: {
          ...samplePatch,
          comments: [{ id: "c1", body: "Looks clean", filePath: "src/a.ts", createdAt: 300 }],
        },
      });
    }
    if (url.endsWith("/request-revision")) {
      return Response.json({
        patch: {
          ...samplePatch,
          version: 1,
          revisionRequest: { note: "Use a constant", requestedAt: 400 },
          history: [],
        },
      });
    }
    if (url.endsWith("/rollback")) {
      return Response.json({
        restoredFiles: ["src/a.ts"],
        removedFiles: [],
        patch: { ...samplePatch, applied: false, rolledBack: true },
      });
    }
    return Response.json({ patch: { ...samplePatch, rejected: true } });
  };

  const list = await fetchConversationPatches("conv/1", "u1", token, fetcher);
  assert.equal(list.length, 1);
  assert.equal(list[0]!.subagentId, "sub-1");

  const detail = await fetchConversationPatchDetail("conv/1", "sub/1", "u1", token, fetcher);
  assert.match(detail?.changedFiles[0]?.diff ?? "", /\+2/);

  const conflict = await applyConversationPatch(
    {
      conversationId: "conv/1",
      subagentId: "sub-1",
      digest,
      files: ["src/a.ts"],
      expectedUserId: "u1",
    },
    token,
    fetcher
  );
  assert.equal(conflict.ok, false);
  if (!conflict.ok) {
    assert.deepEqual(conflict.conflicts, ["src/a.ts"]);
  }

  const verified = await verifyConversationPatch(
    {
      conversationId: "conv/1",
      subagentId: "sub-1",
      digest,
      command: "npm test",
      expectedUserId: "u1",
    },
    token,
    fetcher
  );
  assert.equal(verified.ok, true);
  if (verified.ok) {
    assert.equal(verified.verification?.passed, true);
  }

  const commented = await commentConversationPatch(
    {
      conversationId: "conv/1",
      subagentId: "sub-1",
      digest,
      body: "Looks clean",
      filePath: "src/a.ts",
      expectedUserId: "u1",
    },
    token,
    fetcher
  );
  assert.equal(commented.ok, true);
  if (commented.ok) {
    assert.equal(commented.comment?.filePath, "src/a.ts");
  }

  const rejected = await rejectConversationPatch(
    { conversationId: "conv/1", subagentId: "sub-1", digest, expectedUserId: "u1" },
    token,
    fetcher
  );
  assert.equal(rejected.ok, true);

  const rolledBack = await rollbackConversationPatch(
    {
      conversationId: "conv/1",
      subagentId: "sub-1",
      digest,
      files: ["src/a.ts"],
      expectedUserId: "u1",
    },
    token,
    fetcher
  );
  assert.equal(rolledBack.ok, true);
  if (rolledBack.ok) {
    assert.deepEqual(rolledBack.restoredFiles, ["src/a.ts"]);
    assert.equal(rolledBack.patch?.rolledBack, true);
  }

  assert.equal(requests[0]!.headers.get("Authorization"), "Bearer patch-tok");
  assert.equal(requests[0]!.headers.get("X-Expected-User-Id"), "u1");
  assert.deepEqual(requests[2]!.body, { digest, files: ["src/a.ts"] });
  assert.deepEqual(requests[3]!.body, { digest, command: "npm test" });
  assert.deepEqual(requests[4]!.body, { digest, body: "Looks clean", filePath: "src/a.ts" });

  const revised = await requestConversationPatchRevision(
    {
      conversationId: "conv/1",
      subagentId: "sub-1",
      digest,
      note: "  Use a constant ",
      expectedUserId: "u1",
    },
    token,
    fetcher
  );
  assert.equal(revised.ok, true);
  if (revised.ok) assert.equal(revised.patch?.revisionRequest?.note, "Use a constant");
  assert.deepEqual(requests.at(-1)!.body, { digest, note: "Use a constant" });
  assert.match(requests.at(-1)!.url, /\/patches\/sub-1\/request-revision$/);

  // Diff preservation retains diffs for same digest and discards them when digest changes.
  const retained = mergePatchPreviewPreservingDiffs(detail!, { ...samplePatch, applied: true });
  assert.match(retained.changedFiles[0]?.diff ?? "", /\+2/);
  const dropped = mergePatchPreviewPreservingDiffs(detail!, {
    ...samplePatch,
    digest: "b".repeat(64),
  });
  assert.equal(dropped.changedFiles[0]?.diff, undefined);
});

test("workspace clients build filtered URLs, validate payloads and fail closed", async () => {
  const urls: string[] = [];
  const token = async () => "tok";
  const session = {
    id: "child-1",
    conversationId: "conv-1",
    conversationTitle: "Plan",
    projectId: "p1",
    ownerId: "u1",
    parentRunId: "run-1",
    parentAgentId: null,
    role: "Researcher",
    typeName: "research",
    objective: "Survey",
    status: "running",
    statusBucket: "active",
    toolEventsCount: 2,
    startedAt: 1,
    updatedAt: 2,
    finishedAt: null,
    deepLink: "/chat?conversation=conv-1&run=run-1&child=child-1",
  };
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    urls.push(`${init?.method ?? "GET"} ${url}`);
    if (url.startsWith("/api/chat/workspace/sessions")) {
      return new Response(JSON.stringify({ sessions: [session, { id: "broken" }] }));
    }
    if (url.endsWith("/branch")) {
      assert.equal(init?.body, JSON.stringify({ prompt: "Go on" }));
      return new Response(
        JSON.stringify({
          conversation: { id: "conv-2", title: "Researcher · branch" },
          branchUrl: "/chat?conversation=conv-2",
        }),
        { status: 201 }
      );
    }
    return new Response(
      JSON.stringify({
        run: {
          ...session,
          toolEvents: [],
          messages: [],
          metadata: {
            modelId: "claude-haiku-5-5",
            providerId: "anthropic",
            contextManifest: { workspaceMode: "snapshot", basePath: "/srv/x" },
            steeringReceipts: [{ id: "s1", message: "m", status: "applied", createdAt: 1 }],
          },
        },
        attempts: [
          { id: "child-1", attemptNumber: 1, kind: "initial", status: "completed", startedAt: 1 },
          { id: "bad" },
        ],
        statusBucket: "finished",
        deepLink: session.deepLink,
      })
    );
  };

  const sessions = await fetchWorkspaceSessions(
    { status: "awaiting_approval", projectId: "unassigned", q: " vendors ", limit: 500 },
    "u1",
    token,
    fetcher
  );
  assert.deepEqual(
    sessions.map((item) => item.id),
    ["child-1"]
  );
  assert.equal(
    urls[0],
    "GET /api/chat/workspace/sessions?status=awaiting_approval&projectId=unassigned&q=vendors&limit=200"
  );
  await fetchWorkspaceSessions({ status: "all", projectId: "all" }, "u1", token, fetcher);
  assert.equal(urls[1], "GET /api/chat/workspace/sessions");

  const detail = await fetchConversationSubagentDetail("conv-1", "child/1", "u1", token, fetcher);
  assert.equal(urls[2], "GET /api/chat/conversations/conv-1/subagents/child%2F1");
  assert.equal(detail?.statusBucket, "finished");
  assert.equal(detail?.attempts.length, 1);
  assert.equal(detail?.run.metadata?.modelId, "claude-haiku-5-5");
  assert.deepEqual(detail?.run.metadata?.contextManifest, { workspaceMode: "snapshot" });
  assert.equal(detail?.run.attempts?.[0]?.kind, "initial");

  const branched = await branchConversationSubagent(
    "conv-1",
    "child-1",
    { prompt: "Go on" },
    "u1",
    token,
    fetcher
  );
  assert.deepEqual(branched, {
    ok: true,
    conversationId: "conv-2",
    title: "Researcher · branch",
    branchUrl: "/chat?conversation=conv-2",
    conversation: { id: "conv-2", title: "Researcher · branch" },
  });

  const failing: typeof fetch = async () =>
    new Response(JSON.stringify({ error: "Subagent run not found." }), { status: 404 });
  assert.deepEqual(await fetchWorkspaceSessions({}, "u1", token, failing), []);
  assert.equal(await fetchConversationSubagentDetail("c", "s", "u1", token, failing), null);
  assert.deepEqual(await branchConversationSubagent("c", "s", {}, "u1", token, failing), {
    ok: false,
    error: "Subagent run not found.",
  });
});

test("fetchWorkspaceApprovals validates grouped permission and patch items and handles failures", async () => {
  const token = async () => "tok";
  const urls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    urls.push(`${init?.method ?? "GET"} ${String(input)}`);
    return new Response(
      JSON.stringify({
        approvals: [
          {
            id: "perm:run-1:perm-1",
            kind: "permission",
            conversationId: "conv-1",
            conversationTitle: "Fix build",
            projectId: "proj-1",
            runId: "run-1",
            requester: "Sara",
            title: "Run shell command",
            affectedResources: ["npm test"],
            action: "run_command",
            resource: "bash",
            target: "npm test",
            providerId: "anthropic",
            modelId: "claude-sonnet-5.5",
            permissionId: "perm-1",
            createdAt: 100,
            deepLink: "/chat?conversation=conv-1&run=run-1",
          },
        ],
        counts: { total: 1, permission: 1, patchReview: 0 },
      }),
      { status: 200 }
    );
  };

  const result = await fetchWorkspaceApprovals(
    { kind: "permission", projectId: "proj-1", q: "test" },
    "u1",
    token,
    fetcher
  );
  assert.equal(
    urls[0],
    "GET /api/chat/workspace/approvals?kind=permission&projectId=proj-1&q=test"
  );
  assert.equal(result.approvals.length, 1);
  assert.equal(result.counts.permission, 1);

  const failing: typeof fetch = async () => new Response("err", { status: 500 });
  assert.deepEqual(await fetchWorkspaceApprovals({}, "u1", token, failing), {
    approvals: [],
    counts: { total: 0, permission: 0, patchReview: 0 },
  });
});

test("fetchWorkspaceSpend validates dashboard response and falls back cleanly on error", async () => {
  const token = async () => "tok";
  const urls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    urls.push(`${init?.method ?? "GET"} ${String(input)}`);
    return new Response(
      JSON.stringify({
        ownerId: "u1",
        totals: {
          inputTokens: 100,
          outputTokens: 50,
          totalTokens: 150,
          unpricedTokens: 0,
          estimatedCostUsd: 0.0012,
          runsCount: 1,
          measuredRunsCount: 1,
          unpricedRunsCount: 0,
          activeRunsCount: 0,
        },
        entries: [
          {
            id: "r1",
            conversationId: "c1",
            conversationTitle: "Plan",
            projectId: "p1",
            role: "Researcher",
            status: "completed",
            providerId: "anthropic",
            modelId: "claude-sonnet-5.5",
            usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
            estimatedCostUsd: 0.0012,
            updatedAt: 100,
            deepLink: "/chat?conversation=c1&child=r1",
          },
        ],
      }),
      { status: 200 }
    );
  };

  const result = await fetchWorkspaceSpend({ projectId: "p1", q: "plan" }, "u1", token, fetcher);
  assert.equal(urls[0], "GET /api/chat/workspace/spend?projectId=p1&q=plan");
  assert.equal(result.totals.totalTokens, 150);
  assert.equal(result.totals.estimatedCostUsd, 0.0012);
  assert.equal(result.bounds, undefined);

  const failing: typeof fetch = async () => new Response("err", { status: 500 });
  const fallback = await fetchWorkspaceSpend({}, "u1", token, failing);
  assert.equal(fallback.totals.runsCount, 0);
  assert.deepEqual(fallback.entries, []);
});

test("team preset CRUD clients parse validated responses and surface backend errors", async () => {
  const token = async () => "tok";
  const calls: string[] = [];
  const preset = {
    id: "11111111-1111-4111-8111-111111111111",
    ownerId: "u1",
    name: "Review Team",
    description: "Mixed models",
    projectId: null,
    members: [
      {
        id: "researcher",
        name: "Researcher",
        typeName: "research" as const,
        role: "Researcher",
        objective: "Gather facts",
        providerId: "anthropic" as const,
        modelId: "claude-sonnet-4-6",
      },
    ],
    createdAt: 100,
    updatedAt: 200,
  };

  const fetcher: typeof fetch = async (input, init) => {
    const method = init?.method ?? "GET";
    const url = String(input);
    calls.push(`${method} ${url}`);
    if (method === "GET") {
      return new Response(JSON.stringify({ teams: [preset] }), { status: 200 });
    }
    if (method === "POST" || method === "PATCH") {
      return new Response(JSON.stringify({ team: preset }), {
        status: method === "POST" ? 201 : 200,
      });
    }
    if (method === "DELETE") {
      return new Response(JSON.stringify({ deleted: true }), { status: 200 });
    }
    return new Response("unexpected", { status: 500 });
  };

  const list = await fetchTeamPresets({ projectId: "p1" }, "u1", token, fetcher);
  assert.equal(list.length, 1);
  assert.equal(list[0]?.name, "Review Team");

  const created = await createTeamPreset(
    { name: preset.name, description: preset.description, members: preset.members },
    "u1",
    token,
    fetcher
  );
  assert.equal(created.ok, true);

  const updated = await updateTeamPreset(preset.id, { name: "Renamed" }, "u1", token, fetcher);
  assert.equal(updated.ok, true);

  const removed = await deleteTeamPreset(preset.id, "u1", token, fetcher);
  assert.equal(removed.ok, true);
  assert.deepEqual(calls, [
    "GET /api/chat/workspace/teams?projectId=p1",
    "POST /api/chat/workspace/teams",
    `PATCH /api/chat/workspace/teams/${preset.id}`,
    `DELETE /api/chat/workspace/teams/${preset.id}`,
  ]);
});

test("runSelectiveTeamRerun parses SelectiveRerunResponse and returns 409 conflict messages", async () => {
  const token = async () => "tok";
  const seen: Array<{ url: string; body: unknown }> = [];
  const fetcher: typeof fetch = async (input, init) => {
    seen.push({ url: String(input), body: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(
      JSON.stringify({
        conversationId: "conv-1",
        teamPresetId: "11111111-1111-4111-8111-111111111111",
        parentRunId: "run-1",
        rerunMembers: [
          {
            memberId: "researcher",
            name: "Researcher",
            role: "Researcher",
            action: "rerun",
            reason: "disputed",
            status: "completed",
            providerId: "anthropic",
            modelId: "claude-sonnet-4-6",
            summary: "Updated findings",
          },
        ],
        reusedMembers: [
          {
            memberId: "analyst",
            name: "Analyst",
            role: "Analyst",
            action: "reused",
            reason: "settled",
            status: "completed",
            summary: "Kept findings",
          },
        ],
        verifierConclusion: "All claims verified.",
        reexecutedCount: 1,
        reusedCount: 1,
      }),
      { status: 200 }
    );
  };

  const ok = await runSelectiveTeamRerun(
    {
      conversationId: "conv-1",
      request: {
        teamPresetId: "11111111-1111-4111-8111-111111111111",
        parentRunId: "run-1",
        disputedMemberIds: ["researcher"],
        instruction: "Re-check numbers",
        model: "gemini-2.5-flash",
      },
      expectedUserId: "u1",
    },
    token,
    fetcher
  );
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.response.reexecutedCount, 1);
    assert.equal(ok.response.reusedCount, 1);
    assert.equal(ok.response.verifierConclusion, "All claims verified.");
  }
  assert.equal(seen[0]?.url, "/api/chat/conversations/conv-1/selective-rerun");

  const conflictFetcher: typeof fetch = async () =>
    new Response(JSON.stringify({ error: "Cannot selectively re-run while members are active." }), {
      status: 409,
    });
  const conflict = await runSelectiveTeamRerun(
    {
      conversationId: "conv-1",
      request: {
        teamPresetId: "11111111-1111-4111-8111-111111111111",
        model: "gemini-2.5-flash",
      },
      expectedUserId: "u1",
    },
    token,
    conflictFetcher
  );
  assert.equal(conflict.ok, false);
  if (!conflict.ok) {
    assert.equal(conflict.status, 409);
    assert.match(conflict.error, /active/i);
  }
});
