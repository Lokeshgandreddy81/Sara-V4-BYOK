import React from "react";
import { ArrowRight, BookOpen } from "lucide-react";

export interface InlineChaptersEntryCardProps {
  documentTitle: string;
  pageCount?: number;
  chapterCount?: number;
  hybridRagIndexed?: boolean;
  align?: "left" | "right";
  onOpenChapters: () => void;
}

export const InlineChaptersEntryCard: React.FC<InlineChaptersEntryCardProps> = ({
  documentTitle,
  pageCount,
  chapterCount,
  hybridRagIndexed = false,
  align = "left",
  onOpenChapters,
}) => {
  const metaParts: string[] = [];
  if (typeof chapterCount === "number" && chapterCount > 0) {
    metaParts.push(`${chapterCount} ${chapterCount === 1 ? "chapter" : "chapters"}`);
  }
  if (typeof pageCount === "number" && pageCount > 0) {
    metaParts.push(`${pageCount} ${pageCount === 1 ? "page" : "pages"}`);
  }
  if (metaParts.length === 0 && hybridRagIndexed) {
    metaParts.push("Indexed");
  }
  const metaSummary = metaParts.join(" · ");

  return (
    <button
      type="button"
      data-testid="inline-chapters-entry-card"
      onClick={onOpenChapters}
      aria-label={`Open ${documentTitle} in Chapters`}
      className={`group inline-flex max-w-full items-center gap-2.5 rounded-[10px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised)] px-3 py-1.5 text-left transition-colors hover:border-[var(--border-strong,rgba(0,0,0,0.22))] hover:bg-[var(--surface-inset)] cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,var(--border-weak))] ${
        align === "right" ? "mt-1.5 ml-auto" : "mt-3"
      }`}
    >
      <BookOpen
        size={14}
        strokeWidth={1.75}
        aria-hidden="true"
        className="shrink-0 text-[var(--text-weak)] transition-colors group-hover:text-[var(--text-strong)]"
      />
      <span
        data-testid="inline-open-chapters-cta"
        className="whitespace-nowrap text-[12.5px] font-medium text-[var(--text-strong)]"
      >
        Open Chapters
      </span>
      {metaSummary ? (
        <span className="whitespace-nowrap text-[11.5px] text-[var(--text-muted)] tabular-nums">
          {metaSummary}
        </span>
      ) : null}
      <span className="hidden sm:inline whitespace-nowrap text-[11.5px] text-[var(--text-muted)] before:mr-2 before:opacity-45 before:content-['·']">
        Best for studying
      </span>
      <ArrowRight
        size={13}
        strokeWidth={1.75}
        aria-hidden="true"
        className="shrink-0 text-[var(--text-muted)] transition-all group-hover:translate-x-0.5 group-hover:text-[var(--text-strong)]"
      />
    </button>
  );
};

export default InlineChaptersEntryCard;
