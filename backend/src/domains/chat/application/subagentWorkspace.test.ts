import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  cleanupSubagentWorkspace,
  normalizeSubagentWorkspaceMode,
  prepareSubagentWorkspace,
  subagentWorkspaceExportDir,
} from "./subagentPrimitives.js";

const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};
const git = (dir: string, ...args: string[]) =>
  execFileSync("git", ["-C", dir, ...args], { env: gitEnv, encoding: "utf8" }).trim();

async function sandbox(t: { after: (fn: () => Promise<void>) => void }) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-ws-"));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const parent = path.join(base, "parent");
  await fs.mkdir(parent, { recursive: true });
  return { base, parent };
}

/** A repository with one commit, one uncommitted edit and one untracked file. */
async function dirtyRepo(parent: string): Promise<string> {
  git(parent, "init", "-q");
  await fs.writeFile(path.join(parent, "tracked.txt"), "committed\n");
  git(parent, "add", "tracked.txt");
  git(parent, "commit", "-q", "-m", "base");
  const head = git(parent, "rev-parse", "HEAD");
  await fs.writeFile(path.join(parent, "tracked.txt"), "uncommitted edit\n");
  await fs.writeFile(path.join(parent, "untracked.txt"), "new file\n");
  return head;
}

const read = (file: string) => fs.readFile(file, "utf8");
const exists = (file: string) =>
  fs.stat(file).then(
    () => true,
    () => false
  );

test("legacy workspace names map to the explicit modes", () => {
  assert.equal(normalizeSubagentWorkspaceMode("branch"), "snapshot");
  assert.equal(normalizeSubagentWorkspaceMode("share"), "worktree");
  assert.equal(normalizeSubagentWorkspaceMode("worktree"), "worktree");
  assert.equal(normalizeSubagentWorkspaceMode("anything"), "inherit");
});

test("worktree starts at HEAD of a dirty repo and records what it left out", async (t) => {
  const { base, parent } = await sandbox(t);
  const head = await dirtyRepo(parent);
  const handle = await prepareSubagentWorkspace({
    mode: "worktree",
    parentBaseDir: base,
    parentWorkspaceDir: parent,
    subagentConversationId: "sub-worktree",
  });
  assert.equal(handle.mode, "worktree");
  assert.equal(handle.isGitWorktree, true);
  assert.deepEqual(handle.provenance, {
    requestedMode: "worktree",
    mode: "worktree",
    basePath: path.resolve(parent),
    gitRepository: true,
    baseRevision: head,
    uncommittedChanges: "excluded",
    parentModifiedFiles: 1,
    parentUntrackedFiles: 1,
  });
  assert.equal(await read(path.join(handle.workspaceDir, "tracked.txt")), "committed\n");
  assert.equal(await exists(path.join(handle.workspaceDir, "untracked.txt")), false);

  // The worker's edits are exported before the worktree is removed.
  await fs.writeFile(path.join(handle.workspaceDir, "tracked.txt"), "worker edit\n");
  await fs.writeFile(path.join(handle.workspaceDir, "added.txt"), "worker file\n");
  const cleanup = await cleanupSubagentWorkspace(handle, parent);
  const exportDir = subagentWorkspaceExportDir(handle.isolatedRootDir!);
  assert.deepEqual(cleanup, { removed: true, exportedFiles: 2, deletedFiles: 0, exportDir });
  assert.equal(await read(path.join(exportDir, "files", "tracked.txt")), "worker edit\n");
  assert.equal(await read(path.join(exportDir, "files", "added.txt")), "worker file\n");
  assert.equal(JSON.parse(await read(path.join(exportDir, "workspace.json"))).baseRevision, head);
  assert.equal(await exists(handle.isolatedRootDir!), false);
  assert.equal(git(parent, "worktree", "list").split("\n").length, 1);
  // The parent's own uncommitted work is untouched.
  assert.equal(await read(path.join(parent, "tracked.txt")), "uncommitted edit\n");
  assert.equal(await read(path.join(parent, "untracked.txt")), "new file\n");
});

