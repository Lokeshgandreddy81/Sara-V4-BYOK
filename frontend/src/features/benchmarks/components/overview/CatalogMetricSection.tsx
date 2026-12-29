import React, { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  AA_INTELLIGENCE_INDEX_TOKEN_MODELS_NOT_IN_CATALOG,
  AA_INTELLIGENCE_INDEX_TOKEN_TOTALS_BY_MODEL_ID,
  BENCHMARK_MODELS,
  CREATOR_METADATA,
} from "../data/benchmarkModels";
import {
  BenchmarkModelsFilterDropdown,
  BenchmarkFilterModelItem,
} from "../ui/BenchmarkModelsFilterDropdown";
import { SaraLogoMark } from "../ui/SaraLogoMark";
import { CreatorLogo } from "../ui/CreatorLogo";
import { getBenchmarkChartColor } from "../ui/creatorBranding";

// ─── Catalog-backed metrics ──────────────────────────────────────────────────

type CatalogMetricKey = "tokens" | "cost" | "context" | "taskTime" | "responseTime";

const metricValue = (
  model: (typeof BENCHMARK_MODELS)[number],
  key: CatalogMetricKey
): number | null => {
  const value =
    key === "cost"
      ? model.pricingAvailable === false
        ? null
        : model.pricing.costPerTaskUsd
      : key === "context"
        ? model.contextWindowTokens
        : key === "taskTime"
          ? model.performance.timePerTaskMinutes
          : key === "responseTime"
            ? model.performance.endToEnd500TokensSec
            : key === "tokens"
              ? model.intelligenceIndexTokenTotals?.outputTokens
              : null;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
};

const formatMetricValue = (key: CatalogMetricKey, value: number): string => {
  if (key === "cost") return `$${value < 0.01 ? value.toPrecision(2) : value.toFixed(2)}`;
  if (key === "context")
    return `${new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(value / 1_000_000)}M tokens`;
  if (key === "taskTime") return `${value.toFixed(1)} min`;
  if (key === "responseTime") return `${value.toFixed(1)} sec`;
  if (key === "tokens")
    return `${new Intl.NumberFormat("en", {
      notation: "compact",
      maximumFractionDigits: 2,
    }).format(value)} tokens`;
  return "No data";
};

interface CatalogMetricSectionProps {
  title: string;
  subtitle: string;
  metricKey: CatalogMetricKey;
  emptyMessage: string;
  onSelectModel?: (modelId: string) => void;
}

