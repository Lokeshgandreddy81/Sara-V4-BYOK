import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  COLOR_THEMES,
  COLOR_THEME_STORAGE_KEY,
  COLOR_THEME_TOKEN_KEYS,
  COLOR_THEME_ZOOM_SCALE_KEY,
  DEFAULT_COLOR_THEME_ID,
  applyColorThemeToElement,
  getColorThemeSnapshot,
  getPerThemeSettings,
  initializeColorTheme,
  loadPersistedColorThemeId,
  resetPerThemeSettings,
  resolveColorTheme,
  setActiveColorTheme,
  setColorThemeZoomScale,
  subscribeColorTheme,
  updatePerThemeSettings,
  type StorageLike,
} from "./colorTheme.js";

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

test("Total Default is the default theme on first load with an empty preference store", () => {
  const storage = createMemoryStorage();
  const loadedId = loadPersistedColorThemeId(storage);
  assert.equal(loadedId, "total-default");
  assert.equal(DEFAULT_COLOR_THEME_ID, "total-default");

  const resolved = resolveColorTheme(null);
  assert.equal(resolved.id, "total-default");
  assert.equal(resolved.name, "Total Default");
  assert.equal(resolved.description, "Antigravity Default Light");
  assert.equal(resolved.scheme, "light");
});

test("Every built-in theme defines the complete token set including light-mode fallback", () => {
  const lightTheme = resolveColorTheme("light-modern");
  assert.equal(lightTheme.scheme, "light");

  for (const theme of COLOR_THEMES) {
    for (const key of COLOR_THEME_TOKEN_KEYS) {
      const value = theme.tokens[key];
      assert.equal(
        typeof value === "string" && value.trim().length > 0,
        true,
        `Theme ${theme.id} is missing token ${key}`
      );
    }
  }
});

test("Selecting a theme persists across reload and reverting to Dark Modern restores the exact palette", () => {
  const storage = createMemoryStorage();
  initializeColorTheme(storage);
  assert.equal(getColorThemeSnapshot().activeThemeId, "total-default");

  let notifications = 0;
  const unsubscribe = subscribeColorTheme(() => {
    notifications += 1;
  });

  setActiveColorTheme("light-modern", storage);
  assert.equal(storage.getItem(COLOR_THEME_STORAGE_KEY), "light-modern");
  assert.equal(loadPersistedColorThemeId(storage), "light-modern");
  assert.equal(getColorThemeSnapshot().activeThemeId, "light-modern");
  assert.equal(notifications, 1);

  // Simulate reload by re-initializing from the same storage
  const reloaded = initializeColorTheme(storage);
  assert.equal(reloaded.id, "light-modern");

  // Revert to Dark Modern
  const reverted = setActiveColorTheme("dark-modern", storage);
  assert.equal(reverted.id, "dark-modern");
  assert.equal(reverted.tokens["--theme-picker-row-selected-bg"], "#16385b");
  assert.equal(reverted.tokens["--theme-picker-row-selected-name"], "#ffffff");
  assert.equal(reverted.tokens["--theme-picker-row-selected-description"], "#d0d7de");

  unsubscribe();
});

test("applyColorThemeToElement writes all documented CSS custom properties and data attributes", () => {
  const attrs = new Map<string, string>();
  const props = new Map<string, string>();
  const target = {
    setAttribute(name: string, value: string) {
      attrs.set(name, value);
    },
    style: {
      setProperty(name: string, value: string) {
        props.set(name, value);
      },
    },
  };

  applyColorThemeToElement(target, "dark-modern", {
    highContrastBorders: true,
    showDescriptions: true,
    reduceMotion: true,
  });

  assert.equal(attrs.get("data-color-theme"), "dark-modern");
  assert.equal(attrs.get("data-color-scheme"), "dark");
  assert.equal(attrs.get("data-theme-high-contrast-borders"), "true");
  assert.equal(attrs.get("data-theme-reduce-motion"), "true");
  assert.equal(props.get("color-scheme"), "dark");
  for (const key of COLOR_THEME_TOKEN_KEYS) {
    assert.equal(props.get(key), resolveColorTheme("dark-modern").tokens[key]);
  }
});

