export const WIDGET_SANDBOX_ATTRS = "allow-scripts allow-forms";

export const WIDGET_SANDBOX_CSP =
  "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline' blob:; img-src data: blob:; font-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';";

export const WIDGET_HEIGHT_MIN = 120;
export const WIDGET_HEIGHT_MAX = 1600;
export const WIDGET_HEIGHT_HYSTERESIS_PX = 2;
export const WIDGET_HEARTBEAT_INTERVAL_MS = 1000;
export const WIDGET_WATCHDOG_TIMEOUT_MS = 3000;
export const WIDGET_FOLLOWUP_MAX_CHARS = 1000;
export const WIDGET_FOLLOWUP_COOLDOWN_MS = 2000;
export const WIDGET_PERSIST_MAX_BYTES = 65_536;

export const WIDGET_SYNCED_CSS_VARS = [
  "--theme-bg-canvas",
  "--theme-fg-default",
  "--surface-base",
  "--surface-raised",
  "--surface-inset",
  "--border-weak",
  "--text-strong",
  "--text-weak",
  "--text-muted",
  "--accent-brand",
  "--accent-brand-hover",
  "--sara-chart-1",
  "--sara-chart-2",
  "--sara-chart-3",
  "--sara-chart-4",
  "--sara-chart-5",
  "--sara-chart-6",
  "--sara-chart-7",
  "--sara-chart-8",
  "--sara-blue-bg",
  "--sara-blue-stroke",
  "--sara-blue-text",
  "--sara-teal-bg",
  "--sara-teal-stroke",
  "--sara-teal-text",
  "--sara-purple-bg",
  "--sara-purple-stroke",
  "--sara-purple-text",
  "--sara-amber-bg",
  "--sara-amber-stroke",
  "--sara-amber-text",
  "--sara-coral-bg",
  "--sara-coral-stroke",
  "--sara-coral-text",
  "--sara-emerald-bg",
  "--sara-emerald-stroke",
  "--sara-emerald-text",
  "--sara-rose-bg",
  "--sara-rose-stroke",
  "--sara-rose-text",
] as const;

export type WidgetColorScheme = "light" | "dark";

export interface WidgetSandboxSrcDocOptions {
  nonce: string;
  scheme: WidgetColorScheme;
  tokens: Record<string, string>;
  css?: string;
  html: string;
  js?: string;
  datasets?: Record<string, unknown>;
}

export function clampWidgetHeight(value: unknown, fallback = 320): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.max(WIDGET_HEIGHT_MIN, Math.min(WIDGET_HEIGHT_MAX, Math.ceil(value)));
}

export function shouldApplyHeightChange(currentHeight: number, nextHeight: number): boolean {
  return Math.abs(nextHeight - currentHeight) > WIDGET_HEIGHT_HYSTERESIS_PX;
}

export function isSafeHttpsUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function escapeInlineScriptText(source: string): string {
  return source.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
}

