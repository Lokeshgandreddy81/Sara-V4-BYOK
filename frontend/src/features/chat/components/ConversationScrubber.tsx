import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft } from "lucide-react";
import type { ChatMessage } from "./chatTypes";
import {
  buildScrubberTurns,
  getScrubberDashTier,
  MIN_SCRUBBER_TURNS,
  resolveActiveScrubberTurnId,
  type ScrubberDashTier,
  type TurnLayoutRect,
} from "./conversationScrubberModel";
import { pageRect } from "../../../app/theme/pageZoom";

export interface ConversationScrubberProps {
  messages: readonly ChatMessage[];
  containerRef: React.RefObject<HTMLDivElement | null>;
  activeMessageId: string | null;
  onActiveMessageChange: (messageId: string | null) => void;
  onJumpToMessage: (messageId: string) => void;
}

const DASH_TIER_CLASSES: Record<ScrubberDashTier, string> = {
  hovered: "h-[2px] w-[20px] bg-[var(--text-strong,#161616)]",
  neighbor: "h-[2px] w-[13px] bg-[var(--text-muted,#808080)]",
  active: "h-[1.5px] w-[14px] bg-[var(--text-weak,#5c5c5c)] group-hover/rail:bg-[var(--text-strong,#161616)]",
  idle: "h-[1.5px] w-[8px] bg-[var(--border-weak,rgba(0,0,0,0.16))] group-hover/rail:bg-[var(--text-muted,#808080)]",
};

/**
 * Antigravity-style left-edge conversation turn scrubber.
 * Keeps every Q&A turn visible and clickable regardless of scroll position,
 * tracks active reading focus on scroll, and reveals a borderless OpenCode preview card on hover.
 */
