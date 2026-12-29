import React, { useEffect, useState } from "react";
import { List, Minus, Plus } from "lucide-react";
import { BenchmarkBarCard, type MetricCardConfig } from "../overview/ModelsOverviewView";
import { CodingAgentIndexesFullChart } from "../overview/CodingAgentIndexesFullChart";
import { TokenUsageChartCard } from "./TokenUsageChartCard";
import { CostChartCard } from "./CostChartCard";
import { ExecutionTimeChartCard } from "./ExecutionTimeChartCard";
import { SafetyRefusalChartCard } from "./SafetyRefusalChartCard";
import { ArtificialAnalysisCodingAgentLeaderboard } from "./ArtificialAnalysisCodingAgentLeaderboard";
import { buildAaCodingAgentSummaryCardDatasets } from "../data/aaCodingAgentLeaderboard";

export interface CodingAgentsViewProps {
  onSelectModel?: (modelId: string) => void;
  onBackToOverview?: () => void;
}

const AA_SUMMARY_CARDS = buildAaCodingAgentSummaryCardDatasets();

const CODING_AGENT_METRIC_CARDS: {
  index: MetricCardConfig;
  time: MetricCardConfig;
  cost: MetricCardConfig;
} = {
  index: {
    title: "Coding Agent Index",
    subtitle: "Composite score",
    accentColor: "#736CD3",
    metricLabel: "Higher is better",
    ...AA_SUMMARY_CARDS.index,
  },
  time: {
    title: "Time per Task",
    subtitle: "Average agent wall time per task",
    accentColor: "#EAB308",
    metricLabel: "Lower is better",
    ...AA_SUMMARY_CARDS.time,
  },
  cost: {
    title: "Cost per Task",
    subtitle: "Average API cost per task (USD)",
    accentColor: "#F97316",
    metricLabel: "Lower is better",
    ...AA_SUMMARY_CARDS.cost,
  },
};

interface CodingAgentSection {
  id: string;
  label: string;
  isNew?: boolean;
}

const CODING_AGENT_SECTIONS: CodingAgentSection[] = [
  { id: "performance", label: "Sara Analysis Coding Index" },
  { id: "token-usage", label: "Token Usage" },
  { id: "cost", label: "Cost" },
  { id: "execution-time", label: "Execution Time" },
  { id: "safety-refusals", label: "Safety Refusals", isNew: true },
];

const DEFAULT_SECTION_ID = "performance";

