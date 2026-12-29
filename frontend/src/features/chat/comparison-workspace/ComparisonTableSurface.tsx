import React, { useState } from "react";
import { ArrowLeftRight, ListPlus } from "lucide-react";
import type { ComparisonTablePayload } from "@charan-interiors/contracts";
import { isIntelligentUiV1Enabled } from "../intelligentUiFeatureFlag.js";
import { EducationalTableRenderer } from "../components/intelligent-ui/EducationalTableRenderer.js";
import { ComparisonWorkspace } from "./ComparisonWorkspace.js";
import {
  comparisonPayloadToWorkspace,
  ComparisonWorkspaceProvider,
  useComparisonWorkspace,
} from "./comparisonWorkspaceState.js";

export function resolveComparisonTableSurface(
  payload: ComparisonTablePayload,
  featureEnabled: boolean
): "legacy" | "workspace" {
  return featureEnabled && comparisonPayloadToWorkspace(payload) ? "workspace" : "legacy";
}

export const ComparisonTableSurface: React.FC<{
  data: ComparisonTablePayload;
  userId?: string | null;
  onSelectSuggestion?: (prompt: string) => void;
  onSaveRecommendationAsTask?: (
    recommendation: NonNullable<ComparisonTablePayload["recommendation"]>
  ) => void;
}> = ({ data, userId = null, onSelectSuggestion, onSaveRecommendationAsTask }) => {
  if (resolveComparisonTableSurface(data, isIntelligentUiV1Enabled()) === "legacy") {
    return (
      <div className="chat-breakout-surface space-y-3">
        <EducationalTableRenderer data={data} />
        <RecommendationTaskAction
          recommendation={data.recommendation}
          onSaveRecommendationAsTask={onSaveRecommendationAsTask}
        />
      </div>
    );
  }

  const initialData = comparisonPayloadToWorkspace(data);
  if (!initialData) {
    return (
      <div className="chat-breakout-surface space-y-3">
        <EducationalTableRenderer data={data} />
        <RecommendationTaskAction
          recommendation={data.recommendation}
          onSaveRecommendationAsTask={onSaveRecommendationAsTask}
        />
      </div>
    );
  }

  return (
    <div className="chat-breakout-surface space-y-3">
      <ComparisonWorkspaceProvider initialData={initialData}>
        <WorkspaceWithTextSwitch
          data={initialData}
          userId={userId}
          onSelectSuggestion={onSelectSuggestion}
        />
      </ComparisonWorkspaceProvider>
      <RecommendationTaskAction
        recommendation={data.recommendation}
        onSaveRecommendationAsTask={onSaveRecommendationAsTask}
      />
    </div>
  );
};

const RecommendationTaskAction: React.FC<{
  recommendation?: ComparisonTablePayload["recommendation"];
  onSaveRecommendationAsTask?: (
    recommendation: NonNullable<ComparisonTablePayload["recommendation"]>
  ) => void;
}> = ({ recommendation, onSaveRecommendationAsTask }) => {
  if (!recommendation || !onSaveRecommendationAsTask) return null;
  return (
    <button
      type="button"
      onClick={() => onSaveRecommendationAsTask(recommendation)}
      className="inline-flex min-h-11 items-center gap-2 rounded-full border-0 bg-[var(--surface-inset,#f5f5f5)] px-4 py-2 text-xs font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-inset,#e7e7e7)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)]"
      aria-label={`Draft a task from the recommendation for ${recommendation.optionId}`}
    >
      <ListPlus size={14} aria-hidden="true" />
      Add recommendation as task
    </button>
  );
};

const WorkspaceWithTextSwitch: React.FC<{
  data: NonNullable<ReturnType<typeof comparisonPayloadToWorkspace>>;
  userId: string | null;
  onSelectSuggestion?: (prompt: string) => void;
}> = ({ data, userId, onSelectSuggestion }) => {
  const [showText, setShowText] = useState(false);
  const { state } = useComparisonWorkspace();
  const activeData = state.data ?? data;
  return (
    <div className="space-y-2">
      <button
        type="button"
        aria-pressed={showText}
        className="inline-flex items-center gap-2 rounded-lg bg-[var(--surface-inset,#f2f2f2)] px-3 py-2 text-sm font-semibold text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-raised,#e5e5e5)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2"
        onClick={() => setShowText((current) => !current)}
      >
        <ArrowLeftRight size={14} strokeWidth={2} aria-hidden="true" />
        {showText ? "Back to comparison workspace" : "Switch to text"}
      </button>
      {showText ? (
        <EducationalTableRenderer data={workspaceAsLegacyTable(activeData)} />
      ) : (
        <ComparisonWorkspace
          onAskFollowUp={onSelectSuggestion}
          onSaveSnapshot={async ({ title, payload, markdown }) => {
            const { persistArtifactItem } = await import("../../artifacts");
            await persistArtifactItem(
              {
                title: title.slice(0, 100),
                category: "Documents",
                language: "markdown",
                content: `${markdown}\n\n\`\`\`sara-ui:table\n${JSON.stringify(payload)}\n\`\`\``,
                isShared: false,
              },
              userId
            );
          }}
        />
      )}
    </div>
  );
};

function workspaceAsLegacyTable(
  data: NonNullable<ReturnType<typeof comparisonPayloadToWorkspace>>
): ComparisonTablePayload {
  return {
    type: "comparison_table",
    title: data.title,
    columns: data.options.map((option) => ({ key: option.id, header: option.name })),
    rows: data.criteria.map((criterion) => ({
      criterion: criterion.name,
      ...Object.fromEntries(
        data.options.map((option) => [
          option.id,
          String(
            data.cells.find(
              (cell) => cell.optionId === option.id && cell.criterionId === criterion.id
            )?.value ??
              option.values[criterion.id] ??
              ""
          ),
        ])
      ),
    })),
    takeaway: data.recommendation?.rationale,
  };
}
