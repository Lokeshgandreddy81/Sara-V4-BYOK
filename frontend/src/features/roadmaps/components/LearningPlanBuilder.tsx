import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  ExternalLink,
  Pencil,
  Search,
  X,
} from "lucide-react";
import type { RoadmapCatalogEntry } from "../data/roadmapCatalog";
import type { LearningPlanProgressOverview } from "../services/learningPlanProgress";
import { formatRoadmapPercent } from "./RoadmapStickyHeader";
import {
  addBestPractice,
  addSkill,
  removeBestPractice,
  removeSkill,
  setPrimaryRole,
  type LearningPlanSelection,
} from "../services/learningPlanSelection";

export interface LearningPlanBuilderProps {
  catalog: RoadmapCatalogEntry[];
  selection: LearningPlanSelection;
  overview?: LearningPlanProgressOverview | null;
  onChange: (selection: LearningPlanSelection) => void;
  onOpenRoadmap: (roadmapId: string, topicId?: string) => void;
  onBack: () => void;
}

type PlanView = "builder" | "review";
type SelectableCategory = "role" | "skill" | "best-practice";

const CATEGORY_LABELS: Record<SelectableCategory, string> = {
  role: "Primary role",
  skill: "Skills",
  "best-practice": "Best practices",
};

function hasSelection(selection: LearningPlanSelection): boolean {
  return Boolean(
    selection.primaryRoleId || selection.skillIds.length || selection.bestPracticeIds.length
  );
}

function roadmapTitle(catalog: RoadmapCatalogEntry[], id: string | null): string | null {
  return id ? (catalog.find((entry) => entry.id === id)?.title ?? null) : null;
}

