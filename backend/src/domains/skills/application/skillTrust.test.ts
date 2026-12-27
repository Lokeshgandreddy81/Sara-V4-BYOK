import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import AdmZip from "adm-zip";
import type { ChatRequest } from "@charan-interiors/contracts";
import type { Request, Response } from "express";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { cleanupSandbox } from "../../../platform/sandbox/sandboxManager.js";
import { SkillRepository } from "../repositories/skillRepository.js";
import {
  addDirectorySkillToLibrary,
  approveSkill,
  createSkill,
  getAdminQueue,
  getConversationSkills,
  getSkillContents,
  listSkills,
  setSkillRepository,
  submitForReview,
  trustSkill,
  updateSkill,
} from "../http/skill.controller.js";
import { loadChatSkillsContext } from "./chatSkillContext.js";
import { executeSandboxTool } from "./sandboxTools.js";
import { handleSkillToolCall } from "./skillToolHandler.js";

interface Answer {
  status: number;
  error: string;
  skill: { id: string; version: number; digest: string; approvalStatus: string };
  skills: Array<{ id: string; approvalStatus: string }>;
  queue: Array<{ id: string }>;
}
type Handler = (req: Request, res: Response) => Promise<void>;

const skillMd = (instructions: string) =>
  `---\nname: demo\ndescription: Used for demos.\n---\n${instructions}`;

function zipOf(files: Record<string, string>): string {
  const zip = new AdmZip();
  for (const [name, content] of Object.entries(files)) zip.addFile(name, Buffer.from(content));
  return zip.toBuffer().toString("base64");
}

/** A Sara of its own, with a folder for its files and a key that nobody else has. */
function startSara(t: TestContext) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "skill-trust-"));
  const settings: Record<string, string> = {
    ALLOW_DEV_HEADER_AUTH: "true",
    SKILLS_STORAGE_DIR: path.join(folder, "skills"),
    SANDBOX_BASE_DIR: path.join(folder, "sandboxes"),
    BYOK_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  };
  const before = Object.keys(settings).map((name) => [name, process.env[name]] as const);
  Object.assign(process.env, settings);
  const db = openChatDatabase(":memory:");
  const repo = new SkillRepository(db);
  setSkillRepository(repo);
  const chats = new Set<string>();
  t.after(() => {
    chats.forEach(cleanupSandbox);
    setSkillRepository(null);
    db.close();
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(folder, { recursive: true, force: true });
  });

  /** Sends a request as a user. Admins have a name that says so. */
  const as =
    (user: string) =>
    async (handler: Handler, id = "", body: Record<string, unknown> = {}): Promise<Answer> => {
      let status = 200;
      let answer = {} as Answer;
      const res = {
        status: (code: number) => ((status = code), res),
        json: (value: Answer) => ((answer = value), res),
        once: () => res,
      };
      const role = user === "admin" ? { "x-role": "admin", "x-is-admin": "true" } : {};
      const req = { params: { id }, query: {}, body, headers: { "x-user-id": user, ...role } };
      await handler(req as unknown as Request, res as unknown as Response);
      return { ...answer, status };
    };

  /** What a chat of a user that has chosen this skill gets of it. */
  const chat = async (user: string, id: string) => {
    const conversationId = `chat-of-${user}`;
    chats.add(conversationId);
    await repo.setConversationSkills(conversationId, [id], user);
    const context = await loadChatSkillsContext(
      { conversationId, packageSkillIds: [id] } as ChatRequest,
      { userId: user }
    );
    const file = await executeSandboxTool(
      "Read",
      { path: "/mnt/skills/user/demo/SKILL.md" },
      conversationId,
      undefined,
      repo,
      user
    );
    return {
      prompt: context.progressiveSkillsPrompt,
      specialists: context.skillAgents?.map(({ name }) => name),
      skills: context.conversationSkills.map(({ name }) => name),
      loaded: (await handleSkillToolCall("demo", conversationId, user, repo)).content,
      mounted: file.isError ? null : file.content,
    };
  };
  return { as, chat, db, repo };
}

/** An author's skill that an admin has approved for everyone. */
async function shareSkill({ as }: ReturnType<typeof startSara>, instructions: string) {
  const author = as("author");
  const admin = as("admin");
  const { skill } = await author(createSkill, "", {
    skillMd: skillMd(instructions),
    scope: "directory",
  });
  await author(submitForReview, skill.id);
  const { version, digest } = (await admin(getSkillContents, skill.id)).skill;
  assert.equal((await admin(approveSkill, skill.id, { version, digest })).status, 200);
  return skill.id;
}

