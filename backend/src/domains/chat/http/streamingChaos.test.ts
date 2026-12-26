import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Request as ExpressRequest, Response as ExpressResponse } from "express";
import {
  endSseResponse,
  handleResumeChatStream,
  MAX_SSE_PENDING_CHARS,
  safeWriteSse,
  SSE_HEARTBEAT_FRAME,
} from "./chat.controller.js";
import {
  clearInMemoryReplaysForTest,
  createChatStreamReplay,
  subscribeChatStreamReplay,
} from "../application/chatStreamReplay.js";
import { consumeSseFrames, type SseFrame } from "../application/swarmToolTurnAdapter.js";
import { consumeSseResponse } from "../providers/llm.service.js";

class MockSseResponse extends EventEmitter {
  destroyed = false;
  writableEnded = false;
  written: string[] = [];
  backpressured = false;

  write(chunk: string): boolean {
    if (this.destroyed || this.writableEnded) return false;
    this.written.push(chunk);
    return !this.backpressured;
  }

  end(): this {
    if (!this.writableEnded) {
      this.writableEnded = true;
      this.emit("finish");
    }
    return this;
  }

  destroy(): this {
    if (!this.destroyed) {
      this.destroyed = true;
      this.emit("close");
    }
    return this;
  }
}

test("pressure: safeWriteSse drops redundant pings while backpressured and destroys socket on overflow", () => {
  const mockRes = new MockSseResponse();
  mockRes.backpressured = true;
  const res = mockRes as unknown as ExpressResponse;

  // First write enters backpressure state.
  safeWriteSse(res, 'event: token\ndata: {"delta":"0"}\n\n');
  assert.equal(mockRes.destroyed, false);

  // 1,000 keepalive pings while backpressured must be dropped, NOT overflow or destroy socket.
  for (let i = 0; i < 1_000; i += 1) {
    safeWriteSse(res, ": ping\n\n");
  }
  assert.equal(mockRes.destroyed, false);

  // Heartbeats are keepalives too: dropped while backpressured, never queued.
  for (let i = 0; i < 1_000; i += 1) {
    safeWriteSse(res, SSE_HEARTBEAT_FRAME);
  }
  assert.equal(mockRes.destroyed, false);
  assert.equal(mockRes.written.includes(SSE_HEARTBEAT_FRAME), false);

  // A client that pauses for a few seconds falls thousands of small token events behind; that
  // is still very little data, so it must stay connected.
  for (let i = 0; i < 5_000; i += 1) {
    safeWriteSse(res, `event: token\ndata: {"delta":"${i}"}\n\n`);
  }
  assert.equal(mockRes.destroyed, false);

  // A client that never drains is dropped once the backlog is genuinely large.
  const block = `event: token\ndata: {"delta":"${"x".repeat(100_000)}"}\n\n`;
  for (let sent = 0; sent <= MAX_SSE_PENDING_CHARS; sent += block.length) {
    safeWriteSse(res, block);
  }
  assert.equal(mockRes.destroyed, true);
});

test("pressure: endSseResponse destroys half-open socket that never drains within drainTimeoutMs", async () => {
  const mockRes = new MockSseResponse();
  mockRes.backpressured = true;
  const res = mockRes as unknown as ExpressResponse;

  safeWriteSse(res, 'event: token\ndata: {"delta":"a"}\n\n');
  safeWriteSse(res, 'event: done\ndata: {"content":"a"}\n\n');

  const startedAt = Date.now();
  endSseResponse(res, 60);

  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(mockRes.destroyed, true, "Hung socket must be destroyed after drain timeout");
  assert.ok(Date.now() - startedAt < 500);
});

test("pressure: endSseResponse flushes queued chunks and ends cleanly when drain fires", async () => {
  const mockRes = new MockSseResponse();
  mockRes.backpressured = true;
  const res = mockRes as unknown as ExpressResponse;

  safeWriteSse(res, 'event: token\ndata: {"delta":"1"}\n\n');
  safeWriteSse(res, 'event: token\ndata: {"delta":"2"}\n\n');
  safeWriteSse(res, 'event: done\ndata: {"content":"12"}\n\n');

  endSseResponse(res, 500);
  assert.equal(mockRes.writableEnded, false);

  // Simulate TCP buffer draining after 20ms.
  await new Promise((resolve) => setTimeout(resolve, 20));
  mockRes.backpressured = false;
  mockRes.emit("drain");

  assert.equal(mockRes.destroyed, false);
  assert.equal(mockRes.writableEnded, true);
  assert.match(mockRes.written.join(""), /"1"[\s\S]*"2"[\s\S]*event: done/);
});

