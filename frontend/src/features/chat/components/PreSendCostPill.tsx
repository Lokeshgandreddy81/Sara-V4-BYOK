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
        className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 select-none"
        title={`Browser-direct local model (${localModelName || "local"}) — zero API cost`}
        data-testid="pre-send-cost-pill"
      >
        <Coins className="h-3 w-3 shrink-0" />
        <span>Local · ₹0</span>
      </span>
    );
  }

  const hasDraft = draftText.trim().length > 0 || attachmentChars > 0;
  if (!hasDraft && !estimate.warning) {
    return null;
  }

  const hasWarning = Boolean(estimate.warning);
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
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium select-none transition-colors ${
        hasWarning
          ? "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300"
          : "border-black/10 bg-black/[0.04] text-neutral-700 dark:border-white/15 dark:bg-white/[0.06] dark:text-neutral-300"
      }`}
      title={tooltipParts.join(" · ")}
      data-testid="pre-send-cost-pill"
    >
      {hasWarning ? (
        <AlertTriangle className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
      ) : (
        <Coins className="h-3 w-3 shrink-0 opacity-75" />
      )}
      <span className="max-w-[140px] truncate">{estimate.formattedLabel}</span>
    </span>
  );
};
