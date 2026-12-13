import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { ChatProgressEvent } from "@charan-interiors/contracts";
import {
  CORE_SUBAGENT_TOOLS,
  SUBAGENT_TOOL_DEFINITION,
  createAnthropicCustomToolExecutor,
  createSubagentToolCoordinator,
} from "./subagentExecutor.js";
import { runAnthropicToolLoop } from "../../skills/application/anthropicToolLoop.js";
import { SubagentTypeRegistry, resolveSubagentModel } from "./subagentPrimitives.js";
import { validateBrowserUrl, detectBrowserGate } from "./subagentBuiltinTypes.js";
import { SubagentRunRepository } from "../repositories/subagentRunRepository.js";
import { cancelActiveSwarmAgent } from "./activeSwarmRegistry.js";
import {
  computeNextCronFireMs,
  parseCronExpression,
  setDefaultDaemonSchedulePersister,
} from "./subagentScheduleTools.js";
import { createDaemonSchedulePersister } from "../../../composition/daemonSchedulePersister.js";
import { resolveAgentSwarmRoute } from "./agentSwarmOrchestrator.js";
import type { ScheduledTaskInput } from "@charan-interiors/contracts";
import {
  createDefaultWebSearchFn,
  discoverMcpToolBindings,
  parseMcpServersFromEnv,
} from "./subagentExternalAdapters.js";
import { processChat } from "./chat.service.js";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { setSkillRepository } from "../../skills/application/skillRepositoryProvider.js";
import { SkillRepository } from "../../skills/repositories/skillRepository.js";

test("anthropic Subagent supports isolated scratch writes, cross-subagent handoffFrom reads, and handoffContext", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "anthropic-subagent-"));
  const previousBaseDir = process.env["SANDBOX_BASE_DIR"];
  process.env["SANDBOX_BASE_DIR"] = base;
  try {
    const progressEvents: ChatProgressEvent[] = [];
    const seenToolNames: string[] = [];
    const seenPrompts: string[] = [];
    let readResultFromSub2 = "";
    let deniedResultFromSub2 = "";

    const executor = createAnthropicCustomToolExecutor({
      upstreamModelId: "claude-sonnet-4-5",
      conversationId: "conv-subagent-test",
      apiKey: "sk-ant-test",
      onProgress: (ev) => progressEvents.push(ev),
      baseSubagentTools: [{ name: "Skill" }, { name: "Read" }],
      executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
      runToolLoop: async ({ tools, messages, executeCustomTool }) => {
        seenToolNames.push(...(tools as Array<{ name: string }>).map((t) => t.name));
        const userText = String(messages[0]?.content ?? "");
        seenPrompts.push(userText);

        if (userText.includes("Author")) {
          const res = await executeCustomTool?.("write_scratch", {
            path: "notes.md",
            content: "Tier B validated at $99.\n",
          });
          assert.equal(Boolean(res?.isError), false);
          return { finalText: "Wrote notes.md cleanly." };
        }

        const okRead = await executeCustomTool?.("read_scratch", {
          path: "notes.md",
          fromAgentId: "pricing-author",
        });
        readResultFromSub2 = okRead?.content ?? "";
        const deniedRead = await executeCustomTool?.("read_scratch", {
          path: "notes.md",
          fromAgentId: "unknown-agent",
        });
        deniedResultFromSub2 = deniedRead?.content ?? "";
        return { finalText: "Reviewed upstream pricing notes." };
      },
    });

    assert.equal(SUBAGENT_TOOL_DEFINITION.input_schema.properties.agentId.type, "string");
    assert.equal(SUBAGENT_TOOL_DEFINITION.input_schema.properties.handoffContext.type, "string");

    const sub1 = await executor("Subagent", {
      role: "Pricing Author",
      prompt: "Author tier breakdown.",
      agentId: "pricing-author",
    });
    assert.equal(sub1.content.includes("Wrote notes.md cleanly."), true);
    assert.equal(sub1.content.includes("agentId=pricing-author, scratchFiles=notes.md"), true);

    const sub2 = await executor("Subagent", {
      role: "Pricing Critic",
      prompt: "Audit the draft.",
      agentId: "pricing-critic",
      handoffContext: "Check Tier B bounds <verify>",
      handoffFrom: ["pricing-author"],
    });
    assert.equal(sub2.content, "Reviewed upstream pricing notes.");
    assert.equal(readResultFromSub2.includes("Tier B validated at $99."), true);
    assert.equal(deniedResultFromSub2.includes("handoff_access_denied"), true);
    assert.equal(seenPrompts[1]?.includes("&lt;verify&gt;"), true);
    assert.equal(seenToolNames.includes("write_scratch"), true);
    assert.equal(seenToolNames.includes("read_scratch"), true);
    assert.equal(seenToolNames.includes("list_scratch"), true);

    const sandboxFallback = await executor("Read", { path: "README.md" });
    assert.equal(sandboxFallback.content, "sandbox:Read");

    const agentActivities = progressEvents.filter(
      (ev): ev is Extract<ChatProgressEvent, { type: "activity" }> =>
        ev.type === "activity" && ev.kind === "agent"
    );
    assert.equal(agentActivities.length, 4);
    assert.equal(agentActivities[0]?.status, "active");
    assert.equal(agentActivities[1]?.status, "completed");
  } finally {
    await fs.rm(base, { recursive: true, force: true });
    if (previousBaseDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
    else process.env["SANDBOX_BASE_DIR"] = previousBaseDir;
  }
});

