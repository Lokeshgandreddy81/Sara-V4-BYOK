import React from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";

export interface InThreadFindBarProps {
  query: string;
  activeMatchIndex: number;
  matchCount: number;
  totalOccurrences: number;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onQueryChange: (query: string) => void;
  onNext: () => void;
  onPrevious: () => void;
  onClose: () => void;
}

/** Floating find-in-conversation bar positioned over the active chat thread. */
export const InThreadFindBar: React.FC<InThreadFindBarProps> = ({
  query,
  activeMatchIndex,
  matchCount,
  totalOccurrences,
  inputRef,
  onQueryChange,
  onNext,
  onPrevious,
  onClose,
}) => {
  const hasQuery = query.trim().length > 0;
  const hasMatches = matchCount > 0;

  return (
    <div
      role="search"
      aria-label="Find in conversation"
      data-testid="in-thread-find-bar"
      className="absolute right-4 top-24 z-30 flex items-center gap-1 rounded-[10px] border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] px-2.5 py-1.5 shadow-[0_6px_20px_rgba(0,0,0,0.14)] max-sm:left-3 max-sm:right-3"
    >
      <Search size={14} className="shrink-0 text-[var(--text-muted,#808080)]" aria-hidden="true" />
      <input
        ref={inputRef}
        data-testid="in-thread-find-input"
        type="text"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (e.shiftKey) {
              onPrevious();
            } else {
              onNext();
            }
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          }
        }}
        placeholder="Find in chat…"
        aria-label="Find in conversation"
        className="w-44 min-w-0 bg-transparent px-1 text-[13px] text-[var(--text-strong,#161616)] placeholder:text-[var(--text-muted,#808080)] outline-none border-0 max-sm:w-auto max-sm:flex-1"
      />
      {hasQuery && (
        <span
          data-testid="in-thread-find-count"
          className="shrink-0 px-1 text-[11px] font-mono tabular-nums text-[var(--text-muted,#808080)]"
          aria-live="polite"
          title={
            totalOccurrences > 0
              ? `${totalOccurrences} occurrences across ${matchCount} messages`
              : "No matches"
          }
        >
          {hasMatches ? `${activeMatchIndex + 1} / ${matchCount}` : "0 / 0"}
        </span>
      )}
      <button
        type="button"
        onClick={onPrevious}
        disabled={!hasMatches}
        aria-label="Previous match"
        title="Previous match (Shift+Enter)"
        data-testid="in-thread-find-prev"
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-muted,#808080)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#a3a3a3)]"
      >
        <ChevronUp size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onNext}
        disabled={!hasMatches}
        aria-label="Next match"
        title="Next match (Enter)"
        data-testid="in-thread-find-next"
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-muted,#808080)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#a3a3a3)]"
      >
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close find"
        title="Close (Escape)"
        data-testid="in-thread-find-close"
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-muted,#808080)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#a3a3a3)]"
      >
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
};
