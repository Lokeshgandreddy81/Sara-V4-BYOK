import assert from "node:assert/strict";
import test from "node:test";
import {
  buildArtifactContextAttachment,
  buildMentionItems,
  readAgentMessage,
  buildProjectContextAttachment,
  buildSlashCommands,
  detectComposerTrigger,
  filterMentionItems,
  filterSlashCommands,
  replaceTriggerToken,
  type BuildSlashCommandsOptions,
} from "./composerAutocomplete";
import type { ChatAttachmentFile } from "../../../app/files/chatAttachments";
import type { ArtifactItem } from "../../artifacts/services/artifactStore";
import type { ProjectItem } from "../../projects/components/projectTypes";
import type { SkillItem } from "../../skills";

function makeSlashOptions(
  overrides: Partial<BuildSlashCommandsOptions> = {}
): BuildSlashCommandsOptions {
  return {
    hasNewChat: true,
    hasToggleTemp: true,
    isTemporaryChat: false,
    hasCompact: true,
    canCompact: true,
    hasOpenFiles: true,
    hasOpenSkills: true,
    hasOpenProjects: true,
    hasOpenProviders: true,
    hasOpenPlugins: true,
    hasOpenBenchmarks: true,
    hasDraftContent: true,
    ...overrides,
  };
}

test("detectComposerTrigger detects slash and mention triggers at start, after whitespace, and mid-sentence", () => {
  assert.deepEqual(detectComposerTrigger("/", 1), {
    kind: "slash",
    query: "",
    replaceStart: 0,
    replaceEnd: 1,
  });

  assert.deepEqual(detectComposerTrigger("/comp", 5), {
    kind: "slash",
    query: "comp",
    replaceStart: 0,
    replaceEnd: 5,
  });

  assert.deepEqual(detectComposerTrigger("Please run /new_chat-2 now", 22), {
    kind: "slash",
    query: "new_chat-2",
    replaceStart: 11,
    replaceEnd: 22,
  });

  assert.deepEqual(detectComposerTrigger("Line 1\n@spec", 12), {
    kind: "mention",
    query: "spec",
    replaceStart: 7,
    replaceEnd: 12,
  });

  assert.deepEqual(detectComposerTrigger("Check @", 7), {
    kind: "mention",
    query: "",
    replaceStart: 6,
    replaceEnd: 7,
  });
});

test("detectComposerTrigger ignores embedded sigils and respects cursor position", () => {
  assert.equal(detectComposerTrigger("user@example.com", 16), null);
  assert.equal(detectComposerTrigger("user@example.com", 5), null);
  assert.equal(detectComposerTrigger("http://foo/bar", 14), null);
  assert.equal(detectComposerTrigger("http://foo/bar", 6), null);
  assert.equal(detectComposerTrigger("src/app", 7), null);

  // Cursor before the token does not trigger
  assert.equal(detectComposerTrigger("/new", 0), null);
  assert.equal(detectComposerTrigger("hello @doc", 5), null);

  // Cursor after trailing space does not trigger
  assert.equal(detectComposerTrigger("/new ", 5), null);
  assert.equal(detectComposerTrigger("@doc ", 5), null);

  // Cursor positioned inside the token detects prefix up to cursor
  assert.deepEqual(detectComposerTrigger("Check @readme.md later", 11), {
    kind: "mention",
    query: "read",
    replaceStart: 6,
    replaceEnd: 11,
  });
});

test("buildSlashCommands respects capability flags and exposes disabled state on /compact", () => {
  const commands = buildSlashCommands(
    makeSlashOptions({
      hasToggleTemp: false,
      hasOpenBenchmarks: false,
      canCompact: false,
      compactDisabledReason: "Requires at least 10 messages",
      hasDraftContent: false,
    })
  );

  assert.equal(
    commands.some((cmd) => cmd.id === "temp"),
    false
  );
  assert.equal(
    commands.some((cmd) => cmd.id === "benchmarks"),
    false
  );

  const compact = commands.find((cmd) => cmd.id === "compact");
  assert.ok(compact);
  assert.equal(compact.disabled, true);
  assert.equal(compact.disabledReason, "Requires at least 10 messages");

  const clear = commands.find((cmd) => cmd.id === "clear");
  assert.ok(clear);
  assert.equal(clear.disabled, true);
});

