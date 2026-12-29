import React from "react";
import type {
  SubagentAttemptRecord,
  SubagentContextManifest,
  SubagentEffectiveAccess,
  SubagentSteeringReceipt,
} from "@charan-interiors/contracts";
import { formatModelProviderTag } from "../state/workspaceNavigation";
import { formatSubagentDuration } from "./subagentDuration";

const SECTION_HEADING = "font-medium text-neutral-950";
const PILL =
  "inline-flex shrink-0 items-center rounded-full border border-[var(--border-weak,#e5e5e5)] px-2 py-0.5 text-[11px] leading-4 text-[var(--text-weak,#5c5c5c)]";
const ROW_LIST = "divide-y divide-neutral-100 border-y border-neutral-100";

const WORKSPACE_MODE_LABELS: Record<
  NonNullable<SubagentContextManifest["workspaceMode"]>,
  string
> = {
  inherit: "Shared workspace",
  snapshot: "Snapshot",
  worktree: "Worktree",
};

const UNCOMMITTED_LABELS: Record<
  NonNullable<SubagentContextManifest["uncommittedChanges"]>,
  string
> = {
  copied: "Copied",
  excluded: "Excluded",
  shared: "Shared",
};

const FILESYSTEM_LABELS: Record<NonNullable<SubagentEffectiveAccess["workspace"]>, string> = {
  inherit: "Shared workspace",
  "isolated-preview": "Isolated preview",
  "read-only": "Read-only",
  none: "None",
};

const RECEIPT_LABELS: Record<SubagentSteeringReceipt["status"], string> = {
  accepted: "Accepted",
  delivered: "Delivered",
  applied: "Applied",
  failed: "Failed",
};

const ATTEMPT_KIND_LABELS: Record<SubagentAttemptRecord["kind"], string> = {
  initial: "initial",
  retry: "retry",
  followup: "follow-up",
  recovery: "recovery",
};

function formatClock(timestamp: number): { label: string; iso: string } {
  const date = new Date(timestamp);
  return {
    label: date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    iso: date.toISOString(),
  };
}

function Timestamp({ value }: { value: number }) {
  const { label, iso } = formatClock(value);
  return (
    <time dateTime={iso} title={iso} className="tabular-nums">
      {label}
    </time>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-[13px] leading-5">
      <dt className="shrink-0 text-[var(--text-weak,#5c5c5c)]">{label}</dt>
      <dd className="min-w-0 text-right text-[var(--text-strong,#161616)]">{children}</dd>
    </div>
  );
}

function allowed(value: boolean | undefined): string | null {
  if (value === undefined) return null;
  return value ? "Allowed" : "Disabled";
}

export function ModelProviderPill(props: {
  modelId?: string | undefined;
  catalogModelId?: string | undefined;
  providerId?: string | null | undefined;
}) {
  const tag = formatModelProviderTag(props);
  if (!tag) return null;
  return (
    <span
      data-testid="child-model-provider"
      title={tag}
      className={`${PILL} max-w-[16rem] truncate`}
    >
      {tag}
    </span>
  );
}

export function ContextManifestSection({
  manifest,
  resolveAgentName,
}: {
  manifest?: SubagentContextManifest | undefined;
  resolveAgentName: (agentId: string) => string;
}) {
  if (!manifest) return null;
  const revision = manifest.baseRevision;
  const rows: Array<[string, React.ReactNode]> = [];
  if (manifest.workspaceMode)
    rows.push(["Workspace", WORKSPACE_MODE_LABELS[manifest.workspaceMode]]);
  if (revision) {
    rows.push([
      "Base revision",
      <code key="rev" title={revision} className="font-mono text-[12px] tabular-nums">
        {revision.slice(0, 12)}
      </code>,
    ]);
  }
  if (manifest.uncommittedChanges) {
    rows.push(["Uncommitted changes", UNCOMMITTED_LABELS[manifest.uncommittedChanges]]);
  }
  if (manifest.handoffFrom?.length) {
    rows.push(["Handoff from", manifest.handoffFrom.map(resolveAgentName).join(", ")]);
  }
  if (manifest.attachedDocuments?.length) {
    rows.push(["Attached documents", manifest.attachedDocuments.join(", ")]);
  }
  if (manifest.scratchFiles?.length) {
    rows.push(["Scratch files", manifest.scratchFiles.join(", ")]);
  }
  if (rows.length === 0 && !manifest.delegatedInstruction) return null;
  return (
    <section aria-label="Context manifest" className="space-y-1.5">
      <h3 className={SECTION_HEADING}>Context manifest</h3>
      {rows.length > 0 ? (
        <dl className={ROW_LIST}>
          {rows.map(([label, value]) => (
            <DetailRow key={label} label={label}>
              {value}
            </DetailRow>
          ))}
        </dl>
      ) : null}
      {manifest.delegatedInstruction ? (
        <details className="text-[13px] leading-5">
          <summary className="cursor-pointer text-[var(--text-weak,#5c5c5c)]">
            Delegated scope
          </summary>
          <p className="mt-1 whitespace-pre-wrap break-words text-[var(--text-strong,#161616)]">
            {manifest.delegatedInstruction}
          </p>
        </details>
      ) : null}
    </section>
  );
}

