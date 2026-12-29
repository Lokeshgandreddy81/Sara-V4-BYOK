import React from "react";
import { SubagentProgressIndicator } from "../SubagentProgressIndicator";

interface DiagramRenderingStateProps {
  title?: string;
  statusText?: string;
  badgeLabel?: string;
  ariaLabel?: string;
  testId?: string;
}

/**
 * Shared OpenCode-styled pre-render preview shown while diagrams stream or lay out,
 * replacing bare text pills with a calm Soft Radar indicator and schematic node-flow stage.
 */
export const DiagramRenderingState: React.FC<DiagramRenderingStateProps> = ({
  title,
  statusText = "Rendering diagram…",
  badgeLabel = "Diagram",
  ariaLabel,
  testId,
}) => {
  return (
    <section
      data-testid={testId}
      role="status"
      aria-live="polite"
      aria-label={ariaLabel || statusText}
      className="my-3.5 w-full min-w-0 rounded-xl bg-[var(--surface-raised,#fafafa)] p-3.5 select-none"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <SubagentProgressIndicator />
          {title ? (
            <span className="truncate text-[13px] font-[530] tracking-[-0.04px] text-[var(--text-strong,#161616)]">
              {title}
            </span>
          ) : null}
          {title ? (
            <span className="text-[12px] text-[var(--text-muted,#808080)]" aria-hidden="true">
              ·
            </span>
          ) : null}
          <span className="chat-diagram-rendering opencode-shimmer-text truncate text-[13px] font-[530] tracking-[-0.04px]">
            {statusText}
          </span>
        </div>
        {badgeLabel ? (
          <span className="shrink-0 rounded-full border-0 bg-[var(--surface-inset,#ededed)] px-2.5 py-0.5 text-[11px] font-[440] text-[var(--text-muted,#808080)]">
            {badgeLabel}
          </span>
        ) : null}
      </div>

      <div
        aria-hidden="true"
        className="mt-3 relative flex min-h-[136px] items-center justify-center overflow-hidden rounded-[8px] bg-[var(--surface-base,#ffffff)] px-4 py-6"
        style={{
          backgroundImage: "radial-gradient(var(--border-weak, #e5e7eb) 1px, transparent 1px)",
          backgroundSize: "18px 18px",
        }}
      >
        <div className="flex w-full max-w-[440px] items-center justify-between gap-2">
          <div className="flex h-10 w-[27%] flex-col justify-center gap-1.5 rounded-lg bg-[var(--surface-inset,#f2f2f2)] px-2.5 animate-pulse motion-reduce:animate-none">
            <div className="h-2 w-3/4 rounded-full bg-[var(--border-weak,#e2e2e2)]" />
            <div className="h-1.5 w-1/2 rounded-full bg-[var(--border-weak,#eaeaea)] opacity-70" />
          </div>

          <svg className="h-4 w-[10%] shrink-0 text-[var(--border-weak,#d4d4d8)]" viewBox="0 0 40 16" fill="none">
            <line
              x1="0"
              y1="8"
              x2="32"
              y2="8"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeDasharray="3 3"
            />
            <path
              d="M31 4.5L36 8L31 11.5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>

          <div className="flex h-11 w-[28%] flex-col justify-center gap-1.5 rounded-lg bg-[var(--surface-inset,#ededed)] px-2.5 animate-pulse [animation-delay:150ms] motion-reduce:animate-none">
            <div className="h-2 w-4/5 rounded-full bg-[var(--border-weak,#dcdcdc)]" />
            <div className="h-1.5 w-2/3 rounded-full bg-[var(--border-weak,#e5e5e5)] opacity-70" />
          </div>

          <svg className="h-4 w-[10%] shrink-0 text-[var(--border-weak,#d4d4d8)]" viewBox="0 0 40 16" fill="none">
            <line
              x1="0"
              y1="8"
              x2="32"
              y2="8"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeDasharray="3 3"
            />
            <path
              d="M31 4.5L36 8L31 11.5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>

          <div className="flex h-10 w-[27%] flex-col justify-center gap-1.5 rounded-lg bg-[var(--surface-inset,#f2f2f2)] px-2.5 animate-pulse [animation-delay:300ms] motion-reduce:animate-none">
            <div className="h-2 w-3/4 rounded-full bg-[var(--border-weak,#e2e2e2)]" />
            <div className="h-1.5 w-1/2 rounded-full bg-[var(--border-weak,#eaeaea)] opacity-70" />
          </div>
        </div>
      </div>
    </section>
  );
};
