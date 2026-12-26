import type { ChatAttachmentFile } from "../../../app/files/chatAttachments";
import type { EffortLevel } from "../../chat";
import type { ProjectTask as ContractProjectTask } from "@charan-interiors/contracts";

export type ProjectTask = ContractProjectTask;

export type ProjectFile = ChatAttachmentFile;

export interface ProjectSessionMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  thinkingTime?: string;
  isStreaming?: boolean;
  generationStatus?: "stopped" | "error";
  actionChips?: string[];
  attachments?: Array<{
    id?: string;
    name: string;
    size: number;
    type?: string;
    documentHash?: string;
  }>;
  retryPayload?: {
    prompt: string;
    model: string;
    effort: EffortLevel;
    attachments: ChatAttachmentFile[];
  };
}

export interface ProjectSession {
  id: string;
  projectId: string;
  title: string;
  modelId?: string;
  createdAt: number;
  updatedAt: number;
  messages: ProjectSessionMessage[];
}

export interface ProjectItem {
  id: string;
  name: string;
  description?: string;
  customInstructions?: string;
  files?: ProjectFile[];
  sessions?: ProjectSession[];
  startDate?: string;
  tasks?: ProjectTask[];
  colorTag: "stone" | "terracotta" | "indigo" | "emerald" | "amber" | "rose";
  createdAt: number;
  updatedAt: number;
  sessionCount: number;
  isPinned?: boolean;
}

export type ProjectSortOption = "recent" | "title" | "created" | "updated" | "name";