export function EffectiveAccessSection({
  access,
}: {
  access?: SubagentEffectiveAccess | undefined;
}) {
  if (!access) return null;
  const rows: Array<[string, string]> = [];
  if (access.workspace) rows.push(["Filesystem", FILESYSTEM_LABELS[access.workspace]]);
  const shell = allowed(access.canRunCommands);
  if (shell) rows.push(["Shell commands", shell]);
  if (access.changesApplied) {
    rows.push([
      "Changes applied",
      access.changesApplied === "after-review" ? "After review" : "None",
    ]);
  }
  if (access.browsing) {
    rows.push([
      "Browsing",
      access.browsing === "approval-per-origin" ? "Per-origin approval" : "Disabled",
    ]);
  }
  const web = allowed(access.canSearchWeb);
  if (web) rows.push(["Web search", web]);
  const mcp = allowed(access.canUseMcp);
  if (mcp) rows.push(["MCP tools", mcp]);
  const delegation = allowed(access.canDelegate);
  if (delegation) rows.push(["Delegation", delegation]);
  return (
    <section aria-label="Effective access" className="space-y-1.5">
      <h3 className={SECTION_HEADING}>Effective access</h3>
      {rows.length > 0 ? (
        <dl className={ROW_LIST}>
          {rows.map(([label, value]) => (
            <DetailRow key={label} label={label}>
              {value}
            </DetailRow>
          ))}
        </dl>
      ) : null}
      {access.tools.length > 0 ? (
        <ul aria-label="Allowed tools" className="flex flex-wrap gap-1 pt-1">
          {access.tools.map((tool) => (
            <li key={tool} className={`${PILL} font-mono`}>
              {tool}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function AttemptHistorySection({
  attempts,
}: {
  attempts?: readonly SubagentAttemptRecord[] | undefined;
}) {
  if (!attempts?.length) return null;
  const ordered = [...attempts].sort((a, b) => a.attemptNumber - b.attemptNumber);
  return (
    <section aria-label="Attempt history" className="space-y-1.5">
      <h3 className={SECTION_HEADING}>Attempt history</h3>
      <ol className={ROW_LIST}>
        {ordered.map((attempt) => {
          const tag = formatModelProviderTag(attempt);
          const durationSeconds =
            typeof attempt.finishedAt === "number" && attempt.finishedAt >= attempt.startedAt
              ? Math.round((attempt.finishedAt - attempt.startedAt) / 1_000)
              : null;
          const note = attempt.error ?? attempt.summary;
          return (
            <li
              key={attempt.id}
              data-testid="child-attempt"
              className="space-y-0.5 py-2 text-[13px] leading-5"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="shrink-0 font-medium tabular-nums text-[var(--text-strong,#161616)]">
                  #{attempt.attemptNumber} {ATTEMPT_KIND_LABELS[attempt.kind]}
                </span>
                <span className="shrink-0 text-[11px] font-medium text-[var(--text-muted,#808080)]">
                  {attempt.status.replaceAll("_", " ")}
                </span>
                {tag ? <span className="truncate text-[11px] text-neutral-500">{tag}</span> : null}
                <span className="ml-auto shrink-0 text-[11px] tabular-nums text-[var(--text-muted,#808080)]">
                  <Timestamp value={attempt.startedAt} />
                  {durationSeconds !== null ? ` · ${formatSubagentDuration(durationSeconds)}` : ""}
                </span>
              </div>
              {note ? (
                <p
                  className={`break-words text-[12px] leading-4 ${attempt.error ? "text-[color-mix(in_srgb,#dc2626_65%,var(--text-strong))]" : "text-[var(--text-weak,#5c5c5c)]"}`}
                >
                  {note}
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function SteeringReceiptsSection({
  receipts,
}: {
  receipts?: readonly SubagentSteeringReceipt[] | undefined;
}) {
  if (!receipts?.length) return null;
  const ordered = [...receipts].sort((a, b) => a.createdAt - b.createdAt);
  return (
    <section aria-label="Steering receipts" className="space-y-1.5">
      <h3 className={SECTION_HEADING}>Steering receipts</h3>
      <ol className={ROW_LIST}>
        {ordered.map((receipt) => (
          <li
            key={receipt.id}
            data-testid="child-steering-receipt"
            data-receipt-status={receipt.status}
            className="space-y-0.5 py-2 text-[13px] leading-5"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className={PILL}>{RECEIPT_LABELS[receipt.status]}</span>
              <span
                className="min-w-0 flex-1 truncate text-[var(--text-strong,#161616)]"
                title={receipt.message}
              >
                {receipt.message}
              </span>
              <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-muted,#808080)]">
                <Timestamp value={receipt.updatedAt ?? receipt.createdAt} />
              </span>
            </div>
            {receipt.detail ? (
              <p className="text-[12px] leading-4 text-[var(--text-weak,#5c5c5c)]">
                {receipt.detail}
              </p>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
