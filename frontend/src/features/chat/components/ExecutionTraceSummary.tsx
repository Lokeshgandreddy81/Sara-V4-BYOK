import React, { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { ChatMessage } from "./chatTypes";
import { deriveExecutionTraceView } from "../state/executionTrace";

interface ExecutionTraceSummaryProps {
  message: ChatMessage;
  isLatest?: boolean;
  onOpenReviewPane?: (messageId: string) => void;
}

/**
 * Compact Codex-style execution trace bar: concise timing + tool call summary,
 * optional token breakdown (input / cached / output), and output deltas.
 */
export const ExecutionTraceSummary: React.FC<ExecutionTraceSummaryProps> = ({
  message,
  isLatest = false,
  onOpenReviewPane,
}) => {
  const [expanded, setExpanded] = useState(false);
  const trace = deriveExecutionTraceView(message);
  if (!trace) return null;

  const hasSubstantiveActivity =
    trace.deltas.length > 0 ||
    trace.toolSummaries.length > 0 ||
    Boolean(trace.durationLabel);

  if (!hasSubstantiveActivity) return null;

  return (
    <div className={isLatest ? "chat-thinking-status" : ""}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setExpanded((open) => !open)}
          aria-expanded={expanded}
          className="inline-flex items-center gap-1.5 rounded-full py-0.5 text-[12px] font-[440] text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] select-none leading-5 tabular-nums border-0 bg-transparent cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
        >
          <span className="leading-5">{trace.headline}</span>
          <ChevronDown
            size={12}
            aria-hidden="true"
            className={`text-[var(--text-muted,#808080)] transition-transform duration-150 ${
              expanded ? "rotate-180" : ""
            }`}
          />
        </button>
      </div>

      {expanded && (
        <div
          className="mt-1.5 space-y-1.5 rounded-[8px] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-[12px] text-[var(--text-weak,#5c5c5c)]"
          aria-label="Run details"
        >
          {trace.tokens && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              <span className="text-[var(--text-muted)]">Tokens</span>
              <span className="text-[var(--text-strong)]">
                {trace.tokens.inputLabel} in
                {trace.tokens.cachedLabel
                  ? ` · ${trace.tokens.cachedLabel} cached${
                      trace.tokens.cacheHitPercent !== undefined
                        ? ` (${trace.tokens.cacheHitPercent}%)`
                        : ""
                    }`
                  : ""}
                {` · ${trace.tokens.outputLabel} out`}
              </span>
            </div>
          )}

          {trace.deltas.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
              <span className="text-[var(--text-muted)]">Outputs</span>
              {trace.deltas.slice(0, 4).map((diff) => (
                <button
                  key={diff.id}
                  type="button"
                  onClick={() => onOpenReviewPane?.(message.id)}
                  className="inline-flex items-center gap-1 rounded-md border-0 bg-[var(--surface-inset)] px-1.5 py-0.5 text-[11.5px] text-[var(--text-strong)] transition-colors hover:bg-[var(--surface-base)] cursor-pointer"
                >
                  <span className="truncate max-w-[150px]">{diff.title}</span>
                  <span className="font-mono text-[10.5px] text-emerald-500">
                    +{diff.linesAdded}
                  </span>
                </button>
              ))}
              {onOpenReviewPane && (
                <button
                  type="button"
                  onClick={() => onOpenReviewPane(message.id)}
                  className="text-[11.5px] font-medium text-[var(--text-weak)] hover:text-[var(--text-strong)] border-0 bg-transparent cursor-pointer transition-colors"
                >
                  Review →
                </button>
              )}
            </div>
          )}

          {trace.toolSummaries.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 tabular-nums">
              <span className="font-medium text-[var(--text-strong)] mr-1">Tools</span>
              {trace.toolSummaries.map((tool, index) => (
                <span
                  key={`${tool.name}-${index}`}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-weak)] bg-[var(--surface-base)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-weak)]"
                  title={tool.summary}
                >
                  <span className="font-mono text-[var(--text-strong)]">{tool.name}</span>
                  {tool.durationLabel && (
                    <span className="text-[var(--text-muted)]">{tool.durationLabel}</span>
                  )}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