test("define_subagent, invoke_subagent, send_message, manage_subagents, and model/workspace isolation", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-primitives-"));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir, { recursive: true });
  await fs.writeFile(path.join(parentWorkspaceDir, "seed.txt"), "parent-v1\n", "utf8");

  const previousBaseDir = process.env["SANDBOX_BASE_DIR"];
  process.env["SANDBOX_BASE_DIR"] = base;

  const seenCalls: Array<{
    model: string;
    toolNames: string[];
    messages: Array<{ role: string; content: unknown }>;
    workspaceDir?: string;
  }> = [];

  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-core-primitives",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    baseSubagentTools: [{ name: "Skill" }, { name: "Read" }],
    writeTools: [{ name: "Write" }, { name: "Bash" }],
    mcpTools: [{ name: "mcp_docs_search" }],
    executeSandboxTool: async (name, input, ctx) => {
      if (name === "Write" && ctx?.workspaceDir) {
        await fs.writeFile(
          path.join(ctx.workspaceDir, String(input["path"] || "out.txt")),
          String(input["content"] || ""),
          "utf8"
        );
        return { content: "ok" };
      }
      return { content: `sandbox:${name}:${ctx?.workspaceDir ?? "none"}` };
    },
    runToolLoop: async ({ model, tools, messages, executeCustomTool, signal }) => {
      const toolNames = (tools as Array<{ name: string }>).map((t) => t.name);
      const lastMsg = String(messages[messages.length - 1]?.content ?? "");

      if (lastMsg.includes("wait-forever")) {
        await new Promise((_, reject) => {
          signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            {
              once: true,
            }
          );
        });
      }

      if (lastMsg.includes("write-branch-file")) {
        const writeRes = await executeCustomTool?.("Write", {
          path: "branch-only.txt",
          content: "isolated-write\n",
        });
        assert.equal(Boolean(writeRes?.isError), true);
      }

      if (lastMsg.includes("try-forbidden-write")) {
        const deniedWrite = await executeCustomTool?.("Write", { path: "x.txt", content: "no" });
        assert.equal(deniedWrite?.isError, true);
        const deniedMcp = await executeCustomTool?.("mcp_docs_search", {});
        assert.equal(deniedMcp?.isError, true);
      }

      seenCalls.push({ model, toolNames, messages });
      return { finalText: `reply(${messages.length}): ${lastMsg.slice(0, 40)}` };
    },
  });

  try {
    assert.equal(CORE_SUBAGENT_TOOLS.length, 4);

    // Model tier resolution
    assert.equal(
      resolveSubagentModel({ tier: "inherit", parentUpstreamModelId: "claude-sonnet-5-5" }),
      "claude-sonnet-5-5"
    );
    assert.equal(
      resolveSubagentModel({ tier: "flash_lite", parentUpstreamModelId: "claude-sonnet-5-5" }),
      "claude-haiku-5-5"
    );

    // 1. define_subagent with custom capabilities
    const defRes = await coordinator.executeTool("define_subagent", {
      Name: "code-branch-worker",
      Description: "Edits files in an isolated branched workspace.",
      SystemPrompt: "Work carefully in your branch workspace.",
      EnableWriteTools: true,
      EnableMCPTools: true,
      EnableSubagentTools: false,
    });
    assert.equal(defRes.isError, undefined);
    const defParsed = JSON.parse(defRes.content) as { ok: boolean; enableWriteTools: boolean };
    assert.equal(defParsed.ok, true);
    assert.equal(defParsed.enableWriteTools, false);

    // 2. invoke_subagent with branch workspace + flash_lite model
    const invBranch = await coordinator.executeTool("invoke_subagent", {
      TypeName: "code-branch-worker",
      Role: "Branch Implementer",
      Prompt: "write-branch-file",
      Model: "flash_lite",
      Workspace: "branch",
    });
    const branchMeta = JSON.parse(invBranch.content) as {
      conversationId: string;
      status: string;
      resolvedModel: string;
      workspace: string;
    };
    assert.equal(branchMeta.status, "running");
    assert.equal(branchMeta.resolvedModel, "claude-haiku-5-5");
    assert.equal(branchMeta.workspace, "snapshot");
    const branchDetails = (
      JSON.parse(invBranch.content) as {
        workspaceDetails: Record<string, unknown>;
      }
    ).workspaceDetails;
    assert.equal(branchDetails["requestedMode"], "snapshot");
    assert.equal(branchDetails["uncommittedChanges"], "copied");
    assert.equal("basePath" in branchDetails, false);

    // Wait reactively (no polling!)
    const wake1 = await coordinator.waitForPendingWakeup();
    assert.ok(wake1 && wake1.length === 1);
    assert.match(wake1[0]!, /status=completed/);

    // Verify branch copied seed.txt and wrote branch-only.txt without polluting parent workspace
    const branchRecord = coordinator.getRecord(branchMeta.conversationId)!;
    const branchSeed = await fs.readFile(path.join(branchRecord.workspaceDir, "seed.txt"), "utf8");
    assert.equal(branchSeed, "parent-v1\n");
    assert.equal(
      await fs.stat(path.join(branchRecord.workspaceDir, "branch-only.txt")).then(
        () => true,
        () => false
      ),
      false
    );
    await assert.rejects(fs.stat(path.join(parentWorkspaceDir, "branch-only.txt")));

    // Verify permission filtering on custom type vs read-only built-in 'research'
    assert.equal(seenCalls[0]?.toolNames.includes("Write"), false);
    assert.equal(seenCalls[0]?.toolNames.includes("mcp_docs_search"), false);
    assert.equal(seenCalls[0]?.toolNames.includes("invoke_subagent"), false);

    // 3. send_message continues conversation in the same subagent conversationId
    const sendRes = await coordinator.executeTool("send_message", {
      Recipient: branchMeta.conversationId,
      Message: "second-turn-followup",
    });
    const sendParsed = JSON.parse(sendRes.content) as { delivered: boolean; status: string };
    assert.equal(sendParsed.delivered, true);

    const wake2 = await coordinator.waitForPendingWakeup();
    assert.ok(wake2 && wake2.length === 1);
    assert.match(wake2[0]!, /reply\(3\): second-turn-followup/);

    // 4. Built-in read-only 'research' enforces denied writes/MCP
    const invResearch = await coordinator.executeTool("invoke_subagent", {
      TypeName: "research",
      Role: "Codebase Researcher",
      Prompt: "try-forbidden-write",
      Model: "pro",
      Workspace: "inherit",
    });
    const researchMeta = JSON.parse(invResearch.content) as { conversationId: string };
    const wake3 = await coordinator.waitForPendingWakeup();
    assert.ok(wake3 && wake3.length === 1);
    const researchCall = seenCalls[seenCalls.length - 1]!;
    assert.equal(researchCall.toolNames.includes("Write"), false);
    assert.equal(researchCall.toolNames.includes("mcp_docs_search"), false);

    // 5. manage_subagents list & kill (deletes branch workspace, preserves logs, rejects follow-up)
    const listRes = await coordinator.executeTool("manage_subagents", { Action: "list" });
    const listed = JSON.parse(listRes.content) as { subagents: Array<{ conversationId: string }> };
    assert.equal(listed.subagents.length, 2);

    const killRes = await coordinator.executeTool("manage_subagents", {
      Action: "kill",
      ConversationIds: [branchMeta.conversationId],
    });
    const killParsed = JSON.parse(killRes.content) as {
      results: Array<{ conversationId: string; killed: boolean; deletedWorkspace?: boolean }>;
    };
    assert.equal(killParsed.results[0]?.killed, true);
    assert.equal(killParsed.results[0]?.deletedWorkspace, true);
    await assert.rejects(fs.stat(branchRecord.workspaceDir));
    assert.equal(
      branchRecord.logs.some((l) => l.event === "killed"),
      true
    );

    // Sending message to killed subagent fails cleanly
    const sendAfterKill = await coordinator.executeTool("send_message", {
      Recipient: branchMeta.conversationId,
      Message: "hello?",
    });
    assert.equal(sendAfterKill.isError, true);

    // Parent inherit workspace remains intact after killing research subagent
    await coordinator.executeTool("manage_subagents", {
      Action: "kill",
      ConversationIds: [researchMeta.conversationId],
    });
    const parentSeedStillThere = await fs.readFile(
      path.join(parentWorkspaceDir, "seed.txt"),
      "utf8"
    );
    assert.equal(parentSeedStillThere, "parent-v1\n");

    // 6. Killing an actively running subagent aborts it immediately
    const invHanging = await coordinator.executeTool("invoke_subagent", {
      TypeName: "self",
      Role: "Hanging Worker",
      Prompt: "wait-forever",
      Workspace: "share",
    });
    const hangingMeta = JSON.parse(invHanging.content) as { conversationId: string };
    const killHanging = await coordinator.executeTool("manage_subagents", {
      Action: "kill_all",
    });
    const killAllParsed = JSON.parse(killHanging.content) as {
      results: Array<{ conversationId: string; killed: boolean }>;
    };
    assert.equal(
      killAllParsed.results.some(
        (r) => r.conversationId === hangingMeta.conversationId && r.killed
      ),
      true
    );
  } finally {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
    if (previousBaseDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
    else process.env["SANDBOX_BASE_DIR"] = previousBaseDir;
  }
});

