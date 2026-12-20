import React, { useState } from "react";
import { Code, Copy, Eye, FileCode2, GitBranch, Layers, X } from "lucide-react";
import type { ArtifactWorkspacePanelPayload } from "@charan-interiors/contracts";

export interface ArtifactPreviewPanelProps {
  payload: ArtifactWorkspacePanelPayload;
  onCopySource?: ((source: string) => void) | undefined;
  onClose?: (() => void) | undefined;
}

interface ParsedCompositeSection {
  heading: string;
  body: string;
}

function parseCompositeSource(source: string): {
  summary?: string | undefined;
  sections: ParsedCompositeSection[];
} {
  const trimmed = source.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        const summary =
          typeof record["summary"] === "string" && record["summary"].trim()
            ? record["summary"].trim()
            : undefined;
        const rawSections = Array.isArray(record["sections"])
          ? record["sections"]
          : Array.isArray(record["blocks"])
            ? record["blocks"]
            : [];
        const sections: ParsedCompositeSection[] = [];
        for (const item of rawSections) {
          if (!item || typeof item !== "object" || Array.isArray(item)) continue;
          const entry = item as Record<string, unknown>;
          const heading =
            typeof entry["title"] === "string"
              ? entry["title"]
              : typeof entry["heading"] === "string"
                ? entry["heading"]
                : typeof entry["label"] === "string"
                  ? entry["label"]
                  : "Section";
          const body =
            typeof entry["body"] === "string"
              ? entry["body"]
              : typeof entry["content"] === "string"
                ? entry["content"]
                : typeof entry["text"] === "string"
                  ? entry["text"]
                  : "";
          if (body.trim()) {
            sections.push({ heading: heading.trim() || "Section", body: body.trim() });
          }
        }
        if (sections.length > 0 || summary) {
          return { summary, sections };
        }
      }
    } catch {
      // Fall back to plain editorial text rendering below.
    }
  }
  return { sections: [{ heading: "Content", body: trimmed }] };
}

const FORMAT_LABELS: Record<ArtifactWorkspacePanelPayload["format"], string> = {
  mermaid: "Mermaid",
  html: "HTML",
  composite: "Composite",
};

function renderFormatIcon(format: ArtifactWorkspacePanelPayload["format"]): React.ReactNode {
  switch (format) {
    case "mermaid":
      return <GitBranch size={13} strokeWidth={1.85} aria-hidden="true" />;
    case "html":
      return <FileCode2 size={13} strokeWidth={1.85} aria-hidden="true" />;
    case "composite":
      return <Layers size={13} strokeWidth={1.85} aria-hidden="true" />;
  }
}

const ARTIFACT_SANDBOX_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'; object-src 'none';";

const UNSAFE_CSP_META_RE = /<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi;
const UNSAFE_BASE_TAG_RE = /<base\b[^>]*>/gi;

/**
 * Wraps untrusted HTML artifact source with a strict, exfiltration-blocking CSP
 * (`connect-src 'none'`, `form-action 'none'`, `base-uri 'none'`, `object-src 'none'`)
 * and strips any author-supplied CSP meta or `<base>` tags before rendering in an
 * opaque-origin sandboxed iframe (`sandbox="allow-scripts"`, without `allow-same-origin`).
 */
export function buildSandboxedArtifactHtml(source: string): string {
  const cleaned = source.replace(UNSAFE_CSP_META_RE, "").replace(UNSAFE_BASE_TAG_RE, "");
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="${ARTIFACT_SANDBOX_CSP}">`;

  if (/<head\b[^>]*>/i.test(cleaned)) {
    return cleaned.replace(/<head\b[^>]*>/i, (match) => `${match}${cspMeta}`);
  }
  if (/<html\b[^>]*>/i.test(cleaned)) {
    return cleaned.replace(/<html\b[^>]*>/i, (match) => `${match}<head>${cspMeta}</head>`);
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${cspMeta}</head><body>${cleaned}</body></html>`;
}

