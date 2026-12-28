import type { CodingGradeResult } from "@charan-interiors/contracts";
import { getEditorIndentSize } from "./codingEditorLanguages";

export const CODING_EDITOR_FONT_SIZES = [12, 13, 14, 16] as const;
export type CodingEditorFontSize = (typeof CODING_EDITOR_FONT_SIZES)[number];
export type CodingEditorTabSizePref = "auto" | 2 | 4;

export interface CodingEditorSettings {
  fontSize: CodingEditorFontSize;
  tabSize: CodingEditorTabSizePref;
  wordWrap: boolean;
  lineNumbers: boolean;
  autocomplete: boolean;
}

export const DEFAULT_CODING_EDITOR_SETTINGS: CodingEditorSettings = {
  fontSize: 14,
  tabSize: "auto",
  wordWrap: false,
  lineNumbers: true,
  autocomplete: true,
};

export interface CodingWorkspaceLayoutPrefs {
  /** Left Problem column share of the Problem+Code pair (percentage 20–55). */
  problemPct: number;
  /** Right Sara column share of the full 3-pane split (percentage 18–45). */
  saraPct: number;
  /** Height of the open bottom Testcase / Test Result tray in CSS px (116–420). */
  trayHeightPx: number;
}

export const DEFAULT_CODING_WORKSPACE_LAYOUT: CodingWorkspaceLayoutPrefs = {
  problemPct: 32,
  saraPct: 27,
  trayHeightPx: 244,
};

const SETTINGS_STORAGE_KEY = "sara_coding_editor_settings_v1";
const LAYOUT_STORAGE_KEY = "sara_coding_workspace_layout_v1";

export function clampNumeric(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value * 100) / 100));
}

function normalizeSettings(raw: unknown): CodingEditorSettings {
  if (!raw || typeof raw !== "object") return DEFAULT_CODING_EDITOR_SETTINGS;
  const obj = raw as Partial<CodingEditorSettings>;
  const fontSize = CODING_EDITOR_FONT_SIZES.includes(obj.fontSize as CodingEditorFontSize)
    ? (obj.fontSize as CodingEditorFontSize)
    : DEFAULT_CODING_EDITOR_SETTINGS.fontSize;
  const tabSize: CodingEditorTabSizePref =
    obj.tabSize === 2 || obj.tabSize === 4 || obj.tabSize === "auto"
      ? obj.tabSize
      : DEFAULT_CODING_EDITOR_SETTINGS.tabSize;
  return {
    fontSize,
    tabSize,
    wordWrap: typeof obj.wordWrap === "boolean" ? obj.wordWrap : false,
    lineNumbers: typeof obj.lineNumbers === "boolean" ? obj.lineNumbers : true,
    autocomplete: typeof obj.autocomplete === "boolean" ? obj.autocomplete : true,
  };
}

export function loadCodingEditorSettings(): CodingEditorSettings {
  if (typeof window === "undefined") return DEFAULT_CODING_EDITOR_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_CODING_EDITOR_SETTINGS;
    return normalizeSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_CODING_EDITOR_SETTINGS;
  }
}

export function saveCodingEditorSettings(settings: CodingEditorSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalizeSettings(settings)));
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

export function loadCodingWorkspaceLayout(): CodingWorkspaceLayoutPrefs {
  if (typeof window === "undefined") return DEFAULT_CODING_WORKSPACE_LAYOUT;
  try {
    const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return DEFAULT_CODING_WORKSPACE_LAYOUT;
    const obj = JSON.parse(raw) as Partial<CodingWorkspaceLayoutPrefs>;
    return {
      problemPct: clampNumeric(
        Number(obj.problemPct),
        20,
        55,
        DEFAULT_CODING_WORKSPACE_LAYOUT.problemPct
      ),
      saraPct: clampNumeric(Number(obj.saraPct), 18, 45, DEFAULT_CODING_WORKSPACE_LAYOUT.saraPct),
      trayHeightPx: Math.round(
        clampNumeric(
          Number(obj.trayHeightPx),
          116,
          420,
          DEFAULT_CODING_WORKSPACE_LAYOUT.trayHeightPx
        )
      ),
    };
  } catch {
    return DEFAULT_CODING_WORKSPACE_LAYOUT;
  }
}

export function saveCodingWorkspaceLayout(prefs: CodingWorkspaceLayoutPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

export function resolveEffectiveTabSize(
  language: string,
  tabSizePref: CodingEditorTabSizePref
): number {
  return tabSizePref === "auto" ? getEditorIndentSize(language) : tabSizePref;
}

export interface CodingWorkspaceVerdict {
  label: "Accepted" | "Passed" | "Wrong Answer" | "Runtime Error" | "Time Limit Exceeded";
  tone: "pass" | "fail" | "error";
}

/** LeetCode-style verdict mapping for the coding workspace Test Result panel. */
export function getCodingWorkspaceVerdict(
  grade: Pick<CodingGradeResult, "passed" | "testResult">,
  isPreview = false
): CodingWorkspaceVerdict {
  if (grade.passed || grade.testResult.status === "passed") {
    return { label: isPreview ? "Passed" : "Accepted", tone: "pass" };
  }
  if (grade.testResult.timedOut) {
    return { label: "Time Limit Exceeded", tone: "error" };
  }
  if (grade.testResult.status === "error") {
    return { label: "Runtime Error", tone: "error" };
  }
  return { label: "Wrong Answer", tone: "fail" };
}

export function formatRuntimeMs(durationMs: number | undefined): string | null {
  if (durationMs === undefined || !Number.isFinite(durationMs) || durationMs < 0) return null;
  if (durationMs < 1) return "<1ms";
  return `${Math.round(durationMs)}ms`;
}
