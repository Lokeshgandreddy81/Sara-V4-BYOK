import React, { useState } from "react";
import { History, LoaderCircle, Undo2 } from "lucide-react";
import type { SubagentPatchPreviewRecord, SubagentPatchVersion } from "@charan-interiors/contracts";

const PILL =
  "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums";
const NEUTRAL_PILL = `${PILL} border-[var(--border-weak,rgba(0,0,0,0.09))] bg-[var(--surface-base,#ffffff)] text-[var(--text-weak,#5c5c5c)]`;

const OUTCOME_LABELS: Record<
  SubagentPatchVersion["outcome"],
  { label: string; className: string }
> = {
  superseded: {
    label: "Superseded",
    className: "border-neutral-200 bg-neutral-50 text-neutral-600",
  },
  revision_requested: {
    label: "Revision requested",
    className: "border-amber-200 bg-amber-50 text-amber-900",
  },
  applied: { label: "Applied", className: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  rejected: { label: "Rejected", className: "border-rose-200 bg-rose-50 text-rose-800" },
  rolled_back: { label: "Rolled back", className: "border-amber-200 bg-amber-50 text-amber-900" },
};

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function verificationLabel(verification: SubagentPatchVersion["verification"]): string {
  if (!verification) return "Unverified";
  return verification.passed
    ? `Verified · exit ${verification.exitCode ?? 0}`
    : `Failed · exit ${verification.exitCode ?? "?"}`;
}

/** The current version plus summaries of earlier ones, newest first. */
export function PatchVersionHistory({ patch }: { patch: SubagentPatchPreviewRecord }) {
  const history = patch.history ?? [];
  if (history.length === 0) return null;
  const current = patch.version ?? history.length + 1;
  return (
    <section
      aria-label="Version history"
      data-testid="patch-version-history"
      className="space-y-2 bg-[var(--surface-base,#ffffff)] px-4 py-3"
    >
      <div className="flex items-center gap-1.5 text-[11.5px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)]">
        <History size={12} />
        <span>
          Versions <span className="tabular-nums">({history.length + 1})</span>
        </span>
      </div>
      <ol className="divide-y divide-[var(--border-weak,rgba(0,0,0,0.06))] border-y border-[var(--border-weak,rgba(0,0,0,0.06))]">
        <li
          data-testid="patch-version-row"
          data-version={current}
          className="flex flex-wrap items-center gap-2 py-2 text-[12.5px]"
        >
          <span className={NEUTRAL_PILL}>v{current}</span>
          <span className={`${PILL} border-neutral-900 bg-neutral-900 text-white`}>Current</span>
          <span
            title={patch.digest}
            className="font-mono text-[11px] text-[var(--text-muted,#808080)]"
          >
            #{patch.digest.slice(0, 8)}
          </span>
          <span className="ml-auto text-[11px] tabular-nums text-[var(--text-muted,#808080)]">
            {formatTime(patch.exportedAt)}
          </span>
        </li>
        {[...history].reverse().map((entry) => {
          const outcome = OUTCOME_LABELS[entry.outcome];
          return (
            <li
              key={`${entry.version}-${entry.digest}`}
              data-testid="patch-version-row"
              data-version={entry.version}
              className="space-y-1 py-2 text-[12.5px]"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className={NEUTRAL_PILL}>v{entry.version}</span>
                <span className={`${PILL} ${outcome.className}`}>{outcome.label}</span>
                <span
                  title={entry.digest}
                  className="font-mono text-[11px] text-[var(--text-muted,#808080)]"
                >
                  #{entry.digest.slice(0, 8)}
                </span>
                {entry.baseRevision ? (
                  <span
                    title={entry.baseRevision}
                    className="font-mono text-[11px] text-[var(--text-muted,#808080)]"
                  >
                    base {entry.baseRevision.slice(0, 8)}
                  </span>
                ) : null}
                <span className="text-[11px] tabular-nums text-[var(--text-weak,#5c5c5c)]">
                  {entry.files.length} {entry.files.length === 1 ? "file" : "files"} ·{" "}
                  {verificationLabel(entry.verification)}
                  {entry.commentsCount > 0 ? ` · ${entry.commentsCount} comments` : ""}
                </span>
                <span className="ml-auto text-[11px] tabular-nums text-[var(--text-muted,#808080)]">
                  {formatTime(entry.exportedAt)}
                </span>
              </div>
              {entry.revisionRequest ? (
                <p className="text-[12px] leading-4 text-[var(--text-weak,#5c5c5c)]">
                  Revision note: {entry.revisionRequest.note}
                </p>
              ) : null}
              <ul className="flex flex-wrap gap-1">
                {entry.files.map((file) => (
                  <li
                    key={file.path}
                    title={file.newSha256 ? `sha256 ${file.newSha256}` : undefined}
                    className="rounded-full border border-[var(--border-weak,rgba(0,0,0,0.09))] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-weak,#5c5c5c)]"
                  >
                    {file.status === "deleted" ? "−" : file.status === "added" ? "+" : "~"}{" "}
                    {file.path}
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Sends the current version back to the child with a note. */
export function PatchRevisionRequest({
  patch,
  busy,
  disabled,
  onSubmit,
}: {
  patch: SubagentPatchPreviewRecord;
  busy: boolean;
  disabled: boolean;
  onSubmit: (note: string) => Promise<boolean>;
}) {
  const [note, setNote] = useState("");
  if (patch.revisionRequest) {
    return (
      <section
        aria-label="Revision request"
        data-testid="patch-revision-request"
        className="bg-amber-50 px-4 py-3 text-[12.5px] text-amber-900"
      >
        <p className="font-medium">Sent back for revision</p>
        <p className="mt-0.5 whitespace-pre-wrap break-words">{patch.revisionRequest.note}</p>
      </section>
    );
  }
  const canSend = !disabled && !busy && note.trim().length > 0;
  return (
    <section
      aria-label="Request revision"
      className="space-y-2 bg-[var(--surface-raised,#fafafa)] px-4 py-3"
    >
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSend) return;
          void onSubmit(note.trim()).then((sent) => {
            if (sent) setNote("");
          });
        }}
      >
        <textarea
          aria-label="Revision note"
          placeholder="What should the agent change?"
          value={note}
          maxLength={2_000}
          rows={2}
          onChange={(event) => setNote(event.target.value)}
          className="min-h-[2.5rem] flex-1 resize-y rounded-[10px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-3 py-2 text-[12.5px] text-[var(--text-strong,#161616)] focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/30"
        />
        <button
          type="submit"
          disabled={!canSend}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11.5px] font-medium text-amber-900 transition-colors hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
        >
          {busy ? <LoaderCircle size={12} className="animate-spin" /> : <Undo2 size={12} />}
          <span>Request revision</span>
        </button>
      </form>
    </section>
  );
}
