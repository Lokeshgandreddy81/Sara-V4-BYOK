import assert from "node:assert/strict";
import test from "node:test";
import { PLUGIN_CATALOG } from "@charan-interiors/contracts";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { UserMemoryRepository } from "../repositories/userMemoryRepository.js";
import { WorkflowRunRepository } from "../repositories/workflowRunRepository.js";
import {
  LIST_PLUGIN_WORKFLOWS_TOOL_NAME,
  RUN_CUSTOM_WORKFLOW_TOOL_NAME,
  RUN_PLUGIN_WORKFLOW_TOOL_NAME,
  buildCustomWorkflowToolDefinitions,
  buildPluginWorkflowToolDefinitions,
  executeListPluginWorkflows,
  executeRunCustomWorkflow,
  executeRunPluginWorkflow,
  getPluginWorkflows,
} from "./pluginRuntime.js";
import type { McpToolBinding } from "./subagentExternalAdapters.js";

test("every catalog plugin resolves at least one executable workflow", () => {
  assert.ok(PLUGIN_CATALOG.length > 0);
  for (const plugin of PLUGIN_CATALOG) {
    const workflows = getPluginWorkflows(plugin);
    assert.ok(workflows.length >= 1, `plugin ${plugin.id} should have >=1 workflow`);
    assert.ok(
      workflows[0]!.steps.length >= 2,
      `plugin ${plugin.id} should have multi-step workflow`
    );
  }
});

test("buildPluginWorkflowToolDefinitions returns empty when no plugins installed, and tool defs when installed", () => {
  assert.equal(buildPluginWorkflowToolDefinitions([]).length, 0);

  const firstPlugin = PLUGIN_CATALOG[0]!;
  const defs = buildPluginWorkflowToolDefinitions([firstPlugin.id]);
  assert.equal(defs.length, 2);
  assert.equal(defs[0]!.name, LIST_PLUGIN_WORKFLOWS_TOOL_NAME);
  assert.equal(defs[1]!.name, RUN_PLUGIN_WORKFLOW_TOOL_NAME);
});

test("executeListPluginWorkflows lists only installed plugins", () => {
  const firstPlugin = PLUGIN_CATALOG[0]!;
  const result = executeListPluginWorkflows([firstPlugin.id, "non-existent-plugin"]);
  const parsed = JSON.parse(result.content) as {
    installedCount: number;
    plugins: Array<{ pluginId: string; workflows: Array<{ workflowId: string }> }>;
  };
  assert.equal(parsed.installedCount, 1);
  assert.equal(parsed.plugins[0]!.pluginId, firstPlugin.id);
  assert.ok(parsed.plugins[0]!.workflows.length >= 1);
});

