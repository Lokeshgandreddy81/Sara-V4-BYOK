import { randomUUID } from "node:crypto";
import { getDatabaseDriverName } from "../database/databaseClient.js";
import { queryPostgres } from "../database/postgres.js";

export type ConsentStatus = "granted" | "withdrawn";

export interface UserConsentRecord {
  id: string;
  userId: string;
  purpose: string;
  policyVersion: string;
  status: ConsentStatus;
  grantedAt: number;
  withdrawnAt: number | null;
  metadata: Record<string, unknown>;
}

export interface PrivacyAuditLogEntry {
  id: string;
  userId: string;
  action: string;
  resourceType: string;
  requestId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  expiresAt: string;
}

export interface RecordConsentInput {
  userId: string;
  purpose: string;
  policyVersion: string;
  status: ConsentStatus;
  metadata?: Record<string, unknown>;
  requestId?: string | null;
  nowMs?: number;
}

export interface AppendAuditLogInput {
  userId: string;
  action: string;
  resourceType: string;
  requestId?: string | null;
  metadata?: Record<string, unknown>;
  nowMs?: number;
}

export interface PrivacyLedgerBackend {
  listConsents(userId: string): Promise<UserConsentRecord[]>;
  /** The latest status recorded for one purpose, or null if none was ever recorded. */
  latestConsentStatus(userId: string, purpose: string): Promise<ConsentStatus | null>;
  recordConsent(input: RecordConsentInput): Promise<UserConsentRecord>;
  listAuditLogs(userId: string, limit?: number): Promise<PrivacyAuditLogEntry[]>;
  appendAuditLog(input: AppendAuditLogInput): Promise<PrivacyAuditLogEntry>;
}

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export class InMemoryPrivacyLedgerBackend implements PrivacyLedgerBackend {
  private readonly consents: UserConsentRecord[] = [];
  private readonly audits: PrivacyAuditLogEntry[] = [];

  async listConsents(userId: string): Promise<UserConsentRecord[]> {
    const latestByPurpose = new Map<string, UserConsentRecord>();
    for (const record of this.consents) {
      if (record.userId !== userId) continue;
      const existing = latestByPurpose.get(record.purpose);
      if (!existing || record.grantedAt >= existing.grantedAt) {
        latestByPurpose.set(record.purpose, record);
      }
    }
    return Array.from(latestByPurpose.values()).sort((a, b) =>
      a.purpose.localeCompare(b.purpose)
    );
  }

  async latestConsentStatus(userId: string, purpose: string): Promise<ConsentStatus | null> {
    let latest: UserConsentRecord | null = null;
    for (const record of this.consents) {
      if (record.userId !== userId || record.purpose !== purpose) continue;
      if (!latest || record.grantedAt >= latest.grantedAt) latest = record;
    }
    return latest?.status ?? null;
  }

  async recordConsent(input: RecordConsentInput): Promise<UserConsentRecord> {
    const now = input.nowMs ?? Date.now();
    const record: UserConsentRecord = {
      id: `consent_${randomUUID()}`,
      userId: input.userId,
      purpose: input.purpose,
      policyVersion: input.policyVersion,
      status: input.status,
      grantedAt: now,
      withdrawnAt: input.status === "withdrawn" ? now : null,
      metadata: input.metadata ?? {},
    };
    this.consents.push(record);
    await this.appendAuditLog({
      userId: input.userId,
      action: input.status === "granted" ? "dpdp_consent_granted" : "dpdp_consent_withdrawn",
      resourceType: "user_consent_records",
      requestId: input.requestId ?? null,
      metadata: {
        purpose: input.purpose,
        policyVersion: input.policyVersion,
        consentId: record.id,
      },
      nowMs: now,
    });
    return record;
  }

  async listAuditLogs(userId: string, limit = 50): Promise<PrivacyAuditLogEntry[]> {
    const bounded = Math.max(1, Math.min(limit, 200));
    return this.audits
      .filter((entry) => entry.userId === userId)
      .slice(-bounded)
      .reverse();
  }

  async appendAuditLog(input: AppendAuditLogInput): Promise<PrivacyAuditLogEntry> {
    const now = input.nowMs ?? Date.now();
    const entry: PrivacyAuditLogEntry = {
      id: `audit_${randomUUID()}`,
      userId: input.userId,
      action: input.action,
      resourceType: input.resourceType,
      requestId: input.requestId ?? null,
      metadata: input.metadata ?? {},
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + ONE_YEAR_MS).toISOString(),
    };
    this.audits.push(entry);
    return entry;
  }
}

interface ConsentRow {
  id: string;
  user_id: string;
  purpose: string;
  policy_version: string;
  status: ConsentStatus;
  granted_at: string | number;
  withdrawn_at: string | number | null;
  metadata_json: Record<string, unknown> | null;
}

interface AuditRow {
  id: string;
  user_id: string;
  action: string;
  resource_type: string;
  request_id: string | null;
  metadata_json: Record<string, unknown> | null;
  created_at: Date | string;
  expires_at: Date | string;
}