const CatalogMetricSection: React.FC<CatalogMetricSectionProps> = ({
  title,
  subtitle,
  metricKey,
  emptyMessage,
  onSelectModel,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>(() => [
    ...BENCHMARK_MODELS.filter((model) => metricValue(model, metricKey) !== null).map(
      (model) => model.id
    ),
    ...(metricKey === "tokens"
      ? AA_INTELLIGENCE_INDEX_TOKEN_MODELS_NOT_IN_CATALOG.map((model) => model.id)
      : []),
  ]);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(12);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const chartHeight = 245;

  const modelsWithData = useMemo(() => {
    const data = BENCHMARK_MODELS.flatMap((model) => {
      const value = metricValue(model, metricKey);
      return value == null
        ? []
        : [
            {
              id: model.id,
              name: model.name,
              creator: model.creator,
              color: CREATOR_METADATA[model.creator]?.accentColor || "#171717",
              value,
              label: formatMetricValue(metricKey, value),
              inputTokens: model.intelligenceIndexTokenTotals?.inputTokens,
            },
          ];
    });
    if (metricKey === "tokens") {
      for (const model of AA_INTELLIGENCE_INDEX_TOKEN_MODELS_NOT_IN_CATALOG) {
        const totals = AA_INTELLIGENCE_INDEX_TOKEN_TOTALS_BY_MODEL_ID[model.id];
        data.push({
          id: model.id,
          name: model.name,
          creator: model.creator,
          color: CREATOR_METADATA[model.creator]?.accentColor || "#171717",
          value: totals.outputTokens,
          label: formatMetricValue(metricKey, totals.outputTokens),
          inputTokens: totals.inputTokens,
        });
      }
    }
    const ascending =
      metricKey === "cost" || metricKey === "taskTime" || metricKey === "responseTime";
    return data.sort((a, b) => (ascending ? a.value - b.value : b.value - a.value));
  }, [metricKey]);

  const filterItems = useMemo<BenchmarkFilterModelItem[]>(
    () =>
      modelsWithData.map((model) => ({
        id: model.id,
        name: model.name,
        creator: model.creator,
        color: CREATOR_METADATA[model.creator]?.accentColor,
        badge: "Data",
      })),
    [modelsWithData]
  );

  const selectedData = useMemo(
    () => modelsWithData.filter((model) => selectedIds.includes(model.id)),
    [modelsWithData, selectedIds]
  );
  const pageCount = Math.max(1, Math.ceil(selectedData.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = selectedData.slice(safePage * pageSize, (safePage + 1) * pageSize);
  const maxValue = Math.max(1, ...selectedData.map((model) => model.value));
  const minValue = Math.min(...selectedData.map((model) => model.value));

  useEffect(() => {
    const updatePageSize = () => {
      setPageSize(Math.max(3, Math.min(12, Math.floor((window.innerWidth - 96) / 96))));
    };
    updatePageSize();
    window.addEventListener("resize", updatePageSize);
    return () => window.removeEventListener("resize", updatePageSize);
  }, []);

  useEffect(() => setPage(0), [selectedIds, metricKey]);

  return (
    <section
      className="w-full flex flex-col gap-8 sm:gap-10"
      aria-labelledby={`${metricKey}-metric-heading`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <SaraLogoMark size={16} color="var(--text-strong, #171717)" className="shrink-0" />
            <h2
              id={`${metricKey}-metric-heading`}
              className="font-serif text-[30px] sm:text-[32px] leading-none text-neutral-900 tracking-tight"
            >
              {title}
            </h2>
          </div>
          <p className="mt-2 text-sm text-neutral-500">{subtitle}</p>
        </div>
        <BenchmarkModelsFilterDropdown
          items={filterItems}
          selectedIds={selectedIds}
          onChangeSelection={setSelectedIds}
          totalCount={filterItems.length}
          unitLabel="models"
        />
      </div>
      {selectedData.length === 0 ? (
        <div
          role="status"
          className="rounded-2xl bg-neutral-50 px-5 py-12 text-center text-sm text-neutral-600"
        >
          {selectedIds.length === 0
            ? "No models selected. Choose models from the filter to view available results."
            : emptyMessage}
        </div>
      ) : (
        <>
          <div className="w-full" role="group" aria-label={`${title} chart and model labels`}>
            <div
              className="grid items-end gap-3 pt-4 pb-0 relative"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, pageItems.length)}, minmax(0, 1fr))`,
                height: `${chartHeight}px`,
              }}
            >
              {pageItems.map((item, index) => {
                const ratio =
                  maxValue === minValue
                    ? 0.8
                    : 0.16 + ((item.value - minValue) / (maxValue - minValue)) * 0.84;
                const barHeight = Math.max(34, Math.round(ratio * (chartHeight - 38)));
                const isDimmed = hoveredId !== null && hoveredId !== item.id;
                const isHovered = hoveredId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`flex min-w-0 flex-col items-center justify-end relative h-full transition-opacity duration-150 ease-out ${
                      onSelectModel ? "cursor-pointer" : "cursor-default"
                    } ${isDimmed ? "opacity-35" : "opacity-100"}`}
                    onMouseEnter={() => setHoveredId(item.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() => onSelectModel?.(item.id)}
                    role="img"
                    aria-label={`${item.name}: ${item.label}`}
                  >
                    <span
                      className={`mb-2 max-w-full text-center font-mono text-[11px] font-medium leading-tight tabular-nums max-lg:whitespace-normal max-lg:break-words lg:truncate transition-colors duration-150 ${
                        isHovered ? "text-neutral-950 font-semibold" : "text-neutral-600"
                      }`}
                    >
                      {item.label}
                    </span>
                    <div
                      className="relative flex w-full items-start justify-center rounded-t-[6px] pt-1.5 transition-[height,transform,box-shadow] duration-200 ease-out shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]"
                      style={{
                        height: `${barHeight}px`,
                        backgroundColor: getBenchmarkChartColor(item.color),
                        transform: isHovered ? "translateY(-2px)" : "translateY(0)",
                      }}
                      aria-hidden="true"
                    >
                      <span className="relative z-10 font-mono text-[10px] font-semibold tabular-nums text-white/95">
                        {safePage * pageSize + index + 1}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="w-full border-b border-neutral-200" />
            <div
              className="grid gap-3 pt-3.5 pb-1"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, pageItems.length)}, minmax(0, 1fr))`,
              }}
            >
              {pageItems.map((item) => (
                <div key={item.id} className="flex items-center justify-center py-0.5">
                  <div className="flex h-6 w-6 items-center justify-center">
                    <CreatorLogo creator={item.creator} size={19} />
                  </div>
                </div>
              ))}
            </div>
            <div
              className="grid gap-3 pt-2 pb-2"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, pageItems.length)}, minmax(0, 1fr))`,
              }}
            >
              {pageItems.map((item) => (
                <div
                  key={item.id}
                  className="min-w-0 px-1 text-center text-[10px] font-medium leading-[1.3] text-neutral-700"
                  title={item.name}
                >
                  <span className="break-words">{item.name}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                aria-label={`Previous ${title} results`}
                disabled={safePage === 0}
                onClick={() => setPage(safePage - 1)}
                className="rounded-full p-2 text-neutral-700 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-30"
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
                className="rounded-full p-2 text-neutral-700 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-30"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>

          <details className="group rounded-none border border-neutral-200 bg-white">
            <summary className="flex h-10 cursor-pointer list-none items-center px-4 text-sm text-neutral-700 marker:hidden [&::-webkit-details-marker]:hidden">
              <span className="mr-2 inline-block transition-transform group-open:rotate-90">▶</span>
              View all {selectedData.length} selected results
            </summary>
            <div className="max-h-[420px] overflow-auto border-t border-neutral-200">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 z-10 border-b border-neutral-200 bg-white text-xs text-neutral-500">
                  <tr>
                    <th className="px-4 py-2 font-medium">Model</th>
                    <th className="px-4 py-2 font-medium">Creator</th>
                    <th className="px-4 py-2 text-right font-medium">{title}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {selectedData.map((item) => (
                    <tr key={item.id}>
                      <td className="px-4 py-2 text-neutral-800">{item.name}</td>
                      <td className="px-4 py-2 text-neutral-600">
                        {CREATOR_METADATA[item.creator]?.name || item.creator}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums text-neutral-800">
                        {item.label}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
};

export default CatalogMetricSection;
