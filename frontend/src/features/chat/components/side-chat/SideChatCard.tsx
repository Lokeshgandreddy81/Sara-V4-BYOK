import React, { useState } from "react";
import { ChevronDown, ChevronRight, MessageSquarePlus, ShieldCheck } from "lucide-react";
import type { SideChatMetadata, SideChatTurn } from "@charan-interiors/contracts";

export interface SideChatCardProps {
  metadata: SideChatMetadata;
  /** Initial expanded state (defaults to collapsed for compact thread clarity). */
  defaultOpen?: boolean;
  /** Optional className override for container spacing. */
  className?: string;
}

const ORIGIN_MODE_LABELS: Record<SideChatMetadata["originMode"], string> = {
  default: "chat",
  teaching: "/teaching",
  practice: "/practice",
  diagnose: "/diagnose",
  coding: "/coding",
  flashcards: "/flashcards",
  notes: "/notes",
  draw: "/draw",
};

/**
 * Compact, collapsible side-question card rendering an isolated `/side`
 * clarification thread without mutating active pipeline state.
 */
export function SideChatCard({
  metadata,
  defaultOpen = false,
  className = "",
}: SideChatCardProps): React.ReactElement {
  const [open, setOpen] = useState(defaultOpen);
  const turns: readonly SideChatTurn[] = metadata.turns ?? [];
  const turnCount = turns.length;
  const originLabel = ORIGIN_MODE_LABELS[metadata.originMode];

  return (
    <section
      aria-label={`Side question from ${originLabel}`}
      data-testid="side-chat-card"
      data-origin-mode={metadata.originMode}
      data-redacted={metadata.redactedHiddenSolutions ? "true" : "false"}
      className={`rounded-xl border border-[var(--border-subtle,#e5e5e5)] bg-[var(--surface-raised,#fafafa)] text-[var(--text-primary,#1a1a1a)] ${className}`.trim()}
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--surface-hover,#f2f2f2)] rounded-xl"
      >
        <div className="flex min-w-0 items-center gap-2">
          <MessageSquarePlus
            size={15}
            strokeWidth={1.75}
            className="shrink-0 text-[var(--text-weak,#5c5c5c)]"
            aria-hidden
          />
          <span className="truncate font-serif text-sm font-medium">
            {metadata.question || "Side question"}
          </span>
          <span className="shrink-0 rounded-full border border-[var(--border-subtle,#e0e0e0)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)]">
            {originLabel}
          </span>
          {metadata.redactedHiddenSolutions && (
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-subtle,#d4d4d4)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)]"
              title="Hidden solutions were redacted from side-chat context"
            >
              <ShieldCheck size={11} aria-hidden />
              Spoiler-free
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2 text-xs text-[var(--text-weak,#5c5c5c)]">
          <span className="tabular-nums">
            {turnCount} {turnCount === 1 ? "turn" : "turns"}
          </span>
          {open ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
        </div>
      </button>

      {open && (
        <div className="space-y-2.5 border-t border-[var(--border-subtle,#e5e5e5)] px-3.5 py-3 text-sm">
          {metadata.anchorPassage && (
            <blockquote className="border-l-2 border-[var(--border-strong,#c7c7c7)] pl-3 text-xs italic text-[var(--text-weak,#5c5c5c)]">
              {metadata.anchorPassage}
            </blockquote>
          )}

          {turns.length > 0 ? (
            <div className="space-y-2">
              {turns.map((turn) => (
                <div
                  key={turn.id}
                  data-role={turn.role}
                  className={
                    turn.role === "user"
                      ? "rounded-lg bg-[var(--surface-sunken,#f0f0f0)] px-3 py-2 text-[var(--text-primary,#1a1a1a)]"
                      : "rounded-lg border border-[var(--border-subtle,#e8e8e8)] bg-[var(--surface-base,#ffffff)] px-3 py-2 text-[var(--text-primary,#1a1a1a)]"
                  }
                >
                  <div className="mb-1 flex items-center justify-between gap-2 text-[11px] uppercase tracking-wide text-[var(--text-weak,#666)]">
                    <span>{turn.role === "user" ? "Side question" : "Clarification"}</span>
                    {turn.stopped && (
                      <span className="rounded-full border px-1.5 py-0.5">Stopped</span>
                    )}
                    {turn.error && <span className="rounded-full border px-1.5 py-0.5">Error</span>}
                  </div>
                  <p className="whitespace-pre-wrap leading-relaxed">{turn.text}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--text-weak,#5c5c5c)]">
              Context snapshot projected from{" "}
              <span className="tabular-nums">{metadata.projectedMessageCount}</span> recent{" "}
              {metadata.projectedMessageCount === 1 ? "message" : "messages"} without modifying
              active session state.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
