import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowUpRight, DollarSign, Shield, TrendingUp } from "lucide-react";
import { authenticatedChatFetch } from "../../../app/api/chatApi";
import { isDraftConversationId } from "../state/chatConversationStore";

interface LiveBudgetPillProps {
  userId?: string | undefined;
  conversationId?: string | undefined;
  refreshTrigger?: number | undefined;
  onOpenUsage?: (() => void) | undefined;
}

interface ModelUsageEntry {
  model: string;
  requests: number;
  estimatedCostUsd: number;
}

interface BurnForecastSnapshot {
  dailyBurnRateUsd: number;
  projectedMonthEndUsd: number;
  projectedPercentOfBudget: number;
  willExceedBudget: boolean;
  daysRemainingInMonth: number;
}

interface BudgetSnapshot {
  alertLevel: "ok" | "warning" | "exceeded";
  percentUsed: number;
  monthlySpendUsd: number;
  monthlyBudgetUsd: number;
  hardCapEnabled: boolean;
  autoDowngradeEnabled: boolean;
  fallbackModelId: string | null;
  forecast: BurnForecastSnapshot | null;
  topModels: ModelUsageEntry[];
}

export const LiveBudgetPill: React.FC<LiveBudgetPillProps> = ({
  userId,
  conversationId,
  refreshTrigger = 0,
  onOpenUsage,
}) => {
  const [snapshot, setSnapshot] = useState<BudgetSnapshot | null>(null);
  const [convCostUsd, setConvCostUsd] = useState<number | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!userId) {
      setSnapshot(null);
      setConvCostUsd(null);
      setIsOpen(false);
      return;
    }
    let cancelled = false;
    // Chat and message count change several times while a chat opens: load once they settled.
    const timer = window.setTimeout(() => {
      void authenticatedChatFetch("/api/chat/usage/summary?days=30")
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              alert?: {
                level?: "ok" | "warning" | "exceeded";
                percentUsed?: number;
                monthlySpendUsd?: number;
                monthlyBudgetUsd?: number;
              };
              budget?: {
                hardCapEnabled?: boolean;
                autoDowngradeEnabled?: boolean;
                fallbackModelId?: string | null;
              };
              forecast?: BurnForecastSnapshot;
              byModel?: Array<{
                modelId?: string;
                model?: string;
                runs?: number;
                requests?: number;
                estimatedCostUsd?: number;
              }>;
            } | null
          ) => {
            if (cancelled || !data?.alert) return;
            const topModels: ModelUsageEntry[] = Array.isArray(data.byModel)
              ? data.byModel
                  .filter((m) => typeof m.modelId === "string" || typeof m.model === "string")
                  .slice(0, 3)
                  .map((m) => ({
                    model: m.modelId ?? m.model ?? "unknown",
                    requests: m.runs ?? m.requests ?? 0,
                    estimatedCostUsd: m.estimatedCostUsd ?? 0,
                  }))
              : [];
            setSnapshot({
              alertLevel: data.alert.level ?? "ok",
              percentUsed: data.alert.percentUsed ?? 0,
              monthlySpendUsd: data.alert.monthlySpendUsd ?? 0,
              monthlyBudgetUsd: data.alert.monthlyBudgetUsd ?? 25,
              hardCapEnabled: Boolean(data.budget?.hardCapEnabled),
              autoDowngradeEnabled: Boolean(data.budget?.autoDowngradeEnabled),
              fallbackModelId: data.budget?.fallbackModelId ?? null,
              forecast: data.forecast ?? null,
              topModels,
            });
          }
        )
        .catch(() => undefined);

      if (conversationId && !isDraftConversationId(conversationId)) {
        void authenticatedChatFetch(
          `/api/chat/usage/conversations/${encodeURIComponent(conversationId)}`
        )
          .then((res) => (res.ok ? res.json() : null))
          .then((data: { estimatedCostUsd?: number } | null) => {
            if (!cancelled && typeof data?.estimatedCostUsd === "number") {
              setConvCostUsd(data.estimatedCostUsd);
            }
          })
          .catch(() => undefined);
      } else {
        setConvCostUsd(null);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [userId, conversationId, refreshTrigger]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  if (!userId || !snapshot) return null;
  // Stay hidden during normal usage; only surface when nearing or exceeding the budget cap.
  if (snapshot.alertLevel === "ok" && !isOpen) return null;

  const isDowngrading =
    snapshot.autoDowngradeEnabled &&
    snapshot.fallbackModelId &&
    (snapshot.alertLevel === "warning" || snapshot.alertLevel === "exceeded");

  const toneClass =
    snapshot.alertLevel === "exceeded"
      ? "bg-rose-50 text-rose-700 hover:bg-rose-100/80"
      : snapshot.alertLevel === "warning"
        ? "bg-neutral-100 text-neutral-800 hover:bg-neutral-200/80"
        : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200/70";

  const clampedPct = Math.min(100, Math.max(0, snapshot.percentUsed));
  const barColor =
    snapshot.alertLevel === "exceeded"
      ? "bg-rose-500"
      : snapshot.alertLevel === "warning"
        ? "bg-neutral-700"
        : "bg-neutral-600";

  return (
    <div ref={containerRef} className="relative hidden md:inline-flex items-center">
      <button
        type="button"
        data-testid="live-budget-pill"
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        onClick={() => setIsOpen((prev) => !prev)}
        title={`Spent this month: $${snapshot.monthlySpendUsd.toFixed(4)} of $${snapshot.monthlyBudgetUsd.toFixed(2)} (${snapshot.percentUsed}%)${
          isDowngrading ? ` · Auto-downgrade active -> ${snapshot.fallbackModelId}` : ""
        }`}
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-mono select-none transition-colors cursor-pointer ${toneClass}`}
      >
        {snapshot.alertLevel === "ok" ? (
          <DollarSign size={11} className="shrink-0" />
        ) : (
          <AlertTriangle size={11} className="shrink-0" />
        )}
        <span>
          {convCostUsd !== null && convCostUsd > 0 ? `Chat $${convCostUsd.toFixed(3)} · ` : ""}
          {snapshot.percentUsed}%
        </span>
        {isDowngrading && (
          <span className="rounded-full bg-[var(--surface-inset,#ededed)] px-1.5 py-0.2 text-[10px]">
            → {snapshot.fallbackModelId}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="BYOK Spend & Burn-Rate Forecast"
          data-testid="live-budget-popover"
          className="absolute right-0 top-full z-40 mt-2 w-80 rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] p-4 shadow-xl text-left tabular-nums"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-strong,#161616)]">
              BYOK Spend &amp; Burn Forecast
            </span>
            <span className="text-[11px] font-mono text-[var(--text-muted,#808080)]">
              {snapshot.percentUsed}% used
            </span>
          </div>

          <div className="mt-2">
            <div className="flex items-baseline justify-between text-xs">
              <span className="font-mono font-semibold text-neutral-900">
                ${snapshot.monthlySpendUsd.toFixed(4)}
              </span>
              <span className="text-[11px] text-neutral-500">
                of ${snapshot.monthlyBudgetUsd.toFixed(2)} / mo
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-neutral-100">
              <div
                className={`h-full rounded-full transition-all ${barColor}`}
                style={{ width: `${clampedPct}%` }}
              />
            </div>
          </div>

          {snapshot.forecast && (
            <div
              className={`mt-3 rounded-xl border px-3 py-2 text-[11px] ${
                snapshot.forecast.willExceedBudget
                  ? "border-neutral-300/80 bg-neutral-50 text-neutral-900"
                  : "border-neutral-200/60 bg-neutral-50/70 text-neutral-700"
              }`}
            >
              <div className="flex items-center justify-between font-medium">
                <span className="inline-flex items-center gap-1">
                  <TrendingUp size={12} />
                  Projected month-end
                </span>
                <span className="font-mono font-semibold">
                  ${snapshot.forecast.projectedMonthEndUsd.toFixed(2)} (
                  {snapshot.forecast.projectedPercentOfBudget}%)
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between text-[10px] opacity-80">
                <span>Daily burn: ${snapshot.forecast.dailyBurnRateUsd.toFixed(4)}/day</span>
                <span>{snapshot.forecast.daysRemainingInMonth}d left</span>
              </div>
            </div>
          )}

          {convCostUsd !== null && (
            <div className="mt-2.5 flex items-center justify-between text-[11px] text-neutral-600">
              <span>Current chat cost</span>
              <span className="font-mono font-medium text-neutral-900">
                ${convCostUsd.toFixed(4)}
              </span>
            </div>
          )}

          {snapshot.topModels.length > 0 && (
            <div className="mt-3 border-t border-neutral-100 pt-2.5">
              <div className="text-[10px] font-medium uppercase tracking-wider text-neutral-400 mb-1.5">
                Top models (30d)
              </div>
              <div className="space-y-1">
                {snapshot.topModels.map((m) => (
                  <div
                    key={m.model}
                    className="flex items-center justify-between text-[11px] text-neutral-700"
                  >
                    <span className="truncate max-w-[175px]" title={m.model}>
                      {m.model}
                    </span>
                    <span className="font-mono text-neutral-500">
                      ${m.estimatedCostUsd.toFixed(4)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-neutral-100 pt-2.5">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                snapshot.hardCapEnabled
                  ? "bg-neutral-900 text-white"
                  : "bg-neutral-100 text-neutral-600"
              }`}
            >
              <Shield size={10} />
              Limit: {snapshot.hardCapEnabled ? "On" : "Off"}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                snapshot.autoDowngradeEnabled
                  ? "bg-neutral-200/80 text-neutral-800"
                  : "bg-neutral-100 text-neutral-600"
              }`}
            >
              Auto-Downgrade: {snapshot.autoDowngradeEnabled ? "On" : "Off"}
            </span>
          </div>

          {onOpenUsage && (
            <button
              type="button"
              data-testid="live-budget-open-usage"
              onClick={() => {
                setIsOpen(false);
                onOpenUsage();
              }}
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-full border-0 bg-neutral-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              Manage Usage &amp; Budgets
              <ArrowUpRight size={13} />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