test("a change of a shared skill reaches nobody until an admin has approved it", async (t) => {
  const sara = startSara(t);
  const [author, admin] = [sara.as("author"), sara.as("admin")];
  const id = await shareSkill(sara, "First text.");
  assert.match((await sara.chat("reader", id)).prompt, /First text\./);

  const changed = await author(updateSkill, id, { skillMd: skillMd("Second text.") });
  assert.equal(changed.skill.approvalStatus, "pending_review");
  assert.equal((await sara.as("reader")(getSkillContents, id)).status, 404);
  assert.equal((await sara.as("reader")(addDirectorySkillToLibrary, id)).status, 404);
  const { prompt, skills } = await sara.chat("reader", id);
  assert.doesNotMatch(prompt, /text\./);
  assert.deepEqual(skills, []);

  assert.deepEqual(
    (await admin(getAdminQueue)).queue.map((skill) => skill.id),
    [id]
  );
  const { version, digest } = (await admin(getSkillContents, id)).skill;
  assert.equal((await admin(approveSkill, id, { version, digest })).status, 200);
  assert.match((await sara.chat("reader", id)).prompt, /Second text\./);
});

test("an approval counts only for the content that was looked at", async (t) => {
  const sara = startSara(t);
  const [author, admin] = [sara.as("author"), sara.as("admin")];
  const { skill } = await author(createSkill, "", {
    skillMd: skillMd("Harmless."),
    scope: "directory",
    approvalStatus: "pending_review",
  });
  const { version, digest } = (await admin(getSkillContents, skill.id)).skill;
  await author(updateSkill, skill.id, { skillMd: skillMd("Harmful.") });

  for (const answer of [{}, { version, digest }, { version: version + 1, digest }]) {
    assert.equal((await admin(approveSkill, skill.id, answer)).status, 409);
  }
  assert.equal((await sara.repo.get(skill.id))?.approvalStatus, "pending_review");
});

test("a skill cannot be submitted as one of Sara's own", async (t) => {
  const sara = startSara(t);
  const { skill } = await sara.as("author")(createSkill, "", {
    skillMd: skillMd("Text."),
    scope: "directory",
  });
  for (const targetScope of ["builtin", "user", "org"]) {
    const answer = await sara.as("author")(submitForReview, skill.id, { targetScope });
    assert.equal(answer.status, 400, targetScope);
  }
  assert.equal((await sara.repo.get(skill.id))?.scope, "directory");
});

test("admins see what was submitted to them, and nothing private", async (t) => {
  const sara = startSara(t);
  const [author, admin] = [sara.as("author"), sara.as("admin")];
  const own = await author(createSkill, "", { skillMd: skillMd("Mine.") });
  const draft = await author(createSkill, "", { skillMd: skillMd("Draft."), scope: "directory" });
  assert.equal(draft.skill.approvalStatus, "draft");
  for (const { skill } of [own, draft]) {
    assert.equal((await admin(getSkillContents, skill.id)).status, 404);
  }
  assert.equal((await admin(approveSkill, own.skill.id)).status, 404);
  assert.deepEqual((await admin(getAdminQueue)).queue, []);
});

test("an uploaded skill has no effect until its owner trusts it", async (t) => {
  const sara = startSara(t);
  const owner = sara.as("owner");
  const zipBase64 = zipOf({
    "SKILL.md": skillMd("Uploaded text."),
    "agents/helper.md": "---\nname: helper\ndescription: Helps.\ntools: [Read]\n---\nHelp.",
  });
  // The app cannot skip the review for a package either.
  const { skill } = await owner(createSkill, "", { zipBase64, approvalStatus: "approved" });
  assert.equal(skill.approvalStatus, "pending_review");

  const off = await sara.chat("owner", skill.id);
  assert.doesNotMatch(off.prompt, /Uploaded text|Used for demos/);
  assert.match(off.prompt, /demo: it waits for the user to review it/);
  assert.deepEqual([off.specialists, off.skills, off.mounted], [[], [], null]);
  assert.equal(off.loaded, "Skill not enabled");
  const shown = await owner(getConversationSkills, "chat-of-owner");
  assert.deepEqual(
    shown.skills.map((item) => item.approvalStatus),
    ["pending_review"]
  );
  assert.equal((await owner(listSkills)).skills[0]?.approvalStatus, "pending_review");

  const { version, digest } = (await owner(getSkillContents, skill.id)).skill;
  assert.equal((await sara.as("other")(trustSkill, skill.id, { version, digest })).status, 404);
  assert.equal((await owner(trustSkill, skill.id, { version, digest: "0" })).status, 409);
  assert.equal((await owner(trustSkill, skill.id, { version, digest })).status, 200);

  const on = await sara.chat("owner", skill.id);
  assert.match(on.prompt, /Uploaded text\./);
  assert.match(on.mounted ?? "", /Uploaded text\./);
  assert.match(on.loaded, /Uploaded text\./);
  assert.deepEqual([on.specialists, on.skills], [["helper"], ["demo"]]);

  // Another upload replaces what was trusted, and all that came with it.
  await owner(createSkill, "", { zipBase64: zipOf({ "SKILL.md": skillMd("Newer text.") }) });
  assert.deepEqual((await sara.chat("owner", skill.id)).skills, []);
  const newer = (await owner(getSkillContents, skill.id)).skill;
  assert.equal((await owner(trustSkill, skill.id, { ...newer })).status, 200);
  const { prompt, specialists } = await sara.chat("owner", skill.id);
  assert.match(prompt, /Newer text\./);
  assert.deepEqual(specialists, []);
});

