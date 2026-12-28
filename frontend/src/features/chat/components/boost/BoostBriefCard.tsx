import React, { useState } from "react";
import { ArrowRight, Check, Copy, Minus, Zap } from "lucide-react";
import { ExerciseText } from "../TextWithCodeBlocks";
import {
  formatBoostMarkdown,
  type BoostBriefPayload,
  type BoostCheckStatus,
  type BoostConfidence,
} from "./boostParser";

export interface BoostBriefCardProps {
  brief: BoostBriefPayload;
  onAskFollowUp?: (prompt: string) => void;
}

const CONFIDENCE_META: Record<
  BoostConfidence,
  { label: string; filled: number; text: string; bar: string; rail: string }
> = {
  high: {
    label: "High confidence",
    filled: 3,
    text: "text-[var(--sara-emerald-text,#047857)]",
    bar: "bg-[var(--sara-emerald-text,#059669)]",
    rail: "border-[var(--sara-emerald-stroke,rgba(5,150,105,0.48))]",
  },
  medium: {
    label: "Medium confidence",
    filled: 2,
    text: "text-[var(--sara-amber-text,#b45309)]",
    bar: "bg-[var(--sara-amber-text,#d97706)]",
    rail: "border-[var(--sara-amber-stroke,rgba(217,119,6,0.48))]",
  },
  low: {
    label: "Low confidence",
    filled: 1,
    text: "text-[var(--sara-rose-text,#be123c)]",
    bar: "bg-[var(--sara-rose-text,#e11d48)]",
    rail: "border-[var(--sara-rose-stroke,rgba(225,29,72,0.45))]",
  },
};

const CHECK_STATUS_META: Record<BoostCheckStatus, { label: string; tone: string }> = {
  verified: {
    label: "Verified",
    tone: "text-[var(--sara-emerald-text,#047857)]",
  },
  caution: {
    label: "Caution",
    tone: "text-[var(--sara-amber-text,#b45309)]",
  },
  open: {
    label: "Open",
    tone: "text-[var(--text-muted,#666c75)]",
  },
};

/**
 * Open-canvas, theme-safe `/boost` verification brief.
 * Separates the bottom-line conclusion, 3-step confidence signal, explicit verification
 * checks, key assumptions, and a 1-click "Stress-test →" adversarial follow-up.
 */
