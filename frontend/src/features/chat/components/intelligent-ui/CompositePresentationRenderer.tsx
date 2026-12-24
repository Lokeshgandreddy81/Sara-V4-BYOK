import React from "react";
import dagre from "@dagrejs/dagre";
import {
  Background,
  BackgroundVariant,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { Check, Copy, Maximize2, Minus, Plus } from "lucide-react";
import {
  JSONUIProvider,
  Renderer,
  schema,
  type ComponentRegistry,
  type Spec,
} from "@json-render/react";
import { CompositePresentationBlockSchema } from "@charan-interiors/contracts";
import { z } from "zod";
import {
  OpenCodeQuestionCard,
  OpenCodeQuestionOption,
  OPENCODE_QUESTION_CONTRAST_BTN,
} from "./OpenCodeQuestionCard";
import type {
  CompositePresentationBlock,
  CompositePresentationPayload,
  PresentationDiagramBlock,
  PresentationQuestionnaireBlock,
} from "@charan-interiors/contracts";
import { ChartVisualRenderer } from "./ChartVisualRenderer";
import { InlineMarkdown } from "../inlineMarkdown";
import { parsePresentationBody } from "./presentationBodyMarkdown";
import { AssumptionTestBlockView } from "./AssumptionTestBlockView";
import { DecisionGuideBlockView } from "./DecisionGuideBlockView";
import { DependencyExplorerBlockView } from "./DependencyExplorerBlockView";
import { RiskScenarioBlockView } from "./RiskScenarioBlockView";
import { ConstraintTrackerBlockView } from "./ConstraintTrackerBlockView";
import { StakeholderImpactBlockView } from "./StakeholderImpactBlockView";
import { PlanConsistencyBlockView } from "./PlanConsistencyBlockView";
import { DecisionBriefBlockView } from "./DecisionBriefBlockView";
import { ProjectHealthBlockView } from "./ProjectHealthBlockView";
import { IntelligenceActivityBlockView } from "./IntelligenceActivityBlockView";
import {
  createInteractiveUiStateKey,
  readInteractiveUiState,
  writeInteractiveUiState,
  type InteractiveUiMessageScope,
} from "./interactiveUiState";

interface CompositePresentationRendererProps {
  data: CompositePresentationPayload;
  onSelectSuggestion?: (prompt: string) => void;
  interactiveUiStateScope?: InteractiveUiMessageScope;
}

const CompositePresentationActionContext = React.createContext<{
  onSelectSuggestion?: (prompt: string) => void;
  interactiveUiStateScope?: InteractiveUiMessageScope;
}>({});

export const CompositePresentationRenderer: React.FC<CompositePresentationRendererProps> = ({
  data,
  onSelectSuggestion,
  interactiveUiStateScope,
}) => {
  const result = compositeRenderCatalog.validate(compositeToRenderSpec(data));
  if (!result.success || !result.data) {
    return (
      <CompositePresentationActionContext.Provider
        value={{ onSelectSuggestion, interactiveUiStateScope }}
      >
        <CompositePresentationFallback
          data={data}
          onSelectSuggestion={onSelectSuggestion}
          interactiveUiStateScope={interactiveUiStateScope}
        />
      </CompositePresentationActionContext.Provider>
    );
  }
  return (
    <CompositePresentationActionContext.Provider
      value={{ onSelectSuggestion, interactiveUiStateScope }}
    >
      <JSONUIProvider registry={compositeRegistry}>
        <Renderer spec={result.data} registry={compositeRegistry} />
      </JSONUIProvider>
    </CompositePresentationActionContext.Provider>
  );
};

const compositeRenderCatalog = schema.createCatalog({
  components: {
    Presentation: {
      props: z.object({ title: z.string(), subtitle: z.string().optional() }),
      slots: ["default"],
      description: "Sara's styled container for an approved composite presentation.",
    },
    PresentationBlock: {
      props: z.object({ block: CompositePresentationBlockSchema, blockId: z.string() }),
      slots: [],
      description: "One block already validated by Sara's shared composite contract.",
    },
  },
  actions: {},
});

const compositeRegistry: ComponentRegistry = {
  Presentation: ({ element, children }) => {
    const props = element.props as { title: string; subtitle?: string };
    return (
      <PresentationFrame title={props.title} subtitle={props.subtitle}>
        {children}
      </PresentationFrame>
    );
  },
  PresentationBlock: ({ element }) => {
    const { onSelectSuggestion, interactiveUiStateScope } = React.useContext(
      CompositePresentationActionContext
    );
    const props = element.props as { block: CompositePresentationBlock; blockId: string };
    return (
      <PresentationBlockView
        block={props.block}
        blockId={props.blockId}
        onSelectSuggestion={onSelectSuggestion}
        interactiveUiStateScope={interactiveUiStateScope}
      />
    );
  },
};

function compositeToRenderSpec(data: CompositePresentationPayload): Spec {
  const elements: Spec["elements"] = {
    presentation: {
      type: "Presentation",
      props: { title: data.title, subtitle: data.subtitle },
      children: data.blocks.map((_, index) => `block-${index}`),
    },
  };

  data.blocks.forEach((block, index) => {
    elements[`block-${index}`] = {
      type: "PresentationBlock",
      props: { block, blockId: `block-${index}` },
      children: [],
    };
  });

  return { root: "presentation", elements };
}

const PresentationFrame: React.FC<{
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}> = ({ title, subtitle, children }) => (
  <article
    className="my-5 overflow-hidden rounded-2xl border-0 bg-transparent shadow-none"
    aria-label={title}
  >
    <header className="border-b border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-4 py-4 sm:px-6 sm:py-5">
      <h2 className="font-serif text-[24px] leading-tight tracking-[-0.025em] text-[var(--text-strong,#161616)] sm:text-[30px]">
        {title}
      </h2>
      {subtitle && (
        <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--text-weak,#5c5c5c)]">
          {subtitle}
        </p>
      )}
    </header>
    <div className="space-y-6 px-4 py-5 sm:px-6">{children}</div>
  </article>
);

const CompositePresentationFallback: React.FC<CompositePresentationRendererProps> = ({
  data,
  onSelectSuggestion,
  interactiveUiStateScope,
}) => (
  <PresentationFrame title={data.title} subtitle={data.subtitle}>
    {data.blocks.map((block, index) => (
      <PresentationBlockView
        key={`${block.kind}-${index}`}
        block={block}
        blockId={`block-${index}`}
        onSelectSuggestion={onSelectSuggestion}
        interactiveUiStateScope={interactiveUiStateScope}
      />
    ))}
  </PresentationFrame>
);

/** Renders a block's prose body with Markdown paragraphs, lists and inline marks. */
const PresentationBody: React.FC<{ body: string; className?: string }> = ({ body, className }) => (
  <div className={`flex flex-col gap-2 ${className ?? ""}`}>
    {parsePresentationBody(body).map((segment, index) => {
      if (segment.kind === "heading") {
        return (
          <p key={index} className="font-semibold text-neutral-900">
            <InlineMarkdown text={segment.text} />
          </p>
        );
      }
      if (segment.kind === "list") {
        const List = segment.ordered ? "ol" : "ul";
        return (
          <List key={index} className="!my-0">
            {segment.items.map((item, itemIndex) => (
              <li key={itemIndex}>
                <InlineMarkdown text={item} />
              </li>
            ))}
          </List>
        );
      }
      return (
        <p key={index} className="!my-0">
          <InlineMarkdown text={segment.text} />
        </p>
      );
    })}
  </div>
);

const CALLOUT_TONE_CLASSES: Record<"insight" | "example" | "caution", string> = {
  insight: "border-[var(--sara-blue-stroke,#3b5cf6)] bg-[var(--sara-blue-bg,rgba(59,92,246,0.08))]",
  example:
    "border-[var(--sara-teal-stroke,#0d9488)] bg-[var(--sara-teal-bg,rgba(13,148,136,0.08))]",
  caution:
    "border-[var(--sara-amber-stroke,#d97706)] bg-[var(--sara-amber-bg,rgba(217,119,6,0.08))]",
};

const PresentationBlockView: React.FC<{
  block: CompositePresentationBlock;
  blockId: string;
  onSelectSuggestion?: (prompt: string) => void;
  interactiveUiStateScope?: InteractiveUiMessageScope;
}> = ({ block, blockId, onSelectSuggestion, interactiveUiStateScope }) => {
  switch (block.kind) {
    case "text":
      return (
        <section data-presentation-block="text">
          {block.title && (
            <h3 className="mb-1.5 text-[15px] font-semibold tracking-[-0.01em] text-neutral-900">
              {block.title}
            </h3>
          )}
          <PresentationBody body={block.body} className="text-[14px] leading-6 text-neutral-700" />
        </section>
      );
    case "callout":
      return (
        <aside
          className={`sara-composite-callout rounded-r-lg border-l-[3px] px-4 py-3 text-neutral-800 ${CALLOUT_TONE_CLASSES[block.tone]}`}
          data-presentation-block="callout"
          data-tone={block.tone}
        >
          {block.title && <h3 className="text-[13px] font-semibold">{block.title}</h3>}
          <PresentationBody
            body={block.body}
            className={`text-[13px] leading-5 ${block.title ? "mt-1" : ""}`}
          />
        </aside>
      );
    case "steps":
      return (
        <section data-presentation-block="steps">
          {block.title && (
            <h3 className="mb-3 text-[15px] font-semibold tracking-[-0.01em] text-neutral-900">
              {block.title}
            </h3>
          )}
          <ol className="sara-composite-step-list grid gap-2.5 pl-0 sm:grid-cols-2">
            {block.steps.map((step, index) => (
              <li
                key={`${step.title}-${index}`}
                className="sara-composite-step flex gap-2.5 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] p-3.5"
              >
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--sara-blue-stroke,#3b5cf6)] bg-[var(--sara-blue-bg,rgba(59,92,246,0.12))] text-[11px] font-semibold tabular-nums text-[var(--sara-blue-text,#1d4ed8)]">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <h4 className="text-[13px] font-semibold text-[var(--text-strong,#161616)]">
                    {step.title}
                  </h4>
                  <p className="mt-1 text-[12.5px] leading-5 text-[var(--text-weak,#5c5c5c)]">
                    {step.body}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      );
    case "plan": {
      const stateKey = interactiveUiStateScope
        ? createInteractiveUiStateKey({ ...interactiveUiStateScope, blockId })
        : undefined;
      return <InteractivePlanBlock key={blockId} block={block} stateKey={stateKey} />;
    }
    case "comparison":
      return (
        <section data-presentation-block="comparison">
          {block.title && (
            <h3 className="mb-3 text-[15px] font-semibold tracking-[-0.01em] text-neutral-900">
              {block.title}
            </h3>
          )}
          <div className="grid gap-3.5 sm:grid-cols-2">
            {block.items.map((item, index) => {
              const accentVar = [
                "var(--sara-blue-stroke, #3b5cf6)",
                "var(--sara-teal-stroke, #0d9488)",
                "var(--sara-purple-stroke, #7c3aed)",
                "var(--sara-amber-stroke, #d97706)",
              ][index % 4];
              return (
                <section
                  key={`${item.title}-${index}`}
                  className="min-w-0 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] p-4"
                  style={{ borderTopWidth: "2.5px", borderTopColor: accentVar }}
                >
                  <h4 className="font-serif text-[17px] leading-5 text-[var(--text-strong,#161616)]">
                    {item.title}
                  </h4>
                  <p className="mt-2 text-[13px] leading-5 text-[var(--text-weak,#5c5c5c)]">
                    {item.summary}
                  </p>
                  {item.points && item.points.length > 0 && (
                    <ul className="mt-2.5 space-y-1.5">
                      {item.points.map((point, pointIndex) => (
                        <li
                          key={`${point}-${pointIndex}`}
                          className="flex gap-2 text-[12.5px] leading-5 text-[var(--text-weak,#404040)]"
                        >
                          <span
                            className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: accentVar }}
                          />
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </section>
      );
    case "diagram":
      return <PresentationDiagram data={block} />;
    case "chart":
      return <ChartVisualRenderer data={block.chart} />;
    case "questionnaire": {
      const stateKey = interactiveUiStateScope
        ? createInteractiveUiStateKey({ ...interactiveUiStateScope, blockId })
        : undefined;
      return (
        <QuestionnaireBlockView
          key={blockId}
          block={block}
          onSelectSuggestion={onSelectSuggestion}
          stateKey={stateKey}
        />
      );
    }
    case "decision_guide": {
      const stateKey = interactiveUiStateScope
        ? createInteractiveUiStateKey({ ...interactiveUiStateScope, blockId })
        : undefined;
      return (
        <DecisionGuideBlockView
          key={blockId}
          block={block}
          onSelectSuggestion={onSelectSuggestion}
          stateKey={stateKey}
        />
      );
    }
    case "project_health":
      return <ProjectHealthBlockView block={block} />;
    case "intelligence_activity":
      return <IntelligenceActivityBlockView block={block} />;
    case "dependency_explorer":
      return <DependencyExplorerBlockView block={block} />;
    case "risk_scenario":
      return <RiskScenarioBlockView block={block} />;
    case "constraint_tracker":
      return <ConstraintTrackerBlockView block={block} />;
    case "stakeholder_impact":
      return <StakeholderImpactBlockView block={block} />;
    case "plan_consistency":
      return <PlanConsistencyBlockView block={block} />;
    case "decision_brief":
      return <DecisionBriefBlockView block={block} />;
    case "assumption_test":
      return <AssumptionTestBlockView block={block} />;
  }
};

const QuestionnaireBlockView: React.FC<{
  block: PresentationQuestionnaireBlock;
  onSelectSuggestion?: (prompt: string) => void;
  stateKey?: string;
}> = ({ block, onSelectSuggestion, stateKey }) => {
  const [selectedChoice, setSelectedChoice] = React.useState<string | null>(() => {
    const saved = readInteractiveUiState(stateKey);
    const choice =
      saved && typeof saved === "object" && !Array.isArray(saved)
        ? (saved as Record<string, unknown>).selectedChoice
        : undefined;
    return typeof choice === "string" && block.choices.includes(choice) ? choice : null;
  });
  React.useEffect(() => {
    if (!stateKey) return;
    writeInteractiveUiState(stateKey, { selectedChoice });
  }, [selectedChoice, stateKey]);

  return (
    <section
      className="py-1"
      data-presentation-block="questionnaire"
      aria-label="Clarifying question"
    >
      <OpenCodeQuestionCard
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2 px-1">
            <span className="text-[12px] font-[440] text-[var(--text-muted,#808080)]">
              Select one answer
            </span>
            <button
              type="button"
              disabled={!selectedChoice || !onSelectSuggestion}
              onClick={() => {
                if (!selectedChoice) return;
                onSelectSuggestion?.(`${block.question}\nAnswer: ${selectedChoice}`);
              }}
              className={OPENCODE_QUESTION_CONTRAST_BTN}
            >
              Continue with this answer
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-1">
          <div className="flex min-h-[24px] items-center justify-between gap-3">
            <p className="text-[13px] font-[440] text-[var(--text-weak,#5c5c5c)]">
              A quick question
            </p>
          </div>
          <h3 className="text-[13px] font-[530] leading-[1.4] tracking-[-0.04px] text-[var(--text-strong,#161616)]">
            {block.question}
          </h3>
          {block.description && (
            <p className="text-[13px] font-[440] leading-[1.45] text-[var(--text-muted,#808080)]">
              {block.description}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-[6px]" role="group" aria-label="Choose an answer">
          {block.choices.map((choice, index) => (
            <OpenCodeQuestionOption
              key={choice}
              label={choice}
              picked={selectedChoice === choice}
              shortcutNumber={index + 1}
              onClick={() => setSelectedChoice(choice)}
            />
          ))}
        </div>
      </OpenCodeQuestionCard>
    </section>
  );
};

const InteractivePlanBlock: React.FC<{
  block: Extract<CompositePresentationBlock, { kind: "plan" }>;
  stateKey?: string;
}> = ({ block, stateKey }) => {
  const { onSelectSuggestion } = React.useContext(CompositePresentationActionContext);
  const [completedSteps, setCompletedSteps] = React.useState<Set<number>>(() =>
    readCompletedSteps(stateKey, block.steps.length)
  );
  const [copiedPlan, setCopiedPlan] = React.useState(false);
  React.useEffect(() => {
    writeInteractiveUiState(stateKey, {
      completedSteps: [...completedSteps].sort((a, b) => a - b),
    });
  }, [completedSteps, stateKey]);
  const toggleStep = (index: number) => {
    setCompletedSteps((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  return (
    <section data-presentation-block="plan" aria-label={block.title ?? "Task plan"}>
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-neutral-900">
          {block.title ?? "Task plan"}
        </h3>
        <div className="flex items-center gap-2">
          <p
            className="shrink-0 text-xs tabular-nums text-neutral-500"
            role="status"
            aria-live="polite"
          >
            {completedSteps.size} of {block.steps.length} complete
          </p>
          <button
            type="button"
            aria-label="Copy task plan"
            onClick={async () => {
              const title = block.title ?? "Task plan";
              const lines = block.steps.map(
                (step, index) =>
                  `- [${completedSteps.has(index) ? "x" : " "}] **${step.title}**: ${step.body}`
              );
              const markdown = `# ${title}\n\n${lines.join("\n")}`;
              try {
                if (!navigator?.clipboard?.writeText) throw new Error("Clipboard unavailable");
                await navigator.clipboard.writeText(markdown);
                setCopiedPlan(true);
                window.setTimeout(() => setCopiedPlan(false), 2000);
              } catch {
                // Ignore clipboard errors in restricted contexts.
              }
            }}
            className="inline-flex min-h-7 items-center gap-1 rounded-full border-0 bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-700 transition-colors hover:bg-[var(--surface-inset,#e7e7e7)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7698fd]"
          >
            {copiedPlan ? (
              <Check size={12} strokeWidth={2} aria-hidden="true" />
            ) : (
              <Copy size={12} strokeWidth={2} aria-hidden="true" />
            )}
            <span>{copiedPlan ? "Copied" : "Copy plan"}</span>
          </button>
        </div>
      </header>
      <ul className="sara-composite-plan-list grid gap-2 sm:grid-cols-2">
        {block.steps.map((step, index) => {
          const isComplete = completedSteps.has(index);
          return (
            <li
              key={`${step.title}-${index}`}
              className="sara-composite-plan-step rounded-xl bg-neutral-100/80 p-3.5"
            >
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={isComplete}
                  onChange={() => toggleStep(index)}
                  aria-label={`Complete: ${step.title}`}
                  className="mt-1 size-4 shrink-0 accent-[#3b5cf6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7698fd]"
                />
                <span className="min-w-0">
                  <span
                    className={`block text-[13px] font-semibold text-neutral-900 ${isComplete ? "line-through decoration-neutral-400" : ""}`}
                  >
                    {step.title}
                  </span>
                  <span className="mt-1 block text-[13px] leading-5 text-neutral-600">
                    {step.body}
                  </span>
                </span>
              </label>
              {onSelectSuggestion ? (
                <div className="mt-2 pl-7">
                  <button
                    type="button"
                    onClick={() => {
                      const detail = step.body?.trim();
                      onSelectSuggestion(
                        detail
                          ? `Help me with this step: ${step.title}\n\nDetails: ${detail}`
                          : `Help me with this step: ${step.title}`
                      );
                    }}
                    aria-label={`Ask Sara to break down ${step.title}`}
                    className="rounded-full border-0 bg-white px-2.5 py-0.5 text-xs font-medium text-neutral-700 transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7698fd]"
                  >
                    Break down
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
};

function readCompletedSteps(stateKey: string | undefined, stepCount: number): Set<number> {
  const saved = readInteractiveUiState(stateKey);
  if (!saved || typeof saved !== "object" || !("completedSteps" in saved)) return new Set();
  const completedSteps = saved.completedSteps;
  if (!Array.isArray(completedSteps)) return new Set();
  return new Set(
    completedSteps.filter(
      (step): step is number => Number.isInteger(step) && step >= 0 && step < stepCount
    )
  );
}

interface PositionedDiagramNode {
  id: string;
  title: string;
  detail?: string;
  width: number;
  height: number;
  x: number;
  y: number;
  titleLines: string[];
  detailLines: string[];
}

function wrapLines(value: string, limit: number): string[] {
  const words = value.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (!line) {
      line = word;
    } else if (`${line} ${word}`.length <= limit) {
      line += ` ${word}`;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function layoutDiagram(data: PresentationDiagramBlock): {
  nodes: PositionedDiagramNode[];
  edges: Array<{
    from: string;
    to: string;
    label?: string;
    points: Array<{ x: number; y: number }>;
    x?: number;
    y?: number;
  }>;
  width: number;
  height: number;
} {
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({
    rankdir: data.direction,
    nodesep: 44,
    ranksep: data.direction === "TB" ? 58 : 68,
    marginx: 24,
    marginy: 24,
  });
  graph.setDefaultEdgeLabel(() => ({}));

  const prepared = data.nodes.map((node) => {
    const isVertical = data.direction === "TB";
    const titleLines = wrapLines(node.title, isVertical ? 30 : 26);
    const detailLines = node.detail ? wrapLines(node.detail, isVertical ? 30 : 24) : [];
    const width = isVertical ? 260 : 228;
    const height = isVertical
      ? 52 + titleLines.length * 22 + detailLines.length * 22
      : 32 + titleLines.length * 20 + detailLines.length * 18 + 20;
    graph.setNode(node.id, { width, height });
    return { ...node, width, height, titleLines, detailLines };
  });

  data.edges.forEach((edge) => {
    const labelWidth = edge.label ? Math.min(160, edge.label.length * 7 + 12) : 0;
    graph.setEdge(edge.from, edge.to, {
      width: labelWidth,
      height: edge.label ? 20 : 0,
    });
  });
  dagre.layout(graph);

  const nodes = prepared.map((node) => {
    const positioned = graph.node(node.id);
    return {
      ...node,
      x: (positioned?.x ?? node.width / 2) - node.width / 2,
      y: (positioned?.y ?? node.height / 2) - node.height / 2,
    };
  });
  const edges = data.edges.map((edge) => {
    const positioned = graph.edge(edge.from, edge.to);
    return {
      ...edge,
      points: positioned?.points ?? [],
      x: positioned?.x,
      y: positioned?.y,
    };
  });
  const size = graph.graph();
  return {
    nodes,
    edges,
    width: Math.max(data.direction === "TB" ? 320 : 360, (size.width ?? 360) + 40),
    height: Math.max(180, (size.height ?? 180) + 40),
  };
}

interface SaraDiagramNodeData extends Record<string, unknown> {
  title: string;
  detail?: string;
  direction: PresentationDiagramBlock["direction"];
}

const SaraDiagramNode = ({ data }: NodeProps<Node<SaraDiagramNodeData>>) => {
  const { onSelectSuggestion } = React.useContext(CompositePresentationActionContext);
  const sourcePosition = data.direction === "LR" ? Position.Right : Position.Bottom;
  const targetPosition = data.direction === "LR" ? Position.Left : Position.Top;

  return (
    <div
      className="relative h-full w-full rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.1))] border-t-2 border-t-[var(--sara-blue-stroke,#3b5cf6)] bg-[var(--surface-base,#ffffff)] px-4 pt-2.5 pb-4 shadow-[0_4px_18px_rgba(0,0,0,0.08)]"
      role="group"
      aria-label={`${data.title}${data.detail ? `: ${data.detail}` : ""}`}
    >
      <Handle
        type="target"
        position={targetPosition}
        className="!h-1 !w-1 !border-0 !bg-transparent"
      />
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] font-semibold leading-5 text-neutral-900">{data.title}</p>
        {onSelectSuggestion ? (
          <button
            type="button"
            onClick={() => onSelectSuggestion(`Explain ${data.title} in more detail.`)}
            aria-label={`Ask Sara to explain ${data.title}`}
            className={`nodrag nopan shrink-0 rounded-full bg-neutral-100 px-2 py-0.5 ${data.direction === "TB" ? "text-[11px]" : "text-[10px]"} font-medium text-neutral-700 transition-colors hover:bg-neutral-200 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-700`}
          >
            Explain
          </button>
        ) : null}
      </div>
      {data.detail && (
        <p
          className={`mt-1 ${data.direction === "TB" ? "text-[14px] leading-[19px]" : "text-[12px] leading-[18px]"} text-neutral-600`}
        >
          {data.detail}
        </p>
      )}
      <Handle
        type="source"
        position={sourcePosition}
        className="!h-1 !w-1 !border-0 !bg-transparent"
      />
    </div>
  );
};

const saraDiagramNodeTypes = { saraDiagram: SaraDiagramNode };
const diagramFitOptions = {
  // The bottom padding keeps connector labels clear of the canvas edge and the
  // React Flow attribution, which sits in the lower-right corner.
  padding: { top: "20px", right: "20px", bottom: "64px", left: "20px" },
} as const;

/**
 * React Flow's `fitView` prop only runs when the canvas mounts. The composite
 * canvas re-lays out from LR to TB on narrow screens, so refit whenever the
 * layout signature changes instead of leaving a desktop-scale viewport behind.
 */
const FitDiagramOnLayoutChange: React.FC<{ signature: string }> = ({ signature }) => {
  const { fitView } = useReactFlow();
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => {
      void fitView(diagramFitOptions);
    });
    return () => cancelAnimationFrame(frame);
  }, [fitView, signature]);
  return null;
};

const DiagramCanvasControls = () => {
  const { fitView, zoomIn, zoomOut } = useReactFlow();
  const buttonClass =
    "flex size-8 items-center justify-center rounded-md bg-neutral-100 text-neutral-600 transition hover:bg-neutral-200 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500";

  return (
    <div className="mt-2 flex justify-center gap-1.5" aria-label="Diagram controls">
      <button type="button" className={buttonClass} aria-label="Zoom out" onClick={() => zoomOut()}>
        <Minus size={15} aria-hidden="true" />
      </button>
      <button type="button" className={buttonClass} aria-label="Zoom in" onClick={() => zoomIn()}>
        <Plus size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={buttonClass}
        aria-label="Fit diagram"
        onClick={() => void fitView(diagramFitOptions)}
      >
        <Maximize2 size={14} aria-hidden="true" />
      </button>
    </div>
  );
};

const PresentationDiagram: React.FC<{ data: PresentationDiagramBlock }> = ({ data }) => {
  const canvasRef = React.useRef<HTMLDivElement>(null);
  const [isNarrow, setIsNarrow] = React.useState(false);
  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(([entry]) => {
      setIsNarrow(entry.contentRect.width < 520);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  const direction = isNarrow ? "TB" : data.direction;
  const layout = React.useMemo(() => layoutDiagram({ ...data, direction }), [data, direction]);
  const nodes = React.useMemo<Node<SaraDiagramNodeData>[]>(
    () =>
      layout.nodes.map((node) => ({
        id: node.id,
        type: "saraDiagram",
        position: { x: node.x, y: node.y },
        style: { width: node.width, height: node.height },
        data: { title: node.title, detail: node.detail, direction },
      })),
    [direction, layout.nodes]
  );
  const edges = React.useMemo<Edge[]>(
    () =>
      layout.edges.map((edge, index) => ({
        id: `${edge.from}-${edge.to}-${index}`,
        source: edge.from,
        target: edge.to,
        label: edge.label,
        type: "smoothstep",
        markerEnd: { type: MarkerType.ArrowClosed, color: "var(--text-muted, #737b87)" },
        style: { stroke: "var(--text-muted, #737b87)", strokeWidth: 1.5 },
        labelStyle: {
          fill: "var(--text-strong, #525a66)",
          fontSize: direction === "TB" ? 14 : 12,
          fontWeight: 500,
        },
        labelBgStyle: { fill: "var(--surface-base, #fff)", fillOpacity: 0.94 },
        labelBgPadding: [7, 4],
        labelBgBorderRadius: 6,
      })),
    [direction, layout.edges]
  );

  return (
    <section
      className="sara-presentation-diagram"
      data-presentation-block="diagram"
      aria-label={data.title || "Concept relationship diagram"}
    >
      {data.title && (
        <h3 className="mb-2 text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-strong,#161616)]">
          {data.title}
        </h3>
      )}
      <p className="mb-2 text-[11px] text-[var(--text-muted,#737373)]">
        Pan to explore · Tab to focus a concept
      </p>
      <ReactFlowProvider>
        <DiagramCanvasControls />
        <div
          ref={canvasRef}
          className="h-[340px] overflow-hidden rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] sm:h-[320px]"
          role="region"
          aria-label="Interactive diagram canvas"
        >
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={saraDiagramNodeTypes}
            fitView
            fitViewOptions={diagramFitOptions}
            minZoom={0.2}
            maxZoom={1.8}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            nodesFocusable
            edgesFocusable={false}
            zoomOnScroll={false}
            panOnDrag
            aria-label={data.title || "Concept relationship diagram"}
            className="!bg-transparent"
          >
            <FitDiagramOnLayoutChange
              signature={`${direction}:${Math.round(layout.width)}x${Math.round(layout.height)}`}
            />
            <Background
              variant={BackgroundVariant.Dots}
              gap={22}
              size={1}
              color="var(--border-weak, #d8dde5)"
            />
          </ReactFlow>
        </div>
      </ReactFlowProvider>
    </section>
  );
};
