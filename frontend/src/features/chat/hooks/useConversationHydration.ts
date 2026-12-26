import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import { authenticatedChatFetch } from "../../../app/api/chatApi";
import type { ConversationSearchHit } from "@charan-interiors/contracts";
import { chatRunStore } from "../state/chatRunStore";
import { chatConversationStore } from "../state/chatConversationStore";
import type { ChatConversation, ChatMessage } from "../components/chatTypes";
import type { StoredConversationInput } from "../state/conversationFork";

export function mergeHydratedMessages(
  serverMessages: ChatMessage[],
  cachedMessages: readonly ChatMessage[]
): ChatMessage[] {
  const unmatched = [...cachedMessages];
  const merged = serverMessages.map((serverMessage) => {
    const matchIndex = unmatched.findIndex(
      (cachedMessage) =>
        cachedMessage.role === serverMessage.role && cachedMessage.content === serverMessage.content
    );
    if (matchIndex < 0) return serverMessage;
    const [cachedMessage] = unmatched.splice(matchIndex, 1);
    return { ...cachedMessage, ...serverMessage, id: serverMessage.id };
  });
  return [...merged, ...unmatched];
}

interface UseConversationHydrationOptions {
  currentUserId: string | null;
  currentUserIdRef: RefObject<string | null>;
  sidebarSearchQuery: string;
  isDraftConversationId: (id: string) => boolean;
  mapStoredConversationToChatConversation: (
    input: StoredConversationInput,
    selectModel: (model: string) => import("../components/chatTypes").AiModelId
  ) => ChatConversation;
  getSelectableChatModel: (model: string) => import("../components/chatTypes").AiModelId;
  setConversations: typeof chatConversationStore.setConversations;
  activeConversationId?: string;
  setActiveConversationId: (id: string) => void;
  setSelectedModel: (model: import("../components/chatTypes").AiModelId) => void;
}

export interface UseConversationHydrationResult {
  loadedConversationsUserId: string | null;
  conversationsReady: boolean;
  /** True until the saved chat list request has finished (loaded, refused or failed). */
  conversationListLoading: boolean;
  conversationListFailed: boolean;
  /** The open chat has messages that couldn't be loaded. */
  activeConversationFailed: boolean;
  retryLoadingConversations: () => void;
  remoteSearchResults: ConversationSearchHit[];
  isSearchingRemote: boolean;
  pendingSearchJump: { conversationId: string; messageId: string } | null;
  setPendingSearchJump: Dispatch<
    SetStateAction<{ conversationId: string; messageId: string } | null>
  >;
}