test("pressure: consumeSseFrames aborts zombie upstream sending only : keepalive comments", async () => {
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      timer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
        } catch {
          if (timer) clearInterval(timer);
        }
      }, 15);
    },
    cancel() {
      if (timer) clearInterval(timer);
    },
  });
  const response = new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });

  const frames: SseFrame[] = [];
  const abortController = new AbortController();
  try {
    await assert.rejects(
      consumeSseFrames(response, abortController.signal, (frame) => void frames.push(frame), {
        firstOutputMs: 75,
        betweenFramesMs: 75,
      }),
      (err: unknown) =>
        err instanceof Error &&
        (err as Error & { code?: string }).code === "ETIMEDOUT" &&
        /keepalives only|stalled/i.test(err.message)
    );
    assert.equal(frames.length, 0);
  } finally {
    if (timer) clearInterval(timer);
  }
});

test("pressure: consumeSseFrames detects mid-stream stall after initial frame followed by keepalives", async () => {
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode('data: {"text":"partial"}\n\n'));
      timer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
        } catch {
          if (timer) clearInterval(timer);
        }
      }, 15);
    },
    cancel() {
      if (timer) clearInterval(timer);
    },
  });
  const response = new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });

  const frames: SseFrame[] = [];
  const abortController = new AbortController();
  try {
    await assert.rejects(
      consumeSseFrames(response, abortController.signal, (frame) => void frames.push(frame), {
        firstOutputMs: 75,
        betweenFramesMs: 75,
      }),
      (err: unknown) =>
        err instanceof Error && (err as Error & { code?: string }).code === "ETIMEDOUT"
    );
    assert.equal(frames.length, 1);
    assert.equal(frames[0]?.data, '{"text":"partial"}');
  } finally {
    if (timer) clearInterval(timer);
  }
});

test("pressure: consumeSseFrames handles 5,000 rapid CRLF-split frames with zero corruption", async () => {
  const encoder = new TextEncoder();
  const totalFrames = 5_000;
  const rawChunks: string[] = [];
  for (let i = 0; i < totalFrames; i += 1) {
    // Deliberately split CRLF across chunk boundaries (\r at end of chunk, \n at start of next).
    rawChunks.push(`event: delta\r\ndata: {"i":${i}}\r`);
    rawChunks.push(`\n\r\n`);
  }
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of rawChunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  const response = new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });

  const frames: SseFrame[] = [];
  const result = await consumeSseFrames(
    response,
    new AbortController().signal,
    (frame) => void frames.push(frame)
  );
  assert.equal(result.aborted, false);
  assert.equal(frames.length, totalFrames);
  assert.equal(frames[0]?.data, '{"i":0}');
  assert.equal(frames[totalFrames - 1]?.data, `{"i":${totalFrames - 1}}`);
});

test("pressure: chatStreamReplay isolates throwing subscribers without disrupting primary stream or siblings", () => {
  clearInMemoryReplaysForTest();
  const replay = createChatStreamReplay({
    runId: "run-isolation-1",
    ownerId: "owner-1",
    steerToken: "tok-iso",
    persistDir: "",
  });

  const healthyEvents: Array<string | null> = [];
  let faultyCalls = 0;

  const badSub = subscribeChatStreamReplay({
    runId: "run-isolation-1",
    ownerId: "owner-1",
    steerToken: "tok-iso",
    lastEventId: 0,
    persistDir: "",
    onEvent: () => {
      faultyCalls += 1;
      throw new Error("Broken pipe");
    },
  });
  const goodSub = subscribeChatStreamReplay({
    runId: "run-isolation-1",
    ownerId: "owner-1",
    steerToken: "tok-iso",
    lastEventId: 0,
    persistDir: "",
    onEvent: (event) => {
      healthyEvents.push(event ? event.event : null);
    },
  });
  assert.equal(badSub.status, "ok");
  assert.equal(goodSub.status, "ok");

  replay.record("token", { delta: "Hello" });
  replay.record("token", { delta: " world" });
  replay.record("done", { content: "Hello world" });
  replay.finish();

  assert.equal(faultyCalls, 1, "Faulty subscriber should be evicted after first throw");
  assert.deepEqual(healthyEvents, ["token", "token", "done", null]);
  clearInMemoryReplaysForTest();
});

test("pressure: llm.service consumeSseResponse aborts zombie : OPENROUTER PROCESSING keepalive-only stream", async () => {
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      timer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": OPENROUTER PROCESSING\n\n"));
        } catch {
          if (timer) clearInterval(timer);
        }
      }, 15);
    },
    cancel() {
      if (timer) clearInterval(timer);
    },
  });
  const response = new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });

  try {
    await assert.rejects(
      consumeSseResponse(
        response,
        () => null,
        () => undefined,
        undefined,
        { limits: { firstOutputMs: 75, betweenFramesMs: 75 } }
      ),
      (err: unknown) =>
        err instanceof Error && (err as Error & { code?: string }).code === "ETIMEDOUT"
    );
  } finally {
    if (timer) clearInterval(timer);
  }
});

