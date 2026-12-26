import React, { useEffect, useState, useRef } from "react";
import { ArrowLeft, ArrowUp, BarChart3, Layers, Code2, GitCompare } from "lucide-react";
import type { AIModelBenchmark, BenchmarkCategory } from "./types";
import { BENCHMARK_MODELS, getModelById } from "./data/benchmarkModels";
import { ModelComparator } from "./comparator/ModelComparator";
import { ModelDetailModal } from "./modal/ModelDetailModal";
import { CodingAgentsView } from "./coding/CodingAgentsView";
import { resolveCodingAgentToModelId } from "./data/codingAgentBenchmarks";
import { LLMLeaderboardView } from "./leaderboard/LLMLeaderboardView";
import { ModelsOverviewView } from "./overview/ModelsOverviewView";
import { BenchmarkCatalogView } from "./catalog/BenchmarkCatalogView";
import { BenchmarksIntroModal } from "./BenchmarksIntroModal";
import { useFeatureIntroModal } from "../../../app/hooks/useFeatureIntroModal";

export interface BenchmarksViewProps {
  isOpen: boolean;
  onClose?: () => void;
  isEmbedded?: boolean;
  hideBackButton?: boolean;
}

const VALID_BENCHMARK_TABS: BenchmarkCategory[] = [
  "overview",
  "benchmarks",
  "coding-agents",
  "leaderboard",
  "compare",
];

function getInitialBenchmarkTab(): BenchmarkCategory {
  try {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab") as BenchmarkCategory;
    if (tabParam && VALID_BENCHMARK_TABS.includes(tabParam)) {
      return tabParam;
    }
  } catch {
    // fallback
  }
  return "overview";
}

function getInitialCompareModels(): string[] {
  try {
    const params = new URLSearchParams(window.location.search);
    const modelsParam = params.get("models");
    if (modelsParam) {
      const ids = modelsParam
        .split(",")
        .map((id) => id.trim())
        .filter((id) => BENCHMARK_MODELS.some((m) => m.id === id));
      if (ids.length >= 2) return ids.slice(0, 5);
    }
  } catch {
    // fallback
  }
  return ["claude-fable-5-2-max-with-fallback", "gemini-4-neon-xhigh", "gpt-6-3-astra-max"];
}

