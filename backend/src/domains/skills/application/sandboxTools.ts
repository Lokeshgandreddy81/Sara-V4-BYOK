import { createHash } from "node:crypto";
import type { Sandbox } from "@vercel/sandbox";
import type { CommandSession } from "../../../platform/sandbox/commandSession.js";
import { runFileTool } from "../../../platform/sandbox/fileTools.js";
import { networkHint, sitesOf } from "../../../platform/sandbox/networkAccess.js";
import type { ToolImage } from "../../../platform/sandbox/toolImage.js";
import { checkBashRateLimit, recordBashCpuUsage } from "./rateLimits.js";
import { MAX_COMMAND_TIMEOUT_MS } from "../../../platform/sandbox/commandLimits.js";
import { chooseSandboxExecutor, runCommand } from "../../../platform/sandbox/sandboxExecutor.js";
import { initSandbox, type SandboxPaths } from "../../../platform/sandbox/sandboxManager.js";
import type { SkillChatPort, SkillRecord } from "./skillChatPort.js";
import { getSkillChatPort } from "./skillRepositoryProvider.js";
import { SkillIntegrityError } from "./skillStorage.js";
import { openSkill, type SkillPackage } from "./skillTrust.js";
import {
  REMOTE_SKILLS_DIR,
  isVercel,
  openSandbox,
} from "../../../platform/sandbox/vercelSandbox.js";
import {
  localWorkspace,
  remoteWorkspace,
  type Workspace,
} from "../../../platform/sandbox/workspace.js";

/** What a sandbox tool returns. */
export interface SandboxToolResult {
  content: string;
  isError?: boolean;
  exitCode?: number;
  timedOut?: boolean;
  images?: ToolImage[];
}

