import React, { useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  FileCode2,
  GitBranch,
  LoaderCircle,
  MessageSquare,
  Play,
  RotateCcw,
  ShieldCheck,
  Terminal,
  XCircle,
} from "lucide-react";
import type { SubagentPatchComment, SubagentPatchPreviewRecord } from "@charan-interiors/contracts";
import { PatchRevisionRequest, PatchVersionHistory } from "./PatchVersionHistory";

export interface PatchReviewActionState {
  busyAction?: "apply" | "reject" | "verify" | "comment" | "rollback" | "detail" | "revision";
  busyFilePath?: string;
  error?: string | null;
  conflicts?: string[];
}

interface PatchReviewCardProps {
  patch: SubagentPatchPreviewRecord;
  defaultExpanded?: boolean;
  actionState?: PatchReviewActionState;
  onLoadDetail?: (subagentId: string) => void;
  onApply?: (patch: SubagentPatchPreviewRecord, files?: string[]) => void | Promise<void>;
  onReject?: (patch: SubagentPatchPreviewRecord) => void | Promise<void>;
  onVerify?: (patch: SubagentPatchPreviewRecord, command?: string) => void | Promise<void>;
  onRollback?: (patch: SubagentPatchPreviewRecord, files?: string[]) => void | Promise<void>;
  onComment?: (
    patch: SubagentPatchPreviewRecord,
    body: string,
    filePath?: string
  ) => Promise<boolean> | boolean | void;
  /** Sends the current version back to the child with a note. */
  onRequestRevision?: (
    patch: SubagentPatchPreviewRecord,
    note: string
  ) => Promise<boolean> | boolean | void;
}

function countDiffLines(diff?: string): { added: number; removed: number } {
  if (!diff) return { added: 0, removed: 0 };
  let added = 0;
  let removed = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) added += 1;
    else if (line.startsWith("-") && !line.startsWith("---")) removed += 1;
  }
  return { added, removed };
}

function formatBytes(bytes?: number): string | null {
  if (typeof bytes !== "number" || !Number.isFinite(bytes)) return null;
  if (bytes < 1_024) return `${bytes} B`;
  return `${(bytes / 1_024).toFixed(1)} KB`;
}

function formatShortTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function statusPillInfo(patch: SubagentPatchPreviewRecord): {
  label: string;
  className: string;
} {
  if (patch.rolledBack && !patch.applied && (patch.appliedFiles?.length ?? 0) === 0) {
    return {
      label: patch.rejected ? "Rejected · rolled back" : "Rolled back",
      className: patch.rejected
        ? "border-rose-500/30 bg-rose-500/10 text-rose-500"
        : "border-amber-500/30 bg-amber-500/10 text-amber-500",
    };
  }
  if (patch.rejected) {
    return {
      label: "Rejected",
      className: "border-rose-500/30 bg-rose-500/10 text-rose-500",
    };
  }
  if (patch.applied) {
    return {
      label: "Applied",
      className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-500",
    };
  }
  const appliedCount = patch.appliedFiles?.length ?? 0;
  if (patch.revisionRequest && appliedCount === 0) {
    return {
      label: "Revision requested",
      className: "border-amber-500/30 bg-amber-500/10 text-amber-500",
    };
  }
  if (appliedCount > 0) {
    return {
      label: `Partial · ${appliedCount}/${patch.changedFiles.length}`,
      className: "border-amber-500/30 bg-amber-500/10 text-amber-500",
    };
  }
  return {
    label: "Pending review",
    className: "border-neutral-200 bg-[var(--surface-raised,#fafafa)] text-neutral-700",
  };
}

function fileStatusBadge(status: "added" | "modified" | "deleted"): {
  label: string;
  className: string;
} {
  if (status === "added") {
    return { label: "Added", className: "border-emerald-200 bg-emerald-50 text-emerald-800" };
  }
  if (status === "deleted") {
    return { label: "Deleted", className: "border-rose-200 bg-rose-50 text-rose-800" };
  }
  return { label: "Modified", className: "border-neutral-200 bg-neutral-50 text-neutral-700" };
}

