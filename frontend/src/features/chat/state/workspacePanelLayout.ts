import type { WorkspacePanelPayload } from "@charan-interiors/contracts";

export const WORKSPACE_PANEL_STORAGE_KEY = "sara_right_workspace_panel_width";
export const MIN_WORKSPACE_PANEL_WIDTH = 320;
export const DEFAULT_WORKSPACE_PANEL_WIDTH = 480;
export const MAX_WORKSPACE_PANEL_VIEWPORT_RATIO = 0.65;
export const FALLBACK_MAX_WORKSPACE_PANEL_WIDTH = 860;

export interface WorkspacePanelClampOptions {
  minWidth?: number | undefined;
  maxWidth?: number | undefined;
  viewportWidth?: number | undefined;
}

export function computeMaxWorkspacePanelWidth(
  viewportWidth?: number,
  explicitMaxWidth?: number,
  minWidth = MIN_WORKSPACE_PANEL_WIDTH
): number {
  const safeMin = Math.max(200, Math.round(minWidth));
  const viewportCap =
    typeof viewportWidth === "number" && Number.isFinite(viewportWidth) && viewportWidth > 0
      ? Math.max(safeMin, Math.floor(viewportWidth * MAX_WORKSPACE_PANEL_VIEWPORT_RATIO))
      : undefined;

  if (viewportCap !== undefined && explicitMaxWidth !== undefined) {
    return Math.max(safeMin, Math.min(viewportCap, Math.round(explicitMaxWidth)));
  }
  if (viewportCap !== undefined) {
    return viewportCap;
  }
  if (explicitMaxWidth !== undefined) {
    return Math.max(safeMin, Math.round(explicitMaxWidth));
  }
  return Math.max(safeMin, FALLBACK_MAX_WORKSPACE_PANEL_WIDTH);
}

export function clampWorkspacePanelWidth(
  value: number,
  options: WorkspacePanelClampOptions = {}
): number {
  const min = Math.max(200, Math.round(options.minWidth ?? MIN_WORKSPACE_PANEL_WIDTH));
  const max = computeMaxWorkspacePanelWidth(options.viewportWidth, options.maxWidth, min);
  if (!Number.isFinite(value)) {
    return Math.max(min, Math.min(max, DEFAULT_WORKSPACE_PANEL_WIDTH));
  }
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function readPersistedWorkspacePanelWidth(
  options: WorkspacePanelClampOptions & {
    fallback?: number | undefined;
    storage?: Pick<Storage, "getItem"> | null | undefined;
  } = {}
): number {
  const fallback = options.fallback ?? DEFAULT_WORKSPACE_PANEL_WIDTH;
  const storage =
    options.storage !== undefined
      ? options.storage
      : typeof window !== "undefined"
        ? window.localStorage
        : null;

  if (!storage) {
    return clampWorkspacePanelWidth(fallback, options);
  }
  try {
    const raw = storage.getItem(WORKSPACE_PANEL_STORAGE_KEY);
    if (!raw) return clampWorkspacePanelWidth(fallback, options);
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return clampWorkspacePanelWidth(fallback, options);
    return clampWorkspacePanelWidth(parsed, options);
  } catch {
    return clampWorkspacePanelWidth(fallback, options);
  }
}

export function persistWorkspacePanelWidth(
  width: number,
  storage?: Pick<Storage, "setItem"> | null
): void {
  const target =
    storage !== undefined ? storage : typeof window !== "undefined" ? window.localStorage : null;
  if (!target || !Number.isFinite(width)) return;
  try {
    target.setItem(WORKSPACE_PANEL_STORAGE_KEY, String(Math.round(width)));
  } catch {
    // Ignore storage quota / private-browsing errors.
  }
}

export function shouldAutoOpenWorkspacePanel(payload: WorkspacePanelPayload): boolean {
  if (payload.kind === "roadmap_block" || payload.kind === "benchmark_board") {
    return payload.placement === "panel";
  }
  return true;
}

export function resolveLatestWorkspacePanelMessage(
  messages: ReadonlyArray<{
    id: string;
    role: string;
    isStreaming?: boolean | undefined;
    workspacePanel?: WorkspacePanelPayload | undefined;
  }>
): { messageId: string; payload: WorkspacePanelPayload } | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (!msg || msg.role !== "assistant" || msg.isStreaming || !msg.workspacePanel) {
      continue;
    }
    if (shouldAutoOpenWorkspacePanel(msg.workspacePanel)) {
      return { messageId: msg.id, payload: msg.workspacePanel };
    }
  }
  return null;
}

export function getWorkspacePanelTitle(payload: WorkspacePanelPayload): string {
  switch (payload.kind) {
    case "roadmap":
      return payload.title ?? payload.roadmapId;
    case "roadmap_nodes":
      return payload.title;
    case "benchmark":
      return (
        payload.title ??
        (payload.modelIds && payload.modelIds.length > 1
          ? "Model Comparison"
          : payload.evaluationId
            ? "Evaluation Leaderboard"
            : "AI Benchmarks")
      );
    case "roadmap_diff":
      return payload.title ?? "Roadmap Comparison";
    case "lab_dock":
      return payload.title ?? `${payload.mode.toUpperCase()} Lab`;
    case "document":
      return payload.title;
    case "artifact":
      return payload.title;
    case "connector_feed":
      return payload.title;
    case "roadmap_block":
      return payload.title;
    case "benchmark_board":
      return payload.title;
  }
}
