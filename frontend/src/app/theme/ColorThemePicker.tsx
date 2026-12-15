import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { RotateCcw, Search, Settings, X } from "lucide-react";
import {
  COLOR_THEMES,
  PICKER_ROW_HEIGHT_PX,
  PICKER_VIRTUALIZE_THRESHOLD,
  PICKER_VIRTUAL_VIEWPORT_PX,
  computeVirtualWindow,
  findTypeaheadMatchIndex,
  getColorThemeSnapshot,
  getPerThemeSettings,
  resetPerThemeSettings,
  resolveNextListboxIndex,
  setActiveColorTheme,
  subscribeColorTheme,
  updatePerThemeSettings,
  type ColorThemeDefinition,
  type ColorThemeId,
  type PerThemeSettings,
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

function ThemeSettingsPopover({
  theme,
  settings,
  onUpdate,
  onReset,
  onClose,
}: ThemeSettingsPopoverProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const firstControlRef = useRef<HTMLInputElement | null>(null);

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
          <input
            ref={firstControlRef}
            type="checkbox"
            checked={settings.highContrastBorders}
            onChange={(event) => onUpdate({ highContrastBorders: event.target.checked })}
            data-testid="theme-setting-high-contrast-borders"
            className="h-4 w-4 accent-[var(--accent-brand)] cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-3 text-[13px] text-[var(--text-strong)] cursor-pointer">
          <span>Show inline descriptions</span>
          <input
            type="checkbox"
            checked={settings.showDescriptions}
            onChange={(event) => onUpdate({ showDescriptions: event.target.checked })}
            data-testid="theme-setting-show-descriptions"
            className="h-4 w-4 accent-[var(--accent-brand)] cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-3 text-[13px] text-[var(--text-strong)] cursor-pointer">
          <span>Reduce motion</span>
          <input
            type="checkbox"
            checked={settings.reduceMotion}
            onChange={(event) => onUpdate({ reduceMotion: event.target.checked })}
            data-testid="theme-setting-reduce-motion"
            className="h-4 w-4 accent-[var(--accent-brand)] cursor-pointer"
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
  heading = "Color Theme",
}) => {
  const snapshot = useSyncExternalStore(
    subscribeColorTheme,
    getColorThemeSnapshot,
    getColorThemeSnapshot
  );

  const activeThemeId = selectedThemeId ?? snapshot.activeThemeId;
  const activeSettings = getPerThemeSettings(activeThemeId, snapshot);

  const [filterQuery, setFilterQuery] = useState("");
  const [settingsOpenThemeId, setSettingsOpenThemeId] = useState<ColorThemeId | null>(null);
  const [scrollTop, setScrollTop] = useState(0);

  const listboxRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const gearRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const typeaheadBufferRef = useRef("");
  const typeaheadTimerRef = useRef<number | null>(null);

  const visibleThemes = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return themes;
    return themes.filter((theme) => {
      const text =
        `${theme.name} ${theme.description ?? ""} ${theme.metaLabel ?? ""} ${theme.scheme}`.toLowerCase();
      return text.includes(q);
    });
  }, [themes, filterQuery]);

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
        gearRefs.current.get(returningThemeId)?.focus();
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

      if (event.key === "ArrowRight") {
        event.preventDefault();
        gearRefs.current.get(theme.id)?.focus();
        return;
      }

      if (event.key === "Escape") {
        if (settingsOpenThemeId) {
          event.preventDefault();
          event.stopPropagation();
          closeSettingsPopover();
        } else if (filterQuery) {
          event.preventDefault();
          setFilterQuery("");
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
    [
      closeSettingsPopover,
      commitSelection,
      filterQuery,
      focusOptionAtIndex,
      settingsOpenThemeId,
      visibleThemes,
    ]
  );

  const settingsTheme = useMemo(
    () => (settingsOpenThemeId ? (themes.find((t) => t.id === settingsOpenThemeId) ?? null) : null),
    [settingsOpenThemeId, themes]
  );

  return (
    <section
      data-color-theme-picker-root="true"
      data-testid="color-theme-picker"
      className="w-full rounded-[8px] border border-[var(--theme-picker-border)] bg-[var(--theme-picker-bg)] p-4 text-[var(--text-strong)]"
    >
      {heading ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-serif text-[20px] font-medium tracking-[-0.01em] text-[var(--text-strong)]">
              {heading}
            </h2>
            <p className="text-[13px] text-[var(--text-muted)]">
              Select a workspace color theme or configure per-theme display preferences.
            </p>
          </div>
          <span
            data-testid="color-theme-count-badge"
            className="rounded-full bg-[var(--theme-picker-badge-bg)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--theme-picker-badge-fg)] tabular-nums"
          >
            {visibleThemes.length} themes
          </span>
        </div>
      ) : null}

      <div className="relative mb-3">
        <Search
          size={15}
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
        />
        <input
          type="text"
          value={filterQuery}
          onChange={(event) => {
            setFilterQuery(event.target.value);
            setScrollTop(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && visibleThemes.length > 0) {
              event.preventDefault();
              focusOptionAtIndex(0);
            } else if (event.key === "Escape" && filterQuery) {
              event.preventDefault();
              event.stopPropagation();
              setFilterQuery("");
            }
          }}
          placeholder="Select Color Theme (Up/Down keys to navigate)"
          aria-label="Filter color themes"
          data-testid="color-theme-filter-input"
          className="h-9 w-full rounded-[6px] border border-[var(--border-weak)] bg-[var(--surface-inset)] pl-9 pr-3 text-[13px] text-[var(--text-strong)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[var(--theme-focus-ring)]"
        />
      </div>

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
        className={isVirtualized ? "max-h-[384px] overflow-y-auto cool-scrollbar" : "space-y-0.5"}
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
                    className={`group flex h-[48px] w-full items-center justify-between gap-2 rounded-[7px] border pl-[16px] pr-[14px] shadow-none select-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--theme-focus-ring)] ${
                      isSelected
                        ? "border-[var(--theme-picker-row-selected-border)] bg-[var(--theme-picker-row-selected-bg)]"
                        : "border-transparent bg-transparent hover:bg-[var(--theme-picker-row-hover)]"
                    }`}
                  >
                    <div className="min-w-0 flex-1 flex items-baseline gap-[10px] overflow-hidden">
                      <span
                        data-testid={`color-theme-name-${theme.id}`}
                        className={`min-w-0 shrink truncate text-[18px] font-medium leading-none ${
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
                          className={`min-w-0 shrink truncate whitespace-nowrap text-[15px] font-normal leading-none ${
                            isSelected
                              ? "text-[var(--theme-picker-row-selected-description)]"
                              : "text-[var(--theme-picker-row-description)]"
                          }`}
                        >
                          {theme.description}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      {theme.metaLabel ? (
                        <span
                          data-testid={`color-theme-meta-${theme.id}`}
                          className="shrink-0 whitespace-nowrap text-[14px] font-normal leading-none text-[var(--theme-picker-row-meta)]"
                        >
                          {theme.metaLabel}
                        </span>
                      ) : null}
                      <button
                        ref={(node) => {
                          if (node) {
                            gearRefs.current.set(theme.id, node);
                          } else {
                            gearRefs.current.delete(theme.id);
                          }
                        }}
                        type="button"
                        aria-label={`Configure ${theme.name} settings`}
                        aria-haspopup="dialog"
                        aria-expanded={settingsOpenThemeId === theme.id}
                        data-testid={`color-theme-gear-${theme.id}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          setSettingsOpenThemeId((prev) => (prev === theme.id ? null : theme.id));
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "ArrowLeft") {
                            event.preventDefault();
                            event.stopPropagation();
                            optionRefs.current.get(theme.id)?.focus();
                          } else if (event.key === "Escape" && settingsOpenThemeId) {
                            event.preventDefault();
                            event.stopPropagation();
                            closeSettingsPopover();
                          }
                        }}
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[5px] border-0 bg-transparent hover:bg-[var(--theme-picker-gear-hover-bg)] hover:text-[var(--theme-picker-gear-hover)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--theme-focus-ring)] cursor-pointer ${
                          isSelected
                            ? "text-[var(--theme-picker-gear-selected)]"
                            : "text-[var(--theme-picker-gear)]"
                        }`}
                      >
                        <Settings size={20} strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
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
