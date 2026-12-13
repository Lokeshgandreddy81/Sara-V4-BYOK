import { randomUUID } from "node:crypto";
import os from "node:os";

/**
 * Identifies the process that owns active subagent rows. A worker renews the
 * lease on its active rows while it runs; recovery treats an expired lease as
 * proof the owner is gone, without relying on process IDs or a single host.
 */
export const SUBAGENT_WORKER_ID = `${os.hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;

export const SUBAGENT_LEASE_MS = 30_000;
export const SUBAGENT_LEASE_RENEW_MS = 10_000;

export function subagentLeaseExpiry(now = Date.now()): number {
  return now + SUBAGENT_LEASE_MS;
}
