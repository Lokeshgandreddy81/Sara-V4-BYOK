import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  COLOR_THEMES,
  COLOR_THEME_STORAGE_KEY,
  COLOR_THEME_TOKEN_KEYS,
  COLOR_THEME_ZOOM_SCALE_KEY,
  DEFAULT_COLOR_THEME_ID,
  FULL_ZOOM_VIEWPORT_QUERY,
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
  parseImportedThemeJson,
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

test("Catalog contains all 21 Antigravity appearances with distinct palettes and exact tokens", () => {
  assert.equal(COLOR_THEMES.length, 22);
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
      "dark-visual-studio",
      "abyss",
      "red",
      "tomorrow-night-blue",
      "quiet-light",
      "solarized-light",
      "dark-high-contrast",
      "light-high-contrast",
      "tokyo-night-storm",
      "gemini-dark",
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

  const darkVs = resolveColorTheme("dark-visual-studio");
  assert.equal(darkVs.name, "Dark (Visual Studio)");
  assert.equal(darkVs.description, "Visual Studio Dark");
  assert.equal(darkVs.scheme, "dark");
  assert.equal(darkVs.tokens["--theme-bg-canvas"], "#232325");
  assert.equal(darkVs.tokens["--surface-base"], "#1e1e1e");
  assert.equal(darkVs.tokens["--accent-brand"], "#0078d4");

  const abyss = resolveColorTheme("abyss");
  assert.equal(abyss.name, "Abyss");
  assert.equal(abyss.description, "Abyss");
  assert.equal(abyss.scheme, "dark");
  assert.equal(abyss.tokens["--theme-bg-canvas"], "#060621");
  assert.equal(abyss.tokens["--surface-base"], "#000c18");
  assert.equal(abyss.tokens["--accent-brand"], "#2277ff");

  const red = resolveColorTheme("red");
  assert.equal(red.name, "Red");
  assert.equal(red.description, "Red");
  assert.equal(red.scheme, "dark");
  assert.equal(red.tokens["--theme-bg-canvas"], "#330000");
  assert.equal(red.tokens["--surface-base"], "#390000");
  assert.equal(red.tokens["--accent-brand"], "#ffd0aa");

  const tomorrowNightBlue = resolveColorTheme("tomorrow-night-blue");
  assert.equal(tomorrowNightBlue.name, "Tomorrow Night Blue");
  assert.equal(tomorrowNightBlue.description, "Tomorrow Night Blue");
  assert.equal(tomorrowNightBlue.scheme, "dark");
  assert.equal(tomorrowNightBlue.tokens["--theme-bg-canvas"], "#001c40");
  assert.equal(tomorrowNightBlue.tokens["--surface-base"], "#002451");
  assert.equal(tomorrowNightBlue.tokens["--accent-brand"], "#80baff");

  const quietLight = resolveColorTheme("quiet-light");
  assert.equal(quietLight.name, "Quiet Light");
  assert.equal(quietLight.description, "Quiet Light");
  assert.equal(quietLight.scheme, "light");
  assert.equal(quietLight.tokens["--theme-bg-canvas"], "#ededf5");
  assert.equal(quietLight.tokens["--surface-base"], "#f5f5f5");
  assert.equal(quietLight.tokens["--accent-brand"], "#705697");

  const solarizedLight = resolveColorTheme("solarized-light");
  assert.equal(solarizedLight.name, "Solarized Light");
  assert.equal(solarizedLight.description, "Solarized Light");
  assert.equal(solarizedLight.scheme, "light");
  assert.equal(solarizedLight.tokens["--theme-bg-canvas"], "#eee8d5");
  assert.equal(solarizedLight.tokens["--surface-base"], "#fdf6e3");
  assert.equal(solarizedLight.tokens["--accent-brand"], "#8a6800");

  const darkHighContrast = resolveColorTheme("dark-high-contrast");
  assert.equal(darkHighContrast.name, "Dark High Contrast");
  assert.equal(darkHighContrast.description, "Default High Contrast");
  assert.equal(darkHighContrast.scheme, "dark");
  assert.equal(darkHighContrast.highContrast, true);
  assert.equal(darkHighContrast.tokens["--theme-bg-canvas"], "#000000");
  assert.equal(darkHighContrast.tokens["--surface-base"], "#000000");
  assert.equal(darkHighContrast.tokens["--accent-brand"], "#6fc3df");
  assert.equal(darkHighContrast.tokens["--theme-focus-ring"], "#f38518");

  const lightHighContrast = resolveColorTheme("light-high-contrast");
  assert.equal(lightHighContrast.name, "Light High Contrast");
  assert.equal(lightHighContrast.description, "Default High Contrast Light");
  assert.equal(lightHighContrast.scheme, "light");
  assert.equal(lightHighContrast.highContrast, true);
  assert.equal(lightHighContrast.tokens["--theme-bg-canvas"], "#ffffff");
  assert.equal(lightHighContrast.tokens["--surface-base"], "#fefefe");
  assert.equal(lightHighContrast.tokens["--accent-brand"], "#0f4a85");
  assert.equal(lightHighContrast.tokens["--theme-focus-ring"], "#b5200d");

  const tokyoNightStorm = resolveColorTheme("tokyo-night-storm");
  assert.equal(tokyoNightStorm.name, "Tokyo Night Storm");
  assert.equal(tokyoNightStorm.description, "Tokyo Night Storm");
  assert.equal(tokyoNightStorm.scheme, "dark");
  assert.equal(tokyoNightStorm.tokens["--theme-bg-canvas"], "#1f2335");
  assert.equal(tokyoNightStorm.tokens["--surface-base"], "#24283b");
  assert.equal(tokyoNightStorm.tokens["--accent-brand"], "#7aa2f7");

  // All built-in appearances have distinct canvas colors
  const canvases = new Set(COLOR_THEMES.map((t) => t.tokens["--theme-bg-canvas"]));
  assert.equal(canvases.size, COLOR_THEMES.length);

  // Light themes (Total Default, Light Visual Studio, Light Modern, Light+, Tokyo Night Light, Quiet Light, Solarized Light, Light High Contrast)
  // each have distinct base surfaces, accents, and picker treatments matching Antigravity IDE / VS Code.
  const lightThemes = [
    totalDefault,
    vsLight,
    lightModern,
    lightPlus,
    tokyoNightLight,
    quietLight,
    solarizedLight,
    lightHighContrast,
  ];
  assert.equal(
    new Set(lightThemes.map((t) => t.tokens["--surface-base"])).size,
    lightThemes.length
  );
  assert.equal(
    new Set(lightThemes.map((t) => t.tokens["--theme-picker-bg"])).size,
    lightThemes.length
  );
  assert.equal(
    new Set(lightThemes.map((t) => t.tokens["--accent-brand"])).size,
    lightThemes.length
  );

  assert.equal(totalDefault.tokens["--surface-base"], "#ffffff");
  assert.equal(totalDefault.tokens["--accent-brand"], "#3b5cf6");
  assert.equal(vsLight.tokens["--surface-base"], "#f7f7f9");
  assert.equal(vsLight.tokens["--accent-brand"], "#007acc");
  assert.equal(lightModern.tokens["--surface-base"], "#f9fafc");
  assert.equal(lightModern.tokens["--accent-brand"], "#005fb8");
  assert.equal(lightPlus.tokens["--surface-base"], "#faf8f4");
  assert.equal(lightPlus.tokens["--accent-brand"], "#0066b8");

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
  setActiveColorTheme("dark-visual-studio", storage);
  assert.equal(initializeColorTheme(storage).id, "dark-visual-studio");
  setActiveColorTheme("abyss", storage);
  assert.equal(initializeColorTheme(storage).id, "abyss");
  setActiveColorTheme("red", storage);
  assert.equal(initializeColorTheme(storage).id, "red");
  setActiveColorTheme("tomorrow-night-blue", storage);
  assert.equal(initializeColorTheme(storage).id, "tomorrow-night-blue");
  setActiveColorTheme("quiet-light", storage);
  assert.equal(initializeColorTheme(storage).id, "quiet-light");
  setActiveColorTheme("solarized-light", storage);
  assert.equal(initializeColorTheme(storage).id, "solarized-light");
  setActiveColorTheme("dark-high-contrast", storage);
  assert.equal(initializeColorTheme(storage).id, "dark-high-contrast");
  setActiveColorTheme("light-high-contrast", storage);
  assert.equal(initializeColorTheme(storage).id, "light-high-contrast");
  setActiveColorTheme("tokyo-night-storm", storage);
  assert.equal(initializeColorTheme(storage).id, "tokyo-night-storm");
  assert.equal(setActiveColorTheme("dark-modern", storage).id, "dark-modern");
});

