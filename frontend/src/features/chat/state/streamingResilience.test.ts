import assert from "node:assert/strict";
import test from "node:test";
import {
  authenticatedChatFetch,
  consumeChatStream,
  StreamStallError,
} from "../../../app/api/chatApi";
import { createSseFrameScanner, type SseFrame } from "../../../app/api/sseStreamScanner";
import { chatConversationStore } from "./chatConversationStore";
import {
  attemptReconnectStream,
  clearResumableChatRun,
  createStreamTextPacer,
  fetchWithBoundedConnectTimeout,
  markRunStoppedByUser,
  resumeActiveChatRun,
} from "./chatRunExecutor";
import { nextSliceEnd } from "../components/pacedText";
import { chatRunStore } from "./chatRunStore";

const encoder = new TextEncoder();

function installMockSessionStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  const previousWindow = (globalThis as { window?: unknown }).window;
  const previousStorage = (globalThis as { sessionStorage?: unknown }).sessionStorage;
  const storage = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
  (globalThis as { window?: unknown }).window = { sessionStorage: storage };
  (globalThis as { sessionStorage?: unknown }).sessionStorage = storage;
  return () => {
    if (previousWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = previousWindow;
    }
    if (previousStorage === undefined) {
      delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
    } else {
      (globalThis as { sessionStorage?: unknown }).sessionStorage = previousStorage;
    }
  };
}

function makeConversation(id: string) {
  return {
    id,
    title: `Chat ${id}`,
    model: "gemini-3.5-flash-lite" as const,
    messages: [
      {
        id: `u-${id}`,
        role: "user" as const,
        content: "Explain distributed consensus",
        timestamp: new Date().toISOString(),
      },
    ],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

function createSseStreamResponse(
  chunks: Array<string | { delayMs: number; text: string }>,
  headers: Record<string, string> = { "Content-Type": "text/event-stream" }
): Response {
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for (const chunk of chunks) {
          if (typeof chunk === "string") {
            controller.enqueue(encoder.encode(chunk));
          } else {
            await new Promise((resolve) => setTimeout(resolve, chunk.delayMs));
            controller.enqueue(encoder.encode(chunk.text));
          }
        }
        controller.close();
      } catch {
        // Ignore if cancelled by consumer.
      }
    },
  });
  return new Response(stream, { status: 200, headers });
}

test("pressure: blackholed silent stream rejects with StreamStallError within idleTimeoutMs", async () => {
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      cancelled = true;
    },
  });
  const response = new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });

  const startedAt = Date.now();
  await assert.rejects(
    consumeChatStream(
      response,
      () => undefined,
      () => undefined,
      {
        idleTimeoutMs: 60,
      }
    ),
    (err: unknown) => err instanceof StreamStallError
  );
  const elapsed = Date.now() - startedAt;
  assert.ok(elapsed < 500, `Expected stall detection under 500ms, took ${elapsed}ms`);
  assert.equal(cancelled, true, "Stalled reader must be cancelled cleanly");
});

test("pressure: zombie : ping keepalive-only stream is caught by eventIdleTimeoutMs", async () => {
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let rawActivityCount = 0;
  let eventActivityCount = 0;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(": open\n\n"));
      pingTimer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          if (pingTimer) clearInterval(pingTimer);
        }
      }, 15);
    },
    cancel() {
      if (pingTimer) clearInterval(pingTimer);
    },
  });
  const response = new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });

  try {
    await assert.rejects(
      consumeChatStream(
        response,
        () => undefined,
        () => undefined,
        {
          idleTimeoutMs: 250,
          eventIdleTimeoutMs: 75,
          onActivity: () => {
            rawActivityCount += 1;
          },
          onEventActivity: () => {
            eventActivityCount += 1;
          },
        }
      ),
      (err: unknown) => err instanceof StreamStallError
    );
    assert.ok(rawActivityCount >= 2, "Pings should have arrived on the wire");
    assert.equal(eventActivityCount, 0, "Pings must never count as event activity");
  } finally {
    if (pingTimer) clearInterval(pingTimer);
  }
});

