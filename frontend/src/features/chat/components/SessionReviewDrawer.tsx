import React, { useEffect, useState } from "react";
import { ArrowUpRight, Check, ChevronDown, Code2, Copy, FileCode2, Layers, X } from "lucide-react";
import type { SubagentPatchPreviewRecord } from "@charan-interiors/contracts";
import type { TurnDiffItem } from "../state/turnDiffs";
import { PatchReviewCard, type PatchReviewActionState } from "./PatchReviewCard";

interface SessionReviewDrawerProps {
  items: readonly TurnDiffItem[];
  patches?: readonly SubagentPatchPreviewRecord[];
  patchActionStates?: Record<string, PatchReviewActionState>;
  focusMessageId?: string | null;
  onClose: () => void;
  onJumpToMessage?: (messageId: string) => void;
  onLoadPatchDetail?: (subagentId: string) => void;
  onApplyPatch?: (patch: SubagentPatchPreviewRecord, files?: string[]) => void | Promise<void>;
  onRejectPatch?: (patch: SubagentPatchPreviewRecord) => void | Promise<void>;
  onVerifyPatch?: (patch: SubagentPatchPreviewRecord, command?: string) => void | Promise<void>;
  onRollbackPatch?: (patch: SubagentPatchPreviewRecord, files?: string[]) => void | Promise<void>;
  onCommentPatch?: (
    patch: SubagentPatchPreviewRecord,
    body: string,
    filePath?: string
  ) => Promise<boolean> | boolean | void;
  onRequestPatchRevision?: (
    patch: SubagentPatchPreviewRecord,
    note: string
  ) => Promise<boolean> | boolean | void;
}

