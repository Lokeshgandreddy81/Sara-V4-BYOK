import type { ChatAttachmentFile } from "../../../app/files/chatAttachments";
import type { ArtifactItem } from "../../artifacts";
import type { ProjectItem } from "../../projects";
import type { SkillItem } from "../../skills";
import type { SwarmMode } from "./chatTypes";

export type ComposerTriggerKind = "slash" | "mention";

export interface ComposerTriggerMatch {
  kind: ComposerTriggerKind;
  query: string;
  replaceStart: number;
  replaceEnd: number;
}

export type ComposerSlashCommandId =
  | "btw"
  | "goal"
  | "new"
  | "temp"
  | "compact"
  | "auto"
  | "swarm"
  | "teamwork"
  | "direct"
  | "browser"
  | "files"
  | "skills"
  | "projects"
  | "providers"
  | "plugins"
  | "benchmarks"
  | "roadmaps"
  | "export"
  | "find"
  | "instructions"
  | "learn"
  | "boost"
  | "model"
  | "theme"
  | "review"
  | "diff"
  | "plan"
  | "grill-me"
  | "schedule"
  | "teaching"
  | "practice"
  | "diagnose"
  | "flashcards"
  | "coding"
  | "debug"
  | "teachback"
  | "sql"
  | "notes"
  | "draw"
  | "side"
  | "clear";

export type ComposerSlashCommandCategory =
  | "Plan & Think"
  | "Code & Review"
  | "Study & Practice"
  | "Agents & Tools"
  | "Workspace & Chat";

export const SLASH_COMMAND_CATEGORY_ORDER: readonly ComposerSlashCommandCategory[] = [
  "Plan & Think",
  "Code & Review",
  "Study & Practice",
  "Agents & Tools",
  "Workspace & Chat",
] as const;

export interface ComposerSlashCommand {
  id: ComposerSlashCommandId;
  command: string;
  label: string;
  description: string;
  category?: ComposerSlashCommandCategory;
  keywords?: string[];
  disabled?: boolean;
  disabledReason?: string;
}

export interface BuildSlashCommandsOptions {
  hasNewChat: boolean;
  hasToggleTemp: boolean;
  isTemporaryChat: boolean;
  hasCompact: boolean;
  canCompact: boolean;
  compactDisabledReason?: string;
  hasSwarmMode?: boolean;
  swarmMode?: SwarmMode;
  hasOpenFiles: boolean;
  hasOpenSkills: boolean;
  hasOpenProjects: boolean;
  hasOpenProviders: boolean;
  hasOpenPlugins?: boolean;
  hasOpenBenchmarks: boolean;
  hasOpenRoadmaps?: boolean;
  hasOpenThemes?: boolean;
  hasExport?: boolean;
  hasFind?: boolean;
  hasOpenCustomInstructions?: boolean;
  hasPlan?: boolean;
  hasSchedule?: boolean;
  hasBoost?: boolean;
  hasDraftContent: boolean;
}

export type ComposerMentionCategory =
  "agent" | "file" | "skill" | "project" | "artifact" | "action";

export type ComposerMentionAction = "attach_file" | "open_skills";

export interface ComposerMentionItem {
  id: string;
  category: ComposerMentionCategory;
  label: string;
  subtitle?: string;
  insertText: string;
  attachment?: ChatAttachmentFile;
  action?: ComposerMentionAction;
}

/** An agent of this chat, which the user can write to by name. */
export interface ComposerAgent {
  id: string;
  name: string;
  task: string;
}

export interface BuildMentionItemsSources {
  agents?: readonly ComposerAgent[];
  attachments?: readonly ChatAttachmentFile[];
  enabledSkills?: readonly SkillItem[];
  projects?: readonly ProjectItem[];
  artifacts?: readonly ArtifactItem[];
}

const MAX_CONTEXT_ATTACHMENT_CHARS = 24_000;
const MAX_PROJECT_TEXT_FILES = 5;

const SLASH_TRIGGER_RE = /(?:^|\s)(\/([a-zA-Z0-9_-]*))$/;
const MENTION_TRIGGER_RE = /(?:^|\s)(@([^\s@]*))$/;