export const LearningPlanBuilder: React.FC<LearningPlanBuilderProps> = ({
  catalog,
  selection,
  overview,
  onChange,
  onOpenRoadmap,
  onBack,
}) => {
  const [view, setView] = useState<PlanView>(() =>
    hasSelection(selection) ? "review" : "builder"
  );
  const contentRef = useRef<HTMLDivElement>(null);
  const [queries, setQueries] = useState<Record<SelectableCategory, string>>({
    role: "",
    skill: "",
    "best-practice": "",
  });
  const [roleChangeNotice, setRoleChangeNotice] = useState("");

  useEffect(() => {
    contentRef.current?.scrollIntoView({ block: "start", behavior: "auto" });
  }, [view]);

  const groups = useMemo(
    () => ({
      role: catalog.filter((entry) => entry.category === "role"),
      skill: catalog.filter((entry) => entry.category === "skill"),
      "best-practice": catalog.filter((entry) => entry.category === "best-practice"),
    }),
    [catalog]
  );
  const primaryRole = roadmapTitle(catalog, selection.primaryRoleId);

  const updateQuery = (category: SelectableCategory, query: string) => {
    setQueries((current) => ({ ...current, [category]: query }));
  };

  const filteredEntries = (category: SelectableCategory) => {
    const query = queries[category].trim().toLocaleLowerCase();
    return groups[category]
      .filter((entry) => entry.title.toLocaleLowerCase().includes(query))
      .sort((left, right) => {
        const leftSelected =
          category === "role"
            ? selection.primaryRoleId === left.id
            : category === "skill"
              ? selection.skillIds.includes(left.id)
              : selection.bestPracticeIds.includes(left.id);
        const rightSelected =
          category === "role"
            ? selection.primaryRoleId === right.id
            : category === "skill"
              ? selection.skillIds.includes(right.id)
              : selection.bestPracticeIds.includes(right.id);
        if (leftSelected !== rightSelected) return Number(rightSelected) - Number(leftSelected);
        return left.title.localeCompare(right.title, undefined, { sensitivity: "base" });
      });
  };

  const toggleTrack = (category: "skill" | "best-practice", id: string) => {
    if (category === "skill") {
      onChange(
        selection.skillIds.includes(id) ? removeSkill(selection, id) : addSkill(selection, id)
      );
    } else {
      onChange(
        selection.bestPracticeIds.includes(id)
          ? removeBestPractice(selection, id)
          : addBestPractice(selection, id)
      );
    }
  };

  const toggleRole = (id: string) => {
    const nextSelection = setPrimaryRole(selection, id);
    if (nextSelection.primaryRoleId !== selection.primaryRoleId) {
      const nextTitle = roadmapTitle(catalog, id) ?? "that role";
      setRoleChangeNotice(
        selection.primaryRoleId
          ? `${nextTitle} replaced ${primaryRole ?? "your previous role"} as your primary role.`
          : `${nextTitle} is now your primary role.`
      );
      onChange(nextSelection);
    }
  };

  const renderSearch = (category: SelectableCategory) => (
    <label className="flex h-9 min-w-0 w-full items-center gap-2 rounded-full bg-neutral-50 px-3 text-neutral-500 transition-colors focus-within:bg-neutral-100 focus-within:text-neutral-900 sm:max-w-[250px]">
      <Search size={15} aria-hidden="true" className="shrink-0" />
      <span className="sr-only">Search {CATEGORY_LABELS[category].toLocaleLowerCase()}</span>
      <input
        type="search"
        value={queries[category]}
        onChange={(event) => updateQuery(category, event.target.value)}
        placeholder={`Search ${CATEGORY_LABELS[category].toLocaleLowerCase()}`}
        className="min-w-0 flex-1 bg-transparent text-sm text-neutral-900 outline-none placeholder:text-neutral-400 focus-visible:outline-none"
      />
      {queries[category] && (
        <button
          type="button"
          aria-label={`Clear ${CATEGORY_LABELS[category].toLocaleLowerCase()} search`}
          onClick={() => updateQuery(category, "")}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-white hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500"
        >
          <X size={13} aria-hidden="true" />
        </button>
      )}
    </label>
  );

  const renderTrackPicker = (category: "skill" | "best-practice") => {
    const entries = filteredEntries(category);
    const chosen = category === "skill" ? selection.skillIds : selection.bestPracticeIds;
    return (
      <section aria-labelledby={`learning-plan-${category}-heading`} className="min-w-0">
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2
              id={`learning-plan-${category}-heading`}
              className="font-serif text-2xl font-medium tracking-tight text-neutral-950"
            >
              {CATEGORY_LABELS[category]}
            </h2>
            <p className="mt-1 text-sm leading-6 text-neutral-600">
              {category === "skill"
                ? "Choose one or more skills to build alongside your role."
                : "Add practices that support how you want to work."}
            </p>
          </div>
          <div className="flex w-full items-center gap-3 sm:w-auto sm:justify-end">
            {renderSearch(category)}
          </div>
        </div>
        {entries.length ? (
          <div
            className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
            role="group"
            aria-label={CATEGORY_LABELS[category]}
          >
            {entries.map((entry) => {
              const isSelected = chosen.includes(entry.id);
              return (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => toggleTrack(category, entry.id)}
                  className={`inline-flex min-h-11 min-w-0 items-center gap-2.5 rounded-xl border px-3.5 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2 ${
                    isSelected
                      ? "border-neutral-400 bg-neutral-100 text-neutral-900"
                      : "border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300 hover:bg-neutral-50"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border ${
                      isSelected
                        ? "border-neutral-400 bg-neutral-200 text-neutral-700"
                        : "border-neutral-300 bg-white text-transparent"
                    }`}
                  >
                    <Check size={12} strokeWidth={2.25} />
                  </span>
                  <span className="min-w-0 flex-1 leading-5">{entry.title}</span>
                  {entry.isPopular && (
                    <span className="shrink-0 rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] text-neutral-500">
                      Popular
                    </span>
                  )}
                  {entry.isNew && (
                    <span className="shrink-0 rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] text-neutral-500">
                      New
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="py-3 text-sm text-neutral-500">
            No {CATEGORY_LABELS[category].toLocaleLowerCase()} match “{queries[category].trim()}”.
            Try another search.
          </p>
        )}
      </section>
    );
  };

  const renderSelectedGroup = (category: SelectableCategory, ids: string[]) => {
    const entries = ids
      .map((id) => catalog.find((entry) => entry.id === id))
      .filter((entry): entry is RoadmapCatalogEntry => Boolean(entry))
      .sort((left, right) =>
        left.title.localeCompare(right.title, undefined, { sensitivity: "base" })
      );

    if (!entries.length) return null;

    return (
      <section
        key={category}
        aria-label={CATEGORY_LABELS[category]}
        className={`min-w-0 ${category === "best-practice" ? "sm:col-span-2" : ""}`}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="font-serif text-lg font-medium tracking-tight text-neutral-950">
            {CATEGORY_LABELS[category]}
          </h3>
        </div>
        <ul
          className={`grid grid-cols-1 gap-2 ${category === "best-practice" ? "sm:grid-cols-2" : ""}`}
        >
          {entries.map((entry) => {
            const trackSummary = overview?.tracksById[entry.id];
            const effectiveTotal = trackSummary
              ? Math.max(0, trackSummary.total - trackSummary.skipped)
              : 0;

            return (
              <li
                key={entry.id}
                className="flex min-h-11 min-w-0 flex-col justify-center gap-2 rounded-xl border border-neutral-200 px-3 py-2.5 transition-colors hover:border-neutral-300"
              >
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <span className="min-w-0 flex-1 text-sm font-medium leading-5 text-neutral-900">
                    {entry.title}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Open ${entry.title} roadmap`}
                      onClick={() => onOpenRoadmap(entry.id)}
                      className="inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                    >
                      Open <ExternalLink size={12} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${entry.title} from your learning plan`}
                      onClick={() =>
                        category === "role"
                          ? onChange(setPrimaryRole(selection, null))
                          : toggleTrack(category, entry.id)
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                    >
                      <X size={15} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {trackSummary && effectiveTotal > 0 && (
                  <div className="space-y-2" data-testid={`plan-track-progress-${entry.id}`}>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11.5px] leading-4 text-neutral-500 tabular-nums">
                        <span>
                          {trackSummary.completed}/{effectiveTotal} ·{" "}
                          {formatRoadmapPercent(trackSummary.completed, trackSummary.percent)}
                        </span>
                      </div>
                      <div className="h-[2px] w-full overflow-hidden rounded-full bg-neutral-100">
                        <div
                          className="h-full bg-neutral-900 transition-[width] duration-200"
                          style={{
                            width:
                              trackSummary.completed > 0
                                ? `${Math.max(2, trackSummary.percent)}%`
                                : "0%",
                          }}
                        />
                      </div>
                    </div>
                    {trackSummary.nextTopic && (
                      <button
                        type="button"
                        onClick={() => onOpenRoadmap(entry.id, trackSummary.nextTopic!.nodeId)}
                        className="group flex min-h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] bg-[var(--surface-inset,#f2f2f2)] px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--surface-raised,#eaeaea)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500"
                      >
                        <span className="flex min-w-0 flex-1 items-baseline gap-1.5 text-[12.5px] leading-4 tracking-[-0.04px]">
                          <span className="shrink-0 font-[440] text-[var(--text-weak,#5c5c5c)]">
                            Next
                          </span>
                          <span className="truncate font-[530] text-[var(--text-strong,#161616)]">
                            {trackSummary.nextTopic.title}
                          </span>
                        </span>
                        <ChevronRight
                          size={13}
                          aria-hidden="true"
                          className="shrink-0 text-[var(--text-muted,#808080)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--text-strong,#161616)]"
                        />
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    );
  };

  return (
    <div ref={contentRef} className="min-h-full bg-white text-neutral-950">
      <div className="mx-auto w-full max-w-5xl px-5 pb-16 pt-1.5 sm:px-8 sm:pb-20 md:pt-12 lg:px-12">
        <div className="mb-8 flex items-center justify-between gap-3 max-md:pl-10 sm:max-md:pl-7">
          <button
            type="button"
            data-roadmap-inline-back="true"
            onClick={onBack}
            aria-label="Back to roadmaps"
            title="Back to roadmaps"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full text-neutral-600 transition-colors hover:bg-neutral-50 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 focus-visible:ring-offset-2"
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
          {view === "review" && hasSelection(selection) && (
            <button
              type="button"
              onClick={() => setView("builder")}
              className="inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500"
            >
              <Pencil size={14} aria-hidden="true" /> Edit plan
            </button>
          )}
        </div>

        <header className="mb-8 border-b border-neutral-100 pb-7 sm:mb-10 sm:pb-9">
          <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.16em] text-neutral-500">
            Roadmaps · Learning plan
          </p>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="font-serif text-[40px] font-medium leading-[1.04] tracking-tight text-neutral-950 sm:text-[52px]">
                {view === "review" ? "Your learning plan" : "Build your learning plan"}
              </h1>
              {view === "builder" && (
                <p className="mt-3 max-w-2xl text-[15px] leading-7 text-neutral-600">
                  Choose one primary role, then select as many skill and best-practice roadmaps as
                  you need.
                </p>
              )}
            </div>
          </div>
        </header>

        {view === "builder" ? (
          <main className="space-y-9 sm:space-y-11">
            <section aria-labelledby="learning-plan-role-heading">
              <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h2
                    id="learning-plan-role-heading"
                    className="font-serif text-2xl font-medium tracking-tight text-neutral-950"
                  >
                    Choose one primary role
                  </h2>
                  <p className="mt-1 text-sm leading-6 text-neutral-600">
                    Start with one role roadmap. You can change it at any time.
                  </p>
                </div>
                {renderSearch("role")}
              </div>
              {primaryRole && (
                <p className="mb-3 text-sm text-neutral-500">
                  <span className="font-medium text-neutral-900">{primaryRole}</span> is selected.
                  Choose another role to replace it.
                </p>
              )}
              <div
                className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
                role="radiogroup"
                aria-label="Choose one primary role"
              >
                {filteredEntries("role").map((entry) => {
                  const selected = selection.primaryRoleId === entry.id;
                  return (
                    <label
                      key={entry.id}
                      className={`inline-flex min-h-11 min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-2 text-sm transition-colors focus-within:outline-none focus-within:ring-2 focus-within:ring-neutral-400 focus-within:ring-offset-2 ${
                        selected
                          ? "border-neutral-400 bg-neutral-100 text-neutral-900"
                          : "border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300 hover:bg-neutral-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="learning-plan-primary-role"
                        value={entry.id}
                        checked={selected}
                        onChange={() => toggleRole(entry.id)}
                        className="sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className={`inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border ${
                          selected
                            ? "border-neutral-400 bg-neutral-200 text-neutral-700"
                            : "border-neutral-300 bg-white text-transparent"
                        }`}
                      >
                        {selected ? <Check size={11} strokeWidth={2.25} /> : null}
                      </span>
                      <span className="min-w-0 flex-1 font-medium leading-5">{entry.title}</span>
                    </label>
                  );
                })}
              </div>
              {!filteredEntries("role").length && (
                <p className="mt-3 py-3 text-sm text-neutral-500">
                  No roles match “{queries.role.trim()}”. Try another search.
                </p>
              )}
              <p className="sr-only" role="status" aria-live="polite">
                {roleChangeNotice}
              </p>
            </section>

            {renderTrackPicker("skill")}
            {renderTrackPicker("best-practice")}

            <section className="border-t border-neutral-100 pt-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="max-w-xl text-sm leading-6 text-neutral-600">
                  {selection.primaryRoleId
                    ? "Review your selections to open or refine them."
                    : "Choose a primary role to anchor your plan. You can add skills and best practices now, too."}
                </p>
                <button
                  type="button"
                  onClick={() => setView("review")}
                  disabled={!hasSelection(selection)}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-neutral-900 px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-neutral-200 disabled:text-neutral-500"
                >
                  Review plan <ArrowRight size={15} aria-hidden="true" />
                </button>
              </div>
            </section>
          </main>
        ) : (
          <main>
            {hasSelection(selection) ? (
              <>
                <section className="mb-7 flex flex-col gap-3 border-b border-neutral-100 pb-5 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h2 className="font-serif text-2xl font-medium tracking-tight text-neutral-950">
                      {primaryRole ? `${primaryRole} path` : "A path of your own"}
                    </h2>
                    {overview && overview.totalTopics > 0 && (
                      <p
                        data-testid="plan-overall-progress"
                        className="mt-1.5 text-[12.5px] text-neutral-500 tabular-nums"
                      >
                        {overview.completedTopics} of{" "}
                        {Math.max(0, overview.totalTopics - overview.skippedTopics)} topics done ·{" "}
                        {formatRoadmapPercent(overview.completedTopics, overview.percent)}
                      </p>
                    )}
                  </div>
                  {overview?.nextUpQueue[0] && (
                    <button
                      type="button"
                      data-testid="plan-resume-next-btn"
                      onClick={() =>
                        onOpenRoadmap(
                          overview.nextUpQueue[0]!.roadmapId,
                          overview.nextUpQueue[0]!.nodeId
                        )
                      }
                      className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-neutral-900 px-4 text-[13px] font-medium text-white transition-colors hover:bg-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 focus-visible:ring-offset-2"
                    >
                      <span className="max-w-[240px] truncate">
                        Resume: {overview.nextUpQueue[0].title}
                      </span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  )}
                </section>
                <div className="grid grid-cols-1 gap-x-6 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
                  {renderSelectedGroup(
                    "role",
                    selection.primaryRoleId ? [selection.primaryRoleId] : []
                  )}
                  {renderSelectedGroup("skill", selection.skillIds)}
                  {renderSelectedGroup("best-practice", selection.bestPracticeIds)}
                </div>
              </>
            ) : (
              <section className="py-10">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-neutral-500">
                  No tracks selected
                </p>
                <h2 className="mt-2 font-serif text-2xl font-medium tracking-tight text-neutral-950">
                  Start with a roadmap that matters to you.
                </h2>
                <p className="mt-2 max-w-md text-sm leading-6 text-neutral-600">
                  Choose one primary role, then add any skills and best practices you want to keep
                  together.
                </p>
                <button
                  type="button"
                  onClick={() => setView("builder")}
                  className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-full bg-neutral-900 px-4 text-sm font-medium text-white hover:bg-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 focus-visible:ring-offset-2"
                >
                  Choose roadmaps <ArrowRight size={14} aria-hidden="true" />
                </button>
              </section>
            )}
          </main>
        )}
      </div>
    </div>
  );
};

export default LearningPlanBuilder;
