import React, { useMemo, useState } from "react";
import type { AIModelBenchmark } from "../types";

interface ComparisonSlot {
  slot: string;
  model: AIModelBenchmark;
}

interface ComparisonTradeoffChartProps {
  models: ComparisonSlot[];
}

type TradeoffMetric = "cost" | "time";

const SLOT_COLORS = ["#171717", "#2563eb", "#0f9f83", "#cc785c", "#7568d8"];

const CHART = {
  width: 760,
  height: 336,
  left: 104,
  right: 22,
  top: 22,
  bottom: 62,
};

function numberLabel(value: number, metric: TradeoffMetric): string {
  return metric === "cost" ? `$${value.toFixed(2)}` : `${value.toFixed(1)} min`;
}

export const ComparisonTradeoffChart: React.FC<ComparisonTradeoffChartProps> = ({ models }) => {
  const [metric, setMetric] = useState<TradeoffMetric>("cost");
  const [hoveredModelId, setHoveredModelId] = useState<string | null>(null);
  const data = useMemo(
    () =>
      models.flatMap(({ slot, model }, index) => {
        const intelligence = model.quality.intelligenceIndex;
        const value =
          metric === "cost"
            ? model.pricingAvailable === false
              ? null
              : model.pricing.costPerTaskUsd
            : model.performance.timePerTaskMinutes;
        if (
          intelligence == null ||
          value == null ||
          !Number.isFinite(intelligence) ||
          !Number.isFinite(value) ||
          intelligence < 0 ||
          value < 0 ||
          (metric === "time" && value === 0)
        ) {
          return [];
        }
        return [{ slot, model, index, intelligence, value }];
      }),
    [metric, models]
  );

  const plotWidth = CHART.width - CHART.left - CHART.right;
  const plotHeight = CHART.height - CHART.top - CHART.bottom;
  const maxX = Math.max(100, ...data.map((point) => point.intelligence));
  const maxY = Math.max(1, ...data.map((point) => point.value)) * 1.12;
  const x = (value: number) => CHART.left + (value / maxX) * plotWidth;
  const y = (value: number) => CHART.top + (1 - value / maxY) * plotHeight;
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <section
      className="rounded-xl bg-[var(--surface-base,#ffffff)]"
      aria-labelledby="comparison-tradeoff-heading"
    >
      <div className="flex flex-col gap-3 px-4 pt-4 sm:flex-row sm:items-end sm:justify-between sm:px-5">
        <div>
          <h3
            id="comparison-tradeoff-heading"
            className="font-serif text-lg font-normal tracking-tight text-[var(--text-strong,#161616)]"
          >
            Quality and efficiency
          </h3>
        </div>
        <div
          className="inline-flex w-fit items-center gap-1 rounded-full bg-[var(--surface-inset,#f2f2f2)] p-1"
          role="group"
          aria-label="Choose efficiency metric"
        >
          {(["cost", "time"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={metric === option}
              onClick={() => setMetric(option)}
              className={`cursor-pointer rounded-full border-0 px-3 py-1.5 text-[11px] font-medium transition-colors ${
                metric === option
                  ? "bg-[var(--surface-raised,#ffffff)] text-[var(--text-strong,#161616)] shadow-sm"
                  : "bg-transparent text-[var(--text-muted,#737373)] hover:text-[var(--text-strong,#161616)]"
              }`}
            >
              {option === "cost" ? "Cost per task" : "Time per task"}
            </button>
          ))}
        </div>
      </div>

      {data.length === 0 ? (
        <div className="mx-4 my-4 rounded-xl bg-[var(--surface-inset,#f5f5f5)] px-4 py-8 text-center text-sm text-[var(--text-muted,#737373)] sm:mx-5">
          No selected models have both an Intelligence Index score and{" "}
          {metric === "cost" ? "task cost" : "task time"}.
        </div>
      ) : (
        <div className="px-3 pb-5 pt-4 sm:px-5">
          <div className="w-full overflow-hidden">
            <svg
              viewBox={`0 0 ${CHART.width} ${CHART.height}`}
              className="block h-auto w-full"
              role="img"
              aria-labelledby="comparison-tradeoff-title comparison-tradeoff-description"
            >
              <title id="comparison-tradeoff-title">
                Intelligence Index compared with{" "}
                {metric === "cost" ? "cost per task" : "time per task"}
              </title>
              <desc id="comparison-tradeoff-description">
                Scatter plot showing {data.length} of {models.length} selected models with both
                measurements. Further right means a higher Intelligence Index score; lower on the
                chart means lower {metric === "cost" ? "cost" : "time"}.
              </desc>

              {ticks.map((fraction) => {
                const gridY = CHART.top + fraction * plotHeight;
                const value = maxY * (1 - fraction);
                return (
                  <g key={fraction}>
                    <line
                      x1={CHART.left}
                      x2={CHART.width - CHART.right}
                      y1={gridY}
                      y2={gridY}
                      stroke="var(--border-weak, #e5e7eb)"
                      strokeDasharray={fraction === 1 ? undefined : "3 5"}
                    />
                    <text
                      x={CHART.left - 10}
                      y={gridY + 4}
                      textAnchor="end"
                      className="fill-[var(--text-muted,#737373)]"
                      fontSize="12"
                    >
                      {numberLabel(value, metric)}
                    </text>
                  </g>
                );
              })}

              {ticks.map((fraction) => {
                const gridX = CHART.left + fraction * plotWidth;
                return (
                  <g key={fraction}>
                    <line
                      x1={gridX}
                      x2={gridX}
                      y1={CHART.top}
                      y2={CHART.height - CHART.bottom}
                      stroke="var(--border-weak, #f0f1f3)"
                    />
                    <text
                      x={gridX}
                      y={CHART.height - CHART.bottom + 18}
                      textAnchor="middle"
                      className="fill-[var(--text-muted,#737373)]"
                      fontSize="12"
                    >
                      {Math.round(maxX * fraction)}
                    </text>
                  </g>
                );
              })}

              <text
                x={CHART.left + plotWidth / 2}
                y={CHART.height - 9}
                textAnchor="middle"
                className="fill-[var(--text-weak,#52525b)]"
                fontSize="13"
              >
                Intelligence Index · higher is better
              </text>
              <text
                transform={`translate(22 ${CHART.top + plotHeight / 2}) rotate(-90)`}
                textAnchor="middle"
                className="fill-[var(--text-weak,#52525b)]"
                fontSize="13"
              >
                {metric === "cost" ? "Cost per task (USD)" : "Time per task (minutes)"}
              </text>

              {data.map((point) => {
                const color = SLOT_COLORS[point.index % SLOT_COLORS.length];
                const pointX = x(point.intelligence);
                const pointY = y(point.value);
                return (
                  <g key={point.model.id}>
                    <circle
                      cx={pointX}
                      cy={pointY}
                      r={hoveredModelId === point.model.id ? 9 : 7}
                      fill={color}
                      stroke="var(--surface-base, #ffffff)"
                      strokeWidth="2"
                      tabIndex={0}
                      onMouseEnter={() => setHoveredModelId(point.model.id)}
                      onMouseLeave={() => setHoveredModelId(null)}
                      onFocus={() => setHoveredModelId(point.model.id)}
                      onBlur={() => setHoveredModelId(null)}
                      aria-label={`${point.slot}: ${point.model.name}; Intelligence Index ${point.intelligence}; ${metric === "cost" ? "cost" : "time per task"} ${numberLabel(point.value, metric)}`}
                    ></circle>
                    <text
                      x={pointX + 10}
                      y={pointY - 8}
                      className="fill-[var(--text-weak,#52525b)]"
                      fontSize="11"
                      pointerEvents="none"
                    >
                      {point.slot}
                    </text>
                  </g>
                );
              })}

              {(() => {
                const point = data.find((item) => item.model.id === hoveredModelId);
                if (!point) return null;

                const tooltipWidth = 194;
                const tooltipHeight = 56;
                const pointX = x(point.intelligence);
                const pointY = y(point.value);
                const tooltipX = Math.max(
                  CHART.left,
                  Math.min(pointX + 12, CHART.width - CHART.right - tooltipWidth)
                );
                const tooltipY = Math.max(
                  CHART.top,
                  Math.min(
                    pointY - tooltipHeight - 12 < CHART.top
                      ? pointY + 12
                      : pointY - tooltipHeight - 12,
                    CHART.height - tooltipHeight - 6
                  )
                );
                const modelName =
                  point.model.name.length > 24
                    ? `${point.model.name.slice(0, 21)}…`
                    : point.model.name;

                return (
                  <g pointerEvents="none" aria-hidden="true">
                    <rect
                      x={tooltipX}
                      y={tooltipY}
                      width={tooltipWidth}
                      height={tooltipHeight}
                      rx="8"
                      fill="var(--surface-raised, #171717)"
                      stroke="var(--border-weak, rgba(0,0,0,0.16))"
                      strokeWidth="1"
                    />
                    <text
                      x={tooltipX + 12}
                      y={tooltipY + 23}
                      fill="var(--text-strong, #ffffff)"
                      fontSize="11.5"
                      fontWeight="600"
                    >
                      {point.slot} · {modelName}
                    </text>
                    <text
                      x={tooltipX + 12}
                      y={tooltipY + 41}
                      fill="var(--text-weak, #a09f99)"
                      fontSize="10.5"
                    >
                      Index {point.intelligence} · {metric === "cost" ? "Cost" : "Time"}{" "}
                      {numberLabel(point.value, metric)}
                    </text>
                  </g>
                );
              })()}
            </svg>
          </div>
        </div>
      )}
    </section>
  );
};