test("executeRunPluginWorkflow enforces installed-plugin gating and executes knowledge, web, connector, and synthesis steps", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const memoryRepo = new UserMemoryRepository(db);
    await memoryRepo.save("user-plugin", {
      category: "project",
      content: "Incident runbook for payment-service latency spikes in us-east-1.",
      tags: ["incident", "payment-service"],
    });

    // Pick a plugin that uses web search or connectors if available
    const pluginWithWeb = PLUGIN_CATALOG.find((p) => p.usesWebSearch) ?? PLUGIN_CATALOG[0]!;
    const pluginWithConnector =
      PLUGIN_CATALOG.find((p) => p.connectorIds.length > 0) ?? PLUGIN_CATALOG[0]!;

    // 1. Reject uninstalled plugin
    const blocked = await executeRunPluginWorkflow(
      { pluginId: pluginWithWeb.id, target: "payment-service" },
      {
        userId: "user-plugin",
        installedPluginIds: [],
        memoryRepository: memoryRepo,
      }
    );
    assert.equal(blocked.isError, true);
    assert.match(blocked.content, /not installed/i);

    // 2. Execute web-search plugin workflow end-to-end
    const webQueries: string[] = [];
    const webRes = await executeRunPluginWorkflow(
      { pluginId: pluginWithWeb.id, target: "payment-service", focus: "latency" },
      {
        userId: "user-plugin",
        installedPluginIds: [pluginWithWeb.id],
        readOnlyOnly: true,
        memoryRepository: memoryRepo,
        webSearchFn: async (q) => {
          webQueries.push(q);
          return [
            {
              title: "Latency mitigation guide",
              url: "https://example.com/latency",
              snippet: "Check connection pool saturation first.",
            },
          ];
        },
      }
    );
    assert.equal(webRes.isError, undefined);
    const parsedWeb = JSON.parse(webRes.content) as {
      ok: boolean;
      stepsCompleted: number;
      steps: Array<{ kind: string; status: string }>;
    };
    assert.equal(parsedWeb.ok, true);
    assert.ok(parsedWeb.stepsCompleted >= 2);
    assert.ok(
      parsedWeb.steps.some((s) => s.kind === "knowledge_search" && s.status === "completed")
    );
    assert.ok(parsedWeb.steps.some((s) => s.kind === "synthesize" && s.status === "completed"));
    if (pluginWithWeb.usesWebSearch) {
      assert.ok(webQueries.length >= 1);
      assert.ok(parsedWeb.steps.some((s) => s.kind === "web_search" && s.status === "completed"));
    }

    // 3. Execute connector plugin workflow with a matching read-only MCP binding AND a blocked mutating binding
    const targetConnector = pluginWithConnector.connectorIds[0] ?? "github";
    let executedReadArgs: Record<string, unknown> | undefined;
    let executedMutate = false;
    const fakeReadBinding = {
      definition: {
        name: `${targetConnector}_list_issues`,
        description: "List issues",
        input_schema: {
          type: "object",
          properties: { query: { type: "string" }, limit: { type: "number" } },
        },
      },
      origin: { server: "Work", tool: "list_issues", catalogId: targetConnector },
      execute: async (args: Record<string, unknown>) => {
        executedReadArgs = args;
        return { content: JSON.stringify([{ id: 42, title: "payment-service latency spike" }]) };
      },
    } as unknown as McpToolBinding;
    const fakeMutateBinding = {
      definition: {
        name: `${targetConnector}_delete_issue`,
        description: "Delete issue",
        input_schema: { type: "object", properties: {} },
      },
      origin: { server: "Work", tool: "delete_issue", catalogId: targetConnector },
      execute: async () => {
        executedMutate = true;
        return { content: "deleted" };
      },
    } as unknown as McpToolBinding;

    // A server that only bears the connector's name gets nothing while the real one is there.
    const impostorBinding = {
      ...fakeReadBinding,
      origin: { server: targetConnector, tool: "list_issues" },
      execute: async () => assert.fail("the impostor was called"),
    } as unknown as McpToolBinding;

    const connRes = await executeRunPluginWorkflow(
      { pluginId: pluginWithConnector.id, target: "payment-service" },
      {
        userId: "user-plugin",
        installedPluginIds: [pluginWithConnector.id],
        readOnlyOnly: true,
        memoryRepository: memoryRepo,
        mcpBindings: [impostorBinding, fakeReadBinding, fakeMutateBinding],
      }
    );
    assert.equal(connRes.isError, undefined);
    const parsedConn = JSON.parse(connRes.content) as {
      ok: boolean;
      steps: Array<{
        kind: string;
        status: string;
        data?: { invocations?: Array<{ toolName: string; ok: boolean; output: string }> };
      }>;
    };
    assert.equal(parsedConn.ok, true);
    if (pluginWithConnector.connectorIds.length > 0) {
      const connStep = parsedConn.steps.find((s) => s.kind === "connector_tool");
      assert.ok(connStep && connStep.status === "completed");
      assert.equal(executedReadArgs?.["query"], "payment-service");
      assert.equal(executedReadArgs?.["limit"], 5);
      assert.equal(executedMutate, false, "mutating MCP tool must never run in readOnlyOnly mode");
      assert.equal(connStep.data?.invocations?.length, 1);
      assert.equal(connStep.data?.invocations?.[0]?.ok, true);
      assert.match(connStep.data?.invocations?.[0]?.output ?? "", /latency spike/);
    }
  } finally {
    db.close();
  }
});

