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
  | "gemini-dark"
  | "light-visual-studio"
  | "light-modern"
  | "light-plus"
  | "tokyo-night"
  | "solarized-dark"
  | "monokai-dimmed"
  | "monokai"
  | "dark-plus"
  | "tokyo-night-light"
  | "kimbie-dark"
  | "dark-visual-studio"
  | "abyss"
  | "red"
  | "tomorrow-night-blue"
  | "quiet-light"
  | "solarized-light"
  | "dark-high-contrast"
  | "light-high-contrast"
  | "tokyo-night-storm";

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
  readonly builtin?: boolean;
  readonly tokens: Readonly<ColorThemeTokens>;
}

export interface PerThemeSettings {
  readonly highContrastBorders: boolean;
  readonly showDescriptions: boolean;
  readonly reduceMotion: boolean;
}

export type ThemeTextScale = "compact" | "default" | "large";
export type ThemeZoomScale = "75" | "85" | "100" | "110";
export type ThemeSidebarMode = "pinned" | "auto-hide";
export type ThemeCodeSyntaxTheme = "auto" | "dark" | "light";
export type ThemeStreamingFeel = "smooth" | "instant";

export const THEME_ZOOM_SCALES: readonly ThemeZoomScale[] = ["75", "85", "100", "110"];

export interface ColorThemeSnapshot {
  readonly activeThemeId: ColorThemeId;
  readonly activeTheme: ColorThemeDefinition;
  readonly customThemes: readonly ColorThemeDefinition[];
  readonly settingsByTheme: Readonly<Record<string, PerThemeSettings>>;
  readonly systemSync: boolean;
  readonly textScale: ThemeTextScale;
  readonly zoomScale: ThemeZoomScale;
  readonly sidebarMode: ThemeSidebarMode;
  readonly codeSyntaxTheme: ThemeCodeSyntaxTheme;
  readonly streamingFeel: ThemeStreamingFeel;
  readonly showTimestamps: boolean;
  readonly zenMode: boolean;
}

