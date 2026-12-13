import React, { useState, useMemo, useRef, useEffect } from "react";
import { ChevronLeft, ChevronRight, Info, Plus } from "lucide-react";
import {
  ALL_CODING_AGENT_MODELS,
  DEFAULT_CODING_AGENT_MODEL_IDS,
  resolveCodingAgentToModelIds,
  type CodingAgentModelItem,
} from "../data/codingAgentBenchmarks";
import { buildAaCodingAgentFullChartItems } from "../data/codingAgentTokenUsage";
import { BENCHMARK_CATALOG_FILTER_ITEMS } from "../ui/ChartCardControls";
import { BenchmarkModelsFilterDropdown } from "../ui/BenchmarkModelsFilterDropdown";
import { SaraLogoMark } from "../ui/SaraLogoMark";
import { getBenchmarkChartColor } from "../ui/creatorBranding";
import { CreatorLogo } from "../ui/CreatorLogo";
import type { CreatorId } from "../types";

export interface CodingAgentIndexesFullChartProps {
  variant?: "overview" | "performance";
}

type MetricTab =
  "index" | "cost" | "time" | "scoreByBenchmark" | "deepSwe" | "terminalBench" | "sweAtlas";

const BENCHMARK_SERIES: {
  key: "deepSwe" | "terminalBench" | "sweAtlas";
  label: string;
  color: string;
}[] = [
  { key: "deepSwe", label: "DeepSWE v1.1", color: "#736CD3" },
  { key: "terminalBench", label: "Terminal-Bench 4.0", color: "#2E90FA" },
  { key: "sweAtlas", label: "SWE-Atlas-QnA", color: "#F97316" },
];

const BENCHMARK_MAX = 100;
const GROUPED_BAR_GAP = 3;
const DEFAULT_CATALOG_MODEL_IDS = Array.from(
  new Set(DEFAULT_CODING_AGENT_MODEL_IDS.flatMap(resolveCodingAgentToModelIds))
);

type CodingAgentChartItem = Omit<CodingAgentModelItem, "turnsPerTask" | "isDefault15"> & {
  exactIndexPct?: number;
  catalogModelIds?: string[];
};

const AA_CODING_AGENT_MODELS: CodingAgentChartItem[] = buildAaCodingAgentFullChartItems();

const metricValueFor = (item: CodingAgentChartItem, tab: MetricTab): number => {
  switch (tab) {
    case "cost":
      return item.costUsd || 1;
    case "time":
      return item.executionTimeMinutes;
    case "deepSwe":
      return item.deepSweRate ?? 0;
    case "terminalBench":
      return item.terminalBenchRate ?? 0;
    case "sweAtlas":
      return item.sweAtlasRate ?? 0;
    default:
      return item.indexScore;
  }
};

const metricDisplayFor = (item: CodingAgentChartItem, tab: MetricTab): string => {
  switch (tab) {
    case "cost":
      return item.costDisplay || `$${item.costUsd}`;
    case "time":
      return item.timeDisplay;
    case "deepSwe":
      return `${(item.deepSweRate ?? 0).toFixed(1)}%`;
    case "terminalBench":
      return `${(item.terminalBenchRate ?? 0).toFixed(1)}%`;
    case "sweAtlas":
      return `${(item.sweAtlasRate ?? 0).toFixed(1)}%`;
    default:
      return `${item.indexScore}`;
  }
};

// ─── Main Component ──────────────────────────────────────────────────────────

