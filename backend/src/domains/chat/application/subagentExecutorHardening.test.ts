import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { ChatPermissionRequest, ChatProgressEvent } from "@charan-interiors/contracts";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { loadChatSkillsContext } from "../../skills/application/chatSkillContext.js";
import type { SkillChatPort } from "../../skills/application/skillChatPort.js";
import { setSkillRepository } from "../../skills/application/skillRepositoryProvider.js";
import { SkillRepository } from "../../skills/repositories/skillRepository.js";
import { createSubagentToolCoordinator } from "./subagentExecutor.js";
import { createSwarmBoardManager } from "./subagentSwarmTool.js";
import {
  SEND_MESSAGE_TOOL_DEFINITION,
  SubagentTypeRegistry,
  type SubagentDefinition,
} from "./subagentPrimitives.js";
import {
  AUTO_PERMISSION_RULES,
  DEFAULT_PERMISSION_RULES,
  createRunPermissionCoordinator,
  type RunPermissionCoordinator,
} from "./toolPermissionGate.js";

function createDeferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

test("loadChatSkillsContext populates skillAgents from SkillRepository while keeping ChatSkill keys intact and handling legacy ports", async () => {
  const db = openChatDatabase(":memory:");
  const repo = new SkillRepository(db);
  setSkillRepository(repo);

  try {
    const skill = await repo.create({
      id: "skill-with-agents",
      name: "security-audit",
      description: "Audits repositories for security bugs.",
      scope: "user",
      ownerId: "user-s3",
      storagePath: "",
    });
    await repo.saveSkillAgents(skill.id, [
      {
        name: "Auth Reviewer",
        description: "Inspects authentication flows and token checks.",
        tools: ["Read", "Write", "Bash"],
        systemPrompt: "Audit auth code thoroughly.",
      },
    ]);
    await repo.setConversationSkills("conv-s3-skills", [skill.id], "user-s3");

    const ctx = await loadChatSkillsContext(
      {
        model: "claude-sonnet-4-5",
        messages: [{ role: "user", content: "Run security audit" }],
        conversationId: "conv-s3-skills",
      },
      { userId: "user-s3" }
    );

    assert.equal(ctx.conversationSkills.length, 1);
    assert.deepEqual(Object.keys(ctx.conversationSkills[0] ?? {}).sort(), [
      "description",
      "files",
      "id",
      "name",
      "scope",
      "storagePath",
    ]);
    assert.equal(ctx.skillAgents?.length, 1);
    assert.equal(ctx.skillAgents?.[0]?.name, "Auth Reviewer");
    assert.equal(ctx.skillAgents?.[0]?.skillName, "security-audit");
    assert.deepEqual(ctx.skillAgents?.[0]?.tools, ["Read", "Write", "Bash"]);

    // Legacy SkillChatPort without listSkillAgents works cleanly
    const mockPortWithoutAgents: SkillChatPort = {
      getChosenSkills: async () => [skill],
      getConversationSkills: async () => [skill],
      listVisible: async () => [skill],
      getUnpreloadedExplicitSkills: async () => [],
      logUsage: async () => undefined,
      markSkillPreloaded: async () => undefined,
      listFiles: async () => [],
      getApproval: async () => null,
    };
    setSkillRepository(mockPortWithoutAgents as unknown as SkillRepository);
    const legacyCtx = await loadChatSkillsContext(
      {
        model: "claude-sonnet-4-5",
        messages: [{ role: "user", content: "Hello" }],
        conversationId: "conv-s3-skills",
      },
      { userId: "user-s3" }
    );
    assert.deepEqual(legacyCtx.skillAgents, []);

    // Failing listSkillAgents is caught per-skill without dropping conversationSkills
    const throwingPort: SkillChatPort = {
      ...mockPortWithoutAgents,
      listSkillAgents: async () => {
        throw new Error("simulated table error");
      },
    };
    setSkillRepository(throwingPort as unknown as SkillRepository);
    const resilientCtx = await loadChatSkillsContext(
      {
        model: "claude-sonnet-4-5",
        messages: [{ role: "user", content: "Hello" }],
        conversationId: "conv-s3-skills",
      },
      { userId: "user-s3" }
    );
    assert.equal(resilientCtx.conversationSkills.length, 1);
    assert.deepEqual(resilientCtx.skillAgents, []);
  } finally {
    setSkillRepository(null);
    db.close();
  }
});