export const BoostBriefCard: React.FC<BoostBriefCardProps> = ({ brief, onAskFollowUp }) => {
  const [copied, setCopied] = useState(false);

  const conf = CONFIDENCE_META[brief.confidence];
  const verifiedCount = brief.checks.filter((c) => c.status === "verified").length;
  const hasChecks = brief.checks.length > 0;

  const handleCopy = () => {
    navigator.clipboard?.writeText(formatBoostMarkdown(brief)).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <section
      role="region"
      aria-label={`Verified brief: ${brief.title}`}
      data-testid="boost-brief-card"
      className="mt-2.5 rounded-[16px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[color-mix(in_srgb,var(--surface-raised,#f7f8fa)_52%,var(--theme-bg-canvas,#fbfcfe))] p-5 sm:p-6"
    >
      {/* Quiet top meta row with 3-tick confidence indicator */}
      <header className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--text-muted,#666c75)]">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex items-center gap-1 font-medium text-[var(--text-weak,#52525b)]">
            <Zap size={11.5} strokeWidth={2} aria-hidden="true" />
            Boost brief
          </span>
          <span aria-hidden="true" className="opacity-35">
            ·
          </span>
          <span
            data-testid="boost-confidence-badge"
            className={`inline-flex items-center gap-1.5 font-medium ${conf.text}`}
          >
            <span className="inline-flex items-center gap-[2.5px]" aria-hidden="true">
              {[1, 2, 3].map((step) => (
                <span
                  key={step}
                  className={`h-[3px] w-2.5 rounded-full ${
                    step <= conf.filled
                      ? conf.bar
                      : "bg-[color-mix(in_srgb,var(--text-strong,#161616)_14%,transparent)]"
                  }`}
                />
              ))}
            </span>
            {conf.label}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          {hasChecks && (
            <span className="tabular-nums text-[11px]" data-testid="boost-verified-count">
              {verifiedCount}/{brief.checks.length} verified
            </span>
          )}
          <button
            type="button"
            data-testid="boost-copy-button"
            onClick={handleCopy}
            className={`inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[11.5px] font-medium transition-colors ${
              copied
                ? "text-[var(--sara-emerald-text,#047857)]"
                : "text-[var(--text-muted,#666c75)] hover:text-[var(--text-strong,#161616)]"
            }`}
          >
            {copied ? <Check size={11.5} strokeWidth={2.3} /> : <Copy size={11} strokeWidth={1.9} />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </header>

      {/* Editorial serif title */}
      <h3 className="m-0 font-serif text-[21px] font-medium leading-[1.25] tracking-[-0.015em] text-[var(--text-strong,#161616)] [&_.exercise-text]:font-[inherit]">
        <ExerciseText text={brief.title} />
      </h3>

      {/* Bottom-line conclusion quote rail */}
      <div className={`mt-3.5 border-l-2 py-0.5 pl-3.5 ${conf.rail}`}>
        <div className="text-[13.5px] leading-[1.56] text-[var(--text-strong,#161616)]">
          <ExerciseText text={brief.conclusion} />
        </div>
      </div>

      {/* Verification checks — clean unboxed rows */}
      {hasChecks && (
        <div className="mt-4 border-t border-[var(--border-weak,rgba(0,0,0,0.065))] pt-3.5">
          <div className="mb-2 text-[11px] font-medium text-[var(--text-muted,#666c75)]">
            Verification checks
          </div>
          <ul className="m-0 list-none space-y-2 p-0" data-testid="boost-checks-list">
            {brief.checks.map((check, idx) => {
              const meta = CHECK_STATUS_META[check.status];
              return (
                <li
                  key={idx}
                  data-status={check.status}
                  className="flex items-start justify-between gap-3 text-[12.5px]"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className={`mt-[2px] flex size-[15px] shrink-0 items-center justify-center rounded-full ${
                        check.status === "verified"
                          ? "bg-[color-mix(in_srgb,var(--sara-emerald-text,#059669)_16%,transparent)] text-[var(--sara-emerald-text,#047857)]"
                          : check.status === "caution"
                            ? "bg-[color-mix(in_srgb,var(--sara-amber-text,#d97706)_16%,transparent)] text-[var(--sara-amber-text,#b45309)]"
                            : "border border-[color-mix(in_srgb,var(--text-muted,#666c75)_45%,transparent)]"
                      }`}
                    >
                      {check.status === "verified" ? (
                        <Check size={9.5} strokeWidth={2.8} />
                      ) : check.status === "caution" ? (
                        <Minus size={9.5} strokeWidth={2.8} />
                      ) : null}
                    </span>
                    <div className="min-w-0 leading-[1.45]">
                      <span className="font-medium text-[var(--text-strong,#161616)]">
                        <ExerciseText text={check.label} />
                      </span>
                      {check.note && (
                        <span className="text-[var(--text-muted,#666c75)]">
                          {" "}
                          — <ExerciseText text={check.note} />
                        </span>
                      )}
                    </div>
                  </div>
                  <span className={`shrink-0 text-[11px] font-medium ${meta.tone}`}>
                    {meta.label}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Key assumptions — quiet compact list */}
      {brief.assumptions.length > 0 && (
        <div className="mt-4 border-t border-[var(--border-weak,rgba(0,0,0,0.065))] pt-3.5">
          <div className="mb-1.5 text-[11px] font-medium text-[var(--text-muted,#666c75)]">
            Key assumptions
          </div>
          <ul className="m-0 list-none space-y-1 p-0 text-[12px] leading-[1.5] text-[var(--text-weak,#52525b)]">
            {brief.assumptions.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span aria-hidden="true" className="mt-[7px] size-1 shrink-0 rounded-full bg-[color-mix(in_srgb,var(--text-muted,#666c75)_55%,transparent)]" />
                <span>
                  <ExerciseText text={item} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Single calm open footer: next step left, adversarial stress-test pill right */}
      {(brief.nextStep || onAskFollowUp) && (
        <footer className="mt-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--border-weak,rgba(0,0,0,0.065))] pt-3.5">
          <span className="min-w-0 flex-1 text-[12px] leading-[1.45] text-[var(--text-weak,#52525b)]">
            {brief.nextStep ? (
              <>
                <span className="font-medium text-[var(--text-strong,#161616)]">Next: </span>
                <ExerciseText text={brief.nextStep} />
              </>
            ) : (
              <span className="text-[var(--text-muted,#666c75)]">
                Challenge this reasoning to uncover blind spots.
              </span>
            )}
          </span>
          {onAskFollowUp && (
            <button
              type="button"
              data-testid="boost-stresstest-button"
              onClick={() =>
                onAskFollowUp(
                  `Stress-test your conclusion "${brief.title}": identify the strongest counterargument, hidden failure mode, or scenario where this recommendation breaks.`
                )
              }
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-transparent px-3.5 py-1 text-[11.5px] font-medium text-[var(--text-weak,#52525b)] transition-colors hover:text-[var(--text-strong,#161616)]"
            >
              <span>Stress-test</span>
              <ArrowRight size={11.5} aria-hidden="true" />
            </button>
          )}
        </footer>
      )}
    </section>
  );
};