test("pressure: a live run that thinks past eventIdleTimeoutMs survives on server heartbeats", async () => {
  // A reasoning model can stay silent for minutes before its first token. The server proves the
  // run is alive with `event: heartbeat` frames; only bare `: ping` comments mean a zombie.
  const seenEvents: string[] = [];
  let eventActivityCount = 0;
  const heartbeats = Array.from({ length: 8 }, () => ({
    delayMs: 20,
    text: "event: heartbeat\ndata: {}\n\n",
  }));
  const response = createSseStreamResponse([
    ': open\n\nid: 1\nevent: step\ndata: {"stepTitle":"Thinking"}\n\n',
    ...heartbeats,
    'id: 2\nevent: token\ndata: {"delta":"Answer"}\n\nid: 3\nevent: done\ndata: {"content":"Answer"}\n\n',
  ]);

  const content = await consumeChatStream(
    response,
    () => undefined,
    (event) => {
      seenEvents.push(event.type);
    },
    {
      idleTimeoutMs: 1_000,
      eventIdleTimeoutMs: 75,
      onEventActivity: () => {
        eventActivityCount += 1;
      },
    }
  );

  assert.equal(content, "Answer");
  assert.deepEqual(seenEvents, ["step", "token", "done"], "heartbeats are not chat events");
  assert.ok(eventActivityCount >= 8 + 3, "every heartbeat counts as event activity");
});

test("pressure: mid-sentence stall followed by endless : ping keepalives trips StreamStallError", async () => {
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let receivedText = "";

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(
        encoder.encode('id: 1\nevent: token\ndata: {"delta":"The Contract Net Protocol: "}\n\n')
      );
      pingTimer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          if (pingTimer) clearInterval(pingTimer);
        }
      }, 15);
    },
    cancel() {
      if (pingTimer) clearInterval(pingTimer);
    },
  });
  const response = new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });

  try {
    await assert.rejects(
      consumeChatStream(
        response,
        (delta) => {
          receivedText += delta;
        },
        () => undefined,
        {
          idleTimeoutMs: 300,
          eventIdleTimeoutMs: 80,
        }
      ),
      (err: unknown) => err instanceof StreamStallError
    );
    assert.equal(receivedText, "The Contract Net Protocol: ");
  } finally {
    if (pingTimer) clearInterval(pingTimer);
  }
});

test("pressure: AI SDK UI message stream zombie pings are caught by eventIdleTimeoutMs", async () => {
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode('data: {"type":"start"}\n\n'));
      pingTimer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          if (pingTimer) clearInterval(pingTimer);
        }
      }, 15);
    },
    cancel() {
      if (pingTimer) clearInterval(pingTimer);
    },
  });
  const response = new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream",
      "x-vercel-ai-ui-message-stream": "v1",
    },
  });

  try {
    await assert.rejects(
      consumeChatStream(
        response,
        () => undefined,
        () => undefined,
        {
          idleTimeoutMs: 300,
          eventIdleTimeoutMs: 75,
        }
      ),
      (err: unknown) => err instanceof StreamStallError
    );
  } finally {
    if (pingTimer) clearInterval(pingTimer);
  }
});

test("pressure: hanging getAccessToken aborts immediately when Stop signal fires", async () => {
  const controller = new AbortController();
  const neverResolvingToken = () => new Promise<string | null>(() => undefined);

  setTimeout(() => controller.abort(), 30);
  const startedAt = Date.now();
  await assert.rejects(
    authenticatedChatFetch(
      "/api/chat/stream",
      { method: "POST", signal: controller.signal },
      "user-1",
      neverResolvingToken,
      async () => new Response("ok"),
      5_000
    ),
    (err: unknown) => err instanceof Error && err.name === "AbortError"
  );
  const elapsed = Date.now() - startedAt;
  assert.ok(elapsed < 400, `Expected immediate abort, took ${elapsed}ms`);
});

