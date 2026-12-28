import React, { useState } from "react";
import {
  getModelMeta,
  type ChatPermissionRequest,
  type ChatProgressTask,
  type ComparisonTablePayload,
  type PromptGenieMissFeedback,
  type PromptGenieMissReason,
  type TeamPreset,
  type ChatElicitationValue,
} from "@charan-interiors/contracts";
import type { SelectiveRerunClientResult } from "../../../app/api/chatApi";
import {
  NotebookPen,
  ArrowDown,
  BookmarkPlus,
  Brain,
  Bug,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleAlert,
  Check,
  Copy,
  Cpu,
  FileCheck2,
  FileText,
  Zap,
  GitBranch,
  Globe,
  GraduationCap,
  ImageIcon,
  KeyRound,
  Loader2,
  MessageSquareQuote,
  MessageSquareText,
  MoreHorizontal,
  PanelRightOpen,
  Pencil,
  PenLine,
  RotateCcw,
  Square,
  Target,
  ThumbsDown,
  ThumbsUp,
  Undo2,
  Volume2,
  ZoomIn,
} from "lucide-react";
import type { ChatMessage } from "./chatTypes";
import { getMessageVersionMeta } from "../state/responseVersions";
import { formatQuoteLocationLabel } from "../state/chatQuotes";
import { extractTurnDiffs, TURN_DIFF_ROW_LIMIT } from "../state/turnDiffs";
import { isReviewableArtifactMessage } from "../state/artifactReview";
import { hasStructuredMarkdown } from "../state/structuredMarkdown";
import {
  isComparisonWorkspaceStage,
  planTasks,
  type LiveChatActivity,
  type LiveChatProgress,
} from "./thinkingProgress";
import { isAnswerStep, statusText } from "./answerTimeline";
import { AgentSwarmPanel } from "./AgentSwarmPanel";
import { AssistantResponse } from "./AssistantResponse";
import { usePrefersReducedMotion } from "../../../app/hooks/usePrefersReducedMotion";
import { pageRect, pageSize, pageZoom } from "../../../app/theme/pageZoom";
import { SessionRetryCard } from "./SessionRetryCard";
import { canReadAloud, ReadingAloud } from "./SpeechPlaybackControl";
import { deriveTurnPhase, viewTurnPhase, type TurnRetryState } from "../state/turnPhase";
import {
  applyManualScrollFollow,
  nextFollowScrollTop,
  preserveScrollAnchor,
  rearmFollowForNewUserTurn,
  type FollowLatestState,
  type ScrollMetrics,
  type ScrollAnchor,
} from "./chatScrollBehavior";
import { ImageLightboxModal } from "./ImageLightboxModal";
import { TaskPlanProgress } from "./TaskPlanProgress";
import type { TaskPlanPresentation } from "./taskPlanLayout";
import { ExecutionTraceSummary } from "./ExecutionTraceSummary";
import { TimelineSeparator } from "./TimelineSeparator";
import { ComparisonWorkspaceSkeleton } from "../comparison-workspace/ComparisonWorkspace";
import { chatRunStore } from "../state/chatRunStore";
import {
  findAnsweredQuestionReveal,
  formatLearnerAnswerMessage,
  formatPracticeAttemptMessage,
  introducesActiveProblem,
  introducesConcludedProblem,
  introducesReadinessVerdict,
  introducesTeachingPlan,
  toPracticeAttemptSubmission,
  toQuestionAnswerSubmission,
} from "../state/teachingPracticeMessage";
import type {
  PracticeAttemptSubmission,
  QuestionAnswerSubmission,
  ReviewRating,
  FlashcardsMetadata,
  LearnerFlashcard,
  CodingChallengeSubmitResponse,
  CodingChallengeRevealResponse,
  SanitizedCodingChallenge,
  DebugLabSubmitResponse,
  DebugLabRevealResponse,
  SanitizedDebugLabChallenge,
  SqlLabSubmitResponse,
  SqlLabRevealResponse,
  SanitizedSqlChallenge,
} from "@charan-interiors/contracts";
import {
  ConcludeSolutionCard,
  PracticeProblemCard,
  QuizPredictCheckCard,
  ReadinessVerdictCard,
  TeachingPlanCard,
} from "./teaching-practice";
import { textBesideCard } from "../state/modeMetadata";
import { introducesFlashcardsDeck, showsFlashcardReview } from "../state/flashcardsMessage";
import { TextWithCodeBlocks } from "./TextWithCodeBlocks";
import { parseGrillMeContent } from "./grillMe/grillMeParser";
import { GrillMeQuestionCard } from "./grillMe/GrillMeQuestionCard";
import { GrillMeBriefCard } from "./grillMe/GrillMeBriefCard";
import type {
  GrillMeBriefPayload,
  GrillMeDecision,
  GrillMeOption,
  GrillMeQuestionPayload,
} from "./grillMe/grillMeParser";
import { parseLearnContent, type LearnDraftPayload, type LearnTarget } from "./learn/learnParser";
import { LearnDraftCard } from "./learn/LearnDraftCard";
import { parseReviewContent } from "./review/reviewParser";
import { ReviewReportCard } from "./review/ReviewReportCard";
import { parseBoostContent } from "./boost/boostParser";
import { BoostBriefCard } from "./boost/BoostBriefCard";
import { parseBrowserContent } from "./browser/browserParser";
import { BrowserBriefCard } from "./browser/BrowserBriefCard";
import { FlashcardDeckSummary } from "./flashcards/FlashcardDeckSummary";
import { FlashcardReviewSession } from "./flashcards/FlashcardReviewSession";
import { introducesCodingChallenge } from "../state/codingChallengeMessage";
import {
  CodingChallengeDraftContext,
  CodingChallengeSession,
  type CodingChallengeDraftOwner,
} from "./coding-challenges/CodingChallengeSession";
import { shouldRenderInlineCodingChallenge } from "../state/codingChallengeDrafts";
import { DebugLabSession } from "./debug-lab";
import { TeachbackScorecard } from "./teachback";
import { SqlLabSession } from "./sql-lab";
import type { WorkspacePanelPayload } from "@charan-interiors/contracts";
import {
  EmbeddableRoadmapBlock,
  type ResolvedRoadmapBlockNode,
  type RoadmapBlockNodeAction,
} from "../../roadmaps/publicApi";
import { EmbeddableBenchmarkBoard } from "../../benchmarks/publicApi";
import type { LinkedThreadDocument } from "../../chapters/publicApi";
import { InlineChaptersEntryCard } from "./InlineChaptersEntryCard";

function introducesDebugLabChallenge(messages: readonly ChatMessage[], index: number): boolean {
  const challengeId = messages[index]?.debug?.challenge?.id;
  if (!challengeId) return false;
  for (let i = index - 1; i >= 0; i -= 1) {
    const previous = messages[i];
    if (previous?.role !== "assistant" || !previous.debug) continue;
    return previous.debug.challenge?.id !== challengeId;
  }
  return true;
}

function introducesSqlLabChallenge(messages: readonly ChatMessage[], index: number): boolean {
  const challengeId = messages[index]?.sql?.challenge?.id;
  if (!challengeId) return false;
  for (let i = index - 1; i >= 0; i -= 1) {
    const previous = messages[i];
    if (previous?.role !== "assistant" || !previous.sql) continue;
    return previous.sql.challenge?.id !== challengeId;
  }
  return true;
}

function extractPanelArtifactPayload(content: string): WorkspacePanelPayload | null {
  const mermaidMatch = /```mermaid\s*\n([\s\S]*?)```/i.exec(content);
  if (mermaidMatch?.[1]?.trim()) {
    return {
      kind: "artifact",
      format: "mermaid",
      title: "Mermaid Diagram",
      source: mermaidMatch[1].trim(),
    };
  }
  const htmlMatch = /```html\s*\n([\s\S]*?)```/i.exec(content);
  if (htmlMatch?.[1]?.trim()) {
    return {
      kind: "artifact",
      format: "html",
      title: "HTML Preview",
      source: htmlMatch[1].trim(),
    };
  }
  return null;
}
import type { PermissionDecision } from "../state/permissionGate";

function normalizeDocKey(raw: string | undefined): string {
  if (!raw) return "";
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9._:-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 200)
    .toLowerCase();
}

function pdfAttachmentMatchesLinkedDocument(
  file: { id?: string; name: string; storagePath?: string; mimeType?: string; type?: string },
  linkedDocument: { documentId: string; documentTitle: string }
): boolean {
  const isPdf = (file.mimeType || file.type) === "application/pdf" || /\.pdf$/i.test(file.name);
  if (!isPdf) return false;
  const linkedId = normalizeDocKey(linkedDocument.documentId);
  const candidateIds = [file.storagePath, file.id, file.name].map(normalizeDocKey).filter(Boolean);
  if (linkedId && candidateIds.includes(linkedId)) return true;
  const linkedTitle = linkedDocument.documentTitle.trim().toLowerCase();
  const fileName = file.name.trim().toLowerCase();
  return Boolean(linkedTitle && fileName && linkedTitle === fileName);
}

const MessageTimestamp: React.FC<{ timestamp?: string }> = ({ timestamp }) => {
  if (!timestamp) return null;
  const date = new Date(timestamp);
  const isValidDate = !Number.isNaN(date.getTime());
  return (
    <time
      data-message-timestamp="true"
      dateTime={isValidDate ? timestamp : undefined}
      title={isValidDate ? date.toLocaleString() : undefined}
      className="ml-1 text-[11px] leading-none text-[var(--text-muted,#808080)] tabular-nums"
    >
      {isValidDate
        ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
        : timestamp}
    </time>
  );
};

type MessageUploadProgress = {
  messageId: string;
  total: number;
  completed: number;
};

const MIN_SCROLL_ANCHOR_VISIBLE_PX = 16;
const MESSAGE_COLLAPSE_HEIGHT_PX = 320;

const CheckpointDivider: React.FC<{
  checkpoint?: { summary: string; coveredThroughSequence: number; createdAt: number } | null;
}> = ({ checkpoint }) => {
  const [expanded, setExpanded] = useState(false);
  return (
    <div data-testid="conversation-checkpoint-divider" className="my-1">
      <TimelineSeparator
        label="Session compacted"
        value={checkpoint ? `Through #${checkpoint.coveredThroughSequence}` : undefined}
        action={
          checkpoint?.summary ? (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              className="ml-1 text-[12px] font-medium text-neutral-500 hover:text-neutral-900 border-0 bg-transparent p-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 rounded"
            >
              {expanded ? "Hide" : "Summary"}
            </button>
          ) : undefined
        }
      />
      {expanded && checkpoint?.summary && (
        <p className="mx-auto mt-1 max-w-2xl rounded-[8px] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-[12px] leading-relaxed text-[var(--text-weak,#5c5c5c)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)] whitespace-pre-wrap">
          {checkpoint.summary}
        </p>
      )}
    </div>
  );
};

function stripSlashModePromptPrefix(text: string): {
  kind:
    | "grill-me"
    | "learn"
    | "teachback"
    | "practice"
    | "debug"
    | "review"
    | "boost"
    | "browser"
    | null;
  label: string;
  body: string;
} {
  const grillMatch = text.match(/^\/grill-me(?:\s+([\s\S]*))?$/i);
  if (grillMatch) {
    return { kind: "grill-me", label: "Grill me", body: (grillMatch[1] ?? "").trim() };
  }
  const legacyGrill =
    "Interview me with focused questions to align on requirements and edge cases before planning:";
  if (text.startsWith(legacyGrill)) {
    return { kind: "grill-me", label: "Grill me", body: text.slice(legacyGrill.length).trim() };
  }
  const learnMatch = text.match(/^\/learn(?:\s+([\s\S]*))?$/i);
  if (learnMatch) {
    return { kind: "learn", label: "Learn", body: (learnMatch[1] ?? "").trim() };
  }
  const legacyLearn = "Save this correction or setup as reusable guidance for future tasks:";
  if (text.startsWith(legacyLearn)) {
    return { kind: "learn", label: "Learn", body: text.slice(legacyLearn.length).trim() };
  }
  const reviewMatch = text.match(/^\/review(?:\s+([\s\S]*))?$/i);
  if (reviewMatch) {
    return { kind: "review", label: "Review", body: (reviewMatch[1] ?? "").trim() };
  }
  const legacyReview =
    "Review the recent changes for bugs, edge cases, security issues, and code quality:";
  if (text.startsWith(legacyReview)) {
    return { kind: "review", label: "Review", body: text.slice(legacyReview.length).trim() };
  }
  const boostMatch = text.match(/^\/boost(?:\s+([\s\S]*))?$/i);
  if (boostMatch) {
    return { kind: "boost", label: "Boost", body: (boostMatch[1] ?? "").trim() };
  }
  const legacyBoost =
    "Think deeply, plan strategically, and rigorously verify every step before concluding:";
  if (text.startsWith(legacyBoost)) {
    return { kind: "boost", label: "Boost", body: text.slice(legacyBoost.length).trim() };
  }
  const browserMatch = text.match(/^\/browser?(?:\s+([\s\S]*))?$/i);
  if (browserMatch) {
    return { kind: "browser", label: "Browser", body: (browserMatch[1] ?? "").trim() };
  }
  const legacyBrowser = "Use web/browser tools to complete this task:";
  if (text.startsWith(legacyBrowser)) {
    return { kind: "browser", label: "Browser", body: text.slice(legacyBrowser.length).trim() };
  }
  const teachbackMatch = text.match(/^\/teachback(?:\s+([\s\S]*))?$/i);
  if (teachbackMatch) {
    return { kind: "teachback", label: "Teach-back", body: (teachbackMatch[1] ?? "").trim() };
  }
  const practiceMatch = text.match(/^\/practice(?:\s+([\s\S]*))?$/i);
  if (practiceMatch) {
    return { kind: "practice", label: "Practice", body: (practiceMatch[1] ?? "").trim() };
  }
  const debugMatch = text.match(/^\/debug(?:\s+([\s\S]*))?$/i);
  if (debugMatch) {
    return { kind: "debug", label: "Debug", body: (debugMatch[1] ?? "").trim() };
  }
  return { kind: null, label: "", body: text };
}

function getMessageHighlightClass(
  activeRoundedClass: "rounded-2xl" | "rounded-xl",
  isActiveHighlight: boolean,
  isFindMatch: boolean
): string {
  if (isActiveHighlight) {
    return `${activeRoundedClass} ring-2 ring-neutral-400/80 ring-offset-4 ring-offset-[var(--surface-base,#ffffff)]`;
  }
  if (isFindMatch) {
    return "rounded-xl ring-1 ring-neutral-200 ring-offset-2 ring-offset-[var(--surface-base,#ffffff)]";
  }
  return "";
}

/** The height of the steps that are open in an answer. Closed ones have none. */
const openStepsHeight = (content: HTMLElement) =>
  [...content.querySelectorAll<HTMLElement>(".chat-work-block > .chat-activity-collapse")].reduce(
    (sum, step) => sum + step.offsetHeight,
    0
  );

