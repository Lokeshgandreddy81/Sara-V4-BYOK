import React, { useEffect, useMemo, useState } from "react";
import type { WorkspaceChildSession, WorkspaceSessionFilter } from "@charan-interiors/contracts";
import {
  WORKSPACE_BUCKET_LABELS,
  WORKSPACE_STATUS_FILTERS,
  countWorkspaceSessionsByStatus,
  filterWorkspaceSessions,
  formatActivityAge,
  type WorkspaceProjectFilter,
  type WorkspaceStatusBucket,
} from "../state/workspaceNavigation";
import { moveFocusInContainer } from "../state/workspaceKeyboard";

const MAX_VISIBLE_SESSIONS = 12;

const BUCKET_PILL_CLASSES: Record<WorkspaceStatusBucket, string> = {
  active: "bg-sky-50 text-sky-800",
  awaiting_approval: "bg-amber-50 text-amber-800",
  interrupted: "bg-rose-50 text-rose-800",
  finished: "bg-[var(--surface-inset,#f2f2f2)] text-[var(--text-weak,#5c5c5c)]",
};

export interface WorkspaceActivitySectionProps {
  sessions: readonly WorkspaceChildSession[];
  projects: ReadonlyArray<{ id: string; name: string }>;
  activeChildId?: string | null | undefined;
  onOpenSession: (session: WorkspaceChildSession) => void;
  initialStatus?: WorkspaceSessionFilter | undefined;
  initialProjectId?: WorkspaceProjectFilter | undefined;
  now?: number | undefined;
}

/**
 * Compact, filterable list of child sessions across the user's conversations.
 * Each row deep-links to its conversation and opens the child's detail pane.
 */
export const WorkspaceActivitySection: React.FC<WorkspaceActivitySectionProps> = ({
  sessions,
  projects,
  activeChildId,
  onOpenSession,
  initialStatus = "all",
  initialProjectId = "all",
  now = Date.now(),
}) => {
  const [expanded, setExpanded] = useState(true);
  const [status, setStatus] = useState<WorkspaceSessionFilter>(initialStatus);
  const [projectId, setProjectId] = useState<WorkspaceProjectFilter>(initialProjectId);
  useEffect(() => {
    setStatus(initialStatus);
  }, [initialStatus]);
  useEffect(() => {
    setProjectId(initialProjectId);
  }, [initialProjectId]);
  const projectNames = useMemo(
    () => new Map(projects.map((project) => [project.id, project.name])),
    [projects]
  );
  const inProject = useMemo(
    () => filterWorkspaceSessions(sessions, { projectId }),
    [sessions, projectId]
  );
  const counts = useMemo(() => countWorkspaceSessionsByStatus(inProject), [inProject]);
  const visible = useMemo(
    () => filterWorkspaceSessions(inProject, { status }).slice(0, MAX_VISIBLE_SESSIONS),
    [inProject, status]
  );
  if (sessions.length === 0) return null;

  return (
    <section aria-label="Child sessions" className="mb-2.5" data-testid="workspace-activity">
      <button
        type="button"
        onClick={() => setExpanded((previous) => !previous)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between border-0 bg-transparent px-2 py-1 text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
      >
        <span>
          Child sessions <span className="tabular-nums">({sessions.length})</span>
        </span>
        <span>{expanded ? "−" : "+"}</span>
      </button>
      {expanded && (
        <div className="space-y-1.5 px-1">
          <div
            role="group"
            aria-label="Status filter"
            onKeyDown={(event) =>
              moveFocusInContainer(event.currentTarget, "button", event, "horizontal")
            }
            className="flex flex-wrap gap-1"
          >
            {WORKSPACE_STATUS_FILTERS.map((filter) => (
              <button
                key={filter.value}
                type="button"
                aria-pressed={status === filter.value}
                data-testid={`workspace-filter-${filter.value}`}
                onClick={() => setStatus(filter.value)}
                className={`inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] font-medium transition-colors ${
                  status === filter.value
                    ? "border-[var(--text-strong,#171717)] bg-[var(--text-strong,#171717)] text-white"
                    : "border-[var(--border-weak,rgba(0,0,0,0.1))] bg-transparent text-[var(--text-weak,#5c5c5c)] hover:text-[var(--text-strong,#171717)]"
                }`}
              >
                {filter.label}
                <span className="tabular-nums opacity-70">{counts[filter.value]}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <select
              aria-label="Project filter"
              data-testid="workspace-project-filter"
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              className="h-6 min-w-0 flex-1 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.1))] bg-transparent px-2 text-[11px] text-[var(--text-weak,#5c5c5c)]"
            >
              <option value="all">All projects</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
              <option value="unassigned">Unassigned</option>
            </select>
            <span
              className="shrink-0 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.1))] px-2 py-0.5 text-[11px] text-[var(--text-muted,#808080)]"
              title="Child sessions are only ever your own"
            >
              Owner: You
            </span>
          </div>
          {visible.length === 0 ? (
            <p className="px-1 py-1 text-[12px] text-[var(--text-muted,#808080)]">
              No child sessions match these filters.
            </p>
          ) : (
            <ol
              className="space-y-0.5"
              aria-label="Workspace activity"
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
                const projectLabel = session.projectId
                  ? (projectNames.get(session.projectId) ?? "Project")
                  : "Unassigned";
                const isActive = session.id === activeChildId;
                return (
                  <li key={session.id}>
                    <a
                      href={session.deepLink}
                      data-testid="workspace-session-row"
                      data-child-id={session.id}
                      data-status-bucket={session.statusBucket}
                      aria-current={isActive ? "true" : undefined}
                      onClick={(event) => {
                        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                        event.preventDefault();
                        onOpenSession(session);
                      }}
                      title={`${session.role} · ${session.conversationTitle}`}
                      className={`flex min-w-0 flex-col gap-0.5 rounded-[7px] px-2 py-1.5 no-underline outline-none transition-colors focus-visible:ring-2 focus-visible:ring-neutral-400 ${
                        isActive
                          ? "bg-[var(--surface-inset,#e7e7e7)]"
                          : "hover:bg-[var(--surface-inset,#f0f0f0)]"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[var(--text-strong,#171717)]">
                          {session.role}
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium ${BUCKET_PILL_CLASSES[session.statusBucket]}`}
                        >
                          {WORKSPACE_BUCKET_LABELS[session.statusBucket]}
                        </span>
                      </span>
                      <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-[var(--text-muted,#808080)]">
                        <span className="min-w-0 flex-1 truncate">
                          {projectLabel} · {session.conversationTitle}
                        </span>
                        <time
                          dateTime={new Date(session.updatedAt).toISOString()}
                          className="shrink-0 tabular-nums"
                        >
                          {formatActivityAge(session.updatedAt, now)}
                        </time>
                      </span>
                    </a>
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
