import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRoadmapEmbedded } from "./RoadmapIdContext";
import { RoadmapTopicInspector, type RoadmapTopicInspectorProps } from "./RoadmapTopicInspector";
import { pagePoint, pageRect } from "../../../app/theme/pageZoom";

const DEFAULT_WIDTH = 440;
const MIN_WIDTH = 340;
const MAX_WIDTH = 920;

function clampWidth(width: number): number {
  return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(width)));
}

export interface RoadmapSplitLayoutProps {
  children: React.ReactNode;
  inspector: Omit<
    RoadmapTopicInspectorProps,
    | "onResizeStart"
    | "onResizeByKeyboard"
    | "inspectorWidth"
    | "inspectorMinWidth"
    | "inspectorMaxWidth"
    | "isExpanded"
    | "onToggleExpand"
  > | null;
  positioning?: "fixed" | "relative";
  mainClassName?: string;
  className?: string;
}

/**
 * Hosts a roadmap canvas/tree alongside an OpenCode-style split-pane topic inspector.
 * Desktop (>=1280px) docks a resizable right pane; narrow viewports use an accessible sheet.
 */
export const RoadmapSplitLayout: React.FC<RoadmapSplitLayoutProps> = ({
  children,
  inspector,
  positioning,
  mainClassName = "overflow-y-auto overflow-x-hidden overscroll-contain",
  className = "",
}) => {
  const isEmbedded = useRoadmapEmbedded();
  const resolvedPositioning = positioning ?? (isEmbedded ? "relative" : "fixed");
  const containerRef = useRef<HTMLDivElement>(null);
  const [inspectorWidth, setInspectorWidth] = useState(DEFAULT_WIDTH);
  const [isExpanded, setIsExpanded] = useState(false);
  const draggingRef = useRef(false);

  const handleToggleExpand = useCallback(() => {
    setIsExpanded((current) => !current);
  }, []);

  const handleResizeStart = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsExpanded(false);
    draggingRef.current = true;
  }, []);

  const handleResizeByKeyboard = useCallback((delta: number) => {
    setInspectorWidth((current) => clampWidth(current + delta));
  }, []);

  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      if (!draggingRef.current || !containerRef.current) return;
      const { right } = pageRect(containerRef.current);
      setInspectorWidth(clampWidth(right - pagePoint(event).x));
    };

    const onPointerUp = () => {
      draggingRef.current = false;
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  const rootPositionClass =
    resolvedPositioning === "relative" ? "relative w-full h-full" : "fixed inset-0 z-[60]";

  return (
    <div
      ref={containerRef}
      style={{ "--roadmap-inspector-width": `${inspectorWidth}px` } as React.CSSProperties}
      data-inspector-expanded={isExpanded ? "true" : undefined}
      className={`roadmap-preview-split ${rootPositionClass} flex overflow-hidden bg-[var(--surface-base)] font-sans text-[var(--text-strong)] animate-in fade-in duration-150 ${
        inspector ? "has-roadmap-inspector" : ""
      } ${className}`}
    >
      <div
        className={`roadmap-preview-main relative flex min-h-0 min-w-0 flex-1 flex-col ${mainClassName}`}
      >
        {children}
      </div>
      {inspector && (
        <RoadmapTopicInspector
          {...inspector}
          onResizeStart={handleResizeStart}
          onResizeByKeyboard={handleResizeByKeyboard}
          inspectorWidth={inspectorWidth}
          inspectorMinWidth={MIN_WIDTH}
          inspectorMaxWidth={MAX_WIDTH}
          isExpanded={isExpanded}
          onToggleExpand={handleToggleExpand}
        />
      )}
    </div>
  );
};
