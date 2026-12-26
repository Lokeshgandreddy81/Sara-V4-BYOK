import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  ChevronsLeft,
  ChevronsRight,
  Layers,
  LoaderCircle,
} from "lucide-react";
import {
  getChatModels,
  getModelMeta,
  PROVIDER_CATALOG,
  type ProviderId,
} from "@charan-interiors/contracts";
import { authenticatedChatFetch } from "../../../app/api/chatApi";
import {
  chatAttachmentsForContext,
  chatImageAttachments,
  type ChatAttachmentFile,
} from "../../../app/files/chatAttachments";
import { rememberText, textThatFits } from "../../../app/files/attachedFiles";
import { base64ToBlob, uploadBlobForProcessing } from "../../../app/files/storageUploads";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import {
  ChatInput,
  ChatMessages,
  notifyFlashcardsUpdated,
  type AiModelId,
  type ChatMessage,
  type EffortLevel,
} from "../../chat";
import {
  confirmUnredactedImages,
  getKeyForModel,
  getProviderChatRequestConfig,
  UNREDACTED_IMAGES_DECLINED_MESSAGE,
  useModelCatalog,
  useProviderKeys,
} from "../../customize/publicApi";
import {
  boundChapterRequestId,
  prepareChapterEvidence,
  retrieveChapterPassages,
} from "../services/chapterRetrieval";
import {
  indexChapterDocumentFromPdf,
  normalizeChapterDocumentId,
} from "../services/chapterIndexClient";
import {
  extractChapterSource,
  renderChapterPageImages,
  type ChapterSource,
} from "../services/chapterSource";
import { commitForCurrentUser } from "../services/chapterChatIdentity";
import { ChapterChatSources } from "./ChapterChatSources";
import { ChapterChatThreadMenu } from "./ChapterChatThreadMenu";
import { ChapterFlashcardDraftSheet } from "./ChapterFlashcardDraftSheet";
import {
  activeChapterChatThread,
  addChapterChatThread,
  chapterChatThreadsForStorage,
  createChapterChatThreadCollection,
  deleteChapterChatThread,
  renameChapterChatThread,
  restoreChapterChatThreadCollection,
  selectChapterChatThread,
  updateChapterChatThreadMessages,
  type ChapterChatFinding,
  type ChapterChatMessage,
  type ChapterChatThreadCollection,
} from "../services/chapterChatThreads";

export type { ChapterChatMessage } from "../services/chapterChatThreads";

export type ChapterChatScope = "chapter" | "document";

interface ChapterChatHistoryTarget {
  slot: string;
  threadId: string;
  scope: ChapterChatScope;
  fallbackCollection: ChapterChatThreadCollection;
}

interface ChapterChatPanelProps {
  pdfUrl: string | undefined;
  documentId: string;
  documentStorageId: string;
  sourceChapters: Array<{ title: string; startPage: number; endPage: number }>;
  chapterId: string;
  segmentId?: string;
  title: string;
  startPage: number;
  endPage: number;
  documentTotalPages?: number;
  documentTitle?: string;
  history: ChapterChatMessage[];
  onHistoryChange: (history: ChapterChatMessage[]) => void;
  documentHistory?: ChapterChatMessage[];
  onDocumentHistoryChange?: (history: ChapterChatMessage[]) => void;
  isExpandedWidth?: boolean;
  onToggleExpandWidth?: () => void;
  onOpenProviders: () => void;
  onOpenCitation: (pageNumber: number) => void;
  footerToggle?: React.ReactNode;
  preferredModel?: string | undefined;
  onStudyFlashcards?: ((prompt: string) => void) | undefined;
}

/** What `ChapterChatRequestSchema` takes. */
const MAX_ATTACHED_TEXT_BYTES = 120_000;
const MAX_ATTACHED_TEXTS = 20;

const DEFAULT_MODEL = "openrouter-nemotron-3.5-lightning-free";
const CHAPTER_MODEL_STORAGE_PREFIX = "sara:chapter-chat-model:v1:";
const resolvedCloudIndexModeCache = new Map<string, "hybrid" | "lexical">();

function resolveConnectedChapterModel(hasKey?: (provider: ProviderId) => boolean): AiModelId {
  if (hasKey) {
    const connected = getChatModels().find((m) => m.isChatModel && hasKey(m.provider));
    if (connected) return connected.id;
  }
  return DEFAULT_MODEL;
}

function readSavedChapterModel(
  userId: string | null,
  hasKey?: (provider: ProviderId) => boolean
): AiModelId {
  if (typeof window === "undefined") return resolveConnectedChapterModel(hasKey);
  try {
    const stored = window.localStorage.getItem(
      `${CHAPTER_MODEL_STORAGE_PREFIX}${userId ?? "guest"}`
    );
    if (
      stored &&
      stored !== "openrouter-nemotron-3-ultra-free" &&
      getModelMeta(stored as AiModelId)?.id
    ) {
      const meta = getModelMeta(stored as AiModelId);
      if (!hasKey || hasKey(meta.provider) || meta.provider === "custom") {
        return stored as AiModelId;
      }
    }
  } catch {
    // Ignore storage access errors in restricted browsing contexts.
  }
  return resolveConnectedChapterModel(hasKey);
}

type ChapterChatPhase = "searching" | "thinking" | "responding";

const CHAPTER_STARTER_PROMPTS = [
  {
    label: "Summarize key ideas",
    detail: "Get a concise overview of this chapter.",
    prompt: "Summarize the chapter’s key ideas",
  },
  {
    label: "Explain a key idea",
    detail: "Break down a concept from the text.",
    prompt: "Explain a key idea from the chapter",
  },
  {
    label: "What should I remember?",
    detail: "Review the most important takeaways.",
    prompt: "What should I remember?",
  },
  {
    label: "Quiz & flashcards",
    detail: "Create active-recall Q&A cards with page citations.",
    prompt:
      "Create 5 active-recall flashcards (Question / Answer) plus 2 quick test questions from this chapter, citing the exact page number for every card.",
  },
] as const;

const DOCUMENT_STARTER_PROMPTS = [
  {
    label: "Document overview",
    detail: "High-level summary across all chapters.",
    prompt: "Provide an executive summary of the entire document across all chapters",
  },
  {
    label: "Where are key topics?",
    detail: "Locate main findings and conclusions.",
    prompt: "Where in the document are the main conclusions and key findings discussed?",
  },
  {
    label: "Synthesize key themes",
    detail: "Connect ideas across different sections.",
    prompt: "What are the core themes running through this entire document?",
  },
] as const;

interface ChapterChatStreamResult {
  answer: string;
  abstained: boolean;
  citations?: Array<{
    id: string;
    pageNumber?: number;
    sourceName?: string;
    excerpt?: string;
  }>;
  findings?: ChapterChatFinding[];
  knowledgeMap?: ChapterChatMessage["knowledgeMap"];
  answerReview?: ChapterChatMessage["answerReview"];
  status?: "generation-error";
  error?: string;
}

async function consumeChapterChatStream(
  response: Response,
  onPhase: (phase: ChapterChatPhase) => void,
  onDelta?: (partialAnswer: string) => void
): Promise<ChapterChatStreamResult> {
  if (!response.body) throw new Error("The chapter chat did not return a response stream.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let result: ChapterChatStreamResult | null = null;
  let streamError: string | null = null;
  const handleEvent = (event: string) => {
    const name = event.match(/^event:\s*(.+)$/m)?.[1]?.trim();
    const rawData = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("\n");
    if (!rawData) return;
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(rawData) as Record<string, unknown>;
    } catch {
      return;
    }
    if (name === "phase" && (data.phase === "thinking" || data.phase === "responding")) {
      onPhase(data.phase);
    } else if (name === "delta" && typeof data.answer === "string") {
      onDelta?.(data.answer);
    } else if (name === "done") {
      result = data as unknown as ChapterChatStreamResult;
    } else if (name === "error") {
      streamError = typeof data.error === "string" ? data.error : "Chapter chat failed.";
    }
  };

  let completed = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const events = pending.split(/\r?\n\r?\n/);
      pending = events.pop() || "";
      for (const event of events) handleEvent(event);
      if (done) {
        completed = true;
        if (pending.trim()) handleEvent(pending);
        break;
      }
    }
  } finally {
    if (!completed) {
      await reader.cancel().catch(() => undefined);
    }
    reader.releaseLock();
  }
  if (streamError) throw new Error(streamError);
  if (!result) throw new Error("The chapter chat ended before returning an answer.");
  return result;
}

