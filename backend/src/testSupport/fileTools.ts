import path from "node:path";
import { executeSandboxTool } from "../domains/skills/application/sandboxTools.js";
import type { SkillChatPort } from "../domains/skills/application/skillChatPort.js";
import type { SandboxPaths } from "../platform/sandbox/sandboxManager.js";

/** Runs a tool the way the chat does, for a sandbox on this server. */
export const runTool = (toolName: string, input: Record<string, unknown>, paths: SandboxPaths) =>
  executeSandboxTool(toolName, input, path.basename(paths.baseDir), paths, {} as SkillChatPort);

export const executeRead = (
  file: string,
  paths: SandboxPaths,
  options: { offset?: unknown; limit?: unknown } = {}
) => runTool("Read", { path: file, ...options }, paths);

export const executeWrite = (file: string, content: string, paths: SandboxPaths) =>
  runTool("Write", { path: file, content }, paths);

export const executeEdit = (
  file: string,
  oldString: string,
  newString: string,
  paths: SandboxPaths,
  options: { replaceAll?: boolean } = {}
) => runTool("Edit", { path: file, oldString, newString, ...options }, paths);

export const executeGlob = (
  pattern: string,
  paths: SandboxPaths,
  options: { maxResults?: number } = {}
) => runTool("Glob", { pattern, ...options }, paths);
