import test from "node:test";
import assert from "node:assert/strict";
import {
  CHAT_AGENT_ARCHETYPES,
  getChatModelsForProvider,
  PROVIDER_CATALOG,
  PROVIDER_IDS,
  type ProviderId,
} from "@charan-interiors/contracts";
import { createAnthropicSwarmToolTurnAdapter } from "./anthropicSwarmToolAdapter.js";
import { createGeminiSwarmToolTurnAdapter } from "./geminiSwarmToolAdapter.js";
import { createOpenAiCompatibleSwarmToolTurnAdapter } from "./openAiCompatibleSwarmToolAdapter.js";
import {
  createSwarmToolTurnAdapter,
  supportsSwarmTools,
  supportsSwarmToolsForModel,
} from "./swarmToolAdapters.js";
import { imageBlocks } from "../../../platform/sandbox/toolImage.js";
import type { SwarmToolDefinition } from "../application/swarmWorkspaceTools.js";
import {
  attachImagesToLastUserMessage,
  withoutImageData,
  type SwarmToolTurnMessage,
} from "../application/swarmToolTurnAdapter.js";

const tool: SwarmToolDefinition = {
  name: "read_file",
  description: "Read a file.",
  capabilityId: "workspace_files",
  readOnly: true,
  inputSchema: {
    type: "object",
    properties: {
      path: { type: "string" },
      archetype: { type: "string", enum: [...CHAT_AGENT_ARCHETYPES] },
    },
    required: ["path"],
  },
  execute: async () => ({ status: "empty", sourceLabel: "", excerpt: "" }),
};

test("OpenAI-compatible swarm adapter maps tools, tool history, usage, and malformed arguments safely", async (context) => {
  let request: Record<string, unknown> | undefined;
  let signalSeen: AbortSignal | null | undefined;
  context.mock.method(
    globalThis,
    "fetch",
    async (_input: RequestInfo | URL, init?: RequestInit) => {
      request = JSON.parse(String(init?.body)) as Record<string, unknown>;
      signalSeen = init?.signal;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "",
                tool_calls: [
                  { id: "bad", function: { name: "read_file", arguments: "{" } },
                  { id: "array", function: { name: "list_files", arguments: "[]" } },
                  { id: "null", function: { name: "list_files", arguments: "null" } },
                  { id: "number", function: { name: "list_files", arguments: "123" } },
                  { id: "string", function: { name: "list_files", arguments: '"str"' } },
                  { id: "good", function: { name: "read_file", arguments: '{"path":"a.md"}' } },
                  { function: { name: "list_files", arguments: "  " } },
                ],
              },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 12, completion_tokens: 4 },
        }),
        { headers: { "Content-Type": "application/json" } }
      );
    }
  );
  const adapter = createOpenAiCompatibleSwarmToolTurnAdapter({
    modelId: "gpt-6-luna",
    injectedApiKey: "fixture-openai-key",
    injectedBaseUrl: "https://1.1.1.1/v1",
  });
  assert.ok(adapter);
  const signal = new AbortController().signal;
  const result = await adapter.runToolTurn({
    messages: [
      {
        role: "assistant",
        content: [{ type: "tool_use", id: "prior", name: "read_file", input: { path: "a.md" } }],
      },
      {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "prior", content: "[Evidence ID: ev_s0_1]" }],
      },
    ],
    systemPrompt: "Use tools carefully.",
    tools: [tool],
    signal,
    maxOutputTokens: 2048,
  });
  assert.deepEqual(result.toolCalls, [
    { id: "bad", name: "read_file", input: {}, inputError: "invalid_arguments" },
    { id: "array", name: "list_files", input: {}, inputError: "invalid_arguments" },
    { id: "null", name: "list_files", input: {}, inputError: "invalid_arguments" },
    { id: "number", name: "list_files", input: {}, inputError: "invalid_arguments" },
    { id: "string", name: "list_files", input: {}, inputError: "invalid_arguments" },
    { id: "good", name: "read_file", input: { path: "a.md" } },
    { id: "openai_call_2_6", name: "list_files", input: {} },
  ]);
  assert.equal(result.stopReason, "tool_use");
  assert.deepEqual(result.usage, { inputTokens: 12, outputTokens: 4, totalTokens: 16 });
  assert.equal(signalSeen, signal);
  assert.deepEqual(
    (request?.tools as Array<{ function: { parameters: unknown } }>)[0]?.function.parameters,
    tool.inputSchema
  );
  assert.equal(request?.max_completion_tokens, 2048);
  assert.deepEqual(
    (request?.messages as Array<{ role: string }>).map(({ role }) => role),
    ["system", "assistant", "tool"]
  );
});

