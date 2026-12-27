import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, DollarSign, Download, KeyRound } from "lucide-react";
import { authenticatedChatFetch } from "../../../app/api/chatApi";

function ToggleSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full border-0 p-0 transition-colors cursor-pointer ${
        checked ? "bg-[var(--text-strong)]" : "bg-[var(--border-weak)]"
      }`}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-[18px] w-[18px] rounded-full bg-[var(--surface-base)] shadow-xs transition-transform ${
          checked ? "translate-x-[20px]" : "translate-x-[2px]"
        }`}
      />
    </button>
  );
}

function formatUsd(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "$0.00";
  if (Math.abs(value) < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}

function formatTokens(total: number): string {
  if (total >= 1_000_000) return `${(total / 1_000_000).toFixed(1)}M`;
  if (total >= 1_000) return `${(total / 1_000).toFixed(1)}k`;
  return total.toLocaleString();
}

const PROVIDER_LABELS: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
  gemini: "Google",
  openrouter: "OpenRouter",
  groq: "Groq",
  mistral: "Mistral",
  deepseek: "DeepSeek",
  xai: "xAI",
  ollama: "Ollama",
};

function formatProvider(providerId: string): string {
  const key = providerId.toLowerCase();
  return PROVIDER_LABELS[key] ?? providerId.charAt(0).toUpperCase() + providerId.slice(1);
}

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
  dailyTrend?: Array<{
    date: string;
    runs: number;
    tokens: number;
    estimatedCostUsd: number;
  }>;
}

interface UsageBudgetPanelProps {
  userId?: string | undefined;
  onSignIn: () => void;
  onOpenConversation?: ((conversationId: string) => void) | undefined;
}

