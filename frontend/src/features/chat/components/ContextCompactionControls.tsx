import React from "react";
import { CircleAlert } from "lucide-react";
import { OPENCODE_QUESTION_GHOST_BTN } from "./intelligent-ui/OpenCodeQuestionCard";
import { SubagentProgressIndicator } from "./SubagentProgressIndicator";

export interface ContextCompactionControlsProps {
  temporary: boolean;
  status: string;
  nearLimit: boolean;
  canCompact: boolean;
  compacting: boolean;
  onCompact: () => void;
  onCancel: () => void;
}

export function ContextCompactionControls(props: ContextCompactionControlsProps) {
  if (props.temporary) return null;

  if (props.compacting) {
    return (
      <div
        data-testid="context-compaction-controls"
        className="mx-auto mb-2 flex h-8 w-fit max-w-[calc(100%-2rem)] items-center gap-2.5 rounded-[10px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 text-[12px] text-[var(--text-weak,#5c5c5c)] shadow-[0_2px_10px_rgba(0,0,0,0.08)]"
      >
        <span role="status" aria-live="polite" className="flex min-w-0 items-center gap-2">
          <SubagentProgressIndicator />
          <span className="truncate font-medium">Compacting context…</span>
        </span>
        <span aria-hidden="true" className="h-3 w-[1px] shrink-0 bg-[var(--border-weak,rgba(0,0,0,0.1))]" />
        <button
          type="button"
          onClick={props.onCancel}
          className={`${OPENCODE_QUESTION_GHOST_BTN} shrink-0 px-1.5 py-0.5 text-[11.5px] font-medium text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)]`}
        >
          Cancel
        </button>
      </div>
    );
  }

  if (!props.nearLimit || !props.canCompact) return null;

  return (
    <div
      data-testid="context-compaction-controls"
      className="mx-auto mb-2 flex h-8 w-fit max-w-[calc(100%-2rem)] items-center gap-2.5 rounded-[10px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 text-[12px] text-[var(--text-weak,#5c5c5c)] shadow-[0_2px_10px_rgba(0,0,0,0.08)]"
    >
      <span role="status" aria-live="polite" className="flex min-w-0 items-center gap-2">
        <CircleAlert
          aria-hidden="true"
          className="size-3.5 shrink-0 text-[var(--text-muted,#808080)]"
        />
        <span className="truncate">Context is getting close to its limit</span>
      </span>
      <span aria-hidden="true" className="h-3 w-[1px] shrink-0 bg-[var(--border-weak,rgba(0,0,0,0.1))]" />
      <button
        type="button"
        onClick={props.onCompact}
        className={`${OPENCODE_QUESTION_GHOST_BTN} shrink-0 px-1.5 py-0.5 text-[11.5px] font-medium text-[var(--text-strong,#161616)]`}
      >
        Compact context
      </button>
    </div>
  );
}
