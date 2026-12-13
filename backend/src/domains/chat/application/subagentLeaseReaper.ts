import { logger } from "../../../platform/observability/logger.js";
import { SubagentRunRepository } from "../repositories/subagentRunRepository.js";
import { SUBAGENT_LEASE_MS } from "./subagentWorkerLease.js";

let timer: NodeJS.Timeout | undefined;

/** Settle active subagent rows whose worker lease expired. Never touches settled rows. */
export async function reapExpiredSubagentLeases(
  repository: SubagentRunRepository = new SubagentRunRepository()
): Promise<number> {
  const reconciled = await repository.reconcileStaleActiveRuns();
  if (reconciled > 0) logger.info({ reconciled }, "Settled subagent runs with expired leases");
  return reconciled;
}

/**
 * Sweep on startup, then once per lease period, so rows left by a crashed
 * worker settle even when this process restarted before their lease expired.
 */
export function startSubagentLeaseReaper(): void {
  if (timer) return;
  const sweep = () => {
    reapExpiredSubagentLeases().catch((err: unknown) =>
      logger.warn({ err }, "Subagent lease sweep failed; retrying next period")
    );
  };
  sweep();
  timer = setInterval(sweep, SUBAGENT_LEASE_MS);
  timer.unref();
}

export function stopSubagentLeaseReaper(): void {
  if (timer) clearInterval(timer);
  timer = undefined;
}
