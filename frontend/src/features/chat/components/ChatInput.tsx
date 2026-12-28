import React, {
  useState,
  useReducer,
  useRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useId,
  useCallback,
} from "react";
import { createPortal } from "react-dom";
import {
  Plus,
  ChevronDown,
  Square,
  ArrowUp,
  Check,
  LoaderCircle,
  Paperclip,
  Boxes,
  Plug,
  ChevronRight,
  Mic,
  X,
  BookOpenText,
  Bug,
  Puzzle,
  CornerDownRight,
  Trash2,
  MoreHorizontal,
  Lock,
  Route,
  Minimize2,
  Users,
  Timer,
  ListChecks,
  MessageSquareQuote,
  Layers,
  ArrowLeft,
  ArrowRight,
  Code2,
  FileCheck2,
  Globe,
  GraduationCap,
  Zap,
  MessageSquareText,
  Target,
} from "lucide-react";
import type { SandboxPolicyMode } from "../state/permissionGate";
import {
  CURATED_MODEL_IDS,
  getModelMeta,
  isProviderRetired,
  modelSupportsInput,
  PROVIDER_CATALOG,
  PROVIDER_IDS,
  type PromptGenieClarificationChip,
  type PromptGenieMissFeedback,
  type PromptGeniePreferences,
  type CodingChallengeMetadata,
  type DebugLabMetadata,
  type DrawingPadMetadata,
  type PromptGeniePresetId,
  type FlashcardsMetadata,
  type ProviderId,
  type SessionNotesMetadata,
  type SqlLabMetadata,
  type TeachbackMetadata,
  type TeachingPracticeMetadata,
  type TeamPreset,
} from "@charan-interiors/contracts";
import {
  confirmUnredactedImages,
  getProviderChatRequestConfig,
  shouldCheckAccountBeforeSendingImages,
  syncPiiRedactionFromAccount,
  useModelCatalog,
  useProviderKeys,
} from "../../customize/publicApi";
import { PromptGenieControl, resolvePromptGeniePresetLabel } from "./PromptGenieControl";
import { PromptGenieReviewBanner } from "./PromptGenieReviewBanner";
import { PreSendCostPill } from "./PreSendCostPill";
import type { LocalModelConfig } from "../state/localModelStorage";
import {
  createInitialPromptGenieState,
  getOriginalPromptDraft,
  hasActivePromptGenieReview,
  loadLocalPromptGeniePreferences,
  promptGenieReducer,
} from "../state/promptGenieState";
import {
  buildPromptGenieComposerContext,
  isAbortError,
  upgradePromptWithGenieApi,
} from "../services/promptGenieApi";
import {
  analyzeDraftPrompt,
  applyDraftLintQuickFix,
  type DraftLintQuickFix,
} from "../state/promptGenieLint";
import { extractLockedSegments, wrapSelectionWithLock } from "../state/promptGenieLock";
import {
  recordPromptGenieRevertSignal,
  recordPromptGenieSubmitSignal,
} from "../state/promptGenieTasteStorage";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { useSpeechInput } from "../../../app/hooks/useSpeechInput";
import {
  readChatAttachments,
  revokeChatAttachmentPreviewUrls,
  type ChatAttachmentFile,
} from "../../../app/files/chatAttachments";
import { pageRect, pageSize } from "../../../app/theme/pageZoom";
import type { AiModelId, AiModelOption, ChatQuote, EffortLevel, SwarmMode } from "./chatTypes";
import { ImageLightboxModal } from "./ImageLightboxModal";
import { ComposerAttachments } from "./ComposerAttachments";
import {
  buildMentionItems,
  buildSlashCommands,
  detectComposerTrigger,
  filterMentionItems,
  filterSlashCommands,
  replaceTriggerToken,
  readAgentMessage,
  type ComposerAgent,
  type ComposerMentionItem,
  type ComposerSlashCommand,
} from "./composerAutocomplete";
import { ComposerAutocompleteMenu } from "./ComposerAutocompleteMenu";
import { parseGoalCommand, type GoalCommand, type GoalState } from "@charan-interiors/contracts";
import { TeachingPracticeModePill } from "./TeachingPracticeModePill";
import { GoalStatusBar } from "./GoalStatusBar";
import { GrillMeStatusBar } from "./grillMe/GrillMeStatusBar";
import { shouldShowNextPracticeProblemMorph } from "../state/teachingPracticeMessage";
import {
  SLASH_DIRECTIVE_IDS,
  buildSlashDirectivePrompt,
  parseDirectSubmitSlashCommand,
  type SlashDirectiveId,
  type SlashDirectiveSideEffects,
} from "./slashCommandDirectives";
import {
  describeModelCapabilities,
  isCatalogModelFree,
  ModelCatalogModal,
  ModelFilterDropdown,
  ProviderFilterDropdown,
  stripFreeSuffix,
  type ProviderFilter,
  type ProviderFilterOption,
} from "./ModelCatalogModal";
import { readComposerDraft, saveComposerDraft } from "../state/composerDrafts";
import { formatContextMeterSummary } from "../state/contextCompaction";
import {
  canNavigateHistoryOnKey,
  loadPromptHistory,
  navigatePromptHistory,
  prependPromptHistory,
  savePromptHistory,
} from "../state/promptHistory";
import { formatQuoteLocationLabel } from "../state/chatQuotes";
import type { ArtifactItem } from "../../artifacts";
import type { ProjectItem } from "../../projects";
import type { SkillItem } from "../../skills";
import { ComposerToolMenus, type ComposerToolCategory } from "./ComposerToolMenus";

