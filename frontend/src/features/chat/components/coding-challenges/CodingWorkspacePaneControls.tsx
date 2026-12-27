import React from "react";
import { X } from "lucide-react";

export type CodingWorkspacePane = "problem" | "code" | "sara";

export interface CodingWorkspacePaneControlsProps {
  activePane: CodingWorkspacePane;
  onSelectPane: (pane: CodingWorkspacePane) => void;
  showSara?: boolean | undefined;
  onClose?: (() => void) | undefined;
}

const PANE_LABELS: ReadonlyArray<{ id: CodingWorkspacePane; label: string }> = [
  { id: "problem", label: "Problem" },
  { id: "code", label: "Code" },
  { id: "sara", label: "Sara" },
];

/** Compact, explicit pane switches for the medium and narrow coding workspace. */
export const CodingWorkspacePaneControls: React.FC<CodingWorkspacePaneControlsProps> = ({
  activePane,
  onSelectPane,
  showSara = true,
  onClose,
}) => (
  <div
    role="group"
    aria-label="Coding workspace panes"
    data-testid="coding-workspace-pane-controls"
    data-show-sara={showSara ? "true" : "false"}
    className="coding-workspace-pane-controls flex shrink-0 items-center gap-1 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-5 py-2"
  >
    {PANE_LABELS.filter(({ id }) => showSara || id !== "sara").map(({ id, label }) => (
      <button
        key={id}
        type="button"
        aria-label={`Show ${label} pane`}
        aria-pressed={activePane === id}
        aria-controls={`coding-workspace-${id}`}
        data-testid={`coding-workspace-select-${id}`}
        onClick={() => onSelectPane(id)}
        className={`coding-challenge-compact-btn inline-flex h-8 cursor-pointer items-center justify-center rounded-lg border border-transparent px-3 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#3b5cf6)] ${
          activePane === id
            ? "bg-[var(--surface-inset,#ededed)] text-[var(--text-strong,#161616)]"
            : "bg-transparent text-[var(--text-weak,#52525b)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#161616)]"
        }`}
      >
        {label}
      </button>
    ))}
    {onClose && (
      <button
        type="button"
        aria-label="Close coding workspace"
        data-testid="coding-workspace-close"
        onClick={onClose}
        className="coding-challenge-compact-btn ml-auto inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border-0 bg-transparent px-2.5 text-[12.5px] font-medium text-[var(--text-weak,#52525b)] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#3b5cf6)]"
      >
        <X size={14} aria-hidden="true" />
        Close
      </button>
    )}
  </div>
);
