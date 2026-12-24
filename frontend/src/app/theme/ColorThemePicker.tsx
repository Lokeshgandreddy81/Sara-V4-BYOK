import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { RotateCcw, Trash2, Upload, X } from "lucide-react";
import {
  COLOR_THEMES,
  PICKER_ROW_HEIGHT_PX,
  PICKER_VIRTUALIZE_THRESHOLD,
  PICKER_VIRTUAL_VIEWPORT_PX,
  THEME_ZOOM_SCALES,
  computeVirtualWindow,
  findTypeaheadMatchIndex,
  getColorThemeSnapshot,
  getPerThemeSettings,
  importCustomColorTheme,
  removeCustomColorTheme,
  resetPerThemeSettings,
  resolveNextListboxIndex,
  setActiveColorTheme,
  setColorThemeCodeSyntaxTheme,
  setColorThemeShowTimestamps,
  setColorThemeSidebarMode,
  setColorThemeStreamingFeel,
  setColorThemeSystemSync,
  setColorThemeTextScale,
  setColorThemeZenMode,
  setColorThemeZoomScale,
  subscribeColorTheme,
  updatePerThemeSettings,
  type ColorThemeDefinition,
  type ColorThemeId,
  type PerThemeSettings,
  type ThemeCodeSyntaxTheme,
  type ThemeSidebarMode,
  type ThemeStreamingFeel,
  type ThemeTextScale,
  type ThemeZoomScale,
} from "./colorTheme";

const TYPEAHEAD_RESET_MS = 550;

export interface ColorThemePickerProps {
  /** Optional custom theme list (defaults to built-in COLOR_THEMES). */
  themes?: readonly ColorThemeDefinition[];
  /** Controlled override for active theme ID (defaults to global store). */
  selectedThemeId?: ColorThemeId;
  /** Controlled override for theme selection (defaults to global store). */
  onSelectTheme?: (themeId: ColorThemeId) => void;
  /** Optional heading text; pass empty string to hide header. */
  heading?: string;
}

interface ThemeSettingsPopoverProps {
  theme: ColorThemeDefinition;
  settings: PerThemeSettings;
  onUpdate: (patch: Partial<PerThemeSettings>) => void;
  onReset: () => void;
  onClose: () => void;
}

/** Sara's ink switch; a button so it can sit inside a <label> and take the label's name. */
const ThemeSwitch = React.forwardRef<
  HTMLButtonElement,
  { checked: boolean; onChange: (next: boolean) => void; testId?: string }
