import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { Request, Response } from "express";
import { MODEL_REGISTRY } from "@charan-interiors/contracts";
import {
  buildTeamPresetSystemInstruction,
  matchTeamMemberRoute,
  type ResolvedTeamMemberRoute,
} from "./teamRouting.js";
import { alsoServingResponsesApi } from "../providers/openAiResponsesMock.js";

const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), "sara-team-routing-"));
process.env["CHAT_DB_PATH"] = path.join(isolatedDir, "chat.sqlite");
process.env["SANDBOX_BASE_DIR"] = path.join(isolatedDir, "sandboxes");
// Keep the vault's encryption key out of the real ~/.local/share/openedup.
process.env["KEY_STORAGE_DIR"] = path.join(isolatedDir, "keys");

const { handleChat, handleChatStream } = await import("../http/chat.controller.js");
const { TeamPresetRepository } = await import("../repositories/teamPresetRepository.js");
const { SubagentRunRepository } = await import("../repositories/subagentRunRepository.js");
const { ConversationRepository } =
  await import("../../conversations/repositories/conversationRepository.js");
const { deleteProviderCredential, saveProviderCredential } =
  await import("../../credentials/application/credentialVault.js");

test.after(() => fs.rmSync(isolatedDir, { recursive: true, force: true }));

function createMockRes() {
  let statusCode = 200;
  let body: unknown;
  const headers = new Map<string, string>();
  const chunks: string[] = [];
  const res = {
    writableEnded: false,
    destroyed: false,
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), String(value));
      return res;
    },
    flushHeaders() {},
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      res.writableEnded = true;
      return res;
    },
    write(chunk: string) {
      chunks.push(chunk);
      return true;
    },
    end() {
      res.writableEnded = true;
      return res;
    },
    on() {
      return res;
    },
    once() {
      return res;
    },
    getStatus: () => statusCode,
    getBody: () => body,
    getRecordedHeaders: () => headers,
    getChunks: () => chunks,
  };
  return res as unknown as Response & {
    getStatus: () => number;
    getBody: () => unknown;
    getRecordedHeaders: () => Map<string, string>;
    getChunks: () => string[];
  };
}

function createMockReq(params: {
  uid: string;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
}): Request {
  const hdrs: Record<string, string> = {};
  for (const [k, v] of Object.entries(params.headers ?? {})) {
    hdrs[k.toLowerCase()] = v;
  }
  return {
    id: `req-${randomUUID().slice(0, 8)}`,
    headers: hdrs,
    body: params.body,
    principal: { uid: params.uid, email: `${params.uid}@example.test` },
    get(name: string) {
      return hdrs[name.toLowerCase()];
    },
    on() {
      return this;
    },
  } as unknown as Request;
}