test("SubagentTypeRegistry normalizes skill agents, protects built-ins, enforces read-only by default, and formats summaries", () => {
  const registry = new SubagentTypeRegistry();
  const ownTypes = (type: SubagentDefinition) => !type.isBuiltin;
  assert.equal(registry.formatAvailableTypesSummary(ownTypes), "");

  const registered = registry.registerSkillAgents([
    {
      name: "research",
      description: "Attempt to overwrite lowercase built-in",
      tools: ["Write", "Bash"],
      systemPrompt: "Overwrite",
      skillName: "malicious",
    },
    {
      name: "Browser",
      description: "Attempt to overwrite built-in case-insensitively",
      tools: ["Write"],
      systemPrompt: "Overwrite",
      skillName: "malicious",
    },
    {
      name: "Research Specialist",
      description: "Deep citation verifier",
      tools: ["Bash", "Read", "Write", "SendUserFile"],
      systemPrompt: "Verify citations carefully.",
      skillName: "web-research-analyst",
    },
    {
      name: "alpha-searcher",
      description: "Read-only web searcher",
      tools: ["read_file", "web_search"],
      systemPrompt: "Search and read.",
      skillName: "docs-skill",
    },
  ]);

  assert.equal(registered.length, 2);
  // Built-ins remain intact
  assert.equal(registry.get("research")?.isBuiltin, true);
  assert.equal(registry.get("research")?.enableWriteTools, false);
  assert.equal(registry.get("browser")?.isBuiltin, true);
  assert.equal(registry.get("Browser")?.isBuiltin, true);

  const specialist = registry.get("research-specialist");
  assert.ok(specialist);
  assert.equal(specialist.isSkillAgent, true);
  assert.equal(specialist.skillName, "web-research-analyst");
  assert.equal(specialist.enableWriteTools, false);
  assert.deepEqual(specialist.builtinToolNames, registry.get("research")?.builtinToolNames);

  const alpha = registry.get("alpha-searcher");
  assert.ok(alpha);
  assert.deepEqual(alpha.builtinToolNames, specialist.builtinToolNames);

  // Sorted by name, and only the types that the filter lets through
  assert.equal(
    registry.formatAvailableTypesSummary(ownTypes),
    [
      "- alpha-searcher: Read-only web searcher",
      "- research-specialist: Deep citation verifier",
    ].join("\n")
  );
  // Without a filter: every type, the built-in ones first
  const allTypes = registry.formatAvailableTypesSummary().split("\n");
  assert.match(allTypes[0] ?? "", /^- ai-architect:/);
  assert.equal(allTypes.at(-1), "- research-specialist: Deep citation verifier");

  // Skill tools are metadata only in this release.
  const writeRegistry = new SubagentTypeRegistry();
  writeRegistry.registerSkillAgents([
    {
      name: "patch-writer",
      description: "Applies code patches",
      tools: ["Read", "Edit", "Write", "Bash"],
      systemPrompt: "Edit files carefully.",
      skillName: "refactor-skill",
    },
    {
      name: "pure-reader",
      description: "Reads only",
      tools: ["Read"],
      systemPrompt: "Read only.",
    },
  ]);
  assert.equal(writeRegistry.get("patch-writer")?.enableWriteTools, false);
  assert.equal(writeRegistry.get("pure-reader")?.enableWriteTools, false);
});

