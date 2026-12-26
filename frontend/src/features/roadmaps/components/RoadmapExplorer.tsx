import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, Check, ChevronRight, Search, Star } from "lucide-react";
import { RoadmapPage } from "./RoadmapPage";
import { RoadmapIdProvider } from "./RoadmapIdContext";
import { getRoadmapPageById } from "../pages/catalog/index";
import { RoadmapPageSkeleton } from "../pages/RoadmapPage/LoadingSkeleton";
import { LearningPlanBuilder } from "./LearningPlanBuilder";
import { LearningPlanCapsule } from "./LearningPlanCapsule";
import { formatRoadmapPercent } from "./RoadmapStickyHeader";
import { useLearningPlanProgress } from "./useLearningPlanProgress";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import {
  ROADMAP_CATALOG,
  ROADMAP_CATALOG_BY_CATEGORY,
  type RoadmapCatalogEntry,
} from "../data/roadmapCatalog";
import {
  createEmptyLearningPlanSelection,
  loadLearningPlanSelection,
  saveLearningPlanSelection,
  type LearningPlanSelection,
} from "../services/learningPlanSelection";
import {
  loadRoadmapConceptIndex,
  searchRoadmapConcepts,
  type ConceptSearchMatch,
  type IndexedRoadmapConcept,
} from "../services/roadmapConceptSearch";
import {
  loadCatalogRoadmapProgress,
  type RoadmapProgressMap,
} from "../services/roadmapProgressStore";

interface RoadmapExplorerProps {
  onBack: () => void;
  isEmbedded?: boolean;
  onNavigateToChat?: (prompt?: string) => void;
}

type CatalogRoadmap = RoadmapCatalogEntry;

type CatalogCategory = "all" | "roles" | "skills" | "best-practices";

const ROLE_ROADMAPS = ROADMAP_CATALOG_BY_CATEGORY.role;
const SKILL_ROADMAPS = ROADMAP_CATALOG_BY_CATEGORY.skill;
const BEST_PRACTICE_ROADMAPS = ROADMAP_CATALOG_BY_CATEGORY["best-practice"];
const ALL_ROADMAPS = ROADMAP_CATALOG;

const ROADMAP_GRID_CLASS =
  "mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5";