test("matchTeamMemberRoute resolves by TeamMemberId, rejects unknown IDs, and falls back to unambiguous role/type", () => {
  const routes: ResolvedTeamMemberRoute[] = [
    {
      memberId: "researcher",
      name: "Researcher",
      typeName: "research",
      role: "Market Analyst",
      providerId: "openai",
      upstreamModelId: "gpt-6.2-sol",
      catalogModelId: "gpt-6.2-sol",
      apiKey: "sk-openai-key",
      baseUrl: "https://api.openai.com/v1",
      inheritedParent: false,
    },
    {
      memberId: "reviewer",
      name: "Reviewer",
      typeName: "planner",
      role: "Architecture Reviewer",
      providerId: "anthropic",
      upstreamModelId: "claude-sonnet-4-5",
      catalogModelId: "claude-sonnet-5.5",
      apiKey: "sk-ant-key",
      baseUrl: "https://api.anthropic.com",
      inheritedParent: false,
    },
  ];

  const byId = matchTeamMemberRoute(routes, { teamMemberId: "REVIEWER", role: "Other" });
  assert.equal(byId.matched?.memberId, "reviewer");
  assert.equal(byId.explicitNotFound, undefined);

  const missingId = matchTeamMemberRoute(routes, { teamMemberId: "ghost" });
  assert.equal(missingId.matched, undefined);
  assert.match(missingId.explicitNotFound ?? "", /Unknown TeamMemberId 'ghost'/);

  const byRole = matchTeamMemberRoute(routes, { role: "Market Analyst" });
  assert.equal(byRole.matched?.memberId, "researcher");

  // A role that names no member gives no match; ad-hoc children keep the lead route.
  const byUniqueType = matchTeamMemberRoute(routes, { role: "Custom Role" });
  assert.equal(byUniqueType.matched, undefined);
  assert.equal(byUniqueType.explicitNotFound, undefined);

  const prompt = buildTeamPresetSystemInstruction(
    {
      id: "00000000-0000-4000-8000-000000000001",
      ownerId: "u1",
      name: "Mixed Squad",
      description: "Two providers",
      projectId: null,
      members: [
        {
          id: "researcher",
          name: "Researcher",
          typeName: "research",
          role: "Market Analyst",
          objective: "Gather facts.",
          providerId: "openai",
          modelId: "gpt-6.2-sol",
        },
        {
          id: "reviewer",
          name: "Reviewer",
          typeName: "planner",
          role: "Architecture Reviewer",
          objective: "Verify claims.",
          providerId: "anthropic",
          modelId: "claude-sonnet-5.5",
          handoffFrom: ["researcher"],
        },
      ],
      createdAt: 1000,
      updatedAt: 1000,
    },
    routes
  );
  assert.match(prompt, /<active_team_preset>/);
  assert.match(prompt, /TeamMemberId="researcher"/);
  assert.match(prompt, /Model=openai\/gpt-6\.2-sol/);
  assert.match(prompt, /Model=anthropic\/claude-sonnet-5\.5/);
  assert.match(prompt, /HandoffFrom=\[researcher\]/);
});