test("pressure: hanging getAccessToken times out cleanly instead of deadlocking", async () => {
  const neverResolvingToken = () => new Promise<string | null>(() => undefined);
  const startedAt = Date.now();
  await assert.rejects(
    authenticatedChatFetch(
      "/api/conversations/conv-1/messages",
      { method: "POST" },
      "user-1",
      neverResolvingToken,
      async () => new Response("ok"),
      60
    ),
    /Authentication timed out/
  );
  const elapsed = Date.now() - startedAt;
  assert.ok(elapsed < 500, `Expected token timeout under 500ms, took ${elapsed}ms`);
});

test("pressure: 10,000-delta token burst with multibyte UTF-8 and arbitrary byte splits drops zero chars", async () => {
  const totalDeltas = 10_000;
  const alphabet = ["a", "B", "3", " ", "🚀", "é", "\n"];
  let expected = "";
  const frameChunks: string[] = [];
  for (let i = 0; i < totalDeltas; i += 1) {
    const ch = alphabet[i % alphabet.length]!;
    expected += ch;
    frameChunks.push(`id: ${i + 1}\nevent: token\ndata: ${JSON.stringify({ delta: ch })}\n\n`);
  }
  frameChunks.push(
    `id: ${totalDeltas + 1}\nevent: done\ndata: ${JSON.stringify({ content: expected })}\n\n`
  );
  const fullBytes = encoder.encode(frameChunks.join(""));

  // Slice into weird prime-sized byte chunks (137 bytes) to split multibyte UTF-8 & SSE frames mid-byte.
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const step = 137;
      for (let offset = 0; offset < fullBytes.byteLength; offset += step) {
        controller.enqueue(fullBytes.subarray(offset, offset + step));
      }
      controller.close();
    },
  });
  const response = new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });

  let streamed = "";
  let deltaCount = 0;
  const startedAt = Date.now();
  const finalContent = await consumeChatStream(response, (delta) => {
    streamed += delta;
    deltaCount += 1;
  });
  const elapsed = Date.now() - startedAt;

  assert.equal(deltaCount, totalDeltas);
  assert.equal(streamed, expected);
  assert.equal(finalContent, expected);
  assert.ok(elapsed < 3_000, `10k-delta burst should complete well under 3s, took ${elapsed}ms`);
});

