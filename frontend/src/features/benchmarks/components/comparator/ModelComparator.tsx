import React, { useState, useMemo, useEffect, useRef } from "react";
import { Plus, X, Zap, Clock, Check, Copy, Trophy, ChevronDown, Search } from "lucide-react";
import { AIModelBenchmark } from "../types";
import { CreatorLogo } from "../ui/CreatorLogo";
import { getCreatorColor } from "../ui/creatorBranding";
import { CAPABILITY_INDEXES } from "../data/capabilityIndexes";
import { ComparisonTradeoffChart } from "./ComparisonTradeoffChart";
import { EvaluationComparisonSection } from "./EvaluationComparisonSection";
import { WorkloadCostEstimator } from "./WorkloadCostEstimator";

export interface ModelComparatorProps {
  models: AIModelBenchmark[];
  initialModelIds?: string[];
  onCompareChange?: (modelIds: string[]) => void;
  hideTitle?: boolean;
}

// Colors for up to 5 comparison slots
const SLOT_LABELS = ["A", "B", "C", "D", "E"] as const;
type SlotKey = (typeof SLOT_LABELS)[number];

const normalizeModelName = (name: string) => name.replace(/\s+/g, " ").trim().toLowerCase();

const capabilityScoreByModel = new Map(
  CAPABILITY_INDEXES.map((index) => [
    index.id,
    new Map(
      index.models.map((model) => [
        `${model.creator}:${normalizeModelName(model.name)}`,
        model.value,
      ])
    ),
  ])
);

/**
 * Format context window or output capacity into human readable tokens (200K, 1M, etc.)
 */
