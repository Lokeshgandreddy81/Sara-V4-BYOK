import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { ChatSidebar, type ActiveRunSidebarItem } from "./ChatSidebar";
import { ChatMessages } from "./ChatMessages";
import { ConversationScrubber } from "./ConversationScrubber";
import { AgentInspectorDrawer } from "./AgentInspectorDrawer";
import { AgentFocusHeader } from "./AgentFocusHeader";
import { LiveBudgetPill } from "./LiveBudgetPill";
import { LoadFailed } from "./LoadFailed";
import { SaveToMemoryModal } from "./SaveToMemoryModal";
import { DueFlashcardsModal } from "./flashcards/DueFlashcardsModal";
import { latestFlashcards } from "../state/flashcardsMessage";
import { useDueFlashcards, useFlashcardDeck } from "../state/useFlashcards";
import { streamLocalChatCompletion } from "../services/localModelClient";
import { buildLocalMessages } from "../state/requestMessages";
import {
  LOCAL_MODEL_CONFIG_CHANGED_EVENT,
  LOCAL_MODEL_STORAGE_KEY,
  loadLocalModelConfig,
  resolveActiveLocalModelEndpoint,
  saveLocalModelConfig,
  type LocalModelConfig,
} from "../state/localModelStorage";
import { loadLocalConversationsIdb, upsertLocalConversationIdb } from "../state/localChatIdbStore";
import {
  AgentHandoffDagView,
  AgentWorkspaceLayoutMenu,
  resolveAgentWorkspaceGridSpec,
  type AgentWorkspaceLayout,
} from "./AgentWorkspaceLayoutMenu";
import { SessionReviewDrawer } from "./SessionReviewDrawer";
import { BranchedChatSidePane } from "./BranchedChatSidePane";
import { SourcesPanel } from "./SourcesPanel";
import { RightWorkspacePanel } from "./RightWorkspacePanel";
import {
  CodingWorkspacePaneControls,
  type CodingWorkspacePane,
} from "./coding-challenges/CodingWorkspacePaneControls";
import {
  DEFAULT_CODING_WORKSPACE_LAYOUT,
  clampNumeric,
  loadCodingWorkspaceLayout,
  saveCodingWorkspaceLayout,
  type CodingWorkspaceLayoutPrefs,
} from "./coding-challenges/codingEditorSettings";
import { TaskPlanSidePanel } from "./TaskPlanSidePanel";
import { chooseTaskPresentation, type TaskPlanPresentation } from "./taskPlanLayout";
import { planTasks } from "./thinkingProgress";
import {
  resolveCodingWorkspaceChallenge,
  sameCodingWorkspaceConversation,
  type CodingWorkspaceConversationIdentity,
} from "../state/codingChallengeWorkspace";
import {
  CodingChallengeDraftStore,
  getCodingChallengeDraftConversationKey,
} from "../state/codingChallengeDrafts";
import type { ChatProgressTask, WorkspacePanelPayload } from "@charan-interiors/contracts";
import type { ResolvedRoadmapBlockNode, RoadmapBlockNodeAction } from "../../roadmaps/publicApi";
import {
  fetchChapterDocumentIndexStatus,
  getLinkedDocument,
  linkDocumentToThread,
  normalizeChapterDocumentId,
  THREAD_DOCUMENT_LINKS_EVENT,
  type LinkedThreadDocument,
  type LinkThreadDocumentInput,
} from "../../chapters/publicApi";

import { ChatToastStack, type ChatToastItem } from "./ChatToastStack";

