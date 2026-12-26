import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  PanelLeft,
  SquarePen,
  Clock,
  Shapes,
  Briefcase,
  BarChart3,
  GitFork,
  Loader2,
  Trash2,
  MoreHorizontal,
  Pin,
  Pencil,
  Archive,
  MessageSquareQuote,
  Brain,
  Palette,
  LogOut,
  Search,
  CircleStop,
  Download,
  X,
  ChevronRight,
  ChevronDown,
  Folder,
  GitBranch,
  Users,
} from "lucide-react";
import type {
  ConversationSearchHit,
  WorkspaceApprovalItem,
  WorkspaceChildSession,
  WorkspaceSessionFilter,
  WorkspaceSpendDashboard,
  WorkspaceSpendEntry,
  ChatElicitationValue,
} from "@charan-interiors/contracts";
import { ApprovalInboxPanel, type InboxPermissionDecision } from "./ApprovalInboxPanel";
import { LoadFailed } from "./LoadFailed";
import { SidebarAgentCount, SidebarAgentList } from "./SidebarAgentNest";
import { groupWorkspaceSessionsByConversation } from "../state/workspaceNavigation";
import { groupConversationsByDate } from "../state/sidebarDateGroups";
import { WorkspaceSpendPanel } from "./WorkspaceSpendPanel";
import type { ChatConversation } from "./chatTypes";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import type { ConversationExportFormat } from "../state/conversationExport";
import {
  mergeConversationSearchResults,
  splitHighlightedText,
  type SidebarSearchEntry,
} from "../state/conversationSearch";
import { pageRect, pageSize } from "../../../app/theme/pageZoom";

function renderHighlightedSegments(
  text: string,
  query: string,
  matchClassName: string
): React.ReactNode {
  return splitHighlightedText(text, query).map((segment, index) =>
    segment.matched ? (
      <span key={index} className={matchClassName}>
        {segment.text}
      </span>
    ) : (
      <React.Fragment key={index}>{segment.text}</React.Fragment>
    )
  );
}

