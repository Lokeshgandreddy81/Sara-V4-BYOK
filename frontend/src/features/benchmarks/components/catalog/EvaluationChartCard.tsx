import React, { useMemo, useState } from "react";
import type { AIModelBenchmark } from "../types";
import { CreatorLogo } from "../ui/CreatorLogo";
import { getCreatorColor } from "../ui/creatorBranding";
import {
  formatEvaluationValue,
  type BenchmarkEvaluation,
  type EvaluationResult,
} from "../data/benchmarkEvaluations";
import { BENCHMARK_MODELS } from "../data/benchmarkModels";
import { BenchmarkModelsFilterDropdown } from "../ui/BenchmarkModelsFilterDropdown";

export interface EvaluationChartCardProps {
  evaluation: BenchmarkEvaluation;
  models: AIModelBenchmark[];
  /** Maximum models shown per chart (0 = all) */
  modelLimit: number;
  onSelectModel: (model: AIModelBenchmark) => void;
}

export const EvaluationChartCard: React.FC<EvaluationChartCardProps> = ({
  evaluation,
  models,
  modelLimit,
  onSelectModel,
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [selectedModelIds, setSelectedModelIds] = useState<string[] | null>(null);

  const scoredRows = useMemo<
    (EvaluationResult & { modelId: string; model: AIModelBenchmark | null })[]
  >(() => {
    if (evaluation.results) {
      return evaluation.results
        .map((result) => {
          const model = result.modelId
            ? (models.find((candidate) => candidate.id === result.modelId) ?? null)
            : (models.find((candidate) => candidate.name === result.name) ?? null);
          return { ...result, modelId: result.modelId ?? model?.id ?? result.id, model };
        })
        .sort((a, b) => b.value - a.value);
    }

    const scored = models.filter((model) => {
      const value = evaluation.metric(model);
      return value !== null && (value > 0 || evaluation.includeZeroValues === true);
    });
    return [...scored]
      .sort((a, b) => (evaluation.metric(b) ?? 0) - (evaluation.metric(a) ?? 0))
      .map((model) => ({
        id: model.id,
        modelId: model.id,
        name: model.name,
        creator: model.creator,
        value: evaluation.metric(model) ?? 0,
        model,
      }));
  }, [models, evaluation]);

  const defaultIds = useMemo(
    () =>
      scoredRows
        .slice(0, modelLimit > 0 ? modelLimit : scoredRows.length)
        .map((row) => row.modelId),
    [modelLimit, scoredRows]
  );
  const activeIds = selectedModelIds ?? defaultIds;
  const ranked = useMemo(
    () => scoredRows.filter((row) => activeIds.includes(row.modelId)),
    [activeIds, scoredRows]
  );
  const filterItems = useMemo(() => {
    const rowsByModelId = new Set(scoredRows.map((row) => row.modelId));
    const catalogItems = BENCHMARK_MODELS.map((model) => ({
      id: model.id,
      name: model.name,
      creator: model.creatorDisplayName,
      color: getCreatorColor(model.creator),
      badge: rowsByModelId.has(model.id) ? "Data" : "No data",
    }));
    const sourceOnlyItems = scoredRows
      .filter((row) => !BENCHMARK_MODELS.some((model) => model.id === row.modelId))
      .map((row) => ({
        id: row.modelId,
        name: row.name,
        creator: row.creator,
        color: getCreatorColor(row.creator),
        badge: "Data",
      }));
    return [...catalogItems, ...sourceOnlyItems];
  }, [scoredRows]);

  const maxValue = ranked.length > 0 ? Math.max(...ranked.map((row) => row.value)) : 1;
  const scaleMax = evaluation.unit === "percent" ? 100 : maxValue * 1.12;

  const chartColumnMinWidth = evaluation.decimalPlaces !== undefined ? 48 : 40;
  const gridStyle: React.CSSProperties = {
    gridTemplateColumns: `repeat(${Math.max(ranked.length, 1)}, minmax(${chartColumnMinWidth}px, 1fr))`,
  };

  const barHeightPercent = (value: number) => Math.max(0.5, (value / scaleMax) * 100);

  return (
    <figure className="flex min-w-0 flex-col">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <figcaption className="flex flex-wrap items-center gap-1.5">
            <a
              href={evaluation.sourceUrl ?? "https://artificialanalysis.ai/evaluations"}
              target="_blank"
              rel="noreferrer"
              className="group/eval inline-flex items-center gap-1"
            >
              <h4 className="text-[15px] font-semibold tracking-tight text-neutral-900 transition-colors group-hover/eval:text-neutral-600">
                {evaluation.name}
              </h4>
            </a>
            {evaluation.badge && (
              <span className="ml-1 bg-[#7C5CFF] px-2 py-[3px] text-[10px] font-semibold leading-none text-white">
                {evaluation.badge}
              </span>
            )}
          </figcaption>
          <p className="mt-0.5 text-xs text-neutral-500">{evaluation.subtitle}</p>
        </div>
        <BenchmarkModelsFilterDropdown
          items={filterItems}
          selectedIds={activeIds}
          onChangeSelection={setSelectedModelIds}
          totalCount={filterItems.length}
          unitLabel="models"
          defaultIds={defaultIds}
        />
      </div>

      {ranked.length === 0 && (
        <p
          role="status"
          aria-live="polite"
          className="mt-5 bg-neutral-50 px-4 py-6 text-center text-xs text-neutral-500"
        >
          {activeIds.length === 0
            ? "No models selected. Choose models to show published results."
            : "No published results for the selected models in this evaluation."}
        </p>
      )}

      <div
        className={`mt-4 overflow-x-auto no-scrollbar pb-1 ${ranked.length === 0 ? "hidden" : ""}`}
      >
        <div
          className="relative flex flex-col pt-14 pl-14"
          style={{ minWidth: `${56 + ranked.length * chartColumnMinWidth}px` }}
        >
          {/* Y-Axis scale tick labels */}
          <div className="pointer-events-none absolute left-1 top-14 h-[170px] w-11 select-none">
            <span className="absolute top-0 right-0 -translate-y-1/2 text-[10px] font-mono text-neutral-400">
              {evaluation.unit === "elo" ? Math.round(scaleMax) : `${Math.round(scaleMax)}%`}
            </span>
            <span className="absolute top-[25%] right-0 -translate-y-1/2 text-[10px] font-mono text-neutral-400">
              {evaluation.unit === "elo"
                ? Math.round(scaleMax * 0.75)
                : `${Math.round(scaleMax * 0.75)}%`}
            </span>
            <span className="absolute top-[50%] right-0 -translate-y-1/2 text-[10px] font-mono text-neutral-400">
              {evaluation.unit === "elo"
                ? Math.round(scaleMax * 0.5)
                : `${Math.round(scaleMax * 0.5)}%`}
            </span>
            <span className="absolute top-[75%] right-0 -translate-y-1/2 text-[10px] font-mono text-neutral-400">
              {evaluation.unit === "elo"
                ? Math.round(scaleMax * 0.25)
                : `${Math.round(scaleMax * 0.25)}%`}
            </span>
            <span className="absolute bottom-0 right-0 translate-y-1/2 text-[10px] font-mono text-neutral-400">
              0{evaluation.unit === "percent" ? "%" : ""}
            </span>
          </div>

          {/* Plot area */}
          <div className="relative grid h-[170px]" style={gridStyle}>
            <div className="pointer-events-none absolute inset-x-0 top-[25%] border-b border-dashed border-neutral-200" />
            <div className="pointer-events-none absolute inset-x-0 top-[50%] border-b border-dashed border-neutral-200" />
            <div className="pointer-events-none absolute inset-x-0 top-[75%] border-b border-dashed border-neutral-200" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 border-b border-neutral-200" />

            {ranked.map((item) => {
              const { id, name, creator, model } = item;
              const value = item.value;
              const formatted = formatEvaluationValue(evaluation, value);
              const heightPercent = barHeightPercent(value);
              const isHovered = hoveredId === id;
              const barContent = (
                <>
                  {isHovered && (
                    <span
                      className="pointer-events-none absolute left-[29%] z-30 -translate-x-1/2"
                      style={{ bottom: `calc(${heightPercent}% + 26px)` }}
                    >
                      <span className="flex flex-col items-center bg-[var(--text-strong,#0B1220)] px-3 py-2 text-[var(--surface-base,#ffffff)] shadow-xl ring-1 ring-[var(--border-weak,rgba(255,255,255,0.1))]">
                        <span className="text-sm font-bold leading-none tabular-nums">
                          {formatted}
                        </span>
                        <span className="mt-1.5 flex items-center gap-1.5">
                          <CreatorLogo creator={creator} size={12} />
                          <span className="whitespace-nowrap text-[11px] font-medium leading-none text-white/90">
                            {name}
                          </span>
                        </span>
                      </span>
                    </span>
                  )}

                  <span
                    className={`mb-0.5 whitespace-nowrap text-[10px] font-semibold leading-none tabular-nums ${
                      isHovered ? "text-neutral-900" : "text-neutral-600"
                    }`}
                  >
                    {formatted}
                  </span>

                  <span
                    aria-hidden="true"
                    className={`w-[58%] transition-all duration-150 ${
                      isHovered ? "brightness-110" : ""
                    }`}
                    style={{
                      height: `${heightPercent}%`,
                      backgroundColor: getCreatorColor(creator),
                    }}
                  />
                </>
              );

              return model ? (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectModel(model)}
                  onMouseEnter={() => setHoveredId(id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onFocus={() => setHoveredId(id)}
                  onBlur={() => setHoveredId(null)}
                  aria-label={`${name}: ${formatted}. Open model details.`}
                  className="group relative z-10 flex h-full cursor-pointer flex-col items-center justify-end focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 focus-visible:ring-offset-2"
                >
                  {barContent}
                </button>
              ) : (
                <div
                  key={id}
                  role="img"
                  tabIndex={0}
                  onMouseEnter={() => setHoveredId(id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onFocus={() => setHoveredId(id)}
                  onBlur={() => setHoveredId(null)}
                  aria-label={`${name}, ${creator}, ${formatted}`}
                  className="relative z-10 flex h-full flex-col items-center justify-end focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 focus-visible:ring-offset-2"
                >
                  {barContent}
                </div>
              );
            })}
          </div>

          {/* Creator logos */}
          <div className="grid justify-items-center pt-2" style={gridStyle}>
            {ranked.map((item) => {
              const model = item.model;
              return model ? (
                <button
                  key={`logo-${item.id}`}
                  type="button"
                  onClick={() => onSelectModel(model)}
                  title={model.creatorDisplayName}
                  aria-label={`Open ${item.name}`}
                  className="flex cursor-pointer items-center justify-center transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500"
                >
                  <CreatorLogo creator={item.creator} size={14} />
                </button>
              ) : (
                <span key={`logo-${item.id}`} aria-hidden="true" className="flex justify-center">
                  <CreatorLogo creator={item.creator} size={14} />
                </span>
              );
            })}
          </div>

          {/* Angled model labels */}
          <div className="relative z-20 grid pt-2" style={gridStyle}>
            {ranked.map((item) => (
              <div key={`label-${item.id}`} className="relative h-[108px]">
                <span
                  title={item.name}
                  className="absolute right-1/2 top-0 block w-[106px] origin-top-right -rotate-[58deg] text-right text-[10px] font-medium leading-tight text-neutral-600 transition-colors [text-wrap:balance] hover:text-neutral-900"
                >
                  {item.name}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </figure>
  );
};