export const UsageBudgetPanel: React.FC<UsageBudgetPanelProps> = ({ userId, onSignIn }) => {
  const [days, setDays] = useState<7 | 30 | 90>(30);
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

  const handleExportCsv = async () => {
    setError(null);
    try {
      const res = await authenticatedChatFetch(`/api/chat/usage/summary?days=${days}&format=csv`);
      if (!res.ok) throw new Error("Export failed.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "sara-usage.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed.");
    }
  };

  const loadSummary = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authenticatedChatFetch(`/api/chat/usage/summary?days=${days}`);
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not load usage.");
      }
      const data = (await res.json()) as UsageSummaryResponse;
      setSummary(data);
      setBudgetDraft(String(data.budget.monthlyBudgetUsd));
      setThresholdDraft(String(data.budget.alertThresholdPct));
      setHardCapDraft(Boolean(data.budget.hardCapEnabled));
      setAutoDowngradeDraft(Boolean(data.budget.autoDowngradeEnabled));
      setFallbackModelDraft(data.budget.fallbackModelId ?? "gemma-4-31b");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load usage.");
    } finally {
      setLoading(false);
    }
  }, [userId, days]);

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
      setSaveNotice("Saved");
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update budget.");
    } finally {
      setSavingBudget(false);
    }
  };

  if (!userId) {
    return (
      <div className="mt-8 flex w-full max-w-2xl flex-col items-center justify-center py-16 text-center">
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface-inset)] text-[var(--text-weak)]">
          <KeyRound size={20} strokeWidth={1.6} />
        </div>
        <h2 className="m-0 font-serif text-[20px] font-normal text-[var(--text-strong)]">
          Sign in to view usage
        </h2>
        <button
          type="button"
          onClick={onSignIn}
          className="mt-4 cursor-pointer rounded-full border-0 bg-[var(--text-strong)] px-4 py-1.5 text-[12px] font-medium text-[var(--surface-base)] hover:opacity-90"
        >
          Sign in
        </button>
      </div>
    );
  }

  const percentUsed = Math.min(100, Math.max(0, summary?.alert.percentUsed ?? 0));
  const trendSlice = summary?.dailyTrend?.slice(-10) ?? [];
  const maxDailyCost = Math.max(0.0001, ...trendSlice.map((d) => d.estimatedCostUsd));
  const totalModelCost = Math.max(
    0.0001,
    summary?.byModel.reduce((sum, m) => sum + m.estimatedCostUsd, 0) ?? 0
  );

  return (
    <div className="mt-6 flex w-full max-w-2xl flex-col gap-6">
      {/* Toolbar: window toggle + quiet CSV export */}
      <div className="flex items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Usage window"
          className="inline-flex items-center gap-0.5 rounded-full bg-[var(--surface-inset)] p-0.5"
        >
          {([7, 30, 90] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days === d}
              onClick={() => setDays(d)}
              className={`rounded-full border-0 px-3 py-1 text-[11.5px] font-medium tabular-nums transition-colors cursor-pointer ${
                days === d
                  ? "bg-[var(--surface-base)] text-[var(--text-strong)] shadow-xs"
                  : "bg-transparent text-[var(--text-muted)] hover:text-[var(--text-strong)]"
              }`}
            >
              {d}d
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void handleExportCsv()}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border-0 bg-transparent px-2.5 text-[12px] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] cursor-pointer"
        >
          <Download size={13} />
          <span>Export CSV</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-rose-500/10 px-4 py-2.5 text-[12.5px] text-rose-700">
          {error}
        </div>
      )}

      {loading && !summary ? (
        <div className="py-12 text-center text-[13px] text-[var(--text-muted)]">Loading...</div>
      ) : summary ? (
        <>
          {summary.alert.level !== "ok" && (
            <div
              role="status"
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-[12.5px] ${
                summary.alert.level === "exceeded"
                  ? "bg-rose-500/10 text-rose-700"
                  : "bg-amber-500/10 text-amber-700"
              }`}
            >
              <AlertTriangle size={14} className="shrink-0" />
              <span>{summary.alert.message}</span>
            </div>
          )}

          {/* Unified Overview Card: Spend + Stats + Integrated Daily Chart */}
          <div className="overflow-hidden rounded-2xl border border-[var(--border-weak)] bg-[var(--surface-base)]">
            <div className="px-5 pt-5 pb-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-[12px] text-[var(--text-muted)]">Spend this month</div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-[32px] font-medium leading-none tracking-tight tabular-nums text-[var(--text-strong)]">
                      {formatUsd(summary.alert.monthlySpendUsd)}
                    </span>
                    <span className="text-[13.5px] tabular-nums text-[var(--text-muted)]">
                      of ${summary.budget.monthlyBudgetUsd.toFixed(0)}
                    </span>
                  </div>
                </div>
                <span className="rounded-full bg-[var(--surface-inset)] px-2.5 py-1 text-[11.5px] font-medium tabular-nums text-[var(--text-weak)]">
                  {summary.alert.percentUsed}% used
                </span>
              </div>

              <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-inset)]">
                <div
                  className={`h-full rounded-full transition-all ${
                    summary.alert.level === "exceeded"
                      ? "bg-rose-600"
                      : summary.alert.level === "warning"
                        ? "bg-amber-500"
                        : "bg-[var(--text-strong)]"
                  }`}
                  style={{
                    width: `${Math.max(summary.alert.monthlySpendUsd > 0 ? 3 : 0, percentUsed)}%`,
                  }}
                />
              </div>

              {/* Integrated sleek daily spend bars */}
              {trendSlice.length > 0 && (
                <div className="mt-5 pt-4 border-t border-[var(--border-weak)]">
                  <div className="mb-3 flex items-baseline justify-between text-[11px] text-[var(--text-muted)]">
                    <span>Daily activity</span>
                    <span className="tabular-nums">Peak {formatUsd(maxDailyCost)}</span>
                  </div>
                  <div className="relative flex h-[84px] items-end gap-2">
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[var(--border-weak)]"
                    />
                    {trendSlice.map((day) => {
                      const pct =
                        day.estimatedCostUsd > 0
                          ? Math.max(10, Math.round((day.estimatedCostUsd / maxDailyCost) * 100))
                          : 0;
                      return (
                        <div
                          key={day.date}
                          title={`${day.date}: ${formatUsd(day.estimatedCostUsd)}`}
                          className="group relative z-10 flex h-full flex-1 flex-col items-center justify-end gap-1.5"
                        >
                          <div className="flex w-full flex-1 items-end justify-center">
                            <div
                              className="w-full max-w-[20px] rounded-full bg-[var(--text-strong)]/80 transition-colors group-hover:bg-[var(--text-strong)]"
                              style={{ height: `${pct}%` }}
                            />
                          </div>
                          <span className="text-[10px] tabular-nums text-[var(--text-muted)]">
                            {day.date.slice(5)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 divide-x divide-[var(--border-weak)] border-t border-[var(--border-weak)] bg-[var(--surface-raised)]">
              <div className="px-5 py-3">
                <div className="text-[11px] text-[var(--text-muted)]">Tokens</div>
                <div className="mt-0.5 text-[14px] font-medium tabular-nums text-[var(--text-strong)]">
                  {formatTokens(summary.totalInputTokens + summary.totalOutputTokens)}
                </div>
              </div>
              <div className="px-5 py-3">
                <div className="text-[11px] text-[var(--text-muted)]">Runs</div>
                <div className="mt-0.5 text-[14px] font-medium tabular-nums text-[var(--text-strong)]">
                  {summary.totalRuns.toLocaleString()}
                </div>
              </div>
              <div className="px-5 py-3">
                <div className="text-[11px] text-[var(--text-muted)]">Projected</div>
                <div className="mt-0.5 text-[14px] font-medium tabular-nums text-[var(--text-strong)]">
                  {summary.forecast ? formatUsd(summary.forecast.projectedMonthEndUsd) : "—"}
                </div>
              </div>
            </div>
          </div>

          {/* By model card with subtle share indicator */}
          {summary.byModel.length > 0 && (
            <div className="flex flex-col gap-2.5">
              <h2 className="m-0 text-[13.5px] font-medium text-[var(--text-strong)]">Models</h2>
              <div className="divide-y divide-[var(--border-weak)] overflow-hidden rounded-2xl border border-[var(--border-weak)] bg-[var(--surface-base)]">
                {summary.byModel.map((row) => {
                  const sharePct = Math.round((row.estimatedCostUsd / totalModelCost) * 100);
                  return (
                    <div key={`${row.providerId}-${row.modelId}`} className="px-5 py-3.5">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="truncate text-[13.5px] font-medium text-[var(--text-strong)]">
                            {row.modelId}
                          </div>
                          <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                            {formatProvider(row.providerId)} · {row.runs} runs ·{" "}
                            {formatTokens(row.inputTokens + row.outputTokens)} tokens
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="text-[13.5px] font-medium tabular-nums text-[var(--text-strong)]">
                            {formatUsd(row.estimatedCostUsd)}
                          </div>
                          <div className="text-[11px] tabular-nums text-[var(--text-muted)]">
                            {sharePct}%
                          </div>
                        </div>
                      </div>
                      <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-[var(--surface-inset)]">
                        <div
                          className="h-full rounded-full bg-[var(--text-strong)]/70"
                          style={{ width: `${Math.max(2, sharePct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Budget limits card */}
          <form onSubmit={(e) => void handleSaveBudget(e)} className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="m-0 text-[13.5px] font-medium text-[var(--text-strong)]">Budget</h2>
              <div className="flex items-center gap-2.5">
                {saveNotice && (
                  <span className="text-[12px] text-[var(--text-muted)]">{saveNotice}</span>
                )}
                <button
                  type="submit"
                  disabled={savingBudget}
                  className="h-7 rounded-full border-0 bg-[var(--text-strong)] px-3.5 text-[11.5px] font-medium text-[var(--surface-base)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {savingBudget ? "Saving..." : "Save"}
                </button>
              </div>
            </div>

            <div className="divide-y divide-[var(--border-weak)] overflow-hidden rounded-2xl border border-[var(--border-weak)] bg-[var(--surface-base)]">
              <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                <div>
                  <label
                    htmlFor="monthly-budget-usd"
                    className="block text-[13.5px] text-[var(--text-strong)]"
                  >
                    Monthly limit
                  </label>
                  <span className="text-[11.5px] text-[var(--text-muted)]">
                    Target spend per calendar month
                  </span>
                </div>
                <div className="relative flex items-center">
                  <DollarSign size={13} className="absolute left-2.5 text-[var(--text-muted)]" />
                  <input
                    id="monthly-budget-usd"
                    type="number"
                    min={1}
                    max={100000}
                    step="1"
                    value={budgetDraft}
                    onChange={(e) => setBudgetDraft(e.target.value)}
                    className="h-8 w-24 rounded-lg border-0 bg-[var(--surface-inset)] pl-7 pr-2.5 text-[12.5px] tabular-nums text-[var(--text-strong)] outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                <div>
                  <div className="text-[13.5px] text-[var(--text-strong)]">Hard cap</div>
                  <div className="text-[11.5px] text-[var(--text-muted)]">
                    Pause paid models at 100% of limit
                  </div>
                </div>
                <ToggleSwitch
                  checked={hardCapDraft}
                  onChange={() => setHardCapDraft((prev) => !prev)}
                  label="Stop paid models at 100% of the budget"
                />
              </div>

              <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                <div>
                  <div className="text-[13.5px] text-[var(--text-strong)]">Auto-downgrade</div>
                  <div className="text-[11.5px] text-[var(--text-muted)]">
                    Switch to economy model at {thresholdDraft}%
                  </div>
                </div>
                <ToggleSwitch
                  checked={autoDowngradeDraft}
                  onChange={() => setAutoDowngradeDraft((prev) => !prev)}
                  label="Auto-downgrade paid calls at alert threshold"
                />
              </div>
            </div>
          </form>
        </>
      ) : null}
    </div>
  );
};
