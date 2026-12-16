import React, { useState } from "react";
import type { WorkspaceChildSession } from "@charan-interiors/contracts";
import {
  WORKSPACE_BUCKET_LABELS,
  formatActivityAge,
  withAgentsPane,
  type ConversationAgentGroup,
} from "../state/workspaceNavigation";
import { moveFocusInContainer } from "../state/workspaceKeyboard";
import {
  WORKSPACE_BUCKET_DOT_CLASSES,
  workspaceSessionDotClass,
} from "../state/workspaceStatusDots";

const COLLAPSED_LIMIT = 5;

function describeGroup(group: ConversationAgentGroup): string {
  const total = `${group.sessions.length} ${group.sessions.length === 1 ? "agent" : "agents"}`;
  const parts = [total];
  const working = group.liveCount - group.awaitingApprovalCount;
  if (working > 0) parts.push(`${working} working`);
  if (group.awaitingApprovalCount > 0) parts.push(`${group.awaitingApprovalCount} need approval`);
  return parts.join(" · ");
}

/** The dot-and-count pill on a chat row that has agents; opens that chat's agents workspace. */
export function SidebarAgentCount({
  group,
  onOpen,
}: {
  group: ConversationAgentGroup;
  onOpen: () => void;
}) {
  const label = describeGroup(group);
  return (
    <button
      type="button"
      data-testid="sidebar-agent-count"
      data-status-bucket={group.bucket}
      aria-label={`Open agents workspace · ${label}`}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
      // The pill is drawn on the inner span: phones give every button a 46px touch target,
      // which would otherwise blow the pill up into a large circle.
      className="group/pill inline-flex shrink-0 items-center justify-center rounded-full border-0 bg-transparent p-0 text-[10.5px] font-medium tabular-nums text-[var(--text-weak,#5c5c5c)] focus-visible:outline-none cursor-pointer"
    >
      <span className="inline-flex h-5 items-center gap-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-[var(--surface-base,#ffffff)] px-1.5 transition-colors group-hover/pill:text-[var(--text-strong,#171717)] group-focus-visible/pill:ring-2 group-focus-visible/pill:ring-neutral-400">
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 rounded-full ${WORKSPACE_BUCKET_DOT_CLASSES[group.bucket]}`}
        />
        <span>{group.sessions.length}</span>
      </span>
    </button>
  );
}

/**
 * Agents nested under the chat that started them. Rows carry only what the parent row does not
 * already say: a status dot, the agent's role and how long ago it last moved.
 */
export function SidebarAgentList({
  conversationTitle,
  group,
  activeChildId,
  onOpenSession,
  now = Date.now(),
}: {
  conversationTitle: string;
  group: ConversationAgentGroup;
  activeChildId?: string | null | undefined;
  onOpenSession: (session: WorkspaceChildSession) => void;
  now?: number;
}) {
  const [showAll, setShowAll] = useState(false);
  const hiddenCount = Math.max(0, group.sessions.length - COLLAPSED_LIMIT);
  // The open child always stays visible, even past the collapsed limit.
  const visible =
    showAll || hiddenCount === 0
      ? group.sessions
      : group.sessions.filter(
          (session, index) => index < COLLAPSED_LIMIT || session.id === activeChildId
        );
  return (
    <div className="mb-1 ml-3.5 mt-0.5 border-l border-[var(--border-weak,rgba(0,0,0,0.08))] pl-2">
      <ol
        data-testid="sidebar-agent-list"
        aria-label={`Agents in ${conversationTitle}`}
        className="space-y-0.5"
        onKeyDown={(event) =>
          moveFocusInContainer(
            event.currentTarget,
            '[data-testid="workspace-session-row"]',
            event,
            "vertical"
          )
        }
      >
        {visible.map((session) => {
          const isActive = session.id === activeChildId;
          return (
            <li key={session.id}>
              <a
                href={withAgentsPane(session.deepLink)}
                data-testid="workspace-session-row"
                data-child-id={session.id}
                data-status-bucket={session.statusBucket}
                data-agent-status={session.status}
                aria-current={isActive ? "true" : undefined}
                title={session.objective ? `${session.role} · ${session.objective}` : session.role}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                  event.preventDefault();
                  onOpenSession(session);
                }}
                className={`flex h-[26px] min-w-0 items-center gap-1.5 rounded-[5px] px-2 text-[12px] no-underline outline-none transition-colors focus-visible:ring-2 focus-visible:ring-neutral-400 ${
                  isActive
                    ? "bg-[var(--surface-inset,#e7e7e7)] font-medium text-[var(--text-strong,#171717)]"
                    : "text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,#f0f0f0)] hover:text-[var(--text-strong,#171717)]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${workspaceSessionDotClass(session)}`}
                />
                <span className="sr-only">{WORKSPACE_BUCKET_LABELS[session.statusBucket]}: </span>
                <span className="min-w-0 flex-1 truncate">{session.role}</span>
                <time
                  dateTime={new Date(session.updatedAt).toISOString()}
                  className="shrink-0 text-[11px] tabular-nums text-[var(--text-muted,#808080)]"
                >
                  {formatActivityAge(session.updatedAt, now)}
                </time>
              </a>
            </li>
          );
        })}
      </ol>
      {hiddenCount > 0 && (
        <button
          type="button"
          data-testid="sidebar-agent-toggle-all"
          onClick={() => setShowAll((previous) => !previous)}
          className="flex h-6 w-full items-center rounded-[5px] border-0 bg-transparent px-2 text-left text-[11px] font-medium text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#171717)] cursor-pointer"
        >
          {showAll ? "Show less" : `Show ${hiddenCount} more`}
        </button>
      )}
    </div>
  );
}
