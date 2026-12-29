import type { LiveChatActivity } from "./thinkingProgress";

export type ToolIcon =
  "search" | "web" | "read" | "command" | "edit" | "memory" | "visual" | "agent" | "generic";

interface ToolWording {
  icon: ToolIcon;
  running: string;
  done: string;
  /** Completes "Couldn't …". */
  failed: string;
}

const w = (icon: ToolIcon, running: string, done: string, failed: string): ToolWording => ({
  icon,
  running,
  done,
  failed,
});

const READ = w("read", "Reading", "Read", "read");
const WRITE = w("edit", "Writing", "Wrote", "write");
const EDIT = w("edit", "Editing", "Edited", "edit");
const FIND_FILES = w("search", "Looking through files", "Looked through files", "search the files");
const SEARCH_WEB = w("web", "Searching the web", "Searched the web", "search the web");
const OPEN_PAGE = w("web", "Opening", "Opened", "open");
const USE_PAGE = w("web", "Using the page", "Used the page", "use the page");
const COMMAND = w("command", "Running", "Ran", "run");
const SKILL = w("read", "Loading the skill", "Loaded the skill", "load the skill");
const WORKFLOW = w("generic", "Running a workflow", "Ran a workflow", "run the workflow");
const ASK_HELPER = w("agent", "Briefing a helper", "Briefed a helper", "brief a helper");
const CHECK_HELPERS = w("agent", "Checking on helpers", "Checked on helpers", "check on helpers");
const WAIT_HELPERS = w("agent", "Waiting for helpers", "Heard back", "hear back from helpers");
const SHARE_NOTE = w("agent", "Sharing notes", "Shared notes", "share notes");
const READ_NOTES = w("read", "Reading notes", "Read notes", "read the notes");
const QUESTION = w("generic", "Preparing a question", "Prepared a question", "prepare a question");
const CHALLENGE = w(
  "generic",
  "Preparing a challenge",
  "Prepared a challenge",
  "prepare a challenge"
);
const GRADE = w("read", "Checking your answer", "Checked your answer", "check your answer");
const SOLUTION = w("read", "Opening the solution", "Opened the solution", "open the solution");
const PROGRESS = w("memory", "Noting your progress", "Noted your progress", "note your progress");