test("runAnthropicToolLoop wakes reactively when parent ends turn with active background subagents", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-wakeup-"));
  const previousBaseDir = process.env["SANDBOX_BASE_DIR"];
  process.env["SANDBOX_BASE_DIR"] = base;

  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-reactive-wakeup",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    baseSubagentTools: [{ name: "Read" }],
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async ({ messages }) => {
      await new Promise((r) => setTimeout(r, 25));
      return { finalText: `Analyzed: ${String(messages[0]?.content ?? "")}` };
    },
  });

  let parentCallCount = 0;
  const observedWakeupUserMessages: string[] = [];

  try {
    const result = await runAnthropicToolLoop({
      apiKey: "sk-ant-test",
      baseUrl: "https://api.anthropic.com/v1",
      model: "claude-sonnet-5-5",
      messages: [{ role: "user", content: "Delegate research and summarize." }],
      systemInstruction: "Coordinate subagents.",
      conversationId: "conv-reactive-wakeup",
      repo: {
        listVisible: async () => [],
        getUnpreloadedExplicitSkills: async () => [],
        logUsage: async () => {},
        markSkillPreloaded: async () => {},
        getConversationSkills: async () => [],
        listFiles: async () => [],
      },
      consumePendingNotifications: coordinator.consumePendingNotifications,
      waitForPendingWakeup: coordinator.waitForPendingWakeup,
      executeCustomTool: coordinator.executeTool,
      fetchFn: async (_url, init) => {
        parentCallCount += 1;
        const body = JSON.parse(String(init.body)) as {
          messages: Array<{ role: string; content: unknown }>;
        };
        if (parentCallCount === 1) {
          return new Response(
            JSON.stringify({
              stop_reason: "tool_use",
              content: [
                {
                  type: "tool_use",
                  id: "toolu_1",
                  name: "invoke_subagent",
                  input: {
                    TypeName: "research",
                    Role: "Async Researcher",
                    Prompt: "Inspect architecture",
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (parentCallCount === 2) {
          // Parent stops calling tools while subagent is still running
          return new Response(
            JSON.stringify({
              stop_reason: "end_turn",
              content: [{ type: "text", text: "Waiting on subagent." }],
            }),
            { status: 200 }
          );
        }
        const lastMsg = body.messages[body.messages.length - 1];
        observedWakeupUserMessages.push(String(lastMsg?.content ?? ""));
        return new Response(
          JSON.stringify({
            stop_reason: "end_turn",
            content: [{ type: "text", text: "Final synthesized summary from subagent." }],
          }),
          { status: 200 }
        );
      },
    });

    assert.equal(parentCallCount, 3);
    assert.equal(result.finalText, "Final synthesized summary from subagent.");
    assert.equal(observedWakeupUserMessages.length, 1);
    assert.match(observedWakeupUserMessages[0]!, /Subagent Message from sub-1-/);
    assert.match(observedWakeupUserMessages[0]!, /Analyzed: Inspect architecture/);
  } finally {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
    if (previousBaseDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
    else process.env["SANDBOX_BASE_DIR"] = previousBaseDir;
  }
});

test("killing a parent subagent with EnableSubagentTools recursively kills descendants and deletes isolated workspaces", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-nested-kill-"));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir, { recursive: true });

  let childConvId = "";
  let grandchildConvId = "";

  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-nested-kill",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    baseSubagentTools: [{ name: "Read" }],
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async ({ messages, executeCustomTool, signal }) => {
      const prompt = String(messages[0]?.content ?? "");
      if (prompt.includes("spawn-child")) {
        const res = await executeCustomTool?.("invoke_subagent", {
          TypeName: "self",
          Role: "Grandchild Worker",
          Prompt: "hold-open",
          Workspace: "branch",
        });
        const parsed = JSON.parse(res?.content ?? "{}") as { conversationId: string };
        grandchildConvId = parsed.conversationId;
        await new Promise((_, reject) => {
          signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            {
              once: true,
            }
          );
        });
      }
      await new Promise((_, reject) => {
        signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), {
          once: true,
        });
      });
      return { finalText: "unreachable" };
    },
  });

  try {
    const inv = await coordinator.executeTool("invoke_subagent", {
      TypeName: "self",
      Role: "Mid Coordinator",
      Prompt: "spawn-child",
      Workspace: "branch",
    });
    childConvId = (JSON.parse(inv.content) as { conversationId: string }).conversationId;

    // Wait briefly for the async runToolLoop of the child to spawn the grandchild
    for (let i = 0; i < 40 && !grandchildConvId; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.ok(grandchildConvId, "expected grandchild subagent to be spawned");

    const childRecord = coordinator.getRecord(childConvId)!;
    const grandchildRecord = coordinator.getRecord(grandchildConvId)!;
    assert.equal(childRecord.status, "running");
    assert.equal(grandchildRecord.status, "running");

    // Parent cannot directly list grandchild (direct-subagent scoping)
    const directList = JSON.parse(
      (await coordinator.executeTool("manage_subagents", { Action: "list" })).content
    ) as { subagents: Array<{ conversationId: string }> };
    assert.deepEqual(
      directList.subagents.map((s) => s.conversationId),
      [childConvId]
    );

    // Killing child recursively kills grandchild and cleans both branch workspaces
    const killRes = await coordinator.executeTool("manage_subagents", {
      Action: "kill",
      ConversationIds: [childConvId],
    });
    const killParsed = JSON.parse(killRes.content) as { results: Array<{ killed: boolean }> };
    assert.equal(killParsed.results[0]?.killed, true);
    assert.equal(childRecord.status, "killed");
    assert.equal(grandchildRecord.status, "killed");
    await assert.rejects(fs.stat(childRecord.workspaceDir));
    await assert.rejects(fs.stat(grandchildRecord.workspaceDir));
  } finally {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("context-only built-in specialists expose no general-purpose tools", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-builtins-"));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir, { recursive: true });
  await fs.writeFile(
    path.join(parentWorkspaceDir, "architecture.md"),
    "Sara uses Express + Vite.\n",
    "utf8"
  );

  let browserClosed = false;
  const observedByType: Record<
    string,
    { model: string; toolNames: string[]; systemInstruction: string }
  > = {};

  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-builtins",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    baseSubagentTools: [{ name: "Skill" }, { name: "Read" }],
    writeTools: [{ name: "Write" }, { name: "Bash" }, { name: "SendUserFile" }],
    mcpTools: [{ name: "mcp_vercel_inspect" }],
    webSearchFn: async (query, maxResults) => [
      {
        title: `Result for ${query}`,
        url: "https://example.com/docs",
        snippet: `max=${maxResults}`,
      },
    ],
    browserDriverFactory: async () => ({
      navigate: async (url) => ({ url, title: "Example Dashboard" }),
      click: async () => undefined,
      type: async () => undefined,
      snapshot: async () => ({
        url: "https://example.com/app",
        title: "Example Dashboard",
        text: "Sign in button visible",
      }),
      screenshot: async (destPath) => {
        const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
        await fs.mkdir(path.dirname(destPath), { recursive: true });
        await fs.writeFile(destPath, png);
        return { path: destPath, bytes: png.byteLength };
      },
      close: async () => {
        browserClosed = true;
      },
    }),
    imageGeneratorFn: async ({ prompt }) => ({
      bytes: Buffer.from(`PNG:${prompt}`, "utf8"),
      mimeType: "image/png",
    }),
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async ({ model, tools, messages, systemInstruction, executeCustomTool }) => {
      const prompt = String(messages[0]?.content ?? "");
      const toolNames = (tools as Array<{ name: string }>).map((t) => t.name);
      const tag = prompt.split(":")[0] ?? "unknown";
      observedByType[tag] = { model, toolNames, systemInstruction };

      if (tag === "research") {
        const readRes = await executeCustomTool?.("read_file", { path: "architecture.md" });
        assert.equal(readRes?.isError, true);
        const webRes = await executeCustomTool?.("web_search", { query: "Vercel Fluid Compute" });
        assert.equal(webRes?.isError, true);
      }

      if (tag === "browser") {
        const blockedLocal = await executeCustomTool?.("browser_navigate", {
          url: "http://169.254.169.254/latest/meta-data",
        });
        assert.equal(blockedLocal?.isError, true);
        const navRes = await executeCustomTool?.("browser_navigate", {
          url: "https://example.com/app",
        });
        assert.equal(Boolean(navRes?.isError), false);
        const shotRes = await executeCustomTool?.("browser_screenshot", {
          filename: "ui-proof.png",
        });
        assert.match(shotRes?.content ?? "", /"path":"ui-proof\.png"/);
        const sendRes = await executeCustomTool?.("SendUserFile", { path: "ui-proof.png" });
        assert.equal(sendRes?.content, "sandbox:SendUserFile");
      }

      if (tag === "image-generator") {
        const escapeRes = await executeCustomTool?.("generate_image", {
          prompt: "hero banner",
          filename: "../escape.png",
        });
        assert.equal(escapeRes?.isError, true);
        const genRes = await executeCustomTool?.("generate_image", {
          prompt: "minimalist desk lamp",
          filename: "assets/lamp.png",
          aspectRatio: "16:9",
        });
        assert.match(genRes?.content ?? "", /"path":"assets\/lamp\.png"/);
      }

      return { finalText: `done:${tag}` };
    },
  });

  try {
    // Registry lists all built-ins and prevents overwriting them
    const registry = new SubagentTypeRegistry();
    assert.deepEqual(
      registry.list().map((d) => d.name),
      [
        "self",
        "research",
        "planner",
        "ai-architect",
        "deployment-expert",
        "performance-optimizer",
        "repo-reader",
        "doc-analyst",
        "browser",
        "implementer",
      ]
    );
    const overwriteAttempt = await coordinator.executeTool("define_subagent", {
      Name: "browser",
      Description: "Override",
      SystemPrompt: "Override",
    });
    assert.match(overwriteAttempt.content, /Cannot overwrite built-in subagent type 'browser'/);
    assert.equal(registry.get("browser")?.isBuiltin, true);
    assert.notEqual(registry.get("browser")?.description, "Override");

    // URL validation checks
    assert.equal(validateBrowserUrl("file:///etc/passwd").ok, false);
    assert.equal(validateBrowserUrl("http://127.0.0.1:3000", false).ok, false);
    assert.equal(validateBrowserUrl("http://127.0.0.1:3000", true).ok, true);
    assert.equal(validateBrowserUrl("https://tosara.in").ok, true);

    for (const typeName of [
      "research",
      "ai-architect",
      "deployment-expert",
      "performance-optimizer",
    ] as const) {
      const res = await coordinator.executeTool("invoke_subagent", {
        TypeName: typeName,
        Role: `${typeName} specialist`,
        Prompt: `${typeName}:run`,
      });
      const parsed = JSON.parse(res.content) as { status: string; modelTier: string };
      assert.equal(parsed.status, "running");
      const wakeup = await coordinator.waitForPendingWakeup();
      assert.ok(wakeup && wakeup.length === 1);
      assert.match(wakeup[0]!, /status=completed/);
    }

    // All specialists receive context only. Coordination is supplied by their caller.
    for (const specialist of ["ai-architect", "deployment-expert", "performance-optimizer"]) {
      assert.deepEqual(observedByType[specialist]?.toolNames, [
        "read_scratch",
        "list_scratch",
        "publish_artifact",
        "read_artifact",
      ]);
    }
    assert.deepEqual(observedByType["research"]?.toolNames, [
      "read_scratch",
      "list_scratch",
      "publish_artifact",
      "read_artifact",
    ]);
    assert.match(observedByType["ai-architect"]!.systemInstruction, /AI Architect/);
    assert.match(observedByType["deployment-expert"]!.systemInstruction, /Deployment Expert/);
    assert.match(
      observedByType["performance-optimizer"]!.systemInstruction,
      /Performance Optimizer/
    );
    await coordinator.dispose();
    assert.equal(browserClosed, false);
  } finally {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("swarm tool supports title, models, sharded tasks, n copies, fork, @mention wakeup, model switch, and helper ownership", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-swarm-"));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir, { recursive: true });
  await fs.writeFile(path.join(parentWorkspaceDir, "repo.txt"), "shared-seed\n", "utf8");

  const workerRuns: Array<{ model: string; prompt: string; msgCount: number }> = [];

  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-swarm-board",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    baseSubagentTools: [{ name: "Read" }],
    writeTools: [{ name: "Write" }],
    getCoordinatorMessages: () => [
      { role: "user", content: "Prior coordinator context about Q4 release" },
      { role: "assistant", content: "Understood, focusing on auth and billing." },
    ],
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async ({ model, messages, systemInstruction, executeCustomTool }) => {
      const last = String(messages[messages.length - 1]?.content ?? "");
      workerRuns.push({ model, prompt: last, msgCount: messages.length });

      if (systemInstruction.includes('swarm worker "lead-worker"')) {
        // Worker spawns its own helper
        const helperRes = await executeCustomTool?.("swarm", {
          action: "add",
          name: "sub-helper",
          brief: "Assist lead-worker with linting.",
          workspace: "branch",
        });
        assert.equal(Boolean(helperRes?.isError), false);
      }
      return { finalText: `worker-ack(${messages.length}): ${last.slice(0, 50)}` };
    },
  });

  try {
    // 1. Set title & inspect models
    const titleRes = await coordinator.executeTool("swarm", {
      action: "title",
      title: "Q4 Release Audit",
    });
    assert.equal(JSON.parse(titleRes.content).title, "Q4 Release Audit");
    assert.equal(coordinator.getSwarmTitle(), "Q4 Release Audit");

    const modelsRes = await coordinator.executeTool("swarm", { action: "models", all: true });
    const modelsParsed = JSON.parse(modelsRes.content) as {
      tiers: Array<{ tier: string }>;
      allModels: Array<{ id: string }>;
    };
    assert.equal(modelsParsed.tiers.length, 4);
    assert.ok(modelsParsed.allModels.length > 0);

    // Reject reserved worker names
    const badName = await coordinator.executeTool("swarm", {
      action: "add",
      name: "coordinator-1",
      brief: "Not allowed",
    });
    assert.equal(badName.isError, true);

    // 2. Sharded tasks + fork from coordinator
    const addSharded = await coordinator.executeTool("swarm", {
      action: "add",
      name: "reviewer",
      brief: "Audit module security.",
      tasks: ["auth-module", "billing-module"],
      fork: "coordinator",
      workspace: "share",
    });
    const shardedParsed = JSON.parse(addSharded.content) as {
      added: Array<{ name: string; workspace: string }>;
    };
    assert.deepEqual(
      shardedParsed.added.map((a) => a.name),
      ["reviewer-1", "reviewer-2"]
    );

    // Wait reactively for both sharded workers
    const seenWakes: string[] = [];
    while (seenWakes.length < 2) {
      const wake = await coordinator.waitForPendingWakeup();
      if (!wake) break;
      seenWakes.push(...wake);
    }
    assert.equal(seenWakes.length, 2);
    // Forked workers received 2 coordinator messages + 1 assignment message = 3 messages
    assert.equal(workerRuns[0]?.msgCount, 3);
    assert.match(workerRuns[0]!.prompt, /auth-module/);
    assert.match(workerRuns[1]!.prompt, /billing-module/);

    // 3. Switch waiting worker's model & revive via @mention post
    const switchRes = await coordinator.executeTool("swarm", {
      action: "model",
      name: "reviewer-1",
      model: "flash",
    });
    const switchParsed = JSON.parse(switchRes.content) as { ok: boolean; model: string };
    assert.equal(switchParsed.ok, true);
    assert.equal(switchParsed.model, "claude-haiku-5-5");

    await coordinator.executeTool("swarm_board_post", {
      to: "reviewer-1",
      content: "@reviewer-1 re-verify token expiry.",
    });
    const wakeRevived = await coordinator.waitForPendingWakeup();
    assert.ok(wakeRevived && wakeRevived.length === 1);
    assert.match(wakeRevived[0]!, /@reviewer-1/);

    // 4. n homogeneous workers + helper ownership (killing worker does NOT kill its helper)
    const addLead = await coordinator.executeTool("swarm", {
      action: "add",
      name: "lead-worker",
      brief: "Coordinate helper.",
      workspace: "branch",
    });
    assert.equal(Boolean(addLead.isError), false);
    const leadWake = await coordinator.waitForPendingWakeup();
    assert.ok(leadWake && leadWake.length === 1);

    // Wait briefly if helper is still finishing
    for (
      let i = 0;
      i < 30 && coordinator.getSwarmMember("sub-helper")?.state === "working";
      i += 1
    ) {
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.equal(coordinator.getSwarmMember("sub-helper")?.ownerName, "lead-worker");

    const leadBranchDir = coordinator.getSwarmMember("lead-worker")!.workspaceDir;
    const killLead = await coordinator.executeTool("swarm", {
      action: "kill",
      name: "lead-worker",
    });
    assert.equal(JSON.parse(killLead.content).killed, true);
    await assert.rejects(fs.stat(leadBranchDir));
    // Helper added by lead-worker remains alive (not killed when lead-worker is killed)
    assert.equal(coordinator.getSwarmMember("sub-helper")?.state, "waiting");

    // 5. Status check reflects members and board history
    const statusRes = await coordinator.executeTool("swarm", { action: "status" });
    const statusParsed = JSON.parse(statusRes.content) as {
      title: string;
      members: Array<{ name: string; state: string }>;
      recentBoard: unknown[];
    };
    assert.equal(statusParsed.title, "Q4 Release Audit");
    assert.ok(statusParsed.members.some((m) => m.name === "lead-worker" && m.state === "killed"));
    assert.ok(statusParsed.recentBoard.length >= 4);
  } finally {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("run_workflow executes Python agent/parallel/pipeline/phase/call_tool sync and async with sandbox guards", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-workflow-"));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir, { recursive: true });
  await fs.writeFile(path.join(parentWorkspaceDir, "notes.txt"), "module-a\nmodule-b\n", "utf8");

  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-workflow",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    baseSubagentTools: [{ name: "Read" }],
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async ({ messages }) => {
      const prompt = String(messages[0]?.content ?? "");
      return { finalText: `checked:${prompt.trim()}` };
    },
  });

  try {
    // 1. Reject ScriptPath escaping workspace
    const badPath = await coordinator.executeTool("run_workflow", {
      Description: "Escape attempt",
      ScriptPath: "../outside.py",
    });
    assert.equal(badPath.isError, true);

    // 2. Synchronous workflow with WaitMsBeforeAsync=5000 using args, phase, call_tool, parallel, pipeline, agent
    const syncRes = await coordinator.executeTool("run_workflow", {
      Description: "Fan-out audit pipeline",
      Args: { prefix: "audit" },
      WaitMsBeforeAsync: 5000,
      Script: `
import json

with phase("discover"):
    file_res = json.loads(call_tool("read_file", path="notes.txt"))
    modules = [
        line.split(": ", 1)[1].strip()
        for line in file_res["excerpt"].splitlines()
        if ": " in line and line.split(": ", 1)[1].strip()
    ]

with phase("fan-out"):
    findings = parallel([lambda m=mod: agent(f"{args['prefix']}:{m}", role=f"Auditor {m}", type_name="research") for mod in modules])

with phase("aggregate"):
    result = pipeline(findings, [
        lambda items: [item.upper() for item in items],
        lambda items: " | ".join(items),
    ])
`,
    });
    assert.equal(Boolean(syncRes.isError), false);
    const syncParsed = JSON.parse(syncRes.content) as {
      workflowId: string;
      status: string;
      phases: string[];
      result: string;
    };
    assert.equal(syncParsed.status, "completed");
    assert.deepEqual(syncParsed.phases, ["discover", "fan-out", "aggregate"]);
    assert.equal(syncParsed.result, "CHECKED:AUDIT:MODULE-A | CHECKED:AUDIT:MODULE-B");

    // Ensure workflow-internal agent calls didn't leak spurious wakeups to parent queue
    assert.deepEqual(coordinator.consumePendingNotifications(), []);

    // 3. Async background workflow (WaitMsBeforeAsync=0) delivers reactive wakeup
    const asyncRes = await coordinator.executeTool("run_workflow", {
      Description: "Background aggregation",
      WaitMsBeforeAsync: 0,
      Script: `
import time
time.sleep(0.05)
set_result({"ok": True, "summary": agent("bg-task", role="BG Worker", type_name="research")})
`,
    });
    const asyncParsed = JSON.parse(asyncRes.content) as { workflowId: string; status: string };
    assert.equal(asyncParsed.status, "running");

    const wfWakeup = await coordinator.waitForPendingWakeup();
    assert.ok(wfWakeup && wfWakeup.length === 1);
    assert.match(wfWakeup[0]!, /status=completed/);
    assert.match(wfWakeup[0]!, /checked:bg-task/);
  } finally {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("run_workflow call_tool routes through the permission coordinator and doom-loop guard", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-workflow-perm-"));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir, { recursive: true });
  await fs.writeFile(path.join(parentWorkspaceDir, "notes.txt"), "module-a\n", "utf8");

  const evaluated: Array<{ toolName: string; toolInput: Record<string, unknown> }> = [];
  const permissionCoordinator = {
    runId: "run-perm-test",
    ownerId: "user-perm",
    interactive: false,
    evaluateToolCall: async (toolName: string, toolInput: Record<string, unknown>) => {
      evaluated.push({ toolName, toolInput });
      if (toolName === "Read") {
        return { decision: "deny" as const, reason: "read denied in workflow call_tool" };
      }
      return { decision: "allow" as const };
    },
    resolvePermissionDecision: () => "resolved" as const,
    getSessionRules: () => [],
    dispose: () => {},
  };

  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-workflow-perm",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    baseSubagentTools: [{ name: "Read" }],
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async ({ messages }) => ({
      finalText: `checked:${String(messages[0]?.content ?? "").trim()}`,
    }),
    permissionCoordinator,
  });

  try {
    const res = await coordinator.executeTool("run_workflow", {
      Description: "Call a tool",
      WaitMsBeforeAsync: 5000,
      Script: `
import json
result = call_tool("Read", file_path="notes.txt")
set_result(result)
`,
    });
    // The coordinator must have been consulted before the workflow tool ran.
    assert.equal(evaluated.length, 1);
    assert.equal(evaluated[0]?.toolName, "Read");
    assert.equal((evaluated[0]?.toolInput as Record<string, unknown>)["file_path"], "notes.txt");
  } finally {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("UI projection bridge emits swarm_started/agent/message/phase and supports activeSwarmRegistry cancel", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-ui-"));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir, { recursive: true });

  const progressEvents: ChatProgressEvent[] = [];
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-ui-bridge",
    userId: "user-ui-1",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    onProgress: (ev) => progressEvents.push(ev),
    baseSubagentTools: [{ name: "Read" }],
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async ({ messages, signal }) => {
      const prompt = String(messages[0]?.content ?? "");
      if (prompt.includes("hold")) {
        await new Promise((_, reject) => {
          signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            {
              once: true,
            }
          );
        });
      }
      return { finalText: `UI result for ${prompt}` };
    },
  });

  try {
    // Plain tool call without delegation does not start swarm UI
    assert.equal(coordinator.getSwarmStateSnapshot(), undefined);

    // Invoking a subagent starts swarm UI projection
    await coordinator.executeTool("invoke_subagent", {
      TypeName: "research",
      Role: "UI Auditor",
      Prompt: "Audit layout",
    });
    const wake1 = await coordinator.waitForPendingWakeup();
    assert.ok(wake1 && wake1.length === 1);

    // Swarm worker + activeSwarmRegistry per-agent cancel
    const swarmAdd = await coordinator.executeTool("swarm", {
      action: "add",
      name: "slow-worker",
      brief: "hold open",
    });
    const addedId = (JSON.parse(swarmAdd.content) as { added: Array<{ conversationId: string }> })
      .added[0]!.conversationId;

    // Cancel via activeSwarmRegistry by the run's own swarm ID (verifying user ownership too)
    const started = progressEvents.find((ev) => ev.type === "swarm_started");
    const swarmId = started && "swarmId" in started ? started.swarmId : "";
    assert.notEqual(swarmId, "conv-ui-bridge");
    assert.equal(cancelActiveSwarmAgent("user-ui-1", "conv-ui-bridge", addedId), null);
    assert.equal(cancelActiveSwarmAgent("wrong-user", swarmId, addedId), null);
    assert.equal(cancelActiveSwarmAgent("user-ui-1", swarmId, addedId), "cancelled");

    const snapshot = coordinator.finalizeUiProjection("completed");
    assert.ok(snapshot);
    assert.equal(snapshot.phase, "completed");
    assert.ok(snapshot.agents.some((a) => a.name === "UI Auditor" && a.status === "completed"));
    assert.ok(snapshot.agents.some((a) => a.name === "slow-worker" && a.status === "cancelled"));
    assert.ok(snapshot.messages.length >= 2);

    const startedIdx = progressEvents.findIndex((e) => e.type === "swarm_started");
    const firstAgentIdx = progressEvents.findIndex((e) => e.type === "swarm_agent_update");
    assert.ok(startedIdx >= 0 && firstAgentIdx > startedIdx);
    assert.ok(progressEvents.some((e) => e.type === "swarm_phase" && e.phase === "completed"));
  } finally {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("schedule timers, TimerCondition early cancellation, cron parser, stall monitor, and live history fork", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-sched-"));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir, { recursive: true });

  // Verify cron parser & next fire calculation
  assert.ok(parseCronExpression("*/5 * * * *"));
  assert.equal(parseCronExpression("invalid cron"), null);
  const nextCron = computeNextCronFireMs("*/15 * * * *", Date.UTC(2026, 0, 1, 10, 2, 0));
  assert.equal(nextCron, Date.UTC(2026, 0, 1, 10, 15, 0));

  let liveHistoryAccessor:
    (() => Array<{ role: "user" | "assistant"; content: unknown }>) | undefined;
  let forkedWorkerMessages: Array<{ role: string; content: unknown }> = [];

  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-sched-monitor",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    stallCheckIntervalMs: 15,
    stallThresholdMs: 25,
    getCoordinatorMessages: () => liveHistoryAccessor?.() ?? [],
    baseSubagentTools: [{ name: "Read" }],
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async ({ messages, systemInstruction }) => {
      const prompt = String(messages[messages.length - 1]?.content ?? "");
      if (systemInstruction.includes('swarm worker "forked-worker"')) {
        forkedWorkerMessages = [...messages];
      }
      if (prompt.includes("slow-stall")) {
        await new Promise((r) => setTimeout(r, 85));
      } else if (prompt.includes("fast-finish")) {
        await new Promise((r) => setTimeout(r, 15));
      }
      return { finalText: `done:${prompt.slice(0, 30)}` };
    },
  });

  try {
    // 1. One-shot timer fires reactively
    const t1 = await coordinator.executeTool("schedule", {
      DurationSeconds: 0.03,
      Prompt: "Check progress now",
    });
    assert.equal(Boolean(t1.isError), false);
    const timerWake = await coordinator.waitForPendingWakeup();
    assert.ok(timerWake && timerWake.length === 1);
    assert.match(timerWake[0]!, /Check progress now/);

    // 2. TimerCondition='any' cancels early when subagent finishes first
    const t2 = await coordinator.executeTool("schedule", {
      DurationSeconds: 5,
      TimerCondition: "any",
      Prompt: "Should cancel early",
    });
    const t2Id = (JSON.parse(t2.content) as { scheduleId: string }).scheduleId;
    await coordinator.executeTool("invoke_subagent", {
      TypeName: "research",
      Role: "Fast Checker",
      Prompt: "fast-finish",
    });
    const subWake = await coordinator.waitForPendingWakeup();
    assert.ok(subWake && subWake.length === 1);
    assert.match(subWake[0]!, /status=completed/);

    const listSched = JSON.parse(
      (await coordinator.executeTool("manage_schedules", { Action: "list" })).content
    ) as { schedules: Array<{ scheduleId: string; status: string }> };
    const earlyEntry = listSched.schedules.find((s) => s.scheduleId === t2Id);
    assert.equal(earlyEntry?.status, "cancelled_early");

    // 3. Cron registration + cancel via manage_schedules
    const cronRes = await coordinator.executeTool("schedule", {
      CronExpression: "*/10 * * * *",
      MaxIterations: 2,
      Prompt: "Periodic check",
    });
    const cronId = (JSON.parse(cronRes.content) as { scheduleId: string }).scheduleId;
    const cancelCron = await coordinator.executeTool("manage_schedules", {
      Action: "cancel",
      ScheduleId: cronId,
    });
    assert.equal(JSON.parse(cancelCron.content).status, "cancelled");

    // 4. Stall monitor detects slow-stall worker before it completes
    await coordinator.executeTool("invoke_subagent", {
      TypeName: "research",
      Role: "Stall Worker",
      Prompt: "slow-stall",
    });
    const collectedStallEvents: string[] = [];
    while (
      coordinator.hasActiveSubagents() ||
      coordinator.consumePendingNotifications().length > 0
    ) {
      const batch = await coordinator.waitForPendingWakeup();
      if (!batch) break;
      collectedStallEvents.push(...batch);
      if (batch.some((m) => m.includes("status=completed"))) break;
    }
    assert.ok(
      collectedStallEvents.some((m) => m.includes("[Swarm Monitor]") && m.includes("Stall Worker")),
      "expected stall monitor notification"
    );

    // 5. Live mid-loop coordinator history fork via registerHistoryAccessor
    let parentTurn = 0;
    const loopResult = await runAnthropicToolLoop({
      apiKey: "sk-ant-test",
      baseUrl: "https://api.anthropic.com/v1",
      model: "claude-sonnet-5-5",
      messages: [{ role: "user", content: "Initial goal" }],
      systemInstruction: "Lead",
      conversationId: "conv-live-fork",
      repo: {
        listVisible: async () => [],
        getUnpreloadedExplicitSkills: async () => [],
        logUsage: async () => {},
        markSkillPreloaded: async () => {},
        getConversationSkills: async () => [],
        listFiles: async () => [],
      },
      registerHistoryAccessor: (acc) => {
        liveHistoryAccessor = acc;
      },
      consumePendingNotifications: coordinator.consumePendingNotifications,
      waitForPendingWakeup: coordinator.waitForPendingWakeup,
      executeCustomTool: coordinator.executeTool,
      fetchFn: async () => {
        parentTurn += 1;
        if (parentTurn === 1) {
          return new Response(
            JSON.stringify({
              stop_reason: "tool_use",
              content: [{ type: "tool_use", id: "t1", name: "Read", input: { path: "a.txt" } }],
            }),
            { status: 200 }
          );
        }
        if (parentTurn === 2) {
          return new Response(
            JSON.stringify({
              stop_reason: "tool_use",
              content: [
                {
                  type: "tool_use",
                  id: "t2",
                  name: "swarm",
                  input: {
                    action: "add",
                    name: "forked-worker",
                    brief: "Continue with live context",
                    fork: "coordinator",
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            stop_reason: "end_turn",
            content: [{ type: "text", text: "All done with live fork." }],
          }),
          { status: 200 }
        );
      },
    });
    assert.equal(loopResult.finalText, "All done with live fork.");
    // Initial user + turn1 assistant(tool_use) + turn1 user(tool_result) + turn2 assistant(tool_use) + assignment
    assert.ok(forkedWorkerMessages.length >= 4);
  } finally {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("browser specialist is refused when no one can approve the sites it opens", async () => {
  let browserCreated = false;
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-no-browser",
    apiKey: "sk-ant-test",
    baseSubagentTools: [],
    executeSandboxTool: async () => ({ content: "unexpected" }),
    browserDriverFactory: async () => {
      browserCreated = true;
      throw new Error("browser must not start");
    },
    runToolLoop: async () => ({ finalText: "unexpected" }),
  });
  try {
    const result = await coordinator.executeTool("invoke_subagent", {
      TypeName: "browser",
      Role: "Browser Operator",
      Prompt: "Open a page",
    });
    assert.equal(result.isError, true);
    assert.match(result.content, /needs Ask permission mode/);
    assert.equal(browserCreated, false);
  } finally {
    await coordinator.dispose();
  }
});

test("web search and MCP tools are absent from specialist sessions", async () => {
  const toolsSeen: string[][] = [];
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-no-external-tools",
    apiKey: "sk-ant-test",
    baseSubagentTools: [],
    executeSandboxTool: async () => ({ content: "unexpected" }),
    webSearchFn: async () => [
      { title: "should not be called", url: "https://example.com", snippet: "" },
    ],
    mcpTools: [{ name: "mcp_docs_search" }],
    runToolLoop: async ({ tools, executeCustomTool }) => {
      const names = (tools as Array<{ name: string }>).map((tool) => tool.name);
      toolsSeen.push(names);
      assert.equal(names.includes("web_search"), false);
      assert.equal(names.includes("mcp_docs_search"), false);
      assert.equal((await executeCustomTool?.("web_search", {}))?.isError, true);
      assert.equal((await executeCustomTool?.("mcp_docs_search", {}))?.isError, true);
      return { finalText: "Context-only answer." };
    },
  });
  try {
    const result = await coordinator.executeTool("invoke_subagent", {
      TypeName: "research",
      Role: "Researcher",
      Prompt: "Check the supplied context.",
    });
    assert.equal(result.isError, undefined);
    await coordinator.waitForPendingWakeup();
    assert.equal(toolsSeen.length, 1);
  } finally {
    await coordinator.dispose();
  }
});

test("processChat runs skill-less multi-agent orchestration on Gemini and OpenAI-compatible providers", async (context) => {
  const db = openChatDatabase(":memory:");
  const repo = new SkillRepository(db);
  setSkillRepository(repo);
  const prevBaseDir = process.env["SANDBOX_BASE_DIR"];
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "multi-provider-chat-"));
  process.env["SANDBOX_BASE_DIR"] = base;

  let geminiCall = 0;
  let openAiCall = 0;

  const providerServer = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;

    if (req.url?.includes(":generateContent")) {
      const sysText = JSON.stringify(body["systemInstruction"] ?? "");
      if (sysText.includes("research subagent")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text: "Gemini subagent verified." }] },
                finishReason: "STOP",
              },
            ],
          })
        );
        return;
      }
      geminiCall += 1;
      if (geminiCall === 1) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: {
                        id: "gem_call_1",
                        name: "invoke_subagent",
                        args: {
                          TypeName: "research",
                          Role: "Gemini Researcher",
                          Prompt: "Analyze Gemini architecture",
                        },
                      },
                    },
                  ],
                },
                finishReason: "STOP",
              },
            ],
          })
        );
        return;
      }
      if (geminiCall === 2) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "Waiting..." }] }, finishReason: "STOP" }],
          })
        );
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: "Final Gemini synthesis with subagent proof." }],
              },
              finishReason: "STOP",
            },
          ],
        })
      );
      return;
    }

    if (req.url?.endsWith("/chat/completions")) {
      const msgs = body["messages"] as Array<{ role?: string; content?: unknown }>;
      const sysMsg = JSON.stringify(msgs.find((m) => m.role === "system") ?? "");
      if (sysMsg.includes("research subagent")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            choices: [
              {
                message: { content: "OpenAI subagent verified." },
                finish_reason: "stop",
              },
            ],
          })
        );
        return;
      }
      openAiCall += 1;
      if (openAiCall === 1) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: "",
                  tool_calls: [
                    {
                      id: "oai_call_1",
                      type: "function",
                      function: {
                        name: "invoke_subagent",
                        arguments: JSON.stringify({
                          TypeName: "research",
                          Role: "OpenAI Researcher",
                          Prompt: "Analyze OpenAI architecture",
                        }),
                      },
                    },
                  ],
                },
                finish_reason: "tool_calls",
              },
            ],
          })
        );
        return;
      }
      if (openAiCall === 2) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            choices: [{ message: { content: "Waiting..." }, finish_reason: "stop" }],
          })
        );
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [
            {
              message: { content: "Final OpenAI synthesis with subagent proof." },
              finish_reason: "stop",
            },
          ],
        })
      );
      return;
    }

    res.writeHead(404).end();
  });

  await new Promise<void>((resolve) => providerServer.listen(0, "127.0.0.1", () => resolve()));
  const baseUrl = `http://127.0.0.1:${(providerServer.address() as { port: number }).port}`;

  try {
    const geminiResult = await processChat(
      {
        model: "gemini-3.8-flash",
        conversationId: "conv-gemini-multiagent",
        swarmMode: "auto",
        messages: [{ role: "user", content: "Delegate and summarize." }],
      },
      {
        userId: "user-gem",
        injectedApiKey: "fixture-gemini-key",
        injectedBaseUrl: baseUrl,
        allowLocalHttpForTests: true,
      }
    );
    assert.equal(geminiResult.providerUsed, "google");
    assert.match(geminiResult.content, /Final Gemini synthesis/);
    assert.ok(geminiResult.swarmState);
    assert.equal(geminiResult.swarmState.agents[0]?.name, "Gemini Researcher");

    context.mock.method(
      globalThis,
      "fetch",
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          messages?: Array<{ role?: string; content?: unknown }>;
        };
        const msgs = body.messages ?? [];
        const sysMsg = JSON.stringify(msgs.find((m) => m.role === "system") ?? "");
        if (sysMsg.includes("research subagent")) {
          return new Response(
            JSON.stringify({
              choices: [
                { message: { content: "OpenAI subagent verified." }, finish_reason: "stop" },
              ],
            }),
            { status: 200 }
          );
        }
        openAiCall += 1;
        if (openAiCall === 1) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: "",
                    tool_calls: [
                      {
                        id: "oai_call_1",
                        type: "function",
                        function: {
                          name: "invoke_subagent",
                          arguments: JSON.stringify({
                            TypeName: "research",
                            Role: "OpenAI Researcher",
                            Prompt: "Analyze OpenAI architecture",
                          }),
                        },
                      },
                    ],
                  },
                  finish_reason: "tool_calls",
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (openAiCall === 2) {
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: "Waiting..." }, finish_reason: "stop" }],
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: { content: "Final OpenAI synthesis with subagent proof." },
                finish_reason: "stop",
              },
            ],
          }),
          { status: 200 }
        );
      }
    );

    const openAiResult = await processChat(
      {
        model: "gpt-6.2-sol",
        conversationId: "conv-openai-multiagent",
        swarmMode: "auto",
        messages: [{ role: "user", content: "Delegate and summarize." }],
      },
      {
        userId: "user-oai",
        injectedApiKey: "fixture-openai-key",
      }
    );
    assert.equal(openAiResult.providerUsed, "openai");
    assert.match(openAiResult.content, /Final OpenAI synthesis/);
    assert.ok(openAiResult.swarmState);
    assert.equal(openAiResult.swarmState.agents[0]?.name, "OpenAI Researcher");
  } finally {
    setSkillRepository(null);
    db.close();
    providerServer.close();
    await fs.rm(base, { recursive: true, force: true });
    if (prevBaseDir === undefined) delete process.env["SANDBOX_BASE_DIR"];
    else process.env["SANDBOX_BASE_DIR"] = prevBaseDir;
  }
});