test("index.html pre-paint bootstrap stays in sync with every built-in theme", () => {
  const html = fs.readFileSync(new URL("../../../index.html", import.meta.url), "utf8");
  assert.ok(
    html.includes('src="/theme-init.js"'),
    "index.html must load the external CSP-safe /theme-init.js bootstrap script"
  );
  const bootstrapScript = fs.readFileSync(
    new URL("../../../public/theme-init.js", import.meta.url),
    "utf8"
  );
  const parseBlock = (block: string | undefined) => {
    const map = new Map<string, string>();
    for (const match of (block ?? "").matchAll(/(?:"([^"]+)"|([a-zA-Z0-9_-]+)):\s*"([^"]+)"/g)) {
      map.set((match[1] ?? match[2])!, match[3]!);
    }
    return map;
  };
  const lightIds = parseBlock(/var lightIds = \{([\s\S]*?)\};/.exec(bootstrapScript)?.[1]);
  const darkIds = parseBlock(/var darkIds = \{([\s\S]*?)\};/.exec(bootstrapScript)?.[1]);

  assert.ok(
    lightIds.size > 0 && darkIds.size > 0,
    "public/theme-init.js must define both bootstrap maps"
  );

  for (const theme of COLOR_THEMES) {
    const bootstrapMap = theme.scheme === "light" ? lightIds : darkIds;
    assert.equal(
      bootstrapMap.get(theme.id),
      theme.tokens["--theme-bg-canvas"],
      `${theme.id} canvas color must match the pre-paint bootstrap in public/theme-init.js`
    );
  }
  assert.equal(lightIds.size + darkIds.size, COLOR_THEMES.length, "no stale theme entries");
});

test("zoomScale defaults to 85 on desktop, persists across reload, and ignores invalid values", () => {
  const storage = createMemoryStorage();
  initializeColorTheme(storage);
  assert.equal(getColorThemeSnapshot().zoomScale, "85");

  for (const zoom of ["75", "85", "110", "100"] as const) {
    setColorThemeZoomScale(zoom, storage);
    assert.equal(storage.getItem(COLOR_THEME_ZOOM_SCALE_KEY), zoom);
    assert.equal(getColorThemeSnapshot().zoomScale, zoom);

    initializeColorTheme(storage);
    assert.equal(getColorThemeSnapshot().zoomScale, zoom);
  }

  storage.setItem(COLOR_THEME_ZOOM_SCALE_KEY, "999");
  initializeColorTheme(storage);
  assert.equal(getColorThemeSnapshot().zoomScale, "85");
});

test("phones and tablets default to 100% zoom until a zoom is picked", (t) => {
  let touchViewport = true;
  const zoomListeners = new Set<() => void>();
  const fakeWindow = {
    matchMedia: (query: string) => ({
      get matches() {
        return query === FULL_ZOOM_VIEWPORT_QUERY && touchViewport;
      },
      addEventListener: (_type: string, listener: () => void) => {
        if (query === FULL_ZOOM_VIEWPORT_QUERY) zoomListeners.add(listener);
      },
      removeEventListener: (_type: string, listener: () => void) => {
        zoomListeners.delete(listener);
      },
    }),
  };
  const globals = globalThis as { window?: unknown };
  const previousWindow = globals.window;
  globals.window = fakeWindow;
  t.after(() => {
    globals.window = previousWindow;
  });
  const resize = (touch: boolean) => {
    touchViewport = touch;
    for (const listener of zoomListeners) listener();
  };

  const storage = createMemoryStorage();
  initializeColorTheme(storage);
  assert.equal(getColorThemeSnapshot().zoomScale, "100");

  resize(false);
  assert.equal(getColorThemeSnapshot().zoomScale, "85", "a desktop-width window uses 85%");
  resize(true);
  assert.equal(getColorThemeSnapshot().zoomScale, "100");

  setColorThemeZoomScale("85", storage);
  resize(false);
  resize(true);
  assert.equal(getColorThemeSnapshot().zoomScale, "85", "a picked zoom wins on every viewport");
  initializeColorTheme(storage);
  assert.equal(getColorThemeSnapshot().zoomScale, "85");

  const bootstrapScript = fs.readFileSync(
    new URL("../../../public/theme-init.js", import.meta.url),
    "utf8"
  );
  assert.ok(
    bootstrapScript.includes(`matchMedia("${FULL_ZOOM_VIEWPORT_QUERY}")`),
    "public/theme-init.js must use the same default-zoom viewport query"
  );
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
    for (const surface of [
      "--theme-bg-canvas",
      "--surface-base",
      "--surface-raised",
      "--surface-inset",
    ] as const) {
      assert.ok(
        contrastRatio(t["--text-muted"], t[surface]) >= 4.5,
        `${theme.id}: --text-muted on ${surface}`
      );
    }
    assert.ok(
      contrastRatio(t["--accent-brand"], t["--theme-bg-canvas"]) >= 3.0,
      `${theme.id}: --accent-brand on --theme-bg-canvas`
    );
    assert.ok(
      contrastRatio(t["--theme-focus-ring"], t["--theme-bg-canvas"]) >= 3.0,
      `${theme.id}: --theme-focus-ring on --theme-bg-canvas`
    );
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
    assert.ok(
      contrastRatio(t["--theme-picker-row-name"], t["--theme-picker-bg"]) >= 4.5,
      `${theme.id}: --theme-picker-row-name on --theme-picker-bg`
    );
    assert.ok(
      contrastRatio(t["--theme-picker-row-description"], t["--theme-picker-bg"]) >= 4.5,
      `${theme.id}: --theme-picker-row-description on --theme-picker-bg`
    );
    // The selected picker row is --text-strong (name) and --text-muted (description) on
    // --surface-inset; muted-on-inset is covered above.
    assert.ok(
      contrastRatio(t["--text-strong"], t["--surface-inset"]) >= 4.5,
      `${theme.id}: --text-strong on --surface-inset (selected picker row)`
    );
  }
});