const LANGUAGE_EXTENSIONS: Record<string, string> = {
  typescript: "ts",
  ts: "ts",
  tsx: "tsx",
  javascript: "js",
  js: "js",
  jsx: "jsx",
  python: "py",
  py: "py",
  markdown: "md",
  md: "md",
  json: "json",
  html: "html",
  css: "css",
  scss: "scss",
  sql: "sql",
  yaml: "yml",
  yml: "yml",
  bash: "sh",
  sh: "sh",
  shell: "sh",
  zsh: "sh",
  rust: "rs",
  rs: "rs",
  go: "go",
  java: "java",
  xml: "xml",
  csv: "csv",
  text: "txt",
  plaintext: "txt",
};

/**
 * Detects an active `/` slash command or `@` context mention immediately
 * preceding `cursorIndex`, requiring the sigil at index 0 or after whitespace.
 */
export function detectComposerTrigger(
  text: string,
  cursorIndex: number
): ComposerTriggerMatch | null {
  const clampedCursor = Math.max(0, Math.min(cursorIndex, text.length));
  const beforeCursor = text.slice(0, clampedCursor);

  const slashMatch = SLASH_TRIGGER_RE.exec(beforeCursor);
  if (slashMatch) {
    const token = slashMatch[1];
    const query = slashMatch[2] ?? "";
    return {
      kind: "slash",
      query,
      replaceStart: clampedCursor - token.length,
      replaceEnd: clampedCursor,
    };
  }

  const mentionMatch = MENTION_TRIGGER_RE.exec(beforeCursor);
  if (mentionMatch) {
    const token = mentionMatch[1];
    const query = mentionMatch[2] ?? "";
    return {
      kind: "mention",
      query,
      replaceStart: clampedCursor - token.length,
      replaceEnd: clampedCursor,
    };
  }

  return null;
}

/**
 * Builds the list of available `/` slash commands from composer capabilities,
 * ordered cleanly by category with Sentence case labels and disabled items last.
 */
export function buildSlashCommands(options: BuildSlashCommandsOptions): ComposerSlashCommand[] {
  const commands: ComposerSlashCommand[] = [];

  // 1. Plan & Think
  if (options.hasPlan || options.hasSwarmMode) {
    commands.push({
      id: "plan",
      command: "/plan",
      label: "Plan",
      category: "Plan & Think",
      description:
        options.swarmMode === "plan"
          ? "Active · Plan carefully before executing a task."
          : "Plan carefully before executing a task.",
      keywords: ["steps", "roadmap", "checklist", "blueprint", "readonly"],
    });
  }

  commands.push(
    {
      id: "grill-me",
      command: "/grill-me",
      label: "Grill me",
      category: "Plan & Think",
      description: "Align one question at a time before planning",
      keywords: ["interview", "clarify", "questions", "align", "spec"],
    },
    {
      id: "learn",
      command: "/learn",
      label: "Learn",
      category: "Plan & Think",
      description: "Save a correction as a rule or skill",
      keywords: ["memory", "rule", "preference", "instructions", "persist", "teach", "practice"],
    }
  );

  // 2. Code & Review
  commands.push(
    {
      id: "review",
      command: "/review",
      label: "Review",
      category: "Code & Review",
      description: "Audit changes and diffs with severity triage",
      keywords: ["audit", "bugs", "quality", "inspect", "code", "diff", "patch"],
    },
    {
      id: "coding",
      command: "/coding",
      label: "Coding",
      category: "Code & Review",
      description: "Solve a coding challenge with live tests",
      keywords: ["code", "challenge", "algorithm", "kata", "sandbox", "tests"],
    }
  );

  // 3. Study & Practice
  commands.push(
    {
      id: "flashcards",
      command: "/flashcards",
      label: "Flashcards",
      category: "Study & Practice",
      description: "Review spaced-repetition cards with FSRS",
      keywords: ["cards", "deck", "fsrs", "spaced", "repetition", "anki", "memorize"],
    },
    {
      id: "notes",
      command: "/notes",
      label: "Notes",
      category: "Study & Practice",
      description: "Capture structured session notes",
      keywords: ["note", "notes", "summary", "takeaways", "highlights", "markdown"],
    }
  );

  // 4. Agents & Tools
  commands.push(
    {
      id: "teamwork",
      command: "/teamwork",
      label: "Teamwork",
      category: "Agents & Tools",
      description: "Coordinate parallel specialist agents",
      keywords: ["team", "agents", "swarm", "parallel", "orchestrate"],
    },
    {
      id: "browser",
      command: "/browser",
      label: "Browser",
      category: "Agents & Tools",
      description: "Use a browser agent for web tasks",
      keywords: ["web", "browse", "url", "scrape", "navigate"],
    }
  );

  // 5. Workspace & Chat (kept minimal: model, benchmarks, compact)
  const workspaceCommands: ComposerSlashCommand[] = [
    {
      id: "model",
      command: "/model",
      label: "Model",
      category: "Workspace & Chat",
      description: "Switch model or reasoning effort",
      keywords: ["llm", "provider", "switch", "catalog", "reasoning"],
    },
  ];

  if (options.hasOpenThemes) {
    workspaceCommands.push({
      id: "theme",
      command: "/theme",
      label: "Theme",
      category: "Workspace & Chat",
      description: "Switch color theme",
      keywords: ["appearance", "color", "dark", "light", "palette", "themes"],
    });
  }
  if (options.hasOpenBenchmarks) {
    workspaceCommands.push({
      id: "benchmarks",
      command: "/benchmarks",
      label: "Benchmarks",
      category: "Workspace & Chat",
      description: "View model benchmarks and evals",
      keywords: ["evals", "scores", "performance"],
    });
  }
  if (options.hasOpenRoadmaps) {
    workspaceCommands.push({
      id: "roadmaps",
      command: "/roadmaps",
      label: "Roadmaps",
      category: "Workspace & Chat",
      description: "Open learning roadmaps",
      keywords: ["roadmap", "paths", "skills", "guides"],
    });
  }
  if (options.hasCompact) {
    workspaceCommands.push({
      id: "compact",
      command: "/compact",
      label: "Compact chat",
      category: "Workspace & Chat",
      description: "Summarize history to free context",
      keywords: ["summarize", "compress", "memory", "context"],
      disabled: !options.canCompact,
      disabledReason: !options.canCompact
        ? options.compactDisabledReason || "Context compaction is unavailable"
        : undefined,
    });
  }

  const enabledWorkspace = workspaceCommands.filter((c) => !c.disabled);
  const disabledWorkspace = workspaceCommands.filter((c) => c.disabled);
  commands.push(...enabledWorkspace, ...disabledWorkspace);

  return commands;
}

