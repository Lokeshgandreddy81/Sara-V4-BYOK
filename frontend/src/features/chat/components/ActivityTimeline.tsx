import React, { useState } from "react";
import {
  Check,
  ChevronDown,
  Clock3,
  FileText,
  Globe,
  Pencil,
  Search,
  Terminal,
  Wrench,
  X,
} from "lucide-react";
import type { LiveChatActivity } from "./thinkingProgress";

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

type ToolCategory = "search" | "web" | "read" | "command" | "edit" | "generic";

function formatStepDuration(durationMs?: number): string | null {
  if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0) {
    return null;
  }
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`;
  return `${(durationMs / 1000).toFixed(1)}s`;
}

const FRIENDLY_TOOL_LABELS: Readonly<Record<string, string>> = {
  load_ui_schema: "Preparing visual layout",
  render_ui: "Building visual",
  web_search: "Searching the web",
  search_web: "Searching the web",
  fetch_url: "Reading web page",
  read_url: "Reading web page",
  browse_page: "Opening web page",
  execute_sql: "Running query",
  run_sql: "Running query",
  read_file: "Reading file",
  write_file: "Writing file",
  edit_file: "Updating file",
  patch_file: "Updating file",
  list_files: "Listing files",
  search_files: "Searching files",
  grep_search: "Searching workspace",
  run_command: "Running command",
  memory_search: "Checking memory",
  memory_save: "Saving to memory",
  knowledge_search: "Searching knowledge",
  rag_search: "Searching sources",
  generate_chart: "Creating chart",
  generate_diagram: "Creating diagram",
};

/**
 * Cleans raw tool identifiers, Markdown symbols, and stray syntax noise so
 * end-user thinking/activity lines always read like calm, human product copy.
 */
export function humanizeActivityText(raw: string): string {
  const cleaned = raw
    .replace(/[`*_~#>]+/g, "")
    .replace(/[{}\[\]]/g, " ")
    .replace(/\b([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\b/gi, (token) => {
      const lower = token.toLowerCase();
      return FRIENDLY_TOOL_LABELS[lower] ?? lower.replace(/_/g, " ");
    })
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function formatToolLabel(toolName?: string): string {
  if (!toolName) return "";
  const normalized = toolName.trim().toLowerCase();
  if (!normalized) return "";
  if (FRIENDLY_TOOL_LABELS[normalized]) return FRIENDLY_TOOL_LABELS[normalized]!;
  return humanizeActivityText(normalized);
}

function classifyToolActivity(activity: LiveChatActivity): {
  category: ToolCategory;
  verb: string;
  target: string;
  isCodeTarget: boolean;
} {
  const rawTrimmed = activity.summary.trim();
  const trimmed = humanizeActivityText(rawTrimmed);
  const signal = `${activity.toolName ?? ""} ${rawTrimmed}`.toLowerCase();

  let category: ToolCategory = "generic";
  if (/\b(search|searching|searched|query|lookup|find|grep)\b/.test(signal)) {
    category = "search";
  } else if (/\b(web|fetch|fetching|fetched|browse|url|http|open page)\b/.test(signal)) {
    category = "web";
  } else if (
    /\b(run|running|ran|exec|test|build|typecheck|lint|verify|command|shell|bash|terminal|npm|npx|git)\b/.test(
      signal
    )
  ) {
    category = "command";
  } else if (/\b(edit|write|writing|create|update|patch|save|sync)\b/.test(signal)) {
    category = "edit";
  } else if (
    /\b(read|reading|inspect|checking|check|view|open|load|roadmap|benchmark)\b/.test(signal)
  ) {
    category = "read";
  }

  const isCodeTarget = category === "command" || category === "read" || category === "edit";

  // Prefer structured toolName/target when backend provides both
  if (activity.toolName && activity.target) {
    return {
      category,
      verb: formatToolLabel(activity.toolName),
      target: humanizeActivityText(activity.target),
      isCodeTarget,
    };
  }

  const sepMatch = trimmed.match(/^([^·:—-]{2,28}?)\s*[·:—-]\s*(.+)$/);
  if (sepMatch) {
    return {
      category,
      verb: sepMatch[1]!.trim(),
      target: sepMatch[2]!.trim(),
      isCodeTarget,
    };
  }

  const wordMatch = trimmed.match(
    /^(Searching|Searched|Fetching|Fetched|Reading|Read|Checking|Checked|Inspecting|Inspected|Running|Ran|Editing|Edited|Updating|Updated|Writing|Wrote|Verifying|Verified|Loading|Loaded|Opening|Opened|Comparing|Compared)\b\s*(.*)$/i
  );
  if (wordMatch && wordMatch[2]?.trim()) {
    return {
      category,
      verb: wordMatch[1]!,
      target: wordMatch[2]!.trim(),
      isCodeTarget,
    };
  }

  return { category, verb: "", target: trimmed, isCodeTarget };
}

function ToolCategoryIcon({ category }: { category: ToolCategory }) {
  switch (category) {
    case "search":
      return <Search size={13} aria-hidden="true" />;
    case "web":
      return <Globe size={13} aria-hidden="true" />;
    case "read":
      return <FileText size={13} aria-hidden="true" />;
    case "command":
      return <Terminal size={13} aria-hidden="true" />;
    case "edit":
      return <Pencil size={13} aria-hidden="true" />;
    default:
      return <Wrench size={13} aria-hidden="true" />;
  }
}

function ActivityMarker({ activity }: { activity: LiveChatActivity }) {
  // Keep active agent activity free of <svg>/<circle> elements per accessibility/UI contract
  if (activity.kind === "agent") {
    return (
      <span
        aria-hidden="true"
        className={`inline-block h-1.5 w-1.5 rounded-full ${
          activity.status === "active"
            ? "animate-pulse bg-[var(--accent-brand,#0047ff)]"
            : activity.status === "failed"
              ? "bg-red-500"
              : "bg-[var(--text-muted,#808080)]"
        }`}
      />
    );
  }
  if (activity.kind === "wait") {
    return <Clock3 size={13} aria-hidden="true" />;
  }
  const { category } = classifyToolActivity(activity);
  if (activity.status === "failed") {
    return <X size={13} strokeWidth={2.2} aria-hidden="true" />;
  }
  return <ToolCategoryIcon category={category} />;
}

function TargetText({
  target,
  isCodeTarget,
  expanded,
  hasVerb,
  isActive,
  allowCopy,
}: {
  target: string;
  isCodeTarget: boolean;
  expanded: boolean;
  hasVerb: boolean;
  isActive: boolean;
  allowCopy?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  if (isCodeTarget && target.length <= 56) {
    if (allowCopy) {
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
              void navigator.clipboard.writeText(target);
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            }
          }}
          title={`Copy ${target}`}
          className="min-w-0 truncate rounded-[4px] bg-[var(--surface-inset,#f2f2f2)]/75 px-1.5 py-0.5 font-mono text-[11.5px] leading-4 text-[var(--text-weak,#5c5c5c)] transition-colors hover:bg-[var(--surface-inset,#f2f2f2)] hover:text-[var(--text-strong,#161616)] cursor-pointer"
        >
          {copied ? `${target} · copied` : target}
        </button>
      );
    }
    return (
      <code className="min-w-0 truncate rounded-[4px] bg-[var(--surface-inset,#f2f2f2)]/75 px-1.5 py-0.5 font-mono text-[11.5px] leading-4 text-[var(--text-weak,#5c5c5c)]">
        {target}
      </code>
    );
  }
  return (
    <span
      className={`min-w-0 flex-1 ${expanded ? "whitespace-normal break-words" : "truncate"} ${
        isActive
          ? "text-[var(--text-strong,#161616)]"
          : hasVerb
            ? "text-[var(--text-muted,#808080)]"
            : "text-[var(--text-weak,#5c5c5c)]"
      }`}
    >
      {target}
    </span>
  );
}

