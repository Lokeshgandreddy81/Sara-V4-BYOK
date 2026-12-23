import assert from "node:assert/strict";
import test from "node:test";
import { runWithProviderPiiVault } from "../../../platform/privacy/providerPiiBoundary.js";
import { createEphemeralPiiVault } from "../../../platform/privacy/streamingPiiDetokenizer.js";
import type {
  SwarmToolStreamEvent,
  SwarmToolTurnAdapter,
  SwarmToolTurnResult,
} from "../application/swarmToolTurnAdapter.js";
import { withProviderPiiRestore } from "./swarmToolAdapters.js";

const turnParams = {
  messages: [],
  systemPrompt: "",
  tools: [],
  signal: new AbortController().signal,
};

function scriptedAdapter(events: SwarmToolStreamEvent[], result: SwarmToolTurnResult) {
  const adapter: SwarmToolTurnAdapter = {
    providerId: "anthropic",
    modelUsed: "fixture",
    runToolTurn: async () => result,
    streamToolTurn: async (_params, onEvent) => {
      for (const event of events) onEvent(event);
      return result;
    },
  };
  return withProviderPiiRestore(adapter);
}

test("streamed tool turns restore placeholders split across deltas and in tool inputs", async () => {
  const vault = createEphemeralPiiVault();
  const token = vault.tokenize("ops@vendor.in");
  const toolCall = {
    id: "call_1",
    name: "memory_save",
    input: { content: `Escalate to ${token}` },
    thoughtSignature: `sig-${token}`,
  };
  const result: SwarmToolTurnResult = {
    text: `Writing to ${token}.`,
    toolCalls: [toolCall],
    stopReason: "tool_use",
    usage: null,
  };
  const split = Math.floor(token.length / 2);
  const adapter = scriptedAdapter(
    [
      { type: "text_delta", delta: `Writing to ${token.slice(0, split)}` },
      { type: "text_delta", delta: `${token.slice(split)}.` },
      { type: "tool_call_ready", toolCall },
      { type: "finish", result },
    ],
    result
  );

  const seen: SwarmToolStreamEvent[] = [];
  const returned = await runWithProviderPiiVault(vault, () =>
    adapter.streamToolTurn!(turnParams, (event) => seen.push(event))
  );

  const text = seen
    .filter((event) => event.type === "text_delta")
    .map((event) => (event as { delta: string }).delta)
    .join("");
  assert.equal(text, "Writing to ops@vendor.in.");
  const ready = seen.find(
    (event): event is Extract<SwarmToolStreamEvent, { type: "tool_call_ready" }> =>
      event.type === "tool_call_ready"
  );
  assert.ok(ready);
  assert.deepEqual(ready.toolCall.input, { content: "Escalate to ops@vendor.in" });
  assert.equal(
    ready.toolCall.thoughtSignature,
    toolCall.thoughtSignature,
    "signatures stay as sent"
  );
  assert.equal(returned.text, "Writing to ops@vendor.in.");
  assert.deepEqual(returned.toolCalls[0]!.input, { content: "Escalate to ops@vendor.in" });
});

test("without a vault in scope the adapter returns provider output untouched", async () => {
  const result: SwarmToolTurnResult = {
    text: "⟦SARA_PII:EMAIL_abcdefabcdef⟧",
    toolCalls: [],
    stopReason: "end_turn",
    usage: null,
  };
  const adapter = scriptedAdapter([], result);
  assert.equal(await adapter.runToolTurn(turnParams), result);
});
