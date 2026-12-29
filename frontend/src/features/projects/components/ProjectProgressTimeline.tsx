import React, { useState } from "react";
import { CalendarDays, Check, Pencil, Plus, X } from "lucide-react";
import type { ProjectItem, ProjectTask } from "./projectTypes";
import { projectTaskFinishDate, toLocalCalendarDate } from "./projectTaskProjection";

interface ProjectProgressTimelineProps {
  project: ProjectItem;
  onUpdateProject: (updated: ProjectItem) => void;
}

type TaskDraft = Pick<
  ProjectTask,
  "title" | "description" | "status" | "estimatedDays" | "delayDays"
>;

const emptyDraft = (): TaskDraft => ({
  title: "",
  description: "",
  status: "planned",
  estimatedDays: 1,
  delayDays: 0,
});

function formatCalendarDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year ?? 0, (month ?? 1) - 1, day ?? 1);
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(date);
}

function updateProjectTask(project: ProjectItem, taskId: string, task: ProjectTask): ProjectItem {
  return {
    ...project,
    tasks: (project.tasks || []).map((current) => (current.id === taskId ? task : current)),
    updatedAt: Date.now(),
  };
}

const inputClass =
  "min-h-11 min-w-0 w-full rounded-xl border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-3 py-2 text-base text-[var(--text-strong,#161616)] outline-none focus:border-[var(--border-strong,rgba(0,0,0,0.28))] focus:ring-2 focus:ring-[var(--border-weak,rgba(0,0,0,0.16))] sm:min-h-0 sm:text-sm";