test("snapshot copies dirty and untracked files and exports edits and deletions", async (t) => {
  const { base, parent } = await sandbox(t);
  const head = await dirtyRepo(parent);
  const handle = await prepareSubagentWorkspace({
    mode: "snapshot",
    parentBaseDir: base,
    parentWorkspaceDir: parent,
    subagentConversationId: "sub-snapshot",
  });
  assert.deepEqual(handle.provenance, {
    requestedMode: "snapshot",
    mode: "snapshot",
    basePath: path.resolve(parent),
    gitRepository: true,
    baseRevision: head,
    uncommittedChanges: "copied",
    parentModifiedFiles: 1,
    parentUntrackedFiles: 1,
    skippedFiles: 0,
  });
  assert.equal(await read(path.join(handle.workspaceDir, "tracked.txt")), "uncommitted edit\n");
  assert.equal(await read(path.join(handle.workspaceDir, "untracked.txt")), "new file\n");
  assert.equal(await exists(path.join(handle.workspaceDir, ".git")), false);

  await fs.writeFile(path.join(handle.workspaceDir, "tracked.txt"), "worker edit, longer\n");
  await fs.rm(path.join(handle.workspaceDir, "untracked.txt"));
  const cleanup = await cleanupSubagentWorkspace(handle, parent);
  const exportDir = subagentWorkspaceExportDir(handle.isolatedRootDir!);
  assert.deepEqual(cleanup, { removed: true, exportedFiles: 1, deletedFiles: 1, exportDir });
  assert.equal(await read(path.join(exportDir, "files", "tracked.txt")), "worker edit, longer\n");
  assert.equal(await read(path.join(exportDir, "deleted.txt")), "untracked.txt\n");
  assert.equal(await exists(handle.isolatedRootDir!), false);
});

test("worktree outside a Git repository falls back to a recorded snapshot", async (t) => {
  const { base, parent } = await sandbox(t);
  await fs.writeFile(path.join(parent, "notes.txt"), "plain directory\n");
  const handle = await prepareSubagentWorkspace({
    mode: "worktree",
    parentBaseDir: base,
    parentWorkspaceDir: parent,
    subagentConversationId: "sub-plain",
  });
  assert.equal(handle.mode, "snapshot");
  assert.equal(handle.isGitWorktree, false);
  assert.deepEqual(handle.provenance, {
    requestedMode: "worktree",
    mode: "snapshot",
    basePath: path.resolve(parent),
    gitRepository: false,
    uncommittedChanges: "copied",
    skippedFiles: 0,
    fallback: { from: "worktree", reason: "not_a_git_repository" },
  });
  assert.equal(await read(path.join(handle.workspaceDir, "notes.txt")), "plain directory\n");

  // An untouched workspace has nothing to export and is simply removed.
  const cleanup = await cleanupSubagentWorkspace(handle, parent);
  assert.deepEqual(cleanup, { removed: true, exportedFiles: 0, deletedFiles: 0 });
  assert.equal(await exists(subagentWorkspaceExportDir(handle.isolatedRootDir!)), false);
});

test("a repository with no commits falls back with its reason", async (t) => {
  const { base, parent } = await sandbox(t);
  git(parent, "init", "-q");
  await fs.writeFile(path.join(parent, "draft.txt"), "untracked\n");
  const handle = await prepareSubagentWorkspace({
    mode: "worktree",
    parentBaseDir: base,
    parentWorkspaceDir: parent,
    subagentConversationId: "sub-empty-repo",
  });
  assert.equal(handle.mode, "snapshot");
  assert.deepEqual(handle.provenance.fallback, { from: "worktree", reason: "no_commits" });
  assert.equal(handle.provenance.parentUntrackedFiles, 1);
  assert.equal(await read(path.join(handle.workspaceDir, "draft.txt")), "untracked\n");
});

test("inherit shares the parent directory and records its revision", async (t) => {
  const { base, parent } = await sandbox(t);
  const head = await dirtyRepo(parent);
  const handle = await prepareSubagentWorkspace({
    mode: "inherit",
    parentBaseDir: base,
    parentWorkspaceDir: parent,
    subagentConversationId: "sub-inherit",
  });
  assert.equal(handle.workspaceDir, parent);
  assert.equal(handle.provenance.uncommittedChanges, "shared");
  assert.equal(handle.provenance.baseRevision, head);
  assert.deepEqual(await cleanupSubagentWorkspace(handle, parent), {
    removed: false,
    exportedFiles: 0,
    deletedFiles: 0,
  });
  assert.equal(await read(path.join(parent, "untracked.txt")), "new file\n");
});

test("a workspace whose changes cannot be exported is kept", async (t) => {
  const { base, parent } = await sandbox(t);
  await fs.writeFile(path.join(parent, "notes.txt"), "seed\n");
  const handle = await prepareSubagentWorkspace({
    mode: "snapshot",
    parentBaseDir: base,
    parentWorkspaceDir: parent,
    subagentConversationId: "sub-blocked",
  });
  await fs.writeFile(path.join(handle.workspaceDir, "result.txt"), "worker output\n");
  // A file where the export directory should go makes the export fail.
  await fs.writeFile(path.join(base, "subagent-exports"), "not a directory");
  const cleanup = await cleanupSubagentWorkspace(handle, parent);
  assert.equal(cleanup.removed, false);
  assert.match(cleanup.retainedReason ?? "", /could not be exported/);
  assert.equal(await read(path.join(handle.workspaceDir, "result.txt")), "worker output\n");
});
