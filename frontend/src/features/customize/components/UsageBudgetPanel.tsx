import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  DollarSign,
  Download,
  ExternalLink,
  KeyRound,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { authenticatedChatFetch } from "../../../app/api/chatApi";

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
  id?: string;
  size?: "sm" | "md";
  variant?: "pill" | "field";
  align?: "left" | "right";
  disabled?: boolean;
  className?: string;
}

function DropdownSelect<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  dataTestId,
  id,
  size = "md",
  variant = "pill",
  align = "right",
  disabled = false,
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

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  const heightCls =
    size === "sm"
      ? "h-7 px-2.5 text-[11px]"
      : variant === "field"
        ? "h-9 px-3 text-[12px]"
        : "h-8 px-3 text-[11px]";
  const radiusCls = variant === "field" ? "rounded-xl" : "rounded-full";

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        id={id}
        type="button"
        data-testid={dataTestId}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex ${heightCls} ${radiusCls} items-center justify-between gap-2 border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#f7f7f8)] font-medium text-[var(--text-strong,#171717)] transition-colors hover:bg-[var(--surface-inset,#efefef)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400/50 cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${variant === "field" ? "font-mono" : ""}`}
      >
        <span>{selected?.label ?? value}</span>
        <ChevronDown
          size={13}
          strokeWidth={1.75}
          className={`text-[var(--text-muted,#737373)] transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute top-[calc(100%+6px)] z-50 min-w-[168px] rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] p-1 shadow-[0_8px_28px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.06)] ${align === "right" ? "right-0" : "left-0"}`}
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

const SOURCE_OPTIONS: ReadonlyArray<DropdownOption<"" | "chat" | "scheduled" | "plugin">> = [
  { value: "", label: "All sources" },
  { value: "chat", label: "Chat" },
  { value: "scheduled", label: "Scheduled" },
  { value: "plugin", label: "Plugin" },
];

const FALLBACK_MODEL_OPTIONS: ReadonlyArray<DropdownOption<string>> = [
  { value: "gemma-4-31b", label: "gemma-4-31b (Free)" },
  { value: "gemini-3.1-flash-lite", label: "gemini-3.1-flash-lite (Economy)" },
  { value: "gpt-5.4-mini", label: "gpt-5.4-mini (Economy)" },
  { value: "claude-haiku-4-5", label: "claude-haiku-4-5 (Economy)" },
  { value: "ollama-local", label: "ollama-local (Local Free)" },
];

const PRUNE_WINDOW_OPTIONS: ReadonlyArray<DropdownOption<"90" | "30" | "0">> = [
  { value: "90", label: "Older than 90 days" },
  { value: "30", label: "Older than 30 days" },
  { value: "0", label: "All usage events" },
];

const CONV_SORT_OPTIONS: ReadonlyArray<DropdownOption<"cost" | "runs" | "recent">> = [
  { value: "cost", label: "Sort: Cost" },
  { value: "runs", label: "Sort: Runs" },
  { value: "recent", label: "Sort: Recent" },
];

interface UsageSummaryResponse {
  windowDays: number;
  totalRuns: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  budget: {
    monthlyBudgetUsd: number;
    alertThresholdPct: number;
    hardCapEnabled?: boolean;
    autoDowngradeEnabled?: boolean;
    fallbackModelId?: string | null;
    updatedAt: number;
  };
  alert: {
    level: "ok" | "warning" | "exceeded";
    percentUsed: number;
    monthlySpendUsd: number;
    monthlyBudgetUsd: number;
    remainingUsd: number;
    message: string;
  };
  forecast?: {
    dailyBurnRateUsd: number;
    projectedMonthEndUsd: number;
    projectedPercentOfBudget: number;
    willExceedBudget: boolean;
    daysElapsedInMonth: number;
    daysInMonth: number;
    daysRemainingInMonth: number;
  };
  byModel: Array<{
    modelId: string;
    providerId: string;
    runs: number;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
  }>;
  bySource: Array<{
    source: "chat" | "scheduled" | "plugin";
    runs: number;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
  }>;
  byConversation?: Array<{
    conversationId: string;
    title: string | null;
    runs: number;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
    lastRunAt: number;
  }>;
  dailyTrend?: Array<{
    date: string;
    runs: number;
    tokens: number;
    estimatedCostUsd: number;
  }>;
  spendSpikes?: Array<{
    date: string;
    estimatedCostUsd: number;
    averageDailyUsd: number;
    multiplier: number;
  }>;
}

