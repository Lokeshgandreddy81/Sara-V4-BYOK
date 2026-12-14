import { useEffect, useState, type RefObject } from "react";

/**
 * Tracks a chart container's inner width via ResizeObserver so SVGs fit their card
 * without triggering unintended horizontal or vertical scrollbars.
 */
export function useChartContainerWidth(
  containerRef: RefObject<HTMLElement | null>,
  fallbackWidth = 912
): number {
  const [width, setWidth] = useState(fallbackWidth);

  useEffect(() => {
    const updateWidth = () => {
      const measured = containerRef.current?.clientWidth;
      const nextWidth = Math.max(
        240,
        Math.round(measured && measured > 0 ? measured : window.innerWidth - 96)
      );
      setWidth((prev) => (prev === nextWidth ? prev : nextWidth));
    };

    updateWidth();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateWidth) : null;
    if (observer && containerRef.current) {
      observer.observe(containerRef.current);
    }
    window.addEventListener("resize", updateWidth);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateWidth);
    };
  }, [containerRef]);

  return width;
}