class PostgresPrivacyLedgerBackend implements PrivacyLedgerBackend {
  async listConsents(userId: string): Promise<UserConsentRecord[]> {
    const result = await queryPostgres<ConsentRow>(
      `SELECT DISTINCT ON (purpose)
         id, user_id, purpose, policy_version, status, granted_at, withdrawn_at, metadata_json
       FROM public.user_consent_records
       WHERE user_id = $1
       ORDER BY purpose ASC, granted_at DESC`,
      [userId]
    );
    return result.rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      purpose: row.purpose,
      policyVersion: row.policy_version,
      status: row.status,
      grantedAt: Number(row.granted_at),
      withdrawnAt: row.withdrawn_at !== null ? Number(row.withdrawn_at) : null,
      metadata: row.metadata_json ?? {},
    }));
  }

  async latestConsentStatus(userId: string, purpose: string): Promise<ConsentStatus | null> {
    // Served by idx_user_consent_records_user_purpose (user_id, purpose, granted_at DESC).
    const result = await queryPostgres<{ status: ConsentStatus }>(
      `SELECT status
       FROM public.user_consent_records
       WHERE user_id = $1 AND purpose = $2
       ORDER BY granted_at DESC
       LIMIT 1`,
      [userId, purpose]
    );
    return result.rows[0]?.status ?? null;
  }

  async recordConsent(input: RecordConsentInput): Promise<UserConsentRecord> {
    const now = input.nowMs ?? Date.now();
    const id = `consent_${randomUUID()}`;
    const withdrawnAt = input.status === "withdrawn" ? now : null;
    const metadata = input.metadata ?? {};
    await queryPostgres(
      `INSERT INTO public.user_consent_records
         (id, user_id, purpose, policy_version, status, granted_at, withdrawn_at, metadata_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [
        id,
        input.userId,
        input.purpose,
        input.policyVersion,
        input.status,
        now,
        withdrawnAt,
        JSON.stringify(metadata),
      ]
    );
    await this.appendAuditLog({
      userId: input.userId,
      action: input.status === "granted" ? "dpdp_consent_granted" : "dpdp_consent_withdrawn",
      resourceType: "user_consent_records",
      requestId: input.requestId ?? null,
      metadata: {
        purpose: input.purpose,
        policyVersion: input.policyVersion,
        consentId: id,
      },
      nowMs: now,
    });
    return {
      id,
      userId: input.userId,
      purpose: input.purpose,
      policyVersion: input.policyVersion,
      status: input.status,
      grantedAt: now,
      withdrawnAt,
      metadata,
    };
  }

  async listAuditLogs(userId: string, limit = 50): Promise<PrivacyAuditLogEntry[]> {
    const bounded = Math.max(1, Math.min(limit, 200));
    const result = await queryPostgres<AuditRow>(
      `SELECT id, user_id, action, resource_type, request_id, metadata_json, created_at, expires_at
       FROM public.privacy_audit_logs
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [userId, bounded]
    );
    return result.rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      action: row.action,
      resourceType: row.resource_type,
      requestId: row.request_id,
      metadata: row.metadata_json ?? {},
      createdAt:
        row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
      expiresAt:
        row.expires_at instanceof Date ? row.expires_at.toISOString() : String(row.expires_at),
    }));
  }

  async appendAuditLog(input: AppendAuditLogInput): Promise<PrivacyAuditLogEntry> {
    const now = input.nowMs ?? Date.now();
    const id = `audit_${randomUUID()}`;
    const metadata = input.metadata ?? {};
    const result = await queryPostgres<AuditRow>(
      `INSERT INTO public.privacy_audit_logs
         (id, user_id, action, resource_type, request_id, metadata_json)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       RETURNING id, user_id, action, resource_type, request_id, metadata_json, created_at, expires_at`,
      [
        id,
        input.userId,
        input.action,
        input.resourceType,
        input.requestId ?? null,
        JSON.stringify(metadata),
      ]
    );
    const row = result.rows[0];
    return {
      id,
      userId: input.userId,
      action: input.action,
      resourceType: input.resourceType,
      requestId: input.requestId ?? null,
      metadata,
      createdAt: row
        ? row.created_at instanceof Date
          ? row.created_at.toISOString()
          : String(row.created_at)
        : new Date(now).toISOString(),
      expiresAt: row
        ? row.expires_at instanceof Date
          ? row.expires_at.toISOString()
          : String(row.expires_at)
        : new Date(now + ONE_YEAR_MS).toISOString(),
    };
  }
}

const fallbackMemoryLedger = new InMemoryPrivacyLedgerBackend();
const postgresLedger = new PostgresPrivacyLedgerBackend();

export function getPrivacyLedger(): PrivacyLedgerBackend {
  return getDatabaseDriverName() === "postgres" ? postgresLedger : fallbackMemoryLedger;
}
