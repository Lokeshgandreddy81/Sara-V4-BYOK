import React, { useCallback, useEffect, useState } from "react";
import { CalendarClock, Flame, RefreshCw, Sparkles, TrendingUp } from "lucide-react";
import {
  fetchFlashcardsMastery,
  type FlashcardsMasteryResponse,
  type FsrsMasteryBand,
} from "../../state/learningCardsApi";

export interface FsrsMasteryPanelProps {
  conversationId?: string;
  deckId?: string;
  userId?: string;
  initialData?: FlashcardsMasteryResponse | null;
}

const BAND_STYLES: Record<FsrsMasteryBand, { badge: string; bar: string; label: string }> = {
  unseen: {
    badge: "bg-black/[0.06] text-neutral-600 dark:bg-white/[0.08] dark:text-neutral-300",
    bar: "bg-neutral-400",
    label: "Unseen",
  },
  fragile: {
    badge: "bg-red-500/15 text-red-700 dark:text-red-300",
    bar: "bg-red-500",
    label: "Fragile",
  },
  developing: {
    badge: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
    bar: "bg-amber-500",
    label: "Developing",
  },
  proficient: {
    badge: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
    bar: "bg-sky-500",
    label: "Proficient",
  },
  mastered: {
    badge: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
    bar: "bg-emerald-500",
    label: "Mastered",
  },
};

export const FsrsMasteryPanel: React.FC<FsrsMasteryPanelProps> = ({
  conversationId,
  deckId,
  userId,
  initialData = null,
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
        setError(err instanceof Error ? err.message : "Failed to load FSRS mastery.");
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

  return (
    <section
      data-testid="fsrs-mastery-panel"
      className="rounded-xl border border-black/10 bg-white p-3.5 text-xs shadow-sm dark:border-white/10 dark:bg-neutral-900"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          <h3 className="font-semibold text-neutral-900 dark:text-neutral-100">
            FSRS-7 Memory Mastery
          </h3>
          {data && (
            <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px] text-neutral-600 dark:bg-white/[0.08] dark:text-neutral-300">
              {data.totalCards} cards
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => void loadMastery(examDate || undefined)}
          disabled={isLoading}
          className="inline-flex items-center gap-1 rounded-md border border-black/10 px-2 py-0.5 text-[10.5px] font-medium text-neutral-600 hover:bg-black/[0.04] disabled:opacity-50 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/[0.06] cursor-pointer"
        >
          <RefreshCw className={`h-3 w-3 ${isLoading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-[11px] text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      {data && data.totalCards > 0 && (
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.04]">
              <div className="flex items-center gap-1 text-[10px] text-neutral-500 dark:text-neutral-400">
                <TrendingUp className="h-3 w-3" />
                <span>Recall Today -&gt; Day 14</span>
              </div>
              <p className="mt-0.5 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {todayRetentionPct}% -&gt; {day14RetentionPct}%
              </p>
            </div>
            <div className="rounded-lg bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.04]">
              <label
                htmlFor="fsrs-exam-date-input"
                className="flex items-center gap-1 text-[10px] text-neutral-500 dark:text-neutral-400"
              >
                <CalendarClock className="h-3 w-3" />
                <span>Target Exam Date</span>
              </label>
              <input
                id="fsrs-exam-date-input"
                type="date"
                value={examDate}
                onChange={(e) => handleExamDateChange(e.target.value)}
                className="mt-0.5 w-full rounded border border-black/10 bg-white px-1.5 py-0.5 text-[11px] text-neutral-900 outline-none focus:border-emerald-500 dark:border-white/15 dark:bg-neutral-950 dark:text-neutral-100"
              />
            </div>
          </div>

          {data.examReadiness && (
            <div
              data-testid="fsrs-exam-readiness-summary"
              className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 text-[11px] text-emerald-950 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-100"
            >
              <div className="flex items-center justify-between font-semibold">
                <span className="inline-flex items-center gap-1">
                  <Flame className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-300" />
                  Exam Readiness ({data.examReadiness.daysUntilExam}d left)
                </span>
                <span>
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
                  className="rounded-lg border border-black/[0.06] px-2.5 py-1.5 dark:border-white/[0.07]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-neutral-800 dark:text-neutral-200">
                      {concept.conceptKey}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10.5px] text-neutral-500 dark:text-neutral-400">
                        {concept.masteryScore}% · {concept.dueCount} due
                      </span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${style.badge}`}
                      >
                        {style.label}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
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
        <p className="mt-2 text-[11px] text-neutral-500 dark:text-neutral-400">
          Review flashcards in this session to track real-time FSRS-7 memory stability and exam
          readiness.
        </p>
      )}
    </section>
  );
};
