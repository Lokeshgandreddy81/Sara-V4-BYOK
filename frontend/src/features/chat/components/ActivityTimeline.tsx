import React, { useState } from "react";
import { Check, ChevronDown, CircleDot, Clock3, Wrench, X } from "lucide-react";
import type { LiveChatActivity } from "./thinkingProgress";

const KIND_LABELS: Record<LiveChatActivity["kind"], string> = {
  wait: "Wait",
  agent: "Agent",
  tool: "Tool",
  thought: "Sara",
};

export type GroupedActivityItem =
  | { type: "single"; activity: LiveChatActivity }
  | { type: "tool_group"; id: string; items: LiveChatActivity[] };

export function groupConsecutiveToolActivities(
  activities: readonly LiveChatActivity[]
): GroupedActivityItem[] {
  const result: GroupedActivityItem[] = [];
  let i = 0;
  while (i < activities.length) {
    const current = activities[i]!;
    if (current.kind === "tool") {
      const group: LiveChatActivity[] = [current];
      let j = i + 1;
      while (j < activities.length && activities[j]!.kind === "tool") {
        group.push(activities[j]!);
        j += 1;
      }
      if (group.length >= 2) {
        result.push({ type: "tool_group", id: `tool-group-${current.id}`, items: group });
      } else {
        result.push({ type: "single", activity: current });
      }
      i = j;
    } else {
      result.push({ type: "single", activity: current });
      i += 1;
    }
  }
  return result;
}

function ActivityIcon({ activity }: { activity: LiveChatActivity }) {
  if (activity.status === "completed") return <Check size={13} aria-hidden="true" />;
  if (activity.status === "failed") return <X size={13} aria-hidden="true" />;
  if (activity.kind === "wait") return <Clock3 size={13} aria-hidden="true" />;
  if (activity.kind === "agent") return null;
  if (activity.kind === "tool") return <Wrench size={13} aria-hidden="true" />;
  return <CircleDot size={13} aria-hidden="true" />;
}

export function ActivityTimeline({ activities }: { activities?: LiveChatActivity[] }) {
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  if (!activities?.length) return null;

  const grouped = groupConsecutiveToolActivities(activities);

  return (
    <ol
      aria-label="Live activity timeline"
      data-testid="chat-activity-timeline"
      className="space-y-1 py-1"
    >
      {grouped.map((entry) => {
        if (entry.type === "single") {
          const { activity } = entry;
          return (
            <li
              key={activity.id}
              data-activity-kind={activity.kind}
              data-activity-status={activity.status ?? ""}
              className="flex min-w-0 items-center gap-2 rounded-[8px] px-2 py-1 text-[13px] leading-5 text-[var(--text-weak,#5c5c5c)]"
              role={activity.status === "active" ? "status" : undefined}
              aria-live={activity.status === "active" ? "polite" : undefined}
            >
              <span
                className={`shrink-0 ${activity.status === "active" ? "text-[var(--accent-brand)]" : "text-[var(--text-muted,#808080)]"}`}
              >
                <ActivityIcon activity={activity} />
              </span>
              <span className="min-w-0 flex-1 truncate">
                <span className="mr-1.5 rounded-[5px] border border-[var(--border-weak)] bg-[var(--surface-raised,#fafafa)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)]">
                  {KIND_LABELS[activity.kind]}
                </span>
                <span className="text-[var(--text-strong,#161616)]">{activity.summary}</span>
              </span>
            </li>
          );
        }

        const isOpen = Boolean(openGroups[entry.id]);
        const hasActive = entry.items.some((item) => item.status === "active");
        const latestItem = entry.items[entry.items.length - 1];

        return (
          <li key={entry.id} className="text-[13px] leading-5 text-[var(--text-weak,#5c5c5c)]">
            <button
              type="button"
              onClick={() => setOpenGroups((prev) => ({ ...prev, [entry.id]: !prev[entry.id] }))}
              aria-expanded={isOpen}
              className="flex w-full min-w-0 items-center gap-2 rounded-[8px] border border-[var(--border-weak)] bg-[var(--surface-raised,#fafafa)] px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)]"
            >
              <span
                className={`shrink-0 ${hasActive ? "text-[var(--accent-brand)]" : "text-[var(--text-muted,#808080)]"}`}
              >
                <Wrench size={13} aria-hidden="true" />
              </span>
              <span className="rounded-[5px] border border-[var(--border-weak)] bg-[var(--surface-base)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-weak,#5c5c5c)] tabular-nums">
                Tools ({entry.items.length})
              </span>
              <span className="min-w-0 flex-1 truncate text-[var(--text-strong,#161616)]">
                {latestItem?.summary}
              </span>
              <ChevronDown
                size={12}
                className={`shrink-0 text-[var(--text-muted,#808080)] transition-transform ${isOpen ? "rotate-180" : ""}`}
              />
            </button>
            {isOpen && (
              <ul className="mt-1 space-y-1 rounded-[8px] border border-[var(--border-weak)] bg-[var(--surface-raised,#fafafa)] px-2.5 py-1.5">
                {entry.items.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-start gap-2 py-0.5 text-[12px] leading-4 text-[var(--text-weak,#5c5c5c)]"
                  >
                    <span className="mt-0.5 shrink-0 text-[var(--text-muted,#808080)]">
                      <ActivityIcon activity={item} />
                    </span>
                    <span className="min-w-0 flex-1">{item.summary}</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}