export const CodingAgentIndexesFullChart: React.FC<CodingAgentIndexesFullChartProps> = ({
  variant = "overview",
}) => {
  const isPerformance = variant === "performance";
  const [metricTab, setMetricTab] = useState<MetricTab>("index");
  const [selectedCatalogIds, setSelectedCatalogIds] = useState<string[]>(() =>
    BENCHMARK_CATALOG_FILTER_ITEMS.map((model) => model.id)
  );
  const [hoveredModel, setHoveredModel] = useState<CodingAgentChartItem | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);
  const [isMetricInfoOpen, setIsMetricInfoOpen] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const tabs: { id: MetricTab; label: string }[] = isPerformance
    ? [
        { id: "index", label: "Index" },
        { id: "scoreByBenchmark", label: "Score by Benchmark" },
        { id: "deepSwe", label: "DeepSWE v1.1" },
        { id: "terminalBench", label: "Terminal-Bench 4.0" },
        { id: "sweAtlas", label: "SWE-Atlas-QnA" },
      ]
    : [
        { id: "index", label: "Coding Agent Index" },
        { id: "cost", label: "Cost" },
        { id: "time", label: "Execution Time" },
      ];

  const getHeaderInfo = () => {
    switch (metricTab) {
      case "index":
        return {
          title: "Sara Analysis Coding Agent Index",
          subtitle: "Higher is better",
        };
      case "cost":
        return {
          title: "Coding Agent Index Cost per Task",
          subtitle: "Average pay-per-token API cost per task (USD) · Lower is better",
        };
      case "time":
        return {
          title: "Time per Task",
          subtitle: "Average agent wall time per task · Lower is better",
        };
      case "scoreByBenchmark":
        return {
          title: "Score by Benchmark",
          subtitle:
            "Component benchmark scores across DeepSWE v1.1, Terminal-Bench 4.0, and SWE-Atlas-QnA · Higher is better",
        };
      case "deepSwe":
        return {
          title: "DeepSWE v1.1",
          subtitle: "Long-horizon software engineering tasks, 113 tasks · Higher is better",
        };
      case "terminalBench":
        return {
          title: "Terminal-Bench 4.0",
          subtitle: "Agentic terminal use, 66 tasks · Higher is better",
        };
      case "sweAtlas":
        return {
          title: "SWE-Atlas-QnA",
          subtitle: "Repository Q&A, 124 tasks · Higher is better",
        };
    }
  };

  const header = getHeaderInfo();
  const isGrouped = metricTab === "scoreByBenchmark";

  // Show every measured coding-agent configuration tied to a selected catalog model
  // (plus uncataloged AA configurations when the full catalog filter is active).
  const activeModels = useMemo(() => {
    const useAaLeaderboard = metricTab === "index" || metricTab === "cost" || metricTab === "time";
    const measuredModels: CodingAgentChartItem[] = useAaLeaderboard
      ? AA_CODING_AGENT_MODELS
      : ALL_CODING_AGENT_MODELS;
    const allCatalogSelected = selectedCatalogIds.length === BENCHMARK_CATALOG_FILTER_ITEMS.length;
    const selected = measuredModels.filter((model) => {
      const catalogIds = model.catalogModelIds ?? resolveCodingAgentToModelIds(model.id);
      if (catalogIds.length === 0) return allCatalogSelected;
      return catalogIds.some((id) => selectedCatalogIds.includes(id));
    });

    switch (metricTab) {
      case "index":
        return [...selected].sort(
          (a, b) => (b.exactIndexPct ?? b.indexScore) - (a.exactIndexPct ?? a.indexScore)
        );
      case "cost":
        return [...selected]
          .filter((m) => m.costUsd !== null)
          .sort((a, b) => (a.costUsd || 0) - (b.costUsd || 0));
      case "time":
        return [...selected].sort((a, b) => a.executionTimeMinutes - b.executionTimeMinutes);
      case "scoreByBenchmark":
        return [...selected]
          .filter((m) => m.deepSweRate !== undefined)
          .sort((a, b) => b.indexScore - a.indexScore);
      case "deepSwe":
        return [...selected]
          .filter((m) => m.deepSweRate !== undefined)
          .sort((a, b) => (b.deepSweRate ?? 0) - (a.deepSweRate ?? 0));
      case "terminalBench":
        return [...selected]
          .filter((m) => m.terminalBenchRate !== undefined)
          .sort((a, b) => (b.terminalBenchRate ?? 0) - (a.terminalBenchRate ?? 0));
      case "sweAtlas":
        return [...selected]
          .filter((m) => m.sweAtlasRate !== undefined)
          .sort((a, b) => (b.sweAtlasRate ?? 0) - (a.sweAtlasRate ?? 0));
    }
  }, [metricTab, selectedCatalogIds]);

  const catalogOptions = useMemo(() => {
    const useAaLeaderboard = metricTab === "index" || metricTab === "cost" || metricTab === "time";
    const measuredModels: CodingAgentChartItem[] = useAaLeaderboard
      ? AA_CODING_AGENT_MODELS
      : ALL_CODING_AGENT_MODELS;
    const availableModelIds = new Set(
      measuredModels.flatMap((model) => {
        const hasMetric = useAaLeaderboard
          ? metricTab === "cost"
            ? model.costUsd !== null
            : true
          : metricTab === "scoreByBenchmark" || metricTab === "deepSwe"
            ? model.deepSweRate !== undefined
            : metricTab === "terminalBench"
              ? model.terminalBenchRate !== undefined
              : metricTab === "sweAtlas"
                ? model.sweAtlasRate !== undefined
                : true;
        return hasMetric ? (model.catalogModelIds ?? resolveCodingAgentToModelIds(model.id)) : [];
      })
    );
    return BENCHMARK_CATALOG_FILTER_ITEMS.map((item) => ({
      ...item,
      badge: availableModelIds.has(item.id) ? "Has data" : "Not benchmarked",
    }));
  }, [metricTab]);

  const maxMetricValue = useMemo(() => {
    switch (metricTab) {
      case "index":
        return 75;
      case "cost":
        return Math.max(16.0, ...activeModels.map((model) => model.costUsd ?? 0));
      case "time":
        return Math.max(100, ...activeModels.map((model) => model.executionTimeMinutes));
      case "scoreByBenchmark":
      case "deepSwe":
      case "terminalBench":
      case "sweAtlas":
        return BENCHMARK_MAX;
    }
  }, [activeModels, metricTab]);

  // ── Chart Geometry ──
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(12);
  const [chartWidth, setChartWidth] = useState(912);
  const pageCount = Math.max(1, Math.ceil(activeModels.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = activeModels.slice(safePage * pageSize, (safePage + 1) * pageSize);
  const SVG_HEIGHT = 320;
  const SVG_TOTAL_WIDTH = Math.max(1, chartWidth);
  const BASELINE_Y = 198;
  const MAX_BAR_HEIGHT = 145;
  const slotGap = 12;
  const slotWidth =
    (SVG_TOTAL_WIDTH - slotGap * Math.max(0, pageItems.length - 1)) / Math.max(1, pageItems.length);
  const slotX = (index: number) => index * (slotWidth + slotGap);
  const slotCenter = (index: number) => slotX(index) + slotWidth / 2;

  useEffect(() => {
    const updateLayout = () => {
      const width = Math.max(
        240,
        Math.round(chartRef.current?.clientWidth ?? window.innerWidth - 96)
      );
      setChartWidth(width);
      setPageSize(Math.max(3, Math.min(12, Math.floor(width / 76))));
    };
    updateLayout();
    const observer = new ResizeObserver(updateLayout);
    if (chartRef.current) observer.observe(chartRef.current);
    window.addEventListener("resize", updateLayout);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateLayout);
    };
  }, []);

  useEffect(() => setPage(0), [metricTab, selectedCatalogIds]);
  const barWidth = Math.max(16, slotWidth - 12);

  const modelsFilter = (
    <BenchmarkModelsFilterDropdown
      items={catalogOptions}
      selectedIds={selectedCatalogIds}
      onChangeSelection={setSelectedCatalogIds}
      totalCount={BENCHMARK_CATALOG_FILTER_ITEMS.length}
      unitLabel="models"
      defaultIds={DEFAULT_CATALOG_MODEL_IDS}
      className="flex flex-col items-end gap-0 shrink-0 relative"
      sidePanel
    />
  );

  return (
    <div className="w-full flex flex-col gap-3.5 font-sans">
      {/* ── Section heading (overview variant only) ── */}
      {!isPerformance && (
        <div className="flex items-center w-full">
          <div className="flex items-center gap-2.5">
            <SaraLogoMark size={16} color="#171717" className="shrink-0" />
            <h2 className="font-serif text-[30px] sm:text-[32px] font-normal leading-none text-neutral-900 tracking-tight">
              Indexes
            </h2>
          </div>
        </div>
      )}

      {/* ── Main Card ── */}
      <div
        ref={containerRef}
        className={`w-full relative select-none ${isPerformance ? "rounded-2xl bg-white" : ""}`}
      >
        {/* Performance variant: full-width tab bar at card top */}
        {isPerformance && (
          <div className="flex items-center justify-center px-6 sm:px-8 pt-4 pb-3 border-b border-transparent">
            <div className="inline-flex max-w-full items-center gap-1 overflow-x-auto bg-neutral-100 p-1 no-scrollbar">
              {tabs.map((tab) => {
                const isActive = metricTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setMetricTab(tab.id)}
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
        )}

        <div className={isPerformance ? "p-6 sm:p-10 lg:p-12" : ""}>
          {/* Overview variant: pill-style tab bar inside the card */}
          {!isPerformance && (
            <div className="mb-5 flex items-center justify-center">
              <div className="inline-flex max-w-full items-center gap-1 overflow-x-auto bg-neutral-100 p-1 no-scrollbar">
                {tabs.map((tab) => {
                  const isActive = metricTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setMetricTab(tab.id)}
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
          )}

          {/* ── Title, Subtitle & Action Controls Row ── */}
          <div className="mb-8 flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-col">
              <h3 className="font-serif text-[26px] sm:text-[28px] font-normal text-neutral-900 tracking-tight leading-tight">
                {header.title}
              </h3>
              {header.subtitle && (
                <p className="mt-1 text-[14px] leading-normal text-neutral-500">
                  {header.subtitle}
                </p>
              )}
            </div>

            {isPerformance ? (
              <div className="flex flex-col items-end gap-2.5 shrink-0 self-start sm:self-auto">
                {isGrouped ? (
                  <div className="flex items-center gap-3">
                    {BENCHMARK_SERIES.map((series) => (
                      <span
                        key={series.key}
                        className="inline-flex items-center gap-1.5 text-[11px] text-neutral-500 whitespace-nowrap"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-[2px]"
                          style={{ backgroundColor: getBenchmarkChartColor(series.color) }}
                        />
                        {series.label}
                      </span>
                    ))}
                  </div>
                ) : null}

                {modelsFilter}
              </div>
            ) : (
              <div className="flex items-center gap-2.5 self-start sm:self-auto shrink-0">
                {modelsFilter}
              </div>
            )}
          </div>

          {/* ── SVG Chart Area ── */}
          <div ref={chartRef} className="relative mt-7 w-full">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${SVG_TOTAL_WIDTH} ${SVG_HEIGHT}`}
              className="block w-full overflow-visible select-none"
              style={{ height: SVG_HEIGHT }}
              preserveAspectRatio="none"
            >
              {/* Clip path definitions for Devin Fusion diagonal split */}
              <defs>
                {pageItems.map((item, idx) => {
                  if (!item.splitColor || isGrouped) return null;
                  const cx = slotCenter(idx);
                  const bx = cx - barWidth / 2;
                  const val = metricValueFor(item, metricTab);
                  const bh = Math.max(
                    20,
                    Math.min(MAX_BAR_HEIGHT, (val / maxMetricValue) * MAX_BAR_HEIGHT)
                  );
                  const by = BASELINE_Y - bh;
                  return (
                    <clipPath key={`clip-${item.id}`} id={`clip-${item.id}`}>
                      <rect x={bx} y={by} width={barWidth} height={bh} rx={3} />
                    </clipPath>
                  );
                })}
              </defs>

              <line
                x1={0}
                y1={BASELINE_Y}
                x2={SVG_TOTAL_WIDTH}
                y2={BASELINE_Y}
                stroke="#e5e5e5"
                strokeWidth={1}
              />

              {/* Bars */}
              {pageItems.map((item, idx) => {
                const cx = slotCenter(idx);
                const bx = cx - barWidth / 2;

                const val = metricValueFor(item, metricTab);
                const displayVal = metricDisplayFor(item, metricTab);

                const bh = Math.max(
                  20,
                  Math.min(MAX_BAR_HEIGHT, (val / maxMetricValue) * MAX_BAR_HEIGHT)
                );
                const by = BASELINE_Y - bh;
                const solidColor = getBenchmarkChartColor(item.modelColor);
                const isDevinSplit = !!item.splitColor;

                return (
                  <g key={item.id} className="transition-opacity duration-150">
                    {/* The Bar */}
                    {isGrouped ? (
                      <g>
                        {BENCHMARK_SERIES.map((series, seriesIndex) => {
                          const seriesValue = metricValueFor(item, series.key);
                          const seriesHeight = Math.max(
                            6,
                            Math.min(MAX_BAR_HEIGHT, (seriesValue / BENCHMARK_MAX) * MAX_BAR_HEIGHT)
                          );
                          const seriesWidth = (barWidth - GROUPED_BAR_GAP * 2) / 3;
                          const seriesX = bx + seriesIndex * (seriesWidth + GROUPED_BAR_GAP);
                          return (
                            <rect
                              key={series.key}
                              x={seriesX}
                              y={BASELINE_Y - seriesHeight}
                              width={seriesWidth}
                              height={seriesHeight}
                              rx={2}
                              fill={getBenchmarkChartColor(series.color)}
                            />
                          );
                        })}
                      </g>
                    ) : isDevinSplit && item.splitColor ? (
                      <g clipPath={`url(#clip-${item.id})`}>
                        <polygon
                          points={`${bx},${by} ${bx + barWidth},${by} ${bx},${by + bh}`}
                          fill={getBenchmarkChartColor(item.splitColor.leftColor)}
                        />
                        <polygon
                          points={`${bx + barWidth},${by} ${bx + barWidth},${by + bh} ${bx},${by + bh}`}
                          fill={getBenchmarkChartColor(item.splitColor.rightColor)}
                        />
                      </g>
                    ) : (
                      <rect
                        x={bx}
                        y={by}
                        width={barWidth}
                        height={bh}
                        rx={3}
                        fill={solidColor}
                        className="transition-all duration-150 group-hover:opacity-90"
                      />
                    )}

                    {/* Keep scores inside bars, as in the Intelligence Index chart. */}
                    {!isGrouped && (
                      <text
                        x={cx}
                        y={by + Math.min(20, bh / 2 + 4)}
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize={12}
                        fontWeight={600}
                        className="select-none font-mono pointer-events-none tabular-nums"
                      >
                        {displayVal}
                      </text>
                    )}

                    {/* Full column invisible hover hit area */}
                    <rect
                      x={slotX(idx)}
                      y={0}
                      width={slotWidth}
                      height={SVG_HEIGHT}
                      fill="transparent"
                      className="cursor-pointer"
                      onMouseEnter={(e) => {
                        const rect = containerRef.current?.getBoundingClientRect();
                        const clientRect = e.currentTarget.getBoundingClientRect();
                        if (rect) {
                          setTooltipPos({
                            x: clientRect.left - rect.left + clientRect.width / 2,
                            y: clientRect.top - rect.top + by,
                          });
                        }
                        setHoveredModel(item);
                      }}
                      onMouseLeave={() => {
                        setHoveredModel(null);
                        setTooltipPos(null);
                      }}
                    />
                  </g>
                );
              })}
            </svg>

            <div
              className="pointer-events-none absolute left-0 right-0 top-[207px] grid w-full gap-3"
              style={{ gridTemplateColumns: `repeat(${pageItems.length}, minmax(0, 1fr))` }}
              aria-hidden="true"
            >
              {pageItems.map((item) => (
                <div key={`${item.id}-creator`} className="flex items-center justify-center py-0.5">
                  <div className="flex h-6 w-6 items-center justify-center">
                    <CreatorLogo creator={item.creatorId as CreatorId} size={19} />
                  </div>
                </div>
              ))}
            </div>

            <div
              className="pointer-events-none absolute left-0 right-0 top-[232px] grid w-full gap-3"
              style={{ gridTemplateColumns: `repeat(${pageItems.length}, minmax(0, 1fr))` }}
            >
              {pageItems.map((item) => (
                <div
                  key={`${item.id}-label`}
                  className="min-w-0 min-h-[52px] px-1 text-center text-[10px] font-medium leading-tight text-neutral-600"
                  title={`${item.agentName} ${item.modelLines.join(" ")} ${
                    metricTab === "cost" || metricTab === "time" ? (item.providerDisplay ?? "") : ""
                  }`.trim()}
                >
                  <span className="break-words">
                    {item.agentName} {item.modelLines.join(" ")}
                    {(metricTab === "cost" || metricTab === "time") && item.providerDisplay
                      ? ` ${item.providerDisplay}`
                      : ""}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-2 flex items-center justify-between gap-3 text-xs text-neutral-500">
              <span className="tabular-nums">
                Showing {activeModels.length === 0 ? 0 : safePage * pageSize + 1}–
                {Math.min((safePage + 1) * pageSize, activeModels.length)} of {activeModels.length}{" "}
                measured configurations
              </span>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  aria-label="Previous coding agent results"
                  disabled={safePage === 0}
                  onClick={() => setPage(safePage - 1)}
                  className="rounded-full p-1.5 text-neutral-700 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-30"
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="tabular-nums">
                  {safePage + 1} / {pageCount}
                </span>
                <button
                  type="button"
                  aria-label="Next coding agent results"
                  disabled={safePage >= pageCount - 1}
                  onClick={() => setPage(safePage + 1)}
                  className="rounded-full p-1.5 text-neutral-700 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-30"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>

            {/* Interactive Tooltip Card */}
            {hoveredModel && tooltipPos && (
              <div
                className="absolute z-50 bg-white border border-neutral-200/80 rounded-xl p-3.5 shadow-xl pointer-events-none transition-all duration-75 min-w-[240px]"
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
                  <div className="flex items-center justify-between">
                    <span className="text-neutral-500">Coding Agent Index:</span>
                    <span className="font-bold text-neutral-900 font-mono text-sm">
                      {hoveredModel.indexScore}
                    </span>
                  </div>
                  {hoveredModel.costDisplay && (
                    <div className="flex items-center justify-between">
                      <span className="text-neutral-500">Cost per Task:</span>
                      <span className="font-semibold text-neutral-800 font-mono">
                        {hoveredModel.costDisplay}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-neutral-500">Execution Time:</span>
                    <span className="font-semibold text-neutral-800 font-mono">
                      {hoveredModel.timeDisplay}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* ── Footer: What This Metric Means (performance variant only) ── */}
          {isPerformance && (
            <div className="mt-6 pt-4 border-t border-transparent">
              <button
                type="button"
                onClick={() => setIsMetricInfoOpen((prev) => !prev)}
                className="flex items-center justify-between w-full cursor-pointer group"
              >
                <span className="flex items-center gap-2 text-[13px] font-medium text-neutral-700 group-hover:text-neutral-900 transition-colors">
                  <Info size={14} className="text-neutral-400" />
                  What This Metric Means
                </span>
                <Plus
                  size={15}
                  className={`text-neutral-400 transition-transform duration-150 ${
                    isMetricInfoOpen ? "rotate-45" : ""
                  }`}
                />
              </button>
              {isMetricInfoOpen && (
                <p className="text-[12.5px] text-neutral-500 leading-relaxed mt-3 animate-in fade-in duration-150">
                  The Index tab reports Artificial Analysis Coding Agent Index v2.1 (an equal-weight
                  composite across FrontierCode-AA 2.0, Terminal-Bench 4.1, and SWE-Atlas-QnA-AA),
                  while the per-benchmark drilldown tabs preserve the 303-task DeepSWE v1.1,
                  Terminal-Bench 4.0, and SWE-Atlas-QnA evaluation breakdown. Each component
                  averages pass@1 across three attempts per task.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
