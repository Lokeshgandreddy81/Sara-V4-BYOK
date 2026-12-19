import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, History, Play, RotateCcw, Workflow, X } from "lucide-react";
import { authenticatedChatFetch } from "../../../app/api/chatApi";

interface CustomWorkflowSummary {
  id: string;
  name: string;
  description: string;
  steps: Array<{ id: string; title: string; kind: string; queryTemplate: string }>;
}

interface CustomWorkflowRunResponse {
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

interface RecentWorkflowRun {
  id: string;
  workflowId: string;
  workflowName: string;
  kind: "plugin" | "custom";
  trigger: "manual" | "chat" | "scheduled";
  target: string;
  status: "completed" | "partial" | "error";
  stepsCompleted: number;
  stepsTotal: number;
  steps?: Array<{
    stepId: string;
    title: string;
    kind: string;
    status: string;
    durationMs: number;
    summary: string;
  }>;
  error?: string | null;
  createdAt: number;
}

interface QuickWorkflowLauncherProps {
  userId?: string | undefined;
  onInsertResult: (text: string) => void;
  onOpenPlugins?: () => void;
}

export const QuickWorkflowLauncher: React.FC<QuickWorkflowLauncherProps> = ({
  userId,
  onInsertResult,
  onOpenPlugins,
}) => {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"run" | "recent">("run");
  const [workflows, setWorkflows] = useState<CustomWorkflowSummary[]>([]);
  const [recentRuns, setRecentRuns] = useState<RecentWorkflowRun[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingRuns, setLoadingRuns] = useState(false);
  const [replayingRunId, setReplayingRunId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [target, setTarget] = useState("");
  const [focus, setFocus] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CustomWorkflowRunResponse | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const loadWorkflows = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authenticatedChatFetch("/api/chat/plugins/custom-workflows");
      if (!res.ok) throw new Error("Could not load custom workflows.");
      const data = (await res.json()) as { workflows?: CustomWorkflowSummary[] };
      const list = Array.isArray(data.workflows) ? data.workflows : [];
      setWorkflows(list);
      setSelectedId((prev) =>
        prev && list.some((w) => w.id === prev) ? prev : (list[0]?.id ?? "")
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load custom workflows.");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  const loadRecentRuns = useCallback(async () => {
    if (!userId) return;
    setLoadingRuns(true);
    try {
      const res = await authenticatedChatFetch("/api/chat/plugins/workflow-runs?limit=5");
      if (!res.ok) return;
      const data = (await res.json()) as { runs?: RecentWorkflowRun[] };
      setRecentRuns(Array.isArray(data.runs) ? data.runs : []);
    } catch {
      // Non-blocking recent run fetch
    } finally {
      setLoadingRuns(false);
    }
  }, [userId]);

  useEffect(() => {
    if (open) {
      void loadWorkflows();
      void loadRecentRuns();
    }
  }, [open, loadWorkflows, loadRecentRuns]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  if (!userId) return null;

  const selectedWorkflow = workflows.find((w) => w.id === selectedId) ?? null;

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !target.trim() || running) return;
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      const res = await authenticatedChatFetch(
        `/api/chat/plugins/custom-workflows/${encodeURIComponent(selectedId)}/run`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            target: target.trim(),
            ...(focus.trim() ? { focus: focus.trim() } : {}),
            trigger: "chat",
          }),
        }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Workflow run failed.");
      }
      setResult((await res.json()) as CustomWorkflowRunResponse);
      void loadRecentRuns();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Workflow run failed.");
    } finally {
      setRunning(false);
    }
  };

  const handleReplayRun = async (runId: string) => {
    if (replayingRunId) return;
    setReplayingRunId(runId);
    setError(null);
    try {
      const res = await authenticatedChatFetch(
        `/api/chat/plugins/workflow-runs/${encodeURIComponent(runId)}/replay`,
        { method: "POST" }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not replay workflow run.");
      }
      await loadRecentRuns();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not replay workflow run.");
    } finally {
      setReplayingRunId(null);
    }
  };

  const handleInsertIntoChat = () => {
    if (!result) return;
    const lines = [
      `Workflow "${result.workflowName}" (${result.stepsCompleted}/${result.stepsTotal} steps) for "${target.trim()}":`,
      ...result.steps.map((s, idx) => `${idx + 1}. [${s.status}] ${s.title}: ${s.summary}`),
    ];
    onInsertResult(lines.join("\n"));
    setOpen(false);
  };

  const handleInsertRecentRun = (run: RecentWorkflowRun) => {
    const stepLines = Array.isArray(run.steps)
      ? run.steps.map((s, idx) => `${idx + 1}. [${s.status}] ${s.title}: ${s.summary}`)
      : run.error
        ? [run.error]
        : [];
    const lines = [
      `Workflow "${run.workflowName}" (${run.trigger}, ${run.stepsCompleted}/${run.stepsTotal} steps) for "${run.target}":`,
      ...stepLines,
    ];
    onInsertResult(lines.join("\n"));
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative hidden sm:block">
      <button
        type="button"
        data-testid="chat-quick-workflow-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Quick-run saved custom workflows"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-7 items-center gap-1 rounded-full border-0 px-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
          open
            ? "bg-neutral-200 text-neutral-900"
            : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200"
        }`}
      >
        <Workflow size={12} strokeWidth={1.75} />
        <span>Workflows</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Quick-run custom workflow"
          className="absolute right-0 top-full mt-1.5 z-50 w-84 rounded-xl bg-[var(--surface-base,#ffffff)] p-3.5 shadow-[0_0_0_0.5px_rgba(0,0,0,0.14),0_8px_24px_rgba(0,0,0,0.12)] flex flex-col gap-2.5 text-[12px] text-neutral-800"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 rounded-full bg-neutral-100 p-0.5">
              <button
                type="button"
                data-testid="quick-workflow-tab-run"
                onClick={() => setActiveTab("run")}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium border-0 cursor-pointer transition-colors ${
                  activeTab === "run"
                    ? "bg-neutral-800 text-white"
                    : "bg-transparent text-neutral-600 hover:text-neutral-900"
                }`}
              >
                Run
              </button>
              <button
                type="button"
                data-testid="quick-workflow-tab-recent"
                onClick={() => setActiveTab("recent")}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium border-0 cursor-pointer transition-colors ${
                  activeTab === "recent"
                    ? "bg-neutral-800 text-white"
                    : "bg-transparent text-neutral-600 hover:text-neutral-900"
                }`}
              >
                <History size={10} />
                <span>Recent ({recentRuns.length})</span>
              </button>
            </div>
            <button
              type="button"
              aria-label="Close workflow launcher"
              onClick={() => setOpen(false)}
              className="flex h-6 w-6 items-center justify-center rounded-md border-0 bg-transparent text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 cursor-pointer"
            >
              <X size={13} />
            </button>
          </div>

          {activeTab === "run" ? (
            <>
              {loading ? (
                <div className="py-3 text-center text-[11.5px] text-neutral-500">
                  Loading saved workflows...
                </div>
              ) : workflows.length === 0 ? (
                <div className="flex flex-col gap-2 py-1 text-[11.5px] text-neutral-500">
                  <span>No custom workflows saved yet.</span>
                  {onOpenPlugins && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onOpenPlugins();
                      }}
                      className="inline-flex items-center gap-1 self-start rounded-full border-0 bg-neutral-700 px-3 py-1 text-[11px] font-medium text-white hover:bg-neutral-800 cursor-pointer"
                    >
                      <span>Create in Plugins</span>
                      <ArrowUpRight size={11} />
                    </button>
                  )}
                </div>
              ) : (
                <form onSubmit={(e) => void handleRun(e)} className="flex flex-col gap-2">
                  <select
                    aria-label="Select custom workflow"
                    value={selectedId}
                    onChange={(e) => {
                      setSelectedId(e.target.value);
                      setResult(null);
                    }}
                    className="h-8 w-full rounded-lg bg-neutral-100 px-2.5 text-[11.5px] text-neutral-900 border-0 outline-none"
                  >
                    {workflows.map((wf) => (
                      <option key={wf.id} value={wf.id}>
                        {wf.name} ({wf.steps.length} steps)
                      </option>
                    ))}
                  </select>
                  {selectedWorkflow?.description && (
                    <p className="m-0 text-[11px] text-neutral-500">
                      {selectedWorkflow.description}
                    </p>
                  )}
                  <input
                    type="text"
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                    placeholder="Target (e.g. topic, repo, service)"
                    className="h-8 w-full rounded-lg bg-neutral-100 px-2.5 text-[11.5px] text-neutral-900 placeholder:text-neutral-400 border-0 outline-none"
                  />
                  <input
                    type="text"
                    value={focus}
                    onChange={(e) => setFocus(e.target.value)}
                    placeholder="Optional focus"
                    className="h-8 w-full rounded-lg bg-neutral-100 px-2.5 text-[11.5px] text-neutral-900 placeholder:text-neutral-400 border-0 outline-none"
                  />
                  <button
                    type="submit"
                    disabled={running || !target.trim()}
                    className="inline-flex h-8 items-center justify-center gap-1.5 rounded-full border-0 bg-neutral-800 px-3.5 text-[11.5px] font-medium text-white hover:bg-neutral-900 disabled:opacity-50 cursor-pointer"
                  >
                    <Play size={11} />
                    <span>{running ? "Running..." : "Run workflow"}</span>
                  </button>
                </form>
              )}

              {result && (
                <div className="rounded-lg bg-neutral-50 p-2.5 flex flex-col gap-1.5 max-h-52 overflow-y-auto">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-neutral-900">
                    <span>
                      {result.stepsCompleted}/{result.stepsTotal} steps completed
                    </span>
                    <button
                      type="button"
                      onClick={handleInsertIntoChat}
                      className="rounded-full border-0 bg-neutral-800 px-2.5 py-0.5 text-[10.5px] font-medium text-white hover:bg-neutral-900 cursor-pointer"
                    >
                      Insert into chat
                    </button>
                  </div>
                  {result.steps.map((s) => (
                    <div key={s.stepId} className="text-[11px] text-neutral-600">
                      <span className="font-mono text-[10px] uppercase text-neutral-500">
                        [{s.status}]
                      </span>{" "}
                      {s.summary}
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div
              data-testid="quick-workflow-recent-runs"
              className="flex flex-col gap-2 max-h-64 overflow-y-auto"
            >
              {loadingRuns ? (
                <div className="py-3 text-center text-[11.5px] text-neutral-500">
                  Loading recent runs...
                </div>
              ) : recentRuns.length === 0 ? (
                <div className="py-3 text-center text-[11.5px] text-neutral-500">
                  No workflow runs recorded yet.
                </div>
              ) : (
                recentRuns.map((run) => (
                  <div
                    key={run.id}
                    className="rounded-lg border border-neutral-100 bg-neutral-50/70 p-2 flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate font-medium text-[11.5px] text-neutral-900">
                        {run.workflowName}
                      </span>
                      <span
                        className={`shrink-0 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium uppercase ${
                          run.status === "completed"
                            ? "bg-neutral-100 text-neutral-700"
                            : run.status === "partial"
                              ? "bg-neutral-100 text-neutral-700"
                              : "bg-rose-50 text-rose-700"
                        }`}
                      >
                        {run.status === "completed" && (
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        )}
                        {run.status === "partial" && (
                          <span className="h-1.5 w-1.5 rounded-full bg-neutral-500" />
                        )}
                        {run.status}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[10.5px] text-neutral-500">
                      <span className="truncate max-w-[165px]" title={run.target}>
                        {run.target}
                      </span>
                      <span className="rounded bg-neutral-200/70 px-1.5 py-0.2 text-[9.5px] font-mono">
                        {run.trigger}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        data-testid="quick-workflow-replay-run"
                        disabled={replayingRunId === run.id}
                        onClick={() => void handleReplayRun(run.id)}
                        className="inline-flex items-center gap-1 rounded-full border-0 bg-neutral-200/70 px-2 py-0.5 text-[10.5px] font-medium text-neutral-800 hover:bg-neutral-300/70 disabled:opacity-50 cursor-pointer"
                      >
                        <RotateCcw size={10} />
                        <span>{replayingRunId === run.id ? "Replaying..." : "Replay"}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="quick-workflow-insert-run"
                        onClick={() => handleInsertRecentRun(run)}
                        className="inline-flex items-center gap-1 rounded-full border-0 bg-neutral-800 px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-neutral-900 cursor-pointer"
                      >
                        <span>Insert output</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {error && <p className="m-0 text-[11.5px] text-rose-700">{error}</p>}
        </div>
      )}
    </div>
  );
};
