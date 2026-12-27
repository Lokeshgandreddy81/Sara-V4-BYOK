import assert from "node:assert/strict";
import test from "node:test";
import { runScriptedChat, type ScriptedRequest } from "../../../testSupport/scriptedChat.js";
import type { ToolImage } from "../../../platform/sandbox/toolImage.js";
import { runProviderToolLoop } from "./providerToolLoop.js";
import type { SwarmToolTurnAdapter, SwarmToolTurnMessage } from "./swarmToolTurnAdapter.js";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

type Block = { type: string; source?: { data?: string }; text?: string };
const blocksIn = (messages: unknown): Block[] =>
  (messages as Array<{ content: unknown }>).flatMap(({ content }) =>
    Array.isArray(content) ? (content as Block[]) : []
  );
const picturesIn = (request: ScriptedRequest) =>
  blocksIn(request.body["messages"]).filter(({ type }) => type === "image");

test("the lead and its specialists see a picture that they open", async (context) => {
  const isLead = (request: ScriptedRequest) => request.tools.includes("invoke_subagent");
  const { result, requests } = await runScriptedChat(context, {
    message: "What is in chart.png?",
    payload: { swarmMode: "auto" },
    files: { "chart.png": PIXEL },
    reply: (request) => {
      if (!isLead(request)) {
        return request.toolResults.length === 0
          ? { calls: [{ name: "read_file", input: { path: "chart.png" } }] }
          : { text: "The specialist saw one dot." };
      }
      if (request.turn === 0) return { calls: [{ name: "Read", input: { path: "chart.png" } }] };
      if (request.toolResults.length === 1) {
        const input = { TypeName: "research", Role: "Viewer", Prompt: "Look at chart.png." };
        return { calls: [{ name: "invoke_subagent", input }] };
      }
      return { text: "It shows one dot." };
    },
  });
  assert.match(result.content, /one dot/);
  const [lead] = requests.filter((request) => isLead(request) && request.toolResults.length === 1);
  const [specialist] = requests.filter(
    (request) => !isLead(request) && request.toolResults.length > 0
  );
  for (const request of [lead!, specialist!]) {
    assert.deepEqual(
      picturesIn(request).map(({ source }) => source?.data),
      [PIXEL.toString("base64")]
    );
  }
  assert.doesNotMatch(specialist!.toolResults[0]!, /binary_file/);
});

/** A run that looks at one picture per step. Returns what each request held. */
async function lookAt(pictures: ToolImage[], seesImages: boolean) {
  const requests: SwarmToolTurnMessage[][] = [];
  const adapter: SwarmToolTurnAdapter = {
    providerId: "openai",
    modelUsed: "scripted",
    contextWindowTokens: 1_000_000,
    seesImages,
    async runToolTurn({ messages }) {
      requests.push(messages);
      const step = requests.length - 1;
      return step < pictures.length
        ? {
            text: "",
            toolCalls: [{ id: `call-${step}`, name: "look", input: { step } }],
            stopReason: "tool_use",
            usage: null,
          }
        : { text: "Seen.", toolCalls: [], stopReason: "end_turn", usage: null };
    },
  };
  await runProviderToolLoop({
    adapter,
    messages: [{ role: "user", content: "Look at them all." }],
    systemInstruction: "Look.",
    conversationId: "conv-pictures",
    tools: [{ name: "look", description: "Looks.", inputSchema: { type: "object" } }],
    maxIterations: 40,
    executeCustomTool: async (_name, { step }) => ({
      content: `Picture ${String(step)}`,
      images: [pictures[Number(step)]!],
    }),
  });
  return requests;
}

test("a model without vision is told that it cannot see a picture", async () => {
  const requests = await lookAt([{ mimeType: "image/png", base64Data: "AAAA" }], false);
  assert.doesNotMatch(JSON.stringify(requests), /AAAA/);
  assert.match(JSON.stringify(requests.at(-1)), /Picture 0[^"]*You cannot see pictures/);
});

test("the oldest pictures make room before a request holds more than providers take", async () => {
  const pictures = Array.from({ length: 24 }, (_, step) => ({
    mimeType: "image/png",
    base64Data: `${step}-`.padEnd(2_000_000, "A"),
  }));
  const requests = await lookAt(pictures, true);
  let removals = 0;
  let before = 0;
  for (const [step, messages] of requests.entries()) {
    const shown = blocksIn(messages).filter(({ type }) => type === "image");
    const size = shown.reduce((sum, { source }) => sum + (source?.data?.length ?? 0), 0);
    assert.ok(size <= 14_000_000, `request ${step} holds ${size} characters of pictures`);
    if (step > 0) {
      assert.equal(shown.at(-1)?.source?.data, pictures[step - 1]!.base64Data, "newest is kept");
    }
    if (shown.length <= before && step > 1) removals += 1;
    before = shown.length;
  }
  assert.ok(removals > 0 && removals <= 6, `made room in batches, not each step: ${removals}`);
  assert.match(JSON.stringify(requests.at(-1)!.slice(0, 4)), /Picture removed to make room/);
});
