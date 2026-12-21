import React from "react";
import type { ComparisonTablePayload, IntelligentUiPayload } from "@charan-interiors/contracts";
import { ArrayVisualizerRenderer } from "./ArrayVisualizerRenderer";
import { ChartVisualRenderer } from "./ChartVisualRenderer";
import { CompositePresentationRenderer } from "./CompositePresentationRenderer";
import { ExecutionPipelineRenderer } from "./ExecutionPipelineRenderer";
import { GanttChartRenderer } from "./GanttChartRenderer";
import { ProcessLifecycleRenderer } from "./ProcessLifecycleRenderer";
import { RippleCalculatorSurface } from "./RippleCalculatorSurface";
import { WidgetSandboxRenderer } from "./WidgetSandboxRenderer";
import { ComparisonTableSurface } from "../../comparison-workspace/ComparisonTableSurface";
import { resolveIntelligentUi, type VisualIssue } from "./intelligentUiResolution";
import { createInteractiveUiStateKey, type InteractiveUiMessageScope } from "./interactiveUiState";

const MermaidRenderer = React.lazy(() =>
  import("./MermaidRenderer").then((m) => ({ default: m.MermaidRenderer }))
);

interface IntelligentUiDispatcherProps {
  payload: unknown;
  rawContent?: string;
  answerContext?: string;
  isStreaming?: boolean;
  fenceType?: string;
  onSelectSuggestion?: (prompt: string) => void;
  onSaveRecommendationAsTask?: (
    recommendation: NonNullable<ComparisonTablePayload["recommendation"]>
  ) => void;
  interactiveUiStateScope?: InteractiveUiMessageScope;
  interactiveUiBlockId?: string;
}

const IntelligentUiDispatcherContent: React.FC<IntelligentUiDispatcherProps> = ({
  payload,
  rawContent = "",
  answerContext = "",
  isStreaming = false,
  fenceType,
  onSelectSuggestion,
  onSaveRecommendationAsTask,
  interactiveUiStateScope,
  interactiveUiBlockId,
}) => {
  if (isStreaming && !payload) {
    return (
      <p className="my-3 text-center text-sm text-slate-500 animate-pulse motion-reduce:animate-none">
        Building visual…
      </p>
    );
  }

  const resolution = resolveIntelligentUi(payload, fenceType);
  if (resolution.status !== "ready") {
    const issues = resolution.status === "invalid" ? resolution.issues : [];
    const message =
      resolution.status === "invalid"
        ? "This visual needs a data correction before it can be shown."
        : "Sara returned a visual format this chat cannot display.";
    return <VisualError message={message} issues={issues} rawContent={rawContent} />;
  }

  const visual = renderVisual(
    resolution.payload,
    isStreaming,
    answerContext,
    resolution.schedule,
    onSelectSuggestion,
    onSaveRecommendationAsTask,
    interactiveUiStateScope,
    interactiveUiBlockId
  );
  return (
    <>
      <React.Suspense
        fallback={
          <p className="my-3 text-center text-sm text-[var(--text-muted,#808080)]">
            Rendering diagram...
          </p>
        }
      >
        {visual}
      </React.Suspense>
      {resolution.warnings.length > 0 && resolution.payload.type !== "gantt" && (
        <ValidationNotice issues={resolution.warnings} />
      )}
    </>
  );
};

function renderVisual(
  payload: IntelligentUiPayload,
  isStreaming: boolean,
  answerContext: string,
  schedule?: import("@charan-interiors/contracts").GanttSchedule,
  onSelectSuggestion?: (prompt: string) => void,
  onSaveRecommendationAsTask?: (
    recommendation: NonNullable<ComparisonTablePayload["recommendation"]>
  ) => void,
  interactiveUiStateScope?: InteractiveUiMessageScope,
  interactiveUiBlockId?: string
): React.ReactNode {
  switch (payload.type) {
    case "composite":
      return (
        <CompositePresentationRenderer
          data={payload}
          onSelectSuggestion={onSelectSuggestion}
          interactiveUiStateScope={interactiveUiStateScope}
        />
      );
    case "ripple_calculator": {
      const stateKey = interactiveUiStateScope
        ? createInteractiveUiStateKey({
            ...interactiveUiStateScope,
            blockId: interactiveUiBlockId ?? "ripple-calculator",
          })
        : undefined;
      return (
        <RippleCalculatorSurface
          key={interactiveUiBlockId ?? "ripple-calculator"}
          data={payload}
          stateKey={stateKey}
          onDiscussScenario={onSelectSuggestion}
        />
      );
    }
    case "mermaid":
      return (
        <MermaidRenderer
          chart={payload.chart}
          title={payload.title}
          isStreaming={isStreaming}
          answerContext={answerContext}
        />
      );
    case "gantt":
      return <GanttChartRenderer data={payload} schedule={schedule} />;
    case "array_visualization":
      return <ArrayVisualizerRenderer data={payload} />;
    case "process_lifecycle":
      return <ProcessLifecycleRenderer data={payload} />;
    case "execution_pipeline":
      return <ExecutionPipelineRenderer data={payload} />;
    case "comparison_table":
      return (
        <ComparisonTableSurface
          data={payload}
          userId={interactiveUiStateScope?.userId ?? null}
          onSelectSuggestion={onSelectSuggestion}
          onSaveRecommendationAsTask={onSaveRecommendationAsTask}
        />
      );
    case "chart":
      return <ChartVisualRenderer data={payload} />;
    case "widget": {
      const stateKey = interactiveUiStateScope
        ? createInteractiveUiStateKey({
            ...interactiveUiStateScope,
            blockId: interactiveUiBlockId ?? "widget-sandbox",
          })
        : undefined;
      return (
        <WidgetSandboxRenderer
          data={payload}
          onSelectSuggestion={onSelectSuggestion}
          stateKey={stateKey}
        />
      );
    }
    default:
      return null;
  }
}