>(function ThemeSwitch({ checked, onChange, testId }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      role="switch"
      aria-checked={checked}
      data-testid={testId}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[16px] w-[28px] shrink-0 items-center rounded-full border-0 p-0 transition-colors cursor-pointer ${
        checked ? "bg-[var(--text-strong)]" : "bg-[var(--border-weak)]"
      }`}
    >
      <span
        className={`inline-block h-[12px] w-[12px] rounded-full bg-[var(--surface-base)] shadow-xs transition-transform ${
          checked ? "translate-x-[14px]" : "translate-x-[2px]"
        }`}
      />
    </button>
  );
});

function ThemeSettingsPopover({
  theme,
  settings,
  onUpdate,
  onReset,
  onClose,
}: ThemeSettingsPopoverProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const firstControlRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    firstControlRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (dialogRef.current && target && !dialogRef.current.contains(target)) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("pointerdown", handlePointerDown, true);
    };
  }, [onClose]);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-label={`${theme.name} theme settings`}
      data-testid={`theme-settings-popover-${theme.id}`}
      className="mt-2 rounded-[7px] border border-[var(--theme-picker-popover-border)] bg-[var(--theme-picker-popover-bg)] p-3.5 text-[var(--text-strong)]"
    >
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-weak)]">
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-[var(--text-strong)] truncate">
            {theme.name} Settings
          </div>
          <div className="text-[12px] text-[var(--text-muted)] truncate">
            Preferences stored per color theme
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${theme.name} settings`}
          data-testid="theme-settings-close"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[5px] border-0 bg-transparent text-[var(--theme-picker-gear)] hover:bg-[var(--theme-picker-gear-hover-bg)] hover:text-[var(--theme-picker-gear-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-focus-ring)] cursor-pointer"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="mt-3 space-y-2.5">
        <label className="flex items-center justify-between gap-3 text-[13px] text-[var(--text-strong)] cursor-pointer">
          <span>High-contrast borders</span>
          <ThemeSwitch
            ref={firstControlRef}
            checked={settings.highContrastBorders}
            testId="theme-setting-high-contrast-borders"
            onChange={(next) => onUpdate({ highContrastBorders: next })}
          />
        </label>

        <label className="flex items-center justify-between gap-3 text-[13px] text-[var(--text-strong)] cursor-pointer">
          <span>Show inline descriptions</span>
          <ThemeSwitch
            checked={settings.showDescriptions}
            testId="theme-setting-show-descriptions"
            onChange={(next) => onUpdate({ showDescriptions: next })}
          />
        </label>

        <label className="flex items-center justify-between gap-3 text-[13px] text-[var(--text-strong)] cursor-pointer">
          <span>Reduce motion</span>
          <ThemeSwitch
            checked={settings.reduceMotion}
            testId="theme-setting-reduce-motion"
            onChange={(next) => onUpdate({ reduceMotion: next })}
          />
        </label>
      </div>

      <div className="mt-3.5 pt-2.5 border-t border-[var(--border-weak)] flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onReset}
          data-testid="theme-setting-reset"
          className="inline-flex items-center gap-1.5 rounded-[5px] border border-[var(--border-weak)] bg-transparent px-2.5 py-1.5 text-[12px] font-medium text-[var(--text-weak)] hover:bg-[var(--theme-picker-row-hover)] hover:text-[var(--text-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-focus-ring)] cursor-pointer"
        >
          <RotateCcw size={13} aria-hidden="true" />
          Reset defaults
        </button>
        <span className="rounded-full bg-[var(--theme-picker-badge-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--theme-picker-badge-fg)] capitalize">
          {theme.scheme}
        </span>
      </div>
    </div>
  );
}

