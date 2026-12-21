import React from "react";
import { ShieldAlert } from "lucide-react";
import type { ChatElicitationValue, ChatPermissionRequest } from "@charan-interiors/contracts";
import { ElicitationFormPanel } from "./ElicitationFormPanel";
import {
  OPENCODE_QUESTION_CONTRAST_BTN,
  OPENCODE_QUESTION_GHOST_BTN,
} from "./intelligent-ui/OpenCodeQuestionCard";
import { formatPermissionActionKindLabel, type PermissionDecision } from "../state/permissionGate";

interface SubagentApprovalBarProps {
  request: ChatPermissionRequest;
  /** Receives the id of the request this bar shows, not whichever one is pending at click time. */
  onDecision: (
    decision: PermissionDecision,
    permissionId?: string,
    formValues?: Record<string, ChatElicitationValue>
  ) => void;
  /** Tighter spacing for the agent row in the chat; the inspector uses the roomier layout. */
  compact?: boolean;
}

/**
 * Allow once / Deny for one subagent's pending permission request, shown on that agent so the
 * user can unblock it without leaving its row or its full view. Sibling agents keep running.
 */
export function SubagentApprovalBar({
  request,
  onDecision,
  compact = false,
}: SubagentApprovalBarProps) {
  const actionLabel = formatPermissionActionKindLabel(request.actionKind);
  return (
    <div
      role="group"
      aria-label={`Approval for ${request.subagentName ?? "subagent"}: ${request.title}`}
      data-testid="subagent-approval-bar"
      data-permission-id={request.id}
      className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 rounded-[8px] border border-amber-500/40 bg-[var(--surface-raised,#fafafa)] ${
        compact ? "px-2.5 py-1.5" : "px-3 py-2.5"
      }`}
    >
      <ShieldAlert
        size={14}
        strokeWidth={1.8}
        aria-hidden="true"
        className="shrink-0 text-amber-700"
      />
      <span className="min-w-[min(100%,16rem)] flex-1 text-[12.5px] leading-5 text-[var(--text-weak,#5c5c5c)]">
        <span className="font-[530] text-[var(--text-strong,#161616)]">{request.title}</span>
        <span aria-hidden="true"> · </span>
        <span>{actionLabel}</span>
        {request.target ? (
          <code className="ml-1.5 break-all rounded-[4px] bg-[var(--surface-inset,#f2f2f2)] px-1 py-0.5 font-mono text-[11.5px] text-[var(--text-strong,#161616)]">
            {request.target}
          </code>
        ) : null}
      </span>
      {request.form ? (
        <ElicitationFormPanel
          fields={request.form.fields}
          compact={compact}
          onDecline={() => onDecision("decline", request.id)}
          onSubmit={(formValues) => onDecision("approve_once", request.id, formValues)}
        />
      ) : (
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            data-testid="subagent-approval-deny"
            onClick={() => onDecision("decline", request.id)}
            className={`${OPENCODE_QUESTION_GHOST_BTN} px-2 py-1 text-[12px]`}
          >
            Deny
          </button>
          <button
            type="button"
            data-testid="subagent-approval-allow"
            onClick={() => onDecision("approve_once", request.id)}
            className={`${OPENCODE_QUESTION_CONTRAST_BTN} px-2.5 py-1 text-[12px]`}
          >
            Allow once
          </button>
        </span>
      )}
    </div>
  );
}
