import React, { useMemo, useState } from "react";
import type { ChatElicitationValue, WorkspaceApprovalItem } from "@charan-interiors/contracts";
import { ElicitationFormPanel } from "./ElicitationFormPanel";
import { formatApprovalDestination, formatApprovalSpend } from "../state/approvalInbox";
import { moveFocusInContainer } from "../state/workspaceKeyboard";

export type ApprovalInboxFilter = "all" | "permission" | "patch_review";

export type InboxPermissionDecision = "approve_once" | "approve_for_run" | "deny";

export interface ApprovalInboxPanelProps {
  approvals: readonly WorkspaceApprovalItem[];
  busyId?: string | null | undefined;
  errorMessage?: string | null | undefined;
  /** `formValues` accompanies an approval only when the item carries a connector's form. */
  onResolvePermission?: (
    item: WorkspaceApprovalItem,
    decision: InboxPermissionDecision,
    formValues?: Record<string, ChatElicitationValue>
  ) => void;
  onApplyPatch?: (item: WorkspaceApprovalItem) => void;
  onRejectPatch?: (item: WorkspaceApprovalItem) => void;
  onOpenApproval?: (item: WorkspaceApprovalItem) => void;
}

const KIND_LABELS: Record<WorkspaceApprovalItem["kind"], string> = {
  permission: "Permission",
  patch_review: "Patch review",
};

const KIND_PILL_CLASSES: Record<WorkspaceApprovalItem["kind"], string> = {
  permission: "bg-amber-500/15 text-amber-700",
  patch_review: "bg-sky-500/15 text-sky-700",
};

/**
 * Grouped approval inbox in the sidebar combining live tool permission prompts
 * and unreviewed child patches, with direct resolve/apply/reject actions.
 */
