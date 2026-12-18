import React from "react";
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Compass,
  MessageSquareText,
  Sparkles,
  XCircle,
} from "lucide-react";
import type {
  LearnerTeachbackState,
  TeachbackInvariantStatus,
  TeachbackVerdict,
  TeachbackVerdictLevel,
} from "@charan-interiors/contracts";

export interface TeachbackScorecardViewModel {
  kind: "active" | "verdict";
  topic: string;
  turnLabel: string;
  levelLabel?: string | undefined;
  levelTone?: "mastered" | "developing" | "needs_review" | undefined;
  scoreLabel?: string | undefined;
  misconceptionLabel?: string | undefined;
  misconceptionCaught?: boolean | undefined;
  invariantCount: number;
  coveredCount: number;
}

const LEVEL_LABELS: Record<TeachbackVerdictLevel, string> = {
  mastered: "Mastered",
  developing: "Developing",
  needs_review: "Needs Review",
};

const INVARIANT_LABELS: Record<TeachbackInvariantStatus, string> = {
  covered: "Covered",
  partial: "Partial",
  missed: "Missed",
};

export function buildTeachbackScorecardViewModel(params: {
  session?: LearnerTeachbackState | null | undefined;
  verdict?: TeachbackVerdict | null | undefined;
}): TeachbackScorecardViewModel | null {
  const { session, verdict } = params;

  if (verdict) {
    const coveredCount = verdict.invariants.filter((i) => i.status === "covered").length;
    return {
      kind: "verdict",
      topic: verdict.topic,
      turnLabel: `${verdict.turnsUsed} ${verdict.turnsUsed === 1 ? "turn" : "turns"}`,
      levelLabel: LEVEL_LABELS[verdict.level],
      levelTone: verdict.level,
      scoreLabel: `${verdict.score}/100`,
      misconceptionLabel: verdict.misconceptionCaught
        ? "Misconception caught"
        : "Misconception missed",
      misconceptionCaught: verdict.misconceptionCaught,
      invariantCount: verdict.invariants.length,
      coveredCount,
    };
  }

  if (session) {
    return {
      kind: "active",
      topic: session.topic,
      turnLabel: `Turn ${session.turnCount}/${session.maxTurns}`,
      invariantCount: session.invariantCount,
      coveredCount: 0,
    };
  }

  return null;
}

export interface TeachbackScorecardProps {
  session?: LearnerTeachbackState | null | undefined;
  verdict?: TeachbackVerdict | null | undefined;
}

