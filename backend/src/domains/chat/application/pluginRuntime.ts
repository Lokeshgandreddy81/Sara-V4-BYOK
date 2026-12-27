import {
  getCatalogPlugin,
  type CatalogPlugin,
  type PluginWorkflowAction,
  type PluginWorkflowStep,
} from "@charan-interiors/contracts";
import { UserMemoryRepository } from "../repositories/userMemoryRepository.js";
import type { CustomWorkflowRecord } from "../repositories/customWorkflowRepository.js";
import {
  WorkflowRunRepository,
  type WorkflowRunStatus,
  type WorkflowRunTrigger,
} from "../repositories/workflowRunRepository.js";
import type { WebSearchFn } from "./webTools.js";
import { isReadingTool } from "./mcpToolSafety.js";
import type { McpToolBinding } from "./subagentExternalAdapters.js";

export const RUN_PLUGIN_WORKFLOW_TOOL_NAME = "run_plugin_workflow";
export const LIST_PLUGIN_WORKFLOWS_TOOL_NAME = "list_plugin_workflows";
export const RUN_CUSTOM_WORKFLOW_TOOL_NAME = "run_custom_workflow";

/**
 * Resolves executable workflows for a catalog plugin. Plugins with explicit `workflows`
 * use them directly; all other installed plugins get a deterministic read-only workflow
 * backed by their declared connectors, web search, and project knowledge.
 */
export function getPluginWorkflows(plugin: CatalogPlugin): readonly PluginWorkflowAction[] {
  if (plugin.workflows && plugin.workflows.length > 0) {
    return plugin.workflows;
  }

  const steps: PluginWorkflowStep[] = [
    {
      id: "gather_project_context",
      title: "Search saved project files and persistent memories",
      kind: "knowledge_search",
      queryTemplate: "{{target}} {{focus}}",
      readOnly: true,
    },
  ];

  if (plugin.usesWebSearch) {
    steps.push(
      {
        id: "web_primary_angle",
        title: "Search web for primary sources and current developments",
        kind: "web_search",
        queryTemplate: "{{target}} {{focus}} primary source",
        readOnly: true,
      },
      {
        id: "web_verification_angle",
        title: "Cross-check counterpoints, benchmarks, or recent updates",
        kind: "web_search",
        queryTemplate: "{{target}} {{focus}} comparison latest",
        readOnly: true,
      }
    );
  }

  if (plugin.connectorIds.length > 0) {
    steps.push({
      id: "inspect_connected_services",
      title: `Inspect connected ${plugin.name} services`,
      kind: "connector_tool",
      connectorIds: plugin.connectorIds,
      queryTemplate: "{{target}}",
      readOnly: true,
    });
  }

  steps.push({
    id: "structured_synthesis",
    title: `Synthesize ${plugin.name} findings`,
    kind: "synthesize",
    queryTemplate: "{{target}}",
    readOnly: true,
  });

  return [
    {
      id: `${plugin.id}:run`,
      name: `${plugin.name} Workflow`,
      description: `Execute the ${plugin.name} multi-step workflow (${plugin.description})`,
      readOnly: true,
      steps,
    },
  ];
}