function SingleActivityRow({ activity }: { activity: LiveChatActivity }) {
  const [expanded, setExpanded] = useState(false);
  const isActive = activity.status === "active";
  const isCompleted = activity.status === "completed";
  const isFailed = activity.status === "failed";
  const durationLabel = formatStepDuration(activity.durationMs);

  if (activity.kind === "thought") {
    return (
      <li
        data-activity-kind={activity.kind}
        data-activity-status={activity.status ?? ""}
        className="whitespace-pre-wrap py-1 text-[13px] leading-[1.5] text-[var(--text-weak,#5c5c5c)]"
        role={isActive ? "status" : undefined}
        aria-live={isActive ? "polite" : undefined}
      >
        {activity.summary}
      </li>
    );
  }

  const parsed =
    activity.kind === "tool"
      ? classifyToolActivity(activity)
      : {
          category: "generic" as ToolCategory,
          verb: "",
          target: activity.summary,
          isCodeTarget: false,
        };
  const hasPayload = Boolean(activity.input || activity.output);
  const isExpandable = hasPayload || activity.summary.length > 72 || Boolean(activity.phase);

  return (
    <li
      data-activity-kind={activity.kind}
      data-activity-status={activity.status ?? ""}
      className="min-w-0"
      role={isActive ? "status" : undefined}
      aria-live={isActive ? "polite" : undefined}
    >
      <div className="group flex min-w-0 items-center gap-2 rounded-[6px] py-1 px-1.5 text-[12.5px] leading-5 transition-colors hover:bg-[var(--surface-raised,#fafafa)]/60">
        <span
          className={`flex h-4 w-4 shrink-0 items-center justify-center ${
            isActive
              ? "text-[var(--accent-brand,#0047ff)]"
              : isFailed
                ? "text-red-500"
                : "text-[var(--text-muted,#808080)]"
          }`}
        >
          <ActivityMarker activity={activity} />
        </span>

        {isExpandable ? (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            title={activity.summary}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)] cursor-pointer"
          >
            {parsed.verb ? (
              <span
                className={`shrink-0 font-[500] ${
                  isActive ? "text-[var(--text-strong,#161616)]" : "text-[var(--text-weak,#5c5c5c)]"
                }`}
              >
                {parsed.verb}
              </span>
            ) : null}
            <TargetText
              target={parsed.target}
              isCodeTarget={parsed.isCodeTarget}
              expanded={expanded}
              hasVerb={Boolean(parsed.verb)}
              isActive={isActive}
            />
            <ChevronDown
              size={11}
              aria-hidden="true"
              className={`shrink-0 text-[var(--text-muted,#808080)]/60 transition-transform duration-150 ${
                expanded ? "rotate-180" : ""
              }`}
            />
          </button>
        ) : (
          <span title={activity.summary} className="flex min-w-0 flex-1 items-center gap-1.5">
            {parsed.verb ? (
              <span
                className={`shrink-0 font-[500] ${
                  isActive ? "text-[var(--text-strong,#161616)]" : "text-[var(--text-weak,#5c5c5c)]"
                }`}
              >
                {parsed.verb}
              </span>
            ) : null}
            <TargetText
              target={parsed.target}
              isCodeTarget={parsed.isCodeTarget}
              expanded={false}
              hasVerb={Boolean(parsed.verb)}
              isActive={isActive}
              allowCopy
            />
          </span>
        )}

        {durationLabel ? (
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-muted,#808080)]/75">
            {durationLabel}
          </span>
        ) : null}

        {isActive ? (
          <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[var(--text-muted,#808080)]" />
        ) : isCompleted && activity.kind === "tool" ? (
          <Check
            size={12}
            strokeWidth={2}
            aria-label="Completed"
            className="shrink-0 text-[var(--text-muted,#808080)]/60"
          />
        ) : null}
      </div>

      {expanded && hasPayload ? (
        <div className="mt-1 mb-1.5 ml-6 space-y-1.5 rounded-[8px] bg-[var(--surface-inset,#f2f2f2)]/55 px-2.5 py-2 text-[11.5px] leading-4">
          {activity.input ? (
            <div>
              <div className="mb-0.5 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted,#808080)]">
                Input
              </div>
              <pre className="overflow-x-auto whitespace-pre-wrap break-words font-mono text-[11px] text-[var(--text-weak,#5c5c5c)]">
                {activity.input}
              </pre>
            </div>
          ) : null}
          {activity.output ? (
            <div>
              <div className="mb-0.5 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted,#808080)]">
                Output
              </div>
              <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[11px] text-[var(--text-weak,#5c5c5c)]">
                {activity.output}
              </pre>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export function ActivityTimeline({ activities }: { activities?: LiveChatActivity[] }) {
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  if (!activities?.length) return null;

  const grouped = groupConsecutiveToolActivities(activities);

  return (
    <ol
      aria-label="Live activity timeline"
      data-testid="chat-activity-timeline"
      className="mt-1.5 space-y-0.5 border-l border-[var(--border-weak)] pl-3"
    >
      {grouped.map((entry) => {
        if (entry.type === "single") {
          return <SingleActivityRow key={entry.activity.id} activity={entry.activity} />;
        }

        const hasActive = entry.items.some((item) => item.status === "active");
        // Codex-style: show active steps flat in real time without a nested folder wrapper;
        // fold completed consecutive tool steps into a single clean expandable summary row.
        if (hasActive && openGroups[entry.id] === undefined) {
          return (
            <React.Fragment key={entry.id}>
              {entry.items.map((item) => (
                <SingleActivityRow key={item.id} activity={item} />
              ))}
            </React.Fragment>
          );
        }

        const isOpen = openGroups[entry.id] ?? false;
        const latestItem = entry.items[entry.items.length - 1];
        const latestParsed = latestItem
          ? classifyToolActivity(latestItem)
          : { category: "generic" as ToolCategory, verb: "", target: "", isCodeTarget: false };

        return (
          <li key={entry.id} className="min-w-0 text-[12.5px] leading-5">
            <button
              type="button"
              onClick={() => setOpenGroups((prev) => ({ ...prev, [entry.id]: !isOpen }))}
              aria-expanded={isOpen}
              className="flex w-full min-w-0 items-center gap-2 rounded-[6px] py-1 px-1.5 text-left transition-colors hover:bg-[var(--surface-raised,#fafafa)]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-focus-ring)] cursor-pointer"
            >
              <span className="flex h-4 w-4 shrink-0 items-center justify-center text-[var(--text-muted,#808080)]">
                <ToolCategoryIcon category={latestParsed.category} />
              </span>
              <span className="shrink-0 font-[500] tabular-nums text-[var(--text-weak,#5c5c5c)]">
                {`Explored ${entry.items.length} steps`}
              </span>
              {!isOpen && (
                <span className="min-w-0 flex-1 truncate text-[var(--text-muted,#808080)]">
                  {latestItem?.summary}
                </span>
              )}
              <ChevronDown
                size={12}
                aria-hidden="true"
                className={`ml-auto shrink-0 text-[var(--text-muted,#808080)] transition-transform duration-150 ${
                  isOpen ? "rotate-180" : ""
                }`}
              />
            </button>
            {isOpen && (
              <ul className="mt-0.5 space-y-0.5 pl-4">
                {entry.items.map((item) => (
                  <SingleActivityRow key={item.id} activity={item} />
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}
