import React, { useState, useEffect, useRef } from "react";
import { X, FileCode, Loader2, Wrench, Bot, Copy, Trash2 } from "lucide-react";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import {
  getSkillContents,
  addDirectorySkillToLibrary,
  approveSkill,
  deleteSkill,
  trustSkill,
  type SkillContents,
  type SkillItem,
} from "../services/skillsApi";
import {
  formatSkillDescription,
  formatSkillTitle,
  getSkillIcon,
  isBuiltinSkill,
  needsReview,
} from "../services/skillPresentation";
import { SkillReview } from "./SkillReview";

interface SkillDetailModalProps {
  skillId: string;
  onClose: () => void;
  onSkillAdded?: (skill: SkillItem) => void;
  onSkillDeleted?: (skillId: string) => void;
  /** Called with a skill that has just been trusted or approved. */
  onSkillReviewed?: (skill: SkillItem) => void;
  /** Given when an admin decides about a skill that someone else has submitted. */
  onReject?: () => void;
  isAlreadyAdded?: boolean;
}

export const SkillDetailModal: React.FC<SkillDetailModalProps> = ({
  skillId,
  onClose,
  onSkillAdded,
  onSkillDeleted,
  onSkillReviewed,
  onReject,
  isAlreadyAdded = false,
}) => {
  const { user } = useChatAuth();
  const userId = user?.uid;
  const currentUserIdRef = useRef(userId);
  currentUserIdRef.current = userId;
  const [activeTab, setActiveTab] = useState<"review" | "overview" | "contents" | "agents">(
    "overview"
  );
  const [skillDataState, setSkillDataState] = useState<{
    userId: string | undefined;
    skillId: string;
    skill: SkillContents | null;
  }>({ userId, skillId, skill: null });
  const hasCurrentSkillData =
    skillDataState.userId === userId && skillDataState.skillId === skillId;
  const skillData = hasCurrentSkillData ? skillDataState.skill : null;
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedFilePath, setSelectedFilePath] = useState<string>("SKILL.md");
  const [isAdding, setIsAdding] = useState(false);
  const [added, setAdded] = useState(isAlreadyAdded);
  const [copied, setCopied] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const visibleError = hasCurrentSkillData ? error : null;
  const visibleIsLoading = !hasCurrentSkillData || isLoading;
  const visibleAdded = hasCurrentSkillData ? added : isAlreadyAdded;
  const visibleIsAdding = hasCurrentSkillData && isAdding;
  const visibleIsDeleting = hasCurrentSkillData && isDeleting;
  const isSubmission = onReject !== undefined;
  const canDecide = skillData !== null && (isSubmission || needsReview(skillData));
  const [isDeciding, setIsDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const handleApprove = async () => {
    if (!skillData) return;
    const requestUserId = userId;
    setIsDeciding(true);
    setDecisionError(null);
    try {
      const approve = isSubmission ? approveSkill : trustSkill;
      const approved = await approve(skillData, requestUserId);
      if (currentUserIdRef.current !== requestUserId) return;
      onSkillReviewed?.(approved);
      onClose();
    } catch (err) {
      if (currentUserIdRef.current === requestUserId) {
        setDecisionError(err instanceof Error ? err.message : "The skill could not be turned on.");
      }
    } finally {
      if (currentUserIdRef.current === requestUserId) setIsDeciding(false);
    }
  };

  const handleDelete = async () => {
    const requestUserId = userId;
    if (
      !confirm(
        `Are you sure you want to delete '${skillData?.name || "this skill"}'? This cannot be undone.`
      )
    ) {
      return;
    }
    setIsDeleting(true);
    try {
      await deleteSkill(skillId, requestUserId);
      if (currentUserIdRef.current !== requestUserId) return;
      onSkillDeleted?.(skillId);
      onClose();
    } catch (err) {
      if (currentUserIdRef.current === requestUserId) {
        alert(err instanceof Error ? err.message : "Failed to delete skill");
      }
    } finally {
      if (currentUserIdRef.current === requestUserId) setIsDeleting(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const requestUserId = userId;
    setIsLoading(true);
    setError(null);
    setSkillDataState({ userId: requestUserId, skillId, skill: null });
    setAdded(isAlreadyAdded);
    setIsAdding(false);
    setIsDeleting(false);
    setIsDeciding(false);
    setDecisionError(null);

    getSkillContents(skillId, requestUserId)
      .then((data) => {
        if (!cancelled && currentUserIdRef.current === requestUserId) {
          setSkillDataState({ userId: requestUserId, skillId, skill: data });
          setActiveTab(isSubmission || needsReview(data) ? "review" : "overview");
          if (data.files && data.files.length > 0) {
            setSelectedFilePath(data.files[0].relativePath);
          }
        }
      })
      .catch((err) => {
        if (!cancelled && currentUserIdRef.current === requestUserId) {
          setError(err instanceof Error ? err.message : "Failed to load skill contents");
        }
      })
      .finally(() => {
        if (!cancelled && currentUserIdRef.current === requestUserId) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isAlreadyAdded, isSubmission, skillId, userId]);

  const handleAdd = async () => {
    if (visibleAdded || visibleIsAdding) return;
    const requestUserId = userId;
    setIsAdding(true);
    try {
      const copy = await addDirectorySkillToLibrary(skillId, requestUserId);
      if (currentUserIdRef.current !== requestUserId) return;
      setAdded(true);
      onSkillAdded?.(copy);
    } catch (err) {
      if (currentUserIdRef.current === requestUserId) {
        alert(err instanceof Error ? err.message : "Failed to add to library");
      }
    } finally {
      if (currentUserIdRef.current === requestUserId) setIsAdding(false);
    }
  };

  const selectedFile = skillData?.files.find((file) => file.relativePath === selectedFilePath);

  const handleCopyContent = () => {
    if (!selectedFile?.content) return;
    void navigator.clipboard.writeText(selectedFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/45 backdrop-blur-xs p-4 sm:p-6 lg:p-8 animate-in fade-in duration-150 select-none">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={formatSkillTitle(skillData?.name || "") || "Skill"}
        className="bg-white rounded-3xl shadow-[0_30px_90px_-20px_rgba(0,0,0,0.3)] w-full max-w-5xl h-[86vh] max-h-[860px] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150 border-0"
      >
        {/* Header */}
        <div className="p-6 sm:p-7 pb-4 flex items-start justify-between gap-4 border-b border-neutral-100 shrink-0">
          <div className="flex items-center gap-4 sm:gap-4.5 min-w-0">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-neutral-100 flex items-center justify-center shrink-0 text-neutral-800 border-0">
              {getSkillIcon(skillData?.name || "", 22)}
            </div>
            <div className="min-w-0">
              <h2 className="text-lg sm:text-[20px] font-medium text-neutral-900 tracking-tight truncate leading-tight">
                {formatSkillTitle(skillData?.name || "")}
              </h2>
              <div className="flex items-center gap-2 mt-0.5 text-[11px] text-neutral-400">
                <span className="font-mono text-neutral-500 font-normal">{skillData?.name}</span>
                {skillData?.author && (
                  <>
                    <span className="text-neutral-300">·</span>
                    <span className="text-neutral-500 font-sans">By {skillData.author}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isBuiltinSkill(skillData) && (
              <button
                type="button"
                onClick={handleDelete}
                disabled={visibleIsDeleting}
                className="h-8 px-3.5 rounded-full text-[11px] font-medium text-neutral-700 hover:text-neutral-950 bg-neutral-100 hover:bg-neutral-200/80 inline-flex items-center gap-1.5 transition-colors cursor-pointer border-0"
                title="Delete this skill"
              >
                {visibleIsDeleting ? (
                  <Loader2 size={13} className="animate-spin text-neutral-700" />
                ) : (
                  <Trash2 size={13} className="text-neutral-700" />
                )}
                <span className="leading-none text-neutral-900">Delete</span>
              </button>
            )}

            {!canDecide && (
              <button
                type="button"
                onClick={handleAdd}
                disabled={visibleAdded || visibleIsAdding}
                className={`h-8 px-4 rounded-full text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer border-0 shadow-none ${
                  visibleAdded
                    ? "bg-neutral-200/60 text-neutral-500 cursor-default"
                    : "bg-neutral-900 hover:bg-neutral-800 text-white"
                }`}
              >
                {visibleAdded ? (
                  <span>Added</span>
                ) : visibleIsAdding ? (
                  <>
                    <Loader2 size={13} className="animate-spin" />
                    <span>Adding...</span>
                  </>
                ) : (
                  <span>Add to library</span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 flex items-center justify-center text-neutral-400 hover:text-neutral-800 rounded-full hover:bg-neutral-100 transition-colors cursor-pointer border-0"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Segmented Tab Switcher */}
        <div className="px-6 sm:px-7 py-2.5 border-b border-neutral-100 bg-neutral-50/50 shrink-0">
          <div className="bg-neutral-200/50 p-0.5 rounded-full inline-flex items-center text-[11px] border-0">
            {canDecide && (
              <button
                type="button"
                onClick={() => setActiveTab("review")}
                className={`px-3.5 py-1 rounded-full transition-colors cursor-pointer border-0 ${
                  activeTab === "review"
                    ? "bg-white text-neutral-900 font-medium shadow-xs"
                    : "text-neutral-500 hover:text-neutral-900 font-normal"
                }`}
              >
                Review
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab("overview")}
              className={`px-3.5 py-1 rounded-full transition-colors cursor-pointer border-0 ${
                activeTab === "overview"
                  ? "bg-white text-neutral-900 font-medium shadow-xs"
                  : "text-neutral-500 hover:text-neutral-900 font-normal"
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("contents")}
              className={`px-3.5 py-1 rounded-full transition-colors cursor-pointer flex items-center gap-1.5 border-0 ${
                activeTab === "contents"
                  ? "bg-white text-neutral-900 font-medium shadow-xs"
                  : "text-neutral-500 hover:text-neutral-900 font-normal"
              }`}
            >
              <span>Contents</span>
              {skillData?.files && (
                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-neutral-200 text-neutral-700">
                  {skillData.files.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("agents")}
              className={`px-3.5 py-1 rounded-full transition-colors cursor-pointer flex items-center gap-1.5 border-0 ${
                activeTab === "agents"
                  ? "bg-white text-neutral-900 font-medium shadow-xs"
                  : "text-neutral-500 hover:text-neutral-900 font-normal"
              }`}
            >
              <span>Agents</span>
              {skillData?.agents && skillData.agents.length > 0 && (
                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-neutral-200 text-neutral-700">
                  {skillData.agents.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Body content */}
        <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
          {visibleIsLoading ? (
            <div className="flex flex-col items-center justify-center flex-1 py-16 text-neutral-400">
              <Loader2 size={24} className="animate-spin text-neutral-900 mb-2" />
              <p className="text-[11px]">Loading package contents...</p>
            </div>
          ) : visibleError ? (
            <div className="p-6">
              <div className="p-3.5 bg-neutral-100 rounded-2xl text-neutral-800 text-[11px] border-0">
                {visibleError}
              </div>
            </div>
          ) : activeTab === "review" && skillData ? (
            <SkillReview
              skill={skillData}
              isSubmission={isSubmission}
              onShowFile={(path) => {
                setSelectedFilePath(path);
                setActiveTab("contents");
              }}
            />
          ) : activeTab === "overview" ? (
            <div className="p-6 sm:p-8 overflow-y-auto space-y-6 flex-1">
              {/* Quick Summary Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-2xl bg-neutral-100/70 border-0">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400 block mb-1">
                    Isolation
                  </span>
                  <span className="text-[12px] font-medium text-neutral-800">Sara's sandbox</span>
                </div>
                <div className="p-3.5 rounded-2xl bg-neutral-100/70 border-0">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400 block mb-1">
                    Tools Required
                  </span>
                  <span className="text-[12px] font-medium text-neutral-800 truncate block">
                    {skillData?.toolsRequired && skillData.toolsRequired.length > 0
                      ? skillData.toolsRequired.join(", ")
                      : "None (Instructions)"}
                  </span>
                </div>
                <div className="p-3.5 rounded-2xl bg-neutral-100/70 border-0">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400 block mb-1">
                    Files in Package
                  </span>
                  <span className="text-[12px] font-medium text-neutral-800">
                    {skillData?.files?.length || 1} file(s)
                  </span>
                </div>
                <div className="p-3.5 rounded-2xl bg-neutral-100/70 border-0">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400 block mb-1">
                    Scope
                  </span>
                  <span className="text-[12px] font-medium text-neutral-800 capitalize">
                    {isBuiltinSkill(skillData) ? "Built-in" : skillData?.scope || "Personal"}
                  </span>
                </div>
              </div>

              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 block mb-2">
                  What this skill does
                </span>
                <p className="text-[13px] text-neutral-800 leading-relaxed bg-neutral-100/70 p-5 rounded-2xl border-0">
                  {formatSkillDescription(skillData?.description || "")}
                </p>
              </div>

              {/* Tools & Capabilities */}
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 block mb-2">
                  Tools & Capabilities
                </span>
                {skillData?.toolsRequired && skillData.toolsRequired.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {skillData.toolsRequired.map((t: string) => (
                      <span
                        key={t}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-neutral-100 text-neutral-800 text-[11px] font-mono font-medium border-0"
                      >
                        <Wrench size={12} className="text-neutral-500" />
                        {t}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-neutral-500">
                    Instructions only — no external tools required
                  </p>
                )}
              </div>

              {/* Categories */}
              {skillData?.categories && skillData.categories.length > 0 && (
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 block mb-2">
                    Categories
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {skillData.categories.map((c: string) => (
                      <span
                        key={c}
                        className="px-3 py-0.5 rounded-full bg-neutral-100 text-neutral-700 text-[11px] font-medium border-0"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Changelog */}
              {skillData?.changelog && (
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 block mb-2">
                    Changelog
                  </span>
                  <p className="text-[12px] text-neutral-600 leading-relaxed bg-neutral-100/70 p-4 rounded-2xl border-0">
                    {skillData.changelog}
                  </p>
                </div>
              )}
            </div>
          ) : activeTab === "contents" ? (
            /* 2-Column Split File Tree and Code Viewer */
            <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden border-t border-neutral-100">
              {/* File list sidebar */}
              <div className="w-full md:w-64 border-b md:border-b-0 md:border-r border-neutral-100 bg-neutral-50/70 p-3 space-y-1 overflow-y-auto shrink-0">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                  Files ({skillData?.files?.length || 0})
                </div>
                {skillData?.files?.map((file) => {
                  const isSelected = selectedFilePath === file.relativePath;
                  return (
                    <button
                      key={file.relativePath}
                      type="button"
                      onClick={() => setSelectedFilePath(file.relativePath)}
                      className={`w-full text-left px-3 py-1.5 rounded-xl text-[11px] font-mono flex items-center justify-between gap-2 transition-colors cursor-pointer border-0 ${
                        isSelected
                          ? "bg-white text-neutral-950 font-medium shadow-xs"
                          : "text-neutral-600 hover:bg-neutral-200/60 font-normal"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileCode
                          size={13}
                          className={
                            isSelected ? "text-neutral-900 shrink-0" : "text-neutral-400 shrink-0"
                          }
                        />
                        <span className="truncate">{file.relativePath}</span>
                      </div>
                      {file.sizeBytes && (
                        <span className="text-[10px] shrink-0 text-neutral-400 font-normal">
                          {file.sizeBytes < 1024
                            ? `${file.sizeBytes} B`
                            : `${(file.sizeBytes / 1024).toFixed(1)} KB`}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Code Viewer */}
              <div className="flex-1 min-h-0 flex flex-col bg-neutral-50 text-neutral-800 overflow-hidden">
                <div className="px-4 py-2 bg-neutral-100/70 border-b border-neutral-100 flex items-center justify-between text-neutral-500 text-[11px] shrink-0 font-mono">
                  <div className="flex items-center gap-2">
                    <span className="text-neutral-900 font-medium">{selectedFilePath}</span>
                    {selectedFile?.sizeBytes && (
                      <span className="text-neutral-400 font-normal">
                        ({selectedFile.sizeBytes} bytes)
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyContent}
                    className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white hover:bg-neutral-100 text-neutral-700 hover:text-neutral-950 transition-colors cursor-pointer text-[11px] font-sans font-medium shadow-2xs border-0"
                  >
                    <Copy size={11} className="text-neutral-500" />
                    <span>{copied ? "Copied" : "Copy"}</span>
                  </button>
                </div>
                <div className="flex-1 min-h-0 p-5 overflow-auto leading-relaxed select-text bg-neutral-50">
                  <pre className="whitespace-pre font-mono text-[11px] sm:text-[12px] text-neutral-850 selection:bg-neutral-200">
                    {selectedFile?.content || "(Binary or empty file content)"}
                  </pre>
                  {selectedFile?.isCut && (
                    <p className="mt-4 text-[11px] text-neutral-500">
                      Only the beginning of this file is shown.
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="p-6 sm:p-8 overflow-y-auto space-y-4 flex-1">
              {skillData?.agents && skillData.agents.length > 0 ? (
                <div className="space-y-4">
                  {skillData.agents.map((ag) => (
                    <div
                      key={ag.name}
                      className="p-5 rounded-2xl bg-neutral-100/70 border-0 space-y-3"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-white shadow-xs flex items-center justify-center text-neutral-800 border-0">
                          <Bot size={18} />
                        </div>
                        <div>
                          <h4 className="text-[13px] font-medium text-neutral-900">{ag.name}</h4>
                          <p className="text-[11px] text-neutral-500">{ag.description}</p>
                        </div>
                      </div>

                      {ag.tools && ag.tools.length > 0 && (
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="text-neutral-400 font-medium">Tools:</span>
                          <div className="flex flex-wrap gap-1.5">
                            {ag.tools.map((t: string) => (
                              <span
                                key={t}
                                className="px-2 py-0.5 rounded-full bg-neutral-200/60 text-neutral-700 font-mono text-[10px] border-0"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {ag.systemPrompt && (
                        <div className="rounded-xl overflow-hidden bg-white text-neutral-800 border-0">
                          <div className="px-3 py-1.5 bg-neutral-100/70 text-[10px] font-mono text-neutral-500 font-medium border-0">
                            System Prompt
                          </div>
                          <pre className="p-3.5 text-[11px] font-mono whitespace-pre-wrap max-h-48 overflow-y-auto leading-relaxed select-text text-neutral-800">
                            {ag.systemPrompt}
                          </pre>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-16 text-neutral-400">
                  <Bot size={32} className="mx-auto mb-2.5 text-neutral-300" />
                  <p className="text-[13px] font-medium text-neutral-700">No specialized agents</p>
                  <p className="text-[11px] text-neutral-400 mt-1 max-w-md mx-auto">
                    This skill operates through direct instructions and sandbox scripts, without
                    configuring secondary agent personalities.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {canDecide && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2.5 border-t border-neutral-100 px-6 py-3.5 sm:px-7">
            <p
              role={decisionError ? "alert" : undefined}
              className={`text-[11px] ${decisionError ? "text-red-700" : "text-neutral-500"}`}
            >
              {decisionError ?? (
                <>
                  Only this version (<span className="tabular-nums">{skillData.version}</span>). A
                  change has to be reviewed again.
                </>
              )}
            </p>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={onReject ?? onClose}
                className="h-8 cursor-pointer rounded-full border-0 px-3.5 text-[11px] font-medium text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-950"
              >
                {isSubmission ? "Reject" : "Not now"}
              </button>
              <button
                type="button"
                onClick={() => void handleApprove()}
                disabled={isDeciding}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-neutral-900 px-4 text-[11px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-50"
              >
                {isDeciding && <Loader2 size={12} className="animate-spin" />}
                {isSubmission ? "Approve" : "Trust this skill"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