test("pressure: resumeActiveChatRun recovers mid-sentence drop via Last-Event-ID replay and settles cleanly", async () => {
  const convId = "conv-chaos-reconnect";
  const runId = "run-chaos-reconnect-1";
  const pointerKey = `sara:active-stream:${convId}`;
  const restoreStorage = installMockSessionStorage({
    [pointerKey]: JSON.stringify({
      runId,
      steerToken: "steer-tok-1",
      lastEventId: "0",
      conversationId: convId,
      startedAt: Date.now(),
    }),
  });

  try {
    chatRunStore.setIdentity("user-chaos");
    chatConversationStore.setConversations([makeConversation(convId)]);

    let fetchCount = 0;
    const seenLastEventIds: string[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/messages")) {
        return new Response(JSON.stringify({ message: { id: "saved-msg-1", sequence: 2 } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      fetchCount += 1;
      const headers = new Headers(init?.headers);
      seenLastEventIds.push(headers.get("Last-Event-ID") ?? "");
      if (fetchCount === 1) {
        // First connection emits partial sentence and drops abruptly without `done`.
        return createSseStreamResponse([
          'id: 1\nevent: token\ndata: {"delta":"The Contract Net "}\n\n',
        ]);
      }
      // Reconnect replays the rest and finishes cleanly.
      return createSseStreamResponse([
        'id: 2\nevent: token\ndata: {"delta":"Protocol coordinates agents."}\n\n',
        'id: 3\nevent: done\ndata: {"content":"The Contract Net Protocol coordinates agents."}\n\n',
      ]);
    };

    const resumed = await resumeActiveChatRun({
      conversationId: convId,
      user: { uid: "user-chaos" },
      model: "gemini-3.5-flash-lite",
      fetcher: mockFetch,
      getAccessToken: async () => "token-chaos",
    });

    assert.equal(resumed, true);
    assert.equal(fetchCount, 2, "Should reconnect once after premature stream close");
    assert.deepEqual(seenLastEventIds, ["0", "1"]);

    const run = chatRunStore.getRun(convId);
    assert.equal(run?.status, "completed");
    assert.equal(run?.streamSettled, true);
    const conv = chatConversationStore.getSnapshot().conversations.find((c) => c.id === convId);
    const lastMsg = conv?.messages[conv.messages.length - 1];
    assert.equal(lastMsg?.content, "The Contract Net Protocol coordinates agents.");
    assert.equal(lastMsg?.isStreaming, false);
  } finally {
    clearResumableChatRun(convId);
    chatRunStore.setIdentity(null);
    restoreStorage();
  }
});

test("pressure: resumeActiveChatRun settles composer even when post-stream save endpoint returns 500", async () => {
  const convId = "conv-chaos-save-fail";
  const runId = "run-chaos-save-fail-1";
  const restoreStorage = installMockSessionStorage({
    [`sara:active-stream:${convId}`]: JSON.stringify({
      runId,
      steerToken: "steer-tok-2",
      lastEventId: "0",
      conversationId: convId,
      startedAt: Date.now(),
    }),
  });

  try {
    chatRunStore.setIdentity("user-chaos");
    chatConversationStore.setConversations([makeConversation(convId)]);

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/messages")) {
        return new Response(JSON.stringify({ error: "DB down" }), { status: 500 });
      }
      return createSseStreamResponse([
        'id: 1\nevent: token\ndata: {"delta":"Recovered reply"}\n\n',
        'id: 2\nevent: done\ndata: {"content":"Recovered reply"}\n\n',
      ]);
    };

    const resumed = await resumeActiveChatRun({
      conversationId: convId,
      user: { uid: "user-chaos" },
      model: "gemini-3.5-flash-lite",
      fetcher: mockFetch,
      getAccessToken: async () => "token-chaos",
    });

    assert.equal(resumed, true);
    const run = chatRunStore.getRun(convId);
    assert.equal(run?.status, "completed");
    assert.equal(run?.streamSettled, true, "Composer must never stay locked when save fails");
    assert.ok(run?.saveMessageWarning, "Should surface unsaved reply warning");
  } finally {
    clearResumableChatRun(convId);
    chatRunStore.setIdentity(null);
    restoreStorage();
  }
});

test("pressure: rapid Stop during resumed stream settles immediately and blocks concurrent re-attach", async () => {
  const convId = "conv-chaos-stop-race";
  const runId = "run-chaos-stop-race-1";
  const restoreStorage = installMockSessionStorage({
    [`sara:active-stream:${convId}`]: JSON.stringify({
      runId,
      steerToken: "steer-tok-3",
      lastEventId: "0",
      conversationId: convId,
      startedAt: Date.now(),
    }),
  });

  try {
    chatRunStore.setIdentity("user-chaos");
    chatConversationStore.setConversations([makeConversation(convId)]);

    let pingTimer: ReturnType<typeof setInterval> | undefined;
    const mockFetch: typeof fetch = async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode('id: 1\nevent: token\ndata: {"delta":"Working..."}\n\n')
          );
          pingTimer = setInterval(() => {
            try {
              controller.enqueue(encoder.encode(": ping\n\n"));
            } catch {
              if (pingTimer) clearInterval(pingTimer);
            }
          }, 20);
        },
        cancel() {
          if (pingTimer) clearInterval(pingTimer);
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    };

    const resumePromise = resumeActiveChatRun({
      conversationId: convId,
      user: { uid: "user-chaos" },
      model: "gemini-3.5-flash-lite",
      fetcher: mockFetch,
      getAccessToken: async () => "token-chaos",
    });

    await new Promise((resolve) => setTimeout(resolve, 40));

    // User hits Stop: synchronous tombstone + clear + abort
    clearResumableChatRun(convId);
    markRunStoppedByUser(runId);
    chatRunStore.stopRun(convId);

    const resumed = await resumePromise;
    if (pingTimer) clearInterval(pingTimer);
    assert.equal(resumed, false);

    const run = chatRunStore.getRun(convId);
    assert.equal(run?.status, "stopped");
    assert.equal(run?.streamSettled, true);

    // Even if a stale pointer reappears, a second resumeActiveChatRun must refuse to re-attach.
    globalThis.sessionStorage.setItem(
      `sara:active-stream:${convId}`,
      JSON.stringify({
        runId,
        steerToken: "steer-tok-3",
        lastEventId: "1",
        conversationId: convId,
        startedAt: Date.now(),
      })
    );
    let secondFetchCalled = false;
    const secondResume = await resumeActiveChatRun({
      conversationId: convId,
      user: { uid: "user-chaos" },
      model: "gemini-3.5-flash-lite",
      fetcher: async () => {
        secondFetchCalled = true;
        return new Response("", { status: 200 });
      },
      getAccessToken: async () => "token-chaos",
    });
    assert.equal(secondResume, false);
    assert.equal(secondFetchCalled, false);
  } finally {
    clearResumableChatRun(convId);
    chatRunStore.setIdentity(null);
    restoreStorage();
  }
});

