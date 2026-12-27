import assert from "node:assert/strict";
import { runProviderToolLoop, type ProviderToolLoopOptions } from "./providerToolLoop.js";
import type {
  SwarmToolCall,
  SwarmToolTurnParams,
  SwarmToolTurnResult,
} from "./swarmToolTurnAdapter.js";

/** What the scripted model does in one turn. */
interface Reply {
  text?: string;
  /** What it calls, or how many files it reads. */
  calls?: number | ReadonlyArray<Pick<SwarmToolCall, "name" | "input">>;
  stopReason?: SwarmToolTurnResult["stopReason"];
}

/** Whether the model was told to write its answer without tools. */
export const isAnswerTurn = (params: SwarmToolTurnParams) => params.toolChoice === "none";

export const lastMessage = (params: SwarmToolTurnParams) => JSON.stringify(params.messages.at(-1));

/**
 * Test support: runs the tool loop on a scripted streaming model, and records its requests, the
 * files its tool read and what the reader was shown.
 */
export async function runScriptedLoop(
  reply: (params: SwarmToolTurnParams, turn: number) => Reply | Promise<Reply>,
  options: Partial<ProviderToolLoopOptions> = {}
) {
  const requests: SwarmToolTurnParams[] = [];
  const ran: string[] = [];
  let shown = "";
  const result = await runProviderToolLoop({
    adapter: {
      providerId: "custom",
      modelUsed: "scripted",
      runToolTurn: () => assert.fail("streaming was asked for"),
      async streamToolTurn(params, onEvent) {
        const turn = requests.push(params);
        const { text = "", calls = 0, stopReason } = await reply(params, turn);
        const toolCalls: SwarmToolCall[] = (
          typeof calls === "number"
            ? Array.from({ length: calls }, (_, index) => ({
                name: "read_file",
                input: { path: `file-${turn}-${index}` },
              }))
            : calls
        ).map((call, index) => ({ id: `call_${turn}_${index}`, ...call }));
        if (text) onEvent({ type: "text_delta", delta: text });
        for (const toolCall of toolCalls) {
          onEvent({ type: "tool_call_start", id: toolCall.id, name: toolCall.name });
          onEvent({ type: "tool_call_ready", toolCall });
        }
        return {
          text,
          toolCalls,
          stopReason: stopReason ?? (toolCalls.length > 0 ? "tool_use" : "end_turn"),
          usage: null,
        };
      },
    },
    messages: [{ role: "user", content: "Review these files." }],
    systemInstruction: "Test.",
    conversationId: "conv-loop",
    tools: [{ name: "read_file", description: "Read a file.", inputSchema: { type: "object" } }],
    onDelta: (delta) => {
      shown += delta;
    },
    executeCustomTool: (_name, input) => {
      ran.push(String(input["path"]));
      return { content: "contents" };
    },
    ...options,
  });
  return { result, requests, ran, shown };
}

/** Resolves when `signal` aborts, the way a model or tool that is told to stop does. */
export const aborted = (signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener("abort", () => resolve(), { once: true });
  });
