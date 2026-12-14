import type { SwarmGraphNode } from "./swarmGraph";

export type KeyboardOrientation = "horizontal" | "vertical" | "both";

/**
 * Computes the next focus index for a linear list or toolbar group given a
 * keyboard navigation key. Returns null when the key is not handled or the
 * collection is empty.
 */
export function nextLinearIndex(
  currentIndex: number,
  count: number,
  key: string,
  orientation: KeyboardOrientation = "vertical"
): number | null {
  if (count <= 0) return null;

  if (key === "Home") return 0;
  if (key === "End") return count - 1;

  const isNext =
    (orientation !== "vertical" && key === "ArrowRight") ||
    (orientation !== "horizontal" && key === "ArrowDown");
  const isPrev =
    (orientation !== "vertical" && key === "ArrowLeft") ||
    (orientation !== "horizontal" && key === "ArrowUp");

  if (!isNext && !isPrev) return null;

  if (currentIndex < 0 || currentIndex >= count) {
    return isNext ? 0 : count - 1;
  }

  return isNext ? (currentIndex + 1) % count : (currentIndex - 1 + count) % count;
}

/**
 * Computes the next node ID in a 2D layered dependency graph for arrow-key,
 * Home, and End navigation.
 * - ArrowUp / ArrowDown step within the same layer (wrapping around).
 * - ArrowLeft / ArrowRight step to the adjacent layer, picking the node with
 *   the closest row index.
 * - Home / End jump to the first / last node in (layer, row) order.
 */
export function nextGraphNodeId(
  nodes: readonly SwarmGraphNode[],
  currentId: string,
  key: string
): string | null {
  if (nodes.length === 0) return null;

  const ordered = [...nodes].sort((a, b) => a.layer - b.layer || a.row - b.row);
  if (key === "Home") return ordered[0]!.id;
  if (key === "End") return ordered[ordered.length - 1]!.id;

  const current = ordered.find((node) => node.id === currentId);
  if (!current) {
    return key === "ArrowRight" || key === "ArrowDown"
      ? ordered[0]!.id
      : key === "ArrowLeft" || key === "ArrowUp"
        ? ordered[ordered.length - 1]!.id
        : null;
  }

  if (key === "ArrowDown" || key === "ArrowUp") {
    const sameLayer = ordered.filter((node) => node.layer === current.layer);
    const idx = sameLayer.findIndex((node) => node.id === current.id);
    const nextIdx = nextLinearIndex(idx, sameLayer.length, key, "vertical");
    return nextIdx === null ? null : sameLayer[nextIdx]!.id;
  }

  if (key === "ArrowRight" || key === "ArrowLeft") {
    const layers = Array.from(new Set(ordered.map((node) => node.layer))).sort((a, b) => a - b);
    const layerIdx = layers.indexOf(current.layer);
    const nextLayerIdx = nextLinearIndex(layerIdx, layers.length, key, "horizontal");
    if (nextLayerIdx === null) return null;
    const targetLayer = layers[nextLayerIdx]!;
    const candidates = ordered.filter((node) => node.layer === targetLayer);
    let best = candidates[0]!;
    let bestDistance = Math.abs(best.row - current.row);
    for (const candidate of candidates.slice(1)) {
      const distance = Math.abs(candidate.row - current.row);
      if (distance < bestDistance) {
        best = candidate;
        bestDistance = distance;
      }
    }
    return best.id;
  }

  return null;
}

/**
 * Moves focus within a container for elements matching `selector` when a
 * navigation key is pressed. Prevents default scrolling on handled keys.
 */
export function moveFocusInContainer(
  container: HTMLElement | null,
  selector: string,
  event: { key: string; preventDefault: () => void },
  orientation: KeyboardOrientation = "vertical",
  activeElement: Element | null = typeof document !== "undefined" ? document.activeElement : null
): boolean {
  if (!container) return false;
  const items = Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (element) => !element.hasAttribute("disabled")
  );
  if (items.length === 0) return false;

  const currentIndex = items.findIndex(
    (item) => item === activeElement || (activeElement !== null && item.contains(activeElement))
  );
  const nextIndex = nextLinearIndex(currentIndex, items.length, event.key, orientation);
  if (nextIndex === null) return false;

  event.preventDefault();
  items[nextIndex]?.focus();
  return true;
}
