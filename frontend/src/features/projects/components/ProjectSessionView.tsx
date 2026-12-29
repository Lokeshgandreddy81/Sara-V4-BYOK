import React, { useState, useRef, useEffect } from "react";
import type { ComparisonTablePayload } from "@charan-interiors/contracts";
import { ChevronDown, Trash2, Files, FileText, X, Edit2, Check, Plus } from "lucide-react";
import {
  fetchAccountProviders,
  getKeyForModel,
  rememberChosenModel,
  useStartingModel,
} from "../../customize/publicApi";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { filesToResend } from "../../../app/files/attachedFiles";
import {
  ChatInput,
  ChatMessages,
  UnansweredQuestion,
  type AiModelId,
  type ChatMessage,
  type EffortLevel,
} from "../../chat";
import type { ChatAttachmentFile } from "../../../app/files/chatAttachments";
import { ProjectFilesNotice } from "./ProjectFilesNotice";
import { askInProject, attachmentsForMessage, ProviderKeyMissingError } from "./projectQuestion";
import type { ProjectItem, ProjectSession, ProjectSessionMessage } from "./projectTypes";
import { toLocalCalendarDate } from "./projectTaskProjection";
import { RecommendationTaskEditor } from "./RecommendationTaskEditor";
import { useProjectFiles } from "./useProjectFiles";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface ProjectSessionViewProps {
  project: ProjectItem;
  session: ProjectSession;
  onBackToWorkspace: () => void;
  onUpdateSession: (updatedSession: ProjectSession) => void;
  onDeleteSession: (sessionId: string) => void;
  onUpdateProject?: (updated: ProjectItem) => void;
  onOpenProviders: () => void;
  onOpenSkills?: () => void;
  onOpenProjects: () => void;
  onOpenBenchmarks: () => void;
  onOpenArtifacts: () => void;
  isInitialGenerating: boolean;
  onStopInitialGeneration: () => void;
}