test("buildSlashCommands includes /export only when hasExport is true", () => {
  const omittedByDefault = buildSlashCommands(makeSlashOptions());
  assert.equal(
    omittedByDefault.some((cmd) => cmd.id === "export"),
    false
  );

  const omittedExplicitly = buildSlashCommands(makeSlashOptions({ hasExport: false }));
  assert.equal(
    omittedExplicitly.some((cmd) => cmd.id === "export"),
    false
  );

  const included = buildSlashCommands(makeSlashOptions({ hasExport: true }));
  const exportCmd = included.find((cmd) => cmd.id === "export");
  assert.ok(exportCmd);
  assert.equal(exportCmd.command, "/export");
  assert.equal(exportCmd.label, "Export chat");
});

test("buildSlashCommands includes /find only when hasFind is true", () => {
  const omittedByDefault = buildSlashCommands(makeSlashOptions());
  assert.equal(
    omittedByDefault.some((cmd) => cmd.id === "find"),
    false
  );

  const omittedExplicitly = buildSlashCommands(makeSlashOptions({ hasFind: false }));
  assert.equal(
    omittedExplicitly.some((cmd) => cmd.id === "find"),
    false
  );

  const included = buildSlashCommands(makeSlashOptions({ hasFind: true }));
  const findCmd = included.find((cmd) => cmd.id === "find");
  assert.ok(findCmd);
  assert.equal(findCmd.command, "/find");
  assert.equal(findCmd.label, "Find in chat");
  assert.equal(findCmd.description, "Search messages in this conversation (⌘F)");
  assert.deepEqual(findCmd.keywords, ["search", "grep", "ctrl+f", "cmd+f"]);
});

test("buildSlashCommands includes /instructions only when hasOpenCustomInstructions is true", () => {
  const omittedByDefault = buildSlashCommands(makeSlashOptions());
  assert.equal(
    omittedByDefault.some((cmd) => cmd.id === "instructions"),
    false
  );

  const omittedExplicitly = buildSlashCommands(
    makeSlashOptions({ hasOpenCustomInstructions: false })
  );
  assert.equal(
    omittedExplicitly.some((cmd) => cmd.id === "instructions"),
    false
  );

  const included = buildSlashCommands(makeSlashOptions({ hasOpenCustomInstructions: true }));
  const instructionsCmd = included.find((cmd) => cmd.id === "instructions");
  assert.ok(instructionsCmd);
  assert.equal(instructionsCmd.command, "/instructions");
  assert.equal(instructionsCmd.label, "Custom instructions");
});

test("buildSlashCommands includes /auto, /swarm, and /direct when hasSwarmMode is true and reflects active swarmMode", () => {
  const omittedByDefault = buildSlashCommands(makeSlashOptions());
  assert.equal(
    omittedByDefault.some((cmd) => cmd.id === "auto" || cmd.id === "swarm" || cmd.id === "direct"),
    false
  );

  const omittedExplicitly = buildSlashCommands(makeSlashOptions({ hasSwarmMode: false }));
  assert.equal(
    omittedExplicitly.some((cmd) => cmd.id === "auto" || cmd.id === "swarm" || cmd.id === "direct"),
    false
  );

  const autoActive = buildSlashCommands(
    makeSlashOptions({ hasSwarmMode: true, swarmMode: "auto" })
  );
  assert.equal(autoActive.find((cmd) => cmd.id === "auto")?.command, "/auto");
  assert.equal(
    autoActive.find((cmd) => cmd.id === "auto")?.description,
    "Active · Sara decides direct vs swarm"
  );
  assert.equal(
    autoActive.find((cmd) => cmd.id === "swarm")?.description,
    "Decompose with parallel specialists"
  );
  assert.equal(
    autoActive.find((cmd) => cmd.id === "direct")?.description,
    "Answer directly without spawning a swarm"
  );

  const swarmActive = buildSlashCommands(
    makeSlashOptions({ hasSwarmMode: true, swarmMode: "swarm" })
  );
  assert.equal(
    swarmActive.find((cmd) => cmd.id === "auto")?.description,
    "Let Sara decide direct vs swarm"
  );
  assert.equal(
    swarmActive.find((cmd) => cmd.id === "swarm")?.description,
    "Active · Parallel specialist agents"
  );

  const directActive = buildSlashCommands(
    makeSlashOptions({ hasSwarmMode: true, swarmMode: "off" })
  );
  assert.equal(
    directActive.find((cmd) => cmd.id === "direct")?.description,
    "Active · Single direct response"
  );

  const planActive = buildSlashCommands(
    makeSlashOptions({ hasSwarmMode: true, swarmMode: "plan" })
  );
  assert.equal(planActive.find((cmd) => cmd.id === "plan")?.command, "/plan");
  assert.equal(
    planActive.find((cmd) => cmd.id === "plan")?.description,
    "Active · Plan carefully before executing a task."
  );
});