/** Keyed by the tool's name in lower case. */
const TOOL_WORDING: Readonly<Record<string, ToolWording>> = {
  web_search: SEARCH_WEB,
  web_fetch: OPEN_PAGE,
  read: READ,
  read_file: READ,
  read_document_pages: w(
    "read",
    "Reading chapter pages",
    "Read chapter pages",
    "read chapter pages"
  ),
  read_artifact: READ,
  write: WRITE,
  edit: EDIT,
  applypatch: EDIT,
  glob: FIND_FILES,
  grep: FIND_FILES,
  list_files: FIND_FILES,
  list_documents: w(
    "read",
    "Listing chapters & documents",
    "Listed chapters & documents",
    "list chapters"
  ),
  search_files: FIND_FILES,
  search_documents: w(
    "search",
    "Searching chapters (Hybrid RAG)",
    "Searched chapters (Hybrid RAG)",
    "search chapters"
  ),
  bash: COMMAND,
  bashsession: w("command", "Following", "Checked on", "follow"),
  senduserfile: w("edit", "Preparing", "Shared", "share"),
  publish_artifact: w("edit", "Publishing", "Published", "publish"),
  skill: SKILL,
  read_skill: SKILL,
  memory_search: w("memory", "Checking memory", "Checked memory", "check memory"),
  memory_save: w("memory", "Saving to memory", "Saved to memory", "save to memory"),
  memory_delete: w(
    "memory",
    "Removing from memory",
    "Removed from memory",
    "remove that from memory"
  ),
  search_project_knowledge: w(
    "search",
    "Searching project knowledge (Hybrid RAG)",
    "Searched project knowledge (Hybrid RAG)",
    "search project knowledge"
  ),
  lookup_roadmap_node: w(
    "read",
    "Looking up the roadmaps",
    "Looked up the roadmaps",
    "look up the roadmaps"
  ),
  compare_roadmaps: w("read", "Comparing roadmaps", "Compared roadmaps", "compare the roadmaps"),
  lookup_benchmark_data: w(
    "read",
    "Checking benchmarks",
    "Checked benchmarks",
    "check the benchmarks"
  ),
  load_ui_schema: w("visual", "Preparing a visual", "Prepared a visual", "prepare the visual"),
  render_ui: w("visual", "Building a visual", "Built a visual", "build the visual"),
  open_workspace_panel: w("visual", "Opening side panel", "Opened side panel", "open side panel"),
  embed_knowledge_block: w("visual", "Adding knowledge card", "Added knowledge card", "add knowledge card"),
  generate_image: w("visual", "Creating an image", "Created an image", "create the image"),
  run_script: w("command", "Running a script", "Ran a script", "run the script"),
  suggest_connector: w("generic", "Checking connected apps", "Checked connected apps", "check connected apps"),
  list_plugin_workflows: w("generic", "Checking workflows", "Checked workflows", "list workflows"),
  find_connector_tools: w(
    "search",
    "Finding connected app action",
    "Found connected app action",
    "find connected app action"
  ),
  call_connector_tool: w(
    "generic",
    "Using a connected app",
    "Used a connected app",
    "use the connected app"
  ),
  run_plugin_workflow: WORKFLOW,
  run_custom_workflow: WORKFLOW,
  run_workflow: WORKFLOW,
  schedule: w("generic", "Setting a schedule", "Set a schedule", "set the schedule"),
  manage_schedules: w("generic", "Checking schedules", "Checked schedules", "check schedules"),
  spawn_agent: ASK_HELPER,
  invoke_subagent: ASK_HELPER,
  define_subagent: ASK_HELPER,
  swarm: ASK_HELPER,
  send_input: ASK_HELPER,
  send_message: ASK_HELPER,
  manage_subagents: CHECK_HELPERS,
  close_agent: CHECK_HELPERS,
  wait_agent: WAIT_HELPERS,
  share_note: SHARE_NOTE,
  post_note: SHARE_NOTE,
  write_scratch: SHARE_NOTE,
  swarm_board_post: SHARE_NOTE,
  read_board: READ_NOTES,
  read_scratch: READ_NOTES,
  list_scratch: READ_NOTES,
  swarm_board_read: READ_NOTES,
  browser_navigate: OPEN_PAGE,
  browser_click: USE_PAGE,
  browser_type: USE_PAGE,
  browser_upload: USE_PAGE,
  browser_snapshot: w("web", "Looking at the page", "Looked at the page", "look at the page"),
  browser_screenshot: w("web", "Looking at the page", "Looked at the page", "look at the page"),
  quiz: QUESTION,
  explain: QUESTION,
  probe: QUESTION,
  problem: CHALLENGE,
  pose_coding_challenge: CHALLENGE,
  pose_debug_challenge: CHALLENGE,
  grade_coding_submission: GRADE,
  grade_debug_patch: GRADE,
  reveal_debug_fix: SOLUTION,
  conclude: SOLUTION,
  plan_init: w("generic", "Planning the lesson", "Planned the lesson", "plan the lesson"),
  probe_done: PROGRESS,
  diagnose_verdict: PROGRESS,
  review_flashcard: PROGRESS,
  generate_flashcards: w("edit", "Making flashcards", "Made flashcards", "make the flashcards"),
};

/** Steps with their own place on screen: the task list and the question card. */
const SHOWN_ELSEWHERE = new Set(["todowrite", "ask_question"]);

export function isShownElsewhere(toolName: string | undefined): boolean {
  return SHOWN_ELSEWHERE.has(toolName?.toLowerCase() ?? "");
}

