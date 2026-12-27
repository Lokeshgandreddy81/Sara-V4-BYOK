import type { ChatRequest } from "@charan-interiors/contracts";
import type { SkillFileRecord } from "../repositories/skillRepository.js";
import { buildSkillsPrompt, buildUnavailableSkillsNote } from "./promptBuilder.js";
import type { SkillAgentRecord, SkillChatPort, SkillRecord } from "./skillChatPort.js";
import { SkillIntegrityError } from "./skillStorage.js";
import { getSkillChatPort } from "./skillRepositoryProvider.js";
import { isPaused, openSkill } from "./skillTrust.js";

export interface ChatSkill {
  id: string;
  name: string;
  description: string;
  scope: "builtin" | "org" | "user" | "directory";
  storagePath: string;
  /** What belongs to the skill, for its copy in the sandbox. */
  files: readonly SkillFileRecord[];
}

export type ChatSkillAgentSpec = SkillAgentRecord & { skillName: string };

export interface ChatSkillsContext {
  progressiveSkillsPrompt: string;
  conversationSkills: ChatSkill[];
  skillAgents?: ChatSkillAgentSpec[] | undefined;
}

export interface ChatSkillsIdentity {
  userId?: string | null;
  orgId?: string | null;
}

interface OpenedSkill {
  skill: SkillRecord;
  files: readonly SkillFileRecord[];
  instructions: string;
}

/** Opens a skill for a chat, or says why the chat has to do without it. */
async function openForChat(
  port: SkillChatPort,
  skill: SkillRecord
): Promise<OpenedSkill | { name: string; reason: string }> {
  if (isPaused(skill)) {
    return { name: skill.name, reason: "it waits for the user to review it" };
  }
  try {
    const { files, read } = await openSkill(port, skill);
    const content = await read("SKILL.md");
    return { skill, files, instructions: content?.toString("utf8").slice(0, 60_000) ?? "" };
  } catch (error) {
    if (!(error instanceof SkillIntegrityError)) throw error;
    console.warn(`[loadChatSkillsContext] Left out a skill: ${error.message}`);
    return {
      name: skill.name,
      reason: "its files are not the ones that were saved, so it has to be uploaded again",
    };
  }
}

export async function loadChatSkillsContext(
  payload: ChatRequest,
  identity?: ChatSkillsIdentity
): Promise<ChatSkillsContext> {
  try {
    const skillPort = getSkillChatPort();
    const userId = identity?.userId ?? "dev-user";
    const orgId = identity?.orgId ?? null;
    const chosenSkills = payload.conversationId
      ? await skillPort.getChosenSkills(payload.conversationId, userId, orgId)
      : [];
    const visibleSkills = await skillPort.listVisible(userId, orgId);
    const visibleById = new Map(visibleSkills.map((skill) => [skill.id, skill]));
    const requestedIds = payload.packageSkillIds ?? [];
    const requestedSkills = requestedIds.flatMap((id) => visibleById.get(id) ?? []);
    const wanted = new Map([...chosenSkills, ...requestedSkills].map((skill) => [skill.id, skill]));
    const results = await Promise.all(
      [...wanted.values()].map((skill) => openForChat(skillPort, skill))
    );
    const opened = new Map(
      results.flatMap((result) => ("skill" in result ? [[result.skill.id, result] as const] : []))
    );
    const onlyOpened = (skills: readonly SkillRecord[]) =>
      skills.flatMap(({ id }) => opened.get(id) ?? []);
    const skillsForPrompt = onlyOpened(requestedIds.length ? requestedSkills : chosenSkills);

    const skillAgents: ChatSkillAgentSpec[] = [];
    if (typeof skillPort.listSkillAgents === "function" && skillsForPrompt.length > 0) {
      const perSkillAgents = await Promise.all(
        [...new Set(skillsForPrompt)].map(async ({ skill }) => {
          try {
            const agents = (await skillPort.listSkillAgents?.(skill.id)) ?? [];
            return agents.map((agent) => ({
              ...agent,
              skillName: skill.name,
            }));
          } catch {
            return [] as ChatSkillAgentSpec[];
          }
        })
      );
      for (const batch of perSkillAgents) {
        skillAgents.push(...batch);
      }
    }

    const unavailable = results.flatMap((result) => ("reason" in result ? [result] : []));
    return {
      progressiveSkillsPrompt: [
        buildSkillsPrompt(
          skillsForPrompt.map(({ skill, instructions }) => ({ skill, content: instructions }))
        ),
        buildUnavailableSkillsNote(unavailable),
      ]
        .filter(Boolean)
        .join("\n"),
      conversationSkills: onlyOpened(chosenSkills).map(
        ({ skill: { id, name, description, scope, storagePath }, files }) => ({
          id,
          name,
          description,
          scope,
          storagePath,
          files,
        })
      ),
      skillAgents,
    };
  } catch (error) {
    console.warn(
      "[loadChatSkillsContext] Failed to load conversation skills:",
      error instanceof Error ? error.message : "Unknown error"
    );
    return { progressiveSkillsPrompt: "", conversationSkills: [], skillAgents: [] };
  }
}