/**
 * Filters slash commands by command name, label, description, or keywords,
 * sorting prefix matches on the command name first.
 */
export function filterSlashCommands(
  commands: readonly ComposerSlashCommand[],
  query: string
): ComposerSlashCommand[] {
  const normalized = query.trim().toLowerCase().replace(/^\/+/, "");
  if (!normalized) {
    return [...commands];
  }

  const ranked: Array<{ command: ComposerSlashCommand; rank: number }> = [];

  for (const command of commands) {
    const bareCommand = command.command.replace(/^\/+/, "").toLowerCase();
    const labelLower = command.label.toLowerCase();
    const descLower = command.description.toLowerCase();
    const keywordMatch =
      command.keywords?.some((kw) => kw.toLowerCase().includes(normalized)) ?? false;

    let rank: number | null = null;
    if (bareCommand === normalized) {
      rank = 0;
    } else if (bareCommand.startsWith(normalized)) {
      rank = 1;
    } else if (bareCommand.includes(normalized) || labelLower.startsWith(normalized)) {
      rank = 2;
    } else if (labelLower.includes(normalized) || descLower.includes(normalized) || keywordMatch) {
      rank = 3;
    }

    if (rank !== null) {
      ranked.push({ command, rank });
    }
  }

  ranked.sort((a, b) => a.rank - b.rank);
  return ranked.map((entry) => entry.command);
}

function slugifyContextName(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "item";
}

function capContextContent(content: string, maxChars = MAX_CONTEXT_ATTACHMENT_CHARS): string {
  if (content.length <= maxChars) {
    return content;
  }
  const suffix = "\n\n[Truncated at 24,000 characters]";
  if (maxChars <= suffix.length) {
    return content.slice(0, maxChars);
  }
  return `${content.slice(0, maxChars - suffix.length)}${suffix}`;
}

