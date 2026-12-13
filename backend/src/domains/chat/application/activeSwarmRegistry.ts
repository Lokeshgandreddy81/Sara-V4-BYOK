import { SubagentRunRepository } from "../repositories/subagentRunRepository.js";
import type { SubagentUiPersistenceConfig } from "./subagentUiProjection.js";

export type CancelAgentResult = "cancelled" | "pending" | "not_running" | "not_found";
export type MessageAgentResult = "steered" | "queued" | "not_found" | "killed";

export interface ActiveSwarmRegistration {
  swarmId: string;
  userId: string;
  persistence?: SubagentUiPersistenceConfig | undefined;
  cancelAgent: (agentId: string) => CancelAgentResult;
  messageAgent?: ((agentId: string, message: string) => MessageAgentResult) | undefined;
}

const activeSwarms = new Map<string, Set<ActiveSwarmRegistration>>();

function key(userId: string, swarmId: string) {
  return JSON.stringify([userId, swarmId]);
}

// A stop can arrive on another API process. Only the owning executor can
// confirm the stop through its normal terminal projection.
function watchStops(registration: ActiveSwarmRegistration): () => void {
  const { userId, swarmId, persistence } = registration;
  if (!persistence || persistence.userId !== userId) return () => {};
  let stopped = false;
  let timer: NodeJS.Timeout;
  const dispatched = new Set<string>();
  const poll = async () => {
    try {
      const repo = persistence.repository ?? new SubagentRunRepository();
      const ids = await repo.pendingCancellations(userId, swarmId, persistence.conversationId);
      if (stopped) return;
      for (const id of ids) {
        if (dispatched.has(id)) continue;
        const result = registration.cancelAgent(id);
        if (result === "cancelled" || result === "pending") dispatched.add(id);
      }
    } catch {
      // A temporary database failure leaves the request pending for the next poll.
    } finally {
      if (!stopped) timer = setTimeout(poll, 750).unref();
    }
  };
  timer = setTimeout(poll, 750).unref();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export function registerActiveSwarm(registration: ActiveSwarmRegistration): () => void {
  const id = key(registration.userId, registration.swarmId);
  // Multiple turns can overlap within one conversation.
  const registrations = activeSwarms.get(id) ?? new Set<ActiveSwarmRegistration>();
  registrations.add(registration);
  activeSwarms.set(id, registrations);
  const stopWatching = watchStops(registration);
  return () => {
    stopWatching();
    registrations.delete(registration);
    if (registrations.size === 0 && activeSwarms.get(id) === registrations) activeSwarms.delete(id);
  };
}

export function cancelActiveSwarmAgent(
  userId: string,
  swarmId: string,
  agentId: string
): CancelAgentResult | null {
  const registrations = activeSwarms.get(key(userId, swarmId));
  if (!registrations) return null;
  for (const registration of registrations) {
    const result = registration.cancelAgent(agentId);
    if (result !== "not_found") return result;
  }
  return "not_found";
}

export function messageActiveSwarmAgent(
  userId: string,
  swarmId: string,
  agentId: string,
  message: string
): MessageAgentResult | null {
  const registrations = activeSwarms.get(key(userId, swarmId));
  if (!registrations) return null;
  for (const registration of registrations) {
    const result = registration.messageAgent?.(agentId, message);
    if (result && result !== "not_found") return result;
  }
  return "not_found";
}
