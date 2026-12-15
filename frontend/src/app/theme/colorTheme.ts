/**
 * Single owner of Sara's color-theme system:
 * - Theme catalog (with "Dark Modern" as default on empty preference store)
 * - Documented semantic & picker CSS custom property tokens
 * - Persistence in localStorage (active theme + per-theme settings)
 * - DOM application & reactive subscription for UI components
 */

export type ColorScheme = "dark" | "light";

export type ColorThemeId =
  | "total-default"
  | "dark-modern"
  | "light-visual-studio"
  | "light-modern"
  | "light-plus"
  | "tokyo-night"
  | "solarized-dark"
  | "monokai-dimmed"
  | "monokai"
  | "dark-plus"
  | "tokyo-night-light"
  | "kimbie-dark";

export interface ColorThemeTokens {
  /** Primary page canvas background. */
  "--theme-bg-canvas": string;
  /** Default foreground text color on canvas. */
  "--theme-fg-default": string;
  /** Primary surface background (chat panes, modals, cards). */
  "--surface-base": string;
  /** Elevated surface background (hover states, banners, secondary panels). */
  "--surface-raised": string;
  /** Inset surface background (inputs, user bubbles, segmented controls). */
  "--surface-inset": string;
  /** Hairline border color across panes, cards, and menus. */
  "--border-weak": string;
  /** High-emphasis foreground text. */
  "--text-strong": string;
  /** Secondary body and label text. */
  "--text-weak": string;
  /** Muted metadata and tertiary text. */
  "--text-muted": string;
  /** Primary interactive brand accent. */
  "--accent-brand": string;
  /** Hover state for primary interactive brand accent. */
  "--accent-brand-hover": string;
  /** High-contrast focus ring color meeting WCAG 3:1+ non-text contrast. */
  "--theme-focus-ring": string;
  /** Code block container background. */
  "--theme-code-bg": string;
  /** Code block hairline border. */
  "--theme-code-border": string;
  /** Color theme picker panel background. */
  "--theme-picker-bg": string;
  /** Color theme picker panel hairline border. */
  "--theme-picker-border": string;
  /** Unselected picker row hover background. */
  "--theme-picker-row-hover": string;
  /** Selected picker row fill (sampled from the reference screenshot row). */
  "--theme-picker-row-selected-bg": string;
  /** Selected picker row subtle 1px lighter border. */
  "--theme-picker-row-selected-border": string;
  /** Unselected picker row theme name text color. */
  "--theme-picker-row-name": string;
  /** Selected picker row theme name text color. */
  "--theme-picker-row-selected-name": string;
  /** Unselected picker row muted inline description color. */
  "--theme-picker-row-description": string;
  /** Selected picker row muted inline description color. */
  "--theme-picker-row-selected-description": string;
  /** Right-aligned muted category/meta label color inside a picker row (e.g. "light themes"). */
  "--theme-picker-row-meta": string;
  /** Row gear icon resting color on unselected rows. */
  "--theme-picker-gear": string;
  /** Row gear icon color on the currently selected picker row. */
  "--theme-picker-gear-selected": string;
  /** Row gear icon hover/focus color. */
  "--theme-picker-gear-hover": string;
  /** Row gear button hover background. */
  "--theme-picker-gear-hover-bg": string;
  /** Per-theme settings popover background. */
  "--theme-picker-popover-bg": string;
  /** Per-theme settings popover border. */
  "--theme-picker-popover-border": string;
  /** Pill badge background inside theme UI. */
  "--theme-picker-badge-bg": string;
  /** Pill badge foreground inside theme UI. */
  "--theme-picker-badge-fg": string;
}

export interface ColorThemeDefinition {
  readonly id: ColorThemeId;
  readonly name: string;
  readonly description?: string;
  /** Optional right-aligned muted category label displayed on the picker row. */
  readonly metaLabel?: string;
  readonly scheme: ColorScheme;
  readonly highContrast?: boolean;
  readonly tokens: Readonly<ColorThemeTokens>;
}

export interface PerThemeSettings {
  readonly highContrastBorders: boolean;
  readonly showDescriptions: boolean;
  readonly reduceMotion: boolean;
}

export type ThemeTextScale = "compact" | "default" | "large";
export type ThemeZoomScale = "75" | "85" | "100" | "110";

export const THEME_ZOOM_SCALES: readonly ThemeZoomScale[] = ["75", "85", "100", "110"];

export interface ColorThemeSnapshot {
  readonly activeThemeId: ColorThemeId;
  readonly activeTheme: ColorThemeDefinition;
  readonly settingsByTheme: Readonly<Record<string, PerThemeSettings>>;
  readonly systemSync: boolean;
  readonly textScale: ThemeTextScale;
  readonly zoomScale: ThemeZoomScale;
}

export const DEFAULT_COLOR_THEME_ID: ColorThemeId = "total-default";
export const COLOR_THEME_STORAGE_KEY = "sara_color_theme_v1";
export const COLOR_THEME_SETTINGS_STORAGE_KEY = "sara_color_theme_settings_v1";
export const COLOR_THEME_SYSTEM_SYNC_KEY = "sara_color_theme_system_sync_v1";
export const COLOR_THEME_TEXT_SCALE_KEY = "sara_color_theme_text_scale_v1";
export const COLOR_THEME_ZOOM_SCALE_KEY = "sara_color_theme_zoom_scale_v1";

export const DEFAULT_PER_THEME_SETTINGS: Readonly<PerThemeSettings> = {
  highContrastBorders: false,
  showDescriptions: true,
  reduceMotion: false,
};