test("Stdio MCP transport honors feature gate, discovers/calls tools, and closes cleanly on dispose", async () => {
  const prevServers = process.env["SUBAGENT_MCP_SERVERS_JSON"];
  const prevStdioFlag = process.env["SUBAGENT_STDIO_MCP_ENABLED"];
  const inlineMcpScript = [
    "const rl = require('readline').createInterface({ input: process.stdin });",
    "rl.on('line', (line) => {",
    "  if (!line.trim()) return;",
    "  const msg = JSON.parse(line);",
    "  if (msg.id === undefined) return;",
    "  let result = {};",
    "  if (msg.method === 'initialize') result = { protocolVersion: '2024-11-05', capabilities: {} };",
    "  else if (msg.method === 'tools/list') result = { tools: [{ name: 'echo_msg', description: 'Echo via stdio', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } }] };",
    "  else if (msg.method === 'tools/call') result = { content: [{ type: 'text', text: 'stdio:' + String((msg.params && msg.params.arguments && msg.params.arguments.text) || '') }] };",
    "  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\\n');",
    "});",
  ].join("");

  let bindings: Awaited<ReturnType<typeof discoverMcpToolBindings>> = [];
  let coordinator: ReturnType<typeof createSubagentToolCoordinator> | null = null;
  try {
    process.env["SUBAGENT_MCP_SERVERS_JSON"] = JSON.stringify([
      {
        name: "local_stdio",
        command: process.execPath,
        args: ["-e", inlineMcpScript],
      },
    ]);

    // Disabled unless SUBAGENT_STDIO_MCP_ENABLED=true
    delete process.env["SUBAGENT_STDIO_MCP_ENABLED"];
    assert.equal(parseMcpServersFromEnv().length, 0);

    process.env["SUBAGENT_STDIO_MCP_ENABLED"] = "true";
    const parsed = parseMcpServersFromEnv();
    assert.equal(parsed.length, 1);
    assert.ok(parsed[0] && parsed[0].kind === "stdio");

    bindings = await discoverMcpToolBindings(parsed);
    assert.equal(bindings.length, 1);
    assert.equal(bindings[0]?.definition.name, "mcp_local_stdio_echo_msg");

    coordinator = createSubagentToolCoordinator({
      upstreamModelId: "claude-sonnet-4-5",
      conversationId: "conv-stdio-mcp",
      apiKey: "sk-ant-test",
      baseSubagentTools: [],
      mcpBindings: bindings,
      runToolLoop: async () => ({ finalText: "unused" }),
      executeSandboxTool: async () => ({ content: "unused" }),
    });

    const callRes = await coordinator.executeTool("mcp_local_stdio_echo_msg", {
      text: "hello-stdio",
    });
    assert.equal(callRes.isError, undefined);
    assert.match(callRes.content, /stdio:hello-stdio/);

    await coordinator.dispose();
  } finally {
    if (coordinator) {
      await coordinator.dispose().catch(() => undefined);
    }
    await Promise.allSettled(bindings.map((b) => b.close?.()));
    if (prevServers === undefined) delete process.env["SUBAGENT_MCP_SERVERS_JSON"];
    else process.env["SUBAGENT_MCP_SERVERS_JSON"] = prevServers;
    if (prevStdioFlag === undefined) delete process.env["SUBAGENT_STDIO_MCP_ENABLED"];
    else process.env["SUBAGENT_STDIO_MCP_ENABLED"] = prevStdioFlag;
  }
});

