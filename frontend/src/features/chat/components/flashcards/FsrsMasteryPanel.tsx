import React, { useCallback, useEffect, useId, useState } from "react";
import { CalendarClock, Flame, RefreshCw, Sparkles, TrendingUp } from "lucide-react";
import {
  fetchFlashcardsMastery,
  type FlashcardsMasteryResponse,
  type FsrsMasteryBand,
  type FsrsRetentionForecastPoint,
} from "../../state/learningCardsApi";

export interface FsrsMasteryPanelProps {
  conversationId?: string;
  deckId?: string;
  userId?: string;
  initialData?: FlashcardsMasteryResponse | null;
  variant?: "card" | "workspace";
}

const BAND_STYLES: Record<
  FsrsMasteryBand,
  { badge: string; bar: string; text: string; label: string }
> = {
  unseen: {
    badge: "bg-[var(--surface-inset)] text-[var(--text-weak)]",
    bar: "bg-neutral-400",
    text: "text-[var(--text-muted)]",
    label: "Unseen",
  },
  fragile: {
    badge: "bg-red-500/15 text-red-500",
    bar: "bg-rose-500",
    text: "text-rose-500",
    label: "Fragile",
  },
  developing: {
    badge: "bg-amber-500/15 text-amber-500",
    bar: "bg-amber-500",
    text: "text-amber-500",
    label: "Developing",
  },
  proficient: {
    badge: "bg-sky-500/15 text-sky-500",
    bar: "bg-sky-500",
    text: "text-sky-500",
    label: "Proficient",
  },
  mastered: {
    badge: "bg-emerald-500/15 text-emerald-500",
    bar: "bg-emerald-500",
    text: "text-emerald-500",
    label: "Mastered",
  },
};

