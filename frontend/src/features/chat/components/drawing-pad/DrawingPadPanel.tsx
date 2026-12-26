import React from "react";
import { X } from "lucide-react";
import type { DrawingReference } from "../../state/drawingSubmission";
import { DrawingPadCard } from "./DrawingPadCard";
import { isDrawingPending, type DrawingCanvasSnapshot } from "./drawingState";

export interface DrawingPadPanelProps {
  state: DrawingCanvasSnapshot;
  onStateChange: (next: DrawingCanvasSnapshot) => void;
  reference: DrawingReference | null;
  onClose: () => void;
  /** Where it is shown. */
  className?: string;
}

/**
 * The /draw sheet. Ink is never sent from here: it rides along with the learner's
 * next message. Closing keeps the drawing.
 */
export const DrawingPadPanel: React.FC<DrawingPadPanelProps> = ({
  state,
  onStateChange,
  reference,
  onClose,
  className = "",
}) => {
  const pending = isDrawingPending(state);
  return (
    <aside
      data-testid="drawing-pad-panel"
      aria-label="Drawing pad"
      className={`flex flex-col gap-2 rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] p-3 shadow-lg ${className}`}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="m-0 font-serif text-[17px] font-medium text-[var(--text-strong,#161616)]">
            Draw
          </h2>
          <span
            data-testid="drawing-pad-status"
            className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] px-2 py-0.5 text-[11px] text-[var(--text-muted,#737373)]"
          >
            {pending ? "Sent with your next message" : "Nothing to send"}
          </span>
        </div>
        <button
          type="button"
          aria-label="Close drawing pad"
          data-testid="drawing-pad-close"
          onClick={onClose}
          className="inline-flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-raised,#f5f5f5)] cursor-pointer"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </header>
      <DrawingPadCard
        title="Your working"
        prompt="Sketch your thinking. It is attached to the next message you send."
        state={state}
        onStateChange={onStateChange}
        showSubmit={false}
        reference={
          reference ? (
            <div
              data-testid="drawing-pad-reference"
              className="rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-3 py-2 text-[13px] text-[var(--text-strong,#161616)]"
            >
              <p className="m-0 text-[11px] uppercase tracking-wide text-[var(--text-muted,#737373)]">
                {reference.heading}
              </p>
              <p className="m-0 mt-0.5 whitespace-pre-wrap">{reference.text}</p>
              {reference.options.length > 0 && (
                <ol className="m-0 mt-1 list-[upper-alpha] pl-5 text-[12px]">
                  {reference.options.map((option, index) => (
                    <li key={`${index}-${option}`}>{option}</li>
                  ))}
                </ol>
              )}
            </div>
          ) : null
        }
      />
    </aside>
  );
};