const CODING_AGENT_FAQ_ITEMS: { q: string; a: string }[] = [
  {
    q: "Which coding agent ranks #1 in the Coding Agent Index?",
    a: "GitHub Copilot with Copilot Fusion (max) holds the #1 position on the Artificial Analysis Coding Agent Index v2.1 at 60.14% (60), leading across FrontierCode-AA 2.0 (45.78%), Terminal-Bench 4.1 (71.21%), and SWE-Atlas-QnA-AA (63.44%).",
  },
  {
    q: "What are the top-ranking coding agents?",
    a: "The top coding agents by AA Coding Agent Index v2.1 are: 1. GitHub Copilot - Copilot Fusion (max) (60.14%), 2. Antigravity CLI - Gemini 4 Neon (Xhigh) (58.64%), 3. Claude Code - Claude Fable 5.2 (Xhigh, Default Fallback) (58.47%), 4. Devin Fusion CLI - Claude Opus 5.5 Max + GPT-6 Luna High (58.40%), and 5. Claude Code - Claude Fable 5.2 (High, Default Fallback) (58.24%).",
  },
  {
    q: "What is the Sara Analysis Coding Agent Index?",
    a: "The headline Coding Agent Index reflects Artificial Analysis Coding Agent Index v2.1 across FrontierCode-AA 2.0, Terminal-Bench 4.1, and SWE-Atlas-QnA-AA, while the component drilldowns, distribution charts, and safety breakdowns continue to expose the 303-task DeepSWE v1.1, Terminal-Bench 4.0, and SWE-Atlas-QnA evaluation suite.",
  },
  {
    q: "Which benchmarks are included in the index right now?",
    a: "The AA v2.1 leaderboard index evaluates FrontierCode-AA 2.0, Terminal-Bench 4.1, and SWE-Atlas-QnA-AA with equal component weight. The component drilldown tabs and Cost/Execution Time breakdown sections cover DeepSWE v1.1 (113 tasks), Terminal-Bench 4.0 (66 tasks), and SWE-Atlas-QnA (124 tasks) — 303 tasks in total.",
  },
  {
    q: "What kinds of tasks are these benchmarks actually testing?",
    a: "The benchmark suite mixes several software-engineering task styles: repository Q&A tasks that focus on reading a codebase, understanding architecture or behavior, and producing a correct technical answer (SWE-Atlas-QnA); implementation and bug-fix tasks that require code changes and a make-a-patch-that-works outcome (DeepSWE v1.1); and terminal workflow tasks that test navigating a shell-driven environment, executing tools correctly, and completing multi-step command-line workflows (Terminal-Bench 4.0). All three benchmarks use binary task outcomes.",
  },
  {
    q: "How do Q&A-style tasks differ from implementation-style tasks?",
    a: "Q&A-style tasks emphasize repository understanding, code reading, tracing behavior, and producing a correct technical explanation. Implementation-style tasks are closer to shipping a working change: the agent has to understand the task, navigate the repository, edit files correctly, and satisfy an evaluator or test-based outcome under execution constraints. Those are related capabilities, but they are not identical — an agent can be strong at repository reasoning and still be weaker at reliable patch execution, or vice versa, which is one reason the composite index should be read alongside the per-benchmark chart.",
  },
  {
    q: "How are agents scored on each benchmark?",
    a: "This page reports task-normalized average pass@1. For each benchmark, we first average the three evaluated attempts for each task, then average those task-level scores so every task has equal weight. All current component outcomes are binary, and an attempt can complete cleanly and still score zero when it does not satisfy its verifier. SWE-Atlas-QnA binary pass/fail scoring is aligned with Scale AI's Task Resolve Rate methodology.",
  },
  {
    q: "How is the overall index weighted?",
    a: "The index is computed from DeepSWE v1.1, Terminal-Bench 4.0, and SWE-Atlas-QnA with equal weight per benchmark — the public methodology is a simple average across the three benchmark scores. Benchmark methodology can evolve as coverage improves, so comparability is best interpreted within the published benchmark suite and its current component set rather than as a timeless absolute score.",
  },
  {
    q: "What does execution time mean?",
    a: "Execution time on this page refers to the average agent wall time per task — how long the agent process was actively running, not just raw model latency. It includes time spent reasoning, issuing tool calls, reading and writing files, executing shell steps, and waiting on model responses, but excludes environment startup, verifier or judge time, and other harness overhead. An agent can therefore have a fast underlying model and still be slower overall if its workflow is longer or more tool-heavy.",
  },
  {
    q: "What does token usage mean, and why does it matter?",
    a: "The token-usage chart reports the published mean total tokens per task for each evaluated coding-agent configuration. The source leaderboard provides a total-token value, not input, cached-input, and output splits. Token counts can help compare how much model context an evaluated workflow uses, but they do not directly determine what an individual pays: provider pricing, caching, and subscription plans all affect cost.",
  },
  {
    q: "Why can a higher-index agent still be worse for my use case?",
    a: "A higher index score means stronger performance across the included benchmark mix, but it does not mean the agent is best for every workflow. The index is a balance across benchmark quality, not a direct measure of your specific latency, cost, tooling, or task-type priorities. Real-world choice still depends on whether your workflow looks more like repository Q&A, patching, or terminal execution, and on practical constraints such as IDE integration, model availability, and reliability.",
  },
  {
    q: "How realistic are these tasks, and what setup was used for each agent?",
    a: "These benchmarks measure coding-agent performance across repositories, tools, multi-step workflows, and evaluator-based outcomes. Results on this page reflect specific evaluated agent variants, not just generic product names: model choice, reasoning settings, and execution configuration can materially change outcomes, which is why a single agent family may appear in multiple variants in the results. Cost figures are based on current per-token API pricing and many users will access coding agent harnesses through subscription plans rather than pay-per-token.",
  },
];