export const ProjectSessionView: React.FC<ProjectSessionViewProps> = ({
  project,
  session,
  onBackToWorkspace,
  onUpdateSession,
  onDeleteSession,
  onUpdateProject,
  onOpenProviders,
  onOpenSkills,
  onOpenProjects,
  onOpenBenchmarks,
  onOpenArtifacts,
  isInitialGenerating,
  onStopInitialGeneration,
}) => {
  const { user } = useChatAuth();
  const [isHeaderMenuOpen, setIsHeaderMenuOpen] = useState(false);
  const [isKnowledgeDrawerOpen, setIsKnowledgeDrawerOpen] = useState(false);
  const [isEditingDrawerInstructions, setIsEditingDrawerInstructions] = useState(false);
  const [drawerInstructionsDraft, setDrawerInstructionsDraft] = useState(
    project.customInstructions || ""
  );
  const [isRenamingSession, setIsRenamingSession] = useState(false);
  const [sessionTitleDraft, setSessionTitleDraft] = useState(session.title || "");
  const { addFiles, notice: filesNotice } = useProjectFiles(project.files ?? [], (files) =>
    onUpdateProject?.({
      ...project,
      files: [...(project.files ?? []), ...files],
      updatedAt: Date.now(),
    })
  );
  const [recommendation, setRecommendation] = useState<NonNullable<
    ComparisonTablePayload["recommendation"]
  > | null>(null);
  const drawerFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSessionTitleDraft(session.title || "");
    setIsRenamingSession(false);
  }, [session.id, session.title]);

  useEffect(() => {
    setDrawerInstructionsDraft(project.customInstructions || "");
  }, [project.customInstructions]);

  const handleDrawerFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    void addFiles(Array.from(e.target.files ?? []));
    e.target.value = "";
  };

  const handleDrawerRemoveFile = (fileId: string) => {
    if (!onUpdateProject) return;
    onUpdateProject({
      ...project,
      files: (project.files || []).filter((f) => f.id !== fileId),
      updatedAt: Date.now(),
    });
  };

  const handleSaveDrawerInstructions = () => {
    if (!onUpdateProject) return;
    onUpdateProject({
      ...project,
      customInstructions: drawerInstructionsDraft.trim() || undefined,
      updatedAt: Date.now(),
    });
    setIsEditingDrawerInstructions(false);
  };

  const startingModel = useStartingModel() as AiModelId;
  const selectedModelId = (session.modelId as AiModelId | undefined) ?? startingModel;
  const [modelWithoutKey, setModelWithoutKey] = useState<AiModelId | null>(null);
  const [isGeneratingLocal, setIsGeneratingLocal] = useState(false);
  const isGenerating = isGeneratingLocal || isInitialGenerating;
  const [thinkingElapsedSeconds, setThinkingElapsedSeconds] = useState(0);
  const activeRequestRef = useRef<AbortController | null>(null);
  const userStoppedRequestRef = useRef(false);
  const thinkingStartedAtRef = useRef<number | null>(null);
  const headerMenuRef = useRef<HTMLDivElement>(null);

  const currentMessages: ChatMessage[] = session.messages;

  useEffect(() => {
    if (isInitialGenerating && thinkingStartedAtRef.current === null) {
      thinkingStartedAtRef.current = Date.now();
      setThinkingElapsedSeconds(1);
    }
    if (!isInitialGenerating && !isGeneratingLocal) thinkingStartedAtRef.current = null;
  }, [isInitialGenerating, isGeneratingLocal]);

  useEffect(() => {
    const startedAt = thinkingStartedAtRef.current;
    if (!isGenerating || startedAt === null) return;

    const updateElapsedTime = () => {
      setThinkingElapsedSeconds(Math.max(1, Math.ceil((Date.now() - startedAt) / 1000)));
    };
    updateElapsedTime();
    const timer = window.setInterval(updateElapsedTime, 1000);
    return () => window.clearInterval(timer);
  }, [isGenerating]);

  const handleSendMessage = async (
    text: string,
    model: AiModelId,
    effort: EffortLevel = "Medium",
    attachments: ChatAttachmentFile[] = [],
    priorMessages: ProjectSessionMessage[] = session.messages
  ) => {
    const trimmed = text.trim();
    if ((!trimmed && attachments.length === 0) || isGenerating) return;

    const userMsg: ProjectSessionMessage = {
      id: `msg-u-${Date.now()}`,
      role: "user",
      content: trimmed || "Please review the attached file(s).",
      timestamp: new Date().toISOString(),
      ...attachmentsForMessage(attachments),
    };

    const newMessages = [...priorMessages, userMsg];
    const startMs = Date.now();
    thinkingStartedAtRef.current = startMs;
    setThinkingElapsedSeconds(1);
    setIsGeneratingLocal(true);

    onUpdateSession({
      ...session,
      modelId: model,
      messages: newMessages,
      updatedAt: Date.now(),
    });

    let replyContent = "";
    const assistantId = `msg-a-${Date.now()}`;
    const controller = new AbortController();
    activeRequestRef.current = controller;
    userStoppedRequestRef.current = false;
    try {
      await askInProject({
        project,
        messages: newMessages,
        attachments,
        model,
        effort,
        userId: user?.uid ?? null,
        controller,
        onText: (text) => {
          replyContent = text;
          onUpdateSession({
            ...session,
            messages: [
              ...newMessages,
              {
                id: assistantId,
                role: "assistant",
                content: text,
                timestamp: new Date().toISOString(),
                isStreaming: true,
              },
            ],
            updatedAt: Date.now(),
          });
        },
      });
      activeRequestRef.current = null;

      const assistantMsg: ProjectSessionMessage = {
        id: assistantId,
        role: "assistant",
        content: replyContent,
        timestamp: new Date().toISOString(),
        thinkingTime: `${Math.max(1, Math.ceil((Date.now() - startMs) / 1000))}s`,
        isStreaming: false,
      };

      onUpdateSession({
        ...session,
        modelId: model,
        messages: [...newMessages, assistantMsg],
        updatedAt: Date.now(),
      });
    } catch (error: unknown) {
      activeRequestRef.current = null;
      if (error instanceof ProviderKeyMissingError) {
        setModelWithoutKey(model);
        if (user) void fetchAccountProviders(user.uid);
        return;
      }
      if (userStoppedRequestRef.current) {
        onUpdateSession({
          ...session,
          modelId: model,
          messages: [
            ...newMessages,
            {
              id: assistantId,
              role: "assistant",
              content: replyContent,
              timestamp: new Date().toISOString(),
              thinkingTime: `${Math.max(1, Math.ceil((Date.now() - startMs) / 1000))}s`,
              generationStatus: "stopped",
              retryPayload: { prompt: userMsg.content, model, effort, attachments: [] },
            },
          ],
          updatedAt: Date.now(),
        });
        return;
      }
      const errorMessage =
        error instanceof Error
          ? error.name === "AbortError"
            ? "The chat request was cancelled or timed out. Please try again."
            : error.message
          : "Chat service unavailable.";
      const errorMsg: ProjectSessionMessage = {
        id: assistantId,
        role: "assistant",
        content: replyContent
          ? `${replyContent}\n\n_Response stopped early: ${errorMessage}_`
          : `I couldn’t get a response from the model. ${errorMessage}`,
        timestamp: new Date().toISOString(),
        generationStatus: "error",
        retryPayload: { prompt: userMsg.content, model, effort, attachments: [] },
      };
      onUpdateSession({
        ...session,
        messages: [...newMessages, errorMsg],
        updatedAt: Date.now(),
      });
    } finally {
      activeRequestRef.current = null;
      userStoppedRequestRef.current = false;
      thinkingStartedAtRef.current = null;
      setIsGeneratingLocal(false);
    }
  };

  /** Asks a question of this chat again, with its files. What follows it is replaced. */
  const askAgain = (
    questionIndex: number,
    change: { text?: string; model?: AiModelId; effort?: EffortLevel } = {}
  ) => {
    const question = session.messages[questionIndex];
    if (question?.role !== "user") return;
    void handleSendMessage(
      change.text ?? question.content,
      change.model ?? selectedModelId,
      change.effort,
      filesToResend(question),
      session.messages.slice(0, questionIndex)
    );
  };
  const indexOfMessage = (messageId: string) =>
    session.messages.findIndex((message) => message.id === messageId);
  const questionBefore = (messageId: string) =>
    session.messages
      .slice(0, Math.max(0, indexOfMessage(messageId)))
      .map((message) => message.role)
      .lastIndexOf("user");

  const handleModelChange = (model: AiModelId) => {
    rememberChosenModel(model, user?.uid ?? null);
    onUpdateSession({ ...session, modelId: model, updatedAt: Date.now() });
  };

  const handleSaveArtifact = async (message: ChatMessage) => {
    const messageIndex = currentMessages.findIndex((item) => item.id === message.id);
    const prompt = currentMessages
      .slice(0, messageIndex)
      .reverse()
      .find((item) => item.role === "user")?.content;
    const codeBlocks = [...message.content.matchAll(/```([\w+-]*)\s*\n([\s\S]*?)```/g)];
    const isCode = codeBlocks.length === 1;
    const category = isCode ? "Code" : "Documents";
    const { persistArtifactItem } = await import("../../artifacts");
    await persistArtifactItem(
      {
        title: (
          message.content.match(/^#{1,2}\s+(.+)$/m)?.[1]?.trim() ||
          prompt ||
          `${category} from chat`
        ).slice(0, 100),
        category,
        content: isCode ? (codeBlocks[0]?.[2] || "").trim() : message.content,
        language: isCode ? codeBlocks[0]?.[1]?.toLowerCase() || "text" : "markdown",
        modelUsed: getKeyForModel(selectedModelId, user?.uid ?? null).modelName,
        isShared: false,
      },
      user?.uid ?? null
    );
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isKnowledgeDrawerOpen) setIsKnowledgeDrawerOpen(false);
        else setIsHeaderMenuOpen(false);
        // Never out of a chat: Escape is pressed too easily for that.
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isKnowledgeDrawerOpen, isHeaderMenuOpen]);

  useEffect(() => {
    if (!isHeaderMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(e.target as Node)) {
        setIsHeaderMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handleClickOutside);
    return () => window.removeEventListener("mousedown", handleClickOutside);
  }, [isHeaderMenuOpen]);

  return (
    <div className="flex-1 w-full h-full bg-[var(--surface-base,#ffffff)] flex flex-col font-sans select-none overflow-hidden animate-in fade-in duration-150">
      {/* Session navigation */}
      <header className="w-full shrink-0 bg-[var(--surface-base,#ffffff)] border-b border-[var(--border-weak,rgba(0,0,0,0.08))]">
        <div className="flex h-14 w-full items-center justify-between gap-2 pl-15 pr-4 sm:gap-4 sm:pr-6 md:pl-9">
          {/* Left: Breadcrumbs */}
          <div className="flex min-w-0 max-w-[calc(100%-90px)] items-center gap-1 text-[14px] sm:gap-2">
            <button
              type="button"
              onClick={onBackToWorkspace}
              className="min-w-0 max-w-[24vw] truncate rounded-full px-1 py-0.5 font-normal text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-950 sm:max-w-none sm:px-2"
            >
              <span className="block truncate">{project.name}</span>
            </button>
            <span className="text-neutral-300 font-light">/</span>
            {isRenamingSession ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (sessionTitleDraft.trim()) {
                    onUpdateSession({
                      ...session,
                      title: sessionTitleDraft.trim(),
                      updatedAt: Date.now(),
                    });
                  }
                  setIsRenamingSession(false);
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  autoFocus
                  type="text"
                  value={sessionTitleDraft}
                  onChange={(e) => setSessionTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setIsRenamingSession(false);
                  }}
                  maxLength={100}
                  className="h-7 rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.14))] bg-[var(--surface-raised,#fafafa)] px-2 text-[13px] text-[var(--text-strong,#161616)] outline-none focus:border-[var(--border-strong,rgba(0,0,0,0.28))] focus:ring-1 focus:ring-[var(--border-weak,rgba(0,0,0,0.16))] w-44 sm:w-64"
                />
                <button
                  type="submit"
                  aria-label="Save session title"
                  className="h-7 w-7 rounded-lg bg-neutral-900 text-white flex items-center justify-center hover:bg-neutral-800 cursor-pointer"
                >
                  <Check size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSessionTitleDraft(session.title || "");
                    setIsRenamingSession(false);
                  }}
                  aria-label="Cancel renaming"
                  className="h-7 w-7 rounded-lg border border-neutral-200 text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 flex items-center justify-center cursor-pointer"
                >
                  <X size={12} />
                </button>
              </form>
            ) : (
              <div className="relative" ref={headerMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsHeaderMenuOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={isHeaderMenuOpen}
                  className="flex max-w-[min(30vw,520px)] items-center gap-1.5 rounded-full px-1 py-0.5 font-medium text-neutral-900 transition-colors hover:bg-neutral-100 hover:text-neutral-700 sm:max-w-[min(42vw,520px)] sm:px-2"
                >
                  <span className="truncate">{session.title || "New session"}</span>
                  <ChevronDown size={14} className="text-neutral-400 mt-0.5" />
                </button>

                {/* Session dropdown options */}
                {isHeaderMenuOpen && (
                  <div
                    role="menu"
                    onClick={(e) => e.stopPropagation()}
                    className="absolute left-0 top-full mt-2 w-48 bg-[var(--surface-base,#ffffff)] rounded-2xl shadow-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] py-1.5 z-40 text-xs animate-in fade-in duration-100"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsHeaderMenuOpen(false);
                        setSessionTitleDraft(session.title || "");
                        setIsRenamingSession(true);
                      }}
                      className="w-full text-left px-3.5 py-2 text-neutral-700 hover:bg-neutral-50 flex items-center gap-2.5 cursor-pointer font-medium transition-colors rounded-xl"
                    >
                      <Edit2 size={13} className="text-neutral-500" />
                      <span>Rename session</span>
                    </button>
                    <div className="my-1 border-t border-neutral-100" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsHeaderMenuOpen(false);
                        onDeleteSession(session.id);
                      }}
                      className="w-full text-left px-3.5 py-2 text-rose-700 hover:bg-rose-50 flex items-center gap-2.5 cursor-pointer font-medium transition-colors rounded-xl"
                    >
                      <Trash2 size={13} />
                      <span>Delete session</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: Actions */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={onBackToWorkspace}
              title={`Start a new chat in ${project.name}`}
              aria-label="New chat"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-transparent bg-neutral-900 px-2 py-1.5 text-xs font-medium text-white shadow-2xs transition-colors hover:bg-neutral-800 sm:min-h-0 sm:px-3"
            >
              <Plus size={13} strokeWidth={2} />
              <span className="hidden sm:inline">New chat</span>
            </button>

            {/* Project Knowledge Drawer Toggle (Claude Projects Standard) */}
            <button
              type="button"
              onClick={() => setIsKnowledgeDrawerOpen((v) => !v)}
              aria-label="Project knowledge"
              aria-expanded={isKnowledgeDrawerOpen}
              className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-2 py-1.5 text-xs font-medium shadow-2xs transition-colors sm:min-h-0 sm:px-3 ${
                isKnowledgeDrawerOpen
                  ? "bg-neutral-900 text-white border-neutral-900"
                  : "bg-[var(--surface-raised,#fafafa)] text-[var(--text-weak,#5c5c5c)] border-[var(--border-weak,rgba(0,0,0,0.12))] hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)]"
              }`}
            >
              <Files
                size={13}
                className={isKnowledgeDrawerOpen ? "text-white" : "text-neutral-500"}
              />
              <span className="hidden sm:inline">Project knowledge</span>
              {project.files && project.files.length > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums ${
                    isKnowledgeDrawerOpen
                      ? "bg-neutral-800 text-neutral-200"
                      : "bg-neutral-100 text-neutral-600"
                  }`}
                >
                  {project.files.length}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 min-h-0 flex flex-col bg-[var(--surface-base,#ffffff)]">
        <ChatMessages
          messages={currentMessages}
          isThinking={isGenerating}
          isResponding={false}
          thinkingElapsedSeconds={thinkingElapsedSeconds}
          onEditMessage={(messageId, text) => askAgain(indexOfMessage(messageId), { text })}
          onRetryMessage={(messageId, { model, effort }) =>
            askAgain(questionBefore(messageId), { model, effort })
          }
          onRegenerateMessage={(messageId) => askAgain(questionBefore(messageId))}
          afterMessages={
            currentMessages.at(-1)?.role === "user" &&
            !isGenerating && (
              <UnansweredQuestion
                model={selectedModelId}
                isKeyMissing={modelWithoutKey === selectedModelId}
                onAnswer={(model) => askAgain(currentMessages.length - 1, { model })}
                onOpenProviders={onOpenProviders}
              />
            )
          }
          onSaveArtifact={handleSaveArtifact}
          onSaveRecommendationAsTask={
            onUpdateProject && (project.tasks?.length ?? 0) < 200
              ? (recommendation: NonNullable<ComparisonTablePayload["recommendation"]>) => {
                  setRecommendation(recommendation);
                }
              : undefined
          }
          onSelectActionChip={(chip, messageId) => {
            // Saved in chats from before a question without a key simply stayed unanswered.
            if (chip === "Check provider connection") onOpenProviders();
            if (chip === "Export findings" || chip === "Export sequence") {
              const message = session.messages.find((item) => item.id === messageId);
              if (message?.role === "assistant") {
                void handleSaveArtifact(message)
                  .then(onOpenArtifacts)
                  .catch(() => undefined);
              }
            }
          }}
        />
        {recommendation && onUpdateProject && (
          <RecommendationTaskEditor
            recommendation={recommendation}
            projectName={project.name}
            onCancel={() => setRecommendation(null)}
            onSave={(task) => {
              onUpdateProject({
                ...project,
                ...(project.startDate ? {} : { startDate: toLocalCalendarDate(new Date()) }),
                tasks: [...(project.tasks || []), task],
                updatedAt: Date.now(),
              });
              setRecommendation(null);
            }}
          />
        )}
        <footer className="w-full shrink-0 bg-[var(--surface-base,#ffffff)] pb-3 pt-2 sm:pb-5">
          <ChatInput
            onSendMessage={(message, model, effort, files) => {
              void handleSendMessage(message, model, effort, files);
            }}
            isThinking={isGenerating}
            onStopThinking={() => {
              if (activeRequestRef.current) {
                userStoppedRequestRef.current = true;
                activeRequestRef.current.abort();
              } else {
                onStopInitialGeneration();
              }
            }}
            placeholder={`Message in ${project.name}…`}
            selectedModel={selectedModelId}
            onChangeModel={handleModelChange}
            onOpenProjects={onOpenProjects}
            onOpenSkills={onOpenSkills}
            onOpenBenchmarks={onOpenBenchmarks}
            onOpenProviders={onOpenProviders}
          />
        </footer>
      </main>

      {/* Slide-over Project Knowledge Drawer (Claude Projects Standard) */}
      {isKnowledgeDrawerOpen && (
        <>
          {/* Backdrop overlay for smooth dismissal */}
          <div
            className="fixed inset-0 z-40 bg-neutral-900/20 backdrop-blur-[1px] animate-in fade-in duration-150"
            onClick={() => setIsKnowledgeDrawerOpen(false)}
            aria-hidden="true"
          />

          <div
            role="dialog"
            aria-modal="true"
            aria-label="Project knowledge"
            className="fixed inset-y-0 right-0 z-50 w-full sm:w-96 bg-[var(--surface-base,#ffffff)] border-l border-[var(--border-weak,rgba(0,0,0,0.10))] shadow-2xl flex flex-col animate-in slide-in-from-right duration-200"
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200/60">
              <div>
                <h2 className="text-[17px] font-serif text-neutral-900 tracking-tight font-normal">
                  Project knowledge
                </h2>
                <p className="text-[11.5px] text-neutral-500">Active in this session</p>
              </div>
              <button
                type="button"
                onClick={() => setIsKnowledgeDrawerOpen(false)}
                aria-label="Close project knowledge"
                className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-6">
              {/* Custom Instructions */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-neutral-900 font-medium text-xs uppercase tracking-wider">
                    <FileText size={14} className="text-neutral-500" />
                    <span>Custom instructions</span>
                  </div>
                  {onUpdateProject && !isEditingDrawerInstructions && (
                    <button
                      type="button"
                      onClick={() => {
                        setDrawerInstructionsDraft(project.customInstructions || "");
                        setIsEditingDrawerInstructions(true);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-600 hover:text-neutral-950 px-2 py-0.5 rounded-full border border-neutral-200/60 bg-white hover:bg-neutral-50 transition-colors shadow-2xs cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/40"
                    >
                      <Edit2 size={11} />
                      <span>{project.customInstructions ? "Edit" : "Add"}</span>
                    </button>
                  )}
                </div>

                {isEditingDrawerInstructions ? (
                  <div className="flex flex-col gap-2">
                    <textarea
                      rows={4}
                      value={drawerInstructionsDraft}
                      onChange={(e) => setDrawerInstructionsDraft(e.target.value)}
                      placeholder="Provide specific instructions, tone, or domain guidance for this project..."
                      className="w-full p-3 rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] text-[13px] text-[var(--text-strong,#161616)] placeholder:text-[var(--text-muted,#808080)] outline-none focus:border-[var(--border-strong,rgba(0,0,0,0.28))] focus:ring-1 focus:ring-[var(--border-weak,rgba(0,0,0,0.16))] transition-all resize-y"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setIsEditingDrawerInstructions(false)}
                        className="px-3 py-1 rounded-full border border-neutral-200/60 bg-white hover:bg-neutral-50 text-xs font-medium text-neutral-700 transition-colors cursor-pointer shadow-2xs"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveDrawerInstructions}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-neutral-900 text-white hover:bg-neutral-800 text-xs font-medium transition-colors cursor-pointer shadow-2xs"
                      >
                        <Check size={12} />
                        <span>Save</span>
                      </button>
                    </div>
                  </div>
                ) : project.customInstructions ? (
                  <div className="p-3.5 rounded-2xl bg-neutral-50 border border-neutral-200/60 text-[13px] text-neutral-700 leading-relaxed whitespace-pre-wrap">
                    {project.customInstructions}
                  </div>
                ) : (
                  <p className="text-xs text-neutral-400 italic">
                    No instructions set for this project.
                  </p>
                )}
              </div>

              {/* Knowledge Files */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-neutral-900 font-medium text-xs uppercase tracking-wider">
                  <div className="flex items-center gap-2">
                    <Files size={14} className="text-neutral-500" />
                    <span className="tabular-nums">Files ({project.files?.length || 0})</span>
                  </div>
                  {onUpdateProject && (
                    <button
                      type="button"
                      onClick={() => drawerFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-600 hover:text-neutral-950 px-2.5 py-0.5 rounded-full border border-neutral-200/60 bg-white hover:bg-neutral-50 transition-colors shadow-2xs cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/40"
                    >
                      <Plus size={11} strokeWidth={2} />
                      <span>Add</span>
                    </button>
                  )}
                </div>

                {/* Hidden Drawer File Input */}
                <input
                  ref={drawerFileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={handleDrawerFileUpload}
                />
                <ProjectFilesNotice notice={filesNotice} />

                {project.files && project.files.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    {project.files.map((file) => (
                      <div
                        key={file.id}
                        className="flex items-center justify-between p-3 rounded-xl bg-neutral-50 border border-neutral-200/60 text-xs text-neutral-800"
                      >
                        <div className="flex items-center gap-2 min-w-0 pr-2">
                          <FileText size={14} className="text-neutral-400 shrink-0" />
                          <span className="truncate font-medium" title={file.name}>
                            {file.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {file.size ? (
                            <span className="text-neutral-400 text-[11px] tabular-nums">
                              {formatFileSize(file.size)}
                            </span>
                          ) : null}
                          {onUpdateProject && file.id && (
                            <button
                              type="button"
                              onClick={() => handleDrawerRemoveFile(file.id!)}
                              aria-label={`Remove file ${file.name}`}
                              className="text-neutral-400 hover:text-neutral-700 rounded-full p-0.5 transition-colors cursor-pointer"
                            >
                              <X size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-neutral-400 italic">
                    No files uploaded to this project.
                  </p>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
