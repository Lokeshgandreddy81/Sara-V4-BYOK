import React, { useState, useMemo, useEffect, useCallback, useRef, useId } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight, List, Minus, Plus } from "lucide-react";
import { CreatorLogo } from "../ui/CreatorLogo";
import { getBenchmarkChartColor, getCreatorColor } from "../ui/creatorBranding";
import { BENCHMARK_MODELS, CREATOR_METADATA } from "../data/benchmarkModels";
import { FrontierIntelligenceOverTimeChart } from "./FrontierIntelligenceOverTimeChart";
import { CodingAgentIndexesFullChart } from "./CodingAgentIndexesFullChart";
import { CapabilityIndexesSection } from "./CapabilityIndexesSection";
import CatalogMetricSection from "./CatalogMetricSection";
import { buildTradeoffPlottedPoints, findNearestTradeoffPoint } from "./modelTradeoffScatter";
import {
  BenchmarkModelsFilterDropdown,
  BenchmarkFilterModelItem,
} from "../ui/BenchmarkModelsFilterDropdown";
import { SaraLogoMark } from "../ui/SaraLogoMark";
import {
  IMAGE_MODELS_DATA,
  VIDEO_MODELS_DATA,
  SPEECH_MODELS_DATA,
} from "../data/multimodalModelsData";

// ─── Data Types ──────────────────────────────────────────────────────────────

export interface BenchmarkChartItem {
  name: string;
  creator: string;
  value: number;
  label: string;
  color?: string;
  ciLower?: number;
  ciUpper?: number;
}

export interface MetricCardConfig {
  title: string;
  subtitle: string;
  accentColor: string;
  metricLabel: "Higher is better" | "Lower is better";
  items: BenchmarkChartItem[];
  allItems?: BenchmarkChartItem[];
  modelOptions?: BenchmarkFilterModelItem[];
}

const CATALOG_MODEL_FILTER_ITEMS: BenchmarkFilterModelItem[] = BENCHMARK_MODELS.map((model) => ({
  id: model.name,
  name: model.name,
  creator: model.creator,
  color: CREATOR_METADATA[model.creator]?.accentColor,
}));

// Language charts derive from the model catalog so names and measurements have one source.
function buildLanguageMetricCard(
  metric: "intelligence" | "speed" | "cost",
  title: string,
  subtitle: string,
  accentColor: string,
  metricLabel: MetricCardConfig["metricLabel"]
): MetricCardConfig {
  const items = BENCHMARK_MODELS.flatMap((model) => {
    const value =
      metric === "intelligence"
        ? model.quality.intelligenceIndex
        : metric === "speed"
          ? model.performance.outputSpeedTokensPerSec?.median
          : model.pricing.costPerTaskUsd;
    if (
      value == null ||
      !Number.isFinite(value) ||
      (metric === "cost" && model.pricingAvailable === false)
    )
      return [];

    const label =
      metric === "cost"
        ? `$${value < 0.01 ? value.toPrecision(2) : value.toFixed(2)}`
        : `${Number.isInteger(value) ? value : value.toFixed(1)}${metric === "speed" ? " t/s" : ""}`;
    return [
      {
        name: model.name,
        creator: model.creator,
        value,
        label,
        color: CREATOR_METADATA[model.creator]?.accentColor,
      },
    ];
  }).sort((a, b) => (metric === "cost" ? a.value - b.value : b.value - a.value));

  return {
    title,
    subtitle,
    accentColor,
    metricLabel,
    items: items.slice(0, 30),
    allItems: items,
    modelOptions: CATALOG_MODEL_FILTER_ITEMS.map((option) => ({
      ...option,
      badge: items.some((item) => item.name === option.name) ? "Data" : "No data",
    })),
  };
}

const LANGUAGE_MODELS_DATA = {
  intelligence: buildLanguageMetricCard(
    "intelligence",
    "Intelligence",
    "Sara Analysis Intelligence Index",
    "#736CD3",
    "Higher is better"
  ),
  speed: buildLanguageMetricCard(
    "speed",
    "Speed",
    "Output tokens per second",
    "#171717",
    "Higher is better"
  ),
  cost: buildLanguageMetricCard(
    "cost",
    "Cost per Task",
    "Weighted average cost (USD) per Sara Analysis Intelligence Index task",
    "#171717",
    "Lower is better"
  ),
};

const RECENT_AA_MODELS = BENCHMARK_MODELS.filter(
  (model) =>
    model.id.startsWith("gpt-6-2-") ||
    model.id === "qwen4-max" ||
    model.id === "astra-for-law-6-2-max" ||
    model.id === "joyai-vl-preview"
);

interface FullIndexModelItem {
  id: string;
  name: string;
  creator: string;
  score: number;
  color: string;
  weights: "proprietary" | "open_weights" | "open_restricted";
  modality: "multimodal" | "text_only";
}

// Plot only catalog-published scores. Models with no score stay discoverable in
// the selector and are labeled accordingly, but never receive an inferred value.
const INTELLIGENCE_INDEX_CHART_MODELS: FullIndexModelItem[] = BENCHMARK_MODELS.flatMap((model) => {
  const score = model.quality.intelligenceIndex;
  if (score == null || !Number.isFinite(score)) return [];
  const weights: FullIndexModelItem["weights"] =
    model.weightsType === "open-weights"
      ? "open_weights"
      : model.weightsType === "commercial-restricted"
        ? "open_restricted"
        : "proprietary";
  const modality: FullIndexModelItem["modality"] = model.modalities.some(
    (entry) => entry !== "text"
  )
    ? "multimodal"
    : "text_only";
  return [
    {
      id: model.id,
      name: model.name,
      creator: model.creator,
      score,
      color: CREATOR_METADATA[model.creator]?.accentColor ?? "#171717",
      weights,
      modality,
    },
  ];
}).sort((a, b) => b.score - a.score);

const INTELLIGENCE_INDEX_MODEL_OPTIONS: BenchmarkFilterModelItem[] = BENCHMARK_MODELS.map(
  (model) => ({
    id: model.id,
    name: model.name,
    creator: model.creator,
    color: CREATOR_METADATA[model.creator]?.accentColor,
    badge: model.quality.intelligenceIndex == null ? "No data" : "Data",
  })
);

const DEFAULT_INTELLIGENCE_INDEX_IDS = INTELLIGENCE_INDEX_CHART_MODELS.slice(0, 18).map(
  (model) => model.id
);

// ─── Center Intelligence Index Chart Component (from screenshot) ─────────────