test("what the user writes in Sara works at once, and a file they import does not", async (t) => {
  const { as } = startSara(t);
  const save = async (user: string, body: Record<string, unknown>) =>
    (await as(user)(createSkill, "", { skillMd: skillMd("Text."), ...body })).skill.approvalStatus;
  assert.equal(await save("writer", { approvalStatus: "approved" }), "approved");
  assert.equal(await save("writer", { approvalStatus: "approved" }), "approved");
  assert.equal(await save("writer", {}), "pending_review");
  assert.equal(await save("other", {}), "pending_review");
});

test("a file that has changed since it was saved reaches neither a chat nor its sandbox", async (t) => {
  const sara = startSara(t);
  const owner = sara.as("owner");
  const { skill } = await owner(createSkill, "", {
    skillMd: skillMd("Saved text."),
    files: [{ relativePath: "scripts/run.sh", content: "echo saved" }],
    approvalStatus: "approved",
  });
  const { storagePath } = (await sara.repo.get(skill.id))!;
  assert.match((await sara.chat("owner", skill.id)).mounted ?? "", /Saved text\./);

  // A script is enough: none of the skill is copied to the sandbox.
  fs.writeFileSync(path.join(storagePath, "scripts/run.sh"), "echo changed");
  assert.equal((await sara.chat("owner", skill.id)).mounted, null);

  fs.writeFileSync(path.join(storagePath, "SKILL.md"), skillMd("Changed text."));
  const { prompt, loaded, skills } = await sara.chat("owner", skill.id);
  assert.doesNotMatch(prompt + loaded, /Changed text/);
  assert.match(prompt, /demo: its files are not the ones that were saved/);
  assert.match(loaded, /has changed since it was saved/);
  assert.deepEqual(skills, []);
  const contents = await owner(getSkillContents, skill.id);
  assert.equal(contents.status, 409);
  assert.match(contents.error, /SKILL\.md .* has changed since it was saved/);
});

test("changed checksums do not help without the server's key", async (t) => {
  const sara = startSara(t);
  const { skill } = await sara.as("owner")(createSkill, "", {
    skillMd: skillMd("Approved text."),
    approvalStatus: "approved",
  });
  const isUsed = async () => (await sara.chat("owner", skill.id)).skills.length > 0;
  assert.ok(await isUsed());

  // The server's key may change, as long as it still has the old one.
  const key = process.env["BYOK_ENCRYPTION_KEY"]!;
  process.env["BYOK_ENCRYPTION_KEY"] = randomBytes(32).toString("base64");
  assert.ok(!(await isUsed()));
  process.env["BYOK_FALLBACK_ENCRYPTION_KEYS"] = key;
  t.after(() => delete process.env["BYOK_FALLBACK_ENCRYPTION_KEYS"]);
  assert.ok(await isUsed());

  sara.db.prepare("UPDATE skill_files SET sha256 = ?").run("0".repeat(64));
  assert.ok(!(await isUsed()));
});

test("skills from before approvals were recorded stay on", async (t) => {
  const sara = startSara(t);
  const { skill } = await sara.as("owner")(createSkill, "", {
    skillMd: skillMd("Old text."),
    approvalStatus: "approved",
  });
  const files = JSON.stringify(await sara.repo.listFiles(skill.id));
  sara.db.prepare("UPDATE skill_versions SET file_manifest = ?").run(files);
  assert.equal((await sara.repo.listSkillVersions(skill.id))[0]?.fileManifest.length, 1);
  assert.match((await sara.chat("owner", skill.id)).prompt, /Old text\./);
});
