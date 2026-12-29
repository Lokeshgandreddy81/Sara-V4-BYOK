import React, { useEffect, useRef, useState } from "react";
import { pageZoom } from "../../../../app/theme/pageZoom";

interface DiagramMiniMapProps {
  viewportRef: React.RefObject<HTMLDivElement | null>;
  contentRef: React.RefObject<HTMLDivElement | null>;
  zoom: number;
  diagramRevision: string;
}

interface MiniMapGeometry {
  viewBox: [number, number, number, number];
  nodes: Array<{ x: number; y: number; width: number; height: number }>;
  edges: Array<{ path: string; transform: string }>;
}

export const DiagramMiniMap: React.FC<DiagramMiniMapProps> = ({
  viewportRef,
  contentRef,
  zoom,
  diagramRevision,
}) => {
  const [geometry, setGeometry] = useState<MiniMapGeometry | null>(null);
  const [viewportMarker, setViewportMarker] = useState<MiniMapGeometry["viewBox"] | null>(null);
  const mapRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    const svg = contentRef.current?.querySelector("svg");
    if (!svg) {
      setGeometry(null);
      return;
    }

    const values = svg
      .getAttribute("viewBox")
      ?.trim()
      .split(/[\s,]+/)
      .map(Number);
    if (!values || values.length !== 4 || values.some((value) => !Number.isFinite(value))) {
      setGeometry(null);
      return;
    }

    const svgMatrix = svg.getCTM();
    const nodes = Array.from(svg.querySelectorAll<SVGGElement>("g.node")).flatMap((node) => {
      try {
        const box = node.getBBox();
        const nodeMatrix = node.getCTM();
        if (!box.width || !box.height || !svgMatrix || !nodeMatrix) return [];
        const relative = svgMatrix.inverse().multiply(nodeMatrix);
        const corners = [
          new DOMPoint(box.x, box.y),
          new DOMPoint(box.x + box.width, box.y),
          new DOMPoint(box.x, box.y + box.height),
          new DOMPoint(box.x + box.width, box.y + box.height),
        ].map((point) => point.matrixTransform(relative));
        const xs = corners.map((point) => point.x);
        const ys = corners.map((point) => point.y);
        return [
          {
            x: Math.min(...xs),
            y: Math.min(...ys),
            width: Math.max(...xs) - Math.min(...xs),
            height: Math.max(...ys) - Math.min(...ys),
          },
        ];
      } catch {
        return [];
      }
    });
    const edges = Array.from(svg.querySelectorAll<SVGPathElement>("g.edgePath path")).flatMap(
      (path) => {
        const edgePath = path.getAttribute("d");
        const edgeMatrix = path.getCTM();
        if (!edgePath || !svgMatrix || !edgeMatrix) return [];
        try {
          return [
            { path: edgePath, transform: svgMatrix.inverse().multiply(edgeMatrix).toString() },
          ];
        } catch {
          return [];
        }
      }
    );

    setGeometry({ viewBox: values as [number, number, number, number], nodes, edges });
  }, [contentRef, diagramRevision, zoom]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const svg = contentRef.current?.querySelector("svg");
        const matrix = svg?.getScreenCTM();
        const viewBox = svg
          ?.getAttribute("viewBox")
          ?.trim()
          .split(/[\s,]+/)
          .map(Number);
        if (
          !svg ||
          !matrix ||
          !viewBox ||
          viewBox.length !== 4 ||
          viewBox.some((v) => !Number.isFinite(v))
        ) {
          setViewportMarker(null);
          return;
        }
        try {
          const viewportRect = viewport.getBoundingClientRect();
          const onScreen = pageZoom();
          const left = viewportRect.left + viewport.clientLeft * onScreen;
          const top = viewportRect.top + viewport.clientTop * onScreen;
          const right = left + viewport.clientWidth * onScreen;
          const bottom = top + viewport.clientHeight * onScreen;
          const inverse = matrix.inverse();
          const corners = [
            new DOMPoint(left, top),
            new DOMPoint(right, top),
            new DOMPoint(left, bottom),
            new DOMPoint(right, bottom),
          ].map((point) => point.matrixTransform(inverse));
          const [viewX, viewY, viewWidth, viewHeight] = viewBox;
          const minX = Math.max(viewX, Math.min(...corners.map((point) => point.x)));
          const minY = Math.max(viewY, Math.min(...corners.map((point) => point.y)));
          const maxX = Math.min(viewX + viewWidth, Math.max(...corners.map((point) => point.x)));
          const maxY = Math.min(viewY + viewHeight, Math.max(...corners.map((point) => point.y)));
          setViewportMarker([minX, minY, Math.max(0, maxX - minX), Math.max(0, maxY - minY)]);
        } catch {
          setViewportMarker(null);
        }
      });
    };
    update();
    viewport.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(viewport);
    const contentObserver = new MutationObserver(update);
    if (contentRef.current)
      contentObserver.observe(contentRef.current, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("scroll", update);
      observer.disconnect();
      contentObserver.disconnect();
    };
  }, [contentRef, viewportRef, zoom, diagramRevision]);

  if (!geometry || geometry.nodes.length === 0 || zoom <= 1 || !viewportMarker) return null;

  const [, , width, height] = geometry.viewBox;
  const [markerX, markerY, markerWidth, markerHeight] = viewportMarker;

  const moveToPointer = (clientX: number, clientY: number) => {
    const viewport = viewportRef.current;
    const map = mapRef.current;
    if (!viewport || !map) return;
    const rect = map.getBoundingClientRect();
    const [, , viewWidth, viewHeight] = geometry.viewBox;
    const viewRatio = viewWidth / viewHeight;
    const mapRatio = rect.width / rect.height;
    const contentWidth = viewRatio > mapRatio ? rect.width : rect.height * viewRatio;
    const contentHeight = viewRatio > mapRatio ? rect.width / viewRatio : rect.height;
    const contentLeft = rect.left + (rect.width - contentWidth) / 2;
    const contentTop = rect.top + (rect.height - contentHeight) / 2;
    const xRatio = Math.max(0, Math.min(1, (clientX - contentLeft) / contentWidth));
    const yRatio = Math.max(0, Math.min(1, (clientY - contentTop) / contentHeight));
    viewport.scrollTo({
      left: Math.max(0, xRatio * viewport.scrollWidth - viewport.clientWidth / 2),
      top: Math.max(0, yRatio * viewport.scrollHeight - viewport.clientHeight / 2),
      behavior: "instant",
    });
  };

  return (
    <svg
      ref={mapRef}
      viewBox={geometry.viewBox.join(" ")}
      preserveAspectRatio="xMidYMid meet"
      role="group"
      aria-roledescription="diagram overview"
      aria-label="Diagram overview. Use arrow keys or drag to pan the preview."
      tabIndex={0}
      className="chat-diagram-minimap absolute bottom-4 right-4 z-10 h-[82px] w-[150px] touch-none overflow-hidden rounded-xl border-0 bg-[var(--surface-base,#ffffff)]/95 shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_4px_12px_rgba(0,0,0,0.08)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)]"
      onPointerDown={(event) => {
        event.stopPropagation();
        draggingRef.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        moveToPointer(event.clientX, event.clientY);
      }}
      onPointerMove={(event) => {
        if (draggingRef.current) {
          event.stopPropagation();
          moveToPointer(event.clientX, event.clientY);
        }
      }}
      onPointerUp={() => (draggingRef.current = false)}
      onPointerCancel={() => (draggingRef.current = false)}
      onKeyDown={(event) => {
        const viewport = viewportRef.current;
        if (!viewport) return;
        const distance = Math.max(48, Math.round(80 / zoom));
        const offsets: Record<string, [number, number]> = {
          ArrowLeft: [-distance, 0],
          ArrowRight: [distance, 0],
          ArrowUp: [0, -distance],
          ArrowDown: [0, distance],
        };
        const offset = offsets[event.key];
        if (!offset) return;
        event.preventDefault();
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        viewport.scrollBy({
          left: offset[0],
          top: offset[1],
          behavior: reduceMotion ? "instant" : "smooth",
        });
      }}
    >
      <g
        fill="none"
        stroke="var(--text-muted, #808080)"
        strokeOpacity="0.45"
        strokeWidth={Math.max(width, height) / 260}
      >
        {geometry.edges.map((path, index) => (
          <path key={`edge-${index}`} d={path.path} transform={path.transform} />
        ))}
      </g>
      <g
        fill="var(--surface-inset, #f2f2f2)"
        fillOpacity="1"
        stroke="var(--border-weak, #aeaeae)"
        strokeOpacity="0.85"
        strokeWidth={Math.max(width, height) / 220}
      >
        {geometry.nodes.map((node, index) => (
          <rect key={`node-${index}`} {...node} rx={Math.max(width, height) / 220} />
        ))}
      </g>
      <rect
        x={markerX}
        y={markerY}
        width={markerWidth}
        height={markerHeight}
        fill="var(--accent-brand, #3b5cf6)"
        fillOpacity="0.08"
        stroke="var(--accent-brand, #3b5cf6)"
        strokeWidth={Math.max(width, height) / 140}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
};
