import type { ToolImage } from "../../../platform/sandbox/toolImage.js";
import type { SkillChatPort } from "./skillChatPort.js";
import { getSkillChatPort } from "./skillRepositoryProvider.js";
import { parseSkillMd } from "./skillParser.js";
import { SkillIntegrityError } from "./skillStorage.js";
import { openSkill } from "./skillTrust.js";
import { checkSkillToolRateLimit } from "./rateLimits.js";

export const SKILL_TOOL_DEFINITION = {
  name: "Skill",
  description:
    "Load the full instructions of an enabled skill. Call this first when the task matches a skill description in <available_skills>.",
  input_schema: {
    type: "object",
    properties: {
      skill: {
        type: "string",
        description: "The name of the enabled skill to load instructions for.",
      },
    },
    required: ["skill"],
  },
} as const;

export interface SkillToolResult {
  content: string;
  isError?: boolean;
  /** A successful call that hands the turn to the learner/user (e.g. a posed quiz): the loop stops after this batch. */
  terminatesTurn?: boolean;
  images?: readonly ToolImage[] | undefined;
}

/**
 * Handles model invocation of the 'Skill' tool.
 * Verifies that the requested skill is enabled for the specific conversation.
 * Returns the SKILL.md body and logs usage.
 */
export async function handleSkillToolCall(
  skillName: string,
  conversationId: string,
  userId?: string | null,
  repo: SkillChatPort = getSkillChatPort(),
  orgId?: string | null
): Promise<SkillToolResult> {
  const rateLimitStatus = checkSkillToolRateLimit(conversationId);
  if (!rateLimitStatus.allowed) {
    return {
      content:
        rateLimitStatus.message ||
        "Rate limit exceeded for Skill tool calls. Please wait before trying again.",
      isError: true,
    };
  }

  if (!skillName || typeof skillName !== "string" || !skillName.trim()) {
    return { content: "Error: No skill name provided.", isError: true };
  }

  const cleanName = skillName.trim();

  // Fresh load from DB of this conversation's enabled skills
  const enabledSkills = await repo.getConversationSkills(conversationId, userId, orgId);
  const matched = enabledSkills.find((s) => s.name === cleanName && s.isActive);

  if (!matched) {
    return { content: "Skill not enabled", isError: true };
  }

  let rawContent: Buffer | null;
  try {
    rawContent = await (await openSkill(repo, matched)).read("SKILL.md");
  } catch (error) {
    if (!(error instanceof SkillIntegrityError)) throw error;
    return { content: `Error: ${error.message} It cannot be used.`, isError: true };
  }

  if (!rawContent) {
    return {
      content: `Error: SKILL.md file for skill '${cleanName}' could not be loaded.`,
      isError: true,
    };
  }

  let instructionsBody = "";
  try {
    const parsed = parseSkillMd(rawContent);
    instructionsBody = parsed.body || rawContent.toString("utf8");
  } catch {
    instructionsBody = rawContent.toString("utf8");
  }

  // Log usage to skill_usage table
  await repo.logUsage(conversationId, cleanName, userId ?? null);

  const MAX_SKILL_MD_CHARS = 60_000;
  const boundedBody =
    instructionsBody.length > MAX_SKILL_MD_CHARS
      ? `${instructionsBody.slice(0, MAX_SKILL_MD_CHARS)}\n\n[Truncated after 60,000 characters]`
      : instructionsBody;

  return {
    content: boundedBody,
    isError: false,
  };
}