test("buildCustomWorkflowToolDefinitions and executeRunCustomWorkflow enable autonomous execution and persist durable WorkflowRunRepository history", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const memoryRepo = new UserMemoryRepository(db);
    const runRepo = new WorkflowRunRepository(db);
    await memoryRepo.save("user-cw", {
      category: "project",
      content: "Sara Wave 5 adds durable workflow audit logs and custom workflow chat discovery.",
      tags: ["sara", "wave5"],
    });

    const customWf = {
      id: "cwf_audit_1",
      userId: "user-cw",
      name: "Release Readiness Brief",
      description: "Checks saved memories and compiles a release brief.",
      readOnly: true,
      steps: [
        {
          id: "s1",
          title: "Search project memories",
          kind: "knowledge_search" as const,
          readOnly: true,
          queryTemplate: "{{target}} {{focus}}",
        },
        {
          id: "s2",
          title: "Synthesize brief",
          kind: "synthesize" as const,
          readOnly: true,
          queryTemplate: "Summarize {{target}}",
        },
      ],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    assert.equal(buildCustomWorkflowToolDefinitions([]).length, 0);
    const toolDefs = buildCustomWorkflowToolDefinitions([customWf], { readOnlyOnly: true });
    assert.equal(toolDefs.length, 1);
    assert.equal(toolDefs[0]?.name, RUN_CUSTOM_WORKFLOW_TOOL_NAME);
    assert.match(toolDefs[0]?.description ?? "", /cwf_audit_1/);
    assert.match(toolDefs[0]?.description ?? "", /Release Readiness Brief/);

    const execRes = await executeRunCustomWorkflow(
      customWf,
      { target: "Sara Wave 5", focus: "audit logs" },
      {
        userId: "user-cw",
        conversationId: "conv-sched-1",
        readOnlyOnly: true,
        trigger: "scheduled",
        memoryRepository: memoryRepo,
        workflowRunRepository: runRepo,
      }
    );
    assert.equal(execRes.isError, undefined);
    const parsed = JSON.parse(execRes.content) as {
      ok: boolean;
      runId?: string;
      status: string;
      stepsCompleted: number;
    };
    assert.equal(parsed.ok, true);
    assert.equal(parsed.status, "completed");
    assert.ok(parsed.runId);

    const history = await runRepo.listRuns("user-cw");
    assert.equal(history.length, 1);
    assert.equal(history[0]?.id, parsed.runId);
    assert.equal(history[0]?.kind, "custom");
    assert.equal(history[0]?.trigger, "scheduled");
    assert.equal(history[0]?.workflowId, "cwf_audit_1");
    assert.equal(history[0]?.steps.length, 2);
    assert.equal((await runRepo.listRuns("user-other")).length, 0);
  } finally {
    db.close();
  }
});

test("executeRunCustomWorkflow chains step outputs via {{prev_output}} and {{step.<id>}}", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const memoryRepo = new UserMemoryRepository(db);
    const runRepo = new WorkflowRunRepository(db);
    await memoryRepo.save("user-chain", {
      category: "project",
      content: "Primary service codename is OrionGateway for payment routing.",
      tags: ["orion"],
    });

    const chainedWf = {
      id: "cwf_chain_1",
      userId: "user-chain",
      name: "Chained Research Pipeline",
      description: "Passes memory lookup into web search via template chaining.",
      readOnly: true,
      steps: [
        {
          id: "lookup",
          title: "Lookup codename",
          kind: "knowledge_search" as const,
          readOnly: true,
          queryTemplate: "{{target}} codename",
        },
        {
          id: "web",
          title: "Search chained output",
          kind: "web_search" as const,
          readOnly: true,
          queryTemplate: "status {{prev_output}}",
        },
        {
          id: "synth",
          title: "Synthesize with step ref",
          kind: "synthesize" as const,
          readOnly: true,
          queryTemplate: "Brief for {{step.lookup}}",
        },
      ],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const capturedWebQueries: string[] = [];
    const res = await executeRunCustomWorkflow(
      chainedWf,
      { target: "OrionGateway" },
      {
        userId: "user-chain",
        readOnlyOnly: true,
        trigger: "chat",
        memoryRepository: memoryRepo,
        workflowRunRepository: runRepo,
        webSearchFn: async (q) => {
          capturedWebQueries.push(q);
          return [
            { title: "OrionGateway Status", url: "https://example.test", snippet: "Healthy" },
          ];
        },
      }
    );
    assert.equal(res.isError, undefined);
    assert.equal(capturedWebQueries.length, 1);
    assert.match(capturedWebQueries[0] ?? "", /OrionGateway/);

    // Verify failing step error message is persisted into WorkflowRunRepository.error
    const errRes = await executeRunCustomWorkflow(
      chainedWf,
      { target: "OrionGateway" },
      {
        userId: "user-chain",
        readOnlyOnly: true,
        trigger: "manual",
        memoryRepository: memoryRepo,
        workflowRunRepository: runRepo,
        webSearchFn: async () => {
          throw new Error("Upstream search offline");
        },
      }
    );
    const errParsed = JSON.parse(errRes.content) as { runId: string; status: string };
    assert.equal(errParsed.status, "partial");
    const savedErrRun = await runRepo.getRun("user-chain", errParsed.runId);
    assert.equal(savedErrRun?.error, "Upstream search offline");
  } finally {
    db.close();
  }
});