test("pressure: 3 concurrent parallel streams under mixed chaos isolate cleanly and all settle", async () => {
  const convA = "conv-parallel-a";
  const convB = "conv-parallel-b";
  const convC = "conv-parallel-c";
  const restoreStorage = installMockSessionStorage({
    [`sara:active-stream:${convA}`]: JSON.stringify({
      runId: "run-par-a",
      steerToken: "tok-a",
      lastEventId: "0",
      conversationId: convA,
      startedAt: Date.now(),
    }),
    [`sara:active-stream:${convB}`]: JSON.stringify({
      runId: "run-par-b",
      steerToken: "tok-b",
      lastEventId: "0",
      conversationId: convB,
      startedAt: Date.now(),
    }),
    [`sara:active-stream:${convC}`]: JSON.stringify({
      runId: "run-par-c",
      steerToken: "tok-c",
      lastEventId: "0",
      conversationId: convC,
      startedAt: Date.now(),
    }),
  });

  let timerC: ReturnType<typeof setInterval> | undefined;
  try {
    chatRunStore.setIdentity("user-parallel");
    chatConversationStore.setConversations([
      makeConversation(convA),
      makeConversation(convB),
      makeConversation(convC),
    ]);

    let bAttempts = 0;
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/messages")) {
        return new Response(JSON.stringify({ message: { id: "saved-ok", sequence: 2 } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("run-par-a")) {
        const chunks: string[] = [];
        let full = "";
        for (let i = 0; i < 200; i += 1) {
          const piece = `A${i} `;
          full += piece;
          chunks.push(`id: ${i + 1}\nevent: token\ndata: ${JSON.stringify({ delta: piece })}\n\n`);
        }
        chunks.push(`id: 201\nevent: done\ndata: ${JSON.stringify({ content: full })}\n\n`);
        return createSseStreamResponse(chunks);
      }
      if (url.includes("run-par-b")) {
        bAttempts += 1;
        if (bAttempts === 1) {
          return createSseStreamResponse(['id: 1\nevent: token\ndata: {"delta":"B-part1 "}\n\n']);
        }
        return createSseStreamResponse([
          'id: 2\nevent: token\ndata: {"delta":"B-part2"}\n\n',
          'id: 3\nevent: done\ndata: {"content":"B-part1 B-part2"}\n\n',
        ]);
      }
      // run-par-c hangs until stopped
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode('id: 1\nevent: token\ndata: {"delta":"C-partial"}\n\n')
          );
          timerC = setInterval(() => {
            try {
              controller.enqueue(encoder.encode(": ping\n\n"));
            } catch {
              if (timerC) clearInterval(timerC);
            }
          }, 20);
        },
        cancel() {
          if (timerC) clearInterval(timerC);
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    };

    const pA = resumeActiveChatRun({
      conversationId: convA,
      user: { uid: "user-parallel" },
      model: "gemini-3.5-flash-lite",
      fetcher: mockFetch,
      getAccessToken: async () => "tok-par",
    });
    const pB = resumeActiveChatRun({
      conversationId: convB,
      user: { uid: "user-parallel" },
      model: "gemini-3.5-flash-lite",
      fetcher: mockFetch,
      getAccessToken: async () => "tok-par",
    });
    const pC = resumeActiveChatRun({
      conversationId: convC,
      user: { uid: "user-parallel" },
      model: "gemini-3.5-flash-lite",
      fetcher: mockFetch,
      getAccessToken: async () => "tok-par",
    });

    await new Promise((resolve) => setTimeout(resolve, 40));
    clearResumableChatRun(convC);
    markRunStoppedByUser("run-par-c");
    chatRunStore.stopRun(convC);

    const [resA, resB, resC] = await Promise.all([pA, pB, pC]);
    if (timerC) clearInterval(timerC);

    assert.equal(resA, true);
    assert.equal(resB, true);
    assert.equal(resC, false);

    assert.equal(chatRunStore.getRun(convA)?.status, "completed");
    assert.equal(chatRunStore.getRun(convA)?.streamSettled, true);
    assert.equal(chatRunStore.getRun(convB)?.status, "completed");
    assert.equal(chatRunStore.getRun(convB)?.streamSettled, true);
    assert.equal(chatRunStore.getRun(convC)?.status, "stopped");
    assert.equal(chatRunStore.getRun(convC)?.streamSettled, true);

    const convs = chatConversationStore.getSnapshot().conversations;
    const msgB = convs.find((c) => c.id === convB)?.messages.at(-1);
    assert.equal(msgB?.content, "B-part1 B-part2");
  } finally {
    if (timerC) clearInterval(timerC);
    clearResumableChatRun(convA);
    clearResumableChatRun(convB);
    clearResumableChatRun(convC);
    chatRunStore.setIdentity(null);
    restoreStorage();
  }
});

