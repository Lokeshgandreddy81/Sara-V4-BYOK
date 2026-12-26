import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { ChatRequest } from "@charan-interiors/contracts";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { setSkillRepository } from "../../skills/application/skillRepositoryProvider.js";
import { SkillRepository } from "../../skills/repositories/skillRepository.js";
import { processChat } from "./chat.service.js";
import {
  DELEGATION_TOOL_NAMES,
  DIRECT_MODE_DELEGATION_ERROR,
  createSubagentToolCoordinator,
} from "./subagentExecutor.js";
import { alsoServingResponsesApi } from "../providers/openAiResponsesMock.js";

type Provider = "google" | "openai" | "anthropic";
const MODELS: Record<Provider, string> = {
  google: "gemini-3.8-flash",
  openai: "gpt-6.2-sol",
  anthropic: "claude-sonnet-5.5",
};
// A model told only to work alone may still emit these calls; dispatch must refuse them.
const ATTEMPTED_CALLS = [
  { name: "invoke_subagent", input: { TypeName: "research", Role: "R", Prompt: "Go." } },
  { name: "Subagent", input: { description: "Go.", prompt: "Go.", subagent_type: "research" } },
  { name: "swarm", input: { action: "add", name: "worker", brief: "Go." } },
];

function providerOf(url: string): Provider | null {
  if (url.includes(":generateContent") || url.includes(":streamGenerateContent")) return "google";
  if (url.endsWith("/chat/completions")) return "openai";
  if (url.endsWith("/v1/messages") || url.endsWith("/messages")) return "anthropic";
  return null;
}

function declaredTools(provider: Provider, body: Record<string, unknown>): string[] {
  const tools = (body["tools"] ?? []) as Array<Record<string, unknown>>;
  if (provider === "google") {
    return tools.flatMap((tool) =>
      ((tool["functionDeclarations"] ?? []) as Array<{ name: string }>).map((fn) => fn.name)
    );
  }
  if (provider === "openai") {
    return tools.map((tool) => (tool["function"] as { name: string } | undefined)?.name ?? "");
  }
  return tools.map((tool) => String(tool["name"] ?? ""));
}

function toolCallResponse(provider: Provider): unknown {
  if (provider === "google") {
    return {
      candidates: [
        {
          content: {
            parts: ATTEMPTED_CALLS.map((call, index) => ({
              functionCall: { id: `call_${index}`, name: call.name, args: call.input },
            })),
          },
          finishReason: "STOP",
        },
      ],
    };
  }
  if (provider === "openai") {
    return {
      choices: [
        {
          message: {
            content: "",
            tool_calls: ATTEMPTED_CALLS.map((call, index) => ({
              id: `call_${index}`,
              type: "function",
              function: { name: call.name, arguments: JSON.stringify(call.input) },
            })),
          },
          finish_reason: "tool_calls",
        },
      ],
    };
  }
  return {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: MODELS.anthropic,
    content: ATTEMPTED_CALLS.map((call, index) => ({
      type: "tool_use",
      id: `call_${index}`,
      name: call.name,
      input: call.input,
    })),
    stop_reason: "tool_use",
    usage: { input_tokens: 1, output_tokens: 1 },
  };
}

function textResponse(provider: Provider, text: string): unknown {
  if (provider === "google") {
    return { candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }] };
  }
  if (provider === "openai") {
    return { choices: [{ message: { content: text }, finish_reason: "stop" }] };
  }
  return {
    id: "msg_2",
    type: "message",
    role: "assistant",
    model: MODELS.anthropic,
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    usage: { input_tokens: 1, output_tokens: 1 },
  };
}

interface TurnCapture {
  leadTools: string[] | null;
  requests: string[];
}