export const BenchmarksView: React.FC<BenchmarksViewProps> = ({
  isOpen,
  onClose,
  isEmbedded = false,
  hideBackButton = false,
}) => {
  const [activeTab, setActiveTab] = useState<BenchmarkCategory>(getInitialBenchmarkTab);
  const [selectedModel, setSelectedModel] = useState<AIModelBenchmark | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const { isOpen: isIntroOpen, closeIntro: handleCloseIntro } = useFeatureIntroModal("benchmarks");

  const [compareModelIds, setCompareModelIds] = useState<string[]>(getInitialCompareModels);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mainScrollRef = useRef<HTMLElement>(null);

  const handleCompareChange = (newIds: string[]) => {
    setCompareModelIds((prev) => {
      if (prev.length === newIds.length && prev.every((id, i) => id === newIds[i])) {
        return prev;
      }
      return newIds;
    });
  };

  // Sync tab and compare models with URL query parameter
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (activeTab === "overview") {
        url.searchParams.delete("tab");
        url.searchParams.delete("models");
      } else {
        url.searchParams.set("tab", activeTab);
        if (activeTab === "compare" && compareModelIds.length > 0) {
          url.searchParams.set("models", compareModelIds.join(","));
        } else {
          url.searchParams.delete("models");
        }
      }
      window.history.replaceState({}, "", url.toString());
    } catch {
      // ignore in environments without browser history
    }
  }, [activeTab, compareModelIds]);

  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0 });
    setShowScrollTop(false);
  }, [activeTab]);

  // Handle browser back/forward buttons
  useEffect(() => {
    const handlePopState = () => {
      setActiveTab(getInitialBenchmarkTab());
      setCompareModelIds(getInitialCompareModels());
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  // Global Keyboard Navigation (Esc to close, / to search)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (document.querySelector('[data-benchmark-modal="open"]')) return;
        if (isIntroOpen) {
          handleCloseIntro();
        } else if (isModalOpen) {
          setIsModalOpen(false);
        } else if (!isEmbedded && onClose) {
          onClose();
        } else return;
        e.preventDefault();
      } else if (e.key === "/" && !isModalOpen && !isIntroOpen) {
        const target = e.target as HTMLElement;
        if (target.tagName !== "INPUT" && target.tagName !== "TEXTAREA") {
          e.preventDefault();
          searchInputRef.current?.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isModalOpen, isEmbedded, onClose, isIntroOpen, handleCloseIntro]);

  // Model selection handler
  const handleSelectModel = (model: AIModelBenchmark) => {
    setSelectedModel(model);
    setIsModalOpen(true);
  };

  const handleNavigateToModel = (model: AIModelBenchmark) => {
    setSelectedModel(model);
    setActiveTab("overview");
    setIsModalOpen(true);
  };

  // Start a two-model comparison with a stable baseline and the chosen target.
  const handleCompareSingle = (model: AIModelBenchmark) => {
    setCompareModelIds((prev) => {
      const baseline = [
        prev.find((id) => id !== model.id),
        "claude-opus-5-5-max-with-fallback",
        "gpt-6-2-astra-max",
        "deepseek-v4-1-flash-max",
      ].find((id): id is string => Boolean(id && id !== model.id));
      return [baseline ?? model.id, model.id];
    });
    setActiveTab("compare");
  };

  if (!isOpen) return null;

  const categories: {
    id: BenchmarkCategory;
    label: string;
    icon: React.FC<{ size?: number; className?: string }>;
    badge?: string;
  }[] = [
    { id: "overview", label: "Models", icon: BarChart3 },
    { id: "benchmarks", label: "Benchmarks", icon: BarChart3 },
    { id: "coding-agents", label: "Coding Agents", icon: Code2, badge: "Index v1.5" },
    {
      id: "leaderboard",
      label: "LLM Leaderboard",
      icon: Layers,
      badge: `${BENCHMARK_MODELS.length}`,
    },
    { id: "compare", label: "Compare", icon: GitCompare },
  ];

  const isLeaderboardSection = ["leaderboard", "compare"].includes(activeTab);

  return (
    <div
      {...(!isEmbedded ? { role: "dialog", "aria-modal": true } : {})}
      aria-label="Sara Analysis Benchmarks"
      className={
        isEmbedded
          ? "flex-1 w-full h-full min-w-0 bg-white flex flex-col font-sans select-none overflow-hidden text-neutral-900"
          : "fixed inset-0 z-50 bg-white flex flex-col font-sans select-none overflow-hidden text-neutral-900 animate-in fade-in duration-150"
      }
    >
      {/* ========================================================
          TOP NAVIGATION HEADER (Sara Analysis Official Bar)
          ======================================================== */}
      <header className="relative z-20 flex h-14 w-full shrink-0 items-center justify-between border-b border-neutral-200/70 bg-white px-4 md:px-6">
        {/* Left: Back to document (hidden when embedded or hideBackButton) */}
        {!isEmbedded && !hideBackButton && onClose ? (
          <div className="flex items-center z-10">
            <button
              type="button"
              onClick={onClose}
              title="Back to Document (Esc)"
              aria-label="Back to document"
              className="text-neutral-500 hover:text-neutral-900 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft size={18} strokeWidth={1.75} />
            </button>
          </div>
        ) : (
          <div className="w-10 shrink-0" />
        )}

        {/* Center: Main Navigation Tabs (Desktop) */}
        <nav
          aria-label="Benchmark Views"
          className="absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full bg-neutral-50/80 p-1 text-[12px] font-medium text-neutral-600 lg:flex"
        >
          {/* Models */}
          <button
            type="button"
            onClick={() => setActiveTab("overview")}
            aria-current={activeTab === "overview" ? "page" : undefined}
            className={`px-3.5 py-1.5 rounded-full transition-colors cursor-pointer ${
              activeTab === "overview"
                ? "font-semibold text-white bg-neutral-900 shadow-xs"
                : "hover:text-neutral-900 hover:bg-white"
            }`}
          >
            Models
          </button>

          {/* Benchmarks */}
          <button
            type="button"
            onClick={() => setActiveTab("benchmarks")}
            aria-current={activeTab === "benchmarks" ? "page" : undefined}
            className={`px-3.5 py-1.5 rounded-full transition-colors cursor-pointer ${
              activeTab === "benchmarks"
                ? "font-semibold text-white bg-neutral-900 shadow-xs"
                : "hover:text-neutral-900 hover:bg-white"
            }`}
          >
            Benchmarks
          </button>

          {/* Coding Agents */}
          <button
            type="button"
            onClick={() => setActiveTab("coding-agents")}
            aria-current={activeTab === "coding-agents" ? "page" : undefined}
            className={`px-3.5 py-1.5 rounded-full transition-colors cursor-pointer ${
              activeTab === "coding-agents"
                ? "font-semibold text-white bg-neutral-900 shadow-xs"
                : "hover:text-neutral-900 hover:bg-white"
            }`}
          >
            Coding Agents
          </button>

          {/* Leaderboard */}
          <button
            type="button"
            onClick={() => setActiveTab("leaderboard")}
            aria-current={activeTab === "leaderboard" ? "page" : undefined}
            className={`px-3.5 py-1.5 rounded-full transition-colors cursor-pointer ${
              activeTab === "leaderboard"
                ? "font-semibold text-white bg-neutral-900 shadow-xs"
                : "hover:text-neutral-900 hover:bg-white"
            }`}
          >
            Leaderboard
          </button>

          {/* Compare */}
          <button
            type="button"
            onClick={() => setActiveTab("compare")}
            aria-current={activeTab === "compare" ? "page" : undefined}
            className={`px-3.5 py-1.5 rounded-full transition-colors cursor-pointer ${
              activeTab === "compare"
                ? "font-semibold text-white bg-neutral-900 shadow-xs"
                : "hover:text-neutral-900 hover:bg-white"
            }`}
          >
            Compare
          </button>
        </nav>
      </header>

      {/* Mobile Responsive Pill Bar */}
      <nav
        aria-label="Benchmark views"
        className="flex h-12 items-center gap-2 overflow-x-auto border-b border-neutral-200/70 bg-white px-3 no-scrollbar shrink-0 lg:hidden"
      >
        {categories.map((cat) => {
          const Icon = cat.icon;
          const isActive = activeTab === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveTab(cat.id)}
              aria-current={isActive ? "page" : undefined}
              className={`px-3.5 py-1.5 min-h-[36px] rounded-full text-xs font-medium whitespace-nowrap flex items-center gap-1.5 transition-all shrink-0 cursor-pointer ${
                isActive
                  ? "bg-black text-white font-semibold shadow-2xs"
                  : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200/80"
              }`}
            >
              <Icon size={12} />
              <span>{cat.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Main Viewport Content Area */}
      <main
        ref={mainScrollRef}
        onScroll={(event) => {
          setShowScrollTop(event.currentTarget.scrollTop > 600);
        }}
        className="relative flex h-full min-w-0 flex-1 flex-col gap-6 overflow-y-auto bg-white p-4 no-scrollbar sm:gap-8 sm:p-6 lg:p-8"
      >
        {/* VIEW: BENCHMARKS (evaluation catalog with score charts) */}
        {activeTab === "benchmarks" && <BenchmarkCatalogView onSelectModel={handleSelectModel} />}

        {/* VIEW: MODELS (Overview charts) */}
        {activeTab === "overview" && (
          <ModelsOverviewView
            onSelectModel={(modelId) => {
              const m = getModelById(modelId);
              if (m) handleNavigateToModel(m);
            }}
          />
        )}

        {/* VIEW: CODING AGENTS (Sara Analysis Coding Agent Index) */}
        {activeTab === "coding-agents" && (
          <CodingAgentsView
            onSelectModel={(modelId) => {
              const m = getModelById(modelId) || getModelById(resolveCodingAgentToModelId(modelId));
              if (m) handleNavigateToModel(m);
            }}
            onBackToOverview={() => setActiveTab("overview")}
          />
        )}

        {/* LEADERBOARD SECTIONS (LLM, Head-to-Head Compare) */}
        {isLeaderboardSection && (
          <div
            className={`flex flex-col gap-6 w-full ${
              activeTab === "leaderboard"
                ? ""
                : activeTab === "compare"
                  ? "w-full max-w-7xl mx-auto"
                  : "max-w-7xl mx-auto"
            }`}
          >
            {/* Active Leaderboard View Body */}
            {activeTab === "leaderboard" && (
              <LLMLeaderboardView
                models={BENCHMARK_MODELS}
                selectedModelId={selectedModel?.id}
                onSelectModel={handleNavigateToModel}
                onNavigateToModels={handleNavigateToModel}
                onCompareSingle={handleCompareSingle}
                searchInputRef={searchInputRef}
              />
            )}

            {activeTab === "compare" && (
              <ModelComparator
                models={BENCHMARK_MODELS}
                initialModelIds={compareModelIds}
                onCompareChange={handleCompareChange}
              />
            )}
          </div>
        )}

        {showScrollTop && (
          <button
            type="button"
            onClick={() => mainScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })}
            aria-label="Back to top"
            className="fixed bottom-6 right-6 z-30 inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white/95 px-3.5 py-2 text-xs font-medium text-neutral-800 shadow-[0_6px_20px_rgba(15,23,42,0.12)] backdrop-blur-xs transition-all hover:bg-neutral-900 hover:text-white cursor-pointer"
          >
            <ArrowUp size={13} />
            <span>Top</span>
          </button>
        )}
      </main>

      {/* Model Detail Inspector Modal / Drawer */}
      <ModelDetailModal
        model={selectedModel}
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onCompare={handleCompareSingle}
      />

      {/* First-Time Welcome Intro Modal */}
      <BenchmarksIntroModal isOpen={isOpen && isIntroOpen} onClose={handleCloseIntro} />
    </div>
  );
};