/**
 * Live Mermaid, sandboxed HTML, and Composite artifact preview panel
 * for the resizable right-side workspace.
 */
export const ArtifactPreviewPanel: React.FC<ArtifactPreviewPanelProps> = ({
  payload,
  onCopySource,
  onClose,
}) => {
  const [viewMode, setViewMode] = useState<"preview" | "source">("preview");
  const formatLabel = FORMAT_LABELS[payload.format];

  const renderPreviewBody = (): React.ReactNode => {
    if (viewMode === "source") {
      return (
        <pre
          data-testid="artifact-source-view"
          className="m-0 overflow-x-auto rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] p-4 font-mono text-[12px] leading-relaxed text-[var(--text-strong,#161616)]"
        >
          <code>{payload.source}</code>
        </pre>
      );
    }

    if (payload.format === "html") {
      return (
        <iframe
          data-testid="artifact-html-iframe"
          title={payload.title}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          srcDoc={buildSandboxedArtifactHtml(payload.source)}
          className="h-full min-h-[420px] w-full rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-white"
        />
      );
    }

    if (payload.format === "mermaid") {
      return (
        <div
          data-testid="artifact-mermaid-preview"
          className="flex flex-col gap-3 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] p-4"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted,#737373)]">
            <span>Mermaid Diagram</span>
            <span className="tabular-nums">{payload.source.split("\n").length} lines</span>
          </div>
          <pre className="m-0 overflow-x-auto rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] p-3 font-mono text-[12px] leading-relaxed text-[var(--text-strong,#161616)]">
            <code>{payload.source}</code>
          </pre>
        </div>
      );
    }

    const composite = parseCompositeSource(payload.source);
    return (
      <div data-testid="artifact-composite-preview" className="space-y-3">
        {composite.summary && (
          <p className="m-0 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] p-3.5 text-[13.5px] leading-relaxed text-[var(--text-strong,#161616)]">
            {composite.summary}
          </p>
        )}
        {composite.sections.map((section, index) => (
          <article
            key={`${section.heading}-${index}`}
            className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] p-4"
          >
            <h3 className="m-0 mb-1.5 font-serif text-[15px] font-medium text-[var(--text-strong,#161616)]">
              {section.heading}
            </h3>
            <p className="m-0 text-[13px] leading-relaxed whitespace-pre-wrap text-[var(--text-strong,#161616)]">
              {section.body}
            </p>
          </article>
        ))}
      </div>
    );
  };

  return (
    <section
      data-testid="artifact-preview-panel"
      data-artifact-format={payload.format}
      className="flex h-full min-h-0 flex-col bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.1))] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)]">
            {renderFormatIcon(payload.format)}
            <span>{formatLabel}</span>
          </span>
          <h2 className="m-0 truncate font-serif text-[16px] font-medium text-[var(--text-strong,#161616)]">
            {payload.title}
          </h2>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            data-testid="artifact-view-toggle"
            onClick={() => setViewMode((prev) => (prev === "preview" ? "source" : "preview"))}
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#ededed)]"
          >
            {viewMode === "preview" ? (
              <>
                <Code size={11} aria-hidden="true" />
                <span>Source</span>
              </>
            ) : (
              <>
                <Eye size={11} aria-hidden="true" />
                <span>Preview</span>
              </>
            )}
          </button>
          {onCopySource && (
            <button
              type="button"
              aria-label="Copy artifact source"
              data-testid="artifact-copy-source"
              onClick={() => onCopySource(payload.source)}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#161616)]"
            >
              <Copy size={13} aria-hidden="true" />
            </button>
          )}
          {onClose && (
            <button
              type="button"
              aria-label="Close artifact preview"
              data-testid="artifact-preview-close"
              onClick={onClose}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#161616)]"
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">{renderPreviewBody()}</div>
    </section>
  );
};
