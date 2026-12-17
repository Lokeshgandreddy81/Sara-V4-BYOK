import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  COLOR_THEMES,
  PICKER_ROW_HEIGHT_PX,
  PICKER_VIRTUALIZE_THRESHOLD,
  computeVirtualWindow,
  findTypeaheadMatchIndex,
  resolveNextListboxIndex,
  type ColorThemeDefinition,
  type ColorThemeId,
} from "./colorTheme";
import { ColorThemePicker } from "./ColorThemePicker";

test("ColorThemePicker renders Dark Modern selected row with name, muted description, and gear button", () => {
  const html = renderToStaticMarkup(
    React.createElement(ColorThemePicker, {
      selectedThemeId: "dark-modern",
    })
  );

  assert.match(html, /role="listbox"/);
  assert.match(html, /role="option"/);
  assert.match(html, /data-testid="color-theme-row-dark-modern"[^>]*data-selected="true"/);
  assert.match(html, /aria-selected="true"/);
  assert.match(html, />Dark Modern<\/span>/);
  assert.match(html, />Default Dark Modern<\/span>/);
  assert.match(html, /aria-label="Configure Dark Modern settings"/);
  assert.match(html, /data-testid="color-theme-gear-dark-modern"/);
});

test("ColorThemePicker handles missing description and long theme names without breaking structure", () => {
  const customThemes: ColorThemeDefinition[] = [
    {
      ...COLOR_THEMES[0]!,
      id: "dark-modern",
      name: "Ultra Long Custom Color Theme Name That Must Truncate Cleanly Without Wrapping Or Pushing The Gear",
      description: undefined,
    },
    {
      ...COLOR_THEMES[1]!,
      id: "light-modern",
      name: "Light Modern",
      description: "Default Light Modern",
    },
  ];

  const html = renderToStaticMarkup(
    React.createElement(ColorThemePicker, {
      themes: customThemes,
      selectedThemeId: "dark-modern",
    })
  );

  assert.doesNotMatch(html, /data-testid="color-theme-description-dark-modern"/);
  assert.match(html, /data-testid="color-theme-description-light-modern"/);
  assert.match(html, /truncate/);
  assert.match(html, /data-testid="color-theme-gear-dark-modern"/);
});

test("ColorThemePicker virtualizes lists exceeding 30 themes and exposes accurate aria-setsize", () => {
  const manyThemes: ColorThemeDefinition[] = Array.from({ length: 42 }, (_, idx) => {
    const base = COLOR_THEMES[idx % COLOR_THEMES.length]!;
    return {
      ...base,
      id: `theme-${idx}` as ColorThemeId,
      name: `Theme ${idx + 1}`,
      description: `Variant ${idx + 1}`,
    };
  });

  const html = renderToStaticMarkup(
    React.createElement(ColorThemePicker, {
      themes: manyThemes,
      selectedThemeId: "theme-0" as ColorThemeId,
    })
  );

  assert.match(html, /data-virtualized="true"/);
  assert.match(html, /aria-setsize="42"/);
  const optionMatches = html.match(/role="option"/g) ?? [];
  assert.ok(
    optionMatches.length < manyThemes.length && optionMatches.length > 0,
    `Expected windowed subset of 42 rows, rendered ${optionMatches.length}`
  );

  const windowAtMid = computeVirtualWindow(
    42,
    PICKER_ROW_HEIGHT_PX * 15,
    384,
    PICKER_ROW_HEIGHT_PX,
    4
  );
  assert.equal(windowAtMid.totalHeight, 42 * PICKER_ROW_HEIGHT_PX);
  assert.equal(windowAtMid.startIndex, 11);
  assert.equal(windowAtMid.endIndex, 27);
  assert.equal(windowAtMid.offsetTop, 11 * PICKER_ROW_HEIGHT_PX);
  assert.equal(PICKER_VIRTUALIZE_THRESHOLD, 30);
});

