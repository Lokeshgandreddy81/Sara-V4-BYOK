import assert from "node:assert/strict";
import test from "node:test";
import { getChatModelsForProvider, type ProviderId } from "@charan-interiors/contracts";
import { createSwarmToolTurnAdapter } from "./swarmToolAdapters.js";

type Body = Record<string, unknown>;

const toolModel = (provider: ProviderId) => ({
  modelId: getChatModelsForProvider(provider).find((model) => model.supportsTools)!.id,
});

/** Each provider's own way of being told to answer in text, and what it is sent otherwise. */
const PROVIDERS = [
  {
    name: "Claude",
    model: toolModel("anthropic"),
    read: (body: Body) => body["tool_choice"],
    textOnly: { type: "none" },
    otherwise: undefined,
  },
  {
    name: "Gemini",
    model: toolModel("google"),
    read: (body: Body) => body["toolConfig"],
    textOnly: { functionCallingConfig: { mode: "NONE" } },
    otherwise: { functionCallingConfig: { mode: "AUTO" } },
  },
  {
    name: "OpenAI",
    model: toolModel("openai"),
    read: (body: Body) => body["tool_choice"],
    textOnly: "none",
    otherwise: "auto",
  },
  {
    name: "an OpenAI-compatible provider",
    model: {
      modelId: "custom-model",
      customModel: "vendor/tool-model",
      customProvider: "custom" as const,
      injectedBaseUrl: "https://1.1.1.1/v1",
    },
    read: (body: Body) => body["tool_choice"],
    textOnly: "none",
    otherwise: "auto",
  },
];

for (const { name, model, read, textOnly, otherwise } of PROVIDERS) {
  test(`${name} can be asked to answer in text, with the same tools in the request`, async (context) => {
    const bodies: Body[] = [];
    context.mock.method(globalThis, "fetch", async (_url: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as Body);
      return Response.json({});
    });
    const adapter = createSwarmToolTurnAdapter({
      ...model,
      injectedApiKey: "fixture-provider-key",
    });
    assert.ok(adapter);
    const turn = {
      messages: [{ role: "user" as const, content: "Summarize." }],
      systemPrompt: "Test.",
      tools: [{ name: "read_file", description: "Read.", inputSchema: { type: "object" } }],
      signal: new AbortController().signal,
    };
    await adapter.runToolTurn(turn);
    await adapter.runToolTurn({ ...turn, toolChoice: "none" });

    assert.deepEqual(read(bodies[0]!), otherwise);
    assert.deepEqual(read(bodies[1]!), textOnly);
    assert.ok(bodies[1]!["tools"]);
    assert.deepEqual(bodies[1]!["tools"], bodies[0]!["tools"]);
  });
}