function CommentThread({
  comments,
  placeholder,
  disabled,
  busy,
  onSubmit,
}: {
  comments: readonly SubagentPatchComment[];
  placeholder: string;
  disabled: boolean;
  busy: boolean;
  onSubmit: (body: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState("");
  const canSend = !disabled && !busy && draft.trim().length > 0;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSend) return;
    const saved = await onSubmit(draft.trim());
    if (saved) setDraft("");
  };

  return (
    <div className="space-y-2">
      {comments.length > 0 && (
        <ul className="space-y-1.5" role="list">
          {comments.map((item) => (
            <li
              key={item.id}
              className="rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-base,#ffffff)] px-2.5 py-1.5 text-[12px] text-[var(--text-strong,#161616)]"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 flex-1 whitespace-pre-wrap break-words leading-relaxed">
                  {item.body}
                </p>
                <span className="shrink-0 rounded-full border border-neutral-200 bg-neutral-50 px-2 py-0.5 text-[10px] font-medium text-neutral-500 tabular-nums">
                  {formatShortTime(item.createdAt)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={(e) => void submit(e)} className="flex items-center gap-1.5">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={placeholder}
          disabled={disabled || busy}
          maxLength={2_000}
          className="min-w-0 flex-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-3 py-1 text-[12px] text-[var(--text-strong,#161616)] placeholder:text-[var(--text-muted,#808080)] focus:border-neutral-400 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!canSend}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-neutral-200 bg-[var(--surface-raised,#fafafa)] px-3 py-1 text-[11.5px] font-medium text-neutral-800 transition-colors hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
        >
          {busy ? <LoaderCircle size={11} className="animate-spin" /> : null}
          <span>Comment</span>
        </button>
      </form>
    </div>
  );
}

/**
 * Displays an isolated implementer patch proposal with base revision, file diffs,
 * command exit statuses, independent verification status, selective per-file
 * acceptance, rejection, and persistent review comments.
 */
export const PatchReviewCard: React.FC<PatchReviewCardProps> = ({
  patch,
  defaultExpanded = false,
  actionState,
  onLoadDetail,
  onApply,
  onReject,
  onVerify,
  onRollback,
  onComment,
  onRequestRevision,
}) => {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const [expandedFiles, setExpandedFiles] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    if (defaultExpanded && patch.changedFiles[0]) {
      initial[patch.changedFiles[0].path] = true;
    }
    return initial;
  });
  const [commentingFiles, setCommentingFiles] = useState<Record<string, boolean>>({});
  const [showCustomVerifyCmd, setShowCustomVerifyCmd] = useState(false);
  const [customVerifyCmd, setCustomVerifyCmd] = useState("");

  const hasLoadedDiffs = patch.changedFiles.every(
    (file) => typeof file.diff === "string" || file.binary === true
  );

  useEffect(() => {
    if (isExpanded && !hasLoadedDiffs && onLoadDetail) {
      onLoadDetail(patch.subagentId);
    }
  }, [hasLoadedDiffs, isExpanded, onLoadDetail, patch.subagentId]);

  const appliedSet = new Set(patch.appliedFiles ?? []);
  const rollbackSet = new Set(patch.rollbackFiles ?? []);
  const remainingFiles = patch.changedFiles.filter(
    (file) => !patch.applied && !appliedSet.has(file.path)
  );
  const isBusy = Boolean(actionState?.busyAction);
  const statusPill = statusPillInfo(patch);
  const baseRevisionShort = patch.provenance.baseRevision
    ? patch.provenance.baseRevision.slice(0, 8)
    : null;

  const verification = patch.verification;
  const isVerificationCurrent =
    verification !== undefined && verification.patchDigest === patch.digest;
  const verificationPill = isVerificationCurrent
    ? verification.passed
      ? {
          label: `Verified · exit ${verification.exitCode ?? 0}`,
          className: "border-emerald-200 bg-emerald-50 text-emerald-800",
        }
      : {
          label: verification.timedOut
            ? "Verification timed out"
            : `Failed · exit ${verification.exitCode ?? "?"}`,
          className: "border-rose-200 bg-rose-50 text-rose-800",
        }
    : verification
      ? {
          label: "Verification stale",
          className: "border-amber-200 bg-amber-50 text-amber-900",
        }
      : {
          label: "Unverified",
          className: "border-neutral-200 bg-neutral-50 text-neutral-600",
        };

  const allComments = patch.comments ?? [];
  const patchLevelComments = allComments.filter((comment) => !comment.filePath);
  const commentsByFile = new Map<string, SubagentPatchComment[]>();
  for (const comment of allComments) {
    if (!comment.filePath) continue;
    const list = commentsByFile.get(comment.filePath) ?? [];
    list.push(comment);
    commentsByFile.set(comment.filePath, list);
  }

  const submitComment = async (body: string, filePath?: string): Promise<boolean> => {
    if (!onComment) return false;
    const result = await onComment(patch, body, filePath);
    return result !== false;
  };

  return (
    <article
      data-testid="patch-review-card"
      data-subagent-id={patch.subagentId}
      className="overflow-hidden rounded-[12px] border border-[var(--border-weak,rgba(0,0,0,0.09))] bg-[var(--surface-base,#ffffff)] text-[var(--text-strong,#161616)]"
    >
      <header className="flex flex-wrap items-start justify-between gap-2.5 border-b border-[var(--border-weak,rgba(0,0,0,0.06))] bg-[var(--surface-raised,#fafafa)] px-4 py-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-serif text-[17px] font-normal leading-tight tracking-[-0.015em] text-[var(--text-strong,#161616)]">
              {patch.role || "Implementer patch"}
            </h3>
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium tabular-nums ${statusPill.className}`}
            >
              {statusPill.label}
            </span>
            <span
              data-testid="patch-verification-badge"
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tabular-nums ${verificationPill.className}`}
            >
              <ShieldCheck size={11} />
              <span>{verificationPill.label}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-[var(--text-muted,#808080)] tabular-nums">
            <span
              data-testid="patch-base-revision"
              title={patch.provenance.baseRevision || "Snapshot without Git HEAD"}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.09))] bg-[var(--surface-base,#ffffff)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-weak,#5c5c5c)]"
            >
              <GitBranch size={11} />
              <span>
                {patch.provenance.mode}
                {baseRevisionShort ? ` · ${baseRevisionShort}` : " · no git HEAD"}
              </span>
            </span>
            {patch.version ? (
              <span
                data-testid="patch-version"
                className="inline-flex items-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.09))] bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[11px] text-[var(--text-weak,#5c5c5c)] tabular-nums"
              >
                v{patch.version}
              </span>
            ) : null}
            <span className="inline-flex items-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.09))] bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[11px] text-[var(--text-weak,#5c5c5c)] tabular-nums">
              {patch.changedFiles.length} {patch.changedFiles.length === 1 ? "file" : "files"}
            </span>
            <span
              title={`Patch digest ${patch.digest}`}
              className="font-mono text-[10.5px] text-[var(--text-muted,#808080)]"
            >
              #{patch.digest.slice(0, 8)}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {!patch.rejected && remainingFiles.length > 0 && onApply && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onApply(patch)}
              className="inline-flex items-center gap-1 rounded-full border-0 bg-[var(--text-strong,#171717)] px-3 py-1 text-[11.5px] font-medium text-[var(--surface-base,#ffffff)] transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              {actionState?.busyAction === "apply" && !actionState.busyFilePath ? (
                <LoaderCircle size={12} className="animate-spin" />
              ) : (
                <Check size={12} />
              )}
              <span>
                {appliedSet.size > 0 ? `Accept remaining (${remainingFiles.length})` : "Accept all"}
              </span>
            </button>
          )}
          {!patch.rejected && !patch.applied && onReject && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onReject(patch)}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-3 py-1 text-[11.5px] font-medium text-rose-700 transition-colors hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              {actionState?.busyAction === "reject" ? (
                <LoaderCircle size={12} className="animate-spin" />
              ) : (
                <XCircle size={12} />
              )}
              <span>Reject</span>
            </button>
          )}
          {rollbackSet.size > 0 && onRollback && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onRollback(patch)}
              className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11.5px] font-medium text-amber-900 transition-colors hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer tabular-nums"
            >
              {actionState?.busyAction === "rollback" && !actionState.busyFilePath ? (
                <LoaderCircle size={12} className="animate-spin" />
              ) : (
                <RotateCcw size={12} />
              )}
              <span>
                {rollbackSet.size < patch.changedFiles.length
                  ? `Rollback (${rollbackSet.size})`
                  : "Rollback"}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            aria-expanded={isExpanded}
            aria-label={isExpanded ? "Collapse patch details" : "Expand patch details"}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-weak,rgba(0,0,0,0.09))] bg-[var(--surface-base,#ffffff)] text-[var(--text-weak,#5c5c5c)] hover:bg-neutral-100 cursor-pointer"
          >
            <ChevronDown
              size={14}
              className={`transition-transform duration-150 ${isExpanded ? "rotate-180" : ""}`}
            />
          </button>
        </div>
      </header>

      {actionState?.error && (
        <div
          role="alert"
          className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-[12px] text-rose-800"
        >
          <p className="font-medium">{actionState.error}</p>
          {actionState.conflicts?.length ? (
            <p className="mt-0.5 font-mono text-[11px]">
              Conflicts: {actionState.conflicts.join(", ")}
            </p>
          ) : null}
        </div>
      )}

      {isExpanded && (
        <div className="divide-y divide-[var(--border-weak,rgba(0,0,0,0.06))]">
          {/* Independent verification panel */}
          <section
            aria-label="Independent verification"
            className="space-y-2 bg-[var(--surface-base,#ffffff)] px-4 py-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11.5px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)]">
                  Independent verification
                </span>
                {verification && (
                  <span className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-weak,#5c5c5c)] tabular-nums">
                    {verification.basis} · {formatShortTime(verification.verifiedAt)}
                  </span>
                )}
              </div>
              {!patch.rejected && onVerify && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setShowCustomVerifyCmd((prev) => !prev)}
                    className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] hover:bg-neutral-100 cursor-pointer"
                  >
                    {showCustomVerifyCmd ? "Hide command" : "Custom command"}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy || (patch.commandRuns.length === 0 && !customVerifyCmd.trim())}
                    onClick={() =>
                      void onVerify(
                        patch,
                        customVerifyCmd.trim() ? customVerifyCmd.trim() : undefined
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                  >
                    {actionState?.busyAction === "verify" ? (
                      <LoaderCircle size={11} className="animate-spin" />
                    ) : (
                      <Play size={11} />
                    )}
                    <span>{verification ? "Re-verify" : "Verify"}</span>
                  </button>
                </div>
              )}
            </div>

            {showCustomVerifyCmd && onVerify && !patch.rejected && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!customVerifyCmd.trim() || isBusy) return;
                  void onVerify(patch, customVerifyCmd.trim());
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={customVerifyCmd}
                  onChange={(e) => setCustomVerifyCmd(e.target.value)}
                  placeholder="e.g. npm test"
                  maxLength={1_000}
                  className="min-w-0 flex-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-3 py-1 font-mono text-[11.5px] text-[var(--text-strong,#161616)] focus:border-neutral-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isBusy || !customVerifyCmd.trim()}
                  className="rounded-full border-0 bg-[var(--text-strong,#171717)] px-3 py-1 text-[11px] font-medium text-[var(--surface-base,#ffffff)] hover:opacity-90 disabled:opacity-45 cursor-pointer"
                >
                  Run
                </button>
              </form>
            )}

            {verification ? (
              <div className="rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-[12px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <code className="font-mono text-[11.5px] text-[var(--text-strong,#161616)] break-all">
                    $ {verification.command}
                  </code>
                  <span
                    className={`rounded-full border px-2 py-0.5 font-mono text-[10.5px] font-medium tabular-nums ${
                      verification.passed
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-rose-200 bg-rose-50 text-rose-800"
                    }`}
                  >
                    exit {verification.exitCode ?? "?"}
                  </span>
                </div>
                {verification.outputSnippet && (
                  <pre className="mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-4 text-[var(--text-weak,#5c5c5c)]">
                    {verification.outputSnippet}
                  </pre>
                )}
              </div>
            ) : (
              <p className="text-[12px] text-[var(--text-muted,#808080)]">
                {patch.commandRuns.length > 0
                  ? "Ready to verify recorded command in a clean copy of the patched code."
                  : "No test command recorded by the implementer; enter a custom command to verify."}
              </p>
            )}
          </section>

          {/* Recorded command runs */}
          {patch.commandRuns.length > 0 && (
            <section aria-label="Implementer command runs" className="space-y-2 px-4 py-3">
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)]">
                <Terminal size={12} />
                <span>Implementer commands ({patch.commandRuns.length})</span>
              </div>
              <ul className="space-y-1.5" role="list">
                {patch.commandRuns.map((run, index) => (
                  <li
                    key={`${run.ranAt}-${index}`}
                    className="rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-[12px]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <code className="font-mono text-[11.5px] text-[var(--text-strong,#161616)] break-all">
                        $ {run.command}
                      </code>
                      <span
                        className={`rounded-full border px-2 py-0.5 font-mono text-[10.5px] font-medium tabular-nums ${
                          run.exitCode === 0 && !run.timedOut
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-rose-200 bg-rose-50 text-rose-800"
                        }`}
                      >
                        {run.timedOut ? "timed out" : `exit ${run.exitCode ?? "?"}`}
                      </span>
                    </div>
                    {run.outputSnippet && (
                      <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-4 text-[var(--text-weak,#5c5c5c)]">
                        {run.outputSnippet}
                      </pre>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Changed files & diffs */}
          <section
            aria-label="Changed files"
            className="divide-y divide-[var(--border-weak,rgba(0,0,0,0.06))]"
          >
            {patch.changedFiles.length === 0 ? (
              <p className="px-4 py-3 text-[12px] text-[var(--text-muted,#808080)]">
                No file edits were exported in this patch.
              </p>
            ) : (
              patch.changedFiles.map((file) => {
                const isOpen = expandedFiles[file.path] ?? false;
                const isApplied = patch.applied || appliedSet.has(file.path);
                const lineCounts = countDiffLines(file.diff);
                const fStatus = fileStatusBadge(file.status);
                const fileComments = commentsByFile.get(file.path) ?? [];
                const showCommentBox = commentingFiles[file.path] ?? false;
                const diffLines = file.diff ? file.diff.split("\n") : [];
                const sizeText = formatBytes(file.newBytes ?? file.baseBytes);

                return (
                  <div key={file.path} data-testid={`patch-file-${file.path}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 hover:bg-[var(--surface-raised,#fafafa)]">
                      <button
                        type="button"
                        onClick={() => {
                          setExpandedFiles((prev) => ({ ...prev, [file.path]: !isOpen }));
                          if (!isOpen && typeof file.diff !== "string" && onLoadDetail) {
                            onLoadDetail(patch.subagentId);
                          }
                        }}
                        aria-expanded={isOpen}
                        className="flex min-w-0 flex-1 items-center gap-2 border-0 bg-transparent p-0 text-left cursor-pointer"
                      >
                        <FileCode2
                          size={13.5}
                          className="shrink-0 text-[var(--text-muted,#808080)]"
                        />
                        <span className="truncate font-mono text-[12px] font-medium text-[var(--text-strong,#161616)]">
                          {file.path}
                        </span>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${fStatus.className}`}
                        >
                          {fStatus.label}
                        </span>
                        {(lineCounts.added > 0 || lineCounts.removed > 0) && (
                          <span className="shrink-0 inline-flex items-center gap-1 font-mono text-[11px] font-medium tabular-nums">
                            {lineCounts.added > 0 && (
                              <span className="text-emerald-700">+{lineCounts.added}</span>
                            )}
                            {lineCounts.removed > 0 && (
                              <span className="text-rose-700">-{lineCounts.removed}</span>
                            )}
                          </span>
                        )}
                        {sizeText && (
                          <span className="hidden sm:inline shrink-0 text-[10.5px] text-[var(--text-muted,#808080)] tabular-nums">
                            {sizeText}
                          </span>
                        )}
                        <ChevronDown
                          size={13}
                          className={`ml-auto shrink-0 text-[var(--text-muted,#808080)] transition-transform duration-150 ${
                            isOpen ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {isApplied ? (
                          <>
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-800">
                              <CheckCircle2 size={11} />
                              <span>Applied</span>
                            </span>
                            {rollbackSet.has(file.path) && onRollback && (
                              <button
                                type="button"
                                disabled={isBusy}
                                aria-label={`Rollback ${file.path}`}
                                onClick={() => void onRollback(patch, [file.path])}
                                className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                              >
                                {actionState?.busyAction === "rollback" &&
                                actionState.busyFilePath === file.path ? (
                                  <LoaderCircle size={11} className="animate-spin" />
                                ) : (
                                  <RotateCcw size={11} />
                                )}
                                <span>Rollback</span>
                              </button>
                            )}
                          </>
                        ) : !patch.rejected && onApply ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label={`Accept ${file.path}`}
                            onClick={() => void onApply(patch, [file.path])}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-strong,#161616)] hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                          >
                            {actionState?.busyAction === "apply" &&
                            actionState.busyFilePath === file.path ? (
                              <LoaderCircle size={11} className="animate-spin" />
                            ) : (
                              <Check size={11} />
                            )}
                            <span>Accept</span>
                          </button>
                        ) : null}
                        {onComment && (
                          <button
                            type="button"
                            aria-label={`Comment on ${file.path}`}
                            aria-expanded={showCommentBox}
                            onClick={() =>
                              setCommentingFiles((prev) => ({
                                ...prev,
                                [file.path]: !showCommentBox,
                              }))
                            }
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] hover:bg-neutral-100 tabular-nums cursor-pointer"
                          >
                            <MessageSquare size={11} />
                            <span>{fileComments.length > 0 ? fileComments.length : "Note"}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {isOpen && (
                      <div className="border-t border-[var(--border-weak,rgba(0,0,0,0.06))] bg-[var(--surface-raised,#fafafa)] px-3 py-2">
                        {typeof file.diff !== "string" ? (
                          <p className="text-[11.5px] text-[var(--text-muted,#808080)]">
                            {actionState?.busyAction === "detail"
                              ? "Loading diff…"
                              : "Diff preview is unavailable."}
                          </p>
                        ) : file.diff.length === 0 ? (
                          <p className="text-[11.5px] text-[var(--text-muted,#808080)]">
                            No textual line difference.
                          </p>
                        ) : (
                          <div className="max-h-64 overflow-auto font-mono text-[11.5px] leading-5 text-[var(--text-strong,#161616)]">
                            <table className="w-full border-collapse">
                              <tbody>
                                {diffLines.map((line, lineIdx) => {
                                  const isHunk = line.startsWith("@@");
                                  const isAdd =
                                    !isHunk && line.startsWith("+") && !line.startsWith("+++");
                                  const isDel =
                                    !isHunk && line.startsWith("-") && !line.startsWith("---");
                                  const rowClass = isHunk
                                    ? "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-muted,#808080)]"
                                    : isAdd
                                      ? "bg-emerald-500/10 text-emerald-900"
                                      : isDel
                                        ? "bg-rose-500/10 text-rose-900"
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
                      </div>
                    )}

                    {(showCommentBox || fileComments.length > 0) && onComment && (
                      <div className="border-t border-[var(--border-weak,rgba(0,0,0,0.06))] bg-[var(--surface-raised,#fafafa)] px-4 py-2">
                        <CommentThread
                          comments={fileComments}
                          placeholder={`Comment on ${file.path}…`}
                          disabled={false}
                          busy={
                            actionState?.busyAction === "comment" &&
                            actionState.busyFilePath === file.path
                          }
                          onSubmit={(body) => submitComment(body, file.path)}
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </section>

          {onRequestRevision && !patch.rejected && !patch.applied && appliedSet.size === 0 && (
            <PatchRevisionRequest
              patch={patch}
              busy={actionState?.busyAction === "revision"}
              disabled={isBusy}
              onSubmit={async (note) => (await onRequestRevision(patch, note)) !== false}
            />
          )}
          <PatchVersionHistory patch={patch} />

          {/* Patch-level review comments */}
          {onComment && (
            <section
              aria-label="Patch review comments"
              className="space-y-2 bg-[var(--surface-raised,#fafafa)] px-4 py-3"
            >
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)]">
                <MessageSquare size={12} />
                <span>Review comments ({patchLevelComments.length})</span>
              </div>
              <CommentThread
                comments={patchLevelComments}
                placeholder="Add a review note for this patch…"
                disabled={false}
                busy={actionState?.busyAction === "comment" && !actionState.busyFilePath}
                onSubmit={(body) => submitComment(body)}
              />
            </section>
          )}
        </div>
      )}
    </article>
  );
};
