import type { ChatAgentToolEvent, ProviderId } from "@charan-interiors/contracts";
import { generateMultiProviderChat, type LlmGenerateParams } from "../providers/llm.service.js";
import { createSwarmToolTurnAdapter } from "../providers/swarmToolAdapters.js";
import type { StoredSubagentRun } from "../repositories/subagentRunRepository.js";
import { SPECIALIST_CONTEXT_BUDGET_TOKENS } from "./agentLoopResilience.js";
import type { AgentThreadMessage } from "./agentThread.js";
import { usableDocuments, type ChatDocument } from "./documentTools.js";
import { runProviderToolLoop } from "./providerToolLoop.js";
import type { Effort, ReserveModelCall, SpecialistUsage } from "./specialistBudget.js";
import { READING_TOOL_NAMES, createBuiltinSubagentToolkit } from "./subagentBuiltinTypes.js";
import { createDefaultSubagentDefinitions } from "./subagentPrimitives.js";
import { READ_ONLY_DOCUMENT_TOOL_NAMES, isSpecialistReadingEnabled } from "./subagentToolPolicy.js";
import { createRunPermissionCoordinator } from "./toolPermissionGate.js";
import { createRunWebTools, type WebFetchFn, type WebSearchFn } from "./webTools.js";

const MAX_STEPS = 12;

export type SpecialistModel = Omit<
  LlmGenerateParams,
  "messages" | "systemInstruction" | "maxOutputTokens" | "effort" | "signal"
> & { effort?: Effort | undefined };

/** What there is to look at in a chat when none of its answers is running. */
export interface ReadingAccess {
  userId: string;
  /** The files of the chat. The folder may not exist yet. */
  workspaceDir: string;
  /** What the user wrote. Links in it may be opened, while one that a model wrote may not. */
  userTexts: readonly string[];
  webSearchFn?: WebSearchFn | undefined;
  webFetchFn?: WebFetchFn | undefined;
  loadDocuments?: (() => Promise<readonly ChatDocument[]>) | undefined;
}

export interface SpecialistReply {
  text: string;
  modelUsed: string;
  providerUsed: ProviderId;
  usage?: SpecialistUsage | undefined;
  /** What it looked up, for the agent's list of steps. */
  toolEvents: ChatAgentToolEvent[];
  /** Its whole conversation with what it read, if it could look things up. */
  thread?: AgentThreadMessage[] | undefined;
}

export const specialistTypeOf = (typeName: string) =>
  createDefaultSubagentDefinitions().find(({ name }) => name === typeName);

/** The reading tools a specialist worked with. It never gets more than it had. */
function readingToolsOf(run: Pick<StoredSubagentRun, "typeName" | "metadata">): string[] {
  const ofItsType = specialistTypeOf(run.typeName)?.builtinToolNames;
  const had = run.metadata.effectiveAccess?.tools ?? ofItsType ?? [];
  const allowed = ofItsType ?? (isSpecialistReadingEnabled() ? READING_TOOL_NAMES : []);
  return READING_TOOL_NAMES.filter((name) => had.includes(name) && allowed.includes(name));
}

/**
 * Lets a specialist work outside of an answer. Nobody can be asked for an approval there, so of the
 * tools it had it gets only those that read. Without any of them it writes from what it is given.
 */
export async function runReadingSpecialist(params: {
  /** The agent the user sees, whose steps these are. */
  agentId: string;
  run: Pick<StoredSubagentRun, "conversationId" | "typeName" | "metadata">;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  /** The same with what it read earlier, for a specialist that can look things up. */
  thread?: AgentThreadMessage[] | undefined;
  instructionsFor: (canLookThingsUp: boolean) => string;
  model: SpecialistModel;
  access: ReadingAccess;
  maxOutputTokens: number;
  lookUpTimeMs: number;
  reserveModelCall: ReserveModelCall;
  isBudgetLow?: (() => boolean) | undefined;
  signal: AbortSignal;
}): Promise<SpecialistReply> {
  const { agentId, run, messages, model, access, maxOutputTokens, reserveModelCall, signal } =
    params;
  const readable = readingToolsOf(run);
  const documents = readable.some((name) => READ_ONLY_DOCUMENT_TOOL_NAMES.has(name))
    ? usableDocuments((await access.loadDocuments?.()) ?? [])
    : [];
  const toolNames = readable.filter(
    (name) => documents.length > 0 || !READ_ONLY_DOCUMENT_TOOL_NAMES.has(name)
  );
  const adapter = toolNames.length > 0 ? createSwarmToolTurnAdapter(model) : null;
  if (!adapter) {
    const call = reserveModelCall(maxOutputTokens);
    let usage: SpecialistUsage | undefined;
    try {
      const reply = await generateMultiProviderChat({
        ...model,
        messages,
        systemInstruction: params.instructionsFor(false),
        maxOutputTokens: call.maxOutputTokens,
        signal,
      });
      usage = reply.usage;
      const { text, modelUsed, providerUsed } = reply;
      return { text, modelUsed, providerUsed, usage, toolEvents: [] };
    } finally {
      call.finish(usage);
    }
  }

  const { rememberLinks, isKnownLink, ...webTools } = createRunWebTools({
    webSearchFn: access.webSearchFn,
    webFetchFn: access.webFetchFn,
  });
  access.userTexts.forEach(rememberLinks);
  const toolkit = createBuiltinSubagentToolkit({
    authorizedToolNames: toolNames,
    conversationId: run.conversationId,
    workspaceDir: access.workspaceDir,
    ...webTools,
    documents,
  });
  // Without anyone to ask, whatever would need an approval is refused.
  const permissionCoordinator = createRunPermissionCoordinator({
    runId: `${agentId}-reading`,
    ownerId: access.userId,
    isKnownLink,
  });
  const toolEvents = new Map<string, ChatAgentToolEvent>();
  let readThread: (() => AgentThreadMessage[]) | undefined;
  try {
    const result = await runProviderToolLoop({
      adapter,
      messages: params.thread ?? messages,
      registerHistoryAccessor: (accessor) => {
        readThread = accessor;
      },
      systemInstruction: params.instructionsFor(true),
      conversationId: run.conversationId,
      agentId,
      tools: toolkit.toolDefinitions,
      contextBudgetTokens: SPECIALIST_CONTEXT_BUDGET_TOKENS,
      maxTokens: maxOutputTokens,
      maxIterations: MAX_STEPS,
      stopWorkAt: Date.now() + params.lookUpTimeMs,
      reserveModelCall,
      isBudgetLow: params.isBudgetLow,
      signal,
      permissionCoordinator,
      onToolEvent: (event) => toolEvents.set(event.id, event),
      executeCustomTool: async (name, input, toolSignal) =>
        (await toolkit.execute(name, input, toolSignal ?? signal)) ?? {
          content: `Error: Unknown tool '${name}'.`,
          isError: true,
        },
    });
    if (!result.finalText.trim()) {
      throw new Error(result.emptyReason ?? "The selected provider returned no text.");
    }
    return {
      text: result.finalText,
      modelUsed: result.modelUsed,
      providerUsed: result.providerUsed,
      usage: result.usage,
      toolEvents: [...toolEvents.values()],
      thread: [...(readThread?.() ?? []), { role: "assistant", content: result.finalText }],
    };
  } finally {
    permissionCoordinator.dispose();
    await toolkit.dispose();
  }
}