export const TeachbackScorecard: React.FC<TeachbackScorecardProps> = ({ session, verdict }) => {
  const vm = buildTeachbackScorecardViewModel({ session, verdict });
  if (!vm) return null;

  if (vm.kind === "active" && session) {
    return (
      <section
        data-testid="teachback-active-card"
        data-session-id={session.sessionId}
        className="my-2 rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-base,#ffffff)] p-3.5 text-[13px] text-[var(--text-strong,#161616)] shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-800">
              <MessageSquareText size={14} strokeWidth={2} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="truncate font-serif text-[14.5px] font-semibold tracking-tight text-[var(--text-strong,#161616)]">
                Teach-Back · {vm.topic}
              </h3>
              <p className="text-[11.5px] text-[var(--text-muted,#737373)]">
                Explain clearly to the junior engineer and watch for subtle misconceptions.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              data-testid="teachback-turn-pill"
              className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#f5f5f5)] px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-weak,#525252)]"
            >
              {vm.turnLabel}
            </span>
            <span
              data-testid="teachback-invariants-pill"
              className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-0.5 text-[11px] tabular-nums text-[var(--text-muted,#737373)]"
            >
              {vm.invariantCount} mastery checks
            </span>
          </div>
        </div>
      </section>
    );
  }

  if (!verdict) return null;

  const badgeToneClass =
    verdict.level === "mastered"
      ? "bg-emerald-100 text-emerald-800"
      : verdict.level === "developing"
        ? "bg-amber-100 text-amber-800"
        : "bg-rose-100 text-rose-800";

  return (
    <section
      data-testid="teachback-verdict-card"
      data-session-id={verdict.sessionId}
      data-level={verdict.level}
      className="my-2 rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-base,#ffffff)] p-4 text-[13px] text-[var(--text-strong,#161616)] shadow-sm"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-800">
            <Award size={14} strokeWidth={2} aria-hidden="true" />
          </span>
          <h3 className="truncate font-serif text-[15px] font-semibold tracking-tight text-[var(--text-strong,#161616)]">
            Mastery Verdict · {vm.topic}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            data-testid="teachback-verdict-level"
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badgeToneClass}`}
          >
            {vm.levelLabel}
          </span>
          <span
            data-testid="teachback-verdict-score"
            className="inline-flex items-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-inset,#f5f5f5)] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--text-strong,#161616)]"
          >
            {vm.scoreLabel}
          </span>
          <span className="inline-flex items-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-raised,#fafafa)] px-2 py-0.5 text-[11px] tabular-nums text-[var(--text-muted,#737373)]">
            {vm.turnLabel}
          </span>
        </div>
      </div>

      {/* Planted Misconception Check */}
      <div
        data-testid="teachback-misconception-panel"
        className={`mt-3 rounded-xl border px-3 py-2.5 text-[12.5px] ${
          verdict.misconceptionCaught
            ? "border-emerald-200 bg-emerald-50/60 text-emerald-950"
            : "border-amber-200 bg-amber-50/60 text-amber-950"
        }`}
      >
        <div className="flex items-center gap-1.5 text-[11.5px] font-semibold">
          {verdict.misconceptionCaught ? (
            <CheckCircle2 size={13.5} className="text-emerald-600" aria-hidden="true" />
          ) : (
            <AlertCircle size={13.5} className="text-amber-600" aria-hidden="true" />
          )}
          <span>{vm.misconceptionLabel}</span>
        </div>
        <p className="mt-1 leading-relaxed">{verdict.misconceptionSummary}</p>
      </div>

      {/* Invariants Breakdown */}
      <div className="mt-3">
        <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted,#737373)]">
          <span>Rubric Invariants</span>
          <span className="tabular-nums">
            {vm.coveredCount}/{vm.invariantCount} covered
          </span>
        </div>
        <ul className="space-y-1.5">
          {verdict.invariants.map((inv) => (
            <li
              key={inv.id}
              data-testid={`teachback-invariant-${inv.id}`}
              className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-[12px]"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="flex items-center gap-1.5 font-medium text-[var(--text-strong,#161616)]">
                  {inv.status === "covered" ? (
                    <CheckCircle2
                      size={13}
                      className="shrink-0 text-emerald-600"
                      aria-hidden="true"
                    />
                  ) : inv.status === "partial" ? (
                    <AlertCircle size={13} className="shrink-0 text-amber-600" aria-hidden="true" />
                  ) : (
                    <XCircle size={13} className="shrink-0 text-rose-600" aria-hidden="true" />
                  )}
                  <span>{inv.statement}</span>
                </span>
                <span className="shrink-0 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-weak,#525252)]">
                  {INVARIANT_LABELS[inv.status]}
                </span>
              </div>
              <p className="mt-1 pl-5 text-[11.5px] leading-relaxed text-[var(--text-weak,#525252)]">
                {inv.evidence}
              </p>
            </li>
          ))}
        </ul>
      </div>

      {/* Strengths & Gaps */}
      {(verdict.strengths.length > 0 || verdict.gaps.length > 0) && (
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
          {verdict.strengths.length > 0 && (
            <div className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] p-2.5">
              <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                <Sparkles size={11.5} aria-hidden="true" />
                <span>Strengths</span>
              </div>
              <ul className="list-disc space-y-1 pl-4 text-[12px] text-[var(--text-weak,#404040)]">
                {verdict.strengths.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          {verdict.gaps.length > 0 && (
            <div className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] p-2.5">
              <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-amber-700">
                <AlertCircle size={11.5} aria-hidden="true" />
                <span>Gaps to tighten</span>
              </div>
              <ul className="list-disc space-y-1 pl-4 text-[12px] text-[var(--text-weak,#404040)]">
                {verdict.gaps.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Next Step */}
      <div className="mt-3 flex items-start gap-2 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-inset,#f5f5f5)] px-3 py-2 text-[12px] text-[var(--text-strong,#161616)]">
        <Compass
          size={14}
          className="mt-0.5 shrink-0 text-[var(--text-weak,#525252)]"
          aria-hidden="true"
        />
        <div>
          <span className="font-semibold">Next step: </span>
          <span>{verdict.nextStep}</span>
        </div>
      </div>
    </section>
  );
};
