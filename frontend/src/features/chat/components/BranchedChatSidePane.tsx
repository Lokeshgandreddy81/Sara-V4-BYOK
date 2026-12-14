import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, GitBranch, LoaderCircle, Maximize2, X } from "lucide-react";
import type { ChatConversation } from "./chatTypes";
import { AssistantResponse } from "./AssistantResponse";

export interface BranchedChatSidePaneProps {
  conversations: readonly ChatConversation[];
  activeConversationId: string;
  isThinking: boolean;
  onSelectConversation: (conversationId: string) => void;
  onCloseConversation: (conversationId: string) => void;
  onCloseAll: () => void;
  onOpenInMain: (conversationId: string) => void;
  onSendMessage: (conversation: ChatConversation, text: string) => void;
  onResizeStart?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onResizeByKeyboard?: (delta: number) => void;
  previewWidth?: number;
  previewMinWidth?: number;
  previewMaxWidth?: number;
}

/**
 * Side-by-side branched conversation pane rendered beside the main chat
 * so branching subagents keeps the parent conversation in view.
 */
export const BranchedChatSidePane: React.FC<BranchedChatSidePaneProps> = ({
  conversations,
  activeConversationId,
  isThinking,
  onSelectConversation,
  onCloseConversation,
  onCloseAll,
  onOpenInMain,
  onSendMessage,
  onResizeStart,
  onResizeByKeyboard,
  previewWidth,
  previewMinWidth = 360,
  previewMaxWidth = 900,
}) => {
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const conversation =
    conversations.find((item) => item.id === activeConversationId) ?? conversations[0];

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCloseAll();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCloseAll]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [conversation?.id, conversation?.messages.length]);

  if (!conversation) return null;

  const handleSubmit = () => {
    const trimmed = draft.trim();
    if (!trimmed || isThinking) return;
    setDraft("");
    onSendMessage(conversation, trimmed);
  };

  return (
    <aside
      role="region"
      aria-label={`Branched chat: ${conversation.title}`}
      data-testid="branched-chat-side-pane"
      className="agent-preview-pane fixed inset-0 z-[70] flex h-[100dvh] w-full min-h-0 flex-col border-l-0 bg-[var(--surface-base,#ffffff)] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-[var(--text-strong,#161616)] xl:h-auto xl:border-l xl:border-[var(--border-weak,rgba(0,0,0,0.08))] xl:pt-0 xl:pb-0"
    >
      {onResizeStart && (
        <div
          role="separator"
          aria-label="Resize branched chat pane"
          aria-orientation="vertical"
          aria-valuemin={previewMinWidth}
          aria-valuemax={previewMaxWidth}
          aria-valuenow={previewWidth ?? 560}
          tabIndex={0}
          onPointerDown={onResizeStart}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") {
              event.preventDefault();
              onResizeByKeyboard?.(24);
            } else if (event.key === "ArrowRight") {
              event.preventDefault();
              onResizeByKeyboard?.(-24);
            }
          }}
          className="agent-preview-resizer absolute inset-y-0 left-0 z-10 w-2 cursor-col-resize touch-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-neutral-400"
        />
      )}
      <header className="shrink-0 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-4 py-2.5 sm:px-5">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <button
              type="button"
              onClick={onCloseAll}
              aria-label="Close branched chat"
              title="Close branched chat"
              className="inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/40 cursor-pointer"
            >
              <ArrowLeft size={15} strokeWidth={1.85} aria-hidden="true" />
            </button>
            <GitBranch
              size={14}
              strokeWidth={1.85}
              aria-hidden="true"
              className="shrink-0 text-[var(--text-muted,#808080)]"
            />
            <h2 className="truncate text-[13.5px] font-medium leading-5 text-[var(--text-strong,#161616)]">
              {conversation.title}
            </h2>
          </div>
          <button
            type="button"
            data-testid="branched-pane-open-main"
            onClick={() => onOpenInMain(conversation.id)}
            aria-label="Open in main view"
            title="Open in main view"
            className="inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/40 cursor-pointer"
          >
            <Maximize2 size={14} strokeWidth={1.85} aria-hidden="true" />
          </button>
        </div>

        {conversations.length > 1 && (
          <div
            role="tablist"
            aria-label="Open branched chats"
            className="mt-2 flex items-center gap-1 overflow-x-auto pb-0.5"
          >
            {conversations.map((item) => {
              const active = item.id === conversation.id;
              return (
                <div
                  key={item.id}
                  className={`inline-flex max-w-[160px] shrink-0 items-center gap-1 rounded-[4px] border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    active
                      ? "border-neutral-900 bg-neutral-900 text-white"
                      : "border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] text-[var(--text-weak,#5c5c5c)] hover:border-neutral-300 hover:text-[var(--text-strong,#161616)]"
                  }`}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onSelectConversation(item.id)}
                    className="min-w-0 truncate border-0 bg-transparent p-0 text-left text-inherit cursor-pointer focus:outline-none"
                  >
                    {item.title}
                  </button>
                  <button
                    type="button"
                    aria-label={`Close ${item.title}`}
                    onClick={() => onCloseConversation(item.id)}
                    className="shrink-0 rounded border-0 bg-transparent p-0 text-inherit opacity-70 hover:opacity-100 cursor-pointer focus:outline-none"
                  >
                    <X size={11} strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-sm text-neutral-700 sm:px-6">
        <div className="mx-auto max-w-2xl space-y-4">
          {conversation.messages.map((message) =>
            message.role === "user" ? (
              <div key={message.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl bg-neutral-100 px-3.5 py-2 text-[13.5px] leading-relaxed text-neutral-800 whitespace-pre-wrap">
                  {message.content}
                </div>
              </div>
            ) : (
              <div key={message.id} className="min-w-0">
                {message.isStreaming && !message.content ? (
                  <div className="flex items-center gap-2 text-[13px] text-neutral-500">
                    <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                    <span>Thinking…</span>
                  </div>
                ) : (
                  <AssistantResponse
                    content={message.content}
                    isStreaming={Boolean(message.isStreaming)}
                    showSpeechPlayback={false}
                  />
                )}
              </div>
            )
          )}
          <div ref={endRef} />
        </div>
      </div>

      <div className="shrink-0 border-t border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-4 py-3 sm:px-5">
        <div className="flex items-end gap-2 rounded-xl border border-neutral-200 bg-white px-3 py-2 focus-within:border-neutral-400">
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                handleSubmit();
              }
            }}
            rows={1}
            placeholder="Continue in branched chat…"
            aria-label="Continue in branched chat"
            className="min-h-[24px] max-h-32 flex-1 resize-none border-0 bg-transparent text-[13px] leading-6 text-neutral-900 placeholder:text-neutral-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!draft.trim() || isThinking}
            aria-label="Send in branched chat"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border-0 bg-neutral-900 text-white transition-colors hover:bg-neutral-800 disabled:bg-[#b4b4b4] disabled:cursor-not-allowed cursor-pointer"
          >
            <ArrowUp size={14} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </aside>
  );
};