test("ColorThemePicker renders all 5 appearances including right-aligned light themes meta label", () => {
  const html = renderToStaticMarkup(
    React.createElement(ColorThemePicker, {
      selectedThemeId: "light-modern",
    })
  );

  assert.match(html, /data-testid="color-theme-row-total-default"/);
  assert.match(html, />Total Default<\/span>/);
  assert.match(html, />Antigravity Default Light<\/span>/);

  assert.match(html, /data-testid="color-theme-row-dark-modern"/);
  assert.match(html, />Dark Modern<\/span>/);

  assert.match(html, /data-testid="color-theme-row-light-visual-studio"/);
  assert.match(html, />Light \(Visual Studio\)<\/span>/);
  assert.match(html, />Visual Studio Light<\/span>/);
  assert.match(
    html,
    /data-testid="color-theme-meta-light-visual-studio"[^>]*>light themes<\/span>/
  );

  assert.match(html, /data-testid="color-theme-row-light-modern"[^>]*data-selected="true"/);
  assert.match(html, />Light Modern<\/span>/);
  assert.match(html, />Default Light Modern<\/span>/);

  assert.match(html, /data-testid="color-theme-row-light-plus"/);
  assert.match(html, />Light\+<\/span>/);
  assert.match(html, />Default Light\+<\/span>/);

  assert.match(html, /data-testid="color-theme-row-tokyo-night"/);
  assert.match(html, />Tokyo Night<\/span>/);

  assert.match(html, /data-testid="color-theme-row-solarized-dark"/);
  assert.match(html, />Solarized Dark<\/span>/);

  assert.match(html, /data-testid="color-theme-row-monokai-dimmed"/);
  assert.match(html, />Monokai Dimmed<\/span>/);

  assert.match(html, /data-testid="color-theme-row-monokai"/);
  assert.match(html, />Monokai<\/span>/);

  assert.match(html, /data-testid="color-theme-row-dark-plus"/);
  assert.match(html, />Dark\+<\/span>/);

  assert.match(html, /data-testid="color-theme-row-tokyo-night-light"/);
  assert.match(html, />Tokyo Night Light<\/span>/);

  assert.match(html, /data-testid="color-theme-row-kimbie-dark"/);
  assert.match(html, />Kimbie Dark<\/span>/);

  assert.match(html, /data-testid="color-theme-row-dark-visual-studio"/);
  assert.match(html, />Dark \(Visual Studio\)<\/span>/);
  assert.match(html, />Visual Studio Dark<\/span>/);

  assert.match(html, /data-testid="color-theme-row-abyss"/);
  assert.match(html, />Abyss<\/span>/);

  assert.match(html, /data-testid="color-theme-row-red"/);
  assert.match(html, />Red<\/span>/);

  assert.match(html, /data-testid="color-theme-row-tomorrow-night-blue"/);
  assert.match(html, />Tomorrow Night Blue<\/span>/);

  assert.match(html, /data-testid="color-theme-row-quiet-light"/);
  assert.match(html, />Quiet Light<\/span>/);

  assert.match(html, /data-testid="color-theme-row-solarized-light"/);
  assert.match(html, />Solarized Light<\/span>/);

  assert.match(html, /data-testid="color-theme-row-dark-high-contrast"/);
  assert.match(html, />Dark High Contrast<\/span>/);
  assert.match(html, />Default High Contrast<\/span>/);

  assert.match(html, /data-testid="color-theme-row-light-high-contrast"/);
  assert.match(html, />Light High Contrast<\/span>/);
  assert.match(html, />Default High Contrast Light<\/span>/);

  assert.match(html, /data-testid="color-theme-row-tokyo-night-storm"/);
  assert.match(html, />Tokyo Night Storm<\/span>/);
});

test("keyboard navigation helpers handle ArrowDown, ArrowUp, Home, End, and type-ahead", () => {
  assert.equal(resolveNextListboxIndex(0, "ArrowDown", 5), 1);
  assert.equal(resolveNextListboxIndex(4, "ArrowDown", 5), 4);
  assert.equal(resolveNextListboxIndex(2, "ArrowUp", 5), 1);
  assert.equal(resolveNextListboxIndex(0, "ArrowUp", 5), 0);
  assert.equal(resolveNextListboxIndex(4, "Home", 5), 0);
  assert.equal(resolveNextListboxIndex(1, "End", 5), 4);
  assert.equal(resolveNextListboxIndex(1, "Tab", 5), null);

  assert.equal(findTypeaheadMatchIndex(COLOR_THEMES, "total", 0), 0);
  assert.equal(findTypeaheadMatchIndex(COLOR_THEMES, "dark", 0), 1);
  assert.equal(findTypeaheadMatchIndex(COLOR_THEMES, "light (visual", 0), 2);
  assert.equal(findTypeaheadMatchIndex(COLOR_THEMES, "light modern", 0), 3);
  assert.equal(findTypeaheadMatchIndex(COLOR_THEMES, "light+", 0), 4);
  assert.equal(findTypeaheadMatchIndex(COLOR_THEMES, "dark (visual", 0), 12);
  assert.equal(findTypeaheadMatchIndex(COLOR_THEMES, "abyss", 0), 13);
  assert.equal(findTypeaheadMatchIndex(COLOR_THEMES, "red", 0), 14);
  assert.equal(findTypeaheadMatchIndex(COLOR_THEMES, "tomorrow", 0), 15);
  assert.equal(findTypeaheadMatchIndex(COLOR_THEMES, "quiet", 0), 16);
  assert.equal(findTypeaheadMatchIndex(COLOR_THEMES, "solarized light", 0), 17);
  assert.equal(findTypeaheadMatchIndex(COLOR_THEMES, "dark high", 0), 18);
  assert.equal(findTypeaheadMatchIndex(COLOR_THEMES, "light high", 0), 19);
  assert.equal(findTypeaheadMatchIndex(COLOR_THEMES, "tokyo night storm", 0), 20);
  assert.equal(findTypeaheadMatchIndex(COLOR_THEMES, "zzzzz", 0), -1);
});

test("ColorThemePicker.tsx contains zero raw hex literals and zero inline color style objects", () => {
  const pickerSource = fs.readFileSync(new URL("./ColorThemePicker.tsx", import.meta.url), "utf8");

  assert.doesNotMatch(
    pickerSource,
    /#[0-9a-fA-F]{3,8}\b/,
    "ColorThemePicker.tsx must not contain raw hex color literals"
  );
  assert.doesNotMatch(
    pickerSource,
    /\bstyle=\{\{[^}]*(color|background|borderColor)\b/i,
    "ColorThemePicker.tsx must not use inline style objects for theme colors"
  );
});

test("ColorThemePicker renders Zoom size options 75%, 85%, 100%, 110%", () => {
  const html = renderToStaticMarkup(
    React.createElement(ColorThemePicker, {
      selectedThemeId: "dark-modern",
    })
  );

  assert.match(html, /aria-label="Zoom size"/);
  for (const zoom of ["75", "85", "100", "110"]) {
    assert.match(html, new RegExp(`data-testid="theme-zoom-option-${zoom}"`));
    assert.match(html, new RegExp(`>${zoom}%<`));
  }
});