export function buildPluginWorkflowToolDefinitions(
  installedPluginIds: readonly string[],
  options: { readOnlyOnly?: boolean } = {}
) {
  const plugins = installedPluginIds
    .map((id) => getCatalogPlugin(id))
    .filter((plugin): plugin is CatalogPlugin => Boolean(plugin));

  if (plugins.length === 0) return [];

  const availableIds = plugins.map((p) => p.id);
  const summaryLines = plugins.map((plugin) => {
    const workflows = getPluginWorkflows(plugin).filter((w) => !options.readOnlyOnly || w.readOnly);
    const workflowIds = workflows.map((w) => w.id).join(", ");
    return `- ${plugin.id} (${plugin.name}): workflows=[${workflowIds}]`;
  });

  return [
    {
      name: LIST_PLUGIN_WORKFLOWS_TOOL_NAME,
      description:
        "List all executable workflows provided by the user's currently installed plugins, including their steps and read-only safety status.",
      input_schema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: RUN_PLUGIN_WORKFLOW_TOOL_NAME,
      description: [
        "Execute an installed plugin's structured multi-step workflow (running project/memory BM25 retrieval, web search, and connected read-only MCP lookups).",
        "Installed plugins:",
        ...summaryLines,
      ].join("\n"),
      input_schema: {
        type: "object",
        properties: {
          pluginId: {
            type: "string",
            enum: availableIds,
            description: "The installed plugin ID to execute.",
          },
          workflowId: {
            type: "string",
            description:
              "Optional workflow ID within the plugin (defaults to the plugin's primary workflow).",
          },
          target: {
            type: "string",
            description: "The topic, repository, incident, document, or question to run on.",
          },
          focus: {
            type: "string",
            description: "Optional extra focus area or angle for search queries.",
          },
        },
        required: ["pluginId", "target"],
      },
    },
  ] as const;
}

export function buildCustomWorkflowToolDefinitions(
  workflows: readonly CustomWorkflowRecord[],
  options: { readOnlyOnly?: boolean } = {}
) {
  const eligible = workflows.filter((w) => !options.readOnlyOnly || w.readOnly);
  if (eligible.length === 0) return [];

  const summaryLines = eligible.map(
    (w) =>
      `- ${w.id} (${w.name}): ${w.description || "Custom multi-step workflow"} [${w.steps.length} steps, ${w.readOnly ? "read-only" : "read/write"}]`
  );

  return [
    {
      name: RUN_CUSTOM_WORKFLOW_TOOL_NAME,
      description: [
        "Execute one of the user's saved custom multi-step workflows (combining project/memory hybrid search, web search, read-only MCP connectors, and structured synthesis).",
        "Available custom workflows:",
        ...summaryLines,
      ].join("\n"),
      input_schema: {
        type: "object",
        properties: {
          workflowId: {
            type: "string",
            enum: eligible.map((w) => w.id),
            description: "The saved custom workflow ID to execute.",
          },
          target: {
            type: "string",
            description: "The topic, repository, incident, document, or question to run on.",
          },
          focus: {
            type: "string",
            description: "Optional extra focus area or angle for search queries.",
          },
        },
        required: ["workflowId", "target"],
      },
    },
  ] as const;
}

