import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

// Server-loaded memories come from the shared chat database; isolate it before anything opens it.
const dbDir = mkdtempSync(path.join(tmpdir(), "sara-pii-boundary-"));
process.env["CHAT_DB_PATH"] = path.join(dbDir, "chat.sqlite");

const { createEphemeralPiiVault } =
  await import("../../../platform/privacy/streamingPiiDetokenizer.js");
const { runWithProviderPiiVault } =
  await import("../../../platform/privacy/providerPiiBoundary.js");
const { closeChatDatabase } = await import("../../../platform/database/chatDatabase.js");
const { UserMemoryRepository } = await import("../repositories/userMemoryRepository.js");
const { processChat } = await import("./chat.service.js");
const { createSwarmToolTurnAdapter } = await import("../providers/swarmToolAdapters.js");
const { createSwarmToolSession } = await import("./swarmToolSession.js");
const { createSwarmConnectorTools } = await import("./swarmConnectorTools.js");
const { EvidenceLedger } = await import("./evidenceLedger.js");

test.after(() => {
  closeChatDatabase();
  rmSync(dbDir, { recursive: true, force: true });
});

async function withRecordingProvider(
  run: (baseUrl: string, bodies: string[]) => Promise<void>
): Promise<void> {
  const bodies: string[] = [];
  const server: Server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks).toString("utf8");
    bodies.push(body);
    const routing = body.includes("Sara's request coordinator");
    const candidate = {
      candidates: [
        {
          content: {
            role: "model",
            parts: [{ text: routing ? '{"mode":"direct"}' : "Noted, thanks." }],
          },
        },
      ],
    };
    if ((request.url ?? "").includes("streamGenerateContent")) {
      response.setHeader("content-type", "text/event-stream");
      response.end(`data: ${JSON.stringify(candidate)}\n\n`);
    } else {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(candidate));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    await run(`http://127.0.0.1:${address.port}/v1beta`, bodies);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
}

/** Mocks Anthropic: the first request that offers `toolName` gets one call to it; then plain text. */
function mockAnthropicToolTurn(
  context: { mock: { method: typeof test.mock.method } },
  toolName: string,
  toolInput: Record<string, unknown>
) {
  const requests: string[] = [];
  let calledTool = false;
  const reply = (content: Array<Record<string, unknown>>, stopReason: string) =>
    Response.json({
      id: `msg_${requests.length}`,
      type: "message",
      role: "assistant",
      model: "claude-sonnet-5.5",
      content,
      stop_reason: stopReason,
      usage: { input_tokens: 1, output_tokens: 1 },
    });
  const fetchMock = context.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.endsWith("/messages")) return new Response("not found", { status: 404 });
      const raw = String(init?.body ?? "{}");
      requests.push(raw);
      const tools = ((JSON.parse(raw) as { tools?: Array<{ name?: string }> }).tools ?? []).map(
        (tool) => tool.name
      );
      if (!calledTool && tools.includes(toolName)) {
        calledTool = true;
        return reply(
          [{ type: "tool_use", id: "call_1", name: toolName, input: toolInput }],
          "tool_use"
        );
      }
      return reply([{ type: "text", text: "Done." }], "end_turn");
    }
  );
  return { requests, calledTool: () => calledTool, restore: () => fetchMock.mock.restore() };
}

test("saved memories and the user's message never reach the provider raw; auto-memories store raw values", async () => {
  const userId = "pii-boundary-user";
  const memories = new UserMemoryRepository();
  await memories.save(userId, {
    category: "fact",
    content: "Reach the learner's mentor at mentor@college.in for approvals.",
  });
  const vault = createEphemeralPiiVault();

  await withRecordingProvider(async (baseUrl, bodies) => {
    await runWithProviderPiiVault(vault, () =>
      processChat(
        {
          model: "gemini-3.5-flash-lite",
          messages: [
            { role: "user", content: "Remember that my email is priya@example.in for receipts." },
          ],
        },
        {
          userId,
          injectedApiKey: "fixture-only-token",
          injectedBaseUrl: baseUrl,
          allowLocalHttpForTests: true,
        }
      )
    );

    const sent = bodies.join("\n");
    assert.ok(bodies.length > 0, "the provider was called");
    assert.ok(!sent.includes("mentor@college.in"), "saved memory leaked to the provider raw");
    assert.ok(!sent.includes("priya@example.in"), "user message leaked to the provider raw");
    assert.ok(sent.includes("SARA_PII:EMAIL_"), "placeholders reach the provider instead");
  });

  const stored = (await memories.list(userId)).map((memory) => memory.content);
  assert.ok(
    stored.some((content) => content.includes("priya@example.in")),
    `auto-captured memory should hold the raw email: ${JSON.stringify(stored)}`
  );
  assert.ok(stored.every((content) => !content.includes("SARA_PII")));
});

