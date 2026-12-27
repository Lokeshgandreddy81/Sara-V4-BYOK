import {
  runAnthropicToolLoop,
  type AnthropicToolLoopOptions,
  type AnthropicToolLoopResult,
} from "./anthropicToolLoop.js";
import { getSkillChatPort } from "./skillRepositoryProvider.js";
import type { ChatSkill } from "./chatSkillContext.js";
import { initSandbox } from "../../../platform/sandbox/sandboxManager.js";
import { SANDBOX_TOOLS } from "../../../platform/sandbox/toolDefinitions.js";
import { executeSandboxTool } from "./sandboxTools.js";
import { SKILL_TOOL_DEFINITION } from "./skillToolHandler.js";

export interface ChatSkillRuntimeRequest {
  apiKey: string;
  baseUrl: string;
  model: string;
  messages: AnthropicToolLoopOptions["messages"];
  systemInstruction: string;
  conversationId: string;
  userId?: string | null | undefined;
  orgId?: string | null | undefined;
  enabledSkills: ChatSkill[];
  signal?: AbortSignal;
  onActivity?: (summary: string) => void;
  fetchFn?: AnthropicToolLoopOptions["fetchFn"];
}

export async function runChatSkillToolLoop(
  request: ChatSkillRuntimeRequest
): Promise<AnthropicToolLoopResult> {
  const skillPort = getSkillChatPort();
  const sandboxPaths = SANDBOX_TOOLS.length
    ? initSandbox(request.conversationId, request.enabledSkills)
    : undefined;

  return runAnthropicToolLoop({
    apiKey: request.apiKey,
    baseUrl: request.baseUrl,
    model: request.model,
    messages: request.messages,
    systemInstruction: request.systemInstruction,
    conversationId: request.conversationId,
    userId: request.userId ?? "dev-user",
    orgId: request.orgId ?? null,
    tools: [SKILL_TOOL_DEFINITION, ...SANDBOX_TOOLS],
    repo: skillPort,
    ...(request.signal ? { signal: request.signal } : {}),
    ...(request.onActivity ? { onActivity: request.onActivity } : {}),
    ...(request.fetchFn ? { fetchFn: request.fetchFn } : {}),
    executeCustomTool: (name, input, signal) =>
      executeSandboxTool(
        name,
        input,
        request.conversationId,
        sandboxPaths,
        skillPort,
        request.userId,
        request.orgId,
        signal ?? request.signal
      ),
  });
}
