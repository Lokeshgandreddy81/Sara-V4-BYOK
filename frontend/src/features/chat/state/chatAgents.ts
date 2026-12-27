import type { ChatSubagentNode, ChatSwarmState } from "@charan-interiors/contracts";
import type { ChatMessage } from "../components/chatTypes";

export interface ChatAgent {
  agent: ChatSubagentNode;
  swarmId: string;
}

const MAX_CHAT_AGENTS = 12;

/** The agents of a chat that can be written to by name, newest first. A reused name means the newest. */
export function listChatAgents(
  messages: readonly ChatMessage[],
  liveSwarm?: ChatSwarmState | null
): ChatAgent[] {
  const swarms = [...messages.map(({ swarmState }) => swarmState), liveSwarm].reverse();
  const byName = new Map<string, ChatAgent>();
  for (const swarm of swarms) {
    if (!swarm) continue;
    for (const agent of [...swarm.agents].reverse()) {
      if (!byName.has(agent.name)) byName.set(agent.name, { agent, swarmId: swarm.swarmId });
    }
  }
  return [...byName.values()].slice(0, MAX_CHAT_AGENTS);
}
