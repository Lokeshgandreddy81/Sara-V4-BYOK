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
    badge: "bg-[var(--surface-inset)] text-[var(--text-weak)]",
    bar: "bg-neutral-400",
    label: "Unseen",
  },
  fragile: {
    badge: "bg-red-500/15 text-red-700",
    bar: "bg-red-500",
    label: "Fragile",
  },
  developing: {
    badge: "bg-amber-500/15 text-amber-700",
    bar: "bg-amber-500",
    label: "Developing",
  },
  proficient: {
    badge: "bg-sky-500/15 text-sky-700",
    bar: "bg-sky-500",
    label: "Proficient",
  },
  mastered: {
    badge: "bg-emerald-500/15 text-emerald-700",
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
      className="rounded-xl border border-[var(--border-weak)] bg-[var(--surface-raised)] p-3.5 text-xs shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-emerald-700" />
          <h3 className="font-semibold text-[var(--text-strong)]">
            FSRS-6 Memory Mastery
          </h3>
          {data && (
            <span className="rounded-full bg-[var(--surface-inset)] px-2 py-0.5 text-[10px] text-[var(--text-weak)] tabular-nums">
              {data.totalCards} cards
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => void loadMastery(examDate || undefined)}
          disabled={isLoading}
          className="inline-flex items-center gap-1 rounded-md border border-[var(--border-weak)] bg-transparent px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-weak)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-3 w-3 ${isLoading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-[11px] text-red-700">
          {error}
        </p>
      )}

      {data && data.totalCards > 0 && (
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg bg-[var(--surface-inset)] px-2.5 py-2">
              <div className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                <TrendingUp className="h-3 w-3" />
                <span>Recall Today -&gt; Day 14</span>
              </div>
              <p className="mt-0.5 text-sm font-semibold text-[var(--text-strong)] tabular-nums">
                {todayRetentionPct}% -&gt; {day14RetentionPct}%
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
              className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 text-[11px] text-emerald-700"
            >
              <div className="flex items-center justify-between font-semibold">
                <span className="inline-flex items-center gap-1">
                  <Flame className="h-3.5 w-3.5 text-emerald-700" />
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
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10.5px] text-[var(--text-muted)] tabular-nums">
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
          Review flashcards in this session to track real-time FSRS-6 memory stability and exam
          readiness.
        </p>
      )}
    </section>
  );
};