export const COLOR_THEMES: readonly ColorThemeDefinition[] = [
  {
    id: "total-default",
    name: "Total Default",
    description: "Antigravity Default Light",
    scheme: "light",
    tokens: {
      "--theme-bg-canvas": "#fbfcfe",
      "--theme-fg-default": "#161616",
      "--surface-base": "#ffffff",
      "--surface-raised": "#fafafa",
      "--surface-inset": "#f2f2f2",
      "--border-weak": "rgba(0, 0, 0, 0.08)",
      "--text-strong": "#161616",
      "--text-weak": "#5c5c5c",
      "--text-muted": "#808080",
      "--accent-brand": "#3b5cf6",
      "--accent-brand-hover": "#0b34f4",
      "--theme-focus-ring": "#005fcc",
      "--theme-code-bg": "#fafafa",
      "--theme-code-border": "rgba(0, 0, 0, 0.08)",
      "--theme-picker-bg": "#ffffff",
      "--theme-picker-border": "rgba(0, 0, 0, 0.1)",
      "--theme-picker-row-hover": "rgba(0, 0, 0, 0.04)",
      "--theme-picker-row-selected-bg": "#16385b",
      "--theme-picker-row-selected-border": "#3d5167",
      "--theme-picker-row-name": "#161616",
      "--theme-picker-row-selected-name": "#ffffff",
      "--theme-picker-row-description": "#64748b",
      "--theme-picker-row-selected-description": "#d0d7de",
      "--theme-picker-row-meta": "#8d949d",
      "--theme-picker-gear": "#64748b",
      "--theme-picker-gear-selected": "#ffffff",
      "--theme-picker-gear-hover": "#161616",
      "--theme-picker-gear-hover-bg": "rgba(0, 0, 0, 0.07)",
      "--theme-picker-popover-bg": "#ffffff",
      "--theme-picker-popover-border": "rgba(0, 0, 0, 0.14)",
      "--theme-picker-badge-bg": "rgba(0, 0, 0, 0.06)",
      "--theme-picker-badge-fg": "#161616",
    },
  },
  {
    id: "dark-modern",
    name: "Dark Modern",
    description: "Default Dark Modern",
    scheme: "dark",
    tokens: {
      "--theme-bg-canvas": "#181818",
      "--theme-fg-default": "#e6edf3",
      "--surface-base": "#1f1f1f",
      "--surface-raised": "#252526",
      "--surface-inset": "#2b2b2b",
      "--border-weak": "rgba(255, 255, 255, 0.08)",
      "--text-strong": "#e6edf3",
      "--text-weak": "#b8c2cc",
      "--text-muted": "#9aa7b4",
      "--accent-brand": "#3794ff",
      "--accent-brand-hover": "#58a6ff",
      "--theme-focus-ring": "#58a6ff",
      "--theme-code-bg": "#181818",
      "--theme-code-border": "rgba(255, 255, 255, 0.12)",
      "--theme-picker-bg": "#222222",
      "--theme-picker-border": "rgba(255, 255, 255, 0.12)",
      "--theme-picker-row-hover": "rgba(255, 255, 255, 0.06)",
      "--theme-picker-row-selected-bg": "#16385b",
      "--theme-picker-row-selected-border": "#3d5167",
      "--theme-picker-row-name": "#d4dce4",
      "--theme-picker-row-selected-name": "#ffffff",
      "--theme-picker-row-description": "#8b98a5",
      "--theme-picker-row-selected-description": "#d0d7de",
      "--theme-picker-row-meta": "#8d949d",
      "--theme-picker-gear": "#9aa7b4",
      "--theme-picker-gear-selected": "#ffffff",
      "--theme-picker-gear-hover": "#e6edf3",
      "--theme-picker-gear-hover-bg": "rgba(255, 255, 255, 0.1)",
      "--theme-picker-popover-bg": "#252526",
      "--theme-picker-popover-border": "rgba(255, 255, 255, 0.16)",
      "--theme-picker-badge-bg": "rgba(255, 255, 255, 0.1)",
      "--theme-picker-badge-fg": "#e6edf3",
    },
  },
  {
    id: "light-visual-studio",
    name: "Light (Visual Studio)",
    description: "Visual Studio Light",
    metaLabel: "light themes",
    scheme: "light",
    tokens: {
      "--theme-bg-canvas": "#ffffff",
      "--theme-fg-default": "#3b3b3b",
      "--surface-base": "#ffffff",
      "--surface-raised": "#f8f8f8",
      "--surface-inset": "#e8e8e8",
      "--border-weak": "rgba(59, 59, 59, 0.12)",
      "--text-strong": "#000000",
      "--text-weak": "#3b3b3b",
      "--text-muted": "#616161",
      "--accent-brand": "#275eb2",
      "--accent-brand-hover": "#1e4d94",
      "--theme-focus-ring": "#275eb2",
      "--theme-code-bg": "#ffffff",
      "--theme-code-border": "#e2e2e2",
      "--theme-picker-bg": "#f8f8f8",
      "--theme-picker-border": "#e0e0e0",
      "--theme-picker-row-hover": "rgba(0, 0, 0, 0.04)",
      "--theme-picker-row-selected-bg": "#e8e8e8",
      "--theme-picker-row-selected-border": "#d4d4d4",
      "--theme-picker-row-name": "#3b3b3b",
      "--theme-picker-row-selected-name": "#000000",
      "--theme-picker-row-description": "#616161",
      "--theme-picker-row-selected-description": "#2e2e2e",
      "--theme-picker-row-meta": "#8d949d",
      "--theme-picker-gear": "#bdbdbd",
      "--theme-picker-gear-selected": "#000000",
      "--theme-picker-gear-hover": "#000000",
      "--theme-picker-gear-hover-bg": "rgba(0, 0, 0, 0.08)",
      "--theme-picker-popover-bg": "#ffffff",
      "--theme-picker-popover-border": "#d4d4d4",
      "--theme-picker-badge-bg": "#e8e8e8",
      "--theme-picker-badge-fg": "#3b3b3b",
    },
  },
  {
    id: "light-modern",
    name: "Light Modern",
    description: "Default Light Modern",
    scheme: "light",
    tokens: {
      "--theme-bg-canvas": "#f3f5f8",
      "--theme-fg-default": "#3b3b3b",
      "--surface-base": "#ffffff",
      "--surface-raised": "#eaeef4",
      "--surface-inset": "#dfe5ee",
      "--border-weak": "rgba(31, 41, 55, 0.12)",
      "--text-strong": "#000000",
      "--text-weak": "#3b3b3b",
      "--text-muted": "#616161",
      "--accent-brand": "#275eb2",
      "--accent-brand-hover": "#1d4b91",
      "--theme-focus-ring": "#275eb2",
      "--theme-code-bg": "#f6f8fa",
      "--theme-code-border": "#d0d7de",
      "--theme-picker-bg": "#f8f8f8",
      "--theme-picker-border": "#e2e2e2",
      "--theme-picker-row-hover": "rgba(0, 0, 0, 0.04)",
      "--theme-picker-row-selected-bg": "#e8e8e8",
      "--theme-picker-row-selected-border": "#d6d6d6",
      "--theme-picker-row-name": "#3b3b3b",
      "--theme-picker-row-selected-name": "#000000",
      "--theme-picker-row-description": "#616161",
      "--theme-picker-row-selected-description": "#2e2e2e",
      "--theme-picker-row-meta": "#8d949d",
      "--theme-picker-gear": "#bdbdbd",
      "--theme-picker-gear-selected": "#000000",
      "--theme-picker-gear-hover": "#000000",
      "--theme-picker-gear-hover-bg": "rgba(0, 0, 0, 0.08)",
      "--theme-picker-popover-bg": "#ffffff",
      "--theme-picker-popover-border": "#d6d6d6",
      "--theme-picker-badge-bg": "#e8e8e8",
      "--theme-picker-badge-fg": "#3b3b3b",
    },
  },
  {
    id: "light-plus",
    name: "Light+",
    description: "Default Light+",
    scheme: "light",
    tokens: {
      "--theme-bg-canvas": "#f4f1ea",
      "--theme-fg-default": "#3b3b3b",
      "--surface-base": "#ffffff",
      "--surface-raised": "#ebe6dc",
      "--surface-inset": "#e0d9cc",
      "--border-weak": "rgba(62, 54, 42, 0.14)",
      "--text-strong": "#000000",
      "--text-weak": "#2e2e2e",
      "--text-muted": "#616161",
      "--accent-brand": "#275eb2",
      "--accent-brand-hover": "#1b4587",
      "--theme-focus-ring": "#275eb2",
      "--theme-code-bg": "#f7f4ed",
      "--theme-code-border": "#d6cfc2",
      "--theme-picker-bg": "#f8f8f8",
      "--theme-picker-border": "#dcdcdc",
      "--theme-picker-row-hover": "rgba(0, 0, 0, 0.04)",
      "--theme-picker-row-selected-bg": "#e8e8e8",
      "--theme-picker-row-selected-border": "#d0d0d0",
      "--theme-picker-row-name": "#3b3b3b",
      "--theme-picker-row-selected-name": "#000000",
      "--theme-picker-row-description": "#616161",
      "--theme-picker-row-selected-description": "#2e2e2e",
      "--theme-picker-row-meta": "#8d949d",
      "--theme-picker-gear": "#bdbdbd",
      "--theme-picker-gear-selected": "#000000",
      "--theme-picker-gear-hover": "#000000",
      "--theme-picker-gear-hover-bg": "rgba(0, 0, 0, 0.08)",
      "--theme-picker-popover-bg": "#ffffff",
      "--theme-picker-popover-border": "#d0d0d0",
      "--theme-picker-badge-bg": "#e8e8e8",
      "--theme-picker-badge-fg": "#2e2e2e",
    },
  },
  {
    id: "tokyo-night",
    name: "Tokyo Night",
    description: "Tokyo Night",
    scheme: "dark",
    tokens: {
      "--theme-bg-canvas": "#16161e",
      "--theme-fg-default": "#c0caf5",
      "--surface-base": "#1a1b26",
      "--surface-raised": "#1f2335",
      "--surface-inset": "#292e42",
      "--border-weak": "rgba(169, 177, 214, 0.14)",
      "--text-strong": "#c0caf5",
      "--text-weak": "#a9b1d6",
      "--text-muted": "#565f89",
      "--accent-brand": "#7aa2f7",
      "--accent-brand-hover": "#89b4fa",
      "--theme-focus-ring": "#7aa2f7",
      "--theme-code-bg": "#16161e",
      "--theme-code-border": "#292e42",
      "--theme-picker-bg": "#1a1b26",
      "--theme-picker-border": "rgba(169, 177, 214, 0.14)",
      "--theme-picker-row-hover": "rgba(122, 162, 247, 0.08)",
      "--theme-picker-row-selected-bg": "#283457",
      "--theme-picker-row-selected-border": "#3d59a1",
      "--theme-picker-row-name": "#a9b1d6",
      "--theme-picker-row-selected-name": "#c0caf5",
      "--theme-picker-row-description": "#565f89",
      "--theme-picker-row-selected-description": "#a9b1d6",
      "--theme-picker-row-meta": "#565f89",
      "--theme-picker-gear": "#565f89",
      "--theme-picker-gear-selected": "#c0caf5",
      "--theme-picker-gear-hover": "#c0caf5",
      "--theme-picker-gear-hover-bg": "rgba(122, 162, 247, 0.14)",
      "--theme-picker-popover-bg": "#1f2335",
      "--theme-picker-popover-border": "rgba(169, 177, 214, 0.18)",
      "--theme-picker-badge-bg": "rgba(122, 162, 247, 0.16)",
      "--theme-picker-badge-fg": "#c0caf5",
    },
  },
  {
    id: "solarized-dark",
    name: "Solarized Dark",
    description: "Solarized Dark",
    scheme: "dark",
    tokens: {
      "--theme-bg-canvas": "#00212b",
      "--theme-fg-default": "#eee8d5",
      "--surface-base": "#002b36",
      "--surface-raised": "#073642",
      "--surface-inset": "#0a4150",
      "--border-weak": "rgba(147, 161, 161, 0.16)",
      "--text-strong": "#eee8d5",
      "--text-weak": "#93a1a1",
      "--text-muted": "#657b83",
      "--accent-brand": "#2aa198",
      "--accent-brand-hover": "#35b8ae",
      "--theme-focus-ring": "#2aa198",
      "--theme-code-bg": "#00212b",
      "--theme-code-border": "#0a4150",
      "--theme-picker-bg": "#00212b",
      "--theme-picker-border": "rgba(42, 161, 152, 0.3)",
      "--theme-picker-row-hover": "rgba(42, 161, 152, 0.1)",
      "--theme-picker-row-selected-bg": "#005a6f",
      "--theme-picker-row-selected-border": "#2aa198",
      "--theme-picker-row-name": "#93a1a1",
      "--theme-picker-row-selected-name": "#ffffff",
      "--theme-picker-row-description": "#657b83",
      "--theme-picker-row-selected-description": "#d3e3e6",
      "--theme-picker-row-meta": "#657b83",
      "--theme-picker-gear": "#657b83",
      "--theme-picker-gear-selected": "#ffffff",
      "--theme-picker-gear-hover": "#eee8d5",
      "--theme-picker-gear-hover-bg": "rgba(42, 161, 152, 0.18)",
      "--theme-picker-popover-bg": "#073642",
      "--theme-picker-popover-border": "rgba(42, 161, 152, 0.35)",
      "--theme-picker-badge-bg": "rgba(42, 161, 152, 0.2)",
      "--theme-picker-badge-fg": "#eee8d5",
    },
  },
  {
    id: "monokai-dimmed",
    name: "Monokai Dimmed",
    description: "Monokai Dimmed",
    scheme: "dark",
    tokens: {
      "--theme-bg-canvas": "#1e1e1e",
      "--theme-fg-default": "#c5c8c6",
      "--surface-base": "#272727",
      "--surface-raised": "#2e2e2e",
      "--surface-inset": "#383838",
      "--border-weak": "rgba(255, 255, 255, 0.09)",
      "--text-strong": "#c5c8c6",
      "--text-weak": "#9a9b99",
      "--text-muted": "#6d6d6b",
      "--accent-brand": "#6b96d6",
      "--accent-brand-hover": "#82a9e0",
      "--theme-focus-ring": "#6b96d6",
      "--theme-code-bg": "#1e1e1e",
      "--theme-code-border": "#383838",
      "--theme-picker-bg": "#1e1e1e",
      "--theme-picker-border": "rgba(255, 255, 255, 0.14)",
      "--theme-picker-row-hover": "rgba(255, 255, 255, 0.06)",
      "--theme-picker-row-selected-bg": "#505050",
      "--theme-picker-row-selected-border": "#686868",
      "--theme-picker-row-name": "#9a9b99",
      "--theme-picker-row-selected-name": "#ffffff",
      "--theme-picker-row-description": "#6d6d6b",
      "--theme-picker-row-selected-description": "#d8dad8",
      "--theme-picker-row-meta": "#6d6d6b",
      "--theme-picker-gear": "#6d6d6b",
      "--theme-picker-gear-selected": "#ffffff",
      "--theme-picker-gear-hover": "#c5c8c6",
      "--theme-picker-gear-hover-bg": "rgba(255, 255, 255, 0.12)",
      "--theme-picker-popover-bg": "#2e2e2e",
      "--theme-picker-popover-border": "rgba(255, 255, 255, 0.18)",
      "--theme-picker-badge-bg": "rgba(255, 255, 255, 0.12)",
      "--theme-picker-badge-fg": "#c5c8c6",
    },
  },
  {
    id: "monokai",
    name: "Monokai",
    description: "Monokai",
    scheme: "dark",
    tokens: {
      "--theme-bg-canvas": "#1e1f1c",
      "--theme-fg-default": "#f8f8f2",
      "--surface-base": "#272822",
      "--surface-raised": "#2e2f29",
      "--surface-inset": "#3e3d32",
      "--border-weak": "rgba(248, 248, 242, 0.1)",
      "--text-strong": "#f8f8f2",
      "--text-weak": "#cfcfc2",
      "--text-muted": "#75715e",
      "--accent-brand": "#a6e22e",
      "--accent-brand-hover": "#b8ef4c",
      "--theme-focus-ring": "#75715e",
      "--theme-code-bg": "#1e1f1c",
      "--theme-code-border": "#3e3d32",
      "--theme-picker-bg": "#1e1f1c",
      "--theme-picker-border": "rgba(248, 248, 242, 0.14)",
      "--theme-picker-row-hover": "rgba(248, 248, 242, 0.06)",
      "--theme-picker-row-selected-bg": "#414339",
      "--theme-picker-row-selected-border": "#75715e",
      "--theme-picker-row-name": "#cfcfc2",
      "--theme-picker-row-selected-name": "#f8f8f2",
      "--theme-picker-row-description": "#75715e",
      "--theme-picker-row-selected-description": "#cfcfc2",
      "--theme-picker-row-meta": "#75715e",
      "--theme-picker-gear": "#75715e",
      "--theme-picker-gear-selected": "#f8f8f2",
      "--theme-picker-gear-hover": "#f8f8f2",
      "--theme-picker-gear-hover-bg": "rgba(248, 248, 242, 0.12)",
      "--theme-picker-popover-bg": "#2e2f29",
      "--theme-picker-popover-border": "rgba(248, 248, 242, 0.18)",
      "--theme-picker-badge-bg": "rgba(166, 226, 46, 0.16)",
      "--theme-picker-badge-fg": "#f8f8f2",
    },
  },
  {
    id: "dark-plus",
    name: "Dark+",
    description: "Default Dark+",
    scheme: "dark",
    tokens: {
      "--theme-bg-canvas": "#252526",
      "--theme-fg-default": "#d4d4d4",
      "--surface-base": "#1e1e1e",
      "--surface-raised": "#252526",
      "--surface-inset": "#3c3c3c",
      "--border-weak": "rgba(255, 255, 255, 0.1)",
      "--text-strong": "#d4d4d4",
      "--text-weak": "#cccccc",
      "--text-muted": "#858585",
      "--accent-brand": "#007acc",
      "--accent-brand-hover": "#1c97ea",
      "--theme-focus-ring": "#007acc",
      "--theme-code-bg": "#1e1e1e",
      "--theme-code-border": "#3c3c3c",
      "--theme-picker-bg": "#252526",
      "--theme-picker-border": "rgba(255, 255, 255, 0.14)",
      "--theme-picker-row-hover": "rgba(255, 255, 255, 0.06)",
      "--theme-picker-row-selected-bg": "#094771",
      "--theme-picker-row-selected-border": "#007acc",
      "--theme-picker-row-name": "#cccccc",
      "--theme-picker-row-selected-name": "#ffffff",
      "--theme-picker-row-description": "#858585",
      "--theme-picker-row-selected-description": "#d4d4d4",
      "--theme-picker-row-meta": "#858585",
      "--theme-picker-gear": "#858585",
      "--theme-picker-gear-selected": "#ffffff",
      "--theme-picker-gear-hover": "#ffffff",
      "--theme-picker-gear-hover-bg": "rgba(255, 255, 255, 0.12)",
      "--theme-picker-popover-bg": "#252526",
      "--theme-picker-popover-border": "rgba(255, 255, 255, 0.18)",
      "--theme-picker-badge-bg": "rgba(0, 122, 204, 0.22)",
      "--theme-picker-badge-fg": "#d4d4d4",
    },
  },
  {
    id: "tokyo-night-light",
    name: "Tokyo Night Light",
    description: "Tokyo Night Light",
    scheme: "light",
    tokens: {
      "--theme-bg-canvas": "#e6e7ed",
      "--theme-fg-default": "#343b58",
      "--surface-base": "#dfe0e6",
      "--surface-raised": "#d2d4dc",
      "--surface-inset": "#c6c8d2",
      "--border-weak": "rgba(52, 59, 88, 0.14)",
      "--text-strong": "#343b58",
      "--text-weak": "#4c5374",
      "--text-muted": "#6c7393",
      "--accent-brand": "#2e7de9",
      "--accent-brand-hover": "#1f6bd6",
      "--theme-focus-ring": "#2e7de9",
      "--theme-code-bg": "#d5d6db",
      "--theme-code-border": "#b4b8c8",
      "--theme-picker-bg": "#d5d6db",
      "--theme-picker-border": "rgba(52, 59, 88, 0.16)",
      "--theme-picker-row-hover": "rgba(46, 125, 233, 0.08)",
      "--theme-picker-row-selected-bg": "#c0c3ce",
      "--theme-picker-row-selected-border": "#8a92b2",
      "--theme-picker-row-name": "#343b58",
      "--theme-picker-row-selected-name": "#1a1f36",
      "--theme-picker-row-description": "#6c7393",
      "--theme-picker-row-selected-description": "#343b58",
      "--theme-picker-row-meta": "#6c7393",
      "--theme-picker-gear": "#6c7393",
      "--theme-picker-gear-selected": "#1a1f36",
      "--theme-picker-gear-hover": "#1a1f36",
      "--theme-picker-gear-hover-bg": "rgba(52, 59, 88, 0.1)",
      "--theme-picker-popover-bg": "#e6e7ed",
      "--theme-picker-popover-border": "rgba(52, 59, 88, 0.18)",
      "--theme-picker-badge-bg": "rgba(46, 125, 233, 0.14)",
      "--theme-picker-badge-fg": "#343b58",
    },
  },
  {
    id: "kimbie-dark",
    name: "Kimbie Dark",
    description: "Kimbie Dark",
    scheme: "dark",
    tokens: {
      "--theme-bg-canvas": "#362712",
      "--theme-fg-default": "#d3af86",
      "--surface-base": "#221a0f",
      "--surface-raised": "#2c2113",
      "--surface-inset": "#47361e",
      "--border-weak": "rgba(211, 175, 134, 0.16)",
      "--text-strong": "#d3af86",
      "--text-weak": "#b7946e",
      "--text-muted": "#84613d",
      "--accent-brand": "#dc9656",
      "--accent-brand-hover": "#e6a86e",
      "--theme-focus-ring": "#a57a4c",
      "--theme-code-bg": "#221a0f",
      "--theme-code-border": "#47361e",
      "--theme-picker-bg": "#221a0f",
      "--theme-picker-border": "rgba(211, 175, 134, 0.18)",
      "--theme-picker-row-hover": "rgba(220, 150, 86, 0.1)",
      "--theme-picker-row-selected-bg": "#6e5028",
      "--theme-picker-row-selected-border": "#a57a4c",
      "--theme-picker-row-name": "#d3af86",
      "--theme-picker-row-selected-name": "#f7e9d7",
      "--theme-picker-row-description": "#84613d",
      "--theme-picker-row-selected-description": "#d3af86",
      "--theme-picker-row-meta": "#84613d",
      "--theme-picker-gear": "#84613d",
      "--theme-picker-gear-selected": "#f7e9d7",
      "--theme-picker-gear-hover": "#f7e9d7",
      "--theme-picker-gear-hover-bg": "rgba(220, 150, 86, 0.16)",
      "--theme-picker-popover-bg": "#2c2113",
      "--theme-picker-popover-border": "rgba(211, 175, 134, 0.22)",
      "--theme-picker-badge-bg": "rgba(220, 150, 86, 0.18)",
      "--theme-picker-badge-fg": "#d3af86",
    },
  },
];

