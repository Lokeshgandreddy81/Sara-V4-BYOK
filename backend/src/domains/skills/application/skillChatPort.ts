import type { SkillRecord } from "../repositories/skillRepository.js";
import type { SkillRecords } from "./skillTrust.js";
export type { SkillRecord } from "../repositories/skillRepository.js";

export interface SkillAgentRecord {
  id: string;
  name: string;
  description: string;
  tools: string[];
  systemPrompt: string;
}

/** Persistence operations the chat flow needs from Skills. */
export interface SkillChatPort extends SkillRecords {
  /** The skills that the user has chosen for a chat, also those that wait for a review. */
  getChosenSkills(
    conversationId: string,
    userId?: string | null,
    orgId?: string | null
  ): Promise<SkillRecord[]>;
  /** The skills that a chat may use. */
  getConversationSkills(
    conversationId: string,
    userId?: string | null,
    orgId?: string | null
  ): Promise<SkillRecord[]>;
  listVisible(userId: string, orgId?: string | null): Promise<SkillRecord[]>;
  getUnpreloadedExplicitSkills(
    conversationId: string,
    userId?: string | null,
    orgId?: string | null
  ): Promise<SkillRecord[]>;
  logUsage(conversationId: string | null, skill: string, userId?: string | null): Promise<unknown>;
  markSkillPreloaded(conversationId: string, skillId: string): Promise<void>;
  listSkillAgents?(skillId: string): Promise<SkillAgentRecord[]>;
}