function buildThreadDocInputFromPdf(pdfAtt: {
  id?: string;
  name: string;
  storagePath?: string;
  documentHash?: string;
  pageCount?: number;
  content?: string;
}): LinkThreadDocumentInput | null {
  const normalizedDocId = normalizeChapterDocumentId(
    pdfAtt.documentHash || pdfAtt.storagePath || pdfAtt.id || pdfAtt.name
  );
  if (!normalizedDocId) return null;
  // Older chats kept the whole text of a PDF, but not how many pages it has.
  const pageCount = pdfAtt.pageCount ?? pdfAtt.content?.match(/^--- Page \d+ ---$/gm)?.length;
  return {
    documentId: normalizedDocId,
    documentTitle: pdfAtt.name,
    ...(pageCount ? { pageCount } : {}),
  };
}
import { ChatWindowModals } from "./ChatWindowModals";
import { formatContextMeterSummary } from "../state/contextCompaction";
import {
  buildArtifactApprovalPrompt,
  buildArtifactChangeRequestPrompt,
} from "../state/artifactReview";
import { collectConversationTurnDiffs } from "../state/turnDiffs";
import {
  mergePersistedSubagentRuns,
  latestSwarmSnapshot,
  reconcileSubagentSnapshotStatus,
} from "../state/subagentStatusReconciliation";
import { readAgentTranscript } from "../state/agentTranscript";
import { listChatAgents } from "../state/chatAgents";
import { chatToolSelectionRequestFields } from "../state/chatToolSelection";
import {
  getUserBranchMetaMap,
  recordUserEditBranch,
  selectUserEditBranch,
  type UserEditBranchGroup,
} from "../state/userEditBranches";
import { ChatInput, type ChatInputContextUsage } from "./ChatInput";
import {
  formatGrillMeBriefMarkdown,
  parseGrillMeContent,
  type GrillMeBriefPayload,
  type GrillMeDecision,
  type GrillMeOption,
  type GrillMeQuestionPayload,
} from "./grillMe/grillMeParser";
import {
  formatLearnSkillMarkdown,
  toSkillSlug,
  type LearnDraftPayload,
  type LearnTarget,
} from "./learn/learnParser";
import { fetchChatPreferences, saveChatPreferences } from "../services/chatPreferencesApi";
import { createSkillFromJson } from "../../skills/publicApi";
import { InThreadFindBar } from "./InThreadFindBar";
import { ContextCompactionControls } from "./ContextCompactionControls";
import { ChatClarificationPanel } from "./ChatClarificationPanel";
import { SessionPermissionDock } from "./SessionPermissionDock";
import { DiagramPreviewContext, type DiagramPreview } from "./intelligent-ui/DiagramPreviewContext";
const LazyDiagramPreviewTools = React.lazy(() =>
  import("./intelligent-ui/DiagramPreviewTools").then((m) => ({
    default: m.DiagramPreviewTools,
  }))
);
const LazySnowCanvas = React.lazy(() =>
  import("../../../app/seasonal/SeasonalSnowLayer").then((m) => ({ default: m.SnowCanvas }))
);
const LazySnowDrift = React.lazy(() =>
  import("../../../app/seasonal/SeasonalSnowLayer").then((m) => ({ default: m.SnowDrift }))
);
import {
  Archive,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileText,
  GitFork,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  PanelLeft,
  PanelRight,
  Pencil,
  Pin,
  Redo2,
  RotateCcw,
  Search,
  Share2,
  Snowflake,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { CustomizeCategory } from "../../customize";
import {
  ChatWorkspaceScreens,
  type ChatWorkspaceView,
} from "../pages/ChatPage/ChatWorkspaceScreens";
import {
  canUseModel,
  ConnectFirstModel,
  getKeyForModel,
  getProviderChatRequestConfig,
  rememberChosenModel,
  useModelCatalog,
  useProviderKeys,
  useStartingModel,
} from "../../customize/publicApi";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { SeasonalGreeting } from "../../../app/seasonal/SeasonalGreeting";
import { useSeasonalEffects } from "../../../app/seasonal/useSeasonalEffects";
import {
  clearFirstChatGreeting,
  greetingText,
  readFirstChatGreeting,
  type FirstChatGreeting,
} from "../../../app/profile/firstChatGreeting";
import {
  applyConversationPatch,
  authenticatedChatFetch,
  branchConversationSubagent,
  cancelActiveRun,
  cancelSubagent,
  commentConversationPatch,
  createTeamPreset,
  deleteTeamPreset,
  fetchConversationPatchDetail,
  fetchConversationPatches,
  fetchConversationSubagentDetail,
  fetchConversationSubagents,
  fetchTeamPresets,
  fetchWorkspaceApprovals,
  fetchWorkspaceSessions,
  fetchWorkspaceSpend,
  mergePatchPreviewPreservingDiffs,
  rejectConversationPatch,
  requestConversationPatchRevision,
  resolveActiveRunPermission,
  rollbackConversationPatch,
  runSelectiveTeamRerun,
  sendSubagentFollowUp,
  steerActiveRun,
  updateTeamPreset,
  verifyConversationPatch,
  type PersistedSubagentRun,
  type SelectiveRerunClientResult,
} from "../../../app/api/chatApi";
import type { InboxPermissionDecision } from "./ApprovalInboxPanel";
import type { PatchReviewActionState } from "./PatchReviewCard";
import type {
  ChatRequest,
  CreateTeamPresetRequest,
  SubagentAttemptRecord,
  TeamPreset,
  UpdateTeamPresetRequest,
  WorkspaceApprovalItem,
  WorkspaceChildSession,
  WorkspaceSessionFilter,
  WorkspaceSpendDashboard,
  WorkspaceSpendEntry,
} from "@charan-interiors/contracts";
import {
  CHILD_RETRY_PROMPT,
  buildAgentRailItems,
  type AgentRailItem,
  buildFallbackSwarmForPersistedChild,
  findSwarmIdForChild,
  isLiveSubagentStatus,
  updateWorkspaceSearch,
} from "../state/workspaceNavigation";
import { AgentsWorkspaceRail } from "./AgentsWorkspaceRail";
import { buildPatchRevisionPrompt } from "../state/patchRevision";
import {
  clearResumableChatRun,
  getResumableChatRun,
  markRunStoppedByUser,
  resumeActiveChatRun,
  stripSupersededTrailingUserMessages,
} from "../state/chatRunExecutor";
import { filesForMessage, filesToResend, rememberText } from "../../../app/files/attachedFiles";
import {
  type ChatAttachmentFile,
  isPdfFile,
  revokeChatAttachmentPreviewUrls,
} from "../../../app/files/chatAttachments";
import type {
  ChatConversation,
  ChatMessage,
  ChatQuote,
  AiModelId,
  EffortLevel,
  ResponseVersion,
  SwarmMode,
} from "./chatTypes";
import { extractPriorVersions, selectMessageVersion } from "../state/responseVersions";
import { UnansweredQuestion } from "./UnansweredQuestion";
import { buildRoadmapNodeActionMessage } from "../state/roadmapNodeAction";
import { addUniqueQuote } from "../state/chatQuotes";
import {
  getModelMeta,
  type ChatPermissionActionKind,
  type ChatElicitationValue,
  type ChatPermissionRequest,
  type ChatSubagentNode,
  type ComputedRow,
  type SubagentPatchPreviewRecord,
} from "@charan-interiors/contracts";
import {
  buildPermissionDecisionPrompt,
  shouldAutoApprovePermission,
  type PermissionDecision,
  type SandboxPolicyMode,
} from "../state/permissionGate";
import { getConversationSkills, type SkillItem } from "../../skills";
import { getStoredArtifacts, type ArtifactItem } from "../../artifacts/publicApi";
import { getLocalProjects, type ProjectItem } from "../../projects/publicApi";
import { SubagentLifecycleDock } from "./SubagentLifecycleDock";
import { ActiveTeamPresetPill } from "./TeamPresetPanel";
import { chatRunStore, hasOnlyWrittenText, MAX_QUEUED_FOLLOW_UPS } from "../state/chatRunStore";
import { chatConversationStore, isDraftConversationId } from "../state/chatConversationStore";
import { chatRunUiStore } from "../state/chatRunUiStore";
import { appendConversationNote, isOpenNotesCommand } from "../state/conversationNotesApi";
import { ConversationNotesPanel } from "./session-notes";
import {
  fetchCodingCapabilities,
  formatSubmissionMessage,
  revealCodingSolution,
  revealDebugLabFix,
  revealFlashcard,
  revealSqlLabQuery,
  runCodingChallenge,
  submitCodingChallenge,
  submitDebugLabPatch,
  submitSqlLabQuery,
} from "../state/learningCardsApi";
import {
  collectSideExchanges,
  lessonMessagesForSideThread,
  parseSideCommand,
} from "../state/sideQuestions";
import {
  afterDrawingSent,
  captureDrawing,
  drawingReference,
  isOpenDrawCommand,
  toDrawingAttachment,
} from "../state/drawingSubmission";
import {
  DrawingPadPanel,
  createDrawingState,
  isDrawingPending,
  rasterizeDrawing,
  type DrawingCanvasSnapshot,
} from "./drawing-pad";
import {
  isTeachingPracticeChatMode,
  latestStickyChatMode,
  resolveOutgoingChatMode,
  type ChatModeMetadata,
} from "../state/modeMetadata";
import {
  createGoalState,
  type GoalCommand,
  type GoalState,
  type PracticeAttemptSubmission,
  type PromptGenieMissFeedback,
  type PromptGeniePreferences,
  type QuestionAnswerSubmission,
  ReviewRating,
  SanitizedCodingChallenge,
  SanitizedDebugLabChallenge,
  SanitizedSqlChallenge,
} from "@charan-interiors/contracts";
import {
  loadPersistedSessionMeta,
  resolveSessionSandboxPolicy,
  resolveSessionSwarmMode,
  savePersistedSessionMeta,
  type ForkLineageEntry,
  type SessionRevertStack,
} from "../state/sessionMetaStorage";
import {
  hydrateConversationWithSideLink,
  loadPersistedLearningState,
  resolveConversationSideLink,
  savePersistedLearningState,
  type PersistedSideLink,
} from "../state/learningPersistence";
import {
  loadLocalPromptGeniePreferences,
  saveLocalPromptGeniePreferences,
} from "../state/promptGenieState";
import {
  fetchPromptGeniePreferences,
  savePromptGeniePreferences,
} from "../services/promptGenieApi";
import { createQueuedRunRequest, pendingUserMessageSaves } from "../state/chatRunStore";
import { useFeatureIntroModal } from "../../../app/hooks/useFeatureIntroModal";
import { pagePoint, pageRect, pageSize, pageZoom } from "../../../app/theme/pageZoom";
import {
  estimateConversationContextTokens,
  shouldAutoCompactContext,
} from "../state/contextCompaction";
import { useEscapeGoesBack } from "../hooks/useEscapeGoesBack";
import { useInThreadFind } from "../hooks/useInThreadFind";
import { useConversationExport } from "../hooks/useConversationExport";
import { useConversationHydration, usePendingSearchJump } from "../hooks/useConversationHydration";
import {
  buildClientForkConversation,
  mapStoredConversationToChatConversation,
  type StoredConversationInput,
} from "../state/conversationFork";

const DEFAULT_CHAT_MODEL: AiModelId = "openrouter-nemotron-3.5-lightning-free";

interface ScopedDiagramPreview {
  conversationKey: string;
  preview: DiagramPreview;
}

function getSelectableChatModel(model?: AiModelId): AiModelId {
  return model && getModelMeta(model).isChatModel ? model : DEFAULT_CHAT_MODEL;
}

function calculateAgentPreviewWidthBounds(containerWidth: number) {
  return {
    min: 360,
    max: Math.max(
      360,
      Math.min(900, Math.floor(containerWidth - 420), Math.floor(containerWidth * 0.52))
    ),
  };
}

function applySubagentFollowUpOutcome(
  existing: PersistedSubagentRun | undefined,
  conversationId: string,
  swarmId: string | null,
  agent: ChatSubagentNode,
  prompt: string,
  outcome: {
    status: "steered" | "queued" | "replied";
    run: PersistedSubagentRun | null;
    reply?: string;
  }
): PersistedSubagentRun {
  const now = Date.now();
  if (outcome.run) {
    const messages = [...outcome.run.messages];
    const replyText = outcome.reply?.trim();
    if (replyText) {
      const last = messages[messages.length - 1];
      if (!last || last.role !== "assistant" || last.content.trim() !== replyText) {
        messages.push({
          id: `subagent-reply-${now}`,
          role: "assistant",
          content: outcome.reply!,
          createdAt: now,
        });
      }
    }
    return {
      ...outcome.run,
      messages,
      updatedAt: outcome.run.updatedAt,
    };
  }

  const base: PersistedSubagentRun = existing ?? {
    id: agent.id,
    conversationId,
    parentRunId: swarmId,
    parentAgentId: null,
    role: agent.name,
    typeName: agent.role,
    objective: agent.objective,
    status: agent.status,
    toolEvents: [],
    messages: [],
    summary: agent.summary ?? null,
    error: null,
    startedAt: agent.startedAt ?? now,
    updatedAt: now,
    finishedAt: null,
  };
  const nextMessages = [
    ...base.messages,
    {
      id: `subagent-user-${now}`,
      role: "user" as const,
      content: prompt,
      createdAt: now,
    },
    ...(outcome.reply?.trim()
      ? [
          {
            id: `subagent-reply-${now}`,
            role: "assistant" as const,
            content: outcome.reply,
            createdAt: now + 1,
          },
        ]
      : []),
  ];
  return {
    ...base,
    messages: nextMessages,
    updatedAt: now,
  };
}

async function readSettledJsonArray<T>(
  result: PromiseSettledResult<Response>,
  extract: (payload: Record<string, unknown>) => unknown
): Promise<T[]> {
  if (result.status !== "fulfilled" || !result.value.ok) return [];
  try {
    const payload = (await result.value.json()) as Record<string, unknown>;
    const items = extract(payload);
    return Array.isArray(items) ? (items as T[]) : [];
  } catch {
    return [];
  }
}

const GhostIcon: React.FC<{ size?: number; className?: string }> = ({
  size = 18,
  className = "text-neutral-700",
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    <path d="M3 13a9 9 0 0 1 18 0v8q-3-3.5-6 0q-3-3.5-6 0q-3-3.5-6 0Z" />
    <circle cx="9" cy="11.5" r="1.2" fill="currentColor" stroke="none" />
    <circle cx="15" cy="11.5" r="1.2" fill="currentColor" stroke="none" />
  </svg>
);

export interface ChatWindowProps {
  isOpen: boolean;
  onClose: () => void;
  chapters?: ComputedRow[];
  docTitle?: string;
  initialCustomizeCategory?: CustomizeCategory;
  initialConversationId?: string;
  /** Deep link: the parent run and child to open in the inspector once loaded. */
  initialRunId?: string;
  initialChildAgentId?: string;
  /** Deep link: `agents` opens the conversation's agents workspace. */
  initialAgentPane?: "agents";
  /** Deep link: initial status and project filters for the child sessions list. */
  initialWorkspaceFilter?: WorkspaceSessionFilter;
  initialWorkspaceProjectId?: string;
  initialView?:
    | "chat"
    | "projects"
    | "artifacts"
    | "customize"
    | "plugins"
    | "benchmarks"
    | "chapters"
    | "roadmaps"
    | "teams"
    | "scheduled"
    | "archived"
    | "feedback";
  onViewChange?: (
    view:
      | "chat"
      | "projects"
      | "artifacts"
      | "customize"
      | "plugins"
      | "benchmarks"
      | "chapters"
      | "roadmaps"
      | "teams"
      | "scheduled"
      | "archived"
      | "feedback"
  ) => void;
  onOpenScheduledTasks?: () => void;
}

export const ChatWindow: React.FC<ChatWindowProps> = ({
  isOpen,
  onClose,
  chapters = [],
  docTitle = "Document",
  initialCustomizeCategory = "Connectors",
  initialConversationId,
  initialRunId,
  initialChildAgentId,
  initialAgentPane,
  initialWorkspaceFilter,
  initialWorkspaceProjectId,
  initialView = "chat",
  onViewChange,
  onOpenScheduledTasks,
}) => {
  const { user } = useChatAuth();
  const seasonal = useSeasonalEffects();
  const currentUserId = user?.uid ?? null;
  const currentUserIdRef = useRef<string | null>(currentUserId);
  currentUserIdRef.current = currentUserId;
  const [activeView, setActiveView] = useState<
    | "chat"
    | "projects"
    | "artifacts"
    | "customize"
    | "plugins"
    | "benchmarks"
    | "chapters"
    | "roadmaps"
    | "teams"
    | "scheduled"
    | "archived"
    | "feedback"
  >(initialView);
  const viewHistoryRef = useRef<ChatWorkspaceView[]>([]);
  const [customizeInitialCategory, setCustomizeInitialCategory] =
    useState<CustomizeCategory>(initialCustomizeCategory);
  const processedInitialViewRef = useRef<typeof initialView | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(
    () =>
      window.matchMedia("(min-width: 768px)").matches &&
      !(
        initialView === "scheduled" ||
        initialView === "benchmarks" ||
        initialView === "chapters" ||
        initialView === "roadmaps" ||
        initialView === "teams"
      )
  );
  const { isOpen: isWelcomeIntroOpen, closeIntro: handleCloseWelcomeIntro } =
    useFeatureIntroModal("welcome_screen");
  const [isScheduledTasksInternalOpen, setIsScheduledTasksInternalOpen] = useState(false);
  const startingModel = useStartingModel() as AiModelId;
  const [chosenModel, setSelectedModel] = useState<AiModelId | null>(null);
  const selectedModel = chosenModel ?? startingModel;
  useModelCatalog(selectedModel.includes("/"));
  const [selectedEffort, setSelectedEffort] = useState<EffortLevel>("Medium");
  const [approvedKindsByThread, setApprovedKindsByThread] = useState<
    Record<string, Set<ChatPermissionActionKind>>
  >({});
  const [localPermissionPrompt, setLocalPermissionPrompt] = useState<{
    request: ChatPermissionRequest;
    resolve: (decision: PermissionDecision) => void;
  } | null>(null);
  const [composerDraftPrompt, setComposerDraftPrompt] = useState("");
  const [composerDraftNonce, setComposerDraftNonce] = useState(0);
  const [composerQuotes, setComposerQuotes] = useState<ChatQuote[]>([]);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [memoryDraft, setMemoryDraft] = useState<{
    content: string;
    role: "user" | "assistant";
  } | null>(null);
  const [scheduleInitialPrompt, setScheduleInitialPrompt] = useState("");
  const handleOpenSchedulePrompt = useCallback((initialPrompt: string) => {
    setScheduleInitialPrompt(initialPrompt);
    setScheduleModalOpen(true);
  }, []);
  const [isReviewPaneOpen, setIsReviewPaneOpen] = useState(false);
  const [reviewFocusMessageId, setReviewFocusMessageId] = useState<string | null>(null);
  const [activeSourcesMessage, setActiveSourcesMessage] = useState<ChatMessage | null>(null);
  const [pendingChapterPage, setPendingChapterPage] = useState<{
    pageNumber: number;
    requestId: number;
  } | null>(null);
  const [activeWorkspacePanel, setActiveWorkspacePanel] = useState<WorkspacePanelPayload | null>(
    null
  );
  const [activeCodingWorkspaceOrigin, setActiveCodingWorkspaceOrigin] =
    useState<CodingWorkspaceConversationIdentity | null>(null);
  const [codingWorkspacePane, setCodingWorkspacePane] = useState<CodingWorkspacePane>("problem");
  const [liveCodingLanguages, setLiveCodingLanguages] = useState<readonly string[]>([
    "javascript",
    "typescript",
  ]);
  const [isCodeMaximized, setIsCodeMaximized] = useState(false);
  const [codingLayoutPrefs, setCodingLayoutPrefs] = useState<CodingWorkspaceLayoutPrefs>(
    DEFAULT_CODING_WORKSPACE_LAYOUT
  );
  const codingSplitterDragRef = useRef<{
    kind: "problem" | "sara";
    startX: number;
    startPct: number;
    containerWidth: number;
  } | null>(null);
  useEffect(() => {
    setCodingLayoutPrefs(loadCodingWorkspaceLayout());
  }, []);
  const updateCodingLayout = useCallback((patch: Partial<CodingWorkspaceLayoutPrefs>) => {
    setCodingLayoutPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveCodingWorkspaceLayout(next);
      return next;
    });
  }, []);
  const startCodingSplitterDrag = useCallback(
    (kind: "problem" | "sara", event: React.PointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      const splitEl = previewSplitRef.current;
      const fullWidth = splitEl?.getBoundingClientRect().width ?? 1200;
      const leftPairWidth = fullWidth * (1 - codingLayoutPrefs.saraPct / 100);
      codingSplitterDragRef.current = {
        kind,
        startX: event.clientX,
        startPct: kind === "problem" ? codingLayoutPrefs.problemPct : codingLayoutPrefs.saraPct,
        containerWidth:
          kind === "problem" ? Math.max(400, leftPairWidth) : Math.max(600, fullWidth),
      };
      const computeNextPct = (clientX: number) => {
        const drag = codingSplitterDragRef.current;
        if (!drag) return null;
        const dx = clientX - drag.startX;
        const deltaPct = (dx / drag.containerWidth) * 100;
        return drag.kind === "problem"
          ? clampNumeric(
              drag.startPct + deltaPct,
              20,
              55,
              DEFAULT_CODING_WORKSPACE_LAYOUT.problemPct
            )
          : clampNumeric(drag.startPct - deltaPct, 18, 45, DEFAULT_CODING_WORKSPACE_LAYOUT.saraPct);
      };
      const onMove = (moveEvent: PointerEvent) => {
        const nextPct = computeNextPct(moveEvent.clientX);
        if (nextPct === null || !codingSplitterDragRef.current) return;
        const key = codingSplitterDragRef.current.kind === "problem" ? "problemPct" : "saraPct";
        setCodingLayoutPrefs((prev) => ({ ...prev, [key]: nextPct }));
      };
      const onUp = (upEvent: PointerEvent) => {
        const drag = codingSplitterDragRef.current;
        const nextPct = computeNextPct(upEvent.clientX);
        codingSplitterDragRef.current = null;
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        if (drag && nextPct !== null) {
          updateCodingLayout(
            drag.kind === "problem" ? { problemPct: nextPct } : { saraPct: nextPct }
          );
        }
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [codingLayoutPrefs.problemPct, codingLayoutPrefs.saraPct, updateCodingLayout]
  );
  const [codingWorkspaceContainerMode, setCodingWorkspaceContainerMode] = useState<
    "wide" | "medium" | "narrow"
  >("wide");
  const codingWorkspacePaneInvokerIdRef = useRef<string | null>(null);
  const [codingChallengeDraftStore] = useState(() => new CodingChallengeDraftStore());
  const [taskPlanModeOverride, setTaskPlanModeOverride] = useState<TaskPlanPresentation | null>(
    null
  );
  const [isTaskPanelDismissed, setIsTaskPanelDismissed] = useState(false);
  const [pinnedTaskPlan, setPinnedTaskPlan] = useState<{
    tasks: readonly ChatProgressTask[];
    isArchived: boolean;
  } | null>(null);
  const [chatViewportWidth, setChatViewportWidth] = useState<number>(() =>
    typeof window !== "undefined" ? pageSize().width : 1280
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleResize = () => setChatViewportWidth(pageSize().width);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);
  const lastAutoOpenedPanelMsgIdRef = useRef<string | null>(null);
  const [inspectedSubagents, setInspectedSubagents] = useState<
    Array<{
      runKey: string;
      swarmId: string;
      agentId: string;
    }>
  >([]);
  const [sideBranchesByParent, setSideBranchesByParent] = useState<
    Record<string, { ids: string[]; activeId: string | null }>
  >({});
  const [returnParentSession, setReturnParentSession] = useState<{
    childId: string;
    parentId: string | null;
  } | null>(null);
  const [branchComposerNotice, setBranchComposerNotice] = useState<string | null>(null);
  const [btwComposerPrefill, setBtwComposerPrefill] = useState<{
    text: string;
    nonce: number;
  } | null>(null);
  useEffect(() => {
    if (!branchComposerNotice) return;
    const timer = window.setTimeout(() => setBranchComposerNotice(null), 2500);
    return () => window.clearTimeout(timer);
  }, [branchComposerNotice]);
  const [agentWorkspaceLayout, setAgentWorkspaceLayout] = useState<AgentWorkspaceLayout>("auto");
  // The agents workspace: every agent of this conversation on the left, the chat in the middle
  // and one agent's session on the right. Holds the conversation it was opened for.
  const [agentsWorkspaceConversationId, setAgentsWorkspaceConversationId] = useState<string | null>(
    () => (initialConversationId && initialAgentPane === "agents" ? initialConversationId : null)
  );
  // Set when the workspace opens without a chosen agent: select the most urgent one once known.
  const agentsWorkspaceShownRef = useRef(false);
  const autoSelectRailAgentRef = useRef(
    Boolean(initialConversationId && initialAgentPane === "agents" && !initialChildAgentId)
  );
  const inspectedSubagent = inspectedSubagents[0] ?? null;
  // A child to open once its conversation's messages (or live swarm) contain it.
  const [pendingChildOpen, setPendingChildOpen] = useState<{
    conversationId: string;
    runId: string | null;
    childId: string;
  } | null>(() =>
    initialConversationId && initialChildAgentId
      ? {
          conversationId: initialConversationId,
          runId: initialRunId ?? null,
          childId: initialChildAgentId,
        }
      : null
  );
  const [workspaceSessions, setWorkspaceSessions] = useState<WorkspaceChildSession[]>([]);
  const [workspaceApprovals, setWorkspaceApprovals] = useState<WorkspaceApprovalItem[]>([]);
  const [workspaceSpend, setWorkspaceSpend] = useState<WorkspaceSpendDashboard | null>(null);
  const [teamPresets, setTeamPresets] = useState<TeamPreset[]>([]);
  const [activeTeamPresetId, setActiveTeamPresetId] = useState<string | null>(null);
  const [teamPresetBusy, setTeamPresetBusy] = useState(false);
  const [teamPresetError, setTeamPresetError] = useState<string | null>(null);
  const [approvalBusyId, setApprovalBusyId] = useState<string | null>(null);
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const [persistedSubagentsByConversation, setPersistedSubagentsByConversation] = useState<
    Record<string, Record<string, PersistedSubagentRun>>
  >({});
  const [patchesByConversation, setPatchesByConversation] = useState<
    Record<string, SubagentPatchPreviewRecord[]>
  >({});
  const [patchActionStates, setPatchActionStates] = useState<
    Record<string, PatchReviewActionState>
  >({});
  const [sendingFollowUp, setSendingFollowUp] = useState<{ key: string; message: string } | null>(
    null
  );
  const [branchingSubagentKey, setBranchingSubagentKey] = useState<string | null>(null);
  // Attempt history per `${conversationId}:${agentId}`, hydrated from the child detail endpoint.
  const [childAttemptsByKey, setChildAttemptsByKey] = useState<
    Record<string, SubagentAttemptRecord[]>
  >({});
  const [subagentFollowUpErrors, setSubagentFollowUpErrors] = useState<Record<string, string>>({});
  const [agentPreviewWidth, setAgentPreviewWidth] = useState(560);
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);
  const chatRootRef = useRef<HTMLDivElement | null>(null);
  const attachmentPreviewUrlsRef = useRef(new Set<string>());
  const attachmentPreviewRequestsRef = useRef(new Map<string, Promise<string | undefined>>());
  const attachmentPreviewCacheRef = useRef(new Map<string, string>());
  const patchDetailInFlightRef = useRef(new Set<string>());
  const chatPreviewMainRef = useRef<HTMLDivElement | null>(null);
  const codingWorkspaceCanvasRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (!isOpen) return;
    const frame = window.requestAnimationFrame(() => {
      const root = chatRootRef.current;
      const initialTarget = root?.querySelector<HTMLElement>("[data-chat-initial-focus]");
      initialTarget?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [isOpen]);

  useEffect(
    () => () => {
      for (const url of attachmentPreviewUrlsRef.current) URL.revokeObjectURL(url);
      attachmentPreviewUrlsRef.current.clear();
    },
    []
  );

  const [artifactActionError, setArtifactActionError] = useState("");
  // Session Notes: one panel per conversation, opened by /notes or ⌘⇧N.
  const [notesOpen, setNotesOpen] = useState(false);
  const [notesRefreshKey, setNotesRefreshKey] = useState(0);
  const [notesStatus, setNotesStatus] = useState("");
  // Drawing Pad: one sheet per conversation, persisted per account for unsent ink.
  const [drawOpen, setDrawOpen] = useState(false);
  const [drawSheets, setDrawSheets] = useState<Record<string, DrawingCanvasSnapshot>>(
    () => loadPersistedLearningState(currentUserId).drawSheets
  );
  const drawSheetsRef = useRef(drawSheets);
  drawSheetsRef.current = drawSheets;
  const [drawStatus, setDrawStatus] = useState("");
  // /side: opens a side thread (defined below); lesson links and delivered counts persist per account.
  const openSideQuestionRef = useRef<(question?: string) => void>(() => undefined);
  const [sideLinksById, setSideLinksById] = useState<Record<string, PersistedSideLink>>(
    () => loadPersistedLearningState(currentUserId).sideLinks
  );
  const deliveredSideMessagesRef = useRef<Record<string, number>>(
    loadPersistedLearningState(currentUserId).deliveredSideMessages
  );
  const [retryActionError, setRetryActionError] = useState("");
  const [forkingMessageId, setForkingMessageId] = useState<string | null>(null);
  const [forkActionError, setForkActionError] = useState("");
  const [isCompacting, setIsCompacting] = useState(false);
  const [checkpointStatus, setCheckpointStatus] = useState("");
  const [isQuickSwitcherOpen, setIsQuickSwitcherOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isTitleMenuOpen, setIsTitleMenuOpen] = useState(false);
  const titleMenuRef = useRef<HTMLDivElement | null>(null);
  const [isRenamingTitle, setIsRenamingTitle] = useState(false);
  const [renameTitleDraft, setRenameTitleDraft] = useState("");
  const [sharedConversationIds, setSharedConversationIds] = useState<Record<string, boolean>>(
    () => loadPersistedSessionMeta(currentUserId).sharedConversationIds
  );
  const [forkLineageById, setForkLineageById] = useState<Record<string, ForkLineageEntry>>(
    () => loadPersistedSessionMeta(currentUserId).forkLineageById
  );
  const [revertStackBySession, setRevertStackBySession] = useState<
    Record<string, SessionRevertStack>
  >(() => loadPersistedSessionMeta(currentUserId).revertStackBySession);
  const [sandboxPolicyBySession, setSandboxPolicyBySession] = useState<
    Record<string, SandboxPolicyMode>
  >(() => loadPersistedSessionMeta(currentUserId).sandboxPolicyBySession);
  const [swarmModeBySession, setSwarmModeBySession] = useState<Record<string, SwarmMode>>(
    () => loadPersistedSessionMeta(currentUserId).swarmModeBySession
  );
  const [defaultSandboxPolicy, setDefaultSandboxPolicy] = useState<SandboxPolicyMode>(
    () => loadPersistedSessionMeta(currentUserId).defaultSandboxPolicy
  );
  const [defaultSwarmMode, setDefaultSwarmMode] = useState<SwarmMode>(
    () => loadPersistedSessionMeta(currentUserId).defaultSwarmMode
  );
  const [userBranchesBySession, setUserBranchesBySession] = useState<
    Record<string, UserEditBranchGroup[]>
  >({});
  const loadedMetaUserIdRef = useRef<string | null | undefined>(currentUserId);

  useEffect(() => {
    if (loadedMetaUserIdRef.current === currentUserId) return;
    loadedMetaUserIdRef.current = currentUserId;
    const nextMeta = loadPersistedSessionMeta(currentUserId);
    setSharedConversationIds(nextMeta.sharedConversationIds);
    setForkLineageById(nextMeta.forkLineageById);
    setRevertStackBySession(nextMeta.revertStackBySession);
    setSandboxPolicyBySession(nextMeta.sandboxPolicyBySession);
    setSwarmModeBySession(nextMeta.swarmModeBySession);
    setDefaultSandboxPolicy(nextMeta.defaultSandboxPolicy);
    setDefaultSwarmMode(nextMeta.defaultSwarmMode);
    const nextLearning = loadPersistedLearningState(currentUserId);
    setDrawSheets(nextLearning.drawSheets);
    setSideLinksById(nextLearning.sideLinks);
    deliveredSideMessagesRef.current = nextLearning.deliveredSideMessages;
  }, [currentUserId]);

  useEffect(() => {
    savePersistedLearningState(currentUserId, {
      drawSheets,
      sideLinks: sideLinksById,
      deliveredSideMessages: deliveredSideMessagesRef.current,
    });
  }, [currentUserId, drawSheets, sideLinksById]);

  useEffect(() => {
    savePersistedSessionMeta(currentUserId, {
      forkLineageById,
      sharedConversationIds,
      revertStackBySession,
      sandboxPolicyBySession,
      swarmModeBySession,
      defaultSandboxPolicy,
      defaultSwarmMode,
    });
  }, [
    currentUserId,
    defaultSandboxPolicy,
    defaultSwarmMode,
    forkLineageById,
    revertStackBySession,
    sandboxPolicyBySession,
    sharedConversationIds,
    swarmModeBySession,
  ]);
  const [toasts, setToasts] = useState<ChatToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback((message: string, tone: ChatToastItem["tone"] = "info") => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3200);
  }, []);

  useEffect(() => {
    if (!isTitleMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (titleMenuRef.current && !titleMenuRef.current.contains(e.target as Node)) {
        setIsTitleMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsTitleMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [isTitleMenuOpen]);
  const autoCompactedConversationRef = useRef<{
    conversationId: string;
    messageCount: number;
  } | null>(null);
  const compactAbortControllerRef = useRef<AbortController | null>(null);
  const { customModelId, customModelProvider } = useProviderKeys();

  useEffect(() => {
    if (processedInitialViewRef.current === initialView) return;
    processedInitialViewRef.current = initialView;
    if (activeView !== initialView) {
      viewHistoryRef.current = [];
      setActiveView(initialView);
    }
  }, [activeView, initialView]);

  const [projectsNavKey, setProjectsNavKey] = useState(0);
  const [benchmarksNavKey, setBenchmarksNavKey] = useState(0);

  const handleSelectView = useCallback(
    (view: ChatWorkspaceView, options: { recordHistory?: boolean } = {}) => {
      if (view !== activeView && options.recordHistory !== false) {
        if (view === "chat") {
          viewHistoryRef.current = [];
        } else {
          viewHistoryRef.current.push(activeView);
        }
      }
      if (view === "projects" && options.recordHistory !== false) {
        setProjectsNavKey((k) => k + 1);
      }
      if (view === "benchmarks") {
        setBenchmarksNavKey((key) => key + 1);
      }
      const dualViews: ChatWorkspaceView[] = [
        "scheduled",
        "benchmarks",
        "chapters",
        "roadmaps",
        "teams",
      ];
      if (dualViews.includes(view)) {
        setIsSidebarOpen(false);
      } else if (dualViews.includes(activeView)) {
        if (window.matchMedia("(min-width: 768px)").matches) {
          setIsSidebarOpen(true);
        }
      } else if (window.matchMedia("(max-width: 767px)").matches) {
        setIsSidebarOpen(false);
      }
      if (view === "customize") {
        setCustomizeInitialCategory("Connectors");
      }
      setActiveView(view);
      try {
        const url = new URL(window.location.href);
        if (view === "chat") {
          url.searchParams.delete("view");
        } else {
          url.searchParams.set("view", view);
        }
        if (view === "benchmarks") url.searchParams.delete("tab");
        window.history.replaceState({}, "", url.toString());
      } catch {
        // ignore
      }
      onViewChange?.(view);
    },
    [activeView, onViewChange]
  );

  const handleSidebarBack = useCallback(() => {
    let previousView = viewHistoryRef.current.pop();
    while (previousView === activeView) {
      previousView = viewHistoryRef.current.pop();
    }

    if (previousView) {
      handleSelectView(previousView, { recordHistory: false });
    } else if (activeView !== "chat") {
      handleSelectView("chat", { recordHistory: false });
    } else {
      onClose();
    }
  }, [activeView, handleSelectView, onClose]);

  const handleOpenProvidersTab = useCallback(() => {
    handleSelectView("customize");
    setCustomizeInitialCategory("Providers");
  }, [handleSelectView]);

  const handleOpenConnectorsTab = useCallback(() => {
    handleSelectView("customize");
    setCustomizeInitialCategory("Connectors");
  }, [handleSelectView]);

  const handleOpenSkillsTab = useCallback(() => {
    handleSelectView("customize");
    setCustomizeInitialCategory("Skills");
  }, [handleSelectView]);

  const handleOpenUsageTab = useCallback(() => {
    handleSelectView("customize");
    setCustomizeInitialCategory("Usage");
  }, [handleSelectView]);

  const handleOpenCustomizeTab = useCallback(
    (category: "Skills" | "Plugins" | "Connectors" | "Memory" | "Usage" | "Themes" | "Privacy") => {
      handleSelectView("customize");
      setCustomizeInitialCategory(category);
    },
    [handleSelectView]
  );

  const handleOpenScheduledTasks = useCallback(() => {
    if (onOpenScheduledTasks) {
      onOpenScheduledTasks();
      return;
    }
    handleSelectView("scheduled");
  }, [handleSelectView, onOpenScheduledTasks]);

  const chatRunSnapshots = useSyncExternalStore(
    chatRunStore.subscribe,
    chatRunStore.getSnapshot,
    chatRunStore.getSnapshot
  );
  const conversationSnapshot = useSyncExternalStore(
    chatConversationStore.subscribe,
    chatConversationStore.getSnapshot,
    chatConversationStore.getSnapshot
  );
  const runUiAction = useSyncExternalStore(
    chatRunUiStore.subscribe,
    chatRunUiStore.getSnapshot,
    chatRunUiStore.getSnapshot
  );
  const activeConversationId = conversationSnapshot.activeConversationId;
  const setActiveConversationId = chatConversationStore.setActiveConversationId;
  const activeConversationIdRef = useRef(activeConversationId);
  activeConversationIdRef.current = activeConversationId;
  const isTemporaryChat = conversationSnapshot.isTemporaryChat;
  const setIsTemporaryChat = chatConversationStore.setTemporaryChatEnabled;
  const temporaryRunKey = conversationSnapshot.temporaryRunKey;
  const setTemporaryRunKey = chatConversationStore.setTemporaryRunKey;
  const temporaryRunKeyRef = useRef(temporaryRunKey);
  temporaryRunKeyRef.current = temporaryRunKey;
  const codingWorkspaceConversation = useMemo<CodingWorkspaceConversationIdentity>(
    () => ({
      isTemporaryChat,
      conversationId: activeConversationId,
      temporaryRunKey: temporaryRunKey ?? null,
    }),
    [activeConversationId, isTemporaryChat, temporaryRunKey]
  );
  const codingDraftConversationId = getCodingChallengeDraftConversationKey(
    codingWorkspaceConversation
  );
  const codingChallengeDraftOwner = useMemo(
    () => ({ store: codingChallengeDraftStore, conversationId: codingDraftConversationId }),
    [codingChallengeDraftStore, codingDraftConversationId]
  );
  const handleOpenWorkspacePanel = useCallback(
    (payload: WorkspacePanelPayload) => {
      setActiveWorkspacePanel(payload);
      if (payload.kind === "lab_dock" && payload.mode === "coding") {
        codingWorkspacePaneInvokerIdRef.current = payload.targetId;
        setCodingWorkspacePane("problem");
        setIsCodeMaximized(false);
      } else {
        codingWorkspacePaneInvokerIdRef.current = null;
      }
      setActiveCodingWorkspaceOrigin(
        payload.kind === "lab_dock" && payload.mode === "coding"
          ? codingWorkspaceConversation
          : null
      );
    },
    [codingWorkspaceConversation]
  );
  const handleCloseWorkspacePanel = useCallback(() => {
    setActiveWorkspacePanel(null);
    setActiveCodingWorkspaceOrigin(null);
    const targetId = codingWorkspacePaneInvokerIdRef.current;
    if (targetId) {
      window.requestAnimationFrame(() => {
        const trigger = Array.from(
          document.querySelectorAll<HTMLElement>("[data-coding-workspace-trigger]")
        ).find((element) => element.dataset.codingWorkspaceTrigger === targetId);
        trigger?.focus();
      });
    }
  }, []);
  const visibleWorkspacePanel =
    activeWorkspacePanel?.kind === "lab_dock" && activeWorkspacePanel.mode === "coding"
      ? activeCodingWorkspaceOrigin &&
        sameCodingWorkspaceConversation(activeCodingWorkspaceOrigin, codingWorkspaceConversation)
        ? activeWorkspacePanel
        : null
      : activeWorkspacePanel;
  const currentRunKey = isTemporaryChat ? temporaryRunKey : activeConversationId;
  const composerSessionKey = isTemporaryChat
    ? "__temporary__"
    : activeConversationId || "__default__";
  const swarmMode = resolveSessionSwarmMode(
    { swarmModeBySession, defaultSwarmMode },
    composerSessionKey
  );
  const sandboxPolicy = resolveSessionSandboxPolicy(
    { sandboxPolicyBySession, defaultSandboxPolicy },
    composerSessionKey
  );
  const handleChangeSwarmMode = useCallback(
    (nextMode: SwarmMode) => {
      setDefaultSwarmMode(nextMode);
      setSwarmModeBySession((prev) => ({ ...prev, [composerSessionKey]: nextMode }));
    },
    [composerSessionKey]
  );
  const handleChangeSandboxPolicy = useCallback(
    (nextPolicy: SandboxPolicyMode) => {
      setDefaultSandboxPolicy(nextPolicy);
      setSandboxPolicyBySession((prev) => ({ ...prev, [composerSessionKey]: nextPolicy }));
    },
    [composerSessionKey]
  );
  const [localModelConfig, setLocalModelConfig] = useState<LocalModelConfig>(() =>
    loadLocalModelConfig()
  );
  const handleChangeLocalModelConfig = useCallback((next: LocalModelConfig) => {
    setLocalModelConfig(saveLocalModelConfig(next));
  }, []);
  useEffect(() => {
    const syncFromStorage = () => {
      setLocalModelConfig(loadLocalModelConfig());
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === LOCAL_MODEL_STORAGE_KEY) {
        syncFromStorage();
      }
    };
    const handleLocalEvent = (event: Event) => {
      const detail = (event as CustomEvent<LocalModelConfig>).detail;
      if (detail) {
        setLocalModelConfig(detail);
      } else {
        syncFromStorage();
      }
    };
    window.addEventListener("storage", handleStorage);
    window.addEventListener(LOCAL_MODEL_CONFIG_CHANGED_EVENT, handleLocalEvent);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(LOCAL_MODEL_CONFIG_CHANGED_EVENT, handleLocalEvent);
    };
  }, []);
  const [isLocalStreaming, setIsLocalStreaming] = useState(false);
  const localStreamAbortRef = useRef<AbortController | null>(null);
  const localConversationsHydratedRef = useRef(false);
  useEffect(() => {
    if (localConversationsHydratedRef.current) return;
    localConversationsHydratedRef.current = true;
    let cancelled = false;
    void loadLocalConversationsIdb()
      .then((savedLocal) => {
        if (cancelled || savedLocal.length === 0) return;
        setConversations((prev) => {
          const existingIds = new Set(prev.map((item) => item.id));
          const toRestore: ChatConversation[] = savedLocal
            .filter((item) => !existingIds.has(item.id))
            .map((item) => ({
              id: item.id,
              title: item.title,
              model: item.model as AiModelId,
              messages: item.messages.map((m) => ({
                id: m.id,
                role: m.role,
                content: m.content,
                timestamp: m.timestamp,
                ...(m.model ? { model: m.model as AiModelId } : {}),
              })),
            }));
          return toRestore.length > 0 ? [...toRestore, ...prev] : prev;
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const currentRun = currentRunKey ? (chatRunStore.getRun(currentRunKey) ?? null) : null;
  const isThinking = currentRun?.status === "streaming" || isLocalStreaming;
  const isResponding = (currentRun?.isResponding ?? false) || isLocalStreaming;
  const thinkingElapsedSeconds = currentRun?.elapsedSeconds ?? 0;
  const thinkingProgress = currentRun?.thinkingProgress ?? null;
  const visualRepairStatus = currentRun?.visualRepairStatus ?? null;
  const clarificationRequest = currentRun?.clarificationRequest ?? null;
  const permissionThreadKey = currentRunKey || "default";
  const threadApprovedKinds = useMemo(
    () => approvedKindsByThread[permissionThreadKey] ?? new Set<ChatPermissionActionKind>(),
    [approvedKindsByThread, permissionThreadKey]
  );
  const activePermissionRequest =
    localPermissionPrompt?.request ?? currentRun?.permissionRequest ?? null;
  const grantThreadPermissionKind = useCallback(
    (kind: ChatPermissionActionKind) => {
      setApprovedKindsByThread((prev) => {
        const nextSet = new Set(prev[permissionThreadKey] ?? []);
        nextSet.add(kind);
        return { ...prev, [permissionThreadKey]: nextSet };
      });
    },
    [permissionThreadKey]
  );
  const imageUploadProgress = currentRun?.imageUploadProgress ?? null;
  const saveMessageWarning = currentRun?.saveMessageWarning ?? "";
  const activeClientRunCount = chatRunSnapshots.filter((run) => !run.streamSettled).length;
  const hasClientRunCapacity = activeClientRunCount < 3;
  const showClientLimitNotice = !hasClientRunCapacity && !isThinking;
  const currentRunStillSettling = Boolean(currentRun && !currentRun.streamSettled);
  const isSendDisabled = (!hasClientRunCapacity || currentRunStillSettling) && !isThinking;
  const composerDraftScopeId = `${isTemporaryChat ? "temporary" : "saved"}:${currentRunKey || "new"}`;
  const [diagramPreview, setDiagramPreview] = useState<DiagramPreview | null>(null);
  useEffect(() => {
    if (!runUiAction || runUiAction.ownerUserId !== currentUserId) return;
    if (runUiAction.type === "restore_composer") {
      setComposerDraftPrompt(runUiAction.prompt);
      setComposerDraftNonce((nonce) => nonce + 1);
    } else if (runUiAction.type === "dismiss_diagram") {
      setDiagramPreview(null);
    } else if (runUiAction.type === "clear_retry_error") {
      setRetryActionError("");
    }
  }, [runUiAction]);
  const [availableDiagramPreviews, setAvailableDiagramPreviews] = useState<ScopedDiagramPreview[]>(
    []
  );
  const diagramConversationKey = `${isTemporaryChat ? "temporary" : "saved"}:${activeConversationId}`;
  const [diagramPreviewWidth, setDiagramPreviewWidth] = useState<number | null>(null);
  const [diagramPreviewZoom, setDiagramPreviewZoom] = useState(1);
  const [diagramPreviewIsFit, setDiagramPreviewIsFit] = useState(true);
  const [diagramPreviewFullscreen, setDiagramPreviewFullscreen] = useState(false);
  const previewViewportRef = useRef<HTMLDivElement | null>(null);
  const previewGraphicRef = useRef<HTMLDivElement | null>(null);
  const previewPanRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const previewSplitRef = useRef<HTMLDivElement | null>(null);
  const previewResizeRef = useRef<{ pointerX: number; width: number } | null>(null);
  const getDefaultPreviewWidth = useCallback(() => {
    const availableWidth = (
      previewSplitRef.current ? pageRect(previewSplitRef.current) : pageSize()
    ).width;
    const minMainWidth = Math.min(380, availableWidth * 0.55);
    const maxPanelWidth = Math.max(0, availableWidth - minMainWidth);
    return Math.min(
      maxPanelWidth,
      Math.max(Math.min(280, maxPanelWidth), availableWidth * 0.48, 360),
      680
    );
  }, []);
  const getPreviewWidthBounds = useCallback(() => {
    const availableWidth = (
      previewSplitRef.current ? pageRect(previewSplitRef.current) : pageSize()
    ).width;
    const defaultWidth = getDefaultPreviewWidth();
    const minMainWidth = Math.min(380, availableWidth * 0.55);
    const max = Math.max(
      defaultWidth,
      Math.min(defaultWidth * 1.3, availableWidth - minMainWidth, 884)
    );
    const min = Math.min(
      defaultWidth,
      Math.max(Math.min(280, max), Math.min(360, availableWidth * 0.36))
    );
    return { min, max };
  }, [getDefaultPreviewWidth]);
  const handlePreviewResizeStart = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const { min, max } = getPreviewWidthBounds();
      const width = Math.max(min, Math.min(max, diagramPreviewWidth ?? getDefaultPreviewWidth()));
      previewResizeRef.current = { pointerX: event.clientX, width };
      setDiagramPreviewWidth(width);
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    [diagramPreviewWidth, getDefaultPreviewWidth, getPreviewWidthBounds]
  );
  const handlePreviewResizeMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const start = previewResizeRef.current;
      if (!start) return;
      const { min, max } = getPreviewWidthBounds();
      setDiagramPreviewWidth(
        Math.max(min, Math.min(max, start.width + (start.pointerX - event.clientX) / pageZoom()))
      );
    },
    [getPreviewWidthBounds]
  );
  const handlePreviewResizeEnd = useCallback(() => {
    previewResizeRef.current = null;
  }, []);
  const registerDiagramPreview = useCallback(
    (preview: DiagramPreview) => {
      setAvailableDiagramPreviews((current) => {
        const existingIndex = current.findIndex(
          (item) =>
            item.conversationKey === diagramConversationKey && item.preview.id === preview.id
        );
        if (existingIndex === -1)
          return [...current, { conversationKey: diagramConversationKey, preview }];
        const existing = current[existingIndex].preview;
        if (
          existing.source === preview.source &&
          existing.svg === preview.svg &&
          existing.title === preview.title
        )
          return current;
        return current.map((item, index) =>
          index === existingIndex ? { conversationKey: diagramConversationKey, preview } : item
        );
      });
    },
    [diagramConversationKey]
  );
  const openDiagramPreview = useCallback(
    (preview: DiagramPreview) => {
      registerDiagramPreview(preview);
      setDiagramPreview(preview);
    },
    [registerDiagramPreview]
  );
  const updateDiagramPreviewSource = useCallback(
    async (source: string) => {
      const current = diagramPreview;
      if (!current) return;
      const svg = await current.renderSource(source);
      const updated = { ...current, source, svg };
      setDiagramPreview((active) => (active?.id === current.id ? updated : active));
      setAvailableDiagramPreviews((items) =>
        items.map((item) =>
          item.conversationKey === diagramConversationKey && item.preview.id === current.id
            ? { ...item, preview: updated }
            : item
        )
      );
    },
    [diagramConversationKey, diagramPreview]
  );
  const closeDiagramPreview = useCallback(() => {
    setDiagramPreview(null);
    setDiagramPreviewFullscreen(false);
  }, []);
  const fitPreviewToView = useCallback(() => {
    const viewport = previewViewportRef.current;
    const svg = previewGraphicRef.current?.querySelector("svg");
    const values = svg
      ?.getAttribute("viewBox")
      ?.trim()
      .split(/[\s,]+/)
      .map(Number);
    if (!viewport || !values || values.length !== 4 || !values[2] || !values[3]) return;
    const availableWidth = Math.max(1, viewport.clientWidth - 40);
    const availableHeight = Math.max(1, viewport.clientHeight - 40);
    const diagramHeightAtFullWidth = (availableWidth * values[3]) / values[2];
    const heightFitScale = availableHeight / diagramHeightAtFullWidth;
    // Zoom > 1 overflows availableWidth horizontally because the unzoomed SVG fills availableWidth.
    const fitScale = Math.max(0.4, Math.min(1, heightFitScale));
    setDiagramPreviewZoom(Number(fitScale.toFixed(2)));
    setDiagramPreviewIsFit(true);
    viewport.scrollTo({ top: 0, left: 0, behavior: "smooth" });
  }, []);
  const diagramPreviewController = useMemo(
    () => ({
      activeDiagramId: diagramPreview?.id ?? null,
      availableDiagrams: availableDiagramPreviews
        .filter((item) => item.conversationKey === diagramConversationKey)
        .map((item) => item.preview),
      register: registerDiagramPreview,
      open: openDiagramPreview,
      close: closeDiagramPreview,
    }),
    [
      availableDiagramPreviews,
      closeDiagramPreview,
      diagramConversationKey,
      diagramPreview?.id,
      openDiagramPreview,
      registerDiagramPreview,
    ]
  );
  const temporaryMessages = conversationSnapshot.temporaryMessages as ChatMessage[];
  const setTemporaryMessages = chatConversationStore.setTemporaryMessages;

  useEffect(() => {
    if (!isThinking || !currentRunKey) return;

    const updateElapsedTime = () => {
      chatRunStore.updateElapsed(currentRunKey);
    };
    updateElapsedTime();
    const timer = window.setInterval(updateElapsedTime, 1000);
    return () => window.clearInterval(timer);
  }, [currentRunKey, isThinking]);

  // Cleared all dummy chats: Start fresh with an empty list
  const [sidebarSearchQuery, setSidebarSearchQuery] = useState("");
  const conversations = conversationSnapshot.conversations as ChatConversation[];
  const setConversations = chatConversationStore.setConversations;
  const {
    conversationsReady,
    conversationListLoading,
    conversationListFailed,
    activeConversationFailed,
    retryLoadingConversations,
    remoteSearchResults,
    isSearchingRemote,
    pendingSearchJump,
    setPendingSearchJump,
  } = useConversationHydration({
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
  });
  const visibleConversations = useMemo(
    () => (conversationsReady ? conversations : []),
    [conversationsReady, conversations]
  );
  const appliedInitialConversationRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!initialConversationId || !conversationsReady) return;
    if (appliedInitialConversationRef.current === initialConversationId) return;
    const match = conversations.find((c) => c.id === initialConversationId);
    if (match) {
      appliedInitialConversationRef.current = initialConversationId;
      setIsTemporaryChat(false);
      setActiveConversationId(match.id);
      if (match.model) setSelectedModel(getSelectableChatModel(match.model));
    }
  }, [conversations, conversationsReady, initialConversationId, setActiveConversationId]);
  const conversationsWithRunStatus = useMemo(
    () =>
      visibleConversations.map((conversation) => {
        const run = chatRunSnapshots.find(
          (candidate) =>
            candidate.conversationId === conversation.id || candidate.runKey === conversation.id
        );
        return {
          ...conversation,
          isLoading: conversation.isLoading || run?.status === "streaming",
          hasDot: conversation.hasDot || run?.hasUnreadCompletion === true,
        };
      }),
    [chatRunSnapshots, visibleConversations]
  );
  const activeRunItems = useMemo<ActiveRunSidebarItem[]>(() => {
    return chatRunSnapshots.flatMap((run) => {
      const active = run.status === "streaming";
      const unread = run.status === "completed" && run.hasUnreadCompletion;
      if (!active && !unread) return [];
      const conversation = conversations.find(
        (item) => item.id === run.conversationId || item.id === run.runKey
      );
      const swarm = run.thinkingProgress?.mode === "swarm" ? run.thinkingProgress.swarm : null;
      const subagentCount =
        swarm?.agents.filter((agent) => isLiveSubagentStatus(agent.status)).length ?? 0;
      const phase = swarm
        ? subagentCount === 0 && ["planning", "spawning"].includes(swarm.phase)
          ? "Delegating"
          : swarm.phase === "synthesizing"
            ? "Synthesizing"
            : undefined
        : undefined;
      return [
        {
          runKey: run.runKey,
          title: run.isTemporaryChat ? "Temporary chat" : conversation?.title || run.runKey,
          status: active ? ("streaming" as const) : ("completed" as const),
          ...(phase ? { phase } : {}),
          ...(subagentCount ? { subagentCount } : {}),
          isUnread: unread,
        },
      ];
    });
  }, [chatRunSnapshots, conversations]);
  const [enabledSkills, setEnabledSkills] = useState<SkillItem[]>([]);
  const [mentionProjects, setMentionProjects] = useState<ProjectItem[]>([]);
  const [mentionArtifacts, setMentionArtifacts] = useState<ArtifactItem[]>([]);
  const [isSkillsModalOpen, setIsSkillsModalOpen] = useState(false);
  const [isCustomInstructionsOpen, setIsCustomInstructionsOpen] = useState(false);
  const [isPromptGenieSettingsOpen, setIsPromptGenieSettingsOpen] = useState(false);
  const [promptGeniePrefs, setPromptGeniePrefs] = useState<PromptGeniePreferences>(() =>
    loadLocalPromptGeniePreferences(currentUserId)
  );
  useEffect(() => {
    const localPrefs = loadLocalPromptGeniePreferences(currentUserId);
    setPromptGeniePrefs(localPrefs);
    if (!currentUserId) return;
    let cancelled = false;
    void fetchPromptGeniePreferences(currentUserId)
      .then((remotePrefs) => {
        if (cancelled || !remotePrefs) return;
        setPromptGeniePrefs(remotePrefs);
        saveLocalPromptGeniePreferences(currentUserId, remotePrefs);
      })
      .catch(() => {
        // Keep local preferences when backend preferences are unavailable.
      });
    return () => {
      cancelled = true;
    };
  }, [currentUserId]);
  const handleSavePromptGeniePrefs = useCallback(
    async (nextPrefs: PromptGeniePreferences) => {
      setPromptGeniePrefs(nextPrefs);
      saveLocalPromptGeniePreferences(currentUserId, nextPrefs);
      if (currentUserId) {
        try {
          const saved = await savePromptGeniePreferences(nextPrefs, currentUserId);
          if (saved.promptGenie) {
            setPromptGeniePrefs(saved.promptGenie);
            saveLocalPromptGeniePreferences(currentUserId, saved.promptGenie);
          }
        } catch {
          // Local preferences remain saved if offline or unauthenticated.
        }
      }
      pushToast("Prompt Refine settings saved", "success");
    },
    [currentUserId, pushToast]
  );
  useEffect(() => {
    setComposerDraftPrompt("");
    setComposerQuotes([]);
    setAvailableDiagramPreviews([]);
    setArtifactActionError("");
    setRetryActionError("");
    setForkActionError("");
    setForkingMessageId(null);
    setEnabledSkills([]);
    setMentionProjects([]);
    setMentionArtifacts([]);
    setSidebarSearchQuery("");
    setPendingSearchJump(null);
  }, [currentUserId, setPendingSearchJump]);

  useEffect(() => {
    if (activeView !== "chat") return;
    if (!currentUserId) {
      setMentionProjects(getLocalProjects(null));
      setMentionArtifacts(getStoredArtifacts(null));
      return;
    }
    let cancelled = false;
    void (async () => {
      const [projectsResult, artifactsResult] = await Promise.allSettled([
        authenticatedChatFetch("/api/projects", {}, currentUserId),
        authenticatedChatFetch("/api/artifacts", {}, currentUserId),
      ]);
      if (cancelled || currentUserIdRef.current !== currentUserId) return;
      const [nextProjects, nextArtifacts] = await Promise.all([
        readSettledJsonArray<ProjectItem>(
          projectsResult,
          (data) => (data as { projects?: ProjectItem[] }).projects
        ),
        readSettledJsonArray<ArtifactItem>(
          artifactsResult,
          (data) => (data as { artifacts?: ArtifactItem[] }).artifacts
        ),
      ]);
      if (cancelled || currentUserIdRef.current !== currentUserId) return;
      setMentionProjects(nextProjects);
      setMentionArtifacts(nextArtifacts);
    })();
    return () => {
      cancelled = true;
    };
  }, [activeView, currentUserId]);

  useLayoutEffect(() => {
    setAvailableDiagramPreviews((current) =>
      current.filter((item) => item.conversationKey === diagramConversationKey)
    );
  }, [diagramConversationKey]);

  useEffect(() => {
    closeDiagramPreview();
  }, [activeConversationId, closeDiagramPreview, isTemporaryChat]);

  useEffect(() => {
    setForkActionError("");
  }, [activeConversationId, isTemporaryChat]);

  useEffect(
    () => () => {
      if (copiedTranscriptTimeoutRef.current !== null) {
        window.clearTimeout(copiedTranscriptTimeoutRef.current);
        copiedTranscriptTimeoutRef.current = null;
      }
    },
    []
  );

  useEffect(() => {
    if (!diagramPreview) return;
    setDiagramPreviewZoom(1);
    setDiagramPreviewIsFit(true);
    const resize = () => {
      const { min, max } = getPreviewWidthBounds();
      setDiagramPreviewWidth((current) =>
        Math.max(min, Math.min(max, current ?? getDefaultPreviewWidth()))
      );
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [diagramPreview, getDefaultPreviewWidth, getPreviewWidthBounds]);

  useEffect(() => {
    if (!diagramPreview || !diagramPreviewIsFit) return;
    const viewport = previewViewportRef.current;
    if (!viewport) return;
    const frame = window.requestAnimationFrame(fitPreviewToView);
    const observer = new ResizeObserver(() => {
      window.requestAnimationFrame(fitPreviewToView);
    });
    observer.observe(viewport);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [diagramPreview, diagramPreviewFullscreen, diagramPreviewIsFit, fitPreviewToView]);

  useEffect(() => {
    if (!diagramPreview) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (diagramPreviewFullscreen) {
        setDiagramPreviewFullscreen(false);
      } else {
        closeDiagramPreview();
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [closeDiagramPreview, diagramPreview, diagramPreviewFullscreen]);

  useEffect(() => {
    let cancelled = false;
    setEnabledSkills([]);
    if (chatConversationStore.getSnapshot().ownerUserId !== (currentUserId ?? null)) {
      return;
    }
    const targetId = activeConversationId || "guest-chat";
    getConversationSkills(targetId, user?.uid)
      .then((skills) => {
        if (!cancelled) setEnabledSkills(skills);
      })
      .catch(() => {
        if (!cancelled) setEnabledSkills([]);
      });
    return () => {
      cancelled = true;
      for (const url of attachmentPreviewUrlsRef.current) URL.revokeObjectURL(url);
      attachmentPreviewUrlsRef.current.clear();
      attachmentPreviewRequestsRef.current.clear();
      attachmentPreviewCacheRef.current.clear();
    };
  }, [activeConversationId, currentUserId, user?.uid]);

  useEffect(() => {
    setEnabledSkills([]);
    setPersistedSubagentsByConversation({});
    setSendingFollowUp(null);
    setSubagentFollowUpErrors({});
  }, [currentUserId]);

  const activeConversation = useMemo(() => {
    return visibleConversations.find((c) => c.id === activeConversationId) || null;
  }, [visibleConversations, activeConversationId]);

  const commitPendingRevertToServer = useCallback(
    async (sessionKey: string) => {
      const stack = revertStackBySession[sessionKey];
      const oldestUndo = stack?.undo[0];
      const targetMsgId = oldestUndo?.revertedMessageId;
      if (
        !user ||
        isTemporaryChat ||
        !activeConversation ||
        isDraftConversationId(activeConversation.id) ||
        activeConversation.id !== sessionKey ||
        !targetMsgId
      ) {
        return;
      }
      let persistedMessageId: string | undefined = targetMsgId;
      if (persistedMessageId.startsWith("msg-u-")) {
        const pendingSave = pendingUserMessageSaves.get(persistedMessageId);
        if (pendingSave && pendingSave.conversationId === activeConversation.id) {
          persistedMessageId = (await pendingSave.persistedId) ?? undefined;
        } else {
          persistedMessageId = undefined;
        }
      }
      if (!persistedMessageId) return;
      try {
        await authenticatedChatFetch(
          `/api/conversations/${encodeURIComponent(activeConversation.id)}/messages/${encodeURIComponent(persistedMessageId)}`,
          { method: "DELETE" },
          user.uid
        );
      } catch {
        /* ignore background revert sync failure */
      }
    },
    [activeConversation, isTemporaryChat, revertStackBySession, user]
  );

  const loadAttachmentPreview = useCallback(
    (messageId: string, attachmentIndex: number, storagePath: string, mimeType: string) => {
      const conversationId = activeConversationId;
      const userId = user?.uid;
      if (!userId || !conversationId || isTemporaryChat || isDraftConversationId(conversationId)) {
        return Promise.resolve(undefined);
      }
      const requestKey = `${conversationId}:${messageId}:${attachmentIndex}:${storagePath}`;
      const cached = attachmentPreviewCacheRef.current.get(requestKey);
      if (cached) return Promise.resolve(cached);
      const existing = attachmentPreviewRequestsRef.current.get(requestKey);
      if (existing) return existing;

      const request = Promise.resolve().then(async () => {
        try {
          const response = await authenticatedChatFetch(
            `/api/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/attachments/${attachmentIndex}`,
            {},
            userId
          );
          if (
            !response.ok ||
            activeConversationIdRef.current !== conversationId ||
            currentUserIdRef.current !== userId
          ) {
            return undefined;
          }
          const blob = await response.blob();
          if (
            activeConversationIdRef.current !== conversationId ||
            currentUserIdRef.current !== userId
          ) {
            return undefined;
          }
          const previewUrl = URL.createObjectURL(blob);
          attachmentPreviewUrlsRef.current.add(previewUrl);
          attachmentPreviewCacheRef.current.set(requestKey, previewUrl);
          return previewUrl;
        } catch {
          return undefined;
        } finally {
          if (attachmentPreviewRequestsRef.current.get(requestKey) === request) {
            attachmentPreviewRequestsRef.current.delete(requestKey);
          }
        }
      });
      attachmentPreviewRequestsRef.current.set(requestKey, request);
      return request;
    },
    [activeConversationId, isTemporaryChat, user?.uid]
  );

  // Handle + New chat
  const handleNewChat = useCallback(() => {
    setActiveView("chat");
    const newId = `draft:${crypto.randomUUID()}`;
    // The last chat may have used a model whose key is gone.
    const model = canUseModel(selectedModel, currentUserId) ? selectedModel : startingModel;
    setSelectedModel(model);
    const newChat: ChatConversation = {
      id: newId,
      title: "New chat",
      model,
      messages: [],
    };
    // Show the empty chat immediately. The conversation is persisted when its first message is sent.
    setConversations((prev) => [
      newChat,
      ...prev.filter(
        (conversation) =>
          conversation.messages.length > 0 || !isDraftConversationId(conversation.id)
      ),
    ]);
    setActiveConversationId(newId);
  }, [currentUserId, selectedModel, startingModel]);

  useEffect(() => {
    if (!isOpen) return;
    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === "k" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        setIsQuickSwitcherOpen((prev) => !prev);
      } else if (key === "/" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        setIsShortcutsOpen((prev) => !prev);
      } else if (key === "s" && e.shiftKey && !e.altKey) {
        e.preventDefault();
        setIsSidebarOpen((prev) => !prev);
      } else if (key === "n" && !e.shiftKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        const isEditable =
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target?.isContentEditable;
        if (!isEditable) {
          e.preventDefault();
          setIsTemporaryChat(false);
          handleNewChat();
        }
      }
    };
    window.addEventListener("keydown", handleGlobalShortcuts);
    return () => window.removeEventListener("keydown", handleGlobalShortcuts);
  }, [handleNewChat, isOpen]);

  // Server-backed conversation actions only update local state after the server confirms them.
  const updateConversation = useCallback(
    async (
      id: string,
      changes: Partial<Pick<ChatConversation, "isPinned" | "title" | "isArchived">>
    ) => {
      try {
        if (user && !isDraftConversationId(id)) {
          const response = await authenticatedChatFetch(
            `/api/conversations/${encodeURIComponent(id)}`,
            {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(changes),
            },
            user.uid
          );
          if (!response.ok) throw new Error("Conversation update was rejected");
        }
        setConversations((previous) =>
          previous.map((conversation) =>
            conversation.id === id ? { ...conversation, ...changes } : conversation
          )
        );
        setRetryActionError("");
      } catch {
        setRetryActionError("This chat could not be updated. Check your connection and try again.");
      }
    },
    [user]
  );

  // Handle Pin conversation
  const handlePinConversation = useCallback(
    (id: string) => {
      const current = conversations.find((conversation) => conversation.id === id);
      if (current) void updateConversation(id, { isPinned: !current.isPinned });
    },
    [conversations, updateConversation]
  );

  // Handle Rename conversation
  const handleRenameConversation = useCallback(
    (id: string, newTitle: string) => {
      void updateConversation(id, { title: newTitle });
    },
    [updateConversation]
  );

  // Handle Archive conversation
  const handleArchiveConversation = useCallback(
    (id: string) => {
      void updateConversation(id, { isArchived: true });
    },
    [updateConversation]
  );

  const handleRestoreConversation = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        if (user && !isDraftConversationId(id)) {
          const response = await authenticatedChatFetch(
            `/api/conversations/${encodeURIComponent(id)}`,
            {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ isArchived: false }),
            },
            user.uid
          );
          if (!response.ok) return false;
        }
        setConversations((previous) =>
          previous.map((conversation) =>
            conversation.id === id ? { ...conversation, isArchived: false } : conversation
          )
        );
        return true;
      } catch {
        return false;
      }
    },
    [user]
  );

  const handleOpenArchivedConversation = useCallback(
    async (id: string): Promise<boolean> => {
      if (!(await handleRestoreConversation(id))) return false;
      setIsTemporaryChat(false);
      chatRunStore.clearUnread(id);
      setActiveConversationId(id);
      const conversation = conversations.find((item) => item.id === id);
      if (conversation?.model) setSelectedModel(getSelectableChatModel(conversation.model));
      handleSelectView("chat");
      return true;
    },
    [conversations, handleRestoreConversation, handleSelectView]
  );

  const handleSelectSearchResult = useCallback(
    (conversationId: string, messageId?: string) => {
      setIsTemporaryChat(false);
      chatRunStore.clearUnread(conversationId);
      setActiveConversationId(conversationId);
      const existing = conversations.find((item) => item.id === conversationId);
      if (existing?.model) {
        setSelectedModel(getSelectableChatModel(existing.model));
      }
      if (!messageId) {
        setPendingSearchJump(null);
        return;
      }

      setPendingSearchJump({ conversationId, messageId });
      if (
        currentUserId &&
        !isDraftConversationId(conversationId) &&
        (!existing || existing.messages.length === 0)
      ) {
        void (async () => {
          try {
            const response = await authenticatedChatFetch(
              `/api/conversations/${encodeURIComponent(conversationId)}`,
              {},
              currentUserId
            );
            if (!response.ok) return;
            const detail = (await response.json()) as {
              conversation?: StoredConversationInput;
            };
            if (!detail.conversation || currentUserIdRef.current !== currentUserId) return;
            const hydrated = mapStoredConversationToChatConversation(
              detail.conversation,
              getSelectableChatModel
            );
            setConversations((prev) =>
              prev.some((conversation) => conversation.id === hydrated.id)
                ? prev.map((conversation) =>
                    conversation.id === hydrated.id ? hydrated : conversation
                  )
                : [hydrated, ...prev]
            );
            if (activeConversationIdRef.current === conversationId) {
              setSelectedModel(getSelectableChatModel(hydrated.model));
            }
          } catch {
            /* ignore hydration failures */
          }
        })();
      }
    },
    [conversations, currentUserId]
  );

  const stopGeneration = useCallback(async () => {
    if (localStreamAbortRef.current) {
      localStreamAbortRef.current.abort();
      localStreamAbortRef.current = null;
      setIsLocalStreaming(false);
      return;
    }
    if (!currentRunKey) return;
    const run = chatRunStore.getRun(currentRunKey);
    clearResumableChatRun(run?.conversationId ?? currentRunKey);
    if (run?.backendRunId) {
      markRunStoppedByUser(run.backendRunId);
    }
    chatRunStore.stopRun(currentRunKey);
    if (run?.backendRunId) {
      const cancelParams = {
        runId: run.backendRunId,
        steerToken: run.steerToken,
        expectedUserId: user?.uid,
      };
      let result = await cancelActiveRun(cancelParams);
      if (result !== "cancelled") {
        await new Promise((resolve) => window.setTimeout(resolve, 500));
        result = await cancelActiveRun(cancelParams);
      }
      if (result !== "cancelled") {
        chatRunStore.setSaveMessageWarning(
          currentRunKey,
          "Stop request was not confirmed by the server. The run may still be active."
        );
      }
    }
  }, [currentRunKey, user?.uid]);

  // Sessions whose /teaching or /practice pill was dismissed: the next request leaves the
  // mode, and the pill stays hidden until a reply confirms the default mode.
  const [teachingPracticeExitSessions, setTeachingPracticeExitSessions] = useState<
    ReadonlySet<string>
  >(() => new Set());
  // Codex-parity persistent `/goal` state (local optimistic override per session, null = cleared).
  const [goalOverridesBySession, setGoalOverridesBySession] = useState<
    Record<string, GoalState | null>
  >({});
  const pendingGoalBySessionRef = useRef<Record<string, GoalState | null>>({});
  const [isDraftingGoal, setIsDraftingGoal] = useState(false);
  const [grillMeDismissedSessions, setGrillMeDismissedSessions] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [focusComposerNonce, setFocusComposerNonce] = useState(0);
  const [enterPlanModeNonce, setEnterPlanModeNonce] = useState(0);
  const [goalNotice, setGoalNotice] = useState<string | null>(null);
  const goalNoticeTimerRef = useRef<number | null>(null);

  const showGoalNotice = useCallback((message: string) => {
    setGoalNotice(message);
    if (goalNoticeTimerRef.current !== null) window.clearTimeout(goalNoticeTimerRef.current);
    goalNoticeTimerRef.current = window.setTimeout(() => {
      setGoalNotice(null);
      goalNoticeTimerRef.current = null;
    }, 3200);
  }, []);

  const currentGoalSessionKey = isTemporaryChat
    ? "__temporary__"
    : activeConversation?.id || "__temporary__";

  const activeGrillMe = useMemo<{
    topic: string;
    decidedCount: number;
    currentQuestion?: number;
    estimatedTotal?: number;
    isComplete?: boolean;
  } | null>(() => {
    if (grillMeDismissedSessions.has(currentGoalSessionKey)) return null;
    const msgs = isTemporaryChat ? temporaryMessages : (activeConversation?.messages ?? []);
    if (msgs.length === 0) return null;

    let started = false;
    let topic = "";
    let decidedCount = 0;
    let currentQuestion: number | undefined;
    let estimatedTotal: number | undefined;
    let isComplete = false;
    let briefTitle: string | undefined;
    let briefDecisionCount = 0;

    for (const msg of msgs) {
      if (msg.role === "user") {
        const slashMatch = msg.content.match(/^\/grill-me(?:\s+([\s\S]*))?$/i);
        const legacyPrefix =
          "Interview me with focused questions to align on requirements and edge cases before planning:";
        if (slashMatch) {
          started = true;
          const nextTopic = (slashMatch[1] ?? "").trim();
          if (nextTopic && !topic) topic = nextTopic.slice(0, 72);
        } else if (msg.content.startsWith(legacyPrefix)) {
          started = true;
          const nextTopic = msg.content.slice(legacyPrefix.length).trim();
          if (nextTopic && !topic) topic = nextTopic.slice(0, 72);
        }
      } else if (msg.role === "assistant") {
        const parsed = parseGrillMeContent(msg.content);
        if (parsed.question) {
          started = true;
          isComplete = false;
          currentQuestion = parsed.question.questionNumber;
          estimatedTotal = parsed.question.estimatedTotal ?? estimatedTotal;
          decidedCount = Math.max(decidedCount, parsed.question.questionNumber - 1);
          if (!topic && parsed.question.topic) topic = parsed.question.topic;
        }
        if (parsed.brief) {
          started = true;
          isComplete = true;
          briefTitle = parsed.brief.title;
          briefDecisionCount = parsed.brief.decisions.length;
        }
      }
    }

    if (!started) return null;
    return {
      topic: briefTitle || topic || "Alignment interview",
      decidedCount: isComplete ? briefDecisionCount : decidedCount,
      currentQuestion,
      estimatedTotal,
      isComplete,
    };
  }, [activeConversation?.messages, currentGoalSessionKey, grillMeDismissedSessions, isTemporaryChat, temporaryMessages]);

  const dismissGrillMeForSession = useCallback(() => {
    setGrillMeDismissedSessions((prev) => {
      const next = new Set(prev);
      next.add(currentGoalSessionKey);
      return next;
    });
  }, [currentGoalSessionKey]);

  const latestMessageGoal = useMemo<GoalState | null>(() => {
    const msgs = isTemporaryChat ? temporaryMessages : (activeConversation?.messages ?? []);
    for (let i = msgs.length - 1; i >= 0; i -= 1) {
      const candidate = (msgs[i] as { goal?: GoalState } | undefined)?.goal;
      if (candidate) return candidate;
    }
    return null;
  }, [activeConversation?.messages, isTemporaryChat, temporaryMessages]);

  const activeGoal = useMemo<GoalState | null>(() => {
    if (Object.hasOwn(goalOverridesBySession, currentGoalSessionKey)) {
      return goalOverridesBySession[currentGoalSessionKey] ?? null;
    }
    return latestMessageGoal;
  }, [currentGoalSessionKey, goalOverridesBySession, latestMessageGoal]);

  // Once a newer assistant turn reports updated goal counters/status, drop stale local override.
  useEffect(() => {
    if (!latestMessageGoal) return;
    setGoalOverridesBySession((prev) => {
      const existing = prev[currentGoalSessionKey];
      if (!existing || existing.id !== latestMessageGoal.id) return prev;
      if (existing.updatedAt > latestMessageGoal.updatedAt) return prev;
      const next = { ...prev };
      delete next[currentGoalSessionKey];
      delete pendingGoalBySessionRef.current[currentGoalSessionKey];
      return next;
    });
  }, [currentGoalSessionKey, latestMessageGoal]);

  const handleGoalAction = useCallback(
    (command: GoalCommand) => {
      const key = currentGoalSessionKey;
      const current = Object.hasOwn(pendingGoalBySessionRef.current, key)
        ? pendingGoalBySessionRef.current[key]
        : activeGoal;

      const writeGoal = (next: GoalState | null) => {
        pendingGoalBySessionRef.current[key] = next;
        setGoalOverridesBySession((prev) => ({ ...prev, [key]: next }));
      };

      switch (command.kind) {
        case "open_composer":
          setIsDraftingGoal(true);
          return;
        case "status":
          if (!current) {
            setIsDraftingGoal(true);
            return;
          }
          showGoalNotice(
            `Goal is ${current.status.replace("_", " ")} · ${current.turnsUsed} turns · ${current.tokensUsed.toLocaleString()} tokens used.`
          );
          return;
        case "set": {
          const next = createGoalState(command.objective);
          writeGoal(next);
          setIsDraftingGoal(false);
          setGoalNotice(null);
          return;
        }
        case "pause":
          if (!current) {
            showGoalNotice("No active goal to pause.");
            return;
          }
          writeGoal({ ...current, status: "paused", updatedAt: Date.now() });
          showGoalNotice("Goal paused.");
          return;
        case "resume":
          if (!current) {
            showGoalNotice("No goal to resume.");
            return;
          }
          writeGoal({ ...current, status: "active", updatedAt: Date.now() });
          showGoalNotice("Goal resumed.");
          return;
        case "edit":
          if (!current) {
            writeGoal(createGoalState(command.objective));
            return;
          }
          writeGoal({ ...current, objective: command.objective, updatedAt: Date.now() });
          showGoalNotice("Goal updated.");
          return;
        case "clear":
          writeGoal(null);
          setIsDraftingGoal(false);
          setGoalNotice(null);
          return;
      }
    },
    [activeGoal, currentGoalSessionKey, showGoalNotice]
  );

  const handleSendMessage = useCallback(
    (
      text: string,
      model: AiModelId,
      effort: EffortLevel = "Medium",
      priorMessagesOverride?: ChatMessage[],
      attachments: ChatAttachmentFile[] = [],
      swarmModeOverride?: SwarmMode,
      priorVersions?: ResponseVersion[],
      quotes?: ChatQuote[],
      questionAnswer?: QuestionAnswerSubmission,
      practiceAttempt?: PracticeAttemptSubmission,
      roadmapAnchor?: ChatRequest["roadmapAnchor"]
    ) => {
      if (isOpenNotesCommand(text)) {
        if (!user?.uid) setNotesStatus("Sign in to keep notes.");
        else if (isTemporaryChat) setNotesStatus("A temporary chat keeps no notes.");
        else if (!activeConversation || isDraftConversationId(activeConversation.id)) {
          setNotesStatus("Notes belong to a chat. Send a first message, then open them.");
        } else setNotesOpen(true);
        return Promise.resolve();
      }
      if (isOpenDrawCommand(text)) {
        setDrawOpen(true);
        return Promise.resolve();
      }
      const sideCommand = parseSideCommand(text);
      if (sideCommand) {
        openSideQuestionRef.current(sideCommand.question || undefined);
        return Promise.resolve();
      }
      const sessionKey = isTemporaryChat
        ? "__temporary__"
        : activeConversation?.id || "__temporary__";
      setRevertStackBySession((prev) => {
        if (!prev[sessionKey]) return prev;
        const next = { ...prev };
        delete next[sessionKey];
        return next;
      });
      if (localModelConfig.enabled) {
        const endpoint = resolveActiveLocalModelEndpoint(localModelConfig);
        if (!endpoint.isValid) {
          pushToast(
            "Invalid local model config. Use a localhost endpoint and a non-empty model ID.",
            "error"
          );
          return Promise.resolve();
        }
        const nowLabel = new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        });
        const userMsg: ChatMessage = {
          id: `msg-u-${Date.now()}`,
          role: "user",
          content: text,
          timestamp: nowLabel,
          ...(quotes && quotes.length > 0 ? { quotes } : {}),
          ...(attachments.length > 0 ? { attachments: filesForMessage(attachments) } : {}),
        };
        const assistantMsgId = `msg-a-${Date.now() + 1}`;
        const assistantMsg: ChatMessage = {
          id: assistantMsgId,
          role: "assistant",
          content: "",
          timestamp: nowLabel,
          isStreaming: true,
          model: endpoint.model as AiModelId,
        };
        const baseMessages =
          priorMessagesOverride ??
          (isTemporaryChat ? temporaryMessages : (activeConversation?.messages ?? []));
        rememberText(attachments);
        const historyForLocal = buildLocalMessages([...baseMessages, userMsg]);

        let targetConversationId = activeConversation?.id ?? null;
        const targetTitle = activeConversation?.title || text.trim().slice(0, 48) || "Local chat";
        if (isTemporaryChat) {
          setTemporaryMessages([...baseMessages, userMsg, assistantMsg]);
        } else if (targetConversationId) {
          const convId = targetConversationId;
          setConversations((prev) =>
            prev.map((conv) =>
              conv.id === convId
                ? { ...conv, messages: [...baseMessages, userMsg, assistantMsg] }
                : conv
            )
          );
        } else {
          const newId = `local:${crypto.randomUUID()}`;
          targetConversationId = newId;
          const newChat: ChatConversation = {
            id: newId,
            title: targetTitle,
            model: endpoint.model as AiModelId,
            messages: [userMsg, assistantMsg],
          };
          setConversations((prev) => [newChat, ...prev]);
          setActiveConversationId(newId);
        }
        if (!isTemporaryChat && targetConversationId) {
          const pdfAtt = [...attachments].reverse().find((file) => isPdfFile(file));
          const linkInput = pdfAtt ? buildThreadDocInputFromPdf(pdfAtt) : null;
          if (linkInput) {
            linkDocumentToThread(currentUserId || "guest", targetConversationId, linkInput);
          }
        }

        const updateAssistant = (content: string, streaming: boolean) => {
          if (isTemporaryChat) {
            setTemporaryMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, content, isStreaming: streaming } : m
              )
            );
          } else if (targetConversationId) {
            const convId = targetConversationId;
            setConversations((prev) =>
              prev.map((conv) =>
                conv.id === convId
                  ? {
                      ...conv,
                      messages: conv.messages.map((m) =>
                        m.id === assistantMsgId ? { ...m, content, isStreaming: streaming } : m
                      ),
                    }
                  : conv
              )
            );
            if (!streaming && convId.startsWith("local:")) {
              const finalMessages = [
                ...baseMessages,
                userMsg,
                { ...assistantMsg, content, isStreaming: false },
              ];
              void upsertLocalConversationIdb({
                id: convId,
                title: targetTitle,
                model: endpoint.model,
                updatedAt: Date.now(),
                messages: finalMessages
                  .filter((m) => m.role === "user" || m.role === "assistant")
                  .map((m) => ({
                    id: m.id,
                    role: m.role === "user" ? "user" : "assistant",
                    content: m.content,
                    timestamp: m.timestamp ?? nowLabel,
                    ...(m.model ? { model: String(m.model) } : {}),
                  })),
              });
            }
          }
        };

        const controller = new AbortController();
        localStreamAbortRef.current?.abort();
        localStreamAbortRef.current = controller;
        setIsLocalStreaming(true);

        return (async () => {
          let accumulated = "";
          try {
            await streamLocalChatCompletion({
              baseUrl: endpoint.baseUrl,
              model: endpoint.model,
              messages: historyForLocal,
              signal: controller.signal,
              onDelta: (delta) => {
                accumulated += delta;
                updateAssistant(accumulated, true);
              },
            });
            updateAssistant(accumulated || "(Empty response from local model)", false);
          } catch (error) {
            const isAbort =
              controller.signal.aborted ||
              (error instanceof DOMException && error.name === "AbortError") ||
              (error instanceof Error && error.name === "AbortError");
            if (isAbort) {
              updateAssistant(accumulated || "Generation stopped.", false);
            } else {
              const message =
                error instanceof Error ? error.message : "Local model request failed.";
              updateAssistant(
                `Local model error: ${message}\n\nMake sure your local server is running and allows browser CORS (for Ollama, set OLLAMA_ORIGINS="*").`,
                false
              );
            }
          } finally {
            if (localStreamAbortRef.current === controller) {
              localStreamAbortRef.current = null;
            }
            setIsLocalStreaming(false);
          }
        })();
      }
      const currentChatMode = latestStickyChatMode(
        isTemporaryChat ? temporaryMessages : (activeConversation?.messages ?? [])
      ).mode;
      const outgoingChatMode = resolveOutgoingChatMode({
        text,
        currentMode: currentChatMode,
        leaving: teachingPracticeExitSessions.has(sessionKey),
      });
      // The teacher sees side questions asked since its last turn (LearnHarness).
      let sideExchanges: Array<{ question: string; answer: string }> = [];
      if (!isTemporaryChat && activeConversation && isTeachingPracticeChatMode(currentChatMode)) {
        const linkedSideThreads = conversations
          .map((item) => hydrateConversationWithSideLink(item, sideLinksById))
          .filter((item) => item.sideParentId === activeConversation.id);
        const collected = collectSideExchanges(linkedSideThreads, deliveredSideMessagesRef.current);
        deliveredSideMessagesRef.current = collected.delivered;
        savePersistedLearningState(currentUserId, {
          drawSheets: drawSheetsRef.current,
          sideLinks: sideLinksById,
          deliveredSideMessages: collected.delivered,
        });
        sideExchanges = collected.exchanges;
      }
      const run = (finalAttachments: ChatAttachmentFile[]) => {
        if (!isTemporaryChat && activeConversationId) {
          const pdfAtt = [...finalAttachments].reverse().find((file) => isPdfFile(file));
          const linkInput = pdfAtt ? buildThreadDocInputFromPdf(pdfAtt) : null;
          if (linkInput) {
            linkDocumentToThread(currentUserId || "guest", activeConversationId, linkInput);
          }
        }
        const effectiveGoal = Object.hasOwn(pendingGoalBySessionRef.current, sessionKey)
          ? pendingGoalBySessionRef.current[sessionKey]
          : activeGoal;
        return chatRunStore.executeRun({
          ...(outgoingChatMode ? { chatMode: outgoingChatMode } : {}),
          ...(effectiveGoal?.status === "active" ? { goal: effectiveGoal } : {}),
          text,
          model,
          effort,
          priorMessagesOverride,
          priorVersions,
          quotes,
          attachments: finalAttachments,
          swarmMode: swarmModeOverride ?? swarmMode,
          ...(activeTeamPresetId ? { teamPresetId: activeTeamPresetId } : {}),
          ...(questionAnswer ? { questionAnswer } : {}),
          ...(practiceAttempt ? { practiceAttempt } : {}),
          ...(roadmapAnchor ? { roadmapAnchor } : {}),
          ...(sideExchanges.length > 0 ? { sideExchanges } : {}),
          sandboxPolicy,
          activeConversation,
          activeConversationId,
          conversations,
          docTitle,
          enabledSkills,
          isTemporaryChat,
          temporaryMessages,
          temporaryRunKey,
          user: user?.uid ? { uid: user.uid } : null,
          chapters,
        });
      };
      // Unsent ink on this conversation's drawing pad rides along with the message.
      const sheet = drawSheetsRef.current[sessionKey];
      if (!sheet || !isDrawingPending(sheet)) return run(attachments);
      const captured = captureDrawing(sheet);
      return rasterizeDrawing(sheet)
        .then((image) => {
          const sent = run([...attachments, toDrawingAttachment(image)]);
          setDrawSheets((prev) => {
            const current = prev[sessionKey];
            if (!current) return prev;
            return {
              ...prev,
              [sessionKey]: afterDrawingSent(
                current,
                captured,
                currentChatMode === "practice" ? "practice" : "other"
              ),
            };
          });
          return sent;
        })
        .catch((error: unknown) => {
          // Export failed: keep the drawing and the typed message unsent.
          setDrawStatus(
            error instanceof Error
              ? error.message
              : "Could not attach your drawing. It has been kept."
          );
        });
    },
    [
      activeConversation,
      activeConversationId,
      activeGoal,
      activeTeamPresetId,
      chapters,
      conversations,
      currentUserId,
      docTitle,
      enabledSkills,
      isTemporaryChat,
      sandboxPolicy,
      sideLinksById,
      localModelConfig,
      pushToast,
      setActiveConversationId,
      setConversations,
      setTemporaryMessages,
      swarmMode,
      teachingPracticeExitSessions,
      temporaryMessages,
      temporaryRunKey,
      user?.uid,
    ]
  );

  /** A roadmap node action: sends its message with the clicked node's catalog ids. */
  const handleRoadmapNodeAction = useCallback(
    (action: RoadmapBlockNodeAction, node: ResolvedRoadmapBlockNode) => {
      const { text, roadmapAnchor } = buildRoadmapNodeActionMessage(action, node);
      void handleSendMessage(
        text,
        selectedModel,
        selectedEffort,
        [],
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        roadmapAnchor
      );
    },
    [handleSendMessage, selectedEffort, selectedModel]
  );

  const handleSubmitQuestionAnswer = useCallback(
    (text: string, answer: QuestionAnswerSubmission) => {
      void handleSendMessage(
        text,
        selectedModel,
        selectedEffort,
        undefined,
        [],
        undefined,
        undefined,
        undefined,
        answer
      );
    },
    [handleSendMessage, selectedEffort, selectedModel]
  );

  const handleSubmitPracticeAttempt = useCallback(
    (text: string, attempt: PracticeAttemptSubmission) => {
      void handleSendMessage(
        text,
        selectedModel,
        selectedEffort,
        undefined,
        [],
        undefined,
        undefined,
        undefined,
        undefined,
        attempt
      );
    },
    [handleSendMessage, selectedEffort, selectedModel]
  );

  // /flashcards review and /coding runs act on this conversation's cards.
  const learningConversationId = isTemporaryChat ? undefined : activeConversation?.id;
  const handleRevealFlashcard = useCallback(
    (cardId: string) => {
      if (!learningConversationId) {
        return Promise.reject(new Error("Flashcards need a saved conversation."));
      }
      return revealFlashcard(learningConversationId, cardId, user?.uid);
    },
    [learningConversationId, user?.uid]
  );
  const handleRunCodingCode = useCallback(
    (
      challengeId: string,
      code: string,
      language?: string,
      customCases?: readonly import("@charan-interiors/contracts").CodingCustomTestCase[]
    ) => {
      if (!learningConversationId) {
        return Promise.reject(new Error("Coding challenges need a saved conversation."));
      }
      return runCodingChallenge(
        learningConversationId,
        challengeId,
        code,
        language,
        customCases,
        user?.uid
      );
    },
    [learningConversationId, user?.uid]
  );
  const handleSubmitCodingCode = useCallback(
    (challengeId: string, code: string, language?: string) => {
      if (!learningConversationId) {
        return Promise.reject(new Error("Coding challenges need a saved conversation."));
      }
      return submitCodingChallenge(
        learningConversationId,
        challengeId,
        code,
        user?.uid,
        undefined,
        language
      );
    },
    [learningConversationId, user?.uid]
  );
  const handleRevealCodingSolution = useCallback(
    (challengeId: string) => {
      if (!learningConversationId) {
        return Promise.reject(new Error("Coding challenges need a saved conversation."));
      }
      return revealCodingSolution(learningConversationId, challengeId, user?.uid);
    },
    [learningConversationId, user?.uid]
  );
  const handleCodingGraded = useCallback(
    (challenge: SanitizedCodingChallenge, code: string) => {
      void handleSendMessage(
        formatSubmissionMessage("solution", challenge.title, challenge.language, code),
        selectedModel,
        selectedEffort
      );
    },
    [handleSendMessage, selectedEffort, selectedModel]
  );
  const handleAskCodingLanguageSolution = useCallback(
    (challenge: SanitizedCodingChallenge, targetLanguageLabel: string) => {
      void handleSendMessage(
        `Show the ${targetLanguageLabel} solution for "${challenge.title}" using the same optimal approach.`,
        selectedModel,
        selectedEffort
      );
    },
    [handleSendMessage, selectedEffort, selectedModel]
  );
  const handleSubmitDebugPatch = useCallback(
    (challengeId: string, code: string, hypothesis?: string) => {
      if (!learningConversationId) {
        return Promise.reject(new Error("Debug labs need a saved conversation."));
      }
      return submitDebugLabPatch(learningConversationId, challengeId, code, hypothesis, user?.uid);
    },
    [learningConversationId, user?.uid]
  );
  const handleRevealDebugFix = useCallback(
    (challengeId: string) => {
      if (!learningConversationId) {
        return Promise.reject(new Error("Debug labs need a saved conversation."));
      }
      return revealDebugLabFix(learningConversationId, challengeId, user?.uid);
    },
    [learningConversationId, user?.uid]
  );
  const handleDebugGraded = useCallback(
    (challenge: SanitizedDebugLabChallenge, code: string) => {
      void handleSendMessage(
        formatSubmissionMessage("fix", challenge.title, challenge.language, code),
        selectedModel,
        selectedEffort
      );
    },
    [handleSendMessage, selectedEffort, selectedModel]
  );
  const handleSubmitSqlQuery = useCallback(
    (challengeId: string, sql: string) => {
      if (!learningConversationId) {
        return Promise.reject(new Error("SQL labs need a saved conversation."));
      }
      return submitSqlLabQuery(learningConversationId, challengeId, sql, user?.uid);
    },
    [learningConversationId, user?.uid]
  );
  const handleRevealSqlQuery = useCallback(
    (challengeId: string) => {
      if (!learningConversationId) {
        return Promise.reject(new Error("SQL labs need a saved conversation."));
      }
      return revealSqlLabQuery(learningConversationId, challengeId, user?.uid);
    },
    [learningConversationId, user?.uid]
  );
  const handleSqlGraded = useCallback(
    (challenge: SanitizedSqlChallenge, sql: string) => {
      void handleSendMessage(
        formatSubmissionMessage("query", challenge.title, "sql", sql),
        selectedModel,
        selectedEffort
      );
    },
    [handleSendMessage, selectedEffort, selectedModel]
  );

  const handleDismissClarification = useCallback(() => {
    if (currentRunKey) {
      chatRunStore.clearClarificationRequest(currentRunKey);
    }
  }, [currentRunKey]);

  const handleSubmitClarification = useCallback(
    (answers: string) => {
      if (currentRunKey) {
        chatRunStore.clearClarificationRequest(currentRunKey);
        const activeRun = chatRunStore.getRun(currentRunKey);
        if (activeRun && !activeRun.streamSettled) {
          const queuedResult = chatRunStore.enqueueMessage(currentRunKey, {
            id: `queued-clarify-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            text: answers,
            model: selectedModel,
            effort: selectedEffort,
            attachments: [],
            ...(swarmMode ? { swarmMode } : {}),
          });
          if (queuedResult === "queued") return;
        }
      }
      void handleSendMessage(answers, selectedModel, selectedEffort);
    },
    [currentRunKey, handleSendMessage, selectedEffort, selectedModel, swarmMode]
  );

  const executionContext = useCallback(
    () => ({
      activeConversation,
      activeConversationId,
      conversations,
      docTitle,
      enabledSkills,
      isTemporaryChat,
      temporaryMessages,
      temporaryRunKey,
      user: user?.uid ? { uid: user.uid } : null,
      chapters,
      sandboxPolicy,
    }),
    [
      activeConversation,
      activeConversationId,
      chapters,
      conversations,
      docTitle,
      enabledSkills,
      isTemporaryChat,
      sandboxPolicy,
      temporaryMessages,
      temporaryRunKey,
      user?.uid,
    ]
  );
  // Lets a resumed run read the latest page context when it settles.
  const executionContextRef = useRef(executionContext);
  executionContextRef.current = executionContext;
  const queuedMessages = currentRun?.queuedMessages ?? [];
  const isQueueFull =
    queuedMessages.length >= MAX_QUEUED_FOLLOW_UPS || Boolean(currentRun?.pendingDispatch);
  const handleQueueMessage = useCallback(
    (
      text: string,
      model: AiModelId,
      effort?: EffortLevel,
      attachments: ChatAttachmentFile[] = []
    ) => {
      if (!currentRunKey || !currentRun || currentRun.status !== "streaming" || isQueueFull) {
        return false;
      }
      const sessionKey = isTemporaryChat
        ? "__temporary__"
        : activeConversation?.id || "__temporary__";
      const sheet = drawSheetsRef.current[sessionKey];
      if (!sheet || !isDrawingPending(sheet)) {
        return (
          chatRunStore.enqueueMessage(currentRunKey, {
            id: crypto.randomUUID(),
            text,
            model,
            ...(effort ? { effort } : {}),
            attachments,
            swarmMode,
          }) === "queued"
        );
      }
      const captured = captureDrawing(sheet);
      const currentChatMode = latestStickyChatMode(
        isTemporaryChat ? temporaryMessages : (activeConversation?.messages ?? [])
      ).mode;
      void rasterizeDrawing(sheet)
        .then((image) => {
          const status = chatRunStore.enqueueMessage(currentRunKey, {
            id: crypto.randomUUID(),
            text,
            model,
            ...(effort ? { effort } : {}),
            attachments: [...attachments, toDrawingAttachment(image)],
            swarmMode,
          });
          if (status !== "queued") {
            chatRunUiStore.dispatch({ type: "restore_composer", prompt: text });
            setDrawStatus("Could not queue your drawing; it has been kept on the pad.");
            return;
          }
          setDrawSheets((prev) => {
            const current = prev[sessionKey];
            if (!current) return prev;
            return {
              ...prev,
              [sessionKey]: afterDrawingSent(
                current,
                captured,
                currentChatMode === "practice" ? "practice" : "other"
              ),
            };
          });
        })
        .catch((error: unknown) => {
          chatRunUiStore.dispatch({ type: "restore_composer", prompt: text });
          setDrawStatus(
            error instanceof Error
              ? error.message
              : "Could not attach your drawing to the queued message. It has been kept."
          );
        });
      return true;
    },
    [
      activeConversation,
      currentRun,
      currentRunKey,
      isQueueFull,
      isTemporaryChat,
      swarmMode,
      temporaryMessages,
    ]
  );
  const handleRemoveQueued = useCallback(
    (messageId: string) => {
      if (!currentRunKey) return;
      const removed = chatRunStore.removeQueuedMessage(currentRunKey, messageId);
      if (removed) revokeChatAttachmentPreviewUrls(removed.attachments);
    },
    [currentRunKey]
  );
  const handleEditQueued = useCallback(
    (messageId: string) => {
      if (!currentRunKey) return;
      const removed = chatRunStore.removeQueuedMessage(currentRunKey, messageId);
      if (!removed) return;
      revokeChatAttachmentPreviewUrls(removed.attachments);
      chatRunUiStore.dispatch({ type: "restore_composer", prompt: removed.text });
    },
    [currentRunKey]
  );
  const handleSendQueuedNow = useCallback(
    (messageId: string) => {
      if (!currentRunKey) return;
      const run = chatRunStore.getRun(currentRunKey);
      const isWorking =
        run?.status === "streaming" && !run.streamSettled && !hasOnlyWrittenText(run);
      if (isWorking && run.backendRunId) {
        const message = chatRunStore.passOnMessage(currentRunKey, messageId);
        if (!message) return;
        void steerActiveRun({
          runId: run.backendRunId,
          message: message.text,
          steerToken: run.steerToken,
          expectedUserId: user?.uid,
        }).then((wasTaken) => {
          if (wasTaken || !chatRunStore.takeBackMessage(currentRunKey, messageId)) return;
          chatRunStore.updateRun(currentRunKey, (current) => ({
            ...current,
            saveMessageWarning:
              "Sara could not take your message right now. It is back in the queue and goes out when this answer is done.",
          }));
        });
        return;
      }
      const result = chatRunStore.requestSendNow(currentRunKey, messageId);
      if (result.ok && result.waitingForSettlement && run?.backendRunId) {
        void cancelActiveRun({
          runId: run.backendRunId,
          steerToken: run.steerToken,
          expectedUserId: user?.uid,
        });
      }
      if (!result.ok || !result.dispatch) return;
      const request = createQueuedRunRequest(executionContext(), currentRunKey, result.dispatch);
      if (request) void chatRunStore.executeRun(request);
    },
    [currentRunKey, executionContext, user?.uid]
  );
  const handleSelectRun = useCallback(
    (runKey: string) => {
      const run = chatRunStore.getRun(runKey);
      if (!run) return;
      chatRunStore.clearUnread(runKey);
      if (run.isTemporaryChat) {
        setIsTemporaryChat(true);
        setTemporaryRunKey(run.runKey);
      } else {
        setIsTemporaryChat(false);
        const targetId = run.conversationId ?? run.runKey;
        setActiveConversationId(targetId);
        const conversation = chatConversationStore
          .getSnapshot()
          .conversations.find((item) => item.id === targetId);
        if (conversation?.model) setSelectedModel(getSelectableChatModel(conversation.model));
      }
      handleSelectView("chat");
    },
    [handleSelectView, setActiveConversationId]
  );
  const handleStopRun = useCallback(
    async (runKey: string) => {
      const run = chatRunStore.getRun(runKey);
      clearResumableChatRun(run?.conversationId ?? runKey);
      if (run?.backendRunId) {
        markRunStoppedByUser(run.backendRunId);
      }
      chatRunStore.stopRun(runKey);
      if (run?.backendRunId) {
        const cancelParams = {
          runId: run.backendRunId,
          steerToken: run.steerToken,
          expectedUserId: user?.uid,
        };
        let result = await cancelActiveRun(cancelParams);
        if (result !== "cancelled") {
          await new Promise((resolve) => window.setTimeout(resolve, 500));
          result = await cancelActiveRun(cancelParams);
        }
        if (result !== "cancelled") {
          chatRunStore.setSaveMessageWarning(
            runKey,
            "Stop request was not confirmed by the server. The run may still be active."
          );
        }
      }
    },
    [user?.uid]
  );
  const handleInspectAgent = useCallback(
    (swarmId: string, agentId: string) => {
      if (!currentRunKey) return;
      setDiagramPreview(null);
      setIsSidebarOpen(false);
      setInspectedSubagents((prev) => {
        const scoped = prev.filter((item) => item.runKey === currentRunKey);
        if (scoped.some((item) => item.swarmId === swarmId && item.agentId === agentId)) {
          return scoped;
        }
        return [...scoped, { runKey: currentRunKey, swarmId, agentId }];
      });
    },
    [currentRunKey]
  );
  const handleCloseAgentInspector = useCallback(
    (agentId?: string) => {
      const targetId = agentId ?? inspectedSubagents[0]?.agentId;
      setInspectedSubagents((prev) => {
        if (!agentId) return [];
        return prev.filter((item) => item.agentId !== agentId);
      });
      if (targetId && (!agentId || inspectedSubagents.length <= 1)) {
        window.requestAnimationFrame(() => {
          document
            .querySelector<HTMLButtonElement>(
              `[data-testid="chat-agent-row"][data-agent-id="${CSS.escape(targetId)}"]`
            )
            ?.focus();
        });
      }
    },
    [inspectedSubagents]
  );
  const getAgentPreviewWidthBounds = useCallback(() => {
    const width =
      previewSplitRef.current?.getBoundingClientRect().width ??
      chatPreviewMainRef.current?.closest("main")?.getBoundingClientRect().width ??
      window.innerWidth;
    return calculateAgentPreviewWidthBounds(width / pageZoom());
  }, []);
  const handleAgentPreviewResizeStart = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const handle = event.currentTarget;
    const pointerId = event.pointerId;
    handle.setPointerCapture(pointerId);
    const bounds = (previewSplitRef.current ?? handle.closest("main"))?.getBoundingClientRect();
    if (!bounds) return;
    const zoom = pageZoom();
    const { min, max } = calculateAgentPreviewWidthBounds(bounds.width / zoom);
    const resize = (moveEvent: PointerEvent) => {
      const width = Math.round((bounds.right - moveEvent.clientX) / zoom);
      setAgentPreviewWidth(Math.max(min, Math.min(max, width)));
    };
    const finish = () => {
      window.removeEventListener("pointermove", resize);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      if (handle.hasPointerCapture(pointerId)) {
        handle.releasePointerCapture(pointerId);
      }
    };
    window.addEventListener("pointermove", resize);
    window.addEventListener("pointerup", finish, { once: true });
    window.addEventListener("pointercancel", finish, { once: true });
  }, []);
  const handleAgentPreviewResizeByKeyboard = useCallback(
    (delta: number) => {
      const { min, max } = getAgentPreviewWidthBounds();
      setAgentPreviewWidth((current) => Math.max(min, Math.min(max, current + delta)));
    },
    [getAgentPreviewWidthBounds]
  );
  const handleCancelAgent = useCallback(
    async (swarmId: string, agentId: string) => {
      const result = await cancelSubagent(swarmId, agentId, currentUserId ?? undefined);
      // The live projection confirms the terminal state. Until then the dock shows Stopping.
      return result === "cancelled" || result === "pending";
    },
    [currentUserId]
  );
  useEffect(() => {
    if (inspectedSubagents.some((item) => item.runKey !== currentRunKey)) {
      setInspectedSubagents((prev) => prev.filter((item) => item.runKey === currentRunKey));
    }
  }, [currentRunKey, inspectedSubagents]);

  const currentMessages = useMemo(
    () => (isTemporaryChat ? temporaryMessages : (activeConversation?.messages ?? [])),
    [isTemporaryChat, temporaryMessages, activeConversation?.messages]
  );
  const codingWorkspaceTarget =
    visibleWorkspacePanel?.kind === "lab_dock" && visibleWorkspacePanel.mode === "coding"
      ? resolveCodingWorkspaceChallenge(currentMessages, visibleWorkspacePanel.targetId)
      : null;
  const isSqlWorkspaceActive =
    visibleWorkspacePanel?.kind === "lab_dock" && visibleWorkspacePanel.mode === "sql";
  const isFlashcardsWorkspaceActive =
    visibleWorkspacePanel?.kind === "lab_dock" && visibleWorkspacePanel.mode === "flashcards";
  const isCodingWorkspaceActive =
    codingWorkspaceTarget !== null || isSqlWorkspaceActive || isFlashcardsWorkspaceActive;
  useEffect(() => {
    if (!codingWorkspaceTarget) return;
    let cancelled = false;
    void fetchCodingCapabilities(user?.uid).then((caps) => {
      if (!cancelled && caps.liveLanguages.length > 0) {
        setLiveCodingLanguages(caps.liveLanguages);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [codingWorkspaceTarget, user?.uid]);
  useEffect(() => {
    const canvas = codingWorkspaceCanvasRef.current;
    if (!isCodingWorkspaceActive || !canvas) return;

    const updateMode = (width: number) => {
      const nextMode = width >= 1280 ? "wide" : width >= 900 ? "medium" : "narrow";
      setCodingWorkspaceContainerMode((currentMode) =>
        currentMode === nextMode ? currentMode : nextMode
      );
    };
    updateMode(canvas.getBoundingClientRect().width);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) updateMode(entry.contentRect.width);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [isCodingWorkspaceActive]);
  const effectiveCodingWorkspacePane: CodingWorkspacePane =
    codingWorkspaceContainerMode === "medium" && codingWorkspacePane === "sara"
      ? "problem"
      : codingWorkspacePane;
  useEffect(() => {
    if (!isCodingWorkspaceActive) return;
    const paneId =
      effectiveCodingWorkspacePane === "sara"
        ? "coding-workspace-sara"
        : `coding-workspace-${effectiveCodingWorkspacePane}`;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(paneId)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [effectiveCodingWorkspacePane, isCodingWorkspaceActive]);
  const liveTaskPlan = useMemo(() => planTasks(thinkingProgress) ?? null, [thinkingProgress]);
  const latestUserPrompt = useMemo(() => {
    for (let i = currentMessages.length - 1; i >= 0; i -= 1) {
      if (currentMessages[i]?.role === "user") return currentMessages[i]?.content ?? "";
    }
    return "";
  }, [currentMessages]);
  useEffect(() => {
    setTaskPlanModeOverride(null);
    setIsTaskPanelDismissed(false);
    setPinnedTaskPlan(null);
  }, [currentRunKey]);
  const hasOtherRightPanel = Boolean(visibleWorkspacePanel || activeSourcesMessage);
  const effectiveTaskPresentation: TaskPlanPresentation = useMemo(() => {
    if (taskPlanModeOverride) {
      return hasOtherRightPanel ? "inline" : taskPlanModeOverride;
    }
    return chooseTaskPresentation({
      tasks: liveTaskPlan ?? [],
      isArchived: false,
      userPrompt: latestUserPrompt,
      viewportWidth: chatViewportWidth,
      hasOtherSidePanel: hasOtherRightPanel,
    });
  }, [chatViewportWidth, hasOtherRightPanel, latestUserPrompt, liveTaskPlan, taskPlanModeOverride]);
  const sidePanelTasks = hasOtherRightPanel
    ? null
    : liveTaskPlan && effectiveTaskPresentation === "panel" && !isTaskPanelDismissed
      ? { tasks: liveTaskPlan, isArchived: false }
      : pinnedTaskPlan;
  const handleOpenTaskPanel = useCallback(
    (tasks: readonly ChatProgressTask[], isArchived: boolean) => {
      setActiveSourcesMessage(null);
      setActiveWorkspacePanel(null);
      setActiveCodingWorkspaceOrigin(null);
      if (isArchived) {
        setPinnedTaskPlan({ tasks, isArchived: true });
      } else {
        setPinnedTaskPlan(null);
        setTaskPlanModeOverride("panel");
        setIsTaskPanelDismissed(false);
      }
    },
    []
  );
  const handleMoveTasksInline = useCallback(() => {
    setPinnedTaskPlan(null);
    setTaskPlanModeOverride("inline");
  }, []);
  const handleCloseTaskPanel = useCallback(() => {
    setPinnedTaskPlan(null);
    setIsTaskPanelDismissed(true);
  }, []);
  // An answer that is still on its way may be picked up from the server first.
  const isUnanswered =
    currentMessages.at(-1)?.role === "user" &&
    !isThinking &&
    !currentRun?.pendingDispatch &&
    !(activeConversationId && getResumableChatRun(activeConversationId));

  const [linkedDocVersion, setLinkedDocVersion] = useState(0);
  const dueFlashcards = useDueFlashcards(user?.uid);
  const projectGroups = useMemo(
    () =>
      mentionProjects.map(({ id, name, colorTag, sessions = [] }) => ({
        id,
        name,
        colorTag,
        sessions: sessions.map((session) => ({ id: session.id, title: session.title })),
      })),
    [mentionProjects]
  );
  const [isDueFlashcardsOpen, setIsDueFlashcardsOpen] = useState(false);
  useEffect(() => {
    const openDue = () => setIsDueFlashcardsOpen(true);
    window.addEventListener("sara:open-due-flashcards", openDue);
    return () => window.removeEventListener("sara:open-due-flashcards", openDue);
  }, []);
  const { deck: flashcardDeck, rate: handleRateFlashcard } = useFlashcardDeck(
    user?.uid,
    learningConversationId,
    useMemo(() => latestFlashcards(currentMessages), [currentMessages])
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const bump = () => setLinkedDocVersion((v) => v + 1);
    window.addEventListener(THREAD_DOCUMENT_LINKS_EVENT, bump);
    window.addEventListener("storage", bump);
    return () => {
      window.removeEventListener(THREAD_DOCUMENT_LINKS_EVENT, bump);
      window.removeEventListener("storage", bump);
    };
  }, []);

  const latestPdfAttachmentRef = useMemo(() => {
    for (let i = currentMessages.length - 1; i >= 0; i -= 1) {
      const msg = currentMessages[i];
      const list = msg?.attachments;
      if (!msg || !Array.isArray(list) || list.length === 0) continue;
      for (let j = list.length - 1; j >= 0; j -= 1) {
        const att = list[j];
        if (att && isPdfFile(att)) {
          return { messageId: msg.id, attachmentIndex: j, attachment: att };
        }
      }
    }
    return null;
  }, [currentMessages]);

  const latestPdfAttachment = latestPdfAttachmentRef?.attachment ?? null;

  const activeLinkedDocument = useMemo<LinkedThreadDocument | null>(() => {
    void linkedDocVersion;
    if (isTemporaryChat || !activeConversationId) return null;
    const stored = getLinkedDocument(currentUserId || "guest", activeConversationId);
    if (stored) return stored;
    if (!latestPdfAttachment) return null;
    const linkInput = buildThreadDocInputFromPdf(latestPdfAttachment);
    if (!linkInput) return null;
    return {
      ...linkInput,
      updatedAt: latestPdfAttachment.uploadedAt ?? Date.now(),
    };
  }, [activeConversationId, currentUserId, isTemporaryChat, latestPdfAttachment, linkedDocVersion]);

  useEffect(() => {
    if (isTemporaryChat || !activeConversationId || !latestPdfAttachment) return;
    const scopeUserId = currentUserId || "guest";
    if (getLinkedDocument(scopeUserId, activeConversationId)) return;
    const linkInput = buildThreadDocInputFromPdf(latestPdfAttachment);
    if (!linkInput) return;
    linkDocumentToThread(scopeUserId, activeConversationId, linkInput);
  }, [activeConversationId, currentUserId, isTemporaryChat, latestPdfAttachment]);

  const activeLinkedDocumentId = activeLinkedDocument?.documentId ?? null;
  useEffect(() => {
    if (isTemporaryChat || !activeConversationId || !currentUserId || !activeLinkedDocumentId) {
      return;
    }
    const controller = new AbortController();
    void fetchChapterDocumentIndexStatus(
      activeLinkedDocumentId,
      currentUserId,
      controller.signal
    ).then((status) => {
      const linked = getLinkedDocument(currentUserId, activeConversationId);
      if (controller.signal.aborted || !status || !linked) return;
      const hybridRagIndexed = status.indexed && status.mode === "hybrid";
      if (
        linked.documentId === activeLinkedDocumentId &&
        Boolean(linked.hybridRagIndexed) !== hybridRagIndexed
      ) {
        linkDocumentToThread(currentUserId, activeConversationId, { ...linked, hybridRagIndexed });
      }
    });
    return () => controller.abort();
  }, [activeConversationId, activeLinkedDocumentId, currentUserId, isTemporaryChat]);

  const handleRelinkActiveThreadDocument = useCallback(
    (nextDocument: LinkThreadDocumentInput) => {
      if (isTemporaryChat || !activeConversationId) return;
      linkDocumentToThread(currentUserId || "guest", activeConversationId, nextDocument);
    },
    [activeConversationId, currentUserId, isTemporaryChat]
  );

  const loadLinkedDocumentFile = useCallback(async (): Promise<File | null> => {
    const ref = latestPdfAttachmentRef;
    if (!ref) return null;
    const fileName = ref.attachment.name || activeLinkedDocument?.documentTitle || "document.pdf";

    // Fast path: live blob URL from the current session.
    if (ref.attachment.previewUrl) {
      try {
        const localRes = await fetch(ref.attachment.previewUrl);
        if (localRes.ok) {
          const blob = await localRes.blob();
          if (blob.size > 0) {
            return new File([blob], fileName, { type: "application/pdf" });
          }
        }
      } catch {
        // Fall through to remote storage fetch if blob URL is no longer alive.
      }
    }

    // Durable path: fetch persisted PDF bytes from Supabase Storage via authenticated backend route.
    if (
      ref.attachment.storagePath &&
      user?.uid &&
      activeConversationId &&
      !isTemporaryChat &&
      !isDraftConversationId(activeConversationId)
    ) {
      try {
        const response = await authenticatedChatFetch(
          `/api/conversations/${encodeURIComponent(activeConversationId)}/messages/${encodeURIComponent(ref.messageId)}/attachments/${ref.attachmentIndex}`,
          {},
          user.uid
        );
        if (response.ok) {
          const blob = await response.blob();
          if (blob.size > 0) {
            return new File([blob], fileName, { type: "application/pdf" });
          }
        }
      } catch {
        return null;
      }
    }

    return null;
  }, [
    activeConversationId,
    activeLinkedDocument?.documentTitle,
    isTemporaryChat,
    latestPdfAttachmentRef,
    user?.uid,
  ]);

  useEffect(() => {
    const latest = [...currentMessages].reverse().find((msg) => {
      if (msg.role !== "assistant" || msg.isStreaming || !msg.workspacePanel) return false;
      if (
        msg.workspacePanel.kind === "roadmap_block" ||
        msg.workspacePanel.kind === "benchmark_board"
      ) {
        return msg.workspacePanel.placement === "panel";
      }
      return true;
    });
    if (!latest?.workspacePanel) {
      if (
        activeWorkspacePanel?.kind === "lab_dock" &&
        activeWorkspacePanel.mode === "coding" &&
        (!activeCodingWorkspaceOrigin ||
          !sameCodingWorkspaceConversation(
            activeCodingWorkspaceOrigin,
            codingWorkspaceConversation
          ))
      ) {
        if (
          activeCodingWorkspaceOrigin &&
          !activeCodingWorkspaceOrigin.isTemporaryChat &&
          (!activeCodingWorkspaceOrigin.conversationId ||
            isDraftConversationId(activeCodingWorkspaceOrigin.conversationId)) &&
          !codingWorkspaceConversation.isTemporaryChat &&
          Boolean(codingWorkspaceConversation.conversationId) &&
          !isDraftConversationId(codingWorkspaceConversation.conversationId!) &&
          resolveCodingWorkspaceChallenge(currentMessages, activeWorkspacePanel.targetId)
        ) {
          // Promote draft-opened workspace when a brand-new conversation gets its saved ID.
          setActiveCodingWorkspaceOrigin(codingWorkspaceConversation);
          return;
        }
        setActiveWorkspacePanel(null);
        setActiveCodingWorkspaceOrigin(null);
      }
      return;
    }
    const autoOpenKey = `${JSON.stringify(codingWorkspaceConversation)}:${latest.id}`;
    if (lastAutoOpenedPanelMsgIdRef.current === autoOpenKey) return;
    lastAutoOpenedPanelMsgIdRef.current = autoOpenKey;
    setActiveWorkspacePanel(latest.workspacePanel);
    setActiveCodingWorkspaceOrigin(
      latest.workspacePanel.kind === "lab_dock" && latest.workspacePanel.mode === "coding"
        ? codingWorkspaceConversation
        : null
    );
  }, [
    activeCodingWorkspaceOrigin,
    activeWorkspacePanel,
    codingWorkspaceConversation,
    currentMessages,
  ]);

  const teachingPracticeSessionKey = isTemporaryChat
    ? "__temporary__"
    : activeConversation?.id || "__temporary__";
  const latestChatMode = useMemo(() => latestStickyChatMode(currentMessages), [currentMessages]);
  const isLeavingTeachingPractice = teachingPracticeExitSessions.has(teachingPracticeSessionKey);
  // The composer pill shows the current slash-command mode; hidden once the learner leaves it.
  const composerModeMetadata: ChatModeMetadata =
    isLeavingTeachingPractice || latestChatMode.mode === "default"
      ? {}
      : isTeachingPracticeChatMode(latestChatMode.mode)
        ? {
            ...(latestChatMode.metadata.teachingPractice
              ? { teachingPractice: latestChatMode.metadata.teachingPractice }
              : {}),
          }
        : { [latestChatMode.mode]: latestChatMode.metadata[latestChatMode.mode] };

  useEffect(() => {
    // The backend confirmed the default mode: the exit is complete.
    if (!isLeavingTeachingPractice || latestChatMode.mode !== "default") return;
    setTeachingPracticeExitSessions((prev) => {
      const next = new Set(prev);
      next.delete(teachingPracticeSessionKey);
      return next;
    });
  }, [isLeavingTeachingPractice, latestChatMode.mode, teachingPracticeSessionKey]);

  const currentDrawSheet = useMemo(
    () => drawSheets[teachingPracticeSessionKey] ?? createDrawingState(),
    [drawSheets, teachingPracticeSessionKey]
  );
  const currentDrawReference = drawingReference(latestChatMode.metadata.teachingPractice);
  // Like LearnHarness: a newly posed practice problem starts a fresh sheet.
  const activePracticeProblemId = latestChatMode.metadata.teachingPractice?.activeProblem?.id;
  const lastPracticeProblemRef = useRef<Record<string, string | undefined>>({});
  useEffect(() => {
    const previous = lastPracticeProblemRef.current[teachingPracticeSessionKey];
    lastPracticeProblemRef.current[teachingPracticeSessionKey] = activePracticeProblemId;
    if (!activePracticeProblemId || !previous || previous === activePracticeProblemId) return;
    setDrawSheets((prev) => {
      if (!prev[teachingPracticeSessionKey]) return prev;
      const next = { ...prev };
      delete next[teachingPracticeSessionKey];
      return next;
    });
    setDrawOpen(false);
  }, [activePracticeProblemId, teachingPracticeSessionKey]);

  const handleExitTeachingPracticeMode = useCallback(() => {
    setTeachingPracticeExitSessions((prev) => new Set(prev).add(teachingPracticeSessionKey));
  }, [teachingPracticeSessionKey]);

  useEffect(() => {
    if (!checkpointStatus || checkpointStatus === "Compacting conversation…") return;
    const timeout = window.setTimeout(() => setCheckpointStatus(""), 5_000);
    return () => window.clearTimeout(timeout);
  }, [checkpointStatus]);

  useEffect(() => {
    setCheckpointStatus("");
  }, [activeConversationId]);

  const compactActiveConversation = useCallback(
    async (focus?: string) => {
      if (!activeConversationId || isTemporaryChat || isThinking || isCompacting) return;
      const controller = new AbortController();
      compactAbortControllerRef.current = controller;
      setIsCompacting(true);
      setCheckpointStatus("Compacting conversation…");
      try {
        // Compaction calls the selected model, so it sends the same account and endpoint
        // headers as a chat turn; the backend loads the vault key itself.
        const providerConfig = getProviderChatRequestConfig(selectedModel, currentUserId ?? null);
        const response = await authenticatedChatFetch(
          `/api/conversations/${encodeURIComponent(activeConversationId)}/compact`,
          {
            method: "POST",
            headers: providerConfig.headers,
            signal: controller.signal,
            body: JSON.stringify({
              model: selectedModel,
              ...providerConfig.customModelFields,
              ...(focus?.trim() ? { compactFocus: focus.trim() } : {}),
              messages: currentMessages.map(({ role, content, sequence }) => ({
                role,
                content,
                ...(sequence !== undefined ? { sequence } : {}),
              })),
              conversationId: activeConversationId,
            }),
          },
          currentUserId ?? undefined
        );
        const result = (await response.json()) as {
          error?: string;
          summary?: string;
          coveredThroughSequence?: number;
          createdAt?: number;
          retainedMessages?: number;
        };
        if (!response.ok) throw new Error(result.error || "Could not compact this conversation.");
        const checkpoint = {
          summary: result.summary ?? "",
          coveredThroughSequence: result.coveredThroughSequence ?? -1,
          createdAt: result.createdAt ?? Date.now(),
        };
        chatConversationStore.setConversations((items) =>
          items.map((item) => (item.id === activeConversationId ? { ...item, checkpoint } : item))
        );
        autoCompactedConversationRef.current = {
          conversationId: activeConversationId,
          messageCount: currentMessages.filter(
            (message) =>
              message.sequence === undefined || message.sequence > checkpoint.coveredThroughSequence
          ).length,
        };
        setCheckpointStatus("");
      } catch (error) {
        setCheckpointStatus(
          controller.signal.aborted
            ? "Compaction cancelled"
            : error instanceof Error
              ? error.message
              : "Could not compact this conversation."
        );
      } finally {
        if (compactAbortControllerRef.current === controller)
          compactAbortControllerRef.current = null;
        setIsCompacting(false);
      }
    },
    [
      activeConversationId,
      currentUserId,
      currentMessages,
      isCompacting,
      isTemporaryChat,
      isThinking,
      selectedModel,
    ]
  );
  const checkpoint = isTemporaryChat ? null : (activeConversation?.checkpoint ?? null);
  const {
    isHeaderExportMenuOpen,
    setIsHeaderExportMenuOpen,
    copiedTranscript,
    exportActionError,
    clearExportActionError,
    headerExportMenuRef,
    copiedTranscriptTimeoutRef,
    handleExportConversation,
    handleExportActiveChat,
    handleCopyActiveTranscript,
  } = useConversationExport({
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
  });

  const handleShareActiveSession = () => {
    if (!activeConversation) return;
    if (sharedConversationIds[activeConversation.id]) {
      setSharedConversationIds((prev) => ({
        ...prev,
        [activeConversation.id]: false,
      }));
      pushToast("Session link unshared", "info");
      return;
    }
    const shareUrl = `${window.location.origin}/chat?conversation=${encodeURIComponent(
      activeConversation.id
    )}`;
    void (async () => {
      try {
        if (!navigator.clipboard?.writeText) {
          throw new Error("Clipboard unavailable");
        }
        await navigator.clipboard.writeText(shareUrl);
        setSharedConversationIds((prev) => ({
          ...prev,
          [activeConversation.id]: true,
        }));
        pushToast("Share link copied to clipboard", "success");
      } catch {
        pushToast("Could not copy share link", "error");
      }
    })();
  };

  const conversationTurnDiffs = useMemo(
    () => collectConversationTurnDiffs(currentMessages),
    [currentMessages]
  );
  const {
    isFindOpen,
    openInThreadFind,
    closeInThreadFind,
    findQuery,
    setFindQuery,
    stepFindMatch,
    inThreadFindResult,
    safeFindActiveIndex,
    activeFindMessageId,
    inThreadFindInputRef,
    navigationHighlightId,
    activeMessageMarkerId,
    setActiveMessageMarkerId,
    jumpToMessage,
  } = useInThreadFind({
    isOpen,
    messages: currentMessages,
    isTemporaryChat,
    activeConversationId,
    activeView,
    setIsHeaderExportMenuOpen,
    mainRef: chatPreviewMainRef,
  });
  // Never out of a chat: Escape is pressed too easily for that.
  useEscapeGoesBack(isOpen && activeView !== "chat", handleSidebarBack);
  usePendingSearchJump({
    pendingSearchJump,
    setPendingSearchJump,
    activeView,
    isTemporaryChat,
    activeConversationId,
    currentMessages,
    jumpToMessage,
  });
  const contextMessages = checkpoint
    ? currentMessages.filter(
        (message) =>
          message.sequence === undefined || message.sequence > checkpoint.coveredThroughSequence
      )
    : currentMessages;
  const contextEstimate = estimateConversationContextTokens(checkpoint?.summary, contextMessages);
  const contextLimit = getModelMeta(selectedModel).contextWindowTokens ?? 128_000;
  const contextNearLimit = contextEstimate >= contextLimit * 0.75;
  const canCompactContext =
    !isTemporaryChat && !isThinking && !isCompacting && contextMessages.length >= 10;
  const compactDisabledReason = isTemporaryChat
    ? "Unavailable in temporary chat"
    : isCompacting
      ? "Already compacting"
      : isThinking
        ? "Wait for response to finish"
        : contextMessages.length < 10
          ? "Needs at least 10 messages"
          : undefined;
  const contextUsage = useMemo<ChatInputContextUsage | undefined>(
    () =>
      activeConversationId && !isTemporaryChat
        ? {
            usedTokens: contextEstimate,
            limitTokens: contextLimit,
            messageCount: contextMessages.length,
            hasCheckpoint: Boolean(checkpoint),
            canCompact: canCompactContext,
            isCompacting,
            ...(compactDisabledReason ? { disabledReason: compactDisabledReason } : {}),
            onCompact: () => void compactActiveConversation(),
            onCancelCompact: () => compactAbortControllerRef.current?.abort(),
          }
        : undefined,
    [
      activeConversationId,
      canCompactContext,
      checkpoint,
      compactActiveConversation,
      compactDisabledReason,
      contextEstimate,
      contextLimit,
      contextMessages.length,
      isCompacting,
      isTemporaryChat,
    ]
  );
  useEffect(() => {
    if (
      !shouldAutoCompactContext({
        temporary: isTemporaryChat,
        conversationId: activeConversationId,
        streaming: isThinking,
        compacting: isCompacting,
        messageCount: contextMessages.length,
        estimate: contextEstimate,
        limit: contextLimit,
        lastAttempt: autoCompactedConversationRef.current,
      })
    )
      return;
    autoCompactedConversationRef.current = {
      conversationId: activeConversationId,
      messageCount: contextMessages.length,
    };
    void compactActiveConversation();
  }, [
    activeConversationId,
    compactActiveConversation,
    contextEstimate,
    contextLimit,
    contextMessages.length,
    isCompacting,
    isTemporaryChat,
    isThinking,
  ]);

  const openAgentEntries = useMemo(() => {
    return inspectedSubagents.flatMap((item) => {
      if (item.runKey !== currentRunKey) return [];
      const liveSwarm =
        thinkingProgress?.mode === "swarm" && thinkingProgress.swarm.swarmId === item.swarmId
          ? thinkingProgress.swarm
          : null;
      const { message: snapshotMessage, updatedAt: snapshotUpdatedAt } = latestSwarmSnapshot(
        currentMessages,
        item.swarmId
      );
      const swarm = liveSwarm ?? snapshotMessage?.swarmState ?? null;
      const snapshotAgent =
        swarm?.agents.find((candidate) => candidate.id === item.agentId) ?? null;
      const persistedRun =
        !isTemporaryChat && activeConversationId && !isDraftConversationId(activeConversationId)
          ? persistedSubagentsByConversation[activeConversationId]?.[item.agentId]
          : undefined;
      const workspaceSession = workspaceSessions.find(
        (candidate) =>
          candidate.id === item.agentId && candidate.conversationId === activeConversationId
      );
      const fallback =
        (!swarm || !snapshotAgent) && (persistedRun ?? workspaceSession)
          ? buildFallbackSwarmForPersistedChild(persistedRun ?? workspaceSession!, item.swarmId)
          : null;
      const effectiveSwarm = swarm ?? fallback?.swarm ?? null;
      const effectiveSnapshotAgent = snapshotAgent ?? fallback?.agent ?? null;
      if (!effectiveSwarm || !effectiveSnapshotAgent) return [];
      const agent = reconcileSubagentSnapshotStatus(
        effectiveSnapshotAgent,
        persistedRun,
        snapshotUpdatedAt,
        Boolean(liveSwarm)
      );
      const transcript = readAgentTranscript(agent, persistedRun, currentMessages);
      return [{ swarm: effectiveSwarm, agent, persistedRun, transcript }];
    });
  }, [
    activeConversationId,
    currentMessages,
    currentRunKey,
    inspectedSubagents,
    isTemporaryChat,
    persistedSubagentsByConversation,
    thinkingProgress,
    workspaceSessions,
  ]);
  const inspectedSwarm = openAgentEntries[0]?.swarm ?? null;
  // Refetch a child's attempt history whenever an open child changes status, so retries and
  // follow-ups appear in the detail pane without a reload.
  const openChildDetailKeys = useMemo(
    () =>
      !isTemporaryChat && activeConversationId && !isDraftConversationId(activeConversationId)
        ? openAgentEntries.map(({ agent }) => `${activeConversationId}:${agent.id}:${agent.status}`)
        : [],
    [activeConversationId, isTemporaryChat, openAgentEntries]
  );
  const openChildDetailSignature = openChildDetailKeys.join("|");
  useEffect(() => {
    const userId = user?.uid;
    if (!userId || openChildDetailKeys.length === 0) return;
    let cancelled = false;
    for (const key of openChildDetailKeys) {
      const [conversationId, agentId] = key.split(":") as [string, string];
      void fetchConversationSubagentDetail(conversationId, agentId, userId).then((detail) => {
        if (cancelled || !detail || currentUserIdRef.current !== userId) return;
        setChildAttemptsByKey((prev) => ({
          ...prev,
          [`${conversationId}:${agentId}`]: detail.attempts,
        }));
      });
    }
    return () => {
      cancelled = true;
    };
    // openChildDetailSignature captures openChildDetailKeys by value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openChildDetailSignature, user?.uid]);
  const inspectedAgent = openAgentEntries[0]?.agent ?? null;
  const inspectedAgentId = inspectedAgent?.id ?? null;
  const hasMultiAgentWorkspace =
    openAgentEntries.length > 1 ||
    (openAgentEntries.length === 1 &&
      (agentWorkspaceLayout === "full" || agentWorkspaceLayout === "dag"));
  // One worker in the full view gets the two-column focus layout; several share the grid.
  const isSingleAgentFocus = agentWorkspaceLayout === "full" && openAgentEntries.length === 1;
  const workspaceGridSpec = resolveAgentWorkspaceGridSpec(
    openAgentEntries.length,
    agentWorkspaceLayout
  );

  useEffect(() => {
    if (!activeConversationId || !inspectedAgentId) return;
    const key = `${activeConversationId}:${inspectedAgentId}`;
    setSubagentFollowUpErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, [activeConversationId, inspectedAgentId]);

  useEffect(() => {
    if (!pendingChildOpen || isTemporaryChat) return;
    if (activeConversationId !== pendingChildOpen.conversationId) return;
    const liveSwarm =
      thinkingProgress?.mode === "swarm" &&
      thinkingProgress.swarm.agents.some((agent) => agent.id === pendingChildOpen.childId)
        ? thinkingProgress.swarm.swarmId
        : null;
    const persistedChild =
      persistedSubagentsByConversation[activeConversationId]?.[pendingChildOpen.childId];
    const workspaceChild = workspaceSessions.find(
      (candidate) =>
        candidate.id === pendingChildOpen.childId &&
        candidate.conversationId === activeConversationId
    );
    const swarmId =
      liveSwarm ??
      findSwarmIdForChild(currentMessages, pendingChildOpen.childId, pendingChildOpen.runId) ??
      persistedChild?.parentRunId ??
      workspaceChild?.parentRunId ??
      null;
    if (!swarmId) return;
    setPendingChildOpen(null);
    setDiagramPreview(null);
    setInspectedSubagents([{ runKey: currentRunKey, swarmId, agentId: pendingChildOpen.childId }]);
  }, [
    activeConversationId,
    currentMessages,
    currentRunKey,
    isTemporaryChat,
    pendingChildOpen,
    persistedSubagentsByConversation,
    thinkingProgress,
    workspaceSessions,
  ]);

  const isAgentsWorkspaceOpen =
    agentsWorkspaceConversationId !== null &&
    agentsWorkspaceConversationId === activeConversationId &&
    activeView === "chat" &&
    !isTemporaryChat;
  const railAgents = useMemo(() => {
    if (!isAgentsWorkspaceOpen) return [];
    const history = currentMessages.flatMap((message) =>
      message.swarmState ? [message.swarmState] : []
    );
    const live = thinkingProgress?.mode === "swarm" ? thinkingProgress.swarm : null;
    return buildAgentRailItems(
      workspaceSessions.filter((session) => session.conversationId === activeConversationId),
      { history, live }
    );
  }, [
    activeConversationId,
    currentMessages,
    isAgentsWorkspaceOpen,
    thinkingProgress,
    workspaceSessions,
  ]);

  // Leaving the conversation (or the chat view) ends its agents workspace. Only once it has
  // been shown: while a deep link or a pill click is still switching to its conversation, the
  // workspace is not open yet and must not be closed.
  useEffect(() => {
    if (isAgentsWorkspaceOpen) {
      agentsWorkspaceShownRef.current = true;
      return;
    }
    if (agentsWorkspaceConversationId === null || !agentsWorkspaceShownRef.current) return;
    agentsWorkspaceShownRef.current = false;
    autoSelectRailAgentRef.current = false;
    setAgentsWorkspaceConversationId(null);
  }, [agentsWorkspaceConversationId, isAgentsWorkspaceOpen]);

  // Opened without a chosen agent (the count pill): show the most urgent one once it is known.
  useEffect(() => {
    if (!isAgentsWorkspaceOpen || !autoSelectRailAgentRef.current) return;
    if (pendingChildOpen || inspectedSubagents.length > 0) {
      autoSelectRailAgentRef.current = false;
      return;
    }
    const first = railAgents[0];
    if (!first) return;
    autoSelectRailAgentRef.current = false;
    setPendingChildOpen({
      conversationId: activeConversationId,
      runId: first.runId,
      childId: first.id,
    });
  }, [
    activeConversationId,
    inspectedSubagents.length,
    isAgentsWorkspaceOpen,
    pendingChildOpen,
    railAgents,
  ]);

  // Mirror the active conversation and open child in the URL so a reload reopens them.
  const lastSyncedChildRef = useRef<{
    conversationId: string;
    childId: string | null;
    pane: "agents" | null;
  }>({
    conversationId: "",
    childId: null,
    pane: null,
  });
  useEffect(() => {
    if (pendingChildOpen) return;
    const childId = inspectedSubagent?.agentId ?? null;
    const pane = isAgentsWorkspaceOpen ? "agents" : null;
    const previous = lastSyncedChildRef.current;
    if (
      childId === previous.childId &&
      pane === previous.pane &&
      activeConversationId === previous.conversationId
    ) {
      return;
    }
    lastSyncedChildRef.current = { conversationId: activeConversationId, childId, pane };
    if (!activeConversationId || isTemporaryChat || isDraftConversationId(activeConversationId)) {
      return;
    }
    const nextSearch = updateWorkspaceSearch(window.location.search, {
      conversationId: activeConversationId,
      runId: childId ? inspectedSubagent?.swarmId : null,
      childId,
      pane,
    });
    if (nextSearch !== window.location.search) {
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${nextSearch}${window.location.hash}`
      );
    }
  }, [
    activeConversationId,
    inspectedSubagent,
    isAgentsWorkspaceOpen,
    isTemporaryChat,
    pendingChildOpen,
  ]);

  // The full view is a visit to one worker, not a sticky mode: once nothing is open, the next
  // agent opened from the chat appears in the side panel again.
  useEffect(() => {
    if (inspectedSubagents.length === 0 && !pendingChildOpen && agentWorkspaceLayout === "full") {
      setAgentWorkspaceLayout("auto");
    }
  }, [agentWorkspaceLayout, inspectedSubagents.length, pendingChildOpen]);

  const workspaceInboxRequestRef = useRef(0);
  const refreshWorkspaceInbox = useCallback(async (userId: string) => {
    const request = ++workspaceInboxRequestRef.current;
    const [sessions, approvalsResult, spendDashboard, presets] = await Promise.all([
      fetchWorkspaceSessions({ limit: 100 }, userId),
      fetchWorkspaceApprovals({ limit: 100 }, userId),
      fetchWorkspaceSpend({ limit: 100 }, userId),
      fetchTeamPresets({}, userId),
    ]);
    if (!isMountedRef.current || currentUserIdRef.current !== userId) return;
    if (request !== workspaceInboxRequestRef.current) return;
    setWorkspaceSessions(sessions);
    setWorkspaceApprovals(approvalsResult.approvals);
    setWorkspaceSpend(spendDashboard);
    setTeamPresets(presets);
    setActiveTeamPresetId((prev) =>
      prev && presets.some((preset) => preset.id === prev) ? prev : null
    );
  }, []);

  useEffect(() => {
    const userId = currentUserId;
    if (!userId) {
      setWorkspaceSessions([]);
      setWorkspaceApprovals([]);
      setWorkspaceSpend(null);
      setTeamPresets([]);
      setActiveTeamPresetId(null);
      return;
    }
    // The active chat changes several times while the app starts: load once it has settled.
    const timer = window.setTimeout(() => void refreshWorkspaceInbox(userId), 250);
    return () => window.clearTimeout(timer);
  }, [
    currentUserId,
    activeConversationId,
    currentRun?.streamSettled,
    currentRun?.permissionRequest,
    refreshWorkspaceInbox,
  ]);

  const activeTeamPreset = useMemo(
    () => teamPresets.find((preset) => preset.id === activeTeamPresetId) ?? null,
    [activeTeamPresetId, teamPresets]
  );

  const handleCreateTeamPreset = useCallback(
    async (payload: CreateTeamPresetRequest): Promise<boolean> => {
      const userId = currentUserId;
      if (!userId) return false;
      setTeamPresetBusy(true);
      setTeamPresetError(null);
      try {
        const result = await createTeamPreset(payload, userId);
        if (!result.ok) {
          setTeamPresetError(result.error);
          return false;
        }
        setTeamPresets((prev) => [result.team, ...prev]);
        return true;
      } finally {
        setTeamPresetBusy(false);
      }
    },
    [currentUserId]
  );

  const handleUpdateTeamPreset = useCallback(
    async (presetId: string, payload: UpdateTeamPresetRequest): Promise<boolean> => {
      const userId = currentUserId;
      if (!userId) return false;
      setTeamPresetBusy(true);
      setTeamPresetError(null);
      try {
        const result = await updateTeamPreset(presetId, payload, userId);
        if (!result.ok) {
          setTeamPresetError(result.error);
          return false;
        }
        setTeamPresets((prev) =>
          prev.map((preset) => (preset.id === presetId ? result.team : preset))
        );
        return true;
      } finally {
        setTeamPresetBusy(false);
      }
    },
    [currentUserId]
  );

  const handleDeleteTeamPreset = useCallback(
    async (presetId: string): Promise<boolean> => {
      const userId = currentUserId;
      if (!userId) return false;
      setTeamPresetBusy(true);
      setTeamPresetError(null);
      try {
        const result = await deleteTeamPreset(presetId, userId);
        if (!result.ok) {
          setTeamPresetError(result.error);
          return false;
        }
        setTeamPresets((prev) => prev.filter((preset) => preset.id !== presetId));
        setActiveTeamPresetId((prev) => (prev === presetId ? null : prev));
        return true;
      } finally {
        setTeamPresetBusy(false);
      }
    },
    [currentUserId]
  );

  const handleSelectiveRerun = useCallback(
    async (params: {
      swarmId: string;
      teamPresetId: string;
      disputedMemberIds: string[];
      instruction?: string;
    }): Promise<SelectiveRerunClientResult> => {
      const userId = currentUserId;
      const conversationId = activeConversation?.id;
      if (!userId || !conversationId) {
        return {
          ok: false,
          error: "An active saved conversation is required for selective re-run.",
        };
      }
      const providerConfig = getProviderChatRequestConfig(selectedModel, userId);
      const result = await runSelectiveTeamRerun({
        conversationId,
        request: {
          teamPresetId: params.teamPresetId,
          parentRunId: params.swarmId,
          disputedMemberIds:
            params.disputedMemberIds.length > 0 ? params.disputedMemberIds : undefined,
          instruction: params.instruction,
          model: selectedModel,
          ...providerConfig.customModelFields,
          effort: selectedEffort,
        },
        extraHeaders: providerConfig.headers,
        expectedUserId: userId,
      });
      if (result.ok) {
        void refreshWorkspaceInbox(userId);
      }
      return result;
    },
    [activeConversation?.id, currentUserId, refreshWorkspaceInbox, selectedEffort, selectedModel]
  );

  const handleOpenAgentsWorkspace = useCallback(
    (conversationId: string, child?: { id: string; runId: string | null }) => {
      setIsTemporaryChat(false);
      chatRunStore.clearUnread(conversationId);
      setActiveConversationId(conversationId);
      agentsWorkspaceShownRef.current = false;
      setAgentsWorkspaceConversationId(conversationId);
      // The chosen agent goes in the right panel, never over the chat in the middle.
      setAgentWorkspaceLayout("auto");
      setInspectedSubagents([]);
      // Phones cannot fit three columns: the pill shows the agents list first, and an agent
      // opens full screen only once picked.
      const isPhone = window.matchMedia("(max-width: 767px)").matches;
      if (child) {
        autoSelectRailAgentRef.current = false;
        setPendingChildOpen({ conversationId, runId: child.runId, childId: child.id });
        if (isPhone) setIsSidebarOpen(false);
      } else {
        autoSelectRailAgentRef.current = !isPhone;
        setPendingChildOpen(null);
        if (isPhone) setIsSidebarOpen(true);
      }
      if (activeView !== "chat") handleSelectView("chat");
    },
    [activeView, handleSelectView, setActiveConversationId, setIsTemporaryChat]
  );

  const handleOpenWorkspaceSession = useCallback(
    (session: WorkspaceChildSession) =>
      handleOpenAgentsWorkspace(session.conversationId, {
        id: session.id,
        runId: session.parentRunId,
      }),
    [handleOpenAgentsWorkspace]
  );

  const handleCloseAgentsWorkspace = useCallback(() => {
    agentsWorkspaceShownRef.current = false;
    autoSelectRailAgentRef.current = false;
    setAgentsWorkspaceConversationId(null);
    setPendingChildOpen(null);
    setInspectedSubagents([]);
  }, []);

  const handleSelectRailAgent = useCallback(
    (agent: AgentRailItem) => {
      if (!agentsWorkspaceConversationId) return;
      autoSelectRailAgentRef.current = false;
      setPendingChildOpen({
        conversationId: agentsWorkspaceConversationId,
        runId: agent.runId,
        childId: agent.id,
      });
      if (window.matchMedia("(max-width: 767px)").matches) setIsSidebarOpen(false);
    },
    [agentsWorkspaceConversationId]
  );

  const handleOpenWorkspaceApproval = useCallback(
    (item: WorkspaceApprovalItem) => {
      if (!item.conversationId) return;
      setIsTemporaryChat(false);
      chatRunStore.clearUnread(item.conversationId);
      setActiveConversationId(item.conversationId);
      if (item.subagentId) {
        setPendingChildOpen({
          conversationId: item.conversationId,
          runId: item.runId,
          childId: item.subagentId,
        });
      }
      if (activeView !== "chat") handleSelectView("chat");
    },
    [activeView, handleSelectView, setActiveConversationId, setIsTemporaryChat]
  );

  const handleOpenSpendRun = useCallback(
    (entry: WorkspaceSpendEntry) => {
      if (!entry.conversationId) return;
      setIsTemporaryChat(false);
      chatRunStore.clearUnread(entry.conversationId);
      setActiveConversationId(entry.conversationId);
      if (activeView !== "chat") handleSelectView("chat");
    },
    [activeView, handleSelectView, setActiveConversationId, setIsTemporaryChat]
  );

  const handleResolveWorkspacePermission = useCallback(
    async (
      item: WorkspaceApprovalItem,
      decision: InboxPermissionDecision,
      formValues?: Record<string, ChatElicitationValue>
    ) => {
      if (!item.permissionId || !currentUserId) return;
      setApprovalBusyId(item.id);
      setApprovalError(null);
      const outcome = await resolveActiveRunPermission({
        runId: item.runId,
        permissionId: item.permissionId,
        approved: decision !== "deny",
        ...(decision !== "deny"
          ? { rememberScope: decision === "approve_for_run" ? "session" : "once" }
          : {}),
        ...(formValues && decision !== "deny" ? { formValues } : {}),
        expectedUserId: currentUserId,
      });
      if (!isMountedRef.current || currentUserIdRef.current !== currentUserId) return;
      setApprovalBusyId(null);
      if (outcome === "resolved") {
        const targetKey = item.conversationId || currentRunKey;
        if (targetKey) {
          const live = chatRunStore.getRun(targetKey);
          if (live?.permissionRequest?.id === item.permissionId) {
            chatRunStore.updateRun(targetKey, (run) => ({
              ...run,
              permissionRequest: null,
            }));
          }
        }
      } else if (outcome === "invalid") {
        setApprovalError("Those answers don't fit the connector's form. Check them and try again.");
      } else {
        setApprovalError("Could not deliver that permission decision. The run may have ended.");
      }
      await refreshWorkspaceInbox(currentUserId);
    },
    [currentRunKey, currentUserId, refreshWorkspaceInbox]
  );

  const handleApplyWorkspacePatch = useCallback(
    async (item: WorkspaceApprovalItem) => {
      if (!item.conversationId || !item.subagentId || !item.digest || !currentUserId) return;
      setApprovalBusyId(item.id);
      setApprovalError(null);
      const result = await applyConversationPatch({
        conversationId: item.conversationId,
        subagentId: item.subagentId,
        digest: item.digest,
        expectedUserId: currentUserId,
      });
      if (!isMountedRef.current || currentUserIdRef.current !== currentUserId) return;
      setApprovalBusyId(null);
      if (!result.ok) {
        setApprovalError(result.error);
      } else if (result.patch) {
        const nextPatch = result.patch;
        setPatchesByConversation((previous) => ({
          ...previous,
          [item.conversationId]: (previous[item.conversationId] ?? []).map((existing) =>
            existing.subagentId === nextPatch.subagentId
              ? mergePatchPreviewPreservingDiffs(existing, nextPatch)
              : existing
          ),
        }));
      }
      await refreshWorkspaceInbox(currentUserId);
    },
    [currentUserId, refreshWorkspaceInbox]
  );

  const handleRejectWorkspacePatch = useCallback(
    async (item: WorkspaceApprovalItem) => {
      if (!item.conversationId || !item.subagentId || !item.digest || !currentUserId) return;
      setApprovalBusyId(item.id);
      setApprovalError(null);
      const result = await rejectConversationPatch({
        conversationId: item.conversationId,
        subagentId: item.subagentId,
        digest: item.digest,
        expectedUserId: currentUserId,
      });
      if (!isMountedRef.current || currentUserIdRef.current !== currentUserId) return;
      setApprovalBusyId(null);
      if (!result.ok) {
        setApprovalError(result.error);
      } else if (result.patch) {
        const nextPatch = result.patch;
        setPatchesByConversation((previous) => ({
          ...previous,
          [item.conversationId]: (previous[item.conversationId] ?? []).map((existing) =>
            existing.subagentId === nextPatch.subagentId
              ? mergePatchPreviewPreservingDiffs(existing, nextPatch)
              : existing
          ),
        }));
      }
      await refreshWorkspaceInbox(currentUserId);
    },
    [currentUserId, refreshWorkspaceInbox]
  );

  // Only when a chat is opened. Resuming again each time a run settles would retry a run that
  // cannot be resumed forever.
  useEffect(() => {
    if (isTemporaryChat || !activeConversationId || !user?.uid) return;
    void resumeActiveChatRun({
      conversationId: activeConversationId,
      user: { uid: user.uid },
      model: selectedModel,
      getExecutionContext: () => executionContextRef.current(),
    });
  }, [activeConversationId, isTemporaryChat, user?.uid]);

  useEffect(() => {
    const conversationId = activeConversationId;
    const userId = user?.uid;
    if (isTemporaryChat || !conversationId || isDraftConversationId(conversationId) || !userId) {
      return;
    }
    let cancelled = false;
    void fetchConversationSubagents(conversationId, userId).then((runs) => {
      if (
        cancelled ||
        !isMountedRef.current ||
        currentUserIdRef.current !== userId ||
        activeConversationIdRef.current !== conversationId
      ) {
        return;
      }
      if (runs.length === 0) return;
      setPersistedSubagentsByConversation((prev) => ({
        ...prev,
        [conversationId]: mergePersistedSubagentRuns(prev[conversationId] ?? {}, runs),
      }));
    });
    void fetchConversationPatches(conversationId, userId).then((patches) => {
      if (
        cancelled ||
        !isMountedRef.current ||
        currentUserIdRef.current !== userId ||
        activeConversationIdRef.current !== conversationId
      ) {
        return;
      }
      setPatchesByConversation((prev) => {
        const existing = prev[conversationId] ?? [];
        const byId = new Map(existing.map((entry) => [entry.subagentId, entry]));
        return {
          ...prev,
          [conversationId]: patches.map((patch) =>
            mergePatchPreviewPreservingDiffs(byId.get(patch.subagentId), patch)
          ),
        };
      });
    });
    return () => {
      cancelled = true;
    };
  }, [activeConversationId, isTemporaryChat, user?.uid, currentRun?.streamSettled]);

  const activeConversationPatches =
    !isTemporaryChat && activeConversationId && !isDraftConversationId(activeConversationId)
      ? (patchesByConversation[activeConversationId] ?? [])
      : [];
  const pendingPatchCount = activeConversationPatches.filter(
    (patch) => !patch.applied && !patch.rejected
  ).length;
  const pendingPatchAgentIds = useMemo(
    () =>
      new Set(
        (isTemporaryChat ? [] : (patchesByConversation[activeConversationId] ?? []))
          .filter((patch) => !patch.applied && !patch.rejected)
          .map((patch) => patch.subagentId)
      ),
    [activeConversationId, isTemporaryChat, patchesByConversation]
  );
  const activePatchActionStates = useMemo(() => {
    if (!activeConversationId) return {};
    const prefix = `${activeConversationId}:`;
    const mapped: Record<string, PatchReviewActionState> = {};
    for (const [key, value] of Object.entries(patchActionStates)) {
      if (key.startsWith(prefix)) {
        mapped[key.slice(prefix.length)] = value;
      }
    }
    return mapped;
  }, [activeConversationId, patchActionStates]);

  const upsertConversationPatch = useCallback(
    (conversationId: string, updated: SubagentPatchPreviewRecord) => {
      setPatchesByConversation((prev) => {
        const current = prev[conversationId] ?? [];
        const found = current.some((item) => item.subagentId === updated.subagentId);
        const nextList = found
          ? current.map((item) =>
              item.subagentId === updated.subagentId
                ? mergePatchPreviewPreservingDiffs(item, updated)
                : item
            )
          : [updated, ...current];
        return { ...prev, [conversationId]: nextList };
      });
    },
    []
  );

  const handleLoadPatchDetail = useCallback(
    (subagentId: string) => {
      const conversationId = activeConversationId;
      const userId = user?.uid;
      if (isTemporaryChat || !conversationId || isDraftConversationId(conversationId) || !userId) {
        return;
      }
      const key = `${conversationId}:${subagentId}`;
      if (patchDetailInFlightRef.current.has(key)) return;
      patchDetailInFlightRef.current.add(key);
      setPatchActionStates((prev) => ({
        ...prev,
        [key]: { ...prev[key], busyAction: "detail" },
      }));
      void fetchConversationPatchDetail(conversationId, subagentId, userId)
        .then((detail) => {
          setPatchActionStates((prev) => {
            const next = { ...prev };
            if (next[key]?.busyAction === "detail") {
              const rest = { ...next[key] };
              delete rest.busyAction;
              next[key] = rest;
            }
            return next;
          });
          if (detail) upsertConversationPatch(conversationId, detail);
        })
        .finally(() => {
          patchDetailInFlightRef.current.delete(key);
        });
    },
    [activeConversationId, isTemporaryChat, upsertConversationPatch, user?.uid]
  );

  const handleApplyPatch = useCallback(
    async (patch: SubagentPatchPreviewRecord, files?: string[]) => {
      const conversationId = activeConversationId;
      const userId = user?.uid;
      if (isTemporaryChat || !conversationId || isDraftConversationId(conversationId) || !userId) {
        return;
      }
      const key = `${conversationId}:${patch.subagentId}`;
      setPatchActionStates((prev) => ({
        ...prev,
        [key]: {
          busyAction: "apply",
          ...(files?.length === 1 ? { busyFilePath: files[0] } : {}),
        },
      }));
      const result = await applyConversationPatch({
        conversationId,
        subagentId: patch.subagentId,
        digest: patch.digest,
        files,
        expectedUserId: userId,
      });
      if (!result.ok) {
        setPatchActionStates((prev) => ({
          ...prev,
          [key]: {
            error: result.error,
            ...(result.conflicts ? { conflicts: result.conflicts } : {}),
          },
        }));
        return;
      }
      setPatchActionStates((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      if (result.patch) upsertConversationPatch(conversationId, result.patch);
      const count = (result.appliedFiles?.length ?? 0) + (result.deletedFiles?.length ?? 0);
      pushToast(
        files?.length === 1 ? `Applied ${files[0]}` : `Applied ${count} file change(s)`,
        "success"
      );
    },
    [activeConversationId, isTemporaryChat, pushToast, upsertConversationPatch, user?.uid]
  );

  const handleRejectPatch = useCallback(
    async (patch: SubagentPatchPreviewRecord) => {
      const conversationId = activeConversationId;
      const userId = user?.uid;
      if (isTemporaryChat || !conversationId || isDraftConversationId(conversationId) || !userId) {
        return;
      }
      const key = `${conversationId}:${patch.subagentId}`;
      setPatchActionStates((prev) => ({ ...prev, [key]: { busyAction: "reject" } }));
      const result = await rejectConversationPatch({
        conversationId,
        subagentId: patch.subagentId,
        digest: patch.digest,
        expectedUserId: userId,
      });
      if (!result.ok) {
        setPatchActionStates((prev) => ({ ...prev, [key]: { error: result.error } }));
        return;
      }
      setPatchActionStates((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      if (result.patch) upsertConversationPatch(conversationId, result.patch);
      pushToast("Patch rejected", "success");
    },
    [activeConversationId, isTemporaryChat, pushToast, upsertConversationPatch, user?.uid]
  );

  const handleVerifyPatch = useCallback(
    async (patch: SubagentPatchPreviewRecord, command?: string) => {
      const conversationId = activeConversationId;
      const userId = user?.uid;
      if (isTemporaryChat || !conversationId || isDraftConversationId(conversationId) || !userId) {
        return;
      }
      const key = `${conversationId}:${patch.subagentId}`;
      setPatchActionStates((prev) => ({ ...prev, [key]: { busyAction: "verify" } }));
      const result = await verifyConversationPatch({
        conversationId,
        subagentId: patch.subagentId,
        digest: patch.digest,
        command,
        expectedUserId: userId,
      });
      if (!result.ok) {
        setPatchActionStates((prev) => ({
          ...prev,
          [key]: {
            error: result.error,
            ...(result.conflicts ? { conflicts: result.conflicts } : {}),
          },
        }));
        return;
      }
      setPatchActionStates((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      if (result.patch) upsertConversationPatch(conversationId, result.patch);
      pushToast(
        result.verification?.passed
          ? "Independent verification passed"
          : `Verification exited ${result.verification?.exitCode ?? "?"}`,
        result.verification?.passed ? "success" : "info"
      );
    },
    [activeConversationId, isTemporaryChat, pushToast, upsertConversationPatch, user?.uid]
  );

  const handleCommentPatch = useCallback(
    async (
      patch: SubagentPatchPreviewRecord,
      body: string,
      filePath?: string
    ): Promise<boolean> => {
      const conversationId = activeConversationId;
      const userId = user?.uid;
      if (isTemporaryChat || !conversationId || isDraftConversationId(conversationId) || !userId) {
        return false;
      }
      const key = `${conversationId}:${patch.subagentId}`;
      setPatchActionStates((prev) => ({
        ...prev,
        [key]: { busyAction: "comment", ...(filePath ? { busyFilePath: filePath } : {}) },
      }));
      const result = await commentConversationPatch({
        conversationId,
        subagentId: patch.subagentId,
        digest: patch.digest,
        body,
        filePath,
        expectedUserId: userId,
      });
      if (!result.ok) {
        setPatchActionStates((prev) => ({ ...prev, [key]: { error: result.error } }));
        return false;
      }
      setPatchActionStates((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      if (result.patch) upsertConversationPatch(conversationId, result.patch);
      return true;
    },
    [activeConversationId, isTemporaryChat, upsertConversationPatch, user?.uid]
  );

  const handleRollbackPatch = useCallback(
    async (patch: SubagentPatchPreviewRecord, files?: string[]) => {
      const conversationId = activeConversationId;
      const userId = user?.uid;
      if (isTemporaryChat || !conversationId || isDraftConversationId(conversationId) || !userId) {
        return;
      }
      const key = `${conversationId}:${patch.subagentId}`;
      setPatchActionStates((prev) => ({
        ...prev,
        [key]: {
          busyAction: "rollback",
          ...(files?.length === 1 ? { busyFilePath: files[0] } : {}),
        },
      }));
      const result = await rollbackConversationPatch({
        conversationId,
        subagentId: patch.subagentId,
        digest: patch.digest,
        files,
        expectedUserId: userId,
      });
      if (!result.ok) {
        setPatchActionStates((prev) => ({
          ...prev,
          [key]: {
            error: result.error,
            ...(result.conflicts ? { conflicts: result.conflicts } : {}),
          },
        }));
        return;
      }
      setPatchActionStates((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      if (result.patch) upsertConversationPatch(conversationId, result.patch);
      const count = (result.restoredFiles?.length ?? 0) + (result.removedFiles?.length ?? 0);
      pushToast(
        files?.length === 1 ? `Rolled back ${files[0]}` : `Rolled back ${count} file change(s)`,
        "success"
      );
    },
    [activeConversationId, isTemporaryChat, pushToast, upsertConversationPatch, user?.uid]
  );

  const dispatchLegacyAgentFollowUp = useCallback(
    (agent: ChatSubagentNode, prompt: string) => {
      const agentQuote: ChatQuote = {
        id: `agent-quote-${agent.id}-${Date.now()}`,
        sourceLabel: agent.name,
        text: [agent.objective, agent.summary].filter(Boolean).join("\n"),
      };
      const targetedPrompt = `@[${agent.name}] ${prompt}`;
      const isCurrentlyStreaming = isTemporaryChat
        ? isThinking
        : chatRunStore.getRun(activeConversationId)?.status === "streaming";
      if (
        isCurrentlyStreaming &&
        handleQueueMessage(targetedPrompt, selectedModel, selectedEffort)
      ) {
        return;
      }
      void handleSendMessage(
        targetedPrompt,
        selectedModel,
        selectedEffort,
        undefined,
        [],
        undefined,
        undefined,
        [agentQuote]
      );
    },
    [
      activeConversationId,
      handleQueueMessage,
      handleSendMessage,
      isTemporaryChat,
      isThinking,
      selectedEffort,
      selectedModel,
    ]
  );

  const handleMessageInspectedAgent = useCallback(
    (agent: ChatSubagentNode, prompt: string, swarmId = inspectedSwarm?.swarmId) => {
      const conversationId = activeConversationId;
      const userId = user?.uid;
      if (isTemporaryChat || !conversationId || isDraftConversationId(conversationId) || !userId) {
        dispatchLegacyAgentFollowUp(agent, prompt);
        return;
      }

      const followUpKey = `${conversationId}:${agent.id}`;
      if (sendingFollowUp?.key === followUpKey) return;
      setSendingFollowUp({ key: followUpKey, message: prompt });
      setSubagentFollowUpErrors((prev) => {
        if (!(followUpKey in prev)) return prev;
        const next = { ...prev };
        delete next[followUpKey];
        return next;
      });

      const providerConfig = getProviderChatRequestConfig(selectedModel, userId);
      const customModel =
        providerConfig.customModelFields.customModel ??
        (selectedModel === "custom-model" && customModelId ? customModelId : undefined);
      const customProvider =
        providerConfig.customModelFields.customProvider ??
        (selectedModel === "custom-model" && customModelProvider ? customModelProvider : undefined);

      const existingPersisted = persistedSubagentsByConversation[conversationId]?.[agent.id];
      const fallbackSummary =
        agent.specialistResult?.conclusion || agent.specialistResult?.headline || agent.summary;

      const isLive = isLiveSubagentStatus(agent.status);
      void sendSubagentFollowUp({
        conversationId,
        subagentId: agent.id,
        message: prompt,
        mode: isLive ? "steer" : "continue",
        ...(swarmId ? { runId: swarmId } : {}),
        model: selectedModel,
        effort: selectedEffort,
        toolSwitches: chatToolSelectionRequestFields(conversationId),
        ...(customModel ? { customModel } : {}),
        ...(customProvider ? { customProvider } : {}),
        extraHeaders: providerConfig.headers,
        expectedUserId: userId,
        agentContext: {
          name: agent.name,
          role: agent.role,
          ...(agent.objective ? { objective: agent.objective } : {}),
          ...(fallbackSummary ? { summary: fallbackSummary } : {}),
          ...(existingPersisted?.messages.length ? { messages: existingPersisted.messages } : {}),
        },
      })
        .then((res) => {
          if (!isMountedRef.current || currentUserIdRef.current !== userId) return;
          if (res.ok) {
            setPersistedSubagentsByConversation((prev) => {
              const existing = prev[conversationId]?.[agent.id];
              const updatedRun = applySubagentFollowUpOutcome(
                existing,
                conversationId,
                swarmId ?? null,
                agent,
                prompt,
                res
              );
              return {
                ...prev,
                [conversationId]: {
                  ...(prev[conversationId] ?? {}),
                  [agent.id]: updatedRun,
                },
              };
            });
            return;
          }
          if (res.unavailable) {
            if (activeConversationIdRef.current === conversationId) {
              const parentStreaming = chatRunStore.getRun(conversationId)?.status === "streaming";
              if (prompt === CHILD_RETRY_PROMPT && parentStreaming) {
                setSubagentFollowUpErrors((prev) => ({
                  ...prev,
                  [followUpKey]:
                    "Stop or wait for the active response to finish before retrying this agent.",
                }));
                return;
              }
              dispatchLegacyAgentFollowUp(agent, prompt);
            }
            return;
          }
          if (activeConversationIdRef.current === conversationId) {
            setSubagentFollowUpErrors((prev) => ({
              ...prev,
              [followUpKey]: res.error || "Could not deliver follow-up to this agent.",
            }));
          }
        })
        .finally(() => {
          if (isMountedRef.current) {
            setSendingFollowUp((current) => (current?.key === followUpKey ? null : current));
          }
        });
    },
    [
      activeConversationId,
      customModelId,
      customModelProvider,
      dispatchLegacyAgentFollowUp,
      inspectedSwarm?.swarmId,
      isTemporaryChat,
      persistedSubagentsByConversation,
      selectedEffort,
      selectedModel,
      sendingFollowUp?.key,
      user?.uid,
    ]
  );
  const chatAgents = useMemo(
    () =>
      listChatAgents(
        currentMessages,
        thinkingProgress?.mode === "swarm" ? thinkingProgress.swarm : null
      ),
    [currentMessages, thinkingProgress]
  );
  const composerAgents = useMemo(
    () => chatAgents.map(({ agent: { id, name, objective } }) => ({ id, name, task: objective })),
    [chatAgents]
  );
  const handleMessageAgentByName = useCallback(
    (agentId: string, prompt: string) => {
      const target = chatAgents.find(({ agent }) => agent.id === agentId);
      if (!target || sendingFollowUp?.key === `${activeConversationId}:${agentId}`) return false;
      handleInspectAgent(target.swarmId, agentId);
      handleMessageInspectedAgent(target.agent, prompt, target.swarmId);
      return true;
    },
    [
      activeConversationId,
      chatAgents,
      handleInspectAgent,
      handleMessageInspectedAgent,
      sendingFollowUp?.key,
    ]
  );
  const handleRequestPatchRevision = useCallback(
    async (patch: SubagentPatchPreviewRecord, note: string): Promise<boolean> => {
      const conversationId = activeConversationId;
      const userId = user?.uid;
      if (isTemporaryChat || !conversationId || isDraftConversationId(conversationId) || !userId) {
        return false;
      }
      const key = `${conversationId}:${patch.subagentId}`;
      setPatchActionStates((prev) => ({ ...prev, [key]: { busyAction: "revision" } }));
      const result = await requestConversationPatchRevision({
        conversationId,
        subagentId: patch.subagentId,
        digest: patch.digest,
        note,
        expectedUserId: userId,
      });
      if (!result.ok) {
        setPatchActionStates((prev) => ({ ...prev, [key]: { error: result.error } }));
        return false;
      }
      setPatchActionStates((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      const updated = result.patch ?? patch;
      if (result.patch) upsertConversationPatch(conversationId, result.patch);
      // The child does the revision: send it the note through the normal follow-up path.
      const liveSwarm =
        thinkingProgress?.mode === "swarm" &&
        thinkingProgress.swarm.agents.some((agent) => agent.id === patch.subagentId)
          ? thinkingProgress.swarm
          : null;
      const swarmId =
        liveSwarm?.swarmId ?? findSwarmIdForChild(currentMessages, patch.subagentId, null);
      const swarm =
        liveSwarm ??
        (swarmId ? latestSwarmSnapshot(currentMessages, swarmId).message?.swarmState : null);
      const agent = swarm?.agents.find((candidate) => candidate.id === patch.subagentId);
      if (agent) {
        handleMessageInspectedAgent(agent, buildPatchRevisionPrompt(updated, note));
        pushToast("Sent back for revision", "success");
      } else {
        pushToast("Revision recorded; the agent is no longer available to receive it.", "info");
      }
      return true;
    },
    [
      activeConversationId,
      currentMessages,
      handleMessageInspectedAgent,
      isTemporaryChat,
      pushToast,
      thinkingProgress,
      upsertConversationPatch,
      user?.uid,
    ]
  );
  const handleRetryAgent = useCallback(
    (swarmId: string, agentId: string) => {
      const liveSwarm =
        thinkingProgress?.mode === "swarm" && thinkingProgress.swarm.swarmId === swarmId
          ? thinkingProgress.swarm
          : null;
      const swarm = liveSwarm ?? latestSwarmSnapshot(currentMessages, swarmId).message?.swarmState;
      const agent = swarm?.agents.find((candidate) => candidate.id === agentId);
      if (agent) handleMessageInspectedAgent(agent, CHILD_RETRY_PROMPT);
    },
    [currentMessages, handleMessageInspectedAgent, thinkingProgress]
  );
  const handleBranchInspectedAgent = useCallback(
    async (agent: ChatSubagentNode) => {
      const conversationId = activeConversationId;
      const userId = user?.uid;
      if (isTemporaryChat || !conversationId || isDraftConversationId(conversationId) || !userId) {
        pushToast("Save this conversation before branching a child session.", "error");
        return;
      }
      const branchKey = `${conversationId}:${agent.id}`;
      if (branchingSubagentKey === branchKey) return;
      setBranchingSubagentKey(branchKey);
      try {
        const result = await branchConversationSubagent(conversationId, agent.id, {}, userId);
        if (currentUserIdRef.current !== userId) return;
        if (!result.ok) {
          pushToast(result.error, "error");
          return;
        }
        const branched = mapStoredConversationToChatConversation(
          result.conversation as unknown as StoredConversationInput,
          getSelectableChatModel
        );
        setInspectedSubagents([]);
        setIsReviewPaneOpen(false);
        setConversations((prev) => [branched, ...prev.filter((item) => item.id !== branched.id)]);
        setForkLineageById((prev) => ({
          ...prev,
          [branched.id]: {
            parentId: conversationId,
            parentTitle: activeConversation?.title || "Session",
          },
        }));
        setSideBranchesByParent((prev) => {
          const entry = prev[conversationId] ?? { ids: [], activeId: null };
          return {
            ...prev,
            [conversationId]: {
              ids: [branched.id, ...entry.ids.filter((id) => id !== branched.id)],
              activeId: branched.id,
            },
          };
        });
        setBranchComposerNotice(`Branched into “${result.title}”`);
      } finally {
        setBranchingSubagentKey((current) => (current === branchKey ? null : current));
      }
    },
    [
      activeConversationId,
      branchingSubagentKey,
      isTemporaryChat,
      pushToast,
      setActiveConversationId,
      setConversations,
      setIsTemporaryChat,
      user?.uid,
    ]
  );
  const agentPreviewBounds = getAgentPreviewWidthBounds();
  const effectiveAgentPreviewWidth = Math.max(
    agentPreviewBounds.min,
    Math.min(agentPreviewBounds.max, agentPreviewWidth)
  );
  const agentWorkspaceWidthCss =
    agentWorkspaceLayout === "full"
      ? "100%"
      : openAgentEntries.length >= 4
        ? `min(max(${effectiveAgentPreviewWidth}px, 64%), 72%)`
        : openAgentEntries.length >= 2
          ? `min(max(${effectiveAgentPreviewWidth}px, 56%), 66%)`
          : undefined;
  const isEmptyChat = currentMessages.length === 0 && !isThinking;
  const isChatMissing = isEmptyChat && !isTemporaryChat && activeConversationFailed;
  // One-time personalized home after onboarding; the standard Sara home returns after the first message.
  const [firstChatGreeting, setFirstChatGreeting] = useState<FirstChatGreeting | null>(() =>
    readFirstChatGreeting(currentUserId)
  );
  useEffect(() => {
    setFirstChatGreeting(readFirstChatGreeting(currentUserId));
  }, [currentUserId]);
  useEffect(() => {
    if (!isEmptyChat && !isTemporaryChat && firstChatGreeting) {
      clearFirstChatGreeting(currentUserId);
      setFirstChatGreeting(null);
    }
  }, [currentUserId, firstChatGreeting, isEmptyChat, isTemporaryChat]);
  const showFirstChatGreeting = Boolean(firstChatGreeting) && !isTemporaryChat;
  const handleModelChange = useCallback(
    (model: AiModelId) => {
      setSelectedModel(model);
      rememberChosenModel(model, currentUserId);
      if (!isTemporaryChat && activeConversationId) {
        setConversations((prev) =>
          prev.map((conversation) =>
            conversation.id === activeConversationId ? { ...conversation, model } : conversation
          )
        );
        if (user && !isDraftConversationId(activeConversationId)) {
          void authenticatedChatFetch(
            `/api/conversations/${encodeURIComponent(activeConversationId)}`,
            {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ model }),
            },
            user.uid
          ).catch(() => undefined);
        }
      }
    },
    [activeConversationId, isTemporaryChat, user]
  );

  const handleEditMessage = useCallback(
    async (messageId: string, newContent: string) => {
      const targetRunKey = isTemporaryChat ? "temporary" : activeConversation?.id || "";
      if (
        targetRunKey &&
        chatRunStore
          .getSnapshot()
          .some((run) => run.runKey === targetRunKey && run.status === "streaming")
      ) {
        return;
      }
      const messageIndex = currentMessages.findIndex((message) => message.id === messageId);
      if (messageIndex < 0) return;
      const messageToEdit = currentMessages[messageIndex];
      const sessionKey = isTemporaryChat
        ? "__temporary__"
        : activeConversation?.id || "__temporary__";
      setUserBranchesBySession((prev) => ({
        ...prev,
        [sessionKey]: recordUserEditBranch(prev[sessionKey] ?? [], currentMessages, messageIndex),
      }));
      const priorMessages = stripSupersededTrailingUserMessages(
        currentMessages.slice(0, messageIndex)
      );
      if (isTemporaryChat) {
        setTemporaryMessages(priorMessages);
      } else if (activeConversation) {
        setConversations((prev) =>
          prev.map((conversation) =>
            conversation.id === activeConversation.id
              ? { ...conversation, messages: priorMessages }
              : conversation
          )
        );
        if (user && !isDraftConversationId(activeConversation.id)) {
          await authenticatedChatFetch(
            `/api/conversations/${encodeURIComponent(activeConversation.id)}/messages/${encodeURIComponent(messageId)}?resend=1`,
            { method: "DELETE" },
            user.uid
          ).catch(() => undefined);
        }
      }
      await handleSendMessage(
        newContent,
        selectedModel,
        selectedEffort,
        priorMessages,
        filesToResend(messageToEdit),
        swarmMode,
        undefined,
        messageToEdit?.quotes
      );
    },
    [
      activeConversation,
      currentMessages,
      handleSendMessage,
      isTemporaryChat,
      selectedEffort,
      selectedModel,
      swarmMode,
      user,
    ]
  );

  const handleSelectUserBranch = useCallback(
    (messageId: string, targetIndex: number) => {
      if (isThinking) return;
      const anchorIndex = currentMessages.findIndex((m) => m.id === messageId);
      if (anchorIndex < 0) return;
      const sessionKey = isTemporaryChat
        ? "__temporary__"
        : activeConversation?.id || "__temporary__";
      const groups = userBranchesBySession[sessionKey] ?? [];
      const switched = selectUserEditBranch(groups, currentMessages, anchorIndex, targetIndex);
      if (!switched) return;
      setUserBranchesBySession((prev) => ({
        ...prev,
        [sessionKey]: switched.nextGroups,
      }));
      if (isTemporaryChat) {
        setTemporaryMessages(switched.nextMessages);
      } else if (activeConversation) {
        setConversations((prev) =>
          prev.map((conv) =>
            conv.id === activeConversation.id ? { ...conv, messages: switched.nextMessages } : conv
          )
        );
      }
    },
    [
      activeConversation,
      currentMessages,
      isTemporaryChat,
      isThinking,
      setConversations,
      setTemporaryMessages,
      userBranchesBySession,
    ]
  );

  const handleForkFromMessage = useCallback(
    async (messageId: string) => {
      if (!messageId.trim() || isThinking || forkingMessageId) return;
      const requestUserId = currentUserId ?? null;
      setForkActionError("");
      setForkingMessageId(messageId);
      try {
        let forked: ChatConversation | null = null;
        if (
          user &&
          !isTemporaryChat &&
          activeConversation &&
          !isDraftConversationId(activeConversation.id)
        ) {
          let throughMessageId = messageId.trim();
          if (throughMessageId.startsWith("msg-u-")) {
            const pendingSave = pendingUserMessageSaves.get(throughMessageId);
            if (pendingSave && pendingSave.conversationId === activeConversation.id) {
              throughMessageId = (await pendingSave.persistedId) ?? "";
            } else {
              throughMessageId = "";
            }
          }
          if (!throughMessageId) {
            throw new Error("Could not branch this conversation. Please try again.");
          }
          if (currentUserIdRef.current !== requestUserId) return;

          const response = await authenticatedChatFetch(
            `/api/conversations/${encodeURIComponent(activeConversation.id)}/fork`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ throughMessageId }),
            },
            user.uid
          );
          const data = (await response.json().catch(() => ({}))) as {
            conversation?: StoredConversationInput;
            error?: string;
          };
          if (!response.ok || !data.conversation) {
            throw new Error(data.error || "Could not branch this conversation. Please try again.");
          }
          if (currentUserIdRef.current !== requestUserId) return;
          forked = mapStoredConversationToChatConversation(
            data.conversation,
            getSelectableChatModel
          );
        } else {
          forked = buildClientForkConversation({
            sourceTitle: isTemporaryChat
              ? "Temporary chat"
              : activeConversation?.title || "New chat",
            model: selectedModel,
            projectId: activeConversation?.projectId ?? null,
            messages: currentMessages,
            checkpoint,
            throughMessageId: messageId,
            newId: `draft:${crypto.randomUUID()}`,
          });
          if (!forked) {
            throw new Error("Could not branch this conversation. Please try again.");
          }
        }

        if (currentUserIdRef.current !== requestUserId) return;
        const nextFork = forked;
        if (activeConversation && !isTemporaryChat) {
          setForkLineageById((prev) => ({
            ...prev,
            [nextFork.id]: {
              parentId: activeConversation.id,
              parentTitle: activeConversation.title || "Parent session",
            },
          }));
        }
        setConversations((prev) => [nextFork, ...prev.filter((item) => item.id !== nextFork.id)]);
        setIsTemporaryChat(false);
        if (activeConversation && !isTemporaryChat) {
          const parentId = activeConversation.id;
          setSideBranchesByParent((prev) => {
            const entry = prev[parentId] ?? { ids: [], activeId: null };
            return {
              ...prev,
              [parentId]: {
                ids: [nextFork.id, ...entry.ids.filter((id) => id !== nextFork.id)],
                activeId: nextFork.id,
              },
            };
          });
          setBranchComposerNotice(`Branched into “${nextFork.title}”`);
        } else {
          setActiveConversationId(nextFork.id);
          setSelectedModel(getSelectableChatModel(nextFork.model));
        }
        pushToast("Branched into new session", "success");
      } catch (error: unknown) {
        if (currentUserIdRef.current === requestUserId) {
          setForkActionError(
            error instanceof Error && error.message
              ? error.message
              : "Could not branch this conversation. Please try again."
          );
        }
      } finally {
        setForkingMessageId((current) =>
          current === messageId && currentUserIdRef.current === requestUserId ? null : current
        );
      }
    },
    [
      activeConversation,
      checkpoint,
      currentMessages,
      currentUserId,
      forkingMessageId,
      isTemporaryChat,
      isThinking,
      selectedModel,
      user,
    ]
  );

  const [pendingMissRefineRequest, setPendingMissRefineRequest] = useState<{
    id: number;
    prompt: string;
    missFeedback: PromptGenieMissFeedback;
  } | null>(null);

  const handleRefinePromptFromMiss = useCallback(
    (originatingPrompt: string, missFeedback: PromptGenieMissFeedback) => {
      setPendingMissRefineRequest({
        id: Date.now(),
        prompt: originatingPrompt,
        missFeedback,
      });
    },
    []
  );

  const handleComparePromptOutputs = useCallback(
    (payload: {
      originalPrompt: string;
      upgradedPrompt: string;
      model: AiModelId;
      effort: EffortLevel;
      attachments: ChatAttachmentFile[];
      swarmMode: SwarmMode;
      sandboxPolicy?: SandboxPolicyMode;
    }) => {
      const nowIso = new Date().toISOString();
      const existingParent = !isTemporaryChat && activeConversation ? activeConversation : null;
      const parentConv: ChatConversation = existingParent ?? {
        id: `draft:${crypto.randomUUID()}`,
        title: "Bake-off · Original",
        messages: [],
        lastUpdated: nowIso,
        model: payload.model,
        projectId: null,
      };
      const sideConv: ChatConversation = {
        id: `draft:${crypto.randomUUID()}`,
        title: "Bake-off · Upgraded",
        messages: parentConv.messages.map((message) => ({ ...message })),
        lastUpdated: nowIso,
        model: payload.model,
        projectId: parentConv.projectId ?? null,
      };

      const nextConversations = [
        sideConv,
        ...(existingParent ? [] : [parentConv]),
        ...conversations.filter((item) => item.id !== sideConv.id && item.id !== parentConv.id),
      ];

      setIsTemporaryChat(false);
      setConversations(nextConversations);
      setActiveConversationId(parentConv.id);
      setForkLineageById((prev) => ({
        ...prev,
        [sideConv.id]: {
          parentId: parentConv.id,
          parentTitle: parentConv.title || "Original prompt",
        },
      }));
      setSideBranchesByParent((prev) => {
        const entry = prev[parentConv.id] ?? { ids: [], activeId: null };
        return {
          ...prev,
          [parentConv.id]: {
            ids: [sideConv.id, ...entry.ids.filter((id) => id !== sideConv.id)],
            activeId: sideConv.id,
          },
        };
      });
      setBranchComposerNotice("Bake-off · Upgraded prompt");

      const sharedOptions = {
        model: payload.model,
        effort: payload.effort,
        attachments: payload.attachments,
        swarmMode: payload.swarmMode,
        ...(activeTeamPresetId ? { teamPresetId: activeTeamPresetId } : {}),
        sandboxPolicy: payload.sandboxPolicy ?? sandboxPolicy,
        conversations: nextConversations,
        docTitle,
        enabledSkills,
        isTemporaryChat: false,
        temporaryMessages: [],
        temporaryRunKey: "",
        user: user?.uid ? { uid: user.uid } : null,
        chapters,
      };

      void chatRunStore.executeRun({
        ...sharedOptions,
        dispatchRunKey: parentConv.id,
        text: payload.originalPrompt,
        activeConversation: parentConv,
        activeConversationId: parentConv.id,
      });
      void chatRunStore.executeRun({
        ...sharedOptions,
        dispatchRunKey: sideConv.id,
        text: payload.upgradedPrompt,
        activeConversation: sideConv,
        activeConversationId: sideConv.id,
      });
    },
    [
      activeConversation,
      activeTeamPresetId,
      chapters,
      conversations,
      docTitle,
      enabledSkills,
      isTemporaryChat,
      sandboxPolicy,
      user,
    ]
  );

  const handleOpenBtwSideQuestion = useCallback(
    (initialQuestion?: string, prefillText?: string) => {
      // The start screen has no chat yet that a side question could belong to.
      if (!isTemporaryChat && !activeConversationId) handleNewChat();
      const current = chatConversationStore.getSnapshot();
      const parentId = isTemporaryChat ? temporaryRunKey : current.activeConversationId;

      const parentMessages = isTemporaryChat
        ? temporaryMessages
        : (activeConversation?.messages ?? []);
      const nowIso = new Date().toISOString();
      const trimmedQuestion = initialQuestion?.trim();
      // On a /teaching or /practice lesson the side thread reads the lesson read-only
      // and is answered with the side-question rules (no solving the open question).
      const parentMode = latestStickyChatMode(parentMessages).mode;
      const onLesson = !isTemporaryChat && isTeachingPracticeChatMode(parentMode);
      const label = onLesson ? "/side" : "/btw";
      const sideConv: ChatConversation = {
        id: `draft:${crypto.randomUUID()}`,
        title: trimmedQuestion
          ? `${label}: ${trimmedQuestion.slice(0, 48)}`
          : `${label} · Side question`,
        messages: onLesson
          ? lessonMessagesForSideThread(parentMessages)
          : parentMessages.map((message) => ({ ...message })),
        ...(onLesson
          ? { sideParentId: parentId, sideParentMessageCount: parentMessages.length }
          : {}),
        lastUpdated: nowIso,
        model: activeConversation?.model ?? selectedModel,
        projectId: activeConversation?.projectId ?? null,
        isSideQuestion: true,
      };

      const nextConversations = [
        sideConv,
        ...current.conversations.filter((item) => item.id !== sideConv.id),
      ];

      setInspectedSubagents([]);
      setIsReviewPaneOpen(false);
      setConversations(nextConversations);
      if (onLesson) {
        setSideLinksById((prev) => ({
          ...prev,
          [sideConv.id]: {
            sideParentId: parentId,
            sideParentMessageCount: parentMessages.length,
          },
        }));
      }
      setSideBranchesByParent((prev) => {
        const entry = prev[parentId] ?? { ids: [], activeId: null };
        return {
          ...prev,
          [parentId]: {
            ids: [sideConv.id, ...entry.ids.filter((id) => id !== sideConv.id)],
            activeId: sideConv.id,
          },
        };
      });

      if (prefillText) {
        setBtwComposerPrefill((prev) => ({
          text: prefillText,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
      }

      if (trimmedQuestion) {
        void chatRunStore.executeRun({
          dispatchRunKey: sideConv.id,
          text: trimmedQuestion,
          model: sideConv.model ?? selectedModel,
          effort: selectedEffort,
          attachments: [],
          swarmMode: "off",
          sideQuestion: true,
          ...(sideConv.sideParentId ? { sideParentConversationId: sideConv.sideParentId } : {}),
          sandboxPolicy,
          activeConversation: sideConv,
          activeConversationId: sideConv.id,
          conversations: nextConversations,
          docTitle,
          enabledSkills,
          isTemporaryChat: false,
          temporaryMessages: [],
          temporaryRunKey: "",
          user: user?.uid ? { uid: user.uid } : null,
          chapters,
        });
      }
    },
    [
      activeConversation,
      activeConversationId,
      chapters,
      docTitle,
      enabledSkills,
      handleNewChat,
      isTemporaryChat,
      sandboxPolicy,
      selectedEffort,
      selectedModel,
      setConversations,
      temporaryMessages,
      temporaryRunKey,
      user,
    ]
  );

  openSideQuestionRef.current = (question?: string) => handleOpenBtwSideQuestion(question);

  useEffect(() => {
    const handleBtwShortcut = (event: KeyboardEvent) => {
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.shiftKey ||
        event.altKey ||
        event.key.toLowerCase() !== "e"
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }
      const selection = window.getSelection()?.toString().trim();
      if (!selection) return;
      event.preventDefault();
      const quoted = selection
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n");
      handleOpenBtwSideQuestion(undefined, `Regarding:\n${quoted}\n\n`);
    };
    window.addEventListener("keydown", handleBtwShortcut);
    return () => window.removeEventListener("keydown", handleBtwShortcut);
  }, [handleOpenBtwSideQuestion]);

  const resolveStreamPermission = useCallback(
    (
      streamPermission: ChatPermissionRequest,
      decision: PermissionDecision,
      formValues?: Record<string, ChatElicitationValue>
    ) => {
      if (!currentRunKey) return;
      const runSnapshot = chatRunStore.getRun(currentRunKey);
      if (!runSnapshot) return;
      chatRunStore.updateRun(currentRunKey, (run) => ({
        ...run,
        permissionRequest: null,
      }));
      if (!runSnapshot.streamSettled && runSnapshot.backendRunId) {
        const expectedUserId = user?.uid;
        const targetRunKey = currentRunKey;
        void resolveActiveRunPermission({
          runId: runSnapshot.backendRunId,
          permissionId: streamPermission.id,
          approved: decision !== "decline",
          rememberScope: decision === "approve_thread" ? "session" : "once",
          ...(formValues && decision !== "decline" ? { formValues } : {}),
          steerToken: runSnapshot.steerToken,
          expectedUserId,
        }).then((outcome) => {
          if (outcome === "invalid") {
            // The answers didn't fit the connector's form: the request is still open, so show it again.
            chatRunStore.updateRun(targetRunKey, (run) => ({
              ...run,
              permissionRequest: streamPermission,
            }));
            return;
          }
          if (outcome !== "unavailable") return;
          if (currentUserIdRef.current !== (expectedUserId ?? null)) return;
          const snapshot = chatConversationStore.getSnapshot();
          const liveRunKey = snapshot.isTemporaryChat
            ? snapshot.temporaryRunKey
            : snapshot.activeConversationId;
          const latestRun = chatRunStore.getRun(targetRunKey);
          if ((latestRun ? latestRun.runKey : targetRunKey) !== liveRunKey) return;
          if (!latestRun || (!latestRun.isResponding && latestRun.streamSettled)) {
            void handleSendMessage(
              buildPermissionDecisionPrompt(streamPermission, decision),
              selectedModel,
              selectedEffort
            );
          } else if (latestRun.status === "streaming" && !latestRun.streamSettled) {
            chatRunStore.updateRun(targetRunKey, (run) => ({
              ...run,
              permissionRequest: streamPermission,
              saveMessageWarning:
                "Could not deliver your approval to the active run. Try again or stop the run.",
            }));
          }
        });
        return;
      }
      void handleSendMessage(
        buildPermissionDecisionPrompt(streamPermission, decision),
        selectedModel,
        selectedEffort
      );
    },
    [currentRunKey, handleSendMessage, selectedEffort, selectedModel, user?.uid]
  );

  const handlePermissionDecision = useCallback(
    (
      decision: PermissionDecision,
      permissionId?: string,
      formValues?: Record<string, ChatElicitationValue>
    ) => {
      if (localPermissionPrompt) {
        const { request, resolve } = localPermissionPrompt;
        if (permissionId && permissionId !== request.id) return;
        if (decision === "approve_thread") {
          grantThreadPermissionKind(request.actionKind);
        }
        setLocalPermissionPrompt(null);
        resolve(decision);
        return;
      }
      const streamPermission = currentRun?.permissionRequest;
      if (!streamPermission || !currentRunKey) return;
      // A bar answers the request it showed; if another agent's request replaced it, do nothing.
      if (permissionId && permissionId !== streamPermission.id) return;
      // A yes to one site or one connector's question is none to every action of that kind.
      if (decision === "approve_thread" && !streamPermission.needsUser) {
        grantThreadPermissionKind(streamPermission.actionKind);
      }
      resolveStreamPermission(streamPermission, decision, formValues);
    },
    [
      currentRun?.permissionRequest,
      currentRunKey,
      grantThreadPermissionKind,
      localPermissionPrompt,
      resolveStreamPermission,
    ]
  );

  useEffect(() => {
    const req = currentRun?.permissionRequest;
    if (!req || localPermissionPrompt) return;
    if (!shouldAutoApprovePermission(sandboxPolicy, threadApprovedKinds, req)) {
      return;
    }
    resolveStreamPermission(req, "approve_thread");
  }, [
    currentRun?.permissionRequest,
    localPermissionPrompt,
    resolveStreamPermission,
    sandboxPolicy,
    threadApprovedKinds,
  ]);

  const requestLocalPermission = useCallback(
    (request: ChatPermissionRequest): Promise<boolean> => {
      if (shouldAutoApprovePermission(sandboxPolicy, threadApprovedKinds, request)) {
        return Promise.resolve(true);
      }
      return new Promise<boolean>((resolve) => {
        setLocalPermissionPrompt({
          request,
          resolve: (decision) => resolve(decision !== "decline"),
        });
      });
    },
    [sandboxPolicy, threadApprovedKinds]
  );

  const handleSaveAssistantArtifact = useCallback(
    async (message: ChatMessage): Promise<boolean> => {
      const messageIndex = currentMessages.findIndex((item) => item.id === message.id);
      const previousUserMessage = currentMessages
        .slice(0, messageIndex)
        .reverse()
        .find((item) => item.role === "user")?.content;
      const { extractArtifactDraftFromAssistantMessage } = await import("../../artifacts");
      const { category, language, content, title } = extractArtifactDraftFromAssistantMessage(
        message.content,
        previousUserMessage
      );
      const allowed = await requestLocalPermission({
        id: `artifact-save-${message.id}`,
        title: `Save "${title}" to Artifacts`,
        actionKind: "workspace_write",
        target: `${category} · ${title}`,
        summary: "Persist this response as a workspace artifact.",
        sandboxScope: "workspace",
        effort: selectedEffort,
      });
      if (!allowed) return false;
      const { persistArtifactItem } = await import("../../artifacts");
      const { modelName } = getKeyForModel(selectedModel, user?.uid ?? null);
      await persistArtifactItem(
        {
          title,
          category,
          content,
          language,
          modelUsed: modelName,
          isShared: false,
        },
        user?.uid ?? null
      );
      return true;
    },
    [currentMessages, requestLocalPermission, selectedEffort, selectedModel, user?.uid]
  );

  const chatMessagesActionRef = useRef({
    currentMessages,
    isThinking,
    isTemporaryChat,
    activeConversation,
    selectedModel,
    selectedEffort,
    user,
    handleSaveAssistantArtifact,
    handleSelectView,
    handleOpenProvidersTab,
    handleSendMessage,
    handleForkFromMessage,
    stopGeneration,
    pushToast,
  });
  chatMessagesActionRef.current = {
    currentMessages,
    isThinking,
    isTemporaryChat,
    activeConversation,
    selectedModel,
    selectedEffort,
    user,
    handleSaveAssistantArtifact,
    handleSelectView,
    handleOpenProvidersTab,
    handleSendMessage,
    handleForkFromMessage,
    stopGeneration,
    pushToast,
  };

  const activeUserBranchSessionKey = isTemporaryChat
    ? "__temporary__"
    : activeConversation?.id || "__temporary__";
  const activeSessionBranches = userBranchesBySession[activeUserBranchSessionKey];
  const userBranchMeta = useMemo(
    () => getUserBranchMetaMap(activeSessionBranches ?? [], currentMessages),
    [activeSessionBranches, currentMessages]
  );

  const handleCancelCompaction = useCallback(() => {
    compactAbortControllerRef.current?.abort();
  }, []);

  const canUseNotes = Boolean(
    !isTemporaryChat &&
    activeConversation &&
    !isDraftConversationId(activeConversation.id) &&
    user?.uid
  );
  const handleAddToNotes = useCallback(
    (text: string) => {
      if (!activeConversation || !user?.uid) return;
      void appendConversationNote(activeConversation.id, text, user.uid)
        .then(() => {
          setNotesRefreshKey((key) => key + 1);
          setNotesStatus("Added to Notes.");
        })
        .catch((error: Error) => setNotesStatus(error.message));
    },
    [activeConversation, user?.uid]
  );

  useEffect(() => {
    if (!notesStatus) return;
    const timeout = window.setTimeout(() => setNotesStatus(""), 3_000);
    return () => window.clearTimeout(timeout);
  }, [notesStatus]);

  useEffect(() => {
    if (!canUseNotes) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        setNotesOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canUseNotes]);

  useEffect(() => {
    setNotesOpen(false);
    setDrawOpen(false);
  }, [activeConversation?.id]);

  useEffect(() => {
    if (!drawStatus) return;
    const timeout = window.setTimeout(() => setDrawStatus(""), 4_000);
    return () => window.clearTimeout(timeout);
  }, [drawStatus]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "d") {
        event.preventDefault();
        setDrawOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleContinueFromSelection = useCallback((selection: string, messageId: string) => {
    setComposerQuotes((prev) =>
      addUniqueQuote(prev, {
        id: `quote-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        text: selection,
        sourceMessageId: messageId,
        sourceLabel: "Assistant",
      })
    );
  }, []);

  const handleAnnotateCodeLines = useCallback(
    (annotation: {
      messageId: string;
      text: string;
      language: string;
      startLine: number;
      endLine: number;
    }) => {
      setComposerQuotes((prev) =>
        addUniqueQuote(prev, {
          id: `quote-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          text: annotation.text,
          sourceMessageId: annotation.messageId,
          language: annotation.language,
          startLine: annotation.startLine,
          endLine: annotation.endLine,
          sourceLabel: annotation.language,
        })
      );
    },
    []
  );

  const handleSelectActionChip = useCallback((chip: string, messageId: string) => {
    const state = chatMessagesActionRef.current;
    if (chip === "Export findings" || chip === "Export sequence") {
      const assistantMessage = state.currentMessages.find((item) => item.id === messageId);
      if (!assistantMessage) return;
      setArtifactActionError("");
      void state
        .handleSaveAssistantArtifact(assistantMessage)
        .then(() => state.handleSelectView("artifacts"))
        .catch(() =>
          setArtifactActionError(
            "Could not save the artifact. Your conversation is still available; try again when the connection is back."
          )
        );
      return;
    }
    if (chip === "Connect API Key" || chip === "Check provider connection") {
      state.handleOpenProvidersTab();
      return;
    }
    state.handleSendMessage(chip, state.selectedModel, state.selectedEffort);
  }, []);

  const handleRevertMessage = useCallback(async (messageId: string) => {
    const state = chatMessagesActionRef.current;
    if (state.isThinking) return;
    setRetryActionError("");
    const targetIndex = state.currentMessages.findIndex((m) => m.id === messageId);
    if (targetIndex < 0) return;
    const targetMessage = state.currentMessages[targetIndex];
    if (!targetMessage || targetMessage.role !== "user") return;

    const sessionKey = state.isTemporaryChat
      ? "__temporary__"
      : state.activeConversation?.id || "__temporary__";
    const priorMessages = stripSupersededTrailingUserMessages(
      state.currentMessages.slice(0, targetIndex)
    );
    setRevertStackBySession((prev) => {
      const entry = prev[sessionKey] ?? { undo: [], redo: [] };
      return {
        ...prev,
        [sessionKey]: {
          undo: [
            ...entry.undo,
            {
              messages: state.currentMessages,
              prompt: targetMessage.content,
              revertedMessageId: targetMessage.id,
            },
          ],
          redo: [],
        },
      };
    });

    if (state.isTemporaryChat) setTemporaryMessages(priorMessages);
    else if (state.activeConversation) {
      const targetConvId = state.activeConversation.id;
      setConversations((prev) =>
        prev.map((conversation) =>
          conversation.id === targetConvId
            ? { ...conversation, messages: priorMessages }
            : conversation
        )
      );
    }
    setComposerDraftPrompt(targetMessage.content);
    setComposerDraftNonce((n) => n + 1);
    setComposerQuotes(targetMessage.quotes ?? []);
    state.pushToast("Turn reverted — click Unrevert to restore", "info");
  }, []);

  /** Takes a question and all that follows out of the chat, then asks it again with its files. */
  const askAgain = useCallback(
    async (
      questionIndex: number,
      change: {
        prompt?: string;
        model?: AiModelId;
        effort?: EffortLevel;
        swarmMode?: SwarmMode;
        priorVersions?: ResponseVersion[];
      } = {}
    ) => {
      const state = chatMessagesActionRef.current;
      const question = state.currentMessages[questionIndex];
      if (!question || question.role !== "user") return;
      setRetryActionError("");
      const conversation = state.isTemporaryChat ? undefined : state.activeConversation;
      let savedId: string | undefined = question.id;
      if (question.id.startsWith("msg-u-")) {
        const pendingSave = pendingUserMessageSaves.get(question.id);
        savedId =
          pendingSave && pendingSave.conversationId === conversation?.id
            ? ((await pendingSave.persistedId) ?? undefined)
            : undefined;
      }
      if (state.user && conversation && !isDraftConversationId(conversation.id) && savedId) {
        const response = await authenticatedChatFetch(
          `/api/conversations/${encodeURIComponent(conversation.id)}/messages/${encodeURIComponent(savedId)}?resend=1`,
          { method: "DELETE" },
          state.user.uid
        ).catch(() => null);
        if (!response || (!response.ok && response.status !== 404)) {
          setRetryActionError(
            "Could not ask again because the saved chat could not be updated. Please try again."
          );
          return;
        }
      }
      const priorMessages = state.currentMessages.slice(0, questionIndex);
      if (state.isTemporaryChat) setTemporaryMessages(priorMessages);
      else if (conversation) {
        setConversations((prev) =>
          prev.map((item) =>
            item.id === conversation.id ? { ...item, messages: priorMessages } : item
          )
        );
      }
      pendingUserMessageSaves.delete(question.id);
      void state.handleSendMessage(
        change.prompt ?? question.content,
        change.model ?? state.selectedModel,
        change.effort ?? state.selectedEffort,
        priorMessages,
        filesToResend(question),
        change.swarmMode,
        change.priorVersions,
        question.quotes
      );
    },
    []
  );

  const handleRetryMessage = useCallback(
    (messageId: string, retry: NonNullable<ChatMessage["retryPayload"]>) => {
      const { currentMessages: messages } = chatMessagesActionRef.current;
      const failedIndex = messages.findIndex((message) => message.id === messageId);
      setSelectedModel(retry.model);
      setSelectedEffort(retry.effort);
      const { prompt, model, effort, swarmMode: mode } = retry;
      void askAgain(
        messages
          .slice(0, Math.max(0, failedIndex))
          .map(({ role }) => role)
          .lastIndexOf("user"),
        { prompt, model, effort, ...(mode ? { swarmMode: mode } : {}) }
      );
    },
    [askAgain]
  );

  const handleAnswerLastQuestion = useCallback(
    (model: AiModelId) => {
      setSelectedModel(model);
      void askAgain(chatMessagesActionRef.current.currentMessages.length - 1, { model });
    },
    [askAgain]
  );

  const handleForkFromMessageCallback = useCallback((messageId: string) => {
    void chatMessagesActionRef.current.handleForkFromMessage(messageId);
  }, []);

  const handleStopRetry = useCallback(() => {
    void chatMessagesActionRef.current.stopGeneration();
  }, []);

  const handleSelectResponseVersion = useCallback((messageId: string, versionIndex: number) => {
    const state = chatMessagesActionRef.current;
    const applyVersion = (list: readonly ChatMessage[]) =>
      list.map((msg) => (msg.id === messageId ? selectMessageVersion(msg, versionIndex) : msg));
    if (state.isTemporaryChat) {
      setTemporaryMessages((prev) => applyVersion(prev));
    } else if (state.activeConversation) {
      const targetConvId = state.activeConversation.id;
      setConversations((prev) =>
        prev.map((conversation) =>
          conversation.id === targetConvId
            ? { ...conversation, messages: applyVersion(conversation.messages) }
            : conversation
        )
      );
    }
  }, []);

  const handleMessageFeedback = useCallback((messageId: string, rating: "up" | "down" | null) => {
    const state = chatMessagesActionRef.current;
    const applyFeedback = (list: readonly ChatMessage[]) =>
      list.map((msg) => (msg.id === messageId ? { ...msg, feedback: rating } : msg));
    if (state.isTemporaryChat) {
      setTemporaryMessages((prev) => applyFeedback(prev));
    } else if (state.activeConversation) {
      const targetConvId = state.activeConversation.id;
      setConversations((prev) =>
        prev.map((conversation) =>
          conversation.id === targetConvId
            ? {
                ...conversation,
                messages: applyFeedback(conversation.messages),
              }
            : conversation
        )
      );
    }
  }, []);

  const handleOpenReviewPane = useCallback((messageId?: string) => {
    setActiveSourcesMessage(null);
    setReviewFocusMessageId(messageId ?? null);
    setIsReviewPaneOpen(true);
  }, []);

  const handleOpenSourcesPane = useCallback((msg: ChatMessage) => {
    setIsReviewPaneOpen(false);
    setActiveSourcesMessage(msg);
  }, []);

  const handleApproveArtifact = useCallback((msg: ChatMessage) => {
    const state = chatMessagesActionRef.current;
    void state.handleSendMessage(
      buildArtifactApprovalPrompt(msg),
      state.selectedModel,
      state.selectedEffort
    );
  }, []);

  const handleRequestArtifactChanges = useCallback((msg: ChatMessage, feedback: string) => {
    const state = chatMessagesActionRef.current;
    const prompt = buildArtifactChangeRequestPrompt(feedback);
    if (!prompt) return;
    void state.handleSendMessage(
      prompt,
      state.selectedModel,
      state.selectedEffort,
      undefined,
      [],
      undefined,
      undefined,
      [
        {
          id: `artifact-fb-${Date.now()}`,
          sourceMessageId: msg.id,
          sourceLabel: "Artifact review",
          text: msg.content.slice(0, 200),
        },
      ]
    );
  }, []);

  const handleRegenerateMessage = useCallback(
    (messageId: string) => {
      const state = chatMessagesActionRef.current;
      const answerIndex = state.currentMessages.findIndex(({ id }) => id === messageId);
      const answer = state.currentMessages[answerIndex];
      if (state.isThinking || answer?.role !== "assistant") return;
      void askAgain(
        state.currentMessages
          .slice(0, answerIndex)
          .map(({ role }) => role)
          .lastIndexOf("user"),
        { priorVersions: extractPriorVersions(answer, state.selectedModel) }
      );
    },
    [askAgain]
  );

  const drawingPad = drawOpen && (
    <DrawingPadPanel
      state={currentDrawSheet}
      onStateChange={(next) =>
        setDrawSheets((prev) => ({ ...prev, [teachingPracticeSessionKey]: next }))
      }
      reference={currentDrawReference}
      onClose={() => setDrawOpen(false)}
      className={
        isEmptyChat
          ? "relative mb-4"
          : "absolute bottom-28 left-1/2 z-[60] w-[min(46rem,calc(100%-2rem))] -translate-x-1/2"
      }
    />
  );
  const composerNotices = (
    <>
      {!drawOpen && isDrawingPending(currentDrawSheet) && (
        <button
          type="button"
          data-testid="drawing-unsent"
          onClick={() => setDrawOpen(true)}
          className="fixed bottom-28 right-6 z-[59] rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-3 py-1.5 text-[12px] text-[var(--text-strong,#161616)] shadow-sm cursor-pointer"
        >
          Draw (unsent)
        </button>
      )}
      {drawStatus && (
        <div
          role="status"
          data-testid="drawing-status"
          className="absolute bottom-24 left-1/2 z-[61] -translate-x-1/2 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-3 py-1.5 text-[12px] text-[var(--text-strong,#161616)] shadow-sm"
        >
          {drawStatus}
        </div>
      )}
      {notesStatus && (
        <div
          role="status"
          data-testid="notes-status"
          className="absolute bottom-24 left-1/2 z-[61] -translate-x-1/2 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-3 py-1.5 text-[12px] text-[var(--text-strong,#161616)] shadow-sm"
        >
          {notesStatus}
        </div>
      )}
    </>
  );

  const workspacePanelElement = visibleWorkspacePanel
    ? (() => {
        const latestDebugMsg = [...currentMessages].reverse().find((m) => m.debug?.challenge);
        const latestSqlMsg = [...currentMessages].reverse().find((m) => m.sql?.challenge);
        return (
          <RightWorkspacePanel
            payload={visibleWorkspacePanel}
            onClose={handleCloseWorkspacePanel}
            codingDraftOwner={codingChallengeDraftOwner}
            codingSession={
              codingWorkspaceTarget
                ? {
                    challenge: codingWorkspaceTarget.challenge,
                    grade: codingWorkspaceTarget.grade,
                    liveLanguages: liveCodingLanguages,
                    onRun: handleRunCodingCode,
                    onSubmit: handleSubmitCodingCode,
                    onReveal: handleRevealCodingSolution,
                    onGraded: handleCodingGraded,
                    onRequestLanguageSolution: handleAskCodingLanguageSolution,
                    onOpenSidebar: !isSidebarOpen ? () => setIsSidebarOpen(true) : undefined,
                    isCodeMaximized,
                    onToggleCodeMaximized: () => setIsCodeMaximized((prev) => !prev),
                    problemPct: codingLayoutPrefs.problemPct,
                    onProblemSplitterPointerDown: (event) =>
                      startCodingSplitterDrag("problem", event),
                    onProblemSplitterKeyDown: (event) => {
                      if (event.key === "ArrowLeft") {
                        event.preventDefault();
                        updateCodingLayout({
                          problemPct: clampNumeric(
                            codingLayoutPrefs.problemPct - 2,
                            20,
                            55,
                            DEFAULT_CODING_WORKSPACE_LAYOUT.problemPct
                          ),
                        });
                      } else if (event.key === "ArrowRight") {
                        event.preventDefault();
                        updateCodingLayout({
                          problemPct: clampNumeric(
                            codingLayoutPrefs.problemPct + 2,
                            20,
                            55,
                            DEFAULT_CODING_WORKSPACE_LAYOUT.problemPct
                          ),
                        });
                      }
                    },
                  }
                : null
            }
            debugSession={
              latestDebugMsg?.debug?.challenge
                ? {
                    challenge: latestDebugMsg.debug.challenge,
                    grade: latestDebugMsg.debug.lastGrade ?? null,
                    onSubmit: handleSubmitDebugPatch,
                    onReveal: handleRevealDebugFix,
                    onGraded: handleDebugGraded,
                  }
                : null
            }
            sqlSession={
              latestSqlMsg?.sql?.challenge
                ? {
                    challenge: latestSqlMsg.sql.challenge,
                    grade: latestSqlMsg.sql.lastGrade ?? null,
                    onSubmit: handleSubmitSqlQuery,
                    onReveal: handleRevealSqlQuery,
                    onGraded: handleSqlGraded,
                    isCodeMaximized,
                    onToggleCodeMaximized: () => setIsCodeMaximized((prev) => !prev),
                    onOpenSidebar: !isSidebarOpen ? () => setIsSidebarOpen(true) : undefined,
                    problemPct: codingLayoutPrefs.problemPct,
                    onProblemSplitterPointerDown: (event) =>
                      startCodingSplitterDrag("problem", event),
                    onProblemSplitterKeyDown: (event) => {
                      if (event.key === "ArrowLeft") {
                        event.preventDefault();
                        updateCodingLayout({
                          problemPct: clampNumeric(
                            codingLayoutPrefs.problemPct - 2,
                            20,
                            55,
                            DEFAULT_CODING_WORKSPACE_LAYOUT.problemPct
                          ),
                        });
                      } else if (event.key === "ArrowRight") {
                        event.preventDefault();
                        updateCodingLayout({
                          problemPct: clampNumeric(
                            codingLayoutPrefs.problemPct + 2,
                            20,
                            55,
                            DEFAULT_CODING_WORKSPACE_LAYOUT.problemPct
                          ),
                        });
                      }
                    },
                  }
                : null
            }
            flashcardsSession={
              flashcardDeck?.deck
                ? {
                    deck: flashcardDeck.deck,
                    cards: flashcardDeck.dueCard ? [flashcardDeck.dueCard] : [],
                    stats: flashcardDeck.stats,
                    intervalPreviewsByCardId:
                      flashcardDeck.dueCard && flashcardDeck.intervalPreviews
                        ? { [flashcardDeck.dueCard.id]: flashcardDeck.intervalPreviews }
                        : undefined,
                    userId: user?.uid,
                    onReveal: handleRevealFlashcard,
                    onRate: (cardId, rating) => {
                      const target = flashcardDeck.dueCard;
                      if (target && target.id === cardId) {
                        void handleRateFlashcard(target, rating);
                      }
                    },
                    onOpenSidebar: !isSidebarOpen ? () => setIsSidebarOpen(true) : undefined,
                  }
                : null
            }
            drawSession={{
              state: currentDrawSheet,
              onStateChange: (next) =>
                setDrawSheets((prev) => ({
                  ...prev,
                  [teachingPracticeSessionKey]: next,
                })),
              reference: currentDrawReference,
            }}
            onAskAboutHighlight={(highlightText) => {
              void handleSendMessage(
                `Explain this passage from the document:\n\n> ${highlightText}`,
                selectedModel,
                selectedEffort
              );
            }}
            onCopyArtifactSource={(source) => {
              if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
                void navigator.clipboard.writeText(source);
              }
            }}
            onSelectRoadmapNode={(roadmapId, nodeId, nodeTitle) => {
              void handleSendMessage(
                `Explain "${nodeTitle}" and how it connects to my learning path`,
                selectedModel,
                selectedEffort,
                undefined,
                [],
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                { roadmapId, nodeId }
              );
            }}
            onRoadmapNodeAction={handleRoadmapNodeAction}
          />
        );
      })()
    : null;

  if (!isOpen) return null;
  return (
    <div
      ref={chatRootRef}
      data-chat-surface="opencode"
      className="fixed inset-0 z-50 bg-[var(--theme-bg-canvas,#fafafa)] flex font-sans select-none overflow-hidden text-[var(--text-strong,#161616)] animate-in fade-in duration-150 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
    >
      {isAgentsWorkspaceOpen && (
        <AgentsWorkspaceRail
          conversationTitle={activeConversation?.title?.trim() || "Chat"}
          agents={railAgents}
          selectedAgentId={pendingChildOpen?.childId ?? inspectedSubagent?.agentId ?? null}
          onSelectAgent={handleSelectRailAgent}
          onBack={handleCloseAgentsWorkspace}
          isOpenOnMobile={isSidebarOpen}
          onCloseOnMobile={() => setIsSidebarOpen(false)}
        />
      )}
      {/* Left history and navigation drawer; kept mounted (hidden) while the agents workspace
          replaces it, so its search and scroll survive the round trip. */}
      <div className={isAgentsWorkspaceOpen ? "hidden" : "contents"}>
        <ChatSidebar
          conversations={conversationsWithRunStatus}
          conversationsLoading={conversationListLoading}
          conversationsFailed={conversationListFailed}
          onRetryConversations={retryLoadingConversations}
          activeConversationId={isTemporaryChat ? "" : activeConversationId}
          onSelectConversation={(id) => {
            setIsTemporaryChat(false);
            chatRunStore.clearUnread(id);
            setActiveConversationId(id);
            const conversation = visibleConversations.find((item) => item.id === id);
            if (conversation?.model) setSelectedModel(getSelectableChatModel(conversation.model));
            if (window.matchMedia("(max-width: 767px)").matches) {
              setIsSidebarOpen(false);
            }
          }}
          onOpenBranchInSidePane={(parentId, branchId) => {
            setIsTemporaryChat(false);
            setActiveView("chat");
            chatRunStore.clearUnread(parentId);
            setActiveConversationId(parentId);
            setSideBranchesByParent((prev) => {
              const entry = prev[parentId] ?? { ids: [], activeId: null };
              return {
                ...prev,
                [parentId]: {
                  ids: [branchId, ...entry.ids.filter((id) => id !== branchId)],
                  activeId: branchId,
                },
              };
            });
            if (window.matchMedia("(max-width: 767px)").matches) {
              setIsSidebarOpen(false);
            }
          }}
          onNewChat={() => {
            setIsTemporaryChat(false);
            if (window.matchMedia("(max-width: 767px)").matches) {
              setIsSidebarOpen(false);
            }
            void handleNewChat();
          }}
          onBack={handleSidebarBack}
          isOpen={isSidebarOpen}
          onToggleOpen={() => setIsSidebarOpen((v) => !v)}
          onDeleteConversation={(id, e) => {
            e.stopPropagation();
            if (user && !isDraftConversationId(id))
              void authenticatedChatFetch(
                `/api/conversations/${encodeURIComponent(id)}`,
                {
                  method: "DELETE",
                },
                user.uid
              );
            setConversations((prev) => prev.filter((c) => c.id !== id));
            if (activeConversationId === id) {
              const remaining = visibleConversations.filter((c) => c.id !== id);
              setActiveConversationId(remaining[0]?.id || "");
            }
          }}
          onPinConversation={handlePinConversation}
          onRenameConversation={handleRenameConversation}
          onArchiveConversation={handleArchiveConversation}
          onExportConversation={(id, format) => void handleExportConversation(id, format)}
          onOpenScheduledTasks={handleOpenScheduledTasks}
          onOpenQuickSwitcher={() => setIsQuickSwitcherOpen(true)}
          workspaceSessions={workspaceSessions}
          workspaceApprovals={workspaceApprovals}
          approvalBusyId={approvalBusyId}
          approvalError={approvalError}
          onResolveWorkspacePermission={(item, decision, formValues) =>
            void handleResolveWorkspacePermission(item, decision, formValues)
          }
          onApplyWorkspacePatch={(item) => void handleApplyWorkspacePatch(item)}
          onRejectWorkspacePatch={(item) => void handleRejectWorkspacePatch(item)}
          onOpenWorkspaceApproval={handleOpenWorkspaceApproval}
          workspaceSpend={workspaceSpend}
          onOpenSpendRun={handleOpenSpendRun}
          activeWorkspaceChildId={inspectedSubagent?.agentId ?? null}
          initialWorkspaceFilter={initialWorkspaceFilter}
          initialWorkspaceProjectId={initialWorkspaceProjectId}
          onOpenWorkspaceSession={handleOpenWorkspaceSession}
          forkLineageById={forkLineageById}
          projectGroups={projectGroups}
          activeRuns={activeRunItems}
          activeRunKey={currentRunKey}
          onSelectRun={handleSelectRun}
          onStopRun={handleStopRun}
          activeView={activeView}
          onSelectView={handleSelectView}
          onOpenCustomizeCategory={handleOpenCustomizeTab}
          dueFlashcardsCount={dueFlashcards.queue?.totalDue ?? 0}
          onOpenDueFlashcards={() => setIsDueFlashcardsOpen(true)}
          remoteSearchResults={remoteSearchResults}
          isSearchingRemote={isSearchingRemote}
          onSearchQueryChange={setSidebarSearchQuery}
          onSelectSearchResult={handleSelectSearchResult}
          onOpenAgentsWorkspace={handleOpenAgentsWorkspace}
        />
      </div>

      <ChatWorkspaceScreens
        activeView={activeView}
        customizeInitialCategory={customizeInitialCategory}
        projectsNavKey={projectsNavKey}
        benchmarksNavKey={benchmarksNavKey}
        isScheduledTasksOpen={isScheduledTasksInternalOpen}
        conversations={conversationsWithRunStatus}
        onSelectView={handleSelectView}
        onRestoreConversation={handleRestoreConversation}
        onOpenArchivedConversation={handleOpenArchivedConversation}
        onOpenConversation={(id) => {
          setIsTemporaryChat(false);
          chatRunStore.clearUnread(id);
          setActiveConversationId(id);
          handleSelectView("chat");
        }}
        onNavigateToChat={(prompt) => {
          setComposerDraftPrompt(prompt || "");
          setComposerDraftNonce((n) => n + 1);
          handleSelectView("chat");
        }}
        onCloseScheduledTasks={() => setIsScheduledTasksInternalOpen(false)}
        onOpenProviders={handleOpenProvidersTab}
        onOpenSkills={handleOpenSkillsTab}
        onOpenProjects={() => handleSelectView("projects")}
        onOpenPlugins={() => handleSelectView("plugins")}
        onOpenConnectors={handleOpenConnectorsTab}
        onOpenBenchmarks={() => handleSelectView("benchmarks")}
        onOpenArtifacts={() => handleSelectView("artifacts")}
        teamPresets={teamPresets}
        activeTeamPresetId={activeTeamPresetId}
        teamPresetBusy={teamPresetBusy}
        teamPresetError={teamPresetError}
        onSelectTeamPreset={setActiveTeamPresetId}
        onCreateTeamPreset={handleCreateTeamPreset}
        onUpdateTeamPreset={handleUpdateTeamPreset}
        onDeleteTeamPreset={handleDeleteTeamPreset}
        linkedDocument={activeLinkedDocument}
        onRelinkDocument={handleRelinkActiveThreadDocument}
        loadLinkedDocumentFile={latestPdfAttachmentRef ? loadLinkedDocumentFile : undefined}
        preferredModel={selectedModel}
        initialCitationRequest={pendingChapterPage}
        onConsumeInitialCitation={() => setPendingChapterPage(null)}
      />

      {isSidebarOpen && (
        <button
          type="button"
          onClick={() => setIsSidebarOpen(false)}
          aria-label="Close navigation"
          className="absolute inset-0 z-30 bg-neutral-950/20 backdrop-blur-[1px] md:hidden"
        />
      )}

      {!isSidebarOpen && activeView !== "chat" && activeView !== "chapters" && (
        <button
          type="button"
          onClick={() => setIsSidebarOpen(true)}
          title="Open sidebar"
          aria-label="Open sidebar"
          className="fixed top-1.5 md:top-2.5 left-3 md:left-[54px] z-30 h-11 w-11 md:h-7 md:w-7 rounded-[7px] flex items-center justify-center text-neutral-500 hover:text-neutral-900 hover:bg-[var(--surface-inset,#ededed)] transition-colors cursor-pointer border-0 bg-transparent shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
        >
          <PanelLeft size={16} strokeWidth={1.75} />
        </button>
      )}

      {activeView === "chat" ? (
        <main
          ref={codingWorkspaceCanvasRef}
          aria-label="Chat canvas"
          style={
            openAgentEntries.length > 0 ||
            isCodingWorkspaceActive ||
            (!isReviewPaneOpen &&
              Boolean(
                (currentRunKey || activeConversationId) &&
                sideBranchesByParent[currentRunKey || activeConversationId]?.activeId &&
                sideBranchesByParent[currentRunKey || activeConversationId]!.ids.length > 0
              ))
              ? ({
                  containerType: isCodingWorkspaceActive ? "inline-size" : undefined,
                  containerName: isCodingWorkspaceActive ? "coding-workspace" : undefined,
                  "--agent-preview-width": `${effectiveAgentPreviewWidth}px`,
                  ...(agentWorkspaceWidthCss
                    ? { "--agent-workspace-width": agentWorkspaceWidthCss }
                    : {}),
                } as React.CSSProperties)
              : undefined
          }
          className={`relative flex h-full min-w-0 flex-1 flex-col justify-between bg-[var(--surface-base,#ffffff)] ${
            isCodingWorkspaceActive
              ? "md:m-0 md:h-full md:rounded-none md:border-0"
              : `md:my-2 md:mr-2 md:h-[calc(100%-1rem)] md:rounded-xl md:border md:border-[var(--border-weak,#ededed)] ${!isSidebarOpen ? "md:ml-2" : ""}`
          } ${
            openAgentEntries.length > 0 ||
            (!isReviewPaneOpen &&
              Boolean(
                (currentRunKey || activeConversationId) &&
                sideBranchesByParent[currentRunKey || activeConversationId]?.activeId &&
                sideBranchesByParent[currentRunKey || activeConversationId]!.ids.length > 0
              ))
              ? "has-agent-preview"
              : ""
          } ${diagramPreviewFullscreen ? "!z-[150] !overflow-visible" : "overflow-hidden"}`}
        >
          {/* Top Header Bar: hidden inside the coding workspace so Problem / Code / Sara start cleanly at the top */}
          {!isCodingWorkspaceActive && (
            <header className="chat-main-header w-full min-h-[48px] flex items-center justify-between gap-3 px-4 sm:px-5 py-2 z-30 shrink-0 relative bg-[var(--surface-base,#ffffff)] border-b-0">
              {/* Left: Sidebar toggle (when sidebar closed) + Conversation Title with subtle dropdown chevron */}
              <div className="flex items-center gap-2 min-w-0">
                {!isSidebarOpen && (
                  <button
                    type="button"
                    onClick={() => setIsSidebarOpen(true)}
                    title="Open sidebar"
                    aria-label="Open sidebar"
                    className="h-11 w-11 md:h-7 md:w-7 rounded-[7px] flex items-center justify-center text-neutral-500 hover:text-neutral-900 hover:bg-[var(--surface-inset,#ededed)] transition-colors cursor-pointer border-0 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                  >
                    <PanelLeft size={16} strokeWidth={1.75} />
                  </button>
                )}
                {returnParentSession?.childId === activeConversationId && (
                  <button
                    type="button"
                    data-testid="chat-back-to-main-session"
                    onClick={() => {
                      const targetParentId = returnParentSession.parentId;
                      setReturnParentSession(null);
                      if (targetParentId && conversations.some((c) => c.id === targetParentId)) {
                        setIsTemporaryChat(false);
                        setActiveConversationId(targetParentId);
                      } else {
                        handleNewChat();
                      }
                    }}
                    title="Back to main session"
                    aria-label="Back to main session"
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[7px] border-0 bg-[var(--surface-inset,#f2f2f2)] px-2.5 text-[12px] font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:text-[var(--text-strong,#161616)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                  >
                    <ArrowLeft size={13} strokeWidth={2} aria-hidden="true" />
                    <span>Main session</span>
                  </button>
                )}
                {currentMessages.length > 0 && (isTemporaryChat || activeConversation?.title) && (
                  <div ref={titleMenuRef} className="relative flex items-center gap-2 min-w-0">
                    {isRenamingTitle && activeConversation && !isTemporaryChat ? (
                      <input
                        type="text"
                        autoFocus
                        value={renameTitleDraft}
                        onChange={(e) => setRenameTitleDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            const trimmed = renameTitleDraft.trim();
                            if (trimmed) {
                              handleRenameConversation(activeConversation.id, trimmed);
                              pushToast("Session renamed", "success");
                            }
                            setIsRenamingTitle(false);
                          } else if (e.key === "Escape") {
                            setIsRenamingTitle(false);
                          }
                        }}
                        onBlur={() => {
                          const trimmed = renameTitleDraft.trim();
                          if (trimmed) {
                            handleRenameConversation(activeConversation.id, trimmed);
                          }
                          setIsRenamingTitle(false);
                        }}
                        className="h-7 min-w-[160px] max-w-[320px] rounded-[6px] border border-[var(--border-weak,rgba(0,0,0,0.16))] bg-[var(--surface-base,#ffffff)] px-2 text-[13px] font-medium text-[var(--text-strong,#161616)] outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        data-testid="chat-session-title-menu-trigger"
                        aria-haspopup="menu"
                        aria-expanded={isTitleMenuOpen}
                        onClick={() => {
                          if (!isTemporaryChat && activeConversation) {
                            setIsTitleMenuOpen((prev) => !prev);
                          }
                        }}
                        className="flex items-center gap-1.5 min-w-0 rounded-[6px] border-0 bg-transparent px-1.5 py-1 text-left transition-colors hover:bg-[var(--surface-raised,#fafafa)] cursor-pointer"
                      >
                        <span
                          className="truncate text-[13px] font-[530] tracking-[-0.04px] text-[var(--text-strong,#161616)] max-w-[56vw] sm:max-w-[340px] md:max-w-[460px]"
                          title={
                            isTemporaryChat ? "Temporary chat" : activeConversation?.title || ""
                          }
                        >
                          {isTemporaryChat ? "Temporary chat" : activeConversation?.title}
                        </span>
                        {!isTemporaryChat &&
                          (activeConversation && forkLineageById[activeConversation.id] ? (
                            <ChevronRight
                              size={13}
                              className="text-[var(--text-muted,#808080)] shrink-0"
                            />
                          ) : (
                            <ChevronDown
                              size={13}
                              className="text-[var(--text-muted,#808080)] shrink-0"
                            />
                          ))}
                      </button>
                    )}

                    {!isTemporaryChat &&
                      activeConversation &&
                      forkLineageById[activeConversation.id] && (
                        <button
                          type="button"
                          data-testid="chat-fork-lineage-chip"
                          onClick={() => {
                            const parent = forkLineageById[activeConversation.id];
                            if (parent) setActiveConversationId(parent.parentId);
                          }}
                          title={`Return to ${forkLineageById[activeConversation.id]?.parentTitle}`}
                          className="hidden sm:inline-flex items-center gap-1 border-0 bg-transparent px-1 py-0.5 text-[11.5px] font-medium text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer max-w-[180px] truncate"
                        >
                          <GitFork size={11} strokeWidth={1.75} className="shrink-0" />
                          <span className="truncate">
                            Forked from {forkLineageById[activeConversation.id]?.parentTitle}
                          </span>
                        </button>
                      )}

                    {isTitleMenuOpen && activeConversation && !isTemporaryChat && (
                      <div
                        role="menu"
                        aria-label="Session actions"
                        className="absolute left-0 top-full mt-1.5 w-52 rounded-[4px] border-0 bg-[var(--surface-base,#ffffff)] p-0.5 space-y-0.5 shadow-[0_0_0_0.5px_rgba(0,0,0,0.14),0_4px_14px_rgba(0,0,0,0.09)] z-50 text-[12px] text-[var(--text-weak,#5c5c5c)] select-none"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setIsTitleMenuOpen(false);
                            setRenameTitleDraft(activeConversation.title || "");
                            setIsRenamingTitle(true);
                          }}
                          className="flex w-full items-center gap-2 rounded-[3px] border-0 bg-transparent px-2.5 py-1.5 text-left hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
                        >
                          <Pencil
                            size={13}
                            strokeWidth={1.75}
                            className="text-[var(--text-muted,#808080)]"
                          />
                          <span>Rename session</span>
                        </button>
                        {currentMessages.length > 0 && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setIsTitleMenuOpen(false);
                              const lastMsg = currentMessages[currentMessages.length - 1];
                              if (lastMsg) void handleForkFromMessage(lastMsg.id);
                            }}
                            className="flex w-full items-center gap-2 rounded-[3px] border-0 bg-transparent px-2.5 py-1.5 text-left hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
                          >
                            <GitFork
                              size={13}
                              strokeWidth={1.75}
                              className="text-[var(--text-muted,#808080)]"
                            />
                            <span>Fork session</span>
                          </button>
                        )}
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setIsTitleMenuOpen(false);
                            handlePinConversation(activeConversation.id);
                            pushToast(
                              activeConversation.isPinned ? "Session unpinned" : "Session pinned",
                              "info"
                            );
                          }}
                          className="flex w-full items-center gap-2 rounded-[3px] border-0 bg-transparent px-2.5 py-1.5 text-left hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
                        >
                          <Pin
                            size={13}
                            strokeWidth={1.75}
                            className="text-[var(--text-muted,#808080)]"
                          />
                          <span>
                            {activeConversation.isPinned ? "Unpin session" : "Pin session"}
                          </span>
                        </button>
                        {currentMessages.length > 0 && (
                          <>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setIsTitleMenuOpen(false);
                                handleShareActiveSession();
                              }}
                              className="flex w-full items-center gap-2 rounded-[3px] border-0 bg-transparent px-2.5 py-1.5 text-left hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] cursor-pointer sm:hidden"
                            >
                              <Share2
                                size={13}
                                strokeWidth={1.75}
                                className="text-[var(--text-muted,#808080)]"
                              />
                              <span>
                                {sharedConversationIds[activeConversation.id]
                                  ? "Unshare session"
                                  : "Copy share link"}
                              </span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setIsTitleMenuOpen(false);
                                handleExportActiveChat("markdown");
                              }}
                              className="flex w-full items-center gap-2 rounded-[3px] border-0 bg-transparent px-2.5 py-1.5 text-left hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] cursor-pointer sm:hidden"
                            >
                              <Download
                                size={13}
                                strokeWidth={1.75}
                                className="text-[var(--text-muted,#808080)]"
                              />
                              <span>Export as Markdown</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setIsTitleMenuOpen(false);
                                handleExportActiveChat("json");
                              }}
                              className="flex w-full items-center gap-2 rounded-[3px] border-0 bg-transparent px-2.5 py-1.5 text-left hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] cursor-pointer sm:hidden"
                            >
                              <Download
                                size={13}
                                strokeWidth={1.75}
                                className="text-[var(--text-muted,#808080)]"
                              />
                              <span>Export as JSON</span>
                            </button>
                          </>
                        )}
                        <div
                          className="my-0.5 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]"
                          role="separator"
                        />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setIsTitleMenuOpen(false);
                            handleArchiveConversation(activeConversation.id);
                            pushToast("Session archived", "info");
                          }}
                          className="flex w-full items-center gap-2 rounded-[3px] border-0 bg-transparent px-2.5 py-1.5 text-left hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
                        >
                          <Archive
                            size={13}
                            strokeWidth={1.75}
                            className="text-[var(--text-muted,#808080)]"
                          />
                          <span>Archive session</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Center/Right: Share & Overflow */}
              <div className="flex shrink-0 items-center justify-end gap-1.5 sm:gap-2">
                {!isEmptyChat &&
                  (conversationTurnDiffs.length > 0 || activeConversationPatches.length > 0) && (
                    <button
                      type="button"
                      data-testid="chat-review-trigger"
                      aria-label={isReviewPaneOpen ? "Close review panel" : "Open review panel"}
                      aria-pressed={isReviewPaneOpen}
                      title="Review patches and generated outputs"
                      onClick={() => {
                        setReviewFocusMessageId(null);
                        setIsReviewPaneOpen((prev) => !prev);
                      }}
                      className={`inline-flex h-11 md:h-8 items-center gap-1.5 rounded-md border-0 px-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${
                        isReviewPaneOpen
                          ? "bg-neutral-100 text-neutral-900"
                          : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                      }`}
                    >
                      <PanelRight size={15} strokeWidth={1.75} />
                      <span className="hidden sm:inline rounded-full bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium text-neutral-700 tabular-nums">
                        {conversationTurnDiffs.length +
                          (pendingPatchCount > 0
                            ? pendingPatchCount
                            : activeConversationPatches.length)}
                      </span>
                    </button>
                  )}
                {visibleWorkspacePanel?.kind !== "roadmap" && (
                  <>
                    {currentMessages.length > 0 && !isTemporaryChat && activeConversation && (
                      <button
                        type="button"
                        data-testid="chat-share-trigger"
                        aria-label={
                          sharedConversationIds[activeConversation.id]
                            ? "Copy shared link or unshare"
                            : "Share session"
                        }
                        title={
                          sharedConversationIds[activeConversation.id]
                            ? "Link copied (click to unshare)"
                            : "Share session link"
                        }
                        onClick={handleShareActiveSession}
                        className={`hidden sm:inline-flex h-11 md:h-8 items-center gap-1.5 rounded-md border-0 px-2 text-[12px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${
                          sharedConversationIds[activeConversation.id]
                            ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)]"
                            : "text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                        }`}
                      >
                        {sharedConversationIds[activeConversation.id] ? (
                          <Check size={14} strokeWidth={1.75} />
                        ) : (
                          <Share2 size={14} strokeWidth={1.75} />
                        )}
                        <span className="hidden sm:inline">
                          {sharedConversationIds[activeConversation.id] ? "Shared" : "Share"}
                        </span>
                      </button>
                    )}
                    <LiveBudgetPill
                      userId={user?.uid}
                      conversationId={activeConversationId}
                      refreshTrigger={currentMessages.length}
                      onOpenUsage={handleOpenUsageTab}
                    />
                    <div ref={headerExportMenuRef} className="relative">
                      <button
                        type="button"
                        data-testid="chat-header-more-trigger"
                        aria-haspopup="menu"
                        aria-expanded={isHeaderExportMenuOpen}
                        aria-label="More chat options"
                        title="More options"
                        onClick={() => setIsHeaderExportMenuOpen((prev) => !prev)}
                        className="inline-flex h-11 w-11 md:h-8 md:w-8 items-center justify-center rounded-md border-0 p-0 text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                      >
                        <MoreHorizontal size={16} strokeWidth={1.75} />
                      </button>
                      {isHeaderExportMenuOpen && (
                        <div
                          role="menu"
                          aria-label="More chat options"
                          className="absolute right-0 top-full mt-1.5 w-56 rounded-[10px] border-0 bg-[var(--surface-base,#ffffff)] p-1 space-y-0.5 shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_6px_20px_rgba(0,0,0,0.10)] z-50 text-[12px] text-[var(--text-weak,#5c5c5c)] select-none animate-in fade-in zoom-in-95 duration-100"
                        >
                          {currentMessages.length > 0 && (
                            <>
                              <button
                                type="button"
                                role="menuitem"
                                data-testid="chat-find-trigger"
                                onClick={() => {
                                  setIsHeaderExportMenuOpen(false);
                                  if (isFindOpen) {
                                    closeInThreadFind();
                                  } else {
                                    openInThreadFind();
                                  }
                                }}
                                className="flex w-full items-center justify-between gap-2 rounded-[6px] border-0 bg-transparent px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
                              >
                                <span className="flex items-center gap-2">
                                  <Search
                                    size={14}
                                    strokeWidth={1.75}
                                    className="text-[var(--text-muted,#808080)] shrink-0"
                                  />
                                  <span>Find in chat</span>
                                </span>
                                <kbd className="font-mono text-[10px] text-[var(--text-muted,#808080)]">
                                  ⌘F
                                </kbd>
                              </button>
                              <div
                                className="my-1 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]"
                                role="separator"
                              />
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  handleExportActiveChat("markdown");
                                  setIsHeaderExportMenuOpen(false);
                                }}
                                className="flex w-full items-center gap-2 rounded-[6px] border-0 bg-transparent px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
                              >
                                <FileText
                                  size={14}
                                  strokeWidth={1.75}
                                  className="text-[var(--text-muted,#808080)] shrink-0"
                                />
                                <span>Export as Markdown (.md)</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  handleExportActiveChat("json");
                                  setIsHeaderExportMenuOpen(false);
                                }}
                                className="flex w-full items-center gap-2 rounded-[6px] border-0 bg-transparent px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
                              >
                                <Download
                                  size={14}
                                  strokeWidth={1.75}
                                  className="text-[var(--text-muted,#808080)] shrink-0"
                                />
                                <span>Export as JSON (.json)</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  void handleCopyActiveTranscript();
                                }}
                                className="flex w-full items-center gap-2 rounded-[6px] border-0 bg-transparent px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
                              >
                                {copiedTranscript ? (
                                  <Check
                                    size={14}
                                    strokeWidth={1.75}
                                    className="text-[var(--text-strong,#161616)] shrink-0"
                                  />
                                ) : (
                                  <Copy
                                    size={14}
                                    strokeWidth={1.75}
                                    className="text-[var(--text-muted,#808080)] shrink-0"
                                  />
                                )}
                                <span>{copiedTranscript ? "Copied" : "Copy Markdown"}</span>
                              </button>
                              <div
                                className="my-1 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]"
                                role="separator"
                              />
                            </>
                          )}
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setIsHeaderExportMenuOpen(false);
                              handleOpenUsageTab();
                            }}
                            className="flex w-full items-center gap-2 rounded-[6px] border-0 bg-transparent px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
                          >
                            <span>Usage &amp; spend</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setIsHeaderExportMenuOpen(false);
                              handleSelectView("plugins");
                            }}
                            className="flex w-full items-center gap-2 rounded-[6px] border-0 bg-transparent px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
                          >
                            <span>Plugins &amp; workflows</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )}
                {isEmptyChat && seasonal.inSeason && (
                  <button
                    type="button"
                    onClick={() => seasonal.setEnabled(!seasonal.enabled)}
                    title={seasonal.enabled ? "Turn off snow" : "Turn on snow"}
                    aria-label="Snow effect"
                    aria-pressed={seasonal.enabled}
                    data-testid="seasonal-snow-toggle"
                    className="inline-flex h-11 w-11 md:h-8 md:w-8 items-center justify-center rounded-md border-0 bg-transparent p-0 text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 cursor-pointer"
                  >
                    <Snowflake
                      size={15}
                      className={seasonal.enabled ? "opacity-100" : "opacity-50"}
                    />
                  </button>
                )}
                {/* Temporary Chat Toggle Button */}
                {isEmptyChat && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsTemporaryChat((prev) => !prev);
                    }}
                    title={
                      isTemporaryChat
                        ? "Turn off temporary chat"
                        : "Turn on temporary chat (history not saved)"
                    }
                    aria-label="Temporary chat"
                    className={`inline-flex h-11 w-11 md:h-8 md:w-8 items-center justify-center rounded-md border-0 p-0 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 cursor-pointer ${
                      isTemporaryChat
                        ? "bg-neutral-100 text-neutral-900"
                        : "bg-transparent text-neutral-500"
                    }`}
                  >
                    <GhostIcon
                      size={15}
                      className={isTemporaryChat ? "text-neutral-800" : "text-neutral-500"}
                    />
                  </button>
                )}
              </div>
            </header>
          )}
          {isCodingWorkspaceActive && (
            <div
              className="coding-workspace-pane-controls-shell"
              data-testid="coding-workspace-controls-shell"
            >
              <div data-coding-workspace-control-mode="medium">
                <CodingWorkspacePaneControls
                  activePane={effectiveCodingWorkspacePane === "code" ? "code" : "problem"}
                  onSelectPane={setCodingWorkspacePane}
                  showSara={false}
                  onOpenSidebar={!isSidebarOpen ? () => setIsSidebarOpen(true) : undefined}
                  onClose={handleCloseWorkspacePanel}
                />
              </div>
              <div data-coding-workspace-control-mode="narrow">
                <CodingWorkspacePaneControls
                  activePane={effectiveCodingWorkspacePane}
                  onSelectPane={setCodingWorkspacePane}
                  onOpenSidebar={!isSidebarOpen ? () => setIsSidebarOpen(true) : undefined}
                  onClose={handleCloseWorkspacePanel}
                />
              </div>
            </div>
          )}
          {!isEmptyChat && isFindOpen && (
            <InThreadFindBar
              query={findQuery}
              activeMatchIndex={safeFindActiveIndex}
              matchCount={inThreadFindResult.matches.length}
              totalOccurrences={inThreadFindResult.totalOccurrences}
              inputRef={inThreadFindInputRef}
              onQueryChange={setFindQuery}
              onNext={() => stepFindMatch("next")}
              onPrevious={() => stepFindMatch("prev")}
              onClose={closeInThreadFind}
            />
          )}

          {isEmptyChat ? (
            <div className="chat-empty-main relative flex w-full flex-1 flex-col items-center justify-center overflow-hidden bg-[var(--surface-base)] select-none animate-in fade-in duration-200">
              {seasonal.enabled && (
                <React.Suspense fallback={null}>
                  <LazySnowCanvas />
                </React.Suspense>
              )}
              <div className="relative z-10 flex w-full max-w-[72.5rem] min-w-0 -translate-y-10 flex-col items-center px-2 sm:px-6">
                {/* Hero Heading */}
                {drawingPad ? null : isTemporaryChat ? (
                  <div className="mb-6 text-center animate-landing-hero">
                    <div className="w-12 h-12 rounded-full bg-[var(--surface-inset)] text-[var(--text-weak)] flex items-center justify-center mx-auto mb-4 shadow-xs">
                      <GhostIcon size={22} className="text-[var(--text-weak)]" />
                    </div>
                    <h2 className="font-serif text-[32px] md:text-[38px] font-normal tracking-tight text-[var(--text-strong)] leading-tight">
                      Temporary Chat
                    </h2>
                    <p className="mt-3 text-[14px] leading-6 text-[var(--text-weak)] max-w-md mx-auto">
                      Chats in this mode won&apos;t be saved in your history, won&apos;t use
                      memories, and disappear when you leave.
                    </p>
                  </div>
                ) : isChatMissing ? (
                  <div className="mb-6 text-center">
                    <LoadFailed
                      message="This chat couldn't be loaded."
                      onRetry={retryLoadingConversations}
                    />
                  </div>
                ) : showFirstChatGreeting && firstChatGreeting ? (
                  <div className="mb-6 text-center animate-landing-hero">
                    <h1
                      className="m-0 font-serif text-[34px] font-normal leading-tight tracking-tight text-[var(--text-strong)] md:text-[42px]"
                      data-testid="first-chat-greeting"
                    >
                      {greetingText(firstChatGreeting.name)}
                    </h1>
                  </div>
                ) : (
                  <div className="mb-5 text-center animate-landing-hero">
                    <SeasonalGreeting enabled={seasonal.enabled} displayName={user?.displayName}>
                      <h1
                        aria-label="SARA"
                        className="m-0 flex w-full justify-center leading-none"
                        data-testid="chat-home-wordmark"
                      >
                        <span className="relative block w-[clamp(16rem,30vw,23rem)]">
                          <svg
                            viewBox="0 0 1083 288"
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 h-full w-full"
                          >
                            <path
                              className="sara-home-wordmark-backing"
                              d="M 62 179 L 190 179 L 186 206 L 62 206 Z M 340 114 L 427 114 L 483 219 L 285 219 Z M 582 114 L 685 114 L 722 219 L 582 219 Z M 870 114 L 957 114 L 1012 219 L 814 219 Z"
                            />
                          </svg>
                          <img
                            src="/logos/sara-wordmark.svg"
                            alt=""
                            className="sara-home-wordmark-img relative z-10 block h-auto w-full"
                          />
                        </span>
                      </h1>
                    </SeasonalGreeting>
                  </div>
                )}

                {/* Centered Input Box */}
                <div className="relative w-full animate-landing-composer">
                  {drawingPad && <div className="chat-composer-column">{drawingPad}</div>}
                  {seasonal.enabled && (
                    <React.Suspense fallback={null}>
                      <LazySnowDrift />
                    </React.Suspense>
                  )}
                  {activeConversationId && (
                    <ContextCompactionControls
                      temporary={isTemporaryChat}
                      status={checkpointStatus}
                      nearLimit={contextNearLimit}
                      canCompact={!isThinking && contextMessages.length >= 10}
                      compacting={isCompacting}
                      onCompact={() => void compactActiveConversation()}
                      onCancel={() => compactAbortControllerRef.current?.abort()}
                    />
                  )}
                  {showClientLimitNotice && (
                    <p className="mb-2 text-center text-xs text-neutral-500" role="status">
                      Up to 3 chats can run at once. Wait for one to finish or stop an active chat.
                    </p>
                  )}
                  {clarificationRequest ? (
                    <div className="chat-composer-column w-full animate-in fade-in duration-150">
                      <ChatClarificationPanel
                        request={clarificationRequest}
                        onDismiss={handleDismissClarification}
                        onSubmit={handleSubmitClarification}
                      />
                    </div>
                  ) : activePermissionRequest ? (
                    <div className="chat-composer-column w-full animate-in fade-in duration-150">
                      <SessionPermissionDock
                        key={activePermissionRequest.id}
                        request={activePermissionRequest}
                        activeEffort={selectedEffort}
                        onDecision={(decision, formValues) =>
                          handlePermissionDecision(decision, undefined, formValues)
                        }
                      />
                    </div>
                  ) : (
                    <>
                      {activeTeamPreset && (
                        <ActiveTeamPresetPill
                          preset={activeTeamPreset}
                          onClear={() => setActiveTeamPresetId(null)}
                        />
                      )}
                      <ChatInput
                        landingMode
                        localModelConfig={localModelConfig}
                        onChangeLocalModelConfig={handleChangeLocalModelConfig}
                        draftScopeId={composerDraftScopeId}
                        initialText={composerDraftPrompt}
                        initialTextNonce={composerDraftNonce}
                        quotes={composerQuotes}
                        onRemoveQuote={(quoteId) =>
                          setComposerQuotes((prev) => prev.filter((item) => item.id !== quoteId))
                        }
                        onUpdateQuoteNote={(quoteId, note) =>
                          setComposerQuotes((prev) =>
                            prev.map((item) => (item.id === quoteId ? { ...item, note } : item))
                          )
                        }
                        isTemporaryChat={isTemporaryChat}
                        onSendMessage={(msg, m, eff, files) => {
                          const pendingQuotes = composerQuotes;
                          setComposerDraftPrompt("");
                          setComposerQuotes([]);
                          void handleSendMessage(
                            msg,
                            m,
                            eff,
                            undefined,
                            files,
                            undefined,
                            undefined,
                            pendingQuotes
                          );
                        }}
                        queuedMessages={queuedMessages}
                        onQueueMessage={handleQueueMessage}
                        onSendQueuedNow={handleSendQueuedNow}
                        onEditQueued={handleEditQueued}
                        onRemoveQueued={handleRemoveQueued}
                        isQueueFull={isQueueFull}
                        isDispatchPending={Boolean(currentRun?.pendingDispatch)}
                        activePlaceholder="Add follow-up…"
                        isThinking={isThinking}
                        isSendDisabled={isSendDisabled || isChatMissing}
                        onStopThinking={stopGeneration}
                        placeholder={
                          isTemporaryChat
                            ? "Message Temporary Chat…"
                            : "Ask anything, / for commands, @ for context..."
                        }
                        selectedModel={selectedModel}
                        onChangeModel={handleModelChange}
                        selectedEffort={selectedEffort}
                        onChangeEffort={setSelectedEffort}
                        swarmMode={swarmMode}
                        onChangeSwarmMode={handleChangeSwarmMode}
                        onOpenProjects={() => handleSelectView("projects")}
                        onOpenPlugins={() => handleSelectView("plugins")}
                        onOpenSkills={handleOpenSkillsTab}
                        onOpenBenchmarks={() => handleSelectView("benchmarks")}
                        onOpenProviders={handleOpenProvidersTab}
                        onOpenSkillsModal={() => setIsSkillsModalOpen(true)}
                        onOpenCustomInstructions={() => setIsCustomInstructionsOpen(true)}
                        activeGoal={activeGoal}
                        isDraftingGoal={isDraftingGoal}
                        goalNotice={goalNotice}
                        onEnterGoalDraft={() => setIsDraftingGoal(true)}
                        onCancelGoalDraft={() => setIsDraftingGoal(false)}
                        onGoalAction={handleGoalAction}
                        activeGrillMe={activeGrillMe}
                        focusComposerNonce={focusComposerNonce}
                        enterPlanModeNonce={enterPlanModeNonce}
                        onGrillMeDraftPlan={() => {
                          dismissGrillMeForSession();
                          setEnterPlanModeNonce((n) => n + 1);
                        }}
                        onGrillMeEnd={dismissGrillMeForSession}
                        promptGeniePrefs={promptGeniePrefs}
                        onOpenPromptGenieSettings={() => setIsPromptGenieSettingsOpen(true)}
                        onComparePromptOutputs={handleComparePromptOutputs}
                        onOpenSchedulePrompt={handleOpenSchedulePrompt}
                        onOpenBtwSideQuestion={handleOpenBtwSideQuestion}
                        onNewChat={handleNewChat}
                        onToggleTemporaryChat={() => setIsTemporaryChat((prev) => !prev)}
                        onCompactContext={(focus) => void compactActiveConversation(focus)}
                        canCompactContext={canCompactContext}
                        isCompactingContext={isCompacting}
                        compactDisabledReason={compactDisabledReason}
                        contextUsage={contextUsage}
                        sandboxPolicy={sandboxPolicy}
                        onChangeSandboxPolicy={handleChangeSandboxPolicy}
                        teamPresets={teamPresets}
                        activeTeamPresetId={activeTeamPresetId}
                        onSelectTeamPreset={setActiveTeamPresetId}
                        onOpenTeams={() => handleSelectView("teams")}
                        enabledSkills={enabledSkills}
                        toolsUserId={user?.uid}
                        toolsConversationId={activeConversationId || undefined}
                        onSkillsChange={setEnabledSkills}
                        onOpenCustomizeTab={handleOpenCustomizeTab}
                        projects={mentionProjects}
                        artifacts={mentionArtifacts}
                      />
                      {!localModelConfig.enabled && (
                        <div className="chat-composer-column mt-4 empty:hidden">
                          <ConnectFirstModel onOpenProviders={handleOpenProvidersTab} />
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
              {composerNotices}
            </div>
          ) : (
            <>
              <div
                ref={previewSplitRef}
                data-coding-workspace-active={isCodingWorkspaceActive ? "true" : "false"}
                data-coding-code-maximized={
                  isCodingWorkspaceActive && isCodeMaximized ? "true" : "false"
                }
                data-coding-workspace-pane={
                  isCodingWorkspaceActive ? effectiveCodingWorkspacePane : undefined
                }
                className={`chat-preview-split relative flex min-h-0 flex-1 ${diagramPreviewFullscreen ? "overflow-visible" : "overflow-hidden"} ${diagramPreview ? "has-diagram-preview" : ""} ${
                  openAgentEntries.length > 0 ||
                  (!isReviewPaneOpen &&
                    Boolean(
                      (currentRunKey || activeConversationId) &&
                      sideBranchesByParent[currentRunKey || activeConversationId]?.activeId &&
                      sideBranchesByParent[currentRunKey || activeConversationId]!.ids.length > 0
                    ))
                    ? "has-agent-preview"
                    : ""
                }`}
                style={
                  {
                    "--diagram-preview-width": `${diagramPreviewWidth ?? getDefaultPreviewWidth()}px`,
                    "--agent-preview-width": `${effectiveAgentPreviewWidth}px`,
                    ...(isCodingWorkspaceActive
                      ? {
                          "--coding-problem-pct": `${codingLayoutPrefs.problemPct}%`,
                          "--coding-sara-pct": `${codingLayoutPrefs.saraPct}%`,
                        }
                      : {}),
                    ...(agentWorkspaceWidthCss
                      ? { "--agent-workspace-width": agentWorkspaceWidthCss }
                      : {}),
                  } as React.CSSProperties
                }
              >
                {isCodingWorkspaceActive && workspacePanelElement}
                {isCodingWorkspaceActive && (
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Resize code and Sara panes"
                    aria-valuemin={18}
                    aria-valuemax={45}
                    aria-valuenow={Math.round(codingLayoutPrefs.saraPct)}
                    tabIndex={0}
                    data-testid="coding-splitter-code-sara"
                    onPointerDown={(event) => startCodingSplitterDrag("sara", event)}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowLeft") {
                        event.preventDefault();
                        updateCodingLayout({
                          saraPct: clampNumeric(
                            codingLayoutPrefs.saraPct + 2,
                            18,
                            45,
                            DEFAULT_CODING_WORKSPACE_LAYOUT.saraPct
                          ),
                        });
                      } else if (event.key === "ArrowRight") {
                        event.preventDefault();
                        updateCodingLayout({
                          saraPct: clampNumeric(
                            codingLayoutPrefs.saraPct - 2,
                            18,
                            45,
                            DEFAULT_CODING_WORKSPACE_LAYOUT.saraPct
                          ),
                        });
                      }
                    }}
                    className="coding-workspace-splitter coding-workspace-splitter-sara"
                  />
                )}
                <div
                  ref={chatPreviewMainRef}
                  id={isCodingWorkspaceActive ? "coding-workspace-sara" : undefined}
                  role={isCodingWorkspaceActive ? "region" : undefined}
                  aria-label={isCodingWorkspaceActive ? "Sara chat" : undefined}
                  tabIndex={isCodingWorkspaceActive ? -1 : undefined}
                  className={`chat-preview-main relative flex min-h-0 min-w-0 flex-1 flex-col ${isCodingWorkspaceActive ? "coding-workspace-focus-region" : ""} ${visibleWorkspacePanel ? "md:min-w-[360px]" : ""}`}
                >
                  {isCodingWorkspaceActive && (
                    <header className="coding-workspace-sara-header">
                      <span>Sara</span>
                    </header>
                  )}
                  {/* Scrollable Conversation Thread */}
                  {notesOpen && canUseNotes && activeConversation && (
                    <ConversationNotesPanel
                      conversationId={activeConversation.id}
                      conversationTitle={activeConversation.title}
                      userId={user?.uid}
                      refreshKey={notesRefreshKey}
                      onClose={() => setNotesOpen(false)}
                    />
                  )}
                  {drawingPad}
                  {composerNotices}
                  <DiagramPreviewContext.Provider value={diagramPreviewController}>
                    <ChatMessages
                      messages={currentMessages}
                      activeRunKey={currentRunKey || undefined}
                      checkpoint={checkpoint}
                      isCompacting={isCompacting}
                      compactionStatus={checkpointStatus}
                      onCancelCompaction={handleCancelCompaction}
                      isThinking={isThinking}
                      isResponding={isResponding}
                      interactiveUiStateUserId={isTemporaryChat ? undefined : user?.uid}
                      interactiveUiStateConversationId={
                        isTemporaryChat ? undefined : activeConversationId
                      }
                      thinkingElapsedSeconds={thinkingElapsedSeconds}
                      thinkingProgress={thinkingProgress}
                      navigationHighlightId={navigationHighlightId}
                      inspectorAgentId={
                        inspectedSubagent?.runKey === currentRunKey
                          ? inspectedSubagent.agentId
                          : null
                      }
                      inspectorSwarmId={
                        inspectedSubagent?.runKey === currentRunKey
                          ? inspectedSubagent.swarmId
                          : null
                      }
                      onInspectAgent={handleInspectAgent}
                      onCloseInspector={handleCloseAgentInspector}
                      onCancelAgent={handleCancelAgent}
                      onRetryAgent={handleRetryAgent}
                      awaitingApprovalAgentIds={pendingPatchAgentIds}
                      pendingPermission={localPermissionPrompt ? null : activePermissionRequest}
                      onPermissionDecision={handlePermissionDecision}
                      onResizeAgentPreview={handleAgentPreviewResizeStart}
                      showInlineAgentPreview={false}
                      teamPresets={teamPresets}
                      activeTeamPresetId={activeTeamPresetId}
                      onSelectiveRerun={handleSelectiveRerun}
                      visualRepairStatus={visualRepairStatus}
                      imageUploadProgress={imageUploadProgress}
                      onLoadAttachmentPreview={loadAttachmentPreview}
                      onContinueFromSelection={handleContinueFromSelection}
                      {...(canUseNotes ? { onAddToNotes: handleAddToNotes } : {})}
                      {...(user?.uid
                        ? {
                            onSaveToMemory: (content: string, role: "user" | "assistant") =>
                              setMemoryDraft({ content, role }),
                          }
                        : {})}
                      onAnnotateCodeLines={handleAnnotateCodeLines}
                      onSaveArtifact={handleSaveAssistantArtifact}
                      onSelectActionChip={handleSelectActionChip}
                      onGrillMeSelectOption={(option: GrillMeOption, payload: GrillMeQuestionPayload) => {
                        void handleSendMessage(
                          `/grill-me Q${payload.questionNumber}: ${option.label}`,
                          selectedModel,
                          selectedEffort,
                          undefined,
                          [],
                          "plan"
                        );
                      }}
                      onGrillMeSkipQuestion={(payload: GrillMeQuestionPayload) => {
                        void handleSendMessage(
                          `/grill-me Skip Q${payload.questionNumber}`,
                          selectedModel,
                          selectedEffort,
                          undefined,
                          [],
                          "plan"
                        );
                      }}
                      onGrillMeExplainTradeoff={(payload: GrillMeQuestionPayload) => {
                        void handleSendMessage(
                          `/grill-me Explain the trade-offs for Q${payload.questionNumber}`,
                          selectedModel,
                          selectedEffort,
                          undefined,
                          [],
                          "plan"
                        );
                      }}
                      onGrillMeProceedToPlan={(brief: GrillMeBriefPayload) => {
                        dismissGrillMeForSession();
                        setEnterPlanModeNonce((n) => n + 1);
                        void handleSendMessage(
                          `Create a step-by-step plan based on this locked Alignment Brief:\n\n${formatGrillMeBriefMarkdown(brief)}`,
                          selectedModel,
                          selectedEffort,
                          undefined,
                          [],
                          "plan"
                        );
                      }}
                      onGrillMeReopenDecision={(decision: GrillMeDecision) => {
                        setGrillMeDismissedSessions((prev) => {
                          if (!prev.has(currentGoalSessionKey)) return prev;
                          const next = new Set(prev);
                          next.delete(currentGoalSessionKey);
                          return next;
                        });
                        void handleSendMessage(
                          `/grill-me Re-open ${decision.id} (${decision.area}): currently "${decision.choice}". Ask me about this decision again with options.`,
                          selectedModel,
                          selectedEffort,
                          undefined,
                          [],
                          "plan"
                        );
                      }}
                      onGrillMeAskOneMore={() => {
                        void handleSendMessage(
                          "/grill-me Ask one more important edge-case question before we draft the plan.",
                          selectedModel,
                          selectedEffort,
                          undefined,
                          [],
                          "plan"
                        );
                      }}
                      onSaveLearnDraft={async (
                        target: LearnTarget,
                        draft: LearnDraftPayload,
                        ruleText: string
                      ) => {
                        if (!user?.uid) {
                          throw new Error("Sign in to save reusable guidance.");
                        }
                        if (target === "instructions") {
                          const current = await fetchChatPreferences(user.uid);
                          const existing = current.customInstructions.trim();
                          const next = existing ? `${existing}\n\n${ruleText}` : ruleText;
                          if (next.length > 4_000) {
                            throw new Error(
                              "Custom instructions limit (4,000 chars) exceeded. Shorten the rule or save as a skill."
                            );
                          }
                          await saveChatPreferences(next, user.uid);
                          return;
                        }
                        await createSkillFromJson(
                          {
                            name: toSkillSlug(draft.title),
                            description: (draft.summary || draft.title).slice(0, 200),
                            skillMd: formatLearnSkillMarkdown(draft, ruleText),
                            scope: "user",
                          },
                          user.uid
                        );
                      }}
                      onOpenLearnTarget={(target: LearnTarget) => {
                        if (target === "instructions") {
                          setIsCustomInstructionsOpen(true);
                        } else {
                          setIsSkillsModalOpen(true);
                        }
                      }}
                      onFocusComposer={() => setFocusComposerNonce((n) => n + 1)}
                      onSubmitQuestionAnswer={handleSubmitQuestionAnswer}
                      onSubmitPracticeAttempt={handleSubmitPracticeAttempt}
                      onRevealFlashcard={handleRevealFlashcard}
                      onRateFlashcard={handleRateFlashcard}
                      flashcardDeck={flashcardDeck}
                      onSubmitCodingCode={handleSubmitCodingCode}
                      onRevealCodingSolution={handleRevealCodingSolution}
                      onCodingGraded={handleCodingGraded}
                      activeCodingWorkspaceChallengeId={
                        visibleWorkspacePanel?.kind === "lab_dock" &&
                        visibleWorkspacePanel.mode === "coding"
                          ? visibleWorkspacePanel.targetId
                          : null
                      }
                      activeSqlWorkspaceChallengeId={
                        visibleWorkspacePanel?.kind === "lab_dock" &&
                        visibleWorkspacePanel.mode === "sql"
                          ? visibleWorkspacePanel.targetId
                          : null
                      }
                      activeFlashcardsDeckId={
                        visibleWorkspacePanel?.kind === "lab_dock" &&
                        visibleWorkspacePanel.mode === "flashcards"
                          ? visibleWorkspacePanel.targetId
                          : null
                      }
                      codingChallengeConversationKey={codingDraftConversationId}
                      codingChallengeDraftOwner={codingChallengeDraftOwner}
                      onSubmitDebugPatch={handleSubmitDebugPatch}
                      onRevealDebugFix={handleRevealDebugFix}
                      onDebugGraded={handleDebugGraded}
                      onSubmitSqlQuery={handleSubmitSqlQuery}
                      onRevealSqlQuery={handleRevealSqlQuery}
                      onSqlGraded={handleSqlGraded}
                      onOpenWorkspacePanel={handleOpenWorkspacePanel}
                      taskPlanPresentation={effectiveTaskPresentation}
                      isTaskPanelOpen={Boolean(sidePanelTasks && !sidePanelTasks.isArchived)}
                      onOpenTaskPanel={handleOpenTaskPanel}
                      onRoadmapNodeAction={handleRoadmapNodeAction}
                      onEditMessage={handleEditMessage}
                      userBranchMeta={userBranchMeta}
                      onSelectUserBranch={handleSelectUserBranch}
                      onRevertMessage={handleRevertMessage}
                      onRetryMessage={handleRetryMessage}
                      afterMessages={
                        isUnanswered && (
                          <UnansweredQuestion
                            model={selectedModel}
                            isKeyMissing={currentRun?.modelWithoutKey === selectedModel}
                            onAnswer={handleAnswerLastQuestion}
                            onOpenProviders={handleOpenProvidersTab}
                          />
                        )
                      }
                      onForkFromMessage={handleForkFromMessageCallback}
                      onRefinePromptFromMiss={handleRefinePromptFromMiss}
                      retryState={currentRun?.retry ?? null}
                      onStopRetry={handleStopRetry}
                      onSelectResponseVersion={handleSelectResponseVersion}
                      onMessageFeedback={handleMessageFeedback}
                      onOpenReviewPane={handleOpenReviewPane}
                      onOpenSourcesPane={handleOpenSourcesPane}
                      onApproveArtifact={handleApproveArtifact}
                      onRequestArtifactChanges={handleRequestArtifactChanges}
                      onRegenerateMessage={handleRegenerateMessage}
                      forkingMessageId={forkingMessageId}
                      findMatchedMessageIds={inThreadFindResult.matchedMessageIds}
                      activeFindMessageId={activeFindMessageId}
                      linkedDocument={activeLinkedDocument}
                      onOpenChapters={
                        activeLinkedDocument ? () => handleSelectView("chapters") : undefined
                      }
                      onOpenPageInChapters={
                        activeLinkedDocument && !isTemporaryChat
                          ? (pageNumber) => {
                              setActiveSourcesMessage(null);
                              setPendingChapterPage({ pageNumber, requestId: Date.now() });
                              handleSelectView("chapters");
                            }
                          : undefined
                      }
                    />
                  </DiagramPreviewContext.Provider>
                  {activeView === "chat" && currentMessages.length > 0 && (
                    <ConversationScrubber
                      messages={currentMessages}
                      containerRef={chatPreviewMainRef}
                      activeMessageId={activeMessageMarkerId}
                      onActiveMessageChange={setActiveMessageMarkerId}
                      onJumpToMessage={jumpToMessage}
                    />
                  )}
                  {[
                    {
                      id: "artifact",
                      message: artifactActionError,
                      onDismiss: () => setArtifactActionError(""),
                    },
                    {
                      id: "retry",
                      message: retryActionError,
                      onDismiss: () => setRetryActionError(""),
                    },
                    {
                      id: "fork",
                      message: forkActionError,
                      onDismiss: () => setForkActionError(""),
                    },
                    {
                      id: "export",
                      message: exportActionError,
                      onDismiss: clearExportActionError,
                    },
                    {
                      id: "save-warning",
                      message: saveMessageWarning,
                      onDismiss: () => {
                        if (currentRunKey) chatRunStore.clearSaveMessageWarning(currentRunKey);
                      },
                    },
                  ]
                    .filter((banner) => Boolean(banner.message))
                    .map((banner) => (
                      <div
                        key={banner.id}
                        role="alert"
                        className="mx-auto mb-3 flex w-[min(800px,calc(100%-2.5rem))] items-center justify-between gap-3 rounded-[10px] border-[0.5px] border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3.5 py-2 text-[12px] font-medium text-[var(--text-strong,#161616)] shadow-none"
                      >
                        <span className="min-w-0 flex-1">{banner.message}</span>
                        <button
                          type="button"
                          onClick={banner.onDismiss}
                          aria-label="Dismiss notification"
                          title="Dismiss"
                          className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak)]"
                        >
                          <X size={13} strokeWidth={1.9} aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  <div className="chat-preview-composer relative z-10 w-full min-w-0 shrink-0 animate-in fade-in duration-150 pt-3 pb-2 sm:pb-2.5 bg-gradient-to-t from-[var(--surface-base)] from-70% via-[var(--surface-base)]/95 to-transparent">
                    {activeConversationId && (
                      <ContextCompactionControls
                        temporary={isTemporaryChat}
                        status={checkpointStatus}
                        nearLimit={contextNearLimit}
                        canCompact={!isThinking && contextMessages.length >= 10}
                        compacting={isCompacting}
                        onCompact={() => void compactActiveConversation()}
                        onCancel={() => compactAbortControllerRef.current?.abort()}
                      />
                    )}
                    {showClientLimitNotice && (
                      <p className="mb-2 text-center text-xs text-neutral-500" role="status">
                        Up to 3 chats can run at once. Wait for one to finish or stop an active
                        chat.
                      </p>
                    )}
                    {thinkingProgress?.mode === "swarm" &&
                      !["completed", "failed", "cancelled"].includes(
                        thinkingProgress.swarm.phase
                      ) &&
                      thinkingProgress.swarm.agents.some((agent) => agent.status === "running") && (
                        <SubagentLifecycleDock
                          swarmId={thinkingProgress.swarm.swarmId}
                          agents={thinkingProgress.swarm.agents}
                          onSelectAgent={() => undefined}
                          onInspectAgent={handleInspectAgent}
                          onCancelAgent={handleCancelAgent}
                        />
                      )}
                    {clarificationRequest ? (
                      <div className="chat-composer-column w-full animate-in fade-in duration-150">
                        <ChatClarificationPanel
                          request={clarificationRequest}
                          onDismiss={handleDismissClarification}
                          onSubmit={handleSubmitClarification}
                        />
                      </div>
                    ) : activePermissionRequest ? (
                      <div className="chat-composer-column w-full animate-in fade-in duration-150">
                        <SessionPermissionDock
                          key={activePermissionRequest.id}
                          request={activePermissionRequest}
                          activeEffort={selectedEffort}
                          onDecision={(decision, formValues) =>
                            handlePermissionDecision(decision, undefined, formValues)
                          }
                        />
                      </div>
                    ) : (
                      <>
                        {(() => {
                          if (isThinking) return null;
                          const sessionKey = isTemporaryChat
                            ? "__temporary__"
                            : activeConversation?.id || "__temporary__";
                          const stack = revertStackBySession[sessionKey];
                          const canUndo = Boolean(stack && stack.undo.length > 0);
                          const canRedo = Boolean(stack && stack.redo.length > 0);
                          if (!canUndo && !canRedo) return null;
                          return (
                            <div className="chat-composer-column mb-2 flex items-center justify-start">
                              <div
                                data-testid="chat-revert-banner"
                                className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.09))] bg-[var(--surface-base,#ffffff)] py-1 pl-3 pr-1.5 text-[11.5px] leading-4 text-[var(--text-weak,#5c5c5c)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
                              >
                                <span className="truncate font-medium">
                                  {canUndo
                                    ? stack!.undo.length === 1
                                      ? "Reverted"
                                      : `Reverted (${stack!.undo.length})`
                                    : "Restored"}
                                </span>
                                <div className="flex shrink-0 items-center gap-1">
                                  {canUndo && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const top = stack!.undo[stack!.undo.length - 1];
                                        if (!top) return;
                                        setRevertStackBySession((prev) => ({
                                          ...prev,
                                          [sessionKey]: {
                                            undo: stack!.undo.slice(0, -1),
                                            redo: [
                                              ...stack!.redo,
                                              { messages: currentMessages, prompt: top.prompt },
                                            ],
                                          },
                                        }));
                                        if (isTemporaryChat) setTemporaryMessages(top.messages);
                                        else if (activeConversation) {
                                          setConversations((prev) =>
                                            prev.map((c) =>
                                              c.id === activeConversation.id
                                                ? { ...c, messages: top.messages }
                                                : c
                                            )
                                          );
                                        }
                                        setComposerDraftPrompt("");
                                        setComposerDraftNonce((n) => n + 1);
                                        pushToast("Turn restored", "success");
                                      }}
                                      className="inline-flex items-center gap-1 rounded-full border-0 bg-[var(--surface-inset,#f2f2f2)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:bg-neutral-200/80 transition-colors cursor-pointer"
                                    >
                                      <Undo2 size={11} strokeWidth={1.8} />
                                      <span>Unrevert</span>
                                    </button>
                                  )}
                                  {canRedo && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const top = stack!.redo[stack!.redo.length - 1];
                                        if (!top) return;
                                        setRevertStackBySession((prev) => ({
                                          ...prev,
                                          [sessionKey]: {
                                            undo: [
                                              ...stack!.undo,
                                              { messages: currentMessages, prompt: top.prompt },
                                            ],
                                            redo: stack!.redo.slice(0, -1),
                                          },
                                        }));
                                        if (isTemporaryChat) setTemporaryMessages(top.messages);
                                        else if (activeConversation) {
                                          setConversations((prev) =>
                                            prev.map((c) =>
                                              c.id === activeConversation.id
                                                ? { ...c, messages: top.messages }
                                                : c
                                            )
                                          );
                                        }
                                        setComposerDraftPrompt(top.prompt);
                                        setComposerDraftNonce((n) => n + 1);
                                      }}
                                      className="inline-flex items-center gap-1 rounded-full border-0 bg-[var(--surface-inset,#f2f2f2)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:bg-neutral-200/80 transition-colors cursor-pointer"
                                    >
                                      <Redo2 size={11} strokeWidth={1.8} />
                                      <span>Redo</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    aria-label="Dismiss revert history"
                                    onClick={() => {
                                      void commitPendingRevertToServer(sessionKey);
                                      setRevertStackBySession((prev) => {
                                        const next = { ...prev };
                                        delete next[sessionKey];
                                        return next;
                                      });
                                    }}
                                    className="flex h-5 w-5 items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted,#808080)] hover:bg-neutral-100 hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
                                  >
                                    <X size={11.5} />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })()}
                        {pendingPatchCount > 0 && !isReviewPaneOpen && (
                          <div
                            data-testid="pending-patches-banner"
                            className="chat-composer-column mb-2 flex w-full items-center justify-between gap-2 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.09))] bg-[var(--surface-raised,#fafafa)] px-3.5 py-1.5 text-[12px] text-[var(--text-strong,#161616)]"
                          >
                            <span className="truncate tabular-nums">
                              {pendingPatchCount}{" "}
                              {pendingPatchCount === 1
                                ? "implementer patch awaiting review"
                                : "implementer patches awaiting review"}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setReviewFocusMessageId(null);
                                setIsReviewPaneOpen(true);
                              }}
                              className="shrink-0 rounded-full border border-neutral-900 bg-neutral-900 px-3 py-0.5 text-[11px] font-medium text-white hover:bg-neutral-800 cursor-pointer"
                            >
                              Review patches
                            </button>
                          </div>
                        )}
                        {activeTeamPreset && (
                          <ActiveTeamPresetPill
                            preset={activeTeamPreset}
                            onClear={() => setActiveTeamPresetId(null)}
                          />
                        )}
                        <ChatInput
                          localModelConfig={localModelConfig}
                          onChangeLocalModelConfig={handleChangeLocalModelConfig}
                          draftScopeId={composerDraftScopeId}
                          initialText={composerDraftPrompt}
                          initialTextNonce={composerDraftNonce}
                          quotes={composerQuotes}
                          onRemoveQuote={(quoteId) =>
                            setComposerQuotes((prev) => prev.filter((item) => item.id !== quoteId))
                          }
                          onUpdateQuoteNote={(quoteId, note) =>
                            setComposerQuotes((prev) =>
                              prev.map((item) => (item.id === quoteId ? { ...item, note } : item))
                            )
                          }
                          isTemporaryChat={isTemporaryChat}
                          onSendMessage={(msg, m, eff, files) => {
                            const sessionKey = isTemporaryChat
                              ? "__temporary__"
                              : activeConversation?.id || "__temporary__";
                            if (revertStackBySession[sessionKey]?.undo.length) {
                              void commitPendingRevertToServer(sessionKey);
                            }
                            setRevertStackBySession((prev) => {
                              if (!prev[sessionKey]) return prev;
                              const next = { ...prev };
                              delete next[sessionKey];
                              return next;
                            });
                            const pendingQuotes = composerQuotes;
                            setComposerDraftPrompt("");
                            setComposerQuotes([]);
                            handleSendMessage(
                              msg,
                              m,
                              eff,
                              undefined,
                              files,
                              undefined,
                              undefined,
                              pendingQuotes
                            );
                          }}
                          teachingPracticeMetadata={composerModeMetadata.teachingPractice}
                          flashcardsMetadata={
                            composerModeMetadata.flashcards &&
                            (flashcardDeck ?? composerModeMetadata.flashcards)
                          }
                          codingMetadata={composerModeMetadata.coding}
                          activeGoal={activeGoal}
                          isDraftingGoal={isDraftingGoal}
                          goalNotice={goalNotice}
                          onEnterGoalDraft={() => setIsDraftingGoal(true)}
                          onCancelGoalDraft={() => setIsDraftingGoal(false)}
                          onGoalAction={handleGoalAction}
                          activeGrillMe={activeGrillMe}
                          focusComposerNonce={focusComposerNonce}
                          enterPlanModeNonce={enterPlanModeNonce}
                          onGrillMeDraftPlan={() => {
                            dismissGrillMeForSession();
                            setEnterPlanModeNonce((n) => n + 1);
                          }}
                          onGrillMeEnd={dismissGrillMeForSession}
                          onContinueGoal={() => {
                            if (!activeGoal) return;
                            const resumed: GoalState = {
                              ...activeGoal,
                              status: "active",
                              updatedAt: Date.now(),
                            };
                            pendingGoalBySessionRef.current[currentGoalSessionKey] = resumed;
                            setGoalOverridesBySession((prev) => ({
                              ...prev,
                              [currentGoalSessionKey]: resumed,
                            }));
                            void handleSendMessage(
                              "Continue working toward the active goal and verify the next step.",
                              selectedModel,
                              "High"
                            );
                          }}
                          debugMetadata={composerModeMetadata.debug}
                          teachbackMetadata={composerModeMetadata.teachback}
                          sqlMetadata={composerModeMetadata.sql}
                          notesMetadata={composerModeMetadata.notes}
                          drawMetadata={composerModeMetadata.draw}
                          onExitTeachingPracticeMode={handleExitTeachingPracticeMode}
                          onNextPracticeProblem={() =>
                            void handleSendMessage("Next problem", selectedModel, selectedEffort)
                          }
                          onExitFlashcardsMode={handleExitTeachingPracticeMode}
                          onExitCodingMode={handleExitTeachingPracticeMode}
                          onExitDebugMode={handleExitTeachingPracticeMode}
                          onExitTeachbackMode={handleExitTeachingPracticeMode}
                          onExitSqlMode={handleExitTeachingPracticeMode}
                          onExitNotesMode={handleExitTeachingPracticeMode}
                          onExitDrawMode={handleExitTeachingPracticeMode}
                          queuedMessages={queuedMessages}
                          onQueueMessage={handleQueueMessage}
                          onSendQueuedNow={handleSendQueuedNow}
                          onEditQueued={handleEditQueued}
                          onRemoveQueued={handleRemoveQueued}
                          isQueueFull={isQueueFull}
                          isDispatchPending={Boolean(currentRun?.pendingDispatch)}
                          activePlaceholder="Add follow-up…"
                          isThinking={isThinking}
                          isSendDisabled={isSendDisabled}
                          onStopThinking={stopGeneration}
                          placeholder={
                            isFlashcardsWorkspaceActive
                              ? "Ask Sara about this card…"
                              : isSqlWorkspaceActive
                                ? "Ask Sara about this query…"
                                : isCodingWorkspaceActive
                                  ? "Ask Sara about this problem…"
                                  : isTemporaryChat
                                    ? "Message Temporary Chat…"
                                    : "Ask anything, / for commands, @ for context..."
                          }
                          selectedModel={selectedModel}
                          onChangeModel={handleModelChange}
                          selectedEffort={selectedEffort}
                          onChangeEffort={setSelectedEffort}
                          swarmMode={swarmMode}
                          onChangeSwarmMode={handleChangeSwarmMode}
                          onOpenProjects={() => handleSelectView("projects")}
                          onOpenPlugins={() => handleSelectView("plugins")}
                          onOpenSkills={handleOpenSkillsTab}
                          onOpenBenchmarks={() => handleSelectView("benchmarks")}
                          onOpenProviders={handleOpenProvidersTab}
                          onOpenSkillsModal={() => setIsSkillsModalOpen(true)}
                          onOpenCustomInstructions={() => setIsCustomInstructionsOpen(true)}
                          promptGeniePrefs={promptGeniePrefs}
                          onOpenPromptGenieSettings={() => setIsPromptGenieSettingsOpen(true)}
                          onComparePromptOutputs={handleComparePromptOutputs}
                          pendingMissRefineRequest={pendingMissRefineRequest}
                          onOpenSchedulePrompt={handleOpenSchedulePrompt}
                          onOpenBtwSideQuestion={handleOpenBtwSideQuestion}
                          onNewChat={handleNewChat}
                          onToggleTemporaryChat={() => setIsTemporaryChat((prev) => !prev)}
                          onExportChat={
                            currentMessages.length > 0
                              ? () => handleExportActiveChat("markdown")
                              : undefined
                          }
                          onOpenFind={currentMessages.length > 0 ? openInThreadFind : undefined}
                          onCompactContext={(focus) => void compactActiveConversation(focus)}
                          canCompactContext={canCompactContext}
                          isCompactingContext={isCompacting}
                          compactDisabledReason={compactDisabledReason}
                          contextUsage={contextUsage}
                          sandboxPolicy={sandboxPolicy}
                          onChangeSandboxPolicy={handleChangeSandboxPolicy}
                          teamPresets={teamPresets}
                          activeTeamPresetId={activeTeamPresetId}
                          onSelectTeamPreset={setActiveTeamPresetId}
                          onOpenTeams={() => handleSelectView("teams")}
                          enabledSkills={enabledSkills}
                          toolsUserId={user?.uid}
                          toolsConversationId={activeConversationId || undefined}
                          onSkillsChange={setEnabledSkills}
                          onOpenCustomizeTab={handleOpenCustomizeTab}
                          projects={mentionProjects}
                          artifacts={mentionArtifacts}
                          agents={composerAgents}
                          onMessageAgent={handleMessageAgentByName}
                        />
                        {(() => {
                          const showContextMeter = Boolean(
                            contextUsage &&
                            contextUsage.limitTokens > 0 &&
                            contextUsage.usedTokens / contextUsage.limitTokens >= 0.6
                          );
                          if (currentMessages.length === 0 || !showContextMeter || !contextUsage) {
                            return null;
                          }
                          return (
                            <div
                              data-testid="chat-session-telemetry"
                              className="chat-composer-column mt-1.5 flex w-full items-center justify-between gap-2 px-1 font-mono text-[10.5px] text-[var(--text-muted,#808080)] select-none"
                            >
                              <span className="truncate tabular-nums">
                                {
                                  formatContextMeterSummary({
                                    usedTokens: contextUsage.usedTokens,
                                    limitTokens: contextUsage.limitTokens,
                                  }).formattedUsed
                                }{" "}
                                /{" "}
                                {
                                  formatContextMeterSummary({
                                    usedTokens: contextUsage.usedTokens,
                                    limitTokens: contextUsage.limitTokens,
                                  }).formattedLimit
                                }
                              </span>
                            </div>
                          );
                        })()}
                      </>
                    )}
                  </div>
                </div>
                {sidePanelTasks && (
                  <TaskPlanSidePanel
                    tasks={sidePanelTasks.tasks}
                    elapsedSeconds={sidePanelTasks.isArchived ? 0 : thinkingElapsedSeconds}
                    isArchived={sidePanelTasks.isArchived}
                    onMoveInline={sidePanelTasks.isArchived ? undefined : handleMoveTasksInline}
                    onClose={handleCloseTaskPanel}
                  />
                )}
                {activeSourcesMessage?.sources && activeSourcesMessage.sources.length > 0 && (
                  <SourcesPanel
                    sources={activeSourcesMessage.sources}
                    onClose={() => setActiveSourcesMessage(null)}
                    onOpenPageInChapters={
                      activeLinkedDocument && !isTemporaryChat
                        ? (pageNumber) => {
                            setActiveSourcesMessage(null);
                            setPendingChapterPage({ pageNumber, requestId: Date.now() });
                            handleSelectView("chapters");
                          }
                        : undefined
                    }
                  />
                )}
                {!isCodingWorkspaceActive && workspacePanelElement}
                {isReviewPaneOpen && (
                  <SessionReviewDrawer
                    items={conversationTurnDiffs}
                    patches={activeConversationPatches}
                    patchActionStates={activePatchActionStates}
                    focusMessageId={reviewFocusMessageId}
                    onClose={() => setIsReviewPaneOpen(false)}
                    onJumpToMessage={(messageId) => {
                      jumpToMessage(messageId, { transientHighlight: true });
                      setIsReviewPaneOpen(false);
                    }}
                    onLoadPatchDetail={handleLoadPatchDetail}
                    onApplyPatch={handleApplyPatch}
                    onRejectPatch={handleRejectPatch}
                    onVerifyPatch={handleVerifyPatch}
                    onRollbackPatch={handleRollbackPatch}
                    onCommentPatch={handleCommentPatch}
                    onRequestPatchRevision={handleRequestPatchRevision}
                  />
                )}
                {diagramPreview && (
                  <>
                    <div
                      role="separator"
                      aria-label="Resize diagram preview"
                      aria-orientation="vertical"
                      aria-valuemin={Math.round(getPreviewWidthBounds().min)}
                      aria-valuemax={Math.round(getPreviewWidthBounds().max)}
                      aria-valuenow={Math.round(diagramPreviewWidth ?? getDefaultPreviewWidth())}
                      tabIndex={0}
                      className="chat-diagram-preview-resizer group absolute inset-y-0 z-20 hidden w-3 cursor-col-resize touch-none items-center justify-center outline-none xl:flex"
                      onPointerDown={handlePreviewResizeStart}
                      onPointerMove={handlePreviewResizeMove}
                      onPointerUp={handlePreviewResizeEnd}
                      onPointerCancel={handlePreviewResizeEnd}
                      onKeyDown={(event) => {
                        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                        event.preventDefault();
                        const { min, max } = getPreviewWidthBounds();
                        const direction = event.key === "ArrowLeft" ? 1 : -1;
                        setDiagramPreviewWidth((current) =>
                          Math.max(
                            min,
                            Math.min(max, (current ?? getDefaultPreviewWidth()) + direction * 24)
                          )
                        );
                      }}
                    >
                      <span className="h-12 w-1 rounded-full bg-transparent transition-colors group-hover:bg-neutral-900/40 group-focus-visible:bg-neutral-900" />
                    </div>
                    <aside
                      aria-label="Diagram preview panel"
                      className={`chat-diagram-preview absolute inset-0 z-30 flex min-h-0 min-w-0 flex-col bg-[var(--surface-base,#ffffff)] border-l border-[var(--border-weak,rgba(0,0,0,0.08))] xl:relative xl:inset-auto xl:z-10 xl:h-full xl:min-w-0 xl:max-w-[min(68%,884px)] xl:shrink-0 ${
                        diagramPreviewFullscreen
                          ? "chat-diagram-preview-fullscreen"
                          : "animate-in slide-in-from-right-2 duration-200"
                      }`}
                    >
                      <header className="flex min-h-16 shrink-0 items-center gap-4 px-5 sm:px-6">
                        <div className="min-w-0 flex-1">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted,#808080)]">
                            Preview
                          </p>
                          <h2 className="mt-0.5 truncate font-serif text-[16px] font-normal tracking-tight text-[var(--text-strong,#161616)]">
                            {diagramPreview.title}
                          </h2>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setDiagramPreviewIsFit(false);
                              setDiagramPreviewZoom((zoom) =>
                                Math.max(0.25, +(zoom - 0.2).toFixed(1))
                              );
                            }}
                            aria-label="Zoom out"
                            className="grid size-8 place-items-center rounded-full text-[var(--text-muted,#808080)] transition hover:bg-[var(--surface-inset,#f5f5f5)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#a3a3a3)]"
                          >
                            <ZoomOut size={16} />
                          </button>
                          <span
                            className="w-10 text-center text-[11px] tabular-nums text-[var(--text-muted,#808080)]"
                            aria-live="polite"
                          >
                            {Math.round(diagramPreviewZoom * 100)}%
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setDiagramPreviewIsFit(false);
                              setDiagramPreviewZoom((zoom) =>
                                Math.min(2.5, +(zoom + 0.2).toFixed(1))
                              );
                            }}
                            aria-label="Zoom in"
                            className="grid size-8 place-items-center rounded-full text-[var(--text-muted,#808080)] transition hover:bg-[var(--surface-inset,#f5f5f5)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#a3a3a3)]"
                          >
                            <ZoomIn size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={fitPreviewToView}
                            aria-label="Fit diagram to preview"
                            title="Fit diagram"
                            className="grid size-8 place-items-center rounded-full text-[var(--text-muted,#808080)] transition hover:bg-[var(--surface-inset,#f5f5f5)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#a3a3a3)]"
                          >
                            <RotateCcw size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDiagramPreviewFullscreen((fullscreen) => !fullscreen)}
                            aria-label={
                              diagramPreviewFullscreen
                                ? "Exit fullscreen preview"
                                : "Expand preview fullscreen"
                            }
                            className="grid size-8 place-items-center rounded-full text-[var(--text-muted,#808080)] transition hover:bg-[var(--surface-inset,#f5f5f5)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#a3a3a3)]"
                          >
                            {diagramPreviewFullscreen ? (
                              <Minimize2 size={15} />
                            ) : (
                              <Maximize2 size={15} />
                            )}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={closeDiagramPreview}
                          aria-label="Close diagram preview"
                          className="grid size-9 shrink-0 place-items-center rounded-full text-[var(--text-muted,#808080)] transition hover:bg-[var(--surface-inset,#f5f5f5)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#a3a3a3)]"
                        >
                          <X size={17} />
                        </button>
                      </header>
                      <React.Suspense
                        fallback={
                          <div className="flex flex-1 items-center justify-center text-[13px] text-[var(--text-muted,#808080)]">
                            Loading diagram tools…
                          </div>
                        }
                      >
                        <LazyDiagramPreviewTools
                          key={diagramPreview.id}
                          preview={diagramPreview}
                          zoom={diagramPreviewZoom}
                          viewportRef={previewViewportRef}
                          contentRef={previewGraphicRef}
                          onCanvasPointerDown={(event) => {
                            if (diagramPreviewZoom <= 1 || event.button !== 0) return;
                            previewPanRef.current = {
                              ...pagePoint(event),
                              left: event.currentTarget.scrollLeft,
                              top: event.currentTarget.scrollTop,
                            };
                            event.currentTarget.setPointerCapture(event.pointerId);
                          }}
                          onCanvasPointerMove={(event) => {
                            const start = previewPanRef.current;
                            if (!start) return;
                            const { x, y } = pagePoint(event);
                            event.currentTarget.scrollLeft = start.left - (x - start.x);
                            event.currentTarget.scrollTop = start.top - (y - start.y);
                          }}
                          onCanvasPointerEnd={() => {
                            previewPanRef.current = null;
                          }}
                          onSourceChange={updateDiagramPreviewSource}
                        />
                      </React.Suspense>
                    </aside>
                  </>
                )}
              </div>
            </>
          )}
          {!isEmptyChat && openAgentEntries.length === 1 && !hasMultiAgentWorkspace && (
            <AgentInspectorDrawer
              swarm={openAgentEntries[0]!.swarm}
              agent={openAgentEntries[0]!.agent}
              onClose={() => handleCloseAgentInspector(openAgentEntries[0]!.agent.id)}
              // In the agents workspace the left column switches agents, so the panel drops its
              // own previous/next arrows, expand button and layout menu, and gives that room to
              // the agent's name.
              onSelectAgent={
                isAgentsWorkspaceOpen
                  ? undefined
                  : (agentId) =>
                      setInspectedSubagents([
                        {
                          runKey: currentRunKey,
                          swarmId: openAgentEntries[0]!.swarm.swarmId,
                          agentId,
                        },
                      ])
              }
              headerActions={
                isAgentsWorkspaceOpen ? undefined : (
                  <>
                    <button
                      type="button"
                      data-testid="agent-expand-full"
                      aria-label={`Open ${openAgentEntries[0]!.agent.name} full screen`}
                      title="Open full screen"
                      onClick={() => setAgentWorkspaceLayout("full")}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)] cursor-pointer sm:h-7 sm:w-7"
                    >
                      <Maximize2 size={14} strokeWidth={1.85} aria-hidden="true" />
                    </button>
                    <AgentWorkspaceLayoutMenu
                      layout={agentWorkspaceLayout}
                      onChangeLayout={setAgentWorkspaceLayout}
                    />
                  </>
                )
              }
              pendingPermission={localPermissionPrompt ? null : activePermissionRequest}
              onPermissionDecision={handlePermissionDecision}
              patchPreview={activeConversationPatches.find(
                (patch) => patch.subagentId === openAgentEntries[0]!.agent.id
              )}
              patchActionState={activePatchActionStates[openAgentEntries[0]!.agent.id]}
              onLoadPatchDetail={handleLoadPatchDetail}
              onApplyPatch={handleApplyPatch}
              onRejectPatch={handleRejectPatch}
              onVerifyPatch={handleVerifyPatch}
              onRollbackPatch={handleRollbackPatch}
              onCommentPatch={handleCommentPatch}
              onRequestPatchRevision={handleRequestPatchRevision}
              report={openAgentEntries[0]!.transcript.report}
              childFollowUps={openAgentEntries[0]!.transcript.followUps}
              toolEvents={openAgentEntries[0]!.persistedRun?.toolEvents}
              attempts={
                childAttemptsByKey[`${activeConversationId}:${openAgentEntries[0]!.agent.id}`]
              }
              onBranchAgent={handleBranchInspectedAgent}
              isBranching={
                branchingSubagentKey === `${activeConversationId}:${openAgentEntries[0]!.agent.id}`
              }
              openBranchesCount={
                activeConversationId
                  ? (sideBranchesByParent[activeConversationId]?.ids.length ?? 0)
                  : 0
              }
              onReturnToOpenBranches={() => setInspectedSubagents([])}
              pendingFollowUp={
                !isTemporaryChat &&
                sendingFollowUp?.key === `${activeConversationId}:${openAgentEntries[0]!.agent.id}`
                  ? sendingFollowUp.message
                  : null
              }
              followUpError={
                activeConversationId
                  ? (subagentFollowUpErrors[
                      `${activeConversationId}:${openAgentEntries[0]!.agent.id}`
                    ] ?? null)
                  : null
              }
              onMessageAgent={handleMessageInspectedAgent}
              onCancelAgent={handleCancelAgent}
              onResizeStart={handleAgentPreviewResizeStart}
              onResizeByKeyboard={handleAgentPreviewResizeByKeyboard}
              previewWidth={effectiveAgentPreviewWidth}
              previewMinWidth={agentPreviewBounds.min}
              previewMaxWidth={agentPreviewBounds.max}
            />
          )}
          {!isReviewPaneOpen &&
            openAgentEntries.length === 0 &&
            (currentRunKey || activeConversationId) &&
            sideBranchesByParent[currentRunKey || activeConversationId]?.activeId &&
            sideBranchesByParent[currentRunKey || activeConversationId]!.ids.length > 0 &&
            (() => {
              const parentId = (currentRunKey || activeConversationId)!;
              const entry = sideBranchesByParent[parentId]!;
              const sideBranches = entry.ids
                .map((id) => conversations.find((item) => item.id === id))
                .filter((item): item is ChatConversation => Boolean(item));
              if (sideBranches.length === 0) return null;
              const currentSide =
                sideBranches.find((item) => item.id === entry.activeId) ?? sideBranches[0]!;
              const sideRun = chatRunStore.getRun(currentSide.id);
              const closeSideIds = (idsToClose: string[]) => {
                const sideIdsToPrune = new Set(
                  idsToClose.filter((id) =>
                    conversations.some((item) => item.id === id && item.isSideQuestion)
                  )
                );
                for (const id of sideIdsToPrune) {
                  if (chatRunStore.getRun(id)?.status === "streaming") void handleStopRun(id);
                }
                if (sideIdsToPrune.size > 0) {
                  setConversations((prev) => prev.filter((item) => !sideIdsToPrune.has(item.id)));
                }
              };
              return (
                <BranchedChatSidePane
                  conversations={sideBranches}
                  activeConversationId={currentSide.id}
                  onResizeStart={handleAgentPreviewResizeStart}
                  onResizeByKeyboard={handleAgentPreviewResizeByKeyboard}
                  previewWidth={effectiveAgentPreviewWidth}
                  previewMinWidth={agentPreviewBounds.min}
                  previewMaxWidth={agentPreviewBounds.max}
                  onSelectConversation={(id) =>
                    setSideBranchesByParent((prev) => ({
                      ...prev,
                      [parentId]: { ...(prev[parentId] ?? { ids: [id] }), activeId: id },
                    }))
                  }
                  onCloseConversation={(id) => {
                    closeSideIds([id]);
                    setSideBranchesByParent((prev) => {
                      const cur = prev[parentId];
                      if (!cur) return prev;
                      const nextIds = cur.ids.filter((item) => item !== id);
                      const nextActive = cur.activeId === id ? (nextIds[0] ?? null) : cur.activeId;
                      return { ...prev, [parentId]: { ids: nextIds, activeId: nextActive } };
                    });
                  }}
                  onCloseAll={() => {
                    closeSideIds(entry.ids);
                    setSideBranchesByParent((prev) => ({
                      ...prev,
                      [parentId]: { ids: [], activeId: null },
                    }));
                  }}
                  onOpenInMain={(id) => {
                    const target = sideBranches.find((item) => item.id === id);
                    if (target?.isSideQuestion) {
                      setConversations((prev) =>
                        prev.map((item) =>
                          item.id === id ? { ...item, isSideQuestion: false } : item
                        )
                      );
                    }
                    setSideBranchesByParent((prev) => ({
                      ...prev,
                      [parentId]: { ids: [], activeId: null },
                    }));
                    setReturnParentSession({
                      childId: id,
                      parentId: conversations.some((item) => item.id === parentId)
                        ? parentId
                        : null,
                    });
                    setIsTemporaryChat(false);
                    setActiveConversationId(id);
                    if (target) {
                      setSelectedModel(getSelectableChatModel(target.model));
                    }
                  }}
                  onEditUserMessage={(text) => setBtwComposerPrefill({ text, nonce: Date.now() })}
                  composer={
                    <ChatInput
                      draftScopeId={currentSide.id}
                      isTemporaryChat={false}
                      initialText={btwComposerPrefill?.text}
                      initialTextNonce={btwComposerPrefill?.nonce}
                      onSendMessage={(msg, modelId, eff, files) => {
                        const resolvedSideLink = resolveConversationSideLink(
                          currentSide,
                          sideLinksById
                        );
                        const isSideThread =
                          Boolean(currentSide.isSideQuestion) || Boolean(resolvedSideLink);
                        void chatRunStore.executeRun({
                          dispatchRunKey: currentSide.id,
                          text: msg,
                          model: modelId,
                          effort: eff,
                          attachments: files,
                          swarmMode: isSideThread ? "off" : swarmMode,
                          ...(isSideThread ? { sideQuestion: true } : {}),
                          ...(resolvedSideLink
                            ? { sideParentConversationId: resolvedSideLink.sideParentId }
                            : {}),
                          ...(activeTeamPresetId && !isSideThread
                            ? { teamPresetId: activeTeamPresetId }
                            : {}),
                          sandboxPolicy,
                          activeConversation: currentSide,
                          activeConversationId: currentSide.id,
                          conversations,
                          docTitle,
                          enabledSkills,
                          isTemporaryChat: false,
                          temporaryMessages: [],
                          temporaryRunKey: "",
                          user: user?.uid ? { uid: user.uid } : null,
                          chapters,
                        });
                      }}
                      isThinking={sideRun?.status === "streaming"}
                      onStopThinking={() => void handleStopRun(currentSide.id)}
                      placeholder={
                        currentSide.isSideQuestion
                          ? "Ask a quick follow-up (read-only)..."
                          : (branchComposerNotice ??
                            "Ask anything, / for commands, @ for context...")
                      }
                      selectedModel={selectedModel}
                      onChangeModel={handleModelChange}
                      selectedEffort={selectedEffort}
                      onChangeEffort={setSelectedEffort}
                      swarmMode={swarmMode}
                      onChangeSwarmMode={handleChangeSwarmMode}
                      onOpenProjects={() => handleSelectView("projects")}
                      onOpenPlugins={() => handleSelectView("plugins")}
                      onOpenSkills={handleOpenSkillsTab}
                      onOpenBenchmarks={() => handleSelectView("benchmarks")}
                      onOpenProviders={handleOpenProvidersTab}
                      onOpenSkillsModal={() => setIsSkillsModalOpen(true)}
                      onOpenCustomInstructions={() => setIsCustomInstructionsOpen(true)}
                      promptGeniePrefs={promptGeniePrefs}
                      onOpenPromptGenieSettings={() => setIsPromptGenieSettingsOpen(true)}
                      onOpenSchedulePrompt={handleOpenSchedulePrompt}
                      onNewChat={handleNewChat}
                      sandboxPolicy={sandboxPolicy}
                      onChangeSandboxPolicy={handleChangeSandboxPolicy}
                      teamPresets={teamPresets}
                      activeTeamPresetId={activeTeamPresetId}
                      onSelectTeamPreset={setActiveTeamPresetId}
                      onOpenTeams={() => handleSelectView("teams")}
                      enabledSkills={enabledSkills}
                      toolsUserId={user?.uid}
                      toolsConversationId={activeConversationId || undefined}
                      onSkillsChange={setEnabledSkills}
                      onOpenCustomizeTab={handleOpenCustomizeTab}
                      projects={mentionProjects}
                      artifacts={mentionArtifacts}
                    />
                  }
                />
              );
            })()}
          {!isEmptyChat && openAgentEntries.length > 0 && hasMultiAgentWorkspace && (
            <section
              aria-label="Subagent workspace"
              data-testid="agent-workspace-grid"
              data-agent-view={agentWorkspaceLayout === "full" ? "full" : "grid"}
              className={`agent-preview-pane fixed inset-0 z-[70] flex h-[100dvh] w-full min-h-0 flex-col border-l-0 bg-[var(--surface-base,#ffffff)] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-[var(--text-strong,#161616)] xl:h-auto xl:border-l xl:border-[var(--border-weak,rgba(0,0,0,0.08))] xl:pt-0 xl:pb-0 ${
                agentWorkspaceLayout === "full" ? "is-full-workspace" : ""
              }`}
            >
              {agentWorkspaceLayout !== "full" && (
                <div
                  role="separator"
                  aria-label="Resize subagent preview"
                  aria-orientation="vertical"
                  aria-valuemin={agentPreviewBounds.min}
                  aria-valuemax={agentPreviewBounds.max}
                  aria-valuenow={effectiveAgentPreviewWidth}
                  tabIndex={0}
                  onPointerDown={handleAgentPreviewResizeStart}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowLeft") {
                      event.preventDefault();
                      handleAgentPreviewResizeByKeyboard(24);
                    } else if (event.key === "ArrowRight") {
                      event.preventDefault();
                      handleAgentPreviewResizeByKeyboard(-24);
                    }
                  }}
                  className="agent-preview-resizer absolute inset-y-0 left-0 z-10 w-2 cursor-col-resize touch-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-neutral-400"
                />
              )}
              {agentWorkspaceLayout === "full" ? (
                <AgentFocusHeader
                  parentTitle={activeConversation?.title?.trim() || "Chat"}
                  agents={openAgentEntries[0]!.swarm.agents}
                  activeAgentIds={openAgentEntries.map((entry) => entry.agent.id)}
                  onBack={() => setAgentWorkspaceLayout("auto")}
                  onSelectAgent={(agentId) =>
                    setInspectedSubagents([
                      {
                        runKey: currentRunKey,
                        swarmId: openAgentEntries[0]!.swarm.swarmId,
                        agentId,
                      },
                    ])
                  }
                  actions={
                    <>
                      <AgentWorkspaceLayoutMenu
                        layout={agentWorkspaceLayout}
                        onChangeLayout={setAgentWorkspaceLayout}
                      />
                      <button
                        type="button"
                        data-testid="agent-focus-close"
                        aria-label="Close agent view"
                        title="Close agent view"
                        onClick={() => handleCloseAgentInspector()}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#7698fd)] cursor-pointer sm:h-7 sm:w-7"
                      >
                        <X size={15} strokeWidth={1.85} aria-hidden="true" />
                      </button>
                    </>
                  }
                />
              ) : (
                <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-neutral-100 bg-white px-4 sm:px-5">
                  <div className="flex min-w-0 items-center gap-2 text-[12px] font-medium text-neutral-600 tabular-nums">
                    <span>
                      {openAgentEntries.length}{" "}
                      {openAgentEntries.length === 1 ? "subagent" : "subagents"}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <AgentWorkspaceLayoutMenu
                      layout={agentWorkspaceLayout}
                      onChangeLayout={setAgentWorkspaceLayout}
                    />
                    <button
                      type="button"
                      onClick={() => handleCloseAgentInspector()}
                      className="rounded-md border-0 bg-transparent px-2 py-1 text-[11.5px] font-medium text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                    >
                      Close all
                    </button>
                  </div>
                </div>
              )}
              {agentWorkspaceLayout === "dag" && openAgentEntries[0]?.swarm ? (
                <div className="min-h-0 flex-1 overflow-hidden">
                  <AgentHandoffDagView
                    swarm={openAgentEntries[0].swarm}
                    activeAgentIds={openAgentEntries.map((entry) => entry.agent.id)}
                    onSelectAgent={(agentId) => {
                      setAgentWorkspaceLayout("auto");
                      handleInspectAgent(openAgentEntries[0]!.swarm.swarmId, agentId);
                    }}
                  />
                </div>
              ) : (
                <div
                  className={`grid min-h-0 flex-1 gap-px bg-neutral-200 ${
                    workspaceGridSpec.scrollableRows ? "overflow-y-auto" : "overflow-hidden"
                  } ${workspaceGridSpec.scrollableColumns ? "overflow-x-auto" : ""}`}
                  style={{
                    gridTemplateColumns: workspaceGridSpec.scrollableColumns
                      ? undefined
                      : `repeat(${workspaceGridSpec.columns}, minmax(0, 1fr))`,
                    gridAutoFlow: workspaceGridSpec.scrollableColumns ? "column" : "row",
                    gridAutoColumns: workspaceGridSpec.scrollableColumns
                      ? "minmax(300px, 1fr)"
                      : undefined,
                    gridAutoRows: workspaceGridSpec.scrollableRows
                      ? "minmax(300px, 1fr)"
                      : "minmax(0, 1fr)",
                  }}
                >
                  {openAgentEntries.map((entry, index) => (
                    <div
                      key={`${entry.swarm.swarmId}:${entry.agent.id}`}
                      className="min-h-0 min-w-0 bg-[var(--surface-base,#ffffff)]"
                      style={
                        workspaceGridSpec.heroLeftTriple && index === 0
                          ? { gridRow: "span 2 / span 2" }
                          : undefined
                      }
                    >
                      <AgentInspectorDrawer
                        embedded
                        variant={isSingleAgentFocus ? "focus" : "panel"}
                        swarm={entry.swarm}
                        agent={entry.agent}
                        pendingPermission={localPermissionPrompt ? null : activePermissionRequest}
                        onPermissionDecision={handlePermissionDecision}
                        onClose={() =>
                          isSingleAgentFocus
                            ? setAgentWorkspaceLayout("auto")
                            : handleCloseAgentInspector(entry.agent.id)
                        }
                        patchPreview={activeConversationPatches.find(
                          (patch) => patch.subagentId === entry.agent.id
                        )}
                        patchActionState={activePatchActionStates[entry.agent.id]}
                        onLoadPatchDetail={handleLoadPatchDetail}
                        onApplyPatch={handleApplyPatch}
                        onRejectPatch={handleRejectPatch}
                        onVerifyPatch={handleVerifyPatch}
                        onRollbackPatch={handleRollbackPatch}
                        onCommentPatch={handleCommentPatch}
                        onRequestPatchRevision={handleRequestPatchRevision}
                        report={entry.transcript.report}
                        childFollowUps={entry.transcript.followUps}
                        toolEvents={entry.persistedRun?.toolEvents}
                        attempts={childAttemptsByKey[`${activeConversationId}:${entry.agent.id}`]}
                        onBranchAgent={handleBranchInspectedAgent}
                        isBranching={
                          branchingSubagentKey === `${activeConversationId}:${entry.agent.id}`
                        }
                        pendingFollowUp={
                          !isTemporaryChat &&
                          sendingFollowUp?.key === `${activeConversationId}:${entry.agent.id}`
                            ? sendingFollowUp.message
                            : null
                        }
                        followUpError={
                          activeConversationId
                            ? (subagentFollowUpErrors[
                                `${activeConversationId}:${entry.agent.id}`
                              ] ?? null)
                            : null
                        }
                        onMessageAgent={handleMessageInspectedAgent}
                        onCancelAgent={handleCancelAgent}
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </main>
      ) : null}

      <ChatWindowModals
        isSkillsModalOpen={isSkillsModalOpen}
        onCloseSkillsModal={() => setIsSkillsModalOpen(false)}
        activeConversationId={activeConversationId}
        userId={user?.uid}
        enabledSkills={enabledSkills}
        onSkillsChange={setEnabledSkills}
        isCustomInstructionsOpen={isCustomInstructionsOpen}
        onCloseCustomInstructions={() => setIsCustomInstructionsOpen(false)}
        isPromptGenieSettingsOpen={isPromptGenieSettingsOpen}
        onClosePromptGenieSettings={() => setIsPromptGenieSettingsOpen(false)}
        promptGeniePrefs={promptGeniePrefs}
        onSavePromptGeniePrefs={handleSavePromptGeniePrefs}
        scheduleModalOpen={scheduleModalOpen}
        onCloseScheduleModal={() => setScheduleModalOpen(false)}
        scheduleInitialPrompt={scheduleInitialPrompt}
        selectedModel={selectedModel}
        onOpenScheduledTab={() => handleSelectView("scheduled")}
        isWelcomeIntroOpen={isWelcomeIntroOpen && activeView === "chat"}
        onCloseWelcomeIntro={handleCloseWelcomeIntro}
        isQuickSwitcherOpen={isQuickSwitcherOpen}
        onCloseQuickSwitcher={() => setIsQuickSwitcherOpen(false)}
        conversations={conversationsWithRunStatus}
        quickSwitcherActiveId={isTemporaryChat ? "" : activeConversationId}
        onSelectQuickSwitcherConversation={(id) => {
          setIsTemporaryChat(false);
          chatRunStore.clearUnread(id);
          setActiveConversationId(id);
          handleSelectView("chat");
        }}
        onQuickSwitcherNewChat={() => {
          setIsTemporaryChat(false);
          handleSelectView("chat");
          void handleNewChat();
        }}
        onQuickSwitcherToggleSidebar={() => setIsSidebarOpen((v) => !v)}
        isShortcutsOpen={isShortcutsOpen}
        onCloseShortcuts={() => setIsShortcutsOpen(false)}
      />

      <DueFlashcardsModal
        isOpen={isDueFlashcardsOpen}
        userId={currentUserId}
        due={dueFlashcards}
        onClose={() => setIsDueFlashcardsOpen(false)}
        onOpenSourcePage={
          activeLinkedDocument && !isTemporaryChat
            ? (pageNumber, documentHash) => {
                if (
                  !documentHash ||
                  normalizeChapterDocumentId(documentHash) ===
                    normalizeChapterDocumentId(activeLinkedDocument.documentId)
                ) {
                  setPendingChapterPage({ pageNumber, requestId: Date.now() });
                  handleSelectView("chapters");
                }
              }
            : undefined
        }
      />

      <SaveToMemoryModal
        isOpen={Boolean(memoryDraft)}
        initialContent={memoryDraft?.content ?? ""}
        sourceRole={memoryDraft?.role ?? "assistant"}
        userId={user?.uid}
        onClose={() => setMemoryDraft(null)}
        onSaved={() => pushToast("Saved to Persistent Memory", "success")}
      />

      <ChatToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
};