/** Runs a command next to a chat's files, within the limits for it. */
export async function executeBash(
  command: string,
  paths: SandboxPaths,
  options: {
    timeoutMs?: number | undefined;
    workdir?: string | undefined;
    /** The sites it may reach, which the user has allowed. */
    sites?: readonly string[] | undefined;
    /** Leaves the command running in this session instead of waiting for its end. */
    background?: CommandSession | undefined;
    conversationId?: string;
    userId?: string | null;
    signal?: AbortSignal | undefined;
  } = {}
): Promise<{ content: string; isError?: boolean; exitCode?: number; timedOut?: boolean }> {
  const { timeoutMs, workdir, sites, background, conversationId, userId, signal } = options;
  if (conversationId) {
    const rateCheck = checkBashRateLimit(conversationId, userId);
    if (!rateCheck.allowed) {
      return {
        content: rateCheck.message || "Rate limit exceeded for Bash tool calls.",
        isError: true,
        exitCode: 1,
      };
    }
  }

  if (!command || !command.trim()) {
    return { content: "Error: Empty command.", isError: true, exitCode: 1 };
  }

  const executor = await chooseSandboxExecutor();
  const recordUsage = (durationMs: number) => {
    if (userId) recordBashCpuUsage(userId, durationMs);
  };
  if (background) {
    return background.start(
      command,
      (onOutput, limitMs) =>
        executor.start(command, paths, {
          timeoutMs: limitMs,
          workdir,
          sites,
          keepsInputOpen: true,
          onOutput,
        }),
      { timeoutMs, signal, onEnd: recordUsage }
    );
  }

  const start = Date.now();
  const result = await runCommand(executor, command, paths, {
    ...(timeoutMs ? { timeoutMs } : {}),
    workdir,
    sites,
    signal,
  });
  recordUsage(Date.now() - start);

  const output = [
    result.stdout ? result.stdout.trim() : "",
    result.stderr ? `STDERR:\n${result.stderr.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  if (result.exitCode !== 0 || result.timedOut) {
    return {
      content: (output || `Command exited with code ${result.exitCode}`) + networkHint(output),
      isError: true,
      exitCode: result.exitCode,
      ...(result.timedOut ? { timedOut: true } : {}),
    };
  }

  return { content: output || "(Command produced no output)", exitCode: result.exitCode };
}

/** The skills that a sandbox is known to have, so that it need not be asked for each tool. */
const mountedSkills = new WeakMap<Sandbox, string>();
const SKILLS_VERSION_FILE = `${REMOTE_SKILLS_DIR}.version`;

/** Opens the skills of a chat, without those whose files are not the approved ones. */
export async function openSkills(
  skills: readonly SkillRecord[],
  repo: SkillChatPort
): Promise<Array<SkillRecord & SkillPackage>> {
  const opened = await Promise.all(
    skills.map(async (skill) => {
      try {
        return { ...skill, ...(await openSkill(repo, skill)) };
      } catch (error) {
        return leaveOut(skill, error);
      }
    })
  );
  return opened.flatMap((skill) => skill ?? []);
}

function leaveOut(skill: SkillRecord, error: unknown): null {
  if (!(error instanceof SkillIntegrityError)) throw error;
  console.warn(`[sandbox] Left out the skill '${skill.name}': ${error.message}`);
  return null;
}

/** Copies the skills of a chat into its sandbox, unless it has them already. */
async function mountSkills(
  sandbox: Sandbox,
  skills: SkillRecord[],
  repo: SkillChatPort
): Promise<void> {
  const versions = skills
    .map(({ id, version, updatedAt, scope, name }) =>
      [scope, name, id, version, updatedAt].join(":")
    )
    .sort();
  const signature = createHash("sha256").update(versions.join("\n")).digest("hex");
  if (mountedSkills.get(sandbox) === signature) return;
  const mounted = await sandbox.readFileToBuffer({ path: SKILLS_VERSION_FILE });
  if (mounted?.toString("utf8") === signature) {
    mountedSkills.set(sandbox, signature);
    return;
  }
  mountedSkills.delete(sandbox);

  const cleared = await sandbox.runCommand("sh", [
    "-c",
    `rm -rf ${REMOTE_SKILLS_DIR} ${SKILLS_VERSION_FILE} && mkdir -p ${REMOTE_SKILLS_DIR}`,
  ]);
  if (cleared.exitCode !== 0) {
    throw new Error("Could not refresh the visible skill files in the sandbox.");
  }
  // The bytes are fetched here, so that no key for the storage reaches the sandbox.
  const mounts: Array<{ path: string; content: Buffer; mode: number }> = [];
  for (const skill of await openSkills(skills, repo)) {
    const contents: typeof mounts = [];
    try {
      for (const { relativePath } of skill.files) {
        const content = await skill.read(relativePath);
        if (!content) continue;
        const path = `${REMOTE_SKILLS_DIR}/${skill.scope}/${skill.name}/${relativePath}`;
        contents.push({ path, content, mode: 0o444 });
      }
      mounts.push(...contents);
    } catch (error) {
      leaveOut(skill, error);
    }
  }
  // Written last, so that a copy that was cut short is made again.
  mounts.push({ path: SKILLS_VERSION_FILE, content: Buffer.from(signature), mode: 0o444 });
  await sandbox.writeFiles(mounts);
  mountedSkills.set(sandbox, signature);
}

function commandOptions(input: Record<string, unknown>, workspace: Workspace) {
  const seconds = input["timeoutSeconds"];
  if (seconds !== undefined && seconds !== null && !(Number(seconds) > 0)) {
    throw new Error("timeoutSeconds must be a positive number.");
  }
  const rawFolder = input["workdir"];
  const folder =
    typeof rawFolder === "string" && rawFolder ? workspace.locate(rawFolder) : undefined;
  if (folder?.area === "skills") throw new Error("workdir must be a folder in the workspace.");
  return {
    sites: sitesOf(input),
    timeoutMs: seconds ? Math.min(MAX_COMMAND_TIMEOUT_MS, Number(seconds) * 1_000) : undefined,
    workdir: folder && folder.path !== "." ? folder.path : undefined,
  };
}

const failed = (reason: string): SandboxToolResult => ({
  content: `Error: ${reason}`,
  isError: true,
});

/** Runs a tool that works with a chat's files or runs commands next to them. */
export async function executeSandboxTool(
  toolName: string,
  input: Record<string, unknown>,
  conversationId: string,
  paths?: SandboxPaths,
  repo: SkillChatPort = getSkillChatPort(),
  userId?: string | null,
  orgId?: string | null,
  signal?: AbortSignal | undefined,
  {
    commands,
    mayReach,
  }: {
    /** Where commands can go on in the background. Without it there are none. */
    commands?: CommandSession | undefined;
    /** Whether the user has allowed these sites. Without it no command can name any. */
    mayReach?: ((sites: readonly string[]) => boolean) | undefined;
  } = {}
): Promise<SandboxToolResult> {
  if (signal?.aborted) return failed("Tool execution was cancelled.");
  if (toolName === "BashSession") {
    return commands
      ? commands.look(input, signal)
      : failed("There are no background commands here.");
  }

  const loadSkills = () => repo.getConversationSkills(conversationId, userId, orgId);
  const sandboxPaths =
    paths ?? initSandbox(conversationId, await openSkills(await loadSkills(), repo));
  let workspace = localWorkspace(sandboxPaths);
  if (isVercel()) {
    const sandbox = await openSandbox(conversationId);
    await mountSkills(sandbox, await loadSkills(), repo);
    workspace = remoteWorkspace(sandbox, sandboxPaths);
  }

  if (toolName === "Bash") {
    let options: ReturnType<typeof commandOptions>;
    try {
      options = commandOptions(input, workspace);
    } catch (error) {
      return failed(error instanceof Error ? error.message : String(error));
    }
    if (options.sites.length > 0 && !mayReach?.(options.sites)) {
      return failed("Commands cannot reach other sites here. Run it without sites.");
    }
    const wantsBackground = input["background"] === true;
    if (wantsBackground && !commands) return failed("Commands cannot run in the background here.");
    return executeBash(typeof input["command"] === "string" ? input["command"] : "", sandboxPaths, {
      ...options,
      background: wantsBackground ? commands : undefined,
      conversationId,
      userId: userId ?? null,
      signal,
    });
  }
  const result = await runFileTool(toolName, input, {
    workspace,
    conversationId,
    userId,
    signal,
    attachmentsDir: isVercel() ? undefined : sandboxPaths.attachmentsDir,
  });
  return result ?? failed(`Unknown tool '${toolName}'.`);
}