export const DEFAULT_COLOR_THEME_ID: ColorThemeId = "total-default";
export const COLOR_THEME_STORAGE_KEY = "sara_color_theme_v1";
export const COLOR_THEME_CUSTOM_THEMES_KEY = "sara_color_theme_custom_v1";
export const COLOR_THEME_SETTINGS_STORAGE_KEY = "sara_color_theme_settings_v1";
export const COLOR_THEME_SYSTEM_SYNC_KEY = "sara_color_theme_system_sync_v1";
export const COLOR_THEME_TEXT_SCALE_KEY = "sara_color_theme_text_scale_v1";
export const COLOR_THEME_ZOOM_SCALE_KEY = "sara_color_theme_zoom_scale_v1";
export const COLOR_THEME_SIDEBAR_MODE_KEY = "sara_color_theme_sidebar_mode_v1";
export const COLOR_THEME_CODE_SYNTAX_KEY = "sara_color_theme_code_syntax_v1";
export const COLOR_THEME_STREAMING_FEEL_KEY = "sara_color_theme_streaming_feel_v1";
export const COLOR_THEME_SHOW_TIMESTAMPS_KEY = "sara_color_theme_show_timestamps_v1";
export const COLOR_THEME_ZEN_MODE_KEY = "sara_color_theme_zen_mode_v1";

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
      "--surface-raised": "#f7f8fa",
      "--surface-inset": "#eef0f4",
      "--border-weak": "rgba(0, 0, 0, 0.08)",
      "--text-strong": "#161616",
      "--text-weak": "#52525b",
      "--text-muted": "#666c75",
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
      "--theme-bg-canvas": "#eeeeef",
      "--theme-fg-default": "#000000",
      "--surface-base": "#f7f7f9",
      "--surface-raised": "#ececef",
      "--surface-inset": "#e1e2e6",
      "--border-weak": "rgba(0, 0, 0, 0.14)",
      "--text-strong": "#000000",
      "--text-weak": "#333333",
      "--text-muted": "#595959",
      "--accent-brand": "#007acc",
      "--accent-brand-hover": "#0062a3",
      "--theme-focus-ring": "#007acc",
      "--theme-code-bg": "#ffffff",
      "--theme-code-border": "#d4d4d4",
      "--theme-picker-bg": "#f3f3f3",
      "--theme-picker-border": "#d4d4d4",
      "--theme-picker-row-hover": "rgba(0, 122, 204, 0.08)",
      "--theme-picker-row-selected-bg": "#0060c0",
      "--theme-picker-row-selected-border": "#007acc",
      "--theme-picker-row-name": "#1f1f1f",
      "--theme-picker-row-selected-name": "#ffffff",
      "--theme-picker-row-description": "#595959",
      "--theme-picker-row-selected-description": "#d6ebff",
      "--theme-picker-row-meta": "#6e6e6e",
      "--theme-picker-gear": "#767676",
      "--theme-picker-gear-selected": "#ffffff",
      "--theme-picker-gear-hover": "#000000",
      "--theme-picker-gear-hover-bg": "rgba(0, 0, 0, 0.08)",
      "--theme-picker-popover-bg": "#f3f3f3",
      "--theme-picker-popover-border": "#cccccc",
      "--theme-picker-badge-bg": "rgba(0, 122, 204, 0.12)",
      "--theme-picker-badge-fg": "#004f85",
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
      "--surface-base": "#f9fafc",
      "--surface-raised": "#edf1f7",
      "--surface-inset": "#e3e9f2",
      "--border-weak": "rgba(31, 41, 55, 0.12)",
      "--text-strong": "#1f1f1f",
      "--text-weak": "#3b3b3b",
      "--text-muted": "#5c616a",
      "--accent-brand": "#005fb8",
      "--accent-brand-hover": "#0258a8",
      "--theme-focus-ring": "#005fb8",
      "--theme-code-bg": "#ffffff",
      "--theme-code-border": "#e5e5e5",
      "--theme-picker-bg": "#f8f8f8",
      "--theme-picker-border": "#e5e5e5",
      "--theme-picker-row-hover": "rgba(0, 95, 184, 0.06)",
      "--theme-picker-row-selected-bg": "#e4e6f1",
      "--theme-picker-row-selected-border": "#005fb8",
      "--theme-picker-row-name": "#3b3b3b",
      "--theme-picker-row-selected-name": "#1f1f1f",
      "--theme-picker-row-description": "#616161",
      "--theme-picker-row-selected-description": "#3b3b3b",
      "--theme-picker-row-meta": "#767676",
      "--theme-picker-gear": "#767676",
      "--theme-picker-gear-selected": "#005fb8",
      "--theme-picker-gear-hover": "#1f1f1f",
      "--theme-picker-gear-hover-bg": "rgba(0, 95, 184, 0.1)",
      "--theme-picker-popover-bg": "#ffffff",
      "--theme-picker-popover-border": "#cecece",
      "--theme-picker-badge-bg": "rgba(0, 95, 184, 0.1)",
      "--theme-picker-badge-fg": "#005fb8",
    },
  },
  {
    id: "light-plus",
    name: "Light+",
    description: "Default Light+",
    scheme: "light",
    tokens: {
      "--theme-bg-canvas": "#f0ebe1",
      "--theme-fg-default": "#1f1c16",
      "--surface-base": "#faf8f4",
      "--surface-raised": "#ede8de",
      "--surface-inset": "#e2dbce",
      "--border-weak": "rgba(62, 54, 42, 0.14)",
      "--text-strong": "#1f1c16",
      "--text-weak": "#383228",
      "--text-muted": "#5e5547",
      "--accent-brand": "#0066b8",
      "--accent-brand-hover": "#004f91",
      "--theme-focus-ring": "#0066b8",
      "--theme-code-bg": "#f7f4ed",
      "--theme-code-border": "#d6cfc2",
      "--theme-picker-bg": "#f4f1ea",
      "--theme-picker-border": "#d8d0c1",
      "--theme-picker-row-hover": "rgba(62, 54, 42, 0.06)",
      "--theme-picker-row-selected-bg": "#e5ddc9",
      "--theme-picker-row-selected-border": "#b8a88a",
      "--theme-picker-row-name": "#383228",
      "--theme-picker-row-selected-name": "#1f1c16",
      "--theme-picker-row-description": "#635a4b",
      "--theme-picker-row-selected-description": "#383228",
      "--theme-picker-row-meta": "#7a6f5d",
      "--theme-picker-gear": "#7a6f5d",
      "--theme-picker-gear-selected": "#1f1c16",
      "--theme-picker-gear-hover": "#1f1c16",
      "--theme-picker-gear-hover-bg": "rgba(62, 54, 42, 0.1)",
      "--theme-picker-popover-bg": "#faf8f4",
      "--theme-picker-popover-border": "#d6cfc2",
      "--theme-picker-badge-bg": "rgba(121, 94, 38, 0.12)",
      "--theme-picker-badge-fg": "#5c4516",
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
      "--text-muted": "#8d95b9",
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
      "--theme-picker-row-description": "#7e89b8",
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
      "--text-weak": "#9ca8a6",
      "--text-muted": "#9ba8aa",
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
      "--theme-picker-row-description": "#7f9093",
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
      "--text-weak": "#a3a4a2",
      "--text-muted": "#a1a2a0",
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
      "--theme-picker-row-description": "#8d8e8c",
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
      "--text-muted": "#aba89c",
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
      "--theme-picker-row-description": "#928f7f",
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
      "--surface-raised": "#2d2d30",
      "--surface-inset": "#3c3c3c",
      "--border-weak": "rgba(255, 255, 255, 0.1)",
      "--text-strong": "#d4d4d4",
      "--text-weak": "#cccccc",
      "--text-muted": "#a7a7a7",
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
      "--theme-picker-row-description": "#949494",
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
      "--text-weak": "#495071",
      "--text-muted": "#4d526d",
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
      "--theme-picker-row-description": "#4b5272",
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
      "--text-weak": "#c3a078",
      "--text-muted": "#bb9e7d",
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
      "--theme-picker-row-description": "#ad8a63",
      "--theme-picker-row-selected-description": "#ead2b5",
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
  {
    id: "dark-visual-studio",
    name: "Dark (Visual Studio)",
    description: "Visual Studio Dark",
    scheme: "dark",
    tokens: {
      "--theme-bg-canvas": "#232325",
      "--theme-fg-default": "#d4d4d4",
      "--surface-base": "#1e1e1e",
      "--surface-raised": "#303031",
      "--surface-inset": "#37373d",
      "--border-weak": "rgba(255, 255, 255, 0.12)",
      "--text-strong": "#d4d4d4",
      "--text-weak": "#bbbbbb",
      "--text-muted": "#a6a6a6",
      "--accent-brand": "#0078d4",
      "--accent-brand-hover": "#1a8ad8",
      "--theme-focus-ring": "#007acc",
      "--theme-code-bg": "#1e1e1e",
      "--theme-code-border": "#454545",
      "--theme-picker-bg": "#252526",
      "--theme-picker-border": "#454545",
      "--theme-picker-row-hover": "rgba(255, 255, 255, 0.07)",
      "--theme-picker-row-selected-bg": "#005a9e",
      "--theme-picker-row-selected-border": "#0078d4",
      "--theme-picker-row-name": "#cccccc",
      "--theme-picker-row-selected-name": "#ffffff",
      "--theme-picker-row-description": "#a6a6a6",
      "--theme-picker-row-selected-description": "#d6ebff",
      "--theme-picker-row-meta": "#8c8c8c",
      "--theme-picker-gear": "#a6a6a6",
      "--theme-picker-gear-selected": "#ffffff",
      "--theme-picker-gear-hover": "#ffffff",
      "--theme-picker-gear-hover-bg": "rgba(255, 255, 255, 0.12)",
      "--theme-picker-popover-bg": "#252526",
      "--theme-picker-popover-border": "#454545",
      "--theme-picker-badge-bg": "rgba(0, 120, 212, 0.24)",
      "--theme-picker-badge-fg": "#d4d4d4",
    },
  },
  {
    id: "abyss",
    name: "Abyss",
    description: "Abyss",
    scheme: "dark",
    tokens: {
      "--theme-bg-canvas": "#060621",
      "--theme-fg-default": "#bbdaff",
      "--surface-base": "#000c18",
      "--surface-raised": "#10192c",
      "--surface-inset": "#181f2f",
      "--border-weak": "rgba(89, 111, 153, 0.24)",
      "--text-strong": "#bbdaff",
      "--text-weak": "#9ab4e8",
      "--text-muted": "#7a97cf",
      "--accent-brand": "#2277ff",
      "--accent-brand-hover": "#5294ff",
      "--theme-focus-ring": "#596f99",
      "--theme-code-bg": "#000c18",
      "--theme-code-border": "#2b2b4a",
      "--theme-picker-bg": "#060621",
      "--theme-picker-border": "#2b2b4a",
      "--theme-picker-row-hover": "#061940",
      "--theme-picker-row-selected-bg": "#08286b",
      "--theme-picker-row-selected-border": "#596f99",
      "--theme-picker-row-name": "#bbdaff",
      "--theme-picker-row-selected-name": "#ffffff",
      "--theme-picker-row-description": "#7a97cf",
      "--theme-picker-row-selected-description": "#bbdaff",
      "--theme-picker-row-meta": "#596f99",
      "--theme-picker-gear": "#80a2c2",
      "--theme-picker-gear-selected": "#ffffff",
      "--theme-picker-gear-hover": "#ffeebb",
      "--theme-picker-gear-hover-bg": "rgba(89, 111, 153, 0.22)",
      "--theme-picker-popover-bg": "#10192c",
      "--theme-picker-popover-border": "#2b2b4a",
      "--theme-picker-badge-bg": "rgba(0, 99, 165, 0.3)",
      "--theme-picker-badge-fg": "#bbdaff",
    },
  },
  {
    id: "red",
    name: "Red",
    description: "Red",
    scheme: "dark",
    tokens: {
      "--theme-bg-canvas": "#330000",
      "--theme-fg-default": "#f8f8f8",
      "--surface-base": "#390000",
      "--surface-raised": "#490000",
      "--surface-inset": "#580000",
      "--border-weak": "rgba(255, 102, 102, 0.22)",
      "--text-strong": "#f8f8f8",
      "--text-weak": "#f0c4c4",
      "--text-muted": "#d9a3a3",
      "--accent-brand": "#ffd0aa",
      "--accent-brand-hover": "#ffe2c7",
      "--theme-focus-ring": "#ff6666",
      "--theme-code-bg": "#300000",
      "--theme-code-border": "rgba(255, 102, 102, 0.25)",
      "--theme-picker-bg": "#300000",
      "--theme-picker-border": "rgba(255, 102, 102, 0.26)",
      "--theme-picker-row-hover": "#800000",
      "--theme-picker-row-selected-bg": "#880000",
      "--theme-picker-row-selected-border": "#ff6666",
      "--theme-picker-row-name": "#f8f8f8",
      "--theme-picker-row-selected-name": "#ffffff",
      "--theme-picker-row-description": "#d9a3a3",
      "--theme-picker-row-selected-description": "#ffeaea",
      "--theme-picker-row-meta": "#cc9999",
      "--theme-picker-gear": "#cc9999",
      "--theme-picker-gear-selected": "#ffffff",
      "--theme-picker-gear-hover": "#fec758",
      "--theme-picker-gear-hover-bg": "rgba(255, 102, 102, 0.2)",
      "--theme-picker-popover-bg": "#400000",
      "--theme-picker-popover-border": "rgba(255, 102, 102, 0.3)",
      "--theme-picker-badge-bg": "#cc3333",
      "--theme-picker-badge-fg": "#ffffff",
    },
  },
  {
    id: "tomorrow-night-blue",
    name: "Tomorrow Night Blue",
    description: "Tomorrow Night Blue",
    scheme: "dark",
    tokens: {
      "--theme-bg-canvas": "#001c40",
      "--theme-fg-default": "#ffffff",
      "--surface-base": "#002451",
      "--surface-raised": "#00346e",
      "--surface-inset": "#001733",
      "--border-weak": "rgba(187, 218, 255, 0.2)",
      "--text-strong": "#ffffff",
      "--text-weak": "#bbdaff",
      "--text-muted": "#8fa6d4",
      "--accent-brand": "#80baff",
      "--accent-brand-hover": "#bbdaff",
      "--theme-focus-ring": "#bbdaff",
      "--theme-code-bg": "#002451",
      "--theme-code-border": "#404f7d",
      "--theme-picker-bg": "#001c40",
      "--theme-picker-border": "#404f7d",
      "--theme-picker-row-hover": "rgba(255, 255, 255, 0.14)",
      "--theme-picker-row-selected-bg": "#003f8e",
      "--theme-picker-row-selected-border": "#bbdaff",
      "--theme-picker-row-name": "#ffffff",
      "--theme-picker-row-selected-name": "#ffffff",
      "--theme-picker-row-description": "#8fa6d4",
      "--theme-picker-row-selected-description": "#bbdaff",
      "--theme-picker-row-meta": "#8fa6d4",
      "--theme-picker-gear": "#8fa6d4",
      "--theme-picker-gear-selected": "#ffffff",
      "--theme-picker-gear-hover": "#ffeead",
      "--theme-picker-gear-hover-bg": "rgba(187, 218, 255, 0.16)",
      "--theme-picker-popover-bg": "#001126",
      "--theme-picker-popover-border": "#404f7d",
      "--theme-picker-badge-bg": "rgba(187, 218, 255, 0.2)",
      "--theme-picker-badge-fg": "#bbdaff",
    },
  },
  {
    id: "quiet-light",
    name: "Quiet Light",
    description: "Quiet Light",
    scheme: "light",
    tokens: {
      "--theme-bg-canvas": "#ededf5",
      "--theme-fg-default": "#333333",
      "--surface-base": "#f5f5f5",
      "--surface-raised": "#ede8ef",
      "--surface-inset": "#e4e4e4",
      "--border-weak": "rgba(112, 86, 151, 0.16)",
      "--text-strong": "#333333",
      "--text-weak": "#54494b",
      "--text-muted": "#636652",
      "--accent-brand": "#705697",
      "--accent-brand-hover": "#4e3c69",
      "--theme-focus-ring": "#9769dc",
      "--theme-code-bg": "#f5f5f5",
      "--theme-code-border": "#c9d0d9",
      "--theme-picker-bg": "#f2f2f2",
      "--theme-picker-border": "#c9d0d9",
      "--theme-picker-row-hover": "#e0e0e0",
      "--theme-picker-row-selected-bg": "#c4d9b1",
      "--theme-picker-row-selected-border": "#749351",
      "--theme-picker-row-name": "#333333",
      "--theme-picker-row-selected-name": "#333333",
      "--theme-picker-row-description": "#636652",
      "--theme-picker-row-selected-description": "#54494b",
      "--theme-picker-row-meta": "#6d705b",
      "--theme-picker-gear": "#705697",
      "--theme-picker-gear-selected": "#333333",
      "--theme-picker-gear-hover": "#333333",
      "--theme-picker-gear-hover-bg": "rgba(112, 86, 151, 0.14)",
      "--theme-picker-popover-bg": "#f5f5f5",
      "--theme-picker-popover-border": "#c9d0d9",
      "--theme-picker-badge-bg": "rgba(112, 86, 151, 0.14)",
      "--theme-picker-badge-fg": "#4e3c69",
    },
  },
  {
    id: "solarized-light",
    name: "Solarized Light",
    description: "Solarized Light",
    scheme: "light",
    tokens: {
      "--theme-bg-canvas": "#eee8d5",
      "--theme-fg-default": "#073642",
      "--surface-base": "#fdf6e3",
      "--surface-raised": "#e5dfc8",
      "--surface-inset": "#ddd6c1",
      "--border-weak": "rgba(88, 110, 117, 0.22)",
      "--text-strong": "#073642",
      "--text-weak": "#485c63",
      "--text-muted": "#4c5f66",
      "--accent-brand": "#8a6800",
      "--accent-brand-hover": "#6b5000",
      "--theme-focus-ring": "#7a5f42",
      "--theme-code-bg": "#fdf6e3",
      "--theme-code-border": "#ddd6c1",
      "--theme-picker-bg": "#eee8d5",
      "--theme-picker-border": "#ddd6c1",
      "--theme-picker-row-hover": "rgba(223, 202, 136, 0.27)",
      "--theme-picker-row-selected-bg": "#dfca88",
      "--theme-picker-row-selected-border": "#b58900",
      "--theme-picker-row-name": "#073642",
      "--theme-picker-row-selected-name": "#073642",
      "--theme-picker-row-description": "#51666d",
      "--theme-picker-row-selected-description": "#3b4d54",
      "--theme-picker-row-meta": "#586e75",
      "--theme-picker-gear": "#584c27",
      "--theme-picker-gear-selected": "#073642",
      "--theme-picker-gear-hover": "#073642",
      "--theme-picker-gear-hover-bg": "rgba(181, 137, 0, 0.16)",
      "--theme-picker-popover-bg": "#fdf6e3",
      "--theme-picker-popover-border": "#ddd6c1",
      "--theme-picker-badge-bg": "rgba(181, 137, 0, 0.16)",
      "--theme-picker-badge-fg": "#584c27",
    },
  },
  {
    id: "dark-high-contrast",
    name: "Dark High Contrast",
    description: "Default High Contrast",
    scheme: "dark",
    highContrast: true,
    tokens: {
      "--theme-bg-canvas": "#000000",
      "--theme-fg-default": "#ffffff",
      "--surface-base": "#000000",
      "--surface-raised": "#0c0c0c",
      "--surface-inset": "#141414",
      "--border-weak": "#6fc3df",
      "--text-strong": "#ffffff",
      "--text-weak": "#e5e5e5",
      "--text-muted": "#c4c4c4",
      "--accent-brand": "#6fc3df",
      "--accent-brand-hover": "#9cdcfe",
      "--theme-focus-ring": "#f38518",
      "--theme-code-bg": "#000000",
      "--theme-code-border": "#6fc3df",
      "--theme-picker-bg": "#000000",
      "--theme-picker-border": "#6fc3df",
      "--theme-picker-row-hover": "rgba(243, 133, 24, 0.16)",
      "--theme-picker-row-selected-bg": "#383a49",
      "--theme-picker-row-selected-border": "#f38518",
      "--theme-picker-row-name": "#ffffff",
      "--theme-picker-row-selected-name": "#ffffff",
      "--theme-picker-row-description": "#c4c4c4",
      "--theme-picker-row-selected-description": "#e5e5e5",
      "--theme-picker-row-meta": "#b3b3b3",
      "--theme-picker-gear": "#ffffff",
      "--theme-picker-gear-selected": "#ffffff",
      "--theme-picker-gear-hover": "#f38518",
      "--theme-picker-gear-hover-bg": "rgba(243, 133, 24, 0.22)",
      "--theme-picker-popover-bg": "#000000",
      "--theme-picker-popover-border": "#6fc3df",
      "--theme-picker-badge-bg": "#383a49",
      "--theme-picker-badge-fg": "#ffffff",
    },
  },
  {
    id: "light-high-contrast",
    name: "Light High Contrast",
    description: "Default High Contrast Light",
    scheme: "light",
    highContrast: true,
    tokens: {
      "--theme-bg-canvas": "#ffffff",
      "--theme-fg-default": "#292929",
      "--surface-base": "#fefefe",
      "--surface-raised": "#f4f6f9",
      "--surface-inset": "#e8edf3",
      "--border-weak": "#0f4a85",
      "--text-strong": "#000000",
      "--text-weak": "#292929",
      "--text-muted": "#4d4d4d",
      "--accent-brand": "#0f4a85",
      "--accent-brand-hover": "#093461",
      "--theme-focus-ring": "#b5200d",
      "--theme-code-bg": "#ffffff",
      "--theme-code-border": "#0f4a85",
      "--theme-picker-bg": "#fcfcfc",
      "--theme-picker-border": "#0f4a85",
      "--theme-picker-row-hover": "rgba(15, 74, 133, 0.08)",
      "--theme-picker-row-selected-bg": "#e7edf3",
      "--theme-picker-row-selected-border": "#0f4a85",
      "--theme-picker-row-name": "#000000",
      "--theme-picker-row-selected-name": "#000000",
      "--theme-picker-row-description": "#4d4d4d",
      "--theme-picker-row-selected-description": "#292929",
      "--theme-picker-row-meta": "#4d4d4d",
      "--theme-picker-gear": "#292929",
      "--theme-picker-gear-selected": "#0f4a85",
      "--theme-picker-gear-hover": "#000000",
      "--theme-picker-gear-hover-bg": "rgba(15, 74, 133, 0.14)",
      "--theme-picker-popover-bg": "#ffffff",
      "--theme-picker-popover-border": "#0f4a85",
      "--theme-picker-badge-bg": "#e7edf3",
      "--theme-picker-badge-fg": "#0f4a85",
    },
  },
  {
    id: "tokyo-night-storm",
    name: "Tokyo Night Storm",
    description: "Tokyo Night Storm",
    scheme: "dark",
    tokens: {
      "--theme-bg-canvas": "#1f2335",
      "--theme-fg-default": "#c0caf5",
      "--surface-base": "#24283b",
      "--surface-raised": "#292e42",
      "--surface-inset": "#2c324a",
      "--border-weak": "rgba(169, 177, 214, 0.15)",
      "--text-strong": "#c0caf5",
      "--text-weak": "#a9b1d6",
      "--text-muted": "#919ac2",
      "--accent-brand": "#7aa2f7",
      "--accent-brand-hover": "#89b4fa",
      "--theme-focus-ring": "#7aa2f7",
      "--theme-code-bg": "#1f2335",
      "--theme-code-border": "#292e42",
      "--theme-picker-bg": "#1f2335",
      "--theme-picker-border": "rgba(169, 177, 214, 0.16)",
      "--theme-picker-row-hover": "rgba(122, 162, 247, 0.1)",
      "--theme-picker-row-selected-bg": "#2c324a",
      "--theme-picker-row-selected-border": "#3d59a1",
      "--theme-picker-row-name": "#a9b1d6",
      "--theme-picker-row-selected-name": "#c0caf5",
      "--theme-picker-row-description": "#8993be",
      "--theme-picker-row-selected-description": "#a9b1d6",
      "--theme-picker-row-meta": "#6f7bb0",
      "--theme-picker-gear": "#6f7bb0",
      "--theme-picker-gear-selected": "#c0caf5",
      "--theme-picker-gear-hover": "#c0caf5",
      "--theme-picker-gear-hover-bg": "rgba(122, 162, 247, 0.16)",
      "--theme-picker-popover-bg": "#1b1e2e",
      "--theme-picker-popover-border": "rgba(169, 177, 214, 0.2)",
      "--theme-picker-badge-bg": "rgba(122, 162, 247, 0.18)",
      "--theme-picker-badge-fg": "#c0caf5",
    },
  },
  {
    id: "gemini-dark",
    name: "Gemini Dark",
    description: "Pixel-sampled Gemini Dark",
    scheme: "dark",
    tokens: {
      "--theme-bg-canvas": "#0f0f0f",
      "--theme-fg-default": "#f0f0f0",
      "--surface-base": "#161616",
      "--surface-raised": "#1f1f1f",
      "--surface-inset": "#2f2f2f",
      "--border-weak": "rgba(255, 255, 255, 0.08)",
      "--text-strong": "#f5f5f5",
      "--text-weak": "#c4c7c5",
      "--text-muted": "#9ea19f",
      "--accent-brand": "#a8c7fa",
      "--accent-brand-hover": "#d3e3fd",
      "--theme-focus-ring": "#a8c7fa",
      "--theme-code-bg": "#171717",
      "--theme-code-border": "rgba(255, 255, 255, 0.08)",
      "--theme-picker-bg": "#161616",
      "--theme-picker-border": "rgba(255, 255, 255, 0.08)",
      "--theme-picker-row-hover": "rgba(255, 255, 255, 0.05)",
      "--theme-picker-row-selected-bg": "#2f2f2f",
      "--theme-picker-row-selected-border": "rgba(255, 255, 255, 0.12)",
      "--theme-picker-row-name": "#f0f0f0",
      "--theme-picker-row-selected-name": "#ffffff",
      "--theme-picker-row-description": "#9ea19f",
      "--theme-picker-row-selected-description": "#c4c7c5",
      "--theme-picker-row-meta": "#9ea19f",
      "--theme-picker-gear": "#9ea19f",
      "--theme-picker-gear-selected": "#f5f5f5",
      "--theme-picker-gear-hover": "#ffffff",
      "--theme-picker-gear-hover-bg": "rgba(255, 255, 255, 0.08)",
      "--theme-picker-popover-bg": "#1f1f1f",
      "--theme-picker-popover-border": "rgba(255, 255, 255, 0.12)",
      "--theme-picker-badge-bg": "#333438",
      "--theme-picker-badge-fg": "#f0f0f0",
    },
  },
];

const THEME_BY_ID: ReadonlyMap<ColorThemeId, ColorThemeDefinition> = new Map(
  COLOR_THEMES.map((theme) => [theme.id, theme])
);

export const COLOR_THEME_TOKEN_KEYS: readonly (keyof ColorThemeTokens)[] = Object.keys(
  COLOR_THEMES[0]!.tokens
) as (keyof ColorThemeTokens)[];

const CUSTOM_THEME_BY_ID = new Map<string, ColorThemeDefinition>();

export function isBuiltinColorThemeId(value: unknown): value is ColorThemeId {
  return typeof value === "string" && THEME_BY_ID.has(value as ColorThemeId);
}

export function isColorThemeId(value: unknown): value is ColorThemeId {
  return (
    isBuiltinColorThemeId(value) || (typeof value === "string" && CUSTOM_THEME_BY_ID.has(value))
  );
}

export function resolveColorTheme(themeId?: string | null): ColorThemeDefinition {
  if (typeof themeId === "string") {
    if (THEME_BY_ID.has(themeId as ColorThemeId)) {
      return THEME_BY_ID.get(themeId as ColorThemeId)!;
    }
    if (CUSTOM_THEME_BY_ID.has(themeId)) {
      return CUSTOM_THEME_BY_ID.get(themeId)!;
    }
  }
  return THEME_BY_ID.get(DEFAULT_COLOR_THEME_ID)!;
}

function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value.trim());
}