export const ProjectProgressTimeline: React.FC<ProjectProgressTimelineProps> = ({
  project,
  onUpdateProject,
}) => {
  const tasks = project.tasks || [];
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<TaskDraft>(emptyDraft);
  const projection = projectTaskFinishDate(project.startDate, tasks);

  const saveTask = (taskId?: string) => {
    const title = draft.title.trim();
    if (!title) return;
    const task: ProjectTask = {
      ...(taskId ? tasks.find((item) => item.id === taskId) : undefined),
      id:
        taskId ||
        (globalThis.crypto?.randomUUID?.() ??
          `task-${Date.now()}-${Math.random().toString(36).slice(2)}`),
      title,
      ...(draft.description?.trim() ? { description: draft.description.trim() } : {}),
      status: draft.status,
      estimatedDays: Math.min(365, Math.max(1, Math.round(draft.estimatedDays || 1))),
      delayDays: Math.min(
        365,
        Math.max(
          0,
          Math.round(draft.status === "delayed" && draft.delayDays === 0 ? 1 : draft.delayDays || 0)
        )
      ),
    };

    const nextTasks = taskId
      ? tasks.map((item) => (item.id === taskId ? task : item))
      : [...tasks, task];
    onUpdateProject({
      ...project,
      ...(project.startDate ? {} : { startDate: toLocalCalendarDate(new Date()) }),
      tasks: nextTasks,
      updatedAt: Date.now(),
    });
    setDraft(emptyDraft());
    setIsAdding(false);
    setEditingId(null);
  };

  const setTaskStatus = (task: ProjectTask, status: ProjectTask["status"]) => {
    const delayDays = status === "delayed" && task.delayDays === 0 ? 1 : task.delayDays;
    onUpdateProject(updateProjectTask(project, task.id, { ...task, status, delayDays }));
  };

  const beginEdit = (task: ProjectTask) => {
    setDraft({
      title: task.title,
      description: task.description || "",
      status: task.status,
      estimatedDays: task.estimatedDays,
      delayDays: task.delayDays || 0,
    });
    setEditingId(task.id);
    setIsAdding(false);
  };

  const renderEditor = (taskId?: string) => (
    <div className="grid gap-3 rounded-2xl border border-neutral-200 bg-neutral-50/70 p-4 sm:grid-cols-2">
      <label className="grid gap-1 text-xs font-medium text-neutral-600 sm:col-span-2">
        Task title
        <input
          autoFocus
          aria-label="Task title"
          type="text"
          autoComplete="off"
          className={inputClass}
          maxLength={200}
          value={draft.title}
          onChange={(event) => setDraft((value) => ({ ...value, title: event.target.value }))}
          placeholder="What needs to be done?"
        />
      </label>
      <label className="grid gap-1 text-xs font-medium text-neutral-600 sm:col-span-2">
        Details <span className="font-normal text-neutral-400">Optional</span>
        <textarea
          aria-label="Task details"
          className={`${inputClass} resize-y`}
          maxLength={2_000}
          rows={2}
          value={draft.description}
          onChange={(event) => setDraft((value) => ({ ...value, description: event.target.value }))}
          placeholder="Add context or a recommendation rationale"
        />
      </label>
      <label className="grid gap-1 text-xs font-medium text-neutral-600">
        Status
        <select
          aria-label="Task status"
          className={inputClass}
          value={draft.status}
          onChange={(event) =>
            setDraft((value) => ({ ...value, status: event.target.value as ProjectTask["status"] }))
          }
        >
          <option value="planned">Planned</option>
          <option value="in_progress">In progress</option>
          <option value="complete">Complete</option>
          <option value="delayed">Delayed</option>
        </select>
      </label>
      <label className="grid gap-1 text-xs font-medium text-neutral-600">
        Estimated duration <span className="font-normal text-neutral-400">Calendar days</span>
        <input
          aria-label="Estimated duration in calendar days"
          autoComplete="off"
          className={inputClass}
          type="number"
          min={1}
          max={365}
          step={1}
          value={draft.estimatedDays}
          onChange={(event) =>
            setDraft((value) => ({ ...value, estimatedDays: Number(event.target.value) }))
          }
        />
      </label>
      {draft.status === "delayed" && (
        <label className="grid gap-1 text-xs font-medium text-neutral-600 sm:col-span-2">
          Delay added to finish estimate{" "}
          <span className="font-normal text-neutral-400">Calendar days</span>
          <input
            aria-label="Delay in calendar days"
            autoComplete="off"
            className={inputClass}
            type="number"
            min={0}
            max={365}
            step={1}
            value={draft.delayDays}
            onChange={(event) =>
              setDraft((value) => ({ ...value, delayDays: Number(event.target.value) }))
            }
          />
        </label>
      )}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button
          type="button"
          disabled={!draft.title.trim()}
          onClick={() => saveTask(taskId)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-neutral-900 px-4 py-2 text-xs font-medium text-white hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Check size={13} /> Save task
        </button>
        <button
          type="button"
          onClick={() => {
            setIsAdding(false);
            setEditingId(null);
            setDraft(emptyDraft());
          }}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-raised,#fafafa)] px-4 py-2 text-xs font-medium text-[var(--text-weak,#5c5c5c)] hover:bg-[var(--surface-inset,#ededed)]"
        >
          <X size={13} /> Cancel
        </button>
      </div>
    </div>
  );

  return (
    <section
      aria-labelledby="project-progress-heading"
      className="mb-8 rounded-3xl border border-[var(--border-weak,rgba(0,0,0,0.10))] bg-[var(--surface-raised,#fafafa)] p-5 shadow-xs sm:p-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="mb-1 text-[11px] font-medium uppercase tracking-[0.12em] text-neutral-500">
            Project plan
          </p>
          <h2
            id="project-progress-heading"
            className="font-serif text-xl font-normal tracking-tight text-neutral-900"
          >
            Progress timeline
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-neutral-500">
            A serial estimate in calendar days. Marking a task delayed adds one calendar day by
            default. Dependencies, weekends, holidays, and parallel work are not included.
          </p>
        </div>
        {!isAdding && editingId === null && tasks.length < 200 && (
          <button
            type="button"
            onClick={() => {
              setDraft(emptyDraft());
              setIsAdding(true);
            }}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 self-start rounded-full border border-[var(--border-weak,rgba(0,0,0,0.12))] bg-[var(--surface-base,#ffffff)] px-4 py-2 text-xs font-medium text-[var(--text-strong,#161616)] hover:bg-[var(--surface-inset,#ededed)]"
          >
            <Plus size={14} /> Add task
          </button>
        )}
      </div>

      {projection ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl bg-neutral-50 px-4 py-3">
          <div className="flex items-center gap-2 text-sm text-neutral-700">
            <CalendarDays size={15} className="text-neutral-500" aria-hidden="true" />
            <span>Projected finish</span>
            <time
              data-testid="projected-finish-date"
              dateTime={projection.projectedFinishDate}
              className="font-semibold text-neutral-950 tabular-nums"
            >
              {formatCalendarDate(projection.projectedFinishDate)}
            </time>
          </div>
          <span className="text-xs text-neutral-500 tabular-nums">
            {projection.remainingCalendarDays} calendar days remaining
          </span>
          <span className="text-xs text-neutral-400">
            Starting {formatCalendarDate(project.startDate!)}
          </span>
        </div>
      ) : tasks.length > 0 ? (
        <p className="mt-4 rounded-2xl bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
          Set a project start date to calculate a finish estimate.
        </p>
      ) : null}

      <div className="mt-4 space-y-3">
        {tasks.map((task, index) => (
          <React.Fragment key={task.id}>
            <div className="flex min-w-0 flex-col gap-3 rounded-2xl border border-neutral-200/80 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-xs font-medium text-neutral-600 tabular-nums">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <h3
                    className={`break-words text-sm font-medium ${task.status === "complete" ? "text-neutral-400 line-through" : "text-neutral-900"}`}
                  >
                    {task.title}
                  </h3>
                  {task.description && (
                    <p className="mt-1 break-words text-xs leading-relaxed text-neutral-500">
                      {task.description}
                    </p>
                  )}
                  <p className="mt-1 text-xs text-neutral-500 tabular-nums">
                    {task.estimatedDays} {task.estimatedDays === 1 ? "day" : "days"}
                    {task.status === "delayed" && task.delayDays
                      ? ` · +${task.delayDays} delay days`
                      : ""}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                <select
                  aria-label={`Change status for ${task.title}`}
                  value={task.status}
                  onChange={(event) =>
                    setTaskStatus(task, event.target.value as ProjectTask["status"])
                  }
                  className={`min-h-11 max-w-full rounded-full border-0 px-3 py-1.5 text-xs font-medium outline-none focus:ring-2 focus:ring-neutral-900/10 sm:min-h-0 ${task.status === "complete" ? "bg-emerald-100 text-emerald-900" : task.status === "delayed" ? "bg-rose-100 text-rose-900" : task.status === "in_progress" ? "bg-blue-100 text-blue-900" : "bg-neutral-100 text-neutral-700"}`}
                >
                  <option value="planned">Planned</option>
                  <option value="in_progress">In progress</option>
                  <option value="complete">Complete</option>
                  <option value="delayed">Delayed</option>
                </select>
                <button
                  type="button"
                  aria-label={`Edit ${task.title}`}
                  onClick={() => beginEdit(task)}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-neutral-200 bg-neutral-50 text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 sm:h-8 sm:w-8"
                >
                  <Pencil size={14} />
                </button>
              </div>
            </div>
            {editingId === task.id && renderEditor(task.id)}
          </React.Fragment>
        ))}
        {isAdding && renderEditor()}
        {tasks.length === 0 && !isAdding && (
          <div className="rounded-2xl border border-dashed border-neutral-300 px-4 py-6 text-center">
            <p className="text-sm font-medium text-neutral-700">No tasks in this project yet</p>
            <p className="mt-1 text-xs text-neutral-500">
              Add tasks to track progress and estimate a finish date.
            </p>
          </div>
        )}
      </div>
    </section>
  );
};
