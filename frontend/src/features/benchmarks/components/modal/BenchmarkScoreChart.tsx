import React, { useState } from "react";

export interface BenchmarkScoreChartItem {
  label: string;
  value: number;
  max: number;
  unit: string;
  decimalPlaces?: number;
}

export interface BenchmarkScoreChartProps {
  items: BenchmarkScoreChartItem[];
  intelligenceIndex: number | null;
}

function getColor(index: number): string {
  // The golden-angle spacing keeps colors distinct when a model has many scores.
  return `hsl(${(index * 137.508) % 360} 54% 39%)`;
}

const SIZE = 240;
const CENTER = SIZE / 2;
const RADIUS = 102;
const START_ANGLE = -Math.PI / 2;
const GAP_ANGLE = 0.035;

function polarPoint(radius: number, angle: number): [number, number] {
  return [CENTER + radius * Math.cos(angle), CENTER + radius * Math.sin(angle)];
}

function sectorPath(radius: number, start: number, end: number): string {
  const [startX, startY] = polarPoint(radius, start);
  const [endX, endY] = polarPoint(radius, end);
  const largeArc = end - start > Math.PI ? 1 : 0;
  return `M ${CENTER} ${CENTER} L ${startX} ${startY} A ${radius} ${radius} 0 ${largeArc} 1 ${endX} ${endY} Z`;
}