function resolveArtifactExtension(artifact: ArtifactItem): string {
  const lang = artifact.language?.trim().toLowerCase();
  if (lang) {
    if (LANGUAGE_EXTENSIONS[lang]) {
      return LANGUAGE_EXTENSIONS[lang];
    }
    if (/^[a-z0-9]+$/.test(lang)) {
      return lang;
    }
  }
  return artifact.category === "Documents" ? "md" : "txt";
}

/**
 * Formats a project's metadata, tasks, and up to 5 text files into a Markdown
 * attachment capped at 24,000 characters.
 */
export function buildProjectContextAttachment(project: ProjectItem): ChatAttachmentFile {
  const sections: string[] = [`# Project: ${project.name}`];

  if (project.description?.trim()) {
    sections.push(`## Description\n${project.description.trim()}`);
  }

  if (project.customInstructions?.trim()) {
    sections.push(`## Custom Instructions\n${project.customInstructions.trim()}`);
  }

  const tasks = project.tasks ?? [];
  if (tasks.length > 0) {
    const openCount = tasks.filter((task) => task.status !== "complete").length;
    const taskLines = tasks.map((task) => {
      const desc = task.description?.trim() ? ` — ${task.description.trim()}` : "";
      return `- [${task.status}] ${task.title}${desc}`;
    });
    sections.push(`## Tasks (${openCount} open / ${tasks.length} total)\n${taskLines.join("\n")}`);
  }

  const textFiles = (project.files ?? [])
    .filter((file) => typeof file.content === "string" && file.content.length > 0)
    .slice(0, MAX_PROJECT_TEXT_FILES);

  if (textFiles.length > 0) {
    const fileBlocks = textFiles.map((file) => `### ${file.name}\n\`\`\`\n${file.content}\n\`\`\``);
    sections.push(`## Files\n${fileBlocks.join("\n\n")}`);
  }

  const content = capContextContent(sections.join("\n\n"));
  const slug = slugifyContextName(project.name);

  return {
    id: `ctx-project-${project.id}`,
    name: `project-${slug}.md`,
    size: content.length,
    type: "text/markdown",
    content,
  };
}

/**
 * Formats an artifact into a plain-text attachment capped at 24,000 characters.
 */
export function buildArtifactContextAttachment(artifact: ArtifactItem): ChatAttachmentFile {
  const headerLines = [`Title: ${artifact.title}`, `Category: ${artifact.category}`];
  if (artifact.language?.trim()) {
    headerLines.push(`Language: ${artifact.language.trim()}`);
  }

  const rawContent = `${headerLines.join("\n")}\n\n${artifact.content}`;
  const content = capContextContent(rawContent);
  const slug = slugifyContextName(artifact.title);
  const ext = resolveArtifactExtension(artifact);

  return {
    id: `ctx-artifact-${artifact.id}`,
    name: `artifact-${slug}.${ext}`,
    size: content.length,
    type: "text/plain",
    content,
  };
}

function formatAttachmentSubtitle(file: ChatAttachmentFile): string {
  const parts: string[] = [];
  if (file.type?.trim()) {
    parts.push(file.type.trim());
  }
  if (file.size >= 1024) {
    parts.push(`${(file.size / 1024).toFixed(1)} KB`);
  } else {
    parts.push(`${file.size} B`);
  }
  return parts.join(" · ");
}

function formatProjectSubtitle(project: ProjectItem): string {
  const parts: string[] = [];
  const tasks = project.tasks ?? [];
  const files = project.files ?? [];

  if (tasks.length > 0) {
    const openCount = tasks.filter((task) => task.status !== "complete").length;
    parts.push(`${openCount} open / ${tasks.length} task${tasks.length === 1 ? "" : "s"}`);
  }
  if (files.length > 0) {
    parts.push(`${files.length} file${files.length === 1 ? "" : "s"}`);
  }
  if (parts.length > 0) {
    return parts.join(" · ");
  }
  if (project.description?.trim()) {
    return project.description.trim();
  }
  return "Project";
}

const agentMention = (name: string) => `@[${name}]`;

/** The agent a message is for: one that begins with the agent's name goes to that agent. */
export function readAgentMessage(
  text: string,
  agents: readonly ComposerAgent[]
): { agent: ComposerAgent; prompt: string } | null {
  const message = text.trim();
  const agent = agents.find(({ name }) => message.startsWith(agentMention(name)));
  const prompt = agent && message.slice(agentMention(agent.name).length).trim();
  return agent && prompt ? { agent, prompt } : null;
}