export const ChapterChatPanel: React.FC<ChapterChatPanelProps> = ({
  pdfUrl,
  documentId,
  documentStorageId,
  sourceChapters,
  chapterId,
  segmentId,
  title,
  startPage,
  endPage,
  documentTotalPages,
  documentTitle,
  history,
  onHistoryChange,
  documentHistory,
  onDocumentHistoryChange,
  isExpandedWidth = false,
  onToggleExpandWidth,
  onOpenProviders,
  onOpenCitation,
  footerToggle,
  preferredModel,
  onStudyFlashcards,
}) => {
  const { user } = useChatAuth();
  const userId = user?.uid ?? null;
  const { hasKey } = useProviderKeys();
  const [scope, setScope] = useState<ChapterChatScope>("chapter");
  const validPreferredModel =
    preferredModel && getModelMeta(preferredModel as AiModelId)?.id
      ? (preferredModel as AiModelId)
      : null;
  const [selectedModel, setSelectedModel] = useState<AiModelId>(
    () => validPreferredModel ?? readSavedChapterModel(userId, hasKey)
  );
  const [selectedEffort, setSelectedEffort] = useState<EffortLevel>("Medium");
  const [composerDraftPrompt, setComposerDraftPrompt] = useState("");
  const [composerDraftNonce, setComposerDraftNonce] = useState(0);
  const [composerQuotes, setComposerQuotes] = useState<
    Array<{ id: string; text: string; note?: string }>
  >([]);
  const [revertUndoByThread, setRevertUndoByThread] = useState<
    Record<string, Array<{ messages: ChapterChatMessage[]; prompt: string }>>
  >({});
  useEffect(() => {
    setSelectedModel(validPreferredModel ?? readSavedChapterModel(userId, hasKey));
  }, [hasKey, userId, validPreferredModel]);
  useModelCatalog(selectedModel.includes("/"));
  const supportsVision = getModelMeta(selectedModel).inputModalities?.includes("image") === true;
  const [source, setSource] = useState<ChapterSource | null>(null);
  const [sourceError, setSourceError] = useState("");
  const [attachmentError, setAttachmentError] = useState("");
  const [isExtracting, setIsExtracting] = useState(false);
  const [cloudIndexState, setCloudIndexState] = useState<
    "idle" | "indexing" | "hybrid" | "lexical" | "error"
  >("idle");
  const [cloudIndexRetryNonce, setCloudIndexRetryNonce] = useState(0);
  const [activeDraftMessageId, setActiveDraftMessageId] = useState<string | null>(null);
  const indexedDocumentKeyRef = useRef<string>("");
  const safeCloudDocumentId = normalizeChapterDocumentId(documentStorageId);
  const [isSending, setIsSending] = useState(false);
  const [streamingAnswer, setStreamingAnswer] = useState("");
  const [chatPhase, setChatPhase] = useState<ChapterChatPhase>("searching");
  const [thinkingElapsedSeconds, setThinkingElapsedSeconds] = useState(0);
  const activeRequestControllerRef = React.useRef<AbortController | null>(null);
  const userStoppedRequestRef = React.useRef(false);
  const generationStartedAtRef = React.useRef<number | null>(null);
  const isMountedRef = React.useRef(true);
  const currentUserIdRef = useRef(userId);
  currentUserIdRef.current = userId;
  const previousUserIdRef = useRef(userId);
  const [historyUserId, setHistoryUserId] = useState(userId);
  const [loadedHistoryStorageKey, setLoadedHistoryStorageKey] = useState("");
  const [threadCollections, setThreadCollections] = useState<
    Record<string, ChapterChatThreadCollection>
  >({});
  const historyCallbacksRef = useRef({ onHistoryChange, onDocumentHistoryChange });
  historyCallbacksRef.current = { onHistoryChange, onDocumentHistoryChange };
  const historiesRef = useRef({ history, documentHistory });
  historiesRef.current = { history, documentHistory };

  const isDocumentScope = scope === "document";
  const activeStartPage = isDocumentScope ? 1 : startPage;
  const activeEndPage = isDocumentScope ? (documentTotalPages ?? endPage) : endPage;
  const activeTitle = isDocumentScope
    ? documentTitle
      ? `${documentTitle} (All Chapters)`
      : "Entire Document"
    : title;
  const activeChapterId = isDocumentScope ? `${documentId}:all-chapters` : chapterId;

  const currentHistory = isDocumentScope ? (documentHistory ?? []) : history;
  const currentOnHistoryChange = isDocumentScope
    ? (onDocumentHistoryChange ?? onHistoryChange)
    : onHistoryChange;

  const chapterHistorySlot = segmentId
    ? `segment:${segmentId}`
    : `chapter:${startPage}-${endPage}:${chapterId}`;
  const legacyRangeSlot = `chapter:${startPage}-${endPage}`;
  const historyStorageKey = documentStorageId
    ? `sara:chapter-chat:v1:${encodeURIComponent(userId ?? "guest")}:${documentStorageId}`
    : "";
  const loadedDocStorageKeyRef = useRef(historyStorageKey);
  const cloudSyncHydratedKeyRef = useRef("");
  const lastCloudSyncPayloadRef = useRef("");
  const historyStorageReady =
    Boolean(historyStorageKey) && loadedHistoryStorageKey === historyStorageKey;
  const activeThreadSlot = isDocumentScope ? "all-chapters" : chapterHistorySlot;
  const activeThreadCollection = threadCollections[activeThreadSlot];
  const activeThread = activeThreadCollection
    ? activeChapterChatThread(activeThreadCollection)
    : undefined;
  const activeThreadLocationRef = useRef({
    slot: activeThreadSlot,
    threadId: activeThread?.id,
    scope,
  });
  activeThreadLocationRef.current = {
    slot: activeThreadSlot,
    threadId: activeThread?.id,
    scope,
  };
  const visibleHistory =
    historyUserId === userId
      ? historyStorageReady && activeThread
        ? activeThread.messages
        : currentHistory
      : [];
  const userTurnCount = visibleHistory.filter((message) => message.role === "user").length;
  const chatAmbientState =
    isSending && userTurnCount <= 1
      ? chatPhase === "responding"
        ? "streaming"
        : "thinking"
      : visibleHistory.length === 0
        ? "idle"
        : userTurnCount === 1
          ? "settled"
          : "neutral";

  const publishHistory = (
    requestUserId: string | null,
    nextHistory: ChapterChatMessage[],
    target?: ChapterChatHistoryTarget
  ) => {
    if (historyUserId !== requestUserId) return false;
    return commitForCurrentUser(requestUserId, currentUserIdRef.current, () => {
      const slot = target?.slot ?? activeThreadSlot;
      const collection =
        threadCollections[slot] ??
        target?.fallbackCollection ??
        createChapterChatThreadCollection(currentHistory);
      const threadId = target?.threadId ?? collection.activeThreadId;
      if (!collection.threads.some((thread) => thread.id === threadId)) return;
      setThreadCollections((current) => {
        const currentCollection = current[slot] ?? collection;
        if (!currentCollection.threads.some((thread) => thread.id === threadId)) return current;
        return {
          ...current,
          [slot]: updateChapterChatThreadMessages(currentCollection, threadId, nextHistory),
        };
      });
      if (!target) {
        currentOnHistoryChange(nextHistory);
      } else if (
        activeThreadLocationRef.current.slot === target.slot &&
        activeThreadLocationRef.current.threadId === target.threadId
      ) {
        const callbacks = historyCallbacksRef.current;
        const updateHistory =
          target.scope === "document"
            ? (callbacks.onDocumentHistoryChange ?? callbacks.onHistoryChange)
            : callbacks.onHistoryChange;
        updateHistory(nextHistory);
      }
    });
  };

  const collectionForSlot = (slot: string) =>
    threadCollections[slot] ??
    createChapterChatThreadCollection(slot === "all-chapters" ? (documentHistory ?? []) : history);

  const setThreadCollection = (
    slot: string,
    update: (collection: ChapterChatThreadCollection) => ChapterChatThreadCollection
  ) => {
    setThreadCollections((current) => ({
      ...current,
      [slot]: update(current[slot] ?? collectionForSlot(slot)),
    }));
  };

  const publishSelectedThread = (
    nextScope: ChapterChatScope,
    collection: ChapterChatThreadCollection
  ) => {
    const thread = activeChapterChatThread(collection);
    if (!thread) return;
    if (nextScope === "document") {
      historyCallbacksRef.current.onDocumentHistoryChange?.(thread.messages);
    } else {
      historyCallbacksRef.current.onHistoryChange(thread.messages);
    }
  };

  const handleSelectScope = (nextScope: ChapterChatScope) => {
    setScope(nextScope);
    const slot = nextScope === "document" ? "all-chapters" : chapterHistorySlot;
    publishSelectedThread(nextScope, collectionForSlot(slot));
  };

  const handleNewThread = () => {
    const nextCollection = addChapterChatThread(collectionForSlot(activeThreadSlot));
    setThreadCollection(activeThreadSlot, () => nextCollection);
    publishSelectedThread(scope, nextCollection);
  };

  const handleSelectThread = (threadId: string) => {
    const nextCollection = selectChapterChatThread(collectionForSlot(activeThreadSlot), threadId);
    setThreadCollection(activeThreadSlot, () => nextCollection);
    publishSelectedThread(scope, nextCollection);
  };

  const handleRenameThread = (threadId: string, threadTitle: string) => {
    const nextCollection = renameChapterChatThread(
      collectionForSlot(activeThreadSlot),
      threadId,
      threadTitle
    );
    setThreadCollection(activeThreadSlot, () => nextCollection);
  };

  const handleDeleteThread = (threadId: string) => {
    const currentCollection = collectionForSlot(activeThreadSlot);
    const nextCollection = deleteChapterChatThread(currentCollection, threadId);
    setThreadCollection(activeThreadSlot, () => nextCollection);
    if (currentCollection.activeThreadId === threadId) {
      publishSelectedThread(scope, nextCollection);
    }
  };

  const sourceKey = `${activeChapterId}:${activeStartPage}:${activeEndPage}`;
  const requestChapterId = boundChapterRequestId(sourceKey, 160);
  const requestDocumentId = boundChapterRequestId(documentId, 160);
  const pageRange =
    activeStartPage === activeEndPage
      ? `page ${activeStartPage}`
      : `pages ${activeStartPage}–${activeEndPage}`;
  const pageContextLabel =
    activeStartPage === activeEndPage
      ? `p. ${activeStartPage}`
      : `pp. ${activeStartPage}–${activeEndPage}`;
  const thinkingStageLabel =
    chatPhase === "searching"
      ? "Finding passages"
      : chatPhase === "responding"
        ? "Writing answer"
        : "Thinking";
  const thinkingTimeLabel = `${Math.floor(thinkingElapsedSeconds / 60)}:${String(
    thinkingElapsedSeconds % 60
  ).padStart(2, "0")}`;

  useEffect(() => {
    setLoadedHistoryStorageKey("");
    const storageKeyChanged = loadedDocStorageKeyRef.current !== historyStorageKey;
    loadedDocStorageKeyRef.current = historyStorageKey;
    if (!historyStorageKey) {
      if (storageKeyChanged) setThreadCollections({});
      return;
    }
    try {
      const raw = window.localStorage.getItem(historyStorageKey);
      const saved = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      const chapterSaved = saved[chapterHistorySlot] ?? saved[legacyRangeSlot];
      const chapterCollection = restoreChapterChatThreadCollection(
        chapterSaved,
        historyUserId === userId ? historiesRef.current.history : []
      );
      const documentCollection = restoreChapterChatThreadCollection(
        saved["all-chapters"],
        historyUserId === userId ? (historiesRef.current.documentHistory ?? []) : []
      );
      setThreadCollections((current) => {
        const base = storageKeyChanged ? {} : current;
        return {
          ...base,
          [chapterHistorySlot]: base[chapterHistorySlot] ?? chapterCollection,
          "all-chapters": base["all-chapters"] ?? documentCollection,
        };
      });
      historyCallbacksRef.current.onHistoryChange(
        activeChapterChatThread(chapterCollection)?.messages ?? []
      );
      historyCallbacksRef.current.onDocumentHistoryChange?.(
        activeChapterChatThread(documentCollection)?.messages ?? []
      );
    } catch {
      // Ignore unavailable storage or a malformed saved history; keep in-memory threads for this document.
      if (storageKeyChanged) setThreadCollections({});
    }
    setLoadedHistoryStorageKey(historyStorageKey);
  }, [historyStorageKey, chapterHistorySlot, legacyRangeSlot, historyUserId, userId]);

  useEffect(() => {
    if (!historyStorageReady || !historyStorageKey) return;
    try {
      const saved = JSON.parse(window.localStorage.getItem(historyStorageKey) || "{}") as Record<
        string,
        unknown
      >;
      const serialized = Object.fromEntries(
        Object.entries(threadCollections).map(([slot, collection]) => [
          slot,
          chapterChatThreadsForStorage(collection),
        ])
      );
      const merged = { ...saved, ...serialized };
      window.localStorage.setItem(historyStorageKey, JSON.stringify(merged));

      // Debounced non-blocking cloud sync so Chapter Chat threads follow the user across devices.
      if (!userId || !safeCloudDocumentId) return;
      const syncKey = `${userId}:${safeCloudDocumentId}`;
      if (cloudSyncHydratedKeyRef.current !== syncKey) return;
      const hasMessages = Object.values(threadCollections).some((collection) =>
        collection.threads.some((thread) => thread.messages.length > 0)
      );
      if (!hasMessages) return;
      const payloadJson = JSON.stringify({ threads: merged });
      if (payloadJson === lastCloudSyncPayloadRef.current) return;
      const timer = window.setTimeout(() => {
        lastCloudSyncPayloadRef.current = payloadJson;
        void authenticatedChatFetch(
          `/api/chat/chapter/threads/${encodeURIComponent(safeCloudDocumentId)}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: payloadJson,
          },
          userId
        ).catch(() => {
          // Non-blocking: localStorage keeps the authoritative copy when offline.
        });
      }, 750);
      return () => window.clearTimeout(timer);
    } catch {
      // A full or disabled storage quota must not interrupt chapter chat.
    }
  }, [historyStorageReady, historyStorageKey, threadCollections, userId, safeCloudDocumentId]);

  // Hydrate Chapter Chat threads from Postgres on mount when local storage is missing slots.
  useEffect(() => {
    if (!historyStorageReady || !historyStorageKey || !userId || !safeCloudDocumentId) return;
    const syncKey = `${userId}:${safeCloudDocumentId}`;
    if (cloudSyncHydratedKeyRef.current === syncKey) return;
    const controller = new AbortController();
    let cancelled = false;

    void authenticatedChatFetch(
      `/api/chat/chapter/threads/${encodeURIComponent(safeCloudDocumentId)}`,
      { method: "GET", signal: controller.signal },
      userId
    )
      .then(async (response) => {
        if (!response.ok || cancelled) return;
        const data = (await response.json()) as {
          threads?: Record<string, unknown> | null;
        };
        if (cancelled) return;
        const remote = data.threads;
        if (!remote || typeof remote !== "object" || Array.isArray(remote)) return;
        const localRaw = window.localStorage.getItem(historyStorageKey);
        const localSaved = localRaw ? (JSON.parse(localRaw) as Record<string, unknown>) : {};
        const mergedRemoteFirst: Record<string, unknown> = { ...remote };
        let adoptedRemoteSlot = false;
        for (const slot of Object.keys(remote)) {
          const localValue = localSaved[slot];
          const localCollection = localValue
            ? restoreChapterChatThreadCollection(localValue, [])
            : null;
          const localHasMessages = Boolean(
            localCollection?.threads.some((t) => t.messages.length > 0)
          );
          if (!localHasMessages) {
            adoptedRemoteSlot = true;
          } else {
            mergedRemoteFirst[slot] = localValue;
          }
        }
        if (!adoptedRemoteSlot) return;
        window.localStorage.setItem(historyStorageKey, JSON.stringify(mergedRemoteFirst));
        const chapterSaved =
          mergedRemoteFirst[chapterHistorySlot] ?? mergedRemoteFirst[legacyRangeSlot];
        const chapterCollection = restoreChapterChatThreadCollection(chapterSaved, []);
        const documentCollection = restoreChapterChatThreadCollection(
          mergedRemoteFirst["all-chapters"],
          []
        );
        setThreadCollections((current) => ({
          ...current,
          [chapterHistorySlot]: chapterCollection,
          "all-chapters": documentCollection,
        }));
        historyCallbacksRef.current.onHistoryChange(
          activeChapterChatThread(chapterCollection)?.messages ?? []
        );
        historyCallbacksRef.current.onDocumentHistoryChange?.(
          activeChapterChatThread(documentCollection)?.messages ?? []
        );
      })
      .catch(() => {
        // Offline or backend unavailable: localStorage continues seamlessly.
      })
      .finally(() => {
        if (!cancelled) cloudSyncHydratedKeyRef.current = syncKey;
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    historyStorageReady,
    historyStorageKey,
    userId,
    safeCloudDocumentId,
    chapterHistorySlot,
    legacyRangeSlot,
  ]);

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      activeRequestControllerRef.current?.abort();
      activeRequestControllerRef.current = null;
    };
  }, []);

  React.useEffect(
    () => () => {
      activeRequestControllerRef.current?.abort();
    },
    [activeChapterId, documentId, activeStartPage, activeEndPage]
  );

  useEffect(() => {
    if (previousUserIdRef.current === userId) return;
    previousUserIdRef.current = userId;
    setHistoryUserId(userId);
    setThreadCollections({});
    setLoadedHistoryStorageKey("");
    activeRequestControllerRef.current?.abort();
    activeRequestControllerRef.current = null;
    userStoppedRequestRef.current = false;
    generationStartedAtRef.current = null;
    setIsSending(false);
    setStreamingAnswer("");
    setChatPhase("searching");
    setThinkingElapsedSeconds(0);
    onHistoryChange([]);
    onDocumentHistoryChange?.([]);
  }, [userId, onHistoryChange, onDocumentHistoryChange]);

  React.useEffect(() => {
    if (!isSending || generationStartedAtRef.current === null) return;
    const timer = window.setInterval(() => {
      const startedAt = generationStartedAtRef.current;
      if (startedAt !== null) {
        setThinkingElapsedSeconds(Math.max(1, Math.ceil((Date.now() - startedAt) / 1000)));
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isSending]);

  React.useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setSource(null);
    setSourceError("");
    if (!pdfUrl) {
      setIsExtracting(false);
      setSourceError("The original PDF is unavailable for chapter search.");
      return;
    }
    setIsExtracting(true);
    void extractChapterSource({
      url: pdfUrl,
      title: activeTitle,
      startPage: activeStartPage,
      endPage: activeEndPage,
      documentId: requestDocumentId,
      chapterId: requestChapterId,
      signal: controller.signal,
    })
      .then(
        (result) => {
          if (!cancelled) setSource(result);
        },
        (error: unknown) => {
          if (!cancelled)
            setSourceError(error instanceof Error ? error.message : "Could not read chapter text.");
        }
      )
      .finally(() => {
        if (!cancelled) setIsExtracting(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [pdfUrl, activeTitle, activeStartPage, activeEndPage, requestChapterId, requestDocumentId]);

  React.useEffect(() => {
    if (!userId || !pdfUrl || !safeCloudDocumentId) {
      setCloudIndexState("idle");
      return;
    }
    const cacheKey = `${userId}:${safeCloudDocumentId}`;
    if (cloudIndexRetryNonce === 0) {
      const cachedMode = resolvedCloudIndexModeCache.get(cacheKey);
      if (cachedMode) {
        setCloudIndexState(cachedMode);
        return;
      }
    } else {
      resolvedCloudIndexModeCache.delete(cacheKey);
    }
    const indexKey = `${cacheKey}:${pdfUrl}:${cloudIndexRetryNonce}`;
    if (indexedDocumentKeyRef.current === indexKey) return;
    indexedDocumentKeyRef.current = indexKey;

    let cancelled = false;
    const controller = new AbortController();
    const resolvedTotalPages =
      documentTotalPages ?? sourceChapters.reduce((max, ch) => Math.max(max, ch.endPage), endPage);

    setCloudIndexState("indexing");
    void indexChapterDocumentFromPdf({
      pdfUrl,
      documentId: safeCloudDocumentId,
      documentTitle: documentTitle || title || "Document",
      totalPages: resolvedTotalPages,
      chapters: sourceChapters,
      userId,
      forceReindex: cloudIndexRetryNonce > 0,
      signal: controller.signal,
    }).then((status) => {
      if (cancelled) return;
      if (status?.indexed) {
        const mode = status.mode === "hybrid" ? "hybrid" : "lexical";
        resolvedCloudIndexModeCache.set(cacheKey, mode);
        setCloudIndexState(mode);
      } else {
        setCloudIndexState("error");
        if (indexedDocumentKeyRef.current === indexKey) {
          indexedDocumentKeyRef.current = "";
        }
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    userId,
    pdfUrl,
    safeCloudDocumentId,
    documentTotalPages,
    sourceChapters,
    endPage,
    documentTitle,
    title,
    cloudIndexRetryNonce,
  ]);

  async function sendQuestion(
    question: string,
    model: AiModelId,
    effort: EffortLevel = "Medium",
    baseHistory: ChapterChatMessage[] = visibleHistory,
    attachedFiles: ChatAttachmentFile[] = [],
    analysisMode?: ChapterChatMessage["analysisMode"]
  ) {
    const content = question.trim();
    if (!content || isSending || !source) return;
    const requestUserId = userId;
    const fallbackCollection =
      threadCollections[activeThreadSlot] ?? createChapterChatThreadCollection(currentHistory);
    const historyTarget: ChapterChatHistoryTarget = {
      slot: activeThreadSlot,
      threadId: fallbackCollection.activeThreadId,
      scope,
      fallbackCollection,
    };
    const publishRequestHistory = (nextHistory: ChapterChatMessage[]) =>
      publishHistory(requestUserId, nextHistory, historyTarget);
    const isCurrentIdentity = () => currentUserIdRef.current === requestUserId;
    const requestSupportsVision = getModelMeta(model).inputModalities?.includes("image") === true;
    rememberText(attachedFiles);
    const earlierFiles =
      analysisMode === "compare-sources"
        ? []
        : baseHistory.flatMap(({ attachments = [] }) => attachments);
    const textAttachments = textThatFits(
      [...earlierFiles, ...attachedFiles].slice(-MAX_ATTACHED_TEXTS),
      MAX_ATTACHED_TEXT_BYTES
    );
    const imageAttachments = chatImageAttachments(attachedFiles);
    if (imageAttachments.length && !requestSupportsVision) {
      setAttachmentError("Choose a vision-capable model to include image attachments.");
      return;
    }
    const cutFiles = textAttachments.filter(({ isCut }) => isCut).map(({ name }) => name);
    setAttachmentError(
      cutFiles.length > 0
        ? `Only the beginning of ${cutFiles.join(", ")} is used here. Attach long files in a chat to have all of them read.`
        : ""
    );

    const userMessage: ChapterChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content,
      timestamp: new Date().toISOString(),
      model,
      effort,
      ...(analysisMode ? { analysisMode } : {}),
      ...(attachedFiles.length ? { attachments: attachedFiles } : {}),
    };
    const updatedHistory = [...baseHistory, userMessage];
    if (!publishRequestHistory(updatedHistory)) return;
    const streamingAssistant: ChapterChatMessage = {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "",
      timestamp: new Date().toISOString(),
      model,
      effort,
      isStreaming: true,
    };
    setChatPhase("searching");
    setThinkingElapsedSeconds(0);
    generationStartedAtRef.current = Date.now();
    const controller = new AbortController();
    activeRequestControllerRef.current = controller;
    userStoppedRequestRef.current = false;
    const requestTimeoutId = window.setTimeout(() => controller.abort(), 90_000);
    setIsSending(true);
    publishRequestHistory([...updatedHistory, streamingAssistant]);
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    if (!isCurrentIdentity()) {
      window.clearTimeout(requestTimeoutId);
      return;
    }

    let requestStage: "preparing" | "connecting" | "receiving" = "preparing";
    try {
      // Search by the current question so older topics do not drown out its
      // keywords. For short follow-ups such as “why?” retain the preceding
      // question as a small amount of conversational context.
      const priorQuestion = [...baseHistory].reverse().find((message) => message.role === "user");
      const currentTerms = content.match(/[\p{L}\p{N}]+/gu) ?? [];
      const retrievalQuery =
        currentTerms.length <= 3 && priorQuestion ? `${priorQuestion.content} ${content}` : content;
      const retrieved = retrieveChapterPassages(source, retrievalQuery, 8);
      const hasSearchableText = source.pages.some((page) => page.text.trim().length > 0);
      let imagePages: Awaited<ReturnType<typeof renderChapterPageImages>> = [];
      if (requestSupportsVision && pdfUrl) {
        const activePageCount = Math.max(1, activeEndPage - activeStartPage + 1);
        if (
          !hasSearchableText &&
          activePageCount > 8 &&
          textAttachments.length === 0 &&
          imageAttachments.length === 0
        ) {
          throw new Error(
            isDocumentScope
              ? "This scanned document is longer than the 8-page vision limit. Use a text-searchable PDF or switch to Chapter scope."
              : "This scanned chapter is longer than the 8-page vision limit. Select a shorter chapter or use a text-searchable PDF."
          );
        }
        const pageNumbers =
          activePageCount <= 8
            ? source.pages.map((page) => page.pageNumber)
            : [
                ...new Set([
                  ...retrieved.map((passage) => passage.pageNumber),
                  ...source.pages
                    .filter((page) => !page.text.trim())
                    .map((page) => page.pageNumber),
                ]),
              ].slice(0, 8);
        imagePages = await renderChapterPageImages(pdfUrl, pageNumbers, controller.signal);
      }
      if (
        !hasSearchableText &&
        !requestSupportsVision &&
        textAttachments.length === 0 &&
        imageAttachments.length === 0
      ) {
        throw new Error(
          "This scanned chapter needs a vision-capable model or an attached text/PDF source before it can be searched."
        );
      }
      if (!isCurrentIdentity()) return;
      const preparedEvidence = prepareChapterEvidence(retrieved, imagePages);
      imagePages = preparedEvidence.images;
      if (
        !requestUserId &&
        [...imagePages, ...imageAttachments].reduce(
          (total, image) => total + image.base64Data.length,
          0
        ) > 3_000_000
      ) {
        throw new Error(
          "Sign in to analyze this many images. Signed-in sessions upload images directly to secure storage."
        );
      }
      const evidence = preparedEvidence.evidence;
      if (evidence.length === 0 && textAttachments.length === 0 && imageAttachments.length === 0) {
        publishRequestHistory([
          ...updatedHistory,
          {
            id: crypto.randomUUID(),
            role: "assistant",
            content: isDocumentScope
              ? "I couldn’t find a matching passage across the document for that wording. Try asking with different terms."
              : "I couldn’t find a matching passage for that wording. Try asking with a term from the chapter.",
            timestamp: new Date().toISOString(),
            model,
            effort,
            abstained: true,
          },
        ]);
        return;
      }
      const provider = getProviderChatRequestConfig(model, requestUserId);
      const recentHistory = baseHistory
        .slice(-10)
        .map(({ role, content: message }) => ({ role, content: message }));
      while (recentHistory.reduce((total, message) => total + message.content.length, 0) > 20_000) {
        recentHistory.shift();
      }
      const headers = new Headers(provider.headers);
      if (!confirmUnredactedImages(headers, [...imageAttachments, ...imagePages.map(() => ({}))])) {
        throw new Error(UNREDACTED_IMAGES_DECLINED_MESSAGE);
      }
      const requestInit = {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          chapterId: boundChapterRequestId(source.chapterId, 160),
          chapterTitle: source.title.trim().slice(0, 300) || "Chapter",
          ...(safeCloudDocumentId
            ? {
                documentId: safeCloudDocumentId,
                searchScope: isDocumentScope ? "document" : "chapter",
              }
            : {}),
          startPage: source.startPage,
          endPage: source.endPage,
          question: content,
          ...(analysisMode ? { analysisMode } : {}),
          model,
          effort,
          ...provider.customModelFields,
          history: recentHistory,
          evidence,
          ...(textAttachments.length
            ? {
                attachments: textAttachments.map(({ name, content }) => ({
                  name: name.slice(0, 200),
                  content,
                })),
              }
            : {}),
          ...(imageAttachments.length
            ? {
                images: await Promise.all(
                  imageAttachments.map(async ({ name, mimeType, base64Data }) => {
                    if (!requestUserId) return { name, mimeType, base64Data };
                    try {
                      const storagePath = await uploadBlobForProcessing(
                        base64ToBlob(base64Data, mimeType),
                        name,
                        "image",
                        requestUserId,
                        controller.signal
                      );
                      return { name, mimeType, storagePath };
                    } catch {
                      return { name, mimeType, base64Data };
                    }
                  })
                ),
              }
            : {}),
          ...(imagePages.length
            ? {
                imagePages: await Promise.all(
                  imagePages.map(async (image) => {
                    if (!requestUserId) return image;
                    try {
                      const storagePath = await uploadBlobForProcessing(
                        base64ToBlob(image.base64Data, image.mimeType),
                        `chapter-page-${image.pageNumber}.jpg`,
                        "image",
                        requestUserId
                      );
                      return {
                        pageNumber: image.pageNumber,
                        mimeType: image.mimeType,
                        storagePath,
                      };
                    } catch {
                      return image;
                    }
                  })
                ),
              }
            : {}),
        }),
      };
      if (!isCurrentIdentity()) return;
      requestStage = "connecting";
      const response = await (requestUserId
        ? authenticatedChatFetch("/api/chat/chapter/stream", requestInit, requestUserId)
        : fetch("/api/chat/chapter/stream", requestInit));
      if (!isCurrentIdentity()) return;
      if (!response.ok) {
        const error = (await response.json().catch(() => ({}))) as {
          error?: string;
          details?: Array<{ path?: string; message?: string }>;
        };
        if (
          response.status === 401 &&
          typeof error.error === "string" &&
          error.error.startsWith("MISSING_API_KEY:")
        ) {
          const providerName = provider.providerName;
          publishRequestHistory([
            ...updatedHistory,
            {
              id: crypto.randomUUID(),
              role: "assistant",
              content: `**${providerName} key unavailable**\n\nRetry the question in case the connection recovered, or check the provider key in Customize → Providers. Your chapter chat will stay here when you return.`,
              timestamp: new Date().toISOString(),
              model,
              effort,
              action: "check-provider-connection",
            },
          ]);
          return;
        }
        const firstIssue = error.details?.[0];
        const firstDetail = firstIssue?.message
          ? firstIssue.path
            ? `${firstIssue.path}: ${firstIssue.message}`
            : firstIssue.message
          : "";
        const baseError = error.error || `Chapter chat failed (${response.status}).`;
        throw new Error(firstDetail ? `${baseError}: ${firstDetail}` : baseError);
      }
      requestStage = "receiving";
      if (!isCurrentIdentity()) return;
      setChatPhase("thinking");
      setStreamingAnswer("");
      const result = await consumeChapterChatStream(
        response,
        (phase) => {
          if (isCurrentIdentity()) setChatPhase(phase);
        },
        (partialAnswer) => {
          if (isMountedRef.current && isCurrentIdentity()) {
            setChatPhase("responding");
            setStreamingAnswer(partialAnswer);
          }
        }
      );
      if (!isMountedRef.current || !isCurrentIdentity()) return;
      if (result.status === "generation-error") {
        publishRequestHistory([
          ...updatedHistory,
          {
            id: crypto.randomUUID(),
            role: "assistant",
            content: result.error || "I couldn’t verify a grounded answer. Please try again.",
            timestamp: new Date().toISOString(),
            model,
            effort,
            generationStatus: "error",
          },
        ]);
        return;
      }
      publishRequestHistory([
        ...updatedHistory,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: result.answer,
          abstained: result.abstained,
          citations: result.citations,
          ...(result.findings?.length ? { findings: result.findings } : {}),
          ...(result.knowledgeMap ? { knowledgeMap: result.knowledgeMap } : {}),
          ...(result.answerReview ? { answerReview: result.answerReview } : {}),
          timestamp: new Date().toISOString(),
          model,
          effort,
        },
      ]);
    } catch (error) {
      const wasAborted = error instanceof DOMException && error.name === "AbortError";
      const wasStoppedByUser = wasAborted && userStoppedRequestRef.current;
      if (!isMountedRef.current || !isCurrentIdentity()) return;
      const isBrowserRequestError =
        error instanceof TypeError &&
        (requestStage === "connecting" || requestStage === "receiving");
      const message = wasStoppedByUser
        ? "Response stopped. You can try again."
        : wasAborted
          ? "The chapter chat request timed out. Please try again."
          : isBrowserRequestError
            ? "Couldn’t connect to chapter chat. Check your connection and that the app server is running, then retry."
            : error instanceof Error
              ? error.message
              : "Chapter chat failed.";
      publishRequestHistory([
        ...updatedHistory,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: message,
          timestamp: new Date().toISOString(),
          model,
          effort,
          generationStatus: wasStoppedByUser ? "stopped" : "error",
        },
      ]);
    } finally {
      window.clearTimeout(requestTimeoutId);
      userStoppedRequestRef.current = false;
      if (activeRequestControllerRef.current === controller) {
        activeRequestControllerRef.current = null;
      }
      generationStartedAtRef.current = null;
      if (isMountedRef.current && isCurrentIdentity()) {
        setStreamingAnswer("");
        setIsSending(false);
      }
    }
  }

  const chatMessages: ChatMessage[] = visibleHistory.map((message, index) => {
    const precedingUser = [...visibleHistory.slice(0, index)]
      .reverse()
      .find((entry) => entry.role === "user");
    const legacyMissingKey =
      message.role === "assistant" ? message.content.match(/^MISSING_API_KEY:([^:]+)/) : null;
    const legacyProviderName = legacyMissingKey
      ? Object.values(PROVIDER_CATALOG).find((provider) => provider.id === legacyMissingKey[1])
          ?.name
      : undefined;
    const requiresProviderKey =
      message.action === "connect-provider" ||
      message.action === "check-provider-connection" ||
      Boolean(legacyMissingKey);
    const messageModel = message.model ?? selectedModel;
    const providerKeyConnected =
      requiresProviderKey && hasKey(getKeyForModel(messageModel, userId).provider);
    return {
      id: message.id,
      role: message.role,
      content:
        legacyMissingKey && message.action !== "check-provider-connection"
          ? `**${legacyProviderName ?? "Provider"} API key required**\n\nConnect your provider key to use this model.`
          : message.content,
      timestamp: message.timestamp,
      attachments: message.attachments,
      canSaveArtifact:
        message.role === "assistant" &&
        !message.abstained &&
        !message.generationStatus &&
        !message.action,
      isStreaming: message.isStreaming,
      generationStatus: message.generationStatus,
      actionChips: requiresProviderKey
        ? ["Retry question", providerKeyConnected ? "Check provider connection" : "Connect API Key"]
        : undefined,
      retryPayload:
        message.role === "assistant" &&
        precedingUser &&
        !precedingUser.attachmentsUnavailable &&
        !message.action &&
        !legacyMissingKey
          ? {
              prompt: precedingUser.content,
              model: messageModel,
              effort: message.effort ?? "Medium",
              attachments: precedingUser?.attachments ?? [],
            }
          : undefined,
    };
  });
  if (isSending && streamingAnswer) {
    let streamingIndex = -1;
    for (let i = chatMessages.length - 1; i >= 0; i -= 1) {
      if (chatMessages[i]?.role === "assistant" && chatMessages[i]?.isStreaming) {
        streamingIndex = i;
        break;
      }
    }
    if (streamingIndex >= 0) {
      chatMessages[streamingIndex] = {
        ...chatMessages[streamingIndex]!,
        content: streamingAnswer,
      };
    } else {
      chatMessages.push({
        id: "__chapter-streaming__",
        role: "assistant",
        content: streamingAnswer,
        timestamp: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
        isStreaming: true,
      });
    }
  }

  const renderChapterMessageSupplement = (message: ChatMessage) => {
    const messageIndex = visibleHistory.findIndex((entry) => entry.id === message.id);
    const chapterMessage = messageIndex >= 0 ? visibleHistory[messageIndex] : undefined;
    const precedingUser = visibleHistory
      .slice(0, Math.max(0, messageIndex))
      .reverse()
      .find((entry) => entry.role === "user");
    const comparisonSources = precedingUser?.attachmentsUnavailable
      ? []
      : chatAttachmentsForContext(precedingUser?.attachments ?? []);
    const canCompareSources =
      chapterMessage?.role === "assistant" &&
      precedingUser?.analysisMode !== "compare-sources" &&
      comparisonSources.length > 0 &&
      !chapterMessage.findings?.length &&
      !chapterMessage.isStreaming;
    const canAnalyzeAnswer =
      chapterMessage?.role === "assistant" &&
      !chapterMessage.abstained &&
      Boolean(chapterMessage.citations?.length) &&
      !chapterMessage.isStreaming &&
      precedingUser?.analysisMode !== "knowledge-map" &&
      precedingUser?.analysisMode !== "answer-review" &&
      !precedingUser?.attachmentsUnavailable;
    return (
      <>
        {chapterMessage && (
          <ChapterChatSources message={chapterMessage} onOpenCitation={onOpenCitation} />
        )}
        {canCompareSources && chapterMessage && precedingUser && (
          <button
            type="button"
            onClick={() =>
              void sendQuestion(
                "Compare the selected document with the attached reference files. Identify well-supported agreements, disagreements, and open questions, and cite the sources for each finding.",
                chapterMessage.model ?? selectedModel,
                chapterMessage.effort ?? "Medium",
                visibleHistory,
                precedingUser.attachments ?? [],
                "compare-sources"
              )
            }
            className="mt-2 inline-flex items-center gap-1.5 rounded-full border-0 bg-[var(--surface-inset)] px-3 py-1.5 text-xs font-medium text-[var(--text-strong)] transition-colors hover:bg-[var(--surface-raised)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-strong)]"
          >
            <Layers size={12} aria-hidden="true" />
            Find agreements and conflicts
          </button>
        )}
        {canAnalyzeAnswer && chapterMessage && precedingUser && (
          <div className="mt-2 flex flex-wrap gap-2">
            {!chapterMessage.knowledgeMap && (
              <button
                type="button"
                onClick={() =>
                  void sendQuestion(
                    `Build a source-grounded knowledge map for the answer to: ${precedingUser.content}`,
                    chapterMessage.model ?? selectedModel,
                    chapterMessage.effort ?? "Medium",
                    visibleHistory,
                    precedingUser.attachments ?? [],
                    "knowledge-map"
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-full border-0 bg-[var(--surface-inset)] px-3 py-1.5 text-xs font-medium text-[var(--text-strong)] transition-colors hover:bg-[var(--surface-raised)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-strong)]"
              >
                <Layers size={12} aria-hidden="true" />
                Build knowledge map
              </button>
            )}
            {!chapterMessage.answerReview && (
              <button
                type="button"
                onClick={() =>
                  void sendQuestion(
                    `Review the answer to this question: ${precedingUser.content}`,
                    chapterMessage.model ?? selectedModel,
                    chapterMessage.effort ?? "Medium",
                    visibleHistory,
                    precedingUser.attachments ?? [],
                    "answer-review"
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-full border-0 bg-[var(--surface-inset)] px-3 py-1.5 text-xs font-medium text-[var(--text-strong)] transition-colors hover:bg-[var(--surface-raised)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-strong)]"
              >
                Review answer
              </button>
            )}
            {(onStudyFlashcards || (userId && safeCloudDocumentId)) &&
              chapterMessage.content.trim().length > 0 && (
                <button
                  type="button"
                  data-testid="practice-in-fsrs-button"
                  onClick={() => {
                    if (userId && safeCloudDocumentId) {
                      setActiveDraftMessageId((prev) => (prev === message.id ? null : message.id));
                      return;
                    }
                    const excerpt = chapterMessage.content.trim().slice(0, 1_800);
                    onStudyFlashcards?.(
                      `/flashcards Create 5 active-recall flashcards from "${activeTitle}" (${pageRange}) grounded in this explanation:\n\n${excerpt}`
                    );
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border-0 bg-[var(--surface-inset)] px-3 py-1.5 text-xs font-medium text-[var(--text-strong)] transition-colors hover:bg-[var(--surface-raised)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-strong)]"
                >
                  Practice with flashcards
                  <ArrowRight size={11} aria-hidden="true" />
                </button>
              )}
          </div>
        )}
        {userId && safeCloudDocumentId && chapterMessage && activeDraftMessageId === message.id && (
          <ChapterFlashcardDraftSheet
            model={selectedModel}
            documentHash={safeCloudDocumentId}
            documentTitle={documentTitle || activeTitle || "Document"}
            chapterTitle={activeTitle}
            pageNumber={chapterMessage.citations?.[0]?.pageNumber ?? activeStartPage}
            sourceText={chapterMessage.content}
            userId={userId}
            onClose={() => setActiveDraftMessageId(null)}
            onSaved={notifyFlashcardsUpdated}
          />
        )}
        {chapterMessage?.attachmentsUnavailable && (
          <p className="mt-2 text-[11px] text-[var(--text-weak)]">
            Reattach these files if you retry this question; file contents are not saved with chat
            history.
          </p>
        )}
        {chapterMessage?.abstained && (
          <div className="mt-3.5 flex flex-wrap gap-1.5" aria-label="Try asking another way">
            {(isDocumentScope
              ? [
                  ["Document summary", "Summarize the key ideas of the document"],
                  ["Find key topics", "Where in the document are key findings discussed?"],
                ]
              : [
                  ["Summarize key ideas", "Summarize the chapter’s key ideas"],
                  ["Explain a key term", "Explain a key term from the chapter"],
                ]
            ).map(([label, prompt]) => (
              <button
                key={label}
                type="button"
                onClick={() => void sendQuestion(prompt, selectedModel)}
                className="cursor-pointer rounded-full border-0 bg-[var(--surface-inset)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-strong)] transition-colors hover:bg-[var(--surface-raised)]"
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </>
    );
  };

  const handleEditMessage = (messageId: string, content: string) => {
    const index = visibleHistory.findIndex((message) => message.id === messageId);
    if (index < 0 || visibleHistory[index]?.role !== "user") return;
    const editedMessage = visibleHistory[index]!;
    if (editedMessage.attachmentsUnavailable) {
      setAttachmentError("Reattach the files from this message before asking it again.");
      return;
    }
    const previousMessages = visibleHistory.slice(0, index);
    if (!publishHistory(userId, previousMessages)) return;
    void sendQuestion(
      content,
      editedMessage.model ?? selectedModel,
      editedMessage.effort ?? "Medium",
      previousMessages,
      editedMessage.attachments ?? []
    );
  };

  const handleRetryMessage = (
    messageId: string,
    retry: NonNullable<ChatMessage["retryPayload"]>
  ) => {
    const index = visibleHistory.findIndex((message) => message.id === messageId);
    if (index < 0) return;
    const userIndex = visibleHistory
      .slice(0, index)
      .map((message, messageIndex) => ({ message, messageIndex }))
      .reverse()
      .find(({ message }) => message.role === "user")?.messageIndex;
    if (userIndex === undefined) return;
    const previousMessages = visibleHistory.slice(0, userIndex);
    if (!publishHistory(userId, previousMessages)) return;
    setSelectedModel(retry.model);
    void sendQuestion(retry.prompt, retry.model, retry.effort, previousMessages, retry.attachments);
  };

  const revertThreadKey = `${activeThreadSlot}:${activeThread?.id ?? "default"}`;
  const activeRevertUndoStack = revertUndoByThread[revertThreadKey] ?? [];

  const handleRevertMessage = (messageId: string) => {
    if (isSending) return;
    const targetIndex = visibleHistory.findIndex((entry) => entry.id === messageId);
    if (targetIndex < 0) return;
    const targetMessage = visibleHistory[targetIndex];
    if (!targetMessage || targetMessage.role !== "user") return;
    const priorMessages = visibleHistory.slice(0, targetIndex);
    setRevertUndoByThread((prev) => ({
      ...prev,
      [revertThreadKey]: [
        ...(prev[revertThreadKey] ?? []),
        { messages: visibleHistory, prompt: targetMessage.content },
      ],
    }));
    if (!publishHistory(userId, priorMessages)) return;
    setComposerDraftPrompt(targetMessage.content);
    setComposerDraftNonce((n) => n + 1);
  };

  const handleUnrevert = () => {
    if (isSending) return;
    const stack = revertUndoByThread[revertThreadKey] ?? [];
    const last = stack[stack.length - 1];
    if (!last) return;
    if (!publishHistory(userId, last.messages)) return;
    setRevertUndoByThread((prev) => ({
      ...prev,
      [revertThreadKey]: stack.slice(0, -1),
    }));
    setComposerDraftPrompt("");
    setComposerDraftNonce((n) => n + 1);
  };

  const handleRegenerateMessage = (messageId: string) => {
    if (isSending) return;
    const index = visibleHistory.findIndex((entry) => entry.id === messageId);
    if (index < 0) return;
    const userIndex = visibleHistory
      .slice(0, index)
      .map((entry, entryIndex) => ({ entry, entryIndex }))
      .reverse()
      .find(({ entry }) => entry.role === "user")?.entryIndex;
    if (userIndex === undefined) return;
    const userEntry = visibleHistory[userIndex];
    if (!userEntry) return;
    const previousMessages = visibleHistory.slice(0, userIndex);
    if (!publishHistory(userId, previousMessages)) return;
    const modelToUse = userEntry.model ?? selectedModel;
    const effortToUse = userEntry.effort ?? selectedEffort;
    void sendQuestion(
      userEntry.content,
      modelToUse,
      effortToUse,
      previousMessages,
      userEntry.attachments
    );
  };

  const handleForkFromMessage = (messageId: string) => {
    if (!historyStorageReady || isSending) return;
    const index = visibleHistory.findIndex((entry) => entry.id === messageId);
    if (index < 0) return;
    const forkedMessages = visibleHistory.slice(0, index + 1);
    const created = addChapterChatThread(
      activeThreadCollection ?? createChapterChatThreadCollection(visibleHistory)
    );
    const populated = updateChapterChatThreadMessages(
      created,
      created.activeThreadId,
      forkedMessages
    );
    setThreadCollections((current) => ({ ...current, [activeThreadSlot]: populated }));
    const newActive = activeChapterChatThread(populated);
    if (newActive) {
      currentOnHistoryChange(newActive.messages);
    }
  };

  const handleMessageFeedback = (messageId: string, rating: "up" | "down" | null) => {
    const nextHistory = visibleHistory.map((entry) =>
      entry.id === messageId
        ? { ...entry, ...(rating ? { feedback: rating } : { feedback: undefined }) }
        : entry
    );
    publishHistory(userId, nextHistory);
  };

  const handleContinueFromSelection = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setComposerQuotes((prev) => [...prev, { id: crypto.randomUUID(), text: trimmed }]);
  };

  const handleSaveArtifact = async (message: ChatMessage) => {
    const chapterMessage = visibleHistory.find(
      (entry) => entry.id === message.id && entry.role === "assistant"
    );
    if (!chapterMessage || chapterMessage.abstained || chapterMessage.generationStatus) {
      throw new Error("Only completed answers can be saved.");
    }
    const messageIndex = visibleHistory.findIndex((entry) => entry.id === message.id);
    const question = visibleHistory
      .slice(0, messageIndex)
      .reverse()
      .find((entry) => entry.role === "user")?.content;
    const sourceName = documentTitle || title;
    const pages = [
      ...new Set(
        (chapterMessage.citations ?? [])
          .map((citation) => citation.pageNumber)
          .filter((pageNumber): pageNumber is number => pageNumber !== undefined)
      ),
    ].sort((left, right) => left - right);
    const citedChapterNames = [
      ...new Set(
        pages.map((pageNumber) => {
          const chapter = sourceChapters.find(
            (item) => pageNumber >= item.startPage && pageNumber <= item.endPage
          );
          return chapter?.title || (isDocumentScope ? "Chapter unavailable" : title);
        })
      ),
    ];
    const attachmentNames = [
      ...new Set(
        (chapterMessage.citations ?? [])
          .map((citation) => citation.sourceName)
          .filter((name): name is string => Boolean(name))
      ),
    ];
    const titleFromAnswer = chapterMessage.content.match(/^#{1,2}\s+(.+)$/m)?.[1]?.trim();
    const artifactTitle = (
      titleFromAnswer ||
      question?.replace(/\s+/g, " ").trim() ||
      `${title} answer`
    ).slice(0, 100);
    const citationLines = pages.map((pageNumber) => {
      const chapter = sourceChapters.find(
        (item) => pageNumber >= item.startPage && pageNumber <= item.endPage
      );
      const chapterName = chapter?.title || (isDocumentScope ? "Chapter unavailable" : title);
      return `- ${chapterName}, PDF page ${pageNumber}`;
    });
    const sourceLines = [
      `- Document: ${sourceName}`,
      ...(citedChapterNames.length
        ? citedChapterNames.map((chapterName) => `- Chapter: ${chapterName}`)
        : [`- Chapter: ${isDocumentScope ? "Entire document" : title}`]),
      ...(citationLines.length
        ? citationLines
        : [`- Pages: ${pageRange} (no individual page citation was returned)`]),
      ...attachmentNames.map((name) => `- Attached source: ${name}`),
    ];
    const { persistArtifactItem } = await import("../../artifacts");
    const { modelName } = getKeyForModel(chapterMessage.model ?? selectedModel, userId);
    await persistArtifactItem(
      {
        title: artifactTitle,
        category: "Documents",
        content: `${chapterMessage.content.trim()}\n\n## Sources\n${sourceLines.join("\n")}`,
        language: "markdown",
        modelUsed: modelName,
        isShared: false,
      },
      userId
    );
  };

  const starterPrompts = isDocumentScope ? DOCUMENT_STARTER_PROMPTS : CHAPTER_STARTER_PROMPTS;

  return (
    <section
      className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--surface-base,#ffffff)] text-[var(--text-base,#161616)]"
      aria-label="Chapter chat"
      data-chat-ambient-state={chatAmbientState}
      data-chat-ambient-theme="chapters"
      style={
        {
          "--chat-content-max-width": "100%",
          "--chat-composer-max-width": "100%",
          "--chat-layout-gutter": "0.75rem",
        } as React.CSSProperties
      }
    >
      <div className="chat-canvas-ambient" aria-hidden="true">
        <div className="chat-canvas-ambient-wash" />
        <div className="chat-canvas-composer-wash" />
      </div>
      <div className="relative z-30 flex h-[52px] min-h-[52px] shrink-0 items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(128,128,128,0.2))] bg-[var(--surface-base,#ffffff)]/95 px-4 backdrop-blur-sm sm:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {isDocumentScope ? (
            <Layers size={14} className="shrink-0 text-[var(--text-strong,#161616)]" />
          ) : (
            <BookOpen size={14} className="shrink-0 text-[var(--text-weak,#71717a)]" />
          )}
          <span className="truncate font-serif text-[15px] font-medium tracking-tight text-[var(--text-strong,#161616)] sm:text-[16px]">
            {isDocumentScope ? "All chapters" : "Chapter chat"}
          </span>
          {pageRange && (
            <span className="shrink-0 font-mono text-[11px] text-[var(--text-weak,#71717a)] tabular-nums">
              {pageRange}
            </span>
          )}
          {cloudIndexState === "indexing" && (
            <span
              className="hidden shrink-0 rounded-full bg-[var(--surface-inset,#f2f2f2)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted,#808080)] sm:inline-flex"
              title="Preparing the whole book for search"
            >
              Preparing search…
            </span>
          )}
          {cloudIndexState === "hybrid" && (
            <span
              data-testid="chapter-cloud-index-badge"
              className="hidden shrink-0 rounded-full bg-[var(--surface-inset,#f2f2f2)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted,#808080)] sm:inline-flex"
              title="Sara searches the whole book, by words and by meaning"
            >
              Searchable
            </span>
          )}
          {cloudIndexState === "lexical" && (
            <button
              type="button"
              data-testid="chapter-cloud-index-badge"
              onClick={() => setCloudIndexRetryNonce((n) => n + 1)}
              className="hidden shrink-0 cursor-pointer items-center rounded-full border-0 bg-[var(--surface-inset,#f2f2f2)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted,#808080)] transition-colors hover:text-[var(--text-strong,#161616)] sm:inline-flex"
              title="Sara searches the whole book by its words. With an OpenAI or Google key it also searches by meaning. Click to prepare the book again."
            >
              Searchable by words
            </button>
          )}
          {cloudIndexState === "error" && (
            <button
              type="button"
              data-testid="chapter-cloud-index-retry"
              onClick={() => setCloudIndexRetryNonce((n) => n + 1)}
              className="hidden shrink-0 cursor-pointer items-center rounded-full border-0 bg-[var(--surface-inset,#f2f2f2)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-weak,#71717a)] transition-colors hover:text-[var(--text-strong,#161616)] sm:inline-flex"
              title="The book could not be prepared for search. Click to try again."
            >
              Not searchable · Retry
            </button>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {onToggleExpandWidth && (
            <button
              type="button"
              onClick={onToggleExpandWidth}
              title={isExpandedWidth ? "Restore chat panel width" : "Expand chat panel left"}
              aria-label={isExpandedWidth ? "Restore chat panel width" : "Expand chat panel left"}
              aria-pressed={isExpandedWidth}
              className="hidden h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-[var(--text-weak,#71717a)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none md:inline-flex"
            >
              {isExpandedWidth ? (
                <ChevronsRight size={15} aria-hidden="true" />
              ) : (
                <ChevronsLeft size={15} aria-hidden="true" />
              )}
            </button>
          )}
          <ChapterChatThreadMenu
            threads={activeThreadCollection?.threads ?? []}
            activeThreadId={activeThread?.id}
            scope={scope}
            scopeName={isDocumentScope ? "Document" : "Chapter"}
            scopeTitle={isDocumentScope ? documentTitle || "Entire document" : title}
            disabled={!historyStorageReady || isSending}
            onSelectScope={handleSelectScope}
            onNewThread={handleNewThread}
            onSelectThread={handleSelectThread}
            onRenameThread={handleRenameThread}
            onDeleteThread={handleDeleteThread}
          />
        </div>
      </div>

      <main className="relative z-10 flex min-h-0 flex-1 flex-col overflow-x-hidden">
        {isExtracting && visibleHistory.length > 0 && (
          <p
            role="status"
            className="mx-6 mt-3 inline-flex w-fit items-center gap-2 rounded-full border border-[var(--border-weak,rgba(128,128,128,0.2))] bg-[var(--surface-inset,#f2f2f2)] px-3 py-1.5 text-[11px] text-[var(--text-weak,#71717a)]"
          >
            <LoaderCircle size={13} className="animate-spin text-[var(--text-weak,#71717a)]" />
            {isDocumentScope
              ? "Preparing searchable text for all chapters…"
              : "Preparing this chapter’s searchable text…"}
          </p>
        )}
        {visibleHistory.length === 0 ? (
          <div className="flex min-h-0 flex-1 overflow-y-auto px-5 py-8 sm:px-7">
            <div className="m-auto w-full max-w-[460px] animate-in fade-in duration-200">
              <div className="mb-5 px-1">
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-weak,#71717a)]">
                  {isDocumentScope ? "Document chat" : "Chapter chat"}
                </p>
                <h2 className="font-serif text-[22px] font-medium leading-tight tracking-tight text-[var(--text-strong,#161616)]">
                  {isDocumentScope ? "Ask about the entire document" : "Ask about this chapter"}
                </h2>
                <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-weak,#71717a)]">
                  Answers use <span className="tabular-nums">{pageRange}</span> and link directly to
                  supporting citations.
                </p>
              </div>
              {source &&
                !isExtracting &&
                !sourceError &&
                (source.pages.some((page) => page.text.trim()) || supportsVision) && (
                  <section
                    aria-label={
                      isDocumentScope
                        ? "Suggested document questions"
                        : "Suggested chapter questions"
                    }
                  >
                    <p className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-weak,#71717a)]">
                      Suggested prompts
                    </p>
                    <div className="flex flex-col gap-2">
                      {starterPrompts.map(({ label, detail, prompt }) => (
                        <button
                          key={label}
                          type="button"
                          onClick={() => void sendQuestion(prompt, selectedModel, selectedEffort)}
                          className="group flex min-h-[60px] w-full cursor-pointer items-center justify-between gap-4 rounded-2xl border border-[var(--border-weak,rgba(128,128,128,0.18))] bg-[var(--surface-raised,#f7f8fa)] p-3.5 text-left text-[13px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:border-[var(--accent-brand,#3794ff)]/45 hover:bg-[var(--surface-inset,#f2f2f2)]"
                        >
                          <span className="flex min-w-0 flex-col gap-0.5">
                            <span className="font-semibold text-[var(--text-strong,#161616)]">
                              {label}
                            </span>
                            <span className="text-[11.5px] font-normal leading-4 text-[var(--text-weak,#71717a)]">
                              {detail}
                            </span>
                          </span>
                          <ArrowRight
                            size={14}
                            className="shrink-0 text-[var(--text-weak,#71717a)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-strong,#161616)]"
                            aria-hidden="true"
                          />
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              {(isExtracting || sourceError) && (
                <p
                  role={sourceError ? "alert" : "status"}
                  className={`mt-4 inline-flex items-center gap-2 rounded-xl px-3 py-2 text-[11.5px] ${sourceError ? "border border-amber-500/30 bg-amber-500/10 text-amber-500" : "border border-[var(--border-weak,rgba(128,128,128,0.18))] bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-weak,#71717a)]"}`}
                >
                  {isExtracting && !sourceError && (
                    <LoaderCircle
                      size={13}
                      className="animate-spin text-[var(--text-weak,#71717a)]"
                    />
                  )}
                  {sourceError ||
                    (isDocumentScope ? "Preparing document text…" : "Preparing chapter text…")}
                </p>
              )}
              {source &&
                !isExtracting &&
                !source.pages.some((page) => page.text.trim()) &&
                !supportsVision && (
                  <p
                    role="status"
                    className="mt-4 max-w-sm text-center text-xs text-[var(--text-weak,#71717a)]"
                  >
                    This scan needs a model with image support. Select a vision-capable model to ask
                    about it.
                  </p>
                )}
            </div>
          </div>
        ) : (
          <ChatMessages
            messages={chatMessages}
            isThinking={isSending}
            isResponding={Boolean(streamingAnswer)}
            thinkingElapsedSeconds={thinkingElapsedSeconds}
            thinkingLabel={`${thinkingStageLabel} · ${thinkingTimeLabel}`}
            onSelectActionChip={(chip, messageId) => {
              if (chip === "Connect API Key" || chip === "Check provider connection") {
                onOpenProviders();
                return;
              }
              if (chip === "Retry question") {
                const assistantIndex = visibleHistory.findIndex((entry) => entry.id === messageId);
                const userIndex = visibleHistory
                  .slice(0, assistantIndex)
                  .map((entry, entryIndex) => ({ entry, entryIndex }))
                  .reverse()
                  .find(({ entry }) => entry.role === "user")?.entryIndex;
                if (userIndex === undefined) return;
                const pendingQuestion = visibleHistory[userIndex];
                if (!pendingQuestion) return;
                const previousHistory = visibleHistory.slice(0, userIndex);
                if (!publishHistory(userId, previousHistory)) return;
                void sendQuestion(
                  pendingQuestion.content,
                  pendingQuestion.model ?? selectedModel,
                  pendingQuestion.effort ?? "Medium",
                  previousHistory
                );
              }
            }}
            onEditMessage={handleEditMessage}
            onRevertMessage={handleRevertMessage}
            onRetryMessage={handleRetryMessage}
            onRegenerateMessage={handleRegenerateMessage}
            onForkFromMessage={handleForkFromMessage}
            onMessageFeedback={handleMessageFeedback}
            onContinueFromSelection={(text) => handleContinueFromSelection(text)}
            onSaveArtifact={handleSaveArtifact}
            renderMessageSupplement={renderChapterMessageSupplement}
          />
        )}
        {activeRevertUndoStack.length > 0 && !isSending && (
          <div className="mx-5 mb-2 flex items-center justify-between gap-2 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#f7f8fa)] px-3.5 py-2 text-xs text-[var(--text-weak,#52525b)]">
            <span>Turn reverted to draft.</span>
            <button
              type="button"
              onClick={handleUnrevert}
              className="cursor-pointer rounded-full border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-inset,#eef0f4)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:border-[var(--accent-brand,#3794ff)]"
            >
              Unrevert
            </button>
          </div>
        )}
        {sourceError && visibleHistory.length > 0 && (
          <p
            role="alert"
            className="mx-6 mb-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-500"
          >
            {sourceError}
          </p>
        )}
        {attachmentError && (
          <p
            role="alert"
            className="mx-6 mb-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-500"
          >
            {attachmentError}
          </p>
        )}
      </main>

      <div
        data-chapter-composer-wrap="true"
        className={`relative z-10 shrink-0 border-t border-[var(--border-weak,rgba(128,128,128,0.2))] bg-[var(--surface-base,#ffffff)]/90 px-3 pt-3 sm:px-5 ${
          footerToggle ? "pb-2.5" : "pb-4"
        }`}
      >
        <ChatInput
          draftScopeId={revertThreadKey}
          quotes={composerQuotes}
          onRemoveQuote={(quoteId) =>
            setComposerQuotes((prev) => prev.filter((item) => item.id !== quoteId))
          }
          onUpdateQuoteNote={(quoteId, note) =>
            setComposerQuotes((prev) =>
              prev.map((item) => (item.id === quoteId ? { ...item, note } : item))
            )
          }
          onSendMessage={(message, model, effort, files) => {
            const hasImage = Boolean(files?.some((file) => file.base64Data));
            if (hasImage && !getModelMeta(model).inputModalities?.includes("image")) {
              setAttachmentError("Choose a vision-capable model to include image attachments.");
              return false;
            }
            setRevertUndoByThread((prev) => {
              if (!prev[revertThreadKey]) return prev;
              const next = { ...prev };
              delete next[revertThreadKey];
              return next;
            });
            const quotePrefix = composerQuotes
              .map((q) => (q.note?.trim() ? `> ${q.text}\n(${q.note.trim()})` : `> ${q.text}`))
              .join("\n\n");
            const fullQuestion = quotePrefix ? `${quotePrefix}\n\n${message}` : message;
            setComposerQuotes([]);
            setComposerDraftPrompt("");
            void sendQuestion(fullQuestion, model, effort ?? selectedEffort, visibleHistory, files);
          }}
          isThinking={isSending}
          isSendDisabled={!source || isSending}
          onStopThinking={() => {
            if (activeRequestControllerRef.current) {
              userStoppedRequestRef.current = true;
              activeRequestControllerRef.current.abort();
            }
          }}
          placeholder={
            isExtracting
              ? isDocumentScope
                ? "Preparing all chapters…"
                : "Preparing this chapter…"
              : isDocumentScope
                ? "Ask about the whole document…"
                : "Ask about this chapter…"
          }
          selectedModel={selectedModel}
          selectedEffort={selectedEffort}
          onChangeEffort={setSelectedEffort}
          initialText={composerDraftPrompt}
          initialTextNonce={composerDraftNonce}
          onOpenCustomizeTab={() => onOpenProviders()}
          onChangeModel={(model) => {
            setSelectedModel(model);
            try {
              window.localStorage.setItem(
                `${CHAPTER_MODEL_STORAGE_PREFIX}${userId ?? "guest"}`,
                model
              );
            } catch {
              // Ignore storage quota / privacy mode errors.
            }
          }}
          chapterContextLabel={pageContextLabel}
        />
        {footerToggle ? (
          <div
            data-testid="chapters-linked-thread-footer"
            className="mt-2.5 flex w-full items-center justify-center"
          >
            {footerToggle}
          </div>
        ) : null}
      </div>
    </section>
  );
};