function themeIdFromName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 56)
    .replace(/^-+|-+$/g, "");
}

export function parseImportedThemeJson(
  raw: unknown
): { ok: true; theme: ColorThemeDefinition } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Theme must be a JSON object." };
  }
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === "string" ? r.name.trim() : "";
  if (!name) return { ok: false, error: "name must be a non-empty string." };
  const slug = themeIdFromName(name);
  if (!slug) return { ok: false, error: "name must contain a letter or digit." };

  const modeRaw = r.mode ?? r.scheme;
  if (modeRaw !== "dark" && modeRaw !== "light") {
    return { ok: false, error: 'mode must be "dark" or "light".' };
  }
  const colorsRaw = r.colors ?? r.tokens;
  if (!colorsRaw || typeof colorsRaw !== "object" || Array.isArray(colorsRaw)) {
    return { ok: false, error: "colors must be an object." };
  }

  const baseTheme = THEME_BY_ID.get(modeRaw === "dark" ? "dark-modern" : "total-default")!;
  const tokens: ColorThemeTokens = { ...baseTheme.tokens };
  const colors = colorsRaw as Record<string, unknown>;
  let validCount = 0;

  for (const key of COLOR_THEME_TOKEN_KEYS) {
    const val = colors[key];
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed && (trimmed.startsWith("rgba(") || isHexColor(trimmed))) {
        tokens[key] = trimmed;
        validCount += 1;
      } else if (trimmed) {
        return { ok: false, error: `colors["${key}"] must be a #hex color.` };
      }
    }
  }

  const pickHex = (keys: string[]): string | null => {
    for (const k of keys) {
      const v = colors[k];
      if (v !== undefined) {
        if (!isHexColor(v)) {
          throw new Error(`colors.${k} must be a #hex color.`);
        }
        return v.trim();
      }
    }
    return null;
  };

  try {
    const bg = pickHex(["bg", "background", "canvas"]);
    const surface = pickHex(["surface", "card", "panel"]);
    const raised = pickHex(["raised", "surfaceAlt", "surface2", "elevated"]);
    const border = pickHex(["border", "borderWeak"]);
    const text = pickHex(["text", "fg", "foreground"]);
    const muted = pickHex(["muted", "textMuted", "mutedForeground"]);
    const accent = pickHex(["accent", "primary", "brand"]);

    if (bg) {
      tokens["--theme-bg-canvas"] = bg;
      tokens["--surface-base"] = bg;
      validCount += 1;
    }
    if (surface) {
      tokens["--surface-base"] = surface;
      tokens["--theme-picker-bg"] = surface;
      tokens["--theme-picker-popover-bg"] = surface;
      validCount += 1;
    }
    if (raised) {
      tokens["--surface-raised"] = raised;
      tokens["--surface-inset"] = raised;
      tokens["--theme-code-bg"] = raised;
      validCount += 1;
    }
    if (border) {
      tokens["--border-weak"] = border;
      tokens["--theme-code-border"] = border;
      tokens["--theme-picker-border"] = border;
      tokens["--theme-picker-popover-border"] = border;
      validCount += 1;
    }
    if (text) {
      tokens["--text-strong"] = text;
      tokens["--text-weak"] = text;
      tokens["--theme-picker-row-name"] = text;
      validCount += 1;
    }
    if (muted) {
      tokens["--text-muted"] = muted;
      tokens["--theme-picker-row-description"] = muted;
      tokens["--theme-picker-row-meta"] = muted;
      validCount += 1;
    }
    if (accent) {
      tokens["--accent-brand"] = accent;
      tokens["--accent-brand-hover"] = accent;
      tokens["--theme-focus-ring"] = accent;
      tokens["--theme-picker-row-selected-bg"] = accent;
      tokens["--theme-picker-row-selected-border"] = accent;
      validCount += 1;
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Invalid color value." };
  }

  if (validCount === 0) {
    return { ok: false, error: "colors must include at least one valid #hex color." };
  }

  return {
    ok: true,
    theme: {
      id: `custom-${slug}` as ColorThemeId,
      name,
      description:
        typeof r.description === "string" && r.description.trim()
          ? r.description.trim()
          : "Imported JSON",
      metaLabel: "custom",
      scheme: modeRaw,
      builtin: false,
      tokens,
    },
  };
}

