import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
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

interface FilterOption {
  value: string;
  label: string;
}

function FilterDropdown({
  testId,
  ariaLabel,
  value,
  options,
  onChange,
  tabular = false,
}: {
  testId: string;
  ariaLabel: string;
  value: string;
  options: readonly FilterOption[];
  onChange: (next: string) => void;
  tabular?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = options.find((opt) => opt.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="relative min-w-0"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        data-testid={testId}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex h-7 w-full items-center justify-between gap-1 rounded-[4px] border bg-[var(--surface-base,#ffffff)] px-2 text-[11.5px] font-medium transition-colors focus:outline-none cursor-pointer ${
          tabular ? "tabular-nums" : ""
        } ${
          open
            ? "border-neutral-900 text-[var(--text-strong,#171717)]"
            : "border-[var(--border-weak,rgba(0,0,0,0.12))] text-[var(--text-weak,#5c5c5c)] hover:border-neutral-300 hover:bg-neutral-50/80 hover:text-[var(--text-strong,#171717)] focus-visible:border-neutral-900"
        }`}
      >
        <span className="min-w-0 truncate">{selected?.label ?? ""}</span>
        <ChevronDown
          size={12}
          strokeWidth={2}
          aria-hidden="true"
          className={`shrink-0 text-[var(--text-muted,#808080)] transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={ariaLabel}
          className={`absolute left-0 top-full z-50 mt-1 min-w-full w-max max-w-[200px] rounded-[4px] bg-[var(--surface-base,#ffffff)] p-0.5 shadow-[0_0_0_0.5px_rgba(0,0,0,0.14),0_4px_14px_rgba(0,0,0,0.09)] space-y-0.5 select-none ${
            tabular ? "tabular-nums" : ""
          }`}
        >
          {options.map((opt) => {
            const isActive = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="menuitemradio"
                aria-checked={isActive}
                data-filter-value={opt.value}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-[3px] border-0 px-2 py-1 text-left text-[11.5px] transition-colors cursor-pointer focus:outline-none ${
                  isActive
                    ? "bg-[var(--surface-inset,#f2f2f2)] font-medium text-[var(--text-strong,#161616)]"
                    : "bg-transparent text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-raised,#fafafa)] hover:text-[var(--text-strong,#161616)]"
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {isActive && (
                  <Check
                    size={12}
                    strokeWidth={2}
                    aria-hidden="true"
                    className="shrink-0 text-[var(--text-strong,#161616)]"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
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
            <FilterDropdown
              testId="workspace-status-filter"
              ariaLabel="Status filter"
              value={status}
              tabular
              options={WORKSPACE_STATUS_FILTERS.map((filter) => ({
                value: filter.value,
                label: `${filter.label} (${counts[filter.value]})`,
              }))}
              onChange={(next) => setStatus(next as WorkspaceSessionFilter)}
            />
            <FilterDropdown
              testId="workspace-project-filter"
              ariaLabel="Project filter"
              value={projectId}
              options={[
                { value: "all", label: "All projects" },
                ...projects.map((project) => ({ value: project.id, label: project.name })),
                { value: "unassigned", label: "Unassigned" },
              ]}
              onChange={setProjectId}
            />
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
