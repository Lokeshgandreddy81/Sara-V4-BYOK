import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Info } from "lucide-react";
import {
  CODING_AGENT_TOKEN_USAGE_MODELS,
  DEFAULT_CODING_AGENT_TOKEN_USAGE_MODEL_IDS,
  filterCodingAgentTokenUsageModels,
} from "../data/codingAgentTokenUsage";
import { ModelsFilterControl } from "../ui/ChartCardControls";
import { computeResponsiveBarChartLayout } from "../ui/chartModelLabelLayout";
import { useChartContainerWidth } from "../ui/useChartContainerWidth";
import { getBenchmarkChartColor } from "../ui/creatorBranding";
import { pageRect } from "../../../../app/theme/pageZoom";
const MAX_TOTAL_TOKENS_M = 30;
const TOKEN_USAGE_PAGE_SIZE = 8;
const TOKEN_USAGE_MIN_SLOT_WIDTH = 112;

const formatM = (value: number): string => {
  if (value < 1) return `${Math.round(value * 1000)}k`;
  const rounded = value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
  return `${rounded}M`;
};

// ── Chart geometry ──
const SVG_HEIGHT = 320;
const BASELINE_Y = 198;
const MAX_BAR_HEIGHT = 145;

export const TokenUsageChartCard: React.FC = () => {
  const [selectedModelIds, setSelectedModelIds] = useState<string[]>(() => [
    ...DEFAULT_CODING_AGENT_TOKEN_USAGE_MODEL_IDS,
  ]);
  const [hoveredModel, setHoveredModel] = useState<
    (typeof CODING_AGENT_TOKEN_USAGE_MODELS)[number] | null
  >(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);
  const [page, setPage] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<HTMLDivElement>(null);
  const chartWidth = useChartContainerWidth(chartRef);
  const { pageSize, svgWidth: SVG_TOTAL_WIDTH } = computeResponsiveBarChartLayout(
    chartWidth,
    TOKEN_USAGE_PAGE_SIZE,
    TOKEN_USAGE_MIN_SLOT_WIDTH
  );

  const chartModels = useMemo(
    () => filterCodingAgentTokenUsageModels(CODING_AGENT_TOKEN_USAGE_MODELS, selectedModelIds),
    [selectedModelIds]
  );
  const pageCount = Math.max(1, Math.ceil(chartModels.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pageModels = chartModels.slice(safePage * pageSize, (safePage + 1) * pageSize);

  useEffect(() => setPage(0), [selectedModelIds]);

  const effectiveMaxTokens = useMemo(() => {
    const maxObserved = Math.max(...chartModels.map((model) => model.totalTokens), 0.1);
    return Math.max(MAX_TOTAL_TOKENS_M, Math.ceil(maxObserved / 5) * 5);
  }, [chartModels]);

  const slotWidth = SVG_TOTAL_WIDTH / Math.max(1, pageModels.length);
  const barWidth = Math.min(46, Math.max(28, slotWidth - 28));

  return (
    <div className="w-full max-w-[1560px] mx-auto font-sans">
      <div ref={containerRef} className="w-full bg-white relative select-none">
        <div className="p-6 sm:p-10 lg:p-12">
          {/* ── Title, Subtitle & Action Controls Row ── */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5 mb-8">
            <div className="flex flex-col max-w-2xl">
              <h3 className="font-serif text-[26px] sm:text-[28px] font-normal text-neutral-900 tracking-tight leading-tight">
                Token Usage per Task
              </h3>
              <p className="text-[12.5px] text-neutral-500 mt-1 leading-normal">
                Artificial Analysis mean total tokens per evaluated task
              </p>
            </div>

            <div className="flex flex-col items-end gap-2.5 shrink-0 self-start sm:self-auto">
              <ModelsFilterControl
                models={CODING_AGENT_TOKEN_USAGE_MODELS}
                selectedIds={selectedModelIds}
                onChangeSelection={setSelectedModelIds}
                defaultIds={DEFAULT_CODING_AGENT_TOKEN_USAGE_MODEL_IDS}
                swatchColorFor={(model) => model.modelColor}
              />
            </div>
          </div>

          {/* ── Chart ── */}
          <div ref={chartRef} className="w-full">
            {chartModels.length === 0 ? (
              <div className="flex items-center justify-center h-[320px]">
                <p className="text-[13px] text-neutral-500">
                  {selectedModelIds.length === 0
                    ? "No models selected."
                    : "No token measurements are available for the selected models."}
                </p>
              </div>
            ) : (
              <div className="w-full">
                <svg
                  role="img"
                  aria-labelledby="coding-agent-token-chart-title coding-agent-token-chart-description"
                  viewBox={`0 0 ${SVG_TOTAL_WIDTH} ${SVG_HEIGHT}`}
                  className="block w-full overflow-visible select-none"
                  style={{ height: SVG_HEIGHT, width: SVG_TOTAL_WIDTH }}
                  preserveAspectRatio="none"
                >
                  <title id="coding-agent-token-chart-title">Mean tokens per coding task</title>
                  <desc id="coding-agent-token-chart-description">
                    Bar chart comparing the mean total tokens per task for selected coding-agent
                    configurations. Exact values are available in the data table after the chart.
                  </desc>
                  <line
                    x1={0}
                    x2={SVG_TOTAL_WIDTH}
                    y1={BASELINE_Y}
                    y2={BASELINE_Y}
                    stroke="var(--border-weak, #E5E5E5)"
                    strokeWidth={1}
                  />

                  {pageModels.map((model, index) => {
                    const cx = index * slotWidth + slotWidth / 2;
                    const bx = cx - barWidth / 2;

                    const totalHeight = (model.totalTokens / effectiveMaxTokens) * MAX_BAR_HEIGHT;
                    const topY = BASELINE_Y - totalHeight;

                    return (
                      <g key={model.id}>
                        <rect
                          x={bx}
                          y={topY}
                          width={barWidth}
                          height={totalHeight}
                          rx={2.5}
                          fill={getBenchmarkChartColor(model.modelColor)}
                        />

                        <text
                          x={cx}
                          y={
                            totalHeight >= 20 ? topY + Math.min(20, totalHeight / 2 + 4) : topY - 7
                          }
                          textAnchor="middle"
                          fill={totalHeight >= 20 ? "#FFFFFF" : "#404040"}
                          fontSize={11.5}
                          fontWeight={600}
                          className="select-none font-sans tabular-nums pointer-events-none"
                        >
                          {formatM(model.totalTokens)}
                        </text>

                        {/* ── Labels below Baseline ── */}

                        {/* Line 1: Agent Name */}
                        <text
                          x={cx}
                          y={BASELINE_Y + 19}
                          textAnchor="middle"
                          fill="var(--text-strong, #0F172A)"
                          fontSize={11.5}
                          fontWeight={600}
                          className="select-none font-sans pointer-events-none"
                        >
                          {model.agentName}
                        </text>

                        {/* Line 2: Model Name line 1 */}
                        <text
                          x={cx}
                          y={BASELINE_Y + 34}
                          textAnchor="middle"
                          fill="var(--text-weak, #334155)"
                          fontSize={11}
                          fontWeight={500}
                          className="select-none font-sans pointer-events-none"
                        >
                          {model.modelLines[0] || ""}
                        </text>

                        {/* Line 3: Model Name line 2 */}
                        {model.modelLines[1] && (
                          <text
                            x={cx}
                            y={BASELINE_Y + 48}
                            textAnchor="middle"
                            fill="var(--text-muted, #64748B)"
                            fontSize={10.5}
                            fontWeight={400}
                            className="select-none font-sans pointer-events-none"
                          >
                            {model.modelLines[1]}
                          </text>
                        )}

                        {/* Line 4: Model Name line 3 */}
                        {model.modelLines[2] && (
                          <text
                            x={cx}
                            y={BASELINE_Y + 62}
                            textAnchor="middle"
                            fill="var(--text-muted, #94A3B8)"
                            fontSize={10}
                            fontWeight={400}
                            className="select-none font-sans pointer-events-none"
                          >
                            {model.modelLines[2]}
                          </text>
                        )}

                        {/* Provider */}
                        {model.providerDisplay && (
                          <text
                            x={cx}
                            y={BASELINE_Y + 34 + 14 * model.modelLines.length}
                            textAnchor="middle"
                            fill="var(--text-muted, #94A3B8)"
                            fontSize={10}
                            fontWeight={400}
                            className="select-none font-sans pointer-events-none"
                          >
                            {model.providerDisplay}
                          </text>
                        )}

                        {/* Full column invisible hover hit area */}
                        <rect
                          x={index * slotWidth}
                          y={0}
                          width={slotWidth}
                          height={SVG_HEIGHT}
                          fill="transparent"
                          className="cursor-pointer"
                          onMouseEnter={(e) => {
                            const rect = containerRef.current && pageRect(containerRef.current);
                            const clientRect = pageRect(e.currentTarget);
                            if (rect) {
                              setTooltipPos({
                                x: clientRect.left - rect.left + clientRect.width / 2,
                                y: clientRect.top - rect.top + topY,
                              });
                            }
                            setHoveredModel(model);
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

                {pageCount > 1 && (
                  <div className="mt-5 flex items-center justify-end gap-2 text-sm text-neutral-600">
                    <button
                      type="button"
                      aria-label="Previous Token Usage results"
                      disabled={safePage === 0}
                      onClick={() => setPage(safePage - 1)}
                      className="p-1.5 text-neutral-700 transition-colors hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <span className="tabular-nums">
                      {safePage + 1} / {pageCount}
                    </span>
                    <button
                      type="button"
                      aria-label="Next Token Usage results"
                      disabled={safePage >= pageCount - 1}
                      onClick={() => setPage(safePage + 1)}
                      className="p-1.5 text-neutral-700 transition-colors hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                )}

                {/* Tables ignore width: 1px and grow to fit their content, so the visually
                    hidden box goes on a wrapper that clips; on the table itself it widens the card. */}
                <div className="sr-only top-0 left-0">
                  <table>
                    <caption>
                      Mean total tokens per task for the selected coding-agent configurations
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Agent</th>
                        <th scope="col">Configuration</th>
                        <th scope="col">Mean total tokens per task</th>
                      </tr>
                    </thead>
                    <tbody>
                      {chartModels.map((model) => (
                        <tr key={model.id}>
                          <th scope="row">{model.agentName}</th>
                          <td>{model.name}</td>
                          <td>{Math.round(model.totalTokens * 1_000_000)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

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
                      <div className="flex items-center justify-between">
                        <span className="text-neutral-500">Total Tokens:</span>
                        <span className="font-bold text-neutral-900 font-mono tabular-nums text-sm">
                          {formatM(hoveredModel.totalTokens)}
                        </span>
                      </div>
                      <span className="text-[10.5px] text-neutral-400">
                        Artificial Analysis · mean per task
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ── Source and methodology ── */}
          <div className="mt-6">
            <div className="flex items-start gap-2 py-3 text-[12.5px] text-neutral-500 leading-normal">
              <Info size={14} className="text-neutral-400 mt-0.5 shrink-0" />
              <span>
                Published total tokens per task; input and output splits are not available.{" "}
                <a
                  href="https://artificialanalysis.ai/agents/coding-agents"
                  target="_blank"
                  rel="noreferrer"
                  className="underline underline-offset-2 hover:text-neutral-700"
                >
                  Source
                </a>
                .
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
