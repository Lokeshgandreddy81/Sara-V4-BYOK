import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import {
  cycleRoadmapTopicStatus,
  deriveRoadmapProgressKey,
  loadCatalogRoadmapProgress,
  setCatalogTopicNote,
  setCatalogTopicProofUrl,
  setCatalogTopicStatus,
  subscribeToCatalogRoadmapProgress,
  summarizeRoadmapProgress,
  type RoadmapProgressMap,
  type RoadmapProgressSummary,
  type RoadmapTopicDescriptor,
  type RoadmapTopicStatus,
} from "../services/roadmapProgressStore";
import { hydrateRoadmapProgress, pushRoadmapNodeStatus } from "../services/roadmapProgressSync";

const RoadmapIdContext = createContext<string | undefined>(undefined);
const RoadmapInitialTopicContext = createContext<string | undefined>(undefined);
const RoadmapNavigateToChatContext = createContext<((prompt?: string) => void) | undefined>(
  undefined
);
const RoadmapEmbeddedContext = createContext<boolean>(false);
const RoadmapCompactPanelContext = createContext<boolean>(false);

export const RoadmapIdProvider: React.FC<{
  roadmapId?: string;
  initialTopicId?: string;
  isEmbedded?: boolean;
  isCompactPanel?: boolean;
  onNavigateToChat?: (prompt?: string) => void;
  children: React.ReactNode;
}> = ({ roadmapId, initialTopicId, isEmbedded, isCompactPanel, onNavigateToChat, children }) => {
  const inheritedOnNavigate = useContext(RoadmapNavigateToChatContext);
  const inheritedEmbedded = useContext(RoadmapEmbeddedContext);
  const inheritedCompactPanel = useContext(RoadmapCompactPanelContext);
  return (
    <RoadmapIdContext.Provider value={roadmapId}>
      <RoadmapInitialTopicContext.Provider value={initialTopicId}>
        <RoadmapEmbeddedContext.Provider value={isEmbedded ?? inheritedEmbedded}>
          <RoadmapCompactPanelContext.Provider value={isCompactPanel ?? inheritedCompactPanel}>
            <RoadmapNavigateToChatContext.Provider value={onNavigateToChat ?? inheritedOnNavigate}>
              {children}
            </RoadmapNavigateToChatContext.Provider>
          </RoadmapCompactPanelContext.Provider>
        </RoadmapEmbeddedContext.Provider>
      </RoadmapInitialTopicContext.Provider>
    </RoadmapIdContext.Provider>
  );
};

export function useRoadmapId(explicitId?: string): string | undefined {
  const fromContext = useContext(RoadmapIdContext);
  return explicitId ?? fromContext;
}

export function useRoadmapChatNavigation(): ((prompt?: string) => void) | undefined {
  return useContext(RoadmapNavigateToChatContext);
}

export function useRoadmapEmbedded(): boolean {
  return useContext(RoadmapEmbeddedContext);
}

export function useRoadmapCompactPanel(): boolean {
  return useContext(RoadmapCompactPanelContext);
}

export interface RoadmapProgressController {
  roadmapKey: string;
  progress: RoadmapProgressMap;
  summary: RoadmapProgressSummary;
  selectedTopicId: string | null;
  selectedTopic: RoadmapTopicDescriptor | null;
  selectedIndex: number;
  openTopic: (topicId: string) => void;
  closeTopic: () => void;
  selectPreviousTopic: () => void;
  selectNextTopic: () => void;
  hasPreviousTopic: boolean;
  hasNextTopic: boolean;
  updateStatus: (topicId: string, status: RoadmapTopicStatus) => void;
  cycleStatus: (topicId: string) => void;
  updateNote: (topicId: string, note: string) => void;
  updateProofUrl: (topicId: string, proofUrl: string) => void;
}