export const SessionReviewDrawer: React.FC<SessionReviewDrawerProps> = ({
  items,
  patches = [],
  patchActionStates,
  focusMessageId = null,
  onClose,
  onJumpToMessage,
  onLoadPatchDetail,
  onApplyPatch,
  onRejectPatch,
  onVerifyPatch,
  onRollbackPatch,
  onCommentPatch,
  onRequestPatchRevision,
}) => {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showFileTree, setShowFileTree] = useState(true);
  const totalLinesAdded = items.reduce((sum, item) => sum + item.linesAdded, 0);
  const totalLinesRemoved = items.reduce((sum, item) => sum + (item.linesRemoved ?? 0), 0);
  const allExpanded =
    items.length > 0 &&
    items.every((item) => expandedIds[item.id] ?? focusMessageId === item.messageId);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleCopy = async (item: TurnDiffItem) => {
    if (!item.preview) return;
    try {
      await navigator.clipboard.writeText(item.preview);
      setCopiedId(item.id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === item.id ? null : current));
      }, 1_600);
    } catch {
      // Clipboard access can be denied in restricted contexts.
    }
  };

  return (
    <aside
      role="region"
      aria-label="Conversation review"
      data-testid="session-review-drawer"
      className="fixed inset-0 z-[70] flex h-[100dvh] w-full flex-col border-l-0 bg-[var(--surface-raised,#fafafa)] text-[var(--text-strong,#161616)] shadow-[0_12px_40px_-12px_rgba(0,0,0,0.12)] md:static md:z-auto md:h-auto md:w-[380px] md:shrink-0 md:border-l md:border-[var(--border-weak,rgba(0,0,0,0.08))] md:shadow-none"
    >
      <header className="flex shrink-0 items-center justify-between gap-3 px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="font-serif text-[17px] font-normal tracking-[-0.015em] text-[var(--text-strong,#161616)]">
            Review
          </h2>
          <span className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] tabular-nums">
            {items.length + patches.length}
          </span>
          {(totalLinesAdded > 0 || totalLinesRemoved > 0) && (
            <span className="inline-flex items-center gap-1.5 font-mono text-[12px] font-medium tabular-nums text-[var(--text-muted,#808080)]">
              {totalLinesRemoved > 0 ? (
                <>
                  <span className="text-emerald-700">+{totalLinesAdded}</span>
                  <span className="text-rose-700">-{totalLinesRemoved}</span>
                </>
              ) : (
                <span>{totalLinesAdded} lines</span>
              )}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {items.length > 1 && (
            <button
              type="button"
              onClick={() => {
                const nextState: Record<string, boolean> = {};
                for (const item of items) {
                  nextState[item.id] = !allExpanded;
                }
                setExpandedIds(nextState);
              }}
              className="rounded-[6px] border-0 bg-transparent px-2 py-1 text-[11.5px] font-medium text-[var(--text-muted,#808080)] hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
            >
              {allExpanded ? "Collapse all" : "Expand all"}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close review panel"
            className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--text-muted,#808080)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 space-y-2.5">
        {patches.length > 0 && (
          <section aria-label="Patch proposals" className="space-y-2.5">
            <div className="flex items-center justify-between px-0.5">
              <h3 className="font-serif text-[14px] font-normal text-[var(--text-strong,#161616)]">
                Patch proposals
              </h3>
              <span className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-weak,#5c5c5c)] tabular-nums">
                {patches.length}
              </span>
            </div>
            {patches.map((patch, index) => (
              <PatchReviewCard
                key={`${patch.subagentId}-${patch.digest}`}
                patch={patch}
                defaultExpanded={index === 0 || (!patch.applied && !patch.rejected)}
                actionState={patchActionStates?.[patch.subagentId]}
                onLoadDetail={onLoadPatchDetail}
                onApply={onApplyPatch}
                onReject={onRejectPatch}
                onVerify={onVerifyPatch}
                onRollback={onRollbackPatch}
                onComment={onCommentPatch}
                onRequestRevision={onRequestPatchRevision}
              />
            ))}
          </section>
        )}
        {items.length > 1 && (
          <div className="overflow-hidden rounded-[8px] border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)]">
            <button
              type="button"
              onClick={() => setShowFileTree((prev) => !prev)}
              aria-expanded={showFileTree}
              className="flex w-full items-center justify-between border-0 bg-transparent px-3 py-1.5 text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
            >
              <span>Files ({items.length})</span>
              <ChevronDown
                size={12}
                className={`transition-transform duration-150 ${showFileTree ? "rotate-180" : ""}`}
              />
            </button>
            {showFileTree && (
              <div className="border-t border-[var(--border-weak,rgba(0,0,0,0.06))] px-1.5 py-1 space-y-0.5 max-h-36 overflow-y-auto">
                {items.map((item) => (
                  <button
                    key={`tree-${item.id}`}
                    type="button"
                    onClick={() => setExpandedIds((prev) => ({ ...prev, [item.id]: true }))}
                    className="flex w-full items-center justify-between gap-2 rounded-[6px] border-0 bg-transparent px-2 py-1 text-left text-[12px] text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
                  >
                    <span className="truncate">{item.title}</span>
                    <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--text-muted,#808080)]">
                      {item.linesRemoved
                        ? `+${item.linesAdded} -${item.linesRemoved}`
                        : `${item.linesAdded}L`}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {items.length === 0 && patches.length === 0 ? (
          <div className="rounded-[10px] bg-[var(--surface-base,#ffffff)] px-4 py-8 text-center text-[13px] text-[var(--text-muted,#808080)] shadow-[0_0_0_0.5px_var(--border-weak,rgba(0,0,0,0.08))]">
            Generated code blocks, diagrams, and agent files in this conversation will appear here
            for review.
          </div>
        ) : (
          <div className="overflow-hidden rounded-[10px] bg-[var(--surface-base,#ffffff)] shadow-[0_0_0_0.5px_var(--border-weak,rgba(0,0,0,0.10))] divide-y divide-[var(--border-weak,rgba(0,0,0,0.06))]">
            {items.map((item) => {
              const isFocused = focusMessageId === item.messageId;
              const isOpen = expandedIds[item.id] ?? isFocused;
              const isCopied = copiedId === item.id;
              const Icon =
                item.kind === "visual" ? Layers : item.kind === "file" ? FileCode2 : Code2;
              const previewLines = item.preview ? item.preview.split("\n") : [];
              return (
                <section
                  key={item.id}
                  className={
                    isFocused
                      ? "bg-[var(--surface-raised,#fafafa)]"
                      : "bg-[var(--surface-base,#ffffff)]"
                  }
                >
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 transition-colors hover:bg-[var(--surface-raised,#fafafa)]">
                    <button
                      type="button"
                      onClick={() => setExpandedIds((prev) => ({ ...prev, [item.id]: !isOpen }))}
                      aria-expanded={isOpen}
                      className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[6px] border-0 bg-transparent p-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))] cursor-pointer"
                    >
                      <Icon size={14} className="shrink-0 text-[var(--text-muted,#808080)]" />
                      <span className="truncate text-[13px] font-medium text-[var(--text-strong,#161616)]">
                        {item.title}
                      </span>
                      <span className="shrink-0 inline-flex items-center gap-1 font-mono text-[11.5px] font-medium tabular-nums text-[var(--text-muted,#808080)]">
                        {item.linesRemoved ? (
                          <>
                            <span className="text-emerald-700">+{item.linesAdded}</span>
                            <span className="text-rose-700">-{item.linesRemoved}</span>
                          </>
                        ) : (
                          <span>{item.linesAdded} lines</span>
                        )}
                      </span>
                      <ChevronDown
                        size={13}
                        className={`ml-auto shrink-0 text-[var(--text-muted,#808080)] transition-transform duration-150 ${
                          isOpen ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                    {item.preview && (
                      <button
                        type="button"
                        onClick={() => void handleCopy(item)}
                        title={isCopied ? "Copied" : "Copy snippet"}
                        aria-label={isCopied ? `Copied ${item.title}` : `Copy ${item.title}`}
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--text-muted,#808080)] hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                      >
                        {isCopied ? (
                          <Check size={12.5} className="text-emerald-700" />
                        ) : (
                          <Copy size={12.5} />
                        )}
                      </button>
                    )}
                    {onJumpToMessage && (
                      <button
                        type="button"
                        onClick={() => onJumpToMessage(item.messageId)}
                        title="Jump to message"
                        aria-label={`Jump to ${item.title} in chat`}
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--text-muted,#808080)] hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-weak,rgba(0,0,0,0.16))]"
                      >
                        <ArrowUpRight size={13} />
                      </button>
                    )}
                  </div>
                  {isOpen && item.preview && (
                    <div className="max-h-64 overflow-auto border-t border-[var(--border-weak,rgba(0,0,0,0.06))] bg-[var(--surface-raised,#fafafa)] px-2 py-2 font-mono text-[11.5px] leading-5 text-[var(--text-strong,#161616)]">
                      <table className="w-full border-collapse">
                        <tbody>
                          {previewLines.map((line, lineIdx) => {
                            const isHunkHeader = line.startsWith("@@");
                            const isAdded =
                              !isHunkHeader && line.startsWith("+") && !line.startsWith("+++");
                            const isRemoved =
                              !isHunkHeader && line.startsWith("-") && !line.startsWith("---");
                            const rowClass = isHunkHeader
                              ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-muted,#808080)]"
                              : isAdded
                                ? "bg-emerald-500/10 text-emerald-800"
                                : isRemoved
                                  ? "bg-rose-500/10 text-rose-800"
                                  : "";
                            return (
                              <tr key={lineIdx} className={`align-top ${rowClass}`}>
                                <td className="w-8 select-none pr-2.5 text-right text-[10.5px] text-[var(--text-muted,#808080)] tabular-nums">
                                  {lineIdx + 1}
                                </td>
                                <td className="whitespace-pre pr-2">{line || " "}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
