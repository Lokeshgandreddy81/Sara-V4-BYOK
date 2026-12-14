import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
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
        title="Child sessions are only ever your own"
        className="flex w-full items-center justify-between border-0 bg-transparent px-2 py-1 text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--text-muted,#808080)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
      >
        <span>
          Child sessions <span className="tabular-nums">({sessions.length})</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="text-[10px] font-normal normal-case tracking-normal opacity-75">
            Yours
          </span>
          <span>{expanded ? "−" : "+"}</span>
        </span>
      </button>
      {expanded && (
        <div className="space-y-1.5 px-1">
          <div className="grid grid-cols-2 gap-1.5">
            <div className="relative min-w-0">
              <select
                aria-label="Status filter"
                data-testid="workspace-status-filter"
                value={status}
                onChange={(event) => setStatus(event.target.value as WorkspaceSessionFilter)}
                className="h-7 w-full appearance-none truncate rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] pl-2.5 pr-6 text-[11.5px] font-medium text-[var(--text-weak,#5c5c5c)] tabular-nums transition-colors hover:border-neutral-300 hover:bg-neutral-50/80 hover:text-[var(--text-strong,#171717)] focus:border-neutral-900 focus:outline-none focus-visible:border-neutral-900 focus-visible:outline-none cursor-pointer"
              >
                {WORKSPACE_STATUS_FILTERS.map((filter) => (
                  <option key={filter.value} value={filter.value}>
                    {filter.label} ({counts[filter.value]})
                  </option>
                ))}
              </select>
              <ChevronDown
                size={12}
                strokeWidth={2}
                aria-hidden="true"
                className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted,#808080)]"
              />
            </div>
            <div className="relative min-w-0">
              <select
                aria-label="Project filter"
                data-testid="workspace-project-filter"
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
                className="h-7 w-full appearance-none truncate rounded-[4px] border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] pl-2.5 pr-6 text-[11.5px] font-medium text-[var(--text-weak,#5c5c5c)] transition-colors hover:border-neutral-300 hover:bg-neutral-50/80 hover:text-[var(--text-strong,#171717)] focus:border-neutral-900 focus:outline-none focus-visible:border-neutral-900 focus-visible:outline-none cursor-pointer"
              >
                <option value="all">All projects</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
                <option value="unassigned">Unassigned</option>
              </select>
              <ChevronDown
                size={12}
                strokeWidth={2}
                aria-hidden="true"
                className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted,#808080)]"
              />
            </div>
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
                      title={`${session.role} · ${projectLabel} · ${session.conversationTitle}`}
                      className={`flex min-w-0 items-center gap-1.5 rounded-[7px] px-2 py-1.5 no-underline outline-none transition-colors focus-visible:ring-2 focus-visible:ring-neutral-400 ${
                        isActive
                          ? "bg-[var(--surface-inset,#e7e7e7)]"
                          : "hover:bg-[var(--surface-inset,#f0f0f0)]"
                      }`}
                    >
                      <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[var(--text-strong,#171717)]">
                        {session.role}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium ${BUCKET_PILL_CLASSES[session.statusBucket]}`}
                      >
                        {WORKSPACE_BUCKET_LABELS[session.statusBucket]}
                      </span>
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
          )}
        </div>
      )}
    </section>
  );
};