function loadCustomThemes(
  storage: StorageLike | null = getDefaultStorage()
): ColorThemeDefinition[] {
  CUSTOM_THEME_BY_ID.clear();
  if (!storage) return [];
  try {
    const raw = storage.getItem(COLOR_THEME_CUSTOM_THEMES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: ColorThemeDefinition[] = [];
    for (const item of parsed) {
      const res = parseImportedThemeJson(item);
      if (res.ok) {
        CUSTOM_THEME_BY_ID.set(res.theme.id, res.theme);
        out.push(res.theme);
      }
    }
    return out;
  } catch {
    return [];
  }
}

function saveCustomThemes(
  themes: readonly ColorThemeDefinition[],
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    const serializable = themes.map((t) => ({
      name: t.name,
      mode: t.scheme,
      ...(t.description ? { description: t.description } : {}),
      colors: t.tokens,
    }));
    storage.setItem(COLOR_THEME_CUSTOM_THEMES_KEY, JSON.stringify(serializable));
  } catch {
    // Ignore storage errors cleanly.
  }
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
  if (!storage) return "85";
  try {
    const raw = storage.getItem(COLOR_THEME_ZOOM_SCALE_KEY);
    return raw === "75" || raw === "85" || raw === "100" || raw === "110" ? raw : "85";
  } catch {
    return "85";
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

function loadStoredEnum<T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T,
  storage: StorageLike | null = getDefaultStorage()
): T {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    return raw && (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveStoredValue(
  key: string,
  value: string,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(key, value);
  } catch {
    // Ignore storage errors cleanly.
  }
}

function loadStoredBool(
  key: string,
  fallback = false,
  storage: StorageLike | null = getDefaultStorage()
): boolean {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    return raw === null ? fallback : raw === "true";
  } catch {
    return fallback;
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
  zoomScale: ThemeZoomScale = currentSnapshot?.zoomScale ?? "85",
  extras?: {
    sidebarMode?: ThemeSidebarMode;
    codeSyntaxTheme?: ThemeCodeSyntaxTheme;
    streamingFeel?: ThemeStreamingFeel;
    showTimestamps?: boolean;
    zenMode?: boolean;
  }
): ColorThemeDefinition {
  const theme = resolveColorTheme(themeId);
  if (typeof document === "undefined" || !document.documentElement) {
    return theme;
  }
  applyColorThemeToElement(document.documentElement, theme.id, settings);
  document.documentElement.setAttribute("data-text-scale", textScale);
  document.documentElement.setAttribute("data-zoom-scale", zoomScale);
  document.documentElement.setAttribute(
    "data-sidebar-mode",
    extras?.sidebarMode ?? currentSnapshot?.sidebarMode ?? "pinned"
  );
  document.documentElement.setAttribute(
    "data-code-syntax",
    extras?.codeSyntaxTheme ?? currentSnapshot?.codeSyntaxTheme ?? "auto"
  );
  document.documentElement.setAttribute(
    "data-streaming-feel",
    extras?.streamingFeel ?? currentSnapshot?.streamingFeel ?? "smooth"
  );
  document.documentElement.setAttribute(
    "data-show-timestamps",
    (extras?.showTimestamps ?? currentSnapshot?.showTimestamps ?? false) ? "true" : "false"
  );
  document.documentElement.setAttribute(
    "data-zen-mode",
    (extras?.zenMode ?? currentSnapshot?.zenMode ?? false) ? "true" : "false"
  );
  const zoomValue = resolveZoomCssValue(zoomScale);
  document.documentElement.style.setProperty("--sara-zoom-scale", zoomValue);
  document.documentElement.style.zoom = zoomValue;
  const metaThemeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (metaThemeColor) {
    metaThemeColor.content = theme.tokens["--theme-bg-canvas"];
  }
  return theme;
}

type ThemeListener = () => void;

const listeners = new Set<ThemeListener>();

function createInitialSnapshot(
  storage: StorageLike | null = getDefaultStorage()
): ColorThemeSnapshot {
  const customThemes = loadCustomThemes(storage);
  const systemSync = loadSystemSync(storage);
  const textScale = loadTextScale(storage);
  const zoomScale = loadZoomScale(storage);
  const sidebarMode = loadStoredEnum<ThemeSidebarMode>(
    COLOR_THEME_SIDEBAR_MODE_KEY,
    ["pinned", "auto-hide"],
    "pinned",
    storage
  );
  const codeSyntaxTheme = loadStoredEnum<ThemeCodeSyntaxTheme>(
    COLOR_THEME_CODE_SYNTAX_KEY,
    ["auto", "dark", "light"],
    "auto",
    storage
  );
  const streamingFeel = loadStoredEnum<ThemeStreamingFeel>(
    COLOR_THEME_STREAMING_FEEL_KEY,
    ["smooth", "instant"],
    "smooth",
    storage
  );
  const showTimestamps = loadStoredBool(COLOR_THEME_SHOW_TIMESTAMPS_KEY, false, storage);
  const zenMode = loadStoredBool(COLOR_THEME_ZEN_MODE_KEY, false, storage);
  const activeThemeId = systemSync ? resolveSystemThemeId() : loadPersistedColorThemeId(storage);
  const settingsByTheme = loadPersistedThemeSettings(storage);
  return {
    activeThemeId,
    activeTheme: resolveColorTheme(activeThemeId),
    customThemes,
    settingsByTheme,
    systemSync,
    textScale,
    zoomScale,
    sidebarMode,
    codeSyntaxTheme,
    streamingFeel,
    showTimestamps,
    zenMode,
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
  currentSnapshot = createInitialSnapshot(storage);
  ensureSystemMediaSubscription();
  applyColorThemeToDocument(
    currentSnapshot.activeThemeId,
    currentSnapshot.settingsByTheme[currentSnapshot.activeThemeId],
    currentSnapshot.textScale,
    currentSnapshot.zoomScale
  );
  notifyListeners();
  return currentSnapshot.activeTheme;
}

export function importCustomColorTheme(
  raw: unknown,
  storage: StorageLike | null = getDefaultStorage()
): { ok: true; theme: ColorThemeDefinition } | { ok: false; error: string } {
  const parsed = parseImportedThemeJson(raw);
  if (!parsed.ok) return parsed;
  const theme = parsed.theme;
  CUSTOM_THEME_BY_ID.set(theme.id, theme);
  const nextCustom = [...currentSnapshot.customThemes.filter((t) => t.id !== theme.id), theme];
  saveCustomThemes(nextCustom, storage);
  savePersistedColorThemeId(theme.id as ColorThemeId, storage);
  if (currentSnapshot.systemSync) {
    saveSystemSync(false, storage);
  }
  currentSnapshot = {
    ...currentSnapshot,
    activeThemeId: theme.id,
    activeTheme: theme,
    customThemes: nextCustom,
    systemSync: false,
  };
  applyColorThemeToDocument(
    theme.id as ColorThemeId,
    currentSnapshot.settingsByTheme[theme.id],
    currentSnapshot.textScale,
    currentSnapshot.zoomScale
  );
  notifyListeners();
  return { ok: true, theme };
}

export function removeCustomColorTheme(
  themeId: string,
  storage: StorageLike | null = getDefaultStorage()
): void {
  CUSTOM_THEME_BY_ID.delete(themeId);
  const nextCustom = currentSnapshot.customThemes.filter((t) => t.id !== themeId);
  saveCustomThemes(nextCustom, storage);
  const fallbackId =
    currentSnapshot.activeThemeId === themeId
      ? DEFAULT_COLOR_THEME_ID
      : currentSnapshot.activeThemeId;
  if (currentSnapshot.activeThemeId === themeId) {
    savePersistedColorThemeId(DEFAULT_COLOR_THEME_ID, storage);
  }
  const activeTheme = resolveColorTheme(fallbackId);
  currentSnapshot = {
    ...currentSnapshot,
    activeThemeId: activeTheme.id,
    activeTheme,
    customThemes: nextCustom,
  };
  applyColorThemeToDocument(
    activeTheme.id as ColorThemeId,
    currentSnapshot.settingsByTheme[activeTheme.id],
    currentSnapshot.textScale,
    currentSnapshot.zoomScale
  );
  notifyListeners();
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

function updateAppearancePref<K extends keyof ColorThemeSnapshot>(
  key: K,
  storageKey: string,
  value: ColorThemeSnapshot[K],
  storage: StorageLike | null = getDefaultStorage()
): ColorThemeSnapshot[K] {
  saveStoredValue(storageKey, String(value), storage);
  currentSnapshot = {
    ...currentSnapshot,
    [key]: value,
  };
  applyColorThemeToDocument(
    currentSnapshot.activeThemeId,
    currentSnapshot.settingsByTheme[currentSnapshot.activeThemeId],
    currentSnapshot.textScale,
    currentSnapshot.zoomScale,
    {
      sidebarMode: currentSnapshot.sidebarMode,
      codeSyntaxTheme: currentSnapshot.codeSyntaxTheme,
      streamingFeel: currentSnapshot.streamingFeel,
      showTimestamps: currentSnapshot.showTimestamps,
      zenMode: currentSnapshot.zenMode,
    }
  );
  notifyListeners();
  return value;
}

export function setColorThemeSidebarMode(
  mode: ThemeSidebarMode,
  storage: StorageLike | null = getDefaultStorage()
): ThemeSidebarMode {
  return updateAppearancePref("sidebarMode", COLOR_THEME_SIDEBAR_MODE_KEY, mode, storage);
}

export function setColorThemeCodeSyntaxTheme(
  theme: ThemeCodeSyntaxTheme,
  storage: StorageLike | null = getDefaultStorage()
): ThemeCodeSyntaxTheme {
  return updateAppearancePref("codeSyntaxTheme", COLOR_THEME_CODE_SYNTAX_KEY, theme, storage);
}

export function setColorThemeStreamingFeel(
  feel: ThemeStreamingFeel,
  storage: StorageLike | null = getDefaultStorage()
): ThemeStreamingFeel {
  return updateAppearancePref("streamingFeel", COLOR_THEME_STREAMING_FEEL_KEY, feel, storage);
}

export function setColorThemeShowTimestamps(
  enabled: boolean,
  storage: StorageLike | null = getDefaultStorage()
): boolean {
  return updateAppearancePref("showTimestamps", COLOR_THEME_SHOW_TIMESTAMPS_KEY, enabled, storage);
}

export function setColorThemeZenMode(
  enabled: boolean,
  storage: StorageLike | null = getDefaultStorage()
): boolean {
  return updateAppearancePref("zenMode", COLOR_THEME_ZEN_MODE_KEY, enabled, storage);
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