const THEME_BY_ID: ReadonlyMap<ColorThemeId, ColorThemeDefinition> = new Map(
  COLOR_THEMES.map((theme) => [theme.id, theme])
);

export const COLOR_THEME_TOKEN_KEYS: readonly (keyof ColorThemeTokens)[] = Object.keys(
  COLOR_THEMES[0]!.tokens
) as (keyof ColorThemeTokens)[];

export function isColorThemeId(value: unknown): value is ColorThemeId {
  return typeof value === "string" && THEME_BY_ID.has(value as ColorThemeId);
}

export function resolveColorTheme(themeId?: string | null): ColorThemeDefinition {
  if (isColorThemeId(themeId)) {
    return THEME_BY_ID.get(themeId)!;
  }
  return THEME_BY_ID.get(DEFAULT_COLOR_THEME_ID)!;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadPersistedColorThemeId(
  storage: StorageLike | null = getDefaultStorage()
): ColorThemeId {
  if (!storage) return DEFAULT_COLOR_THEME_ID;
  try {
    const raw = storage.getItem(COLOR_THEME_STORAGE_KEY);
    return resolveColorTheme(raw).id;
  } catch {
    return DEFAULT_COLOR_THEME_ID;
  }
}

export function savePersistedColorThemeId(
  themeId: ColorThemeId,
  storage: StorageLike | null = getDefaultStorage()
): ColorThemeId {
  const resolved = resolveColorTheme(themeId).id;
  if (!storage) return resolved;
  try {
    storage.setItem(COLOR_THEME_STORAGE_KEY, resolved);
  } catch {
    // Ignore quota/private-mode storage errors cleanly.
  }
  return resolved;
}

function normalizePerThemeSettings(input: unknown): PerThemeSettings {
  if (!input || typeof input !== "object") {
    return { ...DEFAULT_PER_THEME_SETTINGS };
  }
  const record = input as Partial<Record<keyof PerThemeSettings, unknown>>;
  return {
    highContrastBorders:
      typeof record.highContrastBorders === "boolean"
        ? record.highContrastBorders
        : DEFAULT_PER_THEME_SETTINGS.highContrastBorders,
    showDescriptions:
      typeof record.showDescriptions === "boolean"
        ? record.showDescriptions
        : DEFAULT_PER_THEME_SETTINGS.showDescriptions,
    reduceMotion:
      typeof record.reduceMotion === "boolean"
        ? record.reduceMotion
        : DEFAULT_PER_THEME_SETTINGS.reduceMotion,
  };
}

export function loadPersistedThemeSettings(
  storage: StorageLike | null = getDefaultStorage()
): Record<string, PerThemeSettings> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(COLOR_THEME_SETTINGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, PerThemeSettings> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (isColorThemeId(key)) {
        out[key] = normalizePerThemeSettings(value);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function savePersistedThemeSettings(
  settingsByTheme: Readonly<Record<string, PerThemeSettings>>,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(COLOR_THEME_SETTINGS_STORAGE_KEY, JSON.stringify(settingsByTheme));
  } catch {
    // Ignore storage errors cleanly.
  }
}

export interface StyleTargetLike {
  setAttribute(name: string, value: string): void;
  style: {
    setProperty(name: string, value: string): void;
  };
}

export function applyColorThemeToElement(
  root: StyleTargetLike,
  themeId: ColorThemeId,
  settings?: PerThemeSettings
): ColorThemeDefinition {
  const theme = resolveColorTheme(themeId);
  const effectiveSettings = settings ?? DEFAULT_PER_THEME_SETTINGS;
  root.setAttribute("data-color-theme", theme.id);
  root.setAttribute("data-color-scheme", theme.scheme);
  root.setAttribute(
    "data-theme-high-contrast-borders",
    effectiveSettings.highContrastBorders || theme.highContrast ? "true" : "false"
  );
  root.setAttribute("data-theme-reduce-motion", effectiveSettings.reduceMotion ? "true" : "false");

  for (const tokenKey of COLOR_THEME_TOKEN_KEYS) {
    root.style.setProperty(tokenKey, theme.tokens[tokenKey]);
  }
  root.style.setProperty("color-scheme", theme.scheme);
  return theme;
}

function loadSystemSync(storage: StorageLike | null = getDefaultStorage()): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(COLOR_THEME_SYSTEM_SYNC_KEY) === "true";
  } catch {
    return false;
  }
}

