import React, { useMemo } from "react";
import { AlertTriangle, Coins } from "lucide-react";
import { estimatePreSendCost } from "../services/preSendCostEstimator";

export interface PreSendCostPillProps {
  modelId: string;
  draftText: string;
  historyChars: number;
  attachmentChars: number;
  isLocalModelActive?: boolean;
  localModelName?: string;
}

export const PreSendCostPill: React.FC<PreSendCostPillProps> = ({
  modelId,
  draftText,
  historyChars,
  attachmentChars,
  isLocalModelActive = false,
  localModelName,
}) => {
  const estimate = useMemo(
    () =>
      estimatePreSendCost({
        modelId,
        draftText,
        historyChars,
        attachmentChars,
      }),
    [modelId, draftText, historyChars, attachmentChars],
  );

  if (isLocalModelActive) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full border-0 bg-[var(--surface-inset,#f2f2f2)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] select-none"
        title={`Browser-direct local model (${localModelName || "local"}) — zero API cost`}
        data-testid="pre-send-cost-pill"
      >
        <Coins className="h-3 w-3 shrink-0 opacity-75" />
        <span>Local · ₹0</span>
      </span>
    );
  }

  const hasDraft = draftText.trim().length > 0 || attachmentChars > 0;
  const hasWarning = Boolean(estimate.warning);
  if (!hasDraft && !hasWarning) {
    return null;
  }

  // Keep the composer calm on trivial free prompts; show cost when paid, large, or warned.
  if (
    !hasWarning &&
    estimate.estimatedInputTokens < 1000 &&
    attachmentChars === 0 &&
    estimate.formattedLabel.startsWith("Free")
  ) {
    return null;
  }

  const tooltipParts = [
    `${estimate.modelName}`,
    `~${estimate.estimatedInputTokens.toLocaleString()} in / ~${estimate.estimatedOutputTokens.toLocaleString()} out tokens`,
    estimate.formattedLabel,
  ];
  if (estimate.warning) {
    tooltipParts.push(estimate.warning);
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border-0 px-2 py-0.5 text-[11px] font-medium select-none transition-colors bg-[var(--surface-inset,#f2f2f2)] ${
        hasWarning
          ? "text-[var(--text-strong,#161616)]"
          : "text-[var(--text-weak,#5c5c5c)]"
      }`}
      title={tooltipParts.join(" · ")}
      data-testid="pre-send-cost-pill"
    >
      {hasWarning ? (
        <AlertTriangle className="h-3 w-3 shrink-0 opacity-85" />
      ) : (
        <Coins className="h-3 w-3 shrink-0 opacity-75" />
      )}
      <span className="max-w-[140px] truncate">{estimate.formattedLabel}</span>
    </span>
  );
};