export const ApprovalInboxPanel: React.FC<ApprovalInboxPanelProps> = ({
  approvals,
  busyId,
  errorMessage,
  onResolvePermission,
  onApplyPatch,
  onRejectPatch,
  onOpenApproval,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [filter, setFilter] = useState<ApprovalInboxFilter>("all");

  const counts = useMemo(
    () => ({
      all: approvals.length,
      permission: approvals.filter((item) => item.kind === "permission").length,
      patch_review: approvals.filter((item) => item.kind === "patch_review").length,
    }),
    [approvals]
  );

  const visible = useMemo(
    () => (filter === "all" ? approvals : approvals.filter((item) => item.kind === filter)),
    [approvals, filter]
  );

  if (approvals.length === 0) return null;

  return (
    <section aria-label="Approval inbox" className="mb-2.5" data-testid="approval-inbox">
      <button
        type="button"
        onClick={() => setExpanded((previous) => !previous)}
        aria-expanded={expanded}
        className="flex w-full cursor-pointer items-center justify-between border-0 bg-transparent px-2 py-1 text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)]"
      >
        <span className="inline-flex items-center gap-1.5">
          <span>Approvals</span>
          <span
            data-testid="approval-inbox-count"
            className="rounded-full bg-amber-500/15 px-1.5 py-0.2 text-[10px] font-semibold text-amber-700 tabular-nums"
          >
            {counts.all}
          </span>
        </span>
        <span>{expanded ? "−" : "+"}</span>
      </button>

      {expanded && (
        <div className="space-y-1.5 px-1">
          <div
            role="group"
            aria-label="Approval kind filter"
            onKeyDown={(event) =>
              moveFocusInContainer(event.currentTarget, "button", event, "horizontal")
            }
            className="flex flex-wrap gap-1"
          >
            {(
              [
                { value: "all", label: "All" },
                { value: "permission", label: "Permissions" },
                { value: "patch_review", label: "Patches" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.value}
                type="button"
                aria-pressed={filter === tab.value}
                data-testid={`approval-filter-${tab.value}`}
                onClick={() => setFilter(tab.value)}
                className={`inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border-0 px-2 text-[11px] font-medium transition-colors ${
                  filter === tab.value
                    ? "bg-[var(--text-strong,#171717)] text-[var(--surface-base,#ffffff)]"
                    : "bg-[var(--surface-inset)] text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#171717)]"
                }`}
              >
                {tab.label}
                <span className="tabular-nums opacity-70">{counts[tab.value]}</span>
              </button>
            ))}
          </div>

          {errorMessage && (
            <p
              role="alert"
              className="rounded-md bg-rose-500/15 px-2 py-1 text-[11px] text-rose-500"
            >
              {errorMessage}
            </p>
          )}

          {visible.length === 0 ? (
            <p className="px-1 py-1 text-[12px] text-[var(--text-muted,#808080)]">
              No pending approvals match this filter.
            </p>
          ) : (
            <ol
              className="space-y-1.5"
              aria-label="Pending approvals"
              onKeyDown={(event) =>
                moveFocusInContainer(
                  event.currentTarget,
                  '[data-testid^="approval-item-"]',
                  event,
                  "vertical"
                )
              }
            >
              {visible.map((item) => {
                const isBusy = busyId === item.id;
                const shownResources = item.affectedResources.slice(0, 3);
                const extraResources = Math.max(
                  0,
                  (item.totalFilesCount ?? item.affectedResources.length) - shownResources.length
                );
                return (
                  <li
                    key={item.id}
                    tabIndex={0}
                    data-testid={`approval-item-${item.kind}`}
                    className="rounded-lg border border-[var(--border-weak,rgba(0,0,0,0.08))] bg-[var(--surface-raised,#fafafa)] px-2.5 py-2 text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={`inline-flex shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${KIND_PILL_CLASSES[item.kind]}`}
                      >
                        {KIND_LABELS[item.kind]}
                      </span>
                      <span className="min-w-0 truncate text-[11px] text-[var(--text-muted,#808080)]">
                        {item.requester} · {item.conversationTitle}
                      </span>
                    </div>

                    <div className="mt-1 font-medium text-[var(--text-strong,#171717)]">
                      {item.title}
                    </div>
                    {item.summary && (
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--text-weak,#5c5c5c)]">
                        {item.summary}
                      </p>
                    )}

                    {shownResources.length > 0 && (
                      <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-[var(--text-weak,#5c5c5c)]">
                        {shownResources.map((res) => (
                          <code
                            key={res}
                            className="max-w-full truncate rounded bg-[var(--surface-inset)] px-1 py-0.5 font-mono text-[10px] text-[var(--text-strong)]"
                          >
                            {res}
                          </code>
                        ))}
                        {extraResources > 0 && (
                          <span className="text-[10px] text-[var(--text-muted,#808080)]">
                            +{extraResources} more
                          </span>
                        )}
                      </div>
                    )}

                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[10px] text-[var(--text-muted,#808080)]">
                      <span>{formatApprovalDestination(item)}</span>
                      <span className="tabular-nums">{formatApprovalSpend(item.spend)}</span>
                    </div>

                    {item.kind === "permission" && item.form ? (
                      <div className="mt-2">
                        <ElicitationFormPanel
                          compact
                          fields={item.form.fields}
                          disabled={isBusy}
                          onDecline={() => onResolvePermission?.(item, "deny")}
                          onSubmit={(formValues) =>
                            onResolvePermission?.(item, "approve_once", formValues)
                          }
                        />
                      </div>
                    ) : (
                      <div className="mt-2 flex flex-wrap items-center gap-1">
                        {item.kind === "permission" ? (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onResolvePermission?.(item, "approve_once")}
                              className="cursor-pointer rounded-md border-0 bg-[var(--text-strong,#171717)] px-2 py-1 text-[11px] font-medium text-[var(--surface-base,#ffffff)] disabled:opacity-50"
                            >
                              Approve once
                            </button>
                            {/* A connector's own question is answered once and never remembered. */}
                            {item.oneTime ? null : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => onResolvePermission?.(item, "approve_for_run")}
                                className="cursor-pointer rounded-md border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base)] px-2 py-1 text-[11px] font-medium text-[var(--text-strong,#171717)] disabled:opacity-50"
                              >
                                Approve for run
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onResolvePermission?.(item, "deny")}
                              className="cursor-pointer rounded-md border-0 bg-transparent px-2 py-1 text-[11px] font-medium text-rose-500 hover:bg-rose-500/15 disabled:opacity-50"
                            >
                              Deny
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onApplyPatch?.(item)}
                              className="cursor-pointer rounded-md border-0 bg-[var(--text-strong,#171717)] px-2 py-1 text-[11px] font-medium text-[var(--surface-base,#ffffff)] disabled:opacity-50"
                            >
                              Accept all
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onRejectPatch?.(item)}
                              className="cursor-pointer rounded-md border-0 bg-transparent px-2 py-1 text-[11px] font-medium text-rose-500 hover:bg-rose-500/15 disabled:opacity-50"
                            >
                              Reject
                            </button>
                            <a
                              href={item.deepLink}
                              onClick={(event) => {
                                event.preventDefault();
                                onOpenApproval?.(item);
                              }}
                              className="ml-auto text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] underline-offset-2 hover:underline"
                            >
                              Open
                            </a>
                          </>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}
    </section>
  );
};