function formatNumber(value: number, decimalPlaces?: number): string {
  if (decimalPlaces !== undefined) return value.toFixed(decimalPlaces);
  return Number.isInteger(value)
    ? String(value)
    : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export const BenchmarkScoreChart: React.FC<BenchmarkScoreChartProps> = ({
  items,
  intelligenceIndex,
}) => {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const selectedIndex =
    activeIndex !== null && activeIndex < items.length ? activeIndex : items.length ? 0 : null;
  const activeItem = selectedIndex === null ? null : items[selectedIndex];
  const angleStep = items.length ? (Math.PI * 2) / items.length : 0;

  return (
    <section
      className="w-full rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5"
      aria-label="Benchmark scores"
    >
      <div className="mb-3 flex items-center justify-between gap-3 px-1">
        <h3 className="font-serif text-lg font-normal tracking-tight text-neutral-950">
          Benchmark scores
        </h3>
        <div className="flex items-baseline gap-2 text-neutral-500">
          <span className="text-[11px]">Index</span>
          <span className="text-sm font-semibold text-neutral-900 tabular-nums">
            {intelligenceIndex ?? "—"} / 100
          </span>
        </div>
      </div>
      <div className="flex flex-col items-center gap-4">
        <div
          className="relative w-full max-w-[360px] shrink-0"
          aria-label="Radial benchmark score chart"
        >
          <svg
            viewBox={`0 0 ${SIZE} ${SIZE}`}
            className="block h-auto w-full overflow-visible"
            role="group"
            aria-label={`Radial scores for ${items.length} benchmarks. Each equal-angle band shows one independent score relative to its maximum.`}
          >
            {[0.25, 0.5, 0.75, 1].map((ratio) => (
              <circle
                key={ratio}
                cx={CENTER}
                cy={CENTER}
                r={RADIUS * ratio}
                fill="none"
                stroke="var(--border-weak, #e5e5e5)"
                strokeWidth="1"
                strokeDasharray={ratio === 1 ? undefined : "2 4"}
                aria-hidden="true"
              />
            ))}
            {items.map((item, index) => {
              const start = START_ANGLE + index * angleStep + GAP_ANGLE / 2;
              const end = START_ANGLE + (index + 1) * angleStep - GAP_ANGLE / 2;
              const scoreRatio = Math.max(0, Math.min(1, item.value / item.max));
              const isActive = index === selectedIndex;
              const displayName = item.label.replace(/\s*\([^)]*\)\s*$/, "");
              const label = `${displayName}: ${formatNumber(item.value, item.decimalPlaces)} ${item.unit} out of ${formatNumber(item.max, item.decimalPlaces)} ${item.unit}`;
              return (
                <g
                  key={`${item.label}-${index}`}
                  role="button"
                  tabIndex={0}
                  aria-label={label}
                  aria-pressed={isActive}
                  onMouseEnter={() => setActiveIndex(index)}
                  onFocus={() => setActiveIndex(index)}
                  onClick={() => setActiveIndex(index)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setActiveIndex(index);
                    }
                  }}
                  className="cursor-pointer outline-none"
                >
                  <path
                    d={sectorPath(RADIUS, start, end)}
                    fill="var(--surface-inset, #f5f5f4)"
                    stroke="white"
                    strokeWidth="1.5"
                  />
                  {scoreRatio > 0 && (
                    <path
                      d={sectorPath(RADIUS * scoreRatio, start, end)}
                      fill={getColor(index)}
                      stroke="white"
                      strokeWidth="1.5"
                      className="transition-opacity"
                      opacity={isActive ? 1 : 0.82}
                    />
                  )}
                  <path
                    d={sectorPath(RADIUS, start, end)}
                    fill="transparent"
                    stroke={isActive ? getColor(index) : "transparent"}
                    strokeWidth={isActive ? 2 : 0}
                    className="focus-visible:stroke-neutral-900"
                  />
                  <title>{label}</title>
                </g>
              );
            })}
            <circle cx={CENTER} cy={CENTER} r="25" fill="white" aria-hidden="true" />
            <text
              x={CENTER}
              y={CENTER - 2}
              textAnchor="middle"
              className="fill-neutral-500 text-[9px] font-medium"
            >
              {items.length} scores
            </text>
            <text
              x={CENTER}
              y={CENTER + 10}
              textAnchor="middle"
              className="fill-neutral-400 text-[7px]"
            >
              independent
            </text>
          </svg>
        </div>

        <div className="w-full min-w-0">
          <div
            className="mx-auto mb-3 min-h-[56px] max-w-2xl rounded-xl bg-neutral-50 px-4 py-2.5 text-center"
            aria-live="polite"
            aria-atomic="true"
          >
            {activeItem ? (
              <>
                <div className="text-xs font-semibold leading-snug text-neutral-900">
                  {activeItem.label.replace(/\s*\([^)]*\)\s*$/, "")}
                </div>
                <div className="mt-0.5 text-xs text-neutral-500 tabular-nums">
                  {formatNumber(activeItem.value, activeItem.decimalPlaces)} {activeItem.unit}{" "}
                  <span className="text-neutral-300">/</span>{" "}
                  {formatNumber(activeItem.max, activeItem.decimalPlaces)} {activeItem.unit}
                </div>
              </>
            ) : (
              <div className="text-xs text-neutral-500">No benchmark scores available</div>
            )}
          </div>

          <div
            className="mx-auto grid max-w-5xl grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-3"
            aria-label="Benchmark score legend"
          >
            {items.map((item, index) => (
              <button
                key={`${item.label}-${index}-legend`}
                type="button"
                onMouseEnter={() => setActiveIndex(index)}
                onFocus={() => setActiveIndex(index)}
                onClick={() => setActiveIndex(index)}
                aria-label={`${item.label.replace(/\s*\([^)]*\)\s*$/, "")}: ${formatNumber(item.value, item.decimalPlaces)} ${item.unit} out of ${formatNumber(item.max, item.decimalPlaces)} ${item.unit}`}
                className={`flex min-w-0 items-center gap-1.5 rounded-md px-1 py-1 text-left text-[10px] leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/30 ${selectedIndex === index ? "bg-neutral-100 text-neutral-900" : "text-neutral-600 hover:bg-neutral-50"}`}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: getColor(index) }}
                  aria-hidden="true"
                />
                <span
                  className="min-w-0 truncate"
                  title={item.label.replace(/\s*\([^)]*\)\s*$/, "")}
                >
                  {item.label.replace(/\s*\([^)]*\)\s*$/, "")}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};

export default BenchmarkScoreChart;
