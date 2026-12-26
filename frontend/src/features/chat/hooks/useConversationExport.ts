import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  buildExportFilename,
  formatConversationAsJson,
  formatConversationAsMarkdown,
  triggerTextDownload,
  type ConversationExportFormat,
} from "../state/conversationExport";
import type { ChatConversation, ChatMessage } from "../components/chatTypes";
import type { StoredConversationInput } from "../state/conversationFork";
import { authenticatedChatFetch } from "../../../app/api/chatApi";

export interface ConversationExportTarget {
  id?: string;
  title: string;
  model?: string;
  checkpoint?: ChatConversation["checkpoint"];
  messages: readonly ChatMessage[];
}

export interface UseConversationExportOptions {
  conversations: ChatConversation[];
  currentMessages: ChatMessage[];
  isTemporaryChat: boolean;
  activeConversation: ChatConversation | null;
  checkpoint: ChatConversation["checkpoint"];
  user: { uid: string } | null;
  currentUserId: string | null;
  selectedModel: ChatConversation["model"];
  activeConversationId: string;
  currentUserIdRef: RefObject<string | null>;
  isDraftConversationId: (id: string) => boolean;
  mapStoredConversationToChatConversation: (
    input: StoredConversationInput,
    selectModel: (model: string) => import("../components/chatTypes").AiModelId
  ) => ChatConversation;
  getSelectableChatModel: (model: string) => import("../components/chatTypes").AiModelId;
}

export interface UseConversationExportResult {
  isHeaderExportMenuOpen: boolean;
  setIsHeaderExportMenuOpen: Dispatch<SetStateAction<boolean>>;
  copiedTranscript: boolean;
  exportActionError: string;
  clearExportActionError: () => void;
  headerExportMenuRef: RefObject<HTMLDivElement | null>;
  copiedTranscriptTimeoutRef: RefObject<number | null>;
  activeExportTarget: ConversationExportTarget;
  handleExportConversation: (id: string, format: ConversationExportFormat) => Promise<void>;
  handleExportActiveChat: (format: ConversationExportFormat) => void;
  handleCopyActiveTranscript: () => Promise<void>;
}

/**
 * Owns conversation export surface state and actions: header export menu
 * open/close + outside click, copy-transcript feedback, and markdown/JSON
 * download orchestration for the active (or temporary) conversation.
 */