export const IntelligenceIndexFullChart: React.FC<{
  onSelectModel?: (modelId: string) => void;
}> = ({ onSelectModel }) => {
  const [filterTab, setFilterTab] = useState<string>("intelligence-index");
  const [selectedIds, setSelectedIds] = useState<string[]>(DEFAULT_INTELLIGENCE_INDEX_IDS);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(12);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const filterTabs = [
    { id: "intelligence-index", label: "Intelligence Index" },
    { id: "weights", label: "Open Weights / Proprietary" },
    { id: "inputs", label: "Text Only / Multimodal Inputs" },
  ];

  const CHART_HEIGHT = 245;
  useEffect(() => {
    const updatePageSize = () => {
      setPageSize(Math.max(3, Math.min(12, Math.floor((window.innerWidth - 96) / 96))));
    };
    updatePageSize();
    window.addEventListener("resize", updatePageSize);
    return () => window.removeEventListener("resize", updatePageSize);
  }, []);
  const selectedModels = useMemo(
    () => INTELLIGENCE_INDEX_CHART_MODELS.filter((item) => selectedIds.includes(item.id)),
    [selectedIds]
  );
  const pageCount = Math.max(1, Math.ceil(selectedModels.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pageModels = selectedModels.slice(safePage * pageSize, (safePage + 1) * pageSize);
  const firstModelNumber = selectedModels.length === 0 ? 0 : safePage * pageSize + 1;
  const lastModelNumber = Math.min((safePage + 1) * pageSize, selectedModels.length);
  const maxScore = 70;

  // Title and subtitle per tab
  const getHeaderInfo = () => {
    switch (filterTab) {
      case "weights":
        return { title: "Sara Analysis Intelligence Index by Open Weights / Proprietary" };
      case "inputs":
        return { title: "Sara Analysis Intelligence Index by Input Modality" };
      case "intelligence-index":
      default:
        return { title: "Sara Analysis Intelligence Index" };
    }
  };

  const headerInfo = getHeaderInfo();

  // Color resolver per tab
  const getBarColor = (item: FullIndexModelItem): string => {
    switch (filterTab) {
      case "weights":
        if (item.weights === "open_weights") return "#4BA3FB";
        if (item.weights === "open_restricted") return "#2256F2";
        return "#111111"; // proprietary
      case "inputs":
        if (item.modality === "text_only") return "#111111";
        return "#4BA3FB"; // multimodal
      case "intelligence-index":
      default:
        return item.color;
    }
  };

  return (
    <div className="w-full flex flex-col gap-6 py-2 px-1">
      {/* Top Filter Buttons */}
      <div className="flex w-full justify-center pb-1">
        <div className="inline-flex max-w-full items-center gap-1 overflow-x-auto bg-neutral-100 p-1 no-scrollbar">
          {filterTabs.map((tab) => {
            const isActive = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id)}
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

      {/* Header Info Area */}
      <div>
        <h2 className="font-serif text-[26px] sm:text-[28px] font-normal text-neutral-900 tracking-tight leading-tight">
          {headerInfo.title}
        </h2>
      </div>

      {/* Legend & Watermark */}
      <div className="flex flex-wrap items-center justify-between text-[12px] text-neutral-500 pt-0.5 gap-y-2">
        <div className="flex flex-wrap items-center gap-4">
          {/* Tab-specific legend items */}
          {filterTab === "weights" && (
            <>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[var(--text-strong,#111111)] inline-block shrink-0" />
                <span>Proprietary</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#4BA3FB] inline-block shrink-0" />
                <span>Open Weights</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#2256F2] inline-block shrink-0" />
                <span>Open Weights (Commercial Use Restricted)</span>
              </div>
            </>
          )}

          {filterTab === "inputs" && (
            <>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#4BA3FB] inline-block shrink-0" />
                <span>Multimodal</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[var(--text-strong,#111111)] inline-block shrink-0" />
                <span>Text Only</span>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-[12px] text-neutral-500 tabular-nums">
          {selectedIds.length} selected · {INTELLIGENCE_INDEX_CHART_MODELS.length} of{" "}
          {BENCHMARK_MODELS.length} catalog models have a published score
        </div>
        <BenchmarkModelsFilterDropdown
          items={INTELLIGENCE_INDEX_MODEL_OPTIONS}
          selectedIds={selectedIds}
          onChangeSelection={(ids) => {
            setSelectedIds(ids);
            setPage(0);
          }}
          totalCount={BENCHMARK_MODELS.length}
          unitLabel="models"
          defaultIds={DEFAULT_INTELLIGENCE_INDEX_IDS}
        />
      </div>

      {/* Chart Canvas: Intelligence Index models (Seamlessly immersed into background) */}
      <div className="relative mt-2 w-full">
        <div className="w-full">
          {/* Vertical Bars */}
          <div
            className="grid items-end gap-3 pt-4 pb-0 relative"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, pageModels.length)}, minmax(0, 1fr))`,
              height: `${CHART_HEIGHT}px`,
            }}
          >
            {pageModels.map((item) => {
              const ratio = item.score / maxScore;
              const barHeightPx = Math.max(34, Math.round(ratio * (CHART_HEIGHT - 38)));
              const barColor = getBenchmarkChartColor(getBarColor(item));
              const isDimmed = hoveredId !== null && hoveredId !== item.id;
              const isHovered = hoveredId === item.id;
              return (
                <div
                  key={item.id}
                  className={`flex-1 flex flex-col items-center justify-end relative h-full transition-opacity duration-150 ease-out ${
                    onSelectModel ? "cursor-pointer" : "cursor-default"
                  } ${isDimmed ? "opacity-35" : "opacity-100"}`}
                  onMouseEnter={() => setHoveredId(item.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => onSelectModel?.(item.id)}
                  title={`${item.name.replace(/\n/g, " ")}: ${item.score}`}
                >
                  {/* Score inside bar */}
                  <div
                    className="w-full rounded-t-[6px] flex items-center justify-center origin-bottom relative overflow-hidden transition-[height,transform] duration-200 ease-out shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]"
                    style={{
                      height: `${barHeightPx}px`,
                      backgroundColor: barColor,
                      transform: isHovered ? "translateY(-2px)" : "translateY(0)",
                    }}
                  >
                    <span className="text-[11px] font-mono font-semibold tabular-nums text-white select-none">
                      {item.score}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom baseline */}
          <div className="w-full border-b border-neutral-200/50" />

          {/* Creator Brand Logo Row */}
          <div
            className="grid gap-3 pt-3.5 pb-1"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, pageModels.length)}, minmax(0, 1fr))`,
            }}
          >
            {pageModels.map((item) => (
              <div
                key={item.id}
                className="flex-1 flex justify-center items-center py-0.5"
                title={`${item.name.replace(/\n/g, " ")} (${item.creator})`}
              >
                <div className="w-6 h-6 flex items-center justify-center">
                  <CreatorLogo creator={item.creator} size={19} />
                </div>
              </div>
            ))}
          </div>

          {/* Angled Model Labels: Hanging cleanly below logos, angled at -55deg */}
          <div
            className="grid gap-3 pt-2 pb-4"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, pageModels.length)}, minmax(0, 1fr))`,
            }}
          >
            {pageModels.map((item) => (
              <div
                key={item.id}
                className="min-w-0 text-center text-[10px] leading-tight text-neutral-600 font-medium"
                title={item.name}
              >
                <span className="line-clamp-none break-words lg:line-clamp-3">{item.name}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 text-[12px] text-neutral-500">
        <span className="tabular-nums">
          {selectedModels.length === 0
            ? "No selected models have a published Intelligence Index score."
            : `Showing ${firstModelNumber}–${lastModelNumber} of ${selectedModels.length} selected models with scores`}
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            aria-label="Previous models"
            disabled={safePage === 0}
            onClick={() => setPage(safePage - 1)}
            className="rounded-full p-1.5 text-neutral-700 hover:bg-neutral-100 disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <ChevronLeft size={16} />
          </button>
          <span className="tabular-nums">
            {safePage + 1} / {pageCount}
          </span>
          <button
            type="button"
            aria-label="Next models"
            disabled={safePage >= pageCount - 1}
            onClick={() => setPage(safePage + 1)}
            className="rounded-full p-1.5 text-neutral-700 hover:bg-neutral-100 disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
};

// The model catalog has no task-token measurements; costs and pricing are not used as proxies.
export const TokenUseFullSection: React.FC<{ onSelectModel?: (modelId: string) => void }> = ({
  onSelectModel,
}) => (
  <CatalogMetricSection
    title="Token Use"
    subtitle="Cumulative input and output tokens across the Intelligence Index evaluation"
    metricKey="tokens"
    emptyMessage="No selected models have published Intelligence Index token totals. All catalog models remain selectable."
    onSelectModel={onSelectModel}
  />
);

export const CostFullSection: React.FC<{ onSelectModel?: (modelId: string) => void }> = ({
  onSelectModel,
}) => (
  <CatalogMetricSection
    title="Cost per Task"
    subtitle="Sara Analysis standardized task-cost estimate · USD · Lower is better"
    metricKey="cost"
    emptyMessage="No selected models have a published task-cost estimate."
    onSelectModel={onSelectModel}
  />
);

export const ContextWindowFullSection: React.FC<{ onSelectModel?: (modelId: string) => void }> = ({
  onSelectModel,
}) => (
  <CatalogMetricSection
    title="Context Window"
    subtitle="Published maximum context window · tokens · Higher is more"
    metricKey="context"
    emptyMessage="No selected models have a published context-window value."
    onSelectModel={onSelectModel}
  />
);

export const TimePerTaskFullSection: React.FC<{ onSelectModel?: (modelId: string) => void }> = ({
  onSelectModel,
}) => (
  <CatalogMetricSection
    title="Time per Task"
    subtitle="Published average task time · minutes · Lower is better"
    metricKey="taskTime"
    emptyMessage="No selected models have a published time-per-task result."
    onSelectModel={onSelectModel}
  />
);

export const ResponseTimeFullSection: React.FC<{ onSelectModel?: (modelId: string) => void }> = ({
  onSelectModel,
}) => (
  <CatalogMetricSection
    title="End-to-End Response Time"
    subtitle="Seconds to output 500 tokens, including reasoning · Lower is better"
    metricKey="responseTime"
    emptyMessage="No selected models have a published end-to-end 500-token response-time result."
    onSelectModel={onSelectModel}
  />
);

export const BenchmarkBarCard: React.FC<{
  config: MetricCardConfig;
}> = ({ config }) => {
  const { title, subtitle, accentColor, metricLabel } = config;
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    config.items.map((item) => item.name)
  );
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(12);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  useEffect(() => {
    const updatePageSize = () =>
      setPageSize(Math.max(4, Math.min(12, Math.floor((window.innerWidth - 64) / 88))));
    updatePageSize();
    window.addEventListener("resize", updatePageSize);
    return () => window.removeEventListener("resize", updatePageSize);
  }, []);
  const dataItems = config.allItems ?? config.items;
  const items = dataItems.filter((item) => selectedIds.includes(item.name));
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = items.slice(safePage * pageSize, (safePage + 1) * pageSize);
  useEffect(() => setPage(0), [selectedIds, title]);
  const modelOptions =
    config.modelOptions ??
    dataItems.map((item) => ({
      id: item.name,
      name: item.name,
      creator: item.creator,
      color: item.color,
      badge: "Data",
    }));
  const dataNames = new Set(dataItems.map((item) => item.name));

  if (items.length === 0) {
    const titleId = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-title`;
    return (
      <section className="flex min-w-0 flex-col bg-white p-5 sm:p-6" aria-labelledby={titleId}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h2
            id={titleId}
            className="font-serif text-[24px] sm:text-[26px] font-normal text-neutral-900 tracking-tight leading-tight"
          >
            {title}
          </h2>
          <BenchmarkModelsFilterDropdown
            items={modelOptions}
            selectedIds={selectedIds}
            onChangeSelection={setSelectedIds}
            totalCount={modelOptions.length}
            defaultIds={config.items.map((item) => item.name)}
          />
        </div>
        <p role="status" aria-live="polite" className="mt-3 text-[13px] text-neutral-600">
          No benchmark data is available for the selected models.
        </p>
      </section>
    );
  }

  // Chart dimensions & scaling (+10% size increase for maximum clarity)
  const CHART_HEIGHT = 245;
  const values = items.map((it) => it.value);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const isLowerBetter = metricLabel === "Lower is better";

  const gridColsStyle: React.CSSProperties = {
    display: "grid",
    gridTemplateColumns: `repeat(${pageItems.length}, minmax(0, 1fr))`,
  };

  return (
    <section className="flex min-w-0 flex-col overflow-hidden bg-white p-5 sm:p-6">
      <div className="text-left">
        <div className="mb-1 flex items-center gap-2.5">
          <SaraLogoMark size={18} color={accentColor} className="shrink-0" />
          <h2 className="font-serif text-[24px] sm:text-[26px] font-normal text-neutral-900 tracking-tight leading-tight">
            {title}
          </h2>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-neutral-500">
          <p>{subtitle}</p>
          <span aria-hidden="true" className="text-neutral-300">
            ·
          </span>
          <span className="rounded-full bg-neutral-100 px-2.5 py-1 text-[10px] font-medium text-neutral-600">
            {metricLabel}
          </span>
        </div>
      </div>

      <div className="mt-4 flex justify-end">
        <BenchmarkModelsFilterDropdown
          items={modelOptions.map((option) => ({
            ...option,
            badge: dataNames.has(option.name) ? "Data" : "No data",
          }))}
          selectedIds={selectedIds}
          onChangeSelection={setSelectedIds}
          totalCount={modelOptions.length}
          defaultIds={config.items.map((item) => item.name)}
        />
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-[12px] text-neutral-500">
        <span className="tabular-nums" aria-live="polite">
          {items.length} selected models with data · Showing{" "}
          {items.length === 0 ? 0 : safePage * pageSize + 1}–
          {Math.min((safePage + 1) * pageSize, items.length)} of {items.length}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={`Previous ${title} results`}
            disabled={safePage === 0}
            onClick={() => setPage(safePage - 1)}
            className="rounded-full p-1.5 text-neutral-700 hover:bg-neutral-100 disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <ChevronLeft size={16} />
          </button>
          <span className="tabular-nums">
            {safePage + 1} / {pageCount}
          </span>
          <button
            type="button"
            aria-label={`Next ${title} results`}
            disabled={safePage >= pageCount - 1}
            onClick={() => setPage(safePage + 1)}
            className="rounded-full p-1.5 text-neutral-700 hover:bg-neutral-100 disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {/* Chart Canvas Area */}
      <div className="mt-3 w-full" role="group" aria-label={`${title} chart and model labels`}>
        <div className="relative w-full">
          {/* Vertical Bars */}
          <div
            className="gap-2 sm:gap-2.5 pt-4 pb-1 relative w-full"
            style={{ height: `${CHART_HEIGHT}px`, ...gridColsStyle }}
          >
            {pageItems.map((item, idx) => {
              const barColor = getBenchmarkChartColor(item.color || getCreatorColor(item.creator));

              // Height normalization
              let ratio = 0.5;
              if (maxVal === minVal) {
                ratio = 0.8;
              } else if (isLowerBetter) {
                ratio = (item.value - minVal) / (maxVal - minVal);
                ratio = 0.18 + ratio * 0.82;
              } else {
                ratio = (item.value - minVal * 0.7) / (maxVal - minVal * 0.7);
                ratio = Math.max(0.2, Math.min(1.0, ratio));
              }
              const barHeightPx = Math.max(28, Math.round(ratio * (CHART_HEIGHT - 48)));
              const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;
              const isHovered = hoveredIdx === idx;
              const hasCi =
                typeof item.ciLower === "number" &&
                typeof item.ciUpper === "number" &&
                item.ciUpper > item.ciLower;
              const isAnchor =
                !hasCi && item.value === 1000 && title.toLowerCase().includes("editing");
              const ciSpanPx = hasCi
                ? Math.max(
                    8,
                    Math.min(
                      24,
                      Math.round(
                        ((item.ciUpper! - item.ciLower!) / Math.max(1, maxVal - minVal * 0.7)) * 120
                      )
                    )
                  )
                : 0;

              return (
                <div
                  key={idx}
                  className={`flex flex-col items-center justify-end relative h-full transition-opacity duration-150 ease-out cursor-default ${
                    isDimmed ? "opacity-35" : "opacity-100"
                  }`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  title={
                    hasCi
                      ? `${item.name.replace(/\n/g, " ")}: ${item.label} (95% CI: ${item.ciLower}–${item.ciUpper})`
                      : `${item.name.replace(/\n/g, " ")}: ${item.label}`
                  }
                  role="img"
                  aria-label={`${item.name}, ${item.label}`}
                >
                  {/* Value text above bar */}
                  <span
                    className={`max-w-full text-center text-[10.5px] font-mono font-medium leading-tight tabular-nums mb-1.5 select-none max-lg:whitespace-normal max-lg:break-words lg:text-[11px] lg:truncate transition-colors duration-150 ${
                      isHovered ? "text-neutral-950 font-semibold" : "text-neutral-600"
                    }`}
                  >
                    {item.label}
                  </span>

                  {/* Anchor badge or inline 95% CI whisker */}
                  {isAnchor && (
                    <span className="mb-1 rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[9px] font-medium text-slate-600 select-none">
                      Anchor
                    </span>
                  )}
                  {hasCi && (
                    <div
                      className="flex flex-col items-center justify-center mb-0.5 pointer-events-none"
                      style={{ height: `${ciSpanPx}px` }}
                      aria-hidden="true"
                    >
                      <span className="block w-2 h-px bg-slate-400/90" />
                      <span className="block w-px flex-1 bg-slate-400/90" />
                      <span className="block w-2 h-px bg-slate-400/90" />
                    </div>
                  )}

                  {/* Bar pill with rank number */}
                  <div
                    className="w-full rounded-t-[6px] flex items-start justify-center pt-1.5 origin-bottom relative transition-[height,transform] duration-200 ease-out shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]"
                    style={{
                      height: `${barHeightPx}px`,
                      backgroundColor: barColor,
                      transform: isHovered ? "translateY(-2px)" : "translateY(0)",
                    }}
                  >
                    {/* Inside rank number */}
                    <span className="text-[10px] sm:text-[10.5px] font-mono font-semibold tabular-nums text-white/95 select-none relative z-10">
                      {safePage * pageSize + idx + 1}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom baseline */}
          <div className="w-full border-b border-neutral-200" />

          {/* Creator Brand Logo Row */}
          <div className="gap-2 sm:gap-2.5 pt-3.5 w-full" style={gridColsStyle}>
            {pageItems.map((item, idx) => (
              <div
                key={idx}
                className="flex justify-center items-center py-1"
                title={`${item.name.replace(/\n/g, " ")} (${item.creator})`}
              >
                <div className="w-5 h-5 sm:w-6 sm:h-6 flex items-center justify-center">
                  <CreatorLogo creator={item.creator} size={18} />
                </div>
              </div>
            ))}
          </div>

          {/* Clean Multiline Model Labels (Centered under each bar, zero collision) */}
          <div className="gap-2 sm:gap-2.5 pt-2.5 pb-2 w-full" style={gridColsStyle}>
            {pageItems.map((item, idx) => (
              <div
                key={idx}
                className="flex flex-col items-center text-center px-1"
                title={item.name.replace(/\n/g, " ")}
              >
                <span className="text-[10px] leading-[1.3] text-neutral-700 font-medium whitespace-normal break-words [overflow-wrap:anywhere] w-full select-none text-center block">
                  {item.name
                    .replace(/\n/g, " ")
                    .replace(/\s+/g, " ")
                    .replace(/\s+\(([^()]*)\)$/, " · $1")
                    .split(/(\s+)/)
                    .map((part, partIndex) =>
                      /^\s+$/.test(part) ? (
                        <React.Fragment key={partIndex}>{part}</React.Fragment>
                      ) : part.includes("-") || part.length > 10 ? (
                        <React.Fragment key={partIndex}>{part}</React.Fragment>
                      ) : (
                        <span key={partIndex} className="whitespace-nowrap">
                          {part}
                        </span>
                      )
                    )}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <details className="group mt-5 rounded-none border border-neutral-200 bg-white px-4">
        <summary className="flex h-10 cursor-pointer list-none items-center text-sm font-medium text-neutral-700 marker:hidden [&::-webkit-details-marker]:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900">
          <span className="mr-2 inline-block transition-transform group-open:rotate-90">▶</span>
          View all chart data ({items.length} models with data)
        </summary>
        <div
          className="mt-3 overflow-x-auto no-scrollbar"
          data-mobile-horizontal-scroll="intentional"
        >
          <table className="w-full min-w-[480px] border-collapse text-left text-[12px] tabular-nums">
            <thead className="border-b border-neutral-200 text-neutral-500">
              <tr>
                <th scope="col" className="py-2 pr-4">
                  Rank
                </th>
                <th scope="col" className="py-2 pr-4">
                  Model
                </th>
                <th scope="col" className="py-2 pr-4">
                  Provider
                </th>
                <th scope="col" className="py-2 text-right">
                  {subtitle}
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, idx) => (
                <tr
                  key={`${item.creator}-${item.name}`}
                  className="border-b border-neutral-100 last:border-0"
                >
                  <td className="py-2 pr-4 text-neutral-500">{idx + 1}</td>
                  <th scope="row" className="py-2 pr-4 font-medium text-neutral-900">
                    {item.name.replace(/\n/g, " ")}
                  </th>
                  <td className="py-2 pr-4 text-neutral-600">
                    {CREATOR_METADATA[item.creator]?.name ?? item.creator}
                  </td>
                  <td className="py-2 text-right font-mono text-neutral-900">{item.label}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
};

// ─── Frequently Asked Questions (after the Indexes section) ──────────────────

type RankedModel = { model: (typeof BENCHMARK_MODELS)[number]; value: number };
const rankModels = (
  getValue: (model: (typeof BENCHMARK_MODELS)[number]) => number | null | undefined,
  direction: "desc" | "asc" = "desc",
  candidates: typeof BENCHMARK_MODELS = BENCHMARK_MODELS
): RankedModel[] =>
  candidates
    .flatMap((model) => {
      const value = getValue(model);
      return typeof value === "number" && Number.isFinite(value) ? [{ model, value }] : [];
    })
    .sort((a, b) => (direction === "desc" ? b.value - a.value : a.value - b.value));

const displayRanked = (items: RankedModel[], format: (value: number) => string) =>
  items
    .slice(0, 3)
    .map(({ model, value }) => `${model.name} (${format(value)})`)
    .join(", ") || "no published results in the current catalog";

const intelligenceRanking = rankModels((model) => model.quality.intelligenceIndex);
const speedRanking = rankModels((model) => model.performance.outputSpeedTokensPerSec?.median);
const costRanking = rankModels(
  (model) => (model.pricingAvailable === false ? null : model.pricing.costPerTaskUsd),
  "asc"
);
const latencyRanking = rankModels((model) => model.performance.ttftSeconds?.median, "asc");
const openWeightRanking = rankModels(
  (model) => model.quality.intelligenceIndex,
  "desc",
  BENCHMARK_MODELS.filter((model) => model.weightsType === "open-weights")
);
const reasoningRanking = rankModels(
  (model) => model.quality.intelligenceIndex,
  "desc",
  BENCHMARK_MODELS.filter((model) => model.isReasoningModel)
);

const MODELS_FAQ_ITEMS: { q: string; a: string }[] = [
  {
    q: "Which is the most intelligent AI model?",
    a: intelligenceRanking[0]
      ? `${intelligenceRanking[0].model.name} currently leads the Sara Analysis Intelligence Index with a score of ${intelligenceRanking[0].value}, based on the catalog snapshot.`
      : "No Intelligence Index score is available in the current catalog.",
  },
  {
    q: "What are the top AI models?",
    a: `The leading models by Intelligence Index are ${displayRanked(intelligenceRanking, (value) => String(value))}.`,
  },
  {
    q: "Which is the fastest AI model?",
    a: `The fastest models by measured output speed are ${displayRanked(speedRanking, (value) => `${value.toFixed(1)} tokens/sec`)}.`,
  },
  {
    q: "Which is the cheapest AI model?",
    a: `The lowest standardized task costs in the current catalog are ${displayRanked(costRanking, (value) => `$${value.toFixed(2)} per task`)}.`,
  },
  {
    q: "Which AI model has the lowest latency?",
    a: `The lowest measured time-to-first-token values are ${displayRanked(latencyRanking, (value) => `${value.toFixed(2)} sec`)}.`,
  },
  {
    q: "Which is the best open weights AI model?",
    a: `${openWeightRanking[0] ? `${openWeightRanking[0].model.name} leads the open-weights models with an Intelligence Index score of ${openWeightRanking[0].value}.` : "No open-weights model has a published Intelligence Index score in the current catalog."} The catalog contains ${BENCHMARK_MODELS.filter((model) => model.weightsType === "open-weights").length} open-weights models out of ${BENCHMARK_MODELS.length} models.`,
  },
  {
    q: "What are the top open weights AI models?",
    a: `The top open-weights models by Intelligence Index are ${displayRanked(openWeightRanking, (value) => String(value))}.`,
  },
  {
    q: "Which is the best reasoning model?",
    a: `${reasoningRanking[0] ? `${reasoningRanking[0].model.name} leads the reasoning models in the current catalog with an Intelligence Index score of ${reasoningRanking[0].value}.` : "No reasoning model has a published Intelligence Index score in the current catalog."} The catalog contains ${BENCHMARK_MODELS.filter((model) => model.isReasoningModel).length} reasoning models.`,
  },
  {
    q: "How are AI models compared on Sara Analysis?",
    a: "Models are compared across Intelligence Index scores, task cost, output speed, time to first token, end-to-end response time, and context window. Each chart shows populated catalog measurements and labels missing model data instead of estimating it.",
  },
  {
    q: "How do I compare a specific model against others?",
    a: "Click any model name or row in the charts to open its detailed metrics, or use the Head-to-Head Radar and the Optima Recommender to compare models side by side across intelligence, speed, price, and latency.",
  },
];

const ModelsOverviewFaq: React.FC = () => {
  const [openFaq, setOpenFaq] = useState<Record<number, boolean>>({});
  const toggleFaq = (idx: number) => {
    setOpenFaq((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  return (
    <section className="w-full flex flex-col gap-6 py-2 px-1">
      <h2 className="font-serif text-[22px] sm:text-[24px] font-normal text-neutral-900 tracking-tight leading-tight">
        Frequently Asked Questions
      </h2>

      <div className="border-t border-neutral-200 divide-y divide-neutral-200/80">
        {MODELS_FAQ_ITEMS.map((item, idx) => {
          const isOpen = Boolean(openFaq[idx]);
          return (
            <div key={idx} className="py-3.5">
              <button
                type="button"
                onClick={() => toggleFaq(idx)}
                className="w-full flex items-center justify-between text-left text-xs sm:text-[13px] font-semibold text-neutral-900 hover:text-[var(--accent-brand,#0047FF)] transition-colors cursor-pointer"
              >
                <span>{item.q}</span>
                {isOpen ? (
                  <Minus size={14} className="text-neutral-500 shrink-0 ml-4" />
                ) : (
                  <Plus size={14} className="text-neutral-500 shrink-0 ml-4" />
                )}
              </button>
              {isOpen && (
                <p className="text-xs sm:text-[13px] text-neutral-600 leading-relaxed pt-2.5 pb-1 max-w-4xl">
                  {item.a}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};

// ─── Main Models Overview View ────────────────────────────────────────────────

const CREATOR_FILTER_OPTIONS = [
  { id: "all", label: "All creators" },
  { id: "anthropic", label: "Anthropic" },
  { id: "openai", label: "OpenAI" },
  { id: "google", label: "Google" },
  { id: "deepseek", label: "DeepSeek" },
  { id: "meta", label: "Meta" },
] as const;

const CreatorFilterDropdown: React.FC<{
  value: string;
  onChange: (creator: string) => void;
}> = ({ value, onChange }) => {
  const [isOpen, setIsOpen] = useState(false);
  const menuId = useId();
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = Math.max(
    0,
    CREATOR_FILTER_OPTIONS.findIndex((option) => option.id === value)
  );
  const selectedOption = CREATOR_FILTER_OPTIONS[selectedIndex];

  useEffect(() => {
    if (!isOpen) return;

    optionRefs.current[selectedIndex]?.focus();

    const closeOnOutsideClick = (event: PointerEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [isOpen, selectedIndex]);

  return (
    <div ref={dropdownRef} className="relative w-full sm:w-56">
      <button
        type="button"
        ref={triggerRef}
        aria-label="Filter by creator"
        aria-haspopup="menu"
        aria-controls={menuId}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
        onKeyDown={(event) => {
          if (
            event.key === "ArrowDown" ||
            event.key === "ArrowUp" ||
            event.key === "Home" ||
            event.key === "End"
          ) {
            event.preventDefault();
            setIsOpen(true);
            const index =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? CREATOR_FILTER_OPTIONS.length - 1
                  : selectedIndex;
            requestAnimationFrame(() => optionRefs.current[index]?.focus());
          }
        }}
        className="flex h-10 w-full items-center justify-between border border-neutral-200 bg-white px-3 text-sm text-neutral-800 shadow-2xs transition-colors hover:bg-neutral-50 focus:border-neutral-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-300"
      >
        <span>{selectedOption.label}</span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className={`text-neutral-500 transition-transform ${isOpen ? "rotate-180" : ""}`}
        />
      </button>
      {isOpen && (
        <div
          id={menuId}
          role="menu"
          aria-label="Filter by creator"
          className="absolute right-0 z-40 mt-1.5 w-full border border-neutral-200 bg-white p-1 shadow-lg"
        >
          {CREATOR_FILTER_OPTIONS.map((option) => {
            const isSelected = option.id === value;
            const optionIndex = CREATOR_FILTER_OPTIONS.indexOf(option);
            return (
              <button
                key={option.id}
                ref={(element) => {
                  optionRefs.current[optionIndex] = element;
                }}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                onKeyDown={(event) => {
                  let nextIndex: number | null = null;
                  if (event.key === "ArrowDown")
                    nextIndex = (optionIndex + 1) % CREATOR_FILTER_OPTIONS.length;
                  if (event.key === "ArrowUp")
                    nextIndex =
                      (optionIndex - 1 + CREATOR_FILTER_OPTIONS.length) %
                      CREATOR_FILTER_OPTIONS.length;
                  if (event.key === "Home") nextIndex = 0;
                  if (event.key === "End") nextIndex = CREATOR_FILTER_OPTIONS.length - 1;
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setIsOpen(false);
                    triggerRef.current?.focus();
                  } else if (nextIndex !== null) {
                    event.preventDefault();
                    optionRefs.current[nextIndex]?.focus();
                  }
                }}
                onClick={() => {
                  onChange(option.id);
                  setIsOpen(false);
                  triggerRef.current?.focus();
                }}
                className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm transition-colors hover:bg-neutral-50 focus:bg-neutral-50 focus:outline-none ${
                  isSelected ? "font-medium text-blue-600" : "text-neutral-700"
                }`}
              >
                <span>{option.label}</span>
                {isSelected && <Check size={15} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

const LANGUAGE_SECTION_LINKS = [
  { id: "overview-intelligence-index", label: "Intelligence Index" },
  { id: "overview-time-per-task", label: "Time per Task" },
  { id: "overview-intelligence-over-time", label: "Intelligence Over Time" },
  { id: "overview-coding-agent-indexes", label: "Coding Agent Indexes" },
  { id: "overview-capability-indexes", label: "Capability Indexes" },
  { id: "overview-token-use", label: "Token Use" },
  { id: "overview-cost-per-task", label: "Cost per Task" },
  { id: "overview-context-window", label: "Context Window" },
  { id: "overview-response-time", label: "End-to-End Response Time" },
] as const;

export type OverviewTabId = "language" | "image" | "video" | "transcribe";

const OVERVIEW_MODALITY_TABS: { id: OverviewTabId; label: string }[] = [
  { id: "language", label: "Language Models" },
  { id: "image", label: "Image" },
  { id: "video", label: "Video" },
  { id: "transcribe", label: "Transcribe & Speech" },
];

function getInitialModality(): OverviewTabId {
  try {
    const params = new URLSearchParams(window.location.search);
    const m = params.get("modality") as OverviewTabId;
    if (m && ["language", "image", "video", "transcribe"].includes(m)) {
      return m;
    }
  } catch {
    // Ignore location search errors in SSR/sandboxed environments
  }
  return "language";
}

const MODEL_TRADEOFF_CHART_WIDTH = 900;
const MODEL_TRADEOFF_CHART_HEIGHT = 360;
const MODEL_TRADEOFF_MARGIN = { top: 18, right: 28, bottom: 54, left: 62 };

function ModelTradeoffChart({ creatorFilter }: { creatorFilter: string }) {
  const [activePointId, setActivePointId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    BENCHMARK_MODELS.flatMap((model) => {
      if (creatorFilter !== "all" && model.creator.toLowerCase() !== creatorFilter) return [];
      const score = model.quality.intelligenceIndex;
      const cost = model.pricing.costPerTaskUsd;
      return score != null && cost != null && model.pricingAvailable !== false
        ? [{ model, score, cost }]
        : [];
    })
      .sort((a, b) => b.score - a.score)
      .slice(0, 30)
      .map(({ model }) => model.name)
  );
  const allPoints = useMemo(() => {
    return BENCHMARK_MODELS.flatMap((model) => {
      const score = model.quality.intelligenceIndex;
      const cost = model.pricing.costPerTaskUsd;
      if (
        score == null ||
        cost == null ||
        cost < 0 ||
        model.pricingAvailable === false ||
        (creatorFilter !== "all" && model.creator.toLowerCase() !== creatorFilter)
      ) {
        return [];
      }
      return [{ model, score, cost }];
    }).sort((a, b) => b.score - a.score);
  }, [creatorFilter]);
  const points = allPoints.filter(({ model }) => selectedIds.includes(model.name));
  const tradeoffFilterItems = CATALOG_MODEL_FILTER_ITEMS.map((item) => ({
    ...item,
    badge: allPoints.some(({ model }) => model.name === item.name) ? "Data" : "No data",
  }));

  if (points.length === 0) {
    return (
      <section className="mx-auto w-full max-w-5xl" aria-labelledby="model-tradeoff-title">
        <div className="mb-4">
          <h3
            id="model-tradeoff-title"
            className="font-serif text-[20px] sm:text-[22px] font-normal tracking-tight text-neutral-900"
          >
            Quality, at a glance
          </h3>
        </div>
        <div className="flex flex-col items-start gap-3 rounded-2xl border border-neutral-200 bg-white px-5 py-6">
          <BenchmarkModelsFilterDropdown
            items={tradeoffFilterItems}
            selectedIds={selectedIds}
            onChangeSelection={setSelectedIds}
            totalCount={tradeoffFilterItems.length}
          />
          <p role="status" aria-live="polite" className="text-[13px] text-neutral-600">
            No benchmark data is available for the selected models.
          </p>
        </div>
      </section>
    );
  }

  const plotWidth =
    MODEL_TRADEOFF_CHART_WIDTH - MODEL_TRADEOFF_MARGIN.left - MODEL_TRADEOFF_MARGIN.right;
  const plotHeight =
    MODEL_TRADEOFF_CHART_HEIGHT - MODEL_TRADEOFF_MARGIN.top - MODEL_TRADEOFF_MARGIN.bottom;
  const plottedCost = (cost: number) => Math.max(cost, 0.001);
  const minCost = Math.min(...points.map((point) => plottedCost(point.cost)));
  const maxCost = Math.max(...points.map((point) => plottedCost(point.cost)));
  const minLogCost = Math.log10(Math.max(minCost, 0.001));
  const maxLogCost = Math.log10(Math.max(maxCost, 0.002));
  const scores = points.map((point) => point.score);
  const minScore = Math.floor(Math.min(...scores) / 10) * 10;
  const maxScore = Math.ceil(Math.max(...scores) / 10) * 10;
  const xForCost = (cost: number) =>
    MODEL_TRADEOFF_MARGIN.left +
    ((Math.log10(plottedCost(cost)) - minLogCost) / Math.max(maxLogCost - minLogCost, 0.01)) *
      plotWidth;
  const yForScore = (score: number) =>
    MODEL_TRADEOFF_MARGIN.top +
    ((maxScore - score) / Math.max(maxScore - minScore, 1)) * plotHeight;
  const costTicks = [minCost, Math.sqrt(minCost * maxCost), maxCost];
  const formatCostTick = (cost: number) =>
    cost < 0.01
      ? `$${Number(cost.toPrecision(2)).toString()}`
      : `$${cost < 1 ? cost.toFixed(2) : cost.toFixed(1)}`;

  // Exact ties receive a visual fan around their shared value, bounded inside plot axes.
  const visiblePoints = buildTradeoffPlottedPoints(points, xForCost, yForScore, {
    width: MODEL_TRADEOFF_CHART_WIDTH,
    height: MODEL_TRADEOFF_CHART_HEIGHT,
    margin: MODEL_TRADEOFF_MARGIN,
  });
  const activePoint = visiblePoints.find(({ model }) => model.id === activePointId) ?? null;

  const handlePlotMouseMove = (event: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const svgX = ((event.clientX - rect.left) / rect.width) * MODEL_TRADEOFF_CHART_WIDTH;
    const svgY = ((event.clientY - rect.top) / rect.height) * MODEL_TRADEOFF_CHART_HEIGHT;
    const nearest = findNearestTradeoffPoint(visiblePoints, svgX, svgY, 30);
    setActivePointId(nearest ? nearest.model.id : null);
  };

  return (
    <section className="mx-auto w-full max-w-5xl" aria-labelledby="model-tradeoff-title">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3
            id="model-tradeoff-title"
            className="font-serif text-[20px] sm:text-[22px] font-normal tracking-tight text-neutral-900"
          >
            Quality, at a glance
          </h3>
          <p className="mt-1 text-[12px] text-neutral-500">
            Compare Sara Analysis Intelligence Index scores with benchmark task costs. Focus or
            hover a point for details.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="rounded-full bg-neutral-100 px-3 py-1.5 text-[10px] font-medium text-neutral-600">
            {points.length} plotted {points.length === 1 ? "model" : "models"}
          </span>
          <BenchmarkModelsFilterDropdown
            items={tradeoffFilterItems}
            selectedIds={selectedIds}
            onChangeSelection={setSelectedIds}
            totalCount={tradeoffFilterItems.length}
          />
        </div>
      </div>
      <div className="overflow-hidden rounded-2xl bg-white px-2 py-3 sm:px-4">
        <div className="w-full overflow-x-auto no-scrollbar">
          <div className="relative min-w-[640px] w-full">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${MODEL_TRADEOFF_CHART_WIDTH} ${MODEL_TRADEOFF_CHART_HEIGHT}`}
              role="group"
              aria-label="Scatter plot of Sara Analysis Intelligence Index score and cost per task. Every point can be focused for details."
              onMouseMove={handlePlotMouseMove}
              onMouseLeave={() => setActivePointId(null)}
              className={`block w-full ${activePoint ? "cursor-pointer" : "cursor-default"}`}
            >
              <title>Quality, at a glance</title>
              <desc>
                Each point represents one model. Higher scores and lower task costs are preferable.
                Use Tab to inspect each point.
              </desc>
              {[0, 0.5, 1].map((step) => {
                const y = MODEL_TRADEOFF_MARGIN.top + step * plotHeight;
                const score = Math.round(maxScore - step * (maxScore - minScore));
                return (
                  <g key={step}>
                    <line
                      x1={MODEL_TRADEOFF_MARGIN.left}
                      x2={MODEL_TRADEOFF_CHART_WIDTH - MODEL_TRADEOFF_MARGIN.right}
                      y1={y}
                      y2={y}
                      stroke="var(--border-weak, #E5E5E5)"
                      strokeDasharray="3 5"
                    />
                    <text
                      x={MODEL_TRADEOFF_MARGIN.left - 12}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-neutral-500"
                      fontSize="11"
                    >
                      {score}
                    </text>
                  </g>
                );
              })}
              {costTicks.map((cost, index) => {
                const x = xForCost(cost);
                return (
                  <g key={`${cost}-${index}`}>
                    <line
                      x1={x}
                      x2={x}
                      y1={MODEL_TRADEOFF_MARGIN.top}
                      y2={MODEL_TRADEOFF_MARGIN.top + plotHeight}
                      stroke="var(--border-weak, #E5E5E5)"
                      strokeDasharray="3 5"
                    />
                    <text
                      x={x}
                      y={MODEL_TRADEOFF_CHART_HEIGHT - 26}
                      textAnchor="middle"
                      className="fill-neutral-500"
                      fontSize="11"
                    >
                      {cost === 0.001 ? "≤$0.001" : formatCostTick(cost)}
                    </text>
                  </g>
                );
              })}
              <line
                x1={MODEL_TRADEOFF_MARGIN.left}
                x2={MODEL_TRADEOFF_CHART_WIDTH - MODEL_TRADEOFF_MARGIN.right}
                y1={MODEL_TRADEOFF_MARGIN.top + plotHeight}
                y2={MODEL_TRADEOFF_MARGIN.top + plotHeight}
                stroke="var(--text-muted, #A3A3A3)"
              />
              <line
                x1={MODEL_TRADEOFF_MARGIN.left}
                x2={MODEL_TRADEOFF_MARGIN.left}
                y1={MODEL_TRADEOFF_MARGIN.top}
                y2={MODEL_TRADEOFF_MARGIN.top + plotHeight}
                stroke="var(--text-muted, #A3A3A3)"
              />
              <text
                x={MODEL_TRADEOFF_MARGIN.left + plotWidth / 2}
                y={MODEL_TRADEOFF_CHART_HEIGHT - 5}
                textAnchor="middle"
                className="fill-neutral-600"
                fontSize="11"
              >
                Estimated cost per task · USD · log scale · lower is better
              </text>
              <text
                transform={`translate(17 ${MODEL_TRADEOFF_MARGIN.top + plotHeight / 2}) rotate(-90)`}
                textAnchor="middle"
                className="fill-neutral-600"
                fontSize="11"
              >
                Intelligence score · higher is better
              </text>
              {activePoint && (
                <g pointerEvents="none" aria-hidden="true">
                  <line
                    x1={activePoint.x}
                    x2={activePoint.x}
                    y1={activePoint.y}
                    y2={MODEL_TRADEOFF_MARGIN.top + plotHeight}
                    stroke="#D4D4D4"
                    strokeDasharray="2 3"
                  />
                  <line
                    x1={MODEL_TRADEOFF_MARGIN.left}
                    x2={activePoint.x}
                    y1={activePoint.y}
                    y2={activePoint.y}
                    stroke="#D4D4D4"
                    strokeDasharray="2 3"
                  />
                </g>
              )}
              {visiblePoints.map(({ model, score, cost, x, y, visibleX, visibleY, isTied }) => {
                const color = getBenchmarkChartColor(
                  CREATOR_METADATA[model.creator]?.accentColor ?? getCreatorColor(model.creator)
                );
                const isActive = activePointId === model.id;
                const dotOpacity = activePointId ? (isActive ? 1 : 0.32) : 0.92;
                const pointLabel = `${model.name}, ${model.creatorDisplayName}, Intelligence Index ${score}, $${cost.toFixed(4)} per task${isTied ? ", shares chart coordinates with other models" : ""}`;
                return (
                  <g key={model.id}>
                    {isTied && (
                      <line
                        x1={x}
                        y1={y}
                        x2={visibleX}
                        y2={visibleY}
                        stroke={color}
                        strokeOpacity={isActive ? 0.9 : activePointId ? 0.25 : 0.7}
                        strokeWidth="1"
                        aria-hidden="true"
                      />
                    )}
                    <circle
                      cx={visibleX}
                      cy={visibleY}
                      role="img"
                      tabIndex={0}
                      aria-label={pointLabel}
                      r={11}
                      fill="transparent"
                      className="cursor-pointer focus:outline-none focus-visible:stroke-neutral-900 focus-visible:stroke-[2]"
                      onFocus={() => setActivePointId(model.id)}
                      onBlur={() => setActivePointId(null)}
                    />
                    {isActive && (
                      <circle
                        cx={visibleX}
                        cy={visibleY}
                        r={11}
                        fill={color}
                        fillOpacity="0.14"
                        pointerEvents="none"
                        aria-hidden="true"
                      />
                    )}
                    <circle
                      cx={visibleX}
                      cy={visibleY}
                      r={isActive ? 7.5 : 5.5}
                      fill={color}
                      fillOpacity={dotOpacity}
                      stroke="white"
                      strokeWidth={isActive ? 2 : 1.5}
                      pointerEvents="none"
                      aria-hidden="true"
                      className="transition-[r,fill-opacity] duration-100"
                    />
                  </g>
                );
              })}
            </svg>

            {activePoint &&
              (() => {
                const activeColor = getBenchmarkChartColor(
                  CREATOR_METADATA[activePoint.model.creator]?.accentColor ??
                    getCreatorColor(activePoint.model.creator)
                );
                const flipLeft = activePoint.visibleX > MODEL_TRADEOFF_CHART_WIDTH * 0.62;
                const yTranslate =
                  activePoint.visibleY < 115
                    ? "14px"
                    : activePoint.visibleY > 235
                      ? "calc(-100% - 14px)"
                      : "-50%";

                return (
                  <div
                    role="status"
                    aria-live="polite"
                    data-testid="model-tradeoff-tooltip"
                    style={{
                      left: `${(activePoint.visibleX / MODEL_TRADEOFF_CHART_WIDTH) * 100}%`,
                      top: `${(activePoint.visibleY / MODEL_TRADEOFF_CHART_HEIGHT) * 100}%`,
                      transform: `translate(${flipLeft ? "calc(-100% - 14px)" : "14px"}, ${yTranslate})`,
                    }}
                    className="pointer-events-none absolute z-20 w-[236px] rounded-[12px] border-0 bg-white/98 p-3 text-left ring-1 ring-black/[0.06] shadow-[0_12px_32px_-8px_rgba(0,0,0,0.14),0_2px_8px_rgba(0,0,0,0.06)] backdrop-blur-md transition-[left,top,transform] duration-75"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] leading-4 text-neutral-500">
                      <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: activeColor }}
                        />
                        <span className="truncate">{activePoint.model.creatorDisplayName}</span>
                      </span>
                      {activePoint.isTied && (
                        <span className="shrink-0 text-[10px] text-neutral-400">
                          Tied · {activePoint.tiedCount}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[13px] font-[530] leading-snug tracking-[-0.01em] text-neutral-950">
                      {activePoint.model.name}
                    </p>
                    <div className="mt-2.5 grid grid-cols-2 gap-2 rounded-[8px] bg-[var(--surface-inset,#f5f5f5)] px-2.5 py-1.5 tabular-nums">
                      <div>
                        <div className="text-[10px] font-medium text-neutral-500">Index</div>
                        <div className="text-[12.5px] font-[530] text-neutral-950">
                          {activePoint.score}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-medium text-neutral-500">Cost / task</div>
                        <div className="text-[12.5px] font-[530] text-neutral-950">
                          {formatCostTick(activePoint.cost)}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
          </div>
        </div>
        <details className="group mt-5 rounded-none border border-neutral-200 bg-white px-4">
          <summary className="flex h-10 cursor-pointer list-none items-center text-sm font-medium text-neutral-700 marker:hidden [&::-webkit-details-marker]:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900">
            <span className="mr-2 inline-block transition-transform group-open:rotate-90">▶</span>
            Browse all {points.length} plotted models
          </summary>
          <div className="mt-3 overflow-x-auto no-scrollbar">
            <table className="w-full min-w-[480px] border-collapse text-left text-[12px] tabular-nums">
              <thead className="border-b border-neutral-200 text-neutral-500">
                <tr>
                  <th scope="col" className="py-2 pr-4">
                    Model
                  </th>
                  <th scope="col" className="py-2 pr-4">
                    Provider
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right">
                    Intelligence Index
                  </th>
                  <th scope="col" className="py-2 text-right">
                    Cost per task
                  </th>
                </tr>
              </thead>
              <tbody>
                {points.map(({ model, score, cost }) => (
                  <tr key={model.id} className="border-b border-neutral-100 last:border-0">
                    <th scope="row" className="py-2 pr-4 font-medium text-neutral-900">
                      {model.name}
                    </th>
                    <td className="py-2 pr-4 text-neutral-600">{model.creatorDisplayName}</td>
                    <td className="py-2 pr-4 text-right font-mono text-neutral-900">{score}</td>
                    <td className="py-2 text-right font-mono text-neutral-900">
                      ${cost.toFixed(4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </section>
  );
}

export const ModelsOverviewView: React.FC<{
  onSelectModel?: (modelId: string) => void;
}> = ({ onSelectModel }) => {
  const [activeModality, setActiveModality] = useState<OverviewTabId>(getInitialModality);
  const [creatorFilter, setCreatorFilter] = useState<string>("all");
  const [activeSectionLink, setActiveSectionLink] = useState<string>(LANGUAGE_SECTION_LINKS[0].id);
  const [isSectionNavVisible, setIsSectionNavVisible] = useState(false);
  const [isSectionMenuOpen, setIsSectionMenuOpen] = useState(false);
  const overviewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeModality !== "language") return;

    const scrollRoot = overviewRef.current?.closest("main") ?? null;
    const targets = LANGUAGE_SECTION_LINKS.map((section) =>
      document.getElementById(section.id)
    ).filter((target): target is HTMLElement => target instanceof HTMLElement);
    if (targets.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const topmostVisible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((left, right) => left.boundingClientRect.top - right.boundingClientRect.top)[0];
        if (topmostVisible) setActiveSectionLink(topmostVisible.target.id);
      },
      { root: scrollRoot, rootMargin: "-24px 0px -68% 0px", threshold: 0 }
    );

    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, [activeModality]);

  useEffect(() => {
    if (activeModality !== "language") {
      setIsSectionNavVisible(false);
      setIsSectionMenuOpen(false);
      return;
    }

    const scrollRoot = overviewRef.current?.closest("main") ?? null;
    const costChart = document.getElementById("overview-summary-cost-per-task");
    if (!costChart) return;

    const updateVisibility = () => {
      const rootTop = scrollRoot?.getBoundingClientRect().top ?? 0;
      const hasPassedCostChart = costChart.getBoundingClientRect().bottom <= rootTop + 12;
      setIsSectionNavVisible(hasPassedCostChart);
      if (!hasPassedCostChart) setIsSectionMenuOpen(false);
    };

    updateVisibility();
    const scrollTarget: Window | HTMLElement = scrollRoot ?? window;
    scrollTarget.addEventListener("scroll", updateVisibility, { passive: true });
    window.addEventListener("resize", updateVisibility);
    return () => {
      scrollTarget.removeEventListener("scroll", updateVisibility);
      window.removeEventListener("resize", updateVisibility);
    };
  }, [activeModality]);

  const navigateToSection = (sectionId: string) => {
    setActiveSectionLink(sectionId);
    document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (activeModality === "language") {
        url.searchParams.delete("modality");
      } else {
        url.searchParams.set("modality", activeModality);
      }
      window.history.replaceState({}, "", url.toString());
    } catch {
      // Ignore URL state replacement errors in restricted environments
    }
  }, [activeModality]);

  const filterConfig = useCallback(
    (config: MetricCardConfig): MetricCardConfig => {
      if (creatorFilter === "all") return config;
      const sourceItems = config.allItems ?? config.items;
      const filtered = sourceItems.filter((item) => item.creator.toLowerCase() === creatorFilter);
      return {
        ...config,
        items: filtered.slice(0, config.items.length),
        allItems: filtered,
        modelOptions: config.modelOptions?.map((option) => ({
          ...option,
          badge: filtered.some((item) => item.name === option.name) ? "Data" : "No data",
        })),
      };
    },
    [creatorFilter]
  );

  const filteredIntelligence = useMemo(
    () => filterConfig(LANGUAGE_MODELS_DATA.intelligence),
    [filterConfig]
  );
  const filteredSpeed = useMemo(() => filterConfig(LANGUAGE_MODELS_DATA.speed), [filterConfig]);
  const filteredCost = useMemo(() => filterConfig(LANGUAGE_MODELS_DATA.cost), [filterConfig]);

  // Image Models
  const filteredTextToImage = useMemo(
    () => filterConfig(IMAGE_MODELS_DATA.textToImage),
    [filterConfig]
  );
  const filteredTextToImageCost = useMemo(
    () => filterConfig(IMAGE_MODELS_DATA.textToImageCost),
    [filterConfig]
  );
  const filteredImageEditing = useMemo(
    () => filterConfig(IMAGE_MODELS_DATA.imageEditing),
    [filterConfig]
  );

  // Video Models
  const filteredTextToVideo = useMemo(
    () => filterConfig(VIDEO_MODELS_DATA.textToVideo),
    [filterConfig]
  );
  const filteredImageToVideo = useMemo(
    () => filterConfig(VIDEO_MODELS_DATA.imageToVideo),
    [filterConfig]
  );
  const filteredVideoEditing = useMemo(
    () => filterConfig(VIDEO_MODELS_DATA.videoEditing),
    [filterConfig]
  );

  // Speech / Transcribe Models
  const filteredSpeechToText = useMemo(
    () => filterConfig(SPEECH_MODELS_DATA.speechToText),
    [filterConfig]
  );
  const filteredTextToSpeech = useMemo(
    () => filterConfig(SPEECH_MODELS_DATA.textToSpeech),
    [filterConfig]
  );
  const filteredProviderVoiceTextToSpeech = useMemo(
    () => filterConfig(SPEECH_MODELS_DATA.providerVoiceTextToSpeech),
    [filterConfig]
  );
  const filteredSpeechToSpeech = useMemo(
    () => filterConfig(SPEECH_MODELS_DATA.speechToSpeech),
    [filterConfig]
  );

  return (
    <div
      ref={overviewRef}
      className="mx-auto flex w-full max-w-[1560px] flex-col items-center gap-8 px-2 pb-16 animate-in fade-in duration-150 sm:gap-10 sm:px-6"
    >
      {/* Top Segmented Modality Selector (Language, Image, Video, Transcribe & Speech) */}
      <div className="flex w-full justify-center">
        <div className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full bg-neutral-100 p-1 no-scrollbar select-none">
          {OVERVIEW_MODALITY_TABS.map((tab) => {
            const isActive = activeModality === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveModality(tab.id)}
                aria-pressed={isActive}
                className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[11px] font-medium transition-colors duration-150 cursor-pointer border-0 select-none ${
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

      {/* Creator Filter */}
      <div className="flex w-full justify-end pb-4">
        <CreatorFilterDropdown value={creatorFilter} onChange={setCreatorFilter} />
      </div>

      <div className="flex w-full flex-col gap-8 sm:gap-10">
        {activeModality === "language" && (
          <>
            <div className="flex w-full min-w-0 flex-col gap-8 sm:gap-10">
              {/* Intelligence */}
              <div className="mx-auto w-full max-w-5xl">
                <BenchmarkBarCard
                  key={`intelligence-${creatorFilter}`}
                  config={filteredIntelligence}
                />
              </div>

              <div aria-hidden="true" className="w-full border-t border-transparent" />

              <ModelTradeoffChart key={`tradeoff-${creatorFilter}`} creatorFilter={creatorFilter} />

              <div aria-hidden="true" className="w-full border-t border-transparent" />

              {/* Speed */}
              <div className="mx-auto w-full max-w-5xl">
                <BenchmarkBarCard key={`speed-${creatorFilter}`} config={filteredSpeed} />
              </div>

              <div aria-hidden="true" className="w-full border-t border-transparent" />

              {/* Cost per task */}
              <div id="overview-summary-cost-per-task" className="mx-auto w-full max-w-5xl">
                <BenchmarkBarCard key={`cost-${creatorFilter}`} config={filteredCost} />
              </div>

              <div aria-hidden="true" className="w-full border-t border-transparent" />

              <div className="flex w-full flex-col gap-12 sm:gap-16">
                {/* 4. Sara Analysis Intelligence Index */}
                <div
                  id="overview-intelligence-index"
                  className="mx-auto w-full max-w-5xl scroll-mt-6"
                >
                  <IntelligenceIndexFullChart onSelectModel={onSelectModel} />
                </div>

                <div aria-hidden="true" className="w-full border-t border-transparent" />

                {/* 5. Task Metrics for the Intelligence Index: Down after intelligence */}
                <div id="overview-time-per-task" className="mx-auto w-full max-w-5xl scroll-mt-6">
                  <TimePerTaskFullSection onSelectModel={onSelectModel} />
                </div>

                <div aria-hidden="true" className="w-full border-t border-transparent" />

                {/* 6. Frontier Language Model Intelligence, Over Time */}
                <div
                  id="overview-intelligence-over-time"
                  className="mx-auto w-full max-w-5xl scroll-mt-6"
                >
                  <FrontierIntelligenceOverTimeChart />
                </div>

                <div aria-hidden="true" className="w-full border-t border-transparent" />

                {/* 7. Sara Analysis Coding Agent Indexes */}
                <div
                  id="overview-coding-agent-indexes"
                  className="mx-auto w-full max-w-5xl scroll-mt-6"
                >
                  <CodingAgentIndexesFullChart />
                </div>

                <div aria-hidden="true" className="w-full border-t border-transparent" />

                {/* 8. Capability Indexes (Finance & Accounting, Strategy & Ops, Legal, Healthcare & Medical, Engineering, Economics) */}
                <div
                  id="overview-capability-indexes"
                  className="mx-auto w-full max-w-5xl scroll-mt-6"
                >
                  <CapabilityIndexesSection />
                </div>

                <div aria-hidden="true" className="w-full border-t border-transparent" />

                {/* 9. Token Use */}
                <div id="overview-token-use" className="mx-auto w-full max-w-5xl scroll-mt-6">
                  <TokenUseFullSection onSelectModel={onSelectModel} />
                </div>

                <div aria-hidden="true" className="w-full border-t border-transparent" />

                {/* 10. Cost */}
                <div id="overview-cost-per-task" className="mx-auto w-full max-w-5xl scroll-mt-6">
                  <CostFullSection onSelectModel={onSelectModel} />
                </div>

                <div aria-hidden="true" className="w-full border-t border-transparent" />

                {/* 11. Context Window */}
                <div id="overview-context-window" className="mx-auto w-full max-w-5xl scroll-mt-6">
                  <ContextWindowFullSection onSelectModel={onSelectModel} />
                </div>

                <div aria-hidden="true" className="w-full border-t border-transparent" />

                {/* 12. End-to-End Response Time */}
                <div id="overview-response-time" className="mx-auto w-full max-w-5xl scroll-mt-6">
                  <ResponseTimeFullSection onSelectModel={onSelectModel} />
                </div>
              </div>
            </div>
            {isSectionNavVisible && (
              <div className="fixed right-3 top-1/2 z-40 -translate-y-1/2 sm:right-5">
                <div className="relative">
                  {isSectionMenuOpen && (
                    <nav
                      aria-label="Language model sections"
                      className="absolute right-full top-1/2 mr-2 max-h-[70vh] w-48 -translate-y-1/2 overflow-y-auto border border-neutral-200 bg-white p-1 shadow-lg"
                    >
                      {LANGUAGE_SECTION_LINKS.map((section) => {
                        const isActive = activeSectionLink === section.id;
                        return (
                          <button
                            key={section.id}
                            type="button"
                            onClick={() => {
                              navigateToSection(section.id);
                              setIsSectionMenuOpen(false);
                            }}
                            aria-current={isActive ? "location" : undefined}
                            className={`block w-full px-2.5 py-1.5 text-left text-xs leading-5 transition-colors ${
                              isActive
                                ? "bg-neutral-100 text-neutral-900"
                                : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
                            }`}
                          >
                            {section.label}
                          </button>
                        );
                      })}
                    </nav>
                  )}
                  <button
                    type="button"
                    aria-label="Jump to language model section"
                    aria-expanded={isSectionMenuOpen}
                    aria-haspopup="true"
                    onClick={() => setIsSectionMenuOpen((open) => !open)}
                    className="flex h-8 w-8 items-center justify-center border border-neutral-200 bg-white/90 text-neutral-600 shadow-sm transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-500"
                  >
                    <List size={15} aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {activeModality === "image" && (
          <>
            {/* Text to image */}
            <div className="mx-auto w-full max-w-5xl">
              <BenchmarkBarCard config={filteredTextToImage} />
            </div>

            <div aria-hidden="true" className="w-full border-t border-transparent" />

            {/* Text to image cost */}
            <div className="mx-auto w-full max-w-5xl">
              <BenchmarkBarCard config={filteredTextToImageCost} />
            </div>

            <div aria-hidden="true" className="w-full border-t border-transparent" />

            {/* Image editing */}
            <div className="mx-auto w-full max-w-5xl">
              <BenchmarkBarCard config={filteredImageEditing} />
            </div>
          </>
        )}

        {activeModality === "video" && (
          <>
            {/* Text to video */}
            <div className="mx-auto w-full max-w-5xl">
              <BenchmarkBarCard config={filteredTextToVideo} />
            </div>

            <div aria-hidden="true" className="w-full border-t border-transparent" />

            {/* Image to video */}
            <div className="mx-auto w-full max-w-5xl">
              <BenchmarkBarCard config={filteredImageToVideo} />
            </div>

            <div aria-hidden="true" className="w-full border-t border-transparent" />

            {/* Video editing */}
            <div className="mx-auto w-full max-w-5xl">
              <BenchmarkBarCard config={filteredVideoEditing} />
            </div>
          </>
        )}

        {activeModality === "transcribe" && (
          <>
            {/* Speech to text */}
            <div className="mx-auto w-full max-w-5xl">
              <BenchmarkBarCard key={`stt-${creatorFilter}`} config={filteredSpeechToText} />
            </div>

            <div aria-hidden="true" className="w-full border-t border-transparent" />

            {/* Text to speech (Provider Voice) */}
            <div className="mx-auto w-full max-w-5xl">
              <BenchmarkBarCard
                key={`tts-provider-${creatorFilter}`}
                config={filteredProviderVoiceTextToSpeech}
              />
            </div>

            <div aria-hidden="true" className="w-full border-t border-transparent" />

            {/* Text to speech (Controlled Voice) */}
            <div className="mx-auto w-full max-w-5xl">
              <BenchmarkBarCard key={`tts-${creatorFilter}`} config={filteredTextToSpeech} />
            </div>

            <div aria-hidden="true" className="w-full border-t border-transparent" />

            {/* Speech to speech */}
            <div className="mx-auto w-full max-w-5xl">
              <BenchmarkBarCard key={`sts-${creatorFilter}`} config={filteredSpeechToSpeech} />
            </div>
          </>
        )}
      </div>

      <ModelsOverviewFaq />
    </div>
  );
};

export { FrontierIntelligenceOverTimeChart } from "./FrontierIntelligenceOverTimeChart";
export { CodingAgentIndexesFullChart } from "./CodingAgentIndexesFullChart";