function saveSystemSync(enabled: boolean, storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(COLOR_THEME_SYSTEM_SYNC_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage errors cleanly.
  }
}

function loadTextScale(storage: StorageLike | null = getDefaultStorage()): ThemeTextScale {
  if (!storage) return "default";
  try {
    const raw = storage.getItem(COLOR_THEME_TEXT_SCALE_KEY);
    return raw === "compact" || raw === "large" ? raw : "default";
  } catch {
    return "default";
  }
}

function saveTextScale(
  scale: ThemeTextScale,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(COLOR_THEME_TEXT_SCALE_KEY, scale);
  } catch {
    // Ignore storage errors cleanly.
  }
}

function loadZoomScale(storage: StorageLike | null = getDefaultStorage()): ThemeZoomScale {
  if (!storage) return "100";
  try {
    const raw = storage.getItem(COLOR_THEME_ZOOM_SCALE_KEY);
    return raw === "75" || raw === "85" || raw === "100" || raw === "110" ? raw : "100";
  } catch {
    return "100";
  }
}

function saveZoomScale(
  scale: ThemeZoomScale,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(COLOR_THEME_ZOOM_SCALE_KEY, scale);
  } catch {
    // Ignore storage errors cleanly.
  }
}

function resolveZoomCssValue(scale: ThemeZoomScale): string {
  switch (scale) {
    case "75":
      return "0.75";
    case "85":
      return "0.85";
    case "110":
      return "1.1";
    case "100":
    default:
      return "1";
  }
}