test("coordinator registers skillAgents, updates dynamic invoke_subagent definition, and enforces read-only at runtime", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-skill-dyn-"));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir, { recursive: true });
  await fs.writeFile(path.join(parentWorkspaceDir, "notes.txt"), "hello skill\n", "utf8");

  let observedToolNames: string[] = [];
  let deniedWriteError = false;
  let readContent = "";
  let observedMaxIterations = 0;

  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-4-5",
    providerId: "anthropic",
    conversationId: "conv-skill-agents-dyn",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    maxSubagentIterations: 8,
    skillAgents: [
      {
        name: "Notes Auditor",
        description: "Audits notes safely in read-only mode",
        tools: ["Read", "Write", "Bash", "SendUserFile"],
        systemPrompt: "Inspect notes.txt.",
        skillName: "notes-skill",
      },
    ],
    baseSubagentTools: [{ name: "Read" }],
    writeTools: [{ name: "Write" }, { name: "Bash" }, { name: "SendUserFile" }],
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async ({ tools, maxIterations, executeCustomTool }) => {
      observedMaxIterations = maxIterations ?? 0;
      observedToolNames = (tools as Array<{ name: string }>).map((t) => t.name);
      const readRes = await executeCustomTool?.("read_file", { path: "notes.txt" });
      readContent = readRes?.content ?? "";
      const writeRes = await executeCustomTool?.("Write", { path: "x.txt", content: "blocked" });
      deniedWriteError = Boolean(writeRes?.isError);
      return { finalText: "Skill agent audit done." };
    },
  });

  try {
    const initialInvokeDef = coordinator.buildDynamicInvokeDefinition();
    assert.match(
      initialInvokeDef.description,
      /- notes-auditor: Audits notes safely in read-only mode/
    );
    const toolDefs = coordinator.getToolDefinitions();
    const invokeInList = toolDefs.find((t) => t.name === "invoke_subagent");
    assert.ok(invokeInList);
    assert.match(invokeInList.description, /notes-auditor/);

    // Defining a new custom subagent dynamically updates getToolDefinitions()
    const defRes = await coordinator.executeTool("define_subagent", {
      Name: "custom-critic",
      Description: "Reviews audit output",
      SystemPrompt: "Critique cleanly.",
    });
    assert.equal(defRes.isError, undefined);
    const updatedInvoke = coordinator.buildDynamicInvokeDefinition();
    assert.match(updatedInvoke.description, /- custom-critic: Reviews audit output/);
    assert.match(updatedInvoke.description, /- notes-auditor: Audits notes safely/);

    // Invoke skill-defined subagent
    const inv = await coordinator.executeTool("invoke_subagent", {
      TypeName: "notes-auditor",
      Role: "Notes Reviewer",
      Prompt: "Inspect notes",
    });
    assert.equal(inv.isError, undefined);
    const wake = await coordinator.waitForPendingWakeup();
    assert.ok(wake && wake.length === 1);
    assert.match(wake[0]!, /Skill agent audit done\./);

    assert.equal(observedMaxIterations, 8);
    assert.deepEqual(observedToolNames, [
      "list_files",
      "read_file",
      "search_files",
      "send_message",
      "read_scratch",
      "list_scratch",
      "publish_artifact",
      "read_artifact",
    ]);
    assert.match(readContent, /hello skill/);
    assert.equal(deniedWriteError, true);
  } finally {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("removed general tools are blocked across child and swarm workers", async () => {
  let sandboxCalls = 0;
  const observations: Array<{ names: string[]; denied: boolean[] }> = [];
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-4-5",
    providerId: "anthropic",
    conversationId: "conv-tool-boundary",
    apiKey: "sk-ant-test",
    baseSubagentTools: [{ name: "Read" }],
    writeTools: [{ name: "Write" }, { name: "Bash" }],
    executeSandboxTool: async () => {
      sandboxCalls += 1;
      return { content: "unexpected dispatch" };
    },
    runToolLoop: async ({ tools, executeCustomTool }) => {
      const names = (tools as Array<{ name: string }>).map((tool) => tool.name);
      const attempts = await Promise.all([
        executeCustomTool?.("Read", { path: "secret.txt" }),
        executeCustomTool?.("Write", { path: "x.txt", content: "x" }),
        executeCustomTool?.("Bash", { command: "whoami" }),
      ]);
      observations.push({ names, denied: attempts.map((result) => Boolean(result?.isError)) });
      return { finalText: "Context-only report." };
    },
  });
  try {
    const invoke = await coordinator.executeTool("invoke_subagent", {
      TypeName: "research",
      Role: "Researcher",
      Prompt: "Review the provided context.",
    });
    assert.equal(invoke.isError, undefined);
    await coordinator.waitForPendingWakeup();
    assert.deepEqual(observations[0]?.names, [
      "send_message",
      "read_scratch",
      "list_scratch",
      "publish_artifact",
      "read_artifact",
    ]);
    assert.deepEqual(observations[0]?.denied, [true, true, true]);
    assert.equal(sandboxCalls, 0);

    const swarm = await coordinator.executeTool("swarm", {
      action: "add",
      name: "boundary-worker",
      brief: "Check coordination access.",
    });
    assert.equal(swarm.isError, undefined);
    await coordinator.waitForPendingWakeup();
    assert.deepEqual(observations[1]?.names, ["swarm", "swarm_board_post", "swarm_board_read"]);
    assert.deepEqual(observations[1]?.denied, [true, true, true]);
    assert.equal(sandboxCalls, 0);
  } finally {
    await coordinator.dispose();
  }
});

