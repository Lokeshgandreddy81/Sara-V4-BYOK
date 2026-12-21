import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, RotateCcw, Sparkles } from "lucide-react";
import type { WidgetSandboxPayload } from "@charan-interiors/contracts";
import {
  WIDGET_FOLLOWUP_COOLDOWN_MS,
  WIDGET_FOLLOWUP_MAX_CHARS,
  WIDGET_PERSIST_MAX_BYTES,
  WIDGET_SANDBOX_ATTRS,
  WIDGET_WATCHDOG_TIMEOUT_MS,
  buildWidgetSandboxSrcDoc,
  clampWidgetHeight,
  isSafeHttpsUrl,
  readLiveHostThemeTokens,
  shouldApplyHeightChange,
} from "./widgetSandboxProtocol";
import { writeInteractiveUiState } from "./interactiveUiState";

interface WidgetSandboxRendererProps {
  data: WidgetSandboxPayload;
  onSelectSuggestion?: (prompt: string) => void;
  stateKey?: string;
}

const PROVENANCE_LABELS: Record<
  NonNullable<WidgetSandboxPayload["provenance"]>,
  { label: string; bgVar: string; strokeVar: string; textVar: string }
> = {
  tool: {
    label: "Tool data",
    bgVar: "var(--sara-emerald-bg)",
    strokeVar: "var(--sara-emerald-stroke)",
    textVar: "var(--sara-emerald-text)",
  },
  calc: {
    label: "Calculated",
    bgVar: "var(--sara-blue-bg)",
    strokeVar: "var(--sara-blue-stroke)",
    textVar: "var(--sara-blue-text)",
  },
  sample: {
    label: "Illustrative",
    bgVar: "var(--sara-amber-bg)",
    strokeVar: "var(--sara-amber-stroke)",
    textVar: "var(--sara-amber-text)",
  },
  interactive: {
    label: "Interactive",
    bgVar: "var(--sara-purple-bg)",
    strokeVar: "var(--sara-purple-stroke)",
    textVar: "var(--sara-purple-text)",
  },
};

