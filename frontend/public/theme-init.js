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
      "tokyo-night": "#16161e",
      "solarized-dark": "#00212b",
      "monokai-dimmed": "#1e1e1e",
      "monokai": "#1e1f1c",
      "dark-plus": "#252526",
      "kimbie-dark": "#362712",
      "dark-visual-studio": "#232325",
      "abyss": "#060621",
      "red": "#330000",
      "tomorrow-night-blue": "#001c40",
      "dark-high-contrast": "#000000",
      "tokyo-night-storm": "#1f2335",
      "gemini-dark": "#0f0f0f",
    };
    var coreTokens = {"total-default":{"--surface-base":"#ffffff","--surface-raised":"#f7f8fa","--surface-inset":"#eef0f4","--border-weak":"rgba(0, 0, 0, 0.08)","--text-strong":"#161616","--text-weak":"#52525b","--text-muted":"#666c75","--accent-brand":"#3b5cf6","--accent-brand-hover":"#0b34f4","--theme-focus-ring":"#005fcc","--theme-code-bg":"#fafafa","--theme-code-border":"rgba(0, 0, 0, 0.08)"},"dark-modern":{"--surface-base":"#1f1f1f","--surface-raised":"#252526","--surface-inset":"#2b2b2b","--border-weak":"rgba(255, 255, 255, 0.08)","--text-strong":"#e6edf3","--text-weak":"#b8c2cc","--text-muted":"#9aa7b4","--accent-brand":"#3794ff","--accent-brand-hover":"#58a6ff","--theme-focus-ring":"#58a6ff","--theme-code-bg":"#181818","--theme-code-border":"rgba(255, 255, 255, 0.12)"},"light-visual-studio":{"--surface-base":"#f7f7f9","--surface-raised":"#ececef","--surface-inset":"#e1e2e6","--border-weak":"rgba(0, 0, 0, 0.14)","--text-strong":"#000000","--text-weak":"#333333","--text-muted":"#595959","--accent-brand":"#007acc","--accent-brand-hover":"#0062a3","--theme-focus-ring":"#007acc","--theme-code-bg":"#ffffff","--theme-code-border":"#d4d4d4"},"light-modern":{"--surface-base":"#f9fafc","--surface-raised":"#edf1f7","--surface-inset":"#e3e9f2","--border-weak":"rgba(31, 41, 55, 0.12)","--text-strong":"#1f1f1f","--text-weak":"#3b3b3b","--text-muted":"#5c616a","--accent-brand":"#005fb8","--accent-brand-hover":"#0258a8","--theme-focus-ring":"#005fb8","--theme-code-bg":"#ffffff","--theme-code-border":"#e5e5e5"},"light-plus":{"--surface-base":"#faf8f4","--surface-raised":"#ede8de","--surface-inset":"#e2dbce","--border-weak":"rgba(62, 54, 42, 0.14)","--text-strong":"#1f1c16","--text-weak":"#383228","--text-muted":"#5e5547","--accent-brand":"#0066b8","--accent-brand-hover":"#004f91","--theme-focus-ring":"#0066b8","--theme-code-bg":"#f7f4ed","--theme-code-border":"#d6cfc2"},"tokyo-night":{"--surface-base":"#1a1b26","--surface-raised":"#1f2335","--surface-inset":"#292e42","--border-weak":"rgba(169, 177, 214, 0.14)","--text-strong":"#c0caf5","--text-weak":"#a9b1d6","--text-muted":"#8d95b9","--accent-brand":"#7aa2f7","--accent-brand-hover":"#89b4fa","--theme-focus-ring":"#7aa2f7","--theme-code-bg":"#16161e","--theme-code-border":"#292e42"},"solarized-dark":{"--surface-base":"#002b36","--surface-raised":"#073642","--surface-inset":"#0a4150","--border-weak":"rgba(147, 161, 161, 0.16)","--text-strong":"#eee8d5","--text-weak":"#9ca8a6","--text-muted":"#9ba8aa","--accent-brand":"#2aa198","--accent-brand-hover":"#35b8ae","--theme-focus-ring":"#2aa198","--theme-code-bg":"#00212b","--theme-code-border":"#0a4150"},"monokai-dimmed":{"--surface-base":"#272727","--surface-raised":"#2e2e2e","--surface-inset":"#383838","--border-weak":"rgba(255, 255, 255, 0.09)","--text-strong":"#c5c8c6","--text-weak":"#a3a4a2","--text-muted":"#a1a2a0","--accent-brand":"#6b96d6","--accent-brand-hover":"#82a9e0","--theme-focus-ring":"#6b96d6","--theme-code-bg":"#1e1e1e","--theme-code-border":"#383838"},"monokai":{"--surface-base":"#272822","--surface-raised":"#2e2f29","--surface-inset":"#3e3d32","--border-weak":"rgba(248, 248, 242, 0.1)","--text-strong":"#f8f8f2","--text-weak":"#cfcfc2","--text-muted":"#aba89c","--accent-brand":"#a6e22e","--accent-brand-hover":"#b8ef4c","--theme-focus-ring":"#75715e","--theme-code-bg":"#1e1f1c","--theme-code-border":"#3e3d32"},"dark-plus":{"--surface-base":"#1e1e1e","--surface-raised":"#2d2d30","--surface-inset":"#3c3c3c","--border-weak":"rgba(255, 255, 255, 0.1)","--text-strong":"#d4d4d4","--text-weak":"#cccccc","--text-muted":"#a7a7a7","--accent-brand":"#007acc","--accent-brand-hover":"#1c97ea","--theme-focus-ring":"#007acc","--theme-code-bg":"#1e1e1e","--theme-code-border":"#3c3c3c"},"tokyo-night-light":{"--surface-base":"#dfe0e6","--surface-raised":"#d2d4dc","--surface-inset":"#c6c8d2","--border-weak":"rgba(52, 59, 88, 0.14)","--text-strong":"#343b58","--text-weak":"#495071","--text-muted":"#4d526d","--accent-brand":"#2e7de9","--accent-brand-hover":"#1f6bd6","--theme-focus-ring":"#2e7de9","--theme-code-bg":"#d5d6db","--theme-code-border":"#b4b8c8"},"kimbie-dark":{"--surface-base":"#221a0f","--surface-raised":"#2c2113","--surface-inset":"#47361e","--border-weak":"rgba(211, 175, 134, 0.16)","--text-strong":"#d3af86","--text-weak":"#c3a078","--text-muted":"#bb9e7d","--accent-brand":"#dc9656","--accent-brand-hover":"#e6a86e","--theme-focus-ring":"#a57a4c","--theme-code-bg":"#221a0f","--theme-code-border":"#47361e"},"dark-visual-studio":{"--surface-base":"#1e1e1e","--surface-raised":"#303031","--surface-inset":"#37373d","--border-weak":"rgba(255, 255, 255, 0.12)","--text-strong":"#d4d4d4","--text-weak":"#bbbbbb","--text-muted":"#a6a6a6","--accent-brand":"#0078d4","--accent-brand-hover":"#1a8ad8","--theme-focus-ring":"#007acc","--theme-code-bg":"#1e1e1e","--theme-code-border":"#454545"},"abyss":{"--surface-base":"#000c18","--surface-raised":"#10192c","--surface-inset":"#181f2f","--border-weak":"rgba(89, 111, 153, 0.24)","--text-strong":"#bbdaff","--text-weak":"#9ab4e8","--text-muted":"#7a97cf","--accent-brand":"#2277ff","--accent-brand-hover":"#5294ff","--theme-focus-ring":"#596f99","--theme-code-bg":"#000c18","--theme-code-border":"#2b2b4a"},"red":{"--surface-base":"#390000","--surface-raised":"#490000","--surface-inset":"#580000","--border-weak":"rgba(255, 102, 102, 0.22)","--text-strong":"#f8f8f8","--text-weak":"#f0c4c4","--text-muted":"#d9a3a3","--accent-brand":"#ffd0aa","--accent-brand-hover":"#ffe2c7","--theme-focus-ring":"#ff6666","--theme-code-bg":"#300000","--theme-code-border":"rgba(255, 102, 102, 0.25)"},"tomorrow-night-blue":{"--surface-base":"#002451","--surface-raised":"#00346e","--surface-inset":"#001733","--border-weak":"rgba(187, 218, 255, 0.2)","--text-strong":"#ffffff","--text-weak":"#bbdaff","--text-muted":"#8fa6d4","--accent-brand":"#80baff","--accent-brand-hover":"#bbdaff","--theme-focus-ring":"#bbdaff","--theme-code-bg":"#002451","--theme-code-border":"#404f7d"},"quiet-light":{"--surface-base":"#f5f5f5","--surface-raised":"#ede8ef","--surface-inset":"#e4e4e4","--border-weak":"rgba(112, 86, 151, 0.16)","--text-strong":"#333333","--text-weak":"#54494b","--text-muted":"#636652","--accent-brand":"#705697","--accent-brand-hover":"#4e3c69","--theme-focus-ring":"#9769dc","--theme-code-bg":"#f5f5f5","--theme-code-border":"#c9d0d9"},"solarized-light":{"--surface-base":"#fdf6e3","--surface-raised":"#e5dfc8","--surface-inset":"#ddd6c1","--border-weak":"rgba(88, 110, 117, 0.22)","--text-strong":"#073642","--text-weak":"#485c63","--text-muted":"#4c5f66","--accent-brand":"#8a6800","--accent-brand-hover":"#6b5000","--theme-focus-ring":"#7a5f42","--theme-code-bg":"#fdf6e3","--theme-code-border":"#ddd6c1"},"dark-high-contrast":{"--surface-base":"#000000","--surface-raised":"#0c0c0c","--surface-inset":"#141414","--border-weak":"#6fc3df","--text-strong":"#ffffff","--text-weak":"#e5e5e5","--text-muted":"#c4c4c4","--accent-brand":"#6fc3df","--accent-brand-hover":"#9cdcfe","--theme-focus-ring":"#f38518","--theme-code-bg":"#000000","--theme-code-border":"#6fc3df"},"light-high-contrast":{"--surface-base":"#fefefe","--surface-raised":"#f4f6f9","--surface-inset":"#e8edf3","--border-weak":"#0f4a85","--text-strong":"#000000","--text-weak":"#292929","--text-muted":"#4d4d4d","--accent-brand":"#0f4a85","--accent-brand-hover":"#093461","--theme-focus-ring":"#b5200d","--theme-code-bg":"#ffffff","--theme-code-border":"#0f4a85"},"tokyo-night-storm":{"--surface-base":"#24283b","--surface-raised":"#292e42","--surface-inset":"#2c324a","--border-weak":"rgba(169, 177, 214, 0.15)","--text-strong":"#c0caf5","--text-weak":"#a9b1d6","--text-muted":"#919ac2","--accent-brand":"#7aa2f7","--accent-brand-hover":"#89b4fa","--theme-focus-ring":"#7aa2f7","--theme-code-bg":"#1f2335","--theme-code-border":"#292e42"},"gemini-dark":{"--surface-base":"#161616","--surface-raised":"#1f1f1f","--surface-inset":"#2f2f2f","--border-weak":"rgba(255, 255, 255, 0.08)","--text-strong":"#f5f5f5","--text-weak":"#c4c7c5","--text-muted":"#9ea19f","--accent-brand":"#a8c7fa","--accent-brand-hover":"#d3e3fd","--theme-focus-ring":"#a8c7fa","--theme-code-bg":"#171717","--theme-code-border":"rgba(255, 255, 255, 0.08)"}};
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
    var tokens = coreTokens[resolvedId];
    var fg = (tokens && tokens["--text-strong"]) || (scheme === "light" ? "#161616" : "#e6edf3");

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
    if (tokens) {
      var keys = Object.keys(tokens);
      for (var i = 0; i < keys.length; i++) {
        root.style.setProperty(keys[i], tokens[keys[i]]);
      }
    }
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