export function useRoadmapProgressController(
  roadmapId: string | undefined,
  title: string,
  topics: readonly RoadmapTopicDescriptor[]
): RoadmapProgressController {
  const resolvedId = useRoadmapId(roadmapId);
  const initialTopicId = useContext(RoadmapInitialTopicContext);
  const { user } = useChatAuth();
  const userId = user?.uid;
  const roadmapKey = useMemo(
    () => deriveRoadmapProgressKey(resolvedId, title),
    [resolvedId, title]
  );

  const [progress, setProgress] = useState<RoadmapProgressMap>(() =>
    loadCatalogRoadmapProgress(roadmapKey, userId)
  );
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(() =>
    initialTopicId && topics.some((topic) => topic.id === initialTopicId) ? initialTopicId : null
  );

  useEffect(() => {
    setProgress(loadCatalogRoadmapProgress(roadmapKey, userId));
    return subscribeToCatalogRoadmapProgress(roadmapKey, setProgress, userId);
  }, [roadmapKey, userId]);

  // Signed-in learners: reconcile with the server copy. The local copy stays the offline fallback,
  // and a successful merge reaches this hook through the subscription above.
  useEffect(() => {
    if (!userId) return;
    void hydrateRoadmapProgress(roadmapKey, userId).catch(() => undefined);
  }, [roadmapKey, userId]);

  useEffect(() => {
    if (initialTopicId && topics.some((topic) => topic.id === initialTopicId)) {
      setSelectedTopicId(initialTopicId);
      const frame = window.requestAnimationFrame(() => {
        const element = Array.from(
          document.querySelectorAll<HTMLElement>("[data-roadmap-node-id]")
        ).find((el) => el.dataset.roadmapNodeId === initialTopicId);
        element?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
      return () => window.cancelAnimationFrame(frame);
    }
    setSelectedTopicId(null);
    return undefined;
  }, [roadmapKey, initialTopicId, topics]);

  const topicIds = useMemo(() => topics.map((topic) => topic.id), [topics]);
  const summary = useMemo(() => summarizeRoadmapProgress(topicIds, progress), [topicIds, progress]);

  const selectedIndex = useMemo(
    () => (selectedTopicId ? topics.findIndex((topic) => topic.id === selectedTopicId) : -1),
    [selectedTopicId, topics]
  );

  const selectedTopic = selectedIndex >= 0 ? (topics[selectedIndex] ?? null) : null;
  const hasPreviousTopic = selectedIndex > 0;
  const hasNextTopic = selectedIndex >= 0 && selectedIndex < topics.length - 1;

  const openTopic = useCallback((topicId: string) => {
    setSelectedTopicId(topicId);
  }, []);

  const closeTopic = useCallback(() => {
    setSelectedTopicId(null);
  }, []);

  const selectPreviousTopic = useCallback(() => {
    if (selectedIndex > 0) {
      const prev = topics[selectedIndex - 1];
      if (prev) setSelectedTopicId(prev.id);
    }
  }, [selectedIndex, topics]);

  const selectNextTopic = useCallback(() => {
    if (selectedIndex >= 0 && selectedIndex < topics.length - 1) {
      const next = topics[selectedIndex + 1];
      if (next) setSelectedTopicId(next.id);
    }
  }, [selectedIndex, topics]);

  const updateStatus = useCallback(
    (topicId: string, status: RoadmapTopicStatus) => {
      const next = setCatalogTopicStatus(roadmapKey, topicId, status, userId);
      setProgress(next);
      void pushRoadmapNodeStatus(roadmapKey, topicId, status, userId).catch(() => undefined);
    },
    [roadmapKey, userId]
  );

  const cycleStatus = useCallback(
    (topicId: string) => {
      const current = progress[topicId]?.status;
      const nextStatus = cycleRoadmapTopicStatus(current);
      const next = setCatalogTopicStatus(roadmapKey, topicId, nextStatus, userId);
      setProgress(next);
      void pushRoadmapNodeStatus(roadmapKey, topicId, nextStatus, userId).catch(() => undefined);
    },
    [progress, roadmapKey, userId]
  );

  const updateNote = useCallback(
    (topicId: string, note: string) => {
      const next = setCatalogTopicNote(roadmapKey, topicId, note, userId);
      setProgress(next);
    },
    [roadmapKey, userId]
  );

  const updateProofUrl = useCallback(
    (topicId: string, proofUrl: string) => {
      const next = setCatalogTopicProofUrl(roadmapKey, topicId, proofUrl, userId);
      setProgress(next);
    },
    [roadmapKey, userId]
  );

  return {
    roadmapKey,
    progress,
    summary,
    selectedTopicId,
    selectedTopic,
    selectedIndex,
    openTopic,
    closeTopic,
    selectPreviousTopic,
    selectNextTopic,
    hasPreviousTopic,
    hasNextTopic,
    updateStatus,
    cycleStatus,
    updateNote,
    updateProofUrl,
  };
}
