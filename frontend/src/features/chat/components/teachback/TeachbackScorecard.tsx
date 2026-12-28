import React from "react";
import { AlertCircle, Check, Compass, Minus, X } from "lucide-react";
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

/**
 * Editorial, theme-safe `/teachback` session header and mastery verdict card.
 * Anchors the verdict with a serene Newsreader score numeral + thin meter,
 * keeps color restraint high, and lays rubric/strengths/gaps directly on the canvas.
 */
export const TeachbackScorecard: React.FC<TeachbackScorecardProps> = ({ session, verdict }) => {
  const vm = buildTeachbackScorecardViewModel({ session, verdict });
  if (!vm) return null;

  if (vm.kind === "active" && session) {
    const totalDots = Math.min(Math.max(session.maxTurns, session.turnCount, 1), 6);
    return (
      <section
        data-testid="teachback-active-card"
        data-session-id={session.sessionId}
        className="mt-2.5 rounded-[16px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[color-mix(in_srgb,var(--surface-raised,#f7f8fa)_52%,var(--theme-bg-canvas,#fbfcfe))] px-5 py-3.5 sm:px-6"
      >
        <div className="mb-1.5 flex items-center justify-between gap-3 text-[11.5px] text-[var(--text-muted,#666c75)]">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-weak,#52525b)]">
              <span
                className="size-1.5 rounded-full bg-[var(--text-strong,#161616)] opacity-55"
                aria-hidden="true"
              />
              Teach-back
            </span>
            <span aria-hidden="true" className="opacity-35">
              ·
            </span>
            <span data-testid="teachback-invariants-pill" className="tabular-nums">
              {vm.invariantCount} {vm.invariantCount === 1 ? "check" : "checks"}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span data-testid="teachback-turn-pill" className="tabular-nums text-[11px]">
              {vm.turnLabel}
            </span>
            <span className="flex items-center gap-1" aria-hidden="true">
              {Array.from({ length: totalDots }).map((_, idx) => {
                const step = idx + 1;
                const isActive = step === session.turnCount;
                const isDone = step < session.turnCount;
                return (
                  <span
                    key={step}
                    className={`rounded-full transition-all ${
                      isActive
                        ? "h-[5px] w-3 bg-[var(--text-strong,#161616)] opacity-80"
                        : isDone
                          ? "size-[5px] bg-[var(--text-strong,#161616)] opacity-40"
                          : "size-[5px] bg-[var(--text-strong,#161616)] opacity-15"
                    }`}
                  />
                );
              })}
            </span>
          </div>
        </div>

        <h3 className="m-0 font-serif text-[19px] font-medium leading-[1.28] tracking-[-0.015em] text-[var(--text-strong,#161616)]">
          {vm.topic}
        </h3>
        <p className="m-0 mt-0.5 text-[12.5px] leading-[1.48] text-[var(--text-muted,#666c75)]">
          Explain it simply to the junior engineer and watch for subtle misconceptions.
        </p>
      </section>
    );
  }

  if (!verdict) return null;

  const clampedScore = Math.max(0, Math.min(100, Math.round(verdict.score)));

  const toneText =
    verdict.level === "mastered"
      ? "text-[var(--sara-emerald-text,#047857)]"
      : verdict.level === "developing"
        ? "text-[var(--sara-amber-text,#b45309)]"
        : "text-[var(--sara-rose-text,#be123c)]";

  const toneBg =
    verdict.level === "mastered"
      ? "bg-[var(--sara-emerald-text,#059669)]"
      : verdict.level === "developing"
        ? "bg-[var(--sara-amber-text,#d97706)]"
        : "bg-[var(--sara-rose-text,#e11d48)]";

  const statusTextClass = (status: TeachbackInvariantStatus) =>
    status === "covered"
      ? "text-[var(--sara-emerald-text,#047857)]"
      : status === "partial"
        ? "text-[var(--sara-amber-text,#b45309)]"
        : "text-[var(--sara-rose-text,#be123c)]";

  return (
    <section
      data-testid="teachback-verdict-card"
      data-session-id={verdict.sessionId}
      data-level={verdict.level}
      className="mt-2.5 rounded-[16px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[color-mix(in_srgb,var(--surface-raised,#f7f8fa)_52%,var(--theme-bg-canvas,#fbfcfe))] p-5 sm:p-6"
    >
      {/* Editorial hero header: title + meta left, serif score numeral + thin meter right */}
      <div className="flex items-start justify-between gap-5">
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--text-muted,#666c75)]">
            <span
              data-testid="teachback-verdict-level"
              className={`inline-flex items-center gap-1.5 font-medium ${toneText}`}
            >
              <span className={`size-1.5 rounded-full ${toneBg}`} aria-hidden="true" />
              {vm.levelLabel}
            </span>
            <span aria-hidden="true" className="opacity-35">
              ·
            </span>
            <span className="tabular-nums">{vm.turnLabel}</span>
          </div>
          <h3 className="m-0 font-serif text-[23px] font-medium leading-[1.2] tracking-[-0.02em] text-[var(--text-strong,#161616)]">
            {vm.topic}
          </h3>
        </div>

        <div className="flex shrink-0 flex-col items-end pt-0.5">
          <div data-testid="teachback-verdict-score" className="flex items-baseline gap-0.5">
            <span className="font-serif text-[30px] font-medium leading-none tracking-[-0.03em] tabular-nums text-[var(--text-strong,#161616)]">
              {clampedScore}
            </span>
            <span className="text-[11.5px] tabular-nums text-[var(--text-muted,#666c75)]">
              /100
            </span>
          </div>
          <div
            aria-hidden="true"
            className="mt-2 h-[3px] w-16 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--text-strong,#161616)_10%,transparent)]"
          >
            <div
              className={`h-full rounded-full transition-all ${toneBg}`}
              style={{ width: `${clampedScore}%` }}
            />
          </div>
        </div>
      </div>

      {/* Misconception insight — calm quote rail directly below hero */}
      <div
        data-testid="teachback-misconception-panel"
        className={`mt-4 border-l-2 py-0.5 pl-3.5 ${
          verdict.misconceptionCaught
            ? "border-[var(--sara-emerald-stroke,rgba(5,150,105,0.45))]"
            : "border-[var(--sara-amber-stroke,rgba(217,119,6,0.45))]"
        }`}
      >
        <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-strong,#161616)]">
          {!verdict.misconceptionCaught && (
            <AlertCircle
              size={12.5}
              strokeWidth={2.1}
              className="text-[var(--sara-amber-text,#b45309)]"
              aria-hidden="true"
            />
          )}
          <span>{vm.misconceptionLabel}</span>
        </div>
        <p className="m-0 mt-0.5 text-[12.5px] leading-[1.52] text-[var(--text-muted,#666c75)]">
          {verdict.misconceptionSummary}
        </p>
      </div>

      {/* Rubric checks — quiet, open rows with aligned colored status text */}
      {verdict.invariants.length > 0 && (
        <div className="mt-5 border-t border-[var(--border-weak,rgba(0,0,0,0.065))] pt-4">
          <div className="mb-2.5 flex items-center justify-between text-[11px] font-medium text-[var(--text-muted,#666c75)]">
            <span>Rubric checks</span>
            <span className="tabular-nums">
              {vm.coveredCount}/{vm.invariantCount} covered
            </span>
          </div>
          <ul className="m-0 list-none space-y-3 p-0">
            {verdict.invariants.map((inv) => (
              <li
                key={inv.id}
                data-testid={`teachback-invariant-${inv.id}`}
                className="flex items-start gap-2.5 text-[12.5px]"
              >
                <span
                  aria-hidden="true"
                  className={`mt-[2px] flex size-[16px] shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--text-strong,#161616)_5.5%,transparent)] ${statusTextClass(inv.status)}`}
                >
                  {inv.status === "covered" ? (
                    <Check size={10} strokeWidth={2.6} />
                  ) : inv.status === "partial" ? (
                    <Minus size={10} strokeWidth={2.6} />
                  ) : (
                    <X size={10} strokeWidth={2.6} />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium leading-[1.35] text-[var(--text-strong,#161616)]">
                      {inv.statement}
                    </span>
                    <span className={`shrink-0 text-[11px] font-medium ${statusTextClass(inv.status)}`}>
                      {INVARIANT_LABELS[inv.status]}
                    </span>
                  </div>
                  <p className="m-0 mt-0.5 text-[12px] leading-[1.45] text-[var(--text-muted,#666c75)]">
                    {inv.evidence}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Strengths & Gaps — monochrome-led headings with quiet dots */}
      {(verdict.strengths.length > 0 || verdict.gaps.length > 0) && (
        <div className="mt-5 grid gap-5 border-t border-[var(--border-weak,rgba(0,0,0,0.065))] pt-4 sm:grid-cols-2">
          {verdict.strengths.length > 0 && (
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-weak,#52525b)]">
                <span
                  className="size-1.5 rounded-full bg-[var(--sara-emerald-text,#059669)] opacity-80"
                  aria-hidden="true"
                />
                <span>Strengths</span>
              </div>
              <ul className="m-0 list-none space-y-1 p-0 text-[12px] leading-[1.5] text-[var(--text-muted,#666c75)]">
                {verdict.strengths.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          {verdict.gaps.length > 0 && (
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-weak,#52525b)]">
                <span
                  className="size-1.5 rounded-full bg-[var(--sara-amber-text,#d97706)] opacity-80"
                  aria-hidden="true"
                />
                <span>Gaps to tighten</span>
              </div>
              <ul className="m-0 list-none space-y-1 p-0 text-[12px] leading-[1.5] text-[var(--text-muted,#666c75)]">
                {verdict.gaps.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Next step — quiet inline cue */}
      <div className="mt-4 flex items-start gap-2 border-t border-[var(--border-weak,rgba(0,0,0,0.065))] pt-3.5 text-[12.5px] leading-[1.5]">
        <Compass
          size={13.5}
          strokeWidth={1.85}
          className="mt-[3px] shrink-0 text-[var(--text-muted,#666c75)]"
          aria-hidden="true"
        />
        <div>
          <span className="font-medium text-[var(--text-strong,#161616)]">Next step: </span>
          <span className="text-[var(--text-muted,#666c75)]">{verdict.nextStep}</span>
        </div>
      </div>
    </section>
  );
};