export const ConversationScrubber: React.FC<ConversationScrubberProps> = ({
  messages,
  containerRef,
  activeMessageId,
  onActiveMessageChange,
  onJumpToMessage,
}) => {
  const turns = useMemo(() => buildScrubberTurns(messages), [messages]);
  const railRef = useRef<HTMLElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [hoveredTurnId, setHoveredTurnId] = useState<string | null>(null);
  const [popoverTop, setPopoverTop] = useState<number | null>(null);

  const activeIndex = useMemo(() => {
    if (turns.length === 0) return -1;
    if (!activeMessageId) return turns.length - 1;
    const direct = turns.findIndex(
      (turn) => turn.id === activeMessageId || turn.messageIds.includes(activeMessageId)
    );
    return direct >= 0 ? direct : turns.length - 1;
  }, [activeMessageId, turns]);

  const hoveredIndex = useMemo(() => {
    if (!hoveredTurnId) return null;
    const idx = turns.findIndex((turn) => turn.id === hoveredTurnId);
    return idx >= 0 ? idx : null;
  }, [hoveredTurnId, turns]);

  const syncScrollSpy = useCallback(() => {
    const main = containerRef.current;
    if (!main || turns.length === 0) return;
    const scroll = main.querySelector<HTMLElement>("[data-testid='chat-message-scroll-container']");
    const content = main.querySelector<HTMLElement>("[data-testid='chat-message-content']");
    if (!scroll || !content) return;

    const scrollBottomGap = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight;
    const isNearBottom = scroll.scrollHeight <= scroll.clientHeight + 4 || scrollBottomGap <= 28;
    if (isNearBottom) {
      const bottomTurnId = turns[turns.length - 1]?.id ?? null;
      if (bottomTurnId && bottomTurnId !== activeMessageId) {
        onActiveMessageChange(bottomTurnId);
      }
      return;
    }

    const viewport = scroll.getBoundingClientRect();
    const rectsByMessageId = new Map<string, TurnLayoutRect>();
    for (const row of content.querySelectorAll<HTMLElement>("[data-message-id]")) {
      const id = row.dataset.messageId;
      if (!id) continue;
      const bounds = row.getBoundingClientRect();
      rectsByMessageId.set(id, { top: bounds.top, bottom: bounds.bottom });
    }

    const nextActiveId = resolveActiveScrubberTurnId(
      turns,
      rectsByMessageId,
      viewport.top,
      viewport.height,
      false
    );

    if (nextActiveId && nextActiveId !== activeMessageId) {
      onActiveMessageChange(nextActiveId);
    }
  }, [activeMessageId, containerRef, onActiveMessageChange, turns]);

  useEffect(() => {
    const main = containerRef.current;
    if (!main || turns.length === 0) return;
    const scroll = main.querySelector<HTMLElement>("[data-testid='chat-message-scroll-container']");
    const content = main.querySelector<HTMLElement>("[data-testid='chat-message-content']");
    if (!scroll || !content) return;

    let rafId: number | null = null;
    const scheduleSync = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        syncScrollSpy();
      });
    };

    scheduleSync();
    const resizeObserver =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduleSync);
    resizeObserver?.observe(scroll);
    resizeObserver?.observe(content);
    scroll.addEventListener("scroll", scheduleSync, { passive: true });
    window.addEventListener("resize", scheduleSync);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      scroll.removeEventListener("scroll", scheduleSync);
      window.removeEventListener("resize", scheduleSync);
    };
  }, [containerRef, syncScrollSpy, turns.length]);

  const updatePopoverPosition = useCallback((index: number) => {
    const rail = railRef.current;
    const button = buttonRefs.current[index];
    if (!rail || !button) return;
    const railRect = pageRect(rail);
    const btnRect = pageRect(button);
    const centerInRail = btnRect.top + btnRect.height / 2 - railRect.top;
    const clampedTop = Math.max(24, Math.min(railRect.height - 24, centerInRail));
    setPopoverTop(clampedTop);
  }, []);

  if (turns.length < MIN_SCRUBBER_TURNS) return null;

  const hoveredTurn = hoveredIndex !== null ? turns[hoveredIndex] : null;

  const handleDashKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "Escape") {
      setHoveredTurnId(null);
      return;
    }
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown") nextIndex = Math.min(turns.length - 1, index + 1);
    else if (event.key === "ArrowUp") nextIndex = Math.max(0, index - 1);
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = turns.length - 1;

    if (nextIndex !== null) {
      event.preventDefault();
      const targetButton = buttonRefs.current[nextIndex];
      targetButton?.focus();
    }
  };

  return (
    <nav
      ref={railRef}
      aria-label="Conversation turns"
      data-testid="message-navigation-rail"
      onMouseLeave={() => setHoveredTurnId(null)}
      className="group/rail pointer-events-auto absolute left-1.5 max-sm:hidden top-[calc(50%-2.75rem)] z-30 -translate-y-1/2 opacity-35 transition-opacity duration-200 hover:opacity-100 focus-within:opacity-100 sm:left-2.5"
    >
      <div
        ref={trackRef}
        className="flex max-h-[min(60vh,calc(100vh-14rem))] flex-col items-start gap-0 overflow-y-auto px-1 py-2 no-scrollbar"
      >
        {turns.map((turn, index) => {
          const tier = getScrubberDashTier(index, activeIndex, hoveredIndex);
          const isCurrent = index === activeIndex;
          return (
            <button
              key={turn.id}
              ref={(el) => {
                buttonRefs.current[index] = el;
              }}
              type="button"
              data-testid="message-navigation-marker"
              data-message-id={turn.id}
              data-message-role={turn.speaker === "You" ? "user" : "assistant"}
              aria-label={`Turn ${turn.turnNumber}: ${turn.promptPreview.slice(0, 120)}`}
              aria-current={isCurrent ? "location" : undefined}
              aria-describedby={
                hoveredTurnId === turn.id ? `message-preview-${turn.id}` : undefined
              }
              onMouseEnter={() => {
                setHoveredTurnId(turn.id);
                updatePopoverPosition(index);
              }}
              onFocus={() => {
                setHoveredTurnId(turn.id);
                updatePopoverPosition(index);
              }}
              onBlur={() => setHoveredTurnId((current) => (current === turn.id ? null : current))}
              onKeyDown={(event) => handleDashKeyDown(event, index)}
              onClick={() => onJumpToMessage(turn.id)}
              className="flex h-4 w-7 shrink-0 cursor-pointer items-center justify-start rounded-sm border-0 bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
            >
              <span
                data-testid="message-navigation-dash"
                aria-hidden="true"
                className={`rounded-full transition-[width,height,background-color] duration-150 ${DASH_TIER_CLASSES[tier]}`}
              />
            </button>
          );
        })}
      </div>

      {hoveredTurn && (
        <div
          id={`message-preview-${hoveredTurn.id}`}
          role="tooltip"
          style={{ top: popoverTop ?? "50%" }}
          className="pointer-events-none absolute left-full z-50 ml-3 w-[min(336px,calc(100vw-5rem))] -translate-y-1/2 rounded-[14px] border-0 bg-[var(--surface-base,#ffffff)] p-3.5 text-left ring-1 ring-[var(--border-weak,rgba(0,0,0,0.10))] shadow-[0_14px_38px_-10px_rgba(0,0,0,0.22),0_4px_12px_-2px_rgba(0,0,0,0.10)] backdrop-blur-md animate-in fade-in duration-100"
        >
          <p
            data-testid="message-preview-text"
            className="line-clamp-3 text-[13.5px] font-[530] leading-[1.45] tracking-[-0.01em] text-[var(--text-strong,#161616)]"
          >
            {hoveredTurn.promptPreview}
          </p>

          {hoveredTurn.replyPreview && (
            <div className="mt-2.5 rounded-[9px] bg-[var(--surface-inset,#f5f5f5)] px-3 py-2">
              <div className="text-[10.5px] font-medium text-neutral-500">Sara</div>
              <p className="mt-0.5 line-clamp-2 text-[12px] font-[430] leading-[1.45] text-neutral-600">
                {hoveredTurn.replyPreview}
              </p>
            </div>
          )}

          <div className="mt-2.5 flex items-center justify-between gap-3 text-[11px] text-neutral-400 tabular-nums">
            <span>
              {hoveredTurn.timestamp ? `${hoveredTurn.timestamp} · ` : ""}
              {hoveredIndex === activeIndex ? "Currently in view" : "Click to jump"}
            </span>
            <CornerDownLeft size={11} aria-hidden="true" className="shrink-0 text-neutral-400" />
          </div>
        </div>
      )}
    </nav>
  );
};