test("pressure: createStreamTextPacer smooths large emoji bursts across frames without splitting UTF-16 surrogates", () => {
  const previousWindow = (globalThis as { window?: unknown }).window;
  const rafCallbacks = new Map<number, (ts: number) => void>();
  let nextRafId = 1;
  (globalThis as { window?: unknown }).window = {
    requestAnimationFrame: (cb: (ts: number) => void) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id: number) => {
      rafCallbacks.delete(id);
    },
  };

  try {
    const chunks: string[] = [];
    const pacer = createStreamTextPacer((chunk) => chunks.push(chunk), 16, {
      backgroundFallbackMs: 0,
      burstSmoothThreshold: 40,
    });
    const payload = "🚀".repeat(200);
    pacer.queue(payload);

    let now = 16;
    let ticks = 0;
    while (rafCallbacks.size > 0 && ticks < 50) {
      const entries = [...rafCallbacks.entries()];
      rafCallbacks.clear();
      for (const [, cb] of entries) {
        cb(now);
      }
      now += 16;
      ticks += 1;
    }
    pacer.flush();

    assert.ok(
      chunks.length >= 3,
      `Expected multi-frame burst smoothing, got ${chunks.length} chunks`
    );
    for (const chunk of chunks) {
      let wellFormed = true;
      for (let i = 0; i < chunk.length; i += 1) {
        const code = chunk.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff) {
          const next = i + 1 < chunk.length ? chunk.charCodeAt(i + 1) : 0;
          if (next < 0xdc00 || next > 0xdfff) {
            wellFormed = false;
            break;
          }
          i += 1;
        } else if (code >= 0xdc00 && code <= 0xdfff) {
          wellFormed = false;
          break;
        }
      }
      assert.equal(wellFormed, true, "Emitted frame chunk split a UTF-16 surrogate pair");
    }
    assert.equal(chunks.join(""), payload);
  } finally {
    if (previousWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = previousWindow;
    }
  }
});