test("handleChat routes mixed-provider team members via fetchProvider, keeps custom models unpriced, and persists child provider/model metadata", async () => {
  const prevFetch = globalThis.fetch;

  const userId = `team-route-user-${randomUUID().slice(0, 8)}`;
  const openaiKey = "sk-openai-team-route-test-12345";
  const anthropicKey = "sk-ant-team-route-test-67890";
  const anthropicModelId = "claude-sonnet-5.5";
  const anthropicUpstream = MODEL_REGISTRY[anthropicModelId]!.upstreamModelId;
  const openaiModelId = "gpt-6.2-sol";
  const openaiUpstream = MODEL_REGISTRY[openaiModelId]!.upstreamModelId;
  const customModelName = "my-private-unpriced-v1";

  const recordedCalls: Array<{
    url: string;
    authHeader: string | null;
    anthropicKeyHeader: string | null;
    model: string;
  }> = [];

  const openaiBaseUrl = "https://93.184.216.34/v1";
  const anthropicBaseUrl = "https://93.184.216.35/v1";

  try {
    await saveProviderCredential(userId, "openai", {
      apiKey: openaiKey,
      baseUrl: openaiBaseUrl,
    });
    await saveProviderCredential(userId, "anthropic", {
      apiKey: anthropicKey,
      baseUrl: anthropicBaseUrl,
    });

    const conv = await new ConversationRepository().create(userId, "Mixed Team Run", openaiModelId);
    const preset = await new TeamPresetRepository().create(userId, {
      name: "Dual Provider Squad",
      description: "Anthropic reviewer + custom OpenAI worker",
      projectId: null,
      members: [
        {
          id: "anthropic-reviewer",
          name: "Anthropic Reviewer",
          typeName: "research",
          role: "Security Reviewer",
          objective: "Review security posture.",
          providerId: "anthropic",
          modelId: anthropicModelId,
        },
        {
          id: "custom-worker",
          name: "Custom Worker",
          typeName: "planner",
          role: "Custom Planner",
          objective: "Draft rollout checklist.",
          providerId: "openai",
          modelId: "custom-model",
          customModel: customModelName,
        },
      ],
    });

    let leadCallCount = 0;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const headers = new Headers(init?.headers);
      const rawBody = typeof init?.body === "string" ? init.body : "{}";
      const parsed = JSON.parse(rawBody) as { model?: string };
      recordedCalls.push({
        url,
        authHeader: headers.get("authorization"),
        anthropicKeyHeader: headers.get("x-api-key"),
        model: String(parsed.model ?? ""),
      });

      // Anthropic member call
      if (url.startsWith(anthropicBaseUrl)) {
        return new Response(
          JSON.stringify({
            id: "msg_ant_1",
            type: "message",
            role: "assistant",
            model: parsed.model ?? anthropicUpstream,
            content: [{ type: "text", text: "Anthropic security review complete." }],
            stop_reason: "end_turn",
            usage: { input_tokens: 120, output_tokens: 45 },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      // Custom OpenAI member call
      if (parsed.model === customModelName) {
        return new Response(
          JSON.stringify({
            id: "chatcmpl_custom_1",
            model: customModelName,
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: "Custom unpriced rollout checklist ready." },
                finish_reason: "stop",
              },
            ],
            usage: { prompt_tokens: 90, completion_tokens: 30, total_tokens: 120 },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      // Lead coordinator on OpenAI: first call invokes both team members; second call synthesizes
      leadCallCount += 1;
      if (leadCallCount === 1) {
        return new Response(
          JSON.stringify({
            id: "chatcmpl_lead_1",
            model: openaiUpstream,
            choices: [
              {
                index: 0,
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "call_ant_1",
                      type: "function",
                      function: {
                        name: "invoke_subagent",
                        arguments: JSON.stringify({
                          TypeName: "research",
                          Role: "Security Reviewer",
                          TeamMemberId: "anthropic-reviewer",
                          Prompt: "Audit security.",
                        }),
                      },
                    },
                    {
                      id: "call_custom_2",
                      type: "function",
                      function: {
                        name: "invoke_subagent",
                        arguments: JSON.stringify({
                          TypeName: "planner",
                          Role: "Custom Planner",
                          TeamMemberId: "custom-worker",
                          Prompt: "Draft rollout.",
                        }),
                      },
                    },
                  ],
                },
                finish_reason: "tool_calls",
              },
            ],
            usage: { prompt_tokens: 200, completion_tokens: 60, total_tokens: 260 },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({
          id: "chatcmpl_lead_2",
          model: openaiUpstream,
          choices: [
            {
              index: 0,
              message: {
                role: "assistant",
                content: "Both specialists completed: security audited and rollout drafted.",
              },
              finish_reason: "stop",
            },
          ],
          usage: { prompt_tokens: 250, completion_tokens: 40, total_tokens: 290 },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }) as typeof fetch;
    globalThis.fetch = alsoServingResponsesApi(globalThis.fetch);

    const req = createMockReq({
      uid: userId,
      body: {
        conversationId: conv.id,
        model: openaiModelId,
        teamPresetId: preset.id,
        messages: [{ role: "user", content: "Run the dual provider squad." }],
      },
    });
    const res = createMockRes();
    await handleChat(req, res, () => undefined);

    assert.equal(res.getStatus(), 200, `Unexpected response: ${JSON.stringify(res.getBody())}`);
    const body = res.getBody() as {
      content: string;
      swarmState?: {
        agents: Array<{
          name: string;
          providerId?: string;
          modelId?: string;
          catalogModelId?: string;
          pricingStatus?: string;
          estimatedCostUsd?: number;
        }>;
      };
    };
    assert.match(body.content, /Both specialists completed/);

    // Verify fetchProvider hit both OpenAI and Anthropic endpoints with each provider's own BYOK key
    const anthropicCall = recordedCalls.find((call) => call.url.startsWith(anthropicBaseUrl));
    assert.ok(anthropicCall, "Expected an upstream Anthropic call via fetchProvider");
    assert.equal(anthropicCall.anthropicKeyHeader, anthropicKey);
    assert.equal(anthropicCall.model, anthropicUpstream);

    const customCall = recordedCalls.find((call) => call.model === customModelName);
    assert.ok(customCall, "Expected an upstream OpenAI call for the custom model");
    assert.ok(customCall.url.startsWith(openaiBaseUrl));
    assert.equal(customCall.authHeader, `Bearer ${openaiKey}`);

    // Verify projected swarmState agents surface providerId, modelId, catalogModelId, and unpriced status
    const agents = body.swarmState?.agents ?? [];
    assert.equal(agents.length, 2);
    const antAgent = agents.find((a) => a.name === "Security Reviewer");
    assert.ok(antAgent);
    assert.equal(antAgent.providerId, "anthropic");
    assert.equal(antAgent.modelId, anthropicUpstream);
    assert.equal(antAgent.catalogModelId, anthropicModelId);
    assert.equal(antAgent.pricingStatus, "estimated");

    const customAgent = agents.find((a) => a.name === "Custom Planner");
    assert.ok(customAgent);
    assert.equal(customAgent.providerId, "openai");
    assert.equal(customAgent.modelId, customModelName);
    assert.equal(customAgent.catalogModelId, undefined);
    assert.equal(customAgent.pricingStatus, "unpriced");
    assert.equal(customAgent.estimatedCostUsd, undefined);

    // Verify persisted subagent_runs metadata records resolved providerId/modelId/catalogModelId
    const persisted = await new SubagentRunRepository().listByConversation(userId, conv.id, 10);
    assert.equal(persisted.length, 2);
    const persistedAnt = persisted.find((r) => r.role === "Security Reviewer");
    assert.equal(persistedAnt?.metadata.providerId, "anthropic");
    assert.equal(persistedAnt?.metadata.modelId, anthropicUpstream);
    assert.equal(persistedAnt?.metadata.catalogModelId, anthropicModelId);

    const persistedCustom = persisted.find((r) => r.role === "Custom Planner");
    assert.equal(persistedCustom?.metadata.providerId, "openai");
    assert.equal(persistedCustom?.metadata.modelId, customModelName);
    assert.equal(persistedCustom?.metadata.catalogModelId, undefined);
    assert.equal(persistedCustom?.metadata.pricingStatus, "unpriced");
    assert.equal(persistedCustom?.metadata.estimatedCostUsd, undefined);
  } finally {
    globalThis.fetch = prevFetch;
    await deleteProviderCredential(userId, "openai").catch(() => undefined);
    await deleteProviderCredential(userId, "anthropic").catch(() => undefined);
  }
});

test("handleChat and handleChatStream fail before any provider call when a team member's BYOK key is missing or preset is owned by another user", async () => {
  const prevFetch = globalThis.fetch;

  const ownerId = `team-owner-${randomUUID().slice(0, 8)}`;
  const otherUserId = `team-other-${randomUUID().slice(0, 8)}`;
  let fetchCalls = 0;

  try {
    // Owner has OpenAI configured, but NOT Anthropic
    await saveProviderCredential(ownerId, "openai", { apiKey: "sk-openai-only-key-12345" });
    await saveProviderCredential(otherUserId, "openai", { apiKey: "sk-openai-other-key-12345" });

    const preset = await new TeamPresetRepository().create(ownerId, {
      name: "Requires Anthropic",
      description: "",
      projectId: null,
      members: [
        {
          id: "ant-member",
          name: "Anthropic Specialist",
          typeName: "research",
          role: "Reviewer",
          objective: "Review code.",
          providerId: "anthropic",
          modelId: "claude-sonnet-5.5",
        },
      ],
    });

    globalThis.fetch = (async () => {
      fetchCalls += 1;
      throw new Error("No upstream provider call should happen when pre-flight fails.");
    }) as typeof fetch;

    // 1. Missing Anthropic key on handleChat -> 401 with zero provider calls
    const resChat = createMockRes();
    await handleChat(
      createMockReq({
        uid: ownerId,
        body: {
          model: "gpt-6.2-sol",
          teamPresetId: preset.id,
          messages: [{ role: "user", content: "Run squad" }],
        },
      }),
      resChat,
      () => undefined
    );
    assert.equal(resChat.getStatus(), 401);
    assert.match(
      String((resChat.getBody() as { error?: string })?.error ?? ""),
      /MISSING_API_KEY:anthropic:.*Anthropic Specialist/
    );
    assert.equal(fetchCalls, 0);

    // 2. Missing Anthropic key on handleChatStream -> 401 before SSE headers, zero provider calls
    const resStream = createMockRes();
    await handleChatStream(
      createMockReq({
        uid: ownerId,
        body: {
          model: "gpt-6.2-sol",
          teamPresetId: preset.id,
          messages: [{ role: "user", content: "Run squad" }],
        },
      }),
      resStream,
      () => undefined
    );
    assert.equal(resStream.getStatus(), 401);
    assert.equal(resStream.getRecordedHeaders().get("content-type"), undefined);
    assert.match(
      String((resStream.getBody() as { error?: string })?.error ?? ""),
      /MISSING_API_KEY:anthropic:.*Anthropic Specialist/
    );
    assert.equal(fetchCalls, 0);

    // 3. Another user cannot run owner's teamPresetId -> 404 with zero provider calls
    const resCrossOwner = createMockRes();
    await handleChat(
      createMockReq({
        uid: otherUserId,
        body: {
          model: "gpt-6.2-sol",
          teamPresetId: preset.id,
          messages: [{ role: "user", content: "Steal squad" }],
        },
      }),
      resCrossOwner,
      () => undefined
    );
    assert.equal(resCrossOwner.getStatus(), 404);
    assert.match(
      String((resCrossOwner.getBody() as { error?: string })?.error ?? ""),
      /Team preset not found/
    );
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = prevFetch;
    await deleteProviderCredential(ownerId, "openai").catch(() => undefined);
    await deleteProviderCredential(otherUserId, "openai").catch(() => undefined);
  }
});

test("a child spawned by a team-routed member reuses that member's validated provider route", async () => {
  const prevFetch = globalThis.fetch;
  const userId = `team-nested-user-${randomUUID().slice(0, 8)}`;
  const openaiKey = "sk-openai-nested-route-12345";
  const anthropicKey = "sk-ant-nested-route-67890";
  const openaiModelId = "gpt-6.2-sol";
  const openaiUpstream = MODEL_REGISTRY[openaiModelId]!.upstreamModelId;
  const openaiBaseUrl = "https://93.184.216.36/v1";
  const anthropicBaseUrl = "https://93.184.216.37/v1";
  const nestedPrompt = "Check the nested detail.";
  const anthropicCalls: Array<{ key: string | null; body: string }> = [];
  let leadCallCount = 0;

  const anthropicText = (text: string) =>
    new Response(
      JSON.stringify({
        id: `msg_${randomUUID().slice(0, 8)}`,
        type: "message",
        role: "assistant",
        model: "claude",
        content: [{ type: "text", text }],
        stop_reason: "end_turn",
        usage: { input_tokens: 40, output_tokens: 10 },
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  const openaiMessage = (message: Record<string, unknown>, finishReason: string) =>
    new Response(
      JSON.stringify({
        id: `chatcmpl_${randomUUID().slice(0, 8)}`,
        model: openaiUpstream,
        choices: [{ index: 0, message, finish_reason: finishReason }],
        usage: { prompt_tokens: 50, completion_tokens: 20, total_tokens: 70 },
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );

  try {
    await saveProviderCredential(userId, "openai", { apiKey: openaiKey, baseUrl: openaiBaseUrl });
    await saveProviderCredential(userId, "anthropic", {
      apiKey: anthropicKey,
      baseUrl: anthropicBaseUrl,
    });
    const conv = await new ConversationRepository().create(
      userId,
      "Nested Team Run",
      openaiModelId
    );
    // Two "self" members make a bare TypeName ambiguous, so the nested child matches no member.
    const preset = await new TeamPresetRepository().create(userId, {
      name: "Nested Squad",
      description: "",
      projectId: null,
      members: [
        {
          id: "ant-coordinator",
          name: "Anthropic Coordinator",
          typeName: "self",
          role: "Sub Coordinator",
          objective: "Delegate one detail check.",
          providerId: "anthropic",
          modelId: "claude-sonnet-5.5",
        },
        {
          id: "openai-helper",
          name: "OpenAI Helper",
          typeName: "self",
          role: "Helper",
          objective: "Help when asked.",
          providerId: "openai",
          modelId: openaiModelId,
        },
      ],
    });

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const raw = typeof init?.body === "string" ? init.body : "{}";
      if (url.startsWith(anthropicBaseUrl)) {
        anthropicCalls.push({ key: new Headers(init?.headers).get("x-api-key"), body: raw });
        if (raw.includes("tool_result")) return anthropicText("Coordinator done.");
        if (raw.includes(nestedPrompt)) return anthropicText("Nested detail checked.");
        return new Response(
          JSON.stringify({
            id: "msg_ant_tool",
            type: "message",
            role: "assistant",
            model: "claude",
            content: [
              {
                type: "tool_use",
                id: "toolu_nested_1",
                name: "invoke_subagent",
                input: { TypeName: "self", Role: "Nested Checker", Prompt: nestedPrompt },
              },
            ],
            stop_reason: "tool_use",
            usage: { input_tokens: 40, output_tokens: 10 },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      leadCallCount += 1;
      if (leadCallCount === 1) {
        return openaiMessage(
          {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call_coord_1",
                type: "function",
                function: {
                  name: "invoke_subagent",
                  arguments: JSON.stringify({
                    TypeName: "self",
                    Role: "Sub Coordinator",
                    TeamMemberId: "ant-coordinator",
                    Prompt: "Coordinate the detail check.",
                  }),
                },
              },
            ],
          },
          "tool_calls"
        );
      }
      return openaiMessage({ role: "assistant", content: "Nested run finished." }, "stop");
    }) as typeof fetch;
    globalThis.fetch = alsoServingResponsesApi(globalThis.fetch);

    const res = createMockRes();
    await handleChat(
      createMockReq({
        uid: userId,
        body: {
          conversationId: conv.id,
          model: openaiModelId,
          teamPresetId: preset.id,
          messages: [{ role: "user", content: "Run the nested squad." }],
        },
      }),
      res,
      () => undefined
    );
    assert.equal(res.getStatus(), 200, `Unexpected response: ${JSON.stringify(res.getBody())}`);

    const nestedCall = anthropicCalls.find(
      (call) => call.body.includes(nestedPrompt) && !call.body.includes("tool_use")
    );
    assert.ok(nestedCall, "Expected the nested child to call Anthropic");
    assert.equal(nestedCall.key, anthropicKey);

    // Nested runs are not projected into swarmState, so the upstream call is the evidence:
    // without the inherited route the child fails with MISSING_API_KEY before calling out.
    assert.match(
      String((res.getBody() as { content?: string }).content ?? ""),
      /Nested run finished/
    );
  } finally {
    globalThis.fetch = prevFetch;
    await deleteProviderCredential(userId, "openai").catch(() => undefined);
    await deleteProviderCredential(userId, "anthropic").catch(() => undefined);
  }
});