test("tools receive the user's real values and their results return to the model tokenized", async (context) => {
  const userId = "pii-tool-user";
  const vault = createEphemeralPiiVault();
  const token = vault.tokenize("ops@vendor.in");
  const provider = mockAnthropicToolTurn(context, "memory_save", {
    content: `Vendor escalations go to ${token} first.`,
    category: "fact",
  });
  try {
    await runWithProviderPiiVault(vault, () =>
      processChat(
        {
          model: "claude-sonnet-5.5",
          conversationId: "conv-pii-tool",
          swarmMode: "off",
          messages: [
            { role: "user", content: "Save that vendor escalations go to ops@vendor.in." },
          ],
        },
        { userId, injectedApiKey: "fixture-anthropic-key" }
      )
    );
  } finally {
    provider.restore();
  }

  assert.ok(provider.calledTool(), "the lead was offered memory_save");
  const stored = (await new UserMemoryRepository().list(userId)).map((memory) => memory.content);
  assert.ok(
    stored.includes("Vendor escalations go to ops@vendor.in first."),
    `memory_save should store the raw value: ${JSON.stringify(stored)}`
  );
  const sent = provider.requests.join("\n");
  assert.ok(!sent.includes("ops@vendor.in"), "a raw value reached the provider");
});

test("a team member's web search gets the real query and its results reach the model tokenized", async (context) => {
  const vault = createEphemeralPiiVault();
  const token = vault.tokenize("priya@example.in");
  const queries: string[] = [];
  const provider = mockAnthropicToolTurn(context, "web_search", {
    query: `public profile of ${token}`,
  });
  const adapter = createSwarmToolTurnAdapter({
    modelId: "claude-sonnet-5.5",
    injectedApiKey: "fixture-anthropic-key",
  });
  assert.ok(adapter);
  const session = createSwarmToolSession({
    adapter,
    tools: createSwarmConnectorTools({
      mcpBindings: [],
      webSearchFn: async (query) => {
        queries.push(query);
        return [
          {
            title: "Directory",
            url: "https://directory.example/priya",
            snippet: "Contact priya@example.in or call 9876543210.",
          },
        ];
      },
    }),
  });
  try {
    await runWithProviderPiiVault(vault, () =>
      session.run({
        params: { modelId: "claude-sonnet-5.5" },
        runId: "run-pii",
        slotIndex: 0,
        messages: [{ role: "user", content: "Find public info for priya@example.in." }],
        systemPrompt: "Assignment: research the contact and return an envelope.",
        allowedCapabilities: ["connectors"],
        signal: new AbortController().signal,
        evidenceLedger: new EvidenceLedger(0, () => 1),
        remainingBudgetMs: () => 42_000,
      })
    );
  } finally {
    provider.restore();
  }

  assert.ok(provider.calledTool(), "the specialist was offered web_search");
  assert.deepEqual(queries, ["public profile of priya@example.in"]);
  const sent = provider.requests.join("\n");
  assert.ok(!sent.includes("priya@example.in"), "an email reached the provider raw");
  assert.ok(!sent.includes("9876543210"), "the search result leaked a phone number");
});

test("a system prompt holding a saved memory is byte-identical across turns, so it stays cacheable", async () => {
  const userId = "pii-cache-user";
  await new UserMemoryRepository().save(userId, {
    category: "fact",
    content: "The learner's guardian is reachable at guardian@family.in.",
  });
  const userKey = Buffer.alloc(32, 9);
  const systemPrompts: string[] = [];

  await withRecordingProvider(async (baseUrl, bodies) => {
    for (const question of ["Explain photosynthesis.", "Now quiz me, my number is 9876543210."]) {
      const before = bodies.length;
      await runWithProviderPiiVault(createEphemeralPiiVault({ placeholderKey: userKey }), () =>
        processChat(
          { model: "gemini-3.5-flash-lite", messages: [{ role: "user", content: question }] },
          {
            userId,
            injectedApiKey: "fixture-only-token",
            injectedBaseUrl: baseUrl,
            allowLocalHttpForTests: true,
          }
        )
      );
      const turn = bodies
        .slice(before)
        .map((body) => JSON.parse(body) as { systemInstruction?: unknown })
        .map((body) => JSON.stringify(body.systemInstruction ?? ""))
        .filter((prompt) => prompt.includes("guardian"));
      assert.ok(turn.length > 0, "the memory reached the system prompt");
      systemPrompts.push(turn[turn.length - 1]!);
    }
  });

  assert.ok(!systemPrompts[0]!.includes("guardian@family.in"));
  assert.equal(systemPrompts[0], systemPrompts[1]);
});
