import React, { useState, useMemo, useEffect, useRef } from "react";
import {
  Search,
  X,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  Plus,
  Minus,
  Check,
  Copy,
  ChevronRight,
  SlidersHorizontal,
} from "lucide-react";
import { AIModelBenchmark, ReasoningType } from "../types";
import { CreatorLogo } from "../ui/CreatorLogo";
import { getNextFilterOptionIndex } from "./filterSelectKeyboard.js";

export interface LLMLeaderboardViewProps {
  models: AIModelBenchmark[];
  selectedModelId?: string | null;
  onSelectModel?: (model: AIModelBenchmark) => void;
  onNavigateToModels?: (model: AIModelBenchmark) => void;
  onCompareSingle?: (model: AIModelBenchmark) => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  hideTitle?: boolean;
}

export type LLMSortField =
  | "name"
  | "contextWindow"
  | "creator"
  | "intelligenceIndex"
  | "costPerTask"
  | "timePerTask"
  | "blendedPrice"
  | "outputSpeed"
  | "ttftLatency"
  | "totalResponse500";

export type SortDirection = "asc" | "desc";
type LeaderboardWeightsFilter = "all" | "proprietary" | "open-weights";

const LEADERBOARD_PARAMS = {
  query: "lb_q",
  weights: "lb_w",
  size: "lb_s",
  price: "lb_p",
  reasoning: "lb_r",
  status: "lb_st",
  sort: "lb_sort",
  direction: "lb_dir",
  mode: "lb_mode",
} as const;

function readLeaderboardParams() {
  const params = new URLSearchParams(window.location.search);
  const oneOf = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
    const value = params.get(key);
    return value && allowed.includes(value as T) ? (value as T) : fallback;
  };
  const validSortFields: readonly LLMSortField[] = [
    "name",
    "contextWindow",
    "creator",
    "intelligenceIndex",
    "costPerTask",
    "timePerTask",
    "blendedPrice",
    "outputSpeed",
    "ttftLatency",
    "totalResponse500",
  ];
  return {
    query: params.get(LEADERBOARD_PARAMS.query) ?? "",
    weights: oneOf(
      LEADERBOARD_PARAMS.weights,
      ["all", "open-weights", "proprietary"] as const,
      "all"
    ),
    size: oneOf(
      LEADERBOARD_PARAMS.size,
      ["all", "frontier", "large", "medium", "small"] as const,
      "all"
    ),
    price: oneOf(LEADERBOARD_PARAMS.price, ["all", "low", "medium", "high"] as const, "all"),
    reasoning: oneOf(
      LEADERBOARD_PARAMS.reasoning,
      ["all", "extended-thinking", "standard"] as const,
      "all"
    ),
    status: oneOf(LEADERBOARD_PARAMS.status, ["current", "all"] as const, "current"),
    sort: oneOf(LEADERBOARD_PARAMS.sort, validSortFields, "intelligenceIndex"),
    direction: oneOf(LEADERBOARD_PARAMS.direction, ["asc", "desc"] as const, "desc"),
    mode: oneOf(LEADERBOARD_PARAMS.mode, ["all", "top10"] as const, "all"),
  };
}