export function escapeInlineStyleText(source: string): string {
  return source
    .replace(/<\/(style)/gi, "<\\/$1")
    .replace(/@import\b[^;]*;?/gi, "")
    .replace(/url\s*\(\s*['"]?\s*(?:https?:|\/\/|javascript:|data:text\/html)/gi, "url(");
}

/**
 * Deterministic HTML/SVG post-processor for Tier 2 micro-widgets:
 * - Removes raw <script>, <iframe>, <object>, <embed>, <meta>, <base>, <link> tags
 *   so executable code only runs through the guarded JS channel.
 * - Neutralizes javascript:/vbscript:/data:text/html URLs.
 */
export function postProcessWidgetHtml(rawHtml: string): string {
  return rawHtml
    .replace(/\0/g, "")
    .replace(/<\s*script\b[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, "")
    .replace(/<\s*(?:iframe|object|embed|applet|base|meta|link)\b[^>]*\/?>/gi, "")
    .replace(/<\s*\/\s*(?:iframe|object|embed|applet)\s*>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s+src\s*=\s*(['"])\s*(?:https?:|\/\/)[^'"]*\1/gi, "")
    .replace(
      /\b(href|src|action|formaction|xlink:href)\s*=\s*(['"])\s*(?:javascript:|vbscript:|data\s*:\s*text\/html)[^'"]*\2/gi,
      '$1=$2#$2'
    )
    .trim();
}

/**
 * Lightweight deterministic loop-guard instrumentation for guest widget JS.
 * Injects an iteration budget guard into while/for/do loops so infinite loops
 * throw cleanly instead of freezing the browser tab.
 */
export function instrumentWidgetJsLoopGuard(rawJs: string, maxIterations = 250_000): string {
  const trimmed = rawJs.trim();
  if (!trimmed) return "";
  const guardStmt = `if(++__saraLoopGuard>${maxIterations}){throw new Error("Widget execution exceeded iteration budget");}`;
  const instrumented = trimmed
    .replace(/\b(while\s*\([^)]*\)\s*\{)/g, `$1${guardStmt}`)
    .replace(/\b(for\s*\([^)]*\)\s*\{)/g, `$1${guardStmt}`)
    .replace(/\b(do\s*\{)/g, `$1${guardStmt}`);
  return `let __saraLoopGuard=0;\n${escapeInlineScriptText(instrumented)}`;
}

function serializeCssTokenBlock(tokens: Record<string, string>): string {
  const lines: string[] = [];
  for (const [key, value] of Object.entries(tokens)) {
    if (!/^--[a-zA-Z0-9_-]+$/.test(key)) continue;
    const cleaned = value.trim().replace(/[;{}<>]/g, "");
    if (!cleaned) continue;
    lines.push(`  ${key}: ${cleaned};`);
  }
  return lines.join("\n");
}

export function readLiveHostThemeTokens(): {
  scheme: WidgetColorScheme;
  tokens: Record<string, string>;
} {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return { scheme: "dark", tokens: {} };
  }
  const root = document.documentElement;
  const schemeAttr = root.getAttribute("data-color-scheme");
  const scheme: WidgetColorScheme = schemeAttr === "light" ? "light" : "dark";
  const computed = window.getComputedStyle(root);
  const tokens: Record<string, string> = {};
  for (const name of WIDGET_SYNCED_CSS_VARS) {
    const val = computed.getPropertyValue(name).trim();
    if (val) tokens[name] = val;
  }
  return { scheme, tokens };
}

/**
 * Builds the hardened srcDoc HTML for a Tier 2 micro-widget:
 * - Immutable CSP meta tag as the first security control in <head>
 * - Matched <meta name="color-scheme"> to prevent white flashes in dark mode
 * - Synchronous WebRTC/WebSocket/EventSource/Worker/sendBeacon deletion prologue
 * - Nonce-authenticated private MessageChannel JSON-RPC 2.0 bridge
 * - ResizeObserver on #sara-root (borderBoxSize + Math.ceil + 2px hysteresis)
 * - 1s heartbeat emitter for the host 3s watchdog
 */
export function buildWidgetSandboxSrcDoc(options: WidgetSandboxSrcDocOptions): string {
  const safeHtml = postProcessWidgetHtml(options.html);
  const safeCss = options.css ? escapeInlineStyleText(options.css) : "";
  const guardedJs = options.js ? instrumentWidgetJsLoopGuard(options.js) : "";
  const tokenCss = serializeCssTokenBlock(options.tokens);
  const serializedNonce = JSON.stringify(options.nonce);
  const serializedDatasets = escapeInlineScriptText(JSON.stringify(options.datasets ?? {}));
  const guestScriptTag = guardedJs
    ? `\n<script>\n(function() {\n  "use strict";\n  try {\n${guardedJs}\n  } catch (err) {\n    window.dispatchEvent(new ErrorEvent("error", {\n      error: err,\n      message: err && err.message ? String(err.message) : String(err)\n    }));\n  }\n})();\n</script>`
    : "";

  return `<!doctype html>
<html lang="en" data-color-scheme="${options.scheme}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${WIDGET_SANDBOX_CSP}">
<meta name="color-scheme" content="${options.scheme}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
:root {
  color-scheme: ${options.scheme};
${tokenCss}
}
*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: transparent;
  color: var(--text-strong, ${options.scheme === "dark" ? "#e6edf3" : "#161616"});
  font-family: "Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 13.5px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
  overflow-x: hidden;
}
#sara-root {
  width: 100%;
  padding: 14px 16px;
}
svg { max-width: 100%; height: auto; }
button, input, select, textarea { font: inherit; color: inherit; }
${safeCss}
</style>
</head>
<body>
<div id="sara-root">${safeHtml}</div>
<script>
(function() {
  "use strict";
  // 1. Synchronous exfiltration & WebRTC kill-switch prologue (runs before guest code)
  var blockedGlobals = [
    "RTCPeerConnection",
    "webkitRTCPeerConnection",
    "mozRTCPeerConnection",
    "RTCDataChannel",
    "RTCSessionDescription",
    "RTCIceCandidate",
    "EventSource",
    "WebSocket",
    "BroadcastChannel",
    "SharedWorker",
    "Worker"
  ];
  for (var i = 0; i < blockedGlobals.length; i++) {
    try {
      Object.defineProperty(window, blockedGlobals[i], {
        value: undefined,
        writable: false,
        configurable: false
      });
    } catch (_err) {
      try { delete window[blockedGlobals[i]]; } catch (_e2) {}
    }
  }
  try {
    if (navigator && "sendBeacon" in navigator) {
      Object.defineProperty(navigator, "sendBeacon", {
        value: function() { return false; },
        writable: false,
        configurable: false
      });
    }
  } catch (_err) {}

  // 2. Private MessageChannel JSON-RPC 2.0 bridge
  var NONCE = ${serializedNonce};
  var hostPort = null;
  var pendingQueue = [];
  var lastReportedHeight = 0;

  function sendRpc(method, params) {
    var msg = { jsonrpc: "2.0", method: method, params: params || {} };
    if (hostPort) {
      try { hostPort.postMessage(msg); } catch (_err) {}
    } else {
      pendingQueue.push(msg);
    }
  }

  function flushQueue() {
    if (!hostPort) return;
    while (pendingQueue.length > 0) {
      var next = pendingQueue.shift();
      try { hostPort.postMessage(next); } catch (_err) {}
    }
  }

  function applyThemeSync(params) {
    if (!params || typeof params !== "object") return;
    var scheme = params.scheme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-color-scheme", scheme);
    document.documentElement.style.colorScheme = scheme;
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute("content", scheme);
    if (params.tokens && typeof params.tokens === "object") {
      var keys = Object.keys(params.tokens);
      for (var k = 0; k < keys.length; k++) {
        var name = keys[k];
        if (/^--[a-zA-Z0-9_-]+$/.test(name) && typeof params.tokens[name] === "string") {
          document.documentElement.style.setProperty(name, params.tokens[name]);
        }
      }
    }
    window.dispatchEvent(new CustomEvent("sara:themechange", { detail: { scheme: scheme, tokens: params.tokens || {} } }));
  }

  window.addEventListener("message", function onInit(event) {
    if (!event.data || event.data.type !== "sara:widget:init" || event.data.nonce !== NONCE) return;
    if (!event.ports || !event.ports[0]) return;
    window.removeEventListener("message", onInit);
    hostPort = event.ports[0];
    hostPort.onmessage = function(portEvent) {
      var data = portEvent.data;
      if (!data || data.jsonrpc !== "2.0") return;
      if (data.method === "host/themeSync") {
        applyThemeSync(data.params);
      }
    };
    flushQueue();
    reportHeight(true);
  });

  // 3. Zero-oscillation ResizeObserver on #sara-root
  var rootEl = document.getElementById("sara-root");
  function measureHeight(entry) {
    if (entry && entry.borderBoxSize && entry.borderBoxSize.length > 0) {
      return Math.ceil(entry.borderBoxSize[0].blockSize);
    }
    return rootEl ? Math.ceil(rootEl.getBoundingClientRect().height) : 240;
  }
  function reportHeight(force, entry) {
    var h = measureHeight(entry);
    if (!Number.isFinite(h) || h <= 0) return;
    if (force || Math.abs(h - lastReportedHeight) > ${WIDGET_HEIGHT_HYSTERESIS_PX}) {
      lastReportedHeight = h;
      sendRpc("ui/resize", { height: h });
    }
  }
  if (typeof ResizeObserver !== "undefined" && rootEl) {
    var ro = new ResizeObserver(function(entries) {
      if (entries && entries[0]) reportHeight(false, entries[0]);
    });
    ro.observe(rootEl);
  }

  // 4. Error & Heartbeat reporting
  window.onerror = function(message, _source, lineno) {
    sendRpc("ui/runtimeError", {
      message: String(message || "Runtime error"),
      line: typeof lineno === "number" ? lineno : undefined,
      phase: "exec"
    });
    return true;
  };
  window.addEventListener("unhandledrejection", function(event) {
    var reason = event && event.reason ? String(event.reason) : "Unhandled promise rejection";
    sendRpc("ui/runtimeError", { message: reason, phase: "exec" });
  });

  setInterval(function() {
    sendRpc("ui/heartbeat", { ts: Date.now() });
  }, ${WIDGET_HEARTBEAT_INTERVAL_MS});

  // 5. Frozen host bridge API & datasets for guest code
  var frozenData = ${serializedDatasets};
  try { Object.freeze(frozenData); } catch (_err) {}
  Object.defineProperty(window, "SARA_DATA", { value: frozenData, writable: false, configurable: false });
  var bridgeApi = Object.freeze({
    sendFollowUp: function(text, selections) {
      if (typeof text !== "string" || !text.trim()) return;
      sendRpc("ui/sendFollowUp", { text: text.slice(0, ${WIDGET_FOLLOWUP_MAX_CHARS}), selections: selections });
    },
    openLink: function(url) {
      if (typeof url !== "string") return;
      sendRpc("ui/openLink", { url: url });
    },
    persistState: function(state) {
      if (!state || typeof state !== "object") return;
      sendRpc("ui/persistState", { state: state });
    },
    resize: function() {
      reportHeight(true);
    }
  });
  Object.defineProperty(window, "saraWidget", { value: bridgeApi, writable: false, configurable: false });
  Object.defineProperty(window, "SaraWidget", { value: bridgeApi, writable: false, configurable: false });

  // 6. Signal ui/ready after synchronous guest <script> executes (zero eval / new Function).
  function signalReady() {
    reportHeight(true);
    sendRpc("ui/ready", { version: "1.0" });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function() {
      setTimeout(signalReady, 0);
    }, { once: true });
  } else {
    setTimeout(signalReady, 0);
  }
})();
</script>${guestScriptTag}
</body>
</html>`;
}