test("Per-theme settings persist independently and reset cleanly", () => {
  const storage = createMemoryStorage();
  initializeColorTheme(storage);

  updatePerThemeSettings(
    "dark-modern",
    { highContrastBorders: true, showDescriptions: false },
    storage
  );
  assert.deepEqual(getPerThemeSettings("dark-modern"), {
    highContrastBorders: true,
    showDescriptions: false,
    reduceMotion: false,
  });
  // Unmodified theme still uses defaults
  assert.deepEqual(getPerThemeSettings("light-modern"), {
    highContrastBorders: false,
    showDescriptions: true,
    reduceMotion: false,
  });

  // Reload from storage verifies persistence
  initializeColorTheme(storage);
  assert.equal(getPerThemeSettings("dark-modern").highContrastBorders, true);
  assert.equal(getPerThemeSettings("dark-modern").showDescriptions, false);

  resetPerThemeSettings("dark-modern", storage);
  assert.deepEqual(getPerThemeSettings("dark-modern"), {
    highContrastBorders: false,
    showDescriptions: true,
    reduceMotion: false,
  });
});

test("Catalog contains all 12 Antigravity appearances with distinct palettes and exact screenshot tokens", () => {
  assert.equal(COLOR_THEMES.length, 12);
  assert.deepEqual(
    COLOR_THEMES.map((t) => t.id),
    [
      "total-default",
      "dark-modern",
      "light-visual-studio",
      "light-modern",
      "light-plus",
      "tokyo-night",
      "solarized-dark",
      "monokai-dimmed",
      "monokai",
      "dark-plus",
      "tokyo-night-light",
      "kimbie-dark",
    ]
  );

  const totalDefault = resolveColorTheme("total-default");
  assert.equal(totalDefault.name, "Total Default");
  assert.equal(totalDefault.description, "Antigravity Default Light");
  assert.equal(totalDefault.scheme, "light");

  const vsLight = resolveColorTheme("light-visual-studio");
  assert.equal(vsLight.name, "Light (Visual Studio)");
  assert.equal(vsLight.description, "Visual Studio Light");
  assert.equal(vsLight.metaLabel, "light themes");
  assert.equal(vsLight.scheme, "light");

  const lightModern = resolveColorTheme("light-modern");
  assert.equal(lightModern.name, "Light Modern");
  assert.equal(lightModern.description, "Default Light Modern");
  assert.equal(lightModern.scheme, "light");

  const lightPlus = resolveColorTheme("light-plus");
  assert.equal(lightPlus.name, "Light+");
  assert.equal(lightPlus.description, "Default Light+");
  assert.equal(lightPlus.scheme, "light");

  const tokyoNight = resolveColorTheme("tokyo-night");
  assert.equal(tokyoNight.name, "Tokyo Night");
  assert.equal(tokyoNight.description, "Tokyo Night");
  assert.equal(tokyoNight.scheme, "dark");
  assert.equal(tokyoNight.tokens["--theme-bg-canvas"], "#16161e");
  assert.equal(tokyoNight.tokens["--surface-base"], "#1a1b26");
  assert.equal(tokyoNight.tokens["--accent-brand"], "#7aa2f7");

  const solarizedDark = resolveColorTheme("solarized-dark");
  assert.equal(solarizedDark.name, "Solarized Dark");
  assert.equal(solarizedDark.description, "Solarized Dark");
  assert.equal(solarizedDark.scheme, "dark");
  assert.equal(solarizedDark.tokens["--theme-bg-canvas"], "#00212b");
  assert.equal(solarizedDark.tokens["--surface-base"], "#002b36");
  assert.equal(solarizedDark.tokens["--accent-brand"], "#2aa198");

  const monokaiDimmed = resolveColorTheme("monokai-dimmed");
  assert.equal(monokaiDimmed.name, "Monokai Dimmed");
  assert.equal(monokaiDimmed.description, "Monokai Dimmed");
  assert.equal(monokaiDimmed.scheme, "dark");
  assert.equal(monokaiDimmed.tokens["--theme-bg-canvas"], "#1e1e1e");
  assert.equal(monokaiDimmed.tokens["--surface-base"], "#272727");
  assert.equal(monokaiDimmed.tokens["--accent-brand"], "#6b96d6");

  const monokai = resolveColorTheme("monokai");
  assert.equal(monokai.name, "Monokai");
  assert.equal(monokai.description, "Monokai");
  assert.equal(monokai.scheme, "dark");
  assert.equal(monokai.tokens["--theme-bg-canvas"], "#1e1f1c");
  assert.equal(monokai.tokens["--surface-base"], "#272822");
  assert.equal(monokai.tokens["--accent-brand"], "#a6e22e");

  const darkPlus = resolveColorTheme("dark-plus");
  assert.equal(darkPlus.name, "Dark+");
  assert.equal(darkPlus.description, "Default Dark+");
  assert.equal(darkPlus.scheme, "dark");
  assert.equal(darkPlus.tokens["--theme-bg-canvas"], "#252526");
  assert.equal(darkPlus.tokens["--surface-base"], "#1e1e1e");
  assert.equal(darkPlus.tokens["--accent-brand"], "#007acc");

  const tokyoNightLight = resolveColorTheme("tokyo-night-light");
  assert.equal(tokyoNightLight.name, "Tokyo Night Light");
  assert.equal(tokyoNightLight.description, "Tokyo Night Light");
  assert.equal(tokyoNightLight.scheme, "light");
  assert.equal(tokyoNightLight.tokens["--theme-bg-canvas"], "#e6e7ed");
  assert.equal(tokyoNightLight.tokens["--surface-base"], "#dfe0e6");
  assert.equal(tokyoNightLight.tokens["--accent-brand"], "#2e7de9");

  const kimbieDark = resolveColorTheme("kimbie-dark");
  assert.equal(kimbieDark.name, "Kimbie Dark");
  assert.equal(kimbieDark.description, "Kimbie Dark");
  assert.equal(kimbieDark.scheme, "dark");
  assert.equal(kimbieDark.tokens["--theme-bg-canvas"], "#362712");
  assert.equal(kimbieDark.tokens["--surface-base"], "#221a0f");
  assert.equal(kimbieDark.tokens["--accent-brand"], "#dc9656");

  // All 12 appearances have distinct canvas colors
  const canvases = new Set(COLOR_THEMES.map((t) => t.tokens["--theme-bg-canvas"]));
  assert.equal(canvases.size, 12);

  // Each screenshot appearance reproduces the measured reference picker & accent values
  for (const theme of [vsLight, lightModern, lightPlus]) {
    assert.equal(theme.tokens["--theme-picker-bg"], "#f8f8f8");
    assert.equal(theme.tokens["--surface-base"], "#ffffff");
    assert.equal(theme.tokens["--theme-picker-row-selected-bg"], "#e8e8e8");
    assert.equal(theme.tokens["--accent-brand"], "#275eb2");
    assert.equal(theme.tokens["--theme-focus-ring"], "#275eb2");
    assert.equal(theme.tokens["--theme-picker-row-name"], "#3b3b3b");
    assert.equal(theme.tokens["--theme-picker-row-description"], "#616161");
    assert.equal(theme.tokens["--theme-picker-row-meta"], "#8d949d");
    assert.equal(theme.tokens["--theme-picker-gear"], "#bdbdbd");
    assert.equal(theme.tokens["--theme-picker-gear-selected"], "#000000");
    assert.equal(theme.tokens["--theme-picker-row-selected-name"], "#000000");
    assert.equal(theme.tokens["--theme-picker-row-selected-description"], "#2e2e2e");
  }

  // Verify switch -> reload -> revert for newly added screenshot appearances
  const storage = createMemoryStorage();
  initializeColorTheme(storage);
  setActiveColorTheme("light-visual-studio", storage);
  assert.equal(initializeColorTheme(storage).id, "light-visual-studio");
  setActiveColorTheme("light-plus", storage);
  assert.equal(initializeColorTheme(storage).id, "light-plus");
  setActiveColorTheme("total-default", storage);
  assert.equal(initializeColorTheme(storage).id, "total-default");
  setActiveColorTheme("tokyo-night", storage);
  assert.equal(initializeColorTheme(storage).id, "tokyo-night");
  setActiveColorTheme("solarized-dark", storage);
  assert.equal(initializeColorTheme(storage).id, "solarized-dark");
  setActiveColorTheme("monokai-dimmed", storage);
  assert.equal(initializeColorTheme(storage).id, "monokai-dimmed");
  setActiveColorTheme("monokai", storage);
  assert.equal(initializeColorTheme(storage).id, "monokai");
  setActiveColorTheme("dark-plus", storage);
  assert.equal(initializeColorTheme(storage).id, "dark-plus");
  setActiveColorTheme("tokyo-night-light", storage);
  assert.equal(initializeColorTheme(storage).id, "tokyo-night-light");
  setActiveColorTheme("kimbie-dark", storage);
  assert.equal(initializeColorTheme(storage).id, "kimbie-dark");
  assert.equal(setActiveColorTheme("dark-modern", storage).id, "dark-modern");
});

