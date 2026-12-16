import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronDown, GitBranch, Maximize2, X } from "lucide-react";
import type { ChatConversation } from "./chatTypes";
import { AssistantResponse } from "./AssistantResponse";

export interface BranchedChatSidePaneProps {
  conversations: readonly ChatConversation[];
  activeConversationId: string;
  composer: React.ReactNode;
  onSelectConversation: (conversationId: string) => void;
  onCloseConversation: (conversationId: string) => void;
  onCloseAll: () => void;
  onOpenInMain: (conversationId: string) => void;
  onEditUserMessage?: (content: string) => void;
  onResizeStart?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onResizeByKeyboard?: (delta: number) => void;
  previewWidth?: number;
  previewMinWidth?: number;
  previewMaxWidth?: number;
}

function stripBranchPrefix(title: string): string {
  return title.replace(/^Branch:\s*/i, "");
}

/**
 * Side-by-side branched conversation pane rendered beside the main chat
 * so branching subagents keeps the parent conversation in view.
 */
export const BranchedChatSidePane: React.FC<BranchedChatSidePaneProps> = ({
  conversations,
  activeConversationId,
  composer,
  onSelectConversation,
  onCloseConversation,
  onCloseAll,
  onOpenInMain,
  onEditUserMessage,
  onResizeStart,
  onResizeByKeyboard,
  previewWidth,
  previewMinWidth = 360,
  previewMaxWidth = 900,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const conversation =
    conversations.find((item) => item.id === activeConversationId) ?? conversations[0];

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [menuOpen]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (
        document.querySelector(
          '[role="dialog"][aria-modal="true"], [data-testid="agent-inspector-drawer"]'
        )
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (menuOpen) {
        setMenuOpen(false);
        return;
      }
      onCloseAll();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [menuOpen, onCloseAll]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [conversation?.id, conversation?.messages.length]);

  if (!conversation) return null;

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
              className="inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted,#808080)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#a3a3a3)] cursor-pointer"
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
              {stripBranchPrefix(conversation.title)}
            </h2>
            {conversation.isSideQuestion && (
              <span className="inline-flex shrink-0 items-center rounded-full border-0 bg-[var(--surface-raised,#f7f7f7)] px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--text-weak,#5c5c5c)]">
                Side question · Read-only
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {conversations.length > 1 && (
              <div ref={menuRef} className="relative">
                <button
                  type="button"
                  data-testid="branched-pane-switcher"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label={`${conversations.length} open branched chats`}
                  title={`${conversations.length} open branched chats`}
                  onClick={() => setMenuOpen((prev) => !prev)}
                  className={`inline-flex h-7 items-center gap-1 rounded-[4px] border px-2 text-[11.5px] font-medium tabular-nums transition-colors cursor-pointer focus:outline-none ${
                    menuOpen
                      ? "border-[var(--theme-focus-ring,#a3a3a3)] bg-[var(--surface-inset,#f5f5f5)] text-[var(--text-strong,#161616)]"
                      : "border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                  }`}
                >
                  <GitBranch
                    size={12}
                    strokeWidth={1.85}
                    aria-hidden="true"
                    className="text-[var(--text-muted,#808080)]"
                  />
                  <span>{conversations.length}</span>
                  <ChevronDown
                    size={12}
                    strokeWidth={2}
                    aria-hidden="true"
                    className={`text-[var(--text-muted,#808080)] transition-transform duration-150 ${
                      menuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {menuOpen && (
                  <div
                    role="menu"
                    aria-label="Open branched chats"
                    className="absolute right-0 top-full z-50 mt-1 w-56 rounded-[4px] bg-[var(--surface-base,#ffffff)] p-0.5 shadow-[0_0_0_0.5px_rgba(0,0,0,0.14),0_4px_14px_rgba(0,0,0,0.09)] space-y-0.5 select-none"
                  >
                    {conversations.map((item) => {
                      const active = item.id === conversation.id;
                      const label = stripBranchPrefix(item.title);
                      return (
                        <div
                          key={item.id}
                          className={`flex items-center justify-between gap-1 rounded-[3px] px-2 py-1 text-[12px] transition-colors ${
                            active
                              ? "bg-[var(--surface-inset,#f2f2f2)] font-medium text-[var(--text-strong,#161616)]"
                              : "text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                          }`}
                        >
                          <button
                            type="button"
                            role="menuitemradio"
                            aria-checked={active}
                            onClick={() => {
                              onSelectConversation(item.id);
                              setMenuOpen(false);
                            }}
                            className="min-w-0 flex-1 truncate border-0 bg-transparent p-0 text-left text-inherit cursor-pointer focus:outline-none"
                          >
                            {label}
                          </button>
                          <span className="flex shrink-0 items-center gap-1.5">
                            {active && (
                              <Check
                                size={12}
                                strokeWidth={2}
                                aria-hidden="true"
                                className="text-[var(--text-strong,#161616)]"
                              />
                            )}
                            <button
                              type="button"
                              aria-label={`Close ${label}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onCloseConversation(item.id);
                              }}
                              className="inline-flex h-4 w-4 items-center justify-center rounded border-0 bg-transparent p-0 text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] cursor-pointer focus:outline-none"
                            >
                              <X size={11} strokeWidth={2} aria-hidden="true" />
                            </button>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              data-testid="branched-pane-open-main"
              onClick={() => onOpenInMain(conversation.id)}
              aria-label="Open in main view"
              title="Open in main view"
              className="inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted,#808080)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring,#a3a3a3)] cursor-pointer"
            >
              <Maximize2 size={14} strokeWidth={1.85} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-sm text-[var(--text-strong,#161616)] sm:px-6">
        <div className="mx-auto max-w-2xl space-y-4">
          {conversation.isSideQuestion && conversation.messages.length === 0 && (
            <div className="rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[var(--text-weak,#5c5c5c)]">
              Ask a quick side question without interrupting the main conversation. This thread is
              read-only and won&apos;t clutter your main chat history.
            </div>
          )}
          {conversation.messages.map((message) =>
            message.role === "user" ? (
              <div key={message.id} className="group/side-user flex flex-col items-end gap-1">
                <div className="max-w-[85%] rounded-2xl bg-[var(--surface-inset,#f5f5f5)] px-3.5 py-2 text-[13.5px] leading-relaxed text-[var(--text-strong,#161616)] whitespace-pre-wrap">
                  {message.content}
                </div>
                <div className="flex items-center gap-1 opacity-80 transition-opacity group-hover/side-user:opacity-100">
                  {onEditUserMessage && (
                    <button
                      type="button"
                      onClick={() => onEditUserMessage(message.content)}
                      aria-label="Edit prompt in composer"
                      title="Edit in composer"
                      className="inline-flex h-6 items-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-[11px] font-medium text-[var(--text-muted,#808080)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
                    >
                      <span>Edit</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(message.content);
                      setCopiedMessageId(message.id);
                      window.setTimeout(() => {
                        setCopiedMessageId((cur) => (cur === message.id ? null : cur));
                      }, 1500);
                    }}
                    aria-label="Copy prompt"
                    title="Copy"
                    className="inline-flex h-6 items-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-[11px] font-medium text-[var(--text-muted,#808080)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
                  >
                    {copiedMessageId === message.id ? (
                      <>
                        <Check size={11} strokeWidth={2} aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <span>Copy</span>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div key={message.id} className="min-w-0">
                <AssistantResponse
                  content={message.content}
                  isStreaming={Boolean(message.isStreaming)}
                  showSpeechPlayback={false}
                />
              </div>
            )
          )}
          <div ref={endRef} />
        </div>
      </div>

      <div className="shrink-0 bg-[var(--surface-base,#ffffff)] px-3 pb-3 pt-1.5 sm:px-4">
        {composer}
      </div>
    </aside>
  );
};
