import React, { useState } from "react";
import { Check, ChevronDown, Circle, X } from "lucide-react";
import type { PinnedPlanView } from "../state/pinnedPlanBanner";
import { SubagentProgressIndicator } from "./SubagentProgressIndicator";

interface PinnedPlanBannerProps {
  plan: PinnedPlanView;
}

export const PinnedPlanBanner: React.FC<PinnedPlanBannerProps> = ({ plan }) => {
  const [expanded, setExpanded] = useState(false);
  const seconds = Math.max(0, Math.floor(plan.elapsedSeconds));
  const timer = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(
    seconds % 60
  ).padStart(2, "0")}`;

  return (
    <div
      data-testid="pinned-plan-banner"
      role="status"
      aria-live="polite"
      className="relative z-20 shrink-0 border-b border-black/[0.08] bg-white/95 backdrop-blur-sm"
    >
      <div className="chat-content-column py-2">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <SubagentProgressIndicator />
            <span className="truncate text-[13px] font-[530] tracking-[-0.04px] text-[var(--text-strong,#161616)]">
              {plan.focusPhrase}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {plan.totalCount > 0 && (
              <span className="rounded-[5px] bg-[var(--surface-raised,#fafafa)] px-2 py-0.5 text-[11px] font-[440] text-[var(--text-weak,#5c5c5c)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)] tabular-nums">
                {plan.completedCount}/{plan.totalCount} steps
              </span>
            )}
            <span className="font-mono text-[11px] text-[var(--text-muted,#808080)] tabular-nums">
              {timer}
            </span>
            {plan.steps.length > 0 && (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                aria-expanded={expanded}
                aria-label={expanded ? "Hide step checklist" : "Show step checklist"}
                className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--text-muted,#808080)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7698fd]"
              >
                <ChevronDown
                  size={13}
                  className={`transition-transform ${expanded ? "rotate-180" : ""}`}
                />
              </button>
            )}
          </div>
        </div>
        {expanded && plan.steps.length > 0 && (
          <ol className="mt-2 space-y-1 rounded-[8px] bg-[var(--surface-raised,#fafafa)] px-3 py-2 shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)]">
            {plan.steps.map((step) => (
              <li
                key={step.id}
                className="flex items-center gap-2 text-[12px] text-[var(--text-weak,#5c5c5c)]"
              >
                {step.status === "done" ? (
                  <Check size={12} className="shrink-0 text-[var(--accent-brand,#3b5cf6)]" />
                ) : step.status === "in_progress" ? (
                  <SubagentProgressIndicator />
                ) : step.status === "failed" ? (
                  <X size={12} className="shrink-0 text-[var(--text-weak,#5c5c5c)]" />
                ) : (
                  <Circle size={10} className="shrink-0 text-[var(--text-muted,#c9c9c9)]" />
                )}
                <span
                  className={
                    step.status === "done"
                      ? "text-[var(--text-muted,#808080)] line-through"
                      : step.status === "in_progress"
                        ? "font-[530] text-[var(--text-strong,#161616)]"
                        : "text-[var(--text-weak,#5c5c5c)]"
                  }
                >
                  {step.title}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
};
