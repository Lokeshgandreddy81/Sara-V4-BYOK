import React, { useState, useEffect, useRef } from "react";
import {
  ArrowLeft,
  MoreHorizontal,
  Smile,
  SmilePlus,
  MessageSquare,
  Image as ImageIcon,
  Clock,
  CalendarPlus,
  CheckCheck,
  Link2,
  CircleUser,
  SquarePen,
  Trash2,
  ChevronRight,
  ChevronDown,
  X,
  Send,
  Loader2,
  RotateCcw,
  LockKeyhole,
  Globe2,
  Check,
} from "lucide-react";
import type { FeedbackCategory, FeedbackItem, FeedbackStatus } from "@charan-interiors/contracts";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import {
  fetchFeedbackList,
  submitFeedbackApi,
  addFeedbackCommentApi,
  toggleFeedbackLikeApi,
  updateFeedbackStatusApi,
  deleteFeedbackApi,
} from "../services/feedbackApi";

interface FeedbackScreenProps {
  onBack: () => void;
}

const CATEGORIES: Array<{
  id: FeedbackCategory;
  label: string;
  emoji: string;
}> = [
  { id: "idea", label: "Idea", emoji: "💡" },
  { id: "bug", label: "Bug", emoji: "🐛" },
  { id: "speed", label: "Speed", emoji: "⚡" },
  { id: "general", label: "General", emoji: "💬" },
];

const QUICK_EMOJIS = ["👍", "❤️", "🚀", "💡", "🔥", "👀", "🙌"];