function applyLeaderboardParams(url: URL, state: ReturnType<typeof readLeaderboardParams>) {
  const values: Array<[string, string, string]> = [
    [LEADERBOARD_PARAMS.query, state.query.trim(), ""],
    [LEADERBOARD_PARAMS.weights, state.weights, "all"],
    [LEADERBOARD_PARAMS.size, state.size, "all"],
    [LEADERBOARD_PARAMS.price, state.price, "all"],
    [LEADERBOARD_PARAMS.reasoning, state.reasoning, "all"],
    [LEADERBOARD_PARAMS.status, state.status, "current"],
    [LEADERBOARD_PARAMS.sort, state.sort, "intelligenceIndex"],
    [LEADERBOARD_PARAMS.direction, state.direction, "desc"],
    [LEADERBOARD_PARAMS.mode, state.mode, "all"],
  ];
  for (const [key, value, defaultValue] of values) {
    if (value === defaultValue) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
}

/**
 * Format context window token count into compact human string: 1M, 10M, 128K, 200K
 */
function formatContextWindow(tokens: number): string {
  if (tokens >= 1_000_000) {
    const millions = tokens / 1_000_000;
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M`;
  }
  if (tokens >= 1_000) {
    return `${Math.round(tokens / 1_000)}K`;
  }
  return `${tokens}`;
}

/**
 * Format blended price per 1M tokens ($X.XX or —)
 */
function formatPrice(usd: number, hasPublishedZeroPrice = false): string {
  if (usd < 0 || (usd === 0 && !hasPublishedZeroPrice)) return "—";
  if (usd < 0.1) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(2)}`;
}

function formatTaskCost(usd: number | null): string {
  if (usd == null || usd < 0) return "—";
  if (usd === 0) return "$0.00";
  return `$${usd < 0.1 ? usd.toFixed(4) : usd.toFixed(2)}`;
}

function formatTaskTime(minutes: number | undefined): string {
  return minutes == null ? "—" : `${minutes.toFixed(1)} min`;
}

function getLatencySeconds(model: AIModelBenchmark): number | null {
  return (
    model.performance.timeToFirstAnswerTokenSeconds ?? model.performance.ttftSeconds?.median ?? null
  );
}

/** Format latency in human-readable units (e.g. 450 ms, 2.3 s, 9m 17s). */
function formatLatency(seconds: number): string {
  if (!seconds || seconds <= 0) return "—";
  if (seconds < 1) {
    return `${Math.round(seconds * 1000)} ms`;
  }
  if (seconds < 60) {
    return `${seconds.toFixed(1)} s`;
  }
  const min = Math.floor(seconds / 60);
  const sec = Math.round(seconds % 60);
  return `${min}m ${sec}s`;
}

/**
 * Format 500-token end-to-end response time into human readable format
 */
function format500TokenTime(model: AIModelBenchmark): string {
  const e2e = model.performance.endToEnd500TokensSec;
  if (e2e && e2e > 0) {
    return formatLatency(e2e);
  }
  return "—";
}

/**
 * Left-side accent color for model table rows
 */
function getModelAccentColor(model: AIModelBenchmark): string {
  switch (model.creator) {
    case "anthropic":
      return "#EA580C"; // Vivid terracotta / amber
    case "openai":
      return "#18181B"; // Pitch dark slate
    case "google":
      return "#10B981"; // Emerald
    case "meta":
      return "#2563EB"; // Royal Blue
    case "deepseek":
      return "#06B6D4"; // Electric Cyan
    case "mistral":
      return "#FF7000"; // Orange
    case "xai":
      return "#0F172A"; // Black
    case "cohere":
      return "#059669"; // Deep Green
    default:
      return "#0047FF"; // Purple
  }
}

interface FilterSelectOption<T extends string> {
  value: T;
  label: string;
}

interface FilterSelectProps<T extends string> {
  value: T;
  options: FilterSelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
}

/**
 * Filter dropdown rendered in-page (no native <select> popup).
 * Opens instantly with no transitions or animations.
 */
function FilterSelect<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: FilterSelectProps<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value)
  );
  const [activeIndex, setActiveIndex] = useState(selectedIndex);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selected = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (isOpen) optionRefs.current[activeIndex]?.focus();
  }, [activeIndex, isOpen]);

  const openAt = (index = selectedIndex) => {
    setActiveIndex(index);
    setIsOpen(true);
  };

  const closeAndRestoreFocus = () => {
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const index =
      event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : selectedIndex;
    openAt(index);
  };

  const handleOptionKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeAndRestoreFocus();
      return;
    }
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const nextIndex = getNextFilterOptionIndex(index, event.key, options.length);
    setActiveIndex(nextIndex);
    optionRefs.current[nextIndex]?.focus();
  };

  const selectOption = (optionValue: T) => {
    onChange(optionValue);
    closeAndRestoreFocus();
  };

  return (
    <div
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => (isOpen ? setIsOpen(false) : openAt())}
        onKeyDown={handleTriggerKeyDown}
        className="relative h-10 min-h-[40px] pl-3.5 pr-8 text-xs font-semibold bg-neutral-100 text-neutral-700 hover:bg-neutral-200/70 outline-none cursor-pointer whitespace-nowrap transition-colors flex items-center focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#0047FF)]/25"
      >
        {selected.label}
        <ChevronDown
          size={12}
          strokeWidth={1.75}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none"
        />
      </button>

      {isOpen && (
        <>
          {/* Click catcher: closes the menu on any outside click (no overlay effect) */}
          <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
          <div
            role="listbox"
            aria-label={ariaLabel}
            className="absolute left-0 top-full mt-1.5 z-50 min-w-full bg-white border border-neutral-200 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.12)] py-1 overflow-hidden"
          >
            {options.map((o, index) => (
              <button
                ref={(element) => {
                  optionRefs.current[index] = element;
                }}
                key={o.value}
                type="button"
                role="option"
                aria-selected={o.value === value}
                tabIndex={activeIndex === index ? 0 : -1}
                onClick={() => selectOption(o.value)}
                onKeyDown={(event) => handleOptionKeyDown(event, index)}
                className={`w-full min-h-[38px] flex items-center justify-between gap-4 px-3.5 py-2 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--theme-focus-ring,#0047FF)]/35 ${
                  o.value === value
                    ? "bg-neutral-100 text-neutral-950 font-semibold"
                    : activeIndex === index
                      ? "bg-neutral-50 text-neutral-900"
                      : "text-neutral-600 hover:bg-neutral-50"
                }`}
              >
                <span>{o.label}</span>
                {o.value === value && (
                  <Check size={12} strokeWidth={1.75} className="text-[var(--accent-brand,#0047FF)]" />
                )}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export const LLMLeaderboardView: React.FC<LLMLeaderboardViewProps> = ({
  models,
  selectedModelId,
  onSelectModel,
  onNavigateToModels,
  onCompareSingle,
  searchInputRef,
  hideTitle = false,
}) => {
  const initialUrlState = useMemo(readLeaderboardParams, []);
  // Navigation / View state: "all" (Frontier & LLM 71) or "top10" (Top 10 List)
  const [activeLeaderboardMode, setActiveLeaderboardMode] = useState<"all" | "top10">(
    initialUrlState.mode
  );

  // Filter states
  const [searchQuery, setSearchQuery] = useState(initialUrlState.query);
  const [weightsFilter, setWeightsFilter] = useState<LeaderboardWeightsFilter>(
    initialUrlState.weights
  );
  const [sizeFilter, setSizeFilter] = useState<"all" | "frontier" | "large" | "medium" | "small">(
    initialUrlState.size
  );
  const [priceFilter, setPriceFilter] = useState<"all" | "low" | "medium" | "high">(
    initialUrlState.price
  );
  const [reasoningFilter, setReasoningFilter] = useState<"all" | ReasoningType>(
    initialUrlState.reasoning
  );
  const [statusFilter, setStatusFilter] = useState<"current" | "all">(initialUrlState.status);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Sorting state (default: Intelligence Index descending)
  const [sortField, setSortField] = useState<LLMSortField>(initialUrlState.sort);
  const [sortDirection, setSortDirection] = useState<SortDirection>(initialUrlState.direction);
  const [shareCopied, setShareCopied] = useState(false);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const filtersPanelRef = useRef<HTMLDivElement>(null);
  const [canScrollTableRight, setCanScrollTableRight] = useState(false);

  const activeFilterCount = [
    weightsFilter !== "all",
    sizeFilter !== "all",
    priceFilter !== "all",
    reasoningFilter !== "all",
    statusFilter !== "current",
  ].filter(Boolean).length;

  useEffect(() => {
    if (!filtersOpen) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!filtersPanelRef.current?.contains(event.target as Node)) setFiltersOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setFiltersOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [filtersOpen]);

  // Interactive FAQ & Definitions Accordion states
  const [openDefinitions, setOpenDefinitions] = useState<Record<string, boolean>>({
    blendedPrice: false,
    benchmarkMetrics: false,
  });

  const [openFaq, setOpenFaq] = useState<Record<number, boolean>>({
    0: false,
  });

  const toggleDefinition = (key: string) => {
    setOpenDefinitions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleFaq = (idx: number) => {
    setOpenFaq((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  // Sort handler
  const handleSort = (field: LLMSortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      const defaultDesc = ["intelligenceIndex", "contextWindow", "outputSpeed"].includes(field);
      setSortField(field);
      setSortDirection(defaultDesc ? "desc" : "asc");
    }
  };

  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      applyLeaderboardParams(url, {
        query: searchQuery,
        weights: weightsFilter,
        size: sizeFilter,
        price: priceFilter,
        reasoning: reasoningFilter,
        status: statusFilter,
        sort: sortField,
        direction: sortDirection,
        mode: activeLeaderboardMode,
      });
      window.history.replaceState(window.history.state, "", url.toString());
    } catch {
      // Ignore environments without browser history.
    }
  }, [
    searchQuery,
    weightsFilter,
    sizeFilter,
    priceFilter,
    reasoningFilter,
    statusFilter,
    sortField,
    sortDirection,
    activeLeaderboardMode,
  ]);

  const handleCopyShareLink = async () => {
    try {
      const url = new URL(window.location.href);
      applyLeaderboardParams(url, {
        query: searchQuery,
        weights: weightsFilter,
        size: sizeFilter,
        price: priceFilter,
        reasoning: reasoningFilter,
        status: statusFilter,
        sort: sortField,
        direction: sortDirection,
        mode: activeLeaderboardMode,
      });
      await navigator.clipboard.writeText(url.toString());
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 1800);
    } catch {
      setShareCopied(false);
    }
  };

  // Filter models
  const filteredModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return models.filter((m) => {
      // Search filter
      if (q) {
        const matchName = m.name.toLowerCase().includes(q);
        const matchCreator = m.creatorDisplayName.toLowerCase().includes(q);
        const matchId = m.id.toLowerCase().includes(q);
        const matchTags = m.tags?.some((t) => t.toLowerCase().includes(q));
        if (!matchName && !matchCreator && !matchId && !matchTags) return false;
      }

      // Weights filter ("Open Weights" includes commercially-restricted open models)
      if (weightsFilter === "open-weights") {
        if (m.weightsType === "proprietary") return false;
      } else if (weightsFilter === "proprietary") {
        if (m.weightsType !== "proprietary") return false;
      }

      // Reasoning filter
      if (reasoningFilter !== "all") {
        if (reasoningFilter === "extended-thinking" && !m.isReasoningModel) return false;
        if (reasoningFilter === "standard" && m.isReasoningModel) return false;
      }

      // Price filter
      if (priceFilter !== "all") {
        const p = m.pricing.blendedPricePer1M;
        if (priceFilter === "low" && p >= 1.0) return false;
        if (priceFilter === "medium" && (p < 1.0 || p > 5.0)) return false;
        if (priceFilter === "high" && p <= 5.0) return false;
      }

      // Size filter
      if (sizeFilter !== "all") {
        const paramsB = m.totalParametersB || 0;
        if (sizeFilter === "frontier" && paramsB < 100) return false;
        if (sizeFilter === "large" && (paramsB < 70 || paramsB >= 100)) return false;
        if (sizeFilter === "medium" && (paramsB < 14 || paramsB >= 70)) return false;
        if (sizeFilter === "small" && paramsB >= 14) return false;
      }

      // Status filter
      if (statusFilter === "current") {
        // Reserved for future status-based filtering
      }

      return true;
    });
  }, [models, searchQuery, weightsFilter, reasoningFilter, priceFilter, sizeFilter, statusFilter]);

  // Sort models
  const sortedModels = useMemo(() => {
    const list = [...filteredModels];

    list.sort((a, b) => {
      let valA: number | string = 0;
      let valB: number | string = 0;

      switch (sortField) {
        case "name":
          valA = a.name.toLowerCase();
          valB = b.name.toLowerCase();
          break;
        case "contextWindow":
          valA = a.contextWindowTokens;
          valB = b.contextWindowTokens;
          break;
        case "creator":
          valA = a.creatorDisplayName.toLowerCase();
          valB = b.creatorDisplayName.toLowerCase();
          break;
        case "intelligenceIndex":
          valA = a.quality.intelligenceIndex ?? -1;
          valB = b.quality.intelligenceIndex ?? -1;
          break;
        case "costPerTask":
          {
            const costA = a.pricing.costPerTaskUsd;
            const costB = b.pricing.costPerTaskUsd;
            if ((costA == null) !== (costB == null)) return costA == null ? 1 : -1;
            valA = costA ?? 0;
            valB = costB ?? 0;
          }
          break;
        case "timePerTask":
          {
            const timeA = a.performance.timePerTaskMinutes;
            const timeB = b.performance.timePerTaskMinutes;
            if ((timeA == null) !== (timeB == null)) return timeA == null ? 1 : -1;
            valA = timeA ?? 0;
            valB = timeB ?? 0;
          }
          break;
        case "blendedPrice":
          valA = a.pricing.blendedPricePer1M;
          valB = b.pricing.blendedPricePer1M;
          break;
        case "outputSpeed":
          {
            const speedA = a.performance.outputSpeedTokensPerSec?.median;
            const speedB = b.performance.outputSpeedTokensPerSec?.median;
            if ((speedA == null) !== (speedB == null)) return speedA == null ? 1 : -1;
            valA = speedA ?? 0;
            valB = speedB ?? 0;
          }
          break;
        case "ttftLatency":
          {
            const latencyA = getLatencySeconds(a);
            const latencyB = getLatencySeconds(b);
            if ((latencyA == null) !== (latencyB == null)) return latencyA == null ? 1 : -1;
            valA = latencyA ?? 0;
            valB = latencyB ?? 0;
          }
          break;
        case "totalResponse500":
          {
            const responseA = a.performance.endToEnd500TokensSec;
            const responseB = b.performance.endToEnd500TokensSec;
            const hasResponseA = responseA != null && responseA > 0;
            const hasResponseB = responseB != null && responseB > 0;
            if (hasResponseA !== hasResponseB) return hasResponseA ? -1 : 1;
            valA = hasResponseA ? responseA : 0;
            valB = hasResponseB ? responseB : 0;
          }
          break;
      }

      if (typeof valA === "string" && typeof valB === "string") {
        const cmp = valA.localeCompare(valB);
        return sortDirection === "asc" ? cmp : -cmp;
      }

      const numA = Number(valA);
      const numB = Number(valB);
      return sortDirection === "asc" ? numA - numB : numB - numA;
    });

    if (activeLeaderboardMode === "top10") {
      return list.slice(0, 10);
    }
    return list;
  }, [filteredModels, sortField, sortDirection, activeLeaderboardMode]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (event.key === "/" && !isEditable && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        searchInputRef?.current?.focus();
      } else if (event.key === "Escape" && searchQuery) {
        setSearchQuery("");
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [searchInputRef, searchQuery]);

  useEffect(() => {
    const element = tableScrollRef.current;
    if (!element) return;

    const updateScrollCue = () => {
      setCanScrollTableRight(element.scrollLeft + element.clientWidth < element.scrollWidth - 4);
    };

    updateScrollCue();
    window.addEventListener("resize", updateScrollCue);
    const resizeObserver =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateScrollCue);
    resizeObserver?.observe(element);
    const table = element.querySelector("table");
    if (table) resizeObserver?.observe(table);

    return () => {
      window.removeEventListener("resize", updateScrollCue);
      resizeObserver?.disconnect();
    };
  }, [sortedModels.length]);

  return (
    <div className="w-full min-h-screen bg-white text-neutral-900 font-sans flex flex-col selection:bg-[color-mix(in_srgb,var(--accent-brand,#0047FF)_18%,transparent)]">
      {/* ========================================================
          1. HEADER SECTION (Newsreader Serif)
          ======================================================== */}
      {!hideTitle && (
        <section className="w-full px-4 sm:px-6 lg:px-8 pt-5 sm:pt-7 pb-2">
          <h1 className="font-serif text-3xl sm:text-4xl font-normal text-neutral-950 tracking-tight leading-tight">
            LLM Leaderboard
          </h1>
        </section>
      )}

      {/* ========================================================
          3. TABLE CONTROLS & FILTER BAR (All in the Same Level)
          ======================================================== */}
      <section className="w-full px-4 sm:px-6 lg:px-8 pt-2 pb-3">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
            <div className="relative w-full sm:w-48 shrink-0">
              <Search
                size={16}
                strokeWidth={1.75}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search models"
                className="w-full h-10 min-h-[40px] pl-9 pr-10 text-xs border border-neutral-200 bg-white focus:border-neutral-400 focus:ring-2 focus:ring-neutral-900/10 text-neutral-900 placeholder:text-neutral-400 outline-none font-sans transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    searchInputRef?.current?.focus();
                  }}
                  aria-label="Clear model search"
                  className="absolute right-0 top-1/2 flex h-10 w-9 -translate-y-1/2 items-center justify-center text-neutral-400 hover:text-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/35 cursor-pointer"
                  title="Clear model search"
                >
                  <X size={14} strokeWidth={1.75} />
                </button>
              )}
            </div>

            <div className="relative" ref={filtersPanelRef}>
              <button
                type="button"
                aria-expanded={filtersOpen}
                aria-controls="leaderboard-filters-panel"
                onClick={() => setFiltersOpen((open) => !open)}
                className="inline-flex h-10 items-center gap-2 border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-700 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/20"
              >
                <SlidersHorizontal size={14} />
                <span>Filters</span>
                {activeFilterCount > 0 && (
                  <span className="tabular-nums text-neutral-500">{activeFilterCount}</span>
                )}
              </button>
              {filtersOpen && (
                <div
                  id="leaderboard-filters-panel"
                  className="absolute left-0 top-full z-30 mt-2 grid w-[min(620px,calc(100vw-2rem))] grid-cols-1 gap-2 border border-neutral-200 bg-white p-3 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.12)] sm:grid-cols-2"
                >
                  <FilterSelect<LeaderboardWeightsFilter>
                    value={weightsFilter}
                    ariaLabel="Filter by weights"
                    onChange={setWeightsFilter}
                    options={[
                      { value: "all", label: "Weights: All" },
                      { value: "proprietary", label: "Weights: Proprietary" },
                      { value: "open-weights", label: "Weights: Open Weights" },
                    ]}
                  />
                  <FilterSelect<"all" | "frontier" | "large" | "medium" | "small">
                    value={sizeFilter}
                    ariaLabel="Filter by model size"
                    onChange={setSizeFilter}
                    options={[
                      { value: "all", label: "Size: All" },
                      { value: "frontier", label: "Size: Frontier / 100B+" },
                      { value: "large", label: "Size: Large (70B)" },
                      { value: "medium", label: "Size: Medium (14B–32B)" },
                      { value: "small", label: "Size: Small (<10B)" },
                    ]}
                  />
                  <FilterSelect<"all" | "low" | "medium" | "high">
                    value={priceFilter}
                    ariaLabel="Filter by blended price"
                    onChange={setPriceFilter}
                    options={[
                      { value: "all", label: "Price: All" },
                      { value: "low", label: "Price: Low (<$1.00)" },
                      { value: "medium", label: "Price: Medium ($1.00–$5.00)" },
                      { value: "high", label: "Price: Frontier (>$5.00)" },
                    ]}
                  />
                  <FilterSelect<"all" | ReasoningType>
                    value={reasoningFilter}
                    ariaLabel="Filter by reasoning type"
                    onChange={setReasoningFilter}
                    options={[
                      { value: "all", label: "Reasoning: All" },
                      { value: "extended-thinking", label: "Reasoning: Thinking / CoT" },
                      { value: "standard", label: "Reasoning: Standard" },
                    ]}
                  />
                  <FilterSelect<"current" | "all">
                    value={statusFilter}
                    ariaLabel="Filter by model status"
                    onChange={setStatusFilter}
                    options={[
                      { value: "current", label: "Status: Current" },
                      { value: "all", label: "Status: All" },
                    ]}
                  />
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 pl-1">
              <span className="text-[11px] tabular-nums text-neutral-500 whitespace-nowrap">
                {sortedModels.length} of {models.length} models
              </span>
              {(searchQuery ||
                weightsFilter !== "all" ||
                sizeFilter !== "all" ||
                priceFilter !== "all" ||
                reasoningFilter !== "all" ||
                statusFilter !== "current") && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setWeightsFilter("all");
                    setSizeFilter("all");
                    setPriceFilter("all");
                    setReasoningFilter("all");
                    setStatusFilter("current");
                  }}
                  className="rounded-full px-3 py-1 text-[11px] font-medium text-neutral-600 bg-neutral-100 hover:text-neutral-900 hover:bg-neutral-200/70 transition-colors cursor-pointer border-0"
                >
                  Reset filters
                </button>
              )}
            </div>
          </div>

          {/* 3. Share and mode controls */}
          <div className="flex w-full shrink-0 items-center justify-end gap-2 xl:w-auto">
            <button
              type="button"
              onClick={handleCopyShareLink}
              aria-label={shareCopied ? "Leaderboard link copied" : "Copy leaderboard link"}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-neutral-100 px-3.5 text-[11px] font-medium text-neutral-700 hover:bg-neutral-200/70 hover:text-neutral-900 transition-colors cursor-pointer"
            >
              {shareCopied ? <Check size={13} /> : <Copy size={13} />}
              <span>{shareCopied ? "Copied" : "Share view"}</span>
            </button>
            <div className="inline-flex items-center gap-1 bg-neutral-100 p-1 select-none">
              <button
                type="button"
                onClick={() => setActiveLeaderboardMode("all")}
                className={`px-3 py-1 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors duration-150 border-0 ${
                  activeLeaderboardMode === "all"
                    ? "bg-neutral-900 text-white"
                    : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200/60"
                }`}
              >
                <span>All Models</span>
                <span
                  className={`px-1.5 py-0.5 text-[10px] font-medium leading-none ${
                    activeLeaderboardMode === "all"
                      ? "bg-white/20 text-white"
                      : "bg-neutral-200 text-neutral-700"
                  }`}
                >
                  {models.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveLeaderboardMode("top10")}
                className={`px-3 py-1 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors duration-150 border-0 ${
                  activeLeaderboardMode === "top10"
                    ? "bg-neutral-900 text-white"
                    : "text-neutral-600 hover:text-neutral-900 hover:bg-neutral-200/60"
                }`}
              >
                <span>Top 10</span>
                <span
                  className={`px-1.5 py-0.5 text-[10px] font-medium leading-none ${
                    activeLeaderboardMode === "top10"
                      ? "bg-white/20 text-white"
                      : "bg-neutral-200 text-neutral-700"
                  }`}
                >
                  10
                </span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================
          4. LEADERBOARD DATA TABLE
          ======================================================== */}
      <section className="relative w-full px-4 sm:px-6 lg:px-8 pb-12">
        <div
          ref={tableScrollRef}
          role="region"
          aria-label="LLM leaderboard table. Scroll horizontally to view all columns."
          tabIndex={0}
          onScroll={(event) => {
            const { scrollLeft, clientWidth, scrollWidth } = event.currentTarget;
            setCanScrollTableRight(scrollLeft + clientWidth < scrollWidth - 4);
          }}
          className="w-full overflow-x-auto no-scrollbar bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-focus-ring,#0047FF)]/35"
        >
          <table className="w-full border-collapse text-left text-sm tabular-nums">
            {/* Table Header */}
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50/80 text-neutral-700 font-semibold select-none">
                {/* 1. Model Name */}
                <th
                  scope="col"
                  className="sticky left-0 z-20 min-w-[200px] sm:min-w-[280px] border-r border-neutral-200/80 bg-neutral-50 py-4 pl-5 pr-4 font-semibold text-neutral-800 shadow-[2px_0_6px_-2px_rgba(15,23,42,0.06)]"
                >
                  <button
                    type="button"
                    onClick={() => handleSort("name")}
                    className="inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Model</span>
                    {sortField === "name" ? (
                      sortDirection === "asc" ? (
                        <ArrowUp size={12} />
                      ) : (
                        <ArrowDown size={12} />
                      )
                    ) : (
                      <ArrowUpDown size={11} className="text-neutral-400" />
                    )}
                  </button>
                </th>

                {/* 2. Context Window */}
                <th
                  scope="col"
                  className="py-4 px-4 min-w-[130px] text-center font-semibold text-neutral-800"
                >
                  <button
                    type="button"
                    onClick={() => handleSort("contextWindow")}
                    className="inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Context Window</span>
                    {sortField === "contextWindow" ? (
                      sortDirection === "asc" ? (
                        <ArrowUp size={12} />
                      ) : (
                        <ArrowDown size={12} />
                      )
                    ) : (
                      <ArrowUpDown size={11} className="text-neutral-400" />
                    )}
                  </button>
                </th>

                {/* 3. Creator */}
                <th scope="col" className="py-4 px-4 min-w-[150px] font-semibold text-neutral-800">
                  <button
                    type="button"
                    onClick={() => handleSort("creator")}
                    className="inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Creator</span>
                    {sortField === "creator" ? (
                      sortDirection === "asc" ? (
                        <ArrowUp size={12} />
                      ) : (
                        <ArrowDown size={12} />
                      )
                    ) : (
                      <ArrowUpDown size={11} className="text-neutral-400" />
                    )}
                  </button>
                </th>

                {/* 4. Intelligence Index */}
                <th
                  scope="col"
                  className="py-4 px-4 min-w-[150px] text-center font-semibold text-neutral-800"
                >
                  <button
                    type="button"
                    onClick={() => handleSort("intelligenceIndex")}
                    className="inline-flex flex-col items-center cursor-pointer"
                  >
                    <div className="flex items-center gap-1">
                      <span>Intelligence</span>
                      {sortField === "intelligenceIndex" ? (
                        sortDirection === "asc" ? (
                          <ArrowUp size={12} />
                        ) : (
                          <ArrowDown size={12} />
                        )
                      ) : (
                        <ArrowUpDown size={11} className="text-neutral-400" />
                      )}
                    </div>
                    <span className="text-[10px] font-medium text-[var(--accent-brand,#0047FF)]">Sara composite</span>
                  </button>
                </th>

                {/* Cost per measured Artificial Analysis task */}
                <th
                  scope="col"
                  className="py-4 px-4 min-w-[140px] text-right font-semibold text-neutral-800"
                >
                  <button
                    type="button"
                    onClick={() => handleSort("costPerTask")}
                    className="inline-flex flex-col items-end cursor-pointer"
                  >
                    <div className="flex items-center gap-1">
                      <span>Cost per Task</span>
                      {sortField === "costPerTask" ? (
                        sortDirection === "asc" ? (
                          <ArrowUp size={12} />
                        ) : (
                          <ArrowDown size={12} />
                        )
                      ) : (
                        <ArrowUpDown size={11} className="text-neutral-400" />
                      )}
                    </div>
                    <span className="text-[11px] font-normal text-neutral-400">USD</span>
                  </button>
                </th>

                {/* Time per measured Artificial Analysis task */}
                <th
                  scope="col"
                  className="py-4 px-4 min-w-[140px] text-right font-semibold text-neutral-800"
                >
                  <button
                    type="button"
                    onClick={() => handleSort("timePerTask")}
                    className="inline-flex flex-col items-end cursor-pointer"
                  >
                    <div className="flex items-center gap-1">
                      <span>Time per Task</span>
                      {sortField === "timePerTask" ? (
                        sortDirection === "asc" ? (
                          <ArrowUp size={12} />
                        ) : (
                          <ArrowDown size={12} />
                        )
                      ) : (
                        <ArrowUpDown size={11} className="text-neutral-400" />
                      )}
                    </div>
                    <span className="text-[11px] font-normal text-neutral-400">Minutes</span>
                  </button>
                </th>

                {/* 5. Blended Price */}
                <th
                  scope="col"
                  className="py-4 px-4 min-w-[130px] text-right font-semibold text-neutral-800"
                >
                  <button
                    type="button"
                    onClick={() => handleSort("blendedPrice")}
                    className="inline-flex flex-col items-end cursor-pointer"
                  >
                    <div className="flex items-center gap-1">
                      <span>Price</span>
                      {sortField === "blendedPrice" ? (
                        sortDirection === "asc" ? (
                          <ArrowUp size={12} />
                        ) : (
                          <ArrowDown size={12} />
                        )
                      ) : (
                        <ArrowUpDown size={11} className="text-neutral-400" />
                      )}
                    </div>
                    <span className="text-[11px] font-normal text-neutral-400">
                      cost per 1M tok
                    </span>
                  </button>
                </th>

                {/* 6. Output Speed */}
                <th
                  scope="col"
                  className="py-4 px-4 min-w-[120px] text-right font-semibold text-neutral-800"
                >
                  <button
                    type="button"
                    onClick={() => handleSort("outputSpeed")}
                    className="inline-flex flex-col items-end cursor-pointer"
                  >
                    <div className="flex items-center gap-1">
                      <span>Speed</span>
                      {sortField === "outputSpeed" ? (
                        sortDirection === "asc" ? (
                          <ArrowUp size={12} />
                        ) : (
                          <ArrowDown size={12} />
                        )
                      ) : (
                        <ArrowUpDown size={11} className="text-neutral-400" />
                      )}
                    </div>
                    <span className="text-[11px] font-normal text-neutral-400">Median (tok/s)</span>
                  </button>
                </th>

                {/* 7. Time to first answer token */}
                <th
                  scope="col"
                  className="py-4 px-4 min-w-[130px] text-right font-semibold text-neutral-800"
                >
                  <button
                    type="button"
                    onClick={() => handleSort("ttftLatency")}
                    className="inline-flex flex-col items-end cursor-pointer"
                  >
                    <div className="flex items-center gap-1">
                      <span>Latency</span>
                      {sortField === "ttftLatency" ? (
                        sortDirection === "asc" ? (
                          <ArrowUp size={12} />
                        ) : (
                          <ArrowDown size={12} />
                        )
                      ) : (
                        <ArrowUpDown size={11} className="text-neutral-400" />
                      )}
                    </div>
                    <span className="text-[11px] font-normal text-neutral-400">
                      First answer token (s)
                    </span>
                  </button>
                </th>

                {/* 8. Time to First Response (500-Token Time) */}
                <th
                  scope="col"
                  className="py-4 px-4 min-w-[160px] text-right font-semibold text-neutral-800"
                >
                  <button
                    type="button"
                    onClick={() => handleSort("totalResponse500")}
                    className="inline-flex flex-col items-end cursor-pointer"
                  >
                    <div className="flex items-center gap-1">
                      <span>Time to 500 Tokens</span>
                      {sortField === "totalResponse500" ? (
                        sortDirection === "asc" ? (
                          <ArrowUp size={12} />
                        ) : (
                          <ArrowDown size={12} />
                        )
                      ) : (
                        <ArrowUpDown size={11} className="text-neutral-400" />
                      )}
                    </div>
                    <span className="text-[11px] font-normal text-neutral-400">
                      Total Response (ms)
                    </span>
                  </button>
                </th>

                {/* 9. Further Metrics */}
                <th
                  scope="col"
                  className="py-4 px-5 min-w-[160px] text-center font-semibold text-neutral-800"
                >
                  <span>Further Metrics</span>
                </th>
              </tr>
            </thead>

            {/* Table Body */}
            <tbody>
              {sortedModels.map((m, rowIdx) => {
                const isSelected = selectedModelId === m.id;
                const accentColor = getModelAccentColor(m);
                const rank = rowIdx + 1;
                const rankBadgeClass =
                  rank === 1 ? "bg-neutral-900 text-white" : "text-neutral-400";

                return (
                  <tr
                    key={m.id}
                    onClick={() => {
                      if (onNavigateToModels) {
                        onNavigateToModels(m);
                      } else {
                        onSelectModel?.(m);
                      }
                    }}
                    className={`group cursor-pointer border-b border-neutral-100 last:border-b-0 transition-colors ${isSelected ? "bg-[color-mix(in_srgb,var(--accent-brand,#0047FF)_10%,var(--surface-base,#ffffff))]" : "hover:bg-neutral-50"}`}
                  >
                    {/* 1. Model Name with Left Colored Indicator Bar & Rank */}
                    <td
                      className={`sticky left-0 z-10 border-r border-neutral-200/80 py-4 pl-5 pr-3 font-medium text-neutral-900 shadow-[2px_0_6px_-2px_rgba(15,23,42,0.06)] ${isSelected ? "bg-[color-mix(in_srgb,var(--accent-brand,#0047FF)_10%,var(--surface-base,#ffffff))]" : "bg-white group-hover:bg-neutral-50"}`}
                    >
                      <div className="flex items-center gap-2.5">
                        {/* Colored accent indicator matching creator */}
                        <span
                          className="w-1 h-6 shrink-0 rounded-full"
                          style={{ backgroundColor: accentColor }}
                        />
                        <span
                          className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-semibold tabular-nums shrink-0 ${rankBadgeClass}`}
                        >
                          {rank}
                        </span>
                        <span className="font-medium text-sm text-neutral-900 group-hover:text-[var(--accent-brand,#0047FF)] transition-colors">
                          {m.name}
                        </span>
                      </div>
                    </td>

                    {/* 2. Context Window */}
                    <td className="py-4 px-4 text-center text-sm font-mono tabular-nums text-neutral-600">
                      {formatContextWindow(m.contextWindowTokens)}
                    </td>

                    {/* 3. Creator */}
                    <td className="py-4 px-4">
                      <div className="flex items-center gap-2 text-sm text-neutral-800 font-medium">
                        <CreatorLogo creator={m.creator} size={16} />
                        <span>{m.creatorDisplayName}</span>
                      </div>
                    </td>

                    {/* 4. Intelligence Index */}
                    <td className="py-4 px-4 text-center">
                      <span className="font-bold text-sm text-neutral-950 font-mono tabular-nums">
                        {m.quality.intelligenceIndex == null
                          ? "—"
                          : Math.round(m.quality.intelligenceIndex)}
                      </span>
                    </td>

                    {/* Artificial Analysis cost per task */}
                    <td className="py-4 px-4 text-right font-mono tabular-nums text-sm text-neutral-800">
                      {formatTaskCost(m.pricing.costPerTaskUsd)}
                    </td>

                    {/* Artificial Analysis time per task */}
                    <td className="py-4 px-4 text-right font-mono tabular-nums text-sm text-neutral-800">
                      {formatTaskTime(m.performance.timePerTaskMinutes)}
                    </td>

                    {/* 5. Blended Price */}
                    <td className="py-4 px-4 text-right font-mono tabular-nums text-sm text-neutral-800">
                      {formatPrice(
                        m.pricing.blendedPricePer1M,
                        m.pricing.sourceBlendedPricePer1M === 0 &&
                          Boolean(m.pricing.sourceBlendedPriceBasis)
                      )}
                    </td>

                    {/* 6. Output Speed */}
                    <td className="py-4 px-4 text-right font-mono tabular-nums text-sm text-neutral-800">
                      {m.performance.outputSpeedTokensPerSec?.median != null &&
                      m.performance.outputSpeedTokensPerSec.median > 0
                        ? Math.round(m.performance.outputSpeedTokensPerSec.median)
                        : "—"}
                    </td>

                    {/* 7. Time to first answer token */}
                    <td className="py-4 px-4 text-right font-mono tabular-nums text-sm text-neutral-700">
                      {getLatencySeconds(m) != null ? formatLatency(getLatencySeconds(m)!) : "—"}
                    </td>

                    {/* 8. Time to First Response (500-Token Time) */}
                    <td className="py-4 px-4 text-right font-mono tabular-nums text-sm text-neutral-700">
                      {format500TokenTime(m)}
                    </td>

                    {/* 9. Further Metrics: Model ↗ and Compare */}
                    <td className="py-4 px-5 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onNavigateToModels) {
                              onNavigateToModels(m);
                            } else {
                              onSelectModel?.(m);
                            }
                          }}
                          className="px-2.5 py-1 text-[11px] font-medium text-neutral-600 bg-neutral-100 hover:bg-neutral-200 cursor-pointer flex items-center gap-0.5 transition-colors"
                        >
                          <span>Model</span>
                          <span className="text-[10px]">↗</span>
                        </button>

                        {onCompareSingle && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onCompareSingle(m);
                            }}
                            className="px-2.5 py-1 text-[11px] font-medium text-neutral-600 bg-neutral-100 hover:bg-neutral-900 hover:text-white transition-colors cursor-pointer border-0"
                            title="Compare in Head-to-Head Radar"
                          >
                            <span>Compare</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {canScrollTableRight && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-4 top-0 bottom-12 z-10 flex w-9 items-start justify-end bg-gradient-to-l from-[var(--surface-base)] via-[var(--surface-base)]/80 to-transparent pr-1.5 pt-3 text-neutral-400 sm:right-6 lg:right-8"
          >
            <ChevronRight size={16} strokeWidth={1.75} />
          </div>
        )}
      </section>

      {/* ========================================================
          5. KEY DEFINITIONS SECTION (ACCORDION)
          ======================================================== */}
      <section className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pb-10">
        <h2 className="font-serif text-2xl font-normal text-neutral-950 tracking-tight mb-4">
          Key definitions
        </h2>

        <div className="space-y-2 border-t border-neutral-200 pt-3">
          {/* Definition 1: Blended Price */}
          <div className="border-b border-neutral-200/80 pb-3">
            <button
              type="button"
              onClick={() => toggleDefinition("blendedPrice")}
              className="w-full flex items-center justify-between py-2 text-left text-xs font-semibold text-neutral-900 cursor-pointer"
            >
              <span>Blended Price</span>
              {openDefinitions.blendedPrice ? (
                <Minus size={14} className="text-neutral-500" />
              ) : (
                <Plus size={14} className="text-neutral-500" />
              )}
            </button>
            {openDefinitions.blendedPrice && (
              <p className="text-xs text-neutral-600 leading-relaxed pt-1 pb-2">
                Blended price represents the estimated cost per 1M tokens based on a standard 3:1
                ratio of input to output tokens: (3 × Input Price + 1 × Output Price) / 4. This
                weighting reflects typical real-world LLM workloads where prompt input context is
                approximately 3× the generated completion size.
              </p>
            )}
          </div>

          {/* Definition 2: Benchmark Metrics */}
          <div className="border-b border-neutral-200/80 pb-3">
            <button
              type="button"
              onClick={() => toggleDefinition("benchmarkMetrics")}
              className="w-full flex items-center justify-between py-2 text-left text-xs font-semibold text-neutral-900 cursor-pointer"
            >
              <span>Benchmark Metrics</span>
              {openDefinitions.benchmarkMetrics ? (
                <Minus size={14} className="text-neutral-500" />
              ) : (
                <Plus size={14} className="text-neutral-500" />
              )}
            </button>
            {openDefinitions.benchmarkMetrics && (
              <div className="text-xs text-neutral-600 leading-relaxed pt-1 pb-2 space-y-1.5">
                <p>
                  <strong className="text-neutral-900">Intelligence Index:</strong> A standardized
                  composite score evaluating factual accuracy, multi-step reasoning, coding, and
                  mathematical logic.
                </p>
                <p>
                  <strong className="text-neutral-900">Output Speed:</strong> Median tokens
                  generated per second across 100+ concurrent requests.
                </p>
                <p>
                  <strong className="text-neutral-900">Latency:</strong> Time to the first answer
                  token in seconds. This includes reasoning time when the model uses extended
                  thinking; legacy time-to-first-token measurements are shown where no answer-token
                  measurement is available.
                </p>
                <p>
                  <strong className="text-neutral-900">Time to 500 Tokens:</strong> Total elapsed
                  time required to complete a 500-token generation stream.
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ========================================================
          6. FREQUENTLY ASKED QUESTIONS (FAQ) SECTION (ACCORDION)
          ======================================================== */}
      <section id="faq" className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pb-16">
        <h2 className="font-serif text-2xl sm:text-3xl font-normal text-neutral-950 tracking-tight mb-6">
          Frequently Asked Questions
        </h2>

        <div className="border-t border-neutral-200 divide-y divide-neutral-200/80">
          {[
            {
              q: "Which AI model ranks 1st on the LLM Leaderboard?",
              a: `Claude Fable 5.2 (Max) currently leads the Sara Analysis Intelligence Index with a score of 65. The curated catalog contains ${models.length} model variants.`,
            },
            {
              q: "What are the top models on the LLM Leaderboard?",
              a: "Leading scores include Claude Fable 5.2 (Max) (65), GPT-6.2 Astra (Max) (62), Claude Fable 5.2 (High and Xhigh) (62), Gemini 4 Neon (Xhigh) (62), Gemini 4 Carbon (High) (60), and Claude Opus 5.5 (Max) (59).",
            },
            {
              q: "Which AI model has the fastest output speed?",
              a: "Output speed is measured across the full request, including time to first token. Compare the current values in the Output Speed column; per-task timing is available in each model’s detail view when reported.",
            },
            {
              q: "Which AI model is the best all-rounder?",
              a: "There is no single best model for every workload. Compare Intelligence Index, time per task, output speed, and pricing together, then use the model detail view to inspect the measurements available for each variant.",
            },
            {
              q: "Which is the best open weights model on the leaderboard?",
              a: `Use the Open Weights filter and sort by Intelligence Index to see the highest-scoring models in the current catalog. It includes ${models.filter((model) => model.weightsType === "open-weights").length} open weights variants out of ${models.length} total.`,
            },
            {
              q: "What are the top open weights models on the leaderboard?",
              a: "The top open weights models by Intelligence Index are: 1. MiMo-V2.6-Pro (46), 2. GLM-5.3 (max) (45), and 3. Step 5 Preview (44).",
            },
            {
              q: "Which is the best reasoning model on the leaderboard?",
              a: `Claude Fable 5.2 (Max) leads the reported reasoning-model scores with 65 on the Sara Analysis Intelligence Index. The curated catalog includes ${models.filter((model) => model.isReasoningModel).length} reasoning variants.`,
            },
            {
              q: "How do I filter models on the leaderboard?",
              a: "Use the toolbar filters above the table to slice by License / Weights (Open Weights vs. Proprietary), Model Size, Blended Price, and Reasoning Type.",
            },
            {
              q: "Where can I see more detailed metrics for a model?",
              a: 'Click "Model ↗" on any row or click the model name directly to open the deep inspection modal featuring full MMLU-Pro, SWE-bench Verified, GPQA Diamond, and cost breakdowns.',
            },
          ].map((item, idx) => {
            const isOpen = Boolean(openFaq[idx]);
            return (
              <div key={idx} className="py-3.5">
                <button
                  type="button"
                  onClick={() => toggleFaq(idx)}
                  className="w-full flex items-center justify-between text-left text-xs sm:text-[13px] font-semibold text-neutral-900 cursor-pointer"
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
    </div>
  );
};
