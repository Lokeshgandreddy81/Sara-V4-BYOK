import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Download,
  KeyRound,
  Pencil,
  Play,
  Plus,
  Puzzle,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import {
  MAX_INSTALLED_PLUGINS,
  PLUGIN_CATALOG,
  PLUGIN_CATEGORIES,
  catalogIdForServer,
  getCatalogConnector,
  type CatalogPlugin,
  type PluginCategory,
  type UserConnectorStatus,
} from "@charan-interiors/contracts";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { authenticatedChatFetch } from "../../../app/api/chatApi";
import { CatalogLogo, DirectoryToolbar, fetchConnectors } from "../../customize/publicApi";
import { useInstalledPlugins } from "../state/pluginStore";

interface PluginWorkflowDescriptor {
  workflowId: string;
  name: string;
  description: string;
  readOnly: boolean;
  steps: Array<{ id: string; title: string; kind: string; readOnly: boolean }>;
}

interface WorkflowRunResult {
  ok: boolean;
  workflowName: string;
  stepsCompleted: number;
  stepsTotal: number;
  steps: Array<{
    stepId: string;
    title: string;
    kind: string;
    status: "completed" | "skipped" | "error";
    durationMs: number;
    summary: string;
  }>;
}

type CustomStepKind = "knowledge_search" | "web_search" | "connector_tool" | "synthesize";

interface DropdownOption<T extends string> {
  value: T;
  label: string;
}

interface DropdownSelectProps<T extends string> {
  value: T;
  options: ReadonlyArray<DropdownOption<T>>;
  onChange: (value: T) => void;
  ariaLabel: string;
  dataTestId?: string;
  size?: "sm" | "md";
  variant?: "pill" | "field";
  align?: "left" | "right";
  className?: string;
}