export const FeedbackScreen: React.FC<FeedbackScreenProps> = ({ onBack }) => {
  const { user } = useChatAuth();

  // Active user identity
  const userDisplayName = user?.displayName || (user?.email ? user.email.split("@")[0] : "You");
  const userInitial = userDisplayName ? userDisplayName.charAt(0).toUpperCase() : "U";
  const [canManageFeedback, setCanManageFeedback] = useState(user?.role === "admin");

  // Data & submissions
  const [feedbacks, setFeedbacks] = useState<FeedbackItem[]>([]);
  const [targetEmail, setTargetEmail] = useState("saraversion4@gmail.com");

  // New feedback composer state
  const [composerText, setComposerText] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<FeedbackCategory>("idea");
  const [selectedVisibility, setSelectedVisibility] = useState<"public" | "private">("private");
  const [isCategoryDropdownOpen, setIsCategoryDropdownOpen] = useState(false);
  const [isVisibilityDropdownOpen, setIsVisibilityDropdownOpen] = useState(false);
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const [composerImage, setComposerImage] = useState<{
    dataUrl: string;
    name: string;
  } | null>(null);
  const [isPosting, setIsPosting] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [composerNotice, setComposerNotice] = useState<string | null>(null);

  const composerFileInputRef = useRef<HTMLInputElement | null>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Thread replies & inputs
  const [replyTextMap, setReplyTextMap] = useState<Record<string, string>>({});
  const [replyImagesMap, setReplyImagesMap] = useState<
    Record<string, { dataUrl: string; name: string } | null>
  >({});
  const [submittingReplyId, setSubmittingReplyId] = useState<string | null>(null);
  const replyInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const replyFileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Linear-style Popover Menu state
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);

  // Editing state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");

  // Load submissions
  useEffect(() => {
    let isMounted = true;
    fetchFeedbackList()
      .then((data) => {
        if (isMounted) {
          if (Array.isArray(data.feedbacks)) {
            setFeedbacks(data.feedbacks);
          }
          setCanManageFeedback(data.canManageFeedback || user?.role === "admin");
          if (data.targetEmail) {
            setTargetEmail(data.targetEmail);
          }
        }
      })
      .catch((err) => console.warn("Failed to load feedback list:", err));
    return () => {
      isMounted = false;
    };
  }, [user?.role, user?.uid]);

  // Close context menus on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest("[data-feedback-menu-container]")) {
        setActiveMenuId(null);
      }
      if (!target?.closest("[data-category-dropdown]")) {
        setIsCategoryDropdownOpen(false);
      }
      if (!target?.closest("[data-visibility-dropdown]")) {
        setIsVisibilityDropdownOpen(false);
      }
      if (!target?.closest("[data-emoji-dropdown]")) {
        setIsEmojiPickerOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, []);

  // Handle composer image pick
  const handleComposerImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => {
        setComposerImage({
          dataUrl: reader.result as string,
          name: file.name,
        });
      };
      reader.readAsDataURL(file);
    }
    e.target.value = "";
  };

  // Handle reply image pick
  const handleReplyImageSelect = (feedbackId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => {
        setReplyImagesMap((prev) => ({
          ...prev,
          [feedbackId]: {
            dataUrl: reader.result as string,
            name: file.name,
          },
        }));
      };
      reader.readAsDataURL(file);
    }
    e.target.value = "";
  };

  // Insert emoji into composer
  const handleInsertEmoji = (emoji: string) => {
    setComposerText((prev) => (prev ? `${prev} ${emoji}` : emoji));
    setIsEmojiPickerOpen(false);
    composerTextareaRef.current?.focus();
  };

  // Submit new feedback note
  const handlePostFeedback = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = composerText.trim();
    if (text.length < 3 && !composerImage) {
      setComposerError("Please enter your feedback or note.");
      return;
    }

    setComposerError(null);
    setComposerNotice(null);
    setIsPosting(true);

    try {
      const firstLine = text.split("\n")[0]?.trim() || "Feedback note";
      const title = firstLine.length > 80 ? firstLine.slice(0, 80) + "..." : firstLine;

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
      if (result.targetEmail) {
        setTargetEmail(result.targetEmail);
      }
      setComposerNotice(
        result.notification.accepted
          ? "Feedback saved; the notification provider accepted the email request."
          : result.notification.method === "not_configured"
            ? "Feedback saved, but email notifications are not configured yet."
            : "Feedback saved, but the email notification could not be sent. Check the provider configuration."
      );
      setComposerText("");
      setComposerImage(null);
      setSelectedVisibility("private");
    } catch (err) {
      setComposerError(
        err instanceof Error ? err.message : "Failed to post feedback. Please try again."
      );
    } finally {
      setIsPosting(false);
    }
  };

  // Submit reply to a thread
  const handleAddReply = async (feedbackId: string) => {
    const text = replyTextMap[feedbackId]?.trim() || "";
    const attachedImg = replyImagesMap[feedbackId];
    if (!text && !attachedImg) return;

    setSubmittingReplyId(feedbackId);
    try {
      const content = text || (attachedImg ? `Attached image: ${attachedImg.name}` : "");
      const comment = await addFeedbackCommentApi(
        feedbackId,
        content,
        userDisplayName,
        user?.email || undefined
      );
      setFeedbacks((prev) =>
        prev.map((f) =>
          f.id === feedbackId ? { ...f, comments: [...(f.comments || []), comment] } : f
        )
      );
      setReplyTextMap((prev) => ({ ...prev, [feedbackId]: "" }));
      setReplyImagesMap((prev) => ({ ...prev, [feedbackId]: null }));
    } catch (err) {
      console.warn("Failed to post reply:", err);
    } finally {
      setSubmittingReplyId(null);
    }
  };

  // Toggle thumbs up reaction
  const handleToggleLike = async (feedbackId: string) => {
    try {
      const newCount = await toggleFeedbackLikeApi(feedbackId);
      setFeedbacks((prev) =>
        prev.map((f) => (f.id === feedbackId ? { ...f, likesCount: newCount } : f))
      );
    } catch (err) {
      console.warn("Failed to like feedback:", err);
      // Optimistic update for local/offline fallback
      setFeedbacks((prev) =>
        prev.map((f) => (f.id === feedbackId ? { ...f, likesCount: f.likesCount + 1 } : f))
      );
    }
  };

  // Toggle resolve status
  const handleToggleStatus = async (id: string, currentStatus: FeedbackStatus) => {
    const nextStatus: FeedbackStatus =
      currentStatus === "resolved" ? "under_discussion" : "resolved";
    try {
      await updateFeedbackStatusApi(id, nextStatus);
      setFeedbacks((prev) => prev.map((f) => (f.id === id ? { ...f, status: nextStatus } : f)));
      setActiveMenuId(null);
    } catch (err) {
      console.warn("Failed to update status:", err);
      // Optimistic local update
      setFeedbacks((prev) => prev.map((f) => (f.id === id ? { ...f, status: nextStatus } : f)));
      setActiveMenuId(null);
    }
  };

  // Copy identifier
  const handleCopyIdentifier = (id: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(id).catch(() => {});
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    }
    setActiveMenuId(null);
  };

  // Get link
  const handleGetLink = (id: string) => {
    if (typeof window !== "undefined" && typeof navigator !== "undefined" && navigator.clipboard) {
      const link = `${window.location.origin}${window.location.pathname}?feedback=${id}`;
      navigator.clipboard.writeText(link).catch(() => {});
      setCopiedLinkId(id);
      setTimeout(() => setCopiedLinkId(null), 2000);
    }
    setActiveMenuId(null);
  };

  // Focus reply input
  const handleFocusReply = (id: string) => {
    setActiveMenuId(null);
    setTimeout(() => {
      replyInputRefs.current[id]?.focus();
    }, 50);
  };

  // Delete feedback
  const handleDeleteFeedback = async (feedbackId: string) => {
    try {
      await deleteFeedbackApi(feedbackId);
      setFeedbacks((prev) => prev.filter((f) => f.id !== feedbackId));
      setActiveMenuId(null);
    } catch (err) {
      console.warn("Failed to delete feedback:", err);
      setFeedbacks((prev) => prev.filter((f) => f.id !== feedbackId));
      setActiveMenuId(null);
    }
  };

  const formatRelativeTime = (timestamp: number) => {
    const diffSeconds = Math.floor((Date.now() - timestamp) / 1000);
    if (diffSeconds < 60) return "Just now";
    const diffMinutes = Math.floor(diffSeconds / 60);
    if (diffMinutes < 60) return `${diffMinutes}m ago`;
    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return `${diffDays}d ago`;
    return new Date(timestamp).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  };

  const activeCategory = CATEGORIES.find((c) => c.id === selectedCategory) || CATEGORIES[0];

  return (
    <main className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-white text-neutral-900 select-text">
      {/* Top Navigation Bar: Green pill removed */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-neutral-100/70 bg-white px-4 sm:px-6">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 border-0 cursor-pointer"
        >
          <ArrowLeft size={15} strokeWidth={1.8} aria-hidden="true" />
          Back to chat
        </button>

        <div className="flex items-center text-[11.5px] text-neutral-500">
          <span className="font-mono text-neutral-500">{targetEmail}</span>
        </div>
      </header>

      {/* Main Stream Container */}
      <div
        className={`mx-auto grid w-full ${feedbacks.length === 0 ? "max-w-3xl grid-cols-1 content-center" : "max-w-7xl grid-cols-1 lg:grid-cols-[minmax(18rem,23rem)_minmax(0,1fr)]"} gap-5 px-4 py-5 sm:px-6 sm:py-6 lg:gap-8 xl:px-10`}
      >
        {/* Top Minimalist Composer Card */}
        <form
          onSubmit={handlePostFeedback}
          className={`mb-5 bg-transparent p-0 ${feedbacks.length > 0 ? "lg:sticky lg:top-5 lg:row-start-1 lg:mb-0 lg:self-start" : "w-full"}`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-neutral-200 text-[10px] font-medium text-neutral-700">
                {userInitial}
              </span>
              <span className="text-[12px] font-medium text-neutral-800">{userDisplayName}</span>
            </div>

            {/* Category Dropdown Picker */}
            <div className="relative" data-category-dropdown>
              <button
                type="button"
                onClick={() => setIsCategoryDropdownOpen((prev) => !prev)}
                className="inline-flex h-6 items-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-[11px] font-medium text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900 cursor-pointer"
                aria-label="Select feedback category"
                aria-haspopup="true"
                aria-expanded={isCategoryDropdownOpen}
              >
                <span>{activeCategory.emoji}</span>
                <span>{activeCategory.label}</span>
                <ChevronDown size={11} className="text-neutral-400 ml-0.5" />
              </button>

              {isCategoryDropdownOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full mt-1.5 z-50 w-36 overflow-hidden rounded-[10px] border-0 bg-[var(--surface-base,#ffffff)] p-1 space-y-0.5 text-[12px] text-[var(--text-weak,#5c5c5c)] shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_6px_20px_rgba(0,0,0,0.10)] animate-in fade-in zoom-in-95 duration-100"
                >
                  {CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setSelectedCategory(cat.id);
                        setIsCategoryDropdownOpen(false);
                      }}
                      className={`flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-left transition border-0 cursor-pointer ${
                        selectedCategory === cat.id
                          ? "bg-[var(--surface-inset,#f2f2f2)] font-medium text-[var(--text-strong,#161616)]"
                          : "text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                      }`}
                    >
                      <span>{cat.emoji}</span>
                      <span>{cat.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="mt-3" data-visibility-dropdown>
            <span className="mb-1 block text-[10px] font-medium text-neutral-500">Visibility</span>
            <div className="relative">
              <button
                id="feedback-visibility"
                type="button"
                onClick={() => setIsVisibilityDropdownOpen((open) => !open)}
                className="flex w-full items-center gap-2 rounded-lg border-0 bg-neutral-50/70 px-2 py-1.5 text-left transition hover:bg-neutral-100/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-300/70"
                aria-label="Choose who can see this feedback"
                aria-haspopup="menu"
                aria-expanded={isVisibilityDropdownOpen}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
                    selectedVisibility === "private"
                      ? "bg-amber-50 text-amber-700"
                      : "bg-sky-50 text-sky-700"
                  }`}
                >
                  {selectedVisibility === "private" ? (
                    <LockKeyhole size={13} />
                  ) : (
                    <Globe2 size={13} />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-medium text-neutral-700">
                    {selectedVisibility === "private" ? "Private" : "Public"}
                  </span>
                  <span className="block text-[10px] leading-snug text-neutral-500">
                    {selectedVisibility === "private"
                      ? "Only you and the Sara team can see this"
                      : "Visible to everyone on the feedback board"}
                  </span>
                </span>
                <ChevronDown
                  size={13}
                  className={`shrink-0 text-neutral-400 transition-transform ${
                    isVisibilityDropdownOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {isVisibilityDropdownOpen && (
                <div
                  role="menu"
                  aria-labelledby="feedback-visibility"
                  className="absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-[10px] border-0 bg-[var(--surface-base,#ffffff)] p-1 space-y-0.5 shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_6px_20px_rgba(0,0,0,0.10)] animate-in fade-in zoom-in-95 duration-100"
                >
                  {(
                    [
                      {
                        value: "private",
                        label: "Private",
                        description: "Only you and the Sara team",
                        Icon: LockKeyhole,
                      },
                      {
                        value: "public",
                        label: "Public",
                        description: "Everyone can view and discuss it",
                        Icon: Globe2,
                      },
                    ] as const
                  ).map(({ value, label, description, Icon }) => (
                    <button
                      key={value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selectedVisibility === value}
                      onClick={() => {
                        setSelectedVisibility(value);
                        setIsVisibilityDropdownOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition ${
                        selectedVisibility === value ? "bg-neutral-50" : "hover:bg-neutral-50"
                      }`}
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-neutral-50 text-neutral-500">
                        <Icon size={14} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[11px] font-medium text-neutral-800">
                          {label}
                        </span>
                        <span className="block text-[10px] leading-snug text-neutral-500">
                          {description}
                        </span>
                      </span>
                      {selectedVisibility === value && (
                        <Check size={15} className="shrink-0 text-emerald-700" />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <textarea
            ref={composerTextareaRef}
            value={composerText}
            onChange={(e) => setComposerText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void handlePostFeedback();
              }
            }}
            placeholder="Write a thought, bug, or idea..."
            rows={2}
            className="mt-2 w-full resize-none rounded-lg border-0 bg-neutral-100/70 px-3 py-2.5 text-[12px] leading-relaxed text-neutral-800 placeholder:text-neutral-600 transition-colors focus:bg-neutral-100 focus:outline-none focus:ring-0"
          />

          {/* Attached image preview in composer */}
          {composerImage && (
            <div className="mt-2 flex items-center gap-2.5 rounded-xl border border-neutral-200/90 bg-neutral-50/70 p-2 w-fit">
              <img
                src={composerImage.dataUrl}
                alt={composerImage.name}
                className="h-10 w-10 rounded-lg object-cover border border-black/5"
              />
              <div className="min-w-0 max-w-[200px]">
                <p className="truncate text-[12px] font-medium text-neutral-800">
                  {composerImage.name}
                </p>
                <span className="text-[10.5px] text-neutral-400">Image attached</span>
              </div>
              <button
                type="button"
                onClick={() => setComposerImage(null)}
                aria-label="Remove image"
                className="ml-1 flex h-5 w-5 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-200 hover:text-neutral-800 border-0 cursor-pointer"
              >
                <X size={12} />
              </button>
            </div>
          )}

          {composerError && <p className="mt-1 text-[11.5px] text-rose-600">{composerError}</p>}
          {composerNotice && (
            <p
              role="status"
              className={`mt-1 text-[11.5px] ${composerNotice.includes("accepted") ? "text-emerald-700" : "text-amber-700"}`}
            >
              {composerNotice}
            </p>
          )}

          <div className="mt-2 flex items-center justify-between pt-1.5">
            <div className="flex items-center gap-2 text-neutral-400">
              {/* Hidden file input for photo upload */}
              <input
                ref={composerFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleComposerImageSelect}
              />
              {/* Photo icon triggers file upload */}
              <button
                type="button"
                onClick={() => composerFileInputRef.current?.click()}
                title="Attach photo/image"
                aria-label="Attach photo/image"
                className={`inline-flex h-6 w-6 items-center justify-center rounded transition border-0 cursor-pointer ${
                  composerImage
                    ? "bg-neutral-200 text-neutral-900"
                    : "text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100"
                }`}
              >
                <ImageIcon size={14} />
              </button>

              {/* Emoji smile picker dropdown */}
              <div className="relative" data-emoji-dropdown>
                <button
                  type="button"
                  onClick={() => setIsEmojiPickerOpen((prev) => !prev)}
                  title="Insert emoji"
                  aria-label="Insert emoji"
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 transition border-0 cursor-pointer"
                >
                  <Smile size={14} />
                </button>

                {isEmojiPickerOpen && (
                  <div className="absolute left-0 top-full mt-1.5 z-50 flex items-center gap-1 rounded-[10px] border-0 bg-[var(--surface-base,#ffffff)] p-1 shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_6px_20px_rgba(0,0,0,0.10)] animate-in fade-in zoom-in-95 duration-100">
                    {QUICK_EMOJIS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => handleInsertEmoji(em)}
                        className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[14px] hover:bg-[var(--surface-inset,#f2f2f2)] border-0 cursor-pointer"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={isPosting || (!composerText.trim() && !composerImage)}
              className="inline-flex h-7 items-center justify-center gap-1.5 rounded-md bg-neutral-900 px-2.5 text-[11px] font-medium text-white transition hover:bg-black disabled:opacity-40 border-0 cursor-pointer"
            >
              {isPosting ? <Loader2 size={12} className="animate-spin" /> : "Post"}
            </button>
          </div>
        </form>

        {/* Feed of Linear-Style Thread Cards */}
        <div className="space-y-4 lg:col-start-2 lg:row-start-1">
          {feedbacks.length === 0 ? (
            <div className="w-full rounded-xl px-1 py-3 text-center">
              <p className="text-base font-medium text-neutral-700">No feedback threads yet</p>
              <p className="mt-1.5 text-sm text-neutral-500">
                Post above to start a discussion or send a note to the Sara team.
              </p>
            </div>
          ) : (
            feedbacks.map((item) => {
              const authorName =
                item.userName || (item.userEmail ? item.userEmail.split("@")[0] : "user");
              const authorInitial = authorName.charAt(0).toUpperCase() || "U";
              const isMenuOpen = activeMenuId === item.id;
              const hasReplies = item.comments && item.comments.length > 0;
              const attachedImage =
                (item.metadata?.imageUrl as string | undefined) ||
                (typeof item.metadata?.image === "string" ? item.metadata.image : undefined);

              return (
                <div
                  key={item.id}
                  className="border-0 border-b border-neutral-100 bg-transparent pb-3"
                >
                  {/* Top Header & Content Area */}
                  <div className="p-4 sm:p-5">
                    {/* Header Row (Matching Screenshot 1) */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#3d332a] text-[11px] font-medium text-white">
                          {authorInitial}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] font-medium text-neutral-900">
                            {authorName}
                          </span>
                          <span className="text-[12px] text-neutral-400 tabular-nums">
                            {formatRelativeTime(item.createdAt)}
                          </span>
                          {item.category && item.category !== "general" && (
                            <span className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-[10.5px] font-medium text-neutral-600 capitalize">
                              {item.category}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 rounded-md bg-neutral-100 px-1.5 py-0.5 text-[10.5px] font-medium text-neutral-600">
                            {item.visibility === "private" ? (
                              <LockKeyhole size={10} />
                            ) : (
                              <Globe2 size={10} />
                            )}
                            {item.visibility === "private" ? "Private" : "Public"}
                          </span>
                        </div>
                      </div>

                      {/* Top Right Action Icons (Matching Screenshot 1) */}
                      <div className="flex items-center gap-1 text-neutral-400">
                        <button
                          type="button"
                          onClick={() => handleToggleLike(item.id)}
                          title="React"
                          aria-label="React"
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 transition border-0 cursor-pointer"
                        >
                          <SmilePlus size={15} />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleFocusReply(item.id)}
                          title="Reply"
                          aria-label="Reply"
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 transition border-0 cursor-pointer"
                        >
                          <MessageSquare size={14} />
                        </button>

                        {/* Three dots button with Popover Context Menu */}
                        <div className="relative" data-feedback-menu-container>
                          <button
                            type="button"
                            onClick={() =>
                              setActiveMenuId((curr) => (curr === item.id ? null : item.id))
                            }
                            aria-label="Thread options"
                            aria-haspopup="true"
                            aria-expanded={isMenuOpen}
                            className={`flex h-7 w-7 items-center justify-center rounded-lg transition border-0 cursor-pointer ${
                              isMenuOpen
                                ? "bg-neutral-200 text-neutral-900"
                                : "bg-neutral-100/90 text-neutral-600 hover:bg-neutral-200/80"
                            }`}
                          >
                            <MoreHorizontal size={15} />
                          </button>

                          {/* Context Menu */}
                          {isMenuOpen && (
                            <div
                              role="menu"
                              className="absolute right-0 top-full mt-1.5 z-50 w-52 overflow-hidden rounded-[10px] border-0 bg-[var(--surface-base,#ffffff)] p-1 space-y-0.5 text-[12px] text-[var(--text-weak,#5c5c5c)] shadow-[0_0_0_0.5px_rgba(0,0,0,0.12),0_6px_20px_rgba(0,0,0,0.10)] animate-in fade-in zoom-in-95 duration-100"
                            >
                              {/* 1. Update on > */}
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => handleFocusReply(item.id)}
                                className="flex w-full items-center justify-between rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] transition hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] border-0 cursor-pointer"
                              >
                                <div className="flex items-center gap-2.5">
                                  <Clock size={14} className="text-[var(--text-muted,#808080)]" />
                                  <span>Update on</span>
                                </div>
                                <ChevronRight
                                  size={13}
                                  className="text-[var(--text-muted,#808080)]"
                                />
                              </button>

                              {/* 2. Post an update... */}
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => handleFocusReply(item.id)}
                                className="flex w-full items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] transition hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] border-0 cursor-pointer"
                              >
                                <CalendarPlus
                                  size={14}
                                  className="text-[var(--text-muted,#808080)]"
                                />
                                <span>Post an update...</span>
                              </button>

                              {/* 3. Resolve comment */}
                              {canManageFeedback && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => handleToggleStatus(item.id, item.status)}
                                  className="flex w-full items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] transition hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] border-0 cursor-pointer"
                                >
                                  {item.status === "resolved" ? (
                                    <>
                                      <RotateCcw size={14} className="text-amber-500" />
                                      <span>Reopen discussion</span>
                                    </>
                                  ) : (
                                    <>
                                      <CheckCheck
                                        size={14}
                                        className="text-[var(--text-muted,#808080)]"
                                      />
                                      <span>Resolve comment</span>
                                    </>
                                  )}
                                </button>
                              )}

                              {/* 4. Get link */}
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => handleGetLink(item.id)}
                                className="flex w-full items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] transition hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] border-0 cursor-pointer"
                              >
                                <Link2 size={14} className="text-[var(--text-muted,#808080)]" />
                                <span>
                                  {copiedLinkId === item.id ? "Link copied!" : "Get link"}
                                </span>
                              </button>

                              {/* 5. Copy identifier */}
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => handleCopyIdentifier(item.id)}
                                className="flex w-full items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] transition hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] border-0 cursor-pointer"
                              >
                                <CircleUser
                                  size={14}
                                  className="text-[var(--text-muted,#808080)]"
                                />
                                <span>{copiedId === item.id ? "Copied!" : "Copy identifier"}</span>
                              </button>

                              <div className="my-1 border-t border-[var(--border-weak,rgba(0,0,0,0.08))]" />

                              {/* 6. Edit reply */}
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setActiveMenuId(null);
                                  setEditingId(item.id);
                                  setEditText(item.message);
                                }}
                                className="flex w-full items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] transition hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] border-0 cursor-pointer"
                              >
                                <SquarePen size={14} className="text-[var(--text-muted,#808080)]" />
                                <span>Edit reply</span>
                              </button>

                              {/* 7. Delete */}
                              {(canManageFeedback || item.userId === user?.uid) && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => handleDeleteFeedback(item.id)}
                                  className="flex w-full items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left text-[var(--text-weak,#5c5c5c)] transition hover:bg-[var(--surface-raised,#fafafa)] hover:text-rose-600 border-0 cursor-pointer"
                                >
                                  <Trash2 size={14} className="text-[var(--text-muted,#808080)]" />
                                  <span>Delete</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Content (indented under name) */}
                    <div className="mt-2.5 pl-8.5">
                      {editingId === item.id ? (
                        <div className="space-y-2">
                          <textarea
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            rows={3}
                            className="w-full rounded-xl border border-neutral-200 p-2.5 text-[16px] md:text-[13px] text-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setFeedbacks((prev) =>
                                  prev.map((f) =>
                                    f.id === item.id ? { ...f, message: editText } : f
                                  )
                                );
                                setEditingId(null);
                              }}
                              className="rounded-lg bg-neutral-900 px-3 py-1 text-[12px] font-medium text-white border-0 cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded-lg px-2.5 py-1 text-[12px] text-neutral-500 hover:text-neutral-800 border-0 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div>
                          <p className="text-[13px] leading-relaxed text-neutral-900 whitespace-pre-wrap">
                            {item.message}
                          </p>
                          {attachedImage && (
                            <div className="mt-2.5">
                              <img
                                src={attachedImage}
                                alt="Attached"
                                className="max-h-64 max-w-full rounded-xl border border-neutral-200/80 object-contain shadow-xs"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {/* Reactions Row (Matching Screenshot 1) */}
                      <div className="mt-3 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleLike(item.id)}
                          aria-label="Add reaction"
                          className="flex h-6 w-6 items-center justify-center rounded-md text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 transition border-0 cursor-pointer"
                        >
                          <SmilePlus size={14} />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleLike(item.id)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-black/[0.04] bg-neutral-100/90 px-2 py-0.5 text-[12px] font-medium text-neutral-800 transition hover:bg-neutral-200/70 cursor-pointer"
                        >
                          <span>👍</span>
                          <span>{item.likesCount > 0 ? item.likesCount : 1}</span>
                        </button>

                        {item.status === "resolved" ? (
                          <span className="ml-2 rounded-md bg-emerald-50 border border-emerald-200/60 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                            Resolved
                          </span>
                        ) : (
                          <span className="ml-2 rounded-md bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-500">
                            needs discussion
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Comments / Discussion Thread Replies */}
                  {hasReplies && (
                    <div className="border-t border-neutral-100 bg-neutral-50/20 px-4 py-3 pl-12.5 space-y-2.5">
                      {item.comments.map((comment) => (
                        <div key={comment.id} className="text-[12.5px]">
                          <div className="flex items-center gap-2 text-neutral-500 mb-0.5">
                            <span className="font-medium text-neutral-900">
                              {comment.authorName}
                            </span>
                            <span className="text-[11px] text-neutral-400 tabular-nums">
                              {formatRelativeTime(comment.createdAt)}
                            </span>
                          </div>
                          <p className="text-neutral-800 leading-relaxed">{comment.content}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Inline Reply Bar (Matching Screenshot 1 bottom area) */}
                  <div className="border-t border-neutral-100 p-3 sm:px-4 sm:py-3">
                    <input
                      ref={(el) => {
                        replyInputRefs.current[item.id] = el;
                      }}
                      type="text"
                      value={replyTextMap[item.id] || ""}
                      onChange={(e) =>
                        setReplyTextMap((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void handleAddReply(item.id);
                        }
                      }}
                      placeholder="Write a reply..."
                      className="w-full border-0 bg-transparent p-0 text-[13px] text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-0"
                    />

                    {replyImagesMap[item.id] && (
                      <div className="mt-2 flex items-center gap-2 rounded-lg border border-neutral-200 bg-neutral-50 p-1.5 w-fit">
                        <img
                          src={replyImagesMap[item.id]?.dataUrl}
                          alt="Reply attachment"
                          className="h-8 w-8 rounded object-cover"
                        />
                        <span className="text-[11px] text-neutral-600 truncate max-w-[140px]">
                          {replyImagesMap[item.id]?.name}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setReplyImagesMap((prev) => ({ ...prev, [item.id]: null }))
                          }
                          className="text-neutral-400 hover:text-neutral-700 border-0 cursor-pointer"
                        >
                          <X size={11} />
                        </button>
                      </div>
                    )}

                    <div className="mt-2.5 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-neutral-400">
                        {/* Hidden file input for reply image */}
                        <input
                          ref={(el) => {
                            replyFileInputRefs.current[item.id] = el;
                          }}
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => handleReplyImageSelect(item.id, e)}
                        />
                        <button
                          type="button"
                          onClick={() => replyFileInputRefs.current[item.id]?.click()}
                          title="Attach image"
                          aria-label="Attach image"
                          className="inline-flex h-6 w-6 items-center justify-center rounded text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 transition border-0 cursor-pointer"
                        >
                          <ImageIcon size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReplyTextMap((prev) => ({
                              ...prev,
                              [item.id]: (prev[item.id] || "") + " 👍",
                            }));
                            replyInputRefs.current[item.id]?.focus();
                          }}
                          title="Thumbs up"
                          aria-label="Thumbs up"
                          className="inline-flex h-6 w-6 items-center justify-center rounded text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 transition border-0 cursor-pointer"
                        >
                          <Smile size={14} />
                        </button>
                      </div>

                      {(replyTextMap[item.id]?.trim() || replyImagesMap[item.id]) && (
                        <button
                          type="button"
                          onClick={() => void handleAddReply(item.id)}
                          disabled={submittingReplyId === item.id}
                          className="inline-flex h-6 items-center justify-center rounded-md bg-neutral-900 px-2.5 text-[11.5px] font-medium text-white hover:bg-black border-0 cursor-pointer"
                        >
                          {submittingReplyId === item.id ? (
                            <Loader2 size={11} className="animate-spin" />
                          ) : (
                            <Send size={11} />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </main>
  );
};
