import type { ChatAttachmentFile } from "../../../app/files/chatAttachments";
import type { LiveChatActivity } from "./thinkingProgress";
import type {
  ChatExecutionTrace,
  ChatProgressTask,
  ChatSwarmState,
  CodingChallengeMetadata,
  DebugLabMetadata,
  DrawingPadMetadata,
  FlashcardsMetadata,
  SessionNotesMetadata,
  SideChatMetadata,
  SqlLabMetadata,
  TeachbackMetadata,
  TeachingPracticeMetadata,
  TokenUsage,
  WorkspacePanelPayload,
} from "@charan-interiors/contracts";

export type ChatMessageAttachment = {
  id?: string;
  name: string;
  size: number;
  type?: string;
  uploadedAt?: number;
  content?: string;
  base64Data?: string;
  mimeType?: string;
  previewUrl?: string;
  storagePath?: string;
  documentHash?: string;
};

export interface ChatSource {
  title: string;
  url?: string;
  snippet?: string;
}

export interface ChatQuote {
  id: string;
  text: string;
  sourceMessageId?: string;
  sourceLabel?: string;
  startLine?: number;
  endLine?: number;
  language?: string;
  note?: string;
}

export interface ResponseVersion {
  id: string;
  content: string;
  model?: AiModelId;
  thinkingTime?: string;
  usage?: TokenUsage;
  activities?: LiveChatActivity[];
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  /** React key when it must outlive `id`, which changes once the message is saved. */
  renderKey?: string;
  role: "user" | "assistant";
  content: string;
  sequence?: number;
  timestamp?: string;
  thinkingTime?: string; // elapsed generation time, e.g. "7s"
  reasoning?: string; // streamed internal reasoning/thought text
  model?: AiModelId;
  tokensPerSecond?: number;
  sources?: ChatSource[];
  usage?: TokenUsage;
  executionTrace?: ChatExecutionTrace;
  taskPlan?: ChatProgressTask[];
  swarmState?: ChatSwarmState;
  activities?: LiveChatActivity[];
  /** /teaching or /practice state after this turn, including the question awaiting the learner. */
  teachingPractice?: TeachingPracticeMetadata;
  /** Slash-command mode state after this turn (/flashcards, /coding, /debug, /teachback, /sql, /notes, /draw, /side). */
  flashcards?: FlashcardsMetadata;
  coding?: CodingChallengeMetadata;
  debug?: DebugLabMetadata;
  teachback?: TeachbackMetadata;
  sql?: SqlLabMetadata;
  notes?: SessionNotesMetadata;
  draw?: DrawingPadMetadata;
  side?: SideChatMetadata;
  workspacePanel?: WorkspacePanelPayload;
  actionChips?: string[];
  isThinking?: boolean;
  isStreaming?: boolean;
  attachments?: ChatMessageAttachment[];
  quotes?: ChatQuote[];
  canSaveArtifact?: boolean;
  generationStatus?: "stopped" | "error";
  versions?: ResponseVersion[];
  activeVersionIndex?: number;
  feedback?: "up" | "down" | null;
  retryPayload?: {
    prompt: string;
    model: AiModelId;
    effort: EffortLevel;
    attachments: ChatAttachmentFile[];
    swarmMode?: SwarmMode;
  };
}

export interface ChatConversation {
  id: string;
  title: string;
  model?: AiModelId;
  projectId?: string | null;
  lastUpdated?: string;
  badge?: string; // e.g. "Demo"
  hasDot?: boolean; // small colored dot
  isLoading?: boolean; // small rotating ring / spinner
  isScheduled?: boolean;
  isPinned?: boolean;
  isArchived?: boolean;
  isSideQuestion?: boolean;
  /** /side on a lesson: the lesson conversation it reads, and how many of its messages were copied. */
  sideParentId?: string;
  sideParentMessageCount?: number;
  checkpoint?: { summary: string; coveredThroughSequence: number; createdAt: number } | null;
  messages: ChatMessage[];
}

export type AiModelId =
  | "openrouter-nemotron-3.5-lightning-free"
  | "openrouter-nemotron-3-ultra-free"
  | "openrouter-inkling-small-free"
  | "openrouter-nemotron-3-super-free"
  | "openrouter-flint-v1-free"
  | "claude-opus-5.5"
  | "claude-fable-5.2"
  | "claude-fable-5.1"
  | "gpt-6-astra"
  | "google/gemini-4-carbon"
  | "gpt-6.1-sol"
  | "grok-4.7"
  | "deepseek-v4.1-flash"
  | "deepseek-v4-pro"
  | "kimi-k3.1-pro"
  | "qwen3.8-max"
  | "gpt-6-luna"
  | "custom-model"
  | "gemini-3.8-flash"
  | "gemini-3.5-flash-lite"
  | (string & {});

export type EffortLevel = "Low" | "Medium" | "High" | "Extra" | "Max";

export type SwarmMode = "auto" | "swarm" | "off" | "plan";

export interface AiModelOption {
  id: AiModelId;
  name: string;
  tag?: string;
  description?: string;
}
