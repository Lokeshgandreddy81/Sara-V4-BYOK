import React, { useMemo, useState } from "react";
import type {
  RichCodeBlockAppearance,
  RichCodeBlockKind,
  RichCodeBlockLanguage,
  TexDiagnostic,
} from "@charan-interiors/contracts";
import { sanitizeSvgMarkup } from "./svgSanitizer.js";

export interface RichCodeBlockCardProps {
  kind: RichCodeBlockKind;
  source: string;
  renderedSvg?: string | undefined;
  label?: string | undefined;
  language?: RichCodeBlockLanguage | undefined;
  appearance?: RichCodeBlockAppearance | undefined;
  diagnostics?: TexDiagnostic[] | undefined;
  incomplete?: boolean | undefined;
  initialView?: "preview" | "source" | undefined;
}

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;
const ZOOM_STEP = 0.25;

const KIND_LABELS: Record<RichCodeBlockKind, string> = {
  svg: "SVG Diagram",
  tex: "TeX Output",
  tikz: "TikZ Diagram",
};

function resolveLanguage(
  kind: RichCodeBlockKind,
  language?: RichCodeBlockLanguage
): RichCodeBlockLanguage {
  if (language) return language;
  return kind;
}

function formatThemeStyle(appearance?: RichCodeBlockAppearance): React.CSSProperties {
  const theme = appearance?.theme ?? "auto";
  if (theme === "auto") {
    return {
      ["--rich-code-blocks-black" as string]: "var(--text-strong, #111827)",
      ["--rich-code-blocks-carbon" as string]: "var(--text-weak, #222222)",
      ["--rich-code-blocks-hydrogen" as string]: "var(--text-muted, #666666)",
      ["--rich-code-blocks-tikz-blue" as string]: "var(--accent-brand, #0000b3)",
    };
  }
  const isDark = theme === "dark";
  return {
    ["--rich-code-blocks-black" as string]: isDark ? "#f3f4f6" : "#111827",
    ["--rich-code-blocks-carbon" as string]: isDark ? "#e5e7eb" : "#222222",
    ["--rich-code-blocks-hydrogen" as string]: isDark ? "#9ca3af" : "#666666",
    ["--rich-code-blocks-tikz-blue" as string]: isDark ? "#93c5fd" : "#0000b3",
  };
}