test("Gemini swarm adapter maps function calls and pairs function responses by runtime call ID", async (context) => {
  let request: Record<string, unknown> | undefined;
  let signalSeen: AbortSignal | null | undefined;
  context.mock.method(
    globalThis,
    "fetch",
    async (_input: RequestInfo | URL, init?: RequestInit) => {
      request = JSON.parse(String(init?.body)) as Record<string, unknown>;
      signalSeen = init?.signal;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { text: "Inspecting a file." },
                  { functionCall: { name: "read_file", args: { path: "a.md" } } },
                  { text: "Also checking a second path." },
                  { functionCall: { name: "read_file", args: { path: "b.md" } } },
                ],
              },
              finishReason: "STOP",
            },
          ],
          usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 3 },
        }),
        { headers: { "Content-Type": "application/json" } }
      );
    }
  );
  const adapter = createGeminiSwarmToolTurnAdapter({
    modelId: "gemini-3.8-flash",
    injectedApiKey: "fixture-google-key",
    injectedBaseUrl: "https://1.1.1.1/v1beta",
  });
  assert.ok(adapter);
  const signal = new AbortController().signal;
  const result = await adapter.runToolTurn({
    messages: [
      {
        role: "assistant",
        content: [{ type: "tool_use", id: "previous", name: "read_file", input: { path: "a.md" } }],
      },
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "previous",
            content: JSON.stringify({
              evidenceId: "ev_s0_1",
              status: "ok",
              excerpt: "file contents",
            }),
          },
        ],
      },
    ],
    systemPrompt: "Use tools carefully.",
    tools: [tool],
    signal,
  });
  assert.equal(result.stopReason, "tool_use");
  assert.deepEqual(result.toolCalls, [
    { id: "gemini_synth_2_1", name: "read_file", input: { path: "a.md" } },
    { id: "gemini_synth_2_3", name: "read_file", input: { path: "b.md" } },
  ]);
  assert.equal(result.text, "Inspecting a file.\nAlso checking a second path.");
  assert.deepEqual(result.usage, { inputTokens: 9, outputTokens: 3, totalTokens: 12 });
  assert.equal(signalSeen, signal);
  const contents = request?.contents as Array<{
    role: string;
    parts: Array<Record<string, unknown>>;
  }>;
  assert.equal(contents[0]?.role, "model");
  assert.deepEqual(contents[1]?.parts[0], {
    functionResponse: {
      name: "read_file",
      id: "previous",
      response: { result: "file contents", status: "ok", evidenceId: "ev_s0_1" },
    },
  });
});

