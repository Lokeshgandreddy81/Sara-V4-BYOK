import React, { useState } from "react";
import type { ExecutionPipelinePayload, ExecutionPipelineStage } from "@charan-interiors/contracts";

interface ExecutionPipelineRendererProps {
  data: ExecutionPipelinePayload;
}

export const ExecutionPipelineRenderer: React.FC<ExecutionPipelineRendererProps> = ({ data }) => {
  const {
    title = "Execution Architecture Pipeline",
    technology = "Python (CPython 3.12+)",
    stages,
    criticalInsight,
  } = data;

  const [selectedStageIndex, setSelectedStageIndex] = useState<number>(0);
  const safeStageIndex = Math.min(selectedStageIndex, Math.max(0, stages.length - 1));
  const activeStage: ExecutionPipelineStage | undefined = stages[safeStageIndex] || stages[0];

  const stageColors = ["#1D4ED8", "#047857", "#6D28D9", "#B45309", "#BE185D", "#0369A1"];
  const activeColor = stageColors[safeStageIndex % stageColors.length];

  return (
    <section
      className="@container my-5 w-full rounded-2xl border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-raised,#fafafa)] p-5 sm:p-6 shadow-2xs space-y-5"
      aria-label="Execution pipeline"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-serif text-[16px] font-normal tracking-tight text-neutral-900">
          {title || "Execution pipeline"}
        </h3>
        <span className="text-xs font-medium text-neutral-500">{technology}</span>
      </header>

      <nav className="@max-sm:hidden mt-4 overflow-x-auto pb-1" aria-label="Pipeline stages">
        <ol className="chat-visual-column flex min-w-[600px] items-start">
          {stages.map((stage, index) => {
            const isSelected = safeStageIndex === index;
            const color = stageColors[index % stageColors.length];
            const nextColor = stageColors[(index + 1) % stageColors.length];

            return (
              <li key={`${stage.id}-${index}`} className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setSelectedStageIndex(index)}
                  aria-current={isSelected ? "step" : undefined}
                  aria-label={`Stage ${index + 1}: ${stage.title}${stage.subtitle ? `, ${stage.subtitle}` : ""}`}
                  className="group w-full cursor-pointer rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                >
                  <span className="flex items-center pr-3">
                    <span
                      className="relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-bold text-white transition-transform duration-150 group-hover:scale-105"
                      style={{
                        backgroundColor: color,
                        boxShadow: isSelected ? `0 0 0 4px ${color}22` : "none",
                      }}
                    >
                      {index + 1}
                    </span>
                    {index < stages.length - 1 && (
                      <span
                        aria-hidden="true"
                        className="ml-3 h-[3px] min-w-4 flex-1 rounded-full"
                        style={{ background: `linear-gradient(90deg, ${color}, ${nextColor})` }}
                      />
                    )}
                  </span>
                  <span
                    className={`mt-3 block min-h-[2.5rem] line-clamp-2 pr-3 text-[13px] leading-5 transition-colors ${
                      isSelected
                        ? "font-semibold"
                        : "font-medium text-neutral-600 group-hover:text-neutral-900"
                    }`}
                    style={isSelected ? { color } : undefined}
                  >
                    {stage.title}
                  </span>
                  {stage.subtitle && (
                    <span className="mt-0.5 block min-h-5 pr-3 text-[12px] leading-5 text-neutral-500">
                      {stage.subtitle}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <nav className="@sm:hidden mt-5" aria-label="Pipeline stages">
        <ol className="space-y-1">
          {stages.map((stage, index) => {
            const isSelected = safeStageIndex === index;
            const color = stageColors[index % stageColors.length];
            return (
              <li key={`compact-${stage.id}-${index}`}>
                <button
                  type="button"
                  onClick={() => setSelectedStageIndex(index)}
                  aria-current={isSelected ? "step" : undefined}
                  aria-label={`Stage ${index + 1}: ${stage.title}${stage.subtitle ? `, ${stage.subtitle}` : ""}`}
                  className="flex w-full items-center gap-3 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                >
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                    style={{ backgroundColor: color }}
                  >
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block truncate text-sm leading-5 ${isSelected ? "font-semibold" : "font-medium text-slate-600"}`}
                      style={isSelected ? { color } : undefined}
                    >
                      {stage.title}
                    </span>
                    {stage.subtitle && (
                      <span className="block truncate text-xs leading-4 text-slate-500">
                        {stage.subtitle}
                      </span>
                    )}
                  </span>
                </button>
                {index < stages.length - 1 && (
                  <div
                    aria-hidden="true"
                    className="ml-[15px] h-3 w-[3px] rounded-full"
                    style={{ backgroundColor: color }}
                  />
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      {activeStage && (
        <div
          className="mt-5 w-full rounded-xl border border-neutral-200/80 bg-neutral-50/80 p-4 sm:p-5"
          aria-live="polite"
        >
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span
              className="text-[11px] font-semibold uppercase tracking-[0.1em]"
              style={{ color: activeColor }}
            >
              Stage {safeStageIndex + 1}
            </span>
            <h4 className="text-[16px] font-semibold tracking-tight text-neutral-900">
              {activeStage.title}
            </h4>
            {activeStage.inputFormat && activeStage.outputFormat && (
              <span className="text-[12px] font-medium text-neutral-500">
                {activeStage.inputFormat} <span className="px-1 text-neutral-400">→</span>{" "}
                {activeStage.outputFormat}
              </span>
            )}
          </div>

          {activeStage.description && (
            <p className="mt-2 text-[13px] leading-5 text-[var(--text-weak,#5c5c5c)]">{activeStage.description}</p>
          )}

          {activeStage.internalMechanism && (
            <div className="mt-3.5 rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-base,#ffffff)] p-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--text-muted,#808080)]">
                How it works
              </p>
              <p className="mt-1 text-[13px] leading-5 text-[var(--text-weak,#5c5c5c)]">
                {activeStage.internalMechanism}
              </p>
            </div>
          )}

          {activeStage.runtimeRealityNote && (
            <div className="mt-3 p-3 text-[13px] leading-5 text-neutral-700">
              <span className="mr-1.5 font-semibold text-neutral-800">Runtime note:</span>
              {activeStage.runtimeRealityNote}
            </div>
          )}
        </div>
      )}

      {criticalInsight && (
        <div className="rounded-xl border border-neutral-200/80 bg-neutral-50/60 p-3.5 text-[13px] leading-5 text-neutral-600">
          <span className="font-semibold text-neutral-800">Key insight: </span>
          {criticalInsight}
        </div>
      )}
    </section>
  );
};