export interface ToolDescription {
  icon: ToolIcon;
  /** What is happening, or happened, in words: "Searching the web". */
  label: string;
  /** What it was about: "postgres hnsw". */
  target?: string;
}

/** `Connector (GitHub) -> Searching "auth" -> Done`, as the server words a connector's call. */
function describeConnectorCall(activity: LiveChatActivity): ToolDescription | null {
  const [domain = "", action = ""] = activity.summary.split(" -> ");
  const name = /^Connector \((.+)\)$/.exec(domain)?.[1];
  if (!name) return null;
  const connector = name === "connector" ? "a connected app" : name;
  const [, verb = "", about] = /^([^"]*?)\s*(?:"(.*)")?$/.exec(action) ?? [];
  const called = /^Calling (.+)$/.exec(verb)?.[1];
  const target = about || called?.replace(/[_-]+/g, " ");
  const isSearch = verb === "Searching";
  const wording = isSearch
    ? w("search", `Searching ${connector}`, `Searched ${connector}`, `search ${connector}`)
    : w("generic", `Using ${connector}`, `Used ${connector}`, `use ${connector}`);
  return { icon: wording.icon, label: labelFor(wording, activity), ...(target ? { target } : {}) };
}

function labelFor(wording: ToolWording, { status }: LiveChatActivity): string {
  if (status === "failed") return `Couldn’t ${wording.failed}`;
  return status === "completed" ? wording.done : wording.running;
}

/** The plain name of a tool nobody has worded yet: `mcp_acme_sync_items` → "acme sync items". */
function plainName(toolName: string): string {
  return toolName
    .replace(/^mcp_+/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_\-.]+/g, " ")
    .trim()
    .toLowerCase();
}

/** Describes a tool call to a reader, who should never meet its internal name or its data. */
export function describeTool(activity: LiveChatActivity): ToolDescription {
  const connector = describeConnectorCall(activity);
  if (connector) return connector;
  const wording = TOOL_WORDING[activity.toolName?.toLowerCase() ?? ""];
  if (wording) {
    return {
      icon: wording.icon,
      label: labelFor(wording, activity),
      ...(activity.target ? { target: activity.target } : {}),
    };
  }
  if (!activity.toolName) return { icon: "generic", label: activity.summary };
  const name = plainName(activity.toolName) || "a tool";
  return {
    icon: "generic",
    label: labelFor(w("generic", `Using ${name}`, `Used ${name}`, `use ${name}`), activity),
    ...(activity.target ? { target: activity.target } : {}),
  };
}

/** Data the server should have put into words. Showing nothing is better than showing it raw. */
export function isRawData(text: string): boolean {
  return /^\s*[[{<]/.test(text) || /"[\w$-]+"\s*:/.test(text);
}

/** One line for a finished stretch of work: "Searched the web, read 3 files". */
export function summarizeTools(activities: readonly LiveChatActivity[]): string {
  const counts = new Map<string, number>();
  for (const activity of activities) {
    if (activity.kind !== "tool" || activity.status === "failed") continue;
    const { label } = describeTool(activity);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const steps = [...counts].map(([label, count]) => {
    if (count > 1 && (label === "Read" || label === "Wrote" || label === "Edited")) {
      return `${label} ${count} files`;
    }
    if (count > 1 && label === "Ran") return `Ran ${count} commands`;
    if (label === "Read" || label === "Wrote" || label === "Edited") return `${label} a file`;
    if (label === "Ran") return "Ran a command";
    if (label === "Opened") return count > 1 ? `Opened ${count} pages` : "Opened a page";
    if (count > 1) return `${label} (${count}×)`;
    return label;
  });
  const shown = steps.slice(0, 2);
  const more = steps.length - shown.length;
  return [
    ...shown.map((step, index) =>
      index === 0 ? step : step.charAt(0).toLowerCase() + step.slice(1)
    ),
    ...(more > 0 ? [`${more} more`] : []),
  ].join(", ");
}