/** Folds a long message. Steps that the reader opens neither make it long nor are cut off. */
const CollapsibleMessageContent: React.FC<{
  children: React.ReactNode;
  enabled: boolean;
  forceExpanded?: boolean;
}> = ({ children, enabled, forceExpanded = false }) => {
  const contentRef = React.useRef<HTMLDivElement>(null);
  const contentId = React.useId();
  /** Where the message is cut off when it is folded. Null for a short one. */
  const [foldAt, setFoldAt] = useState<number | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const isLong = foldAt !== null;
  const isCollapsed = !forceExpanded && enabled && isLong && !isExpanded;

  React.useEffect(() => {
    const content = contentRef.current;
    if (!content || !enabled) {
      setFoldAt(null);
      setIsExpanded(false);
      return;
    }

    const measure = () => {
      const nextFoldAt = MESSAGE_COLLAPSE_HEIGHT_PX + openStepsHeight(content);
      const nextIsLong = content.scrollHeight > nextFoldAt;
      setFoldAt(nextIsLong ? nextFoldAt : null);
      if (!nextIsLong) setIsExpanded(false);
    };

    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [enabled]);

  return (
    <div className="min-w-0 w-full">
      <div
        id={contentId}
        data-collapsed={isCollapsed ? "true" : undefined}
        onFocusCapture={() => {
          if (isCollapsed) setIsExpanded(true);
        }}
        className="min-w-0 w-full"
        style={
          isCollapsed
            ? {
                maxHeight: foldAt,
                overflow: "hidden",
                maskImage: "linear-gradient(to bottom, #000 calc(100% - 32px), transparent)",
                WebkitMaskImage: "linear-gradient(to bottom, #000 calc(100% - 32px), transparent)",
              }
            : undefined
        }
      >
        <div ref={contentRef}>{children}</div>
      </div>
      {isLong && enabled && (
        <button
          type="button"
          aria-label={isExpanded ? "Collapse message" : "Expand message"}
          aria-expanded={isExpanded}
          aria-controls={contentId}
          data-testid="message-collapse-toggle"
          onClick={() => setIsExpanded((current) => !current)}
          className="mt-1 inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
        >
          {isExpanded ? (
            <ChevronUp size={14} aria-hidden="true" />
          ) : (
            <ChevronDown size={14} aria-hidden="true" />
          )}
          <span>{isExpanded ? "Show less" : "Show more"}</span>
        </button>
      )}
    </div>
  );
};

function captureVisibleScrollAnchor(
  scrollContainer: HTMLElement,
  contentColumn: HTMLElement
): ScrollAnchor | null {
  const viewport = scrollContainer.getBoundingClientRect();
  const candidates = [
    ...contentColumn.querySelectorAll<HTMLElement>(".assistant-response-content > *"),
  ];

  const createAnchor = (element: HTMLElement): ScrollAnchor => {
    const normalizedText = element.textContent?.replace(/\s+/g, " ").trim() ?? "";
    const responseRoot = element.closest<HTMLElement>(".assistant-response-content");
    const messageRoot = element.closest<HTMLElement>("[data-message-id]");
    const messageId = messageRoot?.getAttribute("data-message-id");
    const anchorCandidates = responseRoot
      ? ([...responseRoot.children] as HTMLElement[])
      : candidates;
    const sameContentBlocks = anchorCandidates.filter(
      (candidate) =>
        candidate.tagName === element.tagName &&
        (candidate.textContent?.replace(/\s+/g, " ").trim() ?? "") === normalizedText
    );
    const occurrence = sameContentBlocks.indexOf(element);
    const blockIndex = anchorCandidates.indexOf(element);

    return {
      element,
      viewportOffset: element.getBoundingClientRect().top - viewport.top,
      resolveElement: () => {
        const currentMessage = messageId
          ? [...contentColumn.querySelectorAll<HTMLElement>("[data-message-id]")].find(
              (candidate) => candidate.getAttribute("data-message-id") === messageId
            )
          : messageRoot?.isConnected
            ? messageRoot
            : null;
        const currentResponse = responseRoot?.isConnected
          ? responseRoot
          : currentMessage?.querySelector<HTMLElement>(".assistant-response-content");
        const currentCandidates = currentResponse
          ? ([...currentResponse.children] as HTMLElement[])
          : [];
        const currentBlocks = currentCandidates.filter(
          (candidate) =>
            candidate.tagName === element.tagName &&
            (candidate.textContent?.replace(/\s+/g, " ").trim() ?? "") === normalizedText
        );
        if (occurrence >= 0 && currentBlocks[occurrence]) return currentBlocks[occurrence];
        if (blockIndex >= 0 && currentCandidates[blockIndex]) return currentCandidates[blockIndex];
        return currentMessage ?? null;
      },
    };
  };

  for (const element of candidates) {
    const bounds = element.getBoundingClientRect();
    const visibleHeight =
      Math.min(bounds.bottom, viewport.bottom) - Math.max(bounds.top, viewport.top);
    if (visibleHeight >= MIN_SCROLL_ANCHOR_VISIBLE_PX) {
      return createAnchor(element);
    }
  }

  for (const element of contentColumn.querySelectorAll<HTMLElement>("[data-message-id]")) {
    const bounds = element.getBoundingClientRect();
    const visibleHeight =
      Math.min(bounds.bottom, viewport.bottom) - Math.max(bounds.top, viewport.top);
    if (visibleHeight >= MIN_SCROLL_ANCHOR_VISIBLE_PX) {
      return createAnchor(element);
    }
  }

  return null;
}

interface MemoizedAssistantMessageBodyProps {
  messageId: string;
  content: string;
  activeRunKey?: string | undefined;
  isStreaming: boolean;
  isLatestResponse: boolean;
  isComplete: boolean;
  repairStatus: string | null;
  activities?: readonly LiveChatActivity[] | undefined;
  workLabel?: string | undefined;
  onSelectActionChip?: ((chipText: string, messageId: string) => void) | undefined;
  onSaveRecommendationAsTask?:
    ((recommendation: NonNullable<ComparisonTablePayload["recommendation"]>) => void) | undefined;
  onAnnotateCodeLines?:
    | ((annotation: {
        messageId: string;
        text: string;
        language: string;
        startLine: number;
        endLine: number;
      }) => void)
    | undefined;
  interactiveUiStateUserId?: string | undefined;
  interactiveUiStateConversationId?: string | undefined;
}

const MemoizedAssistantMessageBody = React.memo(
  function MemoizedAssistantMessageBody({
    messageId,
    content,
    activeRunKey,
    isStreaming,
    isLatestResponse,
    isComplete,
    repairStatus,
    activities,
    workLabel,
    onSelectActionChip,
    onSaveRecommendationAsTask,
    onAnnotateCodeLines,
    interactiveUiStateUserId,
    interactiveUiStateConversationId,
  }: MemoizedAssistantMessageBodyProps) {
    const liveRunKey = isStreaming && isLatestResponse ? activeRunKey : undefined;
    const getStreamedContentSnapshot = () =>
      liveRunKey ? chatRunStore.getStreamingContent(liveRunKey) : "";
    const getLiveActivitiesSnapshot = () =>
      liveRunKey ? chatRunStore.getStreamingActivities(liveRunKey) : undefined;
    const liveActivities = React.useSyncExternalStore(
      chatRunStore.subscribeContent,
      getLiveActivitiesSnapshot,
      getLiveActivitiesSnapshot
    );
    const streamedContent = React.useSyncExternalStore(
      chatRunStore.subscribeContent,
      getStreamedContentSnapshot,
      getStreamedContentSnapshot
    );
    const getWaitingNotesSnapshot = () =>
      liveRunKey ? chatRunStore.getWaitingNotes(liveRunKey) : undefined;
    const waitingNotes = React.useSyncExternalStore(
      chatRunStore.subscribe,
      getWaitingNotesSnapshot,
      getWaitingNotesSnapshot
    );
    const displayContent = liveRunKey && streamedContent.length > 0 ? streamedContent : content;
    const onSelectActionChipRef = React.useRef(onSelectActionChip);
    onSelectActionChipRef.current = onSelectActionChip;
    const onSaveRecommendationRef = React.useRef(onSaveRecommendationAsTask);
    onSaveRecommendationRef.current = onSaveRecommendationAsTask;
    const onAnnotateRef = React.useRef(onAnnotateCodeLines);
    onAnnotateRef.current = onAnnotateCodeLines;

    const handleSelectSuggestion = React.useCallback(
      (prompt: string) => {
        onSelectActionChipRef.current?.(prompt, messageId);
      },
      [messageId]
    );

    const handleSaveRecommendation = React.useCallback(
      (recommendation: NonNullable<ComparisonTablePayload["recommendation"]>) => {
        onSaveRecommendationRef.current?.(recommendation);
      },
      []
    );

    const handleAnnotateCodeLines = React.useCallback(
      (annotation: { text: string; language: string; startLine: number; endLine: number }) => {
        onAnnotateRef.current?.({ messageId, ...annotation });
      },
      [messageId]
    );

    const interactiveUiStateScope = React.useMemo(
      () =>
        interactiveUiStateUserId &&
        interactiveUiStateConversationId &&
        !interactiveUiStateConversationId.startsWith("chat-")
          ? {
              userId: interactiveUiStateUserId,
              conversationId: interactiveUiStateConversationId,
              messageId,
            }
          : undefined,
      [interactiveUiStateConversationId, interactiveUiStateUserId, messageId]
    );

    return (
      <AssistantResponse
        content={displayContent}
        isStreaming={isStreaming}
        isLatestResponse={isLatestResponse}
        isComplete={isComplete}
        repairStatus={repairStatus}
        activities={liveActivities ?? activities}
        waitingNotes={waitingNotes}
        workLabel={workLabel}
        runStartedAt={liveRunKey ? chatRunStore.getRun(liveRunKey)?.startedAt : undefined}
        onSelectSuggestion={onSelectActionChip ? handleSelectSuggestion : undefined}
        onSaveRecommendationAsTask={
          onSaveRecommendationAsTask ? handleSaveRecommendation : undefined
        }
        onAnnotateCodeLines={onAnnotateCodeLines ? handleAnnotateCodeLines : undefined}
        interactiveUiStateScope={interactiveUiStateScope}
        showSpeechPlayback={false}
      />
    );
  },
  (prev, next) =>
    prev.messageId === next.messageId &&
    prev.content === next.content &&
    prev.activeRunKey === next.activeRunKey &&
    prev.isStreaming === next.isStreaming &&
    prev.isLatestResponse === next.isLatestResponse &&
    prev.isComplete === next.isComplete &&
    prev.repairStatus === next.repairStatus &&
    prev.activities === next.activities &&
    prev.workLabel === next.workLabel &&
    prev.interactiveUiStateUserId === next.interactiveUiStateUserId &&
    prev.interactiveUiStateConversationId === next.interactiveUiStateConversationId &&
    Boolean(prev.onSelectActionChip) === Boolean(next.onSelectActionChip) &&
    Boolean(prev.onSaveRecommendationAsTask) === Boolean(next.onSaveRecommendationAsTask) &&
    Boolean(prev.onAnnotateCodeLines) === Boolean(next.onAnnotateCodeLines)
);

interface ChatMessagesProps {
  messages: ChatMessage[];
  checkpoint?: { summary: string; coveredThroughSequence: number; createdAt: number } | null;
  isCompacting?: boolean;
  compactionStatus?: string;
  onCancelCompaction?: () => void;
  isThinking: boolean;
  isResponding: boolean;
  thinkingElapsedSeconds: number;
  thinkingProgress?: LiveChatProgress | null;
  navigationHighlightId?: string | null;
  findMatchedMessageIds?: ReadonlySet<string>;
  activeFindMessageId?: string | null;
  visualRepairStatus?: string | null;
  thinkingLabel?: string;
  imageUploadProgress?: MessageUploadProgress | null;
  onSelectActionChip?: (chipText: string, messageId: string) => void;
  /** Sends the learner's answer to a /teaching question card. */
  onSubmitQuestionAnswer?: (text: string, answer: QuestionAnswerSubmission) => void;
  onGrillMeSelectOption?: (option: GrillMeOption, payload: GrillMeQuestionPayload) => void;
  onGrillMeSkipQuestion?: (payload: GrillMeQuestionPayload) => void;
  onGrillMeExplainTradeoff?: (payload: GrillMeQuestionPayload) => void;
  onGrillMeProceedToPlan?: (brief: GrillMeBriefPayload) => void;
  onGrillMeReopenDecision?: (decision: GrillMeDecision, brief: GrillMeBriefPayload) => void;
  onGrillMeAskOneMore?: (brief: GrillMeBriefPayload) => void;
  onSaveLearnDraft?: (
    target: LearnTarget,
    draft: LearnDraftPayload,
    ruleText: string
  ) => Promise<void>;
  onOpenLearnTarget?: (target: LearnTarget) => void;
  onFocusComposer?: () => void;
  /** Sends the learner's attempt on an active /practice problem card. */
  onSubmitPracticeAttempt?: (text: string, attempt: PracticeAttemptSubmission) => void;
  /** The cards of this chat as they are now. */
  flashcardDeck?: FlashcardsMetadata | undefined;
  /** Reveals a single flashcard back from the backend after explicit learner action. */
  onRevealFlashcard?: (cardId: string) => Promise<string>;
  /** Saves the rating of a card; `flashcardDeck` then has the next one. */
  onRateFlashcard?: (card: LearnerFlashcard, rating: ReviewRating) => Promise<void>;
  /** Runs learner code for an owned coding challenge and returns the grade. */
  onSubmitCodingCode?: (
    challengeId: string,
    code: string
  ) => Promise<CodingChallengeSubmitResponse>;
  /** Reveals the model solution for an owned coding challenge. */
  onRevealCodingSolution?: (challengeId: string) => Promise<CodingChallengeRevealResponse>;
  /** After a coding submission is graded: sends it to Sara so she responds. */
  onCodingGraded?: (challenge: SanitizedCodingChallenge, code: string) => void;
  /** Runs learner patch for an owned /debug challenge and returns the grade. */
  onSubmitDebugPatch?: (
    challengeId: string,
    code: string,
    hypothesis?: string
  ) => Promise<DebugLabSubmitResponse>;
  /** Reveals the reference fix for an owned /debug challenge. */
  onRevealDebugFix?: (challengeId: string) => Promise<DebugLabRevealResponse>;
  /** After a debug patch is graded: sends it to Sara so she responds. */
  onDebugGraded?: (challenge: SanitizedDebugLabChallenge, code: string) => void;
  /** Runs learner SQL query for an owned /sql challenge and returns the grade. */
  onSubmitSqlQuery?: (challengeId: string, sql: string) => Promise<SqlLabSubmitResponse>;
  /** Reveals the reference SQL for an owned /sql challenge. */
  onRevealSqlQuery?: (challengeId: string) => Promise<SqlLabRevealResponse>;
  /** After a SQL query is graded: sends it to Sara so she responds. */
  onSqlGraded?: (challenge: SanitizedSqlChallenge, sql: string) => void;
  /** Challenge rendered in the active workspace; its inline editor is suppressed while docked. */
  activeCodingWorkspaceChallengeId?: string | null | undefined;
  activeSqlWorkspaceChallengeId?: string | null | undefined;
  activeFlashcardsDeckId?: string | null | undefined;
  /** Stable saved-conversation or temporary-run key for coding session remounts. */
  codingChallengeConversationKey?: string | undefined;
  /** Shared in-memory owner for inline and docked coding presentations. */
  codingChallengeDraftOwner?: CodingChallengeDraftOwner | null | undefined;
  /** Opens an embeddable roadmap block or benchmark board in the right-side workspace panel. */
  onOpenWorkspacePanel?: (payload: WorkspacePanelPayload) => void;
  /** Autonomous or user-overridden task presentation (`"inline"` vs docked `"panel"`). */
  taskPlanPresentation?: TaskPlanPresentation | undefined;
  /** True while the docked task side panel is currently visible for the live plan. */
  isTaskPanelOpen?: boolean | undefined;
  /** Opens a live or archived task plan in the docked right-side panel. */
  onOpenTaskPanel?: ((tasks: readonly ChatProgressTask[], isArchived: boolean) => void) | undefined;
  /** Handles 1-click node actions (Explain, Diagnose, Practice, Flashcards) on roadmap blocks. */
  onRoadmapNodeAction?: (action: RoadmapBlockNodeAction, node: ResolvedRoadmapBlockNode) => void;
  onSaveRecommendationAsTask?: (
    recommendation: NonNullable<ComparisonTablePayload["recommendation"]>
  ) => void;
  onContinueFromSelection?: (text: string, messageId: string) => void;
  /** "Add to Notes": appends tutor text to the conversation's notes without opening them. */
  onAddToNotes?: (text: string, messageId: string) => void;
  /** Opens the Save-to-Memory modal pre-filled with a user or assistant message. */
  onSaveToMemory?: (content: string, role: "user" | "assistant") => void;
  onAnnotateCodeLines?: (annotation: {
    messageId: string;
    text: string;
    language: string;
    startLine: number;
    endLine: number;
  }) => void;
  onEditMessage?: (messageId: string, currentContent: string) => void;
  onRevertMessage?: (messageId: string) => void;
  userBranchMeta?: Record<string, { currentIndex: number; total: number }>;
  onSelectUserBranch?: (messageId: string, targetIndex: number) => void;
  onRetryMessage?: (messageId: string, payload: NonNullable<ChatMessage["retryPayload"]>) => void;
  onRegenerateMessage?: (messageId: string) => void;
  /** Shown at the end of the chat. */
  afterMessages?: React.ReactNode;
  onSelectResponseVersion?: (messageId: string, versionIndex: number) => void;
  onMessageFeedback?: (messageId: string, rating: "up" | "down" | null) => void;
  onOpenReviewPane?: (messageId?: string) => void;
  onOpenSourcesPane?: (message: ChatMessage) => void;
  onApproveArtifact?: (message: ChatMessage) => void;
  onRequestArtifactChanges?: (message: ChatMessage, feedback: string) => void;
  retryState?: TurnRetryState | null;
  onStopRetry?: () => void;
  onForkFromMessage?: (messageId: string) => void;
  onRefinePromptFromMiss?: (
    originatingPrompt: string,
    missFeedback: PromptGenieMissFeedback,
    messageId: string
  ) => void;
  forkingMessageId?: string | null;
  onLoadAttachmentPreview?: (
    messageId: string,
    attachmentIndex: number,
    storagePath: string,
    mimeType: string
  ) => Promise<string | undefined>;
  onSaveArtifact?: (message: ChatMessage) => Promise<boolean | void>;
  onInspectAgent?: (swarmId: string, agentId: string) => void;
  inspectorAgentId?: string | null;
  inspectorSwarmId?: string | null;
  onCloseInspector?: () => void;
  onCancelAgent?: (swarmId: string, agentId: string) => Promise<boolean>;
  onRetryAgent?: (swarmId: string, agentId: string) => void;
  awaitingApprovalAgentIds?: ReadonlySet<string>;
  /** The live run's pending permission request, shown on the subagent row that asked. */
  pendingPermission?: ChatPermissionRequest | null;
  onPermissionDecision?: (
    decision: PermissionDecision,
    permissionId?: string,
    formValues?: Record<string, ChatElicitationValue>
  ) => void;
  onResizeAgentPreview?: (event: React.PointerEvent<HTMLDivElement>) => void;
  showInlineAgentPreview?: boolean;
  renderMessageSupplement?: (message: ChatMessage) => React.ReactNode;
  interactiveUiStateUserId?: string;
  interactiveUiStateConversationId?: string;
  teamPresets?: readonly TeamPreset[];
  activeTeamPresetId?: string | null;
  onSelectiveRerun?: (params: {
    swarmId: string;
    teamPresetId: string;
    disputedMemberIds: string[];
    instruction?: string;
  }) => Promise<SelectiveRerunClientResult>;
  activeRunKey?: string;
  linkedDocument?: LinkedThreadDocument | null;
  onOpenChapters?: () => void;
  onOpenPageInChapters?: (pageNumber: number) => void;
}

const REFINE_MISS_OPTIONS: ReadonlyArray<{ reason: PromptGenieMissReason; label: string }> = [
  { reason: "too_verbose", label: "Too verbose" },
  { reason: "missed_constraint", label: "Missed constraint" },
  { reason: "wrong_format", label: "Wrong format" },
  { reason: "ignored_attachment", label: "Ignored attachment" },
  { reason: "too_shallow", label: "Too shallow" },
];

function findOriginatingUserPrompt(
  messages: readonly ChatMessage[],
  assistantIndex: number
): string | null {
  for (let i = assistantIndex - 1; i >= 0; i -= 1) {
    const candidate = messages[i];
    if (candidate?.role === "user" && candidate.content.trim().length > 0) {
      return candidate.content;
    }
  }
  return null;
}

function isSupersededUnansweredUserMessage(
  messages: readonly ChatMessage[],
  messageIndex: number
): boolean {
  const message = messages[messageIndex];
  const nextMsg = messages[messageIndex + 1];
  if (!message || message.role !== "user" || nextMsg?.role !== "user") {
    return false;
  }
  return !message.attachments?.length && !message.quotes?.length;
}

/**
 * Puts a menu on the side of its button with more room and keeps it inside: the header and the
 * composer cover whatever is beyond.
 */
function placeMenu(button: HTMLElement, messageArea: HTMLElement): React.CSSProperties {
  const area = pageRect(messageArea);
  const { top, bottom } = pageRect(button);
  const above = top - area.top - 12;
  const below = area.bottom - bottom - 12;
  return below > above
    ? { top: "100%", marginTop: 6, maxHeight: below }
    : { bottom: "100%", marginBottom: 6, maxHeight: above };
}

function readScrollMetrics({ scrollHeight, scrollTop, clientHeight }: HTMLElement): ScrollMetrics {
  return { scrollHeight, scrollTop, clientHeight };
}

export const ChatMessages: React.FC<ChatMessagesProps> = React.memo(
  ({
    messages,
    checkpoint = null,
    isCompacting = false,
    compactionStatus = "",
    onCancelCompaction,
    isThinking,
    isResponding,
    thinkingElapsedSeconds,
    thinkingProgress = null,
    navigationHighlightId = null,
    findMatchedMessageIds,
    activeFindMessageId = null,
    visualRepairStatus = null,
    thinkingLabel = "Thinking",
    imageUploadProgress,
    onSelectActionChip,
    onGrillMeSelectOption,
    onGrillMeSkipQuestion,
    onGrillMeExplainTradeoff,
    onGrillMeProceedToPlan,
    onGrillMeReopenDecision,
    onGrillMeAskOneMore,
    onSaveLearnDraft,
    onOpenLearnTarget,
    onFocusComposer,
    onSubmitQuestionAnswer,
    onSubmitPracticeAttempt,
    flashcardDeck,
    onRevealFlashcard,
    onRateFlashcard,
    onSubmitCodingCode,
    onRevealCodingSolution,
    onCodingGraded,
    onSubmitDebugPatch,
    onRevealDebugFix,
    onDebugGraded,
    onSubmitSqlQuery,
    onRevealSqlQuery,
    onSqlGraded,
    activeCodingWorkspaceChallengeId = null,
    activeSqlWorkspaceChallengeId = null,
    activeFlashcardsDeckId = null,
    codingChallengeConversationKey,
    codingChallengeDraftOwner = null,
    onOpenWorkspacePanel,
    taskPlanPresentation = "inline",
    isTaskPanelOpen = false,
    onOpenTaskPanel,
    onRoadmapNodeAction,
    onSaveRecommendationAsTask,
    onContinueFromSelection,
    onAddToNotes,
    onSaveToMemory,
    onAnnotateCodeLines,
    onEditMessage,
    onRevertMessage,
    userBranchMeta,
    onSelectUserBranch,
    onRetryMessage,
    onRegenerateMessage,
    afterMessages,
    onSelectResponseVersion,
    onMessageFeedback,
    onOpenReviewPane,
    onOpenSourcesPane,
    onApproveArtifact,
    onRequestArtifactChanges,
    retryState = null,
    onStopRetry,
    onForkFromMessage,
    onRefinePromptFromMiss,
    forkingMessageId = null,
    onLoadAttachmentPreview,
    onSaveArtifact,
    onInspectAgent,
    inspectorAgentId,
    inspectorSwarmId,
    onCloseInspector,
    onCancelAgent,
    onRetryAgent,
    awaitingApprovalAgentIds,
    pendingPermission = null,
    onPermissionDecision,
    onResizeAgentPreview,
    showInlineAgentPreview = true,
    renderMessageSupplement,
    interactiveUiStateUserId,
    interactiveUiStateConversationId,
    teamPresets,
    activeTeamPresetId,
    onSelectiveRerun,
    activeRunKey,
    linkedDocument = null,
    onOpenChapters,
    onOpenPageInChapters,
  }) => {
    const checkpointBoundaryMessageId = checkpoint
      ? messages.find((message) => (message.sequence ?? -1) > checkpoint.coveredThroughSequence)?.id
      : undefined;
    let latestPdfMessageId: string | undefined;
    if (onOpenChapters && linkedDocument) {
      for (let idx = messages.length - 1; idx >= 0; idx -= 1) {
        const candidate = messages[idx];
        if (
          candidate?.role === "user" &&
          candidate.attachments?.some((file) =>
            pdfAttachmentMatchesLinkedDocument(file, linkedDocument)
          )
        ) {
          latestPdfMessageId = candidate.id;
          break;
        }
      }
    }
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [copyFailedId, setCopyFailedId] = useState<string | null>(null);
    const [expandedSourcesId, setExpandedSourcesId] = useState<string | null>(null);
    const [expandedDiffTurnIds, setExpandedDiffTurnIds] = useState<Record<string, boolean>>({});
    const [showAllDiffTurnIds, setShowAllDiffTurnIds] = useState<Record<string, boolean>>({});
    const [openMoreMenuId, setOpenMoreMenuId] = useState<string | null>(null);
    const [openRefineMissId, setOpenRefineMissId] = useState<string | null>(null);
    const [responseMenuPlace, setResponseMenuPlace] = useState<React.CSSProperties>();
    const [readAloudId, setReadAloudId] = useState<string | null>(null);
    const [feedbackDraftMessageId, setFeedbackDraftMessageId] = useState<string | null>(null);
    const [feedbackDraftText, setFeedbackDraftText] = useState("");

    React.useEffect(() => {
      if (!openMoreMenuId) return;
      const handlePointerDown = (event: PointerEvent) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest("[data-assistant-more-menu], [data-user-more-menu]")) return;
        setOpenMoreMenuId(null);
      };
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") setOpenMoreMenuId(null);
      };
      document.addEventListener("pointerdown", handlePointerDown);
      document.addEventListener("keydown", handleKeyDown);
      return () => {
        document.removeEventListener("pointerdown", handlePointerDown);
        document.removeEventListener("keydown", handleKeyDown);
      };
    }, [openMoreMenuId]);

    React.useEffect(() => {
      if (!openRefineMissId) return;
      const handlePointerDown = (event: PointerEvent) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest("[data-assistant-refine-miss-menu]")) return;
        setOpenRefineMissId(null);
      };
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setOpenRefineMissId(null);
        }
      };
      document.addEventListener("pointerdown", handlePointerDown);
      document.addEventListener("keydown", handleKeyDown, true);
      return () => {
        document.removeEventListener("pointerdown", handlePointerDown);
        document.removeEventListener("keydown", handleKeyDown, true);
      };
    }, [openRefineMissId]);
    const [selectionCopied, setSelectionCopied] = useState(false);
    const [selectionCopyFailed, setSelectionCopyFailed] = useState(false);
    const [selectedResponse, setSelectedResponse] = useState<{
      text: string;
      messageId: string;
      left: number;
      top: number;
    } | null>(null);
    const copyFeedbackTimerRef = React.useRef<number | null>(null);
    const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
    const [editingText, setEditingText] = useState<string>("");
    const editTextareaRef = React.useRef<HTMLTextAreaElement>(null);
    const scrollContainerRef = React.useRef<HTMLDivElement>(null);
    const contentColumnRef = React.useRef<HTMLDivElement>(null);
    const manualScrollAnchorRef = React.useRef<ScrollAnchor | null>(null);
    const [showJumpToLatest, setShowJumpToLatest] = useState(false);
    const [savingArtifactId, setSavingArtifactId] = useState<string | null>(null);
    const [savedArtifactIds, setSavedArtifactIds] = useState<Set<string>>(() => new Set());
    const [artifactSaveErrorId, setArtifactSaveErrorId] = useState<string | null>(null);
    const [activeLightboxImage, setActiveLightboxImage] = useState<{
      src: string;
      alt: string;
      fileName?: string;
      fileSize?: string;
    } | null>(null);
    const [visibleModelIds, setVisibleModelIds] = useState<Set<string>>(() => new Set());
    const streamingAssistantIdsRef = React.useRef<Set<string>>(new Set());
    const transientModelTimersRef = React.useRef<Map<string, number>>(new Map());

    React.useEffect(() => {
      for (const message of messages) {
        if (message.role !== "assistant") continue;
        if (message.isStreaming) {
          streamingAssistantIdsRef.current.add(message.id);
        } else if (message.model && streamingAssistantIdsRef.current.has(message.id)) {
          streamingAssistantIdsRef.current.delete(message.id);
          setVisibleModelIds((prev) => {
            const next = new Set(prev);
            next.add(message.id);
            return next;
          });
          const existingTimer = transientModelTimersRef.current.get(message.id);
          if (existingTimer !== undefined) {
            window.clearTimeout(existingTimer);
          }
          const timerId = window.setTimeout(() => {
            transientModelTimersRef.current.delete(message.id);
            setVisibleModelIds((prev) => {
              if (!prev.has(message.id)) return prev;
              const next = new Set(prev);
              next.delete(message.id);
              return next;
            });
          }, 2800);
          transientModelTimersRef.current.set(message.id, timerId);
        }
      }
    }, [messages]);

    React.useEffect(
      () => () => {
        for (const t of transientModelTimersRef.current.values()) {
          window.clearTimeout(t);
        }
        transientModelTimersRef.current.clear();
      },
      []
    );

    const lastAssistantMessageId = [...messages]
      .reverse()
      .find((message) => message.role === "assistant")?.id;
    const latestUserMessageId = [...messages]
      .reverse()
      .find((message) => message.role === "user")?.id;
    const latestMessage = messages[messages.length - 1];
    const isGeneratingLatest = isThinking || Boolean(latestMessage?.isStreaming);
    const followLatestRef = React.useRef<FollowLatestState>({
      shouldFollow: true,
      observedUserMessageId: latestUserMessageId,
    });
    const prefersReducedMotion = usePrefersReducedMotion();
    const followScrollRafRef = React.useRef<number | null>(null);
    const isProgrammaticScrollRef = React.useRef(false);
    const lastScrollRef = React.useRef<ScrollMetrics>({
      scrollHeight: 0,
      scrollTop: 0,
      clientHeight: 0,
    });
    const programmaticScrollCleanupRef = React.useRef<(() => void) | null>(null);
    const touchStartYRef = React.useRef<number | null>(null);

    const clearProgrammaticScroll = React.useCallback(() => {
      programmaticScrollCleanupRef.current?.();
      programmaticScrollCleanupRef.current = null;
      isProgrammaticScrollRef.current = false;
    }, []);

    const setScrollTopProgrammatically = React.useCallback(
      (scrollContainer: HTMLDivElement, top: number) => {
        clearProgrammaticScroll();
        isProgrammaticScrollRef.current = true;
        scrollContainer.scrollTop = top;
        lastScrollRef.current = readScrollMetrics(scrollContainer);
        const rafId = window.requestAnimationFrame(() => {
          isProgrammaticScrollRef.current = false;
          programmaticScrollCleanupRef.current = null;
        });
        programmaticScrollCleanupRef.current = () => window.cancelAnimationFrame(rafId);
      },
      [clearProgrammaticScroll]
    );

    const scrollToBottomSmoothly = React.useCallback(
      (scrollContainer: HTMLDivElement) => {
        clearProgrammaticScroll();
        isProgrammaticScrollRef.current = true;
        const onScrollEnd = () => {
          clearProgrammaticScroll();
        };
        const timerId = window.setTimeout(onScrollEnd, 600);
        scrollContainer.addEventListener("scrollend", onScrollEnd, { once: true });
        programmaticScrollCleanupRef.current = () => {
          window.clearTimeout(timerId);
          scrollContainer.removeEventListener("scrollend", onScrollEnd);
        };
        scrollContainer.scrollTo({ top: scrollContainer.scrollHeight, behavior: "smooth" });
      },
      [clearProgrammaticScroll]
    );

    const disengageAutoFollow = React.useCallback(() => {
      if (!followLatestRef.current.shouldFollow) return;
      if (followScrollRafRef.current !== null) {
        window.cancelAnimationFrame(followScrollRafRef.current);
        followScrollRafRef.current = null;
      }
      clearProgrammaticScroll();
      followLatestRef.current = { ...followLatestRef.current, shouldFollow: false };
      const scrollContainer = scrollContainerRef.current;
      const contentColumn = contentColumnRef.current;
      if (scrollContainer && contentColumn) {
        manualScrollAnchorRef.current = captureVisibleScrollAnchor(scrollContainer, contentColumn);
      }
      if (!scrollContainer || scrollContainer.scrollHeight - scrollContainer.clientHeight > 1) {
        setShowJumpToLatest(true);
      }
    }, [clearProgrammaticScroll]);

    const jumpTargetId = navigationHighlightId ?? activeFindMessageId;
    React.useLayoutEffect(() => {
      const scrollContainer = scrollContainerRef.current;
      if (!jumpTargetId || !scrollContainer) return;
      const target = scrollContainer.querySelector(
        `[data-message-id="${CSS.escape(jumpTargetId)}"]`
      );
      // Following would cancel the jump before it gets going.
      if (
        target &&
        target.getBoundingClientRect().top < scrollContainer.getBoundingClientRect().top
      ) {
        disengageAutoFollow();
      }
    }, [disengageAutoFollow, jumpTargetId]);

    const scheduleFollowBottom = React.useCallback(() => {
      if (followScrollRafRef.current !== null) return;
      let last = performance.now();
      const step = (now: number) => {
        followScrollRafRef.current = null;
        const scrollContainer = scrollContainerRef.current;
        if (!scrollContainer || !followLatestRef.current.shouldFollow) return;
        setShowJumpToLatest((prev) => (prev ? false : prev));
        const { scrollHeight, clientHeight, scrollTop } = scrollContainer;
        if (scrollHeight - clientHeight - scrollTop <= 1) return;
        const elapsed = Math.max(0, now - last);
        last = now;
        setScrollTopProgrammatically(
          scrollContainer,
          prefersReducedMotion ? scrollHeight : nextFollowScrollTop(scrollContainer, elapsed)
        );
        if (lastScrollRef.current.scrollTop > scrollTop) {
          followScrollRafRef.current = window.requestAnimationFrame(step);
        }
      };
      followScrollRafRef.current = window.requestAnimationFrame(step);
    }, [prefersReducedMotion, setScrollTopProgrammatically]);

    React.useEffect(
      () => () => {
        if (followScrollRafRef.current !== null) {
          window.cancelAnimationFrame(followScrollRafRef.current);
          followScrollRafRef.current = null;
        }
        clearProgrammaticScroll();
      },
      [clearProgrammaticScroll]
    );

    React.useEffect(() => {
      const scrollContainer = scrollContainerRef.current;
      if (!scrollContainer) return;
      const nextFollow = rearmFollowForNewUserTurn(followLatestRef.current, latestUserMessageId);
      if (nextFollow !== followLatestRef.current) {
        followLatestRef.current = nextFollow;
        manualScrollAnchorRef.current = null;
      }
      if (followLatestRef.current.shouldFollow) {
        if (isThinking || latestMessage?.isStreaming) {
          scheduleFollowBottom();
        } else {
          scrollToBottomSmoothly(scrollContainer);
          setShowJumpToLatest((prev) => (prev ? false : prev));
        }
      }
    }, [
      messages.length,
      latestUserMessageId,
      latestMessage?.id,
      latestMessage?.content,
      latestMessage?.isStreaming,
      isThinking,
      scheduleFollowBottom,
      scrollToBottomSmoothly,
    ]);

    React.useEffect(() => {
      const contentColumn = contentColumnRef.current;
      const scrollContainer = scrollContainerRef.current;
      if (!contentColumn || !scrollContainer || typeof ResizeObserver === "undefined") return;

      const resizeObserver = new ResizeObserver(() => {
        const canScroll = scrollContainer.scrollHeight - scrollContainer.clientHeight > 1;
        if (!canScroll) {
          followLatestRef.current = { ...followLatestRef.current, shouldFollow: true };
          manualScrollAnchorRef.current = null;
          lastScrollRef.current = readScrollMetrics(scrollContainer);
          setShowJumpToLatest((prev) => (prev ? false : prev));
          return;
        }
        if (followLatestRef.current.shouldFollow) {
          scheduleFollowBottom();
          return;
        }

        const anchor = manualScrollAnchorRef.current;
        if (!anchor) return;
        preserveScrollAnchor(scrollContainer, anchor, pageZoom());
        lastScrollRef.current = readScrollMetrics(scrollContainer);
      });
      resizeObserver.observe(contentColumn);
      resizeObserver.observe(scrollContainer);
      return () => resizeObserver.disconnect();
    }, [scheduleFollowBottom]);

    const handleMessagesScroll = () => {
      const scrollContainer = scrollContainerRef.current;
      const contentColumn = contentColumnRef.current;
      if (!scrollContainer || !contentColumn) return;
      const previousScroll = lastScrollRef.current;
      lastScrollRef.current = readScrollMetrics(scrollContainer);
      const isOwnCorrection = lastScrollRef.current.scrollTop === previousScroll.scrollTop;
      // Taking a new anchor after each correction would let their rounding errors add up.
      if (manualScrollAnchorRef.current && isOwnCorrection) return;
      followLatestRef.current = applyManualScrollFollow(
        followLatestRef.current,
        previousScroll,
        lastScrollRef.current
      );
      const isFollowing = followLatestRef.current.shouldFollow;
      if (isProgrammaticScrollRef.current) {
        if (isFollowing) return;
        clearProgrammaticScroll();
      }
      const canScroll = lastScrollRef.current.scrollHeight - lastScrollRef.current.clientHeight > 1;
      if (!canScroll) {
        followLatestRef.current = { ...followLatestRef.current, shouldFollow: true };
        manualScrollAnchorRef.current = null;
        setShowJumpToLatest((prev) => (prev ? false : prev));
        updateSelectedResponse();
        return;
      }
      manualScrollAnchorRef.current = isFollowing
        ? null
        : captureVisibleScrollAnchor(scrollContainer, contentColumn);
      setShowJumpToLatest((prev) => (prev === !isFollowing ? prev : !isFollowing));
      updateSelectedResponse();
    };

    const jumpToLatest = () => {
      const scrollContainer = scrollContainerRef.current;
      if (!scrollContainer) return;
      followLatestRef.current = { ...followLatestRef.current, shouldFollow: true };
      manualScrollAnchorRef.current = null;
      scrollToBottomSmoothly(scrollContainer);
      setShowJumpToLatest(false);
    };

    React.useEffect(
      () => () => {
        if (copyFeedbackTimerRef.current !== null) {
          window.clearTimeout(copyFeedbackTimerRef.current);
        }
      },
      []
    );

    const updateSelectedResponse = () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || !selection.toString().trim()) {
        setSelectedResponse(null);
        return;
      }
      const range = selection.getRangeAt(0);
      const node = range.commonAncestorContainer;
      const element = node instanceof Element ? node : node.parentElement;
      const response = element?.closest(".assistant-response-content");
      const message = response?.closest<HTMLElement>("[data-message-id]");
      const rect = pageRect(range);
      if (!response || !message?.dataset.messageId || rect.width === 0 || rect.height === 0) {
        setSelectedResponse(null);
        return;
      }
      // The toolbar is centred on the words; this keeps it on the page.
      const halfToolbar = 200;
      setSelectedResponse({
        text: selection.toString().trim(),
        messageId: message.dataset.messageId,
        left: Math.max(
          halfToolbar,
          Math.min(rect.left + rect.width / 2, pageSize().width - halfToolbar)
        ),
        top: Math.max(rect.top - 50, 8),
      });
    };

    const userModelSwitchNames = React.useMemo(() => {
      const prevAssistantModels: Array<string | undefined> = new Array(messages.length);
      const nextAssistantModels: Array<string | undefined> = new Array(messages.length);
      let lastModel: string | undefined;
      for (let i = 0; i < messages.length; i += 1) {
        prevAssistantModels[i] = lastModel;
        if (messages[i]?.role === "assistant" && messages[i]?.model) {
          lastModel = messages[i]!.model;
        }
      }
      let nextModel: string | undefined;
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        nextAssistantModels[i] = nextModel;
        if (messages[i]?.role === "assistant" && messages[i]?.model) {
          nextModel = messages[i]!.model;
        }
      }
      return messages.map((msg, i) => {
        if (msg.role !== "user" || messages[i - 1]?.role === "user") return undefined;
        const prevM = prevAssistantModels[i];
        const nextM = nextAssistantModels[i];
        if (!prevM || !nextM || prevM === nextM) return undefined;
        return getModelMeta(nextM).name;
      });
    }, [messages]);

    const clearSelectedResponse = () => {
      window.getSelection()?.removeAllRanges();
      setSelectedResponse(null);
      setSelectionCopied(false);
      setSelectionCopyFailed(false);
    };

    const handleCopy = async (id: string, text: string) => {
      try {
        await writeTextToClipboard(text);
        setCopiedId(id);
        setCopyFailedId(null);
      } catch {
        setCopiedId(null);
        setCopyFailedId(id);
      }
      if (copyFeedbackTimerRef.current !== null) {
        window.clearTimeout(copyFeedbackTimerRef.current);
      }
      copyFeedbackTimerRef.current = window.setTimeout(() => {
        setCopiedId(null);
        setCopyFailedId(null);
        setSelectionCopied(false);
        setSelectionCopyFailed(false);
        copyFeedbackTimerRef.current = null;
      }, 2000);
    };

    const handleCopySelection = async () => {
      if (!selectedResponse) return;
      try {
        await writeTextToClipboard(selectedResponse.text);
        setSelectionCopied(true);
        setSelectionCopyFailed(false);
      } catch {
        setSelectionCopied(false);
        setSelectionCopyFailed(true);
      }
      if (copyFeedbackTimerRef.current !== null) {
        window.clearTimeout(copyFeedbackTimerRef.current);
      }
      copyFeedbackTimerRef.current = window.setTimeout(() => {
        setSelectionCopied(false);
        setSelectionCopyFailed(false);
        copyFeedbackTimerRef.current = null;
      }, 2000);
    };

    const handleAddSelectionToNotes = () => {
      if (!selectedResponse) return;
      onAddToNotes?.(selectedResponse.text, selectedResponse.messageId);
      clearSelectedResponse();
    };

    const handleContinueFromSelection = () => {
      if (!selectedResponse) return;
      onContinueFromSelection?.(selectedResponse.text, selectedResponse.messageId);
      clearSelectedResponse();
    };

    return (
      <div className="relative z-10 flex-1 min-h-0">
        <div
          ref={scrollContainerRef}
          data-testid="chat-message-scroll-container"
          style={{ overflowAnchor: "none" }}
          onScroll={handleMessagesScroll}
          onWheel={(event) => {
            if (event.deltaY < 0) disengageAutoFollow();
          }}
          onTouchStart={(event) => {
            touchStartYRef.current = event.touches[0]?.clientY ?? null;
          }}
          onTouchMove={(event) => {
            const y = event.touches[0]?.clientY;
            if (
              touchStartYRef.current !== null &&
              y !== undefined &&
              y > touchStartYRef.current + 6
            ) {
              disengageAutoFollow();
            }
          }}
          onTouchEnd={() => {
            touchStartYRef.current = null;
          }}
          onMouseUp={updateSelectedResponse}
          onKeyUp={updateSelectedResponse}
          role="log"
          aria-live="off"
          aria-label="Chat messages"
          className="chat-scroll-container absolute inset-0 overflow-x-clip overflow-y-auto pt-2 pb-8 md:pt-3 select-text flex flex-col justify-start no-native-scrollbar no-scrollbar"
        >
          <div
            ref={contentColumnRef}
            data-testid="chat-message-content"
            className="chat-content-column flex flex-1 flex-col gap-4 pb-10"
          >
            {messages.map((message, messageIndex) => {
              if (message.role === "user") {
                if (isSupersededUnansweredUserMessage(messages, messageIndex)) {
                  return null;
                }
                let prevVisibleIndex = messageIndex - 1;
                while (
                  prevVisibleIndex >= 0 &&
                  isSupersededUnansweredUserMessage(messages, prevVisibleIndex)
                ) {
                  prevVisibleIndex -= 1;
                }
                // Keep user prompts visually distinct while preserving a compact conversation rhythm.
                const prevIsUser =
                  prevVisibleIndex >= 0 && messages[prevVisibleIndex]?.role === "user";
                const nextIsUser = messages[messageIndex + 1]?.role === "user";
                const nextModelDisplayName = userModelSwitchNames[messageIndex];
                const showModelSwitchDivider = Boolean(nextModelDisplayName);
                const isCopied = copiedId === message.id;
                const isEditing = editingMessageId === message.id;
                const isFindMatch = findMatchedMessageIds?.has(message.id) ?? false;
                const isActiveFind = activeFindMessageId === message.id;
                const isNavigationHighlight = navigationHighlightId === message.id;
                const isUserMoreMenuOpen = openMoreMenuId === `user-more:${message.id}`;
                const canVirtualize =
                  !isEditing && !isActiveFind && !isNavigationHighlight && !isUserMoreMenuOpen;
                const highlightClass = getMessageHighlightClass(
                  "rounded-2xl",
                  isActiveFind || isNavigationHighlight,
                  isFindMatch
                );

                return (
                  <React.Fragment key={message.renderKey ?? message.id}>
                    {checkpointBoundaryMessageId === message.id && (
                      <CheckpointDivider checkpoint={checkpoint} />
                    )}
                    {showModelSwitchDivider && nextModelDisplayName && (
                      <TimelineSeparator
                        icon={
                          <Cpu
                            size={13}
                            strokeWidth={1.75}
                            className="shrink-0 text-[var(--text-muted,#808080)]"
                            aria-hidden="true"
                          />
                        }
                        label={`Switched to ${nextModelDisplayName}`}
                        testId="chat-turn-model-divider"
                      />
                    )}
                    <div
                      data-message-id={message.id}
                      data-message-role={message.role}
                      data-navigation-highlight={isNavigationHighlight ? "true" : undefined}
                      data-find-match={isFindMatch ? "true" : undefined}
                      data-find-active={isActiveFind ? "true" : undefined}
                      className={`scroll-mt-16 relative flex justify-end w-full group/user-msg ${prevIsUser ? "-mt-1.5" : ""} ${canVirtualize ? "[content-visibility:auto] [contain-intrinsic-size:auto_96px]" : ""} ${highlightClass}`}
                    >
                      <div className="relative flex flex-col items-end max-w-[min(82%,64ch)] w-full">
                        {isEditing ? (
                          /* ─── Inline edit mode: textarea with Cancel / Send ─── */
                          <div className="w-full rounded-[10px] border-0 bg-[var(--surface-inset,#f2f2f2)] shadow-none overflow-hidden">
                            <textarea
                              ref={editTextareaRef}
                              value={editingText}
                              onChange={(e) => {
                                setEditingText(e.target.value);
                                e.target.style.height = "auto";
                                e.target.style.height = `${Math.min(220, e.target.scrollHeight)}px`;
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.shiftKey) {
                                  e.preventDefault();
                                  const trimmed = editingText.trim();
                                  if (trimmed) {
                                    onEditMessage?.(message.id, trimmed);
                                    setEditingMessageId(null);
                                    setEditingText("");
                                  }
                                }
                                if (e.key === "Escape") {
                                  setEditingMessageId(null);
                                  setEditingText("");
                                }
                              }}
                              className="w-full bg-transparent text-[14px] text-[var(--text-strong,#161616)] leading-[1.5] font-[440] resize-none outline-none px-3 py-2 min-h-[44px] max-h-[220px]"
                              autoFocus
                            />
                            <div className="flex items-center justify-end gap-2 px-4 pb-3 pt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMessageId(null);
                                  setEditingText("");
                                }}
                                className="px-3.5 py-1.5 text-[12px] font-medium text-neutral-600 hover:text-neutral-900 rounded-full hover:bg-neutral-200 transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const trimmed = editingText.trim();
                                  if (trimmed) {
                                    onEditMessage?.(message.id, trimmed);
                                    setEditingMessageId(null);
                                    setEditingText("");
                                  }
                                }}
                                disabled={!editingText.trim()}
                                className="px-4 py-1.5 text-[12px] font-medium text-neutral-800 bg-neutral-100 hover:bg-neutral-200 disabled:opacity-40 disabled:cursor-not-allowed rounded-full transition-colors cursor-pointer border-0 shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                              >
                                Send
                              </button>
                            </div>
                          </div>
                        ) : (
                          /* ─── Normal display mode ─── */
                          <>
                            <CollapsibleMessageContent enabled forceExpanded={isActiveFind}>
                              <div
                                className={`max-w-full rounded-[8px] ${prevIsUser ? "rounded-tr-[4px]" : ""} ${nextIsUser ? "rounded-br-[4px]" : ""} border border-[var(--border-weak,rgba(0,0,0,0.06))] bg-[var(--surface-inset,#f2f2f2)] px-3.5 py-2.5 text-[14px] font-normal leading-[1.55] text-[var(--text-strong,#161616)] shadow-none select-text break-words whitespace-pre-wrap`}
                              >
                                {message.attachments && message.attachments.length > 0 && (
                                  <div className="mb-2.5 flex flex-wrap gap-2.5">
                                    {message.attachments.map((file, index) => {
                                      const mimeType =
                                        file.mimeType || file.type || "application/octet-stream";
                                      const previewUrl =
                                        file.previewUrl ||
                                        (file.base64Data
                                          ? `data:${mimeType};base64,${file.base64Data}`
                                          : undefined);
                                      const isImg =
                                        mimeType.startsWith("image/") ||
                                        /\.(png|jpe?g|webp|gif|avif|heic)$/i.test(file.name);

                                      if (isImg && (previewUrl || file.storagePath)) {
                                        return (
                                          <ChatImageAttachmentPreview
                                            key={file.id ?? `${file.name}-${index}`}
                                            file={file}
                                            messageId={message.id}
                                            attachmentIndex={index}
                                            previewUrl={previewUrl}
                                            onLoad={onLoadAttachmentPreview}
                                            onOpen={(src) =>
                                              setActiveLightboxImage({
                                                src,
                                                alt: file.name,
                                                fileName: file.name,
                                                fileSize: formatFileSize(file.size),
                                              })
                                            }
                                          />
                                        );
                                      }
                                      return (
                                        <ChatFileAttachment
                                          key={file.id ?? `${file.name}-${index}`}
                                          file={file}
                                          mimeType={mimeType}
                                          previewUrl={previewUrl}
                                          messageId={message.id}
                                          attachmentIndex={index}
                                          onLoad={onLoadAttachmentPreview}
                                          onOpenWorkspacePanel={onOpenWorkspacePanel}
                                          isImage={isImg}
                                        />
                                      );
                                    })}
                                  </div>
                                )}
                                {message.quotes && message.quotes.length > 0 && (
                                  <div className="mb-2 space-y-1.5" aria-label="Quoted passages">
                                    {message.quotes.map((quote) => {
                                      const locationLabel = formatQuoteLocationLabel(quote);
                                      return (
                                        <div
                                          key={quote.id}
                                          className="flex flex-col gap-1 rounded-lg border border-neutral-200/80 bg-white/80 px-2.5 py-1.5 text-xs text-neutral-600"
                                        >
                                          {locationLabel && (
                                            <span className="inline-flex w-fit items-center rounded-full bg-neutral-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-neutral-600 tabular-nums">
                                              {locationLabel}
                                            </span>
                                          )}
                                          <div className="flex items-start gap-2">
                                            <span
                                              className="mt-0.5 h-3.5 w-0.5 shrink-0 rounded-full bg-neutral-400"
                                              aria-hidden="true"
                                            />
                                            <span className="line-clamp-3 whitespace-pre-wrap">
                                              {quote.text}
                                            </span>
                                          </div>
                                          {quote.note && (
                                            <p className="text-[11px] font-medium text-neutral-800">
                                              {quote.note}
                                            </p>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                                {(() => {
                                  const modeUser = stripSlashModePromptPrefix(message.content);
                                  if (!modeUser.kind) {
                                    return <TextWithCodeBlocks text={message.content} />;
                                  }
                                  return (
                                    <div className="flex flex-col gap-1">
                                      <span
                                        data-testid={`${modeUser.kind}-user-badge`}
                                        className="inline-flex w-fit items-center gap-1 rounded-full bg-[color-mix(in_srgb,var(--text-strong,#161616)_4.5%,transparent)] px-1.5 py-[1px] text-[10px] font-medium text-[var(--text-muted,#666c75)]"
                                      >
                                        {modeUser.kind === "grill-me" ? (
                                          <MessageSquareQuote
                                            size={10}
                                            strokeWidth={1.85}
                                            aria-hidden="true"
                                          />
                                        ) : modeUser.kind === "learn" ? (
                                          <GraduationCap
                                            size={10}
                                            strokeWidth={1.85}
                                            aria-hidden="true"
                                          />
                                        ) : modeUser.kind === "teachback" ? (
                                          <MessageSquareText
                                            size={10}
                                            strokeWidth={1.85}
                                            aria-hidden="true"
                                          />
                                        ) : modeUser.kind === "practice" ? (
                                          <Target
                                            size={10}
                                            strokeWidth={1.85}
                                            aria-hidden="true"
                                          />
                                        ) : modeUser.kind === "review" ? (
                                          <FileCheck2
                                            size={10}
                                            strokeWidth={1.85}
                                            aria-hidden="true"
                                          />
                                        ) : modeUser.kind === "boost" ? (
                                          <Zap size={10} strokeWidth={1.85} aria-hidden="true" />
                                        ) : modeUser.kind === "browser" ? (
                                          <Globe size={10} strokeWidth={1.85} aria-hidden="true" />
                                        ) : (
                                          <Bug size={10} strokeWidth={1.85} aria-hidden="true" />
                                        )}
                                        <span>{modeUser.label}</span>
                                      </span>
                                      {modeUser.body && (
                                        <TextWithCodeBlocks text={modeUser.body} />
                                      )}
                                    </div>
                                  );
                                })()}
                              </div>
                            </CollapsibleMessageContent>
                            {/* Action buttons below the user prompt: edit, copy, and labelled overflow */}
                            <div
                              data-slot="user-message-actions"
                              className="mt-1 flex h-6 items-center justify-end gap-0.5 select-none text-[var(--text-muted,#808080)] opacity-55 transition-opacity group-hover/user-msg:opacity-100 group-focus-within/user-msg:opacity-100"
                            >
                              {userBranchMeta?.[message.id] &&
                                userBranchMeta[message.id]!.total > 1 &&
                                onSelectUserBranch && (
                                  <div
                                    className="mr-0.5 inline-flex items-center gap-0.5 rounded-full border border-[var(--border-weak)] bg-[var(--surface-raised)] px-1 py-0.5 text-[11px] font-medium text-[var(--text-weak)] tabular-nums"
                                    role="group"
                                    aria-label="Prompt branches"
                                  >
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onSelectUserBranch(
                                          message.id,
                                          userBranchMeta[message.id]!.currentIndex - 1
                                        )
                                      }
                                      disabled={
                                        isThinking || userBranchMeta[message.id]!.currentIndex <= 0
                                      }
                                      aria-label="Previous prompt branch"
                                      className="p-0.5 rounded-full hover:bg-[var(--surface-inset)] disabled:opacity-35 disabled:cursor-not-allowed border-0 bg-transparent cursor-pointer"
                                    >
                                      <ChevronLeft size={12} strokeWidth={2} />
                                    </button>
                                    <span className="px-0.5 select-none">
                                      {userBranchMeta[message.id]!.currentIndex + 1}/
                                      {userBranchMeta[message.id]!.total}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onSelectUserBranch(
                                          message.id,
                                          userBranchMeta[message.id]!.currentIndex + 1
                                        )
                                      }
                                      disabled={
                                        isThinking ||
                                        userBranchMeta[message.id]!.currentIndex >=
                                          userBranchMeta[message.id]!.total - 1
                                      }
                                      aria-label="Next prompt branch"
                                      className="p-0.5 rounded-full hover:bg-[var(--surface-inset)] disabled:opacity-35 disabled:cursor-not-allowed border-0 bg-transparent cursor-pointer"
                                    >
                                      <ChevronRight size={12} strokeWidth={2} />
                                    </button>
                                  </div>
                                )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMessageId(message.id);
                                  setEditingText(message.content);
                                  // Auto-resize textarea on next tick after render
                                  setTimeout(() => {
                                    if (editTextareaRef.current) {
                                      editTextareaRef.current.style.height = "auto";
                                      editTextareaRef.current.style.height = `${Math.min(220, editTextareaRef.current.scrollHeight)}px`;
                                      editTextareaRef.current.focus();
                                      // Place cursor at end
                                      const len = editTextareaRef.current.value.length;
                                      editTextareaRef.current.setSelectionRange(len, len);
                                    }
                                  }, 0);
                                }}
                                title="Edit input"
                                aria-label="Edit input"
                                className="p-1 rounded-full bg-transparent text-inherit hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak)]"
                              >
                                <Pencil size={13} strokeWidth={1.75} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopy(message.id, message.content)}
                                title={
                                  isCopied
                                    ? "Copied!"
                                    : copyFailedId === message.id
                                      ? "Copy failed"
                                      : "Copy input"
                                }
                                aria-label={
                                  isCopied
                                    ? "Copied input"
                                    : copyFailedId === message.id
                                      ? "Copy failed"
                                      : "Copy input"
                                }
                                className="p-1 rounded-full bg-transparent text-inherit hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak)]"
                              >
                                {isCopied ? (
                                  <Check
                                    size={12}
                                    className="text-[var(--text-strong)]"
                                    strokeWidth={2}
                                  />
                                ) : copyFailedId === message.id ? (
                                  <CircleAlert
                                    size={13}
                                    className="text-[var(--text-strong)]"
                                    strokeWidth={1.75}
                                  />
                                ) : (
                                  <Copy size={13} strokeWidth={1.75} />
                                )}
                              </button>
                              {(onRevertMessage ||
                                (onSaveToMemory && message.content.trim().length > 0)) && (
                                <div className="relative" data-user-more-menu>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setOpenMoreMenuId((prev) =>
                                        prev === `user-more:${message.id}`
                                          ? null
                                          : `user-more:${message.id}`
                                      )
                                    }
                                    aria-haspopup="menu"
                                    aria-expanded={openMoreMenuId === `user-more:${message.id}`}
                                    aria-label="More message actions"
                                    title="More actions"
                                    data-testid="user-message-more-actions"
                                    className={`p-1 rounded-full transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak)] ${
                                      openMoreMenuId === `user-more:${message.id}`
                                        ? "bg-[var(--surface-inset)] text-[var(--text-strong)]"
                                        : "bg-transparent text-inherit hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
                                    }`}
                                  >
                                    <MoreHorizontal size={13} strokeWidth={1.75} />
                                  </button>
                                  {openMoreMenuId === `user-more:${message.id}` && (
                                    <div
                                      role="menu"
                                      aria-label="Message actions"
                                      className="absolute right-0 top-full mt-1 z-50 w-48 rounded-[10px] border border-[var(--border-weak)] bg-[var(--surface-base)] p-1 space-y-0.5 shadow-lg text-[12px] text-[var(--text-weak)] animate-in fade-in zoom-in-95 duration-100"
                                    >
                                      {onRevertMessage && (
                                        <button
                                          type="button"
                                          role="menuitem"
                                          disabled={isThinking}
                                          onClick={() => {
                                            setOpenMoreMenuId(null);
                                            onRevertMessage(message.id);
                                          }}
                                          className="w-full flex items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] border-0 bg-transparent cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                                        >
                                          <Undo2 size={13} strokeWidth={1.75} />
                                          <span>Revert to composer</span>
                                        </button>
                                      )}
                                      {onSaveToMemory && message.content.trim().length > 0 && (
                                        <button
                                          type="button"
                                          role="menuitem"
                                          data-testid="save-message-to-memory"
                                          onClick={() => {
                                            setOpenMoreMenuId(null);
                                            onSaveToMemory(message.content, "user");
                                          }}
                                          className="w-full flex items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] border-0 bg-transparent cursor-pointer"
                                        >
                                          <Brain size={13} strokeWidth={1.75} />
                                          <span>Save to memory</span>
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}
                              {copyFailedId === message.id && (
                                <span
                                  role="status"
                                  className="text-[11px] text-[var(--text-strong)] font-medium"
                                >
                                  Copy failed
                                </span>
                              )}
                              <MessageTimestamp timestamp={message.timestamp} />
                            </div>
                            {onOpenChapters &&
                              linkedDocument &&
                              message.id === latestPdfMessageId && (
                                <InlineChaptersEntryCard
                                  documentTitle={linkedDocument.documentTitle}
                                  pageCount={linkedDocument.pageCount}
                                  chapterCount={linkedDocument.chapterCount}
                                  hybridRagIndexed={linkedDocument.hybridRagIndexed}
                                  onOpenChapters={onOpenChapters}
                                />
                              )}
                          </>
                        )}
                        {imageUploadProgress?.messageId === message.id && (
                          <div
                            className="mt-2 flex w-full max-w-56 items-center gap-2 text-[11px] text-neutral-500"
                            role="status"
                            aria-label={`Uploading images: ${imageUploadProgress.completed} of ${imageUploadProgress.total} ready`}
                          >
                            <span className="truncate">
                              Uploading images · {imageUploadProgress.completed}/
                              {imageUploadProgress.total}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </React.Fragment>
                );
              }

              // Assistant responses use readable prose and structured Markdown.
              const hasCompletedResponse =
                !message.isStreaming && message.content.trim().length > 0;
              const isThinkingOnThisResponse =
                isThinking && message.isStreaming && (!isResponding || Boolean(thinkingProgress));
              const liveProgress =
                isThinking && message.id === lastAssistantMessageId ? thinkingProgress : null;
              const livePlan = planTasks(liveProgress);
              const liveSwarm = liveProgress?.mode === "swarm" ? liveProgress.swarm : null;
              // Before Sara's first own step, the panel of the agents says all there is to say.
              const isWorkOfAgents = liveSwarm && !liveProgress?.activities?.some(isAnswerStep);
              const workLabel =
                isThinkingOnThisResponse && !isWorkOfAgents
                  ? statusText(liveProgress) || thinkingLabel || "Thinking"
                  : undefined;
              const isComparisonWorkspaceLoading =
                isThinking &&
                message.id === lastAssistantMessageId &&
                isComparisonWorkspaceStage(thinkingProgress);
              const isStopped = message.generationStatus === "stopped";
              const isError = message.generationStatus === "error";
              const isFindMatch = findMatchedMessageIds?.has(message.id) ?? false;
              const isActiveFind = activeFindMessageId === message.id;
              const isNavigationHighlight = navigationHighlightId === message.id;
              const highlightClass = getMessageHighlightClass(
                "rounded-xl",
                isActiveFind || isNavigationHighlight,
                isFindMatch
              );
              const prevIsAssistant = messages[messageIndex - 1]?.role === "assistant";
              const previousAssistantModel = prevIsAssistant
                ? messages[messageIndex - 1]?.model
                : undefined;
              const showModelSwitchDivider =
                messages[messageIndex - 1]?.role !== "user" &&
                Boolean(previousAssistantModel) &&
                Boolean(message.model) &&
                previousAssistantModel !== message.model;
              const modelDisplayName = message.model ? getModelMeta(message.model).name : undefined;
              const showFooterModelName =
                Boolean(modelDisplayName) && visibleModelIds.has(message.id);
              const isLatestAssistant = message.id === lastAssistantMessageId;
              const keepFooterVisible =
                isLatestAssistant ||
                openMoreMenuId === message.id ||
                openRefineMissId === message.id ||
                copiedId === message.id ||
                copyFailedId === message.id ||
                forkingMessageId === message.id ||
                Boolean(retryState) ||
                Boolean(message.retryPayload);

              return (
                <React.Fragment key={message.renderKey ?? message.id}>
                  {checkpointBoundaryMessageId === message.id && (
                    <CheckpointDivider checkpoint={checkpoint} />
                  )}
                  {showModelSwitchDivider && modelDisplayName && (
                    <TimelineSeparator
                      icon={
                        <Cpu
                          size={13}
                          strokeWidth={1.75}
                          className="shrink-0 text-[var(--text-muted,#808080)]"
                          aria-hidden="true"
                        />
                      }
                      label={`Switched to ${modelDisplayName}`}
                      testId="chat-turn-model-divider"
                    />
                  )}
                  <div
                    data-message-id={message.id}
                    data-message-role={message.role}
                    data-navigation-highlight={isNavigationHighlight ? "true" : undefined}
                    data-find-match={isFindMatch ? "true" : undefined}
                    data-find-active={isActiveFind ? "true" : undefined}
                    className={`scroll-mt-16 group/assistant flex items-start w-full max-w-full ${!message.isStreaming && message.id !== lastAssistantMessageId && !message.content.includes("|") && !message.content.includes("```") && !isActiveFind && !isNavigationHighlight && openRefineMissId !== message.id && openMoreMenuId !== message.id ? "[content-visibility:auto] [contain-intrinsic-size:auto_180px]" : ""} ${highlightClass}`}
                  >
                    <div className="min-w-0 flex-1">
                      {(isStopped || isError) && (
                        <div className="mb-2.5">
                          {isError ? (
                            <div
                              className="chat-thinking-status inline-flex items-center gap-1.5 text-[12px] text-neutral-900 font-medium"
                              role="alert"
                            >
                              <CircleAlert size={14} aria-hidden="true" />
                              <span>Couldn’t complete this response</span>
                            </div>
                          ) : (
                            <div className="chat-thinking-status inline-flex items-center gap-1.5 text-[13px] font-[440] text-[var(--text-muted,#808080)]">
                              <Square size={12} aria-hidden="true" />
                              <span>Response stopped</span>
                            </div>
                          )}
                        </div>
                      )}
                      {livePlan && (
                        <div className="mb-3">
                          <TaskPlanProgress
                            tasks={livePlan}
                            elapsedSeconds={thinkingElapsedSeconds}
                            collapseAfterResponse={isResponding}
                            presentation={taskPlanPresentation}
                            isSidePanelOpen={isTaskPanelOpen}
                            onOpenInPanel={
                              onOpenTaskPanel ? () => onOpenTaskPanel(livePlan, false) : undefined
                            }
                          />
                        </div>
                      )}
                      {!livePlan && message.taskPlan && (
                        <div className="mb-3">
                          <TaskPlanProgress
                            tasks={message.taskPlan}
                            elapsedSeconds={0}
                            isArchived
                            defaultExpanded={false}
                            onOpenInPanel={
                              onOpenTaskPanel
                                ? () => onOpenTaskPanel(message.taskPlan!, true)
                                : undefined
                            }
                          />
                        </div>
                      )}
                      {liveSwarm && (
                        <div className="mb-4">
                          <AgentSwarmPanel
                            swarm={liveSwarm}
                            elapsedSeconds={thinkingElapsedSeconds}
                            collapseAfterResponse={isResponding}
                            activities={liveProgress?.activities?.filter(
                              (activity) => !isAnswerStep(activity)
                            )}
                            inspectorAgentId={inspectorAgentId}
                            inspectorSwarmId={inspectorSwarmId}
                            onInspectAgent={onInspectAgent}
                            onCloseInspector={onCloseInspector}
                            onCancelAgent={onCancelAgent}
                            onRetryAgent={onRetryAgent}
                            awaitingApprovalAgentIds={awaitingApprovalAgentIds}
                            pendingPermission={pendingPermission}
                            onPermissionDecision={onPermissionDecision}
                            onResizeAgentPreview={onResizeAgentPreview}
                            showInlineAgentPreview={showInlineAgentPreview}
                          />
                        </div>
                      )}
                      {!liveSwarm && message.swarmState && (
                        <div className="mb-4">
                          <AgentSwarmPanel
                            swarm={message.swarmState}
                            defaultExpanded={
                              message.id === lastAssistantMessageId && Boolean(message.isStreaming)
                            }
                            showCompletionDuration={false}
                            inspectorAgentId={inspectorAgentId}
                            inspectorSwarmId={inspectorSwarmId}
                            onInspectAgent={onInspectAgent}
                            onCloseInspector={onCloseInspector}
                            onCancelAgent={onCancelAgent}
                            onRetryAgent={onRetryAgent}
                            awaitingApprovalAgentIds={awaitingApprovalAgentIds}
                            onResizeAgentPreview={onResizeAgentPreview}
                            showInlineAgentPreview={showInlineAgentPreview}
                            teamPresets={teamPresets}
                            activeTeamPresetId={activeTeamPresetId}
                            onSelectiveRerun={onSelectiveRerun}
                          />
                        </div>
                      )}
                      {isComparisonWorkspaceLoading && <ComparisonWorkspaceSkeleton />}
                      {/* Assistant prose and structured Markdown */}
                      {(() => {
                        const rawAssistantText = textBesideCard(message);
                        const parsedGrillMe = parseGrillMeContent(rawAssistantText);
                        const parsedLearn = parseLearnContent(
                          parsedGrillMe.question ||
                            parsedGrillMe.brief ||
                            parsedGrillMe.isPartialFence
                            ? parsedGrillMe.prose
                            : rawAssistantText
                        );
                        const parsedReview = parseReviewContent(
                          parsedLearn.draft || parsedLearn.isPartialFence
                            ? parsedLearn.prose
                            : parsedGrillMe.question ||
                                parsedGrillMe.brief ||
                                parsedGrillMe.isPartialFence
                              ? parsedGrillMe.prose
                              : rawAssistantText
                        );
                        const parsedBoost = parseBoostContent(
                          parsedReview.report || parsedReview.isPartialFence
                            ? parsedReview.prose
                            : parsedLearn.draft || parsedLearn.isPartialFence
                              ? parsedLearn.prose
                              : parsedGrillMe.question ||
                                  parsedGrillMe.brief ||
                                  parsedGrillMe.isPartialFence
                                ? parsedGrillMe.prose
                                : rawAssistantText
                        );
                        const parsedBrowser = parseBrowserContent(
                          parsedBoost.brief || parsedBoost.isPartialFence
                            ? parsedBoost.prose
                            : parsedReview.report || parsedReview.isPartialFence
                              ? parsedReview.prose
                              : parsedLearn.draft || parsedLearn.isPartialFence
                                ? parsedLearn.prose
                                : parsedGrillMe.question ||
                                    parsedGrillMe.brief ||
                                    parsedGrillMe.isPartialFence
                                  ? parsedGrillMe.prose
                                  : rawAssistantText
                        );
                        const displayAssistantText =
                          parsedBrowser.brief || parsedBrowser.isPartialFence
                            ? parsedBrowser.prose
                            : parsedBoost.brief || parsedBoost.isPartialFence
                              ? parsedBoost.prose
                              : parsedReview.report || parsedReview.isPartialFence
                                ? parsedReview.prose
                                : parsedLearn.draft || parsedLearn.isPartialFence
                                  ? parsedLearn.prose
                                  : parsedGrillMe.question ||
                                      parsedGrillMe.brief ||
                                      parsedGrillMe.isPartialFence
                                    ? parsedGrillMe.prose
                                    : rawAssistantText;
                        return (
                          <>
                            <div
                              className={`w-full select-text ${isError ? "rounded-xl border-0 bg-neutral-100 px-4 py-3 text-xs font-medium text-neutral-900" : ""}`}
                            >
                              <CollapsibleMessageContent
                                enabled={
                                  !message.isStreaming && !hasStructuredMarkdown(displayAssistantText)
                                }
                                forceExpanded={isActiveFind}
                              >
                                <MemoizedAssistantMessageBody
                                  messageId={message.id}
                                  content={displayAssistantText}
                                  activeRunKey={
                                    message.id === lastAssistantMessageId ? activeRunKey : undefined
                                  }
                                  isStreaming={Boolean(message.isStreaming)}
                                  isLatestResponse={message.id === lastAssistantMessageId}
                                  isComplete={!isStopped && !isError}
                                  repairStatus={
                                    message.id === lastAssistantMessageId ? visualRepairStatus : null
                                  }
                                  activities={message.activities}
                                  workLabel={workLabel}
                                  onSelectActionChip={onSelectActionChip}
                                  onSaveRecommendationAsTask={onSaveRecommendationAsTask}
                                  onAnnotateCodeLines={onAnnotateCodeLines}
                                  interactiveUiStateUserId={interactiveUiStateUserId}
                                  interactiveUiStateConversationId={interactiveUiStateConversationId}
                                />
                              </CollapsibleMessageContent>
                            </div>
                            {parsedGrillMe.question && !message.isStreaming && (
                              <GrillMeQuestionCard
                                payload={parsedGrillMe.question}
                                isInteractive={message.id === lastAssistantMessageId}
                                disabled={isThinking}
                                onSelectOption={onGrillMeSelectOption}
                                onSkip={onGrillMeSkipQuestion}
                                onExplainTradeoff={onGrillMeExplainTradeoff}
                                onFocusCustomAnswer={onFocusComposer}
                              />
                            )}
                            {parsedGrillMe.brief && !message.isStreaming && (
                              <GrillMeBriefCard
                                brief={parsedGrillMe.brief}
                                disabled={isThinking}
                                onProceedToPlan={onGrillMeProceedToPlan}
                                onReopenDecision={onGrillMeReopenDecision}
                                onAskOneMore={onGrillMeAskOneMore}
                              />
                            )}
                            {parsedLearn.draft && !message.isStreaming && (
                              <LearnDraftCard
                                draft={parsedLearn.draft}
                                onSave={onSaveLearnDraft}
                                onOpenTarget={onOpenLearnTarget}
                              />
                            )}
                            {parsedReview.report && !message.isStreaming && (
                              <ReviewReportCard
                                report={parsedReview.report}
                                onAskFollowUp={
                                  onSelectActionChip
                                    ? (prompt) => onSelectActionChip(prompt, message.id)
                                    : undefined
                                }
                              />
                            )}
                            {parsedBoost.brief && !message.isStreaming && (
                              <BoostBriefCard
                                brief={parsedBoost.brief}
                                onAskFollowUp={
                                  onSelectActionChip
                                    ? (prompt) => onSelectActionChip(prompt, message.id)
                                    : undefined
                                }
                              />
                            )}
                            {parsedBrowser.brief && !message.isStreaming && (
                              <BrowserBriefCard
                                brief={parsedBrowser.brief}
                                onAskFollowUp={
                                  onSelectActionChip
                                    ? (prompt) => onSelectActionChip(prompt, message.id)
                                    : undefined
                                }
                              />
                            )}
                          </>
                        );
                      })()}
                      {message.teachingPractice?.diagnostic?.verdict &&
                        !message.isStreaming &&
                        introducesReadinessVerdict(messages, messageIndex) && (
                          <div className="mt-3" data-testid="readiness-verdict">
                            <ReadinessVerdictCard
                              verdict={message.teachingPractice.diagnostic.verdict}
                              anchor={message.teachingPractice.diagnostic.anchor}
                              answered={message.teachingPractice.diagnostic.answered}
                            />
                          </div>
                        )}
                      {message.teachingPractice?.plan &&
                        !message.isStreaming &&
                        introducesTeachingPlan(messages, messageIndex) && (
                          <div className="mt-3" data-testid="teaching-plan">
                            <TeachingPlanCard
                              plan={message.teachingPractice.plan}
                              visitedNodeIds={message.teachingPractice.visitedPlanNodeIds}
                              currentNodeId={message.teachingPractice.currentPlanNodeId}
                            />
                          </div>
                        )}
                      {message.teachingPractice?.openQuestion && !message.isStreaming && (
                        <div className="mt-3" data-testid="teaching-open-question">
                          <QuizPredictCheckCard
                            key={message.teachingPractice.openQuestion.id}
                            card={message.teachingPractice.openQuestion}
                            reveal={findAnsweredQuestionReveal(
                              messages,
                              message.teachingPractice.openQuestion.id
                            )}
                            initialSubmitted={message.id !== lastAssistantMessageId}
                            onSubmit={(submission) => {
                              const card = message.teachingPractice?.openQuestion;
                              if (!card) return;
                              const answer = { card, ...submission };
                              const text = formatLearnerAnswerMessage(answer);
                              if (onSubmitQuestionAnswer) {
                                onSubmitQuestionAnswer(text, toQuestionAnswerSubmission(answer));
                              } else {
                                onSelectActionChip?.(text, message.id);
                              }
                            }}
                          />
                        </div>
                      )}
                      {message.teachingPractice?.activeProblem &&
                        !message.isStreaming &&
                        // Shown where the problem first appears, and again under the latest
                        // reply while it is still open, so every attempt can use the card.
                        (introducesActiveProblem(messages, messageIndex) ||
                          message.id === lastAssistantMessageId) && (
                          <div className="mt-3" data-testid="practice-active-problem">
                            <PracticeProblemCard
                              key={`${message.teachingPractice.activeProblem.id}-${message.id}`}
                              card={{
                                kind: "problem",
                                id: message.teachingPractice.activeProblem.id,
                                statement: message.teachingPractice.activeProblem.statement,
                                mode: message.teachingPractice.activeProblem.mode,
                                ...(message.teachingPractice.activeProblem.target
                                  ? { target: message.teachingPractice.activeProblem.target }
                                  : {}),
                              }}
                              initialSubmitted={message.id !== lastAssistantMessageId}
                              isSubmitting={isThinking && message.id === lastAssistantMessageId}
                              onSubmitAttempt={(submission) => {
                                const problem = message.teachingPractice?.activeProblem;
                                if (!problem) return;
                                const attempt = { problemId: problem.id, ...submission };
                                const text = formatPracticeAttemptMessage(attempt);
                                if (onSubmitPracticeAttempt) {
                                  onSubmitPracticeAttempt(
                                    text,
                                    toPracticeAttemptSubmission(attempt)
                                  );
                                } else {
                                  onSelectActionChip?.(text, message.id);
                                }
                              }}
                            />
                          </div>
                        )}
                      {message.teachingPractice?.lastConcludedProblem &&
                        !message.isStreaming &&
                        introducesConcludedProblem(messages, messageIndex) && (
                          <div className="mt-3" data-testid="practice-concluded-problem">
                            <ConcludeSolutionCard
                              card={{
                                kind: "conclude",
                                id: message.teachingPractice.lastConcludedProblem.problemId,
                                outcome: message.teachingPractice.lastConcludedProblem.outcome,
                                verdict: message.teachingPractice.lastConcludedProblem.verdict,
                                rung: message.teachingPractice.lastConcludedProblem.rung,
                                missClass: message.teachingPractice.lastConcludedProblem.missClass,
                                retest: message.teachingPractice.lastConcludedProblem.retest,
                                modelSolution:
                                  message.teachingPractice.lastConcludedProblem.modelSolution,
                                statement: message.teachingPractice.lastConcludedProblem.statement,
                                paused: Boolean(message.teachingPractice.concludePaused),
                              }}
                              onNextProblem={() => onSelectActionChip?.("Next problem", message.id)}
                            />
                          </div>
                        )}
                      {message.flashcards?.deck &&
                        message.flashcards.stats &&
                        !message.isStreaming &&
                        introducesFlashcardsDeck(messages, messageIndex) && (
                          <div className="mt-3" data-testid="flashcards-deck-summary">
                            {activeFlashcardsDeckId === message.flashcards.deck.id ? (
                              <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-raised,#fafafa)] px-3 py-2.5">
                                <div className="min-w-0">
                                  <div className="truncate text-[12px] font-medium text-[var(--text-strong,#161616)]">
                                    {message.flashcards.deck.title}
                                  </div>
                                  <div className="text-[11px] tabular-nums text-[var(--text-muted,#737373)]">
                                    {(flashcardDeck?.stats ?? message.flashcards.stats).totalCards}{" "}
                                    {(flashcardDeck?.stats ?? message.flashcards.stats)
                                      .totalCards === 1
                                      ? "card"
                                      : "cards"}{" "}
                                    · {(flashcardDeck?.stats ?? message.flashcards.stats).dueNow}{" "}
                                    due
                                  </div>
                                </div>
                                {onOpenWorkspacePanel && (
                                  <button
                                    type="button"
                                    data-testid="dock-flashcards-button"
                                    onClick={() =>
                                      onOpenWorkspacePanel({
                                        kind: "lab_dock",
                                        mode: "flashcards",
                                        targetId: message.flashcards!.deck!.id,
                                        title: message.flashcards!.deck!.title,
                                      })
                                    }
                                    className="shrink-0 cursor-pointer border-0 bg-transparent px-1 py-0.5 text-[11px] font-medium text-[var(--text-muted,#737373)] transition-colors hover:text-[var(--text-strong,#161616)]"
                                  >
                                    Viewing
                                  </button>
                                )}
                              </div>
                            ) : (
                              <FlashcardDeckSummary
                                deck={message.flashcards.deck}
                                stats={flashcardDeck?.stats ?? message.flashcards.stats}
                                userId={interactiveUiStateUserId}
                                onOpenWorkspace={
                                  onOpenWorkspacePanel
                                    ? () =>
                                        onOpenWorkspacePanel({
                                          kind: "lab_dock",
                                          mode: "flashcards",
                                          targetId: message.flashcards!.deck!.id,
                                          title: message.flashcards!.deck!.title,
                                        })
                                    : undefined
                                }
                              />
                            )}
                          </div>
                        )}
                      {message.flashcards?.dueCard &&
                        !message.isStreaming &&
                        onRevealFlashcard &&
                        onRateFlashcard &&
                        activeFlashcardsDeckId !==
                          (message.flashcards.deck?.id ?? message.flashcards.deckId) &&
                        showsFlashcardReview(messages, messageIndex) && (
                          <div className="mt-3" data-testid="flashcards-due-card">
                            <FlashcardReviewSession
                              dueCard={(flashcardDeck ?? message.flashcards).dueCard}
                              totalDue={(flashcardDeck ?? message.flashcards).dueCount}
                              intervalPreviews={
                                (flashcardDeck ?? message.flashcards).intervalPreviews
                              }
                              onReveal={onRevealFlashcard}
                              onRate={onRateFlashcard}
                            />
                          </div>
                        )}
                      {message.coding?.challenge &&
                        !message.isStreaming &&
                        onSubmitCodingCode &&
                        onRevealCodingSolution &&
                        introducesCodingChallenge(messages, messageIndex) && (
                          <div className="mt-3" data-testid="coding-challenge-block">
                            {onOpenWorkspacePanel &&
                              shouldRenderInlineCodingChallenge(
                                message.coding.challenge.id,
                                activeCodingWorkspaceChallengeId
                              ) && (
                                <div className="mb-1.5 flex justify-end">
                                  <button
                                    type="button"
                                    data-testid="dock-coding-lab-button"
                                    data-coding-workspace-trigger={message.coding.challenge.id}
                                    onClick={() =>
                                      onOpenWorkspacePanel({
                                        kind: "lab_dock",
                                        mode: "coding",
                                        targetId: message.coding!.challenge!.id,
                                        title: message.coding!.challenge!.title,
                                      })
                                    }
                                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#ededed)]"
                                  >
                                    <PanelRightOpen size={12} aria-hidden="true" />
                                    <span>Open workspace</span>
                                  </button>
                                </div>
                              )}
                            {shouldRenderInlineCodingChallenge(
                              message.coding.challenge.id,
                              activeCodingWorkspaceChallengeId
                            ) && (
                              <CodingChallengeDraftContext.Provider
                                value={codingChallengeDraftOwner}
                              >
                                <CodingChallengeSession
                                  key={JSON.stringify([
                                    codingChallengeConversationKey ??
                                      interactiveUiStateConversationId ??
                                      null,
                                    message.coding.challenge.id,
                                  ])}
                                  challenge={message.coding.challenge}
                                  grade={message.coding.lastGrade ?? null}
                                  onSubmit={onSubmitCodingCode}
                                  onReveal={onRevealCodingSolution}
                                  onGraded={(challenge, code) => onCodingGraded?.(challenge, code)}
                                />
                              </CodingChallengeDraftContext.Provider>
                            )}
                          </div>
                        )}
                      {message.debug?.challenge &&
                        !message.isStreaming &&
                        onSubmitDebugPatch &&
                        onRevealDebugFix &&
                        introducesDebugLabChallenge(messages, messageIndex) && (
                          <div className="mt-3" data-testid="debug-lab-block">
                            {onOpenWorkspacePanel && (
                              <div className="mb-1.5 flex justify-end">
                                <button
                                  type="button"
                                  data-testid="dock-debug-lab-button"
                                  onClick={() =>
                                    onOpenWorkspacePanel({
                                      kind: "lab_dock",
                                      mode: "debug",
                                      targetId: message.debug!.challenge!.id,
                                      title: message.debug!.challenge!.title,
                                    })
                                  }
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#ededed)]"
                                >
                                  <PanelRightOpen size={12} aria-hidden="true" />
                                  <span>Dock right</span>
                                </button>
                              </div>
                            )}
                            <DebugLabSession
                              key={message.debug.challenge.id}
                              challenge={message.debug.challenge}
                              grade={message.debug.lastGrade ?? null}
                              onSubmit={onSubmitDebugPatch}
                              onReveal={onRevealDebugFix}
                              onGraded={(challenge, code) => onDebugGraded?.(challenge, code)}
                            />
                          </div>
                        )}
                      {message.teachback &&
                        !message.isStreaming &&
                        (message.teachback.verdict || message.teachback.session) && (
                          <div className="mt-3" data-testid="teachback-scorecard-block">
                            <TeachbackScorecard
                              session={message.teachback.session ?? null}
                              verdict={message.teachback.verdict ?? null}
                            />
                          </div>
                        )}
                      {message.sql?.challenge &&
                        !message.isStreaming &&
                        onSubmitSqlQuery &&
                        onRevealSqlQuery &&
                        introducesSqlLabChallenge(messages, messageIndex) && (
                          <div className="mt-3" data-testid="sql-lab-block">
                            {onOpenWorkspacePanel &&
                              activeSqlWorkspaceChallengeId !== message.sql.challenge.id && (
                                <div className="mb-1.5 flex justify-end">
                                  <button
                                    type="button"
                                    data-testid="dock-sql-lab-button"
                                    onClick={() =>
                                      onOpenWorkspacePanel({
                                        kind: "lab_dock",
                                        mode: "sql",
                                        targetId: message.sql!.challenge!.id,
                                        title: message.sql!.challenge!.title,
                                      })
                                    }
                                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#ededed)]"
                                  >
                                    <PanelRightOpen size={12} aria-hidden="true" />
                                    <span>Open workspace</span>
                                  </button>
                                </div>
                              )}
                            {activeSqlWorkspaceChallengeId !== message.sql.challenge.id && (
                              <SqlLabSession
                                key={message.sql.challenge.id}
                                challenge={message.sql.challenge}
                                grade={message.sql.lastGrade ?? null}
                                onSubmit={onSubmitSqlQuery}
                                onReveal={onRevealSqlQuery}
                                onGraded={(challenge, sql) => onSqlGraded?.(challenge, sql)}
                              />
                            )}
                          </div>
                        )}
                      {message.workspacePanel?.kind === "roadmap_block" && !message.isStreaming && (
                        <div className="mt-3" data-testid="embeddable-roadmap-block">
                          <EmbeddableRoadmapBlock
                            payload={message.workspacePanel}
                            mode="inline"
                            onNodeAction={onRoadmapNodeAction}
                            onOpenInPanel={onOpenWorkspacePanel}
                          />
                        </div>
                      )}
                      {message.workspacePanel?.kind === "benchmark_board" &&
                        !message.isStreaming && (
                          <div className="mt-3" data-testid="embeddable-benchmark-board">
                            <EmbeddableBenchmarkBoard
                              payload={message.workspacePanel}
                              mode="inline"
                              onOpenInPanel={onOpenWorkspacePanel}
                            />
                          </div>
                        )}
                      {message.workspacePanel &&
                        message.workspacePanel.kind !== "roadmap_block" &&
                        message.workspacePanel.kind !== "benchmark_board" &&
                        !message.isStreaming &&
                        onOpenWorkspacePanel && (
                          <div className="mt-2.5" data-testid="workspace-panel-reopen-bar">
                            <button
                              type="button"
                              onClick={() => onOpenWorkspacePanel(message.workspacePanel!)}
                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-3 py-1 text-[11.5px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#ededed)]"
                            >
                              <PanelRightOpen size={12.5} aria-hidden="true" />
                              <span>Open in side panel</span>
                            </button>
                          </div>
                        )}
                      {renderMessageSupplement?.(message)}

                      {hasCompletedResponse &&
                        !isError &&
                        !isStopped &&
                        onOpenPageInChapters &&
                        message.sources &&
                        (() => {
                          const citedPages = [
                            ...new Set(
                              message.sources.flatMap((src) => {
                                if (src.url) return [];
                                const match = src.title.match(/(?:·|\s)\bp\.\s*(\d+)\b/i);
                                const pageNum = match?.[1] ? Number.parseInt(match[1], 10) : NaN;
                                return Number.isFinite(pageNum) && pageNum > 0 ? [pageNum] : [];
                              })
                            ),
                          ]
                            .sort((a, b) => a - b)
                            .slice(0, 8);
                          if (citedPages.length === 0) return null;
                          return (
                            <div
                              aria-label="Cited PDF pages"
                              data-testid="inline-page-citations"
                              className="mt-2 flex flex-wrap items-center gap-1.5"
                            >
                              {citedPages.map((pageNum) => (
                                <button
                                  key={pageNum}
                                  type="button"
                                  data-testid={`inline-cite-page-${pageNum}`}
                                  onClick={() => onOpenPageInChapters(pageNum)}
                                  title={`Open page ${pageNum} in Chapters`}
                                  className="inline-flex h-6 cursor-pointer items-center rounded-full border-0 bg-[var(--surface-inset)] px-2.5 text-[11px] font-medium text-[var(--text-weak)] tabular-nums transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak)]"
                                >
                                  p. {pageNum}
                                </button>
                              ))}
                            </div>
                          );
                        })()}

                      {hasCompletedResponse &&
                        !isThinkingOnThisResponse &&
                        !isError &&
                        !isStopped &&
                        Boolean(
                          message.thinkingTime || message.executionTrace || message.usage
                        ) && (
                          <div className="mt-2.5">
                            <ExecutionTraceSummary
                              message={message}
                              isLatest={message.id === lastAssistantMessageId}
                              onOpenReviewPane={onOpenReviewPane}
                            />
                          </div>
                        )}

                      <div
                        className={`mt-2 -ml-1 flex min-h-5 flex-wrap items-center gap-x-1 gap-y-1.5 sm:gap-x-3 ${
                          hasCompletedResponse ? "" : "invisible"
                        }`}
                        aria-hidden={!hasCompletedResponse}
                      >
                        <div
                          data-slot="text-part-copy-wrapper"
                          className={`flex min-h-5 flex-wrap items-center gap-1.5 text-[12px] font-[440] tracking-[0.05px] text-[var(--text-muted,#808080)] ${
                            hasCompletedResponse && !keepFooterVisible
                              ? "sm:opacity-0 sm:group-hover/assistant:opacity-100 sm:group-focus-within/assistant:opacity-100 transition-opacity duration-150"
                              : ""
                          }`}
                        >
                          {!viewTurnPhase(
                            deriveTurnPhase({
                              isStreaming: Boolean(message.isStreaming),
                              isThinking: Boolean(message.isThinking),
                              hasVisibleText: Boolean(message.content.trim()),
                              retry: message.id === lastAssistantMessageId ? retryState : null,
                              generationStatus: message.generationStatus,
                            })
                          ).hideCopy && (
                            <button
                              type="button"
                              onClick={() => handleCopy(message.id, message.content)}
                              title={
                                copiedId === message.id
                                  ? "Copied!"
                                  : copyFailedId === message.id
                                    ? "Copy failed"
                                    : "Copy response"
                              }
                              aria-label={
                                copiedId === message.id
                                  ? "Copied response"
                                  : copyFailedId === message.id
                                    ? "Copy failed"
                                    : "Copy response"
                              }
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted,#808080)] transition-colors hover:bg-neutral-100 hover:text-neutral-900 border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                            >
                              {copiedId === message.id ? (
                                <Check size={13} className="text-neutral-900" strokeWidth={2} />
                              ) : copyFailedId === message.id ? (
                                <CircleAlert
                                  size={13}
                                  className="text-neutral-900"
                                  strokeWidth={1.75}
                                />
                              ) : (
                                <Copy size={13} strokeWidth={1.75} />
                              )}
                            </button>
                          )}
                          {message.retryPayload ? (
                            <button
                              type="button"
                              onClick={() => onRetryMessage?.(message.id, message.retryPayload!)}
                              disabled={isThinking}
                              title="Retry response"
                              aria-label="Retry response"
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <RotateCcw size={14} strokeWidth={1.75} />
                              <span className="text-xs">Retry</span>
                            </button>
                          ) : null}
                          {(() => {
                            const versionMeta = getMessageVersionMeta(message);
                            if (
                              !versionMeta.hasMultiple ||
                              Boolean(message.isStreaming) ||
                              !onSelectResponseVersion
                            ) {
                              return null;
                            }
                            return (
                              <div
                                className="inline-flex items-center gap-0.5 rounded-full border border-neutral-200 bg-neutral-50/80 px-1 py-0.5 text-[11px] font-medium text-neutral-600 tabular-nums"
                                role="group"
                                aria-label="Response versions"
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSelectResponseVersion(
                                      message.id,
                                      versionMeta.currentIndex - 1
                                    )
                                  }
                                  disabled={!versionMeta.canPrev}
                                  aria-label="Previous response version"
                                  title="Previous version"
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-full text-neutral-600 transition-colors hover:bg-neutral-200/70 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 disabled:cursor-not-allowed disabled:opacity-35"
                                >
                                  <ChevronLeft size={12} strokeWidth={2} />
                                </button>
                                <span className="px-1 select-none">
                                  {versionMeta.currentIndex + 1}/{versionMeta.total}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSelectResponseVersion(
                                      message.id,
                                      versionMeta.currentIndex + 1
                                    )
                                  }
                                  disabled={!versionMeta.canNext}
                                  aria-label="Next response version"
                                  title="Next version"
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-full text-neutral-600 transition-colors hover:bg-neutral-200/70 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 disabled:cursor-not-allowed disabled:opacity-35"
                                >
                                  <ChevronRight size={12} strokeWidth={2} />
                                </button>
                              </div>
                            );
                          })()}
                          {hasCompletedResponse &&
                            !isError &&
                            ((message.canSaveArtifact !== false && Boolean(onSaveArtifact)) ||
                              Boolean(onAddToNotes) ||
                              Boolean(onSaveToMemory) ||
                              Boolean(onRefinePromptFromMiss) ||
                              Boolean(onForkFromMessage) ||
                              Boolean(onMessageFeedback) ||
                              canReadAloud(message.content)) && (
                              <div className="relative" data-assistant-more-menu>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    if (scrollContainerRef.current) {
                                      setResponseMenuPlace(
                                        placeMenu(event.currentTarget, scrollContainerRef.current)
                                      );
                                    }
                                    setOpenMoreMenuId((prev) =>
                                      prev === message.id ? null : message.id
                                    );
                                  }}
                                  aria-haspopup="menu"
                                  aria-expanded={openMoreMenuId === message.id}
                                  aria-label="More response actions"
                                  title="More actions"
                                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${
                                    openMoreMenuId === message.id || message.feedback
                                      ? "bg-neutral-100 text-neutral-900"
                                      : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                                  }`}
                                >
                                  <MoreHorizontal size={15} strokeWidth={1.75} />
                                </button>
                                {openMoreMenuId === message.id && (
                                  <div
                                    role="menu"
                                    aria-label="Response actions"
                                    style={responseMenuPlace}
                                    className="absolute left-0 z-40 w-48 overflow-y-auto rounded-[10px] bg-[var(--surface-base,#ffffff)] p-1 space-y-0.5 shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_6px_20px_rgba(0,0,0,0.10)] text-[12px] text-[var(--text-weak,#5c5c5c)] animate-in fade-in zoom-in-95 duration-100"
                                  >
                                    {/* An older answer can't be replaced without losing what came after it. */}
                                    {onRegenerateMessage &&
                                      messageIndex === messages.length - 1 && (
                                        <button
                                          type="button"
                                          role="menuitem"
                                          disabled={isThinking}
                                          onClick={() => {
                                            setOpenMoreMenuId(null);
                                            onRegenerateMessage(message.id);
                                          }}
                                          className="w-full flex items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] border-0 cursor-pointer disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                                        >
                                          <RotateCcw size={13} strokeWidth={1.75} />
                                          <span>Try again</span>
                                        </button>
                                      )}
                                    {message.canSaveArtifact !== false && onSaveArtifact && (
                                      <button
                                        type="button"
                                        role="menuitem"
                                        disabled={
                                          savingArtifactId === message.id ||
                                          savedArtifactIds.has(message.id)
                                        }
                                        onClick={async () => {
                                          setOpenMoreMenuId(null);
                                          setSavingArtifactId(message.id);
                                          setArtifactSaveErrorId(null);
                                          try {
                                            const saved = await onSaveArtifact(message);
                                            if (saved !== false) {
                                              setSavedArtifactIds((current) =>
                                                new Set(current).add(message.id)
                                              );
                                            }
                                          } catch {
                                            setArtifactSaveErrorId(message.id);
                                          } finally {
                                            setSavingArtifactId(null);
                                          }
                                        }}
                                        className="w-full flex items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] border-0 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                                      >
                                        <span className="flex items-center gap-2">
                                          {savedArtifactIds.has(message.id) ? (
                                            <Check
                                              size={13}
                                              className="text-[var(--text-strong,#161616)]"
                                            />
                                          ) : (
                                            <BookmarkPlus size={13} />
                                          )}
                                          <span>
                                            {savingArtifactId === message.id
                                              ? "Saving…"
                                              : savedArtifactIds.has(message.id)
                                                ? "Saved to Artifacts"
                                                : "Save to Artifacts"}
                                          </span>
                                        </span>
                                      </button>
                                    )}
                                    {onAddToNotes && (
                                      <button
                                        type="button"
                                        role="menuitem"
                                        data-testid="add-response-to-notes"
                                        onClick={() => {
                                          setOpenMoreMenuId(null);
                                          onAddToNotes(message.content, message.id);
                                        }}
                                        className="w-full flex items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                                      >
                                        <NotebookPen size={13} strokeWidth={1.75} />
                                        <span>Add to Notes</span>
                                      </button>
                                    )}
                                    {onSaveToMemory && (
                                      <button
                                        type="button"
                                        role="menuitem"
                                        data-testid="save-message-to-memory"
                                        onClick={() => {
                                          setOpenMoreMenuId(null);
                                          onSaveToMemory(message.content, "assistant");
                                        }}
                                        className="w-full flex items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                                      >
                                        <Brain size={13} strokeWidth={1.75} />
                                        <span>Save to memory</span>
                                      </button>
                                    )}
                                    {onRefinePromptFromMiss &&
                                      findOriginatingUserPrompt(messages, messageIndex) && (
                                        <button
                                          type="button"
                                          role="menuitem"
                                          data-testid="chat-refine-from-miss-trigger"
                                          aria-label="Refine prompt"
                                          disabled={isThinking}
                                          onClick={() => {
                                            setOpenMoreMenuId(null);
                                            setOpenRefineMissId(message.id);
                                          }}
                                          className="w-full flex items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] border-0 cursor-pointer disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                                        >
                                          <PenLine size={13} strokeWidth={1.75} />
                                          <span>Refine prompt</span>
                                        </button>
                                      )}
                                    {!message.isStreaming && canReadAloud(message.content) && (
                                      <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                          setOpenMoreMenuId(null);
                                          setReadAloudId(message.id);
                                        }}
                                        className="w-full flex items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                                      >
                                        <Volume2 size={13} strokeWidth={1.75} />
                                        <span>Read aloud</span>
                                      </button>
                                    )}
                                    {onForkFromMessage && (
                                      <button
                                        type="button"
                                        role="menuitem"
                                        disabled={isThinking || Boolean(forkingMessageId)}
                                        onClick={() => {
                                          setOpenMoreMenuId(null);
                                          onForkFromMessage(message.id);
                                        }}
                                        className="w-full flex items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] border-0 disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                                      >
                                        <GitBranch size={13} strokeWidth={1.75} />
                                        <span>
                                          {forkingMessageId === message.id
                                            ? "Branching…"
                                            : "Branch from here"}
                                        </span>
                                      </button>
                                    )}
                                    {onMessageFeedback && (
                                      <>
                                        {((message.canSaveArtifact !== false &&
                                          Boolean(onSaveArtifact)) ||
                                          Boolean(onForkFromMessage)) && (
                                          <div className="my-1 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]" />
                                        )}
                                        <button
                                          type="button"
                                          role="menuitemradio"
                                          aria-checked={message.feedback === "up"}
                                          onClick={() => {
                                            onMessageFeedback(
                                              message.id,
                                              message.feedback === "up" ? null : "up"
                                            );
                                            setOpenMoreMenuId(null);
                                          }}
                                          className="w-full flex items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                                        >
                                          <span className="flex items-center gap-2">
                                            <ThumbsUp size={13} strokeWidth={1.75} />
                                            <span>Helpful</span>
                                          </span>
                                          {message.feedback === "up" && (
                                            <Check
                                              size={12}
                                              className="text-[var(--text-strong,#161616)]"
                                            />
                                          )}
                                        </button>
                                        <button
                                          type="button"
                                          role="menuitemradio"
                                          aria-checked={message.feedback === "down"}
                                          onClick={() => {
                                            onMessageFeedback(
                                              message.id,
                                              message.feedback === "down" ? null : "down"
                                            );
                                            setOpenMoreMenuId(null);
                                          }}
                                          className="w-full flex items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                                        >
                                          <span className="flex items-center gap-2">
                                            <ThumbsDown size={13} strokeWidth={1.75} />
                                            <span>Not helpful</span>
                                          </span>
                                          {message.feedback === "down" && (
                                            <Check
                                              size={12}
                                              className="text-[var(--text-strong,#161616)]"
                                            />
                                          )}
                                        </button>
                                      </>
                                    )}
                                  </div>
                                )}
                                {openRefineMissId === message.id &&
                                  onRefinePromptFromMiss &&
                                  (() => {
                                    const originatingPrompt = findOriginatingUserPrompt(
                                      messages,
                                      messageIndex
                                    );
                                    if (!originatingPrompt) return null;
                                    return (
                                      <div
                                        role="menu"
                                        data-assistant-refine-miss-menu
                                        data-testid="chat-refine-from-miss-menu"
                                        aria-label="Why did this miss?"
                                        style={responseMenuPlace}
                                        className="absolute left-0 z-40 w-48 overflow-y-auto rounded-[10px] bg-[var(--surface-base,#ffffff)] p-1 space-y-0.5 shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_6px_20px_rgba(0,0,0,0.10)] text-[12px] text-[var(--text-weak,#5c5c5c)] animate-in fade-in zoom-in-95 duration-100"
                                      >
                                        <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted,#808080)]">
                                          What missed?
                                        </div>
                                        {REFINE_MISS_OPTIONS.map((option) => (
                                          <button
                                            key={option.reason}
                                            type="button"
                                            role="menuitem"
                                            data-testid={`chat-refine-miss-reason-${option.reason}`}
                                            onClick={() => {
                                              setOpenRefineMissId(null);
                                              onRefinePromptFromMiss(
                                                originatingPrompt,
                                                { reason: option.reason },
                                                message.id
                                              );
                                            }}
                                            className="w-full flex items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] border-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                                          >
                                            <span>{option.label}</span>
                                          </button>
                                        ))}
                                      </div>
                                    );
                                  })()}
                              </div>
                            )}
                          {readAloudId === message.id && (
                            <ReadingAloud
                              content={message.content}
                              onEnd={() =>
                                setReadAloudId((current) =>
                                  current === message.id ? null : current
                                )
                              }
                            />
                          )}
                          {forkingMessageId === message.id && (
                            <span className="inline-flex items-center gap-1 px-1.5 text-xs text-neutral-500">
                              <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                              <span>Branching…</span>
                            </span>
                          )}
                          {message.id === lastAssistantMessageId && retryState && (
                            <SessionRetryCard retry={retryState} onCancel={onStopRetry} />
                          )}
                          {copyFailedId === message.id && (
                            <span
                              role="status"
                              className="text-[11px] text-neutral-900 font-medium"
                            >
                              Copy failed
                            </span>
                          )}
                          {hasCompletedResponse &&
                            !isError &&
                            onOpenWorkspacePanel &&
                            (() => {
                              const artifactPayload = extractPanelArtifactPayload(message.content);
                              if (!artifactPayload) return null;
                              return (
                                <button
                                  type="button"
                                  data-testid="open-artifact-side-panel"
                                  onClick={() => onOpenWorkspacePanel(artifactPayload)}
                                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-neutral-200 bg-neutral-50 px-2.5 text-[11px] font-medium text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-900"
                                >
                                  <PanelRightOpen size={12} aria-hidden="true" />
                                  <span>Open in side panel</span>
                                </button>
                              );
                            })()}
                          {message.sources && message.sources.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                if (onOpenSourcesPane) {
                                  onOpenSourcesPane(message);
                                  return;
                                }
                                setExpandedSourcesId((prev) =>
                                  prev === message.id ? null : message.id
                                );
                              }}
                              aria-expanded={
                                onOpenSourcesPane ? undefined : expandedSourcesId === message.id
                              }
                              className="inline-flex h-7 items-center gap-1.5 rounded-full border border-neutral-200 bg-neutral-50 px-2.5 text-[11px] font-medium text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 tabular-nums"
                            >
                              <span>Sources ({message.sources.length})</span>
                            </button>
                          )}
                          {showFooterModelName && (
                            <span className="hidden sm:inline-flex items-center text-[12px] font-[440] text-[var(--text-muted,#808080)] select-none">
                              {modelDisplayName}
                            </span>
                          )}
                        </div>
                        {hasCompletedResponse &&
                          !isError &&
                          (() => {
                            const turnDiffs = extractTurnDiffs(message);
                            if (turnDiffs.length === 0 || !onOpenReviewPane) return null;
                            return (
                              <div
                                data-slot="turn-outputs"
                                className="ml-auto flex items-center gap-1.5 text-[12px]"
                              >
                                <button
                                  type="button"
                                  onClick={() => onOpenReviewPane(message.id)}
                                  className="hidden sm:inline-flex h-7 items-center rounded-full border-0 bg-[var(--surface-inset,#f2f2f2)] px-2.5 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:text-[var(--text-strong,#161616)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                                >
                                  Review
                                </button>
                              </div>
                            );
                          })()}
                      </div>
                      {hasCompletedResponse &&
                        !isError &&
                        expandedDiffTurnIds[message.id] &&
                        (() => {
                          const turnDiffs = extractTurnDiffs(message);
                          if (turnDiffs.length === 0) return null;
                          const showAll = Boolean(showAllDiffTurnIds[message.id]);
                          const visibleDiffs = showAll
                            ? turnDiffs
                            : turnDiffs.slice(0, TURN_DIFF_ROW_LIMIT);
                          return (
                            <div className="mt-1.5 space-y-0.5 text-xs">
                              {visibleDiffs.map((diff) => (
                                <button
                                  key={diff.id}
                                  type="button"
                                  onClick={() => onOpenReviewPane?.(message.id)}
                                  className="w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[11px] text-neutral-700 hover:bg-neutral-100/80 border-0 bg-transparent"
                                >
                                  <span className="truncate font-medium text-neutral-800">
                                    {diff.title}
                                  </span>
                                  <span className="shrink-0 font-mono text-[10px] text-emerald-700 tabular-nums">
                                    +{diff.linesAdded}
                                  </span>
                                </button>
                              ))}
                              {turnDiffs.length > TURN_DIFF_ROW_LIMIT && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setShowAllDiffTurnIds((prev) => ({
                                      ...prev,
                                      [message.id]: !showAll,
                                    }))
                                  }
                                  className="px-2 pt-1 text-[11px] font-medium text-neutral-600 hover:text-neutral-950 border-0 bg-transparent"
                                >
                                  {showAll ? "Show fewer" : `Show all ${turnDiffs.length} outputs`}
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      {isStopped && (
                        <div className="mt-2">
                          <TimelineSeparator
                            label="Interrupted"
                            testId="chat-turn-interrupted-divider"
                          />
                        </div>
                      )}
                      {expandedSourcesId === message.id &&
                        message.sources &&
                        message.sources.length > 0 && (
                          <div
                            className="mt-2 rounded-xl border border-neutral-200 bg-neutral-50/70 p-2.5 text-xs text-neutral-700 space-y-1.5"
                            aria-label="Turn sources"
                          >
                            {message.sources.map((src, idx) => (
                              <div
                                key={`${src.url ?? src.title}-${idx}`}
                                className="flex flex-col gap-0.5"
                              >
                                {src.url ? (
                                  <a
                                    href={src.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="font-medium text-neutral-900 underline decoration-neutral-300 hover:decoration-neutral-700 truncate"
                                  >
                                    {src.title}
                                  </a>
                                ) : (
                                  <span className="font-medium text-neutral-900 truncate">
                                    {src.title}
                                  </span>
                                )}
                                {src.snippet && (
                                  <p className="text-[11px] text-neutral-500 line-clamp-2">
                                    {src.snippet}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      {artifactSaveErrorId === message.id && (
                        <p className="text-xs text-neutral-900 font-medium" role="alert">
                          Could not save this response. Your chat is still here; retry when your
                          connection is available.
                        </p>
                      )}

                      {/* Action suggestion chips */}
                      {message.actionChips && message.actionChips.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 mt-4 select-none">
                          {message.actionChips.map((chip, cIdx) => (
                            <button
                              key={cIdx}
                              type="button"
                              onClick={() => onSelectActionChip?.(chip, message.id)}
                              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-[12px] font-semibold transition-[background-color,color,box-shadow,transform] duration-150 cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2 active:scale-[0.98] ${
                                chip === "Connect API Key"
                                  ? "bg-neutral-100 text-neutral-800 shadow-xs hover:-translate-y-0.5 hover:bg-neutral-200"
                                  : "bg-neutral-100 text-neutral-800 shadow-2xs hover:bg-neutral-200 hover:text-neutral-950 hover:-translate-y-0.5"
                              }`}
                            >
                              {chip === "Connect API Key" && (
                                <KeyRound size={14} strokeWidth={1.75} />
                              )}
                              <span>{chip}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </React.Fragment>
              );
            })}
            {checkpoint && !checkpointBoundaryMessageId && (
              <CheckpointDivider checkpoint={checkpoint} />
            )}
            {isCompacting ? (
              <TimelineSeparator
                testId="chat-compaction-started-divider"
                label="Session compaction started"
                action={
                  onCancelCompaction ? (
                    <button
                      type="button"
                      onClick={onCancelCompaction}
                      className="ml-1 text-[12px] font-medium text-neutral-500 hover:text-neutral-900 border-0 bg-transparent p-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 rounded"
                    >
                      Cancel
                    </button>
                  ) : undefined
                }
              />
            ) : Boolean(compactionStatus) &&
              compactionStatus !== "Compacting conversation…" &&
              compactionStatus !== "Conversation checkpoint active" &&
              compactionStatus !== "Conversation compacted" ? (
              <TimelineSeparator
                testId="chat-compaction-failed-divider"
                label={
                  compactionStatus === "Compaction cancelled"
                    ? "Session compaction cancelled"
                    : "Session compaction failed"
                }
                value={
                  compactionStatus !== "Compaction cancelled" &&
                  compactionStatus !== "Could not compact this conversation."
                    ? compactionStatus
                    : undefined
                }
              />
            ) : null}
            {afterMessages}
          </div>
        </div>
        {selectedResponse && (
          <div
            className="fixed z-40 inline-flex -translate-x-1/2 items-center gap-1 rounded-[8px] border-0 bg-white/95 p-1 shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_4px_12px_rgba(0,0,0,0.08)] backdrop-blur-sm animate-in fade-in zoom-in-95 duration-100"
            style={{ left: selectedResponse.left, top: selectedResponse.top }}
            role="toolbar"
            aria-label="Selected response actions"
          >
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void handleCopySelection()}
              className="inline-flex h-7 items-center gap-1.5 rounded-[6px] border-0 bg-transparent px-2.5 text-[12px] font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7698fd]"
            >
              {selectionCopied ? <Check size={13} /> : <Copy size={13} />}
              {selectionCopied ? "Copied" : selectionCopyFailed ? "Copy failed" : "Copy selection"}
            </button>
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={handleContinueFromSelection}
              className="inline-flex h-7 items-center gap-1.5 rounded-[6px] border-0 bg-[var(--surface-raised,#fafafa)] px-2.5 text-[12px] font-medium text-[var(--text-strong,#161616)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.10)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7698fd]"
            >
              Continue from this
            </button>
            {onAddToNotes && (
              <button
                type="button"
                data-testid="add-selection-to-notes"
                onMouseDown={(event) => event.preventDefault()}
                onClick={handleAddSelectionToNotes}
                className="inline-flex h-7 items-center gap-1.5 rounded-[6px] border-0 bg-transparent px-2.5 text-[12px] font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-black/[0.04] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7698fd]"
              >
                <NotebookPen size={13} aria-hidden="true" />
                Add to Notes
              </button>
            )}
          </div>
        )}
        {showJumpToLatest && (
          <button
            type="button"
            onClick={jumpToLatest}
            className={`chat-jump-to-latest group absolute z-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7698fd] focus-visible:ring-offset-2 ${isGeneratingLatest ? "is-generating" : ""}`}
            aria-label={
              isGeneratingLatest
                ? "Generating response. Jump to latest message"
                : "Jump to latest message"
            }
            title={
              isGeneratingLatest ? "Generating response · Jump to latest" : "Jump to latest message"
            }
          >
            <ArrowDown
              size={15}
              strokeWidth={2}
              className={`transition-transform duration-150 ease-out group-hover:translate-y-0.5 ${
                isGeneratingLatest
                  ? "text-[var(--text-strong,#161616)]"
                  : "text-[var(--text-weak,#5c5c5c)] group-hover:text-[var(--text-strong,#161616)]"
              }`}
              aria-hidden="true"
            />
            {isGeneratingLatest && (
              <span
                aria-hidden="true"
                className="absolute -top-[1px] -right-[1px] box-content size-[7px] rounded-full border-[1.5px] border-[var(--surface-base,#ffffff)] bg-[#3b5cf6]"
              />
            )}
          </button>
        )}

        {activeLightboxImage && (
          <ImageLightboxModal
            src={activeLightboxImage.src}
            alt={activeLightboxImage.alt}
            fileName={activeLightboxImage.fileName}
            fileSize={activeLightboxImage.fileSize}
            onClose={() => setActiveLightboxImage(null)}
          />
        )}
      </div>
    );
  }
);

async function writeTextToClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const fallback = document.createElement("textarea");
  fallback.value = text;
  fallback.setAttribute("readonly", "");
  fallback.style.position = "fixed";
  fallback.style.opacity = "0";
  document.body.appendChild(fallback);
  let copied = false;
  try {
    fallback.select();
    copied = document.execCommand("copy");
  } finally {
    fallback.remove();
  }
  if (!copied) throw new Error("Clipboard copy was unavailable");
}