function resolveSystemThemeId(): ColorThemeId {
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark-modern"
      : "total-default";
  }
  return DEFAULT_COLOR_THEME_ID;
}

export function applyColorThemeToDocument(
  themeId: ColorThemeId,
  settings?: PerThemeSettings,
  textScale: ThemeTextScale = currentSnapshot?.textScale ?? "default",
  zoomScale: ThemeZoomScale = currentSnapshot?.zoomScale ?? "100"
): ColorThemeDefinition {
  const theme = resolveColorTheme(themeId);
  if (typeof document === "undefined" || !document.documentElement) {
    return theme;
  }
  applyColorThemeToElement(document.documentElement, theme.id, settings);
  document.documentElement.setAttribute("data-text-scale", textScale);
  document.documentElement.setAttribute("data-zoom-scale", zoomScale);
  document.documentElement.style.zoom = resolveZoomCssValue(zoomScale);
  const metaThemeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (metaThemeColor) {
    metaThemeColor.content = theme.tokens["--theme-bg-canvas"];
  }
  return theme;
}

type ThemeListener = () => void;

const listeners = new Set<ThemeListener>();

function createInitialSnapshot(): ColorThemeSnapshot {
  const systemSync = loadSystemSync();
  const textScale = loadTextScale();
  const zoomScale = loadZoomScale();
  const activeThemeId = systemSync ? resolveSystemThemeId() : loadPersistedColorThemeId();
  const settingsByTheme = loadPersistedThemeSettings();
  return {
    activeThemeId,
    activeTheme: resolveColorTheme(activeThemeId),
    settingsByTheme,
    systemSync,
    textScale,
    zoomScale,
  };
}

