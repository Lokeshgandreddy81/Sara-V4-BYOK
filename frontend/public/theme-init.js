/* global document, window */
(function () {
  var root = document.documentElement;
  // Until a zoom is picked: 85% on desktop, 100% on phones and tablets (keeps 44px touch
  // targets). Mirrors FULL_ZOOM_VIEWPORT_QUERY in src/app/theme/colorTheme.ts.
  var defaultZoomScale = "85";
  try {
    if (window.matchMedia && window.matchMedia("(max-width: 1023px), (pointer: coarse)").matches) {
      defaultZoomScale = "100";
    }
  } catch {
    // Keep the desktop default.
  }
  var defaultZoomValue = defaultZoomScale === "100" ? "1" : "0.85";
  try {
    var storage = window.localStorage;
    var lightIds = {
      "total-default": "#fbfcfe",
      "light-visual-studio": "#eeeeef",
      "light-modern": "#f3f5f8",
      "light-plus": "#f0ebe1",
      "tokyo-night-light": "#e6e7ed",
      "quiet-light": "#ededf5",
      "solarized-light": "#eee8d5",
      "light-high-contrast": "#ffffff",
    };
    var darkIds = {
      "dark-modern": "#181818",
      "gemini-dark": "#0f0f0f",
      "tokyo-night": "#16161e",
      "solarized-dark": "#00212b",
      "monokai-dimmed": "#1e1e1e",
      monokai: "#1e1f1c",
      "dark-plus": "#252526",
      "kimbie-dark": "#362712",
      "dark-visual-studio": "#232325",
      abyss: "#060621",
      red: "#330000",
      "tomorrow-night-blue": "#001c40",
      "dark-high-contrast": "#000000",
      "tokyo-night-storm": "#1f2335",
    };
    var systemSync = storage.getItem("sara_color_theme_system_sync_v1") === "true";
    var id = systemSync
      ? window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark-modern"
        : "total-default"
      : storage.getItem("sara_color_theme_v1") || "total-default";
    var isLight = Object.prototype.hasOwnProperty.call(lightIds, id);
    var isDark = Object.prototype.hasOwnProperty.call(darkIds, id);
    var resolvedId = isLight || isDark ? id : "total-default";
    var scheme = isLight ? "light" : isDark ? "dark" : "light";
    var bg = isLight ? lightIds[resolvedId] : isDark ? darkIds[resolvedId] : "#fbfcfe";
    var fg = scheme === "light" ? "#161616" : "#e6edf3";

    var zoomScale = storage.getItem("sara_color_theme_zoom_scale_v1");
    if (zoomScale !== "75" && zoomScale !== "85" && zoomScale !== "100" && zoomScale !== "110") {
      zoomScale = defaultZoomScale;
    }
    var zoomValue =
      zoomScale === "75" ? "0.75" : zoomScale === "85" ? "0.85" : zoomScale === "110" ? "1.1" : "1";

    var textScale = storage.getItem("sara_color_theme_text_scale_v1");
    if (textScale !== "compact" && textScale !== "large") textScale = "default";
    var sidebarMode = storage.getItem("sara_color_theme_sidebar_mode_v1");
    if (sidebarMode !== "auto-hide") sidebarMode = "pinned";
    var zenMode = storage.getItem("sara_color_theme_zen_mode_v1") === "true" ? "true" : "false";
    var showTimestamps =
      storage.getItem("sara_color_theme_show_timestamps_v1") === "true" ? "true" : "false";

    root.setAttribute("data-color-theme", resolvedId);
    root.setAttribute("data-color-scheme", scheme);
    root.setAttribute("data-zoom-scale", zoomScale);
    root.setAttribute("data-text-scale", textScale);
    root.setAttribute("data-sidebar-mode", sidebarMode);
    root.setAttribute("data-zen-mode", zenMode);
    root.setAttribute("data-show-timestamps", showTimestamps);
    root.style.setProperty("--theme-bg-canvas", bg);
    root.style.setProperty("--theme-fg-default", fg);
    root.style.setProperty("--sara-zoom-scale", zoomValue);
    root.style.zoom = zoomValue;
    root.style.setProperty("color-scheme", scheme);

    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", bg);
  } catch {
    root.setAttribute("data-color-theme", "total-default");
    root.setAttribute("data-color-scheme", "light");
    root.setAttribute("data-zoom-scale", defaultZoomScale);
    root.setAttribute("data-text-scale", "default");
    root.style.setProperty("--theme-bg-canvas", "#fbfcfe");
    root.style.setProperty("--theme-fg-default", "#161616");
    root.style.setProperty("--sara-zoom-scale", defaultZoomValue);
    root.style.zoom = defaultZoomValue;
    root.style.setProperty("color-scheme", "light");
  }
})();