const CodingAgentsFaq: React.FC = () => {
  const [openFaq, setOpenFaq] = useState<Record<number, boolean>>({});
  const toggleFaq = (idx: number) => {
    setOpenFaq((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  return (
    <section className="w-full flex flex-col gap-6 py-2 px-1">
      <h2 className="font-serif text-[22px] sm:text-[24px] font-normal text-neutral-900 tracking-tight leading-tight">
        Frequently Asked Questions
      </h2>

      <div className="border-t border-neutral-200 divide-y divide-neutral-200/80">
        {CODING_AGENT_FAQ_ITEMS.map((item, idx) => {
          const isOpen = Boolean(openFaq[idx]);
          return (
            <div key={idx} className="py-3.5">
              <button
                type="button"
                onClick={() => toggleFaq(idx)}
                className="w-full flex items-center justify-between text-left text-xs sm:text-[13px] font-semibold text-neutral-900 hover:text-[var(--accent-brand,#0047FF)] transition-colors cursor-pointer"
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
  );
};

export const CodingAgentsView: React.FC<CodingAgentsViewProps> = ({ onSelectModel }) => {
  const [activeSection, setActiveSection] = useState(DEFAULT_SECTION_ID);
  const [isSectionNavVisible, setIsSectionNavVisible] = useState(false);
  const [isSectionMenuOpen, setIsSectionMenuOpen] = useState(false);
  const handleSectionClick = (sectionId: string) => {
    setActiveSection(sectionId);
    document
      .getElementById(`coding-agent-${sectionId}`)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  useEffect(() => {
    const scrollRoot = document.getElementById("coding-agent-sections")?.closest("main") ?? null;
    const targets = CODING_AGENT_SECTIONS.map((section) =>
      document.getElementById(`coding-agent-${section.id}`)
    ).filter((target): target is HTMLElement => target instanceof HTMLElement);
    if (targets.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const topmostVisible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((left, right) => left.boundingClientRect.top - right.boundingClientRect.top)[0];
        if (topmostVisible) setActiveSection(topmostVisible.target.id.replace("coding-agent-", ""));
      },
      { root: scrollRoot, rootMargin: "-24px 0px -68% 0px", threshold: 0 }
    );

    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const scrollRoot = document.getElementById("coding-agent-sections")?.closest("main") ?? null;
    const indexChart = document.getElementById("coding-agent-index-chart");
    if (!indexChart) return;

    const updateVisibility = () => {
      const rootTop = scrollRoot?.getBoundingClientRect().top ?? 0;
      const hasPassedIndexChart = indexChart.getBoundingClientRect().bottom <= rootTop + 12;
      setIsSectionNavVisible(hasPassedIndexChart);
      if (!hasPassedIndexChart) setIsSectionMenuOpen(false);
    };

    updateVisibility();
    const scrollTarget: Window | HTMLElement = scrollRoot ?? window;
    scrollTarget.addEventListener("scroll", updateVisibility, { passive: true });
    window.addEventListener("resize", updateVisibility);
    return () => {
      scrollTarget.removeEventListener("scroll", updateVisibility);
      window.removeEventListener("resize", updateVisibility);
    };
  }, []);

  return (
    <div className="w-full max-w-[1560px] mx-auto pb-16 animate-in fade-in duration-150 px-3 sm:px-6">
      <div className="w-full max-w-[1080px] mx-auto flex flex-col gap-16 sm:gap-20 mb-20">
        <BenchmarkBarCard config={CODING_AGENT_METRIC_CARDS.index} />
        <BenchmarkBarCard config={CODING_AGENT_METRIC_CARDS.time} />
        <BenchmarkBarCard config={CODING_AGENT_METRIC_CARDS.cost} />
      </div>

      <div id="coding-agent-sections" className="flex flex-col gap-28 lg:gap-32">
        {/* Performance section */}
        <section id="coding-agent-performance" className="mx-auto w-full max-w-6xl scroll-mt-6">
          <div id="coding-agent-index-chart">
            <CodingAgentIndexesFullChart variant="performance" />
          </div>

          <div className="mt-16 flex flex-col gap-14">
            <ArtificialAnalysisCodingAgentLeaderboard onSelectModel={onSelectModel} />
          </div>
        </section>

        {/* Token Usage section */}
        <section id="coding-agent-token-usage" className="mx-auto w-full max-w-6xl scroll-mt-6">
          <TokenUsageChartCard />
        </section>

        {/* Cost section */}
        <section id="coding-agent-cost" className="mx-auto w-full max-w-6xl scroll-mt-6">
          <CostChartCard />
        </section>

        {/* Execution Time section */}
        <section id="coding-agent-execution-time" className="mx-auto w-full max-w-6xl scroll-mt-6">
          <ExecutionTimeChartCard />
        </section>

        {/* Safety Refusals section */}
        <section id="coding-agent-safety-refusals" className="mx-auto w-full max-w-6xl scroll-mt-6">
          <SafetyRefusalChartCard />
        </section>
      </div>

      {isSectionNavVisible && (
        <div className="fixed right-3 top-1/2 z-40 -translate-y-1/2 sm:right-5">
          <div className="relative">
            {isSectionMenuOpen && (
              <nav
                aria-label="Coding agent chart sections"
                className="absolute right-full top-1/2 mr-2 max-h-[70vh] w-52 -translate-y-1/2 overflow-y-auto border border-neutral-200 bg-white p-1 shadow-lg"
              >
                {CODING_AGENT_SECTIONS.map((section) => {
                  const isActive = activeSection === section.id;
                  return (
                    <button
                      key={section.id}
                      type="button"
                      onClick={() => {
                        handleSectionClick(section.id);
                        setIsSectionMenuOpen(false);
                      }}
                      aria-current={isActive ? "location" : undefined}
                      className={`block w-full px-2.5 py-1.5 text-left text-xs leading-5 transition-colors ${
                        isActive
                          ? "bg-neutral-100 text-neutral-900"
                          : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
                      }`}
                    >
                      {section.label}
                    </button>
                  );
                })}
              </nav>
            )}
            <button
              type="button"
              aria-label="Jump to coding agent chart section"
              aria-expanded={isSectionMenuOpen}
              aria-haspopup="true"
              onClick={() => setIsSectionMenuOpen((open) => !open)}
              className="flex h-8 w-8 items-center justify-center border border-neutral-200 bg-white/90 text-neutral-600 shadow-sm transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-500"
            >
              <List size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <CodingAgentsFaq />
    </div>
  );
};
