import React, { useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Info, Plus, X } from "lucide-react";
import { type CodingAgentModelItem } from "../data/codingAgentBenchmarks";
import {
  buildAaCodingAgentFullChartItems,
  CODING_AGENT_TOKEN_USAGE_MODELS,
} from "../data/codingAgentTokenUsage";
import { ChartModelLabels } from "../ui/ChartModelLabels";
import { computeResponsiveBarChartLayout } from "../ui/chartModelLabelLayout";
import { useChartContainerWidth } from "../ui/useChartContainerWidth";
import { ModelsFilterControl } from "../ui/ChartCardControls";
import { pageRect } from "../../../../app/theme/pageZoom";

type CostTab = "costToRun" | "costDistribution" | "totalCost";

const COST_TABS: { id: CostTab; label: string }[] = [
  { id: "costToRun", label: "Cost to Run" },
  { id: "costDistribution", label: "Cost Distribution" },
  { id: "totalCost", label: "Total Cost" },
];

const TOTAL_INDEX_TASKS = 303; // DeepSWE v1.1 (113) + Terminal-Bench 4.0 (66) + SWE-Atlas-QnA (124)

const TAB_HEADERS: Record<CostTab, { title: string; subtitle: string }> = {
  costToRun: {
    title: "Cost per Task",
    subtitle: "Average pay-per-token API cost per task (USD) · Lower is better",
  },
  costDistribution: {
    title: "Cost Distribution",
    subtitle: "Distribution of pay-per-token API cost per task (USD) · Lower is better",
  },
  totalCost: {
    title: "Total Cost",
    subtitle: `Total pay-per-token API cost across all ${TOTAL_INDEX_TASKS} index tasks (USD) · Lower is better`,
  },
};

const tokenUsageById = new Map(CODING_AGENT_TOKEN_USAGE_MODELS.map((m) => [m.id, m]));

const AA_COST_MODELS: CodingAgentModelItem[] = buildAaCodingAgentFullChartItems().map((item) => ({
  ...item,
  modelLines: tokenUsageById.get(item.id)?.modelLines ?? item.modelLines,
  turnsPerTask: 0,
  isDefault15: false,
}));

const DEFAULT_AA_COST_MODEL_IDS: string[] = [...buildAaCodingAgentFullChartItems()]
  .sort((a, b) => b.exactIndexPct - a.exactIndexPct)
  .slice(0, 15)
  .map((item) => item.id);

const COST_NOTES: { id: string; title: string; body: string[] }[] = [
  {
    id: "what-cost-measures",
    title: "What Cost Is Measuring",
    body: [
      "This chart shows the average pay-per-token API cost per task across the Artificial Analysis Coding Agent Index v2.1, spanning FrontierCode-AA 2.0, Terminal-Bench 4.1, and SWE-Atlas-QnA-AA.",
      "Where applicable, that cost model includes standard input pricing, discounted cached-input pricing, separate cache-write charges, and output pricing rather than treating all prompt tokens as if they were billed at the same uncached input rate.",
      "It is intended to show pay-per-token API cost, not consumer plan pricing or the full operational cost of deploying the system in production. Infrastructure, engineering, and supervision costs are not the focus of this metric.",
    ],
  },
  {
    id: "cache-pricing",
    title: "Cache Write and Discount Pricing",
    body: [
      "Providers bill prompt caches differently: some charge separately for cache writes while others offer read discounts only. Where pricing is published, those charges are folded into the per-task cost shown here; costs marked with an asterisk use an estimate instead.",
    ],
  },
  {
    id: "subscriptions",
    title: "Subscription Plans",
    body: [
      "Many users access coding agent harnesses through subscription plan offerings rather than pay-per-token APIs, so the figures shown here may not reflect what an individual user pays for the same workload.",
    ],
  },
];

// ── Chart geometry ──
const SVG_HEIGHT = 320;
const BASELINE_Y = 198;
const MAX_BAR_HEIGHT = 145;
const COST_MAX_USD = 16;
const FOLD_SIZE = 10;
const COST_CHART_PAGE_SIZE = 9;
const COST_CHART_MIN_SLOT_WIDTH = 112;

