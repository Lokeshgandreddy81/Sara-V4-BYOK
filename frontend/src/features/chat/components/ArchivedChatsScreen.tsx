import React, { useMemo, useRef, useState } from "react";
import { Archive, ArrowLeft, RotateCcw, MessageSquareText } from "lucide-react";
import type { ChatConversation } from "./chatTypes";

interface ArchivedChatsScreenProps {
  conversations: ChatConversation[];
  onBack: () => void;
  onRestore: (id: string) => Promise<boolean>;
  onOpenConversation: (id: string) => Promise<boolean>;
}

function formatArchivedDate(value?: string): string {
  if (!value) return "Archived chat";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Archived chat";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(date);
}

export const ArchivedChatsScreen: React.FC<ArchivedChatsScreenProps> = ({
  conversations,
  onBack,
  onRestore,
  onOpenConversation,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyIdRef = useRef<string | null>(null);
  const [error, setError] = useState("");
  const archivedConversations = useMemo(
    () =>
      conversations
        .filter((conversation) => conversation.isArchived)
        .sort(
          (a, b) => new Date(b.lastUpdated || 0).getTime() - new Date(a.lastUpdated || 0).getTime()
        ),
    [conversations]
  );

  const runAction = async (id: string, action: (conversationId: string) => Promise<boolean>) => {
    if (busyIdRef.current) return;
    busyIdRef.current = id;
    setBusyId(id);
    setError("");
    try {
      if (!(await action(id))) setError("This chat could not be updated. Please try again.");
    } catch {
      setError("This chat could not be updated. Please try again.");
    } finally {
      busyIdRef.current = null;
      setBusyId(null);
    }
  };

  return (
    <main className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]">
      <header className="flex h-14 shrink-0 items-center border-b border-[var(--border-weak,rgba(0,0,0,0.08))] pl-15 pr-5 sm:pr-8 md:pl-9">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex h-9 items-center gap-2 rounded-lg px-2.5 text-[12px] font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-inset,#ededed)] hover:text-[var(--text-strong,#161616)] border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] cursor-pointer"
        >
          <ArrowLeft size={16} strokeWidth={1.8} aria-hidden="true" />
          Back to chat
        </button>
      </header>

      <section className="mx-auto w-full max-w-[920px] px-5 pb-12 pt-9 sm:px-8 sm:pt-12">
        <div className="mb-7 flex items-end justify-between gap-4 border-b border-[var(--border-weak,rgba(0,0,0,0.08))] pb-6">
          <div>
            <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted,#808080)]">
              <Archive size={14} strokeWidth={1.8} aria-hidden="true" />
              Chat history
            </div>
            <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-strong,#161616)]">
              Archived chats
            </h1>
            <p className="mt-1.5 text-[13px] leading-5 text-[var(--text-weak,#5c5c5c)]">
              Your archived conversations are kept here until you restore them.
            </p>
          </div>
          {archivedConversations.length > 0 && (
            <span className="mb-0.5 shrink-0 rounded-[5px] bg-[var(--surface-raised,#fafafa)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-weak,#5c5c5c)] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)]">
              {archivedConversations.length}
            </span>
          )}
        </div>

        {error && (
          <p
            role="alert"
            className="mb-4 rounded-[8px] border-0 bg-[var(--surface-raised,#fafafa)] px-4 py-3 text-[12px] font-medium text-[color-mix(in_srgb,#dc2626_65%,var(--text-strong))] shadow-[inset_0_0_0_0.5px_rgba(180,35,24,0.22)]"
          >
            {error}
          </p>
        )}

        {archivedConversations.length === 0 ? (
          <div className="flex min-h-[240px] flex-col items-center justify-center rounded-[10px] border-0 bg-[var(--surface-raised,#fafafa)] px-6 text-center shadow-[inset_0_0_0_0.5px_var(--border-weak,rgba(0,0,0,0.08))]">
            <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-[8px] bg-[var(--surface-base,#ffffff)] text-[var(--text-weak,#5c5c5c)] shadow-[0_0_0_0.5px_var(--border-weak,rgba(0,0,0,0.10))]">
              <Archive size={18} strokeWidth={1.7} aria-hidden="true" />
            </span>
            <h2 className="text-[14px] font-medium tracking-[-0.01em] text-[var(--text-strong,#161616)]">
              No archived chats yet
            </h2>
            <p className="mt-1.5 max-w-sm text-[12px] leading-5 text-[var(--text-muted,#808080)]">
              Chats you archive will appear here. You can restore them whenever you need them.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-weak,rgba(0,0,0,0.08))] rounded-2xl border-0 bg-[var(--surface-raised,#fafafa)] shadow-xs">
            {archivedConversations.map((conversation) => {
              const isBusy = busyId === conversation.id;
              const preview = [...conversation.messages]
                .reverse()
                .find((message) => message.content.trim())?.content;

              return (
                <article
                  key={conversation.id}
                  className="flex flex-col gap-3 px-4 py-4 transition-colors first:rounded-t-2xl last:rounded-b-2xl hover:bg-[var(--surface-inset,#ededed)] sm:flex-row sm:items-center sm:px-5"
                >
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void runAction(conversation.id, onOpenConversation)}
                    aria-label={`Open archived chat ${conversation.title}`}
                    className="flex min-w-0 flex-1 items-start gap-3 rounded-lg text-left border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 disabled:opacity-60 cursor-pointer sm:items-center"
                  >
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-neutral-600 sm:mt-0">
                      <MessageSquareText size={16} strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-neutral-900">
                        {conversation.title || "Untitled chat"}
                      </span>
                      <span className="mt-1 block truncate text-[12px] leading-5 text-neutral-500">
                        {preview || "No messages in this chat yet."}
                      </span>
                    </span>
                  </button>

                  <div className="flex shrink-0 items-center justify-between gap-3 pl-12 sm:justify-end sm:pl-0">
                    <time className="text-[11px] text-neutral-400 tabular-nums">
                      {formatArchivedDate(conversation.lastUpdated)}
                    </time>
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void runAction(conversation.id, onRestore)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-950 border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 disabled:cursor-wait disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCcw size={13} strokeWidth={1.8} aria-hidden="true" />
                      {isBusy ? "Working…" : "Restore"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
};

export default ArchivedChatsScreen;
