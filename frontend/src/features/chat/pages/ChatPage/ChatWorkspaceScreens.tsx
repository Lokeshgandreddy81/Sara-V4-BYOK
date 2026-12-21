import React from "react";
import { ArrowLeft, BookOpen } from "lucide-react";
import { PageRoute } from "../../../../app/components/PageRoute";
import { lazyWithRetry } from "../../../../app/components/lazyWithRetry";
import { ChatScreenLoading } from "./screens/ChatScreenLoading";
import type { CustomizeCategory } from "../../../customize";
import type { ChatConversation } from "../../components/chatTypes";
import { ArchivedChatsScreen } from "../../components/ArchivedChatsScreen";
import { FeedbackScreen } from "../../components/FeedbackScreen";
import { TeamsWorkspaceView } from "../../components/TeamPresetPanel";
import type {
  CreateTeamPresetRequest,
  TeamPreset,
  UpdateTeamPresetRequest,
} from "@charan-interiors/contracts";
import type {
  LinkedThreadDocument,
  LinkThreadDocumentInput,
} from "../../../chapters/publicApi";
import { ChatChaptersModeToggle } from "../../components/ChatChaptersModeToggle";

const ProjectsScreen = lazyWithRetry(() =>
  import("../../../projects").then((feature) => ({ default: feature.ProjectsScreen }))
);
const ArtifactsScreen = lazyWithRetry(() => import("../../../artifacts"));
const CustomizeScreen = lazyWithRetry(() => import("../../../customize"));
const PluginsScreen = lazyWithRetry(() => import("../../../plugins"));
const BenchmarksScreen = lazyWithRetry(() =>
  import("../../../benchmarks").then((feature) => ({ default: feature.ChatBenchmarksScreen }))
);
const RoadmapsScreen = lazyWithRetry(() =>
  import("../../../roadmaps").then((feature) => ({ default: feature.RoadmapsScreen }))
);
const ChaptersScreen = lazyWithRetry(() =>
  import("../../../chapters").then((feature) => ({
    default: feature.ChatChaptersScreen,
  }))
);
const ScheduledTasksScreen = lazyWithRetry(() =>
  import("../../../scheduled").then((feature) => ({ default: feature.ChatScheduledTasksScreen }))
);

export type ChatWorkspaceView =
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

export interface ChatWorkspaceScreensProps {
  activeView: ChatWorkspaceView;
  customizeInitialCategory: CustomizeCategory;
  projectsNavKey: number;
  benchmarksNavKey: number;
  isScheduledTasksOpen: boolean;
  conversations: ChatConversation[];
  onSelectView: (view: "chat") => void;
  onRestoreConversation: (id: string) => Promise<boolean>;
  onOpenArchivedConversation: (id: string) => Promise<boolean>;
  onOpenConversation?: (id: string) => void;
  onNavigateToChat: (prompt?: string) => void;
  onCloseScheduledTasks: () => void;
  onOpenProviders: () => void;
  onOpenSkills?: () => void;
  onOpenProjects: () => void;
  onOpenPlugins: () => void;
  onOpenConnectors?: () => void;
  onOpenBenchmarks: () => void;
  onOpenArtifacts: () => void;
  teamPresets?: readonly TeamPreset[];
  activeTeamPresetId?: string | null;
  teamPresetBusy?: boolean;
  teamPresetError?: string | null;
  onSelectTeamPreset?: (presetId: string | null) => void;
  onCreateTeamPreset?: (input: CreateTeamPresetRequest) => Promise<boolean>;
  onUpdateTeamPreset?: (teamId: string, input: UpdateTeamPresetRequest) => Promise<boolean>;
  onDeleteTeamPreset?: (teamId: string) => Promise<boolean>;
  linkedDocument?: LinkedThreadDocument | null;
  onRelinkDocument?: (nextDocument: LinkThreadDocumentInput) => void;
  loadLinkedDocumentFile?: (() => Promise<File | null>) | undefined;
}