async function runTurn(
  context: { mock: { method: typeof test.mock.method } },
  params: {
    provider: Provider;
    swarmMode: NonNullable<ChatRequest["swarmMode"]>;
    conversationId: string;
    userId: string;
    message?: string;
    effort?: ChatRequest["effort"];
  }
): Promise<{ capture: TurnCapture; result: Awaited<ReturnType<typeof processChat>> }> {
  const capture: TurnCapture = { leadTools: null, requests: [] };
  const fetchMock = context.mock.method(
    globalThis,
    "fetch",
    alsoServingResponsesApi(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      const provider = providerOf(url);
      if (!provider) return new Response("not found", { status: 404 });
      const raw = String(init?.body ?? "{}");
      capture.requests.push(raw);
      const body = JSON.parse(raw) as Record<string, unknown>;
      const tools = declaredTools(provider, body);
      // The first call that offers tools is the lead's; it tries to delegate in Direct mode.
      if (capture.leadTools === null && tools.length > 0) {
        capture.leadTools = tools;
        if (params.swarmMode === "off") {
          return Response.json(toolCallResponse(provider));
        }
      }
      return Response.json(textResponse(provider, "Done without delegation."));
    })
  );
  try {
    const result = await processChat(
      {
        model: MODELS[params.provider],
        conversationId: params.conversationId,
        swarmMode: params.swarmMode,
        messages: [{ role: "user", content: params.message ?? "Review this and summarize." }],
        ...(params.effort ? { effort: params.effort } : {}),
      },
      { userId: params.userId, injectedApiKey: `fixture-${params.provider}-key` }
    );
    return { capture, result };
  } finally {
    fetchMock.mock.restore();
  }
}

test("Direct mode offers and runs no delegation on every provider, with and without skills", async (context) => {
  const db = openChatDatabase(":memory:");
  const repo = new SkillRepository(db);
  setSkillRepository(repo);
  const previousBaseDir = process.env["SANDBOX_BASE_DIR"];
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "direct-mode-"));
  process.env["SANDBOX_BASE_DIR"] = base;
  try {
    const skill = await repo.create({
      id: "skill-direct-mode",
      name: "security-audit",
      description: "Audits repositories for security bugs.",
      scope: "user",
      ownerId: "user-direct",
      storagePath: "",
    });
    await repo.saveSkillAgents(skill.id, [
      {
        name: "Auth Reviewer",
        description: "Inspects authentication flows.",
        tools: ["Read"],
        systemPrompt: "Audit auth code.",
      },
    ]);

    for (const provider of ["google", "openai", "anthropic"] as const) {
      for (const withSkills of [false, true]) {
        for (const swarmMode of ["off", "auto", "plan"] as const) {
          const label = `${provider} ${swarmMode} ${withSkills ? "with" : "without"} skills`;
          const conversationId = `conv-${provider}-${swarmMode}-${withSkills ? "skills" : "plain"}`;
          if (withSkills) {
            await repo.setConversationSkills(conversationId, [skill.id], "user-direct");
          }
          const { capture, result } = await runTurn(context, {
            provider,
            swarmMode,
            conversationId,
            userId: "user-direct",
            ...(swarmMode === "off" ? { message: "/swarm Review this with a team." } : {}),
          });
          assert.ok(capture.leadTools, `${label}: lead call offered tools`);
          const offeredDelegation = capture.leadTools.filter((name) =>
            DELEGATION_TOOL_NAMES.has(name)
          );
          if (swarmMode === "auto") {
            assert.ok(offeredDelegation.includes("invoke_subagent"), label);
            assert.ok(offeredDelegation.includes("Subagent"), label);
            continue;
          }
          assert.deepEqual(offeredDelegation, [], `${label}: no delegation tool offered`);
          if (swarmMode === "off") {
            // Every attempted delegation call came back refused.
            const followUp = capture.requests.find((raw) => raw.includes("Blocked in Direct mode"));
            assert.ok(followUp, `${label}: refusal returned to the model`);
            const refusals = followUp.split("Blocked in Direct mode").length - 1;
            assert.ok(refusals >= ATTEMPTED_CALLS.length, `${label}: all calls refused`);
            assert.equal(result.swarmState?.agents.length ?? 0, 0, `${label}: no agents ran`);
            assert.match(result.content, /Done without delegation/);
          }
        }
      }
    }
  } finally {
    setSkillRepository(null);
    db.close();
    // The sandbox mounts skills read-only.
    execFileSync("chmod", ["-R", "u+w", base]);
    await fs.rm(base, { recursive: true, force: true });
    if (previousBaseDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
    else process.env["SANDBOX_BASE_DIR"] = previousBaseDir;
  }
});