test("pressure: createStreamTextPacer flushes via background-tab fallback timer when rAF is paused", async () => {
  const previousWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => undefined,
  };

  try {
    const chunks: string[] = [];
    const pacer = createStreamTextPacer((chunk) => chunks.push(chunk), 16, {
      backgroundFallbackMs: 40,
    });
    pacer.queue("Hello from background tab!");
    assert.equal(chunks.length, 0, "Should wait for rAF or fallback timer");

    await new Promise((resolve) => setTimeout(resolve, 90));
    assert.equal(chunks.join(""), "Hello from background tab!");
    assert.equal(pacer.getPending(), "");
    pacer.cancel();
  } finally {
    if (previousWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = previousWindow;
    }
  }
});

test("pressure: createSseFrameScanner parses 512KB single frame in 256-byte chunks in O(N) time", () => {
  const frames: SseFrame[] = [];
  const scanner = createSseFrameScanner((frame) => frames.push(frame));
  const bigPayload = JSON.stringify({ content: "x".repeat(512 * 1024) });
  const wire = `id: 99\nevent: done\ndata: ${bigPayload}\n\n`;

  const startedAt = Date.now();
  for (let offset = 0; offset < wire.length; offset += 256) {
    scanner.push(wire.slice(offset, offset + 256));
  }
  scanner.flush();
  const elapsed = Date.now() - startedAt;

  assert.equal(frames.length, 1);
  assert.equal(frames[0]?.event, "done");
  assert.equal(frames[0]?.data, bigPayload);
  assert.ok(elapsed < 500, `Expected O(N) scan under 500ms, took ${elapsed}ms`);
});

test("pressure: attemptReconnectStream survives transient fetch failure + 503 and succeeds on attempt 3", async () => {
  const controller = new AbortController();
  let calls = 0;
  const retryStates: Array<number | null> = [];

  const result = await attemptReconnectStream({
    startAttempt: 0,
    maxAttempts: 3,
    signal: controller.signal,
    isCurrentIdentity: () => true,
    onRetryState: (retry) => retryStates.push(retry ? retry.attempt : null),
    originalError: new Error("stream dropped"),
    baseDelayMs: 5,
    connectTimeoutMs: 100,
    fetchAttempt: async () => {
      calls += 1;
      if (calls === 1) {
        throw new TypeError("Failed to fetch");
      }
      if (calls === 2) {
        return new Response("Service Unavailable", { status: 503 });
      }
      return new Response("ok", { status: 200 });
    },
  });

  assert.equal(calls, 3);
  assert.equal(result.response.status, 200);
  assert.equal(result.nextAttempt, 2);
  assert.deepEqual(retryStates, [1, 2, 3, null]);
});

test("pressure: attemptReconnectStream fails fast on 404 without wasting remaining attempts", async () => {
  const controller = new AbortController();
  let calls = 0;
  const originalError = new Error("stream dropped");

  await assert.rejects(
    attemptReconnectStream({
      startAttempt: 0,
      maxAttempts: 3,
      signal: controller.signal,
      isCurrentIdentity: () => true,
      onRetryState: () => undefined,
      originalError,
      baseDelayMs: 5,
      connectTimeoutMs: 100,
      fetchAttempt: async () => {
        calls += 1;
        return new Response("Not Found", { status: 404 });
      },
    }),
    (err: unknown) => err === originalError
  );
  assert.equal(calls, 1, "404 expired run must fail fast without retrying");
});