const ProjectsIcon: React.FC<{ size?: number; className?: string }> = ({
  size = 15,
  className = "text-neutral-500 group-hover:text-neutral-900 shrink-0",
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
    <path d="M5 4h14" />
    <path d="M5 8h14" />
    <path d="M4 12h16l-1 7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2l-1-7Z" />
  </svg>
);

export interface ChatInputContextUsage {
  usedTokens: number;
  limitTokens: number;
  messageCount: number;
  hasCheckpoint: boolean;
  canCompact: boolean;
  isCompacting: boolean;
  disabledReason?: string;
  onCompact: () => void;
  onCancelCompact?: () => void;
}

interface ChatInputProps {
  onSendMessage: (
    message: string,
    model: AiModelId,
    effort?: EffortLevel,
    attachments?: ChatAttachmentFile[]
  ) => void | boolean;
  isThinking: boolean;
  isSendDisabled?: boolean;
  onStopThinking?: () => void;
  queuedMessages?: readonly { id: string; text: string; attachments?: readonly unknown[] }[];
  onQueueMessage?: (
    message: string,
    model: AiModelId,
    effort?: EffortLevel,
    attachments?: ChatAttachmentFile[]
  ) => void | boolean;
  onSendQueuedNow?: (id: string) => void;
  onEditQueued?: (id: string) => void;
  onRemoveQueued?: (id: string) => void;
  isQueueFull?: boolean;
  isDispatchPending?: boolean;
  activePlaceholder?: string;
  placeholder?: string;
  selectedModel: AiModelId;
  onChangeModel: (model: AiModelId) => void;
  selectedEffort?: EffortLevel;
  onChangeEffort?: (effort: EffortLevel) => void;
  swarmMode?: SwarmMode;
  onChangeSwarmMode?: (mode: SwarmMode) => void;
  onOpenProjects?: () => void;
  onOpenPlugins?: () => void;
  onOpenSkills?: () => void;
  onOpenBenchmarks?: () => void;
  onOpenProviders?: () => void;
  initialText?: string;
  initialTextNonce?: number;
  chapterContextLabel?: string;
  stableFrame?: boolean;
  landingMode?: boolean;
  isTemporaryChat?: boolean;
  draftScopeId?: string;
  onOpenSkillsModal?: () => void;
  onNewChat?: () => void;
  onToggleTemporaryChat?: () => void;
  onExportChat?: () => void;
  onOpenFind?: () => void;
  onOpenCustomInstructions?: () => void;
  onOpenSchedulePrompt?: (initialPrompt: string) => void;
  onOpenBtwSideQuestion?: (initialQuestion?: string) => void;
  onCompactContext?: (focus?: string) => void;
  canCompactContext?: boolean;
  isCompactingContext?: boolean;
  compactDisabledReason?: string;
  contextUsage?: ChatInputContextUsage;
  enabledSkills?: readonly SkillItem[];
  /** Signed-in user and chat the + menu's Skills, Plugins and Connectors rows act on. */
  toolsUserId?: string | undefined;
  toolsConversationId?: string | undefined;
  onSkillsChange?: ((skills: SkillItem[]) => void) | undefined;
  onOpenCustomizeTab?: ((category: ComposerToolCategory) => void) | undefined;
  projects?: readonly ProjectItem[];
  artifacts?: readonly ArtifactItem[];
  /** The agents of this chat, newest first. */
  agents?: readonly ComposerAgent[];
  /** Sends a message to one of them. Returns false when it can't take one right now. */
  onMessageAgent?: (agentId: string, prompt: string) => boolean;
  quotes?: readonly ChatQuote[];
  onRemoveQuote?: (quoteId: string) => void;
  onUpdateQuoteNote?: (quoteId: string, note: string) => void;
  sandboxPolicy?: SandboxPolicyMode;
  onChangeSandboxPolicy?: (policy: SandboxPolicyMode) => void;
  teamPresets?: readonly TeamPreset[];
  activeTeamPresetId?: string | null;
  onSelectTeamPreset?: (presetId: string | null) => void;
  onOpenTeams?: () => void;
  promptGeniePrefs?: PromptGeniePreferences;
  onOpenPromptGenieSettings?: () => void;
  onComparePromptOutputs?: (payload: {
    originalPrompt: string;
    upgradedPrompt: string;
    model: AiModelId;
    effort: EffortLevel;
    attachments: ChatAttachmentFile[];
    swarmMode: SwarmMode;
    sandboxPolicy?: SandboxPolicyMode;
  }) => void;
  pendingMissRefineRequest?: {
    id: number;
    prompt: string;
    missFeedback: PromptGenieMissFeedback;
  } | null;
  teachingPracticeMetadata?: TeachingPracticeMetadata | undefined;
  flashcardsMetadata?: FlashcardsMetadata | undefined;
  codingMetadata?: CodingChallengeMetadata | undefined;
  activeGoal?: GoalState | null | undefined;
  isDraftingGoal?: boolean | undefined;
  goalNotice?: string | null | undefined;
  onEnterGoalDraft?: (() => void) | undefined;
  onCancelGoalDraft?: (() => void) | undefined;
  onGoalAction?: ((command: GoalCommand) => void) | undefined;
  onContinueGoal?: (() => void) | undefined;
  activeGrillMe?:
    | {
        topic: string;
        decidedCount: number;
        currentQuestion?: number | undefined;
        estimatedTotal?: number | undefined;
        isComplete?: boolean | undefined;
      }
    | null
    | undefined;
  onGrillMeDraftPlan?: (() => void) | undefined;
  onGrillMeEnd?: (() => void) | undefined;
  focusComposerNonce?: number | undefined;
  enterPlanModeNonce?: number | undefined;
  debugMetadata?: DebugLabMetadata | undefined;
  teachbackMetadata?: TeachbackMetadata | undefined;
  sqlMetadata?: SqlLabMetadata | undefined;
  notesMetadata?: SessionNotesMetadata | undefined;
  drawMetadata?: DrawingPadMetadata | undefined;
  onExitTeachingPracticeMode?: (() => void) | undefined;
  /** /practice after a conclusion: request the next problem. */
  onNextPracticeProblem?: (() => void) | undefined;
  onExitFlashcardsMode?: (() => void) | undefined;
  onExitCodingMode?: (() => void) | undefined;
  onExitDebugMode?: (() => void) | undefined;
  onExitTeachbackMode?: (() => void) | undefined;
  onExitSqlMode?: (() => void) | undefined;
  onExitNotesMode?: (() => void) | undefined;
  onExitDrawMode?: (() => void) | undefined;
  onSelectTeachingPracticeMode?:
    | ((
        mode:
          | "teaching"
          | "practice"
          | "diagnose"
          | "flashcards"
          | "coding"
          | "debug"
          | "teachback"
          | "sql"
          | "notes"
          | "draw"
      ) => void)
    | undefined;
  localModelConfig?: LocalModelConfig | undefined;
  onChangeLocalModelConfig?: ((next: LocalModelConfig) => void) | undefined;
}

interface EffortOption {
  level: EffortLevel;
  badge?: string;
  isWarning?: boolean;
}

interface ModelHoverCardState {
  model: AiModelOption;
  left: number;
  top: number;
}

const EFFORT_OPTIONS: EffortOption[] = [
  { level: "Low" },
  { level: "Medium", badge: "Recommended" },
  { level: "High" },
  { level: "Extra", badge: "XHigh" },
  { level: "Max", badge: "5× or more usage", isWarning: true },
];
const GOOGLE_EFFORT_OPTIONS = EFFORT_OPTIONS.filter(
  (option) => option.level !== "Extra" && option.level !== "Max"
);
const COMPACT_REASONING_OPTIONS = EFFORT_OPTIONS.filter((option) =>
  ["Low", "High", "Max"].includes(option.level)
);
const XAI_EFFORT_OPTIONS = EFFORT_OPTIONS.filter((option) => option.level !== "Max");

const CODING_COMPOSER_LANGUAGES = [
  { id: "python", label: "Python", match: /\b(?:python3?|py)\b/i },
  { id: "cpp", label: "C++", match: /(?:^|\s)(?:c\+\+|cpp)(?=$|\s|[,.;:!?])/i },
  {
    id: "c",
    label: "C",
    match: /(?:^|\s)(?:in|using|language[:\s]+)\s*c(?=$|\s|[,.;:!?])/i,
  },
  { id: "java", label: "Java", match: /\bjava\b/i },
  { id: "javascript", label: "JavaScript", match: /\b(?:javascript|js)\b/i },
  { id: "typescript", label: "TypeScript", match: /\b(?:typescript|ts)\b/i },
] as const;

type CodingComposerLanguageId = (typeof CODING_COMPOSER_LANGUAGES)[number]["id"];
const CODING_PREFERRED_LANG_STORAGE_KEY = "sara_coding_preferred_lang";
const CODING_DRAFT_PATTERN = /^\/coding(?:\s|$)/i;

function isCodingComposerLanguageId(value: string | null): value is CodingComposerLanguageId {
  return CODING_COMPOSER_LANGUAGES.some((opt) => opt.id === value);
}

function loadPreferredCodingLanguage(): CodingComposerLanguageId | null {
  try {
    const stored = window.localStorage.getItem(CODING_PREFERRED_LANG_STORAGE_KEY);
    return isCodingComposerLanguageId(stored) ? stored : null;
  } catch {
    return null;
  }
}

function savePreferredCodingLanguage(lang: CodingComposerLanguageId): void {
  try {
    window.localStorage.setItem(CODING_PREFERRED_LANG_STORAGE_KEY, lang);
  } catch {
    // Ignore storage quota or restricted context errors.
  }
}

function appendCodingLanguageIfMissing(draft: string, langId: CodingComposerLanguageId): string {
  const trimmed = draft.trim();
  if (!CODING_DRAFT_PATTERN.test(trimmed)) return trimmed;
  const remainder = trimmed.replace(/^\/coding\b\s*/i, "");
  if (CODING_COMPOSER_LANGUAGES.some((opt) => opt.match.test(remainder))) {
    return trimmed;
  }
  const chosen = CODING_COMPOSER_LANGUAGES.find((opt) => opt.id === langId);
  if (!chosen) return trimmed;
  return remainder ? `/coding ${remainder} in ${chosen.label}` : `/coding in ${chosen.label}`;
}
const QWEN_EFFORT_OPTIONS = EFFORT_OPTIONS.filter((option) =>
  ["Low", "Medium", "High"].includes(option.level)
);
const OPENROUTER_REASONING_OPTIONS = EFFORT_OPTIONS.filter((option) =>
  ["Low", "Medium", "High"].includes(option.level)
);
const OPENROUTER_NEMOTRON_ULTRA_OPTIONS = EFFORT_OPTIONS.filter((option) =>
  ["Medium", "High"].includes(option.level)
);
const NO_EFFORT_OPTIONS: EffortOption[] = [];
const NO_AGENTS: readonly ComposerAgent[] = [];

const SWARM_MODE_OPTIONS: ReadonlyArray<{
  mode: SwarmMode;
  label: string;
  description: string;
}> = [
  {
    mode: "auto",
    label: "Auto",
    description: "Sara decides when to bring in specialists.",
  },
  {
    mode: "swarm",
    label: "Swarm",
    description: "Always coordinate a team of specialists.",
  },
  {
    mode: "off",
    label: "Direct",
    description: "Sara answers alone; no specialists, swarms or workflow agents.",
  },
  {
    mode: "plan",
    label: "Plan",
    description: "Read-only planning; no file changes and no specialists.",
  },
];

function renderSwarmModeIcon(mode: SwarmMode, size = 13, className = "shrink-0") {
  if (mode !== "auto") return null;
  return <Lock size={size} strokeWidth={1.85} className={className} aria-hidden="true" />;
}

/** Effort levels are reviewed per curated model; models.dev snapshot models use provider defaults. */
const CURATED_MODELS = new Set<string>(CURATED_MODEL_IDS);
const MODEL_MENU_WIDTH = 320;

function getEffortOptions(provider: string, modelId: AiModelId): EffortOption[] {
  if (provider === "openrouter") {
    return getModelMeta(modelId).supportsReasoning === true
      ? OPENROUTER_REASONING_OPTIONS
      : NO_EFFORT_OPTIONS;
  }
  if (!CURATED_MODELS.has(modelId)) return NO_EFFORT_OPTIONS;
  if (provider === "google") return GOOGLE_EFFORT_OPTIONS;
  if (provider === "openai" || provider === "anthropic") return EFFORT_OPTIONS;
  if (provider === "deepseek" || provider === "kimi") return COMPACT_REASONING_OPTIONS;
  if (provider === "qwen") return QWEN_EFFORT_OPTIONS;
  if (provider === "xai") return XAI_EFFORT_OPTIONS;
  if (provider === "custom" && modelId === "openrouter-nemotron-3-ultra-free") {
    return OPENROUTER_NEMOTRON_ULTRA_OPTIONS;
  }
  return NO_EFFORT_OPTIONS;
}

export const ChatInput: React.FC<ChatInputProps> = ({
  onSendMessage,
  isThinking,
  isSendDisabled = false,
  onStopThinking,
  queuedMessages = [],
  onQueueMessage,
  onSendQueuedNow,
  onEditQueued,
  onRemoveQueued,
  isQueueFull = false,
  isDispatchPending = false,
  activePlaceholder = "Add follow-up…",
  placeholder = "Ask anything…",
  selectedModel,
  onChangeModel,
  selectedEffort: controlledEffort,
  onChangeEffort,
  swarmMode = "auto",
  onChangeSwarmMode,
  onOpenProjects,
  onOpenPlugins,
  onOpenSkills,
  onOpenBenchmarks,
  onOpenProviders,
  initialText = "",
  initialTextNonce = 0,
  chapterContextLabel,
  stableFrame = false,
  landingMode = false,
  isTemporaryChat = false,
  draftScopeId = "default",
  onOpenSkillsModal,
  onNewChat,
  onToggleTemporaryChat,
  onExportChat,
  onOpenFind,
  onOpenCustomInstructions,
  onOpenSchedulePrompt,
  onOpenBtwSideQuestion,
  onCompactContext,
  canCompactContext = false,
  isCompactingContext = false,
  compactDisabledReason,
  contextUsage,
  enabledSkills,
  toolsUserId,
  toolsConversationId,
  onSkillsChange,
  onOpenCustomizeTab,
  projects,
  artifacts,
  agents = NO_AGENTS,
  onMessageAgent,
  quotes = [],
  onRemoveQuote,
  onUpdateQuoteNote,
  sandboxPolicy,
  onChangeSandboxPolicy,
  teamPresets = [],
  activeTeamPresetId = null,
  onSelectTeamPreset,
  onOpenTeams,
  promptGeniePrefs,
  onOpenPromptGenieSettings,
  onComparePromptOutputs,
  pendingMissRefineRequest = null,
  teachingPracticeMetadata,
  flashcardsMetadata,
  codingMetadata,
  activeGoal = null,
  isDraftingGoal = false,
  goalNotice = null,
  onEnterGoalDraft,
  onCancelGoalDraft,
  onGoalAction,
  onContinueGoal,
  activeGrillMe = null,
  onGrillMeDraftPlan,
  onGrillMeEnd,
  focusComposerNonce,
  enterPlanModeNonce,
  debugMetadata,
  teachbackMetadata,
  sqlMetadata,
  notesMetadata,
  drawMetadata,
  onExitTeachingPracticeMode,
  onNextPracticeProblem,
  onExitFlashcardsMode,
  onExitCodingMode,
  onExitDebugMode,
  onExitTeachbackMode,
  onExitSqlMode,
  onExitNotesMode,
  onExitDrawMode,
  onSelectTeachingPracticeMode,
  localModelConfig,
  onChangeLocalModelConfig: _onChangeLocalModelConfig,
}) => {
  const { user } = useChatAuth();
  const userId = user?.uid ?? null;
  const [promptHistoryEntries, setPromptHistoryEntries] = useState<string[]>(() =>
    loadPromptHistory(userId)
  );
  const promptHistoryNavRef = useRef<{ index: number; draft: string }>({
    index: -1,
    draft: "",
  });
  useEffect(() => {
    setPromptHistoryEntries(loadPromptHistory(userId));
    promptHistoryNavRef.current = { index: -1, draft: "" };
  }, [userId]);
  const [text, setText] = useState(() => initialText || readComposerDraft(userId, draftScopeId));
  const [isDraftingPlan, setIsDraftingPlan] = useState(false);
  const [isDraftingGrillMe, setIsDraftingGrillMe] = useState(false);
  const [isDraftingLearn, setIsDraftingLearn] = useState(false);
  const [isDraftingTeachback, setIsDraftingTeachback] = useState(false);
  const [isDraftingPractice, setIsDraftingPractice] = useState(false);
  const [isDraftingDebug, setIsDraftingDebug] = useState(false);
  const [isDraftingReview, setIsDraftingReview] = useState(false);
  const [isDraftingBoost, setIsDraftingBoost] = useState(false);
  const [isDraftingBrowser, setIsDraftingBrowser] = useState(false);
  const [isDraftingFlashcards, setIsDraftingFlashcards] = useState(false);
  const [isDraftingCoding, setIsDraftingCoding] = useState(false);
  const [isCodingLangMenuOpen, setIsCodingLangMenuOpen] = useState(false);
  const [codingLangOpenUpward, setCodingLangOpenUpward] = useState(false);
  const codingLangDropdownRef = useRef<HTMLDivElement | null>(null);
  const [selectedCodingLanguage, setSelectedCodingLanguage] =
    useState<CodingComposerLanguageId | null>(() => loadPreferredCodingLanguage());
  useEffect(() => {
    if (!focusComposerNonce) return;
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }, [focusComposerNonce]);
  useEffect(() => {
    if (!enterPlanModeNonce) return;
    setIsDraftingGrillMe(false);
    setIsDraftingLearn(false);
    setIsDraftingReview(false);
    setIsDraftingTeachback(false);
    setIsDraftingPractice(false);
    setIsDraftingDebug(false);
    setIsDraftingReview(false);
    setIsDraftingBoost(false);
    setIsDraftingBrowser(false);
    setIsDraftingFlashcards(false);
    setIsDraftingCoding(false);
    setIsCodingLangMenuOpen(false);
    setIsDraftingPlan(true);
    onChangeSwarmMode?.("plan");
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }, [enterPlanModeNonce, onChangeSwarmMode]);
  useEffect(() => {
    if (!isCodingLangMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (
        codingLangDropdownRef.current &&
        !codingLangDropdownRef.current.contains(event.target as Node)
      ) {
        setIsCodingLangMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setIsCodingLangMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEscape, true);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEscape, true);
    };
  }, [isCodingLangMenuOpen]);
  const [editingQuoteId, setEditingQuoteId] = useState<string | null>(null);
  const [editingQuoteNote, setEditingQuoteNote] = useState("");
  const [attachments, setAttachments] = useState<ChatAttachmentFile[]>([]);
  const [isReadingFiles, setIsReadingFiles] = useState(false);
  const [fileReadProgress, setFileReadProgress] = useState<{
    current: number;
    total: number;
    fileName: string;
    phase?: "reading" | "extracting";
  } | null>(null);
  const [fileError, setFileError] = useState("");
  const [isFileDragActive, setIsFileDragActive] = useState(false);
  const [openQueuedMenuId, setOpenQueuedMenuId] = useState<string | null>(null);
  const queuedMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [isModelDropdownOpen, setIsModelDropdownOpen] = useState(false);
  const [isModelCatalogOpen, setIsModelCatalogOpen] = useState(false);
  const modelCatalogRef = useRef<HTMLElement | null>(null);
  const modelCatalogTriggerRef = useRef<HTMLButtonElement | null>(null);
  const modelCatalogCloseRef = useRef<HTMLButtonElement | null>(null);
  const [googleModelAvailability, setGoogleModelAvailability] = useState<Record<
    string,
    boolean
  > | null>(null);
  const [isCheckingGoogleModels, setIsCheckingGoogleModels] = useState(false);

  const {
    customModelId,
    customModelProvider,
    hasAccessToFreeModels,
    discoveredModelsByProvider,
    verifyAndFetchModels,
    setCustomModel,
    setCustomProvider,
    hasKey,
  } = useProviderKeys();
  const { models: availableModels } = useModelCatalog(
    isModelDropdownOpen || !CURATED_MODELS.has(selectedModel)
  );
  const freeModels = useMemo(
    () => availableModels.filter((model) => getModelMeta(model.id).isFree),
    [availableModels]
  );
  // Show all models available for connected providers, with curated/recommended models first.
  const connectedProviderModels = useMemo(
    () =>
      availableModels
        .filter((model) => {
          const metadata = getModelMeta(model.id);
          return !metadata.isFree && model.id !== "custom-model" && hasKey(metadata.provider);
        })
        .sort((a, b) => {
          const aCurated = CURATED_MODELS.has(a.id) ? 0 : 1;
          const bCurated = CURATED_MODELS.has(b.id) ? 0 : 1;
          return aCurated - bCurated;
        }),
    [availableModels, hasKey]
  );
  const hasGoogleKey = hasKey("google");

  // Discovery runs on the signed-in account's vault keys.
  useEffect(() => {
    if (!hasGoogleKey) {
      setGoogleModelAvailability(null);
      return;
    }
    if (!isModelDropdownOpen && !isModelCatalogOpen) return;
    let active = true;
    setIsCheckingGoogleModels(true);
    void verifyAndFetchModels("google")
      .then(({ available }) => {
        if (active) {
          setGoogleModelAvailability(Object.keys(available).length > 0 ? available : null);
        }
      })
      .catch(() => {
        if (active) setGoogleModelAvailability(null);
      })
      .finally(() => {
        if (active) setIsCheckingGoogleModels(false);
      });
    return () => {
      active = false;
    };
  }, [isModelDropdownOpen, isModelCatalogOpen, userId, hasGoogleKey, verifyAndFetchModels]);
  useEffect(() => {
    if (!isModelDropdownOpen && !isModelCatalogOpen) return;
    const otherProviders = PROVIDER_IDS.filter((provider) => {
      if (provider === "google" || isProviderRetired(provider)) return false;
      if (PROVIDER_CATALOG[provider]?.modelListKind === "agent") return false;
      // Avoid fetching the same OpenRouter /models endpoint twice under both sibling IDs.
      if (provider === "custom" && hasKey("openrouter")) return false;
      return hasKey(provider) && !(provider in discoveredModelsByProvider);
    });
    if (otherProviders.length === 0) return;
    for (const provider of otherProviders) {
      void verifyAndFetchModels(provider).catch(() => undefined);
    }
  }, [
    discoveredModelsByProvider,
    hasKey,
    isModelCatalogOpen,
    isModelDropdownOpen,
    userId,
    verifyAndFetchModels,
  ]);

  const [modelHoverCard, setModelHoverCard] = useState<ModelHoverCardState | null>(null);
  const [activeLightboxImage, setActiveLightboxImage] = useState<{
    src: string;
    alt: string;
    fileName?: string;
    fileSize?: string;
  } | null>(null);
  const [draftUserId, setDraftUserId] = useState(userId);
  const [draftScope, setDraftScope] = useState(draftScopeId);
  const currentUserIdentityRef = useRef({ userId, scopeId: draftScopeId, generation: 0 });
  const currentUserIdRef = useRef(userId);
  const attachmentsRef = useRef(attachments);
  const draftUserIdRef = useRef(draftUserId);
  const userGeneration =
    currentUserIdentityRef.current.generation +
    (currentUserIdentityRef.current.userId === userId &&
    currentUserIdentityRef.current.scopeId === draftScopeId
      ? 0
      : 1);
  useLayoutEffect(() => {
    if (
      currentUserIdentityRef.current.userId !== userId ||
      currentUserIdentityRef.current.scopeId !== draftScopeId
    ) {
      currentUserIdentityRef.current = {
        userId,
        scopeId: draftScopeId,
        generation: currentUserIdentityRef.current.generation + 1,
      };
    }
    currentUserIdRef.current = userId;
  }, [draftScopeId, userId]);
  const isCurrentDraftIdentity = (
    requestUserId: string | null,
    requestGeneration: number,
    requestScopeId = draftScopeId
  ) =>
    currentUserIdentityRef.current.userId === requestUserId &&
    currentUserIdentityRef.current.scopeId === requestScopeId &&
    currentUserIdentityRef.current.generation === requestGeneration;
  useLayoutEffect(() => {
    attachmentsRef.current = attachments;
    draftUserIdRef.current = draftUserId;
  }, [attachments, draftUserId]);
  const transferredPreviewUrlsRef = useRef(new Set<string>());
  const draftBelongsToCurrentIdentity = draftUserId === userId && draftScope === draftScopeId;
  const visibleText = draftBelongsToCurrentIdentity ? text : "";
  useEffect(() => {
    if (draftBelongsToCurrentIdentity) saveComposerDraft(userId, draftScopeId, text);
  }, [draftBelongsToCurrentIdentity, draftScopeId, text, userId]);
  const clearText = () => {
    setText("");
    // The first question of a chat replaces this composer before an effect can run.
    saveComposerDraft(userId, draftScopeId, "");
  };
  const visibleAttachments = draftBelongsToCurrentIdentity ? attachments : [];
  const visibleIsReadingFiles = draftBelongsToCurrentIdentity && isReadingFiles;
  const visibleFileError = draftBelongsToCurrentIdentity ? fileError : "";
  const visibleLightboxImage = draftBelongsToCurrentIdentity ? activeLightboxImage : null;

  const {
    isListening: isDictating,
    error: dictationError,
    toggle: toggleDictation,
  } = useSpeechInput((transcript) => {
    if (
      !draftBelongsToCurrentIdentity ||
      !isCurrentDraftIdentity(userId, userGeneration) ||
      currentUserIdRef.current !== userId
    )
      return;
    setText((current) => `${current}${current ? " " : ""}${transcript}`);
  });

  // Auto-expand textarea height reactively whenever text changes
  useEffect(() => {
    if (!textareaRef.current) return;
    textareaRef.current.style.height = "auto";
    const nextHeight = Math.min(180, Math.max(28, textareaRef.current.scrollHeight));
    textareaRef.current.style.height = `${nextHeight}px`;
  }, [visibleText]);

  useEffect(() => {
    if (
      !initialText ||
      draftUserIdRef.current !== userId ||
      draftScope !== draftScopeId ||
      !isCurrentDraftIdentity(userId, userGeneration)
    )
      return;
    setText(initialText);
    setCursorPosition(initialText.length);
    setDismissedTriggerKey(null);
    setMenuActiveIndex(0);
    textareaRef.current?.focus();
  }, [initialText, initialTextNonce, userId, userGeneration]);

  const [modelMenuDirection, setModelMenuDirection] = useState<"up" | "down">("down");
  const [modelPickerFilter, setModelPickerFilter] = useState<"all" | "free" | "paid">("all");
  const [modelPickerProviderFilter, setModelPickerProviderFilter] = useState<ProviderFilter>("all");
  const [modelMenuAnchorOffset, setModelMenuAnchorOffset] = useState(8);
  const [modelMenuShift, setModelMenuShift] = useState(0);
  const [effortFlyoutBottomOffset, setEffortFlyoutBottomOffset] = useState(56);
  const [dropdownMaxHeight, setDropdownMaxHeight] = useState<number>(460);
  const [hasFlyoutRoom, setHasFlyoutRoom] = useState<boolean>(true);
  const [localEffort, setLocalEffort] = useState<EffortLevel>("Medium");
  const selectedEffort = controlledEffort ?? localEffort;
  const updateEffort = useCallback(
    (next: EffortLevel) => {
      setLocalEffort(next);
      onChangeEffort?.(next);
    },
    [onChangeEffort]
  );
  const [activeSubmenu, setActiveSubmenu] = useState<"effort" | null>(null);
  const [isPlusMenuOpen, setIsPlusMenuOpen] = useState(false);
  const [isTeamsSubmenuOpen, setIsTeamsSubmenuOpen] = useState(false);
  const [teamsSubmenuFlipLeft, setTeamsSubmenuFlipLeft] = useState(false);
  const [plusMenuDirection, setPlusMenuDirection] = useState<"up" | "down">("down");
  const [plusMenuMaxHeight, setPlusMenuMaxHeight] = useState<number>(360);
  const [isSwarmMenuOpen, setIsSwarmMenuOpen] = useState(false);
  const [swarmMenuDirection, setSwarmMenuDirection] = useState<"up" | "down">("up");
  const [isContextMenuOpen, setIsContextMenuOpen] = useState(false);
  const [contextMenuDirection, setContextMenuDirection] = useState<"up" | "down">("up");
  const [isSandboxPolicyMenuOpen, setIsSandboxPolicyMenuOpen] = useState(false);
  const [sandboxPolicyMenuDirection, setSandboxPolicyMenuDirection] = useState<"up" | "down">("up");
  const [pendingSandboxPolicy, setPendingSandboxPolicy] = useState<"ask" | "auto" | null>(null);
  const [isPromptGenieMenuOpen, setIsPromptGenieMenuOpen] = useState(false);
  const [promptGenieMenuDirection, setPromptGenieMenuDirection] = useState<"up" | "down">("up");
  const effectivePromptGeniePrefs = useMemo(
    () => promptGeniePrefs ?? loadLocalPromptGeniePreferences(userId),
    [promptGeniePrefs, userId]
  );
  const [genieState, dispatchGenie] = useReducer(promptGenieReducer, undefined, () =>
    createInitialPromptGenieState(
      draftScopeId,
      effectivePromptGeniePrefs.defaultPresetId,
      effectivePromptGeniePrefs.defaultCustomPresetId ?? null
    )
  );
  const autocompleteListId = useId();
  const [cursorPosition, setCursorPosition] = useState(initialText.length);
  const [dismissedTriggerKey, setDismissedTriggerKey] = useState<string | null>(null);
  const [menuActiveIndex, setMenuActiveIndex] = useState(0);

  useEffect(() => {
    if (!openQueuedMenuId) return;
    const handleOutsidePointer = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest("[data-queued-menu]")) {
        setOpenQueuedMenuId(null);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpenQueuedMenuId(null);
      queuedMenuTriggerRef.current?.focus();
    };
    document.addEventListener("mousedown", handleOutsidePointer);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsidePointer);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [openQueuedMenuId]);
  const composerShellRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const plusMenuRef = useRef<HTMLDivElement>(null);
  const plusButtonRef = useRef<HTMLButtonElement>(null);
  const swarmMenuRef = useRef<HTMLDivElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const sandboxPolicyMenuRef = useRef<HTMLDivElement>(null);
  const promptGenieMenuRef = useRef<HTMLDivElement>(null);
  const genieAbortControllerRef = useRef<AbortController | null>(null);
  const genieScopeRef = useRef(draftScopeId);
  genieScopeRef.current = draftScopeId;

  useEffect(() => {
    genieAbortControllerRef.current?.abort();
    genieAbortControllerRef.current = null;
    setPendingSandboxPolicy(null);
    dispatchGenie({ type: "SWITCH_SCOPE", scopeId: draftScopeId });
  }, [draftScopeId]);

  useEffect(() => {
    if (pendingSandboxPolicy && sandboxPolicy === pendingSandboxPolicy) {
      setPendingSandboxPolicy(null);
    }
  }, [pendingSandboxPolicy, sandboxPolicy]);

  const requestSandboxPolicyChange = (nextPolicy: "ask" | "auto") => {
    if (nextPolicy === sandboxPolicy) {
      setPendingSandboxPolicy(null);
      return;
    }
    setPendingSandboxPolicy(nextPolicy);
  };

  const lastAppliedGenieDefaultRef = useRef(
    `${effectivePromptGeniePrefs.defaultPresetId}:${effectivePromptGeniePrefs.defaultCustomPresetId ?? ""}`
  );

  useEffect(() => {
    const nextDefaultKey = `${effectivePromptGeniePrefs.defaultPresetId}:${
      effectivePromptGeniePrefs.defaultCustomPresetId ?? ""
    }`;
    if (nextDefaultKey === lastAppliedGenieDefaultRef.current) return;
    lastAppliedGenieDefaultRef.current = nextDefaultKey;
    if (genieState.history.length === 0 && !genieState.isUpgrading) {
      dispatchGenie({
        type: "SET_PRESET",
        presetId: effectivePromptGeniePrefs.defaultPresetId,
        customPresetId: effectivePromptGeniePrefs.defaultCustomPresetId ?? null,
      });
    }
  }, [
    effectivePromptGeniePrefs.defaultCustomPresetId,
    effectivePromptGeniePrefs.defaultPresetId,
    genieState.history.length,
    genieState.isUpgrading,
  ]);

  useEffect(
    () => () => {
      genieAbortControllerRef.current?.abort();
      genieAbortControllerRef.current = null;
    },
    []
  );
  const modelHoverTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setTextForCurrentDraft = (nextText: string) => {
    if (
      !draftBelongsToCurrentIdentity ||
      !isCurrentDraftIdentity(userId, userGeneration) ||
      currentUserIdRef.current !== userId
    )
      return;
    promptHistoryNavRef.current = { index: -1, draft: "" };
    setText(nextText);
    // A command can open another chat at once, and that reads the draft before an effect can run.
    saveComposerDraft(userId, draftScopeId, nextText);
  };

  useEffect(() => {
    if (draftUserId === userId && draftScope === draftScopeId) return;
    setDraftUserId(userId);
    setDraftScope(draftScopeId);
    promptHistoryNavRef.current = { index: -1, draft: "" };
    const draft = readComposerDraft(userId, draftScopeId);
    setText(draft);
    setCursorPosition(draft.length);
    setDismissedTriggerKey(null);
    setMenuActiveIndex(0);
    setAttachments((previous) => {
      revokeChatAttachmentPreviewUrls(previous);
      return [];
    });
    transferredPreviewUrlsRef.current.clear();
    if (isDictating) toggleDictation();
    setIsReadingFiles(false);
    setFileError("");
    setIsFileDragActive(false);
    setActiveLightboxImage(null);
    setIsContextMenuOpen(false);
  }, [draftScope, draftScopeId, draftUserId, isDictating, toggleDictation, userId]);

  useEffect(
    () => () => {
      if (modelHoverTimeoutRef.current) clearTimeout(modelHoverTimeoutRef.current);
      revokeChatAttachmentPreviewUrls(attachmentsRef.current, transferredPreviewUrlsRef.current);
    },
    []
  );

  const showModelHoverCard = (model: AiModelOption, target: HTMLButtonElement) => {
    // The capability text is already visible in each model row on narrow screens.
    // Suppress the hover-only card there so it cannot cover the model selector or composer.
    if (window.innerWidth < 768 || window.matchMedia("(hover: none), (pointer: coarse)").matches) {
      return;
    }
    if (modelHoverTimeoutRef.current) clearTimeout(modelHoverTimeoutRef.current);
    const rect = pageRect(target);
    const page = pageSize();
    const cardWidth = 256;
    const cardHeight = 230;
    const gap = 10;
    const hasRoomRight = page.width - rect.right >= cardWidth + gap + 8;
    const hasRoomLeft = rect.left >= cardWidth + gap + 8;
    let left = hasRoomRight ? rect.right + gap : Math.max(8, rect.left - cardWidth - gap);
    left = Math.max(8, Math.min(left, page.width - cardWidth - 8));
    const top =
      hasRoomRight || hasRoomLeft
        ? Math.max(8, Math.min(rect.top, page.height - cardHeight - 8))
        : Math.max(8, Math.min(rect.bottom + gap, page.height - cardHeight - 8));
    setModelHoverCard({ model, left, top });
  };

  const scheduleModelHoverCardClose = () => {
    if (modelHoverTimeoutRef.current) clearTimeout(modelHoverTimeoutRef.current);
    modelHoverTimeoutRef.current = setTimeout(() => setModelHoverCard(null), 160);
  };

  const keepModelHoverCardOpen = () => {
    if (modelHoverTimeoutRef.current) clearTimeout(modelHoverTimeoutRef.current);
  };

  useEffect(() => {
    if (!modelHoverCard) return;
    const dismiss = () => setModelHoverCard(null);
    window.addEventListener("resize", dismiss);
    window.addEventListener("scroll", dismiss, true);
    return () => {
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [modelHoverCard]);

  const activeProviderId =
    selectedModel === "custom-model" ? customModelProvider : getModelMeta(selectedModel).provider;
  const effortOptions =
    selectedModel === "custom-model"
      ? NO_EFFORT_OPTIONS
      : getEffortOptions(activeProviderId, selectedModel);
  const supportsEffort = effortOptions.length > 0;

  useEffect(() => {
    if (supportsEffort && !effortOptions.some((option) => option.level === selectedEffort)) {
      updateEffort(
        effortOptions.some((option) => option.level === "Medium")
          ? "Medium"
          : (effortOptions[0]?.level ?? "Medium")
      );
    }
    if (!supportsEffort && activeSubmenu === "effort") setActiveSubmenu(null);
  }, [supportsEffort, effortOptions, selectedEffort, activeSubmenu, updateEffort]);

  useEffect(() => {
    if (!isModelCatalogOpen) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = modelCatalogRef.current;
    modelCatalogCloseRef.current?.focus();
    const handleTab = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.getAttribute("aria-hidden") !== "true");
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    dialog?.addEventListener("keydown", handleTab);
    return () => {
      dialog?.removeEventListener("keydown", handleTab);
      // The opener is the meaningful return target; avoid restoring to a node inside the portal.
      if (modelCatalogTriggerRef.current?.isConnected) modelCatalogTriggerRef.current.focus();
      else previousFocus?.focus();
    };
  }, [isModelCatalogOpen]);

  useEffect(() => {
    if (!isModelCatalogOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsModelCatalogOpen(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [isModelCatalogOpen]);

  // Clean Escape key handler for popovers and dropdowns without event listener leaks
  useEffect(() => {
    if (
      !isModelDropdownOpen &&
      !isPlusMenuOpen &&
      !isSwarmMenuOpen &&
      !isContextMenuOpen &&
      !isSandboxPolicyMenuOpen &&
      !isPromptGenieMenuOpen &&
      !modelHoverCard
    )
      return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (modelHoverCard) {
          setModelHoverCard(null);
        } else if (activeSubmenu) {
          setActiveSubmenu(null);
        } else if (isModelDropdownOpen) {
          setIsModelDropdownOpen(false);
        } else if (isPlusMenuOpen) {
          if (isTeamsSubmenuOpen) {
            setIsTeamsSubmenuOpen(false);
          } else {
            setIsPlusMenuOpen(false);
          }
        } else if (isSwarmMenuOpen) {
          setIsSwarmMenuOpen(false);
        } else if (isContextMenuOpen) {
          setIsContextMenuOpen(false);
        } else if (isSandboxPolicyMenuOpen) {
          setIsSandboxPolicyMenuOpen(false);
        } else if (isPromptGenieMenuOpen) {
          setIsPromptGenieMenuOpen(false);
        }
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    isModelDropdownOpen,
    isPlusMenuOpen,
    isSwarmMenuOpen,
    isContextMenuOpen,
    isSandboxPolicyMenuOpen,
    isPromptGenieMenuOpen,
    modelHoverCard,
    activeSubmenu,
    isTeamsSubmenuOpen,
  ]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node) &&
        !modelMenuRef.current?.contains(e.target as Node)
      ) {
        setIsModelDropdownOpen(false);
        setActiveSubmenu(null);
        setModelHoverCard(null);
      }
    };
    if (isModelDropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [isModelDropdownOpen]);

  // Close plus menu on outside click or scroll
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        plusMenuRef.current &&
        !plusMenuRef.current.contains(e.target as Node) &&
        plusButtonRef.current &&
        !plusButtonRef.current.contains(e.target as Node)
      ) {
        setIsPlusMenuOpen(false);
        setIsTeamsSubmenuOpen(false);
      }
    };
    const handleScroll = (event: Event) => {
      if (event.target instanceof Node && plusMenuRef.current?.contains(event.target)) {
        return;
      }
      // Keep the mobile popover reachable while the viewport adjusts around the
      // on-screen keyboard; it is fixed to the composer at phone sizes.
      if (window.innerWidth >= 768) {
        setIsPlusMenuOpen(false);
        setIsTeamsSubmenuOpen(false);
      }
    };
    if (isPlusMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      window.addEventListener("scroll", handleScroll, true);
      return () => {
        document.removeEventListener("mousedown", handleClickOutside);
        window.removeEventListener("scroll", handleScroll, true);
      };
    }
  }, [isPlusMenuOpen]);

  // Close swarm routing menu on outside click
  useEffect(() => {
    if (!isSwarmMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (swarmMenuRef.current && !swarmMenuRef.current.contains(e.target as Node)) {
        setIsSwarmMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isSwarmMenuOpen]);

  // Close context usage menu on outside click
  useEffect(() => {
    if (!isContextMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setIsContextMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isContextMenuOpen]);

  // Close sandbox policy menu on outside click
  useEffect(() => {
    if (!isSandboxPolicyMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        sandboxPolicyMenuRef.current &&
        !sandboxPolicyMenuRef.current.contains(e.target as Node)
      ) {
        setIsSandboxPolicyMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isSandboxPolicyMenuOpen]);

  // Close Prompt Genie menu on outside click
  useEffect(() => {
    if (!isPromptGenieMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (promptGenieMenuRef.current && !promptGenieMenuRef.current.contains(e.target as Node)) {
        setIsPromptGenieMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isPromptGenieMenuOpen]);

  const cancelPromptGenieUpgrade = useCallback(() => {
    genieAbortControllerRef.current?.abort();
    genieAbortControllerRef.current = null;
    dispatchGenie({ type: "UPGRADE_CANCELLED" });
  }, []);

  const [dismissedLintDraft, setDismissedLintDraft] = useState<string | null>(null);
  const draftLintResult = useMemo(() => {
    if (chapterContextLabel || hasActivePromptGenieReview(genieState)) return null;
    return analyzeDraftPrompt(visibleText, {
      attachmentNames: visibleAttachments.map((file) => file.name),
    });
  }, [chapterContextLabel, genieState, visibleAttachments, visibleText]);
  const isDraftLintDismissed = dismissedLintDraft === visibleText;
  const handleApplyLintFix = useCallback(
    (fix: DraftLintQuickFix) => {
      const nextText = applyDraftLintQuickFix(visibleText, fix);
      setTextForCurrentDraft(nextText);
      setDismissedLintDraft(null);
      window.requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    },
    [setTextForCurrentDraft, visibleText]
  );
  const lockedSegments = useMemo(() => extractLockedSegments(visibleText), [visibleText]);
  const handleLockSelection = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    const result = wrapSelectionWithLock(visibleText, el.selectionStart ?? 0, el.selectionEnd ?? 0);
    if (!result.changed) return;
    setTextForCurrentDraft(result.nextDraft);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(result.selectionStart, result.selectionEnd);
    });
  }, [setTextForCurrentDraft, visibleText]);

  const activeTeamPreset = useMemo(
    () => teamPresets.find((preset) => preset.id === activeTeamPresetId) ?? null,
    [teamPresets, activeTeamPresetId]
  );
  const activeTeamRoles = useMemo(
    () =>
      (activeTeamPreset?.members ?? [])
        .map((member) =>
          member.role?.trim() ? `${member.name} (${member.role.trim()})` : member.name
        )
        .slice(0, 12),
    [activeTeamPreset]
  );
  const attachedContextCount =
    visibleAttachments.length + quotes.length + (activeTeamPreset ? 1 : 0);
  const swarmContextActive =
    swarmMode === "swarm" ||
    genieState.activePresetId === "swarm_ready" ||
    Boolean(activeTeamPreset && activeTeamPreset.members.length > 0);

  const runPromptGenieUpgrade = useCallback(
    async (options?: {
      presetId?: PromptGeniePresetId;
      customPresetId?: string | null;
      sourceDraftOverride?: string;
      extraInstruction?: string;
      missFeedback?: PromptGenieMissFeedback;
    }) => {
      if (chapterContextLabel) return;
      const rawPrompt = (options?.sourceDraftOverride ?? text).trim();
      if (!rawPrompt) return;
      if (genieAbortControllerRef.current) {
        genieAbortControllerRef.current.abort();
      }
      const controller = new AbortController();
      genieAbortControllerRef.current = controller;
      const requestScopeId = genieScopeRef.current;
      const requestedPresetId = options?.presetId ?? genieState.activePresetId;
      const requestedCustomPresetId =
        options?.customPresetId !== undefined
          ? options.customPresetId
          : genieState.activeCustomPresetId;
      const customPreset =
        requestedPresetId === "custom" && requestedCustomPresetId
          ? effectivePromptGeniePrefs.customPresets.find(
              (item) => item.id === requestedCustomPresetId
            )
          : undefined;
      const presetId =
        requestedPresetId === "custom" && !customPreset ? "balanced" : requestedPresetId;
      const customPresetId = customPreset ? customPreset.id : null;
      const combinedInstruction = [
        customPreset?.instruction,
        genieState.oneOffInstruction.trim(),
        options?.extraInstruction?.trim(),
      ]
        .filter((part): part is string => Boolean(part && part.trim()))
        .join("\n\n");
      const effectiveModel = effectivePromptGeniePrefs.preferredModelId || selectedModel;
      const providerConfig = getProviderChatRequestConfig(effectiveModel, userId);
      const presetLabel = resolvePromptGeniePresetLabel(
        presetId,
        customPresetId,
        effectivePromptGeniePrefs.customPresets
      );

      setIsPromptGenieMenuOpen(false);
      dispatchGenie({ type: "START_UPGRADE", originalDraft: options?.sourceDraftOverride ?? text });

      try {
        const response = await upgradePromptWithGenieApi({
          request: {
            draftPrompt: rawPrompt,
            presetId,
            ...(combinedInstruction ? { customInstruction: combinedInstruction } : {}),
            ...(effectivePromptGeniePrefs.customSystemTemplate?.trim()
              ? { userTemplateOverride: effectivePromptGeniePrefs.customSystemTemplate.trim() }
              : {}),
            modelId: effectiveModel,
            ...(providerConfig.customModelFields.customModel
              ? { customModel: providerConfig.customModelFields.customModel }
              : {}),
            ...(providerConfig.customModelFields.customProvider
              ? { providerId: providerConfig.customModelFields.customProvider }
              : effectivePromptGeniePrefs.preferredProviderId
                ? { providerId: effectivePromptGeniePrefs.preferredProviderId }
                : {}),
            composerContext: buildPromptGenieComposerContext({
              swarmMode,
              ...(sandboxPolicy ? { sandboxPolicy } : {}),
              includeAttachedContext: genieState.includeAttachedContext,
              attachments: visibleAttachments.map((file) => ({
                name: file.name,
                mimeType: file.mimeType || file.type,
                size: file.size,
              })),
              quotes: quotes.map((quote) => ({
                text: quote.text,
                sourceLabel: formatQuoteLocationLabel(quote) ?? undefined,
              })),
              chapterTitle: chapterContextLabel ?? null,
              activeTeamName: activeTeamPreset?.name ?? null,
              activeTeamRoles,
            }),
            ...(extractLockedSegments(rawPrompt).length > 0
              ? { lockedSegments: extractLockedSegments(rawPrompt) }
              : {}),
            ...(options?.missFeedback ? { missFeedback: options.missFeedback } : {}),
          },
          extraHeaders: providerConfig.headers,
          expectedUserId: userId ?? undefined,
          signal: controller.signal,
        });
        if (controller.signal.aborted || genieScopeRef.current !== requestScopeId) return;
        setTextForCurrentDraft(response.upgradedPrompt);
        dispatchGenie({
          type: "UPGRADE_SUCCEEDED",
          upgradedPrompt: response.upgradedPrompt,
          notes: response.notes,
          improvementTags: response.improvementTags,
          clarifications: response.clarifications,
          swarmStructured: response.swarmStructured,
          usage: response.usage,
          appliedPresetId: response.appliedPresetId,
          appliedPresetLabel: presetLabel,
        });
        window.requestAnimationFrame(() => {
          textareaRef.current?.focus();
        });
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) {
          if (genieScopeRef.current === requestScopeId) {
            dispatchGenie({ type: "UPGRADE_CANCELLED" });
          }
          return;
        }
        if (genieScopeRef.current !== requestScopeId) return;
        dispatchGenie({
          type: "UPGRADE_FAILED",
          error:
            error instanceof Error && error.message
              ? error.message
              : "Could not upgrade this prompt.",
        });
      } finally {
        if (genieAbortControllerRef.current === controller) {
          genieAbortControllerRef.current = null;
        }
      }
    },
    [
      activeTeamPreset,
      activeTeamRoles,
      chapterContextLabel,
      effectivePromptGeniePrefs,
      genieState.activeCustomPresetId,
      genieState.activePresetId,
      genieState.includeAttachedContext,
      genieState.oneOffInstruction,
      quotes,
      sandboxPolicy,
      selectedModel,
      swarmMode,
      text,
      userId,
      visibleAttachments,
    ]
  );

  const handleApplyClarification = useCallback(
    (chip: PromptGenieClarificationChip) => {
      dispatchGenie({ type: "DISMISS_CLARIFICATION", clarificationId: chip.id });
      void runPromptGenieUpgrade({
        sourceDraftOverride: text,
        extraInstruction: chip.suggestion,
      });
    },
    [runPromptGenieUpgrade, text]
  );

  const lastHandledMissRefineIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (
      !pendingMissRefineRequest ||
      pendingMissRefineRequest.id === lastHandledMissRefineIdRef.current ||
      chapterContextLabel
    ) {
      return;
    }
    lastHandledMissRefineIdRef.current = pendingMissRefineRequest.id;
    setTextForCurrentDraft(pendingMissRefineRequest.prompt);
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
    void runPromptGenieUpgrade({
      sourceDraftOverride: pendingMissRefineRequest.prompt,
      missFeedback: pendingMissRefineRequest.missFeedback,
    });
  }, [
    chapterContextLabel,
    pendingMissRefineRequest,
    runPromptGenieUpgrade,
    setTextForCurrentDraft,
  ]);

  const handleRevertPromptGenie = useCallback(() => {
    const original = getOriginalPromptDraft(genieState);
    if (original !== null && visibleText.trim()) {
      recordPromptGenieRevertSignal(userId, original, visibleText);
    }
    genieAbortControllerRef.current?.abort();
    genieAbortControllerRef.current = null;
    dispatchGenie({ type: "REVERT_TO_ORIGINAL" });
    if (original !== null) {
      setTextForCurrentDraft(original);
      window.requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    }
  }, [genieState, userId, visibleText]);

  // Support Cmd+U / Ctrl+U to attach files and Cmd+Shift+U / Ctrl+Shift+U for Prompt Genie
  useEffect(() => {
    const handleShortcut = (e: KeyboardEvent) => {
      if (chapterContextLabel) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "u") {
        if (e.shiftKey) {
          e.preventDefault();
          if (genieState.isUpgrading) {
            cancelPromptGenieUpgrade();
          } else if (text.trim()) {
            void runPromptGenieUpgrade();
          }
          return;
        }
        e.preventDefault();
        fileInputRef.current?.click();
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [
    cancelPromptGenieUpgrade,
    chapterContextLabel,
    genieState.isUpgrading,
    runPromptGenieUpgrade,
    text,
  ]);

  const rawTrigger = useMemo(() => {
    if (chapterContextLabel) return null;
    return detectComposerTrigger(visibleText, cursorPosition);
  }, [chapterContextLabel, visibleText, cursorPosition]);

  const rawTriggerKey = rawTrigger ? `${rawTrigger.kind}:${rawTrigger.replaceStart}` : null;

  const activeTrigger = rawTrigger && rawTriggerKey !== dismissedTriggerKey ? rawTrigger : null;

  const isAutocompleteOpen = activeTrigger !== null;

  const allSlashCommands = useMemo(
    () =>
      buildSlashCommands({
        hasNewChat: Boolean(onNewChat),
        hasToggleTemp: Boolean(onToggleTemporaryChat),
        isTemporaryChat: Boolean(isTemporaryChat),
        hasCompact: Boolean(onCompactContext),
        canCompact: Boolean(canCompactContext) && !isCompactingContext,
        compactDisabledReason: isCompactingContext ? "Compacting context…" : compactDisabledReason,
        hasSwarmMode: Boolean(onChangeSwarmMode),
        swarmMode,
        hasOpenFiles: true,
        hasOpenSkills: Boolean(onOpenSkillsModal || onOpenSkills),
        hasOpenProjects: Boolean(onOpenProjects),
        hasOpenProviders: Boolean(onOpenProviders),
        hasOpenPlugins: Boolean(onOpenPlugins),
        hasOpenBenchmarks: Boolean(onOpenBenchmarks),
        hasExport: Boolean(onExportChat),
        hasFind: Boolean(onOpenFind),
        hasOpenCustomInstructions: Boolean(onOpenCustomInstructions),
        hasPlan: true,
        hasSchedule: Boolean(onOpenSchedulePrompt),
        hasBoost: Boolean(onChangeEffort),
        hasDraftContent: visibleText.trim().length > 0 || visibleAttachments.length > 0,
      }),
    [
      onNewChat,
      onToggleTemporaryChat,
      isTemporaryChat,
      onCompactContext,
      canCompactContext,
      isCompactingContext,
      compactDisabledReason,
      onChangeSwarmMode,
      swarmMode,
      onChangeEffort,
      onOpenSkillsModal,
      onOpenSkills,
      onOpenProjects,
      onOpenProviders,
      onOpenPlugins,
      onOpenBenchmarks,
      onExportChat,
      onOpenFind,
      onOpenCustomInstructions,
      onOpenSchedulePrompt,
      visibleText,
      visibleAttachments.length,
    ]
  );

  const allMentionItems = useMemo(
    () =>
      buildMentionItems({
        attachments: visibleAttachments,
        enabledSkills,
        projects,
        artifacts,
        ...(onMessageAgent ? { agents } : {}),
      }),
    [visibleAttachments, enabledSkills, projects, artifacts, agents, onMessageAgent]
  );

  const slashCommands = useMemo(() => {
    if (!activeTrigger || activeTrigger.kind !== "slash") return [];
    return filterSlashCommands(allSlashCommands, activeTrigger.query);
  }, [activeTrigger, allSlashCommands]);

  const mentionItems = useMemo(() => {
    if (!activeTrigger || activeTrigger.kind !== "mention") return [];
    return filterMentionItems(allMentionItems, activeTrigger.query);
  }, [activeTrigger, allMentionItems]);

  const currentAutocompleteCount =
    activeTrigger?.kind === "slash"
      ? slashCommands.length
      : activeTrigger?.kind === "mention"
        ? mentionItems.length
        : 0;

  const clampedActiveIndex =
    currentAutocompleteCount > 0
      ? Math.min(Math.max(0, menuActiveIndex), currentAutocompleteCount - 1)
      : 0;

  useEffect(() => {
    if (!isAutocompleteOpen || !rawTriggerKey) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (composerShellRef.current && !composerShellRef.current.contains(event.target as Node)) {
        setDismissedTriggerKey(rawTriggerKey);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isAutocompleteOpen, rawTriggerKey]);

  const syncCursorFromTextarea = (
    target: HTMLTextAreaElement,
    textChanged: boolean,
    nextText = visibleText
  ) => {
    const nextCursor = target.selectionStart ?? nextText.length;
    setCursorPosition(nextCursor);
    const nextTrigger = chapterContextLabel ? null : detectComposerTrigger(nextText, nextCursor);
    const nextTriggerKey = nextTrigger ? `${nextTrigger.kind}:${nextTrigger.replaceStart}` : null;
    if (dismissedTriggerKey !== null && nextTriggerKey !== dismissedTriggerKey) {
      setDismissedTriggerKey(null);
    }
    if (textChanged || nextTriggerKey !== rawTriggerKey) {
      setMenuActiveIndex(0);
    }
  };

  const focusComposerAt = (nextCursor: number, allowFocus = true) => {
    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      if (allowFocus) {
        textarea.focus();
      }
      if (document.activeElement === textarea) {
        textarea.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const applySlashDirectiveSideEffects = (effects: SlashDirectiveSideEffects) => {
    if (effects.recommendedSwarmMode) {
      onChangeSwarmMode?.(effects.recommendedSwarmMode);
    }
    if (effects.recommendedReasoningBoost) {
      onChangeEffort?.("High");
    }
    if (effects.recommendedAutoApprove) {
      onChangeSandboxPolicy?.("auto");
    }
  };

  const executeSlashCommand = (command: ComposerSlashCommand) => {
    if (
      command.disabled ||
      !activeTrigger ||
      activeTrigger.kind !== "slash" ||
      !draftBelongsToCurrentIdentity ||
      !isCurrentDraftIdentity(userId, userGeneration) ||
      currentUserIdRef.current !== userId
    ) {
      return;
    }

    if (command.id === "clear") {
      clearText();
      setIsDraftingPlan(false);
      setIsDraftingGrillMe(false);
      setIsDraftingFlashcards(false);
      setIsDraftingCoding(false);
      setIsCodingLangMenuOpen(false);
      setAttachments((previous) => {
        revokeChatAttachmentPreviewUrls(previous);
        return [];
      });
      attachmentsRef.current = [];
      setFileError("");
      setFileReadProgress(null);
      setCursorPosition(0);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
      focusComposerAt(0, true);
      return;
    }

    if ((command.id === "btw" || command.id === "side") && onOpenBtwSideQuestion) {
      const beforeTrigger = visibleText.slice(0, activeTrigger.replaceStart).trimEnd();
      const afterTrigger = visibleText.slice(activeTrigger.replaceEnd).trim();
      setTextForCurrentDraft(beforeTrigger);
      setCursorPosition(beforeTrigger.length);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      if (textareaRef.current && !beforeTrigger) {
        textareaRef.current.style.height = "auto";
      }
      onOpenBtwSideQuestion(afterTrigger || undefined);
      return;
    }

    if (command.id === "goal" && onEnterGoalDraft) {
      const stripped = replaceTriggerToken(visibleText, activeTrigger, "").nextText.trim();
      setIsDraftingPlan(false);
      setIsDraftingGrillMe(false);
      setIsDraftingLearn(false);
    setIsDraftingReview(false);
      setIsDraftingFlashcards(false);
      setIsDraftingCoding(false);
      setIsCodingLangMenuOpen(false);
      setTextForCurrentDraft(stripped);
      setCursorPosition(stripped.length);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      onEnterGoalDraft();
      focusComposerAt(stripped.length, true);
      return;
    }

    if (command.id === "grill-me") {
      const stripped = replaceTriggerToken(visibleText, activeTrigger, "").nextText.trim();
      onCancelGoalDraft?.();
      onChangeSwarmMode?.("plan");
      setIsDraftingPlan(false);
      setIsDraftingLearn(false);
    setIsDraftingReview(false);
      setIsDraftingFlashcards(false);
      setIsDraftingCoding(false);
      setIsCodingLangMenuOpen(false);
      setIsDraftingGrillMe(true);
      setTextForCurrentDraft(stripped);
      setCursorPosition(stripped.length);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      focusComposerAt(stripped.length, true);
      return;
    }

    if (command.id === "learn") {
      const stripped = replaceTriggerToken(visibleText, activeTrigger, "").nextText.trim();
      onCancelGoalDraft?.();
      setIsDraftingPlan(false);
      setIsDraftingGrillMe(false);
      setIsDraftingReview(false);
      setIsDraftingFlashcards(false);
      setIsDraftingCoding(false);
      setIsCodingLangMenuOpen(false);
      setIsDraftingLearn(true);
      setTextForCurrentDraft(stripped);
      setCursorPosition(stripped.length);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      focusComposerAt(stripped.length, true);
      return;
    }

    if (command.id === "review") {
      const stripped = replaceTriggerToken(visibleText, activeTrigger, "").nextText.trim();
      onCancelGoalDraft?.();
      onChangeSwarmMode?.("plan");
      setIsDraftingPlan(false);
      setIsDraftingGrillMe(false);
      setIsDraftingLearn(false);
      setIsDraftingTeachback(false);
      setIsDraftingPractice(false);
      setIsDraftingDebug(false);
      setIsDraftingBoost(false);
      setIsDraftingFlashcards(false);
      setIsDraftingCoding(false);
      setIsCodingLangMenuOpen(false);
      setIsDraftingReview(true);
      setTextForCurrentDraft(stripped);
      setCursorPosition(stripped.length);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      focusComposerAt(stripped.length, true);
      return;
    }

    if (command.id === "boost") {
      const stripped = replaceTriggerToken(visibleText, activeTrigger, "").nextText.trim();
      onCancelGoalDraft?.();
      onChangeSwarmMode?.("auto");
      onChangeEffort?.("High");
      setIsDraftingPlan(false);
      setIsDraftingGrillMe(false);
      setIsDraftingLearn(false);
      setIsDraftingTeachback(false);
      setIsDraftingPractice(false);
      setIsDraftingDebug(false);
      setIsDraftingReview(false);
      setIsDraftingBrowser(false);
      setIsDraftingFlashcards(false);
      setIsDraftingCoding(false);
      setIsCodingLangMenuOpen(false);
      setIsDraftingBoost(true);
      setTextForCurrentDraft(stripped);
      setCursorPosition(stripped.length);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      focusComposerAt(stripped.length, true);
      return;
    }

    if (command.id === "browser") {
      const stripped = replaceTriggerToken(visibleText, activeTrigger, "").nextText.trim();
      onCancelGoalDraft?.();
      onChangeSwarmMode?.("auto");
      setIsDraftingPlan(false);
      setIsDraftingGrillMe(false);
      setIsDraftingLearn(false);
      setIsDraftingTeachback(false);
      setIsDraftingPractice(false);
      setIsDraftingDebug(false);
      setIsDraftingReview(false);
      setIsDraftingBoost(false);
      setIsDraftingFlashcards(false);
      setIsDraftingCoding(false);
      setIsCodingLangMenuOpen(false);
      setIsDraftingBrowser(true);
      setTextForCurrentDraft(stripped);
      setCursorPosition(stripped.length);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      focusComposerAt(stripped.length, true);
      return;
    }

    if ((SLASH_DIRECTIVE_IDS as readonly string[]).includes(command.id)) {
      const stripped = replaceTriggerToken(visibleText, activeTrigger, "").nextText;
      const directive = buildSlashDirectivePrompt(command.id as SlashDirectiveId, stripped);
      setIsDraftingPlan(false);
      setIsDraftingGrillMe(false);
      setIsDraftingCoding(false);
      setIsCodingLangMenuOpen(false);
      applySlashDirectiveSideEffects(directive);
      setTextForCurrentDraft(directive.text);
      setCursorPosition(directive.cursor);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      focusComposerAt(directive.cursor, true);
      return;
    }

    if (command.id === "flashcards") {
      const stripped = replaceTriggerToken(visibleText, activeTrigger, "").nextText.trimStart();
      onCancelGoalDraft?.();
      setIsDraftingPlan(false);
      setIsDraftingGrillMe(false);
      setIsDraftingCoding(false);
      setIsCodingLangMenuOpen(false);
      setIsDraftingFlashcards(true);
      setTextForCurrentDraft(stripped);
      setCursorPosition(stripped.length);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      onSelectTeachingPracticeMode?.("flashcards");
      focusComposerAt(stripped.length, true);
      return;
    }

    if (command.id === "coding") {
      const stripped = replaceTriggerToken(visibleText, activeTrigger, "").nextText.trimStart();
      onCancelGoalDraft?.();
      setIsDraftingPlan(false);
      setIsDraftingGrillMe(false);
      setIsDraftingFlashcards(false);
      setIsDraftingCoding(true);
      setIsCodingLangMenuOpen(false);
      setTextForCurrentDraft(stripped);
      setCursorPosition(stripped.length);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      onSelectTeachingPracticeMode?.("coding");
      focusComposerAt(stripped.length, true);
      return;
    }

    if (command.id === "teachback") {
      const stripped = replaceTriggerToken(visibleText, activeTrigger, "").nextText.trim();
      onCancelGoalDraft?.();
      setIsDraftingPlan(false);
      setIsDraftingGrillMe(false);
      setIsDraftingLearn(false);
    setIsDraftingReview(false);
      setIsDraftingFlashcards(false);
      setIsDraftingCoding(false);
      setIsCodingLangMenuOpen(false);
      setIsDraftingTeachback(true);
      setTextForCurrentDraft(stripped);
      setCursorPosition(stripped.length);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      onSelectTeachingPracticeMode?.("teachback");
      focusComposerAt(stripped.length, true);
      return;
    }

    if (command.id === "practice") {
      const stripped = replaceTriggerToken(visibleText, activeTrigger, "").nextText.trim();
      onCancelGoalDraft?.();
      setIsDraftingPlan(false);
      setIsDraftingGrillMe(false);
      setIsDraftingLearn(false);
    setIsDraftingReview(false);
      setIsDraftingTeachback(false);
      setIsDraftingFlashcards(false);
      setIsDraftingCoding(false);
      setIsCodingLangMenuOpen(false);
      setIsDraftingPractice(true);
      setTextForCurrentDraft(stripped);
      setCursorPosition(stripped.length);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      onSelectTeachingPracticeMode?.("practice");
      focusComposerAt(stripped.length, true);
      return;
    }

    if (command.id === "debug") {
      const stripped = replaceTriggerToken(visibleText, activeTrigger, "").nextText.trim();
      onCancelGoalDraft?.();
      setIsDraftingPlan(false);
      setIsDraftingGrillMe(false);
      setIsDraftingLearn(false);
    setIsDraftingReview(false);
      setIsDraftingTeachback(false);
      setIsDraftingPractice(false);
      setIsDraftingFlashcards(false);
      setIsDraftingCoding(false);
      setIsCodingLangMenuOpen(false);
      setIsDraftingDebug(true);
      setTextForCurrentDraft(stripped);
      setCursorPosition(stripped.length);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      onSelectTeachingPracticeMode?.("debug");
      focusComposerAt(stripped.length, true);
      return;
    }

    if (
      command.id === "teaching" ||
      command.id === "diagnose" ||
      command.id === "sql" ||
      command.id === "notes" ||
      command.id === "draw"
    ) {
      const { nextText, nextCursor } = replaceTriggerToken(
        visibleText,
        activeTrigger,
        `/${command.id} `
      );
      setTextForCurrentDraft(nextText);
      setCursorPosition(nextCursor);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      onSelectTeachingPracticeMode?.(command.id);
      focusComposerAt(nextCursor, true);
      return;
    }

    if (command.id === "plan") {
      onChangeSwarmMode?.("plan");
      onCancelGoalDraft?.();
      setIsDraftingGrillMe(false);
      setIsDraftingFlashcards(false);
      setIsDraftingCoding(false);
      setIsCodingLangMenuOpen(false);
      setIsDraftingPlan(true);
      const { nextText } = replaceTriggerToken(visibleText, activeTrigger, "");
      const cleaned = nextText.trimStart();
      setTextForCurrentDraft(cleaned);
      setCursorPosition(cleaned.length);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      focusComposerAt(cleaned.length, true);
      return;
    }

    const { nextText, nextCursor } = replaceTriggerToken(visibleText, activeTrigger, "");
    setTextForCurrentDraft(nextText);
    setCursorPosition(nextCursor);
    setDismissedTriggerKey(null);
    setMenuActiveIndex(0);

    let opensExternalUi = false;
    switch (command.id) {
      case "new":
        onNewChat?.();
        break;
      case "temp":
        onToggleTemporaryChat?.();
        break;
      case "compact":
        onCompactContext?.(nextText.trim() || undefined);
        break;
      case "auto":
        onChangeSwarmMode?.("auto");
        break;
      case "swarm":
        onChangeSwarmMode?.("swarm");
        break;
      case "direct":
        onChangeSwarmMode?.("off");
        break;
      case "files":
        opensExternalUi = true;
        fileInputRef.current?.click();
        break;
      case "skills":
        opensExternalUi = true;
        if (onOpenSkillsModal) {
          onOpenSkillsModal();
        } else {
          onOpenSkills?.();
        }
        break;
      case "projects":
        opensExternalUi = true;
        onOpenProjects?.();
        break;
      case "providers":
        opensExternalUi = true;
        onOpenProviders?.();
        break;
      case "model":
        opensExternalUi = true;
        setIsModelCatalogOpen(true);
        break;
      case "plugins":
        opensExternalUi = true;
        onOpenPlugins?.();
        break;
      case "benchmarks":
        opensExternalUi = true;
        onOpenBenchmarks?.();
        break;
      case "export":
        onExportChat?.();
        break;
      case "find":
        opensExternalUi = true;
        onOpenFind?.();
        break;
      case "instructions":
        opensExternalUi = true;
        onOpenCustomInstructions?.();
        break;
      case "schedule":
        opensExternalUi = true;
        onOpenSchedulePrompt?.(nextText.trim());
        break;
    }

    focusComposerAt(nextCursor, !opensExternalUi);
  };

  const selectMentionItem = (item: ComposerMentionItem) => {
    if (
      !activeTrigger ||
      activeTrigger.kind !== "mention" ||
      !draftBelongsToCurrentIdentity ||
      !isCurrentDraftIdentity(userId, userGeneration) ||
      currentUserIdRef.current !== userId
    ) {
      return;
    }

    if (item.action === "attach_file") {
      const { nextText, nextCursor } = replaceTriggerToken(visibleText, activeTrigger, "");
      setTextForCurrentDraft(nextText);
      setCursorPosition(nextCursor);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      fileInputRef.current?.click();
      focusComposerAt(nextCursor, false);
      return;
    }

    if (item.action === "open_skills") {
      const { nextText, nextCursor } = replaceTriggerToken(visibleText, activeTrigger, "");
      setTextForCurrentDraft(nextText);
      setCursorPosition(nextCursor);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      if (onOpenSkillsModal) {
        onOpenSkillsModal();
      } else {
        onOpenSkills?.();
      }
      focusComposerAt(nextCursor, false);
      return;
    }

    if (item.attachment) {
      const nextAttachment = item.attachment;
      if (!attachmentsRef.current.some((att) => att.id === nextAttachment.id)) {
        setAttachments((current) =>
          current.some((att) => att.id === nextAttachment.id)
            ? current
            : [...current, nextAttachment]
        );
      }
    }

    const { nextText, nextCursor } = replaceTriggerToken(
      visibleText,
      activeTrigger,
      item.insertText
    );
    setTextForCurrentDraft(nextText);
    setCursorPosition(nextCursor);
    setDismissedTriggerKey(null);
    setMenuActiveIndex(0);
    focusComposerAt(nextCursor, true);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isAutocompleteOpen && activeTrigger) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (rawTriggerKey) {
          setDismissedTriggerKey(rawTriggerKey);
        }
        return;
      }

      if (currentAutocompleteCount > 0) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setMenuActiveIndex(
            (prev) => (Math.min(prev, currentAutocompleteCount - 1) + 1) % currentAutocompleteCount
          );
          return;
        }

        if (e.key === "ArrowUp") {
          e.preventDefault();
          setMenuActiveIndex(
            (prev) =>
              (Math.min(prev, currentAutocompleteCount - 1) - 1 + currentAutocompleteCount) %
              currentAutocompleteCount
          );
          return;
        }

        if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing)) {
          e.preventDefault();
          if (activeTrigger.kind === "slash") {
            const activeCommand = slashCommands[clampedActiveIndex];
            if (activeCommand && !activeCommand.disabled) {
              executeSlashCommand(activeCommand);
            }
          } else {
            const activeMention = mentionItems[clampedActiveIndex];
            if (activeMention) {
              selectMentionItem(activeMention);
            }
          }
          return;
        }
      }
    }

    if (
      e.key === "Tab" &&
      !e.shiftKey &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.nativeEvent.isComposing &&
      showSwarmSelector &&
      onChangeSwarmMode
    ) {
      e.preventDefault();
      const currentIndex = SWARM_MODE_OPTIONS.findIndex((option) => option.mode === swarmMode);
      const nextOption =
        SWARM_MODE_OPTIONS[(currentIndex + 1) % SWARM_MODE_OPTIONS.length] ?? SWARM_MODE_OPTIONS[0];
      onChangeSwarmMode(nextOption.mode);
      return;
    }

    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.nativeEvent.isComposing) {
      const el = e.currentTarget;
      const selectionStart = el.selectionStart ?? text.length;
      const selectionEnd = el.selectionEnd ?? text.length;
      if (
        canNavigateHistoryOnKey(
          e.key,
          text,
          selectionStart,
          selectionEnd,
          promptHistoryNavRef.current.index >= 0
        )
      ) {
        const step = navigatePromptHistory(
          { entries: promptHistoryEntries, ...promptHistoryNavRef.current },
          e.key === "ArrowUp" ? "up" : "down",
          text
        );
        if (step) {
          e.preventDefault();
          promptHistoryNavRef.current = { index: step.index, draft: step.draft };
          setText(step.text);
          setCursorPosition(step.text.length);
          window.requestAnimationFrame(() => {
            if (!textareaRef.current) return;
            const len = step.text.length;
            textareaRef.current.setSelectionRange(len, len);
          });
          return;
        }
      }
    }

    if (
      e.key === "Tab" &&
      e.shiftKey &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !isAutocompleteOpen &&
      !chapterContextLabel &&
      onChangeSwarmMode
    ) {
      e.preventDefault();
      if (isDraftingPlan) {
        setIsDraftingPlan(false);
        onChangeSwarmMode("auto");
      } else {
        onCancelGoalDraft?.();
        setIsDraftingGrillMe(false);
        setIsDraftingFlashcards(false);
        setIsDraftingCoding(false);
        setIsCodingLangMenuOpen(false);
        setIsDraftingPlan(true);
        onChangeSwarmMode("plan");
      }
      return;
    }

    if (
      isDraftingPlan &&
      !visibleText &&
      e.key === "Backspace" &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      setIsDraftingPlan(false);
      onChangeSwarmMode?.("auto");
      return;
    }

    if (
      isDraftingGrillMe &&
      !visibleText &&
      e.key === "Backspace" &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      setIsDraftingGrillMe(false);
      onChangeSwarmMode?.("auto");
      return;
    }

    if (
      isDraftingLearn &&
      !visibleText &&
      e.key === "Backspace" &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      setIsDraftingLearn(false);
    setIsDraftingReview(false);
      return;
    }

    if (
      isDraftingTeachback &&
      !visibleText &&
      e.key === "Backspace" &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      setIsDraftingTeachback(false);
      return;
    }

    if (
      isDraftingPractice &&
      !visibleText &&
      e.key === "Backspace" &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      setIsDraftingPractice(false);
      return;
    }

    if (
      isDraftingDebug &&
      !visibleText &&
      e.key === "Backspace" &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      setIsDraftingDebug(false);
      return;
    }

    if (
      isDraftingReview &&
      !visibleText &&
      e.key === "Backspace" &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      setIsDraftingReview(false);
      return;
    }

    if (
      isDraftingBoost &&
      !visibleText &&
      e.key === "Backspace" &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      setIsDraftingBoost(false);
      return;
    }

    if (
      isDraftingBrowser &&
      !visibleText &&
      e.key === "Backspace" &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      setIsDraftingBrowser(false);
      return;
    }

    if (
      isDraftingFlashcards &&
      !visibleText &&
      e.key === "Backspace" &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      setIsDraftingFlashcards(false);
      return;
    }

    if (
      isDraftingCoding &&
      !visibleText &&
      e.key === "Backspace" &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      setIsDraftingCoding(false);
      setIsCodingLangMenuOpen(false);
      return;
    }

    if (
      isDraftingGoal &&
      !visibleText &&
      e.key === "Backspace" &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      onCancelGoalDraft?.();
      return;
    }

    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!isThinking || onQueueMessage) handleSubmit();
    }
  };

  const checkingAccountRef = useRef(false);
  const submitAfterAccountCheckRef = useRef<() => void>(() => undefined);
  const emptyComposer = () => {
    clearText();
    setIsDraftingPlan(false);
    setIsDraftingGrillMe(false);
    setIsDraftingLearn(false);
    setIsDraftingReview(false);
    setIsDraftingTeachback(false);
    setIsDraftingPractice(false);
    setIsDraftingDebug(false);
    setIsDraftingReview(false);
    setIsDraftingBoost(false);
    setIsDraftingBrowser(false);
    setIsDraftingFlashcards(false);
    setIsDraftingCoding(false);
    setIsCodingLangMenuOpen(false);
    setCursorPosition(0);
    setDismissedTriggerKey(null);
    setMenuActiveIndex(0);
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  const handleSubmit = (options: { accountChecked?: boolean } = {}) => {
    if (checkingAccountRef.current) return;
    const queueing = isThinking && Boolean(onQueueMessage);
    if (
      !draftBelongsToCurrentIdentity ||
      !isCurrentDraftIdentity(userId, userGeneration) ||
      currentUserIdRef.current !== userId ||
      isSendDisabled
    ) {
      return;
    }
    const trimmed = text.trim();
    const btwMatch = trimmed.match(/^\/(?:btw|side)(?:\s+([\s\S]*))?$/i);
    if (btwMatch) {
      if (!onOpenBtwSideQuestion) return;
      const sideQuestion = btwMatch[1]?.trim() || undefined;
      emptyComposer();
      onOpenBtwSideQuestion(sideQuestion);
      return;
    }
    const scheduleMatch = trimmed.match(/^\/schedule(?:\s+([\s\S]*))?$/i);
    if (scheduleMatch) {
      if (!onOpenSchedulePrompt) return;
      const initialSchedulePrompt = scheduleMatch[1]?.trim() ?? "";
      emptyComposer();
      onOpenSchedulePrompt(initialSchedulePrompt);
      return;
    }
    // An agent gets text only. With files or quotes the message goes to Sara, who can pass it on.
    const agentMessage =
      onMessageAgent && attachments.length === 0 && quotes.length === 0 && !isReadingFiles
        ? readAgentMessage(trimmed, agents)
        : null;
    if (agentMessage) {
      if (onMessageAgent!(agentMessage.agent.id, agentMessage.prompt)) emptyComposer();
      return;
    }
    const directSlashActions: Record<string, (() => void) | undefined> = {
      "/new": onNewChat,
      "/temp": onToggleTemporaryChat,
      "/clear": () => {
        setAttachments((previous) => {
          revokeChatAttachmentPreviewUrls(previous);
          return [];
        });
        attachmentsRef.current = [];
        setFileError("");
        setFileReadProgress(null);
      },
      "/auto": onChangeSwarmMode ? () => onChangeSwarmMode("auto") : undefined,
      "/swarm": onChangeSwarmMode ? () => onChangeSwarmMode("swarm") : undefined,
      "/direct": onChangeSwarmMode ? () => onChangeSwarmMode("off") : undefined,
      "/files": () => fileInputRef.current?.click(),
      "/skills": onOpenSkillsModal ?? onOpenSkills,
      "/projects": onOpenProjects,
      "/providers": onOpenProviders,
      "/plugins": onOpenPlugins,
      "/benchmarks": onOpenBenchmarks,
      "/export": onExportChat,
      "/find": onOpenFind,
      "/instructions": onOpenCustomInstructions,
      "/model": () => setIsModelCatalogOpen(true),
    };
    const directActionKey = trimmed.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(directSlashActions, directActionKey)) {
      const directAction = directSlashActions[directActionKey];
      if (!directAction) return;
      emptyComposer();
      directAction();
      return;
    }
    if ((isThinking && !queueing) || (queueing && isQueueFull) || isReadingFiles) {
      return;
    }
    if (
      attachments.some((attachment) => Boolean(attachment.base64Data)) &&
      !selectedModelSupportsImages
    ) {
      return;
    }
    if (!trimmed && attachments.length === 0 && quotes.length === 0) {
      if (showNextPracticeProblemMorph && onNextPracticeProblem) {
        onNextPracticeProblem();
      }
      return;
    }
    const compactMatch = trimmed.match(/^\/compact(?:\s+([\s\S]*))?$/i);
    if (compactMatch) {
      if (!onCompactContext || isThinking || !canCompactContext) return;
      const compactFocus = compactMatch[1]?.trim() || undefined;
      clearText();
      setCursorPosition(0);
      setDismissedTriggerKey(null);
      setMenuActiveIndex(0);
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
      onCompactContext(compactFocus);
      return;
    }
    const goalCommand = onGoalAction ? parseGoalCommand(trimmed) : null;
    if (goalCommand && onGoalAction) {
      if (goalCommand.kind !== "set") {
        emptyComposer();
        onGoalAction(goalCommand);
        return;
      }
      // For `/goal <objective>`, create/replace the durable goal and send the clean objective text.
      if (
        supportsEffort &&
        onChangeEffort &&
        (selectedEffort === "Low" || selectedEffort === "Medium")
      ) {
        onChangeEffort("High");
      }
      onGoalAction(goalCommand);
      const submissionEffort = supportsEffort ? "High" : undefined;
      const didSend = (queueing ? onQueueMessage! : onSendMessage)(
        goalCommand.objective,
        selectedModel,
        submissionEffort,
        attachments
      );
      if (didSend === false) return;
      emptyComposer();
      return;
    }
    if (isDraftingGoal && onGoalAction && trimmed) {
      onGoalAction({ kind: "set", objective: trimmed });
      onCancelGoalDraft?.();
      const submissionEffort = supportsEffort ? "High" : undefined;
      const didSend = (queueing ? onQueueMessage! : onSendMessage)(
        trimmed,
        selectedModel,
        submissionEffort,
        attachments
      );
      if (didSend === false) return;
      emptyComposer();
      return;
    }
    const directSlashCommand = parseDirectSubmitSlashCommand(trimmed);
    if (directSlashCommand) {
      applySlashDirectiveSideEffects(directSlashCommand);
      if (directSlashCommand.id === "plan" && directSlashCommand.action === "prefill") {
        onCancelGoalDraft?.();
        setIsDraftingGrillMe(false);
        setIsDraftingCoding(false);
        setIsCodingLangMenuOpen(false);
        setIsDraftingPlan(true);
        clearText();
        setCursorPosition(0);
        setDismissedTriggerKey(null);
        setMenuActiveIndex(0);
        focusComposerAt(0, true);
        return;
      }
      if (directSlashCommand.id === "grill-me" && directSlashCommand.action === "prefill") {
        onCancelGoalDraft?.();
        setIsDraftingPlan(false);
        setIsDraftingLearn(false);
    setIsDraftingReview(false);
        setIsDraftingFlashcards(false);
        setIsDraftingCoding(false);
        setIsCodingLangMenuOpen(false);
        setIsDraftingGrillMe(true);
        onChangeSwarmMode?.("plan");
        clearText();
        setCursorPosition(0);
        setDismissedTriggerKey(null);
        setMenuActiveIndex(0);
        focusComposerAt(0, true);
        return;
      }
      if (directSlashCommand.id === "learn" && directSlashCommand.action === "prefill") {
        onCancelGoalDraft?.();
        setIsDraftingPlan(false);
        setIsDraftingGrillMe(false);
        setIsDraftingReview(false);
        setIsDraftingFlashcards(false);
        setIsDraftingCoding(false);
        setIsCodingLangMenuOpen(false);
        setIsDraftingLearn(true);
        clearText();
        setCursorPosition(0);
        setDismissedTriggerKey(null);
        setMenuActiveIndex(0);
        focusComposerAt(0, true);
        return;
      }
      if (directSlashCommand.id === "review" && directSlashCommand.action === "prefill") {
        onCancelGoalDraft?.();
        onChangeSwarmMode?.("plan");
        setIsDraftingPlan(false);
        setIsDraftingGrillMe(false);
        setIsDraftingLearn(false);
        setIsDraftingTeachback(false);
        setIsDraftingPractice(false);
        setIsDraftingDebug(false);
        setIsDraftingBoost(false);
        setIsDraftingFlashcards(false);
        setIsDraftingCoding(false);
        setIsCodingLangMenuOpen(false);
        setIsDraftingReview(true);
        clearText();
        setCursorPosition(0);
        setDismissedTriggerKey(null);
        setMenuActiveIndex(0);
        focusComposerAt(0, true);
        return;
      }
      if (directSlashCommand.id === "boost" && directSlashCommand.action === "prefill") {
        onCancelGoalDraft?.();
        onChangeSwarmMode?.("auto");
        onChangeEffort?.("High");
        setIsDraftingPlan(false);
        setIsDraftingGrillMe(false);
        setIsDraftingLearn(false);
        setIsDraftingTeachback(false);
        setIsDraftingPractice(false);
        setIsDraftingDebug(false);
        setIsDraftingReview(false);
        setIsDraftingBrowser(false);
        setIsDraftingFlashcards(false);
        setIsDraftingCoding(false);
        setIsCodingLangMenuOpen(false);
        setIsDraftingBoost(true);
        clearText();
        setCursorPosition(0);
        setDismissedTriggerKey(null);
        setMenuActiveIndex(0);
        focusComposerAt(0, true);
        return;
      }
      if (directSlashCommand.id === "browser" && directSlashCommand.action === "prefill") {
        onCancelGoalDraft?.();
        onChangeSwarmMode?.("auto");
        setIsDraftingPlan(false);
        setIsDraftingGrillMe(false);
        setIsDraftingLearn(false);
        setIsDraftingTeachback(false);
        setIsDraftingPractice(false);
        setIsDraftingDebug(false);
        setIsDraftingReview(false);
        setIsDraftingBoost(false);
        setIsDraftingFlashcards(false);
        setIsDraftingCoding(false);
        setIsCodingLangMenuOpen(false);
        setIsDraftingBrowser(true);
        clearText();
        setCursorPosition(0);
        setDismissedTriggerKey(null);
        setMenuActiveIndex(0);
        focusComposerAt(0, true);
        return;
      }
      if (directSlashCommand.action === "prefill") {
        setTextForCurrentDraft(directSlashCommand.text);
        setCursorPosition(directSlashCommand.cursor);
        setDismissedTriggerKey(null);
        setMenuActiveIndex(0);
        focusComposerAt(directSlashCommand.cursor, true);
        return;
      }
    }
    const imageCount = attachments.filter((a) => Boolean(a.base64Data)).length;
    const fallbackText =
      quotes.length > 0 && attachments.length === 0
        ? "Please respond to the quoted passage."
        : imageCount > 1
          ? "Please analyze these images."
          : imageCount === 1
            ? "Please analyze this image."
            : "Please review the attached file(s).";
    for (const attachment of attachments) {
      if (attachment.previewUrl?.startsWith("blob:")) {
        transferredPreviewUrlsRef.current.add(attachment.previewUrl);
      }
    }
    const rawSubmissionText =
      directSlashCommand?.id === "grill-me" && directSlashCommand.action === "send"
        ? `/grill-me ${trimmed.replace(/^\/grill-me\b\s*/i, "")}`
        : directSlashCommand?.id === "learn" && directSlashCommand.action === "send"
          ? `/learn ${trimmed.replace(/^\/learn\b\s*/i, "")}`
          : directSlashCommand?.id === "review" && directSlashCommand.action === "send"
            ? `/review ${trimmed.replace(/^\/review\b\s*/i, "")}`
            : directSlashCommand?.id === "boost" && directSlashCommand.action === "send"
              ? `/boost ${trimmed.replace(/^\/boost\b\s*/i, "")}`
              : directSlashCommand?.id === "browser" && directSlashCommand.action === "send"
                ? `/browser ${trimmed.replace(/^\/browser?\b\s*/i, "")}`
                : (directSlashCommand?.text ?? trimmed);
    const grillMeDraftText =
      !directSlashCommand && isDraftingGrillMe
        ? rawSubmissionText
          ? `/grill-me ${rawSubmissionText.replace(/^\/grill-me\b\s*/i, "")}`
          : "/grill-me"
        : rawSubmissionText;
    const learnDraftText =
      !directSlashCommand && isDraftingLearn
        ? grillMeDraftText
          ? `/learn ${grillMeDraftText.replace(/^\/learn\b\s*/i, "")}`
          : "/learn"
        : grillMeDraftText;
    const teachbackDraftText =
      !directSlashCommand && isDraftingTeachback
        ? learnDraftText
          ? `/teachback ${learnDraftText.replace(/^\/teachback\b\s*/i, "")}`
          : "/teachback"
        : learnDraftText;
    const practiceDraftText =
      !directSlashCommand && isDraftingPractice
        ? teachbackDraftText
          ? `/practice ${teachbackDraftText.replace(/^\/practice\b\s*/i, "")}`
          : "/practice"
        : teachbackDraftText;
    const debugDraftText =
      !directSlashCommand && isDraftingDebug
        ? practiceDraftText
          ? `/debug ${practiceDraftText.replace(/^\/debug\b\s*/i, "")}`
          : "/debug"
        : practiceDraftText;
    const reviewDraftText =
      !directSlashCommand && isDraftingReview
        ? debugDraftText
          ? `/review ${debugDraftText.replace(/^\/review\b\s*/i, "")}`
          : "/review"
        : debugDraftText;
    const boostDraftText =
      !directSlashCommand && isDraftingBoost
        ? reviewDraftText
          ? `/boost ${reviewDraftText.replace(/^\/boost\b\s*/i, "")}`
          : "/boost"
        : reviewDraftText;
    const browserDraftText =
      !directSlashCommand && isDraftingBrowser
        ? boostDraftText
          ? `/browser ${boostDraftText.replace(/^\/browser?\b\s*/i, "")}`
          : "/browser"
        : boostDraftText;
    const flashcardsDraftText =
      !directSlashCommand && isDraftingFlashcards
        ? browserDraftText
          ? `/flashcards ${browserDraftText.replace(/^\/flashcards\b\s*/i, "")}`
          : "/flashcards"
        : browserDraftText;
    const codingDraftText =
      !directSlashCommand && isDraftingCoding
        ? flashcardsDraftText
          ? `/coding ${flashcardsDraftText.replace(/^\/coding\b\s*/i, "")}`
          : "/coding"
        : flashcardsDraftText;
    const submissionText =
      !directSlashCommand && selectedCodingLanguage && CODING_DRAFT_PATTERN.test(codingDraftText)
        ? appendCodingLanguageIfMissing(codingDraftText, selectedCodingLanguage)
        : codingDraftText;
    // onChangeEffort only lands on the next render, so a boosting directive raises this send directly.
    const submissionEffort = supportsEffort
      ? directSlashCommand?.recommendedReasoningBoost
        ? "High"
        : selectedEffort
      : undefined;
    // Ask here, while the composer still holds the images: declining keeps the text and the
    // attachments. Images approved now are not asked about again when the request is sent.
    const imagesToSend = localModelConfig?.enabled
      ? []
      : attachments.filter((a) => Boolean(a.base64Data));
    if (
      !options.accountChecked &&
      userId &&
      shouldCheckAccountBeforeSendingImages(imagesToSend.length)
    ) {
      // This device's copy says off, but redaction may have been turned on on another device:
      // check the account first, then submit again with whatever the composer holds by then.
      checkingAccountRef.current = true;
      void syncPiiRedactionFromAccount(userId).finally(() => {
        checkingAccountRef.current = false;
        submitAfterAccountCheckRef.current();
      });
      return;
    }
    if (!confirmUnredactedImages(new Headers(), imagesToSend)) {
      setFileError("Not sent: PII redaction is on, and images can't be redacted.");
      return;
    }
    const submit = queueing ? onQueueMessage! : onSendMessage;
    const didSend = submit(
      submissionText || fallbackText,
      selectedModel,
      submissionEffort,
      attachments
    );
    if (didSend === false) return;
    if (trimmed) {
      setPromptHistoryEntries((previous) => {
        const next = prependPromptHistory(previous, trimmed);
        savePromptHistory(userId, next);
        return next;
      });
    }
    if (hasActivePromptGenieReview(genieState)) {
      const latestUpgraded = genieState.history[genieState.history.length - 1] ?? null;
      recordPromptGenieSubmitSignal(userId, genieState.appliedPresetId, latestUpgraded, trimmed);
    }
    genieAbortControllerRef.current?.abort();
    genieAbortControllerRef.current = null;
    dispatchGenie({ type: "CLEAR_ON_SUBMIT_OR_CLEAR" });
    promptHistoryNavRef.current = { index: -1, draft: "" };
    clearText();
    setIsDraftingPlan(false);
    setIsDraftingGrillMe(false);
    setIsDraftingLearn(false);
    setIsDraftingReview(false);
    setIsDraftingTeachback(false);
    setIsDraftingPractice(false);
    setIsDraftingDebug(false);
    setIsDraftingReview(false);
    setIsDraftingBoost(false);
    setIsDraftingBrowser(false);
    setIsDraftingFlashcards(false);
    setIsDraftingCoding(false);
    setIsCodingLangMenuOpen(false);
    setCursorPosition(0);
    setDismissedTriggerKey(null);
    setMenuActiveIndex(0);
    setAttachments([]);
    setFileError("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };
  useEffect(() => {
    submitAfterAccountCheckRef.current = () => handleSubmit({ accountChecked: true });
  });

  const handleRemoveAttachment = (fileId: string) => {
    if (
      !draftBelongsToCurrentIdentity ||
      !isCurrentDraftIdentity(userId, userGeneration) ||
      currentUserIdRef.current !== userId
    )
      return;
    const removed = attachmentsRef.current.find((attachment) => attachment.id === fileId);
    if (removed) revokeChatAttachmentPreviewUrls([removed]);
    const remaining = attachmentsRef.current.filter((attachment) => attachment.id !== fileId);
    attachmentsRef.current = remaining;
    setAttachments(remaining);
    setFileError("");
    setFileReadProgress(null);
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (
      !draftBelongsToCurrentIdentity ||
      !isCurrentDraftIdentity(userId, userGeneration) ||
      currentUserIdRef.current !== userId ||
      !files?.length ||
      isReadingFiles
    )
      return;
    const requestUserId = userId;
    const requestUserGeneration = userGeneration;
    const requestScopeId = draftScopeId;
    setIsReadingFiles(true);
    setFileError("");
    try {
      const result = await readChatAttachments(
        Array.from(files),
        visibleAttachments,
        (progress) => {
          if (isCurrentDraftIdentity(requestUserId, requestUserGeneration, requestScopeId)) {
            setFileReadProgress(progress);
          }
        }
      );
      if (!isCurrentDraftIdentity(requestUserId, requestUserGeneration, requestScopeId)) {
        revokeChatAttachmentPreviewUrls(result.files);
        return;
      }
      setAttachments((current) => [...current, ...result.files]);
      setFileError(result.errors.join(" "));
    } catch {
      if (isCurrentDraftIdentity(requestUserId, requestUserGeneration, requestScopeId)) {
        setFileError(
          "One or more files could not be read. Try again with an image, PDF, or text file."
        );
      }
    } finally {
      if (isCurrentDraftIdentity(requestUserId, requestUserGeneration, requestScopeId)) {
        setIsReadingFiles(false);
        setFileReadProgress(null);
      }
    }
  };

  const currentModelName =
    selectedModel === "custom-model" && customModelId
      ? customModelId
      : (availableModels.find((m) => m.id === selectedModel)?.name ?? selectedModel);

  const selectedModelMeta = getModelMeta(selectedModel);

  const selectedModelSupportsImages = modelSupportsInput(selectedModel, "image");
  const hasImageAttachments = visibleAttachments.some((a) => Boolean(a.base64Data));
  const isImageCapabilityBlocked =
    hasImageAttachments && !selectedModelSupportsImages && !localModelConfig?.enabled;
  const estimatedAttachmentChars = visibleAttachments.reduce(
    (sum, file) => sum + (file.content ? file.content.length : Math.min(file.size ?? 0, 12_000)),
    0
  );
  const estimatedHistoryChars = (contextUsage?.usedTokens ?? 0) * 4;
  const selectedInMore =
    !selectedModelMeta.isFree &&
    selectedModel !== "custom-model" &&
    !hasKey(selectedModelMeta.provider)
      ? availableModels.find((m) => m.id === selectedModel)
      : undefined;
  // A configured custom model is selectable under its provider once that provider is connected.
  const configuredCustomModelId =
    customModelId.trim() && hasKey(customModelProvider) ? customModelId.trim() : "";
  const hasOpenRouterConnected = hasAccessToFreeModels || hasKey("openrouter") || hasKey("custom");
  const connectedProviderIds = useMemo(() => {
    const normalize = (provider: ProviderId): ProviderId =>
      provider === "custom" ? "openrouter" : provider;
    return [
      ...new Set([
        ...(hasOpenRouterConnected ? (["openrouter"] as const) : []),
        ...connectedProviderModels.map((model) => normalize(getModelMeta(model.id).provider)),
        ...PROVIDER_IDS.filter(
          (provider) =>
            !isProviderRetired(provider) &&
            PROVIDER_CATALOG[provider]?.modelListKind !== "agent" &&
            hasKey(provider) &&
            (discoveredModelsByProvider[provider]?.length ?? 0) > 0
        ).map(normalize),
        ...(configuredCustomModelId ? [normalize(customModelProvider)] : []),
      ]),
    ];
  }, [
    configuredCustomModelId,
    connectedProviderModels,
    customModelProvider,
    discoveredModelsByProvider,
    hasKey,
    hasOpenRouterConnected,
  ]);
  const composerProviderOptions = useMemo<ProviderFilterOption[]>(() => {
    const options: ProviderFilterOption[] = connectedProviderIds.map((id) => ({
      id,
      label: id === "openrouter" ? "OpenRouter" : PROVIDER_CATALOG[id].name,
      connected: true,
    }));
    if (!hasOpenRouterConnected && freeModels.length > 0) {
      options.push({ id: "openrouter", label: "OpenRouter", connected: false });
    }
    return options;
  }, [connectedProviderIds, freeModels.length, hasOpenRouterConnected]);
  const effectiveComposerProviderFilter: ProviderFilter =
    modelPickerProviderFilter !== "all" &&
    composerProviderOptions.some((opt) => opt.id === modelPickerProviderFilter)
      ? modelPickerProviderFilter
      : "all";
  const hasActiveComposerFilter =
    effectiveComposerProviderFilter !== "all" || modelPickerFilter !== "all";
  const showFallbackOpenRouter =
    !hasOpenRouterConnected &&
    modelPickerFilter !== "paid" &&
    freeModels.length > 0 &&
    (effectiveComposerProviderFilter === "all" || effectiveComposerProviderFilter === "openrouter");
  const filteredComposerSections = useMemo(() => {
    return connectedProviderIds
      .filter(
        (providerId) =>
          effectiveComposerProviderFilter === "all" ||
          providerId === effectiveComposerProviderFilter
      )
      .map((providerId) => {
        const isOpenRouter = providerId === "openrouter";
        const memberProviders: readonly ProviderId[] = isOpenRouter
          ? ["openrouter", "custom"]
          : [providerId];
        const providerLabel = isOpenRouter ? "OpenRouter" : PROVIDER_CATALOG[providerId].name;
        const catalogUpstreamIds = new Set<string>();
        const mergedCatalog = [
          ...(isOpenRouter ? freeModels : []),
          ...connectedProviderModels.filter((model) =>
            memberProviders.includes(getModelMeta(model.id).provider)
          ),
        ].filter((model) => {
          const upstreamId = getModelMeta(model.id).upstreamModelId.trim().toLowerCase();
          if (catalogUpstreamIds.has(upstreamId)) return false;
          catalogUpstreamIds.add(upstreamId);
          return true;
        });
        const matchingCatalog = mergedCatalog.filter((model) => {
          const isFree = isCatalogModelFree(getModelMeta(model.id));
          if (modelPickerFilter === "free") return isFree;
          if (modelPickerFilter === "paid") return !isFree;
          return true;
        });
        if (memberProviders.includes(customModelProvider) && configuredCustomModelId) {
          catalogUpstreamIds.add(configuredCustomModelId.toLowerCase());
        }
        const seenLiveIds = new Set<string>();
        const matchingLive: Array<{ id: string; name: string; sourceProviderId: ProviderId }> = [];
        for (const memberId of memberProviders) {
          if (PROVIDER_CATALOG[memberId]?.modelListKind === "agent") continue;
          for (const item of discoveredModelsByProvider[memberId] ?? []) {
            const normalizedItemId = item.id.trim().toLowerCase();
            if (catalogUpstreamIds.has(normalizedItemId) || seenLiveIds.has(normalizedItemId)) {
              continue;
            }
            const isFree = item.isFree ?? item.id.endsWith(":free");
            if (modelPickerFilter === "free" && !isFree) continue;
            if (modelPickerFilter === "paid" && isFree) continue;
            seenLiveIds.add(normalizedItemId);
            matchingLive.push({ id: item.id, name: item.name, sourceProviderId: memberId });
          }
        }
        const showCustomRow =
          memberProviders.includes(customModelProvider) &&
          Boolean(configuredCustomModelId) &&
          modelPickerFilter === "all";
        return {
          providerId,
          providerLabel,
          matchingCatalog,
          matchingLive,
          showCustomRow,
        };
      })
      .filter(
        (section) =>
          section.matchingCatalog.length > 0 ||
          section.matchingLive.length > 0 ||
          section.showCustomRow
      );
  }, [
    configuredCustomModelId,
    connectedProviderIds,
    connectedProviderModels,
    customModelProvider,
    discoveredModelsByProvider,
    effectiveComposerProviderFilter,
    freeModels,
    modelPickerFilter,
  ]);

  const showEffortSubmenu = (trigger: HTMLElement) => {
    if (modelMenuRef.current) {
      const menuBottom = pageRect(modelMenuRef.current).bottom;
      setEffortFlyoutBottomOffset(Math.max(0, menuBottom - pageRect(trigger).top + 8));
    }
    setActiveSubmenu("effort");
  };

  const handleModelSelection = (modelId: AiModelId) => {
    onChangeModel(modelId);
    setIsModelDropdownOpen(false);
    setIsModelCatalogOpen(false);
    setActiveSubmenu(null);
    setModelHoverCard(null);
  };

  const showSwarmSelector = !chapterContextLabel && Boolean(onChangeSwarmMode);
  const showNextPracticeProblemMorph = shouldShowNextPracticeProblemMorph({
    isThinking,
    isSendDisabled,
    hasChapterContext: Boolean(chapterContextLabel),
    hasOtherLearningMode: Boolean(
      drawMetadata ||
      notesMetadata ||
      codingMetadata ||
      debugMetadata ||
      teachbackMetadata ||
      sqlMetadata ||
      flashcardsMetadata
    ),
    teachingPracticeMetadata,
    hasNextPracticeProblemHandler: Boolean(onNextPracticeProblem),
    draftText: visibleText,
    attachmentCount: visibleAttachments.length,
    quoteCount: quotes.length,
  });
  const activeSwarmOption =
    SWARM_MODE_OPTIONS.find((option) => option.mode === swarmMode) ?? SWARM_MODE_OPTIONS[0];
  const showContextMeter = Boolean(
    !chapterContextLabel &&
    !isTemporaryChat &&
    contextUsage &&
    (contextUsage.messageCount > 0 || contextUsage.hasCheckpoint)
  );
  const contextMeter = useMemo(
    () =>
      contextUsage
        ? formatContextMeterSummary({
            usedTokens: contextUsage.usedTokens,
            limitTokens: contextUsage.limitTokens,
          })
        : null,
    [contextUsage]
  );

  useEffect(() => {
    if (!showContextMeter) setIsContextMenuOpen(false);
  }, [showContextMeter]);

  return (
    <>
      <div
        className="chat-composer-column select-none"
        data-testid={chapterContextLabel ? "chapter-composer" : undefined}
      >
        {queuedMessages.length > 0 && (
          <section
            aria-label="Queued follow-up messages"
            data-testid="chat-follow-up-queue"
            className="mb-2 space-y-1.5"
          >
            {queuedMessages.map((queuedMessage, index) => (
              <div
                key={queuedMessage.id}
                className="relative grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2.5 gap-y-1.5 rounded-[12px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-3 py-2.5 shadow-[0_2px_8px_rgba(15,23,42,0.04)] transition-colors sm:flex sm:gap-3"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center text-neutral-500">
                  <CornerDownRight size={17} aria-hidden="true" />
                </span>
                <span
                  className="min-w-0 flex-1 truncate text-sm text-neutral-800"
                  title={queuedMessage.text}
                >
                  {queuedMessage.text}
                </span>
                <div className="col-span-2 ml-auto flex items-center gap-1 sm:ml-auto sm:gap-1.5">
                  {onSendQueuedNow && (
                    <button
                      type="button"
                      onClick={() => onSendQueuedNow(queuedMessage.id)}
                      disabled={isDispatchPending || Boolean(queuedMessage.attachments?.length)}
                      aria-label={`Steer with queued message ${index + 1}`}
                      title={
                        queuedMessage.attachments?.length
                          ? "Messages with files are sent when this answer is done"
                          : "Sara reads this after the current step and keeps the work done so far"
                      }
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <CornerDownRight size={16} aria-hidden="true" />
                      {isDispatchPending ? "Starting…" : "Steer"}
                    </button>
                  )}
                  {onRemoveQueued && (
                    <button
                      type="button"
                      onClick={() => onRemoveQueued(queuedMessage.id)}
                      aria-label={`Remove queued message ${index + 1}`}
                      title="Remove queued message"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  )}
                  {onEditQueued && (
                    <div
                      className="relative flex h-8 w-8 shrink-0 items-center justify-center"
                      data-queued-menu
                    >
                      <button
                        type="button"
                        aria-label={`More actions for queued message ${index + 1}`}
                        aria-haspopup="menu"
                        aria-expanded={openQueuedMenuId === queuedMessage.id}
                        aria-controls={`queued-message-menu-${queuedMessage.id}`}
                        onClick={(event) => {
                          queuedMenuTriggerRef.current = event.currentTarget;
                          setOpenQueuedMenuId((current) =>
                            current === queuedMessage.id ? null : queuedMessage.id
                          );
                        }}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                      >
                        <MoreHorizontal size={17} aria-hidden="true" />
                      </button>
                      {openQueuedMenuId === queuedMessage.id && (
                        <div
                          id={`queued-message-menu-${queuedMessage.id}`}
                          role="menu"
                          className="absolute bottom-full right-0 z-50 mb-1 min-w-28 rounded-[10px] border-0 bg-[var(--surface-base,#ffffff)] p-1 shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_6px_20px_rgba(0,0,0,0.10)]"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenQueuedMenuId(null);
                              onEditQueued(queuedMessage.id);
                            }}
                            className="w-full rounded-[6px] px-2.5 py-1.5 text-left text-[12px] text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                          >
                            Edit
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </section>
        )}
        <div
          ref={composerShellRef}
          onDragEnter={(event) => {
            if (chapterContextLabel) return;
            if (!Array.from(event.dataTransfer.types).includes("Files")) return;
            event.preventDefault();
            setIsFileDragActive(true);
          }}
          onDragOver={(event) => {
            if (chapterContextLabel) return;
            if (Array.from(event.dataTransfer.types).includes("Files")) event.preventDefault();
          }}
          onDragLeave={(event) => {
            if (
              event.relatedTarget instanceof Node &&
              event.currentTarget.contains(event.relatedTarget)
            )
              return;
            setIsFileDragActive(false);
          }}
          onDrop={(event) => {
            if (chapterContextLabel) return;
            if (!Array.from(event.dataTransfer.types).includes("Files")) return;
            event.preventDefault();
            setIsFileDragActive(false);
            void handleFilesSelected(event.dataTransfer.files);
          }}
          data-testid="chat-composer-shell"
          className={`relative flex flex-col gap-0 rounded-xl bg-[var(--surface-raised,#ffffff)] transition-colors duration-150 sm:min-h-[88px] ${
            chapterContextLabel
              ? "border-0 bg-[var(--surface-inset,#f5f5f5)] shadow-none"
              : "border border-[var(--border-weak,#e7e7e7)] bg-[var(--surface-raised,#ffffff)] shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus-within:border-[var(--theme-focus-ring,#dcdcdc)]"
          } ${isFileDragActive ? "bg-blue-500/10 ring-2 ring-blue-500/40 border-blue-400" : ""}`}
        >
          {genieState.isUpgrading && (
            <div
              aria-hidden="true"
              data-testid="composer-refine-hairline-track"
              className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[1.5px] overflow-hidden rounded-t-xl"
            >
              <div
                data-testid="composer-refine-hairline"
                className="sara-refine-hairline h-full w-1/3"
              />
            </div>
          )}
          {/* Hidden file input for plus/attachment */}
          <input
            type="file"
            ref={fileInputRef}
            className="hidden"
            disabled={visibleIsReadingFiles}
            multiple
            accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.txt,.md,.csv,.json,.xml,.yaml,.yml,.log,image/*,application/pdf,text/plain,text/markdown,text/csv,application/json,application/xml"
            onChange={(e) => {
              void handleFilesSelected(e.target.files);
              e.target.value = "";
            }}
          />

          {quotes.length > 0 && (
            <div
              className="flex flex-wrap items-center gap-1.5 px-1 pt-1"
              aria-label="Quoted passages"
            >
              {quotes.map((quote) => {
                const snippet = quote.text.length > 90 ? `${quote.text.slice(0, 90)}…` : quote.text;
                const locationLabel = formatQuoteLocationLabel(quote);
                const isEditingNote = editingQuoteId === quote.id;
                return (
                  <div
                    key={quote.id}
                    className="inline-flex max-w-full flex-col gap-1 rounded-[8px] border-[0.5px] border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-1.5 text-xs text-[var(--text-weak,#5c5c5c)]"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-3.5 w-0.5 shrink-0 rounded-full bg-neutral-400"
                        aria-hidden="true"
                      />
                      {locationLabel && (
                        <span className="shrink-0 rounded-full bg-neutral-200/70 px-1.5 py-0.5 font-mono text-[10px] font-medium text-neutral-700 tabular-nums">
                          {locationLabel}
                        </span>
                      )}
                      <span className="truncate max-w-[240px] sm:max-w-[320px]" title={quote.text}>
                        {snippet}
                      </span>
                      {onUpdateQuoteNote && !isEditingNote && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingQuoteId(quote.id);
                            setEditingQuoteNote(quote.note ?? "");
                          }}
                          className="shrink-0 rounded-full bg-white px-1.5 py-0.5 text-[10px] font-medium text-neutral-600 border border-neutral-200 hover:bg-neutral-100 hover:text-neutral-900"
                          aria-label={quote.note ? "Edit quote note" : "Add note to quote"}
                        >
                          {quote.note ? "Edit note" : "+ Note"}
                        </button>
                      )}
                      {onRemoveQuote && (
                        <button
                          type="button"
                          onClick={() => {
                            if (editingQuoteId === quote.id) setEditingQuoteId(null);
                            onRemoveQuote(quote.id);
                          }}
                          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-200 hover:text-neutral-700 border-0 bg-transparent p-0"
                          aria-label="Remove quote"
                          title="Remove quote"
                        >
                          <X size={11} strokeWidth={2.2} />
                        </button>
                      )}
                    </div>
                    {isEditingNote ? (
                      <div className="flex items-center gap-1.5 pl-2.5">
                        <input
                          type="text"
                          value={editingQuoteNote}
                          onChange={(e) => setEditingQuoteNote(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              onUpdateQuoteNote?.(quote.id, editingQuoteNote.trim());
                              setEditingQuoteId(null);
                            } else if (e.key === "Escape") {
                              e.preventDefault();
                              setEditingQuoteId(null);
                            }
                          }}
                          placeholder="Add comment note…"
                          aria-label="Comment note"
                          autoFocus
                          className="min-w-0 flex-1 rounded-md border border-neutral-200 bg-white px-2 py-0.5 text-[11px] text-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-400"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateQuoteNote?.(quote.id, editingQuoteNote.trim());
                            setEditingQuoteId(null);
                          }}
                          className="rounded-md bg-neutral-900 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-neutral-800 border-0"
                        >
                          Save
                        </button>
                      </div>
                    ) : quote.note ? (
                      <p className="pl-2.5 text-[11px] font-medium text-neutral-800">
                        {quote.note}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}

          <ComposerAttachments
            attachments={visibleAttachments}
            isReadingFiles={visibleIsReadingFiles}
            fileReadProgress={fileReadProgress}
            onRemoveAttachment={handleRemoveAttachment}
            onOpenImageLightbox={setActiveLightboxImage}
          />
          {visibleFileError && (
            <p role="alert" className="px-1 text-xs leading-5 text-neutral-600 font-medium">
              {visibleFileError}
            </p>
          )}
          {hasImageAttachments && !selectedModelSupportsImages && (
            <p role="alert" className="px-1 text-xs leading-5 text-neutral-600 font-medium">
              ⚠️ {currentModelName} does not accept images. Choose a model marked “Images” before
              sending this attachment.
            </p>
          )}

          {isFileDragActive && (
            <div
              className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-[var(--text-strong,#161616)] bg-[var(--surface-raised,#fafafa)]/95 text-[var(--text-strong,#161616)] shadow-none animate-in fade-in zoom-in-95 duration-150"
              role="status"
            >
              <Paperclip size={22} className="text-neutral-900 animate-bounce" />
              <span className="text-sm font-semibold">Drop files to attach to message</span>
              <span className="text-xs text-neutral-600 font-normal">
                Supports images, PDFs, text, and code
              </span>
            </div>
          )}

          {isAutocompleteOpen && activeTrigger && (
            <ComposerAutocompleteMenu
              id={autocompleteListId}
              kind={activeTrigger.kind}
              query={activeTrigger.query}
              commands={slashCommands}
              mentions={mentionItems}
              activeIndex={clampedActiveIndex}
              placement={landingMode ? "down" : "up"}
              onHoverIndex={setMenuActiveIndex}
              onSelectCommand={executeSlashCommand}
              onSelectMention={selectMentionItem}
            />
          )}

          {pendingSandboxPolicy && onChangeSandboxPolicy && (
            <div
              role="region"
              aria-label="Confirm edit approval change"
              data-testid="sandbox-policy-confirm-dock"
              className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-[12px] text-[var(--text-strong,#161616)]"
            >
              <div className="min-w-0">
                <div className="font-medium leading-[16px]">
                  {pendingSandboxPolicy === "auto"
                    ? "Switch to Auto edits?"
                    : "Switch to Ask edits?"}
                </div>
                <div className="text-[11px] leading-[15px] text-[var(--text-weak,#5c5c5c)]">
                  {pendingSandboxPolicy === "auto"
                    ? "Workspace changes in this chat will apply without asking first."
                    : "Sara will ask before updating projects, chapters, or artifacts."}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-testid="sandbox-policy-confirm-cancel"
                  onClick={() => setPendingSandboxPolicy(null)}
                  className="rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-base,#ffffff)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="sandbox-policy-confirm-approve"
                  onClick={() => {
                    onChangeSandboxPolicy(pendingSandboxPolicy);
                    setPendingSandboxPolicy(null);
                  }}
                  className="rounded-[4px] border-0 bg-neutral-900 px-3 py-1 text-[11.5px] font-medium text-white hover:bg-neutral-800 transition-colors cursor-pointer"
                >
                  Approve
                </button>
              </div>
            </div>
          )}

          {!chapterContextLabel && (
            <PromptGenieReviewBanner
              visible={hasActivePromptGenieReview(genieState)}
              error={genieState.error}
              presetLabel={genieState.appliedPresetLabel}
              notes={genieState.lastNotes}
              improvementTags={genieState.lastImprovementTags}
              clarifications={genieState.lastClarifications}
              swarmStructured={genieState.lastSwarmStructured}
              usage={genieState.lastUsage}
              originalDraft={getOriginalPromptDraft(genieState)}
              upgradedDraft={visibleText}
              showingOriginalPreview={genieState.showingOriginalPreview}
              showingDiffView={genieState.showingDiffView}
              isUpgrading={genieState.isUpgrading}
              onToggleOriginalPreview={() => dispatchGenie({ type: "TOGGLE_ORIGINAL_PREVIEW" })}
              onToggleDiffView={() => dispatchGenie({ type: "TOGGLE_DIFF_VIEW" })}
              onApplyClarification={handleApplyClarification}
              onCompareOutputs={
                onComparePromptOutputs
                  ? () => {
                      const original = getOriginalPromptDraft(genieState);
                      if (!original || !visibleText.trim()) return;
                      onComparePromptOutputs({
                        originalPrompt: original,
                        upgradedPrompt: visibleText,
                        model: selectedModel,
                        effort: selectedEffort,
                        attachments: visibleAttachments,
                        swarmMode,
                        sandboxPolicy,
                      });
                      setTextForCurrentDraft("");
                      setAttachments([]);
                      dispatchGenie({ type: "CLEAR_ON_SUBMIT_OR_CLEAR" });
                    }
                  : undefined
              }
              onReroll={() => {
                const original = getOriginalPromptDraft(genieState);
                void runPromptGenieUpgrade({
                  sourceDraftOverride: original ?? text,
                });
              }}
              onRevertToOriginal={handleRevertPromptGenie}
              onDismiss={() => dispatchGenie({ type: "DISMISS_BANNER" })}
              onOpenProviders={onOpenProviders}
            />
          )}

          {!chapterContextLabel && activeGoal && (
            <GoalStatusBar
              goal={activeGoal}
              notice={goalNotice}
              disabled={isThinking}
              onPause={onGoalAction ? () => onGoalAction({ kind: "pause" }) : undefined}
              onResume={onGoalAction ? () => onGoalAction({ kind: "resume" }) : undefined}
              onEdit={
                onGoalAction ? (objective) => onGoalAction({ kind: "edit", objective }) : undefined
              }
              onClear={onGoalAction ? () => onGoalAction({ kind: "clear" }) : undefined}
              onContinue={onContinueGoal}
            />
          )}

          {!chapterContextLabel && !activeGoal && activeGrillMe && (
            <GrillMeStatusBar
              topic={activeGrillMe.topic}
              decidedCount={activeGrillMe.decidedCount}
              currentQuestion={activeGrillMe.currentQuestion}
              estimatedTotal={activeGrillMe.estimatedTotal}
              isComplete={activeGrillMe.isComplete}
              disabled={isThinking}
              onDraftPlan={onGrillMeDraftPlan}
              onEnd={onGrillMeEnd}
            />
          )}

          {!chapterContextLabel &&
            (isDraftingCoding || CODING_DRAFT_PATTERN.test(visibleText.trimStart())) && (
              <div
                data-testid="coding-language-picker"
                className="flex flex-wrap items-center gap-1.5 px-3 pt-2.5"
              >
                <span className="coding-pill-graphite inline-flex items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--text-strong,#161616)]">
                  <Code2
                    size={12.5}
                    strokeWidth={1.85}
                    className="coding-pill-graphite-icon shrink-0"
                    aria-hidden="true"
                  />
                  <span className="coding-pill-graphite-label">Coding</span>
                  <span
                    aria-hidden="true"
                    className="mx-0.5 h-3 w-[1px] bg-[var(--border-weak,rgba(0,0,0,0.14))]"
                  />
                  <div ref={codingLangDropdownRef} className="relative inline-flex items-center">
                    <button
                      type="button"
                      data-testid="coding-lang-trigger"
                      aria-haspopup="listbox"
                      aria-expanded={isCodingLangMenuOpen}
                      onMouseDown={(e) => {
                        e.preventDefault();
                      }}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setCodingLangOpenUpward(window.innerHeight - rect.bottom < 220);
                        setIsCodingLangMenuOpen((prev) => !prev);
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[11.5px] font-medium text-[var(--text-strong,#161616)] transition-opacity hover:opacity-80 focus-visible:outline-none"
                    >
                      <span>
                        {CODING_COMPOSER_LANGUAGES.find((l) => l.id === selectedCodingLanguage)
                          ?.label ?? "Language"}
                      </span>
                      <ChevronDown
                        size={12}
                        strokeWidth={1.9}
                        className={`shrink-0 text-[var(--text-muted,#737373)] transition-transform duration-150 ${
                          isCodingLangMenuOpen ? "rotate-180" : ""
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    {isCodingLangMenuOpen && (
                      <div
                        role="listbox"
                        aria-label="Coding challenge language"
                        data-testid="coding-lang-menu"
                        className={`absolute left-0 z-50 min-w-[144px] rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#ffffff)] p-1 shadow-[0_8px_24px_rgba(0,0,0,0.18)] ${
                          codingLangOpenUpward ? "bottom-full mb-2" : "top-full mt-2"
                        }`}
                      >
                        {CODING_COMPOSER_LANGUAGES.map((lang) => {
                          const isActive = selectedCodingLanguage === lang.id;
                          return (
                            <button
                              key={lang.id}
                              type="button"
                              role="option"
                              aria-selected={isActive}
                              data-testid={`coding-lang-${lang.id}`}
                              onMouseDown={(e) => {
                                e.preventDefault();
                              }}
                              onClick={() => {
                                setSelectedCodingLanguage(lang.id);
                                savePreferredCodingLanguage(lang.id);
                                setIsCodingLangMenuOpen(false);
                                const textarea = textareaRef.current;
                                if (textarea && document.activeElement !== textarea) {
                                  textarea.focus();
                                  const end = textarea.value.length;
                                  textarea.setSelectionRange(end, end);
                                }
                              }}
                              className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border-0 px-2.5 py-1.5 text-left text-[12px] font-medium transition-colors ${
                                isActive
                                  ? "bg-[var(--surface-inset,rgba(0,0,0,0.06))] text-[var(--text-strong,#161616)]"
                                  : "bg-transparent text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,rgba(0,0,0,0.05))]"
                              }`}
                            >
                              <span>{lang.label}</span>
                              {isActive && (
                                <Check
                                  size={12.5}
                                  strokeWidth={2.2}
                                  className="shrink-0 text-[var(--text-strong,#161616)]"
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  {isDraftingCoding && (
                    <button
                      type="button"
                      data-testid="coding-draft-exit"
                      aria-label="Exit coding mode"
                      title="Exit coding mode"
                      onMouseDown={(e) => {
                        e.preventDefault();
                      }}
                      onClick={() => {
                        setIsDraftingCoding(false);
                        setIsCodingLangMenuOpen(false);
                      }}
                      className="ml-0.5 inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-[var(--text-muted,#737373)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
                    >
                      <X size={11} strokeWidth={2.2} aria-hidden="true" />
                    </button>
                  )}
                </span>
              </div>
            )}

          {!chapterContextLabel &&
            !(isDraftingCoding || CODING_DRAFT_PATTERN.test(visibleText.trimStart())) &&
            (drawMetadata ||
              notesMetadata ||
              sqlMetadata ||
              teachbackMetadata ||
              debugMetadata ||
              codingMetadata ||
              flashcardsMetadata ||
              (teachingPracticeMetadata && teachingPracticeMetadata.mode !== "default")) && (
              <div className="px-3 pt-2.5">
                <TeachingPracticeModePill
                  metadata={
                    drawMetadata ??
                    notesMetadata ??
                    sqlMetadata ??
                    teachbackMetadata ??
                    debugMetadata ??
                    codingMetadata ??
                    flashcardsMetadata ??
                    teachingPracticeMetadata!
                  }
                  onExit={
                    drawMetadata
                      ? onExitDrawMode
                      : notesMetadata
                        ? onExitNotesMode
                        : sqlMetadata
                          ? onExitSqlMode
                          : teachbackMetadata
                            ? onExitTeachbackMode
                            : debugMetadata
                              ? onExitDebugMode
                              : codingMetadata
                                ? onExitCodingMode
                                : flashcardsMetadata
                                  ? onExitFlashcardsMode
                                  : onExitTeachingPracticeMode
                  }
                  onNextProblem={
                    !drawMetadata &&
                    !notesMetadata &&
                    !sqlMetadata &&
                    !teachbackMetadata &&
                    !debugMetadata &&
                    !codingMetadata &&
                    !flashcardsMetadata
                      ? onNextPracticeProblem
                      : undefined
                  }
                />
              </div>
            )}

          {/* Text input area */}
          <div className="flex w-full items-start">
            {isDraftingPlan && !isDraftingGoal && !chapterContextLabel && (
              <button
                type="button"
                data-testid="plan-drafting-pill"
                onClick={() => {
                  setIsDraftingPlan(false);
                  onChangeSwarmMode?.("auto");
                }}
                title="Click, press Backspace, or press Shift+Tab to exit plan mode"
                aria-label="Exit plan mode"
                className={`goal-inline-prefix inline-flex shrink-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent ps-4 pe-1.5 ${
                  visibleAttachments.length > 0 || visibleIsReadingFiles || quotes.length > 0
                    ? "pt-2.5"
                    : "pt-4"
                } pb-2 text-[13px] font-medium leading-[20px] transition-opacity hover:opacity-75`}
              >
                <ListChecks size={14} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
                <span>plan</span>
                <span
                  className="goal-inline-divider ml-1 h-[15px] w-[1px] shrink-0"
                  aria-hidden="true"
                />
              </button>
            )}
            {isDraftingGrillMe && !isDraftingGoal && !isDraftingPlan && !chapterContextLabel && (
              <button
                type="button"
                data-testid="grill-me-drafting-pill"
                onClick={() => {
                  setIsDraftingGrillMe(false);
                  onChangeSwarmMode?.("auto");
                }}
                title="Click or press Backspace to exit grill-me mode"
                aria-label="Exit grill-me mode"
                className={`goal-inline-prefix inline-flex shrink-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent ps-4 pe-1.5 ${
                  visibleAttachments.length > 0 || visibleIsReadingFiles || quotes.length > 0
                    ? "pt-2.5"
                    : "pt-4"
                } pb-2 text-[13px] font-medium leading-[20px] transition-opacity hover:opacity-75`}
              >
                <MessageSquareQuote
                  size={14}
                  strokeWidth={1.75}
                  className="shrink-0"
                  aria-hidden="true"
                />
                <span>grill-me</span>
                <span
                  className="goal-inline-divider ml-1 h-[15px] w-[1px] shrink-0"
                  aria-hidden="true"
                />
              </button>
            )}
            {isDraftingLearn && !isDraftingGoal && !isDraftingPlan && !isDraftingGrillMe && !chapterContextLabel && (
              <button
                type="button"
                data-testid="learn-drafting-pill"
                onClick={() => setIsDraftingLearn(false)}
                title="Click or press Backspace to exit learn mode"
                aria-label="Exit learn mode"
                className={`goal-inline-prefix inline-flex shrink-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent ps-4 pe-1.5 ${
                  visibleAttachments.length > 0 || visibleIsReadingFiles || quotes.length > 0
                    ? "pt-2.5"
                    : "pt-4"
                } pb-2 text-[13px] font-medium leading-[20px] transition-opacity hover:opacity-75`}
              >
                <GraduationCap
                  size={14}
                  strokeWidth={1.75}
                  className="shrink-0"
                  aria-hidden="true"
                />
                <span>learn</span>
                <span
                  className="goal-inline-divider ml-1 h-[15px] w-[1px] shrink-0"
                  aria-hidden="true"
                />
              </button>
            )}
            {isDraftingTeachback &&
              !isDraftingGoal &&
              !isDraftingPlan &&
              !isDraftingGrillMe &&
              !isDraftingLearn &&
              !chapterContextLabel && (
                <button
                  type="button"
                  data-testid="teachback-drafting-pill"
                  onClick={() => setIsDraftingTeachback(false)}
                  title="Click or press Backspace to exit teach-back mode"
                  aria-label="Exit teach-back mode"
                  className={`goal-inline-prefix inline-flex shrink-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent ps-4 pe-1.5 ${
                    visibleAttachments.length > 0 || visibleIsReadingFiles || quotes.length > 0
                      ? "pt-2.5"
                      : "pt-4"
                  } pb-2 text-[13px] font-medium leading-[20px] transition-opacity hover:opacity-75`}
                >
                  <MessageSquareText
                    size={14}
                    strokeWidth={1.75}
                    className="shrink-0"
                    aria-hidden="true"
                  />
                  <span>teachback</span>
                  <span
                    className="goal-inline-divider ml-1 h-[15px] w-[1px] shrink-0"
                    aria-hidden="true"
                  />
                </button>
              )}
            {isDraftingPractice &&
              !isDraftingGoal &&
              !isDraftingPlan &&
              !isDraftingGrillMe &&
              !isDraftingLearn &&
              !isDraftingTeachback &&
              !chapterContextLabel && (
                <button
                  type="button"
                  data-testid="practice-drafting-pill"
                  onClick={() => setIsDraftingPractice(false)}
                  title="Click or press Backspace to exit practice mode"
                  aria-label="Exit practice mode"
                  className={`goal-inline-prefix inline-flex shrink-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent ps-4 pe-1.5 ${
                    visibleAttachments.length > 0 || visibleIsReadingFiles || quotes.length > 0
                      ? "pt-2.5"
                      : "pt-4"
                  } pb-2 text-[13px] font-medium leading-[20px] transition-opacity hover:opacity-75`}
                >
                  <Target size={14} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
                  <span>practice</span>
                  <span
                    className="goal-inline-divider ml-1 h-[15px] w-[1px] shrink-0"
                    aria-hidden="true"
                  />
                </button>
              )}
            {isDraftingDebug &&
              !isDraftingGoal &&
              !isDraftingPlan &&
              !isDraftingGrillMe &&
              !isDraftingLearn &&
              !isDraftingTeachback &&
              !isDraftingPractice &&
              !chapterContextLabel && (
                <button
                  type="button"
                  data-testid="debug-drafting-pill"
                  onClick={() => setIsDraftingDebug(false)}
                  title="Click or press Backspace to exit debug mode"
                  aria-label="Exit debug mode"
                  className={`goal-inline-prefix inline-flex shrink-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent ps-4 pe-1.5 ${
                    visibleAttachments.length > 0 || visibleIsReadingFiles || quotes.length > 0
                      ? "pt-2.5"
                      : "pt-4"
                  } pb-2 text-[13px] font-medium leading-[20px] transition-opacity hover:opacity-75`}
                >
                  <Bug size={14} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
                  <span>debug</span>
                  <span
                    className="goal-inline-divider ml-1 h-[15px] w-[1px] shrink-0"
                    aria-hidden="true"
                  />
                </button>
              )}
            {isDraftingReview &&
              !isDraftingGoal &&
              !isDraftingPlan &&
              !isDraftingGrillMe &&
              !isDraftingLearn &&
              !isDraftingTeachback &&
              !isDraftingPractice &&
              !isDraftingDebug &&
              !chapterContextLabel && (
                <button
                  type="button"
                  data-testid="review-drafting-pill"
                  onClick={() => setIsDraftingReview(false)}
                  title="Click or press Backspace to exit review mode"
                  aria-label="Exit review mode"
                  className={`goal-inline-prefix inline-flex shrink-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent ps-4 pe-1.5 ${
                    visibleAttachments.length > 0 || visibleIsReadingFiles || quotes.length > 0
                      ? "pt-2.5"
                      : "pt-4"
                  } pb-2 text-[13px] font-medium leading-[20px] transition-opacity hover:opacity-75`}
                >
                  <FileCheck2 size={14} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
                  <span>review</span>
                  <span
                    className="goal-inline-divider ml-1 h-[15px] w-[1px] shrink-0"
                    aria-hidden="true"
                  />
                </button>
              )}
            {isDraftingBoost &&
              !isDraftingGoal &&
              !isDraftingPlan &&
              !isDraftingGrillMe &&
              !isDraftingLearn &&
              !isDraftingTeachback &&
              !isDraftingPractice &&
              !isDraftingDebug &&
              !isDraftingReview &&
              !chapterContextLabel && (
                <button
                  type="button"
                  data-testid="boost-drafting-pill"
                  onClick={() => setIsDraftingBoost(false)}
                  title="Click or press Backspace to exit boost mode"
                  aria-label="Exit boost mode"
                  className={`goal-inline-prefix inline-flex shrink-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent ps-4 pe-1.5 ${
                    visibleAttachments.length > 0 || visibleIsReadingFiles || quotes.length > 0
                      ? "pt-2.5"
                      : "pt-4"
                  } pb-2 text-[13px] font-medium leading-[20px] transition-opacity hover:opacity-75`}
                >
                  <Zap size={14} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
                  <span>boost</span>
                  <span
                    className="goal-inline-divider ml-1 h-[15px] w-[1px] shrink-0"
                    aria-hidden="true"
                  />
                </button>
              )}
            {isDraftingBrowser &&
              !isDraftingGoal &&
              !isDraftingPlan &&
              !isDraftingGrillMe &&
              !isDraftingLearn &&
              !isDraftingTeachback &&
              !isDraftingPractice &&
              !isDraftingDebug &&
              !isDraftingReview &&
              !isDraftingBoost &&
              !chapterContextLabel && (
                <button
                  type="button"
                  data-testid="browser-drafting-pill"
                  onClick={() => setIsDraftingBrowser(false)}
                  title="Click or press Backspace to exit browser mode"
                  aria-label="Exit browser mode"
                  className={`goal-inline-prefix inline-flex shrink-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent ps-4 pe-1.5 ${
                    visibleAttachments.length > 0 || visibleIsReadingFiles || quotes.length > 0
                      ? "pt-2.5"
                      : "pt-4"
                  } pb-2 text-[13px] font-medium leading-[20px] transition-opacity hover:opacity-75`}
                >
                  <Globe size={14} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
                  <span>browser</span>
                  <span
                    className="goal-inline-divider ml-1 h-[15px] w-[1px] shrink-0"
                    aria-hidden="true"
                  />
                </button>
              )}
            {isDraftingFlashcards &&
              !isDraftingGoal &&
              !isDraftingPlan &&
              !isDraftingGrillMe &&
              !isDraftingLearn &&
              !isDraftingTeachback &&
              !isDraftingPractice &&
              !isDraftingDebug &&
              !isDraftingReview &&
              !isDraftingBoost &&
              !isDraftingBrowser &&
              !chapterContextLabel && (
              <button
                type="button"
                data-testid="flashcards-drafting-pill"
                onClick={() => setIsDraftingFlashcards(false)}
                title="Click or press Backspace to exit flashcards mode"
                aria-label="Exit flashcards mode"
                className={`goal-inline-prefix inline-flex shrink-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent ps-4 pe-1.5 ${
                  visibleAttachments.length > 0 || visibleIsReadingFiles || quotes.length > 0
                    ? "pt-2.5"
                    : "pt-4"
                } pb-2 text-[13px] font-medium leading-[20px] transition-opacity hover:opacity-75`}
              >
                <Layers size={14} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
                <span>flashcards</span>
                <span
                  className="goal-inline-divider ml-1 h-[15px] w-[1px] shrink-0"
                  aria-hidden="true"
                />
              </button>
            )}
            {isDraftingGoal && !chapterContextLabel && (
              <button
                type="button"
                data-testid="goal-drafting-pill"
                onClick={onCancelGoalDraft}
                title="Click or press Backspace to exit goal mode"
                aria-label="Exit goal mode"
                className={`goal-inline-prefix inline-flex shrink-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent ps-4 pe-1.5 ${
                  visibleAttachments.length > 0 || visibleIsReadingFiles || quotes.length > 0
                    ? "pt-2.5"
                    : "pt-4"
                } pb-2 text-[13px] font-medium leading-[20px] transition-opacity hover:opacity-75`}
              >
                <Timer size={14} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
                <span>goal</span>
                <span
                  className="goal-inline-divider ml-1 h-[15px] w-[1px] shrink-0"
                  aria-hidden="true"
                />
              </button>
            )}
            <textarea
              data-chat-initial-focus
              data-testid="chat-composer"
              aria-label="Message"
              aria-autocomplete={chapterContextLabel ? undefined : "list"}
              aria-expanded={chapterContextLabel ? undefined : isAutocompleteOpen}
              aria-controls={isAutocompleteOpen ? autocompleteListId : undefined}
              aria-activedescendant={
                isAutocompleteOpen && currentAutocompleteCount > 0
                  ? `${autocompleteListId}-option-${clampedActiveIndex}`
                  : undefined
              }
              ref={textareaRef}
              value={visibleText}
              onChange={(e) => {
                const nextValue = e.target.value;
                if (!isDraftingCoding && /^\/coding\s+$/i.test(nextValue)) {
                  setIsDraftingPlan(false);
                  setIsDraftingCoding(true);
                  setIsCodingLangMenuOpen(false);
                  setTextForCurrentDraft("");
                  setCursorPosition(0);
                  setDismissedTriggerKey(null);
                  setMenuActiveIndex(0);
                  return;
                }
                if (!isDraftingFlashcards && /^\/flashcards\s+$/i.test(nextValue)) {
                  onCancelGoalDraft?.();
                  setIsDraftingPlan(false);
                  setIsDraftingCoding(false);
                  setIsCodingLangMenuOpen(false);
                  setIsDraftingFlashcards(true);
                  setTextForCurrentDraft("");
                  setCursorPosition(0);
                  setDismissedTriggerKey(null);
                  setMenuActiveIndex(0);
                  return;
                }
                if (!isDraftingDebug && /^\/debug\s+$/i.test(nextValue)) {
                  onCancelGoalDraft?.();
                  setIsDraftingPlan(false);
                  setIsDraftingGrillMe(false);
                  setIsDraftingLearn(false);
    setIsDraftingReview(false);
                  setIsDraftingTeachback(false);
                  setIsDraftingPractice(false);
                  setIsDraftingFlashcards(false);
                  setIsDraftingCoding(false);
                  setIsCodingLangMenuOpen(false);
                  setIsDraftingDebug(true);
                  onSelectTeachingPracticeMode?.("debug");
                  setTextForCurrentDraft("");
                  setCursorPosition(0);
                  setDismissedTriggerKey(null);
                  setMenuActiveIndex(0);
                  return;
                }
                if (!isDraftingPractice && /^\/practice\s+$/i.test(nextValue)) {
                  onCancelGoalDraft?.();
                  setIsDraftingPlan(false);
                  setIsDraftingGrillMe(false);
                  setIsDraftingLearn(false);
    setIsDraftingReview(false);
                  setIsDraftingTeachback(false);
                  setIsDraftingFlashcards(false);
                  setIsDraftingCoding(false);
                  setIsCodingLangMenuOpen(false);
                  setIsDraftingPractice(true);
                  onSelectTeachingPracticeMode?.("practice");
                  setTextForCurrentDraft("");
                  setCursorPosition(0);
                  setDismissedTriggerKey(null);
                  setMenuActiveIndex(0);
                  return;
                }
                if (!isDraftingTeachback && /^\/teachback\s+$/i.test(nextValue)) {
                  onCancelGoalDraft?.();
                  setIsDraftingPlan(false);
                  setIsDraftingGrillMe(false);
                  setIsDraftingLearn(false);
    setIsDraftingReview(false);
                  setIsDraftingFlashcards(false);
                  setIsDraftingCoding(false);
                  setIsCodingLangMenuOpen(false);
                  setIsDraftingTeachback(true);
                  onSelectTeachingPracticeMode?.("teachback");
                  setTextForCurrentDraft("");
                  setCursorPosition(0);
                  setDismissedTriggerKey(null);
                  setMenuActiveIndex(0);
                  return;
                }
                if (!isDraftingBrowser && /^\/browser?\s+$/i.test(nextValue)) {
                  onCancelGoalDraft?.();
                  onChangeSwarmMode?.("auto");
                  setIsDraftingPlan(false);
                  setIsDraftingGrillMe(false);
                  setIsDraftingLearn(false);
                  setIsDraftingTeachback(false);
                  setIsDraftingPractice(false);
                  setIsDraftingDebug(false);
                  setIsDraftingReview(false);
                  setIsDraftingBoost(false);
                  setIsDraftingFlashcards(false);
                  setIsDraftingCoding(false);
                  setIsCodingLangMenuOpen(false);
                  setIsDraftingBrowser(true);
                  setTextForCurrentDraft("");
                  setCursorPosition(0);
                  setDismissedTriggerKey(null);
                  setMenuActiveIndex(0);
                  return;
                }
                if (!isDraftingBoost && /^\/boost\s+$/i.test(nextValue)) {
                  onCancelGoalDraft?.();
                  onChangeSwarmMode?.("auto");
                  onChangeEffort?.("High");
                  setIsDraftingPlan(false);
                  setIsDraftingGrillMe(false);
                  setIsDraftingLearn(false);
                  setIsDraftingTeachback(false);
                  setIsDraftingPractice(false);
                  setIsDraftingDebug(false);
                  setIsDraftingReview(false);
                  setIsDraftingFlashcards(false);
                  setIsDraftingCoding(false);
                  setIsCodingLangMenuOpen(false);
                  setIsDraftingBoost(true);
                  setTextForCurrentDraft("");
                  setCursorPosition(0);
                  setDismissedTriggerKey(null);
                  setMenuActiveIndex(0);
                  return;
                }
                if (!isDraftingReview && /^\/review\s+$/i.test(nextValue)) {
                  onCancelGoalDraft?.();
                  onChangeSwarmMode?.("plan");
                  setIsDraftingPlan(false);
                  setIsDraftingGrillMe(false);
                  setIsDraftingLearn(false);
                  setIsDraftingTeachback(false);
                  setIsDraftingPractice(false);
                  setIsDraftingDebug(false);
                  setIsDraftingFlashcards(false);
                  setIsDraftingCoding(false);
                  setIsCodingLangMenuOpen(false);
                  setIsDraftingReview(true);
                  setTextForCurrentDraft("");
                  setCursorPosition(0);
                  setDismissedTriggerKey(null);
                  setMenuActiveIndex(0);
                  return;
                }
                if (!isDraftingLearn && /^\/learn\s+$/i.test(nextValue)) {
                  onCancelGoalDraft?.();
                  setIsDraftingPlan(false);
                  setIsDraftingGrillMe(false);
                  setIsDraftingFlashcards(false);
                  setIsDraftingCoding(false);
                  setIsCodingLangMenuOpen(false);
                  setIsDraftingLearn(true);
                  setTextForCurrentDraft("");
                  setCursorPosition(0);
                  setDismissedTriggerKey(null);
                  setMenuActiveIndex(0);
                  return;
                }
                if (!isDraftingGrillMe && /^\/grill-me\s+$/i.test(nextValue)) {
                  onCancelGoalDraft?.();
                  setIsDraftingPlan(false);
                  setIsDraftingFlashcards(false);
                  setIsDraftingCoding(false);
                  setIsCodingLangMenuOpen(false);
                  setIsDraftingGrillMe(true);
                  onChangeSwarmMode?.("plan");
                  setTextForCurrentDraft("");
                  setCursorPosition(0);
                  setDismissedTriggerKey(null);
                  setMenuActiveIndex(0);
                  return;
                }
                if (!isDraftingPlan && /^\/plan\s+$/i.test(nextValue)) {
                  onCancelGoalDraft?.();
                  setIsDraftingGrillMe(false);
                  setIsDraftingCoding(false);
                  setIsCodingLangMenuOpen(false);
                  setIsDraftingPlan(true);
                  onChangeSwarmMode?.("plan");
                  setTextForCurrentDraft("");
                  setCursorPosition(0);
                  setDismissedTriggerKey(null);
                  setMenuActiveIndex(0);
                  return;
                }
                setTextForCurrentDraft(nextValue);
                dispatchGenie({ type: "USER_EDITED_TEXT", nextText: nextValue });
                syncCursorFromTextarea(e.target, true, nextValue);
              }}
              onClick={(e) => syncCursorFromTextarea(e.currentTarget, false)}
              onKeyUp={(e) => syncCursorFromTextarea(e.currentTarget, false)}
              onFocus={(e) => syncCursorFromTextarea(e.currentTarget, false)}
              onKeyDown={handleKeyDown}
              placeholder={
                isDictating
                  ? "Listening… speak now…"
                  : isDraftingGoal
                    ? "Describe your goal…"
                    : isDraftingPlan
                      ? "Describe what to plan…"
                      : isDraftingGrillMe
                        ? "What are we aligning on before planning?"
                        : isDraftingLearn
                          ? "What rule or workflow should Sara remember?"
                          : isDraftingTeachback
                            ? "Which concept do you want to teach back?"
                            : isDraftingPractice
                              ? "What skill or topic do you want to practice?"
                              : isDraftingDebug
                                ? "Describe the bug or paste a snippet to debug…"
                                : isDraftingReview
                                  ? "Paste code, a diff, or describe what to review…"
                                  : isDraftingBoost
                                    ? "Ask a hard question for deep reasoning & verification…"
                                    : isDraftingBrowser
                                      ? "Describe a website, flow, or research task to run…"
                                      : isDraftingFlashcards
                        ? "Enter a topic or attach notes…"
                        : isDraftingCoding
                          ? "Describe a coding problem (e.g. Two Sum)…"
                          : isThinking
                            ? activePlaceholder
                            : placeholder
              }
              rows={1}
              className={`chat-composer-input min-w-0 flex-1 resize-none select-text bg-transparent ${
                (isDraftingGoal ||
                  isDraftingPlan ||
                  isDraftingGrillMe ||
                  isDraftingLearn ||
                  isDraftingTeachback ||
                  isDraftingPractice ||
                  isDraftingDebug ||
                  isDraftingReview ||
                  isDraftingBoost ||
                  isDraftingBrowser ||
                  isDraftingFlashcards) &&
                !chapterContextLabel
                  ? "ps-1"
                  : "ps-4"
              } pe-[12px] ${
                visibleAttachments.length > 0 || visibleIsReadingFiles || quotes.length > 0
                  ? "pt-2.5"
                  : "pt-4"
              } pb-2 text-[13px] font-[440] leading-[20px] tracking-normal text-[var(--text-strong,#161616)] text-left outline-none placeholder:truncate placeholder:font-[440] placeholder:text-[var(--text-muted,#8c8c8c)] placeholder:text-[13px] min-h-11 max-h-[180px] overflow-y-auto`}
            />
          </div>

          {/* Bottom action row: Plus on left, Model selector + Stop/Send on right */}
          <div className="chat-composer-actions mt-auto flex min-h-11 sm:h-11 shrink-0 items-center justify-between select-none px-0.5 sm:px-2 pb-1 sm:pb-0">
            {/* Left: Add context / file plus icon with popover menu */}
            {chapterContextLabel ? (
              <div
                className="flex min-w-0 items-center gap-2 px-2 text-[12px] font-medium text-neutral-500"
                aria-label={`${chapterContextLabel} context`}
                title={chapterContextLabel}
              >
                <BookOpenText size={16} strokeWidth={1.75} className="shrink-0" />
                <span className="hidden truncate sm:inline">{chapterContextLabel}</span>
              </div>
            ) : (
              <div className="relative flex items-center">
                <button
                  ref={plusButtonRef}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isPlusMenuOpen) {
                      setIsPlusMenuOpen(false);
                      setIsTeamsSubmenuOpen(false);
                    } else {
                      const rect = pageRect(e.currentTarget);
                      const spaceBelow = pageSize().height - rect.bottom;
                      const spaceAbove = rect.top;
                      const isUp = spaceBelow < 280 && spaceAbove > spaceBelow;
                      setPlusMenuDirection(isUp ? "up" : "down");
                      const availableHeight = Math.max(180, (isUp ? spaceAbove : spaceBelow) - 16);
                      setPlusMenuMaxHeight(Math.min(360, availableHeight));
                      setIsModelDropdownOpen(false);
                      setActiveSubmenu(null);
                      setModelHoverCard(null);
                      setIsSwarmMenuOpen(false);
                      setIsContextMenuOpen(false);
                      setIsSandboxPolicyMenuOpen(false);
                      setIsPromptGenieMenuOpen(false);
                      setIsTeamsSubmenuOpen(false);
                      if (rawTriggerKey) setDismissedTriggerKey(rawTriggerKey);
                      setIsPlusMenuOpen(true);
                    }
                  }}
                  title="Add context, files, or extensions"
                  aria-label="Add context"
                  aria-expanded={isPlusMenuOpen}
                  disabled={visibleIsReadingFiles}
                  className={`h-11 w-11 sm:h-[28px] sm:w-[28px] rounded-md transition-all duration-150 cursor-pointer flex items-center justify-center disabled:cursor-wait disabled:opacity-40 border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#a3a3a3)] ${
                    isPlusMenuOpen
                      ? "bg-[var(--surface-inset,#f5f5f5)] text-[var(--text-strong,#161616)]"
                      : "text-[var(--text-muted,#737373)] hover:text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#f5f5f5)]"
                  }`}
                >
                  <Plus size={16} strokeWidth={2} />
                </button>

                {/* Plus popover menu with boundary flipping, overflow prevention, and cascading Teams submenu */}
                {isPlusMenuOpen &&
                  (() => {
                    const closePlusMenu = () => {
                      setIsPlusMenuOpen(false);
                      setIsTeamsSubmenuOpen(false);
                    };
                    const syncTeamsSubmenuSide = () => {
                      if (!plusMenuRef.current) return;
                      const rect = pageRect(plusMenuRef.current);
                      const submenuWidth = 242;
                      setTeamsSubmenuFlipLeft(
                        rect.right + submenuWidth > pageSize().width - 8 &&
                          rect.left >= submenuWidth
                      );
                    };
                    const activeTeamPreset =
                      teamPresets.find((preset) => preset.id === activeTeamPresetId) ?? null;
                    const showTeamsItem = Boolean(onSelectTeamPreset || onOpenTeams);

                    const menu = (
                      <div
                        ref={plusMenuRef}
                        onClick={(e) => e.stopPropagation()}
                        className={`chat-composer-context-menu absolute left-0 max-md:fixed max-md:left-2 max-md:right-2 max-md:top-auto max-md:bottom-[calc(5rem+env(safe-area-inset-bottom))] max-md:mb-0 max-md:w-auto ${
                          plusMenuDirection === "down" ? "top-full mt-2" : "bottom-full mb-2"
                        } z-50 text-[12px] select-none text-[var(--text-strong,#161616)]`}
                      >
                        <div
                          style={
                            {
                              "--plus-menu-max-h": `${plusMenuMaxHeight}px`,
                            } as React.CSSProperties
                          }
                          className={`${
                            isTeamsSubmenuOpen ? "max-md:hidden" : ""
                          } w-[196px] max-md:w-auto max-w-[calc(100vw-2rem)] md:max-h-[var(--plus-menu-max-h)] max-md:max-h-[calc(100dvh-7rem-env(safe-area-inset-bottom))] overflow-y-auto rounded-[10px] bg-[var(--surface-base,#ffffff)] border-0 shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_6px_20px_rgba(0,0,0,0.10)] p-1 space-y-0.5 animate-in fade-in zoom-in-95 duration-100`}
                        >
                          <button
                            type="button"
                            aria-label="Close context menu"
                            onClick={closePlusMenu}
                            className="chat-context-menu-close hidden max-md:flex min-h-11 w-full items-center justify-between border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-2.5 text-sm font-medium text-[var(--text-weak,#5c5c5c)]"
                          >
                            <span>Add to chat</span>
                            <span aria-hidden="true">×</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              closePlusMenu();
                              fileInputRef.current?.click();
                            }}
                            className="w-full max-lg:min-h-[44px] lg:!min-h-0 text-left px-2.5 py-1.5 rounded-[6px] flex items-center justify-between hover:bg-[var(--surface-raised,#fafafa)] transition-colors cursor-pointer border-0 bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                          >
                            <span className="text-[12px] text-[var(--text-strong,#161616)] font-normal">
                              Images and files
                            </span>
                            <span className="text-[11px] font-mono text-[var(--text-muted,#808080)] shrink-0">
                              ⌘U
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              closePlusMenu();
                              const current = visibleText;
                              const needsSpace = current.length > 0 && !/\s$/.test(current);
                              const nextValue = `${current}${needsSpace ? " " : ""}/`;
                              setTextForCurrentDraft(nextValue);
                              requestAnimationFrame(() => {
                                const el = textareaRef.current;
                                if (!el) return;
                                el.focus();
                                el.setSelectionRange(nextValue.length, nextValue.length);
                                syncCursorFromTextarea(el, true, nextValue);
                              });
                            }}
                            className="w-full max-lg:min-h-[44px] lg:!min-h-0 text-left px-2.5 py-1.5 rounded-[6px] flex items-center justify-between hover:bg-[var(--surface-raised,#fafafa)] transition-colors cursor-pointer border-0 bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                          >
                            <span className="text-[12px] text-[var(--text-strong,#161616)] font-normal">
                              Commands
                            </span>
                            <span className="text-[11px] font-mono text-[var(--text-muted,#808080)] shrink-0">
                              /
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              closePlusMenu();
                              const current = visibleText;
                              const needsSpace = current.length > 0 && !/\s$/.test(current);
                              const nextValue = `${current}${needsSpace ? " " : ""}@`;
                              setTextForCurrentDraft(nextValue);
                              requestAnimationFrame(() => {
                                const el = textareaRef.current;
                                if (!el) return;
                                el.focus();
                                el.setSelectionRange(nextValue.length, nextValue.length);
                                syncCursorFromTextarea(el, true, nextValue);
                              });
                            }}
                            className="w-full max-lg:min-h-[44px] lg:!min-h-0 text-left px-2.5 py-1.5 rounded-[6px] flex items-center justify-between hover:bg-[var(--surface-raised,#fafafa)] transition-colors cursor-pointer border-0 bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                          >
                            <span className="text-[12px] text-[var(--text-strong,#161616)] font-normal">
                              Context
                            </span>
                            <span className="text-[11px] font-mono text-[var(--text-muted,#808080)] shrink-0">
                              @
                            </span>
                          </button>

                          <button
                            type="button"
                            aria-pressed={isDictating}
                            onClick={() => {
                              closePlusMenu();
                              toggleDictation();
                            }}
                            className="w-full max-lg:min-h-[44px] lg:!min-h-0 text-left px-2.5 py-1.5 rounded-[6px] flex items-center justify-between hover:bg-[var(--surface-raised,#fafafa)] transition-colors cursor-pointer border-0 bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b5cf6]"
                          >
                            <span className="text-[12px] text-[var(--text-strong,#161616)] font-normal">
                              {isDictating ? "Stop dictation" : "Dictate"}
                            </span>
                          </button>

                          {toolsUserId && onSkillsChange && (
                            <ComposerToolMenus
                              userId={toolsUserId}
                              conversationId={toolsConversationId}
                              enabledSkills={enabledSkills ?? []}
                              onSkillsChange={onSkillsChange}
                              onOpenCustomizeTab={onOpenCustomizeTab}
                              onNavigate={closePlusMenu}
                            />
                          )}

                          {showTeamsItem && (
                            <button
                              type="button"
                              data-testid="plus-menu-teams-trigger"
                              aria-haspopup="menu"
                              aria-expanded={isTeamsSubmenuOpen}
                              onClick={() => {
                                setIsTeamsSubmenuOpen((prev) => {
                                  const next = !prev;
                                  if (next) syncTeamsSubmenuSide();
                                  return next;
                                });
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "ArrowRight") {
                                  e.preventDefault();
                                  syncTeamsSubmenuSide();
                                  setIsTeamsSubmenuOpen(true);
                                }
                              }}
                              className={`w-full max-lg:min-h-[44px] lg:!min-h-0 text-left px-2.5 py-1.5 rounded-[6px] flex items-center justify-between gap-2 transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${
                                isTeamsSubmenuOpen
                                  ? "bg-[var(--surface-inset,#f2f2f2)]"
                                  : "bg-transparent hover:bg-[var(--surface-raised,#fafafa)]"
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                <Users
                                  size={13}
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                  className="shrink-0 text-[var(--text-weak,#5c5c5c)]"
                                />
                                <span className="text-[12px] text-[var(--text-strong,#161616)] font-normal">
                                  Teams
                                </span>
                              </span>
                              <span className="flex shrink-0 items-center gap-1 text-[11px] text-[var(--text-muted,#808080)]">
                                {activeTeamPreset && (
                                  <span className="max-w-[68px] truncate font-medium text-[var(--text-strong,#161616)]">
                                    {activeTeamPreset.name}
                                  </span>
                                )}
                                <ChevronRight size={13} strokeWidth={1.75} aria-hidden="true" />
                              </span>
                            </button>
                          )}

                          {showSwarmSelector && onChangeSwarmMode && (
                            <button
                              type="button"
                              data-testid="plus-menu-routing-mode-toggle"
                              onClick={() => {
                                const currentIndex = SWARM_MODE_OPTIONS.findIndex(
                                  (option) => option.mode === swarmMode
                                );
                                const nextOption =
                                  SWARM_MODE_OPTIONS[
                                    (currentIndex + 1) % SWARM_MODE_OPTIONS.length
                                  ] ?? SWARM_MODE_OPTIONS[0];
                                onChangeSwarmMode(nextOption.mode);
                                closePlusMenu();
                              }}
                              className="max-lg:min-h-[44px] lg:!min-h-0 w-full text-left px-2.5 py-1.5 rounded-[6px] flex items-center justify-between gap-2 hover:bg-[var(--surface-raised,#fafafa)] transition-colors cursor-pointer border-0 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                            >
                              <span className="text-[12px] text-[var(--text-strong,#161616)] font-normal">
                                Routing mode
                              </span>
                              <span className="text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] shrink-0">
                                {activeSwarmOption.label}
                              </span>
                            </button>
                          )}

                          {sandboxPolicy && onChangeSandboxPolicy && (
                            <button
                              type="button"
                              data-testid="plus-menu-sandbox-policy-toggle"
                              onClick={() => {
                                requestSandboxPolicyChange(
                                  sandboxPolicy === "ask" ? "auto" : "ask"
                                );
                                closePlusMenu();
                              }}
                              className="max-lg:min-h-[44px] lg:!min-h-0 w-full text-left px-2.5 py-1.5 rounded-[6px] flex items-center justify-between gap-2 hover:bg-[var(--surface-raised,#fafafa)] transition-colors cursor-pointer border-0 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                            >
                              <span className="text-[12px] text-[var(--text-strong,#161616)] font-normal">
                                Edit approvals
                              </span>
                              <span className="text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] shrink-0">
                                {sandboxPolicy === "auto" ? "Auto edits" : "Ask edits"}
                              </span>
                            </button>
                          )}

                          {showContextMeter && contextUsage && (
                            <>
                              <div className="my-1 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]" />
                              <button
                                type="button"
                                disabled={!contextUsage.isCompacting && !contextUsage.canCompact}
                                title={
                                  !contextUsage.isCompacting && !contextUsage.canCompact
                                    ? contextUsage.disabledReason
                                    : undefined
                                }
                                onClick={() => {
                                  closePlusMenu();
                                  if (contextUsage.isCompacting) {
                                    contextUsage.onCancelCompact?.();
                                  } else {
                                    contextUsage.onCompact();
                                  }
                                }}
                                className="w-full text-left px-2.5 py-1.5 rounded-[6px] flex items-center justify-between hover:bg-[var(--surface-raised,#fafafa)] transition-colors cursor-pointer border-0 group disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {contextUsage.isCompacting ? (
                                    <LoaderCircle
                                      size={14}
                                      className="animate-spin text-[var(--text-weak,#5c5c5c)] shrink-0"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <Minimize2
                                      size={14}
                                      strokeWidth={1.75}
                                      className="text-[var(--text-weak,#5c5c5c)] group-hover:text-[var(--text-strong,#161616)] shrink-0"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <div className="min-w-0">
                                    <span className="block text-[12px] text-[var(--text-strong,#161616)] font-normal">
                                      {contextUsage.isCompacting
                                        ? "Cancel compaction"
                                        : "Compact context"}
                                    </span>
                                    {!contextUsage.isCompacting &&
                                      !contextUsage.canCompact &&
                                      contextUsage.disabledReason && (
                                        <span className="block truncate text-[10px] text-[var(--text-muted,#808080)]">
                                          {contextUsage.disabledReason}
                                        </span>
                                      )}
                                  </div>
                                </div>
                              </button>
                            </>
                          )}
                        </div>

                        {showTeamsItem && isTeamsSubmenuOpen && (
                          <div
                            role="menu"
                            aria-label="Select team"
                            data-testid="plus-menu-teams-submenu"
                            onKeyDown={(e) => {
                              if (e.key === "ArrowLeft") {
                                e.preventDefault();
                                setIsTeamsSubmenuOpen(false);
                              }
                            }}
                            style={
                              {
                                "--plus-menu-max-h": `${plusMenuMaxHeight}px`,
                              } as React.CSSProperties
                            }
                            className={`md:absolute ${
                              teamsSubmenuFlipLeft
                                ? "md:right-[calc(100%+6px)]"
                                : "md:left-[calc(100%+6px)]"
                            } ${
                              plusMenuDirection === "down" ? "md:top-0" : "md:bottom-0"
                            } w-full md:w-[236px] md:max-h-[var(--plus-menu-max-h)] max-md:max-h-[calc(100dvh-7rem-env(safe-area-inset-bottom))] overflow-y-auto rounded-[10px] bg-[var(--surface-base,#ffffff)] border-0 shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_6px_20px_rgba(0,0,0,0.10)] p-1 space-y-0.5 animate-in fade-in zoom-in-95 duration-100`}
                          >
                            <button
                              type="button"
                              onClick={() => setIsTeamsSubmenuOpen(false)}
                              className="hidden max-md:flex min-h-11 w-full items-center gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-2.5 text-sm font-medium text-[var(--text-weak,#5c5c5c)]"
                            >
                              <ArrowLeft size={14} strokeWidth={1.8} aria-hidden="true" />
                              <span>Teams</span>
                            </button>

                            <div className="hidden md:flex items-center justify-between px-2.5 py-1 text-[10.5px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)]">
                              <span>Select team</span>
                              <span className="tabular-nums">{teamPresets.length}</span>
                            </div>

                            {teamPresets.length === 0 ? (
                              <div className="px-2.5 py-2 text-[11.5px] text-[var(--text-muted,#808080)]">
                                No teams created yet.
                              </div>
                            ) : (
                              teamPresets.map((preset) => {
                                const isActive = preset.id === activeTeamPresetId;
                                const memberCount = preset.members.length;
                                return (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    role="menuitemradio"
                                    aria-checked={isActive}
                                    data-testid={`plus-menu-team-option-${preset.id}`}
                                    onClick={() => {
                                      onSelectTeamPreset?.(isActive ? null : preset.id);
                                      closePlusMenu();
                                    }}
                                    className={`w-full max-lg:min-h-[44px] lg:!min-h-0 text-left px-2.5 py-1.5 rounded-[6px] flex items-center justify-between gap-2 transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${
                                      isActive
                                        ? "bg-[var(--surface-inset,#f2f2f2)] font-medium text-[var(--text-strong,#161616)]"
                                        : "bg-transparent hover:bg-[var(--surface-raised,#fafafa)] text-[var(--text-strong,#161616)]"
                                    }`}
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate text-[12px]">{preset.name}</div>
                                      <div className="text-[10.5px] font-normal text-[var(--text-muted,#808080)] tabular-nums">
                                        {memberCount} {memberCount === 1 ? "member" : "members"}
                                      </div>
                                    </div>
                                    {isActive && (
                                      <Check
                                        size={13}
                                        strokeWidth={2.2}
                                        aria-hidden="true"
                                        className="shrink-0 text-[var(--text-strong,#161616)]"
                                      />
                                    )}
                                  </button>
                                );
                              })
                            )}

                            {activeTeamPreset && onSelectTeamPreset && (
                              <>
                                <div className="my-1 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]" />
                                <button
                                  type="button"
                                  role="menuitem"
                                  data-testid="plus-menu-team-clear"
                                  onClick={() => {
                                    onSelectTeamPreset(null);
                                    closePlusMenu();
                                  }}
                                  className="w-full max-lg:min-h-[44px] lg:!min-h-0 text-left px-2.5 py-1.5 rounded-[6px] flex items-center justify-between text-[12px] text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer border-0 bg-transparent"
                                >
                                  <span>Clear active team</span>
                                </button>
                              </>
                            )}

                            {onOpenTeams && (
                              <>
                                <div className="my-1 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]" />
                                <button
                                  type="button"
                                  role="menuitem"
                                  data-testid="plus-menu-manage-teams"
                                  onClick={() => {
                                    closePlusMenu();
                                    onOpenTeams();
                                  }}
                                  className="w-full max-lg:min-h-[44px] lg:!min-h-0 text-left px-2.5 py-1.5 rounded-[6px] flex items-center justify-between text-[12px] font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-raised,#fafafa)] transition-colors cursor-pointer border-0 bg-transparent"
                                >
                                  <span>Manage teams…</span>
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                    return window.innerWidth < 768
                      ? createPortal(<div data-chat-surface="opencode">{menu}</div>, document.body)
                      : menu;
                  })()}
              </div>
            )}

            {/* Routing mode and model selection stay beside Add; send remains anchored at the far edge. */}
            <div className="-ms-1.5 flex min-w-0 flex-1 items-center gap-1 sm:ms-0 sm:gap-1.5">
              {showSwarmSelector &&
                (swarmMode !== "auto" || isSwarmMenuOpen) &&
                !((isDraftingPlan || isDraftingGrillMe || activeGrillMe) && swarmMode === "plan" && !isSwarmMenuOpen) && (
                  <div className="relative shrink-0" ref={swarmMenuRef}>
                    <div className="h-[26px] shrink-0 inline-flex items-center rounded-full border-0 bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] transition-colors">
                      <button
                        type="button"
                        data-testid="chat-swarm-mode-trigger"
                        aria-haspopup="menu"
                        aria-expanded={isSwarmMenuOpen}
                        aria-label={`Routing mode: ${activeSwarmOption.label}`}
                        title={`Routing mode: ${activeSwarmOption.label} (Tab to cycle)`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isSwarmMenuOpen) {
                            setIsSwarmMenuOpen(false);
                          } else {
                            const rect = pageRect(e.currentTarget);
                            const spaceBelow = pageSize().height - rect.bottom;
                            const spaceAbove = rect.top;
                            setSwarmMenuDirection(
                              spaceBelow < 220 && spaceAbove > spaceBelow ? "up" : "down"
                            );
                            setIsModelDropdownOpen(false);
                            setActiveSubmenu(null);
                            setModelHoverCard(null);
                            setIsPlusMenuOpen(false);
                            setIsContextMenuOpen(false);
                            setIsSandboxPolicyMenuOpen(false);
                            setIsPromptGenieMenuOpen(false);
                            if (rawTriggerKey) setDismissedTriggerKey(rawTriggerKey);
                            setIsSwarmMenuOpen(true);
                          }
                        }}
                        className="h-[26px] shrink-0 inline-flex items-center gap-1 rounded-l-full border-0 bg-transparent pl-2.5 pr-1 text-[12px] leading-[18px] font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                      >
                        {renderSwarmModeIcon(
                          swarmMode,
                          12,
                          swarmMode === "auto"
                            ? "shrink-0 -translate-y-[0.5px] animate-lock-snap"
                            : "shrink-0"
                        )}
                        <span>{activeSwarmOption.label}</span>
                      </button>
                      {swarmMode !== "auto" && (
                        <button
                          type="button"
                          aria-label={`Reset routing mode from ${activeSwarmOption.label} to Auto`}
                          title="Reset to Auto"
                          onClick={(e) => {
                            e.stopPropagation();
                            onChangeSwarmMode?.("auto");
                            setIsSwarmMenuOpen(false);
                          }}
                          className="h-[26px] w-[20px] inline-flex items-center justify-center rounded-r-full border-0 bg-transparent text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] cursor-pointer transition-colors"
                        >
                          <X size={11} strokeWidth={2} aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    {isSwarmMenuOpen && (
                      <div
                        role="menu"
                        aria-label="Routing mode"
                        onClick={(e) => e.stopPropagation()}
                        className={`absolute left-0 w-36 rounded-[4px] bg-[var(--surface-base,#ffffff)] border-0 shadow-[0_0_0_0.5px_rgba(0,0,0,0.14),0_4px_14px_rgba(0,0,0,0.09)] p-0.5 space-y-0.5 z-50 text-[12px] animate-in fade-in zoom-in-95 duration-100 select-none max-md:fixed max-md:left-2 max-md:right-2 max-md:top-auto max-md:w-auto max-md:bottom-[calc(5rem+env(safe-area-inset-bottom))] max-md:mb-0 ${
                          swarmMenuDirection === "up" ? "bottom-full mb-2" : "top-full mt-2"
                        }`}
                      >
                        {SWARM_MODE_OPTIONS.map((option) => {
                          const isActive = option.mode === swarmMode;
                          return (
                            <button
                              key={option.mode}
                              type="button"
                              role="menuitem"
                              title={option.description}
                              onClick={() => {
                                onChangeSwarmMode?.(option.mode);
                                setIsSwarmMenuOpen(false);
                              }}
                              className={`w-full text-left px-2 py-1 rounded-[3px] flex items-center justify-between gap-2 transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${
                                isActive
                                  ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] font-medium"
                                  : "text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {option.mode === "auto" ? (
                                  <Lock
                                    size={14}
                                    strokeWidth={1.75}
                                    className="shrink-0 text-[var(--text-strong,#161616)]"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <span className="w-[14px] shrink-0" aria-hidden="true" />
                                )}
                                <div className="min-w-0">
                                  <div className="truncate text-[12px] leading-[18px]">
                                    {option.label}
                                  </div>
                                </div>
                              </div>
                              {isActive && (
                                <Check
                                  size={13.5}
                                  strokeWidth={2}
                                  className="shrink-0 text-[var(--text-strong,#161616)]"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

              {/* Model selector dropdown */}
              <div
                className={`relative mr-auto min-w-0 flex-1 max-w-full transition-opacity ${
                  localModelConfig?.enabled ? "opacity-50" : ""
                }`}
                title={
                  localModelConfig?.enabled
                    ? "Cloud model selector (overridden while Local mode is active)"
                    : undefined
                }
                ref={dropdownRef}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isModelDropdownOpen) {
                      setIsModelDropdownOpen(false);
                      setActiveSubmenu(null);
                    } else {
                      const rect = pageRect(e.currentTarget);
                      const page = pageSize();
                      const isPhone = window.innerWidth < 768;
                      const composer = e.currentTarget.closest(
                        '[data-testid="chat-composer-shell"]'
                      );
                      const composerRect = composer ? pageRect(composer) : rect;
                      const header = document.querySelector("main header");
                      const headerBottom = header ? pageRect(header).bottom : 0;
                      const spaceAbove = Math.max(0, composerRect.top - headerBottom - 16);
                      const spaceBelow = Math.max(0, page.height - composerRect.bottom - 16);
                      // Prefer opening below the composer like Claude; flip up only when docked near the bottom edge.
                      const isUp = spaceBelow < 220 && spaceAbove > spaceBelow;
                      setModelMenuDirection(isUp ? "up" : "down");
                      const availableHeight = isPhone
                        ? Math.max(200, page.height - 112)
                        : Math.max(120, (isUp ? spaceAbove : spaceBelow) - 16);
                      setDropdownMaxHeight(Math.min(480, availableHeight));
                      setModelMenuAnchorOffset(
                        isUp
                          ? rect.top - composerRect.top + 8
                          : composerRect.bottom - rect.bottom + 8
                      );
                      const spaceFromMenu = page.width - rect.left - MODEL_MENU_WIDTH;
                      setModelMenuShift(Math.min(0, spaceFromMenu - 8));
                      setHasFlyoutRoom(!isPhone && spaceFromMenu >= 304);
                      setIsPlusMenuOpen(false);
                      setIsSwarmMenuOpen(false);
                      setIsContextMenuOpen(false);
                      setIsSandboxPolicyMenuOpen(false);
                      setIsPromptGenieMenuOpen(false);
                      if (rawTriggerKey) setDismissedTriggerKey(rawTriggerKey);
                      setIsModelDropdownOpen(true);
                      setActiveSubmenu(null);
                    }
                  }}
                  aria-haspopup="dialog"
                  aria-expanded={isModelDropdownOpen}
                  aria-label={`Select model. Current model: ${currentModelName}`}
                  title={currentModelName}
                  className={`h-[28px] min-w-0 max-w-[min(100%,360px)] flex items-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-[13px] font-[440] leading-[20px] text-[var(--text-strong,#161616)] transition-all duration-150 cursor-pointer hover:text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#f5f5f5)] hover:border-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#a3a3a3)] sm:gap-2 ${
                    isModelDropdownOpen
                      ? "bg-[var(--surface-inset,#f5f5f5)] text-[var(--text-strong,#161616)] shadow-none"
                      : "bg-transparent shadow-none"
                  }`}
                >
                  <span className="min-w-0 truncate text-[13px]">
                    {/* Phones have no room for the suffix; the list shows which models are free. */}
                    {currentModelName.replace(/ \(Free\)$/, "")}
                  </span>
                  <ChevronDown
                    size={12}
                    strokeWidth={2}
                    className={`text-[var(--text-muted,#737373)] transition-transform duration-150 ${
                      isModelDropdownOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {isModelDropdownOpen &&
                  (() => {
                    const menu = (
                      <div
                        ref={modelMenuRef}
                        onClick={(event) => event.stopPropagation()}
                        role="dialog"
                        aria-label="Choose a model"
                        style={{
                          left: modelMenuShift,
                          [modelMenuDirection === "down" ? "top" : "bottom"]:
                            `calc(100% + ${modelMenuAnchorOffset}px)`,
                        }}
                        className="absolute chat-model-selector-dropdown z-50 flex items-start gap-2 animate-in fade-in zoom-in-95 duration-100 select-none max-md:fixed max-md:left-2 max-md:right-2 max-md:top-auto max-md:bottom-[calc(5rem+env(safe-area-inset-bottom))] max-md:mb-0 max-md:w-auto"
                      >
                        {/* Effort submenu opens to the right when room allows. */}
                        {hasFlyoutRoom && activeSubmenu === "effort" && (
                          <div
                            onMouseEnter={() => setActiveSubmenu("effort")}
                            style={{ bottom: `${effortFlyoutBottomOffset}px` }}
                            className="absolute left-full ml-2 w-72 rounded-[10px] bg-[var(--surface-base,#ffffff)] border-0 shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_6px_20px_rgba(0,0,0,0.10)] p-1.5 text-[12px] text-[var(--text-weak,#5c5c5c)] animate-in fade-in slide-in-from-left-1 duration-100 shrink-0"
                          >
                            <div className="px-2.5 pt-1.5 pb-2 text-[11px] text-[var(--text-muted,#808080)] leading-relaxed font-normal border-b border-[var(--border-weak,rgba(0,0,0,0.08))] mb-1 select-none">
                              Higher effort means more thorough responses, but takes longer and uses
                              your limits faster.
                            </div>
                            <div className="space-y-0.5">
                              {effortOptions.map((opt) => {
                                const isEffortActive = opt.level === selectedEffort;
                                return (
                                  <button
                                    key={opt.level}
                                    type="button"
                                    aria-pressed={isEffortActive}
                                    onClick={() => {
                                      updateEffort(opt.level);
                                      setActiveSubmenu(null);
                                    }}
                                    className={`w-full text-left px-2.5 py-1.5 rounded-[6px] flex items-center justify-between transition-colors cursor-pointer border-0 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${
                                      isEffortActive
                                        ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] font-medium"
                                        : "text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                                    }`}
                                  >
                                    <div className="flex items-center gap-2">
                                      <span className="text-[12px]">{opt.level}</span>
                                      {opt.badge && (
                                        <span
                                          className={`text-[10px] px-1.5 py-0.5 rounded-[4px] font-medium ${
                                            opt.isWarning
                                              ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)]"
                                              : "bg-[var(--surface-raised,#fafafa)] text-[var(--text-weak,#5c5c5c)]"
                                          }`}
                                        >
                                          {opt.isWarning ? `⚠️ ${opt.badge}` : opt.badge}
                                        </span>
                                      )}
                                    </div>
                                    {isEffortActive && (
                                      <Check
                                        size={13.5}
                                        strokeWidth={2}
                                        className="text-[var(--text-strong,#161616)]"
                                      />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Main Model Card */}
                        <div
                          style={{ maxHeight: `${dropdownMaxHeight}px` }}
                          className="flex w-80 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-[10px] bg-[var(--surface-base,#ffffff)] border-0 shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_6px_20px_rgba(0,0,0,0.10)] p-1.5 text-[13px] text-[var(--text-strong,#161616)] shrink-0 select-none"
                        >
                          {/* Compact/Mobile Inline Effort Screen to prevent off-screen clipping */}
                          {!hasFlyoutRoom && activeSubmenu === "effort" ? (
                            <div className="min-h-0 flex-1 overflow-y-auto animate-in fade-in duration-100">
                              <div className="flex items-center gap-2 px-2 pb-2 mb-1.5 border-b border-[var(--border-weak,rgba(0,0,0,0.08))]">
                                <button
                                  type="button"
                                  onClick={() => setActiveSubmenu(null)}
                                  className="flex items-center gap-1 text-[12px] text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#161616)] font-medium px-2 py-1 rounded-[6px] hover:bg-[var(--surface-inset,#f2f2f2)] transition-colors cursor-pointer border-0"
                                >
                                  <ChevronRight size={14} className="rotate-180" />
                                  <span>Back</span>
                                </button>
                                <span className="text-[13px] font-medium text-[var(--text-strong,#161616)]">
                                  Reasoning Effort
                                </span>
                              </div>
                              <div className="px-2.5 pt-1 pb-2 text-[11px] text-[var(--text-muted,#808080)] leading-relaxed font-normal border-b border-[var(--border-weak,rgba(0,0,0,0.08))] mb-1 select-none">
                                Higher effort means more thorough responses, but takes longer and
                                uses your limits faster.
                              </div>
                              <div className="space-y-0.5">
                                {effortOptions.map((opt) => {
                                  const isEffortActive = opt.level === selectedEffort;
                                  return (
                                    <button
                                      key={opt.level}
                                      type="button"
                                      aria-pressed={isEffortActive}
                                      onClick={() => {
                                        updateEffort(opt.level);
                                        setActiveSubmenu(null);
                                      }}
                                      className={`w-full text-left px-2.5 py-1.5 rounded-[6px] flex items-center justify-between transition-colors cursor-pointer border-0 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${
                                        isEffortActive
                                          ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] font-medium"
                                          : "text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                                      }`}
                                    >
                                      <div className="flex items-center gap-2">
                                        <span className="text-[12px]">{opt.level}</span>
                                        {opt.badge && (
                                          <span
                                            className={`text-[10px] px-1.5 py-0.5 rounded-[4px] font-medium ${
                                              opt.isWarning
                                                ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)]"
                                                : "bg-[var(--surface-raised,#fafafa)] text-[var(--text-weak,#5c5c5c)]"
                                            }`}
                                          >
                                            {opt.isWarning ? `⚠️ ${opt.badge}` : opt.badge}
                                          </span>
                                        )}
                                      </div>
                                      {isEffortActive && (
                                        <Check
                                          size={13.5}
                                          strokeWidth={2}
                                          className="text-[var(--text-strong,#161616)]"
                                        />
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="flex shrink-0 items-center justify-between gap-1.5 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] px-2.5 py-1.5">
                                <span className="shrink-0 text-[11px] font-medium text-[var(--text-muted,#747474)]">
                                  Models
                                </span>
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <ProviderFilterDropdown
                                    value={effectiveComposerProviderFilter}
                                    options={composerProviderOptions}
                                    onChange={setModelPickerProviderFilter}
                                    size="sm"
                                    showConnectionStatus={false}
                                  />
                                  <ModelFilterDropdown
                                    value={modelPickerFilter}
                                    onChange={setModelPickerFilter}
                                    size="sm"
                                  />
                                </div>
                              </div>
                              <div className="cool-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
                                {selectedInMore && !hasActiveComposerFilter && (
                                  <>
                                    <div className="px-2.5 pt-2 pb-1.5">
                                      <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                                        Active Model
                                      </span>
                                    </div>
                                    <div className="mb-2">
                                      <div className="w-full text-left px-2.5 py-2 rounded-[6px] flex items-center justify-between bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] font-medium border-0">
                                        <span className="min-w-0">
                                          <span className="block truncate text-[13px] font-semibold text-neutral-950">
                                            {stripFreeSuffix(selectedInMore.name)}
                                          </span>
                                          <span className="mt-0.5 block truncate text-[11px] font-normal text-neutral-500">
                                            {describeModelCapabilities(
                                              getModelMeta(selectedInMore.id)
                                            )}
                                          </span>
                                        </span>
                                        <Check
                                          size={14}
                                          className="text-neutral-900 shrink-0 stroke-[2.25]"
                                        />
                                      </div>
                                    </div>
                                    <div className="my-1.5 border-t border-neutral-100" />
                                  </>
                                )}
                                {showFallbackOpenRouter && (
                                  <div
                                    className={
                                      connectedProviderIds.length === 0
                                        ? ""
                                        : "order-last mt-2 border-t border-neutral-100 pt-1"
                                    }
                                  >
                                    <div className="px-2.5 pt-1.5 pb-1">
                                      <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                                        OpenRouter
                                      </span>
                                    </div>
                                    <div className="space-y-1">
                                      {freeModels.map((model) => {
                                        const isSelected = model.id === selectedModel;
                                        return (
                                          <button
                                            key={model.id}
                                            type="button"
                                            onClick={() => handleModelSelection(model.id)}
                                            aria-pressed={model.id === selectedModel}
                                            aria-describedby={
                                              modelHoverCard?.model.id === model.id
                                                ? "model-hover-details"
                                                : undefined
                                            }
                                            onMouseEnter={(event) =>
                                              showModelHoverCard(model, event.currentTarget)
                                            }
                                            onMouseLeave={scheduleModelHoverCardClose}
                                            onFocus={(event) =>
                                              showModelHoverCard(model, event.currentTarget)
                                            }
                                            onBlur={scheduleModelHoverCardClose}
                                            className={`w-full text-left px-2.5 py-2 rounded-[6px] flex items-center justify-between transition-colors cursor-pointer border-0 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${
                                              isSelected
                                                ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] font-medium"
                                                : "text-[var(--text-strong,#161616)] hover:bg-[var(--surface-raised,#fafafa)]"
                                            }`}
                                          >
                                            <div className="flex min-w-0 items-center gap-2 pr-2">
                                              <span className="min-w-0">
                                                <span className="block truncate text-[13px] font-semibold leading-snug text-neutral-950">
                                                  {stripFreeSuffix(model.name)}
                                                </span>
                                                <span className="mt-0.5 block truncate text-[11px] font-normal text-neutral-500">
                                                  {describeModelCapabilities(
                                                    getModelMeta(model.id)
                                                  )}
                                                </span>
                                              </span>
                                            </div>
                                            {isSelected && (
                                              <Check
                                                size={14}
                                                className="text-neutral-900 shrink-0 stroke-[2.25]"
                                              />
                                            )}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                {filteredComposerSections.length > 0 && (
                                  <>
                                    {filteredComposerSections.map(
                                      ({
                                        providerId,
                                        providerLabel,
                                        matchingCatalog,
                                        matchingLive,
                                        showCustomRow,
                                      }) => {
                                        return (
                                          <section
                                            key={providerId}
                                            aria-label={`${providerLabel} models`}
                                          >
                                            <div className="px-2.5 pt-1.5 pb-1">
                                              <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                                                {providerLabel}
                                              </span>
                                            </div>
                                            <div className="space-y-1">
                                              {matchingCatalog.map((model) => {
                                                const isSelected = model.id === selectedModel;
                                                const meta = getModelMeta(model.id);
                                                const googleModelNotListed =
                                                  providerId === "google" &&
                                                  googleModelAvailability?.[model.id] === false;
                                                return (
                                                  <button
                                                    key={model.id}
                                                    type="button"
                                                    onClick={() => handleModelSelection(model.id)}
                                                    aria-pressed={model.id === selectedModel}
                                                    disabled={googleModelNotListed}
                                                    aria-label={
                                                      googleModelNotListed
                                                        ? `${model.name}, not listed`
                                                        : model.name
                                                    }
                                                    aria-describedby={
                                                      modelHoverCard?.model.id === model.id
                                                        ? "model-hover-details"
                                                        : undefined
                                                    }
                                                    onMouseEnter={(event) =>
                                                      showModelHoverCard(model, event.currentTarget)
                                                    }
                                                    onMouseLeave={scheduleModelHoverCardClose}
                                                    onFocus={(event) =>
                                                      showModelHoverCard(model, event.currentTarget)
                                                    }
                                                    onBlur={scheduleModelHoverCardClose}
                                                    className={`w-full text-left px-2.5 py-2 rounded-[6px] flex items-center justify-between transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${
                                                      isSelected
                                                        ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] font-medium"
                                                        : "text-[var(--text-strong,#161616)] hover:bg-[var(--surface-raised,#fafafa)]"
                                                    } ${
                                                      googleModelNotListed
                                                        ? "cursor-not-allowed opacity-55 hover:bg-transparent"
                                                        : ""
                                                    }`}
                                                  >
                                                    <span className="min-w-0">
                                                      <span className="block truncate text-[13px] font-semibold leading-snug text-neutral-950">
                                                        {stripFreeSuffix(model.name)}
                                                      </span>
                                                      <span className="mt-0.5 block truncate text-[11px] font-normal text-neutral-500">
                                                        {googleModelNotListed
                                                          ? "Not listed"
                                                          : describeModelCapabilities(meta)}
                                                      </span>
                                                    </span>
                                                    {isSelected && !googleModelNotListed && (
                                                      <Check
                                                        size={14}
                                                        className="shrink-0 text-neutral-900"
                                                      />
                                                    )}
                                                  </button>
                                                );
                                              })}
                                              {showCustomRow && configuredCustomModelId && (
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    handleModelSelection("custom-model")
                                                  }
                                                  aria-label={`${configuredCustomModelId}, custom model`}
                                                  className={`w-full text-left px-2.5 py-2 rounded-[6px] flex items-center justify-between transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${
                                                    selectedModel === "custom-model"
                                                      ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] font-medium"
                                                      : "text-[var(--text-strong,#161616)] hover:bg-[var(--surface-raised,#fafafa)]"
                                                  }`}
                                                >
                                                  <span className="min-w-0">
                                                    <span className="block truncate font-mono text-[12.5px] font-semibold leading-snug text-neutral-950">
                                                      {configuredCustomModelId}
                                                    </span>
                                                    <span className="mt-0.5 block truncate text-[11px] font-normal text-neutral-500">
                                                      Custom
                                                    </span>
                                                  </span>
                                                  {selectedModel === "custom-model" && (
                                                    <Check
                                                      size={14}
                                                      className="shrink-0 text-neutral-900"
                                                    />
                                                  )}
                                                </button>
                                              )}
                                              {matchingLive.map((item) => {
                                                const isLiveSelected =
                                                  selectedModel === "custom-model" &&
                                                  customModelProvider === item.sourceProviderId &&
                                                  customModelId === item.id;
                                                return (
                                                  <button
                                                    key={`live:${item.sourceProviderId}:${item.id}`}
                                                    type="button"
                                                    onClick={() => {
                                                      setCustomProvider(item.sourceProviderId);
                                                      setCustomModel(item.id);
                                                      handleModelSelection("custom-model");
                                                    }}
                                                    className={`w-full text-left px-2.5 py-2 rounded-[6px] flex items-center justify-between transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${
                                                      isLiveSelected
                                                        ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] font-medium"
                                                        : "text-[var(--text-strong,#161616)] hover:bg-[var(--surface-raised,#fafafa)]"
                                                    }`}
                                                  >
                                                    <span className="min-w-0">
                                                      <span className="block truncate text-[13px] font-semibold leading-snug text-neutral-950">
                                                        {stripFreeSuffix(item.name)}
                                                      </span>
                                                      <span className="mt-0.5 block truncate font-mono text-[10.5px] font-normal text-neutral-500">
                                                        {item.id}
                                                      </span>
                                                    </span>
                                                    {isLiveSelected && (
                                                      <Check
                                                        size={14}
                                                        className="shrink-0 text-neutral-900"
                                                      />
                                                    )}
                                                  </button>
                                                );
                                              })}
                                            </div>
                                          </section>
                                        );
                                      }
                                    )}
                                  </>
                                )}
                                {!showFallbackOpenRouter &&
                                  filteredComposerSections.length === 0 && (
                                    <div className="px-2.5 py-6 text-center text-[12px] text-[var(--text-muted,#747474)]">
                                      <p className="m-0">No matching models.</p>
                                      {hasActiveComposerFilter && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setModelPickerProviderFilter("all");
                                            setModelPickerFilter("all");
                                          }}
                                          className="mt-2 cursor-pointer rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-raised,#fafafa)] px-2 py-1 text-[11px] font-medium text-[var(--text-strong,#161616)] transition-colors hover:border-[var(--text-muted,#808080)]"
                                        >
                                          Reset filters
                                        </button>
                                      )}
                                    </div>
                                  )}
                              </div>

                              <div className="my-1.5 shrink-0 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]" />

                              {/* Effort Option */}
                              {supportsEffort && (
                                <div
                                  className="shrink-0"
                                  onMouseEnter={(event) => {
                                    if (hasFlyoutRoom) showEffortSubmenu(event.currentTarget);
                                  }}
                                >
                                  <button
                                    type="button"
                                    onClick={(event) => showEffortSubmenu(event.currentTarget)}
                                    className={`w-full text-left px-2.5 py-2 rounded-[6px] flex items-center justify-between transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${
                                      activeSubmenu === "effort"
                                        ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)]"
                                        : "text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                                    }`}
                                  >
                                    <span className="text-[12px] font-medium text-[var(--text-strong,#161616)]">
                                      Effort
                                    </span>
                                    <div className="flex items-center gap-1.5 text-[var(--text-muted,#808080)]">
                                      <span className="text-[11px] text-[var(--text-weak,#5c5c5c)] font-normal">
                                        {selectedEffort}
                                      </span>
                                      <ChevronRight size={13} />
                                    </div>
                                  </button>
                                </div>
                              )}

                              <button
                                type="button"
                                onClick={() => {
                                  modelCatalogTriggerRef.current =
                                    dropdownRef.current?.querySelector("button") ?? null;
                                  setIsModelDropdownOpen(false);
                                  setActiveSubmenu(null);
                                  setIsModelCatalogOpen(true);
                                }}
                                className="w-full shrink-0 text-left px-2.5 py-2 rounded-[6px] flex items-center justify-between text-[var(--text-strong,#161616)] transition-colors cursor-pointer border-0 hover:bg-[var(--surface-raised,#fafafa)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                              >
                                <span className="text-[12px] font-medium text-[var(--text-strong,#161616)]">
                                  More models
                                </span>
                                <ChevronRight
                                  size={14}
                                  className="text-[var(--text-muted,#808080)]"
                                />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                    return window.innerWidth < 768
                      ? createPortal(<div data-chat-surface="opencode">{menu}</div>, document.body)
                      : menu;
                  })()}
              </div>

              {sandboxPolicy &&
                onChangeSandboxPolicy &&
                (sandboxPolicy === "auto" || isSandboxPolicyMenuOpen) && (
                  <div className="hidden sm:block relative shrink-0" ref={sandboxPolicyMenuRef}>
                    <div className="h-[26px] shrink-0 inline-flex items-center rounded-full border-0 bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)] transition-colors">
                      <button
                        type="button"
                        data-testid="chat-sandbox-policy-pill"
                        aria-haspopup="menu"
                        aria-expanded={isSandboxPolicyMenuOpen}
                        aria-label={
                          sandboxPolicy === "ask"
                            ? "Approval gate: Ask before workspace edits"
                            : "Approval gate: Auto-approve workspace edits"
                        }
                        title={
                          sandboxPolicy === "ask"
                            ? "Ask before workspace changes"
                            : "Auto-approve workspace changes for this session"
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isSandboxPolicyMenuOpen) {
                            setIsSandboxPolicyMenuOpen(false);
                            setIsPromptGenieMenuOpen(false);
                          } else {
                            const rect = pageRect(e.currentTarget);
                            const spaceBelow = pageSize().height - rect.bottom;
                            const spaceAbove = rect.top;
                            setSandboxPolicyMenuDirection(
                              spaceBelow < 160 && spaceAbove > spaceBelow ? "up" : "down"
                            );
                            setIsModelDropdownOpen(false);
                            setActiveSubmenu(null);
                            setModelHoverCard(null);
                            setIsPlusMenuOpen(false);
                            setIsSwarmMenuOpen(false);
                            setIsContextMenuOpen(false);
                            if (rawTriggerKey) setDismissedTriggerKey(rawTriggerKey);
                            setIsSandboxPolicyMenuOpen(true);
                          }
                        }}
                        className="h-[26px] shrink-0 inline-flex items-center gap-1 rounded-l-full border-0 bg-transparent pl-2.5 pr-1 text-[12px] leading-[18px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] cursor-pointer"
                      >
                        <span>{sandboxPolicy === "auto" ? "Auto edits" : "Ask edits"}</span>
                      </button>
                      {sandboxPolicy === "auto" && (
                        <button
                          type="button"
                          aria-label="Reset edit approval policy to Ask edits"
                          title="Reset to Ask edits"
                          onClick={(e) => {
                            e.stopPropagation();
                            requestSandboxPolicyChange("ask");
                            setIsSandboxPolicyMenuOpen(false);
                          }}
                          className="h-[26px] w-[20px] inline-flex items-center justify-center rounded-r-full border-0 bg-transparent text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] cursor-pointer transition-colors"
                        >
                          <X size={11} strokeWidth={2} aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    {isSandboxPolicyMenuOpen && (
                      <div
                        role="menu"
                        aria-label="Edit approval policy"
                        onClick={(e) => e.stopPropagation()}
                        className={`absolute right-0 w-56 rounded-[4px] bg-[var(--surface-base,#ffffff)] border-0 shadow-[0_0_0_0.5px_rgba(0,0,0,0.14),0_4px_14px_rgba(0,0,0,0.09)] p-0.5 space-y-0.5 z-50 text-[12px] animate-in fade-in zoom-in-95 duration-100 select-none ${
                          sandboxPolicyMenuDirection === "up" ? "bottom-full mb-2" : "top-full mt-2"
                        }`}
                      >
                        {[
                          {
                            value: "ask" as const,
                            label: "Ask edits",
                            description: "Ask before workspace changes",
                          },
                          {
                            value: "auto" as const,
                            label: "Auto edits",
                            description: "Auto-approve workspace changes",
                          },
                        ].map((option) => {
                          const isActive = sandboxPolicy === option.value;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              role="menuitemradio"
                              aria-checked={isActive}
                              data-testid={`sandbox-policy-option-${option.value}`}
                              onClick={() => {
                                requestSandboxPolicyChange(option.value);
                                setIsSandboxPolicyMenuOpen(false);
                              }}
                              className={`w-full text-left px-2 py-1.5 rounded-[3px] flex items-start justify-between gap-2 transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] ${
                                isActive
                                  ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-strong,#161616)]"
                                  : "text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-[12px] font-medium text-[var(--text-strong,#161616)]">
                                  {option.label}
                                </div>
                                <div className="text-[11px] text-[var(--text-weak,#5c5c5c)] leading-[15px]">
                                  {option.description}
                                </div>
                              </div>
                              {isActive && (
                                <Check
                                  size={13}
                                  strokeWidth={2}
                                  className="shrink-0 mt-0.5 text-[var(--text-strong,#161616)]"
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

              {showContextMeter && contextUsage && contextMeter && (
                <div className="hidden relative shrink-0" ref={contextMenuRef}>
                  <button
                    type="button"
                    data-testid="chat-context-meter-trigger"
                    aria-haspopup="dialog"
                    aria-expanded={isContextMenuOpen}
                    aria-label={`Context window ${contextMeter.formattedPercent} used (~${contextMeter.formattedUsed} of ${contextMeter.formattedLimit} tokens)`}
                    title={`Context: ~${contextMeter.formattedUsed} / ${contextMeter.formattedLimit} (${contextMeter.formattedPercent})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isContextMenuOpen) {
                        setIsContextMenuOpen(false);
                      } else {
                        const rect = pageRect(e.currentTarget);
                        const spaceBelow = pageSize().height - rect.bottom;
                        const spaceAbove = rect.top;
                        setContextMenuDirection(
                          spaceBelow < 220 && spaceAbove > spaceBelow ? "up" : "down"
                        );
                        setIsModelDropdownOpen(false);
                        setActiveSubmenu(null);
                        setModelHoverCard(null);
                        setIsPlusMenuOpen(false);
                        setIsSwarmMenuOpen(false);
                        setIsSandboxPolicyMenuOpen(false);
                        setIsPromptGenieMenuOpen(false);
                        if (rawTriggerKey) setDismissedTriggerKey(rawTriggerKey);
                        setIsContextMenuOpen(true);
                      }
                    }}
                    className={`h-[28px] shrink-0 flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] tabular-nums transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${
                      isContextMenuOpen ||
                      contextMeter.tone !== "normal" ||
                      contextUsage.isCompacting
                        ? "bg-neutral-100 text-neutral-900 font-medium"
                        : "font-[440] text-neutral-500 hover:bg-neutral-100/80 hover:text-neutral-900"
                    }`}
                  >
                    {contextUsage.isCompacting ? (
                      <LoaderCircle
                        size={13}
                        className="animate-spin text-neutral-700"
                        aria-hidden="true"
                      />
                    ) : (
                      (() => {
                        const ringCircumference = 2 * Math.PI * 5.5;
                        const ringOffset = ringCircumference * (1 - contextMeter.percent / 100);
                        return (
                          <svg
                            width={14}
                            height={14}
                            viewBox="0 0 16 16"
                            fill="none"
                            aria-hidden="true"
                            className="shrink-0 -rotate-90"
                          >
                            <circle cx={8} cy={8} r={5.5} stroke="#e5e5e5" strokeWidth={1.75} />
                            <circle
                              cx={8}
                              cy={8}
                              r={5.5}
                              stroke="currentColor"
                              strokeWidth={1.75}
                              strokeLinecap="round"
                              strokeDasharray={ringCircumference}
                              strokeDashoffset={ringOffset}
                            />
                          </svg>
                        );
                      })()
                    )}
                    <span className="font-mono text-[11px] leading-none">
                      {contextMeter.formattedPercent}
                    </span>
                  </button>

                  {isContextMenuOpen && (
                    <div
                      role="dialog"
                      aria-label="Context window usage"
                      onClick={(e) => e.stopPropagation()}
                      className={`absolute right-0 w-[264px] rounded-[10px] bg-[var(--surface-base,#ffffff)] border-0 shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_6px_20px_rgba(0,0,0,0.10)] overflow-hidden z-50 text-[12px] text-[var(--text-weak,#5c5c5c)] select-none animate-in fade-in zoom-in-95 duration-100 max-md:fixed max-md:left-2 max-md:right-2 max-md:top-auto max-md:w-auto max-md:bottom-[calc(5rem+env(safe-area-inset-bottom))] max-md:mb-0 ${
                        contextMenuDirection === "up" ? "bottom-full mb-2" : "top-full mt-2"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 py-2.5">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="text-[13px] font-[530] tracking-[-0.04px] text-neutral-900">
                            Context
                          </span>
                          {contextUsage.hasCheckpoint && (
                            <span className="rounded-full border border-neutral-200 bg-white px-1.5 py-0.5 text-[10px] font-medium leading-none text-neutral-600">
                              Compacted
                            </span>
                          )}
                        </div>
                        <span className="text-[13px] font-[530] tracking-[-0.04px] text-neutral-900 tabular-nums">
                          {contextMeter.formattedPercent}
                        </span>
                      </div>

                      <div className="px-3 py-2.5 space-y-2.5">
                        <div className="relative h-1 w-full overflow-hidden rounded-full bg-neutral-100">
                          <div
                            className={`h-full rounded-full transition-all ${
                              contextMeter.tone === "warning" ? "bg-neutral-700" : "bg-neutral-900"
                            }`}
                            style={{ width: `${contextMeter.percent}%` }}
                          />
                          <span
                            aria-hidden="true"
                            title="Auto-compact threshold (80%)"
                            className="pointer-events-none absolute inset-y-0 left-[80%] w-px bg-neutral-300"
                          />
                        </div>

                        <dl className="space-y-1 text-[12px] leading-5 tracking-[-0.02px]">
                          <div className="flex items-center justify-between gap-2">
                            <dt className="text-neutral-500">Tokens</dt>
                            <dd className="font-medium text-neutral-900 tabular-nums">
                              ~{contextMeter.formattedUsed}{" "}
                              <span className="font-normal text-neutral-400">
                                / {contextMeter.formattedLimit}
                              </span>
                            </dd>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <dt className="text-neutral-500">Turns</dt>
                            <dd className="text-neutral-700 tabular-nums">
                              {contextUsage.messageCount}{" "}
                              {contextUsage.messageCount === 1 ? "message" : "messages"}
                            </dd>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <dt className="text-neutral-500">Auto-compact</dt>
                            <dd className="text-neutral-500 tabular-nums">At 80%</dd>
                          </div>
                        </dl>
                      </div>

                      <div className="border-t border-neutral-100 p-1.5">
                        {contextUsage.isCompacting ? (
                          <button
                            type="button"
                            onClick={() => {
                              contextUsage.onCancelCompact?.();
                              setIsContextMenuOpen(false);
                            }}
                            className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-[12px] font-medium text-neutral-900 hover:bg-neutral-100/80 transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                          >
                            <span className="flex items-center gap-2">
                              <LoaderCircle
                                size={13}
                                className="animate-spin text-neutral-600 shrink-0"
                                aria-hidden="true"
                              />
                              <span>Cancel compaction</span>
                            </span>
                            <span className="text-[11px] font-normal text-neutral-400">
                              Running
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!contextUsage.canCompact}
                            title={
                              !contextUsage.canCompact
                                ? contextUsage.disabledReason
                                : "Summarize older messages (/compact)"
                            }
                            onClick={() => {
                              contextUsage.onCompact();
                              setIsContextMenuOpen(false);
                            }}
                            className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-[12px] font-medium text-neutral-900 hover:bg-neutral-100/80 transition-colors cursor-pointer border-0 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                          >
                            <span className="flex items-center gap-2">
                              <Minimize2
                                size={13}
                                strokeWidth={1.75}
                                className="text-neutral-600 shrink-0"
                                aria-hidden="true"
                              />
                              <span>Compact context</span>
                            </span>
                            {contextUsage.canCompact ? (
                              <kbd className="rounded border border-neutral-200 bg-neutral-50 px-1.5 py-0.5 font-mono text-[10px] font-normal text-neutral-500">
                                /compact
                              </kbd>
                            ) : (
                              contextUsage.disabledReason && (
                                <span className="truncate max-w-[115px] text-[11px] font-normal text-neutral-400 tabular-nums">
                                  {contextUsage.disabledReason.replace("Needs at least ", "Min ")}
                                </span>
                              )
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {!chapterContextLabel && (
                <PreSendCostPill
                  modelId={selectedModel}
                  draftText={visibleText}
                  historyChars={estimatedHistoryChars}
                  attachmentChars={estimatedAttachmentChars}
                  isLocalModelActive={Boolean(localModelConfig?.enabled)}
                  localModelName={localModelConfig?.model}
                />
              )}

              {!chapterContextLabel && (
                <PromptGenieControl
                  hasDraft={Boolean(visibleText.trim())}
                  isUpgrading={genieState.isUpgrading}
                  activePresetId={genieState.activePresetId}
                  activeCustomPresetId={genieState.activeCustomPresetId}
                  customPresets={effectivePromptGeniePrefs.customPresets}
                  oneOffInstruction={genieState.oneOffInstruction}
                  includeAttachedContext={genieState.includeAttachedContext}
                  attachedContextCount={attachedContextCount}
                  swarmContextActive={swarmContextActive}
                  activeTeamLabel={activeTeamPreset?.name ?? null}
                  lintResult={draftLintResult}
                  lintDismissed={isDraftLintDismissed}
                  lockedSegmentCount={lockedSegments.length}
                  isMenuOpen={isPromptGenieMenuOpen}
                  menuDirection={promptGenieMenuDirection}
                  menuRef={promptGenieMenuRef}
                  onTriggerUpgrade={() => void runPromptGenieUpgrade()}
                  onCancelUpgrade={cancelPromptGenieUpgrade}
                  onToggleMenu={(e) => {
                    e.stopPropagation();
                    if (isPromptGenieMenuOpen) {
                      setIsPromptGenieMenuOpen(false);
                    } else {
                      const rect = pageRect(e.currentTarget);
                      const spaceBelow = pageSize().height - rect.bottom;
                      const spaceAbove = rect.top;
                      setPromptGenieMenuDirection(
                        spaceBelow < 320 && spaceAbove > spaceBelow ? "up" : "down"
                      );
                      setIsModelDropdownOpen(false);
                      setActiveSubmenu(null);
                      setModelHoverCard(null);
                      setIsPlusMenuOpen(false);
                      setIsSwarmMenuOpen(false);
                      setIsContextMenuOpen(false);
                      setIsSandboxPolicyMenuOpen(false);
                      if (rawTriggerKey) setDismissedTriggerKey(rawTriggerKey);
                      setIsPromptGenieMenuOpen(true);
                    }
                  }}
                  onCloseMenu={() => setIsPromptGenieMenuOpen(false)}
                  onSelectPreset={(presetId, customPresetId) => {
                    dispatchGenie({ type: "SET_PRESET", presetId, customPresetId });
                  }}
                  onChangeOneOffInstruction={(instruction) => {
                    dispatchGenie({ type: "SET_ONE_OFF_INSTRUCTION", instruction });
                  }}
                  onApplyLintFix={handleApplyLintFix}
                  onDismissLint={() => setDismissedLintDraft(visibleText)}
                  onLockSelection={handleLockSelection}
                  onToggleIncludeAttachedContext={(include) => {
                    dispatchGenie({ type: "SET_INCLUDE_ATTACHED_CONTEXT", include });
                  }}
                  onUpgradeWithCurrentOptions={() => void runPromptGenieUpgrade()}
                  onOpenSettings={
                    onOpenPromptGenieSettings
                      ? () => {
                          setIsPromptGenieMenuOpen(false);
                          onOpenPromptGenieSettings();
                        }
                      : undefined
                  }
                />
              )}

              {/* Send action stays available for follow-ups while generation can be stopped separately. */}
              {isThinking ? (
                <div className="flex shrink-0 items-center gap-1.5">
                  {onQueueMessage && (
                    <button
                      type="button"
                      onClick={() => handleSubmit()}
                      disabled={
                        isQueueFull ||
                        isSendDisabled ||
                        visibleIsReadingFiles ||
                        isImageCapabilityBlocked ||
                        (!visibleText.trim() &&
                          visibleAttachments.length === 0 &&
                          quotes.length === 0)
                      }
                      aria-busy={visibleIsReadingFiles}
                      title={
                        isQueueFull
                          ? "Follow-up queue is full"
                          : visibleIsReadingFiles
                            ? "Reading files…"
                            : "Queue follow-up"
                      }
                      aria-label={visibleIsReadingFiles ? "Reading files…" : "Queue follow-up"}
                      className="group h-11 w-11 sm:h-[28px] sm:w-[28px] flex items-center justify-center rounded-md border-0 bg-transparent p-0 shadow-none transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                    >
                      <span
                        className={`flex h-8 w-8 sm:h-[28px] sm:w-[28px] items-center justify-center rounded-md transition-all duration-150 ${
                          !isQueueFull &&
                          !isSendDisabled &&
                          !visibleIsReadingFiles &&
                          !isImageCapabilityBlocked &&
                          (Boolean(visibleText.trim()) ||
                            visibleAttachments.length > 0 ||
                            quotes.length > 0)
                            ? "bg-neutral-900 text-white hover:bg-neutral-800 active:scale-95 cursor-pointer"
                            : "bg-[#b4b4b4] text-white opacity-100 cursor-not-allowed"
                        }`}
                      >
                        {visibleIsReadingFiles ? (
                          <LoaderCircle size={15} className="animate-spin text-neutral-500" />
                        ) : (
                          <ArrowUp size={16} strokeWidth={2.5} />
                        )}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onStopThinking?.()}
                    title="Stop generation"
                    aria-label="Stop generation"
                    className="inline-flex h-11 w-11 sm:h-[28px] sm:w-[28px] items-center justify-center rounded-md border-0 bg-transparent p-0 shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 cursor-pointer"
                  >
                    <span className="flex h-8 w-8 sm:h-[28px] sm:w-[28px] items-center justify-center rounded-md bg-neutral-900 text-white transition-all hover:bg-neutral-800 active:scale-95">
                      <Square size={12} fill="currentColor" strokeWidth={0} />
                    </span>
                  </button>
                </div>
              ) : showNextPracticeProblemMorph ? (
                <button
                  type="button"
                  data-testid="composer-next-problem-button"
                  onClick={() => onNextPracticeProblem?.()}
                  title="Next problem (Enter)"
                  aria-label="Next problem"
                  className="inline-flex h-9 sm:h-[28px] shrink-0 items-center gap-1.5 rounded-full border-0 bg-neutral-900 px-3 text-[12px] font-medium text-white transition-all duration-150 hover:bg-neutral-800 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                >
                  <span>Next problem</span>
                  <ArrowRight size={13.5} strokeWidth={2.25} aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSubmit()}
                  disabled={
                    isSendDisabled ||
                    visibleIsReadingFiles ||
                    isImageCapabilityBlocked ||
                    (!visibleText.trim() && visibleAttachments.length === 0 && quotes.length === 0)
                  }
                  aria-busy={visibleIsReadingFiles}
                  title={
                    visibleIsReadingFiles
                      ? "Reading files…"
                      : isImageCapabilityBlocked
                        ? "Choose a model that accepts images to send this attachment"
                        : !visibleText.trim() &&
                            visibleAttachments.length === 0 &&
                            quotes.length === 0
                          ? "Type a message to send"
                          : "Send message"
                  }
                  aria-label={visibleIsReadingFiles ? "Reading files…" : "Send message"}
                  className={`group h-11 w-11 rounded-md sm:h-[28px] sm:w-[28px] flex items-center justify-center border-0 bg-transparent p-0 shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${
                    (Boolean(visibleText.trim()) ||
                      visibleAttachments.length > 0 ||
                      quotes.length > 0) &&
                    !isImageCapabilityBlocked
                      ? "cursor-pointer"
                      : "cursor-not-allowed"
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 sm:h-[28px] sm:w-[28px] items-center justify-center rounded-md transition-all duration-150 ${
                      (Boolean(visibleText.trim()) || visibleAttachments.length > 0) &&
                      !isImageCapabilityBlocked
                        ? "bg-[var(--text-strong,#161616)] text-[var(--surface-base,#ffffff)] hover:opacity-90 active:scale-95"
                        : "bg-[var(--surface-inset,#e4e4e7)] text-[var(--text-muted,#a1a1aa)]"
                    }`}
                  >
                    {visibleIsReadingFiles ? (
                      <LoaderCircle size={15} className="animate-spin text-neutral-500" />
                    ) : (
                      <ArrowUp
                        size={16}
                        strokeWidth={2.5}
                        className={`transition-transform duration-150 ${
                          !chapterContextLabel &&
                          (Boolean(visibleText.trim()) ||
                            visibleAttachments.length > 0 ||
                            quotes.length > 0)
                            ? "group-hover:-translate-y-0.5"
                            : ""
                        }`}
                      />
                    )}
                  </span>
                </button>
              )}
            </div>
          </div>
          {dictationError && (
            <p role="status" className="text-xs text-neutral-600 font-medium px-1">
              {dictationError}
            </p>
          )}
        </div>
      </div>
      {modelHoverCard &&
        createPortal(
          <div data-chat-surface="opencode">
            <ModelDetailsCard
              model={modelHoverCard.model}
              style={{ left: modelHoverCard.left, top: modelHoverCard.top }}
              onMouseEnter={keepModelHoverCardOpen}
              onMouseLeave={scheduleModelHoverCardClose}
            />
          </div>,
          document.body
        )}
      {isModelCatalogOpen && (
        <ModelCatalogModal
          selectedModel={selectedModel}
          selectedCustomModel={customModelId}
          selectedCustomProvider={customModelProvider}
          hasKey={hasKey}
          signedIn={Boolean(userId)}
          hasAccessToFreeModels={hasAccessToFreeModels}
          discoveredModelsByProvider={discoveredModelsByProvider}
          googleModelAvailability={googleModelAvailability}
          isCheckingGoogleModels={isCheckingGoogleModels}
          modalRef={modelCatalogRef}
          closeButtonRef={modelCatalogCloseRef}
          onSelectModel={handleModelSelection}
          onSelectDiscoveredModel={(providerId, upstreamModelId) => {
            setCustomProvider(providerId);
            setCustomModel(upstreamModelId);
            handleModelSelection("custom-model");
          }}
          {...(onOpenProviders
            ? {
                onConnectProvider: () => {
                  setIsModelCatalogOpen(false);
                  onOpenProviders();
                },
              }
            : {})}
          onClose={() => setIsModelCatalogOpen(false)}
        />
      )}
      {visibleLightboxImage && (
        <ImageLightboxModal
          src={visibleLightboxImage.src}
          alt={visibleLightboxImage.alt}
          fileName={visibleLightboxImage.fileName}
          fileSize={visibleLightboxImage.fileSize}
          onClose={() => setActiveLightboxImage(null)}
        />
      )}
    </>
  );
};

function ModelDetailsCard({
  model,
  style,
  onMouseEnter,
  onMouseLeave,
}: {
  model: AiModelOption;
  style: React.CSSProperties;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}) {
  const metadata = getModelMeta(model.id);
  const provider = metadata.isFree
    ? "OpenRouter"
    : metadata.provider === "custom"
      ? "OpenRouter"
      : (PROVIDER_CATALOG[metadata.provider]?.name ?? metadata.provider);
  const inputs = metadata.inputModalities?.map(modalityLabel).join(", ");

  return (
    <div
      id="model-hover-details"
      role="tooltip"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className="model-details-card"
      style={style}
    >
      <div className="model-details-header">
        <div className="model-details-model" title={stripFreeSuffix(model.name)}>
          {stripFreeSuffix(model.name)}
        </div>
        <div className="model-details-provider">{provider}</div>
      </div>
      <dl className="model-details-grid">
        {inputs && (
          <>
            <dt>Inputs</dt>
            <dd>{inputs}</dd>
          </>
        )}
        {metadata.supportsReasoning !== undefined && (
          <>
            <dt>Reasoning</dt>
            <dd>{metadata.supportsReasoning ? "Yes" : "No"}</dd>
          </>
        )}
        {metadata.supportsTools !== undefined && (
          <>
            <dt>Tools</dt>
            <dd>{metadata.supportsTools ? "Yes" : "No"}</dd>
          </>
        )}
        {metadata.contextWindowTokens && (
          <>
            <dt>Context</dt>
            <dd className="tabular-nums font-mono">
              {metadata.contextWindowTokens.toLocaleString()}
            </dd>
          </>
        )}
        {metadata.maxOutputTokens && (
          <>
            <dt>Max output</dt>
            <dd className="tabular-nums font-mono">{metadata.maxOutputTokens.toLocaleString()}</dd>
          </>
        )}
      </dl>
    </div>
  );
}

function modalityLabel(modality: string): string {
  return modality[0]?.toUpperCase() + modality.slice(1);
}
