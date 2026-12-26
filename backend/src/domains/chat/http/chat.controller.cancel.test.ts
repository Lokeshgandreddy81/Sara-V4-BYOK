import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import type { NextFunction, Request, Response } from "express";
import { cancelActiveChatRun } from "../application/activeRunSteering.js";
import { registerActiveSwarm } from "../application/activeSwarmRegistry.js";
import { handleCancelSwarmAgent, handleChatStream } from "./chat.controller.js";

function request(userId?: string): Request {
  return {
    params: { swarmId: "cancel-route-test", agentId: "agent-a" },
    ...(userId ? { principal: { uid: userId } } : {}),
  } as unknown as Request;
}

function response() {
  const result: { statusCode: number; body?: unknown } = { statusCode: 200 };
  const res = {
    status(code: number) {
      result.statusCode = code;
      return res;
    },
    json(body: unknown) {
      result.body = body;
      return res;
    },
  } as unknown as Response;
  return { res, result };
}

test("cancel endpoint requires auth and hides other users' active swarms", async () => {
  let cancelCalls = 0;
  const unregister = registerActiveSwarm({
    swarmId: "cancel-route-test",
    userId: "owner-a",
    cancelAgent: () => {
      cancelCalls += 1;
      return "cancelled";
    },
  });
  try {
    const unauthenticated = response();
    await handleCancelSwarmAgent(request(), unauthenticated.res);
    assert.equal(unauthenticated.result.statusCode, 401);

    const otherUser = response();
    await handleCancelSwarmAgent(request("owner-b"), otherUser.res);
    assert.equal(otherUser.result.statusCode, 404);
    assert.equal(cancelCalls, 0);

    const owner = response();
    await handleCancelSwarmAgent(request("owner-a"), owner.res);
    assert.equal(owner.result.statusCode, 200);
    assert.deepEqual(owner.result.body, { status: "cancelled" });
    assert.equal(cancelCalls, 1);
  } finally {
    unregister();
  }
});

test("handleChatStream ends the SSE response when server-side cancellation aborts the run", async (t) => {
  const runId = "cancel-stream-run-1234";
  let fetchStartedResolve: (() => void) | null = null;
  const fetchStarted = new Promise<void>((resolve) => {
    fetchStartedResolve = resolve;
  });

  t.mock.method(globalThis, "fetch", (_input: RequestInfo | URL, init?: RequestInit) => {
    fetchStartedResolve?.();
    return new Promise<globalThis.Response>((_resolve, reject) => {
      const signal = init?.signal;
      if (signal?.aborted) {
        reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
        return;
      }
      signal?.addEventListener(
        "abort",
        () => reject(signal?.reason ?? new DOMException("Aborted", "AbortError")),
        { once: true }
      );
    });
  });

  const emitter = new EventEmitter();
  const res = Object.assign(emitter, {
    destroyed: false,
    writableEnded: false,
    statusCode: 200,
    headers: new Map<string, string>(),
    chunks: [] as string[],
    setHeader(name: string, value: string) {
      res.headers.set(name.toLowerCase(), value);
      return res;
    },
    flushHeaders() {},
    write(chunk: string) {
      res.chunks.push(chunk);
      return true;
    },
    end() {
      res.writableEnded = true;
      return res;
    },
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.chunks.push(JSON.stringify(body));
      res.writableEnded = true;
      return res;
    },
  });

  const req = {
    id: "req-cancel-stream",
    headers: {
      "x-provider-key": "test-provider-key",
      "x-provider-base-url": "https://1.1.1.1/v1",
      "x-chat-run-id": runId,
    },
    body: {
      model: "deepseek-v4.1-flash",
      messages: [{ role: "user", content: "hi" }],
    },
  } as unknown as Request;

  const ownerId = process.env["DEV_USER_ID"] || "dev-user";
  const streamPromise = handleChatStream(
    req,
    res as unknown as Response,
    (() => {}) as NextFunction
  );
  try {
    await fetchStarted;

    const cancelled = cancelActiveChatRun({ runId, ownerId });
    assert.equal(cancelled, "cancelled");

    await streamPromise;
    assert.equal(res.writableEnded, true);
    assert.match(
      res.chunks.join(""),
      /event: error\ndata: \{[^\n]*"code":"RUN_CANCELLED"/,
      "another tab on this run must be told it ended, or it keeps reconnecting"
    );
  } finally {
    cancelActiveChatRun({ runId, ownerId });
    await streamPromise.catch(() => undefined);
  }
});