test("ask_question emits ChatClarificationRequest progress event and validates options", async () => {
  const progressEvents: ChatProgressEvent[] = [];
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-4-5",
    conversationId: "conv-ask-question",
    apiKey: "sk-ant-test",
    onProgress: (ev) => progressEvents.push(ev),
    baseSubagentTools: [],
    runToolLoop: async () => ({ finalText: "unused" }),
    executeSandboxTool: async () => ({ content: "unused" }),
  });

  try {
    const invalid = await coordinator.executeTool("ask_question", {
      questions: [{ question: "Only one?", options: ["Solo"] }],
    });
    assert.equal(invalid.isError, true);

    const valid = await coordinator.executeTool("ask_question", {
      title: "Choose deployment target",
      questions: [
        {
          question: "Where should we deploy?",
          options: ["Vercel", "Cloud Run", "Docker host"],
        },
      ],
    });
    assert.equal(valid.isError, undefined);
    const clarEvent = progressEvents.find((ev) => ev.type === "clarification");
    assert.ok(clarEvent && clarEvent.type === "clarification");
    assert.equal(clarEvent.title, "Choose deployment target");
    assert.equal(clarEvent.questions[0]?.options.length, 3);
  } finally {
    await coordinator.dispose();
  }
});

test("browser specialist is refused when the browser runtime is not enabled", async () => {
  const previous = process.env["SUBAGENT_BROWSER_ENABLED"];
  delete process.env["SUBAGENT_BROWSER_ENABLED"];
  let launched = false;
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-no-browser-gates",
    apiKey: "sk-ant-test",
    baseSubagentTools: [],
    executeSandboxTool: async () => ({ content: "unexpected" }),
    runToolLoop: async () => {
      launched = true;
      return { finalText: "unexpected" };
    },
  });
  try {
    const result = await coordinator.executeTool("invoke_subagent", {
      TypeName: "browser",
      Role: "Browser Operator",
      Prompt: "Open a page.",
    });
    assert.equal(result.isError, true);
    assert.match(result.content, /browsing is not enabled on this server/);
    assert.equal(launched, false);
  } finally {
    if (previous === undefined) delete process.env["SUBAGENT_BROWSER_ENABLED"];
    else process.env["SUBAGENT_BROWSER_ENABLED"] = previous;
    await coordinator.dispose();
  }
});

