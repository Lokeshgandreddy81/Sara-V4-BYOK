import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Check, Search, Trash2, Upload, X } from "lucide-react";
import {
  COLOR_THEMES,
  FULL_ZOOM_VIEWPORT_QUERY,
  PICKER_ROW_HEIGHT_PX,
  PICKER_TOUCH_ROW_HEIGHT_PX,
  PICKER_VIRTUALIZE_THRESHOLD,
  PICKER_VIRTUAL_VIEWPORT_PX,
  THEME_ZOOM_SCALES,
  computeVirtualWindow,
  findTypeaheadMatchIndex,
  getColorThemeSnapshot,
  importCustomColorTheme,
  removeCustomColorTheme,
  resolveNextListboxIndex,
  setActiveColorTheme,
  setColorThemeZoomScale,
  subscribeColorTheme,
  type ColorThemeDefinition,
  type ColorThemeId,
  type ThemeZoomScale,
} from "./colorTheme";

const TYPEAHEAD_RESET_MS = 550;

function subscribeTouchLayout(onChange: () => void): () => void {
  const query = window.matchMedia(FULL_ZOOM_VIEWPORT_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export interface ColorThemePickerProps {
  /** Optional custom theme list (defaults to built-in COLOR_THEMES). */
  themes?: readonly ColorThemeDefinition[];
  /** Controlled override for active theme ID (defaults to global store). */
  selectedThemeId?: ColorThemeId;
  /** Controlled override for theme selection (defaults to global store). */
  onSelectTheme?: (themeId: ColorThemeId) => void;
  /** Optional heading text; pass empty string to hide header. */
  heading?: string;
  /** Optional callback to close the themes quick-pick screen. */
  onClose?: () => void;
}

export const ColorThemePicker: React.FC<ColorThemePickerProps> = ({
  themes = COLOR_THEMES,
  selectedThemeId,
  onSelectTheme,
  heading: _heading = "Color Theme",
  onClose,
}) => {
  const snapshot = useSyncExternalStore(
    subscribeColorTheme,
    getColorThemeSnapshot,
    getColorThemeSnapshot
  );

  const activeThemeId = selectedThemeId ?? snapshot.activeThemeId;

  const isTouchLayout = useSyncExternalStore(
    subscribeTouchLayout,
    () => window.matchMedia(FULL_ZOOM_VIEWPORT_QUERY).matches,
    () => false
  );
  const rowHeight = isTouchLayout ? PICKER_TOUCH_ROW_HEIGHT_PX : PICKER_ROW_HEIGHT_PX;

  const [query, setQuery] = useState("");
  const [scrollTop, setScrollTop] = useState(0);
  const [importError, setImportError] = useState<string | null>(null);

  const listboxRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const optionRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const typeaheadBufferRef = useRef("");
  const typeaheadTimerRef = useRef<number | null>(null);

  const allThemes = useMemo(
    () => (themes === COLOR_THEMES ? [...themes, ...snapshot.customThemes] : themes),
    [themes, snapshot.customThemes]
  );

  const visibleThemes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allThemes;
    return allThemes.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.description ?? "").toLowerCase().includes(q) ||
        t.scheme.toLowerCase().includes(q)
    );
  }, [allThemes, query]);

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
        ? computeVirtualWindow(
            visibleThemes.length,
            scrollTop,
            PICKER_VIRTUAL_VIEWPORT_PX,
            rowHeight
          )
        : {
            startIndex: 0,
            endIndex: visibleThemes.length,
            totalHeight: visibleThemes.length * rowHeight,
            offsetTop: 0,
          },
    [isVirtualized, visibleThemes.length, scrollTop, rowHeight]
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
        const rowTop = index * rowHeight;
        const rowBottom = rowTop + rowHeight;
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
    [isVirtualized, visibleThemes, rowHeight]
  );

  const handleOptionKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>, index: number, theme: ColorThemeDefinition) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        commitSelection(theme.id);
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
    [commitSelection, focusOptionAtIndex, visibleThemes]
  );

  return (
    <section
      data-color-theme-picker-root="true"
      data-testid="color-theme-picker"
      className="mx-auto w-full max-w-[600px] overflow-hidden rounded-xl border border-[var(--theme-picker-border)] bg-[var(--theme-picker-bg)] text-[var(--text-strong)] shadow-[0_18px_54px_rgba(0,0,0,0.16)]"
    >
      {/* Command palette input header */}
      <div className="flex items-center gap-2 border-b border-[var(--border-weak)] px-3.5 py-2.5">
        <Search size={14} className="shrink-0 text-[var(--text-muted)]" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setScrollTop(0);
          }}
          placeholder="Select Color Theme..."
          aria-label="Filter color themes"
          className="h-7 flex-1 border-0 bg-transparent text-[13.5px] text-[var(--text-strong)] placeholder:text-[var(--text-muted)] outline-none"
        />
        <button
          type="button"
          data-testid="theme-import"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border-0 bg-transparent px-2 text-[11.5px] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] cursor-pointer"
        >
          <Upload size={11.5} aria-hidden="true" />
          <span>{importError ? importError : "Import"}</span>
        </button>
        {onClose && (
          <button
            type="button"
            data-testid="theme-close"
            aria-label="Close themes"
            title="Close"
            onClick={onClose}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] cursor-pointer"
          >
            <X size={13} aria-hidden="true" />
          </button>
        )}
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
      </div>

      {/* Pure typography quick-pick listbox */}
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
        className="max-h-[440px] overflow-y-auto p-1.5 cool-scrollbar"
      >
        {visibleThemes.length === 0 ? (
          <div
            data-testid="color-theme-empty"
            className="flex h-[36px] items-center px-2.5 text-[12.5px] text-[var(--text-muted)]"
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
                    style={{ height: rowHeight }}
                    className={`group flex w-full items-center justify-between gap-3 rounded-lg px-2.5 select-none cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--theme-focus-ring)] ${
                      isSelected
                        ? "bg-[var(--surface-inset)]"
                        : "bg-transparent hover:bg-[var(--theme-picker-row-hover)]"
                    }`}
                  >
                    <div className="min-w-0 flex-1 flex items-center gap-2 overflow-hidden">
                      <span
                        data-testid={`color-theme-name-${theme.id}`}
                        className={`truncate text-[13px] leading-none ${
                          isSelected
                            ? "font-medium text-[var(--text-strong)]"
                            : "font-normal text-[var(--theme-picker-row-name)]"
                        }`}
                      >
                        {theme.name}
                      </span>
                      {theme.description && (
                        <span
                          data-testid={`color-theme-description-${theme.id}`}
                          className="sr-only"
                        >
                          {theme.description}
                        </span>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {theme.metaLabel && (
                        <span
                          data-testid={`color-theme-meta-${theme.id}`}
                          className="text-[11px] text-[var(--theme-picker-row-meta)]"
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
                          className="inline-flex h-5 w-5 items-center justify-center rounded border-0 bg-transparent text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 size={12} aria-hidden="true" />
                        </button>
                      )}
                      {isSelected && (
                        <Check
                          size={14}
                          strokeWidth={2}
                          aria-hidden="true"
                          data-testid={`color-theme-check-${theme.id}`}
                          className="shrink-0 text-[var(--text-strong)]"
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Subtle bottom utility footer */}
      <div className="flex items-center justify-between border-t border-[var(--border-weak)] bg-[var(--surface-raised)] px-3.5 py-2 text-[11px] text-[var(--text-muted)]">
        <span>↑↓ navigate · Enter apply</span>
        <div role="group" aria-label="Zoom size" className="inline-flex items-center gap-1">
          {THEME_ZOOM_SCALES.map((zoom: ThemeZoomScale) => {
            const active = snapshot.zoomScale === zoom;
            return (
              <button
                key={zoom}
                type="button"
                aria-pressed={active}
                data-testid={`theme-zoom-option-${zoom}`}
                onClick={() => setColorThemeZoomScale(zoom)}
                className={`rounded-md border-0 px-1.5 py-0.5 text-[11px] font-medium tabular-nums cursor-pointer transition-colors ${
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
    </section>
  );
};
