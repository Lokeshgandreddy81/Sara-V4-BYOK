import React from "react";
import { BookOpen, MessageSquare } from "lucide-react";

export interface ChatChaptersModeToggleProps {
  activeMode: "chat" | "chapters";
  onSelectMode: (mode: "chat" | "chapters") => void;
  documentTitle?: string;
  className?: string;
}

export const ChatChaptersModeToggle: React.FC<ChatChaptersModeToggleProps> = ({
  activeMode,
  onSelectMode,
  documentTitle,
  className = "",
}) => {
  return (
    <div
      role="tablist"
      aria-label={
        documentTitle ? `Workspace view for ${documentTitle}` : "Switch between Chat and Chapters"
      }
      data-testid="chat-chapters-mode-toggle"
      className={`inline-flex h-7 items-center gap-0.5 rounded-full border-0 bg-[var(--surface-raised)] p-0.5 select-none shrink-0 ${className}`}
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeMode === "chat"}
        data-testid="mode-tab-chat"
        onClick={() => onSelectMode("chat")}
        title="Return to chat thread"
        className={`inline-flex h-6 items-center gap-1.5 rounded-full border-0 px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,var(--border-weak))] ${
          activeMode === "chat"
            ? "bg-[var(--surface-inset)] text-[var(--text-strong)]"
            : "bg-transparent text-[var(--text-muted)] hover:text-[var(--text-strong)]"
        }`}
      >
        <MessageSquare size={11.5} strokeWidth={1.8} aria-hidden="true" />
        <span>Chat</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeMode === "chapters"}
        data-testid="mode-tab-chapters"
        onClick={() => onSelectMode("chapters")}
        title={
          documentTitle
            ? `Open ${documentTitle} in Chapters reader`
            : "Open in Chapters reader"
        }
        className={`inline-flex h-6 items-center gap-1.5 rounded-full border-0 px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,var(--border-weak))] ${
          activeMode === "chapters"
            ? "bg-[var(--surface-inset)] text-[var(--text-strong)]"
            : "bg-transparent text-[var(--text-muted)] hover:text-[var(--text-strong)]"
        }`}
      >
        <BookOpen size={11.5} strokeWidth={1.8} aria-hidden="true" />
        <span>Chapters</span>
      </button>
    </div>
  );
};

export default ChatChaptersModeToggle;