function formatFileSize(bytes?: number) {
  if (!bytes || Number.isNaN(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1_000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1_000).toFixed(1)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function ChatFileAttachment({
  file,
  mimeType,
  previewUrl,
  messageId,
  attachmentIndex,
  onLoad,
  onOpenWorkspacePanel,
  isImage,
}: {
  file: NonNullable<ChatMessage["attachments"]>[number];
  mimeType: string;
  previewUrl?: string;
  messageId: string;
  attachmentIndex: number;
  onLoad?: ChatMessagesProps["onLoadAttachmentPreview"];
  onOpenWorkspacePanel?: ChatMessagesProps["onOpenWorkspacePanel"];
  isImage: boolean;
}) {
  const [loadedUrl, setLoadedUrl] = useState<string | undefined>(previewUrl);
  const [isLoading, setIsLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isPdfPreviewOpen, setIsPdfPreviewOpen] = useState(false);
  const isPdf = mimeType === "application/pdf" || /\.pdf$/i.test(file.name);
  const fileKind = isPdf
    ? "PDF"
    : isImage
      ? "Image"
      : mimeType.includes("spreadsheet") || /\.(csv|xlsx?)$/i.test(file.name)
        ? "Spreadsheet"
        : mimeType.includes("presentation") || /\.(pptx?)$/i.test(file.name)
          ? "Presentation"
          : mimeType.includes("word") || /\.(docx?)$/i.test(file.name)
            ? "Document"
            : "File";

  const prepareFile = async () => {
    if (!file.storagePath || !onLoad || isLoading) return;
    setIsLoading(true);
    setLoadFailed(false);
    try {
      const url = await onLoad(messageId, attachmentIndex, file.storagePath, mimeType);
      if (url) setLoadedUrl(url);
      else setLoadFailed(true);
    } catch {
      setLoadFailed(true);
    } finally {
      setIsLoading(false);
    }
  };

  const action = loadedUrl ? (
    <>
      {isPdf && (
        <button
          type="button"
          onClick={() => setIsPdfPreviewOpen((open) => !open)}
          aria-expanded={isPdfPreviewOpen}
          aria-label={`${isPdfPreviewOpen ? "Hide" : "Preview"} ${file.name}`}
          className="shrink-0 text-neutral-700 underline underline-offset-2 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
        >
          {isPdfPreviewOpen ? "Hide preview" : "Preview"}
        </button>
      )}
      <a
        href={loadedUrl}
        target={isPdf ? "_blank" : undefined}
        rel={isPdf ? "noopener noreferrer" : undefined}
        download={isPdf ? undefined : file.name}
        aria-label={`${isPdf ? "Open" : "Download"} ${file.name}`}
        className="shrink-0 text-neutral-700 underline underline-offset-2 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
      >
        {isPdf ? "Open" : "Download"}
      </a>
    </>
  ) : file.storagePath && onLoad ? (
    <button
      type="button"
      onClick={() => void prepareFile()}
      disabled={isLoading}
      className="shrink-0 text-neutral-700 underline underline-offset-2 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 disabled:opacity-60"
    >
      {isLoading ? "Preparing…" : loadFailed ? "Retry" : isPdf ? "Load PDF" : "Prepare"}
    </button>
  ) : null;

  return (
    <div className={`min-w-0 max-w-full ${isPdf && loadedUrl && isPdfPreviewOpen ? "w-full" : ""}`}>
      <div
        className="inline-flex max-w-full items-center gap-2 rounded-xl border-0 bg-neutral-200/70 px-3 py-1.5 text-[12px] font-medium leading-4 text-neutral-800 shadow-xs"
        title={`${file.name} · ${fileKind} · ${formatFileSize(file.size)}`}
      >
        <FileText size={14} className="shrink-0 text-neutral-500" aria-hidden="true" />
        <span className="max-w-56 truncate">{file.name}</span>
        <span className="shrink-0 text-[10px] font-medium text-neutral-500">{fileKind}</span>
        <span className="shrink-0 text-[11px] font-normal text-neutral-400">
          {formatFileSize(file.size)}
        </span>
        {action}
        {!isImage && !isPdf && onOpenWorkspacePanel && (
          <button
            type="button"
            data-testid="open-document-side-panel"
            onClick={() =>
              onOpenWorkspacePanel({
                kind: "document",
                title: file.name,
                fileName: file.name,
                ...(mimeType ? { mimeType } : {}),
                ...(file.content?.trim() ? { excerpt: file.content.slice(0, 16_000) } : {}),
              })
            }
            className="shrink-0 cursor-pointer border-0 bg-transparent p-0 text-neutral-700 underline underline-offset-2 hover:text-neutral-950"
          >
            Side panel
          </button>
        )}
      </div>
      {isPdf && loadedUrl && isPdfPreviewOpen && (
        <div
          id={`pdf-preview-${messageId}-${attachmentIndex}`}
          className="mt-2 w-full max-w-3xl overflow-hidden rounded-xl bg-neutral-100"
        >
          <iframe
            src={loadedUrl}
            title={`PDF preview: ${file.name}`}
            className="block h-[min(70vh,48rem)] min-h-80 w-full border-0 bg-white"
          />
        </div>
      )}
    </div>
  );
}

function ChatImageAttachmentPreview({
  file,
  messageId,
  attachmentIndex,
  previewUrl,
  onLoad,
  onOpen,
}: {
  file: NonNullable<ChatMessage["attachments"]>[number];
  messageId: string;
  attachmentIndex: number;
  previewUrl?: string;
  onLoad?: (
    messageId: string,
    attachmentIndex: number,
    storagePath: string,
    mimeType: string
  ) => Promise<string | undefined>;
  onOpen: (url: string) => void;
}) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [loadedUrl, setLoadedUrl] = useState(previewUrl);
  const [isLoading, setIsLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const requestPreview = React.useCallback(
    async (isCurrent: () => boolean = () => true) => {
      if (!file.storagePath || !file.mimeType || !onLoad) return;
      setLoadFailed(false);
      setIsLoading(true);
      try {
        const url = await onLoad(messageId, attachmentIndex, file.storagePath, file.mimeType);
        if (!isCurrent()) return;
        if (url) setLoadedUrl(url);
        else setLoadFailed(true);
      } catch {
        if (isCurrent()) setLoadFailed(true);
      } finally {
        if (isCurrent()) setIsLoading(false);
      }
    },
    [attachmentIndex, file.mimeType, file.storagePath, messageId, onLoad]
  );

  React.useEffect(() => {
    setLoadedUrl(previewUrl);
  }, [previewUrl]);

  React.useEffect(() => {
    if (loadedUrl || !file.storagePath || !file.mimeType || !onLoad) {
      return;
    }

    const target = containerRef.current;
    if (!target) return;
    let cancelled = false;
    const loadPreview = () => {
      void requestPreview(() => !cancelled);
    };
    if (typeof IntersectionObserver === "undefined") {
      loadPreview();
      return () => {
        cancelled = true;
      };
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        loadPreview();
      },
      { rootMargin: "240px" }
    );
    observer.observe(target);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [file.storagePath, file.mimeType, loadedUrl, requestPreview]);

  return (
    <div
      ref={containerRef}
      role={loadedUrl ? "button" : undefined}
      tabIndex={loadedUrl ? 0 : undefined}
      onClick={loadedUrl ? () => onOpen(loadedUrl) : undefined}
      onKeyDown={
        loadedUrl
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onOpen(loadedUrl);
              }
            }
          : undefined
      }
      aria-busy={!loadedUrl && isLoading}
      aria-label={loadedUrl ? `Preview attachment: ${file.name}` : undefined}
      title={loadedUrl ? `Click to preview: ${file.name}` : file.name}
      className={`group/img relative min-h-20 min-w-28 overflow-hidden rounded-xl bg-neutral-100 ${loadedUrl ? "cursor-zoom-in shadow-xs transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400" : ""}`}
    >
      {loadedUrl ? (
        <>
          <img
            src={loadedUrl}
            alt={file.name}
            loading="lazy"
            className="block max-h-60 max-w-xs rounded-xl object-contain"
          />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 transition-opacity group-hover/img:opacity-100">
            <span className="flex items-center gap-1.5 rounded-lg bg-neutral-900/80 px-2.5 py-1 text-xs font-medium text-white shadow-sm">
              <ZoomIn size={13} />
              Preview
            </span>
          </div>
        </>
      ) : (
        <span className="flex min-h-20 items-center gap-2 px-3 text-[11px] text-neutral-500">
          <ImageIcon size={14} aria-hidden="true" />
          {isLoading ? (
            <span className="max-w-28 truncate">Loading image…</span>
          ) : loadFailed ? (
            <>
              <span className="max-w-28 truncate">Image unavailable</span>
              <button
                type="button"
                onClick={() => void requestPreview()}
                className="shrink-0 text-neutral-700 underline underline-offset-2 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
              >
                Retry
              </button>
            </>
          ) : (
            <span className="max-w-28 truncate">{file.name}</span>
          )}
        </span>
      )}
    </div>
  );
}