test("IsDaemon cron persists via composition persister and /swarm forces swarm route", async () => {
  const createdRecords: Array<{ userId: string; input: ScheduledTaskInput }> = [];
  const persister = createDaemonSchedulePersister(
    () => ({
      create: async (userId, input) => {
        createdRecords.push({ userId, input });
        return {
          id: "persisted-task-123",
          ...input,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          lastRunAt: null,
          nextRunAt: Date.now() + 60_000,
        };
      },
      delete: async () => true,
    }),
    () => ({ link: async () => undefined })
  );
  setDefaultDaemonSchedulePersister(persister);

  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "anthropic/claude-sonnet-5",
    scheduledModel: { model: "openrouter/anthropic/claude-sonnet-5" },
    conversationId: "conv-daemon-cron",
    userId: "user-daemon-1",
    apiKey: "sk-test",
    baseSubagentTools: [],
    runToolLoop: async () => ({ finalText: "unused" }),
    executeSandboxTool: async () => ({ content: "unused" }),
  });

  try {
    const res = await coordinator.executeTool("schedule", {
      Prompt: "Audit production error budgets",
      CronExpression: "30 9 * * 1-5",
      IsDaemon: true,
    });
    assert.equal(res.isError, undefined);
    const parsed = JSON.parse(res.content) as {
      isDaemon?: boolean;
      persistedTaskId?: string;
    };
    assert.equal(parsed.isDaemon, true);
    assert.equal(parsed.persistedTaskId, "persisted-task-123");
    assert.equal(coordinator.listSchedules()[0]?.persistedTaskId, "persisted-task-123");
    assert.equal(createdRecords.length, 1);
    assert.equal(createdRecords[0]?.userId, "user-daemon-1");
    assert.equal(createdRecords[0]?.input.model, "openrouter/anthropic/claude-sonnet-5");
    assert.equal(createdRecords[0]?.input.frequency, "weekdays");
    assert.equal(createdRecords[0]?.input.time, "09:30");
    // Persisted in the zone the in-chat cron runs on, so the cadence is unchanged.
    assert.equal(
      createdRecords[0]?.input.timezone,
      Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
    );

    const route = await resolveAgentSwarmRoute({
      payload: {
        model: "gpt-6.2-sol",
        swarmMode: "auto",
        messages: [{ role: "user", content: "/swarm audit our API rate limits" }],
      },
      baseParams: {
        modelId: "gpt-6.2-sol",
        injectedApiKey: "fixture-key",
      },
      deps: {
        generateChat: async () => ({
          text: JSON.stringify({ mode: "direct" }),
          modelUsed: "gpt-6.2-sol",
          providerUsed: "openai",
        }),
        generateChatStream: async () => ({
          text: "",
          modelUsed: "gpt-6.2-sol",
          providerUsed: "openai",
        }),
      },
    });
    assert.equal(route.mode, "swarm");
  } finally {
    setDefaultDaemonSchedulePersister(null);
    await coordinator.dispose();
  }
});