export const ColorThemePicker: React.FC<ColorThemePickerProps> = ({
  themes = COLOR_THEMES,
  selectedThemeId,
  onSelectTheme,
  heading: _heading = "Color Theme",
}) => {
  const snapshot = useSyncExternalStore(
    subscribeColorTheme,
    getColorThemeSnapshot,
    getColorThemeSnapshot
  );

  const activeThemeId = selectedThemeId ?? snapshot.activeThemeId;
  const activeSettings = getPerThemeSettings(activeThemeId, snapshot);

  const [settingsOpenThemeId, setSettingsOpenThemeId] = useState<ColorThemeId | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [importError, setImportError] = useState<string | null>(null);

  const listboxRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const optionRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const typeaheadBufferRef = useRef("");
  const typeaheadTimerRef = useRef<number | null>(null);

  const visibleThemes = useMemo(
    () => (themes === COLOR_THEMES ? [...themes, ...snapshot.customThemes] : themes),
    [themes, snapshot.customThemes]
  );

  const handleImportFile = useCallback(async (file: File) => {
    setImportError(null);
    let raw: unknown;
    try {
      raw = JSON.parse(await file.text());
    } catch {
      setImportError("Not valid JSON.");
      return;
    }
    const result = importCustomColorTheme(raw);
    if (!result.ok) {
      setImportError(result.error);
    }
  }, []);

  const initialFocusedIndex = useMemo(() => {
    const selectedIdx = visibleThemes.findIndex((t) => t.id === activeThemeId);
    return selectedIdx >= 0 ? selectedIdx : 0;
  }, [visibleThemes, activeThemeId]);

  const [focusedIndex, setFocusedIndex] = useState<number>(initialFocusedIndex);

  useEffect(() => {
    setFocusedIndex((prev) => {
      if (visibleThemes.length === 0) return 0;
      if (prev >= 0 && prev < visibleThemes.length) return prev;
      return initialFocusedIndex;
    });
  }, [visibleThemes.length, initialFocusedIndex]);

  useEffect(() => {
    return () => {
      if (typeaheadTimerRef.current !== null && typeof window !== "undefined") {
        window.clearTimeout(typeaheadTimerRef.current);
      }
    };
  }, []);

  const isVirtualized = visibleThemes.length > PICKER_VIRTUALIZE_THRESHOLD;
  const virtualWindow = useMemo(
    () =>
      isVirtualized
        ? computeVirtualWindow(visibleThemes.length, scrollTop)
        : {
            startIndex: 0,
            endIndex: visibleThemes.length,
            totalHeight: visibleThemes.length * PICKER_ROW_HEIGHT_PX,
            offsetTop: 0,
          },
    [isVirtualized, visibleThemes.length, scrollTop]
  );

  const renderedThemes = useMemo(
    () => visibleThemes.slice(virtualWindow.startIndex, virtualWindow.endIndex),
    [visibleThemes, virtualWindow.startIndex, virtualWindow.endIndex]
  );

  const commitSelection = useCallback(
    (themeId: ColorThemeId) => {
      if (onSelectTheme) {
        onSelectTheme(themeId);
      } else {
        setActiveColorTheme(themeId);
      }
    },
    [onSelectTheme]
  );

  const focusOptionAtIndex = useCallback(
    (index: number) => {
      const target = visibleThemes[index];
      if (!target) return;
      setFocusedIndex(index);
      if (isVirtualized && listboxRef.current) {
        const rowTop = index * PICKER_ROW_HEIGHT_PX;
        const rowBottom = rowTop + PICKER_ROW_HEIGHT_PX;
        const viewTop = listboxRef.current.scrollTop;
        const viewBottom = viewTop + PICKER_VIRTUAL_VIEWPORT_PX;
        if (rowTop < viewTop) {
          listboxRef.current.scrollTop = rowTop;
          setScrollTop(rowTop);
        } else if (rowBottom > viewBottom) {
          const nextScroll = rowBottom - PICKER_VIRTUAL_VIEWPORT_PX;
          listboxRef.current.scrollTop = nextScroll;
          setScrollTop(nextScroll);
        }
      }
      if (typeof window !== "undefined") {
        window.requestAnimationFrame(() => {
          optionRefs.current.get(target.id)?.focus();
        });
      }
    },
    [isVirtualized, visibleThemes]
  );

  const closeSettingsPopover = useCallback(() => {
    const returningThemeId = settingsOpenThemeId;
    setSettingsOpenThemeId(null);
    if (returningThemeId && typeof window !== "undefined") {
      window.requestAnimationFrame(() => {
        optionRefs.current.get(returningThemeId)?.focus();
      });
    }
  }, [settingsOpenThemeId]);

  const handleOptionKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>, index: number, theme: ColorThemeDefinition) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        commitSelection(theme.id);
        return;
      }

      if (event.key === "Escape") {
        if (settingsOpenThemeId) {
          event.preventDefault();
          event.stopPropagation();
          closeSettingsPopover();
        }
        return;
      }

      const nextIndex = resolveNextListboxIndex(index, event.key, visibleThemes.length);
      if (nextIndex !== null) {
        event.preventDefault();
        focusOptionAtIndex(nextIndex);
        return;
      }

      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        typeaheadBufferRef.current += event.key;
        if (typeaheadTimerRef.current !== null && typeof window !== "undefined") {
          window.clearTimeout(typeaheadTimerRef.current);
        }
        if (typeof window !== "undefined") {
          typeaheadTimerRef.current = window.setTimeout(() => {
            typeaheadBufferRef.current = "";
            typeaheadTimerRef.current = null;
          }, TYPEAHEAD_RESET_MS);
        }
        const matchIndex = findTypeaheadMatchIndex(
          visibleThemes,
          typeaheadBufferRef.current,
          index
        );
        if (matchIndex >= 0) {
          focusOptionAtIndex(matchIndex);
        }
      }
    },
    [closeSettingsPopover, commitSelection, focusOptionAtIndex, settingsOpenThemeId, visibleThemes]
  );

  const settingsTheme = useMemo(
    () => (settingsOpenThemeId ? (themes.find((t) => t.id === settingsOpenThemeId) ?? null) : null),
    [settingsOpenThemeId, themes]
  );

  const activeThemeDefinition = useMemo(
    () => themes.find((t) => t.id === activeThemeId) ?? themes[0] ?? COLOR_THEMES[0],
    [activeThemeId, themes]
  );

  return (
    <section
      data-color-theme-picker-root="true"
      data-testid="color-theme-picker"
      className="w-full max-w-7xl border-0 bg-transparent p-0 text-[var(--text-strong)]"
    >
      <div className="grid grid-cols-1 gap-8 items-start lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-10">
        <div
          ref={listboxRef}
          role="listbox"
          aria-label="Color Theme"
          data-testid="color-theme-listbox"
          data-virtualized={isVirtualized ? "true" : "false"}
          onScroll={
            isVirtualized
              ? (event) => {
                  setScrollTop(event.currentTarget.scrollTop);
                }
              : undefined
          }
          className={
            isVirtualized
              ? "-mx-3 max-h-[420px] overflow-y-auto border-0 bg-transparent p-0 cool-scrollbar"
              : "-mx-3 space-y-1 border-0 bg-transparent p-0"
          }
        >
          {visibleThemes.length === 0 ? (
            <div
              data-testid="color-theme-empty"
              className="flex h-[48px] items-center px-[15px] text-[14px] text-[var(--text-muted)]"
            >
              No matching color themes
            </div>
          ) : (
            <div
              style={
                isVirtualized
                  ? {
                      height: `${virtualWindow.totalHeight}px`,
                      position: "relative",
                    }
                  : undefined
              }
            >
              <div
                className={
                  isVirtualized ? undefined : "grid grid-cols-1 gap-y-1.5 gap-x-6 sm:grid-cols-2"
                }
                style={
                  isVirtualized
                    ? {
                        transform: `translateY(${virtualWindow.offsetTop}px)`,
                      }
                    : undefined
                }
              >
                {renderedThemes.map((theme, localIndex) => {
                  const absoluteIndex = virtualWindow.startIndex + localIndex;
                  const isSelected = theme.id === activeThemeId;
                  const isFocused = absoluteIndex === focusedIndex;
                  const showDescription =
                    Boolean(theme.description) && activeSettings.showDescriptions;

                  return (
                    <div
                      key={theme.id}
                      ref={(node) => {
                        if (node) {
                          optionRefs.current.set(theme.id, node);
                        } else {
                          optionRefs.current.delete(theme.id);
                        }
                      }}
                      role="option"
                      aria-selected={isSelected}
                      aria-setsize={visibleThemes.length}
                      aria-posinset={absoluteIndex + 1}
                      tabIndex={isFocused ? 0 : -1}
                      data-testid={`color-theme-row-${theme.id}`}
                      data-selected={isSelected ? "true" : "false"}
                      onClick={() => {
                        setFocusedIndex(absoluteIndex);
                        commitSelection(theme.id);
                      }}
                      onKeyDown={(event) => handleOptionKeyDown(event, absoluteIndex, theme)}
                      className={`group flex h-[48px] w-full items-center justify-between gap-3 rounded-[8px] border px-3 shadow-none select-none cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--theme-focus-ring)] ${
                        isSelected
                          ? "border-[var(--theme-picker-row-selected-border)] bg-[var(--theme-picker-row-selected-bg)]"
                          : "border-transparent bg-transparent hover:bg-[var(--theme-picker-row-hover)]"
                      }`}
                    >
                      <div className="min-w-0 flex-1 flex items-center overflow-hidden">
                        <div className="min-w-0 flex-1 flex items-baseline gap-2.5 overflow-hidden">
                          <span
                            data-testid={`color-theme-name-${theme.id}`}
                            className={`min-w-0 shrink truncate text-[14px] font-medium leading-none sm:text-[14.5px] ${
                              isSelected
                                ? "text-[var(--theme-picker-row-selected-name)]"
                                : "text-[var(--theme-picker-row-name)]"
                            }`}
                          >
                            {theme.name}
                          </span>
                          {showDescription ? (
                            <span
                              data-testid={`color-theme-description-${theme.id}`}
                              className={`min-w-0 shrink truncate whitespace-nowrap text-[12px] font-normal leading-none ${
                                isSelected
                                  ? "text-[var(--theme-picker-row-selected-description)]"
                                  : "text-[var(--theme-picker-row-description)]"
                              }`}
                            >
                              {theme.description}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      {(theme.metaLabel || theme.builtin === false) && (
                        <div className="flex shrink-0 items-center gap-2">
                          {theme.metaLabel && (
                            <span
                              data-testid={`color-theme-meta-${theme.id}`}
                              className="shrink-0 whitespace-nowrap text-[12px] font-normal leading-none text-[var(--theme-picker-row-meta)]"
                            >
                              {theme.metaLabel}
                            </span>
                          )}
                          {theme.builtin === false && (
                            <button
                              type="button"
                              aria-label={`Remove ${theme.name}`}
                              data-testid={`theme-remove-${theme.id}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                removeCustomColorTheme(theme.id);
                              }}
                              className="inline-flex h-6 w-6 items-center justify-center rounded border-0 bg-transparent text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                            >
                              <Trash2 size={13} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                {!isVirtualized && (
                  <>
                    <button
                      type="button"
                      data-testid="theme-import"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex h-[48px] w-full items-center justify-between gap-3 rounded-[8px] border border-transparent bg-[var(--surface-raised)] px-3 text-left text-[var(--text-muted)] transition-colors hover:border-[var(--text-muted)] hover:text-[var(--text-strong)] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2 text-[13px] font-medium">
                        <Upload size={14} aria-hidden="true" />
                        <span>Import JSON</span>
                      </span>
                      {importError ? (
                        <span
                          data-testid="theme-import-error"
                          className="truncate text-[11px] text-rose-500"
                        >
                          {importError}
                        </span>
                      ) : (
                        <span className="shrink-0 text-[11px] opacity-75">
                          name · mode · colors
                        </span>
                      )}
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,application/json"
                      hidden
                      data-testid="theme-import-file"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (file) void handleImportFile(file);
                      }}
                    />
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        <aside
          aria-label="Live theme preview"
          data-preview-theme={activeThemeDefinition.id}
          className="rounded-2xl border-0 bg-[var(--theme-picker-bg)] p-4 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[var(--text-strong)] truncate">
                {activeThemeDefinition.name}
              </div>
              {activeThemeDefinition.description ? (
                <div className="text-[11.5px] text-[var(--text-muted)] truncate">
                  {activeThemeDefinition.description}
                </div>
              ) : null}
            </div>
            <span className="shrink-0 rounded-full bg-[var(--theme-picker-badge-bg)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--theme-picker-badge-fg)] capitalize">
              {activeThemeDefinition.scheme}
            </span>
          </div>

          <div
            aria-hidden="true"
            className="grid grid-cols-[76px_minmax(0,1fr)] h-[144px] overflow-hidden rounded-lg border border-[var(--swatch-border)] bg-[var(--swatch-canvas)]"
          >
            <div className="flex flex-col gap-1.5 border-r border-[var(--swatch-border)] p-2.5">
              <div className="h-2 w-10 rounded-full bg-[var(--swatch-text)] opacity-80" />
              <div className="mt-1 h-2 w-12 rounded-full bg-[var(--swatch-muted)] opacity-50" />
              <div className="h-2 w-9 rounded-full bg-[var(--swatch-muted)] opacity-35" />
              <div className="h-2 w-11 rounded-full bg-[var(--swatch-muted)] opacity-35" />
              <div className="mt-auto h-2 w-8 rounded-full bg-[var(--swatch-accent)] opacity-80" />
            </div>
            <div className="flex flex-col justify-between bg-[var(--swatch-base)] p-3">
              <div className="space-y-1.5">
                <div className="h-2.5 w-20 rounded-full bg-[var(--swatch-text)] opacity-85" />
                <div className="h-2 w-36 rounded-full bg-[var(--swatch-muted)] opacity-50" />
                <div className="h-2 w-28 rounded-full bg-[var(--swatch-muted)] opacity-35" />
              </div>
              <div className="flex items-center justify-between rounded-md border border-[var(--swatch-border)] bg-[var(--swatch-raised)] px-2.5 py-2">
                <div className="h-2 w-24 rounded-full bg-[var(--swatch-muted)] opacity-45" />
                <div className="h-4 w-4 rounded bg-[var(--swatch-accent)]" />
              </div>
            </div>
          </div>

          <div className="space-y-2.5 border-t border-[var(--border-weak)] pt-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted)]">
                Appearance
              </span>
              <button
                type="button"
                onClick={() => {
                  resetPerThemeSettings(activeThemeDefinition.id);
                  setColorThemeSystemSync(false);
                  setColorThemeTextScale("default");
                  setColorThemeZoomScale("100");
                  setColorThemeSidebarMode("pinned");
                  setColorThemeCodeSyntaxTheme("auto");
                  setColorThemeStreamingFeel("smooth");
                  setColorThemeShowTimestamps(false);
                  setColorThemeZenMode(false);
                }}
                className="inline-flex items-center gap-1 rounded-[4px] border-0 bg-transparent px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] cursor-pointer"
              >
                <RotateCcw size={11} aria-hidden="true" />
                <span>Reset</span>
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 text-[12.5px] text-[var(--text-weak)]">
              <span>Text size</span>
              <div
                role="group"
                aria-label="Text size"
                className="inline-flex items-center rounded-full bg-[var(--surface-inset)] p-0.5"
              >
                {(["compact", "default", "large"] as readonly ThemeTextScale[]).map((scale) => {
                  const active = snapshot.textScale === scale;
                  return (
                    <button
                      key={scale}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setColorThemeTextScale(scale)}
                      className={`rounded-full border-0 px-2.5 py-0.5 text-[11px] font-medium capitalize cursor-pointer transition-colors ${
                        active
                          ? "bg-[var(--surface-base)] text-[var(--text-strong)] shadow-xs"
                          : "bg-transparent text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                      }`}
                    >
                      {scale}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 text-[12.5px] text-[var(--text-weak)]">
              <span>Zoom size</span>
              <div
                role="group"
                aria-label="Zoom size"
                className="inline-flex items-center rounded-full bg-[var(--surface-inset)] p-0.5"
              >
                {THEME_ZOOM_SCALES.map((zoom: ThemeZoomScale) => {
                  const active = snapshot.zoomScale === zoom;
                  return (
                    <button
                      key={zoom}
                      type="button"
                      aria-pressed={active}
                      data-testid={`theme-zoom-option-${zoom}`}
                      onClick={() => setColorThemeZoomScale(zoom)}
                      className={`rounded-full border-0 px-2.5 py-0.5 text-[11px] font-medium tabular-nums cursor-pointer transition-colors ${
                        active
                          ? "bg-[var(--surface-base)] text-[var(--text-strong)] shadow-xs"
                          : "bg-transparent text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                      }`}
                    >
                      {zoom}%
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="flex items-center justify-between gap-2 text-[12.5px] text-[var(--text-weak)] cursor-pointer">
              <span>Match OS theme</span>
              <ThemeSwitch
                checked={snapshot.systemSync}
                onChange={(next) => setColorThemeSystemSync(next)}
              />
            </label>
            <label className="flex items-center justify-between gap-2 text-[12.5px] text-[var(--text-weak)] cursor-pointer">
              <span>Crisp borders</span>
              <ThemeSwitch
                checked={activeSettings.highContrastBorders}
                onChange={(next) =>
                  updatePerThemeSettings(activeThemeDefinition.id, {
                    highContrastBorders: next,
                  })
                }
              />
            </label>
            <div className="flex items-center justify-between gap-2 text-[12.5px] text-[var(--text-weak)]">
              <span>Sidebar mode</span>
              <div
                role="group"
                aria-label="Sidebar mode"
                className="inline-flex items-center rounded-full bg-[var(--surface-inset)] p-0.5"
              >
                {(
                  [
                    ["pinned", "Pinned"],
                    ["auto-hide", "Auto-hide"],
                  ] as readonly [ThemeSidebarMode, string][]
                ).map(([mode, label]) => {
                  const active = snapshot.sidebarMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setColorThemeSidebarMode(mode)}
                      className={`rounded-full border-0 px-2.5 py-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                        active
                          ? "bg-[var(--surface-base)] text-[var(--text-strong)] shadow-xs"
                          : "bg-transparent text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 text-[12.5px] text-[var(--text-weak)]">
              <span>Code syntax</span>
              <div
                role="group"
                aria-label="Code syntax theme"
                className="inline-flex items-center rounded-full bg-[var(--surface-inset)] p-0.5"
              >
                {(["auto", "dark", "light"] as readonly ThemeCodeSyntaxTheme[]).map((syntax) => {
                  const active = snapshot.codeSyntaxTheme === syntax;
                  return (
                    <button
                      key={syntax}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setColorThemeCodeSyntaxTheme(syntax)}
                      className={`rounded-full border-0 px-2.5 py-0.5 text-[11px] font-medium capitalize cursor-pointer transition-colors ${
                        active
                          ? "bg-[var(--surface-base)] text-[var(--text-strong)] shadow-xs"
                          : "bg-transparent text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                      }`}
                    >
                      {syntax}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 text-[12.5px] text-[var(--text-weak)]">
              <span>Streaming</span>
              <div
                role="group"
                aria-label="Streaming feel"
                className="inline-flex items-center rounded-full bg-[var(--surface-inset)] p-0.5"
              >
                {(["smooth", "instant"] as readonly ThemeStreamingFeel[]).map((feel) => {
                  const active = snapshot.streamingFeel === feel;
                  return (
                    <button
                      key={feel}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setColorThemeStreamingFeel(feel)}
                      className={`rounded-full border-0 px-2.5 py-0.5 text-[11px] font-medium capitalize cursor-pointer transition-colors ${
                        active
                          ? "bg-[var(--surface-base)] text-[var(--text-strong)] shadow-xs"
                          : "bg-transparent text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                      }`}
                    >
                      {feel}
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="flex items-center justify-between gap-2 text-[12.5px] text-[var(--text-weak)] cursor-pointer">
              <span>Show timestamps</span>
              <ThemeSwitch
                checked={snapshot.showTimestamps}
                onChange={(next) => setColorThemeShowTimestamps(next)}
              />
            </label>
            <label className="flex items-center justify-between gap-2 text-[12.5px] text-[var(--text-weak)] cursor-pointer">
              <span>Zen mode</span>
              <ThemeSwitch
                checked={snapshot.zenMode}
                onChange={(next) => setColorThemeZenMode(next)}
              />
            </label>
          </div>
        </aside>
      </div>

      {settingsTheme ? (
        <ThemeSettingsPopover
          theme={settingsTheme}
          settings={getPerThemeSettings(settingsTheme.id, snapshot)}
          onUpdate={(patch) => updatePerThemeSettings(settingsTheme.id, patch)}
          onReset={() => resetPerThemeSettings(settingsTheme.id)}
          onClose={closeSettingsPopover}
        />
      ) : null}
    </section>
  );
};
