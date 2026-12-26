import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createSwarmToolTurnAdapter } from "./swarmToolAdapters.js";

type JsonRecord = Record<string, unknown>;
type AdapterParams = Parameters<typeof createSwarmToolTurnAdapter>[0];

function captureBodies(t: TestContext): JsonRecord[] {
  const bodies: JsonRecord[] = [];
  t.mock.method(globalThis, "fetch", async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)) as JsonRecord);
    return Response.json({});
  });
  return bodies;
}

async function sendTurn(params: Partial<AdapterParams>, history: "none" | "answered" = "none") {
  const adapter = createSwarmToolTurnAdapter({
    modelId: "custom-model",
    injectedApiKey: "fixture-key-1234567890",
    injectedBaseUrl: "https://1.1.1.1/v1",
    ...params,
  });
  assert.ok(adapter);
  await adapter.runToolTurn({
    messages: [
      ...(history === "answered"
        ? [
            { role: "user" as const, content: "Hello." },
            { role: "assistant" as const, content: "Hi there." },
          ]
        : []),
      { role: "user", content: "Go." },
    ],
    systemPrompt: "Be useful.",
    tools: [{ name: "search", description: "Search.", inputSchema: { type: "object" } }],
    signal: new AbortController().signal,
  });
}

/** The effort a request carries, wherever its provider wants it. */
function effortIn(body: JsonRecord | undefined): unknown {
  const nested = (key: string, field: string) =>
    (body?.[key] as JsonRecord | undefined)?.[field] as unknown;
  const thinking = nested("generationConfig", "thinkingConfig") as JsonRecord | undefined;
  return (
    body?.["reasoning_effort"] ??
    nested("reasoning", "effort") ??
    nested("output_config", "effort") ??
    thinking?.["thinkingLevel"]
  );
}

test("the chosen effort reaches every provider's tool turns in its own terms", async (t) => {
  const bodies = captureBodies(t);
  const cases: Array<[string, NonNullable<AdapterParams["effort"]>, string]> = [
    ["claude-sonnet-5.5", "Low", "low"],
    ["claude-sonnet-5.5", "Max", "max"],
    ["gpt-6.2-sol", "Extra", "xhigh"],
    ["gemini-3.8-flash", "High", "HIGH"],
    ["google/gemini-4-carbon", "Low", "LOW"],
    ["deepseek-v4-pro", "Medium", "high"],
    ["kimi-k3.1-pro", "Low", "low"],
    ["qwen3.8-max", "High", "xhigh"],
    // Grok has no `max`; the deepest level it does have is the closest match.
    ["grok-4.7", "Max", "xhigh"],
  ];
  for (const [modelId, effort, expected] of cases) {
    await sendTurn({ modelId, effort });
    assert.equal(effortIn(bodies.at(-1)), expected, `${modelId} at ${effort}`);
  }
});

test("no effort is sent when none was chosen or the model has no reviewed control", async (t) => {
  const bodies = captureBodies(t);
  await sendTurn({ modelId: "claude-sonnet-5.5" });
  await sendTurn({ customProvider: "custom", customModel: "my-model", effort: "High" });
  await sendTurn({ customProvider: "openai", customModel: "gpt-4o", effort: "High" });
  await sendTurn({ modelId: "openrouter-flint-v1-free", effort: "High" });
  for (const body of bodies) assert.equal(effortIn(body), undefined);
});

test("an OpenAI model Sara has not reviewed is never asked for more than high", async (t) => {
  const bodies = captureBodies(t);
  await sendTurn({ customProvider: "openai", customModel: "gpt-5.5", effort: "Max" });
  assert.equal(effortIn(bodies[0]), "high");
});

test("only DeepSeek gets a reasoning field on earlier answers, which it requires", async (t) => {
  const bodies = captureBodies(t);
  await sendTurn({ modelId: "deepseek-v4.1-flash" }, "answered");
  await sendTurn({ modelId: "grok-4.7" }, "answered");

  const answers = bodies.map((body) =>
    (body["messages"] as JsonRecord[]).find((message) => message["role"] === "assistant")
  );
  assert.deepEqual(answers, [
    { role: "assistant", content: "Hi there.", reasoning_content: "" },
    { role: "assistant", content: "Hi there." },
  ]);
});
