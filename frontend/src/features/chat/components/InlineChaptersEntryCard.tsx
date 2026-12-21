import React from "react";
import { ArrowRight, BookOpen } from "lucide-react";

export interface InlineChaptersEntryCardProps {
  documentTitle: string;
  pageCount?: number;
  chapterCount?: number;
  hybridRagIndexed?: boolean;
  onOpenChapters: () => void;
}

export const InlineChaptersEntryCard: React.FC<InlineChaptersEntryCardProps> = ({
  documentTitle,
  pageCount,
  chapterCount,
  hybridRagIndexed = false,
  onOpenChapters,
}) => {
  const metaParts: string[] = [];
  if (typeof pageCount === "number" && pageCount > 0) {
    metaParts.push(`${pageCount} ${pageCount === 1 ? "page" : "pages"}`);
  }
  if (typeof chapterCount === "number" && chapterCount > 0) {
    metaParts.push(`${chapterCount} ${chapterCount === 1 ? "chapter" : "chapters"}`);
  }
  if (hybridRagIndexed) {
    metaParts.push("Hybrid RAG");
  }
  if (metaParts.length === 0) {
    metaParts.push("3-pane PDF reader");
  }
  const metaSummary = metaParts.join(" · ");

  return (
    <button
      type="button"
      data-testid="inline-chapters-entry-card"
      onClick={onOpenChapters}
      aria-label={`Open ${documentTitle} in Chapters`}
      className="group mt-1.5 ml-auto flex w-full max-w-[520px] sm:w-auto sm:min-w-[340px] items-center justify-between gap-4 rounded-2xl border-0 bg-[var(--surface-raised)] px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--surface-inset)] cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,var(--border-weak))]"
    >
      <div className="min-w-0 flex items-center gap-3">
        <span
          aria-hidden="true"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-inset)] text-[var(--text-strong)] transition-colors group-hover:bg-[var(--surface-base)]"
        >
          <BookOpen size={15} strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex flex-col gap-0.5">
          <span
            className="truncate text-[13px] font-medium leading-snug text-[var(--text-strong)]"
            title={documentTitle}
          >
            {documentTitle}
          </span>
          <span className="truncate text-[11px] text-[var(--text-muted)] tabular-nums">
            {metaSummary}
          </span>
        </div>
      </div>

      <span
        data-testid="inline-open-chapters-cta"
        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[12px] font-medium text-[var(--text-weak)] transition-colors group-hover:text-[var(--text-strong)]"
      >
        <span>Open Chapters</span>
        <ArrowRight
          size={13}
          strokeWidth={1.9}
          aria-hidden="true"
          className="transition-transform group-hover:translate-x-0.5"
        />
      </span>
    </button>
  );
};

export default InlineChaptersEntryCard;
