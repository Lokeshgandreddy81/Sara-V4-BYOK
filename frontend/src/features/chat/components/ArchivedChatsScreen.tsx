import React, { useMemo, useRef, useState } from "react";
import { Archive, ArrowLeft, RotateCcw, Search, Trash2, X } from "lucide-react";
import type { ChatConversation } from "./chatTypes";

const CARD =
  "divide-y divide-[color-mix(in_srgb,var(--border-weak)_45%,transparent)] overflow-hidden rounded-2xl border-0 bg-[var(--surface-raised)]";
const SECTION_TITLE = "m-0 px-1 text-[11.5px] font-medium tracking-wide text-[var(--text-muted)]";
const DANGER_TEXT = "text-rose-600 [[data-color-scheme='dark']_&]:text-rose-400";

export interface ArchivedChatsScreenProps {
  conversations: ChatConversation[];
  onBack: () => void;
  onRestore: (id: string) => Promise<boolean>;
  onOpenConversation: (id: string) => Promise<boolean>;
  onDelete?: (id: string) => Promise<boolean>;
}

function formatArchivedDate(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat(
    undefined,
    sameYear
      ? { month: "short", day: "numeric" }
      : { month: "short", day: "numeric", year: "numeric" }
  ).format(date);
}

export const ArchivedChatsScreen: React.FC<ArchivedChatsScreenProps> = ({
  conversations,
  onBack,
  onRestore,
  onOpenConversation,
  onDelete,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyIdRef = useRef<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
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

  const visibleConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return archivedConversations;
    return archivedConversations.filter((conversation) =>
      (conversation.title || "").toLowerCase().includes(q)
    );
  }, [archivedConversations, searchQuery]);

  const runAction = async (
    id: string,
    action: (conversationId: string) => Promise<boolean>,
    errorMessage = "This chat could not be updated. Please try again."
  ) => {
    if (busyIdRef.current) return;
    busyIdRef.current = id;
    setBusyId(id);
    setError("");
    try {
      if (!(await action(id))) setError(errorMessage);
    } catch {
      setError(errorMessage);
    } finally {
      busyIdRef.current = null;
      setBusyId(null);
      setConfirmDeleteId((current) => (current === id ? null : current));
    }
  };

  return (
    <main className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overflow-x-hidden bg-[var(--surface-base)] font-sans text-[var(--text-strong)]">
      <div className="flex w-full min-w-0 flex-col px-4 pb-12 pt-2 max-md:px-4 sm:px-8 md:px-10 md:pt-8 lg:px-12">
        {/* Left-aligned editorial serif title matching Privacy / Usage / Memory */}
        <div className="flex flex-wrap items-center justify-between gap-3 max-md:pl-11">
          <h1 className="m-0 truncate font-serif text-[26px] font-normal tracking-tight text-[var(--text-strong)] sm:text-[28px] md:text-[30px]">
            Archive
          </h1>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-transparent px-2.5 text-[12px] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text-strong)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--border-weak)]"
          >
            <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Back to chat</span>
          </button>
        </div>

        {/* Centered 680px content column */}
        <section
          aria-label="Archived chats"
          className="mx-auto mt-5 flex w-full max-w-[680px] flex-col gap-5"
        >
          {error && (
            <div
              role="alert"
              className={`rounded-2xl bg-rose-500/10 px-4 py-2.5 text-[12.5px] ${DANGER_TEXT}`}
            >
              {error}
            </div>
          )}

          {archivedConversations.length === 0 ? (
            <div className="mt-5 flex flex-col items-center justify-center rounded-2xl bg-[var(--surface-raised)] px-6 py-16 text-center">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--surface-inset)] text-[var(--text-muted)]">
                <Archive size={18} strokeWidth={1.7} aria-hidden="true" />
              </div>
              <h2 className="m-0 font-serif text-[20px] font-normal text-[var(--text-strong)]">
                No archived chats
              </h2>
              <p className="m-0 mt-1.5 max-w-sm text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                Chats you archive appear here until you restore or delete them.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {archivedConversations.length > 5 && (
                <div className="relative flex items-center">
                  <Search
                    size={14}
                    strokeWidth={1.75}
                    className="pointer-events-none absolute left-3.5 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search archived chats"
                    aria-label="Search archived chats"
                    className="h-9 w-full rounded-xl border-0 bg-[var(--surface-raised)] pl-9 pr-8 text-[13px] text-[var(--text-strong)] placeholder:text-[var(--text-muted)] outline-none focus-visible:ring-1 focus-visible:ring-[var(--border-weak)]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label="Clear search"
                      className="absolute right-1.5 flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <h2 className={SECTION_TITLE}>
                  Archived chats · {archivedConversations.length}
                </h2>

                <div className={CARD}>
                  {visibleConversations.length === 0 ? (
                    <div className="px-4 py-9 text-center text-[13px] text-[var(--text-muted)]">
                      No matching archived chats.
                    </div>
                  ) : (
                    visibleConversations.map((conversation) => {
                      const title = conversation.title || "Untitled chat";
                      const isBusy = busyId === conversation.id;
                      const isConfirmingDelete = confirmDeleteId === conversation.id;
                      const dateLabel = formatArchivedDate(conversation.lastUpdated);

                      return (
                        <article
                          key={conversation.id}
                          className="group flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-inset)]/45"
                        >
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => void runAction(conversation.id, onOpenConversation)}
                            aria-label={`Open archived chat ${title}`}
                            className="min-w-0 flex-1 cursor-pointer truncate rounded-lg border-0 bg-transparent p-0 text-left text-[13.5px] font-medium leading-snug text-[var(--text-strong)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--border-weak)] disabled:opacity-60"
                          >
                            {title}
                          </button>

                          <div className="flex shrink-0 items-center gap-2">
                            {isConfirmingDelete && onDelete ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="cursor-pointer rounded-full border-0 bg-[var(--surface-inset)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-weak)] transition-opacity hover:opacity-90"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void runAction(
                                      conversation.id,
                                      onDelete,
                                      "This chat could not be deleted. Please try again."
                                    )
                                  }
                                  className="cursor-pointer rounded-full border-0 bg-rose-600 px-2.5 py-1 text-[11.5px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                                >
                                  {isBusy ? "Deleting…" : "Delete"}
                                </button>
                              </div>
                            ) : (
                              <>
                                {dateLabel && (
                                  <time className="hidden text-[11.5px] tabular-nums text-[var(--text-muted)] sm:inline">
                                    {dateLabel}
                                  </time>
                                )}
                                <div className="flex items-center gap-0.5 transition-opacity group-hover:opacity-100">
                                  <button
                                    type="button"
                                    disabled={busyId !== null}
                                    onClick={() => void runAction(conversation.id, onRestore)}
                                    aria-label={`Restore ${title}`}
                                    title="Restore"
                                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border-0 bg-transparent px-2 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] disabled:cursor-wait disabled:opacity-50"
                                  >
                                    <RotateCcw size={13} strokeWidth={1.75} aria-hidden="true" />
                                    <span className="hidden sm:inline">
                                      {isBusy ? "Restoring…" : "Restore"}
                                    </span>
                                  </button>
                                  {onDelete && (
                                    <button
                                      type="button"
                                      disabled={busyId !== null}
                                      onClick={() => setConfirmDeleteId(conversation.id)}
                                      aria-label={`Delete ${title}`}
                                      title="Delete"
                                      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-[var(--text-muted)] transition-colors hover:bg-rose-500/10 hover:text-rose-600 [[data-color-scheme='dark']_&]:hover:text-rose-400 disabled:opacity-50"
                                    >
                                      <Trash2 size={13.5} strokeWidth={1.75} aria-hidden="true" />
                                    </button>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>

                <p className="m-0 px-1 pt-0.5 text-[11px] text-[var(--text-muted)] opacity-75">
                  Opening a chat restores it to your sidebar.
                </p>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
};

export default ArchivedChatsScreen;
