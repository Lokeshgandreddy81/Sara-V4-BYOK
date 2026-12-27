import type { ChatProgressTask } from "@charan-interiors/contracts";

export type TaskPlanPresentation = "inline" | "panel";

/** Minimum desktop width (px) where the docked right-side task panel fits cleanly beside chat. */
export const TASK_SIDE_PANEL_MIN_VIEWPORT_WIDTH = 1024;
/** Autonomous threshold: longer multi-step runs dock into the side panel; short plans stay inline. */
export const TASK_SIDE_PANEL_MIN_TASKS = 4;

const EXPLICIT_PANEL_RE =
  /\b(?:side\s*panel|side\s*bar|right\s*panel|overview\s*panel|separate\s*panel|dock(?:ed)?\s*tasks?)\b/i;
const EXPLICIT_INLINE_RE =
  /\b(?:inline\s+tasks?|tasks?\s+inline|in[- ]?chat\s+tasks?|no\s+side\s*panel|keep\s+(?:the\s+)?tasks?\s+in\s+chat)\b/i;

export interface TaskPresentationContext {
  tasks: readonly ChatProgressTask[];
  isArchived?: boolean | undefined;
  userPrompt?: string | undefined;
  viewportWidth?: number | undefined;
  hasOtherSidePanel?: boolean | undefined;
}

/** Formats elapsed seconds as `M:SS` (e.g. `0:14`, `1:05`). */
export function formatTaskElapsed(elapsedSeconds: number): string {
  const safe = Math.max(0, Math.floor(elapsedSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

/**
 * Autonomously chooses between Option A (`"inline"`, Codex-style quiet disclosure) and
 * Option B (`"panel"`, Antigravity-style docked side panel), honoring explicit user intent first.
 */
export function chooseTaskPresentation({
  tasks,
  isArchived = false,
  userPrompt,
  viewportWidth,
  hasOtherSidePanel = false,
}: TaskPresentationContext): TaskPlanPresentation {
  if (hasOtherSidePanel) return "inline";
  if (viewportWidth !== undefined && viewportWidth < TASK_SIDE_PANEL_MIN_VIEWPORT_WIDTH) {
    return "inline";
  }

  const prompt = userPrompt?.trim() ?? "";
  if (prompt) {
    if (EXPLICIT_INLINE_RE.test(prompt)) return "inline";
    if (EXPLICIT_PANEL_RE.test(prompt)) return "panel";
  }

  if (isArchived) return "inline";
  return tasks.length >= TASK_SIDE_PANEL_MIN_TASKS ? "panel" : "inline";
}