export const ChatWorkspaceScreens: React.FC<ChatWorkspaceScreensProps> = ({
  activeView,
  customizeInitialCategory,
  projectsNavKey,
  benchmarksNavKey,
  isScheduledTasksOpen,
  conversations,
  onSelectView,
  onRestoreConversation,
  onOpenArchivedConversation,
  onOpenConversation,
  onNavigateToChat,
  onCloseScheduledTasks,
  onOpenProviders,
  onOpenSkills,
  onOpenProjects,
  onOpenPlugins,
  onOpenConnectors,
  onOpenBenchmarks,
  onOpenArtifacts,
  teamPresets = [],
  activeTeamPresetId = null,
  teamPresetBusy = false,
  teamPresetError = null,
  onSelectTeamPreset,
  onCreateTeamPreset,
  onUpdateTeamPreset,
  onDeleteTeamPreset,
  linkedDocument = null,
  onRelinkDocument,
  loadLinkedDocumentFile,
}) => {
  let screen: React.ReactNode = null;

  switch (activeView) {
    case "projects":
      screen = (
        <PageRoute
          key={activeView}
          name="Projects"
          fallback={<ChatScreenLoading name="Projects" />}
        >
          <ProjectsScreen
            key={projectsNavKey}
            onOpenProviders={onOpenProviders}
            onOpenSkills={onOpenSkills}
            onOpenProjects={onOpenProjects}
            onOpenPlugins={onOpenPlugins}
            onOpenBenchmarks={onOpenBenchmarks}
            onOpenArtifacts={onOpenArtifacts}
          />
        </PageRoute>
      );
      break;
    case "artifacts":
      screen = (
        <PageRoute
          key={activeView}
          name="Artifacts"
          fallback={<ChatScreenLoading name="Artifacts" />}
        >
          <ArtifactsScreen onNavigateToChat={onNavigateToChat} />
        </PageRoute>
      );
      break;
    case "archived":
      screen = (
        <PageRoute
          key={activeView}
          name="Archived chats"
          fallback={<ChatScreenLoading name="Archived chats" />}
        >
          <ArchivedChatsScreen
            conversations={conversations}
            onBack={() => onSelectView("chat")}
            onRestore={onRestoreConversation}
            onOpenConversation={onOpenArchivedConversation}
          />
        </PageRoute>
      );
      break;
    case "feedback":
      screen = (
        <PageRoute
          key={activeView}
          name="Feedback"
          fallback={<ChatScreenLoading name="Feedback" />}
        >
          <FeedbackScreen onBack={() => onSelectView("chat")} />
        </PageRoute>
      );
      break;
    case "customize":
      screen = (
        <PageRoute
          key={activeView}
          name="Customize"
          fallback={<ChatScreenLoading name="Customize" />}
        >
          <CustomizeScreen
            initialCategory={customizeInitialCategory}
            {...(onOpenConversation ? { onOpenConversation } : {})}
          />
        </PageRoute>
      );
      break;
    case "plugins":
      screen = (
        <PageRoute key={activeView} name="Plugins" fallback={<ChatScreenLoading name="Plugins" />}>
          <PluginsScreen
            {...(onOpenConnectors ? { onOpenConnectors } : {})}
            onUsePrompt={(prompt) => onNavigateToChat(prompt)}
          />
        </PageRoute>
      );
      break;
    case "benchmarks":
      screen = (
        <PageRoute
          key={`${activeView}-${benchmarksNavKey}`}
          name="Benchmarks"
          fallback={<ChatScreenLoading name="Benchmarks" />}
        >
          <BenchmarksScreen onClose={() => onSelectView("chat")} />
        </PageRoute>
      );
      break;
    case "roadmaps":
      screen = (
        <PageRoute
          key={activeView}
          name="Roadmaps"
          fallback={<ChatScreenLoading name="Roadmaps" />}
        >
          <RoadmapsScreen onBack={() => onSelectView("chat")} onNavigateToChat={onNavigateToChat} />
        </PageRoute>
      );
      break;
    case "teams":
      screen = (
        <PageRoute key={activeView} name="Teams" fallback={<ChatScreenLoading name="Teams" />}>
          <TeamsWorkspaceView
            presets={teamPresets}
            activePresetId={activeTeamPresetId}
            busy={teamPresetBusy}
            error={teamPresetError}
            onSelectPreset={onSelectTeamPreset ?? (() => undefined)}
            onCreatePreset={onCreateTeamPreset ?? (async () => false)}
            onUpdatePreset={onUpdateTeamPreset ?? (async () => false)}
            onDeletePreset={onDeleteTeamPreset ?? (async () => false)}
            onBack={() => onSelectView("chat")}
          />
        </PageRoute>
      );
      break;
    case "chapters":
      screen = (
        <PageRoute
          key={activeView}
          name="Chapters"
          fallback={<ChatScreenLoading name="Chapters" />}
        >
          <div className="flex flex-1 min-w-0 h-full flex-col overflow-hidden bg-[var(--surface-base)]">
            {linkedDocument ? (
              <header
                data-testid="chapters-linked-thread-header"
                className="relative flex min-h-[48px] shrink-0 items-center justify-between gap-3 border-b-0 bg-[var(--surface-base)] px-4 sm:px-5 py-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectView("chat")}
                    aria-label="Back to chat"
                    title="Back to chat"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-0 bg-transparent text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text-strong)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,var(--border-weak))]"
                  >
                    <ArrowLeft size={15} strokeWidth={1.85} aria-hidden="true" />
                  </button>
                  <BookOpen
                    size={14}
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="hidden sm:inline-block shrink-0 text-[var(--text-muted)]"
                  />
                  <span
                    className="truncate text-[13px] font-medium text-[var(--text-strong)] max-w-[44vw] md:max-w-[30vw]"
                    title={linkedDocument.documentTitle}
                  >
                    {linkedDocument.documentTitle}
                  </span>
                </div>
                <ChatChaptersModeToggle
                  activeMode="chapters"
                  documentTitle={linkedDocument.documentTitle}
                  className="md:absolute md:left-1/2 md:-translate-x-1/2"
                  onSelectMode={(mode) => {
                    if (mode === "chat") onSelectView("chat");
                  }}
                />
                <div className="hidden md:flex shrink-0 items-center gap-2 text-[11.5px] text-[var(--text-muted)] tabular-nums select-none">
                  {linkedDocument.pageCount ? (
                    <span>
                      {linkedDocument.pageCount}{" "}
                      {linkedDocument.pageCount === 1 ? "page" : "pages"}
                    </span>
                  ) : null}
                  {linkedDocument.pageCount && linkedDocument.hybridRagIndexed ? (
                    <span aria-hidden="true">·</span>
                  ) : null}
                  {linkedDocument.hybridRagIndexed ? <span>Hybrid RAG</span> : null}
                </div>
              </header>
            ) : null}
            <ChaptersScreen
              linkedDocument={linkedDocument}
              onRelinkDocument={onRelinkDocument}
              loadLinkedDocumentFile={loadLinkedDocumentFile}
              onClose={() => onSelectView("chat")}
              onOpenProviders={onOpenProviders}
            />
          </div>
        </PageRoute>
      );
      break;
    case "scheduled":
      screen = (
        <PageRoute
          key={activeView}
          name="Scheduled tasks"
          fallback={<ChatScreenLoading name="Scheduled tasks" />}
        >
          <ScheduledTasksScreen
            onClose={() => onSelectView("chat")}
            onNavigateToProviders={onOpenProviders}
            onNavigateToChat={onNavigateToChat}
            isEmbedded={true}
          />
        </PageRoute>
      );
      break;
    default:
      break;
  }

  return (
    <>
      {screen}
      {isScheduledTasksOpen && activeView !== "scheduled" && (
        <PageRoute name="Scheduled tasks" fallback={<ChatScreenLoading name="Scheduled tasks" />}>
          <ScheduledTasksScreen
            onClose={onCloseScheduledTasks}
            onNavigateToProviders={() => {
              onCloseScheduledTasks();
              onOpenProviders();
            }}
            onNavigateToChat={(prompt) => {
              onCloseScheduledTasks();
              onNavigateToChat(prompt);
            }}
            isEmbedded={true}
          />
        </PageRoute>
      )}
    </>
  );
};

export default ChatWorkspaceScreens;