test("Gemini declarations strip unsupported JSON Schema keywords recursively", async (context) => {
  let request: Record<string, unknown> | undefined;
  context.mock.method(
    globalThis,
    "fetch",
    async (_input: RequestInfo | URL, init?: RequestInit) => {
      request = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: "Done" }] } }] }),
        {
          headers: { "Content-Type": "application/json" },
        }
      );
    }
  );
  const adapter = createGeminiSwarmToolTurnAdapter({
    modelId: "gemini-3.8-flash",
    injectedApiKey: "fixture-google-key",
    injectedBaseUrl: "https://1.1.1.1/v1beta",
  });
  assert.ok(adapter);
  await adapter.runToolTurn({
    messages: [{ role: "user", content: "Inspect files." }],
    systemPrompt: "Use tools.",
    tools: [
      {
        ...tool,
        inputSchema: {
          type: "object",
          $schema: "ignored",
          additionalProperties: false,
          properties: {
            path: { type: "string", default: ".", $schema: "ignored", additionalProperties: true },
            archetype: { type: "string", enum: [...CHAT_AGENT_ARCHETYPES], default: "analyst" },
            options: { type: "object", properties: { limit: { type: "integer", default: 5 } } },
          },
        },
      },
    ],
    signal: new AbortController().signal,
  });
  const declarations =
    (request?.tools as Array<{ functionDeclarations: Array<{ parameters: unknown }> }>)[0]
      ?.functionDeclarations ?? [];
  assert.deepEqual(declarations[0]?.parameters, {
    type: "object",
    properties: {
      path: { type: "string" },
      archetype: { type: "string", enum: [...CHAT_AGENT_ARCHETYPES] },
      options: { type: "object", properties: { limit: { type: "integer" } } },
    },
  });
});

test("provider adapter registry enables only providers with an implemented swarm adapter", () => {
  assert.equal(supportsSwarmTools("anthropic"), true);
  assert.equal(supportsSwarmTools("google"), true);
  assert.equal(supportsSwarmTools("openai"), true);
  assert.equal(
    createSwarmToolTurnAdapter({ modelId: "gpt-6-luna", injectedApiKey: "fixture-openai-key" })
      ?.providerId,
    "openai"
  );
  assert.equal(
    createSwarmToolTurnAdapter({
      modelId: "custom-model",
      customModel: "vendor/tool-model",
      customProvider: "custom",
      injectedApiKey: "fixture-openrouter-key",
    })?.providerId,
    "custom"
  );
});

test("pre-aborted OpenAI-compatible and Gemini turns return aborted without issuing requests", async (context) => {
  let requestCount = 0;
  context.mock.method(globalThis, "fetch", async () => {
    requestCount += 1;
    throw new Error("A pre-aborted turn should never fetch.");
  });
  const signalController = new AbortController();
  signalController.abort(new DOMException("Cancelled", "AbortError"));
  const common = {
    messages: [{ role: "user" as const, content: "Check the workspace." }],
    systemPrompt: "Use tools.",
    tools: [tool],
    signal: signalController.signal,
  };
  const adapters = [
    createOpenAiCompatibleSwarmToolTurnAdapter({
      modelId: "gpt-6-luna",
      injectedApiKey: "fixture-openai-key",
    }),
    createGeminiSwarmToolTurnAdapter({
      modelId: "gemini-3.8-flash",
      injectedApiKey: "fixture-google-key",
    }),
  ];
  for (const adapter of adapters) {
    assert.ok(adapter);
    assert.deepEqual(await adapter.runToolTurn(common), {
      text: "",
      toolCalls: [],
      stopReason: "aborted",
      usage: null,
    });
  }
  assert.equal(requestCount, 0);
});