function createNonce(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sara-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const WidgetSandboxRenderer: React.FC<WidgetSandboxRendererProps> = ({
  data,
  onSelectSuggestion,
  stateKey,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const portRef = useRef<MessagePort | null>(null);
  const lastFollowUpTsRef = useRef<number>(0);
  const lastHeartbeatRef = useRef<number>(Date.now());
  const hasRuntimeFailureRef = useRef<boolean>(false);

  const [mountKey, setMountKey] = useState(0);
  const [isReady, setIsReady] = useState(false);
  const [height, setHeight] = useState(() => clampWidgetHeight(data.initialHeight, 320));
  const [runtimeFailure, setRuntimeFailure] = useState<string | null>(null);
  const [pendingLinkUrl, setPendingLinkUrl] = useState<string | null>(null);
  const [themeSnapshot, setThemeSnapshot] = useState(() => readLiveHostThemeTokens());

  const nonce = useMemo(() => createNonce(), [mountKey, data.html, data.js, data.css]);

  useEffect(() => {
    hasRuntimeFailureRef.current = false;
    setIsReady(false);
    setRuntimeFailure(null);
  }, [nonce]);

  const srcDoc = useMemo(
    () =>
      buildWidgetSandboxSrcDoc({
        nonce,
        scheme: themeSnapshot.scheme,
        tokens: themeSnapshot.tokens,
        css: data.css,
        html: data.html,
        js: data.js,
        datasets: data.datasets,
      }),
    // Only rebuild srcDoc on payload or manual reload; live theme changes sync via MessagePort.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nonce, data.css, data.html, data.js, data.datasets]
  );

  // Sync host theme & polarity changes live into the running widget over MessagePort
  useEffect(() => {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
    const syncTheme = () => {
      const next = readLiveHostThemeTokens();
      setThemeSnapshot(next);
      if (portRef.current) {
        try {
          portRef.current.postMessage({
            jsonrpc: "2.0",
            method: "host/themeSync",
            params: { scheme: next.scheme, tokens: next.tokens },
          });
        } catch {
          // Ignore closed port
        }
      }
    };
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-color-scheme", "data-color-theme", "style"],
    });
    return () => observer.disconnect();
  }, []);

  // 3-second visible heartbeat watchdog to catch hung/infinite-loop widgets
  useEffect(() => {
    if (!isReady || runtimeFailure) return;
    lastHeartbeatRef.current = Date.now();
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        lastHeartbeatRef.current = Date.now();
        return;
      }
      if (Date.now() - lastHeartbeatRef.current > WIDGET_WATCHDOG_TIMEOUT_MS * 3) {
        setRuntimeFailure("This interactive widget stopped responding and was paused safely.");
      }
    }, WIDGET_WATCHDOG_TIMEOUT_MS);
    return () => window.clearInterval(timer);
  }, [isReady, runtimeFailure]);

  const handleIframeLoad = useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe?.contentWindow) return;

    if (portRef.current) {
      try {
        portRef.current.close();
      } catch {
        // Ignore
      }
      portRef.current = null;
    }

    const channel = new MessageChannel();
    const hostPort = channel.port1;
    portRef.current = hostPort;

    hostPort.onmessage = (event: MessageEvent) => {
      const payload = event.data as
        | { jsonrpc?: string; method?: string; params?: Record<string, unknown> }
        | undefined;
      if (!payload || payload.jsonrpc !== "2.0" || typeof payload.method !== "string") return;
      const params = payload.params ?? {};

      switch (payload.method) {
        case "ui/ready":
          if (hasRuntimeFailureRef.current) return;
          lastHeartbeatRef.current = Date.now();
          setIsReady(true);
          break;
        case "ui/heartbeat":
          lastHeartbeatRef.current = Date.now();
          break;
        case "ui/resize": {
          setHeight((current) => {
            const nextHeight = clampWidgetHeight(params.height, current);
            return shouldApplyHeightChange(current, nextHeight) ? nextHeight : current;
          });
          break;
        }
        case "ui/sendFollowUp": {
          const now = Date.now();
          if (now - lastFollowUpTsRef.current < WIDGET_FOLLOWUP_COOLDOWN_MS) return;
          const rawText = typeof params.text === "string" ? params.text.trim() : "";
          if (!rawText || !onSelectSuggestion) return;
          lastFollowUpTsRef.current = now;
          onSelectSuggestion(rawText.slice(0, WIDGET_FOLLOWUP_MAX_CHARS));
          break;
        }
        case "ui/openLink": {
          if (isSafeHttpsUrl(params.url)) {
            setPendingLinkUrl(params.url);
          }
          break;
        }
        case "ui/persistState": {
          if (!stateKey || !params.state || typeof params.state !== "object") return;
          try {
            const serialized = JSON.stringify(params.state);
            if (serialized.length <= WIDGET_PERSIST_MAX_BYTES) {
              writeInteractiveUiState(stateKey, params.state);
            }
          } catch {
            // Ignore non-serializable state
          }
          break;
        }
        case "ui/runtimeError": {
          hasRuntimeFailureRef.current = true;
          setIsReady(false);
          setRuntimeFailure(
            "This interactive widget encountered a runtime issue and was paused cleanly."
          );
          break;
        }
        default:
          break;
      }
    };

    try {
      iframe.contentWindow.postMessage({ type: "sara:widget:init", nonce }, "*", [channel.port2]);
    } catch {
      setRuntimeFailure("Could not initialize the sandboxed widget bridge.");
    }
  }, [nonce, onSelectSuggestion, stateKey]);

  useEffect(() => {
    return () => {
      if (portRef.current) {
        try {
          portRef.current.close();
        } catch {
          // Ignore
        }
        portRef.current = null;
      }
    };
  }, []);

  const provenanceBadge = data.provenance ? PROVENANCE_LABELS[data.provenance] : PROVENANCE_LABELS.interactive;

  const handleReload = () => {
    hasRuntimeFailureRef.current = false;
    setRuntimeFailure(null);
    setIsReady(false);
    setThemeSnapshot(readLiveHostThemeTokens());
    setMountKey((k) => k + 1);
  };

  const pendingHostname = useMemo(() => {
    if (!pendingLinkUrl) return "";
    try {
      return new URL(pendingLinkUrl).hostname;
    } catch {
      return pendingLinkUrl;
    }
  }, [pendingLinkUrl]);

  return (
    <section
      className="chat-visual-column my-4 overflow-hidden rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)]"
      aria-label={data.title}
      data-sara-widget="true"
      data-widget-ready={isReady ? "true" : "false"}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-4 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles
              size={14}
              className="shrink-0 text-[var(--accent-brand,#3b5cf6)]"
              aria-hidden="true"
            />
            <h3 className="truncate text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-strong,#161616)]">
              {data.title}
            </h3>
          </div>
          {data.subtitle && (
            <p className="mt-0.5 truncate text-[12px] text-[var(--text-weak,#5c5c5c)]">
              {data.subtitle}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span
            className="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium"
            style={{
              backgroundColor: provenanceBadge.bgVar,
              borderColor: provenanceBadge.strokeVar,
              color: provenanceBadge.textVar,
            }}
          >
            {provenanceBadge.label}
          </span>
          <button
            type="button"
            onClick={handleReload}
            title="Reload interactive widget"
            aria-label="Reload interactive widget"
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted,#737373)] transition-colors hover:bg-[var(--surface-inset,rgba(0,0,0,0.06))] hover:text-[var(--text-strong,#161616)]"
          >
            <RotateCcw size={13} aria-hidden="true" />
          </button>
        </div>
      </header>

      {runtimeFailure ? (
        <div className="px-4 py-5 text-sm text-[var(--text-weak,#5c5c5c)]">
          <p className="font-medium text-[var(--text-strong,#161616)]">{runtimeFailure}</p>
          <p className="mt-1 text-xs text-[var(--text-muted,#737373)]">
            The rest of your conversation is unaffected.
          </p>
          <button
            type="button"
            onClick={handleReload}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-3 py-1.5 text-xs font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-inset,#f0f0f0)]"
          >
            <RotateCcw size={12} aria-hidden="true" />
            <span>Retry widget</span>
          </button>
        </div>
      ) : (
        <div
          className="relative w-full transition-[height] duration-150 ease-out"
          style={{ height: `${height}px`, backgroundColor: "transparent" }}
        >
          {!isReady && (
            <div
              className="absolute inset-0 flex items-center justify-center bg-[var(--surface-base,#ffffff)]"
              aria-hidden="true"
            >
              <span className="text-xs text-[var(--text-muted,#808080)] animate-pulse motion-reduce:animate-none">
                Preparing interactive view…
              </span>
            </div>
          )}
          <iframe
            key={mountKey}
            ref={iframeRef}
            data-testid="sara-widget-iframe"
            title={data.title}
            sandbox={WIDGET_SANDBOX_ATTRS}
            srcDoc={srcDoc}
            onLoad={handleIframeLoad}
            referrerPolicy="no-referrer"
            className="block h-full w-full border-0 transition-opacity duration-150"
            style={{
              colorScheme: themeSnapshot.scheme,
              opacity: isReady ? 1 : 0,
              backgroundColor: "transparent",
            }}
          />
        </div>
      )}

      {pendingLinkUrl && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-4 py-2.5 text-xs"
          role="dialog"
          aria-label="Confirm external link"
        >
          <span className="min-w-0 truncate text-[var(--text-weak,#5c5c5c)]">
            Open external link to{" "}
            <strong className="font-semibold text-[var(--text-strong,#161616)]">
              {pendingHostname}
            </strong>
            ?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPendingLinkUrl(null)}
              className="rounded-md px-2.5 py-1 text-xs font-medium text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,rgba(0,0,0,0.06))]"
            >
              Cancel
            </button>
            <a
              href={pendingLinkUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setPendingLinkUrl(null)}
              className="inline-flex items-center gap-1 rounded-md bg-[var(--text-strong,#161616)] px-2.5 py-1 text-xs font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90"
            >
              <span>Open</span>
              <ExternalLink size={11} aria-hidden="true" />
            </a>
          </div>
        </div>
      )}
    </section>
  );
};
