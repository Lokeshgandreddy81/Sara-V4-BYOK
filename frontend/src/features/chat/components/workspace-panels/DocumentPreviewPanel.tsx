import React from "react";
import { BookOpen, FileText, MessageSquareQuote, X } from "lucide-react";
import type { DocumentWorkspacePanelPayload } from "@charan-interiors/contracts";

export interface DocumentPreviewPanelProps {
  payload: DocumentWorkspacePanelPayload;
  onOpenChapter?: ((chapterId: string) => void) | undefined;
  onAskAboutHighlight?: ((highlightText: string) => void) | undefined;
  onClose?: (() => void) | undefined;
}

/**
 * Editorial document & chapter preview panel for the resizable right workspace.
 * Surfaces page metadata, highlighted citation passages, and chapter excerpts.
 */
export const DocumentPreviewPanel: React.FC<DocumentPreviewPanelProps> = ({
  payload,
  onOpenChapter,
  onAskAboutHighlight,
  onClose,
}) => {
  const isChapter = Boolean(payload.chapterId);

  return (
    <section
      data-testid="document-preview-panel"
      className="flex h-full min-h-0 flex-col bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.1))] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)]">
            {isChapter ? (
              <BookOpen size={13} strokeWidth={1.85} aria-hidden="true" />
            ) : (
              <FileText size={13} strokeWidth={1.85} aria-hidden="true" />
            )}
            <span>{isChapter ? "Chapter" : "Document"}</span>
          </span>
          <h2 className="m-0 truncate font-serif text-[16px] font-medium text-[var(--text-strong,#161616)]">
            {payload.title}
          </h2>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {typeof payload.page === "number" && (
            <span
              data-testid="document-page-badge"
              className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-muted,#737373)]"
            >
              Page {payload.page}
            </span>
          )}
          {onClose && (
            <button
              type="button"
              aria-label="Close document preview"
              data-testid="document-preview-close"
              onClick={onClose}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted,#737373)] transition-colors hover:bg-[var(--surface-raised,#f5f5f5)] hover:text-[var(--text-strong,#161616)]"
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {(payload.fileName || payload.mimeType) && (
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-muted,#737373)]">
            {payload.fileName && (
              <span
                data-testid="document-filename"
                className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-0.5 font-mono text-[11px]"
              >
                {payload.fileName}
              </span>
            )}
            {payload.mimeType && <span className="text-[11px]">{payload.mimeType}</span>}
          </div>
        )}

        {payload.highlightText && (
          <div
            data-testid="document-highlight-callout"
            className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] border-l-4 border-l-[var(--text-strong,#161616)] bg-[var(--surface-raised,#fafafa)] p-3.5"
          >
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted,#737373)]">
                <MessageSquareQuote size={13} aria-hidden="true" />
                Highlighted Passage
              </span>
              {onAskAboutHighlight && (
                <button
                  type="button"
                  data-testid="document-ask-highlight"
                  onClick={() => onAskAboutHighlight(payload.highlightText!)}
                  className="cursor-pointer rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#ededed)]"
                >
                  Ask Sara
                </button>
              )}
            </div>
            <p className="m-0 font-serif text-[14.5px] leading-relaxed text-[var(--text-strong,#161616)]">
              {payload.highlightText}
            </p>
          </div>
        )}

        {payload.excerpt ? (
          <article
            data-testid="document-excerpt"
            className="rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] p-4 text-[13.5px] leading-relaxed whitespace-pre-wrap text-[var(--text-strong,#161616)]"
          >
            {payload.excerpt}
          </article>
        ) : (
          !payload.highlightText && (
            <div
              data-testid="document-empty-state"
              className="rounded-xl border border-dashed border-[var(--border-weak,rgba(0,0,0,0.14))] p-5 text-[13px] text-[var(--text-muted,#737373)]"
            >
              Document context is linked to this conversation. Ask Sara to inspect a specific
              section or page to display highlighted passages here.
            </div>
          )
        )}

        {payload.chapterId && onOpenChapter && (
          <div className="pt-1">
            <button
              type="button"
              data-testid="document-open-chapter"
              onClick={() => onOpenChapter(payload.chapterId!)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-raised,#fafafa)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:bg-[var(--surface-inset,#ededed)]"
            >
              <BookOpen size={13} aria-hidden="true" />
              <span>Open full chapter</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
