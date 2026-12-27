import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  Circle,
  ExternalLink,
  Heart,
  Maximize2,
  Minimize2,
  Minus,
  X,
} from "lucide-react";
import {
  getCachedRoleNodeGuides,
  loadRoleNodeGuides,
  resolveNodeGuide,
  type RoadmapFreeResource,
  type RoadmapNodeGuide,
  type RoadmapResourceKind,
  type RoleNodeGuideMap,
} from "../data/nodeGuides";
import { getRoadmapCatalogEntry } from "../data/roadmapCatalog";
import type { RoadmapTopicDescriptor, RoadmapTopicStatus } from "../services/roadmapProgressStore";
import { useRoadmapId } from "./RoadmapIdContext";
import {
  RoadmapTopicChatComposer,
  RoadmapTopicChatThread,
  useRoadmapTopicChat,
} from "./RoadmapTopicChatPanel";

export interface RoadmapTopicInspectorProps {
  topic: RoadmapTopicDescriptor;
  roadmapTitle: string;
  roadmapId?: string;
  nodeGuide?: RoadmapNodeGuide | null;
  status: RoadmapTopicStatus;
  /** @deprecated Notes input removed from inspector; kept optional for caller compatibility. */
  note?: string;
  /** @deprecated Proof-of-work input removed from inspector; kept optional for caller compatibility. */
  proofUrl?: string;
  /** Provisional /diagnose record for this node ("Checked {date} · gap: …"), or null. */
  diagnosisLine?: string | null;
  diagnosisNextStep?: string;
  topicIndex?: number;
  totalTopics?: number;
  hasPrevious?: boolean;
  hasNext?: boolean;
  onSelectPrevious?: () => void;
  onSelectNext?: () => void;
  onChangeStatus: (status: RoadmapTopicStatus) => void;
  availableStatuses?: readonly RoadmapTopicStatus[];
  /** @deprecated Notes input removed from inspector; kept optional for caller compatibility. */
  onChangeNote?: (note: string) => void;
  /** @deprecated Proof-of-work input removed from inspector; kept optional for caller compatibility. */
  onChangeProofUrl?: (proofUrl: string) => void;
  onOpenLinkedRoadmap?: (roadmapId: string) => void;
  onOpenChapter?: (row: number) => void;
  onClose: () => void;
  onResizeStart?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onResizeByKeyboard?: (delta: number) => void;
  inspectorWidth?: number;
  inspectorMinWidth?: number;
  inspectorMaxWidth?: number;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
}

const STATUS_OPTIONS: ReadonlyArray<{ id: RoadmapTopicStatus; label: string }> = [
  { id: "todo", label: "To do" },
  { id: "in_progress", label: "In progress" },
  { id: "completed", label: "Done" },
  { id: "skipped", label: "Skip" },
];

const IMPORTANCE_LABELS: Record<NonNullable<RoadmapTopicDescriptor["importance"]>, string> = {
  personal: "Recommended path",
  alternative: "Alternative option",
  optional: "Optional / order flexible",
};

const IMPACT_LABELS: Record<NonNullable<RoadmapTopicDescriptor["impact"]>, string> = {
  critical: "Critical",
  high: "High impact",
  audit: "Audit check",
  recommended: "Recommended",
};

const RESOURCE_BADGE_STYLES: Record<RoadmapResourceKind, { label: string; className: string }> = {
  roadmap: {
    label: "Roadmap",
    className: "bg-neutral-900 text-white",
  },
  official: {
    label: "Official",
    className: "bg-emerald-100 text-emerald-900",
  },
  docs: {
    label: "Docs",
    className: "bg-sky-100 text-sky-900",
  },
  article: {
    label: "Article",
    className: "bg-amber-200/90 text-amber-950",
  },
  video: {
    label: "Video",
    className: "bg-purple-200/90 text-purple-950",
  },
  course: {
    label: "Course",
    className: "bg-indigo-100 text-indigo-900",
  },
};

function statusDisplayLabel(status: RoadmapTopicStatus): string {
  if (status === "in_progress") return "In progress";
  if (status === "completed") return "Done";
  if (status === "skipped") return "Skipped";
  return "To do";
}