test("pressure: attemptReconnectStream times out hung reconnect socket and succeeds on next attempt", async () => {
  const controller = new AbortController();
  let calls = 0;

  const result = await attemptReconnectStream({
    startAttempt: 0,
    maxAttempts: 3,
    signal: controller.signal,
    isCurrentIdentity: () => true,
    onRetryState: () => undefined,
    originalError: new Error("stream dropped"),
    baseDelayMs: 5,
    connectTimeoutMs: 35,
    fetchAttempt: async (attemptSignal) => {
      calls += 1;
      if (calls === 1) {
        // Simulate half-open TCP socket that never responds until connect timeout aborts it.
        return await new Promise<Response>((_resolve, reject) => {
          attemptSignal.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true }
          );
        });
      }
      return new Response("recovered", { status: 200 });
    },
  });

  assert.equal(calls, 2);
  assert.equal(result.response.status, 200);
});

test("pressure: nextSliceEnd never splits UTF-16 surrogate pairs on emoji-only bursts", () => {
  const text = "🚀".repeat(400);
  let cursor = 0;
  let steps = 0;
  while (cursor < text.length && steps < 100) {
    const next = nextSliceEnd(text, cursor);
    assert.ok(next > cursor);
    assert.equal(next % 2, 0, `Slice end ${next} split a UTF-16 surrogate pair`);
    cursor = next;
    steps += 1;
  }
  assert.equal(cursor, text.length);
});

test("pressure: resumeActiveChatRun bounds hung 404 resume-plan lookup and clears stale pointer", async () => {
  const convId = "conv-chaos-hung-plan";
  const runId = "run-chaos-hung-plan-1";
  const pointerKey = `sara:active-stream:${convId}`;
  const restoreStorage = installMockSessionStorage({
    [pointerKey]: JSON.stringify({
      runId,
      steerToken: "steer-tok-plan",
      lastEventId: "5",
      conversationId: convId,
      startedAt: Date.now(),
    }),
  });

  try {
    chatRunStore.setIdentity("user-chaos");
    chatConversationStore.setConversations([makeConversation(convId)]);

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/events")) {
        return new Response("Not Found", { status: 404 });
      }
      // Simulate hung resume-plan socket that only settles when its bounded signal aborts.
      return await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(new DOMException("Aborted", "AbortError")),
          { once: true }
        );
      });
    };

    const startedAt = Date.now();
    const resumed = await resumeActiveChatRun({
      conversationId: convId,
      user: { uid: "user-chaos" },
      model: "gemini-3.5-flash-lite",
      fetcher: mockFetch,
      getAccessToken: async () => "token-chaos",
      connectTimeoutMs: 40,
    });
    const elapsed = Date.now() - startedAt;

    assert.equal(resumed, false);
    assert.ok(elapsed < 400, `Hung resume-plan should time out quickly, took ${elapsed}ms`);
    assert.equal(
      globalThis.sessionStorage.getItem(pointerKey),
      null,
      "Stale 404 resumable pointer must be cleared even when resume-plan times out"
    );
  } finally {
    clearResumableChatRun(convId);
    chatRunStore.setIdentity(null);
    restoreStorage();
  }
});

test("pressure: fetchWithBoundedConnectTimeout keeps Stop signal forwarding active after connect succeeds", async () => {
  const parent = new AbortController();
  const capturedSignals: AbortSignal[] = [];

  const res = await fetchWithBoundedConnectTimeout(
    async (signal) => {
      capturedSignals.push(signal);
      return new Response("ok", { status: 200 });
    },
    parent.signal,
    50
  );
  assert.equal(res.status, 200);
  const capturedSignal = capturedSignals[0];
  assert.ok(capturedSignal);
  assert.equal(capturedSignal.aborted, false);

  // Wait past connectTimeoutMs: timeout must NOT abort an already-connected stream.
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(capturedSignal.aborted, false, "Connect timeout must not fire after headers arrive");

  // User clicks Stop mid-stream: parent abort MUST propagate to cancel the SSE body.
  parent.abort("user_stopped");
  assert.equal(capturedSignal.aborted, true, "Parent Stop signal must remain forwarded");
});