test("index.html pre-paint bootstrap stays in sync with every built-in theme", () => {
  const html = fs.readFileSync(new URL("../../../index.html", import.meta.url), "utf8");
  const parseBlock = (block: string | undefined) => {
    const map = new Map<string, string>();
    for (const match of (block ?? "").matchAll(/(?:"([^"]+)"|([a-zA-Z0-9_-]+)):\s*"([^"]+)"/g)) {
      map.set((match[1] ?? match[2])!, match[3]!);
    }
    return map;
  };
  const lightIds = parseBlock(/var lightIds = \{([\s\S]*?)\};/.exec(html)?.[1]);
  const darkIds = parseBlock(/var darkIds = \{([\s\S]*?)\};/.exec(html)?.[1]);

  assert.ok(lightIds.size > 0 && darkIds.size > 0, "index.html must define both bootstrap maps");

  for (const theme of COLOR_THEMES) {
    const bootstrapMap = theme.scheme === "light" ? lightIds : darkIds;
    assert.equal(
      bootstrapMap.get(theme.id),
      theme.tokens["--theme-bg-canvas"],
      `${theme.id} canvas color must match the pre-paint bootstrap in index.html`
    );
  }
  assert.equal(lightIds.size + darkIds.size, COLOR_THEMES.length, "no stale theme entries");
});

test("zoomScale defaults to 100, persists across reload, and ignores invalid values", () => {
  const storage = createMemoryStorage();
  initializeColorTheme(storage);
  assert.equal(getColorThemeSnapshot().zoomScale, "100");

  for (const zoom of ["75", "85", "110", "100"] as const) {
    setColorThemeZoomScale(zoom, storage);
    assert.equal(storage.getItem(COLOR_THEME_ZOOM_SCALE_KEY), zoom);
    assert.equal(getColorThemeSnapshot().zoomScale, zoom);

    initializeColorTheme(storage);
    assert.equal(getColorThemeSnapshot().zoomScale, zoom);
  }

  storage.setItem(COLOR_THEME_ZOOM_SCALE_KEY, "999");
  initializeColorTheme(storage);
  assert.equal(getColorThemeSnapshot().zoomScale, "100");
});

function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
  const [r, g, b] = channels.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

test("every theme keeps secondary and muted text readable (WCAG AA 4.5:1)", () => {
  for (const theme of COLOR_THEMES) {
    const t = theme.tokens;
    for (const surface of ["--theme-bg-canvas", "--surface-base"] as const) {
      assert.ok(
        contrastRatio(t["--text-muted"], t[surface]) >= 4.5,
        `${theme.id}: --text-muted on ${surface}`
      );
    }
    for (const surface of [
      "--theme-bg-canvas",
      "--surface-base",
      "--surface-raised",
      "--surface-inset",
    ] as const) {
      assert.ok(
        contrastRatio(t["--text-weak"], t[surface]) >= 4.5,
        `${theme.id}: --text-weak on ${surface}`
      );
    }
  }
});