function DropdownSelect<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  dataTestId,
  size = "sm",
  variant = "pill",
  align = "right",
  className = "",
}: DropdownSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const selected = options.find((opt) => opt.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const heightCls =
    size === "sm"
      ? "h-7 px-2.5 text-[11px]"
      : variant === "field"
        ? "h-8 px-2.5 text-[11.5px]"
        : "h-8 px-3 text-[11.5px]";
  const radiusCls = variant === "field" ? "rounded-lg" : "rounded-full";

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        data-testid={dataTestId}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex ${heightCls} ${radiusCls} items-center justify-between gap-2 border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#f7f7f8)] font-medium text-[var(--text-strong,#171717)] transition-colors hover:bg-[var(--surface-inset,#efefef)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400/50 cursor-pointer whitespace-nowrap`}
      >
        <span>{selected?.label ?? value}</span>
        <ChevronDown
          size={12}
          strokeWidth={1.75}
          className={`text-[var(--text-muted,#737373)] transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute top-[calc(100%+6px)] z-50 min-w-[160px] rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] p-1 shadow-[0_8px_28px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.06)] ${align === "right" ? "right-0" : "left-0"}`}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`flex h-8 w-full items-center justify-between gap-2 rounded-lg border-0 px-2.5 text-left text-[12px] transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-[var(--surface-inset,#f0f0f0)] font-medium text-[var(--text-strong,#171717)]"
                    : "bg-transparent font-normal text-[var(--text-weak,#525252)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#171717)]"
                }`}
              >
                <span className="whitespace-nowrap">{opt.label}</span>
                {isSelected && (
                  <Check
                    size={13}
                    strokeWidth={2}
                    className="shrink-0 text-[var(--text-strong,#171717)]"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const STEP_KIND_OPTIONS: ReadonlyArray<DropdownOption<CustomStepKind>> = [
  { value: "knowledge_search", label: "knowledge_search" },
  { value: "web_search", label: "web_search" },
  { value: "connector_tool", label: "connector_tool" },
  { value: "synthesize", label: "synthesize" },
];

const WF_HEALTH_OPTIONS: ReadonlyArray<DropdownOption<"all" | "failing" | "never-run">> = [
  { value: "all", label: "All health" },
  { value: "failing", label: "Failing" },
  { value: "never-run", label: "Never run" },
];

const RUN_STATUS_OPTIONS: ReadonlyArray<DropdownOption<"all" | "completed" | "partial" | "error">> =
  [
    { value: "all", label: "All statuses" },
    { value: "completed", label: "Completed" },
    { value: "partial", label: "Partial" },
    { value: "error", label: "Error" },
  ];

const RUN_TRIGGER_OPTIONS: ReadonlyArray<DropdownOption<"all" | "manual" | "chat" | "scheduled">> =
  [
    { value: "all", label: "All triggers" },
    { value: "manual", label: "Manual" },
    { value: "chat", label: "Chat" },
    { value: "scheduled", label: "Scheduled" },
  ];

const RUN_KIND_OPTIONS: ReadonlyArray<DropdownOption<"all" | "plugin" | "custom">> = [
  { value: "all", label: "All kinds" },
  { value: "plugin", label: "Plugin" },
  { value: "custom", label: "Custom" },
];

const RUN_PRUNE_OPTIONS: ReadonlyArray<DropdownOption<"90d" | "30d" | "error" | "all">> = [
  { value: "90d", label: "Older than 90d" },
  { value: "30d", label: "Older than 30d" },
  { value: "error", label: "Error runs" },
  { value: "all", label: "All runs" },
];

const CUSTOM_WORKFLOW_STARTERS: ReadonlyArray<{
  label: string;
  name: string;
  description: string;
  steps: Array<{ title: string; kind: CustomStepKind; queryTemplate: string }>;
}> = [
  {
    label: "Architecture Brief",
    name: "Architecture & Memory Brief",
    description: "Recalls saved project constraints and synthesizes a grounded architecture brief.",
    steps: [
      {
        title: "Search saved memories & projects",
        kind: "knowledge_search",
        queryTemplate: "{{target}} {{focus}}",
      },
      {
        title: "Synthesize architecture brief",
        kind: "synthesize",
        queryTemplate: "Summarize constraints and decisions for {{target}} using {{prev_output}}",
      },
    ],
  },
  {
    label: "Competitive Research",
    name: "Competitive Web + Knowledge Research",
    description:
      "Cross-references internal notes with live web verification using chained outputs.",
    steps: [
      {
        title: "Check internal workspace notes",
        kind: "knowledge_search",
        queryTemplate: "{{target}} {{focus}}",
      },
      {
        title: "Verify latest external updates",
        kind: "web_search",
        queryTemplate: "{{target}} latest updates {{prev_output}}",
      },
      {
        title: "Compile comparison summary",
        kind: "synthesize",
        queryTemplate: "Compare findings for {{target}} referencing {{step.step_1}}",
      },
    ],
  },
  {
    label: "Incident Triage",
    name: "Incident Triage & Connector Check",
    description: "Combines runbook memory search with read-only connected workspace inspection.",
    steps: [
      {
        title: "Find incident runbooks",
        kind: "knowledge_search",
        queryTemplate: "{{target}} runbook incident {{focus}}",
      },
      {
        title: "Inspect connected tools (read-only)",
        kind: "connector_tool",
        queryTemplate: "{{target}} {{prev_output}}",
      },
      {
        title: "Synthesize triage action plan",
        kind: "synthesize",
        queryTemplate: "Triage steps for {{target}}",
      },
    ],
  },
];

interface CustomWorkflowRunStats {
  totalRuns: number;
  successCount: number;
  errorCount: number;
  successRate: number;
  avgDurationMs: number;
  lastStatus: "completed" | "partial" | "error";
  lastRunAt: number;
}

interface CustomWorkflowItem {
  id: string;
  name: string;
  description: string;
  readOnly: boolean;
  steps: Array<{ id: string; title: string; kind: CustomStepKind; queryTemplate: string }>;
  runStats?: CustomWorkflowRunStats | null;
}

interface CustomWorkflowValidationResult {
  workflowId: string;
  workflowName: string;
  valid: boolean;
  errors: string[];
  warnings: string[];
  stepCount: number;
  resolvedOrder: Array<{ id: string; title: string; kind: string; dependsOn: string[] }>;
}

interface WorkflowRunHistoryItem {
  id: string;
  kind: "plugin" | "custom";
  pluginId: string | null;
  workflowId: string;
  workflowName: string;
  trigger: "manual" | "chat" | "scheduled";
  target: string;
  status: "completed" | "partial" | "error";
  stepsCompleted: number;
  stepsTotal: number;
  durationMs: number;
  steps: Array<{
    stepId: string;
    title: string;
    kind: string;
    status: "completed" | "skipped" | "error";
    durationMs: number;
    summary: string;
  }>;
  createdAt: number;
}

interface CustomizePluginsTabProps {
  searchQuery?: string;
  /** Opens Customize → Connectors so the user can connect what a plugin needs. */
  onOpenConnectors?: () => void;
  /** Starts a chat with a plugin's starter prompt. */
  onUsePrompt?: (prompt: string) => void;
  onPluginsCountChange?: (installedCount: number, totalCount: number) => void;
}

type Filter = "All" | "Installed" | PluginCategory;

function requirementStatus(
  plugin: CatalogPlugin,
  connectors: UserConnectorStatus | null
): Array<{ label: string; connected: boolean; blocked?: boolean }> {
  const connectedIds = new Set(
    (connectors?.mcpServers ?? [])
      .filter((server) => !server.needsReconnect)
      .map((server) => catalogIdForServer(server))
  );
  const needs = plugin.connectorIds.map((id) => {
    const connector = getCatalogConnector(id);
    return {
      label: connector?.name ?? id,
      connected: connectedIds.has(id),
      ...(connector?.needsVendorApproval ? { blocked: true } : {}),
    };
  });
  if (plugin.connectorMode === "any" && needs.some((need) => need.connected)) {
    needs.splice(0, needs.length, ...needs.filter((need) => need.connected));
  }
  if (plugin.usesWebSearch) {
    needs.push({ label: "Web search", connected: Boolean(connectors?.webSearch) });
  }
  return needs;
}

function PluginCard({
  plugin,
  installed,
  disabled,
  disabledReason,
  connectors,
  workflows,
  onToggle,
  onOpenConnectors,
  onUsePrompt,
  onRunComplete,
}: {
  plugin: CatalogPlugin;
  installed: boolean;
  disabled: boolean;
  disabledReason?: string | undefined;
  connectors: UserConnectorStatus | null;
  workflows: readonly PluginWorkflowDescriptor[];
  onToggle: () => void;
  onOpenConnectors?: (() => void) | undefined;
  onUsePrompt?: ((prompt: string) => void) | undefined;
  onRunComplete?: (() => void) | undefined;
}) {
  const [runnerOpen, setRunnerOpen] = useState(false);
  const [target, setTarget] = useState("");
  const [focus, setFocus] = useState("");
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [runResult, setRunResult] = useState<WorkflowRunResult | null>(null);

  const handleRunWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target.trim() || running) return;
    setRunning(true);
    setRunError(null);
    try {
      const res = await authenticatedChatFetch("/api/chat/plugins/workflows/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pluginId: plugin.id,
          target: target.trim(),
          ...(focus.trim() ? { focus: focus.trim() } : {}),
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Workflow run failed.");
      }
      setRunResult((await res.json()) as WorkflowRunResult);
      onRunComplete?.();
    } catch (err) {
      setRunError(err instanceof Error ? err.message : "Workflow run failed.");
    } finally {
      setRunning(false);
    }
  };
  const needs = requirementStatus(plugin, connectors);
  const unmet = needs.filter((need) => !need.connected);
  const missing = unmet.filter((need) => !need.blocked);
  const blocked = unmet.filter((need) => need.blocked);
  const choosing = plugin.connectorMode === "any" && unmet.length === needs.length;
  const missingConnectors = missing.filter((need) => need.label !== "Web search");
  const connectLabel = choosing
    ? [
        missingConnectors.map((need) => need.label).join(" or "),
        ...(missing.length > missingConnectors.length ? ["Web search"] : []),
      ].join(", ")
    : missing.map((need) => need.label).join(", ");
  return (
    <section className="w-full rounded-2xl bg-white transition-colors hover:bg-neutral-50/50">
      <div className="provider-row-header grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 sm:gap-x-6 sm:px-5 sm:py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <CatalogLogo id={plugin.id} name={plugin.name} category={plugin.category} size={24} />
          <div className="min-w-0">
            <div className="truncate text-[14px] font-medium text-neutral-900 sm:text-[14.5px] max-md:whitespace-normal">
              {plugin.name}
            </div>
            <div className="truncate text-[11.5px] text-neutral-400 max-md:whitespace-normal">
              {plugin.category} · {plugin.description}
            </div>
          </div>
        </div>

        <span className="provider-row-status flex items-center justify-self-end gap-2 whitespace-nowrap text-[12px] text-neutral-600 select-none sm:text-[12.5px]">
          {installed ? "Installed" : "Not installed"}
        </span>

        <div className="provider-row-actions col-span-2 flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:col-span-1 sm:flex-nowrap sm:justify-end sm:whitespace-nowrap">
          <span className="min-w-0 truncate text-[12px] text-neutral-500 sm:text-[12.5px] max-md:whitespace-normal">
            {missing.length > 0 && onOpenConnectors ? (
              <button
                type="button"
                onClick={onOpenConnectors}
                title={`Connect ${connectLabel}`}
                className="max-w-full cursor-pointer truncate border-0 bg-transparent p-0 text-[12px] text-neutral-500 underline-offset-2 hover:text-neutral-900 hover:underline max-md:whitespace-normal max-md:text-left"
              >
                Connect {connectLabel}
              </button>
            ) : blocked.length > 0 ? (
              <span title="The service hasn't approved Sara for sign-in yet.">
                Waiting on {blocked.map((need) => need.label).join(", ")} approval
              </span>
            ) : (
              <span>{needs.length === 0 ? "No connectors needed" : "Ready"}</span>
            )}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            {installed && (
              <button
                type="button"
                onClick={() => setRunnerOpen((v) => !v)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border-0 bg-neutral-100 px-3 py-1 text-[11.5px] font-medium text-neutral-800 hover:bg-neutral-200"
              >
                <span>Workflows</span>
                <ChevronDown
                  size={12}
                  className={`transition-transform ${runnerOpen ? "rotate-180" : ""}`}
                />
              </button>
            )}
            {installed && plugin.starterPrompts.length > 0 && onUsePrompt && (
              <button
                type="button"
                onClick={() => onUsePrompt(plugin.starterPrompts[0])}
                className="shrink-0 cursor-pointer rounded-full border-0 bg-neutral-100 px-3 py-1 text-[11.5px] font-medium text-neutral-800 hover:bg-neutral-200"
              >
                Use
              </button>
            )}
            <button
              type="button"
              disabled={disabled}
              title={disabledReason}
              onClick={onToggle}
              className={
                installed
                  ? "shrink-0 cursor-pointer rounded-full border border-neutral-300 bg-white px-3.5 py-1 text-[11.5px] font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
                  : "shrink-0 cursor-pointer rounded-full border-0 bg-neutral-700 px-3.5 py-1 text-[11.5px] font-medium text-white hover:bg-neutral-800 disabled:cursor-default disabled:opacity-50"
              }
            >
              {installed ? "Uninstall" : "Install"}
            </button>
          </div>
        </div>
      </div>
      {installed && runnerOpen && (
        <div className="border-t border-neutral-100 px-4 py-3.5 sm:px-5 flex flex-col gap-3">
          {workflows.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-medium uppercase tracking-wide text-neutral-400">
                Executable steps ({workflows[0]!.steps.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {workflows[0]!.steps.map((step, idx) => (
                  <span
                    key={step.id}
                    className="rounded-lg bg-neutral-100 px-2.5 py-1 text-[11px] text-neutral-700"
                  >
                    {idx + 1}. {step.title} ({step.kind})
                  </span>
                ))}
              </div>
            </div>
          )}
          <form
            onSubmit={(e) => void handleRunWorkflow(e)}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              type="text"
              autoComplete="off"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder={`Target for ${plugin.name} (e.g. repo, topic, incident)`}
              className="h-9 flex-1 min-w-[200px] rounded-xl bg-neutral-100 px-3 text-[12px] text-neutral-900 placeholder:text-neutral-400 outline-none border-0"
            />
            <input
              type="text"
              autoComplete="off"
              value={focus}
              onChange={(e) => setFocus(e.target.value)}
              placeholder="Optional focus"
              className="h-9 w-44 rounded-xl bg-neutral-100 px-3 text-[12px] text-neutral-900 placeholder:text-neutral-400 outline-none border-0"
            />
            <button
              type="submit"
              disabled={running || !target.trim()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border-0 bg-neutral-700 px-4 text-[12px] font-medium text-white hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
            >
              <Play size={12} />
              <span>{running ? "Running..." : "Run workflow"}</span>
            </button>
          </form>
          {runError && <p className="m-0 text-[12px] text-rose-700">{runError}</p>}
          {runResult && (
            <div className="rounded-xl bg-neutral-50 p-3 flex flex-col gap-1.5">
              <div className="text-[11.5px] font-medium text-neutral-800">
                {runResult.workflowName}: {runResult.stepsCompleted}/{runResult.stepsTotal} steps
                completed
              </div>
              {runResult.steps.map((s) => (
                <div key={s.stepId} className="text-[11.5px] text-neutral-600">
                  <span className="font-mono text-[10.5px] uppercase text-neutral-500">
                    [{s.status} · {s.durationMs}ms]
                  </span>{" "}
                  {s.summary}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * The plugin directory: curated workflows + user-authored custom multi-step workflows.
 */
export const CustomizePluginsTab: React.FC<CustomizePluginsTabProps> = ({
  searchQuery = "",
  onOpenConnectors,
  onUsePrompt,
  onPluginsCountChange,
}) => {
  const { user, signIn } = useChatAuth();
  const userId = user?.uid;
  const { installed, loading, error, saving, setPluginInstalled } = useInstalledPlugins(userId);
  const [connectors, setConnectors] = useState<UserConnectorStatus | null>(null);
  const [workflowsByPlugin, setWorkflowsByPlugin] = useState<
    Record<string, PluginWorkflowDescriptor[]>
  >({});
  const [filter, setFilter] = useState<Filter>("All");
  const [customWorkflows, setCustomWorkflows] = useState<CustomWorkflowItem[]>([]);
  const [wfSearchQuery, setWfSearchQuery] = useState("");
  const [wfHealthFilter, setWfHealthFilter] = useState<"all" | "failing" | "never-run">("all");
  const [wfName, setWfName] = useState("");
  const [wfDesc, setWfDesc] = useState("");
  const [importingCustom, setImportingCustom] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [wfSteps, setWfSteps] = useState<
    Array<{ id?: string; title: string; kind: CustomStepKind; queryTemplate: string }>
  >([
    {
      title: "Search saved memories & projects",
      kind: "knowledge_search",
      queryTemplate: "{{target}} {{focus}}",
    },
    {
      title: "Synthesize structured brief",
      kind: "synthesize",
      queryTemplate: "{{target}}",
    },
  ]);
  const [savingCustom, setSavingCustom] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);
  const [customTargets, setCustomTargets] = useState<Record<string, string>>({});
  const [customRunResults, setCustomRunResults] = useState<Record<string, WorkflowRunResult>>({});
  const [customValidations, setCustomValidations] = useState<
    Record<string, CustomWorkflowValidationResult>
  >({});
  const [runningCustomId, setRunningCustomId] = useState<string | null>(null);
  const [cloningCustomId, setCloningCustomId] = useState<string | null>(null);
  const [validatingCustomId, setValidatingCustomId] = useState<string | null>(null);
  const [editingCustomId, setEditingCustomId] = useState<string | null>(null);
  const [workflowRuns, setWorkflowRuns] = useState<WorkflowRunHistoryItem[]>([]);
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);
  const [replayingRunId, setReplayingRunId] = useState<string | null>(null);
  const [runStatusFilter, setRunStatusFilter] = useState<"all" | "completed" | "partial" | "error">(
    "all"
  );
  const [runTriggerFilter, setRunTriggerFilter] = useState<"all" | "manual" | "chat" | "scheduled">(
    "all"
  );
  const [runKindFilter, setRunKindFilter] = useState<"all" | "plugin" | "custom">("all");
  const [runSearchQuery, setRunSearchQuery] = useState("");
  const [pruneWindow, setPruneWindow] = useState<"90d" | "30d" | "error" | "all">("90d");
  const [confirmPruneRuns, setConfirmPruneRuns] = useState(false);
  const [pruningRuns, setPruningRuns] = useState(false);

  const loadCustomWorkflows = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await authenticatedChatFetch("/api/chat/plugins/custom-workflows");
      if (!res.ok) return;
      const data = (await res.json()) as { workflows?: CustomWorkflowItem[] };
      setCustomWorkflows(Array.isArray(data.workflows) ? data.workflows : []);
    } catch {
      // Ignore transient fetch errors.
    }
  }, [userId]);

  const buildRunHistoryQuery = useCallback(
    (format: "json" | "csv" = "json") => {
      const params = new URLSearchParams({ limit: "50" });
      if (runStatusFilter !== "all") params.set("status", runStatusFilter);
      if (runTriggerFilter !== "all") params.set("trigger", runTriggerFilter);
      if (runKindFilter !== "all") params.set("kind", runKindFilter);
      if (runSearchQuery.trim()) params.set("q", runSearchQuery.trim());
      if (format === "csv") params.set("format", "csv");
      return `/api/chat/plugins/workflow-runs?${params.toString()}`;
    },
    [runStatusFilter, runTriggerFilter, runKindFilter, runSearchQuery]
  );

  const handlePruneRuns = async () => {
    setPruningRuns(true);
    try {
      const params = new URLSearchParams();
      if (pruneWindow === "90d") params.set("olderThanDays", "90");
      else if (pruneWindow === "30d") params.set("olderThanDays", "30");
      else if (pruneWindow === "error") params.set("status", "error");
      const res = await authenticatedChatFetch(
        `/api/chat/plugins/workflow-runs${params.toString() ? `?${params.toString()}` : ""}`,
        { method: "DELETE" }
      );
      if (!res.ok) return;
      setConfirmPruneRuns(false);
      await Promise.all([loadWorkflowRuns(), loadCustomWorkflows()]);
    } catch {
      // Ignore transient prune errors.
    } finally {
      setPruningRuns(false);
    }
  };

  const loadWorkflowRuns = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await authenticatedChatFetch(buildRunHistoryQuery("json"));
      if (!res.ok) return;
      const data = (await res.json()) as { runs?: WorkflowRunHistoryItem[] };
      setWorkflowRuns(Array.isArray(data.runs) ? data.runs : []);
    } catch {
      // Ignore transient fetch errors.
    }
  }, [userId, buildRunHistoryQuery]);

  const handleExportRuns = async (format: "csv" | "json") => {
    try {
      const res = await authenticatedChatFetch(buildRunHistoryQuery(format));
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = format === "csv" ? "sara-workflow-runs.csv" : "sara-workflow-runs.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Ignore transient export errors.
    }
  };

  useEffect(() => {
    void loadCustomWorkflows();
    void loadWorkflowRuns();
  }, [loadCustomWorkflows, loadWorkflowRuns]);

  const handleCreateCustomWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wfName.trim() || wfSteps.length === 0 || savingCustom) return;
    setSavingCustom(true);
    setCustomError(null);
    try {
      const url = editingCustomId
        ? `/api/chat/plugins/custom-workflows/${encodeURIComponent(editingCustomId)}`
        : "/api/chat/plugins/custom-workflows";
      const res = await authenticatedChatFetch(url, {
        method: editingCustomId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: wfName.trim(), description: wfDesc.trim(), steps: wfSteps }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not save custom workflow.");
      }
      const savedId = editingCustomId;
      setEditingCustomId(null);
      setWfName("");
      setWfDesc("");
      setWfSteps([
        {
          title: "Search saved memories & projects",
          kind: "knowledge_search",
          queryTemplate: "{{target}} {{focus}}",
        },
        {
          title: "Synthesize structured brief",
          kind: "synthesize",
          queryTemplate: "{{target}}",
        },
      ]);
      if (savedId) {
        setCustomValidations((prev) => {
          const next = { ...prev };
          delete next[savedId];
          return next;
        });
      }
      await loadCustomWorkflows();
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : "Could not save custom workflow.");
    } finally {
      setSavingCustom(false);
    }
  };

  const handleReplayRun = async (runId: string) => {
    if (replayingRunId) return;
    setReplayingRunId(runId);
    setCustomError(null);
    try {
      const res = await authenticatedChatFetch(
        `/api/chat/plugins/workflow-runs/${encodeURIComponent(runId)}/replay`,
        { method: "POST" }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not replay workflow run.");
      }
      await Promise.all([loadWorkflowRuns(), loadCustomWorkflows()]);
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : "Could not replay workflow run.");
    } finally {
      setReplayingRunId(null);
    }
  };

  const handleDeleteCustomWorkflow = async (workflowId: string) => {
    setCustomError(null);
    const res = await authenticatedChatFetch(
      `/api/chat/plugins/custom-workflows/${encodeURIComponent(workflowId)}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      setCustomWorkflows((prev) => prev.filter((w) => w.id !== workflowId));
    }
  };

  const handleCloneCustomWorkflow = async (workflowId: string) => {
    if (cloningCustomId) return;
    setCloningCustomId(workflowId);
    setCustomError(null);
    try {
      const res = await authenticatedChatFetch(
        `/api/chat/plugins/custom-workflows/${encodeURIComponent(workflowId)}/clone`,
        { method: "POST" }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not clone workflow.");
      }
      await loadCustomWorkflows();
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : "Could not clone workflow.");
    } finally {
      setCloningCustomId(null);
    }
  };

  const handleMoveCustomStep = (idx: number, delta: -1 | 1) => {
    setWfSteps((prev) => {
      const nextIdx = idx + delta;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      if (!moved) return prev;
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const handleExportCustomWorkflow = async (workflowId: string, name: string) => {
    setCustomError(null);
    try {
      const res = await authenticatedChatFetch(
        `/api/chat/plugins/custom-workflows/${encodeURIComponent(workflowId)}/export`
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not export workflow.");
      }
      const payload = await res.json();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const slug =
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || "workflow";
      const a = document.createElement("a");
      a.href = url;
      a.download = `${slug}.workflow.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : "Could not export workflow.");
    }
  };

  const handleImportCustomWorkflowFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setImportingCustom(true);
    setCustomError(null);
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const res = await authenticatedChatFetch("/api/chat/plugins/custom-workflows/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(body.error || "Could not import workflow JSON.");
      }
      await loadCustomWorkflows();
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : "Invalid workflow JSON file.");
    } finally {
      setImportingCustom(false);
    }
  };

  const handleValidateCustomWorkflow = async (workflowId: string) => {
    if (validatingCustomId) return;
    setValidatingCustomId(workflowId);
    setCustomError(null);
    try {
      const res = await authenticatedChatFetch(
        `/api/chat/plugins/custom-workflows/${encodeURIComponent(workflowId)}/validate`,
        { method: "POST" }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not validate workflow.");
      }
      const data = (await res.json()) as CustomWorkflowValidationResult;
      setCustomValidations((prev) => ({ ...prev, [workflowId]: data }));
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : "Could not validate workflow.");
    } finally {
      setValidatingCustomId(null);
    }
  };

  const handleRunCustomWorkflow = async (workflowId: string) => {
    const target = (customTargets[workflowId] ?? "").trim();
    if (!target || runningCustomId) return;
    setRunningCustomId(workflowId);
    setCustomError(null);
    try {
      const res = await authenticatedChatFetch(
        `/api/chat/plugins/custom-workflows/${encodeURIComponent(workflowId)}/run`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ target }),
        }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Custom workflow run failed.");
      }
      const data = (await res.json()) as WorkflowRunResult;
      setCustomRunResults((prev) => ({ ...prev, [workflowId]: data }));
      void loadWorkflowRuns();
      void loadCustomWorkflows();
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : "Custom workflow run failed.");
    } finally {
      setRunningCustomId(null);
    }
  };

  useEffect(() => {
    onPluginsCountChange?.(installed.length, PLUGIN_CATALOG.length);
  }, [installed.length, onPluginsCountChange]);

  useEffect(() => {
    setConnectors(null);
    if (!userId) return;
    let cancelled = false;
    fetchConnectors(userId)
      .then((status) => {
        if (!cancelled) setConnectors(status);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    if (!userId || installed.length === 0) {
      setWorkflowsByPlugin({});
      return;
    }
    let cancelled = false;
    authenticatedChatFetch("/api/chat/plugins/workflows")
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            plugins?: Array<{ pluginId: string; workflows: PluginWorkflowDescriptor[] }>;
          } | null
        ) => {
          if (cancelled || !data?.plugins) return;
          const map: Record<string, PluginWorkflowDescriptor[]> = {};
          for (const p of data.plugins) map[p.pluginId] = p.workflows;
          setWorkflowsByPlugin(map);
        }
      )
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId, installed]);

  const visible = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return PLUGIN_CATALOG.filter((plugin) => {
      if (filter === "Installed" && !installed.includes(plugin.id)) return false;
      if (filter !== "All" && filter !== "Installed" && plugin.category !== filter) return false;
      if (!q) return true;
      return `${plugin.name} ${plugin.description} ${plugin.category}`.toLowerCase().includes(q);
    });
  }, [filter, searchQuery, installed]);

  if (!userId) {
    return (
      <div className="mx-auto mt-8 flex w-full max-w-7xl flex-col items-center justify-center rounded-3xl border-0 bg-neutral-50/60 p-10 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-neutral-100 text-neutral-600">
          <KeyRound size={22} />
        </div>
        <h2 className="font-serif text-[20px] font-normal text-neutral-900">
          Sign in to install plugins
        </h2>
        <p className="mt-1 max-w-md text-[13px] text-neutral-500">
          Plugins are saved to your account and apply to all your chats.
        </p>
        <button
          type="button"
          onClick={() => void signIn()}
          className="mt-5 cursor-pointer rounded-full border-0 bg-neutral-700 px-4 py-1.5 text-[11.5px] font-medium text-white hover:bg-neutral-800"
        >
          Sign in
        </button>
      </div>
    );
  }

  const atLimit = installed.length >= MAX_INSTALLED_PLUGINS;
  const filters: Filter[] = ["All", "Installed", ...PLUGIN_CATEGORIES];

  return (
    <div className="mx-auto mt-8 flex w-full max-w-7xl flex-col gap-4">
      <DirectoryToolbar
        options={filters}
        active={filter}
        onSelect={setFilter}
        count={`${installed.length}/${MAX_INSTALLED_PLUGINS} installed`}
      />

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200/60 bg-rose-50/60 px-4 py-3 text-[12.5px] text-rose-700"
        >
          {error}
        </div>
      )}

      {visible.length === 0 ? (
        <div className="flex flex-col items-center rounded-3xl bg-neutral-50/60 p-10 text-center">
          <Puzzle size={22} className="mb-2 text-neutral-400" />
          <p className="text-[12.5px] text-neutral-500">No plugins match.</p>
        </div>
      ) : (
        <div className="flex w-full flex-col gap-3.5">
          {visible.map((plugin) => {
            const isInstalled = installed.includes(plugin.id);
            const blockedByLimit = !isInstalled && atLimit;
            return (
              <PluginCard
                key={plugin.id}
                plugin={plugin}
                installed={isInstalled}
                disabled={loading || saving || blockedByLimit}
                disabledReason={
                  blockedByLimit
                    ? `You can install up to ${MAX_INSTALLED_PLUGINS} plugins.`
                    : undefined
                }
                connectors={connectors}
                workflows={workflowsByPlugin[plugin.id] ?? []}
                onToggle={() => void setPluginInstalled(plugin.id, !isInstalled)}
                onOpenConnectors={onOpenConnectors}
                onUsePrompt={onUsePrompt}
                onRunComplete={() => void loadWorkflowRuns()}
              />
            );
          })}
        </div>
      )}

      {/* Custom User-Authored Multi-Step Workflows */}
      <div className="mt-4 flex flex-col gap-3 rounded-2xl bg-white p-4 sm:p-5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 text-[14px] font-medium text-neutral-900">
              Custom Multi-Step Workflows ({customWorkflows.length})
            </h3>
            <div className="flex items-center gap-1.5">
              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleImportCustomWorkflowFile(e)}
                className="hidden"
                data-testid="import-custom-workflow-input"
              />
              <button
                type="button"
                disabled={importingCustom}
                onClick={() => importInputRef.current?.click()}
                data-testid="import-custom-workflow-btn"
                className="inline-flex h-7 items-center gap-1 rounded-full border-0 bg-neutral-100 px-2.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
              >
                <Upload size={11} />
                <span>{importingCustom ? "Importing..." : "Import JSON"}</span>
              </button>
            </div>
          </div>
          <p className="m-0 mt-0.5 text-[11.5px] text-neutral-500">
            Author, reorder, export/import, and execute reusable multi-step pipelines. Chain step
            outputs with <code className="font-mono">{"{{prev_output}}"}</code> or{" "}
            <code className="font-mono">{"{{step.<id>}}"}</code> alongside{" "}
            <code className="font-mono">{"{{target}}"}</code>.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[10.5px] font-medium uppercase tracking-wide text-neutral-400">
              Starter templates:
            </span>
            {CUSTOM_WORKFLOW_STARTERS.map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                onClick={() => {
                  setEditingCustomId(null);
                  setWfName(tpl.name);
                  setWfDesc(tpl.description);
                  setWfSteps(tpl.steps.map((s) => ({ ...s })));
                }}
                className="rounded-full border-0 bg-neutral-100 px-2.5 py-0.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200 cursor-pointer"
              >
                + {tpl.label}
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => void handleCreateCustomWorkflow(e)}
          className="flex flex-col gap-2.5"
        >
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              autoComplete="off"
              value={wfName}
              onChange={(e) => setWfName(e.target.value)}
              placeholder="Workflow name (e.g. Architecture Review)"
              className="h-9 flex-1 min-w-[200px] rounded-xl bg-neutral-100 px-3 text-[12px] text-neutral-900 outline-none border-0"
            />
            <input
              type="text"
              autoComplete="off"
              value={wfDesc}
              onChange={(e) => setWfDesc(e.target.value)}
              placeholder="Short description"
              className="h-9 flex-1 min-w-[220px] rounded-xl bg-neutral-100 px-3 text-[12px] text-neutral-900 outline-none border-0"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            {wfSteps.map((step, idx) => (
              <div key={idx} className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-md bg-neutral-100 px-1 text-[10.5px] font-mono text-neutral-500">
                  #{idx + 1}
                </span>
                <div className="inline-flex items-center gap-0.5">
                  <button
                    type="button"
                    data-testid="workflow-step-move-up"
                    disabled={idx === 0}
                    onClick={() => handleMoveCustomStep(idx, -1)}
                    title="Move step up"
                    aria-label={`Move step ${idx + 1} up`}
                    className="flex h-7 w-6 items-center justify-center rounded-md border-0 bg-neutral-100 text-neutral-600 hover:bg-neutral-200 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ArrowUp size={11} />
                  </button>
                  <button
                    type="button"
                    data-testid="workflow-step-move-down"
                    disabled={idx === wfSteps.length - 1}
                    onClick={() => handleMoveCustomStep(idx, 1)}
                    title="Move step down"
                    aria-label={`Move step ${idx + 1} down`}
                    className="flex h-7 w-6 items-center justify-center rounded-md border-0 bg-neutral-100 text-neutral-600 hover:bg-neutral-200 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ArrowDown size={11} />
                  </button>
                </div>
                <DropdownSelect
                  ariaLabel={`Step ${idx + 1} kind`}
                  value={step.kind}
                  options={STEP_KIND_OPTIONS}
                  onChange={(nextKind) =>
                    setWfSteps((prev) =>
                      prev.map((s, i) => (i === idx ? { ...s, kind: nextKind } : s))
                    )
                  }
                  size="md"
                  variant="field"
                  align="left"
                />
                <input
                  type="text"
                  autoComplete="off"
                  value={step.title}
                  onChange={(e) =>
                    setWfSteps((prev) =>
                      prev.map((s, i) => (i === idx ? { ...s, title: e.target.value } : s))
                    )
                  }
                  placeholder="Step title"
                  className="h-8 flex-1 min-w-[160px] rounded-lg bg-neutral-100 px-2.5 text-[11.5px] text-neutral-900 border-0 outline-none"
                />
                <input
                  type="text"
                  autoComplete="off"
                  value={step.queryTemplate}
                  onChange={(e) =>
                    setWfSteps((prev) =>
                      prev.map((s, i) => (i === idx ? { ...s, queryTemplate: e.target.value } : s))
                    )
                  }
                  placeholder="{{target}} {{focus}}"
                  className="h-8 w-44 rounded-lg bg-neutral-100 px-2.5 text-[11.5px] font-mono text-neutral-700 border-0 outline-none"
                />
                {wfSteps.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setWfSteps((prev) => prev.filter((_, i) => i !== idx))}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border-0 bg-transparent text-neutral-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setWfSteps((prev) => [
                  ...prev,
                  {
                    title: "Web verification",
                    kind: "web_search",
                    queryTemplate: "{{target}} latest",
                  },
                ])
              }
              className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-neutral-100 px-3 text-[11.5px] font-medium text-neutral-700 hover:bg-neutral-200 cursor-pointer"
            >
              <Plus size={12} />
              <span>Add step</span>
            </button>
            <button
              type="submit"
              disabled={savingCustom || !wfName.trim()}
              className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-neutral-700 px-4 text-[11.5px] font-medium text-white hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
            >
              <span>
                {savingCustom
                  ? "Saving..."
                  : editingCustomId
                    ? "Update workflow"
                    : "Save custom workflow"}
              </span>
            </button>
            {editingCustomId && (
              <button
                type="button"
                onClick={() => {
                  setEditingCustomId(null);
                  setWfName("");
                  setWfDesc("");
                }}
                className="inline-flex h-8 items-center rounded-full border-0 bg-neutral-100 px-3 text-[11.5px] text-neutral-600 hover:bg-neutral-200 cursor-pointer"
              >
                Cancel edit
              </button>
            )}
          </div>
        </form>

        {customError && <p className="m-0 text-[12px] text-rose-700">{customError}</p>}

        {customWorkflows.length > 0 && (
          <div className="flex flex-col gap-2.5 pt-2 border-t border-neutral-100">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                data-testid="custom-workflows-search"
                aria-label="Filter custom workflows"
                value={wfSearchQuery}
                onChange={(e) => setWfSearchQuery(e.target.value)}
                placeholder="Filter workflows..."
                className="h-7 w-44 rounded-full bg-neutral-100 px-3 text-[11px] text-neutral-800 placeholder:text-neutral-400 border-0 outline-none"
              />
              <DropdownSelect
                ariaLabel="Filter custom workflows by health"
                dataTestId="custom-workflows-health-filter"
                value={wfHealthFilter}
                options={WF_HEALTH_OPTIONS}
                onChange={setWfHealthFilter}
                size="sm"
                align="left"
              />
              <button
                type="button"
                data-testid="export-all-custom-workflows"
                onClick={() => {
                  void authenticatedChatFetch("/api/chat/plugins/custom-workflows/export")
                    .then(async (res) => {
                      if (!res.ok) return;
                      const blob = await res.blob();
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = "sara-custom-workflows.json";
                      a.click();
                      URL.revokeObjectURL(url);
                    })
                    .catch(() => {});
                }}
                className="inline-flex h-7 items-center gap-1 rounded-full border-0 bg-neutral-100 px-2.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200 cursor-pointer"
                title="Export all custom workflows as a single JSON bundle"
              >
                <Download size={11} />
                <span>Export All</span>
              </button>
            </div>
            {customWorkflows
              .filter((wf) => {
                const q = wfSearchQuery.trim().toLowerCase();
                if (
                  q &&
                  !wf.name.toLowerCase().includes(q) &&
                  !wf.description.toLowerCase().includes(q)
                ) {
                  return false;
                }
                if (wfHealthFilter === "failing") {
                  return Boolean(
                    wf.runStats &&
                    (wf.runStats.errorCount > 0 || wf.runStats.lastStatus === "error")
                  );
                }
                if (wfHealthFilter === "never-run") {
                  return !wf.runStats || wf.runStats.totalRuns === 0;
                }
                return true;
              })
              .map((wf) => (
                <div key={wf.id} className="rounded-xl bg-neutral-50/80 p-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13px] font-medium text-neutral-900">{wf.name}</span>
                        {wf.runStats ? (
                          <span
                            data-testid={`custom-wf-stats-${wf.id}`}
                            className="inline-flex items-center gap-1.5 rounded-full bg-neutral-100 border border-neutral-200/70 px-2 py-0.5 text-[10px] font-medium tabular-nums text-neutral-700"
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                wf.runStats.lastStatus === "error"
                                  ? "bg-rose-500"
                                  : wf.runStats.lastStatus === "partial"
                                    ? "bg-neutral-500"
                                    : "bg-emerald-500"
                              }`}
                            />
                            {wf.runStats.totalRuns} run{wf.runStats.totalRuns === 1 ? "" : "s"} ·{" "}
                            {wf.runStats.successRate}% ok · {wf.runStats.avgDurationMs}ms
                          </span>
                        ) : (
                          <span className="rounded-full bg-neutral-200/70 px-2 py-0.5 text-[10px] text-neutral-500">
                            Never run
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-neutral-500">
                        {wf.description || `${wf.steps.length} steps`}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={validatingCustomId === wf.id}
                        onClick={() => void handleValidateCustomWorkflow(wf.id)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border-0 bg-transparent text-neutral-400 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-50 cursor-pointer"
                        title="Pre-flight validate templates (zero-cost dry-run)"
                      >
                        <ShieldCheck size={13} />
                      </button>
                      <button
                        type="button"
                        data-testid="export-custom-workflow"
                        onClick={() => void handleExportCustomWorkflow(wf.id, wf.name)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border-0 bg-transparent text-neutral-400 hover:bg-neutral-200 hover:text-neutral-800 cursor-pointer"
                        title="Export workflow as JSON"
                      >
                        <Download size={12} />
                      </button>
                      <button
                        type="button"
                        disabled={cloningCustomId === wf.id}
                        onClick={() => void handleCloneCustomWorkflow(wf.id)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border-0 bg-transparent text-neutral-400 hover:bg-neutral-200 hover:text-neutral-800 disabled:opacity-50 cursor-pointer"
                        title="Clone workflow"
                      >
                        <Copy size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCustomId(wf.id);
                          setWfName(wf.name);
                          setWfDesc(wf.description);
                          setWfSteps(
                            wf.steps.map((s) => ({
                              id: s.id,
                              title: s.title,
                              kind: s.kind,
                              queryTemplate: s.queryTemplate,
                            }))
                          );
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border-0 bg-transparent text-neutral-400 hover:bg-neutral-200 hover:text-neutral-800 cursor-pointer"
                        title="Edit workflow"
                      >
                        <Pencil size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCustomWorkflow(wf.id)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border-0 bg-transparent text-neutral-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        title="Delete workflow"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                  {customValidations[wf.id] && (
                    <div
                      role="status"
                      className={`rounded-lg px-2.5 py-2 text-[11px] flex flex-col gap-1 ${
                        customValidations[wf.id]!.valid
                          ? "bg-emerald-50/70 text-emerald-900 border border-emerald-200/60"
                          : "bg-rose-50/70 text-rose-900 border border-rose-200/60"
                      }`}
                    >
                      <div className="font-medium">
                        {customValidations[wf.id]!.valid
                          ? `Pre-flight passed (${customValidations[wf.id]!.stepCount} steps, zero tokens spent)`
                          : `Pre-flight failed (${customValidations[wf.id]!.errors.length} issue${
                              customValidations[wf.id]!.errors.length === 1 ? "" : "s"
                            })`}
                      </div>
                      {customValidations[wf.id]!.errors.map((errMsg, idx) => (
                        <div key={idx}>{errMsg}</div>
                      ))}
                      {customValidations[wf.id]!.warnings.map((warnMsg, idx) => (
                        <div key={idx} className="text-neutral-700">
                          Warning: {warnMsg}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      autoComplete="off"
                      value={customTargets[wf.id] ?? ""}
                      onChange={(e) =>
                        setCustomTargets((prev) => ({ ...prev, [wf.id]: e.target.value }))
                      }
                      placeholder={`Target for ${wf.name}`}
                      className="h-8 flex-1 min-w-[180px] rounded-lg bg-white px-2.5 text-[11.5px] text-neutral-900 border-0 outline-none"
                    />
                    <button
                      type="button"
                      disabled={runningCustomId === wf.id || !(customTargets[wf.id] ?? "").trim()}
                      onClick={() => void handleRunCustomWorkflow(wf.id)}
                      className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-neutral-700 px-3.5 text-[11.5px] font-medium text-white hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
                    >
                      <Play size={11} />
                      <span>{runningCustomId === wf.id ? "Running..." : "Run"}</span>
                    </button>
                  </div>
                  {customRunResults[wf.id] && (
                    <div className="rounded-lg bg-white p-2.5 text-[11px] text-neutral-600 flex flex-col gap-1">
                      <div className="font-medium text-neutral-800">
                        {customRunResults[wf.id]!.stepsCompleted}/
                        {customRunResults[wf.id]!.stepsTotal} steps completed
                      </div>
                      {customRunResults[wf.id]!.steps.map((s) => (
                        <div key={s.stepId}>
                          <span className="font-mono uppercase text-neutral-500">[{s.status}]</span>{" "}
                          {s.summary}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
          </div>
        )}
      </div>

      {/* Recent Workflow Run History & Audit Log */}
      <div className="mt-2 flex flex-col gap-3 rounded-2xl bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="m-0 flex items-center gap-1.5 text-[14px] font-medium text-neutral-900">
              <Clock size={14} className="text-neutral-500" />
              <span>Recent Workflow Run History ({workflowRuns.length})</span>
            </h3>
            <p className="m-0 mt-0.5 text-[11.5px] text-neutral-500">
              Durable audit log of manual, chat, and scheduled plugin and custom workflow runs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="search"
              autoComplete="off"
              data-testid="workflow-runs-search"
              aria-label="Search workflow runs"
              value={runSearchQuery}
              onChange={(e) => setRunSearchQuery(e.target.value)}
              placeholder="Search name or target..."
              className="h-7 w-40 rounded-full bg-neutral-100 px-3 text-[11px] text-neutral-800 placeholder:text-neutral-400 border-0 outline-none"
            />
            <DropdownSelect
              ariaLabel="Filter runs by status"
              value={runStatusFilter}
              options={RUN_STATUS_OPTIONS}
              onChange={setRunStatusFilter}
              size="sm"
              align="right"
            />
            <DropdownSelect
              ariaLabel="Filter runs by trigger"
              value={runTriggerFilter}
              options={RUN_TRIGGER_OPTIONS}
              onChange={setRunTriggerFilter}
              size="sm"
              align="right"
            />
            <DropdownSelect
              ariaLabel="Filter runs by kind"
              value={runKindFilter}
              options={RUN_KIND_OPTIONS}
              onChange={setRunKindFilter}
              size="sm"
              align="right"
            />
            <button
              type="button"
              onClick={() => void handleExportRuns("csv")}
              className="inline-flex h-7 items-center gap-1 rounded-full border-0 bg-neutral-100 px-2.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200 cursor-pointer"
            >
              <Download size={11} />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportRuns("json")}
              className="inline-flex h-7 items-center gap-1 rounded-full border-0 bg-neutral-100 px-2.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200 cursor-pointer"
            >
              <Download size={11} />
              <span>JSON</span>
            </button>
            <DropdownSelect
              ariaLabel="Prune run retention window"
              value={pruneWindow}
              options={RUN_PRUNE_OPTIONS}
              onChange={(next) => {
                setPruneWindow(next);
                setConfirmPruneRuns(false);
              }}
              size="sm"
              align="right"
            />
            {confirmPruneRuns ? (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  data-testid="workflow-runs-prune-confirm"
                  disabled={pruningRuns}
                  onClick={() => void handlePruneRuns()}
                  className="inline-flex h-7 items-center rounded-full border-0 bg-rose-50 px-2.5 text-[11px] font-medium text-rose-800 hover:bg-rose-100 cursor-pointer disabled:opacity-50"
                >
                  {pruningRuns ? "Pruning..." : "Confirm Prune"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmPruneRuns(false)}
                  className="inline-flex h-7 items-center rounded-full border-0 bg-neutral-100 px-2 text-[11px] text-neutral-600 hover:bg-neutral-200 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-testid="workflow-runs-prune-btn"
                onClick={() => setConfirmPruneRuns(true)}
                className="inline-flex h-7 items-center rounded-full border-0 bg-rose-50 px-2.5 text-[11px] font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
              >
                Prune
              </button>
            )}
          </div>
        </div>
        {workflowRuns.length === 0 ? (
          <p className="m-0 text-[12px] text-neutral-500">
            No workflow runs recorded yet. Run a plugin or custom workflow above to inspect traces
            here.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {workflowRuns.map((run) => {
              const expanded = expandedRunId === run.id;
              return (
                <div key={run.id} className="rounded-xl bg-neutral-50/80 p-3 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setExpandedRunId(expanded ? null : run.id)}
                      className="flex flex-wrap items-center gap-2 border-0 bg-transparent p-0 text-left cursor-pointer"
                    >
                      <span className="text-[12.5px] font-medium text-neutral-900">
                        {run.workflowName}
                      </span>
                      <span className="rounded-full bg-neutral-200/80 px-2 py-0.5 text-[10px] font-medium text-neutral-700">
                        {run.kind} · {run.trigger}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 border border-neutral-200/70 px-2 py-0.5 text-[10px] font-medium text-neutral-700">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            run.status === "completed"
                              ? "bg-emerald-500"
                              : run.status === "partial"
                                ? "bg-neutral-500"
                                : "bg-rose-500"
                          }`}
                        />
                        {run.status}
                      </span>
                      <span className="font-mono text-[10.5px] tabular-nums text-neutral-500">
                        {run.stepsCompleted}/{run.stepsTotal} steps · {run.durationMs}ms
                      </span>
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        title="Replay workflow run"
                        disabled={replayingRunId === run.id}
                        onClick={() => void handleReplayRun(run.id)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border-0 bg-transparent text-neutral-500 hover:bg-neutral-200 hover:text-neutral-900 disabled:opacity-50 cursor-pointer"
                      >
                        <RotateCcw size={12} />
                      </button>
                      <button
                        type="button"
                        title="Delete run history entry"
                        onClick={async () => {
                          const res = await authenticatedChatFetch(
                            `/api/chat/plugins/workflow-runs/${encodeURIComponent(run.id)}`,
                            { method: "DELETE" }
                          );
                          if (res.ok) {
                            setWorkflowRuns((prev) => prev.filter((item) => item.id !== run.id));
                          }
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border-0 bg-transparent text-neutral-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                  <div className="text-[11px] text-neutral-500">
                    Target: <span className="text-neutral-700">{run.target}</span> ·{" "}
                    {new Date(run.createdAt).toLocaleString()}
                  </div>
                  {expanded && run.steps.length > 0 && (
                    <div className="rounded-lg bg-white p-2.5 text-[11px] text-neutral-600 flex flex-col gap-1">
                      {run.steps.map((s) => (
                        <div key={s.stepId}>
                          <span className="font-mono uppercase text-neutral-500">
                            [{s.status} · {s.durationMs}ms]
                          </span>{" "}
                          {s.summary}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <p className="max-w-2xl px-4 text-[11px] leading-relaxed text-neutral-400 sm:px-5">
        Plugins add a workflow Sara follows in your chats and use connectors you connect with your
        own accounts. They never run code, and Sara still asks before any tool takes an action.
      </p>
    </div>
  );
};

export default CustomizePluginsTab;
