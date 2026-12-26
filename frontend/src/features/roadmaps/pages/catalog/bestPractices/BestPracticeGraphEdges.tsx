import React, { useEffect, useState } from "react";
import { pageRect } from "../../../../../app/theme/pageZoom";

export type BestPracticeGraphConnection = readonly [from: string, to: string];

interface BestPracticeGraphEdgesProps {
  rootRef: React.RefObject<HTMLDivElement | null>;
  nodeRefs: React.MutableRefObject<Map<string, HTMLElement>>;
  connections: BestPracticeGraphConnection[];
}

interface Point {
  left: number;
  right: number;
  top: number;
  bottom: number;
  centerX: number;
  centerY: number;
}

export const BestPracticeGraphEdges: React.FC<BestPracticeGraphEdgesProps> = ({
  rootRef,
  nodeRefs,
  connections,
}) => {
  const [geometry, setGeometry] = useState({ width: 0, height: 0, paths: [] as string[] });

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const update = () => {
      const rootBounds = pageRect(root);
      const points = new Map<string, Point>();

      nodeRefs.current.forEach((node, id) => {
        const bounds = pageRect(node);
        points.set(id, {
          left: bounds.left - rootBounds.left,
          right: bounds.right - rootBounds.left,
          top: bounds.top - rootBounds.top,
          bottom: bounds.bottom - rootBounds.top,
          centerX: (bounds.left + bounds.right) / 2 - rootBounds.left,
          centerY: (bounds.top + bounds.bottom) / 2 - rootBounds.top,
        });
      });

      const paths = connections.flatMap(([from, to]) => {
        const source = points.get(from);
        const target = points.get(to);
        if (!source || !target) return [];

        const dx = target.centerX - source.centerX;
        const dy = target.centerY - source.centerY;
        if (Math.abs(dx) > Math.abs(dy)) {
          const sourceX = dx > 0 ? source.right : source.left;
          const targetX = dx > 0 ? target.left : target.right;
          const bendX = (sourceX + targetX) / 2;
          return [`M ${sourceX} ${source.centerY} H ${bendX} V ${target.centerY} H ${targetX}`];
        }

        const sourceY = dy > 0 ? source.bottom : source.top;
        const targetY = dy > 0 ? target.top : target.bottom;
        const bendY = (sourceY + targetY) / 2;
        return [`M ${source.centerX} ${sourceY} V ${bendY} H ${target.centerX} V ${targetY}`];
      });

      setGeometry({ width: rootBounds.width, height: rootBounds.height, paths });
    };

    // Wait one frame before the first measurement so every sibling ref has
    // committed and the grid has its final responsive dimensions.
    const frame = window.requestAnimationFrame(update);
    const observer = new ResizeObserver(update);
    observer.observe(root);
    nodeRefs.current.forEach((node) => observer.observe(node));
    window.addEventListener("resize", update);

    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [connections, nodeRefs, rootRef]);

  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-visible"
      width={geometry.width}
      height={geometry.height}
      viewBox={`0 0 ${geometry.width} ${geometry.height}`}
      preserveAspectRatio="none"
    >
      {geometry.paths.map((path, index) => (
        <path
          key={index}
          d={path}
          fill="none"
          stroke="#cbd5e1"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
};