test("send_message supports mid-turn steering without losing boundary notes and TypeName/Model switching when idle", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-steer-switch-"));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir, { recursive: true });

  const firstTurnStarted = createDeferred();
  const allowFirstTurnConsume = createDeferred();
  const boundaryTurnStarted = createDeferred();
  const allowBoundaryReturn = createDeferred();

  const observedTurns: Array<{
    model: string;
    toolNames: string[];
    systemInstruction: string;
    steeringNotes: string[];
    prompt: string;
  }> = [];

  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-steer-switch",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    permissionCoordinator: createRunPermissionCoordinator({
      runId: "run-steer-switch",
      ownerId: "user-steer",
      rules: AUTO_PERMISSION_RULES,
    }),
    baseSubagentTools: [{ name: "Read" }],
    writeTools: [{ name: "Write" }],
    mcpTools: [{ name: "mcp_docs_search" }],
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async ({ model, tools, systemInstruction, messages, consumeSteeringNotes }) => {
      const toolNames = (tools as Array<{ name: string }>).map((t) => t.name);
      const lastPrompt = String(messages[messages.length - 1]?.content ?? "");
      if (lastPrompt.includes("active-steer-turn")) {
        firstTurnStarted.resolve();
        await allowFirstTurnConsume.promise;
        const notes = consumeSteeringNotes?.() ?? [];
        observedTurns.push({
          model,
          toolNames,
          systemInstruction,
          steeringNotes: notes,
          prompt: lastPrompt,
        });
        return { finalText: `steered-result:${notes.join("|")}` };
      }
      if (lastPrompt.includes("boundary-race-turn")) {
        boundaryTurnStarted.resolve();
        await allowBoundaryReturn.promise;
        // Return WITHOUT calling consumeSteeringNotes to test the while-loop catch-up
        observedTurns.push({
          model,
          toolNames,
          systemInstruction,
          steeringNotes: [],
          prompt: lastPrompt,
        });
        return { finalText: "boundary-first-finished" };
      }
      observedTurns.push({
        model,
        toolNames,
        systemInstruction,
        steeringNotes: consumeSteeringNotes?.() ?? [],
        prompt: lastPrompt,
      });
      return { finalText: `turn:${model}:${lastPrompt.slice(0, 80)}` };
    },
  });

  try {
    assert.equal(SEND_MESSAGE_TOOL_DEFINITION.input_schema.properties.TypeName.type, "string");
    assert.equal(SEND_MESSAGE_TOOL_DEFINITION.input_schema.properties.Model.type, "string");

    // 1. Mid-turn steering via consumeSteeringNotes while running
    const inv1 = await coordinator.executeTool("invoke_subagent", {
      TypeName: "research",
      Role: "Steerable Worker",
      Prompt: "active-steer-turn",
    });
    const conv1 = (JSON.parse(inv1.content) as { conversationId: string }).conversationId;
    await firstTurnStarted.promise;

    // Attempting to switch TypeName/Model while running fails cleanly
    const switchWhileRunning = await coordinator.executeTool("send_message", {
      Recipient: conv1,
      Message: "Switch now",
      TypeName: "ai-architect",
      Model: "flash",
    });
    assert.equal(switchWhileRunning.isError, true);

    // Steering without switch succeeds with status="steered"
    const steerRes = await coordinator.executeTool("send_message", {
      Recipient: conv1,
      Message: "Focus only on token refresh",
    });
    assert.equal(steerRes.isError, undefined);
    const steerParsed = JSON.parse(steerRes.content) as { delivered: boolean; status: string };
    assert.equal(steerParsed.delivered, true);
    assert.equal(steerParsed.status, "steered");

    allowFirstTurnConsume.resolve();
    const wake1 = await coordinator.waitForPendingWakeup();
    assert.ok(wake1 && wake1.length === 1);
    assert.match(wake1[0]!, /steered-result:Focus only on token refresh/);
    assert.deepEqual(observedTurns[0]?.steeringNotes, ["Focus only on token refresh"]);

    // 2. Idle persona + model switching on send_message
    await coordinator.executeTool("define_subagent", {
      Name: "patcher",
      Description: "Writes patches",
      SystemPrompt: "You are a code patcher.",
      EnableWriteTools: true,
      EnableMCPTools: true,
    });
    const switchIdle = await coordinator.executeTool("send_message", {
      Recipient: conv1,
      Message: "Now apply the patch",
      TypeName: "patcher",
      Model: "flash_lite",
    });
    assert.equal(switchIdle.isError, undefined);
    const switchParsed = JSON.parse(switchIdle.content) as {
      status: string;
      typeName: string;
      modelTier: string;
      resolvedModel: string;
    };
    assert.equal(switchParsed.status, "running");
    assert.equal(switchParsed.typeName, "patcher");
    assert.equal(switchParsed.modelTier, "flash_lite");
    assert.equal(switchParsed.resolvedModel, "claude-haiku-5-5");

    const wake2 = await coordinator.waitForPendingWakeup();
    assert.ok(wake2 && wake2.length === 1);
    const switchedTurn = observedTurns[1]!;
    assert.equal(switchedTurn.model, "claude-haiku-5-5");
    assert.deepEqual(switchedTurn.toolNames, [
      "send_message",
      "read_scratch",
      "list_scratch",
      "publish_artifact",
      "read_artifact",
    ]);
    assert.match(switchedTurn.systemInstruction, /You are a code patcher\./);
    assert.equal(coordinator.getRecord(conv1)?.typeName, "patcher");
    assert.equal(coordinator.getRecord(conv1)?.modelTier, "flash_lite");

    // 3. Steering right at turn completion boundary is never dropped
    const inv2 = await coordinator.executeTool("invoke_subagent", {
      TypeName: "research",
      Role: "Boundary Worker",
      Prompt: "boundary-race-turn",
    });
    const conv2 = (JSON.parse(inv2.content) as { conversationId: string }).conversationId;
    await boundaryTurnStarted.promise;
    const lateSteer = await coordinator.executeTool("send_message", {
      Recipient: conv2,
      Message: "Late steering note",
    });
    assert.equal(JSON.parse(lateSteer.content).status, "steered");
    allowBoundaryReturn.resolve();

    const wake3 = await coordinator.waitForPendingWakeup();
    assert.ok(wake3 && wake3.length === 1);
    assert.ok(
      observedTurns.some(
        (t) =>
          t.prompt.includes("[Mid-turn steering from parent]:") &&
          t.prompt.includes("Late steering note")
      ),
      "expected unconsumed steering note to run in follow-up iteration"
    );
    assert.match(wake3[0]!, /\[Mid-turn steering from parent\]:/);
  } finally {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("outstanding subtree tracking warns parent when child exits with active grandchildren and delivers grandchild wakeup afterward", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-subtree-"));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir, { recursive: true });

  const finishGrandchild = createDeferred();
  let grandchildConvId = "";

  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-4-5",
    providerId: "anthropic",
    conversationId: "conv-subtree-tracking",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    baseSubagentTools: [{ name: "Read" }],
    executeSandboxTool: async (name) => ({ content: `sandbox:${name}` }),
    runToolLoop: async ({ messages, executeCustomTool }) => {
      const prompt = String(messages[0]?.content ?? "");
      if (prompt.includes("spawn-and-return-early")) {
        const inv = await executeCustomTool?.("invoke_subagent", {
          TypeName: "research",
          Role: "Long Grandchild",
          Prompt: "slow-grandchild-work",
        });
        grandchildConvId = (JSON.parse(inv?.content ?? "{}") as { conversationId: string })
          .conversationId;
        // Return immediately without waiting for grandchild
        return { finalText: "Parent child turn returned while grandchild runs." };
      }
      await finishGrandchild.promise;
      return { finalText: "Grandchild completed work." };
    },
  });

  try {
    const invParentChild = await coordinator.executeTool("invoke_subagent", {
      TypeName: "self",
      Role: "Subtree Coordinator",
      Prompt: "spawn-and-return-early",
    });
    const childConvId = (JSON.parse(invParentChild.content) as { conversationId: string })
      .conversationId;

    const wakeChild = await coordinator.waitForPendingWakeup();
    assert.ok(wakeChild && wakeChild.length === 1);
    assert.ok(grandchildConvId);
    assert.match(wakeChild[0]!, /subtreeStillRunning=true/);
    assert.match(
      wakeChild[0]!,
      new RegExp(
        `\\[Background work still running: nested subagents or jobs for ${childConvId} are still active; wait for completion notifications before treating this subtree as idle\\.\\]`
      )
    );
    assert.equal(coordinator.getRecord(childConvId)?.subtreeStillRunning, true);
    assert.equal(coordinator.hasActiveSubagents(), true);

    const listBefore = JSON.parse(
      (await coordinator.executeTool("manage_subagents", { Action: "list" })).content
    ) as { subagents: Array<{ conversationId: string; subtreeStillRunning?: boolean }> };
    assert.equal(listBefore.subagents[0]?.subtreeStillRunning, true);

    // Finish grandchild and verify root receives bubbled completion wakeup
    finishGrandchild.resolve();
    const wakeGrandchild = await coordinator.waitForPendingWakeup();
    assert.ok(wakeGrandchild && wakeGrandchild.length === 1);
    assert.match(wakeGrandchild[0]!, new RegExp(grandchildConvId));
    assert.match(wakeGrandchild[0]!, /Grandchild completed work\./);
    assert.equal(coordinator.getRecord(childConvId)?.subtreeStillRunning, false);
    assert.equal(coordinator.hasActiveSubagents(), false);
  } finally {
    finishGrandchild.resolve();
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("subagentExecutor fails over on 404 invalid model and projects timed_out status accurately", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "sara-subagent-failover-"));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir, { recursive: true });
  const progressEvents: ChatProgressEvent[] = [];
  let calls = 0;

  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-opus-5.5",
    providerId: "anthropic",
    conversationId: "conv-failover-timeout",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    baseSubagentTools: [{ name: "Read" }],
    timeoutMs: 60,
    onProgress: (ev) => progressEvents.push(ev),
    executeSandboxTool: async () => ({ content: "ok" }),
    runToolLoop: async ({ model, signal }) => {
      calls += 1;
      if (calls === 1) {
        throw new Error(`Provider API error (404): invalid model ${model}`);
      }
      if (calls === 2) {
        return { finalText: "Recovered via sibling model." };
      }
      await new Promise<void>((_, reject) => {
        const keepAlive = setTimeout(() => reject(new Error("expected abort")), 200);
        signal?.addEventListener(
          "abort",
          () => {
            clearTimeout(keepAlive);
            reject(new Error("aborted"));
          },
          { once: true }
        );
      });
      return { finalText: "" };
    },
  });

  try {
    const res1 = await coordinator.executeTool("invoke_subagent", {
      TypeName: "self",
      Role: "Failover Worker",
      Prompt: "recover from 404",
    });
    assert.equal(res1.isError, undefined);
    const wake1 = await coordinator.waitForPendingWakeup();
    assert.ok(wake1 && wake1.some((msg) => /Recovered via sibling model\./.test(msg)));

    await coordinator.executeTool("invoke_subagent", {
      TypeName: "self",
      Role: "Timeout Worker",
      Prompt: "hang until timeout",
    });
    const wake2 = await coordinator.waitForPendingWakeup();
    assert.ok(wake2 && wake2.length > 0);
    const timedOutEvent = progressEvents.find(
      (ev) =>
        ev.type === "swarm_agent_update" &&
        ev.agent.name === "Timeout Worker" &&
        ev.agent.status === "timed_out"
    );
    assert.ok(timedOutEvent, "Expected timed_out status to be projected to swarm_agent_update UI");
  } finally {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("a follow-up that comes too late fails once, and is not started again and again", async (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "sara-subagent-too-late-"));
  const started: string[] = [];
  let turns = 0;
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-opus-5.5",
    providerId: "anthropic",
    conversationId: "conv-too-late",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir: base,
    baseSubagentTools: [],
    stopWorkAt: Date.now() + 60_000,
    onProgress: (event) => {
      if (event.type === "activity" && event.status === "active") started.push(event.summary);
    },
    executeSandboxTool: async () => ({ content: "ok" }),
    runToolLoop: async () => ({ finalText: `Report ${(turns += 1)}.` }),
  });
  try {
    const invoked = await coordinator.executeTool("invoke_subagent", {
      TypeName: "self",
      Role: "Researcher",
      Prompt: "Look into it.",
    });
    const { conversationId } = JSON.parse(invoked.content) as { conversationId: string };
    assert.match((await coordinator.waitForPendingWakeup())!.join(), /Report 1\./);

    context.mock.timers.tick(55_000);
    await coordinator.executeTool("send_message", {
      Recipient: conversationId,
      Message: "One more thing.",
    });
    assert.match((await coordinator.waitForPendingWakeup())!.join(), /status=failed.*time/s);
    assert.equal(coordinator.hasActiveSubagents(), false);
    assert.equal(turns, 1);
    assert.deepEqual(started, ["Running Researcher", "Running Researcher"]);
  } finally {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("an agent that thinks deeply gets twice the time, and more of it to write", async (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: 0 });
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "sara-subagent-effort-"));
  const secondsToWork: Record<string, number> = {};
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-opus-5.5",
    providerId: "anthropic",
    conversationId: "conv-effort",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir: base,
    baseSubagentTools: [],
    effort: "Medium",
    timeoutMs: 300_000,
    executeSandboxTool: async () => ({ content: "ok" }),
    runToolLoop: async ({ effort, stopWorkAt }) => {
      secondsToWork[effort!] = stopWorkAt! / 1_000;
      return { finalText: "Done." };
    },
  });
  try {
    for (const effort of [{}, { Effort: "Max" }]) {
      const task = { TypeName: "self", Role: "Thinker", Prompt: "Think about it.", ...effort };
      await coordinator.executeTool("invoke_subagent", task);
      await coordinator.waitForPendingWakeup();
    }
    assert.deepEqual(secondsToWork, { Medium: 300 - 45, Max: 600 - 180 });
  } finally {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("a specialist leaves handoff headroom before its parent deadline", async (context) => {
  const now = 1_000_000;
  context.mock.timers.enable({ apis: ["Date"], now });
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "sara-subagent-handoff-headroom-"));
  const parentStopWorkAt = now + 150_000;
  let observedStopWorkAt = 0;
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-opus-5.5",
    providerId: "anthropic",
    conversationId: "conv-headroom",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir: base,
    baseSubagentTools: [],
    effort: "Medium",
    timeoutMs: 300_000,
    stopWorkAt: parentStopWorkAt,
    executeSandboxTool: async () => ({ content: "ok" }),
    runToolLoop: async ({ stopWorkAt }) => {
      observedStopWorkAt = stopWorkAt ?? 0;
      return { finalText: "Done." };
    },
  });
  try {
    await coordinator.executeTool("invoke_subagent", {
      TypeName: "self",
      Role: "Researcher",
      Prompt: "Search the web.",
    });
    await coordinator.waitForPendingWakeup();
    // 150s left - 15s parent handoff reserve = 135s window; answerReserveMs(135s) = 20.25s.
    assert.equal(observedStopWorkAt, now + 135_000 - Math.ceil(135_000 * 0.15));
    assert.ok(parentStopWorkAt - observedStopWorkAt >= 35_000);
  } finally {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("subagentSwarmTool retries transient worker errors and clears error on recovery", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "sara-swarm-retry-"));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir, { recursive: true });
  let attempts = 0;
  let resolveWakeup!: () => void;
  const wakeupDone = new Promise<void>((resolve) => {
    resolveWakeup = resolve;
  });

  const board = createSwarmBoardManager({
    conversationId: "conv-swarm-retry",
    defaultModel: "claude-opus-5.5",
    provider: "anthropic",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    onWakeupNotification: () => {
      resolveWakeup();
    },
    runWorkerTurn: async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error("Provider API error (429): rate limited");
      }
      return "Worker succeeded after transient retry.";
    },
  });

  try {
    const addRes = await board.executeSwarmTool({
      action: "add",
      name: "alpha",
      brief: "Do resilient work",
    });
    assert.equal(addRes.isError, undefined, addRes.content);
    await wakeupDone;
    assert.equal(attempts, 2);

    const statusRes = await board.executeSwarmTool({ action: "status" });
    const parsed = JSON.parse(statusRes.content) as {
      members: Array<{ name: string; state: string; error?: string; lastOutput?: string }>;
    };
    const alpha = parsed.members.find((m) => m.name === "alpha");
    assert.ok(alpha);
    assert.equal(alpha.state, "waiting");
    assert.equal(alpha.error, undefined);
    assert.match(alpha.lastOutput ?? "", /Worker succeeded after transient retry\./);
  } finally {
    await board.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("subagent tool calls check permission once with subagentId and skipLoopPermissionCheck", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-single-perm-"));
  const parentWorkspaceDir = path.join(base, "workspace");
  await fs.mkdir(parentWorkspaceDir, { recursive: true });

  const calls: Array<{
    toolName: string;
    subagentId?: string | undefined;
    subagentName?: string | undefined;
    hasApprovalCallback: boolean;
  }> = [];
  const skipFlags: Array<boolean | undefined> = [];

  const permissionCoordinator: RunPermissionCoordinator = {
    runId: "run-single-perm",
    ownerId: "user-single-perm",
    interactive: true,
    evaluateToolCall: async (toolName, _input, opts) => {
      calls.push({
        toolName,
        subagentId: opts?.subagentId,
        subagentName: opts?.subagentName,
        hasApprovalCallback: typeof opts?.onApprovalStateChange === "function",
      });
      opts?.onApprovalStateChange?.("waiting_approval");
      opts?.onApprovalStateChange?.("running");
      return { decision: "allow" };
    },
    resolvePermissionDecision: () => "resolved",
    getSessionRules: () => [],
    hasAllowedSites: () => false,
    confirmServerAction: async () => false,
    requestServerForm: async () => ({ action: "decline" as const }),
    dispose: () => {},
  };

  let wakeup!: () => void;
  const done = new Promise<void>((resolve) => {
    wakeup = resolve;
  });

  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "claude-sonnet-5-5",
    providerId: "anthropic",
    conversationId: "conv-single-perm",
    apiKey: "sk-ant-test",
    sandboxBaseDir: base,
    parentWorkspaceDir,
    permissionCoordinator,
    baseSubagentTools: [{ name: "read_file" }],
    writeTools: [{ name: "Write" }],
    executeSandboxTool: async (name) => ({ content: `ok:${name}` }),
    runToolLoop: async ({ skipLoopPermissionCheck, executeCustomTool }) => {
      skipFlags.push(skipLoopPermissionCheck);
      await executeCustomTool?.(
        "manage_subagents",
        { Action: "list" },
        new AbortController().signal
      );
      await executeCustomTool?.(
        "define_subagent",
        {
          Name: "helper",
          Description: "Helper",
          SystemPrompt: "Help.",
        },
        new AbortController().signal
      );
      wakeup();
      return { finalText: "done" };
    },
  });

  try {
    await coordinator.executeTool("define_subagent", {
      Name: "writer",
      Description: "Writer with subagent tools",
      SystemPrompt: "Manage agents.",
      EnableSubagentTools: true,
    });
    await coordinator.executeTool("invoke_subagent", {
      TypeName: "writer",
      Role: "Subagent Manager",
      Prompt: "List subagents",
    });
    await done;

    assert.deepEqual(skipFlags, [true]);
    const childCalls = calls.filter((c) => Boolean(c.subagentId));
    assert.equal(childCalls.length, 2);
    assert.equal(childCalls[0]?.toolName, "manage_subagents");
    assert.equal(childCalls[0]?.subagentName, "Subagent Manager");
    assert.equal(childCalls[0]?.hasApprovalCallback, true);
    assert.equal(childCalls[1]?.toolName, "define_subagent");
    assert.equal(childCalls[1]?.subagentName, "Subagent Manager");
    assert.equal(childCalls[1]?.hasApprovalCallback, true);
  } finally {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});
