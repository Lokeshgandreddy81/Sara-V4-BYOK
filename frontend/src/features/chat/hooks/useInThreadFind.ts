import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  findMatchesInMessages,
  stepFindMatchIndex,
  type InThreadFindResult,
} from "../state/inThreadFind";
import type { ChatMessage } from "../components/chatTypes";
import type { ChatWorkspaceView } from "../pages/ChatPage/ChatWorkspaceScreens";

export interface UseInThreadFindOptions {
  isOpen: boolean;
  messages: readonly ChatMessage[];
  isTemporaryChat: boolean;
  activeConversationId: string;
  activeView: ChatWorkspaceView;
  setIsHeaderExportMenuOpen: (open: boolean) => void;
  mainRef: RefObject<HTMLDivElement | null>;
}

export interface UseInThreadFindResult {
  isFindOpen: boolean;
  openInThreadFind: () => void;
  closeInThreadFind: () => void;
  findQuery: string;
  setFindQuery: (query: string) => void;
  findActiveIndex: number;
  setFindActiveIndex: (index: number) => void;
  stepFindMatch: (direction: "next" | "prev") => void;
  inThreadFindResult: InThreadFindResult;
  safeFindActiveIndex: number;
  activeFindMessageId: string | null;
  inThreadFindInputRef: RefObject<HTMLInputElement | null>;
  navigationHighlightId: string | null;
  activeMessageMarkerId: string | null;
  setActiveMessageMarkerId: (messageId: string | null) => void;
  jumpToMessage: (
    messageId: string,
    options?: { transientHighlight?: boolean; block?: ScrollLogicalPosition }
  ) => boolean;
}

/**
 * Owns in-thread find state and message-jump navigation for the active chat:
 * open/close, query, match navigation, result resolution, auto-jump, and the
 * Cmd/Ctrl+F and Escape for the find bar.
 */
export function useInThreadFind(options: UseInThreadFindOptions): UseInThreadFindResult {
  const {
    isOpen,
    messages,
    isTemporaryChat,
    activeConversationId,
    activeView,
    setIsHeaderExportMenuOpen,
    mainRef,
  } = options;

  const [isFindOpen, setIsFindOpen] = useState(false);
  const [findQuery, setFindQueryState] = useState("");
  const [findActiveIndex, setFindActiveIndex] = useState(0);
  const inThreadFindInputRef = useRef<HTMLInputElement | null>(null);
  const messageNavigationTimerRef = useRef<number | null>(null);
  const [activeMessageMarkerId, setActiveMessageMarkerId] = useState<string | null>(null);
  const [navigationHighlightId, setNavigationHighlightId] = useState<string | null>(null);

  const openInThreadFind = useCallback(() => {
    if (messages.length === 0) return;
    setIsHeaderExportMenuOpen(false);
    setIsFindOpen(true);
    window.requestAnimationFrame(() => {
      inThreadFindInputRef.current?.focus();
      inThreadFindInputRef.current?.select();
    });
  }, [messages.length, setIsHeaderExportMenuOpen]);

  const closeInThreadFind = useCallback(() => {
    setIsFindOpen(false);
    setFindQueryState("");
    setFindActiveIndex(0);
  }, []);

  const setFindQuery = useCallback((query: string) => {
    setFindQueryState(query);
    setFindActiveIndex(0);
  }, []);

  const inThreadFindResult = useMemo<InThreadFindResult>(
    () =>
      isFindOpen
        ? findMatchesInMessages(messages, findQuery)
        : { matchedMessageIds: new Set<string>(), matches: [], totalOccurrences: 0 },
    [isFindOpen, messages, findQuery]
  );

  const stepFindMatch = useCallback(
    (direction: "next" | "prev") => {
      setFindActiveIndex((currentIndex) =>
        stepFindMatchIndex(currentIndex, inThreadFindResult.matches.length, direction)
      );
    },
    [inThreadFindResult.matches.length]
  );

  const safeFindActiveIndex =
    inThreadFindResult.matches.length > 0
      ? Math.min(Math.max(0, findActiveIndex), inThreadFindResult.matches.length - 1)
      : -1;
  const activeFindMessageId =
    safeFindActiveIndex >= 0
      ? (inThreadFindResult.matches[safeFindActiveIndex]?.messageId ?? null)
      : null;

  const jumpToMessage = useCallback(
    (
      messageId: string,
      options?: { transientHighlight?: boolean; block?: ScrollLogicalPosition }
    ): boolean => {
      const content = mainRef.current?.querySelector<HTMLElement>(
        "[data-testid='chat-message-content']"
      );
      const target = [...(content?.querySelectorAll<HTMLElement>("[data-message-id]") ?? [])].find(
        (element) => element.dataset.messageId === messageId
      );
      if (!target) return false;
      target.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: options?.block ?? "start",
      });
      setActiveMessageMarkerId(messageId);
      if (options?.transientHighlight !== false) {
        setNavigationHighlightId(messageId);
        if (messageNavigationTimerRef.current !== null) {
          window.clearTimeout(messageNavigationTimerRef.current);
        }
        messageNavigationTimerRef.current = window.setTimeout(() => {
          setNavigationHighlightId(null);
          messageNavigationTimerRef.current = null;
        }, 1400);
      }
      return true;
    },
    [mainRef]
  );

  useEffect(() => {
    if (!isFindOpen || !activeFindMessageId) return;
    const frame = window.requestAnimationFrame(() => {
      jumpToMessage(activeFindMessageId, { transientHighlight: false, block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isFindOpen, activeFindMessageId, jumpToMessage]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === "f" &&
        activeView === "chat" &&
        messages.length > 0
      ) {
        e.preventDefault();
        openInThreadFind();
        return;
      }
      if (e.key === "Escape" && isFindOpen) {
        e.preventDefault();
        closeInThreadFind();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, activeView, isFindOpen, messages.length, openInThreadFind, closeInThreadFind]);

  useEffect(
    () => () => {
      if (messageNavigationTimerRef.current !== null) {
        window.clearTimeout(messageNavigationTimerRef.current);
      }
    },
    []
  );

  return {
    isFindOpen,
    openInThreadFind,
    closeInThreadFind,
    findQuery,
    setFindQuery,
    findActiveIndex,
    setFindActiveIndex,
    stepFindMatch,
    inThreadFindResult,
    safeFindActiveIndex,
    activeFindMessageId,
    inThreadFindInputRef,
    navigationHighlightId,
    activeMessageMarkerId,
    setActiveMessageMarkerId,
    jumpToMessage,
  };
}