test("filterSlashCommands prioritizes command prefix matches and matches keywords", () => {
  const commands = buildSlashCommands(makeSlashOptions());

  // "p" matches /practice, /projects, /plugins by command prefix ahead of description/keyword matches
  const pMatches = filterSlashCommands(commands, "p");
  assert.deepEqual(
    pMatches.slice(0, 3).map((cmd) => cmd.id),
    ["practice", "projects", "plugins"]
  );

  // Prefix on command beats substring/keyword matches
  const compMatches = filterSlashCommands(commands, "comp");
  assert.equal(compMatches[0]?.id, "compact");

  // Keyword match works case-insensitively
  const mcpMatches = filterSlashCommands(commands, "MCP");
  assert.deepEqual(
    mcpMatches.map((cmd) => cmd.id),
    ["plugins"]
  );

  // Leading slash in query is tolerated
  const filesMatches = filterSlashCommands(commands, "/fil");
  assert.equal(filesMatches[0]?.id, "files");
});

test("buildMentionItems and filterMentionItems aggregate sources, rank exact/prefix matches, and keep quick actions last", () => {
  const attachments: ChatAttachmentFile[] = [
    { id: "f1", name: "notes.md", size: 512, type: "text/markdown" },
  ];
  const enabledSkills: SkillItem[] = [
    {
      id: "s1",
      name: "code-review",
      description: "",
      scope: "builtin",
      version: 1,
    },
  ];
  const projects: ProjectItem[] = [
    {
      id: "p1",
      name: "Project Alpha",
      description: "Core architecture",
      customInstructions: "Use strict TypeScript.",
      colorTag: "indigo",
      createdAt: 1,
      updatedAt: 2,
      sessionCount: 1,
      tasks: [
        {
          id: "t1",
          title: "Design schema",
          status: "in_progress",
          estimatedDays: 2,
          delayDays: 0,
        },
        {
          id: "t2",
          title: "Bootstrap repo",
          status: "complete",
          estimatedDays: 1,
          delayDays: 0,
        },
      ],
      files: [{ id: "pf1", name: "spec.md", size: 10, content: "# Spec" }],
    },
  ];
  const artifacts: ArtifactItem[] = [
    {
      id: "a1",
      title: "Alpha Summary",
      category: "Documents",
      language: "markdown",
      content: "Artifact body",
      createdAt: 1,
      updatedAt: 2,
    },
  ];

  const items = buildMentionItems({
    attachments,
    enabledSkills,
    projects,
    artifacts,
  });

  assert.equal(items.length, 6);
  assert.equal(items[0]?.category, "file");
  assert.equal(items[0]?.insertText, "@notes.md ");
  assert.equal(items[1]?.category, "skill");
  assert.equal(items[1]?.subtitle, "Active skill");
  assert.equal(items[2]?.category, "project");
  assert.ok(items[2]?.attachment);
  assert.equal(items[3]?.category, "artifact");
  assert.ok(items[3]?.attachment);
  assert.deepEqual(
    items.slice(4).map((item) => item.action),
    ["attach_file", "open_skills"]
  );

  // Empty query preserves quick actions at the bottom
  const allFiltered = filterMentionItems(items, "");
  assert.deepEqual(
    allFiltered.slice(-2).map((item) => item.category),
    ["action", "action"]
  );

  // Prefix label match sorts ahead of substring match
  const alphaMatches = filterMentionItems(items, "alpha");
  assert.deepEqual(
    alphaMatches.map((item) => item.label),
    ["Alpha Summary", "Project Alpha"]
  );

  // Exact label match sorts first
  const exactMatches = filterMentionItems(items, "notes.md");
  assert.equal(exactMatches[0]?.id, "file:f1");

  // Matching quick action appears at bottom when non-action items also match
  const skillMatches = filterMentionItems(items, "skill");
  assert.equal(skillMatches[0]?.category, "skill");
  assert.equal(skillMatches[skillMatches.length - 1]?.action, "open_skills");
});

