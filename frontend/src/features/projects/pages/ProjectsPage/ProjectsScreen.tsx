import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Search,
  ArrowUpDown,
  X,
  Plus,
  Check,
  MoreVertical,
  Trash2,
  ListChecks,
  FileText,
  Files,
  FolderOpen,
} from "lucide-react";
import {
  confirmUnredactedImages,
  getProviderChatRequestConfig,
  UNREDACTED_IMAGES_DECLINED_MESSAGE,
} from "../../../customize/publicApi";
import { useChatAuth } from "../../../../app/auth/useChatAuth";
import {
  authenticatedChatFetch,
  consumeChatStream,
  formatChatRequestError,
} from "../../../../app/api/chatApi";
import type {
  ProjectItem,
  ProjectSession,
  ProjectSortOption,
  ProjectFile,
} from "../../components/projectTypes";
import { applyProjectSessionUpdate } from "../../components/projectUpdates";
import {
  isProjectDataReadyForIdentity,
  shouldPersistProjectsLocally,
  shouldShowProjectsLoading,
} from "../../components/projectIdentity";
import { ProjectWorkspaceView } from "../../components/ProjectWorkspaceView";
import { ProjectSessionView } from "../../components/ProjectSessionView";
import {
  chatAttachmentsForContext,
  chatImageAttachments,
  readChatAttachments,
  revokeChatAttachmentPreviewUrls,
  type ChatAttachmentFile,
} from "../../../../app/files/chatAttachments";
import type { EffortLevel } from "../../../chat";
import {
  getLocalProjects,
  clearSharedLocalProjects,
  loadAccountProjects,
  saveAccountProjects,
  saveLocalProjects,
} from "../../components/projectStore";
import { ProjectsIntroModal } from "../../components/ProjectsIntroModal";
import { useFeatureIntroModal } from "../../../../app/hooks/useFeatureIntroModal";

