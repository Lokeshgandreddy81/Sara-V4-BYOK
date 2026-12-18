import React from "react";
import { ExternalLink, Plug, X } from "lucide-react";
import type { ConnectorFeedWorkspacePanelPayload } from "@charan-interiors/contracts";

export interface ConnectorFeedPanelProps {
  payload: ConnectorFeedWorkspacePanelPayload;
  onClose?: (() => void) | undefined;
}

function sanitizeHttpUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function sanitizeDetailText(detail: string | undefined): string | null {
  if (!detail) return null;
  const trimmed = detail.trim();
  if (!trimmed) return null;
  // Never dump raw JSON blobs into the connector feed UI.
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      JSON.parse(trimmed);
      return "Structured metadata available in source link.";
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

/**
 * Structured connector inspector feed (Vercel, GitHub, Linear, etc.)
 * with sanitized http(s) links and zero raw JSON dumps.
 */
export const ConnectorFeedPanel: React.FC<ConnectorFeedPanelProps> = ({ payload, onClose }) => {
  return (
    <section
      data-testid="connector-feed-panel"
      data-connector-id={payload.connectorId}
      className="flex h-full min-h-0 flex-col bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.1))] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-0.5 text-[11px] font-medium capitalize text-[var(--text-strong,#161616)]">
            <Plug size={12.5} strokeWidth={1.85} aria-hidden="true" />
            <span>{payload.connectorId}</span>
          </span>
          <h2 className="m-0 truncate font-serif text-[16px] font-medium text-[var(--text-strong,#161616)]">
            {payload.title}
          </h2>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-muted,#737373)]">
            {payload.items.length} {payload.items.length === 1 ? "item" : "items"}
          </span>
          {onClose && (
            <button
              type="button"
              aria-label="Close connector feed"
              data-testid="connector-feed-close"
              onClick={onClose}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted,#737373)] hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#161616)]"
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {payload.summary && (
          <p
            data-testid="connector-feed-summary"
            className="m-0 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--text-strong,#161616)]"
          >
            {payload.summary}
          </p>
        )}

        {payload.items.length === 0 ? (
          <div
            data-testid="connector-feed-empty"
            className="rounded-xl border border-dashed border-[var(--border-weak,rgba(0,0,0,0.14))] p-6 text-center text-[13px] text-[var(--text-muted,#737373)]"
          >
            No items returned from {payload.connectorId}.
          </div>
        ) : (
          <ul data-testid="connector-feed-list" className="m-0 list-none space-y-2 p-0">
            {payload.items.map((item) => {
              const safeUrl = sanitizeHttpUrl(item.url);
              const detail = sanitizeDetailText(item.detail);
              return (
                <li
                  key={item.id}
                  className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] p-3.5 transition-colors hover:bg-[var(--surface-raised,#fafafa)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[13.5px] font-medium text-[var(--text-strong,#161616)]">
                      {item.label}
                    </span>
                    {item.status && (
                      <span className="shrink-0 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted,#737373)]">
                        {item.status}
                      </span>
                    )}
                  </div>
                  {detail && (
                    <p className="m-0 mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-muted,#737373)]">
                      {detail}
                    </p>
                  )}
                  {safeUrl && (
                    <div className="mt-2">
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-strong,#161616)] underline underline-offset-2 hover:opacity-80"
                      >
                        <span>Open in {payload.connectorId}</span>
                        <ExternalLink size={11} aria-hidden="true" />
                      </a>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
};
