import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { consumeSseResponse } from "./llm.service.js";

const encoder = new TextEncoder();

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

test("a provider that opens the stream and then reasons silently is not cut off before its first text", async () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  try {
    let push: ((text: string) => void) | undefined;
    let close: (() => void) | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        push = (text) => controller.enqueue(encoder.encode(text));
        close = () => controller.close();
      },
    });
    const response = new Response(body, { status: 200 });
    const deltas: string[] = [];
    const result = consumeSseResponse(
      response,
      (data) => (data as { text?: string }).text ?? null,
      (delta) => deltas.push(delta)
    );
    let outcome: "pending" | "resolved" | "rejected" = "pending";
    result.then(
      () => (outcome = "resolved"),
      () => (outcome = "rejected")
    );

    // Opening frame with no text (like an OpenAI role chunk), then 60s of silent reasoning:
    // longer than the 25s/30s mid-answer limits, inside the 90s time-to-first-text limit.
    push!('data: {"role":"assistant"}\n\n');
    await settle();
    for (let second = 0; second < 60; second += 1) {
      mock.timers.tick(1_000);
      await settle();
    }
    assert.equal(outcome, "pending", "still waiting for the first text");

    push!('data: {"text":"Answer"}\n\n');
    await settle();
    close!();
    assert.equal(await result, "Answer");
    assert.deepEqual(deltas, ["Answer"]);
  } finally {
    mock.timers.reset();
  }
});

test("once text has started, a silent provider is still cut off by the mid-answer limit", async () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  try {
    let push: ((text: string) => void) | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        push = (text) => controller.enqueue(encoder.encode(text));
      },
    });
    const result = consumeSseResponse(
      new Response(body, { status: 200 }),
      (data) => (data as { text?: string }).text ?? null,
      () => undefined
    );
    let rejection: unknown;
    result.catch((error: unknown) => (rejection = error));

    push!('data: {"text":"Partial"}\n\n');
    await settle();
    for (let second = 0; second < 31 && rejection === undefined; second += 1) {
      mock.timers.tick(1_000);
      await settle();
    }
    assert.match(String(rejection), /stalled/);
  } finally {
    mock.timers.reset();
  }
});