function renderTemplate(
  template: string,
  vars: {
    target: string;
    focus: string;
    prevOutput?: string;
    stepOutputs?: Readonly<Record<string, string>>;
  }
): string {
  return template
    .replaceAll("{{target}}", vars.target)
    .replaceAll("{{focus}}", vars.focus)
    .replaceAll("{{prev_output}}", vars.prevOutput ?? "")
    .replace(/\{\{step\.([a-zA-Z0-9_-]+)\}\}/g, (_m, id: string) => vars.stepOutputs?.[id] ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractStepOutputText(stepResult: PluginWorkflowStepResult): string {
  if (Array.isArray(stepResult.data) && stepResult.data.length > 0) {
    const first = stepResult.data[0] as { snippet?: unknown; title?: unknown };
    if (typeof first.snippet === "string" && first.snippet.trim()) {
      return first.snippet.trim().slice(0, 180);
    }
    if (typeof first.title === "string" && first.title.trim()) {
      return first.title.trim().slice(0, 180);
    }
  }
  return stepResult.summary.slice(0, 180);
}

export interface PluginWorkflowStepResult {
  stepId: string;
  title: string;
  kind: PluginWorkflowStep["kind"];
  status: "completed" | "skipped" | "error";
  durationMs: number;
  summary: string;
  data?: unknown;
}

export interface PluginWorkflowExecutionContext {
  userId?: string | null | undefined;
  conversationId?: string | undefined;
  installedPluginIds: readonly string[];
  readOnlyOnly?: boolean | undefined;
  trigger?: WorkflowRunTrigger | undefined;
  webSearchFn?: WebSearchFn | undefined;
  mcpBindings?: readonly McpToolBinding[] | undefined;
  memoryRepository?: UserMemoryRepository | undefined;
  workflowRunRepository?: WorkflowRunRepository | undefined;
  signal?: AbortSignal | undefined;
}

function deriveRunStatus(steps: readonly PluginWorkflowStepResult[]): WorkflowRunStatus {
  const errors = steps.filter((s) => s.status === "error").length;
  const completed = steps.filter((s) => s.status === "completed").length;
  if (errors === 0) return "completed";
  if (completed === 0) return "error";
  return "partial";
}

export function executeListPluginWorkflows(
  installedPluginIds: readonly string[],
  readOnlyOnly = false
): { content: string } {
  const plugins = installedPluginIds
    .map((id) => getCatalogPlugin(id))
    .filter((plugin): plugin is CatalogPlugin => Boolean(plugin))
    .map((plugin) => ({
      pluginId: plugin.id,
      name: plugin.name,
      category: plugin.category,
      workflows: getPluginWorkflows(plugin)
        .filter((w) => !readOnlyOnly || w.readOnly)
        .map((w) => ({
          workflowId: w.id,
          name: w.name,
          description: w.description,
          readOnly: w.readOnly,
          steps: w.steps.map((s) => ({
            id: s.id,
            title: s.title,
            kind: s.kind,
            readOnly: s.readOnly,
          })),
        })),
    }));

  return {
    content: JSON.stringify({
      installedCount: plugins.length,
      readOnlyOnly,
      plugins,
    }),
  };
}

/**
 * Executes an installed plugin's workflow steps end-to-end with strict ownership,
 * installed-plugin gating, and read-only safety enforcement.
 */
export async function executeRunPluginWorkflow(
  input: Record<string, unknown>,
  ctx: PluginWorkflowExecutionContext
): Promise<{ content: string; isError?: boolean }> {
  const pluginId = typeof input["pluginId"] === "string" ? input["pluginId"].trim() : "";
  const target = typeof input["target"] === "string" ? input["target"].trim() : "";
  const focus = typeof input["focus"] === "string" ? input["focus"].trim() : "";
  const requestedWorkflowId =
    typeof input["workflowId"] === "string" ? input["workflowId"].trim() : "";

  if (!pluginId) {
    return { content: "Error: 'pluginId' is required.", isError: true };
  }
  if (!target) {
    return { content: "Error: 'target' is required.", isError: true };
  }
  if (!ctx.installedPluginIds.includes(pluginId)) {
    return {
      content: `Error: Plugin '${pluginId}' is not installed for this user.`,
      isError: true,
    };
  }

  const plugin = getCatalogPlugin(pluginId);
  if (!plugin) {
    return { content: `Error: Unknown plugin '${pluginId}'.`, isError: true };
  }

  const workflows = getPluginWorkflows(plugin);
  const workflow = requestedWorkflowId
    ? workflows.find((w) => w.id === requestedWorkflowId)
    : workflows[0];

  if (!workflow) {
    return {
      content: `Error: Workflow '${requestedWorkflowId}' not found on plugin '${plugin.id}'.`,
      isError: true,
    };
  }

  if (ctx.readOnlyOnly && !workflow.readOnly) {
    return {
      content: `Blocked: Workflow '${workflow.id}' is not read-only and cannot run in Plan or unattended scheduled mode.`,
      isError: true,
    };
  }

  const runStartedAt = Date.now();
  const stepResults = await executeWorkflowSteps({
    steps: workflow.steps,
    target,
    focus,
    defaultConnectorIds: plugin.connectorIds,
    synthesisLabel: plugin.name,
    synthesisGuidance: plugin.instructions,
    ctx,
  });
  const durationMs = Math.max(0, Date.now() - runStartedAt);
  const stepsCompleted = stepResults.filter((s) => s.status === "completed").length;
  const status = deriveRunStatus(stepResults);
  const firstError = stepResults.find((s) => s.status === "error")?.summary;
  let runId: string | undefined;
  if (ctx.userId) {
    try {
      const runRepo = ctx.workflowRunRepository ?? new WorkflowRunRepository();
      const saved = await runRepo.recordRun(ctx.userId, {
        kind: "plugin",
        trigger: ctx.trigger ?? "manual",
        pluginId: plugin.id,
        workflowId: workflow.id,
        workflowName: `${plugin.name} — ${workflow.name}`,
        target,
        ...(focus ? { focus } : {}),
        status,
        stepsCompleted,
        stepsTotal: stepResults.length,
        durationMs,
        steps: stepResults.map((s) => ({
          stepId: s.stepId,
          title: s.title,
          kind: s.kind,
          status: s.status,
          durationMs: s.durationMs,
          summary: s.summary,
        })),
        ...(firstError ? { error: firstError } : {}),
      });
      runId = saved.id;
    } catch {
      // Never fail workflow execution if audit persistence fails.
    }
  }

  return {
    content: JSON.stringify({
      ok: true,
      ...(runId ? { runId } : {}),
      pluginId: plugin.id,
      pluginName: plugin.name,
      workflowId: workflow.id,
      workflowName: workflow.name,
      target,
      readOnly: workflow.readOnly,
      status,
      durationMs,
      stepsCompleted,
      stepsTotal: stepResults.length,
      steps: stepResults,
    }),
  };
}

/**
 * The tools of the wanted connectors, or of all when none is named. A name that sounds alike only
 * counts when the connector itself is not there.
 */
function bindingsOf(
  bindings: readonly McpToolBinding[],
  wanted: ReadonlySet<string>
): readonly McpToolBinding[] {
  if (wanted.size === 0) return bindings;
  const genuine = bindings.filter(({ origin }) => wanted.has(origin?.catalogId ?? ""));
  if (genuine.length > 0) return genuine;
  return bindings.filter(({ origin, definition }) =>
    [...wanted].some(
      (id) =>
        origin?.server.toLowerCase().includes(id) || definition.name.toLowerCase().includes(id)
    )
  );
}

async function executeWorkflowSteps(params: {
  steps: readonly PluginWorkflowStep[];
  target: string;
  focus: string;
  defaultConnectorIds: readonly string[];
  synthesisLabel: string;
  synthesisGuidance: string;
  ctx: Omit<PluginWorkflowExecutionContext, "installedPluginIds">;
}): Promise<PluginWorkflowStepResult[]> {
  const { steps, target, focus, defaultConnectorIds, synthesisLabel, synthesisGuidance, ctx } =
    params;
  const stepResults: PluginWorkflowStepResult[] = [];
  const memoryRepo = ctx.memoryRepository ?? new UserMemoryRepository();
  let prevOutput = "";
  const stepOutputs: Record<string, string> = {};
  const recordStep = (res: PluginWorkflowStepResult) => {
    stepResults.push(res);
    if (res.status === "completed") {
      const out = extractStepOutputText(res);
      prevOutput = out;
      stepOutputs[res.stepId] = out;
    }
  };

  for (const step of steps) {
    if (ctx.signal?.aborted) {
      recordStep({
        stepId: step.id,
        title: step.title,
        kind: step.kind,
        status: "skipped",
        durationMs: 0,
        summary: "Aborted before step started.",
      });
      break;
    }

    const startedAt = Date.now();
    const query = renderTemplate(step.queryTemplate, { target, focus, prevOutput, stepOutputs });

    if (step.kind === "knowledge_search") {
      if (!ctx.userId) {
        recordStep({
          stepId: step.id,
          title: step.title,
          kind: step.kind,
          status: "skipped",
          durationMs: Date.now() - startedAt,
          summary: "No signed-in user for project/memory retrieval.",
        });
        continue;
      }
      try {
        const hits = await memoryRepo.searchProjectAndChatKnowledge(ctx.userId, query, {
          ...(ctx.conversationId ? { excludeConversationId: ctx.conversationId } : {}),
          limit: 5,
        });
        recordStep({
          stepId: step.id,
          title: step.title,
          kind: step.kind,
          status: "completed",
          durationMs: Date.now() - startedAt,
          summary: `Found ${hits.length} relevant project/memory/chat hit(s) for "${query}".`,
          data: hits.map((h) => ({
            sourceType: h.sourceType,
            title: h.title,
            snippet: h.snippet,
            score: h.score,
          })),
        });
      } catch (err) {
        recordStep({
          stepId: step.id,
          title: step.title,
          kind: step.kind,
          status: "error",
          durationMs: Date.now() - startedAt,
          summary: err instanceof Error ? err.message : "Knowledge search failed.",
        });
      }
      continue;
    }

    if (step.kind === "web_search") {
      if (!ctx.webSearchFn) {
        recordStep({
          stepId: step.id,
          title: step.title,
          kind: step.kind,
          status: "skipped",
          durationMs: Date.now() - startedAt,
          summary: "Web search connector is not configured for this user.",
        });
        continue;
      }
      try {
        const results = await ctx.webSearchFn(query, 5, ctx.signal ?? new AbortController().signal);
        const top = results.slice(0, 5);
        recordStep({
          stepId: step.id,
          title: step.title,
          kind: step.kind,
          status: "completed",
          durationMs: Date.now() - startedAt,
          summary: `Retrieved ${top.length} web result(s) for "${query}".`,
          data: top.map((r) => ({ title: r.title, url: r.url, snippet: r.snippet })),
        });
      } catch (err) {
        recordStep({
          stepId: step.id,
          title: step.title,
          kind: step.kind,
          status: "error",
          durationMs: Date.now() - startedAt,
          summary: err instanceof Error ? err.message : "Web search failed.",
        });
      }
      continue;
    }

    if (step.kind === "connector_tool") {
      const wanted = new Set(
        (step.connectorIds ?? defaultConnectorIds).map((id) => id.toLowerCase())
      );
      const usableBindings = (ctx.mcpBindings ?? []).filter(
        (binding) => !ctx.readOnlyOnly || isReadingTool(binding)
      );
      const matchingBindings = bindingsOf(usableBindings, wanted);
      if (matchingBindings.length === 0) {
        recordStep({
          stepId: step.id,
          title: step.title,
          kind: step.kind,
          status: "skipped",
          durationMs: Date.now() - startedAt,
          summary: `No connected read-only MCP tools found for [${[...wanted].join(", ") || "any"}]. Connect in Customize → Connectors to enable live queries.`,
        });
      } else {
        const toInvoke = matchingBindings.filter(isReadingTool).slice(0, 2);
        const invocations: Array<{
          toolName: string;
          server?: string | undefined;
          ok: boolean;
          output: string;
        }> = [];
        for (const binding of toInvoke) {
          try {
            const schemaProps =
              (
                binding.definition.input_schema as
                  { properties?: Record<string, unknown> } | undefined
              )?.properties ?? {};
            const args: Record<string, unknown> = {};
            if ("query" in schemaProps) args["query"] = query;
            else if ("q" in schemaProps) args["q"] = query;
            else if ("search" in schemaProps) args["search"] = query;
            else if ("filter" in schemaProps) args["filter"] = query;
            if ("limit" in schemaProps) args["limit"] = 5;

            const result = await binding.execute(args, ctx.signal ?? new AbortController().signal);
            invocations.push({
              toolName: binding.definition.name,
              server: binding.origin?.server,
              ok: !result.isError,
              output: result.content.slice(0, 1200),
            });
          } catch (err) {
            invocations.push({
              toolName: binding.definition.name,
              server: binding.origin?.server,
              ok: false,
              output: err instanceof Error ? err.message : "MCP tool invocation failed.",
            });
          }
        }
        const okCount = invocations.filter((i) => i.ok).length;
        recordStep({
          stepId: step.id,
          title: step.title,
          kind: step.kind,
          status: invocations.length > 0 && okCount === 0 ? "error" : "completed",
          durationMs: Date.now() - startedAt,
          summary:
            invocations.length > 0
              ? `Executed ${okCount}/${invocations.length} read-only MCP tool(s) for "${query}".`
              : `${matchingBindings.length} connected MCP tool(s) available for "${query}".`,
          data: {
            invocations,
            availableTools: matchingBindings.map((b) => ({
              name: b.definition.name,
              server: b.origin?.server,
              description: b.definition.description,
            })),
          },
        });
      }
      continue;
    }

    recordStep({
      stepId: step.id,
      title: step.title,
      kind: step.kind,
      status: "completed",
      durationMs: Date.now() - startedAt,
      summary: `Ready to synthesize response following ${synthesisLabel} instructions.`,
      data: { guidance: synthesisGuidance },
    });
  }

  return stepResults;
}

/**
 * Executes a user-authored custom multi-step workflow using the same hybrid retrieval,
 * web search, live read-only MCP invocation, and synthesis engine as catalog plugins.
 */
export async function executeRunCustomWorkflow(
  workflow: CustomWorkflowRecord,
  input: { target: string; focus?: string | undefined },
  ctx: Omit<PluginWorkflowExecutionContext, "installedPluginIds">
): Promise<{ content: string; isError?: boolean }> {
  const target = input.target.trim();
  const focus = (input.focus ?? "").trim();
  if (!target) {
    return { content: "Error: 'target' is required.", isError: true };
  }
  if (ctx.readOnlyOnly && !workflow.readOnly) {
    return {
      content: `Blocked: Custom workflow '${workflow.name}' is not read-only.`,
      isError: true,
    };
  }

  const runStartedAt = Date.now();
  const stepResults = await executeWorkflowSteps({
    steps: workflow.steps,
    target,
    focus,
    defaultConnectorIds: [],
    synthesisLabel: workflow.name,
    synthesisGuidance: workflow.description || workflow.name,
    ctx,
  });
  const durationMs = Math.max(0, Date.now() - runStartedAt);
  const stepsCompleted = stepResults.filter((s) => s.status === "completed").length;
  const status = deriveRunStatus(stepResults);
  const firstError = stepResults.find((s) => s.status === "error")?.summary;
  let runId: string | undefined;
  if (ctx.userId) {
    try {
      const runRepo = ctx.workflowRunRepository ?? new WorkflowRunRepository();
      const saved = await runRepo.recordRun(ctx.userId, {
        kind: "custom",
        trigger: ctx.trigger ?? "manual",
        workflowId: workflow.id,
        workflowName: workflow.name,
        target,
        ...(focus ? { focus } : {}),
        status,
        stepsCompleted,
        stepsTotal: stepResults.length,
        durationMs,
        steps: stepResults.map((s) => ({
          stepId: s.stepId,
          title: s.title,
          kind: s.kind,
          status: s.status,
          durationMs: s.durationMs,
          summary: s.summary,
        })),
        ...(firstError ? { error: firstError } : {}),
      });
      runId = saved.id;
    } catch {
      // Never fail workflow execution if audit persistence fails.
    }
  }

  return {
    content: JSON.stringify({
      ok: true,
      ...(runId ? { runId } : {}),
      customWorkflowId: workflow.id,
      workflowId: workflow.id,
      workflowName: workflow.name,
      target,
      readOnly: workflow.readOnly,
      status,
      durationMs,
      stepsCompleted,
      stepsTotal: stepResults.length,
      steps: stepResults,
    }),
  };
}