test("index.css preview swatches and selection rules stay in sync with all built-in themes", () => {
  const css = fs.readFileSync(new URL("../../index.css", import.meta.url), "utf8");

  for (const theme of COLOR_THEMES) {
    const swatchRe = new RegExp(
      `\\[data-preview-theme="${theme.id}"\\]\\s*\\{([\\s\\S]*?)\\}`,
      "m"
    );
    const swatchBlock = swatchRe.exec(css)?.[1];
    assert.ok(swatchBlock, `index.css must define [data-preview-theme="${theme.id}"]`);

    const extract = (prop: string) =>
      new RegExp(`${prop}:\\s*([^;]+);`).exec(swatchBlock)?.[1]?.trim();

    assert.equal(
      extract("--swatch-canvas"),
      theme.tokens["--theme-bg-canvas"],
      `${theme.id} --swatch-canvas must match --theme-bg-canvas`
    );
    assert.equal(
      extract("--swatch-base"),
      theme.tokens["--surface-base"],
      `${theme.id} --swatch-base must match --surface-base`
    );
    assert.equal(
      extract("--swatch-raised"),
      theme.tokens["--surface-raised"],
      `${theme.id} --swatch-raised must match --surface-raised`
    );
    assert.equal(
      extract("--swatch-accent"),
      theme.tokens["--accent-brand"],
      `${theme.id} --swatch-accent must match --accent-brand`
    );

    assert.ok(
      css.includes(`[data-color-theme="${theme.id}"] ::selection`),
      `index.css must define [data-color-theme="${theme.id}"] ::selection`
    );
  }
});

test("a custom theme saved with since-removed token keys still loads", () => {
  // Saved custom themes store their full token map, so ones saved before the row gear and
  // settings popover were removed, or before the selected row moved to Sara's soft fill, still carry those keys. They must load, minus the old keys.
  const saved = {
    name: "Saved Before Cleanup",
    mode: "dark",
    colors: {
      "--accent-brand": "#ff5500",
      "--theme-picker-gear": "#9aa7b4",
      "--theme-picker-gear-hover-bg": "rgba(255, 255, 255, 0.1)",
      "--theme-picker-popover-bg": "#252526",
      "--theme-picker-popover-border": "rgba(255, 255, 255, 0.16)",
      "--theme-picker-row-selected-bg": "#16385b",
      "--theme-picker-row-selected-name": "#ffffff",
    },
  };
  const result = parseImportedThemeJson(saved);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.theme.tokens["--accent-brand"], "#ff5500");
  assert.equal("--theme-picker-gear" in result.theme.tokens, false);
  assert.equal("--theme-picker-popover-bg" in result.theme.tokens, false);
  assert.equal("--theme-picker-row-selected-bg" in result.theme.tokens, false);
});