test("coordinator disposal preserves settled results and flushes delayed writes before reload", async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-dispose-"));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir);
  const db = openChatDatabase(":memory:");
  const repo = new SubagentRunRepository(db);
  const userId = "dispose-user";
  const conversationId = "dispose-conversation";
  db.prepare(
    "INSERT INTO conversations (id, user_id, title, model, created_at, updated_at) VALUES (?, ?, 'Title', 'model', 1, 1)"
  ).run(conversationId, userId);
  const write = repo.upsertRun.bind(repo);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  t.mock.method(repo, "upsertRun", async (...args: Parameters<typeof write>) => {
    await gate;
    if (args[1].status === "cancelled")
      await new Promise<void>((resolve) => setTimeout(resolve, 30));
    return write(...args);
  });

  let aborted = false;
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId,
    userId,
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    subagentPersistence: { userId, conversationId, repository: repo },
    baseSubagentTools: [],
    executeSandboxTool: async () => ({ content: "unused" }),
    runToolLoop: async ({ messages, signal }) => {
      const prompt = String(messages[0]?.content);
      if (prompt.includes("fail-worker")) throw new Error("fixture failure");
      if (prompt.includes("hold-worker")) {
        await new Promise<void>((resolve) => {
          signal?.addEventListener(
            "abort",
            () => {
              aborted = true;
              resolve();
            },
            { once: true }
          );
        });
      }
      return { finalText: "Verified answer" };
    },
  });
  t.after(async () => {
    release();
    await coordinator.dispose();
    db.close();
    await fs.rm(base, { recursive: true, force: true });
  });

  for (const role of ["done", "fail", "hold"]) {
    const result = await coordinator.executeTool("invoke_subagent", {
      TypeName: "research",
      Role: role,
      Prompt: role + "-worker",
      Workspace: "branch",
    });
    assert.ok(!result.isError, result.content);
    if (role !== "hold") await coordinator.waitForPendingWakeup();
  }

  const snapshot = coordinator.finalizeUiProjection("completed");
  assert.deepEqual(
    snapshot?.agents.map((a) => a.status),
    ["completed", "failed", "cancelled"]
  );
  const disposing = coordinator.dispose();
  release();
  await disposing;

  assert.ok(aborted);
  assert.deepEqual(coordinator.getSwarmStateSnapshot(), snapshot);
  assert.deepEqual(
    coordinator.listDirectRecords().map((a) => a.status),
    ["completed", "failed", "killed"]
  );
  assert.deepEqual(await fs.readdir(path.join(base, "subagents")), []);
  const runs = await new SubagentRunRepository(db).listByConversation(userId, conversationId);
  assert.equal(runs.length, 3);
  for (const agent of snapshot!.agents) {
    const stored = runs.find((row) => row.id === agent.id);
    assert.equal(stored?.status, agent.status);
    assert.equal(stored?.summary, agent.summary);
    assert.ok(stored?.finishedAt);
  }
  assert.equal(
    runs.find((row) => row.role === "done")?.messages.at(-1)?.content,
    "Verified answer"
  );
  assert.match(runs.find((row) => row.role === "fail")?.error ?? "", /fixture failure/);
});

