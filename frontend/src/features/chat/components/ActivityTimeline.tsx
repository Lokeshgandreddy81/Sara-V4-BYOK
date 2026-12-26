import React, { useState } from "react";
import {
  Brain,
  ChevronDown,
  Clock3,
  FileText,
  Globe,
  Pencil,
  Search,
  Shapes,
  Terminal,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { LiveChatActivity } from "./thinkingProgress";
import { describeTool, isRawData, isShownElsewhere, type ToolIcon } from "./toolLabels";
import { ThoughtText } from "./ThoughtText";

const TOOL_ICONS: Readonly<Record<ToolIcon, LucideIcon>> = {
  search: Search,
  web: Globe,
  read: FileText,
  command: Terminal,
  edit: Pencil,
  memory: Brain,
  visual: Shapes,
  agent: Users,
  generic: Wrench,
};

/** Shorter than this, a time only adds noise. */
const MIN_SHOWN_DURATION_MS = 1_000;

function StepRow({
  activity,
  icon,
  label,
  target,
  details,
}: {
  activity: LiveChatActivity;
  icon: React.ReactNode;
  label: string;
  target?: string | undefined;
  details?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const isActive = activity.status === "active";
  const row = (
    <>
      <span className="flex h-4 w-4 shrink-0 items-center justify-center text-[var(--text-muted,#808080)]">
        {icon}
      </span>
      <span
        className={`${target ? "shrink-0" : "min-w-0 truncate"} ${isActive ? "opencode-text-shimmer" : "text-[var(--text-weak,#5c5c5c)]"}`}
      >
        {label}
      </span>
      {target && (
        <span title={target} className="min-w-0 truncate text-[var(--text-muted,#808080)]">
          {target}
        </span>
      )}
      {(activity.durationMs ?? 0) >= MIN_SHOWN_DURATION_MS && (
        <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-muted,#808080)]">
          {(activity.durationMs! / 1000).toFixed(1)}s
        </span>
      )}
    </>
  );
  const rowClass = "flex min-w-0 max-w-full items-center gap-2 py-0.5 text-left";

  return (
    <div
      role="listitem"
      data-activity-kind={activity.kind}
      data-activity-status={activity.status ?? ""}
      className="min-w-0 text-[13px] leading-5"
    >
      {details ? (
        <>
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            className={`${rowClass} cursor-pointer rounded-[6px] border-0 bg-transparent transition-opacity hover:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)]`}
          >
            {row}
            <ChevronDown
              size={12}
              aria-hidden="true"
              className={`shrink-0 text-[var(--text-muted,#808080)] transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
            />
          </button>
          {open && <div className="mb-1.5 ml-6 mt-1">{details}</div>}
        </>
      ) : (
        <div className={rowClass}>{row}</div>
      )}
    </div>
  );
}

function ToolRow({ activity }: { activity: LiveChatActivity }) {
  const { icon, label, target } = describeTool(activity);
  const Icon = TOOL_ICONS[icon];
  const command = activity.input && !isRawData(activity.input) ? activity.input : undefined;
  // What a command prints can look like data, and is still what the reader asked to see.
  const output =
    activity.output && (command || !isRawData(activity.output)) ? activity.output : undefined;
  return (
    <StepRow
      activity={activity}
      icon={<Icon size={13} strokeWidth={1.75} aria-hidden="true" />}
      label={label}
      target={target}
      details={
        command || output ? (
          <div
            className={`max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-[8px] bg-[var(--surface-inset,#f2f2f2)] px-3 py-2 text-[12px] leading-5 text-[var(--text-weak,#5c5c5c)] ${command ? "font-mono" : ""}`}
          >
            {command && <div className="text-[var(--text-strong,#161616)]">$ {command}</div>}
            {output}
          </div>
        ) : undefined
      }
    />
  );
}

function ActivityRow({ activity }: { activity: LiveChatActivity }) {
  if (activity.kind === "tool") return <ToolRow activity={activity} />;
  if (activity.kind === "thought") {
    // A thought without text, in a study mode or from a model that keeps it private, has no row.
    const isPlaceholder = activity.summary === "Thinking" || activity.summary === "Thought";
    const text = activity.text ?? (isPlaceholder ? "" : activity.summary);
    return text.trim() ? (
      <div
        role="listitem"
        data-activity-kind="thought"
        data-activity-status={activity.status ?? ""}
        className="min-w-0"
      >
        <ThoughtText text={text} isActive={activity.status === "active"} />
      </div>
    ) : null;
  }
  return (
    <StepRow
      activity={activity}
      icon={
        activity.kind === "wait" ? (
          <Clock3 size={13} strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 rounded-full ${activity.status === "failed" ? "bg-red-500" : "bg-[var(--text-muted,#808080)]"}`}
          />
        )
      }
      label={activity.summary}
    />
  );
}

/** The steps behind an answer, in the order they happened. */
export function ActivityTimeline({
  activities,
}: {
  activities?: readonly LiveChatActivity[] | undefined;
}) {
  const shown = activities?.filter((activity) => !isShownElsewhere(activity.toolName)) ?? [];
  if (shown.length === 0) return null;
  return (
    // Not a list element: inside an answer it would take the look of the answer's own lists.
    <div
      role="list"
      aria-label="Steps"
      data-testid="chat-activity-timeline"
      className="ml-[3px] space-y-1.5 border-l border-[var(--border-weak)] pl-3.5"
    >
      {shown.map((activity) => (
        <ActivityRow key={activity.id} activity={activity} />
      ))}
    </div>
  );
}