/**
 * Aggregates the chat's agents, attached files, active skills, projects, saved
 * artifacts, and quick actions into `@` mention candidates.
 */
export function buildMentionItems(sources: BuildMentionItemsSources): ComposerMentionItem[] {
  const items: ComposerMentionItem[] = [];

  for (const { id, name, task } of sources.agents ?? []) {
    items.push({
      id: `agent:${id}`,
      category: "agent",
      label: name,
      subtitle: task,
      insertText: `${agentMention(name)} `,
    });
  }

  for (const file of sources.attachments ?? []) {
    items.push({
      id: `file:${file.id}`,
      category: "file",
      label: file.name,
      subtitle: formatAttachmentSubtitle(file),
      insertText: `@${file.name} `,
    });
  }

  for (const skill of sources.enabledSkills ?? []) {
    items.push({
      id: `skill:${skill.id}`,
      category: "skill",
      label: skill.name,
      subtitle: skill.description || "Active skill",
      insertText: `@${skill.name} `,
    });
  }

  for (const project of sources.projects ?? []) {
    items.push({
      id: `project:${project.id}`,
      category: "project",
      label: project.name,
      subtitle: formatProjectSubtitle(project),
      insertText: `@${project.name} `,
      attachment: buildProjectContextAttachment(project),
    });
  }

  for (const artifact of sources.artifacts ?? []) {
    items.push({
      id: `artifact:${artifact.id}`,
      category: "artifact",
      label: artifact.title,
      subtitle: artifact.language || artifact.category,
      insertText: `@${artifact.title} `,
      attachment: buildArtifactContextAttachment(artifact),
    });
  }

  items.push(
    {
      id: "action:attach_file",
      category: "action",
      label: "Attach file or image…",
      subtitle: "Add files to this message",
      insertText: "",
      action: "attach_file",
    },
    {
      id: "action:open_skills",
      category: "action",
      label: "Manage skills…",
      subtitle: "Browse or toggle conversation skills",
      insertText: "",
      action: "open_skills",
    }
  );

  return items;
}

/**
 * Filters mention items by label, subtitle, or category; keeps exact and
 * prefix label matches first and quick actions at the bottom.
 */
export function filterMentionItems(
  items: readonly ComposerMentionItem[],
  query: string
): ComposerMentionItem[] {
  const normalized = query.trim().toLowerCase();

  if (!normalized) {
    const contextItems = items.filter((item) => item.category !== "action");
    const actionItems = items.filter((item) => item.category === "action");
    return [...contextItems, ...actionItems];
  }

  const rankedContext: Array<{ item: ComposerMentionItem; rank: number }> = [];
  const rankedActions: Array<{ item: ComposerMentionItem; rank: number }> = [];

  for (const item of items) {
    const labelLower = item.label.toLowerCase();
    const subtitleLower = item.subtitle?.toLowerCase() ?? "";
    const categoryLower = item.category.toLowerCase();

    let rank: number | null = null;
    if (labelLower === normalized) {
      rank = 0;
    } else if (labelLower.startsWith(normalized)) {
      rank = 1;
    } else if (labelLower.includes(normalized)) {
      rank = 2;
    } else if (subtitleLower.includes(normalized) || categoryLower.includes(normalized)) {
      rank = 3;
    }

    if (rank === null) {
      continue;
    }

    if (item.category === "action") {
      rankedActions.push({ item, rank });
    } else {
      rankedContext.push({ item, rank });
    }
  }

  rankedContext.sort((a, b) => a.rank - b.rank);
  rankedActions.sort((a, b) => a.rank - b.rank);

  return [...rankedContext.map((entry) => entry.item), ...rankedActions.map((entry) => entry.item)];
}

/**
 * Replaces the detected trigger span in `text` with `replacement` and returns
 * the updated text along with the resulting cursor position.
 */
export function replaceTriggerToken(
  text: string,
  trigger: ComposerTriggerMatch,
  replacement: string
): { nextText: string; nextCursor: number } {
  const start = Math.max(0, Math.min(trigger.replaceStart, text.length));
  const end = Math.max(start, Math.min(trigger.replaceEnd, text.length));
  const nextText = `${text.slice(0, start)}${replacement}${text.slice(end)}`;
  return {
    nextText,
    nextCursor: start + replacement.length,
  };
}