test("pressure: llm.service consumeSseResponse detects mid-stream stall after initial token followed by keepalives", async () => {
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n'));
      timer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
        } catch {
          if (timer) clearInterval(timer);
        }
      }, 15);
    },
    cancel() {
      if (timer) clearInterval(timer);
    },
  });
  const response = new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });

  let received = "";
  try {
    await assert.rejects(
      consumeSseResponse(
        response,
        (data) => {
          const item = data as { choices?: Array<{ delta?: { content?: string } }> };
          return item.choices?.[0]?.delta?.content ?? null;
        },
        (delta) => {
          received += delta;
        },
        undefined,
        { limits: { firstOutputMs: 75, betweenFramesMs: 75 } }
      ),
      (err: unknown) =>
        err instanceof Error && (err as Error & { code?: string }).code === "ETIMEDOUT"
    );
    assert.equal(received, "Hello");
  } finally {
    if (timer) clearInterval(timer);
  }
});

test("pressure: chatStreamReplay isolates throwing onSubscriberAttached callback without leaking or aborting subscribe", () => {
  clearInMemoryReplaysForTest();
  const replay = createChatStreamReplay({
    runId: "run-attach-iso-1",
    ownerId: "owner-1",
    steerToken: "tok-attach",
    persistDir: "",
  });

  let badAttachCalls = 0;
  let goodAttachCalls = 0;
  replay.onSubscriberAttached(() => {
    badAttachCalls += 1;
    throw new Error("Attach hook exploded");
  });
  replay.onSubscriberAttached(() => {
    goodAttachCalls += 1;
  });

  const received: Array<string | null> = [];
  const sub = subscribeChatStreamReplay({
    runId: "run-attach-iso-1",
    ownerId: "owner-1",
    steerToken: "tok-attach",
    lastEventId: 0,
    persistDir: "",
    onEvent: (event) => received.push(event ? event.event : null),
  });

  assert.equal(sub.status, "ok");
  assert.equal(badAttachCalls, 1);
  assert.equal(goodAttachCalls, 1);

  // Second subscriber should not re-trigger the evicted throwing attach callback.
  const sub2 = subscribeChatStreamReplay({
    runId: "run-attach-iso-1",
    ownerId: "owner-1",
    steerToken: "tok-attach",
    lastEventId: 0,
    persistDir: "",
    onEvent: () => undefined,
  });
  assert.equal(sub2.status, "ok");
  assert.equal(badAttachCalls, 1, "Throwing attach callback must be evicted");
  assert.equal(goodAttachCalls, 2);

  replay.record("token", { delta: "ok" });
  replay.finish();
  assert.deepEqual(received, ["token", null]);
  sub.unsubscribe();
  sub2.unsubscribe();
  clearInMemoryReplaysForTest();
});

test("pressure: resuming a run with a long replay delivers every event over a real socket", async () => {
  clearInMemoryReplaysForTest();
  const replay = createChatStreamReplay({
    runId: "run-long-resume",
    ownerId: "owner-1",
    steerToken: "tok-long",
  });
  const eventCount = 1_400;
  for (let i = 0; i < eventCount; i += 1) {
    replay.record("token", { delta: `${i} ${"word ".repeat(40)}` });
  }
  replay.record("done", { content: "complete" });
  replay.finish();

  const server = http.createServer((req, res) => {
    const request = Object.assign(req, {
      params: { runId: "run-long-resume" },
      query: {},
      principal: { uid: "owner-1" },
      get: (name: string) => req.headers[name.toLowerCase()],
      header: (name: string) => req.headers[name.toLowerCase()],
    });
    void handleResumeChatStream(
      request as unknown as ExpressRequest,
      Object.assign(res, {
        status: (code: number) => Object.assign(res, { statusCode: code }),
        json: (body: unknown) => res.end(JSON.stringify(body)),
      }) as unknown as ExpressResponse
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/events`,
      { headers: { "X-Chat-Run-Token": "tok-long" } }
    );
    const body = await response.text();
    assert.equal(response.status, 200, body);
    assert.equal(body.match(/^event: token$/gm)?.length, eventCount);
    assert.match(body, /event: done\ndata: \{"content":"complete"\}\n\n$/);
  } finally {
    server.close();
    clearInMemoryReplaysForTest();
  }
});