test("buildProjectContextAttachment formats sections, caps at 5 text files, and truncates at 24k chars", () => {
  const files: ChatAttachmentFile[] = Array.from({ length: 7 }, (_, idx) => ({
    id: `pf-${idx + 1}`,
    name: `file-${idx + 1}.txt`,
    size: 100,
    content: `Content of file ${idx + 1}`,
  }));

  const project: ProjectItem = {
    id: "proj-42",
    name: "Q4 Launch Plan!",
    description: "Launch roadmap",
    customInstructions: "Be concise.",
    colorTag: "emerald",
    createdAt: 1,
    updatedAt: 2,
    sessionCount: 3,
    tasks: [
      {
        id: "t1",
        title: "Finalize copy",
        status: "planned",
        estimatedDays: 3,
        delayDays: 0,
      },
      {
        id: "t2",
        title: "Ship v1",
        status: "complete",
        estimatedDays: 2,
        delayDays: 0,
      },
    ],
    files,
  };

  const attachment = buildProjectContextAttachment(project);
  assert.equal(attachment.id, "ctx-project-proj-42");
  assert.equal(attachment.name, "project-q4-launch-plan.md");
  assert.equal(attachment.type, "text/markdown");
  assert.ok(attachment.content);
  assert.equal(attachment.size, attachment.content.length);
  assert.match(attachment.content, /# Project: Q4 Launch Plan!/);
  assert.match(attachment.content, /## Custom Instructions\nBe concise\./);
  assert.match(attachment.content, /## Tasks \(1 open \/ 2 total\)/);
  assert.match(attachment.content, /file-5\.txt/);
  assert.doesNotMatch(attachment.content, /file-6\.txt/);

  // 24k truncation check
  const hugeProject: ProjectItem = {
    ...project,
    id: "proj-huge",
    files: [
      {
        id: "huge-file",
        name: "huge.txt",
        size: 30_000,
        content: "x".repeat(30_000),
      },
    ],
  };
  const hugeAttachment = buildProjectContextAttachment(hugeProject);
  assert.ok(hugeAttachment.content);
  assert.ok(hugeAttachment.content.length <= 24_000);
  assert.equal(hugeAttachment.size, hugeAttachment.content.length);
});

test("buildArtifactContextAttachment formats metadata, selects extension, and truncates at 24k chars", () => {
  const artifact: ArtifactItem = {
    id: "art-9",
    title: "API Client Helper",
    category: "Code",
    language: "typescript",
    content: "export const ping = () => 'pong';",
    createdAt: 1,
    updatedAt: 2,
  };

  const attachment = buildArtifactContextAttachment(artifact);
  assert.equal(attachment.id, "ctx-artifact-art-9");
  assert.equal(attachment.name, "artifact-api-client-helper.ts");
  assert.equal(attachment.type, "text/plain");
  assert.ok(attachment.content);
  assert.equal(attachment.size, attachment.content.length);
  assert.match(
    attachment.content,
    /^Title: API Client Helper\nCategory: Code\nLanguage: typescript/
  );
  assert.match(attachment.content, /export const ping/);

  const hugeArtifact: ArtifactItem = {
    ...artifact,
    id: "art-huge",
    language: undefined,
    category: "Documents",
    content: "y".repeat(30_000),
  };
  const hugeAttachment = buildArtifactContextAttachment(hugeArtifact);
  assert.equal(hugeAttachment.name, "artifact-api-client-helper.md");
  assert.ok(hugeAttachment.content);
  assert.ok(hugeAttachment.content.length <= 24_000);
  assert.equal(hugeAttachment.size, hugeAttachment.content.length);
});

test("replaceTriggerToken replaces only the trigger range and returns exact nextCursor", () => {
  const text = "Review @pro and summarize";
  const trigger = detectComposerTrigger(text, 11);
  assert.ok(trigger);

  const result = replaceTriggerToken(text, trigger, "@Project Alpha ");
  assert.equal(result.nextText, "Review @Project Alpha  and summarize");
  assert.equal(result.nextCursor, 22);
  assert.equal(result.nextText.slice(result.nextCursor), " and summarize");
});

test("buildSlashCommands exposes /plan and /schedule workflow shortcuts when enabled", () => {
  const withoutWorkflows = buildSlashCommands(makeSlashOptions());
  assert.equal(
    withoutWorkflows.some((cmd) => cmd.id === "plan" || cmd.id === "schedule"),
    false
  );

  const withWorkflows = buildSlashCommands(makeSlashOptions({ hasPlan: true, hasSchedule: true }));
  const planCmd = withWorkflows.find((cmd) => cmd.id === "plan");
  const scheduleCmd = withWorkflows.find((cmd) => cmd.id === "schedule");
  assert.ok(planCmd);
  assert.equal(planCmd.command, "/plan");
  assert.equal(planCmd.label, "Plan");
  assert.ok(scheduleCmd);
  assert.equal(scheduleCmd.command, "/schedule");
  assert.equal(scheduleCmd.label, "Schedule");

  const scheduleMatches = filterSlashCommands(withWorkflows, "sched");
  assert.equal(scheduleMatches[0]?.id, "schedule");
});

test("buildSlashCommands exposes all 10 Antigravity slash commands and filters them cleanly", () => {
  const commands = buildSlashCommands(
    makeSlashOptions({
      hasSwarmMode: true,
      hasPlan: true,
      hasSchedule: true,
      hasBoost: true,
    })
  );

  const expectedCommands = [
    "/btw",
    "/goal",
    "/compact",
    "/schedule",
    "/browser",
    "/plan",
    "/grill-me",
    "/teamwork",
    "/learn",
    "/boost",
    "/model",
    "/review",
    "/diff",
  ];

  for (const expected of expectedCommands) {
    const found = commands.find((cmd) => cmd.command === expected);
    assert.ok(found, `Expected slash command ${expected} to be registered`);
    const matches = filterSlashCommands(commands, expected.slice(1));
    assert.equal(matches[0]?.command, expected);
  }

  const grillMeCommand = commands.find((cmd) => cmd.command === "/grill-me");
  assert.ok(grillMeCommand);
  assert.equal(grillMeCommand.label, "Grill me");
  assert.equal(grillMeCommand.description, "Align one question at a time before planning");

  // Categories appear in clean, contiguous order and disabled actions sit at the end.
  const seenCategories: string[] = [];
  for (const cmd of commands) {
    assert.ok(cmd.category, `Expected category on ${cmd.command}`);
    if (seenCategories.at(-1) !== cmd.category) {
      assert.equal(
        seenCategories.includes(cmd.category),
        false,
        `Category "${cmd.category}" should be contiguous`
      );
      seenCategories.push(cmd.category);
    }
  }
  assert.deepEqual(seenCategories, [
    "Plan & Think",
    "Code & Review",
    "Study & Practice",
    "Agents & Tools",
    "Workspace & Chat",
  ]);
  const firstDisabledIndex = commands.findIndex((cmd) => cmd.disabled);
  if (firstDisabledIndex !== -1) {
    assert.ok(
      commands.slice(firstDisabledIndex).every((cmd) => cmd.disabled),
      "Disabled commands must sit at the bottom of the menu"
    );
  }
});

test("a message that begins with an agent's name is for that agent", () => {
  const agents = [
    { id: "a", name: "Raft Expert", task: "What do rafts carry?" },
    { id: "b", name: "Planner", task: "Plan the trip." },
  ];
  const [raftExpert] = filterMentionItems(buildMentionItems({ agents }), "raft");
  assert.equal(raftExpert!.category, "agent");
  assert.equal(raftExpert!.label, "Raft Expert");

  const read = (text: string) => {
    const message = readAgentMessage(text, agents);
    return message && [message.agent.id, message.prompt];
  };
  assert.deepEqual(read(`${raftExpert!.insertText}And in winter?`), ["a", "And in winter?"]);
  assert.equal(read(raftExpert!.insertText), null);
  assert.equal(read("Ask @[Planner] about winter."), null);
  assert.equal(read("@[Someone] hello"), null);
});
