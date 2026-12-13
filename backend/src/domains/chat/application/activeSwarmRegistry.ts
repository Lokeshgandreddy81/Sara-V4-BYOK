import { SubagentRunRepository } from "../repositories/subagentRunRepository.js";
import type { SubagentUiPersistenceConfig } from "./subagentUiProjection.js";
import {
  SUBAGENT_LEASE_RENEW_MS,
  SUBAGENT_WORKER_ID,
  subagentLeaseExpiry,
} from "./subagentWorkerLease.js";

export type CancelAgentResult = "cancelled" | "pending" | "not_running" | "not_found";
export type MessageAgentResult = "steered" | "queued" | "not_found" | "killed";

export interface ActiveSwarmRegistration {
  /** Unique parent run ID; child rows persist it as `parent_run_id`. */
  swarmId: string;
  userId: string;
  /** Lets conversation-scoped routes reach every active run in that conversation. */
  conversationId?: string | undefined;
  persistence?: SubagentUiPersistenceConfig | undefined;
  cancelAgent: (agentId: string) => CancelAgentResult;
  messageAgent?: ((agentId: string, message: string) => MessageAgentResult) | undefined;
}

const activeSwarms = new Map<string, Set<ActiveSwarmRegistration>>();
const activeByConversation = new Map<string, Set<ActiveSwarmRegistration>>();

function key(userId: string, swarmId: string) {
  return JSON.stringify([userId, swarmId]);
}

// A stop can arrive on another API process. Only the owning executor can
// confirm the stop through its normal terminal projection. The same poll
// renews this worker's lease so recovery can tell live runs from dead ones.
function watchStops(registration: ActiveSwarmRegistration): () => void {
  const { userId, swarmId, persistence } = registration;
  if (!persistence || persistence.userId !== userId) return () => {};
  let stopped = false;
  let timer: NodeJS.Timeout;
  const dispatched = new Set<string>();
  let lastRenewedAt = Date.now();
  const poll = async () => {
    try {
      const repo = persistence.repository ?? new SubagentRunRepository();
      const now = Date.now();
      if (now - lastRenewedAt >= SUBAGENT_LEASE_RENEW_MS) {
        lastRenewedAt = now;
        await repo.renewLeases(
          userId,
          swarmId,
          persistence.conversationId,
          SUBAGENT_WORKER_ID,
          subagentLeaseExpiry(now)
        );
        if (stopped) return;
      }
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

function addTo(
  index: Map<string, Set<ActiveSwarmRegistration>>,
  id: string,
  entry: ActiveSwarmRegistration
) {
  const registrations = index.get(id) ?? new Set<ActiveSwarmRegistration>();
  registrations.add(entry);
  index.set(id, registrations);
  return () => {
    registrations.delete(entry);
    if (registrations.size === 0 && index.get(id) === registrations) index.delete(id);
  };
}

export function registerActiveSwarm(registration: ActiveSwarmRegistration): () => void {
  // Multiple runs can overlap within one conversation; each has its own swarm ID.
  const removeRun = addTo(
    activeSwarms,
    key(registration.userId, registration.swarmId),
    registration
  );
  const conversationId = registration.conversationId ?? registration.persistence?.conversationId;
  const removeConversation = conversationId
    ? addTo(activeByConversation, key(registration.userId, conversationId), registration)
    : () => {};
  const stopWatching = watchStops(registration);
  return () => {
    stopWatching();
    removeRun();
    removeConversation();
  };
}

/** Matches a run ID first, then any active run in a conversation with that ID. */
function lookup(userId: string, id: string): ActiveSwarmRegistration[] | null {
  const byRun = activeSwarms.get(key(userId, id));
  const byConversation = activeByConversation.get(key(userId, id));
  if (!byRun && !byConversation) return null;
  return [...new Set([...(byRun ?? []), ...(byConversation ?? [])])];
}

export function cancelActiveSwarmAgent(
  userId: string,
  swarmId: string,
  agentId: string
): CancelAgentResult | null {
  const registrations = lookup(userId, swarmId);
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
  const registrations = lookup(userId, swarmId);
  if (!registrations) return null;
  for (const registration of registrations) {
    const result = registration.messageAgent?.(agentId, message);
    if (result && result !== "not_found") return result;
  }
  return "not_found";
}