export function useConversationHydration(
  options: UseConversationHydrationOptions
): UseConversationHydrationResult {
  const {
    currentUserId,
    currentUserIdRef,
    sidebarSearchQuery,
    isDraftConversationId,
    mapStoredConversationToChatConversation,
    getSelectableChatModel,
    setConversations,
    activeConversationId,
    setActiveConversationId,
    setSelectedModel,
  } = options;

  const [loadedConversationsUserId, setLoadedConversationsUserId] = useState<string | null>(null);
  const [settledConversationListUserId, setSettledConversationListUserId] = useState<string | null>(
    null
  );
  const [failedListUserId, setFailedListUserId] = useState<string | null>(null);
  const [failedConversationId, setFailedConversationId] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const retryLoadingConversations = useCallback(() => setLoadAttempt((attempt) => attempt + 1), []);
  const [remoteSearchResults, setRemoteSearchResults] = useState<ConversationSearchHit[]>([]);
  const [isSearchingRemote, setIsSearchingRemote] = useState(false);
  const [pendingSearchJump, setPendingSearchJump] = useState<{
    conversationId: string;
    messageId: string;
  } | null>(null);
  const hydratedConversationIdsRef = useRef<Set<string>>(new Set());

  // Load conversation list + active conversation details on identity change
  useEffect(() => {
    setLoadedConversationsUserId(null);
    hydratedConversationIdsRef.current.clear();
    if (!currentUserId) {
      setLoadedConversationsUserId(null);
      return;
    }
    const userId = currentUserId;
    let cancelled = false;
    setLoadedConversationsUserId(userId);
    void (async () => {
      try {
        const response = await authenticatedChatFetch("/api/conversations", {}, userId);
        if (!response.ok) throw new Error(`Chats could not be loaded: HTTP ${response.status}`);
        const data = (await response.json()) as {
          conversations: Array<{
            id: string;
            title: string;
            model: string;
            isPinned: boolean;
            isArchived: boolean;
            updatedAt: number;
          }>;
        };
        const cached = chatConversationStore.getSnapshot();
        const targetActiveId = data.conversations.some(
          (conversation) => conversation.id === cached.activeConversationId
        )
          ? cached.activeConversationId
          : data.conversations[0]?.id || "";

        let activeDetail: ChatConversation | null = null;
        if (targetActiveId && !isDraftConversationId(targetActiveId)) {
          const summary = data.conversations.find((c) => c.id === targetActiveId);
          if (summary) {
            try {
              const detailResponse = await authenticatedChatFetch(
                `/api/conversations/${encodeURIComponent(targetActiveId)}`,
                {},
                userId
              );
              if (detailResponse.ok) {
                const detail = (await detailResponse.json()) as {
                  conversation: Partial<StoredConversationInput> &
                    Pick<StoredConversationInput, "checkpoint" | "messages">;
                };
                activeDetail = mapStoredConversationToChatConversation(
                  { ...summary, ...detail.conversation },
                  getSelectableChatModel
                );
                hydratedConversationIdsRef.current.add(targetActiveId);
              }
            } catch {
              /* fall back to summary below */
            }
          }
        }

        const loaded = data.conversations.map((summary) =>
          activeDetail && summary.id === activeDetail.id
            ? activeDetail
            : mapStoredConversationToChatConversation(summary, getSelectableChatModel)
        );
        if (!cancelled) {
          const cached = chatConversationStore.getSnapshot();
          const loadedIds = new Set(loaded.map((conversation) => conversation.id));
          const merged = loaded.map((conversation) => {
            const cachedConversation = cached.conversations.find(
              (item) => item.id === conversation.id
            );
            if (!cachedConversation) return conversation;
            const run = chatRunStore.getRun(conversation.id);
            return {
              ...cachedConversation,
              ...conversation,
              messages:
                run && !run.streamSettled
                  ? [...cachedConversation.messages]
                  : mergeHydratedMessages(conversation.messages, cachedConversation.messages),
            };
          });
          const retainedLocal = cached.conversations.filter((conversation) => {
            if (loadedIds.has(conversation.id)) return false;
            const run = chatRunStore.getRun(conversation.id);
            return (
              isDraftConversationId(conversation.id) ||
              Boolean(run && (!run.streamSettled || run.queuedMessages.length > 0))
            );
          });
          const nextConversations = [...merged, ...retainedLocal];
          setConversations(nextConversations);
          const preservedActiveId = nextConversations.some(
            (conversation) => conversation.id === cached.activeConversationId
          )
            ? cached.activeConversationId
            : nextConversations[0]?.id || "";
          if (preservedActiveId !== cached.activeConversationId) {
            setActiveConversationId(preservedActiveId);
          }
          const selectedConversation = nextConversations.find(
            (conversation) => conversation.id === preservedActiveId
          );
          if (selectedConversation?.model) {
            setSelectedModel(getSelectableChatModel(selectedConversation.model));
          }
          setFailedListUserId(null);
        }
      } catch {
        // New chats still work.
        if (!cancelled) setFailedListUserId(userId);
      } finally {
        if (!cancelled) setSettledConversationListUserId(userId);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    currentUserId,
    getSelectableChatModel,
    isDraftConversationId,
    loadAttempt,
    mapStoredConversationToChatConversation,
    setActiveConversationId,
    setConversations,
    setSelectedModel,
  ]);

  // Lazy-hydrate active conversation when user switches to an unhydrated conversation
  useEffect(() => {
    if (!currentUserId || !activeConversationId || isDraftConversationId(activeConversationId)) {
      return;
    }
    if (hydratedConversationIdsRef.current.has(activeConversationId)) {
      return;
    }
    const userId = currentUserId;
    const convId = activeConversationId;
    let cancelled = false;
    void (async () => {
      try {
        const detailResponse = await authenticatedChatFetch(
          `/api/conversations/${encodeURIComponent(convId)}`,
          {},
          userId
        );
        if (cancelled) return;
        if (!detailResponse.ok) throw new Error(`HTTP ${detailResponse.status}`);
        const detail = (await detailResponse.json()) as {
          conversation: Partial<StoredConversationInput> &
            Pick<StoredConversationInput, "checkpoint" | "messages">;
        };
        hydratedConversationIdsRef.current.add(convId);
        if (cancelled) return;
        setFailedConversationId(null);
        setConversations((prev) =>
          prev.map((item) => {
            if (item.id !== convId) return item;
            const mapped = mapStoredConversationToChatConversation(
              {
                id: item.id,
                title: item.title,
                model: item.model || "",
                isPinned: item.isPinned,
                isArchived: item.isArchived,
                ...detail.conversation,
              },
              getSelectableChatModel
            );
            const run = chatRunStore.getRun(convId);
            return {
              ...item,
              ...mapped,
              messages:
                run && !run.streamSettled
                  ? [...item.messages]
                  : mergeHydratedMessages(mapped.messages, item.messages),
            };
          })
        );
      } catch {
        if (!cancelled) setFailedConversationId(convId);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    activeConversationId,
    currentUserId,
    getSelectableChatModel,
    isDraftConversationId,
    loadAttempt,
    mapStoredConversationToChatConversation,
    setConversations,
  ]);

  // Remote sidebar search
  useEffect(() => {
    const trimmed = sidebarSearchQuery.trim();
    if (!trimmed || !currentUserId) {
      setRemoteSearchResults((prev) => (prev.length === 0 ? prev : []));
      setIsSearchingRemote(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const isActiveRequest = () =>
      !cancelled && !controller.signal.aborted && currentUserIdRef.current === currentUserId;
    setRemoteSearchResults((prev) => (prev.length === 0 ? prev : []));
    setIsSearchingRemote(true);

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const response = await authenticatedChatFetch(
            `/api/conversations/search?q=${encodeURIComponent(trimmed)}&limit=25`,
            { signal: controller.signal },
            currentUserId
          );
          if (!response.ok) {
            if (isActiveRequest()) {
              setRemoteSearchResults((prev) => (prev.length === 0 ? prev : []));
            }
            return;
          }
          const data = (await response.json()) as { results?: ConversationSearchHit[] };
          if (isActiveRequest()) {
            setRemoteSearchResults(Array.isArray(data.results) ? data.results : []);
          }
        } catch {
          if (isActiveRequest()) {
            setRemoteSearchResults((prev) => (prev.length === 0 ? prev : []));
          }
        } finally {
          if (isActiveRequest()) {
            setIsSearchingRemote(false);
          }
        }
      })();
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [sidebarSearchQuery, currentUserId, currentUserIdRef]);

  return {
    loadedConversationsUserId,
    conversationsReady: loadedConversationsUserId === currentUserId,
    conversationListLoading:
      Boolean(currentUserId) && settledConversationListUserId !== currentUserId,
    conversationListFailed: Boolean(currentUserId) && failedListUserId === currentUserId,
    activeConversationFailed:
      Boolean(activeConversationId) && failedConversationId === activeConversationId,
    retryLoadingConversations,
    remoteSearchResults,
    isSearchingRemote,
    pendingSearchJump,
    setPendingSearchJump,
  };
}

export function usePendingSearchJump(options: {
  pendingSearchJump: { conversationId: string; messageId: string } | null;
  setPendingSearchJump: Dispatch<
    SetStateAction<{ conversationId: string; messageId: string } | null>
  >;
  activeView: string;
  isTemporaryChat: boolean;
  activeConversationId: string;
  currentMessages: readonly ChatMessage[];
  jumpToMessage: (
    messageId: string,
    options?: { transientHighlight?: boolean; block?: ScrollLogicalPosition }
  ) => boolean;
}): void {
  const {
    pendingSearchJump,
    setPendingSearchJump,
    activeView,
    isTemporaryChat,
    activeConversationId,
    currentMessages,
    jumpToMessage,
  } = options;

  // Resolve pending cross-conversation search jump
  useEffect(() => {
    if (!pendingSearchJump) return;
    if (
      activeView !== "chat" ||
      isTemporaryChat ||
      activeConversationId !== pendingSearchJump.conversationId
    ) {
      return;
    }
    if (!currentMessages.some((message) => message.id === pendingSearchJump.messageId)) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      if (jumpToMessage(pendingSearchJump.messageId)) {
        setPendingSearchJump(null);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    pendingSearchJump,
    setPendingSearchJump,
    activeView,
    isTemporaryChat,
    activeConversationId,
    currentMessages,
    jumpToMessage,
  ]);
}