let currentSnapshot: ColorThemeSnapshot = createInitialSnapshot();
let systemMediaCleanup: (() => void) | null = null;

function ensureSystemMediaSubscription() {
  if (
    systemMediaCleanup ||
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return;
  }
  const mql = window.matchMedia("(prefers-color-scheme: dark)");
  const handler = () => {
    if (!currentSnapshot.systemSync) return;
    const nextId = resolveSystemThemeId();
    const nextTheme = resolveColorTheme(nextId);
    savePersistedColorThemeId(nextTheme.id);
    currentSnapshot = {
      ...currentSnapshot,
      activeThemeId: nextTheme.id,
      activeTheme: nextTheme,
    };
    applyColorThemeToDocument(
      nextTheme.id,
      currentSnapshot.settingsByTheme[nextTheme.id],
      currentSnapshot.textScale,
      currentSnapshot.zoomScale
    );
    notifyListeners();
  };
  mql.addEventListener("change", handler);
  systemMediaCleanup = () => mql.removeEventListener("change", handler);
}

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

export function getColorThemeSnapshot(): ColorThemeSnapshot {
  return currentSnapshot;
}

export function subscribeColorTheme(listener: ThemeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPerThemeSettings(
  themeId: ColorThemeId,
  snapshot: ColorThemeSnapshot = currentSnapshot
): PerThemeSettings {
  return snapshot.settingsByTheme[themeId] ?? DEFAULT_PER_THEME_SETTINGS;
}

export function initializeColorTheme(
  storage: StorageLike | null = getDefaultStorage()
): ColorThemeDefinition {
  const systemSync = loadSystemSync(storage);
  const textScale = loadTextScale(storage);
  const zoomScale = loadZoomScale(storage);
  const activeThemeId = systemSync ? resolveSystemThemeId() : loadPersistedColorThemeId(storage);
  const settingsByTheme = loadPersistedThemeSettings(storage);
  const activeTheme = resolveColorTheme(activeThemeId);
  currentSnapshot = {
    activeThemeId: activeTheme.id,
    activeTheme,
    settingsByTheme,
    systemSync,
    textScale,
    zoomScale,
  };
  ensureSystemMediaSubscription();
  applyColorThemeToDocument(activeTheme.id, settingsByTheme[activeTheme.id], textScale, zoomScale);
  notifyListeners();
  return activeTheme;
}

export function setActiveColorTheme(
  themeId: ColorThemeId,
  storage: StorageLike | null = getDefaultStorage()
): ColorThemeDefinition {
  const resolvedId = savePersistedColorThemeId(themeId, storage);
  const activeTheme = resolveColorTheme(resolvedId);
  if (currentSnapshot.systemSync) {
    saveSystemSync(false, storage);
  }
  currentSnapshot = {
    ...currentSnapshot,
    activeThemeId: activeTheme.id,
    activeTheme,
    systemSync: false,
  };
  applyColorThemeToDocument(
    activeTheme.id,
    currentSnapshot.settingsByTheme[activeTheme.id],
    currentSnapshot.textScale
  );
  notifyListeners();
  return activeTheme;
}

export function setColorThemeSystemSync(
  enabled: boolean,
  storage: StorageLike | null = getDefaultStorage()
): ColorThemeDefinition {
  saveSystemSync(enabled, storage);
  const nextId = enabled ? resolveSystemThemeId() : currentSnapshot.activeThemeId;
  const activeTheme = resolveColorTheme(nextId);
  if (enabled) {
    savePersistedColorThemeId(activeTheme.id, storage);
    ensureSystemMediaSubscription();
  }
  currentSnapshot = {
    ...currentSnapshot,
    activeThemeId: activeTheme.id,
    activeTheme,
    systemSync: enabled,
  };
  applyColorThemeToDocument(
    activeTheme.id,
    currentSnapshot.settingsByTheme[activeTheme.id],
    currentSnapshot.textScale
  );
  notifyListeners();
  return activeTheme;
}

export function setColorThemeTextScale(
  scale: ThemeTextScale,
  storage: StorageLike | null = getDefaultStorage()
): ThemeTextScale {
  saveTextScale(scale, storage);
  currentSnapshot = {
    ...currentSnapshot,
    textScale: scale,
  };
  applyColorThemeToDocument(
    currentSnapshot.activeThemeId,
    currentSnapshot.settingsByTheme[currentSnapshot.activeThemeId],
    scale,
    currentSnapshot.zoomScale
  );
  notifyListeners();
  return scale;
}

export function setColorThemeZoomScale(
  scale: ThemeZoomScale,
  storage: StorageLike | null = getDefaultStorage()
): ThemeZoomScale {
  saveZoomScale(scale, storage);
  currentSnapshot = {
    ...currentSnapshot,
    zoomScale: scale,
  };
  applyColorThemeToDocument(
    currentSnapshot.activeThemeId,
    currentSnapshot.settingsByTheme[currentSnapshot.activeThemeId],
    currentSnapshot.textScale,
    scale
  );
  notifyListeners();
  return scale;
}

export function updatePerThemeSettings(
  themeId: ColorThemeId,
  patch: Partial<PerThemeSettings>,
  storage: StorageLike | null = getDefaultStorage()
): PerThemeSettings {
  const resolvedId = resolveColorTheme(themeId).id;
  const previous = getPerThemeSettings(resolvedId, currentSnapshot);
  const next: PerThemeSettings = {
    ...previous,
    ...patch,
  };
  const nextMap: Record<string, PerThemeSettings> = {
    ...currentSnapshot.settingsByTheme,
    [resolvedId]: next,
  };
  savePersistedThemeSettings(nextMap, storage);
  currentSnapshot = {
    ...currentSnapshot,
    settingsByTheme: nextMap,
  };
  if (currentSnapshot.activeThemeId === resolvedId) {
    applyColorThemeToDocument(resolvedId, next);
  }
  notifyListeners();
  return next;
}

export function resetPerThemeSettings(
  themeId: ColorThemeId,
  storage: StorageLike | null = getDefaultStorage()
): PerThemeSettings {
  const resolvedId = resolveColorTheme(themeId).id;
  const nextMap: Record<string, PerThemeSettings> = {
    ...currentSnapshot.settingsByTheme,
  };
  delete nextMap[resolvedId];
  savePersistedThemeSettings(nextMap, storage);
  currentSnapshot = {
    ...currentSnapshot,
    settingsByTheme: nextMap,
  };
  if (currentSnapshot.activeThemeId === resolvedId) {
    applyColorThemeToDocument(resolvedId, DEFAULT_PER_THEME_SETTINGS);
  }
  notifyListeners();
  return { ...DEFAULT_PER_THEME_SETTINGS };
}

export const PICKER_ROW_HEIGHT_PX = 48;
export const PICKER_VIRTUALIZE_THRESHOLD = 30;
export const PICKER_VIRTUAL_VIEWPORT_PX = 384;
export const PICKER_VIRTUAL_OVERSCAN = 6;

export interface VirtualWindow {
  readonly startIndex: number;
  readonly endIndex: number;
  readonly totalHeight: number;
  readonly offsetTop: number;
}

export function computeVirtualWindow(
  totalCount: number,
  scrollTop: number,
  viewportHeight: number = PICKER_VIRTUAL_VIEWPORT_PX,
  rowHeight: number = PICKER_ROW_HEIGHT_PX,
  overscan: number = PICKER_VIRTUAL_OVERSCAN
): VirtualWindow {
  if (totalCount <= 0) {
    return { startIndex: 0, endIndex: 0, totalHeight: 0, offsetTop: 0 };
  }
  const safeScrollTop = Math.max(0, scrollTop);
  const safeViewport = Math.max(rowHeight, viewportHeight);
  const firstVisible = Math.floor(safeScrollTop / rowHeight);
  const visibleCount = Math.ceil(safeViewport / rowHeight);
  const startIndex = Math.max(0, firstVisible - overscan);
  const endIndex = Math.min(totalCount, firstVisible + visibleCount + overscan);
  return {
    startIndex,
    endIndex,
    totalHeight: totalCount * rowHeight,
    offsetTop: startIndex * rowHeight,
  };
}

export function resolveNextListboxIndex(
  currentIndex: number,
  key: string,
  totalCount: number
): number | null {
  if (totalCount <= 0) return null;
  const clamped = Math.max(0, Math.min(totalCount - 1, currentIndex));
  switch (key) {
    case "ArrowDown":
      return Math.min(totalCount - 1, clamped + 1);
    case "ArrowUp":
      return Math.max(0, clamped - 1);
    case "Home":
      return 0;
    case "End":
      return totalCount - 1;
    default:
      return null;
  }
}

export function findTypeaheadMatchIndex(
  themes: readonly Pick<ColorThemeDefinition, "name" | "description">[],
  query: string,
  startIndex: number
): number {
  const normalized = query.trim().toLowerCase();
  if (!normalized || themes.length === 0) return -1;

  for (let offset = 0; offset < themes.length; offset += 1) {
    const idx = (Math.max(0, startIndex) + offset) % themes.length;
    if (themes[idx]!.name.toLowerCase().startsWith(normalized)) {
      return idx;
    }
  }
  for (let offset = 0; offset < themes.length; offset += 1) {
    const idx = (Math.max(0, startIndex) + offset) % themes.length;
    const item = themes[idx]!;
    const haystack = `${item.name} ${item.description ?? ""}`.toLowerCase();
    if (haystack.includes(normalized)) {
      return idx;
    }
  }
  return -1;
}