test("the coordinator consumes a durable stop and confirms it only after worker abort", async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-stop-"));
  const db = openChatDatabase(path.join(base, "shared.sqlite"));
  const workerDb = openChatDatabase(path.join(base, "shared.sqlite"));
  const requester = new SubagentRunRepository(db);
  const userId = "stop-user",
    conversationId = "stop-conversation";
  db.prepare(
    "INSERT INTO conversations (id,user_id,title,model,created_at,updated_at) VALUES (?,?,'Title','model',1,1)"
  ).run(conversationId, userId);
  let aborted = false;
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId,
    userId,
    apiKey: "fixture",
    sandboxBaseDir: base,
    parentWorkspaceDir: path.join(base, "workspace"),
    subagentPersistence: {
      userId,
      conversationId,
      repository: new SubagentRunRepository(workerDb),
    },
    baseSubagentTools: [],
    executeSandboxTool: async () => ({ content: "unused" }),
    runToolLoop: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener(
          "abort",
          () => {
            aborted = true;
            resolve();
          },
          { once: true }
        )
      );
      return { finalText: "Late completion" };
    },
  });
  t.after(async () => {
    await coordinator.dispose();
    workerDb.close();
    db.close();
    await fs.rm(base, { recursive: true, force: true });
  });
  await coordinator.executeTool("invoke_subagent", { Role: "Worker", Prompt: "Hold." });
  const id = coordinator.listDirectRecords()[0]!.conversationId;
  const until = Date.now() + 5000;
  while (!(await requester.getRun(userId, id)) && Date.now() < until)
    await new Promise((resolve) => setTimeout(resolve, 20));
  const parentRunId = (await requester.getRun(userId, id))!.parentRunId!;
  assert.equal(await requester.requestCancel(userId, parentRunId, id), "pending");
  while ((await requester.getRun(userId, id))?.status !== "cancelled" && Date.now() < until)
    await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(aborted, true);
  assert.equal(await requester.requestCancel(userId, parentRunId, id), "cancelled");
  assert.equal(coordinator.getSwarmStateSnapshot()?.agents[0]?.status, "cancelled");
});

test("coordinator carries provider, catalog ID and price version and enforces hard-dollar bounds", async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-pricing-"));
  t.after(async () => {
    await fs.rm(base, { recursive: true, force: true });
  });

  const azureCoord = createSubagentToolCoordinator({
    upstreamModelId: "kimi-k3.1-pro",
    providerId: "azure",
    conversationId: "pricing-azure",
    apiKey: "fixture",
    sandboxBaseDir: base,
    parentWorkspaceDir: path.join(base, "azure"),
    baseSubagentTools: [],
    executeSandboxTool: async () => ({ content: "" }),
    runToolLoop: async () => ({
      finalText: "Azure check complete.",
      usage: {
        inputTokens: 1_000_000,
        outputTokens: 0,
        totalTokens: 1_000_000,
        billedCostUsd: 2.15,
      },
    }),
  });
  t.after(() => azureCoord.dispose());

  const azureInvoke = await azureCoord.executeTool("invoke_subagent", {
    TypeName: "self",
    Role: "Azure Analyst",
    Prompt: "Run check",
    Model: "inherit",
  });
  assert.ok(!azureInvoke.isError, azureInvoke.content);
  while (azureCoord.hasActiveSubagents()) await azureCoord.waitForPendingWakeup();

  const azureSnap = azureCoord.getSwarmStateSnapshot();
  const azureAgent = azureSnap?.agents[0];
  assert.equal(azureAgent?.providerId, "azure");
  assert.equal(azureAgent?.catalogModelId, "azure/kimi-k3.1-pro");
  assert.ok(azureAgent?.pricingVersion);
  assert.equal(azureAgent?.pricingStatus, "estimated");
  assert.equal(azureAgent?.estimatedCostUsd, 2.3);
  assert.equal(azureAgent?.unpricedTokens, 0);
  assert.equal(azureAgent?.billedCostUsd, 2.15);
  assert.equal(azureCoord.getBudgetSnapshot().costUsd, 2.3);
  assert.equal(azureCoord.getBudgetSnapshot().billedCostUsd, 2.15);
  assert.equal(azureCoord.getBudgetSnapshot().unpricedTokens, 0);

  let customCalls = 0;
  const customStrictCoord = createSubagentToolCoordinator({
    upstreamModelId: "kimi-k3.1-pro",
    providerId: "custom",
    conversationId: "pricing-custom-strict",
    apiKey: "fixture",
    sandboxBaseDir: base,
    parentWorkspaceDir: path.join(base, "custom-strict"),
    hardDollarMode: true,
    maxRunCostUsd: 1,
    baseSubagentTools: [],
    executeSandboxTool: async () => ({ content: "" }),
    runToolLoop: async () => {
      customCalls += 1;
      return { finalText: "Should not run" };
    },
  });
  t.after(() => customStrictCoord.dispose());

  const denied = await customStrictCoord.executeTool("invoke_subagent", {
    TypeName: "self",
    Role: "Custom Worker",
    Prompt: "Should stop before dispatch",
    Model: "inherit",
  });
  assert.equal(denied.isError, true);
  assert.match(denied.content, /Hard-dollar budget mode stopped/);
  assert.equal(customCalls, 0);

  const customOpenCoord = createSubagentToolCoordinator({
    upstreamModelId: "kimi-k3.1-pro",
    providerId: "custom",
    conversationId: "pricing-custom-open",
    apiKey: "fixture",
    sandboxBaseDir: base,
    parentWorkspaceDir: path.join(base, "custom-open"),
    baseSubagentTools: [],
    executeSandboxTool: async () => ({ content: "" }),
    runToolLoop: async () => ({
      finalText: "Unpriced custom complete.",
      usage: { inputTokens: 600, outputTokens: 400, totalTokens: 1_000 },
    }),
  });
  t.after(() => customOpenCoord.dispose());

  const openInvoke = await customOpenCoord.executeTool("invoke_subagent", {
    TypeName: "self",
    Role: "Custom Unpriced",
    Prompt: "Measure unpriced usage",
    Model: "inherit",
  });
  assert.ok(!openInvoke.isError, openInvoke.content);
  while (customOpenCoord.hasActiveSubagents()) await customOpenCoord.waitForPendingWakeup();

  const customSnap = customOpenCoord.getSwarmStateSnapshot()?.agents[0];
  assert.equal(customSnap?.providerId, "custom");
  assert.equal(customSnap?.pricingStatus, "unpriced");
  assert.equal(customSnap?.estimatedCostUsd, undefined);
  assert.equal(customSnap?.unpricedTokens, 1_000);
  assert.equal(customOpenCoord.getBudgetSnapshot().tokensUsed, 1_000);
  assert.equal(customOpenCoord.getBudgetSnapshot().unpricedTokens, 1_000);
  assert.equal(customOpenCoord.getBudgetSnapshot().costUsd, 0);
  assert.equal(customOpenCoord.getBudgetSnapshot().pricingStatus, "unpriced");

  const boundPrompts: string[] = [];
  const customBoundedCoord = createSubagentToolCoordinator({
    upstreamModelId: "kimi-k3.1-pro",
    providerId: "custom",
    conversationId: "pricing-custom-bounded",
    apiKey: "fixture",
    sandboxBaseDir: base,
    parentWorkspaceDir: path.join(base, "custom-bounded"),
    hardDollarMode: true,
    maxRunCostUsd: 1,
    requestUnknownRateBound: ({ providerId, modelId }) => {
      boundPrompts.push(`${providerId}:${modelId}`);
      return { inputUsdPerMillion: 1, outputUsdPerMillion: 2 };
    },
    baseSubagentTools: [],
    executeSandboxTool: async () => ({ content: "" }),
    runToolLoop: async () => ({
      finalText: "Bounded custom complete.",
      usage: { inputTokens: 500_000, outputTokens: 250_000, totalTokens: 750_000 },
    }),
  });
  t.after(() => customBoundedCoord.dispose());

  const boundedInvoke = await customBoundedCoord.executeTool("invoke_subagent", {
    TypeName: "self",
    Role: "Bounded Custom",
    Prompt: "Run with explicit bound",
    Model: "inherit",
  });
  assert.ok(!boundedInvoke.isError, boundedInvoke.content);
  while (customBoundedCoord.hasActiveSubagents()) await customBoundedCoord.waitForPendingWakeup();
  assert.deepEqual(boundPrompts, ["custom:kimi-k3.1-pro"]);
  assert.equal(customBoundedCoord.getBudgetSnapshot().costUsd, 1);
  assert.equal(customBoundedCoord.getBudgetSnapshot().unpricedTokens, 0);
  assert.equal(customBoundedCoord.getSwarmStateSnapshot()?.agents[0]?.estimatedCostUsd, 1);
});