export const RoadmapExplorer: React.FC<RoadmapExplorerProps> = ({
  onBack,
  isEmbedded = false,
  onNavigateToChat,
}) => {
  const { user } = useChatAuth();
  const userId = user?.uid;
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<CatalogCategory>("all");
  const [planOpen, setPlanOpen] = useState(false);
  const [returnToPlan, setReturnToPlan] = useState(false);
  const [planState, setPlanState] = useState(() => ({
    userId,
    selection: loadLearningPlanSelection(userId),
  }));
  const [selectedRoadmap, setSelectedRoadmap] = useState<CatalogRoadmap | null>(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const initialId = params.get("roadmap");
      if (initialId) {
        return ALL_ROADMAPS.find((entry) => entry.id === initialId) ?? null;
      }
    }
    return null;
  });
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(() => {
    if (typeof window !== "undefined") {
      return new URLSearchParams(window.location.search).get("topic");
    }
    return null;
  });
  const [conceptIndex, setConceptIndex] = useState<IndexedRoadmapConcept[] | null>(null);
  const [isConceptLoading, setIsConceptLoading] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const totalRoadmaps = ALL_ROADMAPS.length;
  const planSelection =
    planState.userId === userId ? planState.selection : createEmptyLearningPlanSelection();
  const planSelectionCount =
    (planSelection.primaryRoleId ? 1 : 0) +
    planSelection.skillIds.length +
    planSelection.bestPracticeIds.length;
  const planOverview = useLearningPlanProgress(planSelection, userId);

  useEffect(() => {
    setPlanState({ userId, selection: loadLearningPlanSelection(userId) });
  }, [userId]);

  useEffect(() => {
    if (planState.userId === userId) {
      saveLearningPlanSelection(userId, planState.selection);
    }
  }, [planState, userId]);

  const updatePlanSelection = (selection: LearningPlanSelection) => {
    setPlanState({ userId, selection });
  };

  const selectRoadmapAndSyncUrl = useCallback(
    (roadmap: CatalogRoadmap | null, topicId: string | null = null) => {
      setSelectedRoadmap(roadmap);
      setSelectedTopicId(roadmap ? topicId : null);
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        if (roadmap) {
          url.searchParams.set("roadmap", roadmap.id);
          if (topicId) url.searchParams.set("topic", topicId);
          else url.searchParams.delete("topic");
        } else {
          url.searchParams.delete("roadmap");
          url.searchParams.delete("topic");
        }
        window.history.replaceState(null, "", url.toString());
      }
    },
    []
  );

  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const roadmapId = params.get("roadmap");
      const topicId = params.get("topic");
      if (roadmapId) {
        const found = ALL_ROADMAPS.find((entry) => entry.id === roadmapId);
        setSelectedRoadmap(found ?? null);
        setSelectedTopicId(found ? topicId : null);
      } else {
        setSelectedRoadmap(null);
        setSelectedTopicId(null);
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const needle = query.trim().toLowerCase();

  useEffect(() => {
    if (needle.length < 2 || conceptIndex !== null) return;
    let cancelled = false;
    setIsConceptLoading(true);
    void loadRoadmapConceptIndex()
      .then((entries) => {
        if (!cancelled) setConceptIndex(entries);
      })
      .catch(() => {
        // Keep title search operational if chunk fails to load.
      })
      .finally(() => {
        if (!cancelled) setIsConceptLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [needle, conceptIndex]);

  const conceptMatches = useMemo<ConceptSearchMatch[]>(() => {
    if (!conceptIndex || needle.length < 2) return [];
    return searchRoadmapConcepts(conceptIndex, query, selectedCategory, 18);
  }, [conceptIndex, needle.length, query, selectedCategory]);

  const conceptMatchProgressByRoadmap = useMemo(() => {
    if (selectedRoadmap || !conceptMatches.length) return {};
    const map: Record<string, RoadmapProgressMap> = {};
    for (const match of conceptMatches) {
      if (!(match.roadmapId in map)) {
        map[match.roadmapId] = loadCatalogRoadmapProgress(match.roadmapId, userId);
      }
    }
    return map;
  }, [conceptMatches, selectedRoadmap, userId]);

  const handleOpenConceptMatch = (match: ConceptSearchMatch) => {
    const roadmap = ALL_ROADMAPS.find((entry) => entry.id === match.roadmapId);
    if (roadmap) {
      setReturnToPlan(false);
      selectRoadmapAndSyncUrl(roadmap, match.nodeId);
    }
  };
  const filterRoadmaps = (roadmaps: CatalogRoadmap[]) => {
    if (!needle) return roadmaps;
    return roadmaps.filter((roadmap) => roadmap.title.toLowerCase().includes(needle));
  };

  const handleOpenRoadmapFromPlan = (roadmapId: string, topicId?: string) => {
    const roadmap = ALL_ROADMAPS.find((entry) => entry.id === roadmapId);
    if (roadmap) {
      setReturnToPlan(true);
      selectRoadmapAndSyncUrl(roadmap, topicId ?? null);
    }
  };

  const handleSelectRelatedRoadmap = (roadmapId: string) => {
    const roadmap = ALL_ROADMAPS.find((entry) => entry.id === roadmapId);
    if (roadmap) selectRoadmapAndSyncUrl(roadmap);
  };

  const handleRoadmapBack = () => {
    selectRoadmapAndSyncUrl(null);
    if (returnToPlan) setPlanOpen(true);
  };

  const filteredRoles = filterRoadmaps(ROLE_ROADMAPS);
  const filteredSkills = filterRoadmaps(SKILL_ROADMAPS);
  const filteredBestPractices = filterRoadmaps(BEST_PRACTICE_ROADMAPS);
  const isSearching = needle.length > 0;

  const showRoles =
    (selectedCategory === "all" || selectedCategory === "roles") &&
    (!isSearching || filteredRoles.length > 0);
  const showSkills =
    (selectedCategory === "all" || selectedCategory === "skills") &&
    (!isSearching || filteredSkills.length > 0);
  const showBestPractices =
    (selectedCategory === "all" || selectedCategory === "best-practices") &&
    (!isSearching || filteredBestPractices.length > 0);

  const totalFilteredResults =
    (showRoles ? filteredRoles.length : 0) +
    (showSkills ? filteredSkills.length : 0) +
    (showBestPractices ? filteredBestPractices.length : 0);

  const hasResults = totalFilteredResults > 0;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        if (!selectedRoadmap && !planOpen) {
          event.preventDefault();
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
          if (conceptIndex === null) {
            void loadRoadmapConceptIndex()
              .then(setConceptIndex)
              .catch(() => undefined);
          }
        }
        return;
      }
      if (event.key !== "Escape") return;
      if (planOpen) {
        setPlanOpen(false);
      } else if (query.trim().length > 0) {
        setQuery("");
      } else if (selectedRoadmap) {
        selectRoadmapAndSyncUrl(null);
      } else if (!isEmbedded) {
        onBack();
      } else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedRoadmap, planOpen, conceptIndex, isEmbedded, onBack, query, selectRoadmapAndSyncUrl]);

  const renderRoadmapCard = (roadmap: CatalogRoadmap) => {
    const trackProgress = planOverview?.tracksById[roadmap.id];
    const hasProgress = Boolean(trackProgress && trackProgress.completed > 0);

    return (
      <button
        key={roadmap.id}
        type="button"
        onClick={() => selectRoadmapAndSyncUrl(roadmap)}
        className="group flex min-h-11 min-w-0 items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-[13px] font-medium leading-snug text-neutral-700 transition-colors duration-150 hover:bg-neutral-100 hover:text-neutral-950 active:bg-neutral-200 border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500/70"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="truncate group-hover:translate-x-0.5 transition-transform duration-150">
            {roadmap.title}
          </span>
          {roadmap.isPopular && (
            <span title="Popular roadmap" className="inline-flex shrink-0">
              <Star
                size={12}
                className="fill-neutral-500 text-neutral-500 transition-transform duration-150 group-hover:scale-110"
              />
            </span>
          )}
          {roadmap.isNew && (
            <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
              New
            </span>
          )}
        </div>
        <div className="ml-2 flex shrink-0 items-center gap-1.5">
          {hasProgress && trackProgress && (
            <span className="font-mono text-[10.5px] font-medium text-neutral-400 tabular-nums">
              {formatRoadmapPercent(trackProgress.completed, trackProgress.percent)}
            </span>
          )}
          <ArrowUpRight
            size={14}
            aria-hidden="true"
            className="text-neutral-400 opacity-0 transition-all duration-150 group-hover:translate-x-0.5 group-hover:opacity-100"
          />
        </div>
      </button>
    );
  };

  const selectedRoadmapView = selectedRoadmap
    ? (() => {
        const CustomRoadmapPage = getRoadmapPageById(selectedRoadmap.id);

        if (CustomRoadmapPage) {
          return (
            <div
              data-roadmap-detail-open="true"
              className={
                isEmbedded
                  ? "flex-1 w-full h-full min-w-0 relative overflow-y-auto overscroll-contain bg-white font-sans text-neutral-900"
                  : "fixed inset-0 z-[60] overflow-y-auto overscroll-contain bg-white font-sans text-neutral-900 animate-in fade-in duration-150"
              }
            >
              <Suspense fallback={<RoadmapPageSkeleton />}>
                <RoadmapIdProvider
                  roadmapId={selectedRoadmap.id}
                  initialTopicId={selectedTopicId ?? undefined}
                  isEmbedded={isEmbedded}
                  onNavigateToChat={onNavigateToChat}
                >
                  <CustomRoadmapPage
                    onBack={handleRoadmapBack}
                    backLabel={returnToPlan ? "Back to learning plan" : "Back to roadmaps"}
                    onSelectRoadmap={handleSelectRelatedRoadmap}
                  />
                </RoadmapIdProvider>
              </Suspense>
            </div>
          );
        }

        return (
          <div
            data-roadmap-detail-open="true"
            className={
              isEmbedded
                ? "flex-1 w-full h-full min-w-0 relative overflow-y-auto overscroll-contain bg-white font-sans text-neutral-900"
                : "fixed inset-0 z-[60] overflow-y-auto overscroll-contain bg-white font-sans text-neutral-900 animate-in fade-in duration-150"
            }
          >
            <RoadmapIdProvider
              roadmapId={selectedRoadmap.id}
              isEmbedded={isEmbedded}
              onNavigateToChat={onNavigateToChat}
            >
              <RoadmapPage
                roadmap={selectedRoadmap}
                onBack={handleRoadmapBack}
                backLabel={returnToPlan ? "Back to learning plan" : "Back to roadmaps"}
              />
            </RoadmapIdProvider>
          </div>
        );
      })()
    : null;

  if (planOpen) {
    return (
      <div className="relative flex h-full min-h-0 w-full flex-1 overflow-hidden bg-white">
        <div className={selectedRoadmap ? "hidden" : "absolute inset-0 z-10 overflow-y-auto"}>
          <LearningPlanBuilder
            catalog={ROADMAP_CATALOG}
            selection={planSelection}
            overview={planOverview}
            onChange={updatePlanSelection}
            onOpenRoadmap={handleOpenRoadmapFromPlan}
            onBack={() => {
              setReturnToPlan(false);
              setPlanOpen(false);
            }}
          />
        </div>
        {selectedRoadmap ? (
          <div className="absolute inset-0 z-20">{selectedRoadmapView}</div>
        ) : null}
      </div>
    );
  }

  if (selectedRoadmapView) return selectedRoadmapView;

  return (
    <div
      className={
        isEmbedded
          ? "explore-screen flex-1 w-full h-full min-w-0 relative overflow-y-auto overscroll-contain bg-white font-sans text-neutral-950"
          : "explore-screen fixed inset-0 z-[60] overflow-y-auto overscroll-contain bg-white font-sans text-neutral-950 animate-in fade-in duration-150"
      }
    >
      {!isEmbedded && (
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="fixed left-5 top-5 z-20 inline-flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:text-neutral-950 cursor-pointer"
        >
          <ArrowLeft size={16} strokeWidth={1.75} />
        </button>
      )}

      <div
        className={`mx-auto w-full max-w-[1440px] px-5 sm:px-8 lg:px-12 pb-24 ${isEmbedded ? "pt-1.5 md:pt-12" : "pt-16 sm:pt-20"}`}
      >
        <header className="flex flex-col gap-5 pb-2 sm:flex-row sm:items-end sm:justify-between sm:gap-10">
          <div className={`max-w-2xl ${isEmbedded ? "max-md:pl-10 sm:max-md:pl-7" : ""}`}>
            <h1 className="font-serif text-[46px] font-medium leading-[1.02] tracking-tight text-neutral-950 sm:text-[60px]">
              Roadmaps
            </h1>
            <p className="mt-4 max-w-xl text-[15px] leading-7 text-neutral-600 sm:text-[16px]">
              Explore {totalRoadmaps} paths for your next role, skill, or engineering challenge.
            </p>
          </div>
          <div className="flex w-full shrink-0 items-center justify-end gap-2 sm:mb-1 sm:w-auto">
            <label className="relative flex h-9 min-w-0 w-full max-w-[260px] items-center gap-2 rounded-full bg-neutral-100 px-3 text-neutral-500 transition-colors duration-200 focus-within:text-neutral-950 sm:w-[260px]">
              <Search size={15} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />
              <input
                ref={searchInputRef}
                type="search"
                autoComplete="off"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search roadmaps & topics"
                aria-label="Search roadmaps and topics"
                className="min-w-0 flex-1 bg-transparent text-[12.5px] text-neutral-950 outline-none placeholder:text-neutral-400 focus-visible:outline-none focus-visible:ring-0 [&::-webkit-search-cancel-button]:hidden"
              />
              {query.trim().length === 0 && (
                <kbd className="hidden shrink-0 rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-neutral-400 sm:inline-block">
                  ⌘K
                </kbd>
              )}
              {query.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  title="Clear (Esc)"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] text-neutral-400 transition-colors hover:bg-white hover:text-neutral-900"
                >
                  ✕
                </button>
              )}
            </label>
            <button
              type="button"
              onClick={() => setPlanOpen(true)}
              aria-label={`${planSelectionCount ? "Open your learning plan" : "Build a learning plan"}, ${planSelectionCount} ${planSelectionCount === 1 ? "track" : "tracks"} selected`}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-neutral-900 px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 focus-visible:ring-offset-2"
            >
              {planSelectionCount > 0 ? "My plan" : "Build"}{" "}
              <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Category Filter Tabs */}
        <div
          role="tablist"
          aria-label="Filter roadmaps by category"
          className="mt-6 inline-flex min-h-8 w-fit flex-wrap items-center gap-0.5 rounded-[8px] bg-[var(--surface-inset,#f2f2f2)] p-0.5 select-none border-0"
        >
          {(
            [
              { id: "all", label: `All (${totalRoadmaps})` },
              { id: "roles", label: `Roles (${ROLE_ROADMAPS.length})` },
              { id: "skills", label: `Skills (${SKILL_ROADMAPS.length})` },
              { id: "best-practices", label: `Best practices (${BEST_PRACTICE_ROADMAPS.length})` },
            ] as const
          ).map(({ id, label }) => {
            const active = selectedCategory === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedCategory(id)}
                className={`h-7 cursor-pointer rounded-[6px] px-2.5 text-[12px] leading-4 tracking-[-0.04px] transition-colors border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 ${
                  active
                    ? "bg-neutral-900 text-white font-[530]"
                    : "text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)] font-[440]"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Live Search Count Feedback */}
        {isSearching && (
          <div className="mt-4 flex items-center justify-between text-[11px] text-neutral-500 font-mono tabular-nums">
            <span>
              {totalFilteredResults === 0 &&
              needle.length >= 2 &&
              !isConceptLoading &&
              conceptMatches.length > 0 ? (
                <>
                  {conceptMatches.length} matching{" "}
                  {conceptMatches.length === 1 ? "topic" : "topics"} across {totalRoadmaps} roadmaps
                </>
              ) : (
                <>
                  Showing {totalFilteredResults} of {totalRoadmaps} roadmaps
                  {needle.length >= 2
                    ? isConceptLoading
                      ? " · Indexing topics…"
                      : ` · ${conceptMatches.length} matching ${conceptMatches.length === 1 ? "topic" : "topics"}`
                    : ""}
                </>
              )}
            </span>
            <button
              type="button"
              onClick={() => setQuery("")}
              className="text-neutral-500 hover:text-black underline underline-offset-2 transition-colors cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}

        <main className="mt-10 space-y-14 sm:mt-12 sm:space-y-16">
          {isSearching && conceptMatches.length > 0 && (
            <section
              aria-label="Matching topics across roadmaps"
              data-testid="roadmap-concept-results"
              className="py-1"
            >
              <div className="flex items-baseline justify-between gap-4">
                <h2 className="font-serif text-[30px] font-medium tracking-tight text-neutral-950 sm:text-[34px]">
                  Topics
                </h2>
                <span className="font-mono text-[11px] text-neutral-400 tabular-nums">
                  {conceptMatches.length} {conceptMatches.length === 1 ? "match" : "matches"}
                </span>
              </div>
              <div className="mt-5 grid grid-cols-1 gap-2 md:grid-cols-2">
                {conceptMatches.map((match) => {
                  const status =
                    conceptMatchProgressByRoadmap[match.roadmapId]?.[match.nodeId]?.status;
                  return (
                    <button
                      key={`${match.roadmapId}::${match.nodeId}`}
                      type="button"
                      data-component="task-tool-card"
                      data-testid="roadmap-concept-hit"
                      onClick={() => handleOpenConceptMatch(match)}
                      className="group flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-none border-0 bg-transparent p-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500"
                    >
                      <div
                        data-component="task-tool-surface"
                        className="flex min-w-0 flex-1 items-center gap-2 rounded-[8px] bg-[var(--surface-inset,#f2f2f2)] px-3 py-2 transition-colors group-hover:bg-[var(--surface-raised,#eaeaea)]"
                      >
                        {status === "completed" && (
                          <Check
                            size={12}
                            strokeWidth={2.4}
                            aria-hidden="true"
                            className="shrink-0 text-[var(--text-strong,#161616)]"
                          />
                        )}
                        {status === "in_progress" && (
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-neutral-700"
                          />
                        )}
                        <span className="truncate text-[13px] font-[530] leading-5 tracking-[-0.04px] text-[var(--text-strong,#161616)]">
                          {match.title}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[13px] font-[440] leading-5 tracking-[-0.04px] text-[var(--text-weak,#5c5c5c)]">
                          in {match.roadmapTitle}
                          {match.context ? ` · ${match.context}` : ""}
                        </span>
                      </div>
                      <div
                        data-component="task-tool-action"
                        className="-translate-x-1 flex w-0 shrink-0 items-center justify-center overflow-hidden text-[var(--text-muted,#808080)] opacity-0 transition-[width,margin,opacity,transform] duration-150 group-hover:ml-0.5 group-hover:w-4 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:ml-0.5 group-focus-visible:w-4 group-focus-visible:translate-x-0 group-focus-visible:opacity-100 [@media(hover:none)]:ml-0.5 [@media(hover:none)]:w-4 [@media(hover:none)]:translate-x-0 [@media(hover:none)]:opacity-100"
                      >
                        <ChevronRight size={13} aria-hidden="true" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
          {showRoles && (
            <section aria-label="Role-based roadmaps" className="py-1">
              <h2 className="font-serif text-[30px] font-medium tracking-tight text-neutral-950 sm:text-[34px]">
                Roles
              </h2>

              <div className={ROADMAP_GRID_CLASS}>{filteredRoles.map(renderRoadmapCard)}</div>
            </section>
          )}

          {showSkills && (
            <section aria-label="Skills roadmaps" className="py-1">
              <h2 className="font-serif text-[30px] font-medium tracking-tight text-neutral-950 sm:text-[34px]">
                Skills
              </h2>
              <div className={ROADMAP_GRID_CLASS}>{filteredSkills.map(renderRoadmapCard)}</div>
            </section>
          )}

          {showBestPractices && (
            <section aria-label="Best practices roadmaps" className="py-1">
              <h2 className="font-serif text-[30px] font-medium tracking-tight text-neutral-950 sm:text-[34px]">
                Best practices
              </h2>
              <div className={ROADMAP_GRID_CLASS}>
                {filteredBestPractices.map(renderRoadmapCard)}
              </div>
            </section>
          )}

          {isSearching && !hasResults && conceptMatches.length === 0 && !isConceptLoading && (
            <div className="flex min-h-[220px] flex-col items-center justify-center px-6 text-center">
              <p className="text-[14px] font-medium text-neutral-600">
                No roadmaps or topics match “{query.trim()}”
              </p>
              <button
                type="button"
                onClick={() => setQuery("")}
                className="mt-3 text-[13px] font-medium text-neutral-800 underline underline-offset-4 hover:text-black cursor-pointer"
              >
                Clear search
              </button>
            </div>
          )}
        </main>
      </div>
      {planOverview && (
        <LearningPlanCapsule
          overview={planOverview}
          onJumpToTopic={(roadmapId, nodeId) => {
            const roadmap = ALL_ROADMAPS.find((entry) => entry.id === roadmapId);
            if (roadmap) {
              setReturnToPlan(false);
              selectRoadmapAndSyncUrl(roadmap, nodeId);
            }
          }}
          onOpenPlan={() => setPlanOpen(true)}
        />
      )}
    </div>
  );
};

export default RoadmapExplorer;