export function useConversationExport(
  options: UseConversationExportOptions
): UseConversationExportResult {
  const {
    conversations,
    currentMessages,
    isTemporaryChat,
    activeConversation,
    checkpoint,
    user,
    currentUserId,
    selectedModel,
    activeConversationId,
    currentUserIdRef,
    isDraftConversationId,
    mapStoredConversationToChatConversation,
    getSelectableChatModel,
  } = options;

  const [isHeaderExportMenuOpen, setIsHeaderExportMenuOpen] = useState(false);
  const [copiedTranscript, setCopiedTranscript] = useState(false);
  const [exportActionError, setExportActionError] = useState("");
  const headerExportMenuRef = useRef<HTMLDivElement>(null);
  const copiedTranscriptTimeoutRef = useRef<number | null>(null);

  const activeExportTarget = useMemo<ConversationExportTarget>(
    () =>
      isTemporaryChat
        ? {
            title: "Temporary chat",
            model: selectedModel,
            checkpoint: null,
            messages: currentMessages,
          }
        : {
            id: activeConversation?.id,
            title: activeConversation?.title || "New chat",
            model: activeConversation?.model ?? selectedModel,
            checkpoint,
            messages: currentMessages,
          },
    [activeConversation, checkpoint, currentMessages, isTemporaryChat, selectedModel]
  );

  const resolveExportPayload = useCallback(
    async (id: string): Promise<ConversationExportTarget | null> => {
      const conv = conversations.find((item) => item.id === id) ?? null;
      if (!conv) {
        throw new Error("Could not export this conversation. Please try again.");
      }
      if (user && !isDraftConversationId(id) && conv.messages.length === 0) {
        const requestUserId = currentUserId ?? null;
        const response = await authenticatedChatFetch(
          `/api/conversations/${encodeURIComponent(id)}`,
          {},
          user.uid
        );
        if (!response.ok) {
          throw new Error("Could not export this conversation. Please try again.");
        }
        const detail = (await response.json()) as {
          conversation?: StoredConversationInput;
        };
        if (!detail.conversation) {
          throw new Error("Could not export this conversation. Please try again.");
        }
        if (currentUserIdRef.current !== requestUserId) {
          return null;
        }
        const hydrated = mapStoredConversationToChatConversation(
          detail.conversation,
          getSelectableChatModel
        );
        return {
          id: hydrated.id,
          title: hydrated.title || "New chat",
          model: hydrated.model,
          checkpoint: hydrated.checkpoint ?? null,
          messages: hydrated.messages,
        };
      }
      return {
        id: conv.id,
        title: conv.title || "New chat",
        model: conv.model,
        checkpoint: conv.checkpoint ?? null,
        messages: conv.messages,
      };
    },
    [
      conversations,
      currentUserId,
      user,
      isDraftConversationId,
      mapStoredConversationToChatConversation,
      getSelectableChatModel,
      currentUserIdRef,
    ]
  );

  const exportConversationSnapshot = useCallback(
    (target: ConversationExportTarget, format: ConversationExportFormat) => {
      const filename = buildExportFilename(target.title, format);
      const content =
        format === "markdown"
          ? formatConversationAsMarkdown(target)
          : formatConversationAsJson(target);
      const mimeType =
        format === "markdown" ? "text/markdown;charset=utf-8" : "application/json;charset=utf-8";
      triggerTextDownload(filename, content, mimeType);
    },
    []
  );

  const handleExportConversation = useCallback(
    async (id: string, format: ConversationExportFormat) => {
      setExportActionError("");
      try {
        const payload = await resolveExportPayload(id);
        if (!payload) return;
        exportConversationSnapshot(payload, format);
      } catch {
        setExportActionError("Could not export this conversation. Please try again.");
      }
    },
    [exportConversationSnapshot, resolveExportPayload]
  );

  const handleExportActiveChat = useCallback(
    (format: ConversationExportFormat) => {
      if (currentMessages.length === 0) return;
      setExportActionError("");
      try {
        exportConversationSnapshot(activeExportTarget, format);
      } catch {
        setExportActionError("Could not export this conversation. Please try again.");
      }
    },
    [activeExportTarget, currentMessages.length, exportConversationSnapshot]
  );

  const handleCopyActiveTranscript = useCallback(async () => {
    if (currentMessages.length === 0) return;
    setExportActionError("");
    try {
      const markdown = formatConversationAsMarkdown(activeExportTarget);
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard API unavailable");
      }
      await navigator.clipboard.writeText(markdown);
      setCopiedTranscript(true);
      if (copiedTranscriptTimeoutRef.current !== null) {
        window.clearTimeout(copiedTranscriptTimeoutRef.current);
      }
      copiedTranscriptTimeoutRef.current = window.setTimeout(() => {
        copiedTranscriptTimeoutRef.current = null;
        setCopiedTranscript(false);
      }, 2000);
    } catch {
      setExportActionError("Could not copy this conversation. Please try again.");
    }
  }, [activeExportTarget, currentMessages.length]);

  useEffect(() => {
    setIsHeaderExportMenuOpen(false);
    setCopiedTranscript(false);
    setExportActionError("");
    if (copiedTranscriptTimeoutRef.current !== null) {
      window.clearTimeout(copiedTranscriptTimeoutRef.current);
      copiedTranscriptTimeoutRef.current = null;
    }
  }, [activeConversationId, isTemporaryChat, currentUserId]);

  useEffect(() => {
    if (!isHeaderExportMenuOpen) return;
    const handleOutsideMouseDown = (event: MouseEvent) => {
      if (
        headerExportMenuRef.current &&
        !headerExportMenuRef.current.contains(event.target as Node)
      ) {
        setIsHeaderExportMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsHeaderExportMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutsideMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isHeaderExportMenuOpen]);

  return {
    isHeaderExportMenuOpen,
    setIsHeaderExportMenuOpen,
    copiedTranscript,
    exportActionError,
    clearExportActionError: () => setExportActionError(""),
    headerExportMenuRef,
    copiedTranscriptTimeoutRef,
    activeExportTarget,
    handleExportConversation,
    handleExportActiveChat,
    handleCopyActiveTranscript,
  };
}
