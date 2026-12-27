import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  Globe2,
  Image as ImageIcon,
  Link2,
  Loader2,
  LockKeyhole,
  MessageSquare,
  MoreHorizontal,
  RotateCcw,
  Send,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react";
import type { FeedbackCategory, FeedbackItem, FeedbackStatus } from "@charan-interiors/contracts";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import {
  addFeedbackCommentApi,
  deleteFeedbackApi,
  fetchFeedbackList,
  submitFeedbackApi,
  toggleFeedbackLikeApi,
  updateFeedbackStatusApi,
} from "../services/feedbackApi";

interface FeedbackScreenProps {
  onBack: () => void;
}

const CATEGORIES: ReadonlyArray<{ id: FeedbackCategory; label: string }> = [
  { id: "idea", label: "Idea" },
  { id: "bug", label: "Bug" },
  { id: "speed", label: "Speed" },
  { id: "general", label: "General" },
];

export const FeedbackScreen: React.FC<FeedbackScreenProps> = ({ onBack }) => {
  const { user } = useChatAuth();
  const userDisplayName = user?.displayName || (user?.email ? user.email.split("@")[0] : "You");
  const [canManageFeedback, setCanManageFeedback] = useState(user?.role === "admin");

  const [feedbacks, setFeedbacks] = useState<FeedbackItem[]>([]);
  const [targetEmail, setTargetEmail] = useState("saraversion4@gmail.com");

  const [composerText, setComposerText] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<FeedbackCategory>("idea");
  const [selectedVisibility, setSelectedVisibility] = useState<"public" | "private">("private");
  const [composerImage, setComposerImage] = useState<{ dataUrl: string; name: string } | null>(
    null
  );
  const [isPosting, setIsPosting] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [composerNotice, setComposerNotice] = useState<string | null>(null);

  const composerFileInputRef = useRef<HTMLInputElement | null>(null);
  const [openThreadId, setOpenThreadId] = useState<string | null>(null);
  const [replyTextMap, setReplyTextMap] = useState<Record<string, string>>({});
  const [submittingReplyId, setSubmittingReplyId] = useState<string | null>(null);
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    fetchFeedbackList()
      .then((data) => {
        if (!isMounted) return;
        if (Array.isArray(data.feedbacks)) setFeedbacks(data.feedbacks);
        setCanManageFeedback(data.canManageFeedback || user?.role === "admin");
        if (data.targetEmail) setTargetEmail(data.targetEmail);
      })
      .catch((err) => console.warn("Failed to load feedback list:", err));
    return () => {
      isMounted = false;
    };
  }, [user?.role, user?.uid]);

  useEffect(() => {
    if (!activeMenuId) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest("[data-feedback-menu-container]")) setActiveMenuId(null);
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [activeMenuId]);

  const handleComposerImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => {
        setComposerImage({ dataUrl: reader.result as string, name: file.name });
      };
      reader.readAsDataURL(file);
    }
    e.target.value = "";
  };

  const handlePostFeedback = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = composerText.trim();
    if (text.length < 3 && !composerImage) {
      setComposerError("Please enter your feedback.");
      return;
    }

    setComposerError(null);
    setComposerNotice(null);
    setIsPosting(true);
    try {
      const firstLine = text.split("\n")[0]?.trim() || "Feedback note";
      const title = firstLine.length > 80 ? `${firstLine.slice(0, 80)}...` : firstLine;

      const result = await submitFeedbackApi({
        title,
        message: text || "Uploaded screenshot",
        category: selectedCategory,
        visibility: selectedVisibility,
        userName: userDisplayName,
        userEmail: user?.email || undefined,
        metadata: composerImage
          ? { imageUrl: composerImage.dataUrl, imageName: composerImage.name }
          : {},
      });

      setFeedbacks((prev) => [result.feedback, ...prev.filter((f) => f.id !== result.feedback.id)]);
      if (result.targetEmail) setTargetEmail(result.targetEmail);
      setComposerNotice(
        result.notification.accepted ? "Sent." : "Saved."
      );
      setComposerText("");
      setComposerImage(null);
      setSelectedVisibility("private");
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : "Failed to send feedback.");
    } finally {
      setIsPosting(false);
    }
  };

  const handleAddReply = async (feedbackId: string) => {
    const text = replyTextMap[feedbackId]?.trim() || "";
    if (!text) return;
    setSubmittingReplyId(feedbackId);
    try {
      const comment = await addFeedbackCommentApi(
        feedbackId,
        text,
        userDisplayName,
        user?.email || undefined
      );
      setFeedbacks((prev) =>
        prev.map((f) =>
          f.id === feedbackId ? { ...f, comments: [...(f.comments || []), comment] } : f
        )
      );
      setReplyTextMap((prev) => ({ ...prev, [feedbackId]: "" }));
    } catch (err) {
      console.warn("Failed to post reply:", err);
    } finally {
      setSubmittingReplyId(null);
    }
  };

  const handleToggleLike = async (feedbackId: string) => {
    try {
      const newCount = await toggleFeedbackLikeApi(feedbackId);
      setFeedbacks((prev) =>
        prev.map((f) => (f.id === feedbackId ? { ...f, likesCount: newCount } : f))
      );
    } catch {
      setFeedbacks((prev) =>
        prev.map((f) => (f.id === feedbackId ? { ...f, likesCount: f.likesCount + 1 } : f))
      );
    }
  };

  const handleToggleStatus = async (id: string, currentStatus: FeedbackStatus) => {
    const nextStatus: FeedbackStatus =
      currentStatus === "resolved" ? "under_discussion" : "resolved";
    try {
      await updateFeedbackStatusApi(id, nextStatus);
    } catch {
      // keep optimistic update
    }
    setFeedbacks((prev) => prev.map((f) => (f.id === id ? { ...f, status: nextStatus } : f)));
    setActiveMenuId(null);
  };

  const handleCopyLink = (id: string) => {
    if (typeof window !== "undefined" && typeof navigator !== "undefined" && navigator.clipboard) {
      const link = `${window.location.origin}${window.location.pathname}?feedback=${id}`;
      navigator.clipboard.writeText(link).catch(() => {});
      setCopiedLinkId(id);
      setTimeout(() => setCopiedLinkId(null), 1800);
    }
    setActiveMenuId(null);
  };

  const handleDeleteFeedback = async (feedbackId: string) => {
    try {
      await deleteFeedbackApi(feedbackId);
    } catch {
      // keep optimistic remove
    }
    setFeedbacks((prev) => prev.filter((f) => f.id !== feedbackId));
    setActiveMenuId(null);
  };

  const formatRelativeTime = (timestamp: number) => {
    const diffSeconds = Math.floor((Date.now() - timestamp) / 1000);
    if (diffSeconds < 60) return "Just now";
    const diffMinutes = Math.floor(diffSeconds / 60);
    if (diffMinutes < 60) return `${diffMinutes}m`;
    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) return `${diffHours}h`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return `${diffDays}d`;
    return new Date(timestamp).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };

  return (
    <main className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-[var(--surface-base)] text-[var(--text-strong)] select-text">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 pt-6 pb-16 sm:px-6 md:pt-8">
        {/* Compact top row */}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-8 -ml-2 items-center gap-1.5 rounded-full border-0 bg-transparent px-2.5 text-[12.5px] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] cursor-pointer"
          >
            <ArrowLeft size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>Back</span>
          </button>
          <span className="text-[11.5px] text-[var(--text-muted)]">{targetEmail}</span>
        </div>

        {/* Heading */}
        <h1 className="m-0 font-serif text-[28px] font-normal tracking-tight text-[var(--text-strong)]">
          Feedback
        </h1>

        {/* Clean integrated Composer Card */}
        <form
          onSubmit={(e) => void handlePostFeedback(e)}
          className="overflow-hidden rounded-2xl border border-[var(--border-weak)] bg-[var(--surface-base)] transition-colors focus-within:border-[var(--text-muted)]"
        >
          <div className="px-4 pt-3.5 pb-1">
            <div className="flex items-center gap-1" role="group" aria-label="Feedback category">
              {CATEGORIES.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`rounded-full border-0 px-3 py-1 text-[11.5px] font-medium transition-colors cursor-pointer ${
                      active
                        ? "bg-[var(--text-strong)] text-[var(--surface-base)]"
                        : "bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            <textarea
              value={composerText}
              onChange={(e) => setComposerText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  void handlePostFeedback();
                }
              }}
              placeholder="Share a bug, idea, or note..."
              aria-label="Feedback message"
              rows={3}
              className="mt-2.5 w-full resize-none border-0 bg-transparent p-0 text-[13.5px] leading-relaxed text-[var(--text-strong)] placeholder:text-[var(--text-muted)] outline-none"
            />

            {composerImage && (
              <div className="mt-2.5 mb-2 flex w-fit items-center gap-2.5 rounded-xl border border-[var(--border-weak)] bg-[var(--surface-raised)] p-1.5 pr-2.5">
                <img
                  src={composerImage.dataUrl}
                  alt={composerImage.name}
                  className="h-9 w-9 rounded-lg object-cover"
                />
                <span className="max-w-[180px] truncate text-[12px] text-[var(--text-strong)]">
                  {composerImage.name}
                </span>
                <button
                  type="button"
                  onClick={() => setComposerImage(null)}
                  aria-label="Remove image"
                  className="flex h-5 w-5 items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted)] hover:text-[var(--text-strong)] cursor-pointer"
                >
                  <X size={12} />
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-[var(--border-weak)] bg-[var(--surface-raised)] px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <input
                ref={composerFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleComposerImageSelect}
              />
              <button
                type="button"
                onClick={() => composerFileInputRef.current?.click()}
                aria-label="Attach screenshot"
                title="Attach screenshot"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] cursor-pointer"
              >
                <ImageIcon size={14} />
              </button>

              <button
                type="button"
                onClick={() =>
                  setSelectedVisibility((v) => (v === "private" ? "public" : "private"))
                }
                aria-label="Toggle visibility"
                className="inline-flex h-7 items-center gap-1.5 rounded-full border-0 bg-[var(--surface-inset)] px-2.5 text-[11.5px] font-medium text-[var(--text-weak)] transition-colors hover:text-[var(--text-strong)] cursor-pointer"
              >
                {selectedVisibility === "private" ? (
                  <LockKeyhole size={11.5} />
                ) : (
                  <Globe2 size={11.5} />
                )}
                <span>{selectedVisibility === "private" ? "Private" : "Public"}</span>
              </button>

              {composerError && (
                <span className="text-[11.5px] text-rose-600">{composerError}</span>
              )}
              {composerNotice && (
                <span role="status" className="text-[11.5px] text-[var(--text-muted)]">
                  {composerNotice}
                </span>
              )}
            </div>

            <button
              type="submit"
              disabled={isPosting || (!composerText.trim() && !composerImage)}
              className="inline-flex h-7 items-center gap-1.5 rounded-full border-0 bg-[var(--text-strong)] px-3.5 text-[11.5px] font-medium text-[var(--surface-base)] transition-opacity hover:opacity-90 disabled:opacity-30 cursor-pointer"
            >
              {isPosting ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <>
                  <span>Send</span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Thread list */}
        <div className="flex flex-col gap-3">
          {feedbacks.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border-weak)] bg-[var(--surface-base)] px-5 py-12 text-center text-[13px] text-[var(--text-muted)]">
              No feedback yet. Share a thought above.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-weak)] overflow-hidden rounded-2xl border border-[var(--border-weak)] bg-[var(--surface-base)]">
              {feedbacks.map((item) => {
                const authorName =
                  item.userName || (item.userEmail ? item.userEmail.split("@")[0] : "User");
                const authorInitial = authorName.charAt(0).toUpperCase() || "U";
                const isMenuOpen = activeMenuId === item.id;
                const replies = item.comments ?? [];
                const showReplies = openThreadId === item.id || replies.length > 0;
                const attachedImage =
                  (item.metadata?.imageUrl as string | undefined) ||
                  (typeof item.metadata?.image === "string" ? item.metadata.image : undefined);

                return (
                  <article key={item.id} className="px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--surface-inset)] text-[11px] font-medium text-[var(--text-strong)]">
                          {authorInitial}
                        </span>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]">
                          <span className="font-medium text-[var(--text-strong)]">
                            {authorName}
                          </span>
                          <span className="tabular-nums text-[var(--text-muted)]">
                            {formatRelativeTime(item.createdAt)}
                          </span>
                          {item.category && item.category !== "general" && (
                            <span className="capitalize text-[var(--text-muted)]">
                              · {item.category}
                            </span>
                          )}
                          {item.visibility === "private" && (
                            <LockKeyhole
                              size={11}
                              className="text-[var(--text-muted)]"
                              aria-label="Private"
                            />
                          )}
                        </div>
                      </div>

                      <div className="relative shrink-0" data-feedback-menu-container>
                        <button
                          type="button"
                          onClick={() => setActiveMenuId((c) => (c === item.id ? null : item.id))}
                          aria-label="Thread options"
                          aria-haspopup="menu"
                          aria-expanded={isMenuOpen}
                          className="flex h-7 w-7 items-center justify-center rounded-full border-0 bg-transparent text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] cursor-pointer"
                        >
                          <MoreHorizontal size={14} />
                        </button>
                        {isMenuOpen && (
                          <div
                            role="menu"
                            className="absolute right-0 top-[calc(100%+4px)] z-50 w-44 rounded-xl border border-[var(--border-weak)] bg-[var(--surface-base)] p-1 shadow-[0_8px_28px_rgba(0,0,0,0.12)]"
                          >
                            {canManageFeedback && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void handleToggleStatus(item.id, item.status)}
                                className="flex h-8 w-full items-center gap-2 rounded-lg border-0 bg-transparent px-2.5 text-left text-[12px] text-[var(--text-weak)] hover:bg-[var(--surface-raised)] hover:text-[var(--text-strong)] cursor-pointer"
                              >
                                {item.status === "resolved" ? (
                                  <>
                                    <RotateCcw size={13} />
                                    <span>Reopen</span>
                                  </>
                                ) : (
                                  <>
                                    <Check size={13} />
                                    <span>Mark resolved</span>
                                  </>
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => handleCopyLink(item.id)}
                              className="flex h-8 w-full items-center gap-2 rounded-lg border-0 bg-transparent px-2.5 text-left text-[12px] text-[var(--text-weak)] hover:bg-[var(--surface-raised)] hover:text-[var(--text-strong)] cursor-pointer"
                            >
                              <Link2 size={13} />
                              <span>{copiedLinkId === item.id ? "Copied" : "Copy link"}</span>
                            </button>
                            {(canManageFeedback || item.userId === user?.uid) && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void handleDeleteFeedback(item.id)}
                                className="flex h-8 w-full items-center gap-2 rounded-lg border-0 bg-transparent px-2.5 text-left text-[12px] text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                              >
                                <Trash2 size={13} />
                                <span>Delete</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-2 pl-8.5">
                      <p className="m-0 text-[13.5px] leading-relaxed text-[var(--text-strong)] whitespace-pre-wrap">
                        {item.message}
                      </p>

                      {attachedImage && (
                        <img
                          src={attachedImage}
                          alt="Attached"
                          className="mt-2.5 max-h-64 max-w-full rounded-xl border border-[var(--border-weak)] object-contain"
                        />
                      )}

                      <div className="mt-3 flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void handleToggleLike(item.id)}
                          aria-label="Upvote"
                          className="inline-flex h-7 items-center gap-1.5 rounded-full border-0 bg-[var(--surface-inset)] px-2.5 text-[11.5px] font-medium tabular-nums text-[var(--text-weak)] transition-colors hover:text-[var(--text-strong)] cursor-pointer"
                        >
                          <ThumbsUp size={11.5} />
                          <span>{item.likesCount}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setOpenThreadId((curr) => (curr === item.id ? null : item.id))
                          }
                          className="inline-flex h-7 items-center gap-1.5 rounded-full border-0 bg-transparent px-2 text-[11.5px] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] cursor-pointer"
                        >
                          <MessageSquare size={12} />
                          <span>{replies.length > 0 ? replies.length : "Reply"}</span>
                        </button>

                        {item.status === "resolved" && (
                          <span className="ml-auto rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                            Resolved
                          </span>
                        )}
                      </div>

                      {showReplies && (
                        <div className="mt-3 space-y-2.5 border-t border-[var(--border-weak)] pt-3">
                          {replies.map((comment) => (
                            <div key={comment.id} className="text-[12.5px]">
                              <div className="flex items-center gap-2 text-[var(--text-muted)]">
                                <span className="font-medium text-[var(--text-strong)]">
                                  {comment.authorName}
                                </span>
                                <span className="text-[11px] tabular-nums">
                                  {formatRelativeTime(comment.createdAt)}
                                </span>
                              </div>
                              <p className="m-0 mt-0.5 leading-relaxed text-[var(--text-weak)]">
                                {comment.content}
                              </p>
                            </div>
                          ))}

                          {openThreadId === item.id && (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                void handleAddReply(item.id);
                              }}
                              className="flex items-center gap-2 pt-1"
                            >
                              <input
                                type="text"
                                autoFocus
                                value={replyTextMap[item.id] || ""}
                                onChange={(e) =>
                                  setReplyTextMap((prev) => ({
                                    ...prev,
                                    [item.id]: e.target.value,
                                  }))
                                }
                                placeholder="Write a reply..."
                                className="h-8 flex-1 rounded-full border border-[var(--border-weak)] bg-[var(--surface-raised)] px-3.5 text-[12.5px] text-[var(--text-strong)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--text-muted)]"
                              />
                              <button
                                type="submit"
                                disabled={
                                  submittingReplyId === item.id || !replyTextMap[item.id]?.trim()
                                }
                                aria-label="Send reply"
                                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-0 bg-[var(--text-strong)] text-[var(--surface-base)] disabled:opacity-30 cursor-pointer"
                              >
                                {submittingReplyId === item.id ? (
                                  <Loader2 size={12} className="animate-spin" />
                                ) : (
                                  <Send size={12} />
                                )}
                              </button>
                            </form>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </main>
  );
};