export function RichCodeBlockCard({
  kind,
  source,
  renderedSvg,
  label,
  language,
  appearance,
  diagnostics,
  incomplete = false,
  initialView = "preview",
}: RichCodeBlockCardProps): React.ReactElement {
  const [view, setView] = useState<"preview" | "source">(initialView);
  const [zoom, setZoom] = useState<number>(1);
  const [copied, setCopied] = useState<boolean>(false);

  const effectiveLanguage = resolveLanguage(kind, language);
  const displayLabel = label?.trim() || KIND_LABELS[kind];

  const sanitized = useMemo(() => {
    if (!renderedSvg) {
      return { result: null, error: null as string | null };
    }
    try {
      const result = sanitizeSvgMarkup(renderedSvg, {
        label: displayLabel,
        language: effectiveLanguage,
        appearance,
      });
      return { result, error: null as string | null };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : "Failed to sanitize SVG markup.",
      };
    }
  }, [renderedSvg, displayLabel, effectiveLanguage, appearance]);

  const effectiveDiagnostics: TexDiagnostic[] = useMemo(() => {
    const items = diagnostics ? [...diagnostics] : [];
    if (sanitized.error) {
      items.push({ severity: "error", message: sanitized.error });
    }
    return items;
  }, [diagnostics, sanitized.error]);

  const hasError = effectiveDiagnostics.some((d) => d.severity === "error");
  const canShowPreview = Boolean(sanitized.result);
  const showingSource = view === "source" || (!canShowPreview && !incomplete);

  const handleCopy = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(source);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const handleZoomIn = () => {
    setZoom((prev) => Math.min(ZOOM_MAX, Number((prev + ZOOM_STEP).toFixed(2))));
  };

  const handleZoomOut = () => {
    setZoom((prev) => Math.max(ZOOM_MIN, Number((prev - ZOOM_STEP).toFixed(2))));
  };

  const handleZoomReset = () => {
    setZoom(1);
  };

  return (
    <section
      className="my-3 overflow-hidden rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)]"
      aria-label={displayLabel}
      data-testid="rich-code-block-card"
      data-kind={kind}
      data-theme={appearance?.theme ?? "auto"}
      style={formatThemeStyle(appearance)}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-medium text-[var(--text-strong,#161616)]">{displayLabel}</span>
          <span className="rounded bg-[var(--surface-inset,#ededed)] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-[var(--text-weak,#5c5c5c)]">
            {effectiveLanguage}
          </span>
          {incomplete && (
            <span
              className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-500"
              data-testid="rich-code-block-incomplete"
            >
              Rendering…
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setView(showingSource ? "preview" : "source")}
            className="rounded px-2 py-1 font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
            aria-label={showingSource ? "Show rendered preview" : "Show source code"}
            aria-pressed={showingSource}
            data-testid="rich-code-block-toggle-view"
          >
            {showingSource ? "Preview" : "Source"}
          </button>

          {!showingSource && canShowPreview && (
            <div
              className="flex items-center gap-0.5 rounded border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-1 py-0.5"
              role="group"
              aria-label="Zoom controls"
            >
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoom <= ZOOM_MIN}
                className="rounded px-1.5 py-0.5 text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,#ededed)] disabled:opacity-40"
                aria-label="Zoom out"
                data-testid="rich-code-block-zoom-out"
              >
                −
              </button>
              <button
                type="button"
                onClick={handleZoomReset}
                className="min-w-[3.25rem] rounded px-1 py-0.5 font-mono text-[11px] text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#ededed)]"
                aria-label={`Reset zoom (current ${Math.round(zoom * 100)}%)`}
                data-testid="rich-code-block-zoom-reset"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoom >= ZOOM_MAX}
                className="rounded px-1.5 py-0.5 text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,#ededed)] disabled:opacity-40"
                aria-label="Zoom in"
                data-testid="rich-code-block-zoom-in"
              >
                +
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleCopy}
            className="rounded px-2 py-1 font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
            aria-label="Copy source code"
            data-testid="rich-code-block-copy"
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </header>

      {effectiveDiagnostics.length > 0 && (
        <div
          className={`border-b px-3 py-2 text-xs ${
            hasError
              ? "border-rose-500/30 bg-rose-500/10 text-rose-500"
              : "border-amber-500/30 bg-amber-500/10 text-[var(--text-strong,#161616)]"
          }`}
          role={hasError ? "alert" : "status"}
          data-testid="rich-code-block-diagnostics"
        >
          <ul className="space-y-1">
            {effectiveDiagnostics.map((diag, idx) => (
              <li key={`${diag.severity}-${diag.line ?? idx}-${idx}`}>
                <span className="font-semibold uppercase tracking-wide">
                  {diag.severity}
                  {diag.line !== undefined ? ` (line ${diag.line})` : ""}:
                </span>{" "}
                <span>{diag.message}</span>
                {diag.agreesWithSource && diag.sourceLine && (
                  <pre className="mt-1 overflow-x-auto rounded bg-[var(--surface-inset,#ededed)] px-2 py-1 font-mono text-[11px]">
                    <code>{diag.sourceLine}</code>
                  </pre>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {showingSource ? (
        <pre
          className="max-h-96 overflow-auto bg-[var(--surface-raised,#fafafa)] p-3 font-mono text-xs leading-relaxed text-[var(--text-strong,#161616)]"
          data-testid="rich-code-block-source"
        >
          <code>{source}</code>
        </pre>
      ) : canShowPreview && sanitized.result ? (
        <div className="overflow-auto p-4" data-testid="rich-code-block-preview">
          <div
            className="mx-auto flex items-center justify-center transition-transform"
            style={{
              transform: zoom === 1 ? undefined : `scale(${zoom})`,
              transformOrigin: "top center",
            }}
            dangerouslySetInnerHTML={{ __html: sanitized.result.svg }}
          />
        </div>
      ) : (
        <div
          className="flex items-center justify-center px-4 py-8 text-xs text-[var(--text-muted,#808080)]"
          data-testid="rich-code-block-empty"
        >
          {incomplete ? "Waiting for diagram rendering to finish…" : "No preview available."}
        </div>
      )}
    </section>
  );
}