interface UsageBudgetPanelProps {
  userId?: string | undefined;
  onSignIn: () => void;
  onOpenConversation?: ((conversationId: string) => void) | undefined;
}

export const UsageBudgetPanel: React.FC<UsageBudgetPanelProps> = ({
  userId,
  onSignIn,
  onOpenConversation,
}) => {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [providerFilter, setProviderFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState<"" | "chat" | "scheduled" | "plugin">("");
  const [knownProviders, setKnownProviders] = useState<string[]>([]);
  const [convSearch, setConvSearch] = useState("");
  const [convSort, setConvSort] = useState<"cost" | "runs" | "recent">("cost");
  const [summary, setSummary] = useState<UsageSummaryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [budgetDraft, setBudgetDraft] = useState("25");
  const [thresholdDraft, setThresholdDraft] = useState("80");
  const [hardCapDraft, setHardCapDraft] = useState(false);
  const [autoDowngradeDraft, setAutoDowngradeDraft] = useState(false);
  const [fallbackModelDraft, setFallbackModelDraft] = useState("gemma-4-31b");
  const [savingBudget, setSavingBudget] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [pruneDays, setPruneDays] = useState<90 | 30 | 0>(90);
  const [confirmPrune, setConfirmPrune] = useState(false);
  const [pruning, setPruning] = useState(false);

  const handleExport = async (format: "json" | "markdown") => {
    setError(null);
    try {
      const res = await authenticatedChatFetch(`/api/chat/data/export?format=${format}`);
      if (!res.ok) throw new Error("Export failed.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download =
        format === "markdown" ? "sara-workspace-backup.md" : "sara-workspace-backup.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed.");
    }
  };

  const handleExportLedger = async (format: "csv" | "json") => {
    setError(null);
    try {
      const providerQs = providerFilter ? `&provider=${encodeURIComponent(providerFilter)}` : "";
      const sourceQs = sourceFilter ? `&source=${encodeURIComponent(sourceFilter)}` : "";
      const urlPath =
        format === "csv"
          ? `/api/chat/usage/summary?days=${days}${providerQs}${sourceQs}&format=csv`
          : `/api/chat/usage/summary?days=${days}${providerQs}${sourceQs}&scope=events&download=1`;
      const res = await authenticatedChatFetch(urlPath);
      if (!res.ok) throw new Error("Ledger export failed.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = format === "csv" ? "sara-byok-usage-ledger.csv" : "sara-byok-usage-ledger.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ledger export failed.");
    }
  };

  const loadSummary = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const providerQs = providerFilter ? `&provider=${encodeURIComponent(providerFilter)}` : "";
      const sourceQs = sourceFilter ? `&source=${encodeURIComponent(sourceFilter)}` : "";
      const res = await authenticatedChatFetch(
        `/api/chat/usage/summary?days=${days}${providerQs}${sourceQs}`
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not load usage analytics.");
      }
      const data = (await res.json()) as UsageSummaryResponse;
      setSummary(data);
      if (!providerFilter && Array.isArray(data.byModel)) {
        const providers = [
          ...new Set(data.byModel.map((m) => m.providerId).filter(Boolean)),
        ].sort();
        setKnownProviders(providers);
      }
      setBudgetDraft(String(data.budget.monthlyBudgetUsd));
      setThresholdDraft(String(data.budget.alertThresholdPct));
      setHardCapDraft(Boolean(data.budget.hardCapEnabled));
      setAutoDowngradeDraft(Boolean(data.budget.autoDowngradeEnabled));
      setFallbackModelDraft(data.budget.fallbackModelId ?? "gemma-4-31b");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load usage analytics.");
    } finally {
      setLoading(false);
    }
  }, [userId, days, providerFilter, sourceFilter]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBudget(true);
    setSaveNotice(null);
    setError(null);
    try {
      const res = await authenticatedChatFetch("/api/chat/usage/budget", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          monthlyBudgetUsd: Number(budgetDraft),
          alertThresholdPct: Number(thresholdDraft),
          hardCapEnabled: hardCapDraft,
          autoDowngradeEnabled: autoDowngradeDraft,
          fallbackModelId: fallbackModelDraft.trim() || null,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not update budget.");
      }
      setSaveNotice(
        "Spend budget, alert threshold, hard-cap, and auto-downgrade settings updated."
      );
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update budget.");
    } finally {
      setSavingBudget(false);
    }
  };

  const handlePruneUsage = async () => {
    setPruning(true);
    setSaveNotice(null);
    setError(null);
    try {
      const res = await authenticatedChatFetch(
        `/api/chat/usage/events?olderThanDays=${pruneDays}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not prune usage events.");
      }
      const data = (await res.json()) as { deletedCount?: number };
      const deleted = data.deletedCount ?? 0;
      setConfirmPrune(false);
      setSaveNotice(`Pruned ${deleted} usage ledger event${deleted === 1 ? "" : "s"}.`);
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not prune usage events.");
    } finally {
      setPruning(false);
    }
  };

  if (!userId) {
    return (
      <div className="mx-auto mt-8 flex w-full max-w-7xl flex-col items-center justify-center rounded-3xl bg-neutral-50/60 p-10 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-neutral-100 text-neutral-600">
          <KeyRound size={22} />
        </div>
        <h2 className="font-serif text-[20px] font-normal text-neutral-900">
          Sign in to view BYOK usage & budgets
        </h2>
        <p className="mt-1 max-w-md text-[13px] text-neutral-500">
          Track estimated token spend across models and scheduled runs, and configure monthly spend
          alerts.
        </p>
        <button
          type="button"
          onClick={onSignIn}
          className="mt-5 cursor-pointer rounded-full border-0 bg-neutral-700 px-4 py-1.5 text-[11.5px] font-medium text-white hover:bg-neutral-800"
        >
          Sign in
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto mt-8 flex w-full max-w-7xl flex-col gap-5">
      {/* Window selector & export controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[13.5px] font-medium text-neutral-900">
          <BarChart3 size={16} className="text-neutral-600" />
          <span>BYOK Spend & Token Analytics</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExportLedger("csv")}
            className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-neutral-700 px-3 text-[11px] font-medium text-white hover:bg-neutral-800 cursor-pointer"
          >
            <Download size={12} />
            <span>Ledger CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportLedger("json")}
            className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-neutral-100 px-3 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200 cursor-pointer"
          >
            <Download size={12} />
            <span>Ledger JSON</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExport("json")}
            className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-neutral-100 px-3 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200 cursor-pointer"
          >
            <Download size={12} />
            <span>Backup JSON</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExport("markdown")}
            className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-neutral-100 px-3 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200 cursor-pointer"
          >
            <Download size={12} />
            <span>Backup MD</span>
          </button>
          <DropdownSelect
            ariaLabel="Filter usage by source"
            dataTestId="usage-source-filter"
            value={sourceFilter}
            options={SOURCE_OPTIONS}
            onChange={setSourceFilter}
            align="right"
          />
          {knownProviders.length > 0 && (
            <DropdownSelect
              ariaLabel="Filter usage by provider"
              dataTestId="usage-provider-filter"
              value={providerFilter}
              options={[
                { value: "", label: "All providers" },
                ...knownProviders.map((provider) => ({ value: provider, label: provider })),
              ]}
              onChange={setProviderFilter}
              align="right"
            />
          )}
          <div className="inline-flex items-center gap-1 rounded-full bg-neutral-100 p-0.5">
            {([7, 30, 90] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`rounded-full px-3 py-1 text-[11px] font-medium cursor-pointer border-0 ${
                  days === d
                    ? "bg-neutral-700 text-white"
                    : "text-neutral-600 hover:text-neutral-900"
                }`}
              >
                Last {d}d
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200/60 bg-rose-50/60 px-4 py-2.5 text-[12.5px] text-rose-700"
        >
          {error}
        </div>
      )}

      {loading && !summary ? (
        <div className="rounded-2xl bg-neutral-50/70 p-8 text-center text-[12.5px] text-neutral-500">
          Loading usage analytics...
        </div>
      ) : summary ? (
        <>
          {/* Spend Alert Banner */}
          <div
            role="status"
            className={`flex items-center gap-2.5 rounded-2xl px-4 py-3 text-[12.5px] ${
              summary.alert.level === "exceeded"
                ? "bg-rose-50/80 text-rose-800 border border-rose-200/60"
                : summary.alert.level === "warning"
                  ? "bg-neutral-50 text-neutral-900 border border-neutral-300/80"
                  : "bg-neutral-50/80 text-neutral-800 border border-neutral-200/70"
            }`}
          >
            {summary.alert.level === "ok" ? (
              <CheckCircle2 size={16} className="shrink-0" />
            ) : (
              <AlertTriangle size={16} className="shrink-0" />
            )}
            <span>{summary.alert.message}</span>
          </div>

          {/* KPI Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl bg-white p-4">
              <div className="text-[11px] font-medium text-neutral-500">Month-to-date spend</div>
              <div className="mt-1 text-[22px] font-semibold tabular-nums text-neutral-900">
                ${summary.alert.monthlySpendUsd.toFixed(4)}
              </div>
              <div className="mt-0.5 text-[11px] text-neutral-400">
                {summary.alert.percentUsed}% of ${summary.budget.monthlyBudgetUsd.toFixed(2)} budget
              </div>
            </div>
            {summary.forecast && (
              <div
                data-testid="usage-burn-forecast-card"
                className={`rounded-2xl p-4 ${
                  summary.forecast.willExceedBudget
                    ? "bg-neutral-50/90 border border-neutral-300/80"
                    : "bg-white"
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-medium text-neutral-500">
                  <span>Projected month-end</span>
                  <TrendingUp
                    size={13}
                    className={
                      summary.forecast.willExceedBudget ? "text-neutral-700" : "text-neutral-400"
                    }
                  />
                </div>
                <div className="mt-1 text-[22px] font-semibold tabular-nums text-neutral-900">
                  ${summary.forecast.projectedMonthEndUsd.toFixed(2)}
                </div>
                <div className="mt-0.5 text-[11px] text-neutral-500">
                  {summary.forecast.projectedPercentOfBudget}% of budget · $
                  {summary.forecast.dailyBurnRateUsd.toFixed(4)}/d ·{" "}
                  {summary.forecast.daysRemainingInMonth}d left
                </div>
              </div>
            )}
            <div className="rounded-2xl bg-white p-4">
              <div className="text-[11px] font-medium text-neutral-500">
                Total tokens ({summary.windowDays}d)
              </div>
              <div className="mt-1 text-[22px] font-semibold tabular-nums text-neutral-900">
                {(summary.totalInputTokens + summary.totalOutputTokens).toLocaleString()}
              </div>
              <div className="mt-0.5 text-[11px] text-neutral-400">
                {summary.totalInputTokens.toLocaleString()} in ·{" "}
                {summary.totalOutputTokens.toLocaleString()} out
              </div>
            </div>
            <div className="rounded-2xl bg-white p-4">
              <div className="text-[11px] font-medium text-neutral-500">
                Tracked runs ({summary.windowDays}d)
              </div>
              <div className="mt-1 text-[22px] font-semibold tabular-nums text-neutral-900">
                {summary.totalRuns.toLocaleString()}
              </div>
              <div className="mt-0.5 text-[11px] text-neutral-400">
                {summary.bySource.map((s) => `${s.source}: ${s.runs}`).join(" · ") || "No runs yet"}
              </div>
            </div>
          </div>

          {/* Budget & Alert Controls */}
          <form
            onSubmit={(e) => void handleSaveBudget(e)}
            className="rounded-2xl bg-white p-4 sm:p-5 flex flex-wrap items-end gap-4"
          >
            <div className="flex flex-col gap-1">
              <label
                htmlFor="monthly-budget-usd"
                className="text-[11.5px] font-medium text-neutral-700"
              >
                Monthly BYOK budget (USD)
              </label>
              <div className="relative flex items-center">
                <DollarSign size={13} className="absolute left-2.5 text-neutral-400" />
                <input
                  id="monthly-budget-usd"
                  type="number"
                  min={1}
                  max={100000}
                  step="1"
                  value={budgetDraft}
                  onChange={(e) => setBudgetDraft(e.target.value)}
                  className="h-9 w-36 rounded-xl bg-neutral-100 pl-7 pr-3 text-[12.5px] font-mono text-neutral-900 outline-none border-0"
                />
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <label
                htmlFor="alert-threshold-pct"
                className="text-[11.5px] font-medium text-neutral-700"
              >
                Warning alert threshold (%)
              </label>
              <input
                id="alert-threshold-pct"
                type="number"
                min={10}
                max={100}
                step="5"
                value={thresholdDraft}
                onChange={(e) => setThresholdDraft(e.target.value)}
                className="h-9 w-28 rounded-xl bg-neutral-100 px-3 text-[12.5px] font-mono text-neutral-900 outline-none border-0"
              />
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={hardCapDraft}
              onClick={() => setHardCapDraft((prev) => !prev)}
              className="inline-flex h-9 items-center gap-2.5 border-0 bg-transparent px-1 text-[12px] text-[var(--text-weak,#525252)] cursor-pointer select-none"
            >
              <span
                aria-hidden="true"
                className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full transition-colors ${
                  hardCapDraft
                    ? "bg-[var(--text-strong,#171717)]"
                    : "bg-[var(--border-weak,rgba(0,0,0,0.16))]"
                }`}
              >
                <span
                  className={`inline-block h-[14px] w-[14px] rounded-full bg-[var(--surface-base,#ffffff)] shadow-xs transition-transform ${
                    hardCapDraft ? "translate-x-[16px]" : "translate-x-[2px]"
                  }`}
                />
              </span>
              <span>Hard cap paid BYOK calls at 100%</span>
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={autoDowngradeDraft}
              onClick={() => setAutoDowngradeDraft((prev) => !prev)}
              className="inline-flex h-9 items-center gap-2.5 border-0 bg-transparent px-1 text-[12px] text-[var(--text-weak,#525252)] cursor-pointer select-none"
            >
              <span
                aria-hidden="true"
                className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full transition-colors ${
                  autoDowngradeDraft
                    ? "bg-[var(--text-strong,#171717)]"
                    : "bg-[var(--border-weak,rgba(0,0,0,0.16))]"
                }`}
              >
                <span
                  className={`inline-block h-[14px] w-[14px] rounded-full bg-[var(--surface-base,#ffffff)] shadow-xs transition-transform ${
                    autoDowngradeDraft ? "translate-x-[16px]" : "translate-x-[2px]"
                  }`}
                />
              </span>
              <span>Auto-downgrade paid calls at alert threshold</span>
            </button>
            <div className="flex flex-col gap-1">
              <label
                htmlFor="fallback-model-id"
                className="text-[11.5px] font-medium text-neutral-700"
              >
                Fallback model
              </label>
              <DropdownSelect
                id="fallback-model-id"
                ariaLabel="Fallback model"
                value={fallbackModelDraft}
                options={FALLBACK_MODEL_OPTIONS}
                onChange={setFallbackModelDraft}
                disabled={!autoDowngradeDraft}
                variant="field"
                align="left"
              />
            </div>
            <button
              type="submit"
              disabled={savingBudget}
              className="h-9 rounded-full border-0 bg-neutral-700 px-4 text-[12px] font-medium text-white hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
            >
              {savingBudget ? "Saving..." : "Save budget"}
            </button>
            {saveNotice && <span className="text-[12px] text-neutral-600">{saveNotice}</span>}
          </form>

          {/* Usage Ledger Retention Pruning */}
          <div className="rounded-2xl bg-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="m-0 text-[13px] font-medium text-neutral-900">
                Usage ledger retention
              </h3>
              <p className="m-0 mt-0.5 text-[11.5px] text-neutral-500">
                Prune older BYOK usage records to keep analytics focused on recent spend.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <DropdownSelect
                ariaLabel="Usage ledger retention window"
                dataTestId="usage-prune-window"
                value={String(pruneDays) as "90" | "30" | "0"}
                options={PRUNE_WINDOW_OPTIONS}
                onChange={(val) => {
                  setPruneDays(Number(val) as 90 | 30 | 0);
                  setConfirmPrune(false);
                }}
                variant="pill"
                align="right"
              />
              {!confirmPrune ? (
                <button
                  type="button"
                  data-testid="usage-prune-trigger"
                  onClick={() => setConfirmPrune(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border-0 bg-neutral-100 px-3 text-[11.5px] font-medium text-neutral-700 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                >
                  <Trash2 size={12} />
                  <span>Prune ledger</span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="usage-prune-confirm"
                    disabled={pruning}
                    onClick={() => void handlePruneUsage()}
                    className="inline-flex h-8 items-center gap-1 rounded-full border-0 bg-rose-50 px-3 text-[11.5px] font-medium text-rose-800 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                  >
                    <span>{pruning ? "Pruning..." : "Confirm prune"}</span>
                  </button>
                  <button
                    type="button"
                    disabled={pruning}
                    onClick={() => setConfirmPrune(false)}
                    className="inline-flex h-8 items-center rounded-full border-0 bg-neutral-100 px-3 text-[11.5px] font-medium text-neutral-600 hover:bg-neutral-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Daily Spend Spike Alert */}
          {summary.spendSpikes && summary.spendSpikes.length > 0 && (
            <div
              role="status"
              data-testid="usage-spend-spikes"
              className="rounded-2xl border border-neutral-200/70 bg-neutral-50/80 px-4 py-3 text-[12px] text-neutral-800 space-y-1.5 tabular-nums"
            >
              <div className="flex items-center gap-1.5 font-medium text-neutral-900">
                <AlertTriangle size={14} className="shrink-0 text-neutral-500" />
                <span>
                  {summary.spendSpikes.length} daily spend spike
                  {summary.spendSpikes.length === 1 ? "" : "s"} detected (&ge;2&times; active daily
                  avg)
                </span>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px]">
                {summary.spendSpikes.slice(0, 5).map((spike) => (
                  <span
                    key={spike.date}
                    className="rounded-full border border-neutral-200/60 bg-white px-2.5 py-0.5 tabular-nums text-neutral-700"
                  >
                    {spike.date}: ${spike.estimatedCostUsd.toFixed(4)} ({spike.multiplier}&times;
                    avg)
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Spend by Source Breakdown */}
          {summary.bySource.length > 0 && (
            <div
              data-testid="usage-by-source-card"
              className="rounded-2xl bg-white p-4 sm:p-5 space-y-3"
            >
              <h3 className="m-0 text-[13px] font-medium text-neutral-900">
                Spend by source ({summary.windowDays}d)
                {providerFilter ? ` · ${providerFilter}` : ""}
              </h3>
              <div className="space-y-2.5">
                {(() => {
                  const totalSourceCost = summary.bySource.reduce(
                    (sum, s) => sum + s.estimatedCostUsd,
                    0
                  );
                  const totalSourceRuns = Math.max(
                    1,
                    summary.bySource.reduce((sum, s) => sum + s.runs, 0)
                  );
                  const barColors: Record<string, string> = {
                    chat: "bg-neutral-800",
                    scheduled: "bg-neutral-500",
                    plugin: "bg-neutral-400",
                  };
                  return summary.bySource.map((item) => {
                    const sharePct =
                      totalSourceCost > 0
                        ? Math.round((item.estimatedCostUsd / totalSourceCost) * 1000) / 10
                        : Math.round((item.runs / totalSourceRuns) * 1000) / 10;
                    return (
                      <div key={item.source} className="space-y-1">
                        <div className="flex items-center justify-between text-[12px]">
                          <span className="font-medium capitalize text-neutral-800">
                            {item.source}
                          </span>
                          <span className="tabular-nums text-neutral-600">
                            {item.runs.toLocaleString()} runs · {sharePct.toFixed(1)}% · $
                            {item.estimatedCostUsd.toFixed(4)}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100">
                          <div
                            className={`h-full rounded-full ${barColors[item.source] ?? "bg-neutral-600"}`}
                            style={{ width: `${Math.min(100, Math.max(2, sharePct))}%` }}
                          />
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          )}

          {/* Breakdown by Model */}
          <div className="rounded-2xl bg-white p-4 sm:p-5 overflow-x-auto">
            <h3 className="m-0 mb-3 text-[13px] font-medium text-neutral-900">
              Usage by model ({summary.windowDays}d)
            </h3>
            {summary.byModel.length === 0 ? (
              <p className="m-0 text-[12.5px] text-neutral-500">
                No model runs recorded in this window yet.
              </p>
            ) : (
              <table className="w-full text-left text-[12px] border-collapse">
                <thead>
                  <tr className="border-b border-neutral-100 text-neutral-400">
                    <th className="py-2 pr-4 font-medium">Model</th>
                    <th className="py-2 pr-4 font-medium">Provider</th>
                    <th className="py-2 pr-4 font-medium">Runs</th>
                    <th className="py-2 pr-4 font-medium">Tokens</th>
                    <th className="py-2 font-medium text-right">Est. Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.byModel.map((row) => (
                    <tr
                      key={`${row.providerId}-${row.modelId}`}
                      className="border-b border-neutral-50"
                    >
                      <td className="py-2 pr-4 font-mono text-neutral-800">{row.modelId}</td>
                      <td className="py-2 pr-4 text-neutral-600">{row.providerId}</td>
                      <td className="py-2 pr-4 tabular-nums text-neutral-600">{row.runs}</td>
                      <td className="py-2 pr-4 font-mono text-neutral-600">
                        {(row.inputTokens + row.outputTokens).toLocaleString()}
                      </td>
                      <td className="py-2 text-right font-mono text-neutral-900">
                        ${row.estimatedCostUsd.toFixed(4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Daily Spend Trend */}
          {summary.dailyTrend && summary.dailyTrend.length > 0 && (
            <div className="rounded-2xl bg-white p-4 sm:p-5">
              <h3 className="m-0 mb-3 text-[13px] font-medium text-neutral-900">
                Daily spend trend ({summary.windowDays}d)
              </h3>
              <div className="flex flex-col gap-2">
                {(() => {
                  const maxCost = Math.max(
                    0.0001,
                    ...summary.dailyTrend.map((d) => d.estimatedCostUsd)
                  );
                  return summary.dailyTrend.slice(-14).map((day) => {
                    const pct = Math.max(4, Math.round((day.estimatedCostUsd / maxCost) * 100));
                    return (
                      <div
                        key={day.date}
                        className="grid grid-cols-[88px_minmax(0,1fr)_90px] items-center gap-3 text-[11.5px]"
                      >
                        <span className="font-mono text-neutral-500">{day.date}</span>
                        <div className="h-2.5 w-full rounded-full bg-neutral-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-neutral-700"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="text-right font-mono text-neutral-800">
                          ${day.estimatedCostUsd.toFixed(4)}
                        </span>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          )}

          {/* Top Conversations by Cost */}
          {summary.byConversation &&
            summary.byConversation.length > 0 &&
            (() => {
              const q = convSearch.trim().toLowerCase();
              const filteredConvs = summary.byConversation
                .filter((c) => {
                  if (!q) return true;
                  return (
                    (c.title ?? "").toLowerCase().includes(q) ||
                    c.conversationId.toLowerCase().includes(q)
                  );
                })
                .sort((a, b) => {
                  if (convSort === "runs") return b.runs - a.runs;
                  if (convSort === "recent") return b.lastRunAt - a.lastRunAt;
                  return b.estimatedCostUsd - a.estimatedCostUsd;
                });
              const exportConvCsv = () => {
                const esc = (v: unknown) => {
                  const s = String(v ?? "");
                  return /[,"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
                };
                const header =
                  "conversationId,title,runs,inputTokens,outputTokens,estimatedCostUsd,sharePct";
                const rows = filteredConvs.map((c) => {
                  const share =
                    summary.totalCostUsd > 0
                      ? Math.round((c.estimatedCostUsd / summary.totalCostUsd) * 1000) / 10
                      : 0;
                  return [
                    c.conversationId,
                    c.title ?? "",
                    c.runs,
                    c.inputTokens,
                    c.outputTokens,
                    c.estimatedCostUsd,
                    share,
                  ]
                    .map(esc)
                    .join(",");
                });
                const blob = new Blob([[header, ...rows].join("\n")], {
                  type: "text/csv;charset=utf-8",
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = "sara-top-conversations-usage.csv";
                a.click();
                URL.revokeObjectURL(url);
              };
              return (
                <div className="rounded-2xl bg-white p-4 sm:p-5 overflow-x-auto">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="m-0 text-[13px] font-medium text-neutral-900">
                      Top conversations by spend ({summary.windowDays}d)
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type="search"
                        data-testid="usage-conv-search"
                        aria-label="Search conversations"
                        value={convSearch}
                        onChange={(e) => setConvSearch(e.target.value)}
                        placeholder="Search conversations..."
                        className="h-7 w-40 rounded-full bg-neutral-100 px-3 text-[11px] text-neutral-800 placeholder:text-neutral-400 border-0 outline-none"
                      />
                      <DropdownSelect
                        ariaLabel="Sort conversations"
                        dataTestId="usage-conv-sort"
                        value={convSort}
                        options={CONV_SORT_OPTIONS}
                        onChange={setConvSort}
                        size="sm"
                        align="right"
                      />
                      <button
                        type="button"
                        data-testid="usage-export-conversations-csv"
                        onClick={exportConvCsv}
                        className="inline-flex h-7 items-center gap-1 rounded-full border-0 bg-neutral-100 px-2.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200 cursor-pointer"
                      >
                        <Download size={11} />
                        <span>CSV</span>
                      </button>
                    </div>
                  </div>
                  <table className="w-full text-left text-[12px] border-collapse">
                    <thead>
                      <tr className="border-b border-neutral-100 text-neutral-400">
                        <th className="py-2 pr-4 font-medium">Conversation</th>
                        <th className="py-2 pr-4 font-medium">Runs</th>
                        <th className="py-2 pr-4 font-medium">Tokens</th>
                        <th className="py-2 pr-4 font-medium text-right">Share</th>
                        <th className="py-2 font-medium text-right">Est. Cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredConvs.slice(0, 15).map((conv) => {
                        const sharePct =
                          summary.totalCostUsd > 0
                            ? Math.round((conv.estimatedCostUsd / summary.totalCostUsd) * 1000) / 10
                            : 0;
                        return (
                          <tr key={conv.conversationId} className="border-b border-neutral-50">
                            <td className="py-2 pr-4 text-neutral-800">
                              {onOpenConversation ? (
                                <button
                                  type="button"
                                  data-testid="usage-open-conversation"
                                  onClick={() => onOpenConversation(conv.conversationId)}
                                  className="inline-flex items-center gap-1.5 border-0 bg-transparent p-0 text-left text-[12px] text-neutral-800 hover:text-neutral-950 hover:underline cursor-pointer"
                                >
                                  <span>{conv.title || conv.conversationId}</span>
                                  <ExternalLink size={11} className="shrink-0 text-neutral-400" />
                                </button>
                              ) : (
                                conv.title || conv.conversationId
                              )}
                            </td>
                            <td className="py-2 pr-4 tabular-nums text-neutral-600">{conv.runs}</td>
                            <td className="py-2 pr-4 font-mono text-neutral-600">
                              {(conv.inputTokens + conv.outputTokens).toLocaleString()}
                            </td>
                            <td className="py-2 pr-4 text-right tabular-nums text-neutral-500">
                              {sharePct.toFixed(1)}%
                            </td>
                            <td className="py-2 text-right font-mono text-neutral-900">
                              ${conv.estimatedCostUsd.toFixed(4)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })()}
        </>
      ) : null}
    </div>
  );
};
