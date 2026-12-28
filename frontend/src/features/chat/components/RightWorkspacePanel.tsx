import React, { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { WorkspacePanelPayload } from "@charan-interiors/contracts";
import {
  EmbeddableRoadmapBlock,
  WorkspaceRoadmapPanel,
  type ResolvedRoadmapBlockNode,
  type RoadmapBlockNodeAction,
} from "../../roadmaps/publicApi";
import { EmbeddableBenchmarkBoard, WorkspaceBenchmarkPanel } from "../../benchmarks/publicApi";
import {
  DEFAULT_WORKSPACE_PANEL_WIDTH,
  MIN_WORKSPACE_PANEL_WIDTH,
  clampWorkspacePanelWidth,
  computeMaxWorkspacePanelWidth,
  getWorkspacePanelTitle,
  persistWorkspacePanelWidth,
  readPersistedWorkspacePanelWidth,
} from "../state/workspacePanelLayout";
import {
  ArtifactPreviewPanel,
  ConnectorFeedPanel,
  DockedLabPanel,
  DocumentPreviewPanel,
  RoadmapDiffPanel,
  type DockedCodingSessionBinding,
  type DockedDebugSessionBinding,
  type DockedDrawSessionBinding,
  type DockedFlashcardsSessionBinding,
  type DockedSqlSessionBinding,
} from "./workspace-panels";
import { pagePoint, pageSize } from "../../../app/theme/pageZoom";
import {
  CodingChallengeDraftContext,
  type CodingChallengeDraftOwner,
} from "./coding-challenges/CodingChallengeSession";

export interface RightWorkspacePanelProps {
  payload: WorkspacePanelPayload;
  onClose: () => void;
  /** Initial width in pixels (clamped between minWidth and 65% viewport / maxWidth). */
  initialWidth?: number | undefined;
  minWidth?: number | undefined;
  maxWidth?: number | undefined;
  /** Lab dock bindings for coding, debug, sql, and draw modes. */
  isLabDocked?: boolean | undefined;
  onToggleLabDock?: (() => void) | undefined;
  codingSession?: DockedCodingSessionBinding | null | undefined;
  codingDraftOwner?: CodingChallengeDraftOwner | null | undefined;
  debugSession?: DockedDebugSessionBinding | null | undefined;
  sqlSession?: DockedSqlSessionBinding | null | undefined;
  drawSession?: DockedDrawSessionBinding | null | undefined;
  flashcardsSession?: DockedFlashcardsSessionBinding | null | undefined;
  /** Document preview callbacks. */
  onOpenChapter?: ((chapterId: string) => void) | undefined;
  onAskAboutHighlight?: ((highlightText: string) => void) | undefined;
  /** Artifact preview callbacks. */
  onCopyArtifactSource?: ((source: string) => void) | undefined;
  /** Roadmap diff callbacks & optional progress map override. */
  roadmapProgressMap?: Record<string, string> | undefined;
  onSelectRoadmapNode?:
    ((roadmapId: string, nodeId: string, nodeTitle: string) => void) | undefined;
  /** Roadmap block / workspace roadmap 1-click node actions. */
  onRoadmapNodeAction?:
    ((action: RoadmapBlockNodeAction, node: ResolvedRoadmapBlockNode) => void) | undefined;
}

function currentViewportWidth(): number | undefined {
  return typeof window !== "undefined" ? pageSize().width : undefined;
}

/**
 * Resizable right-side workspace panel shell and discriminated-union renderer registry.
 * Desktop (>= md): resizable split-pane with draggable vertical handle (320px to 65% viewport).
 * Mobile (< md): full-height slide-over sheet/drawer with backdrop and close button.
 */
export const RightWorkspacePanel: React.FC<RightWorkspacePanelProps> = ({
  payload,
  onClose,
  initialWidth = DEFAULT_WORKSPACE_PANEL_WIDTH,
  minWidth = MIN_WORKSPACE_PANEL_WIDTH,
  maxWidth,
  isLabDocked = true,
  onToggleLabDock,
  codingSession,
  codingDraftOwner = null,
  debugSession,
  sqlSession,
  drawSession,
  flashcardsSession,
  onOpenChapter,
  onAskAboutHighlight,
  onCopyArtifactSource,
  roadmapProgressMap,
  onSelectRoadmapNode,
  onRoadmapNodeAction,
}) => {
  const [viewportWidth, setViewportWidth] = useState<number | undefined>(() =>
    currentViewportWidth()
  );
  const [width, setWidth] = useState<number>(() =>
    readPersistedWorkspacePanelWidth({
      fallback: initialWidth,
      minWidth,
      maxWidth,
      viewportWidth: currentViewportWidth(),
    })
  );
  const [isResizing, setIsResizing] = useState(false);
  const dragStartRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const latestWidthRef = useRef<number>(width);
  latestWidthRef.current = width;

  const effectiveMaxWidth = computeMaxWorkspacePanelWidth(viewportWidth, maxWidth, minWidth);

  // Re-clamp width smoothly when the browser viewport resizes
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleWindowResize = () => {
      const nextViewport = pageSize().width;
      setViewportWidth(nextViewport);
      setWidth((prev) =>
        clampWorkspacePanelWidth(prev, {
          minWidth,
          maxWidth,
          viewportWidth: nextViewport,
        })
      );
    };
    window.addEventListener("resize", handleWindowResize);
    return () => window.removeEventListener("resize", handleWindowResize);
  }, [maxWidth, minWidth]);

  const handleResizePointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragStartRef.current = { startX: pagePoint(event).x, startWidth: latestWidthRef.current };
    setIsResizing(true);
  }, []);

  useEffect(() => {
    if (!isResizing) return;

    const handlePointerMove = (event: PointerEvent) => {
      const origin = dragStartRef.current;
      if (!origin) return;
      const deltaX = origin.startX - pagePoint(event).x;
      const nextWidth = clampWorkspacePanelWidth(origin.startWidth + deltaX, {
        minWidth,
        maxWidth,
        viewportWidth: currentViewportWidth(),
      });
      latestWidthRef.current = nextWidth;
      setWidth(nextWidth);
    };

    const handlePointerUp = () => {
      setIsResizing(false);
      dragStartRef.current = null;
      persistWorkspacePanelWidth(latestWidthRef.current);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [isResizing, maxWidth, minWidth]);

  const handleResizeKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        setWidth((prev) => {
          const next = clampWorkspacePanelWidth(prev + 24, {
            minWidth,
            maxWidth,
            viewportWidth: currentViewportWidth(),
          });
          persistWorkspacePanelWidth(next);
          return next;
        });
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        setWidth((prev) => {
          const next = clampWorkspacePanelWidth(prev - 24, {
            minWidth,
            maxWidth,
            viewportWidth: currentViewportWidth(),
          });
          persistWorkspacePanelWidth(next);
          return next;
        });
      }
    },
    [maxWidth, minWidth]
  );

  const panelTitle = getWorkspacePanelTitle(payload);

  const renderPanelContent = (): React.ReactNode => {
    switch (payload.kind) {
      case "roadmap":
        return (
          <section
            data-testid="roadmap-workspace-panel"
            className="flex h-full min-h-0 flex-col bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
          >
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.1))] px-4 py-2.5">
              <h2 className="m-0 truncate font-serif text-[17px] font-medium">{panelTitle}</h2>
              <button
                type="button"
                aria-label="Close workspace panel"
                onClick={onClose}
                className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#161616)]"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-hidden">
              <WorkspaceRoadmapPanel payload={payload} onNodeAction={onRoadmapNodeAction} />
            </div>
          </section>
        );
      case "roadmap_nodes":
        return (
          <section
            data-testid="roadmap-nodes-panel"
            className="flex h-full min-h-0 flex-col bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
          >
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.1))] px-4 py-3">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted,#737373)]">
                  Focused Learning Path
                </div>
                <h2 className="m-0 truncate font-serif text-[16px] font-medium">{panelTitle}</h2>
              </div>
              <button
                type="button"
                aria-label="Close workspace panel"
                onClick={onClose}
                className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#161616)]"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-hidden">
              <WorkspaceRoadmapPanel payload={payload} onNodeAction={onRoadmapNodeAction} />
            </div>
          </section>
        );
      case "benchmark":
        return (
          <section
            data-testid="benchmark-workspace-panel"
            className="flex h-full min-h-0 flex-col bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
          >
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.1))] px-4 py-3">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted,#737373)]">
                  AI Benchmarks
                </div>
                <h2 className="m-0 truncate font-serif text-[16px] font-medium">{panelTitle}</h2>
              </div>
              <button
                type="button"
                aria-label="Close workspace panel"
                onClick={onClose}
                className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#161616)]"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-hidden">
              <WorkspaceBenchmarkPanel payload={payload} />
            </div>
          </section>
        );
      case "lab_dock": {
        const dockedPanel = (
          <DockedLabPanel
            payload={payload}
            isDocked={isLabDocked}
            onToggleDock={onToggleLabDock}
            onClose={onClose}
            coding={codingSession}
            debug={debugSession}
            sql={sqlSession}
            draw={drawSession}
            flashcards={flashcardsSession}
          />
        );
        return payload.mode === "coding" ? (
          <CodingChallengeDraftContext.Provider value={codingDraftOwner}>
            {dockedPanel}
          </CodingChallengeDraftContext.Provider>
        ) : (
          dockedPanel
        );
      }
      case "document":
        return (
          <DocumentPreviewPanel
            payload={payload}
            onOpenChapter={onOpenChapter}
            onAskAboutHighlight={onAskAboutHighlight}
            onClose={onClose}
          />
        );
      case "artifact":
        return (
          <ArtifactPreviewPanel
            payload={payload}
            onCopySource={onCopyArtifactSource}
            onClose={onClose}
          />
        );
      case "roadmap_diff":
        return (
          <RoadmapDiffPanel
            payload={payload}
            progressMap={roadmapProgressMap}
            onSelectNode={onSelectRoadmapNode}
            onClose={onClose}
          />
        );
      case "connector_feed":
        return <ConnectorFeedPanel payload={payload} onClose={onClose} />;
      case "roadmap_block":
        return (
          <section
            data-testid="roadmap-block-panel"
            className="flex h-full min-h-0 flex-col bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
          >
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.1))] px-4 py-3">
              <h2 className="m-0 truncate font-serif text-[16px] font-medium">{payload.title}</h2>
              <button
                type="button"
                aria-label="Close roadmap block"
                onClick={onClose}
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#161616)]"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <EmbeddableRoadmapBlock
                payload={payload}
                mode="panel"
                onNodeAction={onRoadmapNodeAction}
              />
            </div>
          </section>
        );
      case "benchmark_board":
        return (
          <section
            data-testid="benchmark-board-panel"
            className="flex h-full min-h-0 flex-col bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
          >
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.1))] px-4 py-3">
              <h2 className="m-0 truncate font-serif text-[16px] font-medium">{payload.title}</h2>
              <button
                type="button"
                aria-label="Close benchmark board"
                onClick={onClose}
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#161616)]"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <EmbeddableBenchmarkBoard payload={payload} mode="panel" />
            </div>
          </section>
        );
    }
  };

  return (
    <>
      {/* Mobile (< md) backdrop for full-height slide-over sheet */}
      <div
        aria-hidden="true"
        data-coding-workspace-backdrop={
          payload.kind === "lab_dock" && payload.mode === "coding" ? "true" : undefined
        }
        onClick={onClose}
        className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px] md:hidden"
      />
      <aside
        data-testid="right-workspace-panel"
        data-panel-kind={payload.kind}
        aria-label="Workspace side panel"
        style={{
          // Like the `md:` styles, which count the pixels of the screen.
          width: typeof window !== "undefined" && window.innerWidth < 768 ? "100%" : `${width}px`,
        }}
        className="fixed inset-y-0 right-0 z-50 flex h-full w-full max-w-full shrink-0 border-l border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] shadow-xl transition-transform duration-200 md:relative md:inset-auto md:z-auto md:max-w-[65vw] md:shadow-none"
      >
        {/* Desktop (>= md) draggable vertical resize handle */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize workspace panel"
          aria-valuemin={minWidth}
          aria-valuemax={effectiveMaxWidth}
          aria-valuenow={width}
          tabIndex={0}
          data-testid="right-workspace-panel-resizer"
          onPointerDown={handleResizePointerDown}
          onKeyDown={handleResizeKeyDown}
          onDoubleClick={() => {
            const next =
              width < effectiveMaxWidth - 40
                ? effectiveMaxWidth
                : clampWorkspacePanelWidth(initialWidth, { minWidth, maxWidth, viewportWidth });
            latestWidthRef.current = next;
            setWidth(next);
            persistWorkspacePanelWidth(next);
          }}
          title="Drag left or right to resize (double-click to expand/reset)"
          className={`group absolute top-0 bottom-0 -left-1.5 z-20 hidden w-3 touch-none cursor-col-resize select-none md:block after:pointer-events-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:transition-colors ${
            isResizing
              ? "bg-[var(--accent-brand,#3794ff)]/15 after:bg-[var(--accent-brand,#3794ff)]"
              : "hover:bg-[var(--accent-brand,#3794ff)]/10 group-hover:after:bg-[var(--accent-brand,#3794ff)] hover:after:bg-[var(--accent-brand,#3794ff)]"
          }`}
        />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {renderPanelContent()}
        </div>
      </aside>
    </>
  );
};
