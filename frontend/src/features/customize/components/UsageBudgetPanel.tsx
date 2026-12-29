import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  Download,
  IndianRupee,
  KeyRound,
  ShieldAlert,
  TrendingDown,
} from "lucide-react";
import { authenticatedChatFetch } from "../../../app/api/chatApi";
import { InkSwitch } from "./InkSwitch";

// Matches Sara's reference USD -> INR estimate rate in preSendCostEstimator.ts (never billed by Sara).
const USD_TO_INR_RATE = 85;
const MIN_BUDGET_INR = USD_TO_INR_RATE;
const MAX_BUDGET_INR = 100_000 * USD_TO_INR_RATE;

function formatInrFromUsd(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return "₹0";
  const inr = usd * USD_TO_INR_RATE;
  if (inr < 0.05) return "<₹0.05";
  if (inr < 100) return `₹${inr.toFixed(2)}`;
  return `₹${Math.round(inr).toLocaleString("en-IN")}`;
}

function usdToInrInput(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return String(MIN_BUDGET_INR);
  return String(Math.round(usd * USD_TO_INR_RATE));
}

function formatTokens(total: number): string {
  if (total >= 1_000_000) return `${(total / 1_000_000).toFixed(1)}M`;
  if (total >= 1_000) return `${(total / 1_000).toFixed(1)}k`;
  return total.toLocaleString();
}