function RetentionSparkline({ forecast }: { forecast: readonly FsrsRetentionForecastPoint[] }) {
  const gradId = useId();
  if (forecast.length < 2) return null;

  const width = 240;
  const height = 60;
  const padLeft = 2;
  const padRight = 18;
  const padTop = 6;
  const padBottom = 6;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const values = forecast
    .map((point) => point.averageRetrievability)
    .filter(Number.isFinite)
    .map((value) => Math.max(0, Math.min(1, value)));
  if (values.length < 2) return null;

  // Include the 90% target in a bounded domain, with enough room to show flat curves.
  const dataMin = Math.min(...values, 0.9);
  const dataMax = Math.max(...values, 0.9);
  const yRange = Math.min(1, Math.max(0.2, dataMax - dataMin + 0.1));
  const center = (dataMin + dataMax) / 2;
  const yMin = Math.max(0, Math.min(1 - yRange, center - yRange / 2));

  const toY = (v: number) => padTop + (1 - (v - yMin) / yRange) * innerH;

  const coords = values.map((v, index) => {
    const x = padLeft + (index / Math.max(1, values.length - 1)) * innerW;
    return { x, y: toY(v) };
  });

  const linePath = coords
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(" ");
  const baselineY = height - padBottom;
  const areaPath = `${linePath} L ${coords[coords.length - 1]!.x.toFixed(1)} ${baselineY.toFixed(1)} L ${coords[0]!.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;
  const targetY = toY(0.9);
  const floorLabel = `${Math.round(yMin * 100)}%`;
  const plotLeftPct = `${(padLeft / width) * 100}%`;
  const plotRightPct = `${((width - (padLeft + innerW)) / width) * 100}%`;
  const targetTopPct = `${(targetY / height) * 100}%`;
  const floorTopPct = `${(baselineY / height) * 100}%`;

  return (
    <div className="mt-2.5">
      <div className="relative h-[60px] w-full" data-testid="fc-retention-chart">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          className="h-full w-full overflow-visible"
          role="img"
          aria-label="14-day retention forecast curve"
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--text-strong, #161616)" stopOpacity="0.14" />
              <stop offset="100%" stopColor="var(--text-strong, #161616)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <line
            x1={padLeft}
            x2={padLeft + innerW}
            y1={baselineY}
            y2={baselineY}
            stroke="var(--border-weak, rgba(128,128,128,0.18))"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
            data-testid="fc-retention-plot-span"
          />
          <line
            x1={padLeft}
            x2={padLeft + innerW}
            y1={targetY}
            y2={targetY}
            stroke="var(--text-muted, rgba(128,128,128,0.55))"
            strokeOpacity="0.5"
            strokeDasharray="3 3"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
          <path d={areaPath} fill={`url(#${gradId})`} />
          <path
            d={linePath}
            fill="none"
            stroke="var(--text-strong, #161616)"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute z-10 h-[5.5px] w-[5.5px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--text-strong)]"
          style={{ left: plotLeftPct, top: `${(coords[0]!.y / height) * 100}%` }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute z-10 h-[5.5px] w-[5.5px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-[var(--text-strong)] bg-[var(--surface-base)]"
          style={{
            left: `${((padLeft + innerW) / width) * 100}%`,
            top: `${(coords[coords.length - 1]!.y / height) * 100}%`,
          }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute z-10 -translate-y-1/2 text-[9.5px] text-[var(--text-muted)]"
          style={{ left: `${((padLeft + innerW) / width) * 100}%`, top: targetTopPct }}
        >
          90%
        </span>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute z-10 -translate-y-1/2 text-[9.5px] text-[var(--text-muted)] opacity-70"
          style={{ left: `${((padLeft + innerW) / width) * 100}%`, top: floorTopPct }}
        >
          {floorLabel}
        </span>
      </div>
      <div className="relative mt-0.5 h-3.5 text-[10px] tabular-nums text-[var(--text-muted)]">
        <div
          data-testid="fc-retention-axis-span"
          className="absolute inset-y-0 flex items-center justify-between"
          style={{ left: plotLeftPct, right: plotRightPct }}
        >
          <span data-testid="fc-retention-label-today">Today</span>
          <span data-testid="fc-retention-label-end">+14d</span>
        </div>
      </div>
    </div>
  );
}

export const FsrsMasteryPanel: React.FC<FsrsMasteryPanelProps> = ({
  conversationId,
  deckId,
  userId,
  initialData = null,
  variant = "card",
}) => {
  const [data, setData] = useState<FlashcardsMasteryResponse | null>(initialData);
  const [examDate, setExamDate] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMastery = useCallback(
    async (targetExamDate?: string) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await fetchFlashcardsMastery(
          {
            ...(conversationId ? { conversationId } : {}),
            ...(deckId ? { deckId } : {}),
            ...(targetExamDate ? { examDate: targetExamDate } : {}),
            horizonDays: 14,
          },
          userId
        );
        setData(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Your progress could not be loaded.");
      } finally {
        setIsLoading(false);
      }
    },
    [conversationId, deckId, userId]
  );

  useEffect(() => {
    if (!initialData) {
      void loadMastery();
    }
  }, [initialData, loadMastery]);

  const handleExamDateChange = (nextDate: string) => {
    setExamDate(nextDate);
    if (nextDate) {
      void loadMastery(nextDate);
    }
  };

  const todayRetentionPct =
    data && data.forecast.length > 0
      ? Math.round(data.forecast[0]!.averageRetrievability * 100)
      : 0;
  const day14RetentionPct =
    data && data.forecast.length > 0
      ? Math.round(data.forecast[data.forecast.length - 1]!.averageRetrievability * 100)
      : 0;

  if (variant === "workspace") {
    const examPct = data?.examReadiness
      ? Math.round(data.examReadiness.projectedExamRetention * 100)
      : 0;
    return (
      <section data-testid="fsrs-mastery-panel" className="flex flex-col text-xs">
        <div className="flex items-center justify-between gap-2 pb-3">
          <div className="flex min-w-0 items-center gap-2">
            <h3 className="m-0 truncate whitespace-nowrap text-[12px] font-medium text-[var(--text-strong)]">
              14-day retention
            </h3>
            {data && (
              <span className="shrink-0 whitespace-nowrap text-[11px] tabular-nums text-[var(--text-muted)]">
                {data.totalCards} {data.totalCards === 1 ? "card" : "cards"}
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label="Refresh mastery"
            title="Refresh mastery"
            onClick={() => void loadMastery(examDate || undefined)}
            disabled={isLoading}
            className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${isLoading ? "animate-spin" : ""}`} />
          </button>
        </div>

        {error && (
          <p role="alert" className="m-0 mb-3 text-[11px] text-rose-500">
            {error}
          </p>
        )}

        {data && data.totalCards > 0 && (
          <div className="flex flex-col divide-y divide-[var(--border-weak,rgba(0,0,0,0.08))]">
            <div className="pb-3">
              <div className="flex items-baseline gap-2">
                <span className="font-serif text-[25px] font-normal leading-none tracking-[-0.02em] text-[var(--text-strong)] tabular-nums">
                  {todayRetentionPct}%
                </span>
                <span className="text-[12px] text-[var(--text-muted)]">→</span>
                <span className="font-serif text-[25px] font-normal leading-none tracking-[-0.02em] text-[var(--text-strong)] tabular-nums opacity-75">
                  {day14RetentionPct}%
                </span>
              </div>
              <RetentionSparkline forecast={data.forecast} />
            </div>

            <div className="py-3">
              <label
                htmlFor="fsrs-exam-date-workspace"
                className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]"
              >
                <CalendarClock className="h-3 w-3" aria-hidden="true" />
                <span>Exam date</span>
              </label>
              <input
                id="fsrs-exam-date-workspace"
                type="date"
                value={examDate}
                onChange={(e) => handleExamDateChange(e.target.value)}
                className="fc-date-input mt-1.5 w-full rounded-none border-0 border-b border-[var(--border-weak,rgba(0,0,0,0.14))] bg-transparent px-0 py-1.5 text-[12px] text-[var(--text-strong)] outline-none transition-colors focus:border-[var(--text-strong)]/50"
              />

              {data.examReadiness && (
                <div
                  data-testid="fsrs-exam-readiness-summary"
                  className="mt-2.5 border-l-2 border-[var(--text-strong)]/25 py-0.5 pl-2.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[11.5px] font-medium text-[var(--text-strong)]">
                    <span>At exam · {data.examReadiness.daysUntilExam}d</span>
                    <span className="tabular-nums">{examPct}%</span>
                  </div>
                  <p className="m-0 mt-0.5 text-[11px] leading-snug text-[var(--text-muted)] tabular-nums">
                    {data.examReadiness.atRiskCardCount} at risk ·{" "}
                    {data.examReadiness.recommendedDailyReviews}/day
                  </p>
                </div>
              )}
            </div>

            <div className="pt-1">
              <div className="flex flex-col divide-y divide-[var(--border-weak,rgba(0,0,0,0.05))]">
                {data.concepts.slice(0, 10).map((concept) => {
                  const style = BAND_STYLES[concept.band];
                  return (
                    <div key={concept.conceptKey} className="py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[12.5px] font-medium text-[var(--text-strong)]">
                          {concept.conceptKey}
                        </span>
                        <span className="shrink-0 whitespace-nowrap text-[11.5px] font-medium tabular-nums text-[var(--text-strong)]">
                          {concept.masteryScore}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-[2px] w-full overflow-hidden rounded-full bg-[var(--surface-inset)]">
                        <div
                          className="h-full rounded-full bg-[var(--text-strong)] transition-all duration-300"
                          style={{
                            width: `${Math.max(4, concept.masteryScore)}%`,
                            opacity: 0.25 + (concept.masteryScore / 100) * 0.65,
                          }}
                        />
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
                        <span>{style.label}</span>
                        <span className="tabular-nums">
                          {concept.dueCount > 0 ? `${concept.dueCount} due` : "Ready"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {data && data.totalCards === 0 && (
          <p className="m-0 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
            Review a card to start your retention forecast.
          </p>
        )}
      </section>
    );
  }

  return (
    <section
      data-testid="fsrs-mastery-panel"
      className="rounded-xl border border-[var(--border-weak)] bg-[var(--surface-raised)] p-3.5 text-xs shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          <h3 className="truncate font-semibold text-[var(--text-strong)]">What you remember</h3>
          {data && (
            <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--surface-inset)] px-2 py-0.5 text-[10px] text-[var(--text-weak)] tabular-nums">
              {data.totalCards} {data.totalCards === 1 ? "card" : "cards"}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => void loadMastery(examDate || undefined)}
          disabled={isLoading}
          className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--border-weak)] bg-transparent px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-weak)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${isLoading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-[11px] text-red-500">
          {error}
        </p>
      )}

      {data && data.totalCards > 0 && (
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg bg-[var(--surface-inset)] px-2.5 py-2">
              <div className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                <TrendingUp className="h-3 w-3" />
                <span>Remembered today → in 14 days</span>
              </div>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-strong)]">
                {todayRetentionPct}% → {day14RetentionPct}%
              </p>
            </div>
            <div className="rounded-lg bg-[var(--surface-inset)] px-2.5 py-2">
              <label
                htmlFor="fsrs-exam-date-input"
                className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]"
              >
                <CalendarClock className="h-3 w-3" />
                <span>Target Exam Date</span>
              </label>
              <input
                id="fsrs-exam-date-input"
                type="date"
                value={examDate}
                onChange={(e) => handleExamDateChange(e.target.value)}
                className="mt-0.5 w-full rounded border border-[var(--border-weak)] bg-[var(--surface-base)] px-1.5 py-0.5 text-[11px] text-[var(--text-strong)] outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {data.examReadiness && (
            <div
              data-testid="fsrs-exam-readiness-summary"
              className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 text-[11px] text-emerald-500"
            >
              <div className="flex items-center justify-between font-semibold">
                <span className="inline-flex items-center gap-1">
                  <Flame className="h-3.5 w-3.5 text-emerald-500" />
                  Exam Readiness ({data.examReadiness.daysUntilExam}d left)
                </span>
                <span className="tabular-nums">
                  {Math.round(data.examReadiness.projectedExamRetention * 100)}% projected
                </span>
              </div>
              <p className="mt-0.5 text-[10.5px] opacity-90">
                {data.examReadiness.atRiskCardCount} at-risk card
                {data.examReadiness.atRiskCardCount === 1 ? "" : "s"} below{" "}
                {Math.round(data.examReadiness.targetRetention * 100)}% target · Recommended:{" "}
                <strong>{data.examReadiness.recommendedDailyReviews} reviews/day</strong>
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            {data.concepts.slice(0, 8).map((concept) => {
              const style = BAND_STYLES[concept.band];
              return (
                <div
                  key={concept.conceptKey}
                  className="rounded-lg border border-[var(--border-weak)] px-2.5 py-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-[var(--text-strong)]">
                      {concept.conceptKey}
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="text-[10.5px] tabular-nums text-[var(--text-muted)]">
                        {concept.masteryScore}% · {concept.dueCount} due
                      </span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${style.badge}`}
                      >
                        {style.label}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[var(--surface-inset)]">
                    <div
                      className={`h-full rounded-full transition-all ${style.bar}`}
                      style={{ width: `${Math.max(4, concept.masteryScore)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {data && data.totalCards === 0 && (
        <p className="mt-2 text-[11px] text-[var(--text-muted)]">
          Review some cards first. Then you see here how well you remember them, and how ready you
          are for an exam.
        </p>
      )}
    </section>
  );
};
