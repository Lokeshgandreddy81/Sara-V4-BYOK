import React, { useState, useMemo, useEffect } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { CreatorLogo } from "../ui/CreatorLogo";
import { CAPABILITY_INDEXES } from "../data/capabilityIndexes";
import { BENCHMARK_MODELS, CREATOR_METADATA } from "../data/benchmarkModels";
import {
  BenchmarkModelsFilterDropdown,
  BenchmarkFilterModelItem,
} from "../ui/BenchmarkModelsFilterDropdown";
import { SaraLogoMark } from "../ui/SaraLogoMark";
import { getBenchmarkChartColor } from "../ui/creatorBranding";

const CHART_HEIGHT = 245;

interface CatalogCapabilityModel {
  id: string;
  name: string;
  creator: string;
  color: string;
  value: number | null;
}

type MeasuredCatalogCapabilityModel = Omit<CatalogCapabilityModel, "value"> & { value: number };

export const CapabilityIndexesSection: React.FC = () => {
  const [activeId, setActiveId] = useState(CAPABILITY_INDEXES[0].id);
  const [selectedModelMap, setSelectedModelMap] = useState<Record<string, string[]>>({});
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(12);
  useEffect(() => {
    const updatePageSize = () =>
      setPageSize(Math.max(4, Math.min(12, Math.floor((window.innerWidth - 64) / 88))));
    updatePageSize();
    window.addEventListener("resize", updatePageSize);
    return () => window.removeEventListener("resize", updatePageSize);
  }, []);

  const index = CAPABILITY_INDEXES.find((i) => i.id === activeId) ?? CAPABILITY_INDEXES[0];
  const fullDomainModels = useMemo<CatalogCapabilityModel[]>(() => {
    const catalogKey = (name: string, creator: string) =>
      `${creator}:${name.replace(/\s+/g, " ").trim().toLowerCase()}`;
    const measuredByModel = new Map(
      index.models.map((model) => [catalogKey(model.name, model.creator), model.value])
    );

    return BENCHMARK_MODELS.map((model) => ({
      id: model.id,
      name: model.name,
      creator: model.creator,
      color: CREATOR_METADATA[model.creator]?.accentColor || "#64748B",
      value: measuredByModel.get(catalogKey(model.name, model.creator)) ?? null,
    }));
  }, [index]);

  const defaultIds = useMemo(
    () => fullDomainModels.filter((model) => model.value !== null).map((model) => model.id),
    [fullDomainModels]
  );

  const selectedIds = selectedModelMap[activeId] ?? defaultIds;

  const handleSelectIds = (ids: string[]) => {
    setSelectedModelMap((prev) => ({ ...prev, [activeId]: ids }));
    setPage(0);
  };

  const activeModels = useMemo(
    () =>
      fullDomainModels.flatMap((model): MeasuredCatalogCapabilityModel[] => {
        if (!selectedIds.includes(model.id) || model.value === null) return [];
        return [{ ...model, value: model.value }];
      }),
    [fullDomainModels, selectedIds]
  );

  const pageCount = Math.max(1, Math.ceil(activeModels.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const chartModels = activeModels.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const filterItems: BenchmarkFilterModelItem[] = useMemo(
    () =>
      fullDomainModels.map((m) => ({
        id: m.id,
        name: m.name,
        creator: m.creator,
        color: m.color,
        badge: m.value === null ? "No data" : "Has data",
      })),
    [fullDomainModels]
  );

  const maxValue = activeModels.length > 0 ? Math.max(...activeModels.map((m) => m.value)) : 60;
  const scaleMax = maxValue * 1.08;

  return (
    <section className="w-full flex flex-col gap-6">
      {/* Section Heading */}
      <div>
        <div className="flex items-center gap-3">
          <SaraLogoMark size={16} color="var(--text-strong, #000000)" className="shrink-0" />
          <h2 className="font-serif text-[30px] sm:text-[32px] leading-none text-neutral-900 tracking-tight">
            Capability Indexes
          </h2>
        </div>
        <p className="text-[14.5px] text-neutral-800 mt-3.5">
          Measures the performance of models on specific capabilities and industries
        </p>
      </div>

      {/* Index Card */}
      <div className="rounded-lg border border-transparent bg-white overflow-hidden">
        {/* Domain Tabs */}
        <div className="flex justify-center px-2 pt-3 pb-1">
          <div className="inline-flex max-w-full items-center gap-1 overflow-x-auto bg-neutral-100 p-1 no-scrollbar">
            {CAPABILITY_INDEXES.map((tab) => {
              const isActive = tab.id === activeId;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveId(tab.id);
                    setPage(0);
                  }}
                  className={`shrink-0 px-3.5 py-1.5 text-[11px] whitespace-nowrap font-medium transition-colors duration-150 cursor-pointer ${
                    isActive
                      ? "bg-neutral-900 text-white shadow-xs"
                      : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200/60"
                  }`}
                >
                  {tab.tabLabel}
                </button>
              );
            })}
          </div>
        </div>

        <div className="px-6 pt-6 pb-6">
          {/* Header: Title + Controls */}
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="font-serif text-[24px] text-neutral-900 tracking-tight leading-tight">
                  {index.title}
                </h3>
              </div>
              <p className="text-[14px] text-neutral-500 mt-2">Higher is better</p>
            </div>

            {/* Functional Filter & Provider Controls */}
            <BenchmarkModelsFilterDropdown
              items={filterItems}
              selectedIds={selectedIds}
              onChangeSelection={handleSelectIds}
              totalCount={filterItems.length}
              defaultIds={defaultIds}
              showProviderAction={true}
            />
          </div>

          {activeModels.length > 0 && (
            <div className="mt-6 flex justify-end text-[12px] text-neutral-500">
              <div className="flex items-center gap-3">
                <span>
                  Showing {currentPage * pageSize + 1}–
                  {Math.min((currentPage + 1) * pageSize, activeModels.length)} of{" "}
                  {activeModels.length}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Previous capability chart page"
                    disabled={currentPage === 0}
                    onClick={() => setPage(currentPage - 1)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full text-neutral-600 transition-colors hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ArrowLeft size={15} />
                  </button>
                  <span
                    className="tabular-nums"
                    aria-label={`Page ${currentPage + 1} of ${pageCount}`}
                  >
                    {currentPage + 1} / {pageCount}
                  </span>
                  <button
                    type="button"
                    aria-label="Next capability chart page"
                    disabled={currentPage >= pageCount - 1}
                    onClick={() => setPage(currentPage + 1)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full text-neutral-600 transition-colors hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Bar Chart */}
          <div className="relative mt-4">
            {activeModels.length === 0 ? (
              <div
                role="status"
                aria-live="polite"
                className="py-20 text-center text-sm text-neutral-500"
              >
                {selectedIds.length === 0
                  ? "No models selected. Use the filter dropdown above to select models."
                  : `No published ${index.tabLabel.toLowerCase()} measurements are available for the selected models.`}
              </div>
            ) : (
              <div className="w-full">
                <div
                  className="relative grid items-end gap-2 sm:gap-2.5 pt-4 pb-1"
                  style={{
                    height: `${CHART_HEIGHT}px`,
                    gridTemplateColumns: `repeat(${chartModels.length}, minmax(0, 1fr))`,
                  }}
                >
                  {chartModels.map((model, idx) => {
                    const barHeightPx = Math.max(
                      48,
                      Math.round((model.value / scaleMax) * (CHART_HEIGHT - 48))
                    );
                    return (
                      <div
                        key={model.id}
                        className="relative flex h-full flex-col items-center justify-end"
                      >
                        <span className="mb-2 max-w-full text-center font-mono text-[10.5px] font-medium leading-tight text-neutral-600 max-lg:whitespace-normal max-lg:break-words lg:truncate">
                          {model.value}
                        </span>
                        <div
                          className="w-full rounded-t-sm flex justify-center pt-1.5 overflow-hidden select-none"
                          style={{
                            height: `${barHeightPx}px`,
                            backgroundColor: getBenchmarkChartColor(model.color),
                          }}
                        >
                          <span className="text-[10px] font-mono font-bold text-white/95 leading-none">
                            {idx + 1}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Bottom baseline */}
                <div className="w-full border-b border-neutral-200" />

                {/* Creator Brand Logo Row */}
                <div
                  className="grid gap-2 sm:gap-2.5 pt-3.5"
                  style={{ gridTemplateColumns: `repeat(${chartModels.length}, minmax(0, 1fr))` }}
                >
                  {chartModels.map((model) => (
                    <div
                      key={`${model.id}-logo`}
                      className="flex justify-center items-center py-1"
                      title={`${model.name} (${model.creator})`}
                    >
                      <div className="w-5 h-5 sm:w-6 sm:h-6 flex items-center justify-center">
                        <CreatorLogo creator={model.creator} size={18} />
                      </div>
                    </div>
                  ))}
                </div>

                {/* Centered model labels */}
                <div
                  className="grid gap-2 sm:gap-2.5 pt-2.5 pb-2"
                  style={{ gridTemplateColumns: `repeat(${chartModels.length}, minmax(0, 1fr))` }}
                >
                  {chartModels.map((model) => (
                    <div
                      key={`${model.id}-label`}
                      className="flex flex-col items-center px-1 text-center"
                      title={model.name}
                    >
                      <span className="w-full text-center text-[10px] leading-[1.3] text-neutral-700 font-medium select-none">
                        {model.name}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