function StatusGlyph({ status }: { status: RoadmapTopicStatus }) {
  if (status === "completed") {
    return <Check size={14} strokeWidth={2.25} className="text-neutral-900" />;
  }
  if (status === "in_progress") {
    return (
      <span
        className="inline-flex h-3 w-3 items-center justify-center rounded-full border-[1.75px] border-neutral-900"
        aria-hidden="true"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-neutral-900" />
      </span>
    );
  }
  if (status === "skipped") {
    return <Minus size={14} strokeWidth={2} className="text-neutral-400" />;
  }
  return <Circle size={12} strokeWidth={1.75} className="text-neutral-400" />;
}

export const RoadmapTopicInspector: React.FC<RoadmapTopicInspectorProps> = ({
  topic,
  roadmapTitle,
  roadmapId: explicitRoadmapId,
  nodeGuide: explicitNodeGuide,
  status,
  diagnosisLine,
  diagnosisNextStep,
  topicIndex,
  totalTopics,
  hasPrevious = false,
  hasNext = false,
  onSelectPrevious,
  onSelectNext,
  onChangeStatus,
  availableStatuses,
  onOpenLinkedRoadmap,
  onOpenChapter,
  onClose,
  onResizeStart,
  onResizeByKeyboard,
  inspectorWidth,
  inspectorMinWidth = 340,
  inspectorMaxWidth = 920,
  isExpanded = false,
  onToggleExpand,
}) => {
  const asideRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const [isMobileModal, setIsMobileModal] = useState(false);

  const activeRoadmapId = useRoadmapId(explicitRoadmapId);
  const [roleGuides, setRoleGuides] = useState<RoleNodeGuideMap | null>(() =>
    getCachedRoleNodeGuides(activeRoadmapId)
  );

  useEffect(() => {
    if (explicitNodeGuide !== undefined) return;
    let cancelled = false;
    const cached = getCachedRoleNodeGuides(activeRoadmapId);
    setRoleGuides(cached);
    if (!activeRoadmapId || cached) return;

    void loadRoleNodeGuides(activeRoadmapId).then((loaded) => {
      if (!cancelled) {
        setRoleGuides(loaded);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeRoadmapId, explicitNodeGuide]);

  const resolvedGuide = useMemo<RoadmapNodeGuide | null>(() => {
    if (explicitNodeGuide !== undefined) return explicitNodeGuide;
    return resolveNodeGuide(roleGuides, topic.id, topic.title);
  }, [explicitNodeGuide, roleGuides, topic.id, topic.title]);

  const topicChat = useRoadmapTopicChat({
    roadmapId: activeRoadmapId,
    roadmapTitle,
    topic,
    nodeGuide: resolvedGuide,
  });
  const [showChatView, setShowChatView] = useState(false);

  useEffect(() => {
    setShowChatView(false);
  }, [topic.id]);

  const isChatMode = showChatView && topicChat.hasChat;

  const handleSendTopicChat = (overridePrompt?: string) => {
    setShowChatView(true);
    void topicChat.send(overridePrompt);
  };

  useEffect(() => {
    const media = window.matchMedia("(max-width: 1279px)");
    const update = () => setIsMobileModal(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!isMobileModal) return;
    const drawer = asideRef.current;
    if (!drawer) return;

    triggerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const previousInert = new Map<HTMLElement, boolean>();
    let current: HTMLElement = drawer;
    while (current.parentElement) {
      const parent = current.parentElement;
      for (const sibling of Array.from(parent.children)) {
        if (sibling === current || !(sibling instanceof HTMLElement)) continue;
        previousInert.set(sibling, sibling.inert);
        sibling.inert = true;
      }
      current = parent;
    }

    return () => {
      for (const [element, wasInert] of previousInert) element.inert = wasInert;
      if (triggerRef.current?.isConnected) triggerRef.current.focus();
    };
  }, [isMobileModal]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.isContentEditable);

      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
        return;
      }

      if (!isEditingText && event.key === "ArrowUp" && hasPrevious && onSelectPrevious) {
        event.preventDefault();
        onSelectPrevious();
        return;
      }

      if (!isEditingText && event.key === "ArrowDown" && hasNext && onSelectNext) {
        event.preventDefault();
        onSelectNext();
        return;
      }

      if (!isMobileModal || event.key !== "Tab") return;
      const drawer = asideRef.current;
      if (!drawer) return;
      const focusable = Array.from(
        drawer.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) {
        event.preventDefault();
        drawer.focus();
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (
        event.shiftKey &&
        (document.activeElement === first || !drawer.contains(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !drawer.contains(document.activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [hasNext, hasPrevious, isMobileModal, onClose, onSelectNext, onSelectPrevious]);

  const linkedCatalogEntry = topic.linkedRoadmapId
    ? getRoadmapCatalogEntry(topic.linkedRoadmapId)
    : undefined;

  const contextSegments = [
    topic.sectionTitle,
    topic.stageTitle && topic.stageTitle !== topic.title ? topic.stageTitle : undefined,
    topic.groupTitle && topic.groupTitle !== topic.title ? topic.groupTitle : undefined,
  ].filter(Boolean);

  const visibleStatusOptions = availableStatuses?.length
    ? STATUS_OPTIONS.filter((opt) => availableStatuses.includes(opt.id))
    : STATUS_OPTIONS;

  const overviewText = resolvedGuide?.description || topic.summary || null;

  const freeResources = useMemo<RoadmapFreeResource[]>(() => {
    const items: RoadmapFreeResource[] = [];
    const seen = new Set<string>();

    const pushUnique = (item: RoadmapFreeResource) => {
      const key = item.roadmapId ? `roadmap:${item.roadmapId}` : `url:${item.url ?? item.title}`;
      if (seen.has(key)) return;
      seen.add(key);
      items.push(item);
    };

    if (topic.linkedRoadmapId && onOpenLinkedRoadmap) {
      pushUnique({
        kind: "roadmap",
        title: `Visit Dedicated ${linkedCatalogEntry?.title ?? topic.title} Roadmap`,
        roadmapId: topic.linkedRoadmapId,
      });
    }

    for (const resource of resolvedGuide?.resources ?? []) {
      if (resource.roadmapId && !onOpenLinkedRoadmap) continue;
      if (!resource.roadmapId && !resource.url) continue;
      pushUnique(resource);
    }

    return items;
  }, [
    linkedCatalogEntry?.title,
    onOpenLinkedRoadmap,
    resolvedGuide,
    topic.linkedRoadmapId,
    topic.title,
  ]);

  return (
    <aside
      ref={asideRef}
      role={isMobileModal ? "dialog" : "region"}
      aria-modal={isMobileModal ? true : undefined}
      tabIndex={-1}
      aria-labelledby="roadmap-topic-inspector-title"
      data-testid="roadmap-topic-inspector"
      className="roadmap-inspector-pane fixed inset-0 z-[70] flex min-h-0 flex-col border-l border-neutral-200 bg-white text-neutral-900"
    >
      {onResizeStart && !isExpanded && (
        <div
          role="separator"
          aria-label="Resize topic inspector"
          aria-orientation="vertical"
          aria-valuemin={inspectorMinWidth}
          aria-valuemax={inspectorMaxWidth}
          aria-valuenow={inspectorWidth ?? 440}
          tabIndex={0}
          onPointerDown={onResizeStart}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") {
              event.preventDefault();
              onResizeByKeyboard?.(24);
            } else if (event.key === "ArrowRight") {
              event.preventDefault();
              onResizeByKeyboard?.(-24);
            }
          }}
          className="roadmap-inspector-resizer absolute inset-y-0 left-0 z-10 hidden w-2 cursor-col-resize touch-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-neutral-400"
        />
      )}

      {/* OpenCode 32px top status bar */}
      <header className="shrink-0 border-b border-neutral-100">
        <div
          data-component="roadmap-topic-bar"
          className="flex h-8 min-w-0 items-center gap-2 bg-white px-3 text-xs font-[440] leading-4 tracking-[-0.04px] text-neutral-500"
        >
          <span className="flex h-4 w-4 shrink-0 items-center justify-center" aria-hidden="true">
            <StatusGlyph status={status} />
          </span>
          <div className="flex min-w-0 flex-1 items-center gap-1.5 whitespace-nowrap tabular-nums">
            <span className="shrink-0 font-[530] text-[var(--text-strong,#161616)]">
              {statusDisplayLabel(status)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{roadmapTitle}</span>
            {typeof topicIndex === "number" &&
              typeof totalTopics === "number" &&
              totalTopics > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="shrink-0">
                    {topicIndex + 1} / {totalTopics}
                  </span>
                </>
              )}
            {typeof topic.estimatedMinutes === "number" && (
              <>
                <span aria-hidden="true">·</span>
                <span className="shrink-0">~{topic.estimatedMinutes}m</span>
              </>
            )}
          </div>
          {topicChat.hasChat && !isChatMode && (
            <button
              type="button"
              onClick={() => setShowChatView(true)}
              className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--border-weak)] bg-[var(--surface-inset,#f2f2f2)] px-2.5 text-[11.5px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-raised,#fafafa)]"
            >
              <span>Chat ({topicChat.messages.length})</span>
            </button>
          )}
          {onToggleExpand && !isMobileModal && (
            <button
              type="button"
              data-testid="roadmap-inspector-expand"
              aria-label={isExpanded ? "Collapse panel" : "Expand panel"}
              aria-pressed={isExpanded}
              title={isExpanded ? "Restore width" : "Expand panel"}
              onClick={onToggleExpand}
              className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-neutral-500 transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500"
            >
              {isExpanded ? (
                <Minimize2 size={13} aria-hidden="true" />
              ) : (
                <Maximize2 size={13} aria-hidden="true" />
              )}
            </button>
          )}
          <button
            ref={closeButtonRef}
            type="button"
            aria-label="Close topic inspector"
            title="Close inspector (Esc)"
            onClick={onClose}
            className="inline-flex h-7 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[6px] px-2 text-xs text-neutral-500 transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500"
          >
            {isMobileModal ? (
              <>
                <ArrowLeft size={13} aria-hidden="true" />
                <span>Map</span>
              </>
            ) : (
              <X size={14} aria-hidden="true" />
            )}
          </button>
        </div>

        {!isChatMode && (
          <div className="px-5 py-4 sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-neutral-500">
                {topic.kind === "stage"
                  ? "Milestone"
                  : topic.kind === "group"
                    ? "Topic group"
                    : topic.kind === "checkpoint"
                      ? "Checkpoint project"
                      : topic.kind === "chapter"
                        ? `Chapter ${topic.chapterNumber ?? topic.row ?? ""}`.trim()
                        : "Topic"}
              </span>
              {topic.importance && (
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-600">
                  {IMPORTANCE_LABELS[topic.importance]}
                </span>
              )}
              {topic.impact && (
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-700">
                  {IMPACT_LABELS[topic.impact]}
                </span>
              )}
              {topic.difficulty && (
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-600">
                  {topic.difficulty}
                </span>
              )}
            </div>

            <h2
              id="roadmap-topic-inspector-title"
              className="mt-2 font-serif text-[24px] font-medium leading-[1.18] tracking-tight text-neutral-950"
            >
              {topic.title}
            </h2>

            {contextSegments.length > 0 && (
              <p className="mt-1.5 text-[12px] leading-5 text-neutral-500">
                {contextSegments.join(" · ")}
              </p>
            )}
          </div>
        )}
      </header>

      {/* Scrollable inspector body — flips cleanly to full-height Topic Chat once triggered */}
      {isChatMode ? (
        <RoadmapTopicChatThread
          topicTitle={topic.title}
          messages={topicChat.messages}
          isStreaming={topicChat.isStreaming}
          startedAt={topicChat.startedAt}
          onBackToGuide={() => setShowChatView(false)}
          onReset={() => {
            topicChat.reset();
            setShowChatView(false);
          }}
        />
      ) : (
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 sm:px-6">
          {/* Progress status switcher */}
          <section aria-label="Progress status">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-neutral-500">
                Progress
              </h3>
            </div>
            <div
              role="radiogroup"
              aria-label="Topic progress"
              className={`grid gap-1 rounded-[8px] bg-[var(--surface-inset,#f2f2f2)] p-1 ${
                visibleStatusOptions.length === 3 ? "grid-cols-3" : "grid-cols-4"
              }`}
            >
              {visibleStatusOptions.map((option) => {
                const active = status === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onChangeStatus(option.id)}
                    className={`min-h-8 cursor-pointer rounded-[6px] px-2 py-1 text-[12px] leading-5 tracking-[-0.04px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 ${
                      active
                        ? "bg-neutral-900 font-[530] text-white"
                        : "font-[440] text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-white/70 hover:text-[var(--text-strong,#161616)]"
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
            {diagnosisLine && (
              <div
                data-testid="roadmap-topic-diagnosis"
                className="mt-2 rounded-[8px] border border-neutral-200 px-3 py-2 text-[12px] leading-5 text-neutral-600"
              >
                <p className="tabular-nums">
                  <span className="mr-1.5 inline-flex items-center rounded-full border border-neutral-300 px-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-neutral-500">
                    /diagnose
                  </span>
                  {diagnosisLine}
                </p>
                {diagnosisNextStep && (
                  <p className="mt-1 text-neutral-500">Next: {diagnosisNextStep}</p>
                )}
              </div>
            )}
          </section>

          {/* Node overview / topic info */}
          {(overviewText ||
            topic.noteAfter ||
            (topic.projectIdea && topic.kind !== "checkpoint")) && (
            <section
              aria-label="Topic overview"
              data-testid="roadmap-topic-overview"
              className="space-y-2.5"
            >
              {overviewText && (
                <p className="text-[13.5px] leading-6 text-neutral-700">{overviewText}</p>
              )}
              {topic.noteAfter && (
                <p className="rounded-[8px] border border-neutral-100 bg-neutral-50/80 px-3.5 py-2.5 text-[13px] leading-6 text-neutral-600">
                  {topic.noteAfter}
                </p>
              )}
              {topic.projectIdea && topic.kind !== "checkpoint" && (
                <div className="rounded-[8px] border border-dashed border-neutral-300 bg-white px-3.5 py-2.5">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-neutral-500">
                    Checkpoint project
                  </span>
                  <p className="mt-1 text-[13px] font-medium leading-5 text-neutral-900">
                    {topic.projectIdea}
                  </p>
                </div>
              )}
            </section>
          )}

          {/* Free Resources card */}
          {freeResources.length > 0 && (
            <section
              aria-label="Free Resources"
              data-testid="roadmap-free-resources"
              className="rounded-xl border border-neutral-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
            >
              <div className="mb-3 flex items-center gap-2">
                <Heart
                  size={14}
                  className="shrink-0 fill-emerald-600 text-emerald-700"
                  aria-hidden="true"
                />
                <h3 className="text-[13px] font-semibold tracking-tight text-emerald-700">
                  Free Resources
                </h3>
              </div>
              <ul className="space-y-2.5">
                {freeResources.map((resource) => {
                  const badge = RESOURCE_BADGE_STYLES[resource.kind];
                  if (resource.roadmapId && onOpenLinkedRoadmap) {
                    return (
                      <li key={`roadmap:${resource.roadmapId}`}>
                        <button
                          type="button"
                          onClick={() => onOpenLinkedRoadmap(resource.roadmapId!)}
                          className="group flex w-full cursor-pointer items-center gap-2.5 rounded-md text-left text-[13px] leading-5 text-neutral-900 transition-colors hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                        >
                          <span
                            className={`inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[10.5px] font-semibold leading-4 ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                          <span className="min-w-0 flex-1 underline decoration-neutral-300 underline-offset-2 group-hover:decoration-neutral-900">
                            {resource.title}
                          </span>
                          <ChevronRight
                            size={13}
                            className="shrink-0 text-neutral-400 transition-transform group-hover:translate-x-0.5 group-hover:text-neutral-900"
                            aria-hidden="true"
                          />
                        </button>
                      </li>
                    );
                  }

                  return (
                    <li key={`url:${resource.url ?? resource.title}`}>
                      <a
                        href={resource.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group flex items-center gap-2.5 rounded-md text-[13px] leading-5 text-neutral-900 transition-colors hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                      >
                        <span
                          className={`inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[10.5px] font-semibold leading-4 ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        <span className="min-w-0 flex-1 underline decoration-neutral-300 underline-offset-2 group-hover:decoration-neutral-900">
                          {resource.title}
                        </span>
                        <ExternalLink
                          size={12}
                          className="shrink-0 text-neutral-400 opacity-70 transition-opacity group-hover:opacity-100 group-hover:text-neutral-900"
                          aria-hidden="true"
                        />
                      </a>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Chapter reader metadata (for RoadmapCanvas chapters) */}
          {(typeof topic.chapterNumber === "number" || typeof topic.startPage === "number") && (
            <section aria-label="Chapter metadata">
              <h3 className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-neutral-500">
                Source details
              </h3>
              <div className="divide-y divide-neutral-100 rounded-[8px] border border-neutral-100 bg-neutral-50/50 text-[12.5px]">
                {typeof topic.chapterNumber === "number" && (
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="text-neutral-500">Chapter</span>
                    <span className="font-medium tabular-nums text-neutral-900">
                      {topic.chapterNumber}
                    </span>
                  </div>
                )}
                {typeof topic.startPage === "number" && (
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="text-neutral-500">Pages</span>
                    <span className="font-medium tabular-nums text-neutral-900">
                      p. {topic.startPage}–{topic.endPage ?? topic.startPage}
                    </span>
                  </div>
                )}
                {typeof topic.estimatedMinutes === "number" && (
                  <div className="flex items-center justify-between px-3 py-2">
                    <span className="text-neutral-500">Read time</span>
                    <span className="inline-flex items-center gap-1.5 font-medium tabular-nums text-neutral-900">
                      <BookOpen size={12} className="text-neutral-400" />~{topic.estimatedMinutes}{" "}
                      min
                    </span>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Subtopics list when present */}
          {topic.subTopics && topic.subTopics.length > 0 && (
            <section aria-label="Key subtopics">
              <h3 className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-neutral-500">
                Subtopics ({topic.subTopics.length})
              </h3>
              <ul className="space-y-1.5">
                {topic.subTopics.map((sub) => (
                  <li
                    key={sub.id}
                    className="rounded-[8px] bg-[var(--surface-inset,#f2f2f2)] px-3 py-2 text-[13px] font-[440] leading-5 tracking-[-0.04px] text-[var(--text-strong,#161616)]"
                  >
                    {sub.text}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {/* Pinned footer — direct Topic Chat composer */}
      <footer className="shrink-0 border-t border-[var(--border-weak)] bg-[var(--surface-base,#ffffff)] px-5 py-3 sm:px-6">
        <div className={`space-y-2 ${isExpanded ? "mx-auto w-full max-w-3xl" : ""}`}>
          {!isChatMode && onOpenChapter && typeof topic.row === "number" && (
            <button
              type="button"
              onClick={() => onOpenChapter(topic.row!)}
              className="flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-neutral-900 px-4 text-[12.5px] font-medium text-white transition-colors hover:bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 focus-visible:ring-offset-2"
            >
              <span>
                Read Chapter {topic.chapterNumber || topic.row} (p. {topic.startPage || 1})
              </span>
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          )}

          <RoadmapTopicChatComposer
            topicTitle={topic.title}
            value={topicChat.draft}
            onChange={topicChat.setDraft}
            onSubmit={handleSendTopicChat}
            onStop={topicChat.stop}
            isStreaming={topicChat.isStreaming}
            showQuickPrompts={!isChatMode}
            models={topicChat.modelOptions}
            selectedModelId={topicChat.selectedModelId}
            onSelectModel={topicChat.setSelectedModelId}
          />
        </div>
      </footer>
    </aside>
  );
};