function formatRuns(count: number): string {
  return `${count.toLocaleString()} ${count === 1 ? "run" : "runs"}`;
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

const CARD =
  "divide-y divide-[color-mix(in_srgb,var(--border-weak)_45%,transparent)] overflow-hidden rounded-2xl border-0 bg-[var(--surface-raised)]";
const CARD_ROW = "flex items-center justify-between gap-4 px-4 py-3";
const SECTION_TITLE = "m-0 px-1 text-[11.5px] font-medium tracking-wide text-[var(--text-muted)]";
const ROW_TITLE = "text-[13.5px] font-medium leading-snug text-[var(--text-strong)]";
const ROW_NOTE = "m-0 mt-0.5 text-[12px] leading-snug text-[var(--text-muted)]";
const ROW_ICON = "mt-[3px] h-[15px] w-[15px] shrink-0 text-[var(--text-muted)]";
const DANGER_TEXT = "text-rose-600 [[data-color-scheme='dark']_&]:text-rose-400";
const WARN_TEXT = "text-amber-700 [[data-color-scheme='dark']_&]:text-amber-400";

export interface UsageSummaryResponse {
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

export interface UsageBudgetPanelProps {
  userId?: string | undefined;
  onSignIn: () => void;
  onOpenConversation?: ((conversationId: string) => void) | undefined;
  /** Optional preloaded summary (used for tests / static previews). */
  initialSummary?: UsageSummaryResponse | null | undefined;
}

export const UsageBudgetPanel: React.FC<UsageBudgetPanelProps> = ({
  userId,
  onSignIn,
  initialSummary = null,
}) => {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [summary, setSummary] = useState<UsageSummaryResponse | null>(initialSummary);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [budgetDraft, setBudgetDraft] = useState(
    initialSummary ? usdToInrInput(initialSummary.budget.monthlyBudgetUsd) : usdToInrInput(25)
  );
  const [thresholdDraft, setThresholdDraft] = useState(
    initialSummary ? String(initialSummary.budget.alertThresholdPct) : "80"
  );
  const [hardCapDraft, setHardCapDraft] = useState(Boolean(initialSummary?.budget.hardCapEnabled));
  const [autoDowngradeDraft, setAutoDowngradeDraft] = useState(
    Boolean(initialSummary?.budget.autoDowngradeEnabled)
  );
  const [fallbackModelDraft, setFallbackModelDraft] = useState(
    initialSummary?.budget.fallbackModelId ?? "gemma-4-31b"
  );
  const [savingBudget, setSavingBudget] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [showAllModels, setShowAllModels] = useState(false);
  const [budgetOpen, setBudgetOpen] = useState(false);

  const handleExportCsv = async () => {
    setError(null);
    try {
      const res = await authenticatedChatFetch(
        `/api/chat/usage/summary?days=${days}&format=csv`,
        {},
        userId
      );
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
    if (!userId || initialSummary) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authenticatedChatFetch(`/api/chat/usage/summary?days=${days}`, {}, userId);
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Could not load usage.");
      }
      const data = (await res.json()) as UsageSummaryResponse;
      setSummary(data);
      setBudgetDraft(usdToInrInput(data.budget.monthlyBudgetUsd));
      setThresholdDraft(String(data.budget.alertThresholdPct));
      setHardCapDraft(Boolean(data.budget.hardCapEnabled));
      setAutoDowngradeDraft(Boolean(data.budget.autoDowngradeEnabled));
      setFallbackModelDraft(data.budget.fallbackModelId ?? "gemma-4-31b");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load usage.");
    } finally {
      setLoading(false);
    }
  }, [userId, days, initialSummary]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBudget(true);
    setSaveNotice(null);
    setError(null);
    const budgetInr = Number(budgetDraft);
    if (!Number.isFinite(budgetInr) || budgetInr < MIN_BUDGET_INR || budgetInr > MAX_BUDGET_INR) {
      setSavingBudget(false);
      setError(`Monthly limit must be between ₹${MIN_BUDGET_INR} and ₹${MAX_BUDGET_INR.toLocaleString("en-IN")}.`);
      return;
    }
    const monthlyBudgetUsd = Number((budgetInr / USD_TO_INR_RATE).toFixed(2));
    try {
      const res = await authenticatedChatFetch(
        "/api/chat/usage/budget",
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            monthlyBudgetUsd,
            alertThresholdPct: Number(thresholdDraft),
            hardCapEnabled: hardCapDraft,
            autoDowngradeEnabled: autoDowngradeDraft,
            fallbackModelId: fallbackModelDraft.trim() || null,
          }),
        },
        userId
      );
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

  if (!userId && !initialSummary) {
    return (
      <div className="mx-auto mt-10 flex w-full max-w-[680px] flex-col items-center justify-center rounded-2xl bg-[var(--surface-raised)] px-6 py-16 text-center">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--surface-inset)] text-[var(--text-muted)]">
          <KeyRound size={18} strokeWidth={1.7} />
        </div>
        <h2 className="m-0 font-serif text-[20px] font-normal text-[var(--text-strong)]">
          Sign in to view usage
        </h2>
        <button
          type="button"
          onClick={onSignIn}
          className="mt-4 cursor-pointer rounded-full border-0 bg-[var(--text-strong)] px-4 py-1.5 text-[12px] font-medium text-[var(--surface-base)] transition-opacity hover:opacity-90"
        >
          Sign in
        </button>
      </div>
    );
  }

  const percentUsed = Math.min(100, Math.max(0, summary?.alert.percentUsed ?? 0));
  const allModels = summary?.byModel ?? [];
  const visibleModels = showAllModels ? allModels : allModels.slice(0, 3);
  const hiddenModelCount = Math.max(0, allModels.length - visibleModels.length);

  return (
    <section
      aria-label="Usage and spend limits"
      className="mx-auto mt-4 flex w-full max-w-[680px] flex-col gap-5"
    >
      {/* Toolbar: window toggle + quiet CSV export */}
      <div className="flex items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Usage window"
          className="inline-flex items-center gap-0.5 rounded-full bg-[var(--surface-raised)] p-0.5"
        >
          {([7, 30, 90] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days === d}
              onClick={() => setDays(d)}
              className={`cursor-pointer rounded-full border-0 px-3 py-1 text-[11.5px] font-medium tabular-nums transition-colors ${
                days === d
                  ? "bg-[var(--surface-inset)] text-[var(--text-strong)]"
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
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-transparent px-2.5 text-[12px] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text-strong)]"
        >
          <Download size={13} strokeWidth={1.8} />
          <span>Export CSV</span>
        </button>
      </div>

      {error && (
        <div role="alert" className={`rounded-2xl bg-rose-500/10 px-4 py-2.5 text-[12.5px] ${DANGER_TEXT}`}>
          {error}
        </div>
      )}

      {loading && !summary ? (
        <div className="py-12 text-center text-[13px] text-[var(--text-muted)]">Loading…</div>
      ) : summary ? (
        <>
          {summary.alert.level !== "ok" && (
            <div
              role="status"
              className={`flex items-center gap-2 rounded-2xl px-4 py-2.5 text-[12.5px] ${
                summary.alert.level === "exceeded"
                  ? `bg-rose-500/10 ${DANGER_TEXT}`
                  : `bg-amber-500/10 ${WARN_TEXT}`
              }`}
            >
              <AlertTriangle size={14} className="shrink-0" />
              <span>{summary.alert.message}</span>
            </div>
          )}

          {/* Block 1: Spend summary */}
          <div className="overflow-hidden rounded-2xl border-0 bg-[var(--surface-raised)] px-5 py-4.5">
            <div className="flex items-baseline justify-between gap-4">
              <div className="flex items-baseline gap-2">
                <span className="text-[28px] font-medium leading-none tracking-[-0.02em] tabular-nums text-[var(--text-strong)]">
                  {formatInrFromUsd(summary.alert.monthlySpendUsd)}
                </span>
                <span className="text-[13px] tabular-nums text-[var(--text-muted)]">
                  of {formatInrFromUsd(summary.budget.monthlyBudgetUsd)}
                </span>
              </div>
              <span className="text-[12px] tabular-nums text-[var(--text-muted)]">
                {summary.alert.percentUsed}% used
              </span>
            </div>

            <div className="mt-3.5 h-1 w-full overflow-hidden rounded-full bg-[var(--surface-inset)]">
              <div
                className={`h-full rounded-full transition-all ${
                  summary.alert.level === "exceeded"
                    ? "bg-rose-500"
                    : summary.alert.level === "warning"
                      ? "bg-amber-500"
                      : "bg-[var(--text-strong)]/85"
                }`}
                style={{
                  width: `${Math.max(summary.alert.monthlySpendUsd > 0 ? 2.5 : 0, percentUsed)}%`,
                }}
              />
            </div>

            <div className="mt-3.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] tabular-nums text-[var(--text-muted)]">
              <span>{formatTokens(summary.totalInputTokens + summary.totalOutputTokens)} tokens</span>
              <span aria-hidden="true" className="opacity-35">
                ·
              </span>
              <span>{formatRuns(summary.totalRuns)}</span>
              {summary.forecast && (
                <>
                  <span aria-hidden="true" className="opacity-35">
                    ·
                  </span>
                  <span>{formatInrFromUsd(summary.forecast.projectedMonthEndUsd)} projected</span>
                </>
              )}
            </div>
          </div>

          {/* Block 2: Models (top 3, expandable) */}
          {allModels.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <h2 className={SECTION_TITLE}>Models</h2>
              <div className={CARD}>
                {visibleModels.map((row) => (
                  <div
                    key={`${row.providerId}-${row.modelId}`}
                    className="flex items-center justify-between gap-4 px-4 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-[var(--text-strong)]">
                        {row.modelId}
                      </div>
                      <div className="mt-0.5 text-[11.5px] tabular-nums text-[var(--text-muted)]">
                        {formatProvider(row.providerId)} · {formatRuns(row.runs)}
                      </div>
                    </div>
                    <span className="shrink-0 text-[13px] font-medium tabular-nums text-[var(--text-strong)]">
                      {formatInrFromUsd(row.estimatedCostUsd)}
                    </span>
                  </div>
                ))}
                {(hiddenModelCount > 0 || showAllModels) && allModels.length > 3 && (
                  <button
                    type="button"
                    onClick={() => setShowAllModels((prev) => !prev)}
                    className="flex w-full cursor-pointer items-center justify-between border-0 bg-transparent px-4 py-2 text-[12px] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
                  >
                    <span>
                      {showAllModels ? "Show less" : `Show ${hiddenModelCount} more`}
                    </span>
                    <ChevronDown
                      size={14}
                      className={`transition-transform ${showAllModels ? "rotate-180" : ""}`}
                      aria-hidden="true"
                    />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Block 3: Budget (compact single-line trigger, expands inline) */}
          <div className="flex flex-col gap-2">
            <form onSubmit={(e) => void handleSaveBudget(e)} className={CARD}>
              <button
                type="button"
                aria-expanded={budgetOpen}
                onClick={() => setBudgetOpen((prev) => !prev)}
                className="flex w-full cursor-pointer items-center justify-between gap-3 border-0 bg-transparent px-4 py-3 text-left transition-colors hover:bg-[var(--surface-inset)]"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <IndianRupee
                    className="h-[14px] w-[14px] shrink-0 text-[var(--text-muted)]"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className={ROW_TITLE}>Budget</span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-[12.5px] tabular-nums text-[var(--text-muted)]">
                    ₹{Number(budgetDraft || 0).toLocaleString("en-IN")}/mo
                    {hardCapDraft ? " · Cap on" : ""}
                    {autoDowngradeDraft ? ` · Auto ${thresholdDraft}%` : ""}
                  </span>
                  <ChevronDown
                    size={15}
                    className={`shrink-0 text-[var(--text-muted)] transition-transform ${
                      budgetOpen ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </div>
              </button>

            {budgetOpen && (
              <div className="divide-y divide-[color-mix(in_srgb,var(--border-weak)_45%,transparent)] border-t border-[color-mix(in_srgb,var(--border-weak)_45%,transparent)]">
                <div className={CARD_ROW}>
                  <div>
                    <label htmlFor="monthly-budget-inr" className={ROW_TITLE}>
                      Monthly limit
                    </label>
                    <p className={ROW_NOTE}>Min ₹{MIN_BUDGET_INR} · est. at ₹{USD_TO_INR_RATE}/$.</p>
                  </div>
                  <div className="relative flex items-center">
                    <IndianRupee size={12.5} className="absolute left-2.5 text-[var(--text-muted)]" />
                    <input
                      id="monthly-budget-inr"
                      type="number"
                      min={MIN_BUDGET_INR}
                      max={MAX_BUDGET_INR}
                      step="1"
                      value={budgetDraft}
                      onChange={(e) => setBudgetDraft(e.target.value)}
                      className="h-8 w-28 rounded-lg border-0 bg-[var(--surface-inset)] pl-6 pr-2.5 text-right text-[12.5px] tabular-nums text-[var(--text-strong)] outline-none focus-visible:ring-1 focus-visible:ring-[var(--border-weak)]"
                    />
                  </div>
                </div>

                <div className={CARD_ROW}>
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <ShieldAlert className={ROW_ICON} strokeWidth={1.75} aria-hidden="true" />
                    <div>
                      <div className={ROW_TITLE}>Hard cap</div>
                      <p className={ROW_NOTE}>Pause at 100%.</p>
                    </div>
                  </div>
                  <InkSwitch
                    checked={hardCapDraft}
                    onToggle={() => setHardCapDraft((prev) => !prev)}
                    label="Stop paid models at 100% of the budget"
                  />
                </div>

                <div className={CARD_ROW}>
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <TrendingDown className={ROW_ICON} strokeWidth={1.75} aria-hidden="true" />
                    <div>
                      <div className={ROW_TITLE}>Auto-downgrade</div>
                      <p className={ROW_NOTE}>Switch at {thresholdDraft}%.</p>
                    </div>
                  </div>
                  <InkSwitch
                    checked={autoDowngradeDraft}
                    onToggle={() => setAutoDowngradeDraft((prev) => !prev)}
                    label="Auto-downgrade paid calls at alert threshold"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <span className="text-[11.5px] text-[var(--text-muted)]">
                    {saveNotice ?? ""}
                  </span>
                  <button
                    type="submit"
                    disabled={savingBudget}
                    className="h-7 cursor-pointer rounded-full border-0 bg-[var(--text-strong)] px-3.5 text-[11.5px] font-medium text-[var(--surface-base)] transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {savingBudget ? "Saving…" : "Save"}
                  </button>
                </div>
              </div>
            )}
            </form>
            <p className="m-0 px-1 text-right text-[11px] tabular-nums text-[var(--text-muted)] opacity-75">
              Estimates at ₹{USD_TO_INR_RATE}/$ · billed directly by your provider.
            </p>
          </div>
        </>
      ) : null}
    </section>
  );
};
