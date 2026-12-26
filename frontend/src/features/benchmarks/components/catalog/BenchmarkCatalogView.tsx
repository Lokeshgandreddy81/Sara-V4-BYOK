import React, { useEffect, useMemo, useState } from "react";
import { ArrowDownAZ, Check, ChevronsUpDown } from "lucide-react";
import type { AIModelBenchmark } from "../types";
import { BENCHMARK_MODELS } from "../data/benchmarkModels";
import { BENCHMARK_EVALUATIONS, type BenchmarkEvaluation } from "../data/benchmarkEvaluations";
import { EvaluationChartCard } from "./EvaluationChartCard";

export interface BenchmarkCatalogViewProps {
  models?: AIModelBenchmark[];
  onSelectModel: (model: AIModelBenchmark) => void;
}

type OpenMenu = "evaluations" | "models" | null;

const MODEL_LIMIT_OPTIONS = [10, 20, 40, 0];
const INITIAL_EVALUATION_ROWS = 2;
const EVALUATIONS_PER_ROW = 2;
const INITIAL_EVALUATION_COUNT = INITIAL_EVALUATION_ROWS * EVALUATIONS_PER_ROW;

export const BenchmarkCatalogView: React.FC<BenchmarkCatalogViewProps> = ({
  models = BENCHMARK_MODELS,
  onSelectModel,
}) => {
  const [visibleEvalIds, setVisibleEvalIds] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(BENCHMARK_EVALUATIONS.map((evaluation) => [evaluation.id, true]))
  );
  const [modelLimit, setModelLimit] = useState(20);
  const [sortAlphabetical, setSortAlphabetical] = useState(false);
  const [showAllEvaluations, setShowAllEvaluations] = useState(false);
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);

  useEffect(() => {
    if (!openMenu) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpenMenu(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [openMenu]);

  const evaluations = useMemo(() => {
    const filtered = BENCHMARK_EVALUATIONS.filter((evaluation) => visibleEvalIds[evaluation.id]);
    return sortAlphabetical ? [...filtered].sort((a, b) => a.name.localeCompare(b.name)) : filtered;
  }, [visibleEvalIds, sortAlphabetical]);

  const toggleEvaluation = (id: string) => {
    setVisibleEvalIds((current) => ({ ...current, [id]: !current[id] }));
  };

  const resetFilters = () => {
    setVisibleEvalIds(
      Object.fromEntries(BENCHMARK_EVALUATIONS.map((evaluation) => [evaluation.id, true]))
    );
    setSortAlphabetical(false);
  };

  const modelLimitLabel = modelLimit > 0 ? `Top ${modelLimit} models` : "All models";
  const visibleEvaluations = showAllEvaluations
    ? evaluations
    : evaluations.slice(0, INITIAL_EVALUATION_COUNT);

  return (
    <div className="mx-auto flex w-full max-w-[1480px] select-text flex-col gap-8 animate-in fade-in duration-150 sm:gap-10">
      {/* ========================================================
          SECTION HEADER
          ======================================================== */}
      <header className="flex flex-col gap-2 px-1">
        <h2 className="font-serif text-[30px] font-normal leading-tight tracking-tight text-neutral-950 sm:text-[34px]">
          Benchmarks
        </h2>
      </header>

      {/* ========================================================
          EVALUATIONS CARD
          ======================================================== */}
      <section aria-label="Benchmark evaluations" className="bg-white py-1">
        <div className="grid grid-cols-12 gap-6 lg:gap-12">
          {/* Left: title, description, category chips */}
          <div className="col-span-12 flex min-w-0 flex-col justify-center lg:col-span-7">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h3 className="font-serif text-[21px] leading-tight tracking-tight text-neutral-950">
                Evaluations
              </h3>
            </div>
          </div>

          {/* Right: evaluations + models selectors */}
          <div className="col-span-12 flex flex-col gap-2 lg:col-span-5">
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu(openMenu === "evaluations" ? null : "evaluations")}
                aria-expanded={openMenu === "evaluations"}
                aria-haspopup="true"
                className="flex h-9 w-full items-center justify-between gap-3 border border-neutral-200 bg-white px-3.5 text-xs font-medium text-neutral-800 transition-colors hover:border-neutral-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-300 cursor-pointer"
              >
                <span>Evaluations</span>
                <ChevronsUpDown size={13} className="shrink-0 text-neutral-500" />
              </button>

              {openMenu === "evaluations" && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    aria-hidden="true"
                    onClick={() => setOpenMenu(null)}
                  />
                  <div className="absolute inset-x-0 z-40 mt-2 max-h-80 overflow-y-auto border border-neutral-200 bg-white p-2 shadow-xl animate-in fade-in duration-100">
                    <div className="flex items-center justify-between px-2.5 pb-1.5 pt-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                        Evaluations
                      </span>
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="text-[11px] font-medium text-neutral-500 underline decoration-neutral-300 underline-offset-2 hover:text-neutral-900 cursor-pointer"
                      >
                        Reset
                      </button>
                    </div>
                    {BENCHMARK_EVALUATIONS.map((evaluation) => {
                      const isOn = visibleEvalIds[evaluation.id];
                      return (
                        <button
                          key={evaluation.id}
                          type="button"
                          role="checkbox"
                          aria-checked={isOn}
                          onClick={() => toggleEvaluation(evaluation.id)}
                          className="flex w-full items-center gap-2.5 px-2.5 py-2 text-left transition-colors hover:bg-neutral-50 cursor-pointer"
                        >
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center border transition-colors ${
                              isOn
                                ? "border-neutral-900 bg-neutral-900"
                                : "border-neutral-300 bg-white"
                            }`}
                          >
                            {isOn && <Check size={11} strokeWidth={1.75} className="text-white" />}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-xs font-medium text-neutral-800">
                            {evaluation.name}
                          </span>
                          <span className="shrink-0 text-[10px] text-neutral-400">
                            {evaluation.category}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <button
                  type="button"
                  onClick={() => setOpenMenu(openMenu === "models" ? null : "models")}
                  aria-expanded={openMenu === "models"}
                  aria-haspopup="true"
                  className="flex h-9 w-full items-center justify-between gap-3 border border-neutral-200 bg-white px-3.5 text-xs font-medium text-neutral-800 transition-colors hover:border-neutral-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-300 cursor-pointer"
                >
                  <span>{modelLimitLabel}</span>
                  <ChevronsUpDown size={13} className="shrink-0 text-neutral-500" />
                </button>

                {openMenu === "models" && (
                  <>
                    <div
                      className="fixed inset-0 z-30"
                      aria-hidden="true"
                      onClick={() => setOpenMenu(null)}
                    />
                    <div className="absolute inset-x-0 z-40 mt-2 border border-neutral-200 bg-white p-2 shadow-xl animate-in fade-in duration-100">
                      {MODEL_LIMIT_OPTIONS.map((limit) => {
                        const isSelected = modelLimit === limit;
                        return (
                          <button
                            key={limit}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            onClick={() => {
                              setModelLimit(limit);
                              setOpenMenu(null);
                            }}
                            className="flex w-full items-center gap-2.5 px-2.5 py-2 text-left transition-colors hover:bg-neutral-50 cursor-pointer"
                          >
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center border transition-colors ${
                                isSelected ? "border-neutral-900" : "border-neutral-300"
                              }`}
                            >
                              {isSelected && <span className="h-2 w-2 bg-neutral-900" />}
                            </span>
                            <span className="text-xs font-medium text-neutral-800">
                              {limit > 0 ? `Top ${limit} models` : `All ${models.length} models`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSortAlphabetical((current) => !current)}
                aria-pressed={sortAlphabetical}
                title="Sort evaluations A–Z"
                aria-label="Sort evaluations alphabetically"
                className={`flex h-9 w-9 shrink-0 items-center justify-center border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-300 cursor-pointer ${
                  sortAlphabetical
                    ? "border-neutral-900 bg-neutral-900 text-white"
                    : "border-neutral-300 bg-white text-neutral-600 hover:border-neutral-400 hover:text-neutral-900"
                }`}
              >
                <ArrowDownAZ size={15} />
              </button>
            </div>
          </div>
        </div>

        {/* Chart grid */}
        {evaluations.length > 0 ? (
          <div className="mt-8 grid grid-cols-1 gap-x-10 gap-y-12 pt-2 lg:grid-cols-2 lg:gap-y-16">
            {visibleEvaluations.map((evaluation) => (
              <EvaluationChartCard
                key={evaluation.id}
                evaluation={evaluation}
                models={models}
                modelLimit={modelLimit}
                onSelectModel={onSelectModel}
              />
            ))}
          </div>
        ) : (
          <div className="mt-10 px-6 py-16 text-center">
            <p className="font-serif text-xl text-neutral-900">
              No evaluations match these filters
            </p>
            <p className="mt-2 text-sm text-neutral-500">Re-enable evaluations to see scores.</p>
            <button
              type="button"
              onClick={resetFilters}
              className="mt-5 border border-neutral-300 px-4 py-2 text-sm text-neutral-800 transition-colors hover:bg-neutral-100 cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        )}
        {evaluations.length > INITIAL_EVALUATION_COUNT && (
          <button
            type="button"
            aria-expanded={showAllEvaluations}
            onClick={() => setShowAllEvaluations((showingAll) => !showingAll)}
            className="mt-8 w-full border border-neutral-200 px-4 py-3 text-left text-sm text-neutral-700 transition-colors hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-300"
          >
            {showAllEvaluations
              ? "Show fewer evaluations"
              : `View all ${evaluations.length} evaluations`}
          </button>
        )}
      </section>
    </div>
  );
};