function formatContextTokens(tokens: number): string {
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M tokens`;
  }
  return `${Math.round(tokens / 1_000)}K tokens`;
}

function formatReasoningType(type?: string, isReasoning?: boolean): string {
  if (!isReasoning) return "Standard (Direct)";
  if (type === "extended-thinking") return "Extended CoT (Thinking)";
  if (type === "hybrid") return "Hybrid Reasoning";
  if (type === "test-time-compute") return "Test-Time Compute";
  return "Reasoning Model";
}

function formatModalities(modalities?: string[]): string {
  if (!modalities || modalities.length === 0) return "Text";
  return modalities.map((m) => m.charAt(0).toUpperCase() + m.slice(1)).join(", ");
}

interface ComparisonPreset {
  id: string;
  label: string;
  description: string;
  modelIds: string[];
}

const COMPARISON_PRESETS: ComparisonPreset[] = [
  {
    id: "frontier-flagships",
    label: "Current Frontier Leaders",
    description: "Claude Fable 5.2 Max vs GPT-6.3 Astra Max vs Gemini 4 Neon Xhigh",
    modelIds: ["claude-fable-5-2-max-with-fallback", "gpt-6-3-astra-max", "gemini-4-neon-xhigh"],
  },
  {
    id: "fable-max-vs-xhigh",
    label: "Fable 5.2 Max vs Xhigh",
    description: "Intelligence Index scores 65 vs 62 across reasoning effort levels",
    modelIds: ["claude-fable-5-2-max-with-fallback", "claude-fable-5-2-fast"],
  },
  {
    id: "gpt-6-2-effort-levels",
    label: "GPT-6.2 Astra vs Sol",
    description: "Compare max-effort Intelligence Index scores, response speed, and task time",
    modelIds: ["gpt-6-2-astra-max", "gpt-6-2-sol-max"],
  },
  {
    id: "cyber-coding-titans",
    label: "Cyber & Coding Titans",
    description: "Claude Mythos 5.2 vs Claude Fable 5.2 vs Gemini 4 Carbon",
    modelIds: [
      "claude-mythos-5-2-cyber",
      "claude-fable-5-2-max-with-fallback",
      "gemini-4-carbon-high",
    ],
  },
  {
    id: "open-weights-leaders",
    label: "Open Weights Leaders",
    description: "Muse Wonder Full vs Kimi K3.1 Pro vs DeepSeek V4 Pro",
    modelIds: ["muse-wonder-full-max", "kimi-k3-1-pro", "deepseek-v4-pro-0813-max"],
  },
  {
    id: "speed-champions",
    label: "Speed Champions",
    description: "High-throughput models with sub-second TTFT streaming",
    modelIds: ["claude-fable-5-2-fast", "muse-wonder-full-max", "gemini-3-8-flash-medium"],
  },
];

export const ModelComparator: React.FC<ModelComparatorProps> = ({
  models,
  initialModelIds,
  onCompareChange,
  hideTitle = false,
}) => {
  // Determine smart initial selections
  const defaultModelA = useMemo(() => {
    if (initialModelIds?.[0]) {
      const found = models.find((m) => m.id === initialModelIds[0]);
      if (found) return found;
    }
    // Default to Claude Fable 5.2, Gemini 4 Neon, or highest intelligence model
    return (
      models.find((m) => m.id === "claude-fable-5-2-max-with-fallback") ||
      models.find((m) => m.id === "gemini-4-neon-xhigh") ||
      models.find((m) => m.id === "claude-opus-5-5-max-with-fallback") ||
      models[0]
    );
  }, [models, initialModelIds]);

  const defaultModelB = useMemo(() => {
    if (initialModelIds?.[1]) {
      const found = models.find((m) => m.id === initialModelIds[1]);
      if (found) return found;
    }
    // Default to Gemini 4 Neon, GPT-6.2 Astra, or Claude Fable 5.2 Xhigh
    return (
      models.find((m) => m.id === "gemini-4-neon-xhigh") ||
      models.find((m) => m.id === "gpt-6-2-astra-max") ||
      models.find((m) => m.id === "gemini-4-carbon-high") ||
      models.find((m) => m.id === "claude-fable-5-2-fast") ||
      models[1] ||
      models[0]
    );
  }, [models, initialModelIds]);

  // Array-based model state: [Model A, Model B, Model C, ...]
  const [selectedModels, setSelectedModels] = useState<AIModelBenchmark[]>(() => {
    const list: AIModelBenchmark[] = [];
    const seenIds = new Set<string>();

    if (initialModelIds && initialModelIds.length >= 2) {
      for (const id of initialModelIds.slice(0, 5)) {
        const found = models.find((m) => m.id === id);
        if (found && !seenIds.has(found.id)) {
          list.push(found);
          seenIds.add(found.id);
        }
      }
    }

    if (list.length < 2) {
      for (const fallback of [defaultModelA, defaultModelB, ...models]) {
        if (list.length >= 2) break;
        if (fallback && !seenIds.has(fallback.id)) {
          list.push(fallback);
          seenIds.add(fallback.id);
        }
      }
    }
    return list;
  });

  // Track previous notified IDs to avoid redundant callbacks to parent
  const prevNotifiedIdsRef = useRef<string>("");

  useEffect(() => {
    const currentKey = selectedModels.map((m) => m.id).join(",");
    if (currentKey !== prevNotifiedIdsRef.current) {
      prevNotifiedIdsRef.current = currentKey;
      onCompareChange?.(selectedModels.map((m) => m.id));
    }
  }, [selectedModels, onCompareChange]);

  // Synchronize when incoming initialModelIds changes externally
  const incomingIdsKey = initialModelIds?.slice(0, 5).join(",") ?? "";
  const prevIncomingIdsKeyRef = useRef<string>(incomingIdsKey);

  useEffect(() => {
    if (!initialModelIds || initialModelIds.length < 2) return;
    const currentKey = selectedModels.map((m) => m.id).join(",");
    if (incomingIdsKey === currentKey) {
      prevIncomingIdsKeyRef.current = incomingIdsKey;
      return;
    }
    if (incomingIdsKey === prevIncomingIdsKeyRef.current) {
      return;
    }
    prevIncomingIdsKeyRef.current = incomingIdsKey;

    const next: AIModelBenchmark[] = [];
    const seenIds = new Set<string>();
    for (const id of initialModelIds.slice(0, 5)) {
      const found = models.find((model) => model.id === id);
      if (found && !seenIds.has(found.id)) {
        next.push(found);
        seenIds.add(found.id);
      }
    }
    if (next.length >= 2) {
      setSelectedModels(next);
    }
  }, [incomingIdsKey, initialModelIds, models, selectedModels]);

  const [copied, setCopied] = useState(false);

  const handleCopyLink = () => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", "compare");
      url.searchParams.set("models", selectedModels.map((m) => m.id).join(","));
      navigator.clipboard.writeText(url.toString());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback
    }
  };

  const MAX_MODELS = 5;
  const canAddModel = selectedModels.length < MAX_MODELS;

  // Remove any model as long as at least 2 models remain
  const removeModel = (idx: number) => {
    setSelectedModels((prev) => {
      if (prev.length <= 2) return prev;
      return prev.filter((_, i) => i !== idx);
    });
  };

  // Update model at index
  const updateModel = (idx: number, model: AIModelBenchmark) => {
    setSelectedModels((prev) => prev.map((m, i) => (i === idx ? model : m)));
  };

  const openReplacePicker = (targetIdx: number) => {
    setPickerTargetOriginalIdx(targetIdx);
    setPickerAddMode(false);
    setPickerSearchQuery("");
    setIsPickerOpen(true);
  };

  const openAddPicker = () => {
    setPickerTargetOriginalIdx(null);
    setPickerAddMode(true);
    setPickerSearchQuery("");
    setIsPickerOpen(true);
  };

  const closePicker = () => {
    setIsPickerOpen(false);
  };

  const handlePickerSelect = (m: AIModelBenchmark) => {
    if (pickerAddMode) {
      if (selectedModels.some((s) => s.id === m.id)) return;
      if (!canAddModel) return;
      setSelectedModels((prev) => [...prev, m]);
      setIsPickerOpen(false);
    } else if (pickerTargetOriginalIdx !== null) {
      updateModel(pickerTargetOriginalIdx, m);
      setIsPickerOpen(false);
    }
  };

  // Model Picker Modal states
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [pickerTargetOriginalIdx, setPickerTargetOriginalIdx] = useState<number | null>(null);
  const [pickerAddMode, setPickerAddMode] = useState(false);
  const [pickerSearchQuery, setPickerSearchQuery] = useState("");
  const [pickerSort, setPickerSort] = useState<"index" | "price" | "speed">("index");
  const [isSortOpen, setIsSortOpen] = useState(false);

  useEffect(() => {
    if (!isPickerOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setIsPickerOpen(false);
        setIsSortOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isPickerOpen]);

  // Keep every selected model paired with its matrix slot for rendering and winner checks.
  const activeModels = useMemo(() => {
    return selectedModels.map((model, i) => ({
      slot: SLOT_LABELS[i] as SlotKey,
      model,
    }));
  }, [selectedModels]);

  // Filtered + sorted models for picker modal
  const filteredPickerModels = useMemo(() => {
    const q = pickerSearchQuery.trim().toLowerCase();
    const list = q
      ? models.filter(
          (m) =>
            m.name.toLowerCase().includes(q) ||
            m.creatorDisplayName.toLowerCase().includes(q) ||
            m.id.toLowerCase().includes(q)
        )
      : [...models];
    if (pickerSort === "index")
      list.sort(
        (a, b) => (b.quality.intelligenceIndex ?? -1) - (a.quality.intelligenceIndex ?? -1)
      );
    else if (pickerSort === "price")
      list.sort((a, b) => {
        if (a.pricingAvailable === false) return b.pricingAvailable === false ? 0 : 1;
        if (b.pricingAvailable === false) return -1;
        return a.pricing.blendedPricePer1M - b.pricing.blendedPricePer1M;
      });
    else if (pickerSort === "speed")
      list.sort((a, b) => {
        const speedA = a.performance.outputSpeedTokensPerSec?.median;
        const speedB = b.performance.outputSpeedTokensPerSec?.median;
        if ((speedA == null) !== (speedB == null)) return speedA == null ? 1 : -1;
        return (speedB ?? 0) - (speedA ?? 0);
      });
    return list;
  }, [models, pickerSearchQuery, pickerSort]);

  const applyPreset = (preset: ComparisonPreset) => {
    const next: AIModelBenchmark[] = [];
    const seen = new Set<string>();
    for (const id of preset.modelIds) {
      const found = models.find((m) => m.id === id);
      if (found && !seen.has(found.id)) {
        next.push(found);
        seen.add(found.id);
      }
    }
    if (next.length >= 2) {
      setSelectedModels(next);
    }
  };

  const activePresetId = useMemo(() => {
    const currentIds = selectedModels.map((m) => m.id);
    const match = COMPARISON_PRESETS.find(
      (p) =>
        p.modelIds.length === currentIds.length && p.modelIds.every((id, i) => id === currentIds[i])
    );
    return match ? match.id : null;
  }, [selectedModels]);

  // Winner comparison calculation helper
  const calculateWinner = (
    values: { slot: SlotKey; val: number | null | undefined }[],
    direction: "higher" | "lower"
  ) => {
    const sortedValues = values
      .filter(
        (value): value is { slot: SlotKey; val: number } =>
          value.val != null && !Number.isNaN(value.val) && Number.isFinite(value.val)
      )
      .sort((a, b) => (direction === "higher" ? b.val - a.val : a.val - b.val));

    const winner = sortedValues[0];
    const runnerUp = sortedValues[1];
    if (!winner) {
      return { winnerSlot: undefined, winnerVal: 0, deltaLabel: "", isTie: true };
    }
    if (!runnerUp) {
      return { winnerSlot: winner.slot, winnerVal: winner.val, deltaLabel: "", isTie: false };
    }

    let deltaLabel = "";
    if (runnerUp.val !== 0) {
      if (direction === "higher") {
        const pct = ((winner.val - runnerUp.val) / runnerUp.val) * 100;
        deltaLabel = `+${pct.toFixed(1)}%`;
      } else {
        const pct = ((runnerUp.val - winner.val) / runnerUp.val) * 100;
        deltaLabel = `-${pct.toFixed(1)}%`;
      }
    }

    return {
      winnerSlot: winner.slot,
      winnerVal: winner.val,
      deltaLabel,
      isTie: Math.abs(winner.val - runnerUp.val) < 0.001,
    };
  };

  return (
    <div className="w-full bg-[var(--surface-base,#ffffff)] flex flex-col font-sans select-none overflow-x-hidden min-w-0">
      {/* ========================================================
          1. MODEL SELECTION DOCK (senior UIUX redesign)
          ======================================================== */}
      <div className="w-full px-4 pb-6 pt-5 sm:px-6 sm:pb-7 sm:pt-7">
        <div className="mx-auto max-w-6xl space-y-6">
          {/* Header */}
          <div
            className={`flex flex-col sm:flex-row sm:items-center gap-4 ${
              hideTitle ? "justify-end" : "justify-between"
            }`}
          >
            {!hideTitle && (
              <div className="flex-1">
                <h2 className="font-serif text-[26px] font-normal leading-tight tracking-tight text-neutral-950 sm:text-[32px]">
                  Model Comparator
                </h2>
              </div>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex h-8 items-center gap-1.5 px-3 rounded-full bg-[var(--surface-inset,#f2f2f2)] hover:bg-[var(--surface-raised,#e5e5e5)] text-[var(--text-strong,#161616)] text-[11px] font-medium transition-colors cursor-pointer border-0"
              >
                {copied ? <Check size={12} className="text-emerald-700" /> : <Copy size={12} />}
                <span>{copied ? "Link copied" : "Copy link"}</span>
              </button>
              {selectedModels.length > 2 && (
                <button
                  type="button"
                  onClick={() => setSelectedModels((prev) => prev.slice(0, 2))}
                  className="h-8 px-3 rounded-full bg-[var(--surface-inset,#f2f2f2)] hover:bg-[var(--surface-raised,#e5e5e5)] text-[var(--text-strong,#161616)] text-[11px] font-medium transition-colors cursor-pointer border-0"
                  title="Keep only the first two models"
                >
                  Clear extras
                </button>
              )}
              {canAddModel && (
                <button
                  type="button"
                  onClick={openAddPicker}
                  className="h-8 px-4 rounded-full bg-[var(--text-strong,#161616)] hover:opacity-90 text-[var(--surface-base,#ffffff)] text-[11px] font-medium transition-opacity cursor-pointer border-0"
                >
                  Add model
                </button>
              )}
            </div>
          </div>
          <div className="flex flex-col items-center gap-2.5">
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              <span className="mr-0.5 text-[11px] font-medium text-neutral-600">Featured:</span>
              {COMPARISON_PRESETS.map((preset) => {
                const isActive = activePresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    title={preset.description}
                    className={`h-7 px-3.5 rounded-full text-[11px] font-medium transition-all cursor-pointer border-0 ${
                      isActive
                        ? "bg-[var(--text-strong,#161616)] text-[var(--surface-base,#ffffff)] shadow-xs"
                        : "bg-[var(--surface-inset,#f2f2f2)] hover:bg-[var(--surface-raised,#e5e5e5)] text-[var(--text-weak,#5c5c5c)]"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Primary models: grid layout perfectly matching comparison columns */}
          <div className="w-full overflow-x-auto no-scrollbar pb-2">
            <div
              className="grid gap-3 sm:gap-4 max-w-4xl mx-auto mt-3 sm:mt-4"
              style={{
                gridTemplateColumns: `repeat(auto-fit, minmax(${selectedModels.length > 2 ? "150px" : "165px"}, 1fr))`,
              }}
            >
              {activeModels.map(({ model, slot }, idx) => {
                const canRemove = selectedModels.length > 2;
                return (
                  <div
                    key={`${slot}-${model.id}`}
                    className="group relative flex min-h-[188px] flex-col items-center justify-center gap-2.5 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] p-4 text-center transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] select-none"
                  >
                    <CreatorLogo creator={model.creator} size={40} />
                    <span className="absolute left-3 top-3 inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[var(--surface-inset,#f2f2f2)] px-2 text-[10px] font-semibold text-[var(--text-weak,#5c5c5c)] tabular-nums">
                      {slot}
                    </span>

                    {canRemove && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeModel(idx);
                        }}
                        aria-label={`Remove ${model.name} from comparison`}
                        className="absolute top-2.5 right-2.5 w-6 h-6 rounded-none flex items-center justify-center text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200/80 transition-colors cursor-pointer opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100 focus-visible:opacity-100 border-0"
                        title="Remove this model"
                      >
                        <X size={12} />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openReplacePicker(idx)}
                      className="w-full text-center cursor-pointer relative border-0"
                      title="Click to change model"
                    >
                      <div className="font-semibold text-neutral-900 hover:text-neutral-600 transition-colors text-[14px] leading-tight">
                        {model.name}
                      </div>
                      <div className="text-[10.5px] text-neutral-600 flex flex-col items-center gap-0.5 mt-2 tabular-nums">
                        <span className="font-medium text-neutral-700">
                          Idx {model.quality.intelligenceIndex?.toFixed(1) ?? "—"}
                        </span>
                        <span>
                          {model.pricingAvailable === false
                            ? "Pricing unavailable"
                            : `$${model.pricing.blendedPricePer1M.toFixed(2)}/1M`}
                        </span>
                        <span>
                          {model.performance.outputSpeedTokensPerSec
                            ? `${Math.round(model.performance.outputSpeedTokensPerSec.median)} t/s`
                            : "Speed unavailable"}
                        </span>
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Model Picker Modal */}
      {isPickerOpen && (
        <>
          <div
            className="fixed inset-0 z-[60] bg-neutral-950/40 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={closePicker}
          />
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 pointer-events-none">
            <div
              role="dialog"
              aria-modal="true"
              aria-label={pickerAddMode ? "Add a model to compare" : "Change model"}
              data-benchmark-modal="open"
              className="pointer-events-auto w-[94vw] sm:w-[80vw] md:w-[70vw] h-auto max-w-[720px] max-h-[85vh] rounded-none border border-[var(--border-weak,transparent)] bg-[var(--surface-base,#ffffff)] shadow-[0_30px_90px_-20px_rgba(0,0,0,0.3)] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal header */}
              <div className="relative px-6 py-4 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] text-center">
                <h3 className="text-base font-medium text-neutral-900 tracking-tight">
                  {pickerAddMode ? "Add a model to compare" : "Change model"}
                </h3>
                <p className="text-[11px] text-neutral-600 mt-0.5">
                  {pickerAddMode
                    ? `Select an unused model (${selectedModels.length}/${MAX_MODELS} used)`
                    : "Pick a replacement for the selected slot"}
                </p>
                <button
                  type="button"
                  onClick={closePicker}
                  aria-label="Close model picker"
                  title="Close"
                  className="absolute right-4 top-1/2 -translate-y-1/2 w-8 h-8 rounded-none flex items-center justify-center text-neutral-600 hover:text-neutral-800 hover:bg-neutral-100 transition-colors cursor-pointer border-0"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Search + sort */}
              <div className="px-6 py-3 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] flex items-center gap-2.5">
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsSortOpen((v) => !v)}
                    className="h-8 px-3 text-[11px] font-medium rounded-none bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] border-0 cursor-pointer outline-none flex items-center justify-center gap-1.5 hover:bg-[var(--surface-raised,#e5e5e5)] transition-colors"
                  >
                    {pickerSort === "index"
                      ? "Intelligence"
                      : pickerSort === "price"
                        ? "Price"
                        : "Speed"}
                    <ChevronDown size={12} strokeWidth={1.75} />
                  </button>
                  {isSortOpen && (
                    <>
                      <div className="fixed inset-0 z-[61]" onClick={() => setIsSortOpen(false)} />
                      <div className="absolute left-0 top-full mt-1.5 z-[62] min-w-[120px] rounded-none border border-[var(--border-weak,transparent)] bg-[var(--surface-base,#ffffff)] shadow-[0_14px_36px_rgba(15,23,42,0.12)] overflow-hidden p-1">
                        {(["index", "price", "speed"] as const).map((key) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => {
                              setPickerSort(key);
                              setIsSortOpen(false);
                            }}
                            className={`w-full text-left px-3 py-1.5 rounded-none text-[11px] font-medium cursor-pointer transition-colors border-0 ${
                              pickerSort === key
                                ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)]"
                                : "text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)]"
                            }`}
                          >
                            {key === "index" ? "Intelligence" : key === "price" ? "Price" : "Speed"}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
                <div className="relative flex-1">
                  <Search
                    size={13}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-600 pointer-events-none"
                  />
                  <input
                    type="text"
                    value={pickerSearchQuery}
                    onChange={(e) => setPickerSearchQuery(e.target.value)}
                    placeholder="Search by name, creator, or id…"
                    autoFocus
                    className="w-full h-8 pl-8 pr-3 text-[11px] rounded-none bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] border-0 outline-none placeholder:text-[var(--text-muted,#808080)] transition-colors"
                  />
                </div>
                <span className="text-[11px] text-neutral-600 tabular-nums shrink-0 hidden sm:inline">
                  {filteredPickerModels.length} models
                </span>
              </div>

              {/* Model list */}
              <div className="max-h-[calc(85vh-140px)] overflow-y-auto p-4 sm:p-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {filteredPickerModels.map((m) => {
                    const isSelected = selectedModels.some((s) => s.id === m.id);
                    const disabled = pickerAddMode && (isSelected || !canAddModel);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        disabled={disabled && !isSelected}
                        onClick={() => {
                          if (pickerAddMode && isSelected) return;
                          handlePickerSelect(m);
                        }}
                        title={`${m.name} · ${m.creatorDisplayName}`}
                        className={`relative flex min-h-[148px] w-full flex-col items-center justify-center gap-1.5 p-3.5 rounded-none text-[10px] transition-colors border-0 cursor-pointer ${
                          isSelected
                            ? "bg-[var(--surface-inset,#e5e5e5)] text-[var(--text-strong,#161616)]"
                            : "bg-[var(--surface-raised,#fafafa)] hover:bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-weak,#5c5c5c)]"
                        } ${disabled && !isSelected ? "opacity-40 cursor-not-allowed" : ""}`}
                      >
                        <CreatorLogo creator={m.creator} size={20} />
                        <div className="w-full text-center min-w-0">
                          <div className="font-semibold text-neutral-900 text-[11px] leading-snug line-clamp-2 break-words">
                            {m.name}
                          </div>
                          <div className="text-[9px] text-neutral-600 truncate">
                            {m.creatorDisplayName}
                          </div>
                        </div>
                        <div className="flex flex-col items-center gap-0.5 tabular-nums text-[9.5px]">
                          <div className="font-semibold text-neutral-800">
                            {m.quality.intelligenceIndex?.toFixed(1) ?? "—"}{" "}
                            <span className="text-neutral-600 font-normal">Idx</span>
                          </div>
                          <div className="font-medium text-neutral-600">
                            {m.pricingAvailable === false
                              ? "Unavailable"
                              : `$${m.pricing.blendedPricePer1M.toFixed(2)} /1M`}
                          </div>
                          <div className="font-medium text-neutral-600">
                            {m.performance.outputSpeedTokensPerSec
                              ? Math.round(m.performance.outputSpeedTokensPerSec.median)
                              : "—"}{" "}
                            <span className="text-neutral-600 font-normal">t/s</span>
                          </div>
                        </div>
                        {isSelected && (
                          <span className="absolute top-2 right-2 w-5 h-5 rounded-none bg-neutral-900 text-white flex items-center justify-center border-0">
                            <Check size={11} />
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {filteredPickerModels.length === 0 && (
                    <div className="col-span-full py-12 text-center text-[11px] text-neutral-600">
                      No models match your search.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Radar section removed */}
      {/* ========================================================
          3. SIDE-BY-SIDE SPEC & PERFORMANCE COMPARISON MATRIX
          ======================================================== */}
      <div className="mx-auto w-full max-w-[1800px] space-y-8 p-4 sm:space-y-10 sm:p-6">
        {activeModels.length === 0 ? (
          <div className="mx-auto max-w-3xl rounded-2xl border border-neutral-200/80 bg-neutral-50/70 p-8 text-center">
            <h3 className="font-serif text-xl text-neutral-900">No models selected to compare</h3>
            <p className="mt-1.5 text-sm text-neutral-600">
              Pick a quick comparison preset below or click Add model above to get started.
            </p>
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3 text-left">
              {COMPARISON_PRESETS.slice(0, 3).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="rounded-xl border border-neutral-200 bg-white p-3.5 transition-colors hover:border-neutral-400 hover:bg-neutral-50 cursor-pointer"
                >
                  <div className="text-xs font-semibold text-neutral-900">{preset.label}</div>
                  <div className="mt-1 text-[11px] leading-snug text-neutral-500">
                    {preset.description}
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <ComparisonTradeoffChart models={activeModels} />
            <WorkloadCostEstimator models={selectedModels} />
          </>
        )}
        <div className="sticky top-0 z-20 -mx-4 sm:-mx-6 bg-white border-y border-neutral-200/80 shadow-[0_2px_8px_-2px_rgba(15,23,42,0.06)] px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-serif text-[20px] font-normal tracking-tight text-neutral-950 sm:text-[22px]">
            Detailed Benchmark & Specification Matrix
          </h3>
          {activeModels.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {activeModels.map(({ slot, model }) => (
                <span
                  key={slot}
                  className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200/80 bg-neutral-50 px-2.5 py-1 text-[11px] font-medium text-neutral-800"
                >
                  <CreatorLogo creator={model.creator} size={13} />
                  <span className="max-w-[140px] truncate">{model.name}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Matrix Container */}
        <div className="w-full overflow-x-auto no-scrollbar rounded-none space-y-8">
          {/* ====================================================
              GROUP 1: INTELLIGENCE & QUALITY BENCHMARKS
              ==================================================== */}
          <div
            className="rounded-none bg-[var(--surface-base,#ffffff)] overflow-hidden"
            style={
              {
                "--cols": activeModels.length + 1,
                "--models": activeModels.length,
                minWidth: `${Math.max(640, (activeModels.length + 1) * 150)}px`,
              } as React.CSSProperties
            }
          >
            {/* Table Header: Models & Slots */}
            <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] bg-[var(--surface-raised,#fafafa)] border-b border-[var(--border-weak,rgba(0,0,0,0.08))] text-[12px] font-bold text-[var(--text-strong,#161616)] p-3.5 items-center">
              <div className="text-neutral-800 uppercase tracking-wider text-xs font-bold">
                <span>Intelligence & Quality</span>
              </div>

              {activeModels.map(({ slot, model }) => (
                <div key={slot} className="flex items-center justify-center gap-2">
                  <span
                    className="max-w-full truncate rounded-full border border-transparent px-3 py-1 text-xs font-semibold text-white shadow-none"
                    style={{ backgroundColor: getCreatorColor(model.creator) }}
                    title={model.name}
                  >
                    {model.name}
                  </span>
                </div>
              ))}
            </div>

            <div className="divide-y divide-neutral-100">
              {/* Row: Sara Analysis Intelligence Index */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.quality.intelligenceIndex,
                  })),
                  "higher"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-slate-900 text-[13px]">
                      Intelligence Index
                      <div className="text-xs text-neutral-600 font-normal">
                        Sara Analysis composite (0-100)
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold text-[14px] ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>{model.quality.intelligenceIndex?.toFixed(1) ?? "—"}</span>
                          {isWinner && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-800 border border-blue-200/60">
                              <Trophy size={10} />
                              <span>{res.deltaLabel}</span>
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: Humanity's Last Exam (HLE) */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.quality.humanitiesLastExam,
                  })),
                  "higher"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-neutral-800 text-[13px]">
                      Humanity's Last Exam (HLE)
                      <div className="text-xs text-neutral-600 font-normal">
                        Multidisciplinary expert reasoning (%)
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>
                            {model.quality.humanitiesLastExam == null
                              ? "—"
                              : `${model.quality.humanitiesLastExam.toFixed(1)}%`}
                          </span>
                          {isWinner && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              {res.deltaLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: Chatbot Arena Elo */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.quality.chatbotArenaElo,
                  })),
                  "higher"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-neutral-800 text-[13px]">
                      Chatbot Arena Elo
                      <div className="text-xs text-neutral-600 font-normal">
                        LMSYS crowdsourced human preference Elo
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>
                            {model.quality.chatbotArenaElo == null
                              ? "—"
                              : Math.round(model.quality.chatbotArenaElo)}
                          </span>
                          {isWinner && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              {res.deltaLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: SWE-bench Verified */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.quality.sweBenchVerified,
                  })),
                  "higher"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-neutral-800 text-[13px]">
                      SWE-bench Verified
                      <div className="text-xs text-neutral-600 font-normal">
                        Real-world software engineering resolve (%)
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>
                            {model.quality.sweBenchVerified == null
                              ? "—"
                              : `${model.quality.sweBenchVerified.toFixed(1)}%`}
                          </span>
                          {isWinner && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              {res.deltaLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: Terminal-Bench 4.0 */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.quality.terminalBench40,
                  })),
                  "higher"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-neutral-800 text-[13px]">
                      Terminal-Bench 4.0
                      <div className="text-xs text-neutral-600 font-normal">
                        Agentic coding & CLI execution (%)
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>
                            {model.quality.terminalBench40 == null
                              ? "—"
                              : `${model.quality.terminalBench40.toFixed(1)}%`}
                          </span>
                          {isWinner && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              {res.deltaLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: Terminal-Bench 4.1 */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.quality.terminalBench41 ?? null,
                  })),
                  "higher"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-neutral-800 text-[13px]">
                      Terminal-Bench 4.1
                      <div className="text-xs text-neutral-600 font-normal">
                        Updated verifiers · agentic coding (%), v5.0.2
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      const score = model.quality.terminalBench41;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>{score == null ? "—" : `${score.toFixed(1)}%`}</span>
                          {isWinner && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              {res.deltaLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: GPQA Diamond */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.quality.gpqaDiamond,
                  })),
                  "higher"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-neutral-800 text-[13px]">
                      GPQA Diamond
                      <div className="text-xs text-neutral-600 font-normal">
                        Graduate-level QA without web (%)
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>
                            {model.quality.gpqaDiamond == null
                              ? "—"
                              : `${model.quality.gpqaDiamond.toFixed(1)}%`}
                          </span>
                          {isWinner && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              {res.deltaLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: MATH-500 */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.quality.math500,
                  })),
                  "higher"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-neutral-800 text-[13px]">
                      MATH-500
                      <div className="text-xs text-neutral-600 font-normal">
                        Competition mathematics accuracy (%)
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>
                            {model.quality.math500 == null
                              ? "—"
                              : `${model.quality.math500.toFixed(1)}%`}
                          </span>
                          {isWinner && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              {res.deltaLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: MMLU-Pro */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.quality.mmluPro,
                  })),
                  "higher"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-neutral-800 text-[13px]">
                      MMLU-Pro
                      <div className="text-xs text-neutral-600 font-normal">
                        Multi-task academic reasoning accuracy (%)
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>
                            {model.quality.mmluPro == null
                              ? "—"
                              : `${model.quality.mmluPro.toFixed(1)}%`}
                          </span>
                          {isWinner && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              {res.deltaLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>

          {/* ====================================================
              GROUP 2: CAPABILITY INDEXES
              ==================================================== */}
          <div
            className="rounded-none bg-[var(--surface-base,#ffffff)] overflow-hidden"
            style={
              {
                "--cols": activeModels.length + 1,
                "--models": activeModels.length,
                minWidth: `${Math.max(640, (activeModels.length + 1) * 150)}px`,
              } as React.CSSProperties
            }
          >
            <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] bg-[var(--surface-raised,#fafafa)] border-b border-[var(--border-weak,rgba(0,0,0,0.08))] text-[12px] font-bold text-[var(--text-strong,#161616)] p-3.5 items-center">
              <div className="text-neutral-800 uppercase tracking-wider text-xs font-bold">
                <span>Capability Indexes</span>
              </div>
              {activeModels.map(({ slot, model }) => (
                <div key={slot} className="flex items-center justify-center gap-2">
                  <span
                    className="max-w-full truncate rounded-full border border-transparent px-3 py-1 text-xs font-semibold text-white shadow-none"
                    style={{
                      backgroundColor: ["#171717", "#2563eb", "#0f9f83", "#cc785c", "#7568d8"][
                        SLOT_LABELS.indexOf(slot)
                      ],
                    }}
                    title={model.name}
                  >
                    {model.name}
                  </span>
                </div>
              ))}
            </div>
            <div className="divide-y divide-neutral-100">
              {CAPABILITY_INDEXES.map((index) => {
                const scores = capabilityScoreByModel.get(index.id);
                const values = activeModels.map(({ slot, model }) => ({
                  slot,
                  val: scores?.get(`${model.creator}:${normalizeModelName(model.name)}`) ?? null,
                }));
                const comparableValues = values.filter((entry) => entry.val != null);
                const result = calculateWinner(values, "higher");
                const canCompare = comparableValues.length > 1;

                return (
                  <div
                    key={index.id}
                    className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center"
                  >
                    <div className="font-bold text-slate-900 text-[13px]">
                      {index.tabLabel}
                      <div className="mt-0.5 text-xs text-neutral-600 font-normal">
                        {index.evaluations}
                      </div>
                    </div>
                    {values.map(({ slot, val }) => {
                      const isWinner = canCompare && result.winnerSlot === slot && !result.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>{val == null ? "—" : val.toFixed(1)}</span>
                          {isWinner && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              {result.deltaLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>

          <EvaluationComparisonSection slots={activeModels} />

          {/* ====================================================
              GROUP 3: SPEED & LATENCY BENCHMARKS
              ==================================================== */}
          <div
            className="rounded-none bg-[var(--surface-base,#ffffff)] overflow-hidden"
            style={
              {
                "--cols": activeModels.length + 1,
                "--models": activeModels.length,
                minWidth: `${Math.max(640, (activeModels.length + 1) * 150)}px`,
              } as React.CSSProperties
            }
          >
            {/* Table Header: Models & Slots */}
            <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] bg-[var(--surface-raised,#fafafa)] border-b border-[var(--border-weak,rgba(0,0,0,0.08))] text-[12px] font-bold text-[var(--text-strong,#161616)] p-3.5 items-center">
              <div className="text-neutral-800 uppercase tracking-wider text-xs font-bold">
                <span>Throughput & Latency</span>
              </div>

              {activeModels.map(({ slot, model }) => (
                <div key={slot} className="flex items-center justify-center gap-2">
                  <span
                    className="max-w-full truncate rounded-full border border-transparent px-3 py-1 text-xs font-semibold text-white shadow-none"
                    style={{
                      backgroundColor: ["#171717", "#2563eb", "#0f9f83", "#cc785c", "#7568d8"][
                        SLOT_LABELS.indexOf(slot)
                      ],
                    }}
                    title={model.name}
                  >
                    {model.name}
                  </span>
                </div>
              ))}
            </div>

            <div className="divide-y divide-neutral-100">
              {/* Row: Output Speed (Median) */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.performance.outputSpeedTokensPerSec?.median,
                  })),
                  "higher"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-slate-900 text-[13px]">
                      Output Speed (Median)
                      <div className="text-xs text-neutral-600 font-normal">
                        Measured tokens generated per second
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold text-[14px] ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>
                            {model.performance.outputSpeedTokensPerSec
                              ? `${Math.round(model.performance.outputSpeedTokensPerSec.median)} t/s`
                              : "—"}
                          </span>
                          {isWinner && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              <Zap size={10} />
                              <span>{res.deltaLabel}</span>
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: Sara Analysis Intelligence Index Task Time */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.performance.timePerTaskMinutes ?? null,
                  })),
                  "lower"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-slate-900 text-[13px]">
                      Time per Intelligence Index Task
                      <div className="text-xs text-neutral-600 font-normal">
                        Weighted inference time · lower is better
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      const timePerTask = model.performance.timePerTaskMinutes;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold text-[14px] ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>{timePerTask == null ? "—" : `${timePerTask.toFixed(1)} min`}</span>
                          {isWinner && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 border border-emerald-200/60">
                              <Clock size={10} />
                              <span>{res.deltaLabel}</span>
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: TTFT Latency (seconds) */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.performance.ttftSeconds?.median,
                  })),
                  "lower"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-slate-900 text-[13px]">
                      Time to First Token (TTFT)
                      <div className="text-xs text-neutral-600 font-normal">
                        Median streaming response latency
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold text-[14px] ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>
                            {model.performance.ttftSeconds?.median == null
                              ? "—"
                              : `${model.performance.ttftSeconds.median.toFixed(2)}s`}
                          </span>
                          {isWinner && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              <Clock size={10} />
                              <span>{res.deltaLabel}</span>
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: Time to First Answer Token */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.performance.timeToFirstAnswerTokenSeconds,
                  })),
                  "lower"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-slate-900 text-[13px]">
                      Time to First Answer Token
                      <div className="text-xs text-neutral-600 font-normal">
                        Includes reasoning time · Lower is better
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const value = model.performance.timeToFirstAnswerTokenSeconds;
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold text-[14px] ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>{value == null ? "—" : `${value.toFixed(2)}s`}</span>
                          {isWinner && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 border border-emerald-200/60">
                              <Clock size={10} />
                              <span>{res.deltaLabel}</span>
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: 500-Token End-to-End Latency */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val:
                      model.performance.endToEnd500TokensSec != null &&
                      model.performance.endToEnd500TokensSec > 0
                        ? model.performance.endToEnd500TokensSec
                        : null,
                  })),
                  "lower"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-neutral-800 text-[13px]">
                      500-Token Completion
                      <div className="text-xs text-neutral-600 font-normal">
                        End-to-end duration for 500 tokens
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>
                            {model.performance.endToEnd500TokensSec != null &&
                            model.performance.endToEnd500TokensSec > 0
                              ? `${model.performance.endToEnd500TokensSec.toFixed(2)}s`
                              : "—"}
                          </span>
                          {isWinner && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              {res.deltaLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: Reasoning / Thinking Duration */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.performance.reasoningDurationMedianSec ?? null,
                  })),
                  "lower"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-neutral-800 text-[13px]">
                      Reasoning Deliberation Time
                      <div className="text-xs text-neutral-600 font-normal">
                        Median CoT thinking duration (for reasoning models)
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      const hasVal = model.performance.reasoningDurationMedianSec != null;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>
                            {hasVal
                              ? `${model.performance.reasoningDurationMedianSec!.toFixed(1)}s`
                              : model.isReasoningModel
                                ? "—"
                                : "Direct (0s)"}
                          </span>
                          {isWinner && hasVal && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              {res.deltaLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>

          {/* ====================================================
              GROUP 3: PRICING & TOKEN ECONOMICS
              ==================================================== */}
          <div
            className="rounded-none bg-[var(--surface-base,#ffffff)] overflow-hidden"
            style={
              {
                "--cols": activeModels.length + 1,
                "--models": activeModels.length,
                minWidth: `${Math.max(640, (activeModels.length + 1) * 150)}px`,
              } as React.CSSProperties
            }
          >
            {/* Table Header: Models & Slots */}
            <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] bg-[var(--surface-raised,#fafafa)] border-b border-[var(--border-weak,rgba(0,0,0,0.08))] text-[12px] font-bold text-[var(--text-strong,#161616)] p-3.5 items-center">
              <div className="text-neutral-800 uppercase tracking-wider text-xs font-bold">
                <span>Pricing & Cost Economics</span>
              </div>

              {activeModels.map(({ slot, model }) => (
                <div key={slot} className="flex items-center justify-center gap-2">
                  <span
                    className="max-w-full truncate rounded-full border border-transparent px-3 py-1 text-xs font-semibold text-white shadow-none"
                    style={{
                      backgroundColor: ["#171717", "#2563eb", "#0f9f83", "#cc785c", "#7568d8"][
                        SLOT_LABELS.indexOf(slot)
                      ],
                    }}
                    title={model.name}
                  >
                    {model.name}
                  </span>
                </div>
              ))}
            </div>

            <div className="divide-y divide-neutral-100">
              {/* Row: Blended Price per 1M */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.pricingAvailable === false ? null : model.pricing.blendedPricePer1M,
                  })),
                  "lower"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-slate-900 text-[13px]">
                      Blended Price / 1M
                      <div className="text-xs text-neutral-600 font-normal">
                        Standard 3:1 input/output token ratio
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold text-[14px] ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>
                            {model.pricingAvailable === false
                              ? "Unavailable"
                              : `$${model.pricing.blendedPricePer1M.toFixed(2)}`}
                          </span>
                          {model.pricingAvailable !== false && isWinner && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              <span>{res.deltaLabel} cheaper</span>
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: Input Token Price */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.pricingAvailable === false ? null : model.pricing.inputPricePer1M,
                  })),
                  "lower"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-neutral-800 text-[13px]">
                      Input Price / 1M
                      <div className="text-xs text-neutral-600 font-normal">
                        Prompt token execution cost
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>
                            {model.pricingAvailable === false
                              ? "Unavailable"
                              : `$${model.pricing.inputPricePer1M.toFixed(2)}`}
                          </span>
                          {model.pricingAvailable !== false && isWinner && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              {res.deltaLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: Output Token Price */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.pricingAvailable === false ? null : model.pricing.outputPricePer1M,
                  })),
                  "lower"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-neutral-800 text-[13px]">
                      Output Price / 1M
                      <div className="text-xs text-neutral-600 font-normal">
                        Completion generation cost
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>
                            {model.pricingAvailable === false
                              ? "Unavailable"
                              : `$${model.pricing.outputPricePer1M.toFixed(2)}`}
                          </span>
                          {model.pricingAvailable !== false && isWinner && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              {res.deltaLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: Prompt Cache Hit Price */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.pricingAvailable === false ? null : model.pricing.cacheHitPricePer1M,
                  })),
                  "lower"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-neutral-800 text-[13px]">
                      Prompt Cache Hit / 1M
                      <div className="text-xs text-neutral-600 font-normal">
                        Cached prompt read cost (crucial for agent workflows)
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>
                            {model.pricingAvailable === false
                              ? "Unavailable"
                              : `$${model.pricing.cacheHitPricePer1M.toFixed(2)}`}
                          </span>
                          {model.pricingAvailable !== false && isWinner && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              {res.deltaLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: Estimated Standard Task Cost */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.pricingAvailable === false ? null : model.pricing.costPerTaskUsd,
                  })),
                  "lower"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-neutral-800 text-[13px]">
                      Standard Task Cost
                      <div className="text-xs text-neutral-600 font-normal">
                        Estimated execution cost for a standard benchmark task
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>
                            {model.pricingAvailable === false ||
                            model.pricing.costPerTaskUsd == null
                              ? "Unavailable"
                              : `$${model.pricing.costPerTaskUsd.toFixed(2)}`}
                          </span>
                          {model.pricingAvailable !== false && isWinner && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                              {res.deltaLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>

          {/* ====================================================
              GROUP 4: ARCHITECTURE & TECHNICAL SPECIFICATIONS
              ==================================================== */}
          <div
            className="rounded-none bg-[var(--surface-base,#ffffff)] overflow-hidden"
            style={
              {
                "--cols": activeModels.length + 1,
                "--models": activeModels.length,
                minWidth: `${Math.max(640, (activeModels.length + 1) * 150)}px`,
              } as React.CSSProperties
            }
          >
            {/* Table Header: Models & Slots */}
            <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] bg-[var(--surface-raised,#fafafa)] border-b border-[var(--border-weak,rgba(0,0,0,0.08))] text-[12px] font-bold text-[var(--text-strong,#161616)] p-3.5 items-center">
              <div className="text-neutral-800 uppercase tracking-wider text-xs font-bold">
                <span>Architecture & Specs</span>
              </div>

              {activeModels.map(({ slot, model }) => (
                <div key={slot} className="flex items-center justify-center gap-2">
                  <span
                    className="max-w-full truncate rounded-full border border-transparent px-3 py-1 text-xs font-semibold text-white shadow-none"
                    style={{
                      backgroundColor: ["#171717", "#2563eb", "#0f9f83", "#cc785c", "#7568d8"][
                        SLOT_LABELS.indexOf(slot)
                      ],
                    }}
                    title={model.name}
                  >
                    {model.name}
                  </span>
                </div>
              ))}
            </div>

            <div className="divide-y divide-neutral-100">
              {/* Row: Context Window */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.contextWindowTokens,
                  })),
                  "higher"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-slate-900 text-[13px]">
                      Context Window
                      <div className="text-xs text-neutral-600 font-normal">
                        Maximum prompt input capacity
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>{formatContextTokens(model.contextWindowTokens)}</span>
                          {isWinner && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-800 border border-blue-200/60">
                              {res.deltaLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: Max Output Capacity */}
              {(() => {
                const res = calculateWinner(
                  activeModels.map(({ slot, model }) => ({
                    slot,
                    val: model.maxOutputTokens,
                  })),
                  "higher"
                );
                return (
                  <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                    <div className="font-bold text-neutral-800 text-[13px]">
                      Max Output Capacity
                      <div className="text-xs text-neutral-600 font-normal">
                        Maximum output tokens generated per completion
                      </div>
                    </div>
                    {activeModels.map(({ slot, model }) => {
                      const isWinner = res.winnerSlot === slot && !res.isTie;
                      return (
                        <div
                          key={slot}
                          className={`flex items-center justify-center gap-2 tabular-nums font-bold ${
                            isWinner ? "text-slate-900" : "text-neutral-800"
                          }`}
                        >
                          <span>
                            {model.maxOutputTokens == null
                              ? "—"
                              : formatContextTokens(model.maxOutputTokens)}
                          </span>
                          {isWinner && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-800 border border-blue-200/60">
                              {res.deltaLabel}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Row: Reasoning Architecture */}
              <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                <div className="font-bold text-neutral-800 text-[13px]">
                  Reasoning Architecture
                  <div className="text-xs text-neutral-600 font-normal">
                    Operational reasoning & thinking mechanism
                  </div>
                </div>
                {activeModels.map(({ slot, model }) => (
                  <div
                    key={slot}
                    className="flex items-center justify-center text-center text-neutral-800 font-medium text-[11px]"
                  >
                    <span
                      className={`px-2.5 py-1 rounded-none ${
                        model.isReasoningModel
                          ? "bg-purple-50 text-purple-800 border border-purple-200/60 font-semibold"
                          : "bg-slate-100 text-neutral-700"
                      }`}
                    >
                      {formatReasoningType(model.reasoningType, model.isReasoningModel)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Row: Supported Modalities */}
              <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                <div className="font-bold text-neutral-800 text-[13px]">
                  Supported Modalities
                  <div className="text-xs text-neutral-600 font-normal">
                    Input & output data modalities
                  </div>
                </div>
                {activeModels.map(({ slot, model }) => (
                  <div
                    key={slot}
                    className="flex items-center justify-center text-neutral-800 font-medium text-[11px]"
                  >
                    {formatModalities(model.modalities)}
                  </div>
                ))}
              </div>

              {/* Row: License / Weights */}
              <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                <div className="font-bold text-neutral-800 text-[13px]">
                  License Model
                  <div className="text-xs text-neutral-600 font-normal">Weights distribution</div>
                </div>
                {activeModels.map(({ slot, model }) => (
                  <div key={slot} className="flex items-center justify-center gap-1.5">
                    {model.weightsType === "open-weights" ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                        Open Weights
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-neutral-700 border border-slate-200/60">
                        Proprietary
                      </span>
                    )}
                  </div>
                ))}
              </div>

              {/* Row: Parameters */}
              <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                <div className="font-bold text-neutral-800 text-[13px]">
                  Parameters
                  <div className="text-xs text-neutral-600 font-normal">
                    Disclosed model weights
                  </div>
                </div>
                {activeModels.map(({ slot, model }) => (
                  <div
                    key={slot}
                    className="flex items-center justify-center text-neutral-800 font-medium tabular-nums text-center text-[11px]"
                  >
                    {model.totalParametersB ? `${model.totalParametersB}B params` : "Undisclosed"}
                    {model.activeParametersB && (
                      <span className="text-[10px] text-neutral-600 ml-1">
                        (${model.activeParametersB}B active MoE)
                      </span>
                    )}
                  </div>
                ))}
              </div>

              {/* Row: Release Date */}
              <div className="grid grid-cols-[minmax(190px,1.45fr)_repeat(var(--models),minmax(130px,1fr))] px-5 py-4 text-[13px] hover:bg-[var(--surface-raised,#f8fafc)] transition-colors items-center">
                <div className="font-bold text-neutral-800 text-[13px]">
                  Release Date
                  <div className="text-xs text-neutral-600 font-normal">Launch timeline</div>
                </div>
                {activeModels.map(({ slot, model }) => (
                  <div
                    key={slot}
                    className="flex items-center justify-center text-neutral-800 font-medium tabular-nums text-[11px]"
                  >
                    {model.releaseDate}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
