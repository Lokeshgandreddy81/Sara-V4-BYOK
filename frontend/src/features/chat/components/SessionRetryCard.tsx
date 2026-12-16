import React, { useEffect, useState } from "react";
import { AlertTriangle, Square } from "lucide-react";
import type { TurnRetryState } from "../state/turnPhase";
import { OPENCODE_QUESTION_NEUTRAL_BTN } from "./intelligent-ui/OpenCodeQuestionCard";

interface SessionRetryCardProps {
  retry: TurnRetryState;
  onCancel?: () => void;
}

export const SessionRetryCard: React.FC<SessionRetryCardProps> = ({ retry, onCancel }) => {
  const [secondsLeft, setSecondsLeft] = useState(() =>
    Math.max(0, Math.round((retry.nextAt - Date.now()) / 1000))
  );

  useEffect(() => {
    const update = () => {
      setSecondsLeft(Math.max(0, Math.round((retry.nextAt - Date.now()) / 1000)));
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [retry.nextAt]);

  const truncatedMessage =
    retry.message.length > 80 ? `${retry.message.slice(0, 80)}…` : retry.message;

  const countdownLabel =
    secondsLeft > 0
      ? `Retrying (attempt ${retry.attempt}) in ${secondsLeft}s…`
      : `Retrying (attempt ${retry.attempt}) now…`;

  return (
    <div
      role="status"
      aria-live="polite"
      className="mt-2 flex items-start justify-between gap-3 rounded-[10px] border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] px-3.5 py-2.5 text-[13px] text-[var(--text-strong,#161616)] shadow-[0_1px_2px_-1px_rgba(0,0,0,0.08)]"
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <AlertTriangle
          size={14}
          className="mt-0.5 shrink-0 text-[var(--text-weak,#5c5c5c)]"
          strokeWidth={1.8}
        />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p
            className="truncate text-[13px] font-[530] tracking-[-0.04px] text-[var(--text-strong,#161616)]"
            title={retry.message}
          >
            {truncatedMessage}
          </p>
          <p className="text-[12px] font-[440] text-[var(--text-muted,#808080)] tabular-nums">
            {countdownLabel}
          </p>
        </div>
      </div>
      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          className={`${OPENCODE_QUESTION_NEUTRAL_BTN} shrink-0 gap-1.5 px-2.5 py-1 text-[12px]`}
          aria-label="Cancel retry"
        >
          <Square size={10} className="fill-current" />
          Stop
        </button>
      )}
    </div>
  );
};