interface IntelligentUiErrorBoundaryProps {
  children: React.ReactNode;
  rawContent: string;
}

interface IntelligentUiErrorBoundaryState {
  hasError: boolean;
}

class IntelligentUiErrorBoundary extends React.Component<
  IntelligentUiErrorBoundaryProps,
  IntelligentUiErrorBoundaryState
> {
  public override state: IntelligentUiErrorBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): IntelligentUiErrorBoundaryState {
    return { hasError: true };
  }

  public override componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error("Intelligent visualization failed to render:", error, errorInfo);
  }

  public override componentDidUpdate(previousProps: IntelligentUiErrorBoundaryProps): void {
    if (this.state.hasError && previousProps.rawContent !== this.props.rawContent) {
      this.setState({ hasError: false });
    }
  }

  public override render() {
    if (this.state.hasError) {
      return (
        <VisualError
          message="This visual could not be displayed. The rest of your answer is still available."
          issues={[]}
          rawContent={this.props.rawContent}
        />
      );
    }
    return this.props.children;
  }
}

export const IntelligentUiDispatcher: React.FC<IntelligentUiDispatcherProps> = (props) => (
  <IntelligentUiErrorBoundary rawContent={props.rawContent || ""}>
    <IntelligentUiDispatcherContent {...props} />
  </IntelligentUiErrorBoundary>
);

const ValidationNotice: React.FC<{ issues: VisualIssue[] }> = ({ issues }) => (
  <details className="my-2 text-xs text-neutral-600">
    <summary className="w-fit cursor-pointer font-medium">Check visual details</summary>
    <ul className="mt-1 list-disc space-y-1 pl-5">
      {issues.map((issue, index) => (
        <li key={`${issue.path}-${index}`}>{issue.message}</li>
      ))}
    </ul>
  </details>
);

const VisualError: React.FC<{
  message: string;
  issues: VisualIssue[];
  rawContent?: string;
}> = ({ message, issues, rawContent = "" }) => (
  <section
    className="my-4 w-full rounded-xl border border-[var(--border-weak,rgba(255,255,255,0.12))] bg-[var(--surface-raised,rgba(255,255,255,0.03))] px-4 py-3 text-sm text-[var(--text-base,#d4d4d8)]"
    role="alert"
    aria-label="Visualization fallback"
  >
    <p className="font-medium text-[var(--text-strong,#f4f4f5)]">{message}</p>
    {issues.length > 0 && (
      <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] leading-5 text-[var(--text-weak,#a1a1aa)]">
        {issues.map((issue, index) => (
          <li key={`${issue.path}-${index}`}>
            {issue.path ? `${issue.path}: ` : ""}
            {issue.message}
          </li>
        ))}
      </ul>
    )}
    {rawContent.trim() && (
      <details className="mt-2 text-xs text-[var(--text-muted,#a1a1aa)]">
        <summary className="w-fit cursor-pointer font-medium underline decoration-[var(--border-base,rgba(255,255,255,0.2))] underline-offset-4">
          Inspect presentation data
        </summary>
        <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-[var(--border-weak,rgba(255,255,255,0.08))] bg-[var(--surface-inset,rgba(0,0,0,0.22))] px-3 py-2 font-mono text-[11px] leading-5 text-[var(--text-base,#d4d4d8)]">
          {rawContent.slice(0, 20_000)}
        </pre>
      </details>
    )}
  </section>
);