export const ProjectsScreen: React.FC<{
  onOpenProviders: () => void;
  onOpenSkills?: () => void;
  onOpenProjects: () => void;
  onOpenPlugins: () => void;
  onOpenBenchmarks: () => void;
  onOpenArtifacts: () => void;
}> = ({
  onOpenProviders,
  onOpenSkills,
  onOpenProjects,
  onOpenPlugins,
  onOpenBenchmarks,
  onOpenArtifacts,
}) => {
  const { user, loading: authLoading } = useChatAuth();
  const currentUserId = user?.uid ?? null;
  const { isOpen: isIntroOpen, closeIntro: handleCloseIntro } = useFeatureIntroModal("projects");
  // Avoid showing shared legacy data until auth has identified its owner.
  const [projects, setProjects] = useState<ProjectItem[]>(() =>
    authLoading ? [] : getLocalProjects(user?.uid ?? null)
  );
  const [loadedAccountUid, setLoadedAccountUid] = useState<string | null>(null);
  const [loadingAccountProjects, setLoadingAccountProjects] = useState(false);
  const [projectSyncError, setProjectSyncError] = useState("");
  const [projectImportWarning, setProjectImportWarning] = useState("");
  const [projectLoadRetryCount, setProjectLoadRetryCount] = useState(0);
  const [projectSaveRetryCount, setProjectSaveRetryCount] = useState(0);
  const lastLoadedAccountUidRef = useRef<string | null>(null);
  const projectImportWarningRef = useRef("");
  const skipNextAnonymousSaveRef = useRef(false);
  projectImportWarningRef.current = projectImportWarning;
  const currentUidRef = useRef<string | null>(currentUserId);
  currentUidRef.current = currentUserId;
  const lastObservedUserIdRef = useRef<string | null>(currentUserId);
  const authIdentityInitializedRef = useRef(!authLoading);
  const projectSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const lastSavedProjectsRef = useRef<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      if (lastLoadedAccountUidRef.current) {
        clearSharedLocalProjects(
          lastLoadedAccountUidRef.current,
          projectImportWarningRef.current ? lastLoadedAccountUidRef.current : undefined
        );
        const anonymousProjects = getLocalProjects(null);
        skipNextAnonymousSaveRef.current = true;
        lastSavedProjectsRef.current = JSON.stringify(anonymousProjects);
        setProjects(anonymousProjects);
      } else {
        const anonymousProjects = getLocalProjects(null);
        skipNextAnonymousSaveRef.current = true;
        lastSavedProjectsRef.current = JSON.stringify(anonymousProjects);
        setProjects(anonymousProjects);
      }
      lastLoadedAccountUidRef.current = null;
      setLoadedAccountUid(null);
      setLoadingAccountProjects(false);
      setProjectSyncError("");
      setProjectImportWarning("");
      return;
    }

    let cancelled = false;
    setLoadingAccountProjects(true);
    setProjectSyncError("");
    setLoadedAccountUid(null);
    void loadAccountProjects(user.uid)
      .then(({ projects: accountProjects, importWarning, hasPendingSnapshot }) => {
        if (cancelled) return;
        // A recovered snapshot is intentionally different from the server copy;
        // leave it dirty so the save queue retries it after loading completes.
        lastSavedProjectsRef.current = hasPendingSnapshot ? null : JSON.stringify(accountProjects);
        setProjectImportWarning(importWarning);
        setProjects(accountProjects);
        lastLoadedAccountUidRef.current = user.uid;
        setLoadedAccountUid(user.uid);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setProjectSyncError(
          error instanceof Error ? error.message : "Could not load projects from your account."
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingAccountProjects(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authLoading, user, projectLoadRetryCount]);

  // View state: "list" | "workspace" | "session"
  const [viewState, setViewState] = useState<"list" | "workspace" | "session">(() => {
    if (typeof window !== "undefined") {
      if (window.location.search.includes("modal=create")) return "list";
      if (window.location.search.includes("view=session")) return "session";
      if (window.location.search.includes("view=workspace")) return "workspace";
      if (window.location.search.includes("view=list")) return "list";
    }
    return "list";
  });

  const [activeProjectId, setActiveProjectId] = useState<string | null>(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      return params.get("projectId");
    }
    return null;
  });

  const [activeSessionId, setActiveSessionId] = useState<string | null>(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      return params.get("sessionId");
    }
    return null;
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [sortBy, setSortBy] = useState<ProjectSortOption>("updated");
  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(() => {
    if (typeof window !== "undefined" && window.location.search.includes("modal=create")) {
      return true;
    }
    return false;
  });
  const [createFormUserId, setCreateFormUserId] = useState<string | null>(currentUserId);
  const visibleCreateModal = isCreateModalOpen && createFormUserId === currentUserId;
  const [cardMenuOpenId, setCardMenuOpenId] = useState<string | null>(null);

  // New project form state
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newContext, setNewContext] = useState("");
  const [modalFiles, setModalFiles] = useState<ProjectFile[]>([]);
  const [modalFileError, setModalFileError] = useState("");

  const searchInputRef = useRef<HTMLInputElement>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const [generatingSessionId, setGeneratingSessionId] = useState<string | null>(null);
  const initialRequestControllerRef = useRef<AbortController | null>(null);
  const userStoppedInitialRequestRef = useRef(false);
  const modalFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!authIdentityInitializedRef.current) {
      authIdentityInitializedRef.current = true;
      lastObservedUserIdRef.current = currentUserId;
      setCreateFormUserId(currentUserId);
      return;
    }
    if (lastObservedUserIdRef.current === currentUserId) return;
    lastObservedUserIdRef.current = currentUserId;
    setCreateFormUserId(currentUserId);
    setIsCreateModalOpen(false);
    setNewName("");
    setNewDesc("");
    setNewContext("");
    revokeChatAttachmentPreviewUrls(modalFiles);
    setModalFiles([]);
    setModalFileError("");
    setViewState("list");
    setActiveProjectId(null);
    setActiveSessionId(null);
    setSearchQuery("");
    setIsSearchOpen(false);
    setIsSortMenuOpen(false);
    setCardMenuOpenId(null);
    initialRequestControllerRef.current?.abort();
    initialRequestControllerRef.current = null;
    userStoppedInitialRequestRef.current = false;
    setGeneratingSessionId(null);
  }, [authLoading, currentUserId, modalFiles]);

  // Keep anonymous projects local; account projects are saved as ordered server snapshots.
  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      if (!shouldPersistProjectsLocally(null, loadedAccountUid)) return;
      if (skipNextAnonymousSaveRef.current) {
        skipNextAnonymousSaveRef.current = false;
        return;
      }
      if (JSON.stringify(projects) === lastSavedProjectsRef.current) return;
      try {
        saveLocalProjects(projects);
        lastSavedProjectsRef.current = JSON.stringify(projects);
      } catch {
        setProjectSyncError("Could not save projects in this browser. Check available storage.");
      }
      return;
    }
    if (loadingAccountProjects || loadedAccountUid !== user.uid) return;

    const snapshot = JSON.stringify(projects);
    if (snapshot === lastSavedProjectsRef.current) return;
    let cancelled = false;
    const userId = user.uid;
    const timer = window.setTimeout(() => {
      projectSaveQueueRef.current = projectSaveQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          if (cancelled || currentUidRef.current !== userId) return;
          await saveAccountProjects(userId, projects);
          if (currentUidRef.current === userId) {
            lastSavedProjectsRef.current = snapshot;
            setProjectSyncError("");
          }
        })
        .catch((error: unknown) => {
          if (currentUidRef.current === userId) {
            setProjectSyncError(
              error instanceof Error ? error.message : "Could not save projects to your account."
            );
          }
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    authLoading,
    user,
    projects,
    loadedAccountUid,
    loadingAccountProjects,
    projectSaveRetryCount,
  ]);

  // Click outside to close menus
  useEffect(() => {
    if (!cardMenuOpenId && !isSortMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        isSortMenuOpen &&
        sortMenuRef.current &&
        !sortMenuRef.current.contains(e.target as Node)
      ) {
        setIsSortMenuOpen(false);
      }
      if (
        cardMenuOpenId &&
        !(e.target as HTMLElement).closest(`[data-project-menu="${cardMenuOpenId}"]`)
      ) {
        setCardMenuOpenId(null);
      }
    };
    window.addEventListener("mousedown", handleClickOutside);
    return () => window.removeEventListener("mousedown", handleClickOutside);
  }, [cardMenuOpenId, isSortMenuOpen]);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isIntroOpen) {
          handleCloseIntro();
        } else if (isCreateModalOpen) {
          setIsCreateModalOpen(false);
        } else if (isSearchOpen) {
          setIsSearchOpen(false);
          setSearchQuery("");
        } else if (isSortMenuOpen) {
          setIsSortMenuOpen(false);
        } else if (cardMenuOpenId) {
          setCardMenuOpenId(null);
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setIsSearchOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 50);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    isCreateModalOpen,
    isSearchOpen,
    isSortMenuOpen,
    cardMenuOpenId,
    isIntroOpen,
    handleCloseIntro,
  ]);

  // Focus search input when toggled open
  useEffect(() => {
    if (isSearchOpen) {
      searchInputRef.current?.focus();
    }
  }, [isSearchOpen]);

  // Active project calculation
  const activeProject = useMemo(() => {
    if (!activeProjectId) return null;
    return projects.find((p) => p.id === activeProjectId) || null;
  }, [projects, activeProjectId]);

  // Active session calculation
  const activeSession = useMemo(() => {
    if (!activeProject || !activeSessionId) return null;
    return (
      activeProject.sessions?.find((s) => s.id === activeSessionId) ||
      activeProject.sessions?.[0] ||
      null
    );
  }, [activeProject, activeSessionId]);

  // Filtered & sorted projects for the list view
  const filteredProjects = useMemo(() => {
    let list = Array.isArray(projects) ? [...projects] : [];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (p) =>
          (p.name && p.name.toLowerCase().includes(q)) ||
          (p.description && p.description.toLowerCase().includes(q)) ||
          (p.customInstructions && p.customInstructions.toLowerCase().includes(q)) ||
          p.files?.some((f) => f.name.toLowerCase().includes(q)) ||
          p.sessions?.some((s) => s.title.toLowerCase().includes(q))
      );
    }
    list.sort((a, b) => {
      if (sortBy === "updated" || sortBy === "recent")
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      if (sortBy === "created") return (b.createdAt || 0) - (a.createdAt || 0);
      if (sortBy === "name" || sortBy === "title")
        return (a.name || "").localeCompare(b.name || "");
      return 0;
    });
    return list;
  }, [projects, searchQuery, sortBy]);

  const handleOpenCreateModal = () => {
    revokeChatAttachmentPreviewUrls(modalFiles);
    setNewName("");
    setNewDesc("");
    setNewContext("");
    setModalFiles([]);
    setCreateFormUserId(currentUserId);
    setIsCreateModalOpen(true);
  };

  const handleModalFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || currentUidRef.current !== currentUserId) return;
    const requestUserId = currentUserId;
    try {
      const result = await readChatAttachments(Array.from(files), modalFiles);
      if (currentUidRef.current !== requestUserId) {
        revokeChatAttachmentPreviewUrls(result.files);
        return;
      }
      setModalFileError(result.errors.join(" "));
      setModalFiles((prev) => [...prev, ...result.files]);
    } catch (error) {
      if (currentUidRef.current === requestUserId) {
        setModalFileError(
          error instanceof Error ? error.message : "Could not read the selected project files."
        );
      }
    } finally {
      e.target.value = "";
    }
  };

  const handleRemoveModalFile = (fileId: string) => {
    if (currentUidRef.current !== currentUserId) return;
    const removed = modalFiles.find((file) => file.id === fileId);
    if (removed) revokeChatAttachmentPreviewUrls([removed]);
    setModalFiles((prev) => prev.filter((file) => file.id !== fileId));
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const handleCreateProject = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const expectedUserId = currentUserId;
    if (currentUidRef.current !== expectedUserId || createFormUserId !== expectedUserId) return;
    const trimmed = newName.trim();
    if (!trimmed) return;

    const newProject: ProjectItem = {
      id: `proj-${Date.now()}`,
      name: trimmed,
      description: newDesc.trim() || undefined,
      customInstructions: newContext.trim() || undefined,
      colorTag: "stone",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      sessionCount: 0,
      sessions: [],
      files: modalFiles,
    };

    setProjects((prev) =>
      currentUidRef.current === expectedUserId ? [newProject, ...prev] : prev
    );
    setActiveProjectId((current) =>
      currentUidRef.current === expectedUserId ? newProject.id : current
    );
    setViewState((current) => (currentUidRef.current === expectedUserId ? "workspace" : current));
    setIsCreateModalOpen((current) => (currentUidRef.current === expectedUserId ? false : current));
  };

  const handleStartSession = async (
    initialPrompt: string,
    modelId = "openrouter-nemotron-3.5-lightning-free",
    effort: EffortLevel = "Medium",
    attachments: ChatAttachmentFile[] = []
  ) => {
    if (!activeProject || currentUidRef.current !== (user?.uid ?? null)) return;
    const requestUserId = user?.uid ?? null;
    const isCurrentRequest = () => currentUidRef.current === requestUserId;
    const targetProject = activeProject;
    const newSessionId = `sess-${Date.now()}`;
    const userMessage: ProjectSession["messages"][number] = {
      id: `msg-u-${Date.now()}`,
      role: "user",
      content: initialPrompt,
      timestamp: new Date().toISOString(),
      ...(attachments.length > 0
        ? {
            attachments: attachments.map(({ id, name, size, type }) => ({
              id,
              name,
              size,
              type,
            })),
          }
        : {}),
    };

    const newSession: ProjectSession = {
      id: newSessionId,
      projectId: targetProject.id,
      title: initialPrompt.slice(0, 24) || "New session",
      modelId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [userMessage],
    };

    const updatedProject: ProjectItem = {
      ...targetProject,
      sessions: [newSession, ...(targetProject.sessions || [])],
      sessionCount: (targetProject.sessionCount || 0) + 1,
      updatedAt: Date.now(),
    };

    setProjects((prev) =>
      isCurrentRequest() ? prev.map((p) => (p.id === updatedProject.id ? updatedProject : p)) : prev
    );
    setActiveSessionId(newSessionId);
    setGeneratingSessionId(newSessionId);
    setViewState("session");

    const controller = new AbortController();
    initialRequestControllerRef.current = controller;
    userStoppedInitialRequestRef.current = false;
    const requestTimeoutId = window.setTimeout(() => controller.abort(), 90_000);
    const assistantId = `msg-a-${Date.now()}`;
    const startedAt = Date.now();
    let replyContent = "";
    const updateAssistant = (
      content: string,
      isStreaming: boolean,
      generationStatus?: "stopped" | "error",
      actionChips?: string[]
    ) => {
      if (!isCurrentRequest()) return;
      const assistantMessage: ProjectSession["messages"][number] = {
        id: assistantId,
        role: "assistant",
        content,
        timestamp: new Date().toISOString(),
        ...(isStreaming
          ? { isStreaming: true }
          : { thinkingTime: `${Math.max(1, Math.ceil((Date.now() - startedAt) / 1000))}s` }),
        ...(generationStatus ? { generationStatus } : {}),
        ...(actionChips?.length ? { actionChips } : {}),
        ...((generationStatus || actionChips?.length) && attachments.length === 0
          ? {
              retryPayload: {
                prompt: initialPrompt,
                model: modelId,
                effort,
                attachments: [],
              },
            }
          : {}),
      };
      setProjects((prev) =>
        isCurrentRequest()
          ? prev.map((project) =>
              project.id !== targetProject.id
                ? project
                : {
                    ...project,
                    sessions: (project.sessions || []).map((session) =>
                      session.id === newSessionId
                        ? {
                            ...session,
                            messages: [userMessage, assistantMessage],
                            updatedAt: Date.now(),
                          }
                        : session
                    ),
                    updatedAt: Date.now(),
                  }
            )
          : prev
      );
    };

    try {
      const providerConfig = getProviderChatRequestConfig(modelId, requestUserId);
      const imageAttachments = chatImageAttachments([
        ...attachments,
        ...(targetProject.files || []),
      ]);
      const headers = new Headers(providerConfig.headers);
      if (!confirmUnredactedImages(headers, imageAttachments)) {
        throw new Error(UNREDACTED_IMAGES_DECLINED_MESSAGE);
      }
      const requestInit = {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          messages: [{ role: "user", content: initialPrompt }],
          ...(imageAttachments.length > 0 ? { images: imageAttachments } : {}),
          model: modelId,
          ...providerConfig.customModelFields,
          effort,
          context: {
            docTitle: targetProject.name,
            projectInstructions: targetProject.customInstructions,
            projectFiles: [
              ...chatAttachmentsForContext(targetProject.files),
              ...chatAttachmentsForContext(attachments),
            ],
          },
        }),
      };
      const response = await (requestUserId
        ? authenticatedChatFetch("/api/chat/stream", requestInit, requestUserId)
        : fetch("/api/chat/stream", requestInit));

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        if (
          response.status === 401 &&
          typeof errData.error === "string" &&
          errData.error.startsWith("MISSING_API_KEY:")
        ) {
          updateAssistant(
            `**${providerConfig.providerName} key unavailable**\n\nCheck the provider connection in Customize → Providers or retry after confirming the saved key.`,
            false,
            undefined,
            ["Check provider connection"]
          );
          return;
        }
        const validationDetails = Array.isArray(errData.details)
          ? errData.details
              .map((detail: { path?: unknown; message?: unknown }) =>
                [detail.path, detail.message].filter(Boolean).join(": ")
              )
              .filter(Boolean)
              .join("; ")
          : "";
        const errorMessage = [formatChatRequestError(errData, response.status), validationDetails]
          .filter(Boolean)
          .join("\n");
        throw new Error(errorMessage);
      }

      replyContent = await consumeChatStream(
        response,
        (delta) => {
          replyContent += delta;
          updateAssistant(replyContent, true);
        },
        (event) => {
          if (event.type === "ai-sdk-ui" && event.data.type === "reset-step") {
            replyContent = typeof event.data.content === "string" ? event.data.content : "";
            updateAssistant(replyContent, true);
          }
        }
      );
      updateAssistant(replyContent, false);
    } catch (error: unknown) {
      if (userStoppedInitialRequestRef.current) {
        updateAssistant(replyContent, false, "stopped");
      } else {
        const errorMessage =
          error instanceof Error
            ? error.name === "AbortError"
              ? "The chat request was cancelled or timed out. Please try again."
              : error.message
            : "Chat service unavailable.";
        updateAssistant(
          replyContent
            ? `${replyContent}\n\n_Response stopped early: ${errorMessage}_`
            : `I couldn’t get a response from the model. ${errorMessage}`,
          false,
          "error"
        );
      }
    } finally {
      window.clearTimeout(requestTimeoutId);
      if (initialRequestControllerRef.current === controller) {
        userStoppedInitialRequestRef.current = false;
        initialRequestControllerRef.current = null;
      }
      if (isCurrentRequest()) {
        setGeneratingSessionId((current) => (current === newSessionId ? null : current));
      }
    }
  };

  const handleDeleteProject = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const expectedUserId = currentUserId;
    if (currentUidRef.current !== expectedUserId) return;
    setProjects((prev) => {
      if (currentUidRef.current !== expectedUserId) return prev;
      const next = prev.filter((p) => p.id !== id);
      if (
        currentUidRef.current === expectedUserId &&
        shouldPersistProjectsLocally(expectedUserId, loadedAccountUid)
      ) {
        try {
          saveLocalProjects(next);
        } catch {
          // ignore
        }
      }
      return next;
    });
    setCardMenuOpenId((current) => (currentUidRef.current === expectedUserId ? null : current));
  };

  const retryProjectSync = () => {
    if (
      user &&
      (loadedAccountUid !== user.uid || (!projectSyncError && Boolean(projectImportWarning)))
    ) {
      setProjectLoadRetryCount((count) => count + 1);
    } else {
      setProjectSaveRetryCount((count) => count + 1);
    }
  };
  const projectSyncNotice =
    projectSyncError || projectImportWarning ? (
      <div
        role="alert"
        className="fixed bottom-4 left-1/2 z-[70] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-xl border border-rose-200 bg-white px-4 py-3 text-sm text-rose-700 shadow-lg"
      >
        <span>{projectSyncError || projectImportWarning}</span>
        <button type="button" onClick={retryProjectSync} className="shrink-0 font-medium underline">
          Retry
        </button>
      </div>
    ) : null;

  if (
    shouldShowProjectsLoading({
      authLoading,
      accountProjectsLoading: loadingAccountProjects,
      isReadyForIdentity: isProjectDataReadyForIdentity(user?.uid ?? null, loadedAccountUid),
      syncError: projectSyncError,
    })
  ) {
    return (
      <div
        role="status"
        className="flex flex-1 items-center justify-center text-sm text-neutral-500"
      >
        Loading projects…
      </div>
    );
  }
  if (user && loadedAccountUid !== user.uid) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
        <p role="alert" className="text-sm text-rose-700">
          {projectSyncError || "Could not load projects from your account."}
        </p>
        <button
          type="button"
          onClick={retryProjectSync}
          className="rounded-full border border-neutral-200/60 bg-white hover:bg-neutral-50 px-4 py-1.5 text-sm font-medium text-neutral-800 transition-colors shadow-2xs cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/40"
        >
          Retry
        </button>
      </div>
    );
  }

  const formatRelativeTime = (ts: number): string => {
    const diff = Math.floor((Date.now() - ts) / 1000);
    if (diff < 60) return "Just now";
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    const days = Math.floor(diff / 86400);
    if (days === 1) return "Yesterday";
    if (days < 30) return `${days}d ago`;
    return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };

  // ── Render Workspace View (Image 1) ──
  if (viewState === "workspace" && activeProject) {
    return (
      <>
        {projectSyncNotice}
        <ProjectWorkspaceView
          project={activeProject}
          onBackToProjects={() => {
            setActiveProjectId(null);
            setViewState("list");
          }}
          onStartSession={handleStartSession}
          onOpenProviders={onOpenProviders}
          onOpenSkills={onOpenSkills}
          onOpenProjects={onOpenProjects}
          onOpenPlugins={onOpenPlugins}
          onOpenBenchmarks={onOpenBenchmarks}
          onOpenSession={(sess) => {
            setActiveSessionId(sess.id);
            setViewState("session");
          }}
          onDeleteSession={(sId) => {
            if (currentUidRef.current !== (user?.uid ?? null)) return;
            const remaining = (activeProject.sessions || []).filter((s) => s.id !== sId);
            const updatedProject: ProjectItem = {
              ...activeProject,
              sessions: remaining,
              sessionCount: Math.max(0, remaining.length),
              updatedAt: Date.now(),
            };
            setProjects((prev) =>
              currentUidRef.current === (user?.uid ?? null)
                ? prev.map((p) => (p.id === updatedProject.id ? updatedProject : p))
                : prev
            );
          }}
          onUpdateProject={(updated) => {
            if (currentUidRef.current !== (user?.uid ?? null)) return;
            setProjects((prev) =>
              currentUidRef.current === (user?.uid ?? null)
                ? prev.map((p) => (p.id === updated.id ? updated : p))
                : prev
            );
          }}
          onDeleteProject={(pId) => {
            if (currentUidRef.current !== (user?.uid ?? null)) return;
            setProjects((prev) => {
              if (currentUidRef.current !== (user?.uid ?? null)) return prev;
              const next = prev.filter((p) => p.id !== pId);
              if (shouldPersistProjectsLocally(user?.uid ?? null, loadedAccountUid)) {
                try {
                  saveLocalProjects(next);
                } catch {
                  // ignore
                }
              }
              return next;
            });
            setActiveProjectId(null);
            setViewState("list");
          }}
        />
      </>
    );
  }

  // ── Render Session View (Image 2) ──
  if (viewState === "session" && activeProject && activeSession) {
    return (
      <>
        {projectSyncNotice}
        <ProjectSessionView
          project={activeProject}
          session={activeSession}
          onOpenProviders={onOpenProviders}
          onOpenSkills={onOpenSkills}
          onOpenProjects={onOpenProjects}
          onOpenPlugins={onOpenPlugins}
          onOpenBenchmarks={onOpenBenchmarks}
          onOpenArtifacts={onOpenArtifacts}
          onUpdateProject={(updated) => {
            if (currentUidRef.current !== (user?.uid ?? null)) return;
            setProjects((prev) =>
              currentUidRef.current === (user?.uid ?? null)
                ? prev.map((p) => (p.id === updated.id ? updated : p))
                : prev
            );
          }}
          isInitialGenerating={generatingSessionId === activeSession.id}
          onStopInitialGeneration={() => {
            if (
              currentUidRef.current === (user?.uid ?? null) &&
              generatingSessionId === activeSession.id
            ) {
              userStoppedInitialRequestRef.current = true;
              initialRequestControllerRef.current?.abort();
            }
          }}
          onBackToWorkspace={() => {
            setViewState("workspace");
          }}
          onUpdateSession={(updatedSess) => {
            if (currentUidRef.current !== (user?.uid ?? null)) return;
            setProjects((prev) =>
              currentUidRef.current === (user?.uid ?? null)
                ? applyProjectSessionUpdate(prev, activeProject.id, updatedSess)
                : prev
            );
          }}
          onDeleteSession={(sId) => {
            if (currentUidRef.current !== (user?.uid ?? null)) return;
            const remaining = (activeProject.sessions || []).filter((s) => s.id !== sId);
            const updatedProject: ProjectItem = {
              ...activeProject,
              sessions: remaining,
              sessionCount: Math.max(0, remaining.length),
              updatedAt: Date.now(),
            };
            setProjects((prev) =>
              currentUidRef.current === (user?.uid ?? null)
                ? prev.map((p) => (p.id === updatedProject.id ? updatedProject : p))
                : prev
            );
            setViewState("workspace");
          }}
        />
      </>
    );
  }

  // ── Render Projects List / Empty State View ──
  return (
    <div className="flex-1 w-full h-full bg-white flex flex-col font-sans select-none overflow-y-auto">
      {projectSyncNotice}
      <div className="w-full px-6 sm:px-8 md:px-10 lg:px-12 pt-7 md:pt-8 pb-12 flex flex-col min-h-full">
        {/* ── Top Header Bar ── */}
        <header className="w-full flex flex-col items-stretch justify-between gap-4 shrink-0 border-b border-neutral-200/60 pb-4 md:pb-5 sm:flex-row sm:items-center">
          {/* Left: Projects Title in Editorial Serif */}
          <div className="flex items-center gap-3">
            <div>
              <h1 className="text-[28px] md:text-[30px] font-serif text-neutral-900 tracking-tight font-normal">
                Projects
              </h1>
              <p className="mt-1 text-sm text-neutral-500">
                A focused space for your work and conversations
              </p>
            </div>
          </div>

          {/* Right: Search, Sort, New project button */}
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap">
            {/* Search Toggle / Input */}
            <div className="relative flex items-center">
              {isSearchOpen ? (
                <div className="flex items-center gap-2 bg-neutral-100 rounded-full px-3 py-1 border border-neutral-200/60 transition-colors animate-in fade-in zoom-in-95">
                  <Search size={13} className="text-neutral-400 shrink-0" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search projects..."
                    className="bg-transparent text-[11px] text-neutral-900 placeholder-neutral-400 outline-none w-36 md:w-56"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label="Clear project search"
                      className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-neutral-400 transition-colors hover:bg-neutral-200/60 hover:text-neutral-700"
                    >
                      <X size={12} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsSearchOpen(false)}
                      aria-label="Close project search"
                      className="cursor-pointer rounded-full px-1.5 py-0.5 text-[10px] font-medium text-neutral-400 transition-colors hover:bg-neutral-200/60 hover:text-neutral-700"
                    >
                      esc
                    </button>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsSearchOpen(true)}
                  title="Search projects (⌘K)"
                  aria-label="Search projects"
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-neutral-100 text-neutral-600 transition-colors hover:bg-neutral-200/60 hover:text-neutral-900 border border-neutral-200/60"
                >
                  <Search size={14} strokeWidth={1.75} />
                </button>
              )}
            </div>

            {/* Sort Menu Button */}
            <div className="relative z-30" ref={sortMenuRef}>
              <button
                type="button"
                onClick={() => setIsSortMenuOpen((v) => !v)}
                title="Sort projects"
                aria-label="Sort projects"
                aria-expanded={isSortMenuOpen}
                aria-controls="project-sort-options"
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium transition-colors cursor-pointer border ${
                  isSortMenuOpen
                    ? "bg-neutral-900 text-white border-neutral-900"
                    : "bg-neutral-100 text-neutral-700 hover:text-neutral-900 hover:bg-neutral-200/60 border-neutral-200/60"
                }`}
              >
                <span>
                  Sort: {sortBy === "updated" ? "Recent" : sortBy === "name" ? "Title" : "Created"}
                </span>
                <ArrowUpDown size={12} strokeWidth={1.75} />
              </button>

              {/* Sort Popover Dropdown */}
              {isSortMenuOpen && (
                <div
                  id="project-sort-options"
                  role="group"
                  aria-label="Sort projects by"
                  className="absolute right-0 top-full z-50 mt-2 w-48 rounded-2xl border border-neutral-200/60 bg-white p-1.5 text-[11px] shadow-[0_14px_36px_rgba(15,23,42,0.12)] animate-in fade-in duration-100"
                >
                  <div className="px-2.5 py-1 text-[10px] font-medium text-neutral-400 uppercase tracking-wider">
                    Sort by
                  </div>
                  <button
                    type="button"
                    aria-pressed={sortBy === "updated" || sortBy === "recent"}
                    onClick={() => {
                      setSortBy("recent");
                      setIsSortMenuOpen(false);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between px-2.5 py-1.5 rounded-lg text-left text-neutral-700 transition-colors hover:bg-neutral-50 hover:text-neutral-950 border-0"
                  >
                    <span>Recent activity</span>
                    {(sortBy === "updated" || sortBy === "recent") && (
                      <Check size={12} className="text-neutral-900" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-pressed={sortBy === "name" || sortBy === "title"}
                    onClick={() => {
                      setSortBy("title");
                      setIsSortMenuOpen(false);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between px-2.5 py-1.5 rounded-lg text-left text-neutral-700 transition-colors hover:bg-neutral-50 hover:text-neutral-950 border-0"
                  >
                    <span>Title (A to Z)</span>
                    {(sortBy === "name" || sortBy === "title") && (
                      <Check size={12} className="text-neutral-900" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-pressed={sortBy === "created"}
                    onClick={() => {
                      setSortBy("created");
                      setIsSortMenuOpen(false);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between px-2.5 py-1.5 rounded-lg text-left text-neutral-700 transition-colors hover:bg-neutral-50 hover:text-neutral-950 border-0"
                  >
                    <span>Date created</span>
                    {sortBy === "created" && <Check size={12} className="text-neutral-900" />}
                  </button>
                </div>
              )}
            </div>

            {/* Create project */}
            <button
              type="button"
              onClick={handleOpenCreateModal}
              title="Create new project"
              aria-label="New project"
              className="inline-flex h-8 items-center justify-center rounded-full bg-neutral-900 px-3.5 text-[11px] font-medium text-white hover:bg-neutral-800 transition-colors cursor-pointer border border-neutral-900 shadow-2xs shrink-0"
            >
              New project
            </button>
          </div>
        </header>

        {/* ── Main Body Canvas ── */}
        <main className="flex-1 w-full flex flex-col pb-12">
          {projects.length > 0 && (
            <div className="w-full flex items-center justify-between gap-2 pt-4 pb-1">
              <span className="text-[11px] text-neutral-500 whitespace-nowrap tabular-nums">
                Showing {filteredProjects.length} of {projects.length}{" "}
                {projects.length === 1 ? "project" : "projects"}
              </span>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="px-2.5 py-1 rounded-full text-[11px] font-medium text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 transition-colors cursor-pointer border-0"
                >
                  Reset search
                </button>
              )}
            </div>
          )}
          {projects.length === 0 ? (
            /* Empty state */
            <div className="flex flex-col items-center justify-center text-center max-w-md mx-auto select-none animate-in fade-in duration-200 my-auto py-16">
              {/* The 4-blocks + hand illustration */}
              <div className="w-16 h-16 flex items-center justify-center mb-1">
                <img
                  src="/projects-empty-icon.png"
                  alt="Projects illustration"
                  className="w-14 h-auto select-none pointer-events-none drop-shadow-2xs"
                  draggable={false}
                />
              </div>

              {/* Heading */}
              <h2 className="mt-3 mb-1.5 font-serif text-[22px] font-normal tracking-tight text-neutral-900">
                Looking to start a project?
              </h2>

              {/* Subtitle */}
              <p className="text-[13px] text-neutral-500 leading-relaxed max-w-sm">
                Upload materials, set custom instructions, and
                <br />
                organize sessions in one space.
              </p>

              {/* Center "New project" Bordered Button */}
              <button
                type="button"
                onClick={handleOpenCreateModal}
                className="mt-4 px-4 py-1.5 rounded-full bg-neutral-900 text-white hover:bg-neutral-800 text-[11px] font-medium transition-colors cursor-pointer border border-neutral-900 shadow-2xs"
              >
                New project
              </button>
            </div>
          ) : filteredProjects.length === 0 ? (
            /* Search yielded no results */
            <div className="flex flex-col items-center justify-center text-center max-w-md mx-auto select-none py-16 my-auto">
              <Search size={32} className="text-neutral-300 mb-3" />
              <h3 className="text-[16px] font-medium text-neutral-800 mb-1">No projects found</h3>
              <p className="text-[13px] text-neutral-500 mb-4">
                No projects matched &ldquo;{searchQuery}&rdquo;. Try another search term.
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="px-3.5 py-1.5 rounded-full bg-neutral-900 text-white hover:bg-neutral-800 text-[11px] font-medium transition-colors cursor-pointer border border-neutral-900 shadow-2xs"
              >
                Clear search
              </button>
            </div>
          ) : (
            /* Project cards */
            <div className="w-full flex flex-col flex-1 pt-6 animate-in fade-in duration-200">
              <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 pb-12">
                {filteredProjects.map((project) => {
                  return (
                    <article
                      key={project.id}
                      className="group relative flex min-h-[160px] cursor-pointer select-none flex-col justify-between rounded-2xl border border-neutral-200/60 bg-white p-5 shadow-[0_1px_3px_rgba(0,0,0,0.02)] transition-all duration-150 hover:border-neutral-300 hover:shadow-xs sm:p-5"
                    >
                      <button
                        type="button"
                        aria-label={project.name}
                        onClick={() => {
                          setActiveProjectId(project.id);
                          setViewState("workspace");
                        }}
                        className="absolute inset-0 z-0 rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
                      />
                      <div className="relative z-10 flex min-w-0 flex-1 flex-col justify-between pointer-events-none">
                        <div className="flex min-w-0 items-start justify-between gap-3 pb-3">
                          <div className="min-w-0">
                            <h3 className="max-lg:break-words max-lg:[overflow-wrap:anywhere] font-serif text-[18px] sm:text-[19px] leading-snug font-normal text-neutral-900 transition-colors group-hover:text-neutral-950 lg:truncate">
                              {project.name}
                            </h3>
                            {project.description && (
                              <p className="mt-1.5 line-clamp-2 max-lg:line-clamp-none text-[13px] leading-relaxed text-neutral-600">
                                {project.description}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                              {project.customInstructions && (
                                <div className="inline-flex items-center gap-1.5 rounded-full bg-neutral-100 border border-neutral-200/60 px-2.5 py-0.5 text-[11px] font-medium text-neutral-600">
                                  <ListChecks size={12} className="text-neutral-500" />
                                  <span>Custom instructions</span>
                                </div>
                              )}
                              {project.files && project.files.length > 0 && (
                                <div className="inline-flex items-center gap-1.5 rounded-full bg-neutral-100 border border-neutral-200/60 px-2.5 py-0.5 text-[11px] font-medium text-neutral-600 tabular-nums">
                                  <Files size={12} className="text-neutral-500" />
                                  <span>
                                    {project.files.length}{" "}
                                    {project.files.length === 1 ? "file" : "files"}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          <div
                            className="relative pointer-events-auto"
                            data-project-menu={project.id}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setCardMenuOpenId(
                                  cardMenuOpenId === project.id ? null : project.id
                                );
                              }}
                              onKeyDown={(event) => event.stopPropagation()}
                              aria-label={`Actions for ${project.name}`}
                              className="-mr-1 -mt-1 flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-900"
                            >
                              <MoreVertical size={15} />
                            </button>

                            {cardMenuOpenId === project.id && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-0 top-full z-30 mt-1 w-44 rounded-2xl border border-neutral-200/60 bg-white p-1 text-xs shadow-[0_12px_28px_rgba(0,0,0,0.08)] animate-in fade-in duration-100"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveProjectId(project.id);
                                    setViewState("workspace");
                                    setCardMenuOpenId(null);
                                  }}
                                  className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-neutral-800 transition-colors hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 font-medium rounded-xl"
                                >
                                  <FolderOpen size={13} className="text-neutral-600 shrink-0" />
                                  <span>Open workspace</span>
                                </button>
                                <div className="my-1 border-t border-neutral-100" />
                                <button
                                  type="button"
                                  onClick={(e) => handleDeleteProject(project.id, e)}
                                  onKeyDown={(event) => event.stopPropagation()}
                                  className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-rose-700 transition-colors hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 font-medium rounded-xl"
                                >
                                  <Trash2 size={13} className="text-rose-500 shrink-0" />
                                  <span>Delete project</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="mt-3.5 flex items-center justify-between text-[12px] text-neutral-500 border-t border-neutral-200/60 pt-3">
                          <span className="font-medium text-neutral-600 tabular-nums">
                            {project.sessions?.length ?? 0}{" "}
                            {(project.sessions?.length ?? 0) === 1 ? "session" : "sessions"}
                          </span>
                          <span className="tabular-nums">
                            {formatRelativeTime(project.updatedAt)}
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Create project dialog */}
      {visibleCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setIsCreateModalOpen(false)}
          className="fixed inset-0 z-50 bg-neutral-900/35 backdrop-blur-[3px] flex items-center justify-center p-4 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[570px] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-3xl border border-neutral-200/60 bg-white p-6 shadow-[0_24px_64px_rgba(15,23,42,0.12)] flex flex-col animate-in zoom-in-95 duration-150 select-none sm:p-7"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between mb-6">
              <h2 className="font-serif text-[24px] font-normal tracking-tight text-neutral-900">
                Create a project
              </h2>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                aria-label="Close dialog"
                title="Close"
                className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/40"
              >
                <X size={18} strokeWidth={1.75} />
              </button>
            </div>

            {/* Form Fields */}
            <form onSubmit={handleCreateProject} className="flex flex-col">
              {/* Field 1: What are you working on? */}
              <div className="mb-5">
                <label className="block text-[14px] md:text-[14.5px] font-medium text-neutral-900 mb-2">
                  What are you working on?
                </label>
                <input
                  type="text"
                  autoComplete="off"
                  autoFocus
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Name your project"
                  className="w-full rounded-xl border border-neutral-200/60 bg-white px-3.5 py-2.5 text-[14px] text-neutral-900 placeholder-neutral-400 outline-none transition-[border-color,box-shadow] focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900/10"
                />
              </div>

              {/* Field 2: What are you trying to achieve? */}
              <div className="mb-5">
                <label className="block text-[14px] md:text-[14.5px] font-medium text-neutral-900 mb-2">
                  What are you trying to achieve?
                </label>
                <textarea
                  rows={3}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Describe your project, goals, subject, etc..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200/60 hover:border-neutral-300 focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900/10 text-[14px] text-neutral-900 placeholder-neutral-400 outline-none transition-all resize-y min-h-[76px]"
                />
              </div>

              {/* Field 3: Custom instructions (optional) */}
              <div className="mb-5">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] md:text-[14.5px] font-medium text-neutral-900">
                      Custom instructions
                    </span>
                    <span className="text-[13px] text-neutral-500 font-normal">optional</span>
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={newContext}
                  onChange={(e) => setNewContext(e.target.value)}
                  placeholder="How should Sara respond in this project? Provide specific guidance, domain context, tone, or formatting rules..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200/60 hover:border-neutral-300 focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900/10 text-[14px] text-neutral-900 placeholder-neutral-400 outline-none transition-all resize-y min-h-[76px]"
                />
              </div>

              {/* Field 4: Context files (optional) */}
              <div className="mb-3">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] md:text-[14.5px] font-medium text-neutral-900">
                      Files
                    </span>
                    <span className="text-[13px] text-neutral-500 font-normal">optional</span>
                  </div>
                  {modalFiles.length > 0 && (
                    <button
                      type="button"
                      onClick={() => modalFileInputRef.current?.click()}
                      className="text-xs text-neutral-700 hover:text-neutral-900 font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/40 rounded-full px-2.5 py-0.5 hover:bg-neutral-100 transition-colors"
                    >
                      + Add more files
                    </button>
                  )}
                </div>

                {/* Hidden File Input */}
                <input
                  ref={modalFileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={handleModalFileUpload}
                />
                {modalFileError && (
                  <p role="alert" className="text-xs text-rose-700">
                    {modalFileError}
                  </p>
                )}

                {modalFiles.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => modalFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-neutral-200/60 bg-white hover:bg-neutral-50 text-neutral-800 text-[13px] font-normal shadow-2xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/40"
                  >
                    <Plus size={14} className="text-neutral-700 stroke-[2.2]" />
                    <span>Add files</span>
                  </button>
                ) : (
                  <div className="flex flex-col gap-2 p-2.5 rounded-2xl bg-neutral-50/80 border border-neutral-200/60 animate-in fade-in duration-150">
                    <div className="flex flex-col gap-1.5 max-h-36 overflow-y-auto pr-1">
                      {modalFiles.map((f) => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between px-3 py-2 rounded-xl bg-white border border-neutral-200/60 text-[13px] text-neutral-800 shadow-2xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText size={14} className="text-neutral-500 shrink-0" />
                            <span className="truncate max-w-[280px] font-medium">{f.name}</span>
                            <span className="text-neutral-500 text-xs shrink-0 tabular-nums">
                              · {formatFileSize(f.size)}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => f.id && handleRemoveModalFile(f.id)}
                            aria-label={`Remove ${f.name}`}
                            title="Remove file"
                            className="text-neutral-500 hover:text-neutral-700 transition-colors cursor-pointer p-0.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/40"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Modal Actions */}
              <div className="pt-6 flex items-center justify-end gap-3 mt-4">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4.5 py-2 rounded-full border border-neutral-200/60 bg-white hover:bg-neutral-50 text-[13.5px] font-medium text-neutral-800 transition-colors cursor-pointer shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/40"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newName.trim()}
                  className="px-5 py-2 rounded-full bg-neutral-900 text-white hover:bg-neutral-800 disabled:bg-neutral-200 disabled:text-neutral-400 disabled:pointer-events-none text-[13.5px] font-medium transition-colors cursor-pointer shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/40"
                >
                  Create project
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* First-Time Welcome Intro Modal */}
      <ProjectsIntroModal isOpen={isIntroOpen} onClose={handleCloseIntro} />
    </div>
  );
};

export default ProjectsScreen;