test("Gemini adapter preserves thoughtSignature across tool rounds and omits internal thought text", async (context) => {
  let capturedBody: Record<string, unknown> = {};
  context.mock.method(globalThis, "fetch", async (_input: unknown, init?: RequestInit) => {
    capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    return new Response(
      JSON.stringify({
        candidates: [
          {
            finishReason: "STOP",
            content: {
              parts: [
                { thought: true, text: "Internal chain of thought" },
                {
                  thoughtSignature: "sig-round-2",
                  functionCall: {
                    id: "call-todo-2",
                    name: "read_file",
                    args: { path: "next.md" },
                  },
                },
                { text: "Breaking down step 2." },
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  });

  const adapter = createGeminiSwarmToolTurnAdapter({
    modelId: "gemini-3.5-flash-lite",
    injectedApiKey: "fixture-google-key",
    injectedBaseUrl: "https://1.1.1.1/v1beta",
  });
  assert.ok(adapter);
  const result = await adapter.runToolTurn({
    messages: [
      {
        role: "assistant",
        content: [
          {
            type: "tool_use",
            id: "call-todo-1",
            name: "read_file",
            input: { path: "prev.md" },
            thoughtSignature: "sig-round-1",
          },
        ],
      },
      {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "call-todo-1", content: "ok" }],
      },
    ],
    systemPrompt: "Use tools.",
    tools: [tool],
    signal: new AbortController().signal,
  });

  const contents = capturedBody["contents"] as Array<{ parts?: Array<Record<string, unknown>> }>;
  assert.deepEqual(contents[0]?.parts?.[0], {
    functionCall: { name: "read_file", id: "call-todo-1", args: { path: "prev.md" } },
    thoughtSignature: "sig-round-1",
  });
  assert.equal(result.text, "Breaking down step 2.");
  assert.deepEqual(result.toolCalls, [
    {
      id: "call-todo-2",
      name: "read_file",
      input: { path: "next.md" },
      thoughtSignature: "sig-round-2",
    },
  ]);
});

test("OpenAI-compatible adapter preserves reasoningContent across thinking tool rounds", async (context) => {
  let capturedBody: Record<string, unknown> = {};
  context.mock.method(globalThis, "fetch", async (_input: unknown, init?: RequestInit) => {
    capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    return new Response(
      JSON.stringify({
        choices: [
          {
            finish_reason: "tool_calls",
            message: {
              content: "",
              reasoning_content: "DeepSeek round-2 chain",
              tool_calls: [
                {
                  id: "call-ds-2",
                  type: "function",
                  function: { name: "read_file", arguments: '{"path":"next.md"}' },
                },
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  });

  const adapter = createOpenAiCompatibleSwarmToolTurnAdapter({
    modelId: "deepseek-v4-pro",
    injectedApiKey: "fixture-deepseek-key",
    injectedBaseUrl: "https://1.1.1.1/v1",
  });
  assert.ok(adapter);
  const result = await adapter.runToolTurn({
    messages: [
      {
        role: "assistant",
        content: [
          {
            type: "tool_use",
            id: "call-ds-1",
            name: "read_file",
            input: { path: "prev.md" },
            reasoningContent: "DeepSeek round-1 chain",
          },
        ],
      },
      {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "call-ds-1", content: "ok" }],
      },
    ],
    systemPrompt: "Think carefully.",
    tools: [tool],
    signal: new AbortController().signal,
  });

  const sentMessages = capturedBody["messages"] as Array<Record<string, unknown>>;
  assert.equal(sentMessages[1]?.["reasoning_content"], "DeepSeek round-1 chain");
  assert.deepEqual(result.toolCalls, [
    {
      id: "call-ds-2",
      name: "read_file",
      input: { path: "next.md" },
      reasoningContent: "DeepSeek round-2 chain",
    },
  ]);
});

const OPENAI_TOOL_PROVIDERS: ProviderId[] = [
  "openai",
  "deepseek",
  "kimi",
  "qwen",
  "xai",
  "openrouter",
  "groq",
  "mistral",
  "together",
  "fireworks",
  "custom",
];

test("swarm tool support follows the catalog flag and never reaches providers without an adapter", () => {
  for (const provider of OPENAI_TOOL_PROVIDERS) {
    assert.equal(PROVIDER_CATALOG[provider].supportsSwarmTools, true, provider);
    assert.equal(supportsSwarmTools(provider), true, provider);
  }
  // Non-Bearer or non-Chat-Completions tool APIs, and providers without verified tool calling.
  for (const provider of [
    "azure",
    "google-vertex",
    "amazon-bedrock",
    "perplexity",
    "cohere",
    "nebius",
    "novita",
    "nvidia",
    "cloudflare",
    "ollama",
    "github-models",
  ] as const) {
    assert.equal(supportsSwarmTools(provider), false, provider);
  }
  // Every flagged provider has an adapter; Anthropic and Google keep their own.
  for (const provider of PROVIDER_IDS) {
    if (PROVIDER_CATALOG[provider].supportsSwarmTools) {
      assert.equal(supportsSwarmTools(provider), true, provider);
    }
  }
  assert.equal(supportsSwarmTools("anthropic"), true);
  assert.equal(supportsSwarmTools("google"), true);
});

test("newly enabled OpenAI-compatible providers build tool turns only for tool-capable models", async (context) => {
  const requests: Array<{ url: string; headers: Headers; body: Record<string, unknown> }> = [];
  context.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    return Response.json({
      choices: [
        {
          message: {
            content: "",
            tool_calls: [{ id: "c1", function: { name: "read_file", arguments: '{"path":"a"}' } }],
          },
          finish_reason: "tool_calls",
        },
      ],
    });
  });
  for (const provider of ["openrouter", "groq", "mistral", "together", "fireworks"] as const) {
    const model = getChatModelsForProvider(provider).find((candidate) => candidate.supportsTools);
    assert.ok(model, `${provider} needs a tool-capable catalog model`);
    const adapter = createSwarmToolTurnAdapter({
      modelId: model.id,
      injectedApiKey: `fixture-${provider}-key`,
      injectedBaseUrl: "https://1.1.1.1/v1",
    });
    assert.equal(adapter?.providerId, provider);
    const result = await adapter!.runToolTurn({
      messages: [{ role: "user", content: "Read a." }],
      systemPrompt: "Use tools.",
      tools: [tool],
      signal: new AbortController().signal,
      maxOutputTokens: 1024,
    });
    assert.deepEqual(result.toolCalls, [{ id: "c1", name: "read_file", input: { path: "a" } }]);
    const request = requests.at(-1)!;
    assert.equal(request.url, "https://1.1.1.1/v1/chat/completions", provider);
    assert.equal(request.headers.get("authorization"), `Bearer fixture-${provider}-key`);
    assert.equal(request.body.model, model.upstreamModelId);
    assert.equal(request.body.max_tokens, 1024, provider);
    assert.equal(request.body.max_completion_tokens, undefined, provider);
    assert.equal((request.body.tools as unknown[]).length, 1);
  }

  // A catalog model without upstream tool calling never gets a tool adapter.
  const noTools = getChatModelsForProvider("openrouter").find((model) => !model.supportsTools);
  assert.ok(noTools);
  assert.equal(
    createSwarmToolTurnAdapter({ modelId: noTools.id, injectedApiKey: "fixture-openrouter-key" }),
    null
  );
  // Providers outside the flag get no adapter, even with a valid key.
  const nvidia = getChatModelsForProvider("nvidia").find((model) => model.supportsTools);
  assert.ok(nvidia);
  assert.equal(
    createSwarmToolTurnAdapter({ modelId: nvidia.id, injectedApiKey: "fixture-nvidia-key" }),
    null
  );
});

test("models without a tool adapter never qualify for the Anthropic-backed primary tool loop", () => {
  // Catalog models on tool-capable providers whose own supportsTools is false.
  for (const modelId of ["qwen/qwen-mt-flash", "xai/grok-4.20-multi-agent-0309"]) {
    assert.equal(
      createSwarmToolTurnAdapter({ modelId, injectedApiKey: "sk-user-secret-0123456789" }),
      null
    );
    assert.equal(supportsSwarmToolsForModel(modelId), false, modelId);
  }
  assert.equal(supportsSwarmToolsForModel("claude-sonnet-5.5"), true);
  assert.equal(supportsSwarmToolsForModel("custom-model", "openrouter"), true);
  assert.equal(supportsSwarmToolsForModel("custom-model", "perplexity"), false);
});

test("every tool adapter sends attached images in its provider's own format", async (context) => {
  const bodies: Array<Record<string, unknown>> = [];
  context.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    const url = String(input);
    const payload = url.includes("/messages")
      ? { content: [{ type: "text", text: "Done" }], stop_reason: "end_turn" }
      : url.includes(":generateContent")
        ? { candidates: [{ content: { parts: [{ text: "Done" }] } }] }
        : { choices: [{ message: { content: "Done" }, finish_reason: "stop" }] };
    return new Response(JSON.stringify(payload), {
      headers: { "Content-Type": "application/json" },
    });
  });
  const messages = attachImagesToLastUserMessage(
    [{ role: "user" as const, content: "File an issue for this bug." }],
    [{ mimeType: "image/png", base64Data: "iVBORw0KGgo=" }]
  ) as SwarmToolTurnMessage[];
  const turn = {
    messages,
    systemPrompt: "Use tools.",
    tools: [tool],
    signal: new AbortController().signal,
  };

  await createAnthropicSwarmToolTurnAdapter({
    modelId: "claude-sonnet-5.5",
    injectedApiKey: "fixture-anthropic-key",
    injectedBaseUrl: "https://1.1.1.1/v1",
  })!.runToolTurn(turn);
  await createOpenAiCompatibleSwarmToolTurnAdapter({
    modelId: "gpt-6-luna",
    injectedApiKey: "fixture-openai-key",
    injectedBaseUrl: "https://1.1.1.1/v1",
  })!.runToolTurn(turn);
  await createGeminiSwarmToolTurnAdapter({
    modelId: "gemini-3.8-flash",
    injectedApiKey: "fixture-google-key",
    injectedBaseUrl: "https://1.1.1.1/v1beta",
  })!.runToolTurn(turn);

  const [anthropic, openAi, gemini] = bodies;
  assert.deepEqual((anthropic?.["messages"] as unknown[])[0], {
    role: "user",
    content: [
      { type: "text", text: "File an issue for this bug." },
      { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } },
    ],
  });
  assert.deepEqual((openAi?.["messages"] as unknown[])[1], {
    role: "user",
    content: [
      { type: "text", text: "File an issue for this bug." },
      { type: "image_url", image_url: { url: "data:image/png;base64,iVBORw0KGgo=" } },
    ],
  });
  assert.deepEqual((gemini?.["contents"] as unknown[])[0], {
    role: "user",
    parts: [
      { text: "File an issue for this bug." },
      { inlineData: { mimeType: "image/png", data: "iVBORw0KGgo=" } },
    ],
  });
  // Tools still go out with the images.
  assert.equal((anthropic?.["tools"] as unknown[]).length, 1);
  assert.equal((openAi?.["tools"] as unknown[]).length, 1);
  assert.equal((gemini?.["tools"] as unknown[]).length, 1);
});

test("a picture that a tool showed goes to every provider after the results of the tools", async (context) => {
  const bodies: Array<Record<string, unknown>> = [];
  context.mock.method(globalThis, "fetch", async (_url: string | URL, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return new Response(JSON.stringify({ error: { message: "enough" } }), { status: 400 });
  });
  const turn = {
    messages: [
      { role: "user" as const, content: "What does the chart show?" },
      {
        role: "assistant" as const,
        content: [{ type: "tool_use", id: "call-1", name: "Read", input: { path: "chart.png" } }],
      },
      {
        role: "user" as const,
        content: [
          { type: "tool_result", tool_use_id: "call-1", content: "[Picture chart.png]" },
          ...imageBlocks("Read", [{ mimeType: "image/png", base64Data: "iVBORw0KGgo=" }]),
        ],
      },
    ],
    systemPrompt: "Use tools.",
    tools: [tool],
    signal: new AbortController().signal,
  };
  const adapters = [
    createAnthropicSwarmToolTurnAdapter({
      modelId: "claude-sonnet-5.5",
      injectedApiKey: "fixture-anthropic-key",
      injectedBaseUrl: "https://1.1.1.1/v1",
    }),
    createOpenAiCompatibleSwarmToolTurnAdapter({
      modelId: "gpt-6-luna",
      injectedApiKey: "fixture-openai-key",
      injectedBaseUrl: "https://1.1.1.1/v1",
    }),
    createGeminiSwarmToolTurnAdapter({
      modelId: "gemini-3.8-flash",
      injectedApiKey: "fixture-google-key",
      injectedBaseUrl: "https://1.1.1.1/v1beta",
    }),
  ];
  for (const adapter of adapters) await adapter!.runToolTurn(turn).catch(() => undefined);
  const [anthropic, openAi, gemini] = bodies;

  const kinds = (blocks: unknown) => (blocks as Array<{ type: string }>).map(({ type }) => type);
  const last = (list: unknown) => (list as Array<Record<string, unknown>>).at(-1)!;
  assert.deepEqual(kinds(last(anthropic!["messages"])["content"]), [
    "tool_result",
    "text",
    "image",
  ]);
  const openAiMessages = openAi!["messages"] as Array<Record<string, unknown>>;
  assert.deepEqual(
    openAiMessages.slice(-2).map(({ role }) => role),
    ["tool", "user"]
  );
  assert.deepEqual(kinds(last(openAiMessages)["content"]), ["text", "image_url"]);
  assert.deepEqual(
    (last(gemini!["contents"])["parts"] as object[]).map((part) => Object.keys(part)[0]),
    ["functionResponse", "text", "inlineData"]
  );
});

test("sub-agents get a note in place of image data", () => {
  const history = attachImagesToLastUserMessage(
    [{ role: "user" as const, content: "What is in this?" }],
    [{ mimeType: "image/jpeg", base64Data: "AAAA" }]
  );
  const forked = withoutImageData(history);
  assert.doesNotMatch(JSON.stringify(forked), /AAAA/);
  assert.match(JSON.stringify(forked), /An image the user attached/);
  const answers = [
    { type: "tool_result", tool_use_id: "call-1", content: "[Picture]" },
    ...imageBlocks("Read", [{ mimeType: "image/png", base64Data: "AAAA" }]),
  ];
  assert.match(
    JSON.stringify(withoutImageData([{ role: "user" as const, content: answers }])),
    /A picture that a tool showed/
  );
  // Text-only history is returned unchanged.
  const plain = [{ role: "user" as const, content: "Hi" }];
  assert.deepEqual(withoutImageData(plain), plain);
});

test("Gemini swarm adapter flags malformed non-streaming functionCall args as invalid_arguments", async (context) => {
  context.mock.method(globalThis, "fetch", async () => {
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                { functionCall: { id: "bad-arr", name: "read_file", args: ["a"] } },
                { functionCall: { id: "bad-json", name: "read_file", args: "{" } },
                { functionCall: { id: "empty-ok", name: "list_files" } },
              ],
            },
            finishReason: "STOP",
          },
        ],
      }),
      { headers: { "Content-Type": "application/json" } }
    );
  });

  const adapter = createGeminiSwarmToolTurnAdapter({
    modelId: "gemini-3.8-flash",
    injectedApiKey: "fixture-google-key",
    injectedBaseUrl: "https://1.1.1.1/v1beta",
  });
  assert.ok(adapter);
  const result = await adapter.runToolTurn({
    messages: [{ role: "user", content: "Inspect files." }],
    systemPrompt: "Use tools.",
    tools: [tool],
    signal: new AbortController().signal,
  });

  assert.deepEqual(result.toolCalls, [
    { id: "bad-arr", name: "read_file", input: {}, inputError: "invalid_arguments" },
    { id: "bad-json", name: "read_file", input: {}, inputError: "invalid_arguments" },
    { id: "empty-ok", name: "list_files", input: {} },
  ]);
});