test("a chat turn sends the chosen effort, with room to think and still answer", async (context) => {
  const db = openChatDatabase(":memory:");
  setSkillRepository(new SkillRepository(db));
  const previousBaseDir = process.env["SANDBOX_BASE_DIR"];
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "chat-effort-"));
  process.env["SANDBOX_BASE_DIR"] = base;
  try {
    const sent = async (effort: NonNullable<ChatRequest["effort"]>) => {
      const { capture } = await runTurn(context, {
        provider: "anthropic",
        swarmMode: "auto",
        conversationId: `conv-effort-${effort}`,
        userId: "user-effort",
        effort,
      });
      const body = JSON.parse(capture.requests[0]!) as {
        max_tokens: number;
        output_config?: { effort: string };
      };
      return { effort: body.output_config?.effort, budget: body.max_tokens };
    };
    const low = await sent("Low");
    const max = await sent("Max");
    assert.equal(low.effort, "low");
    assert.equal(max.effort, "max");
    assert.ok(max.budget > low.budget, `${max.budget} should exceed ${low.budget}`);
  } finally {
    setSkillRepository(null);
    db.close();
    await fs.rm(base, { recursive: true, force: true });
    if (previousBaseDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
    else process.env["SANDBOX_BASE_DIR"] = previousBaseDir;
  }
});

test("Direct mode refuses workflow agent() tasks while swarm-capable modes keep delegation", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "direct-mode-workflow-"));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir, { recursive: true });
  let delegatedRuns = 0;
  const coordinatorFor = (delegationDisabled: boolean) =>
    createSubagentToolCoordinator({
      upstreamModelId: "claude-sonnet-5-5",
      providerId: "anthropic",
      conversationId: `conv-workflow-${delegationDisabled ? "direct" : "auto"}`,
      apiKey: "sk-ant-test",
      sandboxBaseDir: base,
      parentWorkspaceDir,
      delegationDisabled,
      baseSubagentTools: [{ name: "Read" }],
      executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
      runToolLoop: async () => {
        delegatedRuns += 1;
        return { finalText: "delegated" };
      },
    });
  const direct = coordinatorFor(true);
  const swarmCapable = coordinatorFor(false);
  try {
    const directNames = direct.getToolDefinitions().map((tool) => tool.name);
    assert.deepEqual(
      directNames.filter((name) => DELEGATION_TOOL_NAMES.has(name)),
      []
    );
    assert.ok(swarmCapable.getToolDefinitions().some((tool) => tool.name === "invoke_subagent"));
    assert.ok(swarmCapable.getToolDefinitions().some((tool) => tool.name === "swarm"));

    for (const name of DELEGATION_TOOL_NAMES) {
      const refused = await direct.executeTool(name, {});
      assert.deepEqual(refused, { content: DIRECT_MODE_DELEGATION_ERROR, isError: true }, name);
    }

    const workflow = await direct.executeTool("run_workflow", {
      Description: "Fan out",
      WaitMsBeforeAsync: 5000,
      Script: 'result = agent("check module", role="Auditor", type_name="research")\n',
    });
    assert.match(workflow.content, /Blocked in Direct mode/);
    assert.equal(delegatedRuns, 0);
  } finally {
    await direct.dispose();
    await swarmCapable.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});
