import React, { useState } from "react";
import { ArrowRight, Check, ChevronDown, Copy, RotateCcw } from "lucide-react";
import {
  formatGrillMeBriefMarkdown,
  type GrillMeBriefPayload,
  type GrillMeDecision,
} from "./grillMeParser";

export interface GrillMeBriefCardProps {
  brief: GrillMeBriefPayload;
  disabled?: boolean;
  onProceedToPlan?: (brief: GrillMeBriefPayload) => void;
  onReopenDecision?: (decision: GrillMeDecision, brief: GrillMeBriefPayload) => void;
  onAskOneMore?: (brief: GrillMeBriefPayload) => void;
}

/**
 * Calm, open completion brief for `/grill-me`: airy padding, no heavy gridlines
 * or gray footer slabs, subtle hover-reveal `Edit`, and a single pill CTA.
 */
export const GrillMeBriefCard: React.FC<GrillMeBriefCardProps> = ({
  brief,
  disabled = false,
  onProceedToPlan,
  onReopenDecision,
  onAskOneMore,
}) => {
  const [copied, setCopied] = useState(false);
  const [showNotes, setShowNotes] = useState(false);

  const deferredCount = brief.deferred?.length ?? 0;
  const assumptionsCount = brief.assumptions?.length ?? 0;
  const notesCount = deferredCount + assumptionsCount;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatGrillMeBriefMarkdown(brief));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  return (
    <div
      role="region"
      aria-label={`Alignment brief: ${brief.title}`}
      data-testid="grill-me-brief-card"
      className="mt-2.5 rounded-[16px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[color-mix(in_srgb,var(--surface-raised,#f7f8fa)_52%,var(--theme-bg-canvas,#fbfcfe))] p-5 sm:p-6"
    >
      {/* Header */}
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2 text-[11.5px] text-[var(--text-muted,#666c75)]">
            <span className="font-medium text-[var(--sara-emerald-text,#047857)]">
              Alignment brief
            </span>
            <span aria-hidden="true" className="opacity-40">
              ·
            </span>
            <span className="tabular-nums">
              {brief.decisions.length} decided
              {deferredCount > 0 ? ` · ${deferredCount} deferred` : ""}
            </span>
          </div>
          <h3 className="m-0 font-serif text-[21px] font-medium leading-[1.25] tracking-[-0.015em] text-[var(--text-strong,#161616)]">
            {brief.title || "Alignment Brief"}
          </h3>
        </div>
        <button
          type="button"
          data-testid="grill-me-copy-brief"
          onClick={() => void handleCopy()}
          className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium transition-colors hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_6%,transparent)] ${
            copied
              ? "text-[var(--sara-emerald-text,#047857)]"
              : "text-[var(--text-muted,#666c75)] hover:text-[var(--text-strong,#161616)]"
          }`}
        >
          {copied ? (
            <>
              <Check size={12} strokeWidth={2.3} aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <Copy size={12} strokeWidth={1.8} aria-hidden="true" />
              Copy
            </>
          )}
        </button>
      </div>

      {/* Airy decision list — zero gridlines */}
      <div className="space-y-1">
        {brief.decisions.map((decision) => (
          <div
            key={`${decision.id}-${decision.area}`}
            className="group -mx-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 rounded-[10px] px-2.5 py-2 text-[12.5px] transition-colors hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_3.5%,transparent)] sm:flex-nowrap sm:items-center"
          >
            <span className="w-[100px] shrink-0 truncate text-[var(--text-muted,#666c75)]">
              {decision.area}
            </span>
            <span
              className="min-w-0 flex-1 font-medium text-[var(--text-strong,#161616)]"
              title={
                decision.rationale ? `${decision.choice} — ${decision.rationale}` : decision.choice
              }
            >
              {decision.choice}
            </span>
            {onReopenDecision && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onReopenDecision(decision, brief)}
                aria-label={`Edit ${decision.id} ${decision.area}`}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted,#666c75)] opacity-0 transition-all hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_6%,transparent)] hover:text-[var(--text-strong,#161616)] focus-visible:opacity-100 group-hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-30 max-sm:opacity-75"
              >
                <RotateCcw size={10} strokeWidth={2} aria-hidden="true" />
                Edit
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Subtle notes toggle */}
      {notesCount > 0 && (
        <div className="mt-3 pt-2">
          <button
            type="button"
            aria-expanded={showNotes}
            data-testid="grill-me-notes-toggle"
            onClick={() => setShowNotes((prev) => !prev)}
            className="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[12px] text-[var(--text-muted,#666c75)] transition-colors hover:text-[var(--text-strong,#161616)]"
          >
            <span className="tabular-nums">
              {notesCount} {notesCount === 1 ? "note" : "notes"} &amp; assumptions
            </span>
            <ChevronDown
              size={12.5}
              strokeWidth={1.9}
              aria-hidden="true"
              className={`transition-transform duration-150 ${showNotes ? "rotate-180" : ""}`}
            />
          </button>
          {showNotes && (
            <div className="mt-2.5 space-y-2.5 border-l-2 border-[var(--border-weak,rgba(0,0,0,0.12))] pl-3.5 text-[12px] leading-[1.5] text-[var(--text-muted,#666c75)]">
              {brief.assumptions && brief.assumptions.length > 0 && (
                <div>
                  <div className="mb-0.5 text-[11px] font-medium text-[var(--text-weak,#52525b)]">
                    Assumptions
                  </div>
                  <ul className="m-0 list-none space-y-0.5 p-0">
                    {brief.assumptions.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
              {brief.deferred && brief.deferred.length > 0 && (
                <div>
                  <div className="mb-0.5 text-[11px] font-medium text-[var(--text-weak,#52525b)]">
                    Deferred
                  </div>
                  <ul className="m-0 list-none space-y-0.5 p-0">
                    {brief.deferred.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Open footer */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        {onAskOneMore ? (
          <button
            type="button"
            disabled={disabled}
            data-testid="grill-me-ask-more"
            onClick={() => onAskOneMore(brief)}
            className="cursor-pointer border-0 bg-transparent p-0 text-[12px] text-[var(--text-muted,#666c75)] transition-colors hover:text-[var(--text-strong,#161616)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            Ask one more
          </button>
        ) : (
          <span />
        )}
        {onProceedToPlan && (
          <button
            type="button"
            disabled={disabled}
            data-testid="grill-me-proceed-plan"
            onClick={() => onProceedToPlan(brief)}
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full border-0 bg-[var(--text-strong,#161616)] px-4 py-1.5 text-[12px] font-medium text-[var(--surface-base,#ffffff)] transition-opacity hover:opacity-88 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <span>Proceed to /plan</span>
            <ArrowRight size={12.5} strokeWidth={2.2} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
};