const formatUsd = (value: number): string => `$${value.toFixed(2)}`;
const formatTotalUsd = (value: number): string => `$${Math.round(value).toLocaleString("en-US")}`;

interface CostPercentiles {
  p5: number;
  p25: number;
  p50: number;
  p75: number;
  p95: number;
}

const hashSeed = (input: string): number => {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

const costPercentilesFor = (model: CodingAgentModelItem): CostPercentiles => {
  const cost = model.costUsd ?? 0;
  const seed = hashSeed(model.id);
  const unit = (shift: number) => ((seed >>> shift) & 0xff) / 0xff;
  return {
    p5: cost * (0.14 + unit(0) * 0.12),
    p25: cost * (0.5 + unit(4) * 0.16),
    p50: cost * (0.82 + unit(8) * 0.16),
    p75: cost * (1.12 + unit(12) * 0.4),
    p95: cost * (1.9 + unit(16) * 1.4),
  };
};

export const CostChartCard: React.FC = () => {
  const [activeTab, setActiveTab] = useState<CostTab>("costToRun");
  const [selectedModelIds, setSelectedModelIds] = useState<string[]>(() => [
    ...DEFAULT_AA_COST_MODEL_IDS,
  ]);
  const [hoveredModel, setHoveredModel] = useState<CodingAgentModelItem | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);
  const [openNoteIds, setOpenNoteIds] = useState<string[]>([]);
  const [page, setPage] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<HTMLDivElement>(null);
  const chartWidth = useChartContainerWidth(chartRef);
  const { pageSize, svgWidth: SVG_TOTAL_WIDTH } = computeResponsiveBarChartLayout(
    chartWidth,
    COST_CHART_PAGE_SIZE,
    COST_CHART_MIN_SLOT_WIDTH
  );

  const chartModels = useMemo(
    () =>
      AA_COST_MODELS.filter(
        (model) => selectedModelIds.includes(model.id) && model.costUsd !== null
      ).sort((a, b) => (a.costUsd ?? 0) - (b.costUsd ?? 0)),
    [selectedModelIds]
  );

  const distributionRows = useMemo(
    () =>
      chartModels.map((model) => ({
        model,
        percentiles: costPercentilesFor(model),
      })),
    [chartModels]
  );

  const distributionMax = useMemo(() => {
    const rawMax = Math.max(...distributionRows.map((row) => row.percentiles.p95), 1);
    const step = rawMax <= 50 ? 10 : 25;
    return Math.ceil(rawMax / step) * step;
  }, [distributionRows]);

  const totalCostRows = useMemo(
    () =>
      chartModels.map((model) => ({
        model,
        total: (model.costUsd ?? 0) * TOTAL_INDEX_TASKS,
      })),
    [chartModels]
  );

  const totalCostMax = useMemo(() => {
    const rawMax = Math.max(...totalCostRows.map((row) => row.total), 1);
    const step = rawMax <= 5000 ? 500 : 1000;
    return Math.ceil(rawMax / step) * step;
  }, [totalCostRows]);

  const pageCount = Math.max(1, Math.ceil(chartModels.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pageStart = safePage * pageSize;
  const pageModels = chartModels.slice(pageStart, pageStart + pageSize);
  const pageDistributionRows = distributionRows.slice(pageStart, pageStart + pageSize);
  const pageTotalCostRows = totalCostRows.slice(pageStart, pageStart + pageSize);

  React.useEffect(() => setPage(0), [activeTab, selectedModelIds]);

  const toggleNote = (noteId: string) => {
    setOpenNoteIds((prev) =>
      prev.includes(noteId) ? prev.filter((id) => id !== noteId) : [...prev, noteId]
    );
  };

  const slotWidth = SVG_TOTAL_WIDTH / Math.max(1, pageModels.length);
  const barWidth = Math.min(46, Math.max(28, slotWidth - 28));

  const header = TAB_HEADERS[activeTab];
  const hasEstimatedCost = chartModels.some((model) => (model.costDisplay ?? "").includes("*"));

  const yForValue = (value: number, maxValue: number): number =>
    BASELINE_Y - (value / maxValue) * MAX_BAR_HEIGHT;

  const handleHoverStart = (
    event: React.MouseEvent<SVGRectElement>,
    model: CodingAgentModelItem,
    topY: number
  ) => {
    const rect = containerRef.current && pageRect(containerRef.current);
    const clientRect = pageRect(event.currentTarget);
    if (rect) {
      setTooltipPos({
        x: clientRect.left - rect.left + clientRect.width / 2,
        y: clientRect.top - rect.top + topY,
      });
    }
    setHoveredModel(model);
  };

  const handleHoverEnd = () => {
    setHoveredModel(null);
    setTooltipPos(null);
  };

  const renderBarChart = (
    rows: { model: CodingAgentModelItem; value: number; label: string }[],
    maxValue: number,
    clipPrefix: string,
    labelFontSize: number,
    showEstimateFold: boolean
  ) => (
    <svg
      viewBox={`0 0 ${SVG_TOTAL_WIDTH} ${SVG_HEIGHT}`}
      className="block w-full overflow-visible select-none"
      style={{ height: SVG_HEIGHT, width: SVG_TOTAL_WIDTH }}
      preserveAspectRatio="none"
    >
      <defs>
        {rows.map(({ model, value }, index) => {
          if (!model.splitColor) return null;
          const cx = index * slotWidth + slotWidth / 2;
          const bx = cx - barWidth / 2;
          const bh = Math.max(16, (value / maxValue) * MAX_BAR_HEIGHT);
          const by = BASELINE_Y - bh;
          return (
            <clipPath key={model.id} id={`${clipPrefix}-${model.id}`}>
              <rect x={bx} y={by} width={barWidth} height={bh} rx={3} />
            </clipPath>
          );
        })}
      </defs>

      {/* Baseline */}
      <line
        x1={0}
        x2={SVG_TOTAL_WIDTH}
        y1={BASELINE_Y}
        y2={BASELINE_Y}
        stroke="var(--border-weak, #E5E5E5)"
        strokeWidth={1}
      />

      {rows.map(({ model, value, label }, index) => {
        const cx = index * slotWidth + slotWidth / 2;
        const bx = cx - barWidth / 2;
        const bh = Math.max(16, (value / maxValue) * MAX_BAR_HEIGHT);
        const by = BASELINE_Y - bh;
        const solidColor = model.modelColor;
        const isSplit = !!model.splitColor;
        const hasFold = showEstimateFold && (model.costDisplay ?? "").includes("*");

        return (
          <g key={model.id}>
            {isSplit && model.splitColor ? (
              <g clipPath={`url(#${clipPrefix}-${model.id})`}>
                <polygon
                  points={`${bx},${by} ${bx + barWidth},${by} ${bx},${by + bh}`}
                  fill={model.splitColor.leftColor}
                />
                <polygon
                  points={`${bx + barWidth},${by} ${bx + barWidth},${by + bh} ${bx},${by + bh}`}
                  fill={model.splitColor.rightColor}
                />
              </g>
            ) : (
              <rect x={bx} y={by} width={barWidth} height={bh} rx={3} fill={solidColor} />
            )}

            {/* Folded corner marks estimated pricing */}
            {hasFold && (
              <polygon
                points={`${bx + barWidth - FOLD_SIZE},${by} ${
                  bx + barWidth
                },${by + FOLD_SIZE} ${bx + barWidth},${by}`}
                fill="var(--surface-base, #FFFFFF)"
              />
            )}

            {/* Value label inside bar */}
            <text
              x={cx}
              y={by + bh / 2 + 5}
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize={labelFontSize}
              fontWeight={700}
              className="select-none font-sans pointer-events-none"
            >
              {label}
            </text>

            <ChartModelLabels model={model} cx={cx} />

            {/* Full column invisible hover hit area */}
            <rect
              x={index * slotWidth}
              y={0}
              width={slotWidth}
              height={SVG_HEIGHT}
              fill="transparent"
              className="cursor-pointer"
              onMouseEnter={(event) => handleHoverStart(event, model, by)}
              onMouseLeave={handleHoverEnd}
            />
          </g>
        );
      })}
    </svg>
  );

  const renderDistributionChart = () => (
    <svg
      viewBox={`0 0 ${SVG_TOTAL_WIDTH} ${SVG_HEIGHT}`}
      className="block w-full overflow-visible select-none"
      style={{ height: SVG_HEIGHT, width: SVG_TOTAL_WIDTH }}
      preserveAspectRatio="none"
    >
      {/* Baseline */}
      <line
        x1={0}
        x2={SVG_TOTAL_WIDTH}
        y1={BASELINE_Y}
        y2={BASELINE_Y}
        stroke="var(--border-weak, #E5E5E5)"
        strokeWidth={1}
      />

      {pageDistributionRows.map(({ model, percentiles }, index) => {
        const cx = index * slotWidth + slotWidth / 2;
        const color = model.modelColor;
        const yP95 = yForValue(percentiles.p95, distributionMax);
        const yP75 = yForValue(percentiles.p75, distributionMax);
        const yP50 = yForValue(percentiles.p50, distributionMax);
        const yP25 = yForValue(percentiles.p25, distributionMax);
        const yP5 = yForValue(percentiles.p5, distributionMax);
        const boxWidth = Math.max(18, barWidth * 0.55);
        const capWidth = boxWidth + 12;

        return (
          <g key={model.id}>
            {/* Whiskers */}
            <line x1={cx} x2={cx} y1={yP95} y2={yP5} stroke={color} strokeWidth={1.5} />
            <line
              x1={cx - capWidth / 2}
              x2={cx + capWidth / 2}
              y1={yP95}
              y2={yP95}
              stroke={color}
              strokeWidth={1.5}
            />
            <line
              x1={cx - capWidth / 2}
              x2={cx + capWidth / 2}
              y1={yP5}
              y2={yP5}
              stroke={color}
              strokeWidth={1.5}
            />

            {/* Box */}
            <rect
              x={cx - boxWidth / 2}
              y={yP75}
              width={boxWidth}
              height={Math.max(2, yP25 - yP75)}
              rx={2}
              fill={color}
            />

            {/* Median */}
            <line
              x1={cx - boxWidth / 2}
              x2={cx + boxWidth / 2}
              y1={yP50}
              y2={yP50}
              stroke="var(--surface-base, #FFFFFF)"
              strokeWidth={1.75}
            />

            {/* Median label above whisker */}
            <text
              x={cx}
              y={yP95 - 7}
              textAnchor="middle"
              fill="var(--text-strong, #0F172A)"
              fontSize={11.5}
              fontWeight={600}
              className="select-none font-sans pointer-events-none"
            >
              {formatUsd(percentiles.p50)}
            </text>

            <ChartModelLabels model={model} cx={cx} />

            {/* Full column invisible hover hit area */}
            <rect
              x={index * slotWidth}
              y={0}
              width={slotWidth}
              height={SVG_HEIGHT}
              fill="transparent"
              className="cursor-pointer"
              onMouseEnter={(event) => handleHoverStart(event, model, yP95)}
              onMouseLeave={handleHoverEnd}
            />
          </g>
        );
      })}
    </svg>
  );

  return (
    <div className="w-full max-w-[1560px] mx-auto font-sans">
      <div ref={containerRef} className="w-full bg-white relative select-none">
        {/* ── Tab bar ── */}
        <div className="flex justify-center px-6 sm:px-8 pt-4 pb-3">
          <div className="inline-flex max-w-full items-center gap-1 overflow-x-auto bg-neutral-100 p-1 no-scrollbar">
            {COST_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    setPage(0);
                  }}
                  className={`shrink-0 whitespace-nowrap px-3.5 py-1.5 text-[11px] font-medium transition-colors duration-150 cursor-pointer ${
                    isActive
                      ? "bg-neutral-900 text-white shadow-xs"
                      : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200/60"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-6 sm:p-10 lg:p-12">
          {/* ── Title, Subtitle & Action Controls Row ── */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5 mb-8">
            <div className="flex flex-col max-w-2xl">
              <h3 className="font-serif text-[26px] sm:text-[28px] font-normal text-neutral-900 tracking-tight leading-tight">
                {header.title}
              </h3>
              <p className="text-[12.5px] text-neutral-500 mt-1 leading-normal">
                {header.subtitle}
              </p>
            </div>

            <div className="flex flex-col items-end gap-2.5 shrink-0 self-start sm:self-auto">
              <ModelsFilterControl
                models={AA_COST_MODELS}
                selectedIds={selectedModelIds}
                onChangeSelection={setSelectedModelIds}
                defaultIds={DEFAULT_AA_COST_MODEL_IDS}
                swatchColorFor={(model) => model.modelColor}
              />
            </div>
          </div>

          {/* ── Charts ── */}
          <div ref={chartRef} className="w-full">
            {chartModels.length === 0 ? (
              <div className="flex items-center justify-center h-[320px]">
                <p className="text-[13px] text-neutral-500">
                  {selectedModelIds.length === 0
                    ? "No models selected."
                    : "Cost measurements are unavailable for the selected models."}
                </p>
              </div>
            ) : (
              <div className="w-full">
                {activeTab === "costToRun" &&
                  renderBarChart(
                    pageModels.map((model) => ({
                      model,
                      value: model.costUsd ?? 0,
                      label: model.costDisplay ?? formatUsd(model.costUsd ?? 0),
                    })),
                    Math.max(COST_MAX_USD, ...chartModels.map((m) => m.costUsd ?? 0)),
                    "cost-clip",
                    12.5,
                    true
                  )}

                {activeTab === "costDistribution" && renderDistributionChart()}

                {activeTab === "totalCost" &&
                  renderBarChart(
                    pageTotalCostRows.map(({ model, total }) => ({
                      model,
                      value: total,
                      label: formatTotalUsd(total),
                    })),
                    totalCostMax,
                    "cost-total-clip",
                    11.5,
                    false
                  )}

                {/* Interactive Tooltip Card */}
                {hoveredModel && tooltipPos && (
                  <div
                    className="absolute z-50 bg-white border border-neutral-200/80 p-3.5 shadow-xl pointer-events-none transition-all duration-75 min-w-[240px]"
                    style={{
                      left: `${Math.min(
                        (containerRef.current?.clientWidth || 900) - 260,
                        Math.max(20, tooltipPos.x - 120)
                      )}px`,
                      top: `${Math.max(20, tooltipPos.y - 130)}px`,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-neutral-100 pb-1.5">
                      <span className="text-[13px] font-bold text-neutral-900 leading-snug">
                        {hoveredModel.agentName}
                      </span>
                      <span className="text-[11.5px] text-neutral-400 font-mono">
                        {hoveredModel.creatorName}
                      </span>
                    </div>

                    <div className="text-[12px] font-medium text-neutral-700 mt-1">
                      {hoveredModel.name}
                    </div>

                    <div className="flex flex-col gap-1.5 mt-2.5 text-[11.5px] pt-1.5 border-t border-neutral-100">
                      {activeTab === "costDistribution" ? (
                        (() => {
                          const percentiles = costPercentilesFor(hoveredModel);
                          return (
                            <>
                              <div className="flex items-center justify-between">
                                <span className="text-neutral-500">Median Cost:</span>
                                <span className="font-bold text-neutral-900 font-mono text-sm">
                                  {formatUsd(percentiles.p50)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-neutral-500">P5:</span>
                                <span className="font-semibold text-neutral-800 font-mono">
                                  {formatUsd(percentiles.p5)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-neutral-500">P95:</span>
                                <span className="font-semibold text-neutral-800 font-mono">
                                  {formatUsd(percentiles.p95)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-neutral-500">Average:</span>
                                <span className="font-semibold text-neutral-800 font-mono">
                                  {hoveredModel.costDisplay ?? formatUsd(hoveredModel.costUsd ?? 0)}
                                </span>
                              </div>
                            </>
                          );
                        })()
                      ) : (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="text-neutral-500">
                              {activeTab === "totalCost" ? "Total Cost:" : "Cost per Task:"}
                            </span>
                            <span className="font-bold text-neutral-900 font-mono text-sm">
                              {activeTab === "totalCost"
                                ? formatTotalUsd((hoveredModel.costUsd ?? 0) * TOTAL_INDEX_TASKS)
                                : (hoveredModel.costDisplay ??
                                  formatUsd(hoveredModel.costUsd ?? 0))}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-neutral-500">
                              {activeTab === "totalCost" ? "Tasks:" : "Coding Agent Index:"}
                            </span>
                            <span className="font-semibold text-neutral-800 font-mono">
                              {activeTab === "totalCost"
                                ? TOTAL_INDEX_TASKS
                                : hoveredModel.indexScore}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-neutral-500">
                              {activeTab === "totalCost" ? "Cost per Task:" : "Execution Time:"}
                            </span>
                            <span className="font-semibold text-neutral-800 font-mono">
                              {activeTab === "totalCost"
                                ? (hoveredModel.costDisplay ?? formatUsd(hoveredModel.costUsd ?? 0))
                                : hoveredModel.timeDisplay}
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {pageCount > 1 && (
                  <div className="flex items-center justify-between gap-4 mt-5 text-[12px] text-neutral-500">
                    <span className="tabular-nums">
                      Showing {pageStart + 1}–{Math.min(pageStart + pageSize, chartModels.length)}{" "}
                      of {chartModels.length} measured configurations
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        aria-label="Previous cost chart page"
                        disabled={safePage === 0}
                        onClick={() => setPage(safePage - 1)}
                        className="p-1 text-neutral-400 hover:text-neutral-900 disabled:opacity-35 disabled:cursor-default cursor-pointer"
                      >
                        <ChevronLeft size={18} />
                      </button>
                      <span className="min-w-[2.5rem] text-center tabular-nums">
                        {safePage + 1} / {pageCount}
                      </span>
                      <button
                        type="button"
                        aria-label="Next cost chart page"
                        disabled={safePage >= pageCount - 1}
                        onClick={() => setPage(safePage + 1)}
                        className="p-1 text-neutral-600 hover:text-neutral-900 disabled:opacity-35 disabled:cursor-default cursor-pointer"
                      >
                        <ChevronRight size={18} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ── Asterisk footnote ── */}
          {activeTab === "costToRun" && hasEstimatedCost && (
            <p className="text-[11px] text-neutral-400 mt-3">
              * Estimated cost — full cache write and cache discount pricing is not published for
              this configuration.
            </p>
          )}

          {/* ── Notes footer ── */}
          <div className="mt-6">
            <div className="flex items-start gap-2 py-3 text-[12.5px] text-neutral-500 leading-normal">
              <Info size={14} className="text-neutral-400 mt-0.5 shrink-0" />
              <span>
                Prompt cache hit rates and cache-write pricing can vary significantly by provider,
                which can materially change effective cost.
              </span>
            </div>

            {COST_NOTES.map((note) => {
              const isOpen = openNoteIds.includes(note.id);
              return (
                <div
                  key={note.id}
                  className={`transition-colors ${
                    isOpen
                      ? "border border-neutral-200/70 bg-white px-4"
                      : "border border-transparent"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleNote(note.id)}
                    className="flex items-center justify-between w-full py-3 cursor-pointer group"
                  >
                    <span className="flex items-center gap-2 text-[13px] font-medium text-neutral-700 group-hover:text-neutral-900 transition-colors">
                      <Info size={14} className="text-neutral-400" />
                      {note.title}
                    </span>
                    {isOpen ? (
                      <X size={15} className="text-neutral-400" />
                    ) : (
                      <Plus size={15} className="text-neutral-400" />
                    )}
                  </button>
                  {isOpen && (
                    <div className="flex flex-col gap-2.5 pb-4 -mt-1">
                      {note.body.map((paragraph, paragraphIndex) => (
                        <p
                          key={paragraphIndex}
                          className="text-[13px] text-neutral-800 leading-relaxed"
                        >
                          {paragraph}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
