import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { SwarmToolStreamEvent } from "../application/swarmToolTurnAdapter.js";
import { createSwarmToolTurnAdapter } from "./swarmToolAdapters.js";

type JsonRecord = Record<string, unknown>;
type AdapterParams = Parameters<typeof createSwarmToolTurnAdapter>[0];

function sse(...frames: JsonRecord[]): Response {
  const body = frames
    .map(
      (frame) => `event: ${String(frame["type"] ?? "message")}\ndata: ${JSON.stringify(frame)}\n\n`
    )
    .join("");
  return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
}

function mockProvider(t: TestContext, respond: (body: JsonRecord) => Response) {
  const bodies: JsonRecord[] = [];
  t.mock.method(globalThis, "fetch", async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as JsonRecord;
    bodies.push(body);
    return respond(body);
  });
  return bodies;
}

let keys = 0;
/** A refusal is remembered for each key, so every test brings its own. */
const freshKey = () => `fixture-key-${(keys += 1)}-1234567890`;

async function stream(params: Partial<AdapterParams>, injectedApiKey = freshKey()) {
  const adapter = createSwarmToolTurnAdapter({
    modelId: "custom-model",
    injectedApiKey,
    effort: "Medium",
    ...params,
  });
  const events: SwarmToolStreamEvent[] = [];
  const result = await adapter!.streamToolTurn!(
    {
      messages: [{ role: "user", content: "Go." }],
      systemPrompt: "Be useful.",
      tools: [{ name: "web_search", description: "Search.", inputSchema: { type: "object" } }],
      signal: new AbortController().signal,
    },
    (event) => events.push(event)
  );
  const joined = (type: "text_delta" | "reasoning_delta") =>
    events.map((event) => (event.type === type ? event.delta : "")).join("");
  return { result, text: joined("text_delta"), thinking: joined("reasoning_delta") };
}

const geminiAnswer = (...parts: JsonRecord[]) =>
  sse({ candidates: [{ content: { parts }, finishReason: "STOP" }] });
const claudeAnswer = (...blocks: Array<["thinking" | "text", string]>) =>
  sse(
    { type: "message_start", message: {} },
    ...blocks.flatMap(([type, value], index) => [
      { type: "content_block_start", index, content_block: { type, [type]: "" } },
      { type: "content_block_delta", index, delta: { type: `${type}_delta`, [type]: value } },
      { type: "content_block_stop", index },
    ]),
    { type: "message_delta", delta: { stop_reason: "end_turn" } },
    { type: "message_stop" }
  );
const openAiAnswer = (...frames: JsonRecord[]) =>
  sse(
    ...frames,
    { type: "response.output_text.delta", item_id: "m1", delta: "Yes." },
    { type: "response.completed", response: { status: "completed" } }
  );
const summaryDelta = (summary_index: number, delta: string) => ({
  type: "response.reasoning_summary_text.delta",
  item_id: "rs_1",
  summary_index,
  delta,
});

test("Gemini is asked for its thoughts, and they stay out of the answer", async (t) => {
  const bodies = mockProvider(t, () =>
    geminiAnswer({ text: "Weighing it up.", thought: true }, { text: "Yes." })
  );
  const { result, text, thinking } = await stream({ modelId: "gemini-3.8-flash" });
  assert.deepEqual((bodies[0]!["generationConfig"] as JsonRecord)["thinkingConfig"], {
    thinkingLevel: "MEDIUM",
    includeThoughts: true,
  });
  assert.equal(thinking, "Weighing it up.");
  assert.equal(text, "Yes.");
  assert.equal(result.text, "Yes.");
});

test("Claude is asked for a summary, and separate thoughts and passages stay separate", async (t) => {
  const bodies = mockProvider(t, () =>
    claudeAnswer(["thinking", "First."], ["text", "One."], ["thinking", "Then."], ["text", "Two."])
  );
  const { result, text, thinking } = await stream({ modelId: "claude-sonnet-5.5" });
  assert.deepEqual(bodies[0]!["thinking"], { type: "adaptive", display: "summarized" });
  assert.equal(thinking, "First.\n\nThen.");
  assert.equal(text, "One.\n\nTwo.");
  assert.equal(result.text, text);
});

test("a Claude model that does not think by default is not made to", async (t) => {
  const bodies = mockProvider(t, () => claudeAnswer(["text", "Yes."]));
  for (const customModel of [
    "claude-opus-4-8",
    "claude-haiku-4-5",
    "claude-sonnet-4-20250514",
    "claude-3-5-sonnet-20241022",
  ]) {
    await stream({ customProvider: "anthropic", customModel });
    assert.equal("thinking" in bodies.at(-1)!, false, customModel);
  }
});

test("each part of an OpenAI summary is a paragraph", async (t) => {
  const bodies = mockProvider(t, () =>
    openAiAnswer(
      summaryDelta(0, "**Plan**"),
      summaryDelta(0, " it."),
      summaryDelta(1, "**Check** it.")
    )
  );
  const { thinking } = await stream({ modelId: "gpt-6.2-sol" });
  assert.deepEqual(bodies[0]!["reasoning"], { effort: "medium", summary: "auto" });
  assert.equal(thinking, "**Plan** it.\n\n**Check** it.");
});

test("a provider that refuses to show its thinking still answers, and is not asked again", async (t) => {
  const refusal = {
    error: {
      message: "Your organization must be verified to generate reasoning summaries.",
      param: "reasoning.summary",
      code: "unsupported_value",
    },
  };
  const asksForSummary = (body: JsonRecord) => "summary" in (body["reasoning"] as JsonRecord);
  const bodies = mockProvider(t, (body) =>
    asksForSummary(body) ? Response.json(refusal, { status: 400 }) : openAiAnswer()
  );
  const key = freshKey();
  assert.equal((await stream({ modelId: "gpt-6.2-sol" }, key)).text, "Yes.");
  assert.equal((await stream({ modelId: "gpt-6.2-sol" }, key)).text, "Yes.");
  assert.deepEqual(bodies.map(asksForSummary), [true, false, false]);
});

test("any other refusal is reported as it is", async (t) => {
  const bodies = mockProvider(t, () =>
    Response.json({ error: { message: "Unknown model." } }, { status: 400 })
  );
  await assert.rejects(stream({ modelId: "gpt-6.2-sol" }), /Unknown model/);
  assert.equal(bodies.length, 1);
});

const chatChunk = (content: string, finish_reason: string | null = null) => ({
  choices: [{ delta: { content }, finish_reason }],
});

test("thoughts and tool calls an open model writes as text do not reach the answer", async (t) => {
  mockProvider(t, () =>
    sse(
      chatChunk("<thi"),
      chatChunk("nk>Need a search.</think>\n\nLet me look.\n<tool_"),
      chatChunk('call>{"name": "web_search", "arguments": {"query": "rafts"}}</tool_call>', "stop")
    )
  );
  const { result, text, thinking } = await stream({
    customProvider: "custom",
    customModel: "my-qwen",
    injectedBaseUrl: "https://1.1.1.1/v1",
  });
  assert.equal(thinking, "Need a search.");
  assert.equal(text.trim(), "Let me look.");
  assert.equal(result.text.trim(), "Let me look.");
  assert.equal(result.stopReason, "tool_use");
  assert.deepEqual(
    result.toolCalls.map(({ name, input }) => ({ name, input })),
    [{ name: "web_search", input: { query: "rafts" } }]
  );
});