const ProjectsIcon: React.FC<{ size?: number; strokeWidth?: number; className?: string }> = ({
  size = 14,
  strokeWidth = 1.6,
  className = "text-[var(--text-muted,#737373)] shrink-0",
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    <path d="M5 4h14" />
    <path d="M5 8h14" />
    <path d="M4 12h16l-1 7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2l-1-7Z" />
  </svg>
);

interface ChatSidebarProps {
  conversations: ChatConversation[];
  /** True until the saved chat list has loaded: Recents stays empty instead of claiming there are none. */
  conversationsLoading?: boolean;
  conversationsFailed?: boolean;
  onRetryConversations?: () => void;
  activeConversationId: string;
  onSelectConversation: (id: string) => void;
  onOpenBranchInSidePane?: (parentId: string, branchId: string) => void;
  onNewChat: () => void;
  onBack: () => void;
  isOpen: boolean;
  onToggleOpen: () => void;
  onDeleteConversation?: (id: string, e: React.MouseEvent) => void;
  onPinConversation?: (id: string) => void;
  onRenameConversation?: (id: string, newTitle: string) => void;
  onArchiveConversation?: (id: string) => void;
  onExportConversation?: (id: string, format: ConversationExportFormat) => void;
  activeRuns?: ActiveRunSidebarItem[];
  activeRunKey?: string | null;
  onSelectRun?: (runKey: string) => void;
  onStopRun?: (runKey: string) => void;
  onOpenScheduledTasks?: () => void;
  onOpenQuickSwitcher?: () => void;
  projectGroups?: ReadonlyArray<{
    id: string;
    name: string;
    colorTag?: string;
    sessions: ReadonlyArray<{ id: string; title: string }>;
  }>;
  /** Child sessions across the user's conversations, newest first. */
  workspaceSessions?: readonly WorkspaceChildSession[];
  workspaceApprovals?: readonly WorkspaceApprovalItem[];
  approvalBusyId?: string | null;
  approvalError?: string | null;
  onResolveWorkspacePermission?: (
    item: WorkspaceApprovalItem,
    decision: InboxPermissionDecision,
    formValues?: Record<string, ChatElicitationValue>
  ) => void;
  onApplyWorkspacePatch?: (item: WorkspaceApprovalItem) => void;
  onRejectWorkspacePatch?: (item: WorkspaceApprovalItem) => void;
  onOpenWorkspaceApproval?: (item: WorkspaceApprovalItem) => void;
  workspaceSpend?: WorkspaceSpendDashboard | null;
  onOpenSpendRun?: (entry: WorkspaceSpendEntry) => void;
  activeWorkspaceChildId?: string | null;
  initialWorkspaceFilter?: WorkspaceSessionFilter | undefined;
  initialWorkspaceProjectId?: string | undefined;
  onOpenWorkspaceSession?: (session: WorkspaceChildSession) => void;
  /** Opens a chat's agents workspace: all its agents, the chat, and one agent's session. */
  onOpenAgentsWorkspace?: (conversationId: string) => void;
  remoteSearchResults?: readonly ConversationSearchHit[];
  isSearchingRemote?: boolean;
  onSearchQueryChange?: (query: string) => void;
  onSelectSearchResult?: (conversationId: string, messageId?: string) => void;
  activeView?:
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
  onSelectView?: (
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
  onOpenCustomizeCategory?: (category: "Memory" | "Usage" | "Themes") => void;
  dueFlashcardsCount?: number;
  onOpenDueFlashcards?: () => void;
  forkLineageById?: Record<string, { parentId: string; parentTitle: string }>;
}

export interface ActiveRunSidebarItem {
  runKey: string;
  title: string;
  status: "streaming" | "completed";
  phase?: string;
  subagentCount?: number;
  isUnread?: boolean;
}

export const ActiveRunsTray: React.FC<{
  runs: ActiveRunSidebarItem[];
  activeRunKey?: string | null;
  onSelectRun?: (runKey: string) => void;
  onStopRun?: (runKey: string) => void;
}> = ({ runs, activeRunKey, onSelectRun, onStopRun }) => {
  if (runs.length === 0) return null;

  return (
    <section aria-label="Active runs" className="mb-2.5">
      <h2 className="px-2.5 pt-0.5 pb-1 text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#747474)]">
        Active runs
      </h2>
      <div className="flex flex-col gap-0.5" aria-live="polite">
        {runs.map((run) => {
          const isStreaming = run.status === "streaming";
          const statusLabel = isStreaming
            ? run.phase ||
              (run.subagentCount
                ? `${run.subagentCount} subagent${run.subagentCount === 1 ? "" : "s"}`
                : "Running")
            : "Done";

          return (
            <div
              key={run.runKey}
              className={`group relative flex min-h-11 md:min-h-0 md:h-[30px] min-w-0 items-center justify-between rounded-[7px] px-2 text-[13px] leading-[18px] transition-colors duration-150 ${
                run.runKey === activeRunKey
                  ? "bg-[var(--surface-inset,#e7e7e7)] text-[var(--text-strong,#171717)] font-medium"
                  : "text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,#f0f0f0)] hover:text-[var(--text-strong,#171717)]"
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectRun?.(run.runKey)}
                aria-current={run.runKey === activeRunKey ? "true" : undefined}
                title={run.title}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-sm border-0 bg-transparent p-0 text-left outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-1"
              >
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-[18px] text-inherit">
                  {run.title}
                </span>
                <span className="max-w-[42%] shrink-0 truncate text-[11px] leading-4 text-neutral-500">
                  {statusLabel}
                </span>
                {run.isUnread && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-neutral-900"
                    aria-label="Unread completion"
                  />
                )}
              </button>
              {isStreaming && onStopRun && (
                <button
                  type="button"
                  onClick={() => onStopRun(run.runKey)}
                  aria-label={`Stop ${run.title}`}
                  title="Stop run"
                  className="ml-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-neutral-400 transition-colors hover:bg-black/[0.06] hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500"
                >
                  <CircleStop size={14} aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};

export const ChatSidebar: React.FC<ChatSidebarProps> = React.memo(
  function ChatSidebar({
    conversations,
    conversationsLoading = false,
    conversationsFailed = false,
    onRetryConversations,
    activeConversationId,
    onSelectConversation,
    onOpenBranchInSidePane,
    onNewChat,
    onBack: _onBack,
    isOpen,
    onToggleOpen,
    onDeleteConversation,
    onPinConversation,
    onRenameConversation,
    onArchiveConversation,
    onExportConversation,
    activeRuns = [],
    activeRunKey,
    onSelectRun,
    onStopRun,
    onOpenScheduledTasks,
    onOpenQuickSwitcher,
    projectGroups = [],
    workspaceSessions = [],
    workspaceApprovals = [],
    approvalBusyId = null,
    approvalError = null,
    onResolveWorkspacePermission,
    onApplyWorkspacePatch,
    onRejectWorkspacePatch,
    onOpenWorkspaceApproval,
    workspaceSpend = null,
    onOpenSpendRun,
    activeWorkspaceChildId,
    initialWorkspaceFilter,
    initialWorkspaceProjectId,
    onOpenWorkspaceSession,
    onOpenAgentsWorkspace,
    remoteSearchResults,
    isSearchingRemote = false,
    onSearchQueryChange,
    onSelectSearchResult,
    activeView = "chat",
    onSelectView,
    onOpenCustomizeCategory,
    dueFlashcardsCount = 0,
    onOpenDueFlashcards,
    forkLineageById = {},
  }) {
    const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
    const [menuPosition, setMenuPosition] = useState<{ top: number; left: number } | null>(null);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editingTitle, setEditingTitle] = useState<string>("");
    const cancelRenameOnBlurRef = useRef(false);
    const [accountMenuOpen, setAccountMenuOpen] = useState(false);
    const accountMenuCloseTimer = useRef<number | null>(null);
    const accountTriggerRefs = useRef<(HTMLButtonElement | null)[]>([null, null]);
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [pinnedExpanded, setPinnedExpanded] = useState(true);
    const [recentExpanded, setRecentExpanded] = useState(true);
    const [workspacesExpanded, setWorkspacesExpanded] = useState(true);
    const [expandedProjectIds, setExpandedProjectIds] = useState<Record<string, boolean>>({});
    const [expandedBranchParentIds, setExpandedBranchParentIds] = useState<Record<string, boolean>>(
      {}
    );
    const [showAllBranchParentIds, setShowAllBranchParentIds] = useState<Record<string, boolean>>(
      {}
    );
    // Explicit open/closed choices per chat; without one, a chat's agents show while it is open,
    // while any of them is live, or while a deep-link filter is narrowing them.
    const agentGroupsByConversation = useMemo(
      () =>
        groupWorkspaceSessionsByConversation(workspaceSessions, {
          status: initialWorkspaceFilter ?? "all",
          projectId: initialWorkspaceProjectId ?? "all",
        }),
      [initialWorkspaceFilter, initialWorkspaceProjectId, workspaceSessions]
    );
    const hasAgentFilter =
      (initialWorkspaceFilter ?? "all") !== "all" || (initialWorkspaceProjectId ?? "all") !== "all";
    const onSearchQueryChangeRef = useRef(onSearchQueryChange);
    onSearchQueryChangeRef.current = onSearchQueryChange;

    useEffect(() => {
      onSearchQueryChangeRef.current?.(isSearchOpen ? searchQuery : "");
    }, [isSearchOpen, searchQuery]);

    const trimmedSearchQuery = isSearchOpen ? searchQuery.trim() : "";
    const searchEntries = useMemo<SidebarSearchEntry[]>(
      () =>
        trimmedSearchQuery
          ? mergeConversationSearchResults({
              query: trimmedSearchQuery,
              conversations,
              remoteResults: remoteSearchResults,
            })
          : [],
      [conversations, remoteSearchResults, trimmedSearchQuery]
    );
    const visibleConversations = useMemo(
      () =>
        conversations
          .filter((conversation) => !conversation.isArchived && !conversation.isSideQuestion)
          .sort((a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned))),
      [conversations]
    );
    const menuRef = useRef<HTMLDivElement>(null);
    const sidebarRef = useRef<HTMLElement>(null);
    const { user, signOut } = useChatAuth();
    const accountLabel = user?.displayName || user?.email?.split("@")[0] || "Guest";
    const accountInitial = accountLabel.slice(0, 1).toUpperCase();
    const archivedCount = conversations.filter((conversation) => conversation.isArchived).length;

    // Close options menu on outside click, window resize/scroll, or Escape key
    useEffect(() => {
      const handleClickOutside = (e: MouseEvent) => {
        if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
          setMenuOpenId(null);
          setMenuPosition(null);
        }
      };
      const handleScrollOrResize = () => {
        setMenuOpenId(null);
        setMenuPosition(null);
      };
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          setMenuOpenId(null);
          setMenuPosition(null);
        }
      };
      if (menuOpenId) {
        document.addEventListener("mousedown", handleClickOutside);
        window.addEventListener("resize", handleScrollOrResize);
        window.addEventListener("scroll", handleScrollOrResize, true);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
          document.removeEventListener("mousedown", handleClickOutside);
          window.removeEventListener("resize", handleScrollOrResize);
          window.removeEventListener("scroll", handleScrollOrResize, true);
          document.removeEventListener("keydown", handleKeyDown);
        };
      }
    }, [menuOpenId]);

    useEffect(() => {
      if (!accountMenuOpen) return;
      const handleClickOutside = (event: MouseEvent) => {
        if (
          !(event.target instanceof Element) ||
          !event.target.closest("[data-account-menu-root]")
        ) {
          setAccountMenuOpen(false);
        }
      };
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          setAccountMenuOpen(false);
          const visibleTrigger = accountTriggerRefs.current.find(
            (trigger) => trigger && trigger.getClientRects().length > 0
          );
          visibleTrigger?.focus();
        }
      };
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleKeyDown);
      return () => {
        document.removeEventListener("mousedown", handleClickOutside);
        document.removeEventListener("keydown", handleKeyDown);
      };
    }, [accountMenuOpen]);

    useEffect(
      () => () => {
        if (accountMenuCloseTimer.current !== null) {
          window.clearTimeout(accountMenuCloseTimer.current);
        }
      },
      []
    );

    const menuConv = conversations.find((c) => c.id === menuOpenId);
    const closeAccountMenuSoon = () => {
      if (accountMenuCloseTimer.current !== null) {
        window.clearTimeout(accountMenuCloseTimer.current);
      }
      accountMenuCloseTimer.current = window.setTimeout(() => {
        const activeElement = document.activeElement;
        if (
          !(activeElement instanceof Element) ||
          !activeElement.closest("[data-account-menu-root]")
        ) {
          setAccountMenuOpen(false);
        }
        accountMenuCloseTimer.current = null;
      }, 160);
    };
    const keepAccountMenuOpen = () => {
      if (accountMenuCloseTimer.current !== null) {
        window.clearTimeout(accountMenuCloseTimer.current);
        accountMenuCloseTimer.current = null;
      }
    };
    const renderAccountMenu = (placement: "rail" | "mobile") => (
      <div
        data-account-menu-root
        data-testid={
          placement === "rail" ? "primary-navigation-rail-account" : "mobile-account-menu"
        }
        onMouseEnter={keepAccountMenuOpen}
        onMouseLeave={closeAccountMenuSoon}
        className={placement === "rail" ? "relative mt-auto" : "relative md:hidden"}
      >
        <button
          ref={(element) => {
            accountTriggerRefs.current[placement === "rail" ? 0 : 1] = element;
          }}
          type="button"
          onClick={() => setAccountMenuOpen(true)}
          onMouseEnter={() => setAccountMenuOpen(true)}
          aria-haspopup="menu"
          aria-expanded={accountMenuOpen}
          aria-label={`Account menu for ${accountLabel}`}
          className={`flex items-center border-0 bg-transparent transition-colors hover:bg-[var(--surface-inset,#f0f0f0)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 cursor-pointer ${
            placement === "rail"
              ? "h-[30px] w-[30px] justify-center rounded-[7px] p-0"
              : "h-10 w-full justify-start gap-2.5 rounded-[7px] px-2 text-left"
          }`}
        >
          <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-[var(--surface-inset,#e7e7e7)] text-[11px] font-medium tracking-wide text-[#262626] ring-1 ring-black/[0.06]">
            {accountInitial}
          </span>
          {placement === "mobile" && (
            <span className="truncate text-[13px] font-normal text-[var(--text-muted,#737373)]">
              Account
            </span>
          )}
        </button>
        {accountMenuOpen && (
          <div
            role="menu"
            aria-label="Account menu"
            onMouseEnter={keepAccountMenuOpen}
            onMouseLeave={closeAccountMenuSoon}
            className={`absolute z-[130] max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-[10px] border-0 bg-[var(--surface-base,#ffffff)] p-1 text-[12px] text-[var(--text-weak,#5c5c5c)] shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_6px_20px_rgba(0,0,0,0.10)] animate-in fade-in zoom-in-95 duration-100 ${
              placement === "rail"
                ? "bottom-1.5 left-[calc(100%+0.625rem)] w-[236px]"
                : "bottom-full left-0 mb-2 w-full"
            }`}
          >
            <div className="flex items-center gap-2.5 px-2.5 py-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface-inset,#f2f2f2)] text-[12px] font-medium text-[var(--text-strong,#161616)] ring-1 ring-black/[0.06]">
                {accountInitial}
              </span>
              <div className="min-w-0 flex-1 leading-tight">
                <p className="truncate text-[13px] font-semibold text-[var(--text-strong,#161616)]">
                  {accountLabel}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--text-muted,#808080)]">Free</p>
              </div>
            </div>
            <div className="my-1 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAccountMenuOpen(false);
                onSelectView?.("archived");
              }}
              className="flex h-8 w-full items-center gap-2.5 rounded-[6px] border-0 bg-transparent px-2.5 text-left font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
            >
              <Archive
                size={14}
                strokeWidth={1.75}
                className="shrink-0 text-[var(--text-muted,#808080)]"
              />
              <span className="flex-1">Archive</span>
              {archivedCount > 0 && (
                <span className="rounded-full bg-[var(--surface-inset,#f2f2f2)] px-2 py-0.5 text-[11px] tabular-nums text-[var(--text-weak,#5c5c5c)]">
                  {archivedCount}
                </span>
              )}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAccountMenuOpen(false);
                onSelectView?.("feedback");
              }}
              className="flex h-8 w-full items-center gap-2.5 rounded-[6px] border-0 bg-transparent px-2.5 text-left font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
            >
              <MessageSquareQuote
                size={14}
                strokeWidth={1.75}
                className="shrink-0 text-[var(--text-muted,#808080)]"
              />
              <span className="flex-1">Feedback</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAccountMenuOpen(false);
                onOpenCustomizeCategory?.("Memory");
              }}
              className="flex h-8 w-full items-center gap-2.5 rounded-[6px] border-0 bg-transparent px-2.5 text-left font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
            >
              <Brain
                size={14}
                strokeWidth={1.75}
                className="shrink-0 text-[var(--text-muted,#808080)]"
              />
              <span className="flex-1">Memory</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAccountMenuOpen(false);
                onOpenCustomizeCategory?.("Usage");
              }}
              className="flex h-8 w-full items-center gap-2.5 rounded-[6px] border-0 bg-transparent px-2.5 text-left font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
            >
              <BarChart3
                size={14}
                strokeWidth={1.75}
                className="shrink-0 text-[var(--text-muted,#808080)]"
              />
              <span className="flex-1">Usage</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAccountMenuOpen(false);
                onOpenCustomizeCategory?.("Themes");
              }}
              className="flex h-8 w-full items-center gap-2.5 rounded-[6px] border-0 bg-transparent px-2.5 text-left font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
            >
              <Palette
                size={14}
                strokeWidth={1.75}
                className="shrink-0 text-[var(--text-muted,#808080)]"
              />
              <span className="flex-1">Themes</span>
            </button>
            {user && (
              <>
                <div className="my-1 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    void signOut();
                  }}
                  className="flex h-8 w-full items-center gap-2.5 rounded-[6px] border-0 bg-transparent px-2.5 text-left font-medium text-red-700 transition-colors hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                >
                  <LogOut size={15} strokeWidth={1.7} className="shrink-0 text-red-500" />
                  <span className="flex-1">Log out</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>
    );

    const railItems = [
      {
        key: "scheduled" as const,
        label: "Scheduled tasks",
        icon: Clock,
        onClick: onOpenScheduledTasks,
      },
      {
        key: "benchmarks" as const,
        label: "Benchmarks",
        icon: BarChart3,
        onClick: () => onSelectView?.("benchmarks"),
      },
      {
        key: "roadmaps" as const,
        label: "Roadmaps",
        icon: GitFork,
        onClick: () => onSelectView?.("roadmaps"),
      },
      {
        key: "teams" as const,
        label: "Teams",
        icon: Users,
        onClick: () => onSelectView?.("teams"),
      },
    ];

    const workspaceNavItems = [
      { key: "projects" as const, label: "Projects", icon: ProjectsIcon },
      { key: "artifacts" as const, label: "Artifacts", icon: Shapes },
      { key: "customize" as const, label: "Customize", icon: Briefcase },
    ];

    return (
      <>
        {/* ─── PERMANENT PRIMARY RAIL (46px) — Unified #fafafa OpenCode surface ─── */}
        <div
          data-testid="primary-navigation-rail"
          className="hidden md:flex h-full w-[46px] shrink-0 flex-col items-center gap-1 border-r border-[var(--border-weak,#efefef)] bg-[var(--theme-bg-canvas,#fafafa)] py-3 select-none z-[45]"
        >
          {railItems.map((item) => {
            const Icon = item.icon;
            const isActiveRail = activeView === item.key;
            return (
              <button
                key={item.key}
                type="button"
                data-testid={`primary-rail-${item.key}`}
                onClick={item.onClick}
                aria-label={item.label}
                data-tooltip={item.label}
                className={`group relative flex h-[30px] w-[30px] items-center justify-center rounded-[7px] border-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/40 ${
                  isActiveRail
                    ? "bg-[var(--surface-inset,#e7e7e7)] text-[var(--text-strong,#171717)]"
                    : "text-[var(--text-muted,#737373)] hover:bg-[var(--surface-inset,#f0f0f0)] hover:text-[var(--text-strong,#171717)]"
                }`}
              >
                <Icon size={15} strokeWidth={1.6} />
                <span
                  role="tooltip"
                  className="pointer-events-none invisible absolute left-full top-1/2 z-[110] ml-2 -translate-y-1/2 whitespace-nowrap rounded-md bg-neutral-900 px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100"
                >
                  {item.label}
                </span>
              </button>
            );
          })}
          {renderAccountMenu("rail")}
        </div>

        {/* ─── DEDICATED SARA SIDEBAR (248px) — OpenCode flat minimal #fafafa drawer ─── */}
        {isOpen && (
          <aside
            ref={sidebarRef}
            data-testid="chat-sidebar"
            aria-label="Chat history"
            className="absolute inset-y-0 left-0 z-40 flex h-full w-[248px] min-w-[248px] max-w-[248px] shrink-0 flex-col border-r border-[var(--border-weak,#ebebeb)] bg-[var(--theme-bg-canvas,#fafafa)] py-3 select-none shadow-[12px_0_36px_-28px_rgba(0,0,0,0.12)] transition-all duration-150 md:static md:w-[248px] md:border-r-0 md:bg-[var(--theme-bg-canvas,#fafafa)] md:shadow-none"
          >
            {/* Workspace navigation matching OpenCode flat icon+label stack with Collapse aligned on row 1 */}
            <nav aria-label="Workspace navigation" className="px-2 flex flex-col gap-0.5 shrink-0">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    onSelectView?.("chat");
                    onNewChat();
                  }}
                  className="group min-w-0 flex-1 min-h-11 md:min-h-0 md:h-[30px] flex items-center gap-2.5 px-2 rounded-[7px] text-[13px] leading-[18px] font-normal text-[var(--text-muted,#737373)] hover:text-[var(--text-strong,#171717)] hover:bg-[var(--surface-inset,#f0f0f0)] transition-colors cursor-pointer border-0 text-left"
                >
                  <SquarePen
                    size={14.5}
                    strokeWidth={1.6}
                    className="text-[var(--text-muted,#737373)] group-hover:text-[var(--text-strong,#171717)] transition-colors shrink-0"
                  />
                  <span className="truncate">New chat</span>
                </button>

                <button
                  type="button"
                  onClick={onToggleOpen}
                  title="Collapse sidebar"
                  aria-label="Collapse sidebar"
                  className="flex min-h-11 min-w-11 md:min-h-0 md:min-w-0 md:h-[30px] md:w-[30px] shrink-0 items-center justify-center rounded-[7px] border-0 text-[var(--text-muted,#737373)] transition-colors hover:bg-[var(--surface-inset,#f0f0f0)] hover:text-[var(--text-strong,#171717)] cursor-pointer"
                >
                  <PanelLeft size={15} strokeWidth={1.6} />
                </button>
              </div>

              {isSearchOpen ? (
                <div className="flex min-h-11 md:min-h-0 md:h-[30px] items-center gap-2 rounded-[7px] border border-[var(--border-weak,#e5e5e5)] bg-white px-2 shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus-within:border-[var(--border-weak,#d4d4d4)]">
                  <Search
                    size={14}
                    strokeWidth={1.6}
                    className="text-[var(--text-muted,#8c8c8c)] shrink-0"
                  />
                  <input
                    type="text"
                    autoFocus
                    placeholder="Search chats..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.stopPropagation();
                        e.nativeEvent.stopPropagation();
                        setIsSearchOpen(false);
                        setSearchQuery("");
                      }
                    }}
                    className="w-full border-0 bg-transparent p-0 text-[16px] md:text-[13px] text-[var(--text-strong,#171717)] placeholder:text-[var(--text-muted,#8c8c8c)] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (searchQuery) {
                        setSearchQuery("");
                      } else {
                        setIsSearchOpen(false);
                        setSearchQuery("");
                      }
                    }}
                    aria-label={searchQuery ? "Clear search" : "Close search"}
                    className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted,#8c8c8c)] hover:text-[var(--text-strong,#171717)] cursor-pointer border-0 bg-transparent p-0"
                  >
                    <X size={13} strokeWidth={1.7} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsSearchOpen(true)}
                  title="Search chats (⌘K)"
                  aria-label="Search chats"
                  className="group w-full min-h-11 md:min-h-0 md:h-[30px] flex items-center gap-2.5 px-2 rounded-[7px] text-[13px] leading-[18px] font-normal text-[var(--text-muted,#737373)] hover:text-[var(--text-strong,#171717)] hover:bg-[var(--surface-inset,#f0f0f0)] transition-colors cursor-pointer border-0 text-left"
                >
                  <Search
                    size={14.5}
                    strokeWidth={1.6}
                    className="text-[var(--text-muted,#737373)] group-hover:text-[var(--text-strong,#171717)] transition-colors shrink-0"
                  />
                  <span className="flex-1 truncate">Search chats</span>
                  {onOpenQuickSwitcher && (
                    <span
                      role="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenQuickSwitcher();
                      }}
                      title="Quick switch session (⌘K)"
                      className="hidden md:inline-flex items-center rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-1.5 py-0.2 font-mono text-[10px] text-[var(--text-muted,#808080)] group-hover:text-[var(--text-strong,#161616)]"
                    >
                      ⌘K
                    </span>
                  )}
                </button>
              )}

              {workspaceNavItems.map((item) => {
                const Icon = item.icon;
                const isNavActive = activeView === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onSelectView?.(item.key)}
                    className={`group w-full min-h-11 md:min-h-0 md:h-[30px] flex items-center gap-2.5 px-2 rounded-[7px] text-[13px] leading-[18px] transition-colors cursor-pointer border-0 text-left ${
                      isNavActive
                        ? "bg-[var(--surface-inset,#e7e7e7)] text-[var(--text-strong,#171717)] font-medium"
                        : "text-[var(--text-muted,#737373)] hover:text-[var(--text-strong,#171717)] hover:bg-[var(--surface-inset,#f0f0f0)] font-normal"
                    }`}
                  >
                    <Icon
                      size={14.5}
                      strokeWidth={1.6}
                      className={`transition-colors shrink-0 ${
                        isNavActive
                          ? "text-[var(--text-strong,#171717)]"
                          : "text-[var(--text-muted,#737373)] group-hover:text-[var(--text-strong,#171717)]"
                      }`}
                    />
                    <span>{item.label}</span>
                  </button>
                );
              })}
              {/* Mobile fallback for primary-navigation-rail items (hidden on md+ where the rail is visible) */}
              <div className="flex flex-col gap-0.5 md:hidden">
                {railItems.map((item) => {
                  const Icon = item.icon;
                  const isNavActive = activeView === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={item.onClick}
                      className={`group w-full min-h-11 flex items-center gap-2.5 px-2 rounded-[7px] text-[13px] leading-[18px] transition-colors cursor-pointer border-0 text-left ${
                        isNavActive
                          ? "bg-[var(--surface-inset,#e7e7e7)] text-[var(--text-strong,#171717)] font-medium"
                          : "text-[var(--text-muted,#737373)] hover:text-[var(--text-strong,#171717)] hover:bg-[var(--surface-inset,#f0f0f0)] font-normal"
                      }`}
                    >
                      <Icon
                        size={14.5}
                        strokeWidth={1.6}
                        className={`transition-colors shrink-0 ${
                          isNavActive
                            ? "text-[var(--text-strong,#171717)]"
                            : "text-[var(--text-muted,#737373)] group-hover:text-[var(--text-strong,#171717)]"
                        }`}
                      />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </nav>

            {/* Recents section separated cleanly by whitespace (no horizontal border rule) */}
            <div className="mt-4 flex-1 min-h-0 flex flex-col overflow-y-auto px-2 pb-3 no-native-scrollbar no-scrollbar">
              <ActiveRunsTray
                runs={activeRuns}
                activeRunKey={activeRunKey}
                onSelectRun={onSelectRun}
                onStopRun={onStopRun}
              />
              {!trimmedSearchQuery && (
                <ApprovalInboxPanel
                  approvals={workspaceApprovals}
                  busyId={approvalBusyId}
                  errorMessage={approvalError}
                  onResolvePermission={onResolveWorkspacePermission}
                  onApplyPatch={onApplyWorkspacePatch}
                  onRejectPatch={onRejectWorkspacePatch}
                  onOpenApproval={onOpenWorkspaceApproval}
                />
              )}
              {workspaceSpend && !trimmedSearchQuery && (
                <WorkspaceSpendPanel spend={workspaceSpend} onOpenRun={onOpenSpendRun} />
              )}
              {dueFlashcardsCount > 0 && onOpenDueFlashcards && !trimmedSearchQuery && (
                <button
                  type="button"
                  data-testid="sidebar-due-flashcards-pill"
                  onClick={onOpenDueFlashcards}
                  className="mb-2 flex w-full cursor-pointer items-center justify-between rounded-lg border-0 bg-[var(--surface-inset)] px-2.5 py-1.5 text-left text-[12px] font-medium text-[var(--text-strong)] transition-opacity hover:opacity-85"
                >
                  <span>Due Review</span>
                  <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-700 tabular-nums">
                    {dueFlashcardsCount}
                  </span>
                </button>
              )}
              {(() => {
                const showTodayInRecentsHeader =
                  !trimmedSearchQuery &&
                  !conversations.every((conversation) => conversation.isArchived) &&
                  groupConversationsByDate(visibleConversations.filter((c) => !c.isPinned))[0]
                    ?.label === "Today";
                return (
                  <div className="flex items-center justify-between px-2 pb-1 text-[11px] font-medium text-[var(--text-muted,#747474)] select-none">
                    <span>{trimmedSearchQuery ? "Search results" : "Recents"}</span>
                    {trimmedSearchQuery && isSearchingRemote ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-normal text-[var(--text-muted,#8c8c8c)]">
                        <Loader2
                          size={11}
                          className="animate-spin motion-reduce:animate-none text-neutral-400 shrink-0"
                          aria-hidden="true"
                        />
                        <span>Searching…</span>
                      </span>
                    ) : showTodayInRecentsHeader ? (
                      <span className="text-[10.5px] font-medium text-[var(--text-muted,#747474)]">
                        Today
                      </span>
                    ) : null}
                  </div>
                );
              })()}

              <div className="flex flex-col gap-0.5">
                {trimmedSearchQuery ? (
                  searchEntries.length === 0 ? (
                    <div
                      className="px-2 py-2.5 text-[12.5px] text-[var(--text-muted,#737373)] font-normal select-none"
                      role="status"
                    >
                      {isSearchingRemote
                        ? "Searching chats…"
                        : `No chats match “${trimmedSearchQuery}”`}
                    </div>
                  ) : (
                    searchEntries.map((entry) => {
                      const isActive =
                        activeView === "chat" && entry.conversationId === activeConversationId;
                      return (
                        <button
                          key={entry.conversationId}
                          type="button"
                          data-testid="sidebar-search-result"
                          aria-current={isActive ? "true" : undefined}
                          onClick={() => {
                            onSelectView?.("chat");
                            if (onSelectSearchResult) {
                              onSelectSearchResult(entry.conversationId, entry.messageId);
                            } else {
                              onSelectConversation(entry.conversationId);
                            }
                          }}
                          className={`group w-full flex flex-col items-start gap-0.5 rounded-[7px] px-2 py-1.5 text-left transition-colors cursor-pointer border-0 outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-1 ${
                            isActive
                              ? "bg-[var(--surface-inset,#e7e7e7)] text-[var(--text-strong,#171717)]"
                              : "text-[var(--text-weak,#525252)] hover:bg-[var(--surface-inset,#f0f0f0)] hover:text-[var(--text-strong,#171717)]"
                          }`}
                        >
                          <div className="flex w-full min-w-0 items-center justify-between gap-1.5">
                            <span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-[18px] text-[var(--text-strong,#171717)]">
                              {renderHighlightedSegments(
                                entry.title,
                                trimmedSearchQuery,
                                "rounded-[2px] bg-black/[0.07] font-semibold text-[var(--text-strong,#171717)]"
                              )}
                            </span>
                            {entry.isPinned && (
                              <Pin
                                size={11}
                                strokeWidth={1.7}
                                className="shrink-0 text-[var(--text-muted,#737373)] fill-[#a3a3a3]/60"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                          {entry.matchType === "message" && entry.snippet && (
                            <p className="line-clamp-2 w-full break-words text-[11.5px] leading-[15px] text-[var(--text-muted,#737373)]">
                              {entry.messageRole && (
                                <span className="text-[var(--text-muted,#8c8c8c)]">
                                  {entry.messageRole === "user" ? "You: " : "Sara: "}
                                </span>
                              )}
                              {renderHighlightedSegments(
                                entry.snippet,
                                trimmedSearchQuery,
                                "font-medium text-[var(--text-strong,#171717)]"
                              )}
                            </p>
                          )}
                        </button>
                      );
                    })
                  )
                ) : conversationsLoading && conversations.length === 0 ? (
                  <div aria-hidden="true" data-testid="chat-sidebar-recents-loading" />
                ) : conversationsFailed && onRetryConversations && conversations.length === 0 ? (
                  <div className="px-2 py-2.5">
                    <LoadFailed
                      message="Your chats couldn't be loaded."
                      onRetry={onRetryConversations}
                    />
                  </div>
                ) : conversations.every((conversation) => conversation.isArchived) ? (
                  <div className="px-2 py-2.5 text-[12.5px] text-[var(--text-muted,#8c8c8c)] font-normal select-none">
                    No recent chats
                  </div>
                ) : (
                  (() => {
                    const visibleIds = new Set(visibleConversations.map((c) => c.id));
                    const branchesByParentId = new Map<string, ChatConversation[]>();
                    const nestedBranchIds = new Set<string>();
                    for (const conv of visibleConversations) {
                      const parentId = forkLineageById[conv.id]?.parentId;
                      if (parentId && parentId !== conv.id && visibleIds.has(parentId)) {
                        const list = branchesByParentId.get(parentId) ?? [];
                        list.push(conv);
                        branchesByParentId.set(parentId, list);
                        nestedBranchIds.add(conv.id);
                      }
                    }

                    const renderConvRow = (conv: ChatConversation) => {
                      const isActive = activeView === "chat" && conv.id === activeConversationId;
                      const isMenuOpen = menuOpenId === conv.id;
                      const childBranches = branchesByParentId.get(conv.id) ?? [];
                      const isBranchesExpanded = Boolean(expandedBranchParentIds[conv.id]);
                      const showAllBranches = Boolean(showAllBranchParentIds[conv.id]);
                      const visibleBranches = showAllBranches
                        ? childBranches
                        : childBranches.slice(0, 2);
                      const agentGroup = onOpenWorkspaceSession
                        ? agentGroupsByConversation.get(conv.id)
                        : undefined;
                      const isAgentsExpanded = agentGroup
                        ? isActive || agentGroup.liveCount > 0 || hasAgentFilter
                        : false;

                      return (
                        <React.Fragment key={conv.id}>
                          <div
                            role="group"
                            aria-label={`Conversation: ${conv.title}`}
                            className={`group relative flex min-h-11 md:min-h-0 md:h-[30px] items-center justify-between rounded-[7px] px-2 text-[13px] leading-[18px] transition-colors select-none ${
                              isActive
                                ? "bg-[var(--surface-inset,#e7e7e7)] text-[var(--text-strong,#171717)] font-medium"
                                : "text-[var(--text-muted,#737373)] hover:text-[var(--text-strong,#171717)] hover:bg-[var(--surface-inset,#f0f0f0)] font-normal"
                            }`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0 flex-1 pr-1 sm:group-hover:pr-7 sm:group-focus-within:pr-7">
                              {editingId === conv.id ? (
                                <input
                                  type="text"
                                  value={editingTitle}
                                  autoFocus
                                  onChange={(e) => setEditingTitle(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      cancelRenameOnBlurRef.current = true;
                                      if (editingTitle.trim()) {
                                        onRenameConversation?.(conv.id, editingTitle.trim());
                                      }
                                      setEditingId(null);
                                      window.requestAnimationFrame(() => {
                                        cancelRenameOnBlurRef.current = false;
                                      });
                                    } else if (e.key === "Escape") {
                                      cancelRenameOnBlurRef.current = true;
                                      setEditingId(null);
                                      window.requestAnimationFrame(() => {
                                        cancelRenameOnBlurRef.current = false;
                                      });
                                    }
                                  }}
                                  onBlur={() => {
                                    if (cancelRenameOnBlurRef.current) {
                                      cancelRenameOnBlurRef.current = false;
                                      setEditingId(null);
                                      return;
                                    }
                                    if (editingTitle.trim()) {
                                      onRenameConversation?.(conv.id, editingTitle.trim());
                                    }
                                    setEditingId(null);
                                  }}
                                  className="w-full bg-white border-0 ring-1 ring-neutral-300 rounded px-1.5 py-0.5 text-[16px] md:text-[12.5px] text-neutral-900 outline-none"
                                />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectView?.("chat");
                                    onSelectConversation(conv.id);
                                  }}
                                  aria-current={isActive ? "true" : undefined}
                                  className="min-w-0 flex-1 truncate rounded-sm text-left text-[13px] leading-[18px] outline-none border-0 focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-1"
                                >
                                  {conv.title}
                                </button>
                              )}
                              {childBranches.length > 0 && editingId !== conv.id && (
                                <button
                                  type="button"
                                  data-testid="sidebar-branch-count"
                                  aria-expanded={isBranchesExpanded}
                                  title={`${childBranches.length} branched ${childBranches.length === 1 ? "chat" : "chats"}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setExpandedBranchParentIds((prev) => ({
                                      ...prev,
                                      [conv.id]: !prev[conv.id],
                                    }));
                                  }}
                                  className="inline-flex h-5 items-center gap-1 rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] px-1.5 text-[10.5px] font-medium text-[var(--text-weak,#5c5c5c)] tabular-nums hover:border-neutral-300 hover:text-[var(--text-strong,#171717)] cursor-pointer shrink-0"
                                >
                                  <GitBranch size={10} strokeWidth={1.9} aria-hidden="true" />
                                  <span>{childBranches.length}</span>
                                </button>
                              )}
                              {agentGroup && editingId !== conv.id && onOpenAgentsWorkspace && (
                                <SidebarAgentCount
                                  group={agentGroup}
                                  onOpen={() => onOpenAgentsWorkspace(conv.id)}
                                />
                              )}
                            </div>

                            <div className="shrink-0 flex items-center gap-1">
                              {conv.isLoading && (
                                <Loader2
                                  size={12}
                                  className="animate-spin motion-reduce:animate-none text-neutral-400 shrink-0"
                                />
                              )}

                              {conv.hasDot && (
                                <span className="w-1.5 h-1.5 rounded-full bg-neutral-900 shrink-0" />
                              )}

                              {conv.badge && (
                                <span className="text-[10px] font-medium px-1.5 py-0.2 rounded bg-neutral-100 text-neutral-700 shrink-0">
                                  {conv.badge}
                                </span>
                              )}

                              {conv.isPinned && !isMenuOpen && (
                                <Pin
                                  size={11}
                                  strokeWidth={1.7}
                                  className="hidden sm:block text-[var(--text-muted,#737373)] fill-[#a3a3a3]/60 shrink-0 sm:group-hover:hidden sm:group-focus-within:hidden"
                                  aria-hidden="true"
                                />
                              )}

                              {/* Three dots (...) and Pin actions */}
                              <div
                                className={`chat-sidebar-conversation-actions flex items-center gap-0.5 transition-opacity sm:absolute sm:inset-y-0 sm:right-1 sm:rounded-r-[7px] sm:pr-0.5 sm:flex sm:items-center ${
                                  isActive
                                    ? "sm:bg-[var(--surface-inset,#e7e7e7)]"
                                    : "sm:bg-[var(--surface-inset,#f0f0f0)]"
                                } ${
                                  isMenuOpen
                                    ? "opacity-100 sm:pointer-events-auto"
                                    : "opacity-100 sm:pointer-events-none sm:opacity-0 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 sm:group-focus-within:pointer-events-auto sm:group-focus-within:opacity-100"
                                }`}
                              >
                                <span
                                  aria-hidden="true"
                                  className={`pointer-events-none hidden sm:block absolute right-full inset-y-0 w-5 ${
                                    isActive
                                      ? "bg-gradient-to-r from-transparent to-[var(--surface-inset,#e7e7e7)]"
                                      : "bg-gradient-to-r from-transparent to-[var(--surface-raised,#f0f0f0)]"
                                  }`}
                                />
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (menuOpenId === conv.id) {
                                      setMenuOpenId(null);
                                      setMenuPosition(null);
                                    } else {
                                      const page = pageSize();
                                      const rect = pageRect(e.currentTarget);
                                      const beside = sidebarRef.current
                                        ? pageRect(sidebarRef.current)
                                        : rect;
                                      const menuWidth = 176;
                                      const left = Math.max(
                                        8,
                                        Math.min(beside.right + 8, page.width - menuWidth - 8)
                                      );
                                      const top = Math.max(
                                        16,
                                        Math.min(rect.top - 4, page.height - 340)
                                      );
                                      setMenuPosition({ top, left });
                                      setMenuOpenId(conv.id);
                                    }
                                  }}
                                  title="More options"
                                  aria-label="More options"
                                  className="w-7 h-7 sm:w-6 sm:h-6 rounded-md flex items-center justify-center text-[var(--text-muted,#737373)] hover:text-[var(--text-strong,#171717)] hover:bg-black/[0.06] transition-colors cursor-pointer border-0"
                                >
                                  <MoreHorizontal size={14} />
                                </button>
                              </div>
                            </div>
                          </div>
                          {childBranches.length > 0 && isBranchesExpanded && (
                            <div
                              data-testid="sidebar-branch-list"
                              className="ml-3.5 mt-0.5 mb-1 border-l border-[var(--border-weak,rgba(0,0,0,0.08))] pl-2 space-y-0.5"
                            >
                              {visibleBranches.map((branch) => {
                                const branchActive =
                                  activeView === "chat" && branch.id === activeConversationId;
                                const branchLabel = branch.title.replace(/^Branch:\s*/i, "");
                                return (
                                  <button
                                    key={branch.id}
                                    type="button"
                                    data-testid="sidebar-branch-item"
                                    aria-current={branchActive ? "true" : undefined}
                                    onClick={() => {
                                      onSelectView?.("chat");
                                      if (onOpenBranchInSidePane) {
                                        onOpenBranchInSidePane(conv.id, branch.id);
                                      } else {
                                        onSelectConversation(branch.id);
                                      }
                                    }}
                                    title={branch.title}
                                    className={`flex h-[26px] w-full items-center gap-1.5 rounded-[5px] border-0 px-2 text-left text-[12px] transition-colors cursor-pointer truncate ${
                                      branchActive
                                        ? "bg-[var(--surface-inset,#e7e7e7)] font-medium text-[var(--text-strong,#171717)]"
                                        : "bg-transparent text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,#f0f0f0)] hover:text-[var(--text-strong,#171717)]"
                                    }`}
                                  >
                                    <GitBranch
                                      size={11}
                                      strokeWidth={1.8}
                                      aria-hidden="true"
                                      className="shrink-0 opacity-65"
                                    />
                                    <span className="min-w-0 flex-1 truncate">{branchLabel}</span>
                                  </button>
                                );
                              })}
                              {childBranches.length > 2 && (
                                <button
                                  type="button"
                                  data-testid="sidebar-branch-toggle-all"
                                  onClick={() =>
                                    setShowAllBranchParentIds((prev) => ({
                                      ...prev,
                                      [conv.id]: !prev[conv.id],
                                    }))
                                  }
                                  className="flex h-6 w-full items-center rounded-[5px] border-0 bg-transparent px-2 text-left text-[11px] font-medium text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#171717)] cursor-pointer"
                                >
                                  {showAllBranches
                                    ? "Show less"
                                    : `Show ${childBranches.length - 2} more`}
                                </button>
                              )}
                            </div>
                          )}
                          {agentGroup && isAgentsExpanded && onOpenWorkspaceSession && (
                            <SidebarAgentList
                              conversationTitle={conv.title}
                              group={agentGroup}
                              activeChildId={activeWorkspaceChildId}
                              onOpenSession={onOpenWorkspaceSession}
                            />
                          )}
                        </React.Fragment>
                      );
                    };

                    const topLevelConvs = visibleConversations.filter(
                      (c) => !nestedBranchIds.has(c.id)
                    );
                    const pinnedConvs = topLevelConvs.filter((c) => c.isPinned);
                    const recentConvs = topLevelConvs.filter((c) => !c.isPinned);
                    const activeProjects = projectGroups.filter(
                      (group) => group.sessions.length > 0 || group.name.trim().length > 0
                    );
                    const recentDateGroups = groupConversationsByDate(recentConvs);
                    const showDateHeaders =
                      recentDateGroups.length > 1 ||
                      (recentDateGroups.length === 1 && recentDateGroups[0]!.label !== "Today");
                    const renderGroupedRecent = () =>
                      showDateHeaders ? (
                        <div className="space-y-2.5">
                          {recentDateGroups.map((group) => (
                            <div key={group.label} className="space-y-0.5">
                              {group.label !== "Today" && (
                                <div className="px-2 pb-0.5 text-[10.5px] font-medium text-[var(--text-muted,#747474)] select-none">
                                  {group.label}
                                </div>
                              )}
                              {group.items.map(renderConvRow)}
                            </div>
                          ))}
                        </div>
                      ) : (
                        recentConvs.map(renderConvRow)
                      );
                    if (pinnedConvs.length === 0 && activeProjects.length === 0) {
                      return renderGroupedRecent();
                    }
                    return (
                      <div className="space-y-2">
                        {pinnedConvs.length > 0 && (
                          <div>
                            <button
                              type="button"
                              onClick={() => setPinnedExpanded((prev) => !prev)}
                              aria-expanded={pinnedExpanded}
                              className="flex w-full items-center justify-between px-2 py-1 text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] border-0 bg-transparent cursor-pointer"
                            >
                              <span>Pinned ({pinnedConvs.length})</span>
                              <span>{pinnedExpanded ? "−" : "+"}</span>
                            </button>
                            {pinnedExpanded && (
                              <div className="space-y-0.5">{pinnedConvs.map(renderConvRow)}</div>
                            )}
                          </div>
                        )}
                        {activeProjects.length > 0 && (
                          <div>
                            <button
                              type="button"
                              onClick={() => setWorkspacesExpanded((prev) => !prev)}
                              aria-expanded={workspacesExpanded}
                              className="flex w-full items-center justify-between px-2 py-1 text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] border-0 bg-transparent cursor-pointer"
                            >
                              <span>Workspaces ({activeProjects.length})</span>
                              <span>{workspacesExpanded ? "−" : "+"}</span>
                            </button>
                            {workspacesExpanded && (
                              <div className="space-y-0.5">
                                {activeProjects.map((project) => {
                                  const isExpanded = Boolean(expandedProjectIds[project.id]);
                                  return (
                                    <div key={project.id} className="space-y-0.5">
                                      <button
                                        type="button"
                                        aria-expanded={isExpanded}
                                        onClick={() => {
                                          if (project.sessions.length > 0) {
                                            setExpandedProjectIds((prev) => ({
                                              ...prev,
                                              [project.id]: !prev[project.id],
                                            }));
                                          } else {
                                            onSelectView?.("projects");
                                          }
                                        }}
                                        className="group flex min-h-9 md:min-h-0 md:h-[28px] w-full items-center gap-1.5 rounded-[7px] border-0 bg-transparent px-2 text-left text-[12.5px] text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-inset,#f0f0f0)] hover:text-[var(--text-strong,#171717)] cursor-pointer"
                                      >
                                        {project.sessions.length > 0 ? (
                                          isExpanded ? (
                                            <ChevronDown
                                              size={12}
                                              className="shrink-0 text-[var(--text-muted,#808080)]"
                                            />
                                          ) : (
                                            <ChevronRight
                                              size={12}
                                              className="shrink-0 text-[var(--text-muted,#808080)]"
                                            />
                                          )
                                        ) : (
                                          <Folder
                                            size={12}
                                            className="shrink-0 text-[var(--text-muted,#808080)]"
                                          />
                                        )}
                                        <span className="min-w-0 flex-1 truncate font-medium">
                                          {project.name}
                                        </span>
                                        {project.sessions.length > 0 && (
                                          <span className="shrink-0 font-mono text-[10.5px] text-[var(--text-muted,#808080)] tabular-nums">
                                            {project.sessions.length}
                                          </span>
                                        )}
                                      </button>
                                      {isExpanded && project.sessions.length > 0 && (
                                        <div className="ml-3.5 border-l border-[var(--border-weak,rgba(0,0,0,0.08))] pl-2 space-y-0.5">
                                          {project.sessions.map((session) => (
                                            <button
                                              key={session.id}
                                              type="button"
                                              onClick={() => onSelectView?.("projects")}
                                              className="flex h-[26px] w-full items-center rounded-[6px] border-0 bg-transparent px-2 text-left text-[12px] text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,#f0f0f0)] hover:text-[var(--text-strong,#171717)] truncate cursor-pointer"
                                              title={session.title}
                                            >
                                              <span className="truncate">{session.title}</span>
                                            </button>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                        {recentConvs.length > 0 && (
                          <div>
                            <button
                              type="button"
                              onClick={() => setRecentExpanded((prev) => !prev)}
                              aria-expanded={recentExpanded}
                              className="flex w-full items-center justify-between px-2 py-1 text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] border-0 bg-transparent cursor-pointer"
                            >
                              <span>Recent ({recentConvs.length})</span>
                              <span>{recentExpanded ? "−" : "+"}</span>
                            </button>
                            {recentExpanded && (
                              <div className="space-y-0.5">{renderGroupedRecent()}</div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()
                )}
              </div>
            </div>

            {/* Mobile bottom account footer */}
            <div className="mt-auto shrink-0 border-t border-[var(--border-weak,#efefef)] px-2 pt-2 md:hidden">
              {renderAccountMenu("mobile")}
            </div>

            {/* Floating Options Menu on the Right Side of the Sidebar */}
            {menuOpenId && menuPosition && menuConv && (
              <div
                ref={menuRef}
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: "fixed",
                  top: `${menuPosition.top}px`,
                  left: `${menuPosition.left}px`,
                }}
                className="w-44 rounded-[4px] border-0 bg-[var(--surface-base,#ffffff)] p-0.5 space-y-0.5 shadow-[0_0_0_0.5px_rgba(0,0,0,0.14),0_4px_14px_rgba(0,0,0,0.09)] z-50 text-[12px] animate-in fade-in zoom-in-95 duration-100 select-none text-[var(--text-weak,#5c5c5c)]"
              >
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(menuConv.id);
                    setEditingTitle(menuConv.title);
                    setMenuOpenId(null);
                    setMenuPosition(null);
                  }}
                  className="w-full h-8 text-left px-2.5 rounded-[3px] flex items-center gap-2.5 hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer border-0"
                >
                  <Pencil
                    size={13.5}
                    strokeWidth={1.7}
                    className="text-[var(--text-muted,#808080)] shrink-0"
                  />
                  <span>Rename</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onPinConversation?.(menuConv.id);
                    setMenuOpenId(null);
                    setMenuPosition(null);
                  }}
                  className="w-full h-8 text-left px-2.5 rounded-[3px] flex items-center gap-2.5 hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer border-0"
                >
                  <Pin
                    size={13.5}
                    strokeWidth={1.7}
                    className="text-[var(--text-muted,#808080)] shrink-0"
                  />
                  <span>{menuConv.isPinned ? "Unpin" : "Pin"}</span>
                </button>

                <div className="my-0.5 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]" />

                {onExportConversation && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onExportConversation(menuConv.id, "markdown");
                        setMenuOpenId(null);
                        setMenuPosition(null);
                      }}
                      className="w-full h-8 text-left px-2.5 rounded-[3px] flex items-center gap-2.5 hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer border-0"
                    >
                      <Download
                        size={13.5}
                        strokeWidth={1.7}
                        className="text-[var(--text-muted,#808080)] shrink-0"
                      />
                      <span>Export Markdown</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onExportConversation(menuConv.id, "json");
                        setMenuOpenId(null);
                        setMenuPosition(null);
                      }}
                      className="w-full h-8 text-left px-2.5 rounded-[3px] flex items-center gap-2.5 hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer border-0"
                    >
                      <Download
                        size={13.5}
                        strokeWidth={1.7}
                        className="text-[var(--text-muted,#808080)] shrink-0"
                      />
                      <span>Export JSON</span>
                    </button>

                    <div className="my-0.5 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]" />
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onArchiveConversation?.(menuConv.id);
                    setMenuOpenId(null);
                    setMenuPosition(null);
                  }}
                  className="w-full h-8 text-left px-2.5 rounded-[3px] flex items-center gap-2.5 hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] transition-colors cursor-pointer border-0"
                >
                  <Archive
                    size={13.5}
                    strokeWidth={1.7}
                    className="text-[var(--text-muted,#808080)] shrink-0"
                  />
                  <span>Archive</span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    onDeleteConversation?.(menuConv.id, e);
                    setMenuOpenId(null);
                    setMenuPosition(null);
                  }}
                  className="w-full h-8 text-left px-2.5 rounded-[3px] flex items-center gap-2.5 text-red-700 hover:bg-red-50 transition-colors cursor-pointer border-0"
                >
                  <Trash2 size={13.5} strokeWidth={1.7} className="text-red-500 shrink-0" />
                  <span>Delete</span>
                </button>
              </div>
            )}
          </aside>
        )}
      </>
    );
  },
  (prev, next) => {
    const previousRuns = prev.activeRuns ?? [];
    const nextRuns = next.activeRuns ?? [];
    if (prev.isOpen !== next.isOpen) return false;
    if (prev.conversationsLoading !== next.conversationsLoading) return false;
    if (prev.conversationsFailed !== next.conversationsFailed) return false;
    if (prev.activeConversationId !== next.activeConversationId) return false;
    if (prev.activeRunKey !== next.activeRunKey) return false;
    if (prev.activeView !== next.activeView) return false;
    if (prev.isSearchingRemote !== next.isSearchingRemote) return false;
    if (prev.workspaceApprovals !== next.workspaceApprovals) return false;
    if (prev.workspaceSpend !== next.workspaceSpend) return false;
    if (prev.approvalBusyId !== next.approvalBusyId) return false;
    if (prev.approvalError !== next.approvalError) return false;
    if (prev.workspaceSessions !== next.workspaceSessions) return false;
    if (prev.activeWorkspaceChildId !== next.activeWorkspaceChildId) return false;
    if (prev.initialWorkspaceFilter !== next.initialWorkspaceFilter) return false;
    if (prev.initialWorkspaceProjectId !== next.initialWorkspaceProjectId) return false;
    if (prev.onOpenWorkspaceSession !== next.onOpenWorkspaceSession) return false;
    if (prev.onOpenAgentsWorkspace !== next.onOpenAgentsWorkspace) return false;
    if (prev.projectGroups !== next.projectGroups) return false;
    if (prev.dueFlashcardsCount !== next.dueFlashcardsCount) return false;
    if (prev.forkLineageById !== next.forkLineageById) return false;
    const prevRemote = prev.remoteSearchResults ?? [];
    const nextRemote = next.remoteSearchResults ?? [];
    if (
      prevRemote.length !== nextRemote.length ||
      (prevRemote.length > 0 && prevRemote !== nextRemote)
    ) {
      return false;
    }
    if (previousRuns.length !== nextRuns.length) return false;
    for (let index = 0; index < previousRuns.length; index += 1) {
      const previousRun = previousRuns[index]!;
      const nextRun = nextRuns[index]!;
      if (
        previousRun.runKey !== nextRun.runKey ||
        previousRun.title !== nextRun.title ||
        previousRun.status !== nextRun.status ||
        previousRun.phase !== nextRun.phase ||
        previousRun.subagentCount !== nextRun.subagentCount ||
        previousRun.isUnread !== nextRun.isUnread
      ) {
        return false;
      }
    }
    if (prev.conversations.length !== next.conversations.length) return false;
    for (let i = 0; i < prev.conversations.length; i++) {
      const p = prev.conversations[i]!;
      const n = next.conversations[i]!;
      if (
        p.id !== n.id ||
        p.title !== n.title ||
        p.isPinned !== n.isPinned ||
        p.isArchived !== n.isArchived ||
        p.lastUpdated !== n.lastUpdated ||
        p.messages.length !== n.messages.length
      ) {
        return false;
      }
    }
    return true;
  }
);
