import React, { useState } from "react";
import {
  Brain,
  ChevronRight,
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
  monoTarget = false,
  details,
}: {
  activity: LiveChatActivity;
  icon: React.ReactNode;
  label: string;
  target?: string | undefined;
  monoTarget?: boolean | undefined;
  details?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const isActive = activity.status === "active";
  const isFailed = activity.status === "failed";
  const row = (
    <>
      <span
        className={`flex h-4 w-4 shrink-0 items-center justify-center ${
          isFailed
            ? "text-[color-mix(in_srgb,#dc2626_72%,var(--text-strong))]"
            : "text-[var(--text-muted,#5c616a)]"
        }`}
      >
        {icon}
      </span>
      <span
        className={`${target ? "shrink-0" : "min-w-0 truncate"} ${
          isActive
            ? "opencode-text-shimmer"
            : isFailed
              ? "font-medium text-[color-mix(in_srgb,#dc2626_72%,var(--text-strong))]"
              : "font-medium text-[color-mix(in_srgb,var(--text-strong,#161616)_78%,var(--surface-base,#ffffff))]"
        }`}
      >
        {label}
      </span>
      {target && (
        <span
          title={target}
          className={`min-w-0 truncate font-normal text-[var(--text-muted,#5c616a)] before:mr-1.5 before:opacity-55 before:content-['·'] ${monoTarget ? "font-mono text-[11.5px]" : "text-[12px]"}`}
        >
          {target}
        </span>
      )}
      {(activity.durationMs ?? 0) >= MIN_SHOWN_DURATION_MS && (
        <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-muted,#5c616a)] opacity-85 before:mr-1.5 before:opacity-55 before:content-['·']">
          {(activity.durationMs! / 1000).toFixed(1)}s
        </span>
      )}
    </>
  );
  const rowClass = "-ml-1.5 flex min-w-0 max-w-full items-center gap-1.5 px-1.5 py-0.5 text-left";

  return (
    <div
      role="listitem"
      data-activity-kind={activity.kind}
      data-activity-status={activity.status ?? ""}
      className="min-w-0 text-[12.5px] leading-5"
    >
      {details ? (
        <>
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            className={`${rowClass} group cursor-pointer rounded-[6px] border-0 bg-transparent transition-colors hover:bg-[color-mix(in_srgb,var(--text-strong,#161616)_4.5%,transparent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)]`}
          >
            {row}
            <ChevronRight
              size={12}
              strokeWidth={1.75}
              aria-hidden="true"
              className={`shrink-0 text-[var(--text-muted,#5c616a)] opacity-70 transition-[transform,opacity] duration-150 group-hover:opacity-100 motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
            />
          </button>
          {open && <div className="mb-1 ml-[22px] mt-1">{details}</div>}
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
      monoTarget={icon === "command"}
      details={
        command || output ? (
          <div
            className={`chat-thought-code max-h-44 overflow-y-auto whitespace-pre-wrap break-words rounded-[7px] px-3 py-2 text-[11.5px] leading-[1.6] cool-scrollbar ${command ? "font-mono" : ""}`}
          >
            {command && (
              <div className="text-[color-mix(in_srgb,var(--text-strong,#161616)_58%,var(--surface-base,#ffffff))]">
                <span className="select-none opacity-45">$ </span>
                {command}
              </div>
            )}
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
  embedded = false,
}: {
  activities?: readonly LiveChatActivity[] | undefined;
  embedded?: boolean;
}) {
  const shown = activities?.filter((activity) => !isShownElsewhere(activity.toolName)) ?? [];
  if (shown.length === 0) return null;
  return (
    // Not a list element: inside an answer it would take the look of the answer's own lists.
    <div
      role="list"
      aria-label="Steps"
      data-testid="chat-activity-timeline"
      className={
        embedded
          ? "mt-2 space-y-1 pb-0.5"
          : "ml-1.5 space-y-1.5 border-l border-[color-mix(in_srgb,var(--text-muted,#5c616a)_24%,transparent)] pb-1 pt-0.5 pl-3.5"
      }
    >
      {shown.map((activity, index) => {
        const previous = index > 0 ? shown[index - 1] : undefined;
        const transitionBreak =
          previous !== undefined && previous.kind !== activity.kind && activity.kind === "thought";
        return (
          <div key={activity.id} className={transitionBreak ? "pt-2" : undefined}>
            <ActivityRow activity={activity} />
          </div>
        );
      })}
    </div>
  );
}
