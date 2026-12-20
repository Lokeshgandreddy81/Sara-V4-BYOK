import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PROVIDER_CATALOG, PROVIDER_IDS, type ProviderId } from "@charan-interiors/contracts";
import { normalizeBaseUrl } from "../../../platform/config/index.js";
import { logEvent } from "../../../platform/observability/logger.js";
import { getDatabaseClient } from "../../../platform/database/databaseClient.js";
import { AppError } from "../../../platform/errors/errors.js";
import {
  BYOK_ENCRYPTION_KEY_PATTERN,
  isProductionRuntime,
} from "../../../platform/config/startupCheck.js";

export class CredentialDecryptionError extends AppError {
  public override readonly cause?: unknown;

  constructor(
    message = "Failed to decrypt provider credential: authentication failed or corrupted ciphertext.",
    cause?: unknown
  ) {
    super(message, 500);
    this.name = "CredentialDecryptionError";
    this.cause = cause;
  }
}

/**
 * Overwrites a Buffer with random bytes, then zeros. This only shortens how long key material
 * held in Buffers stays in memory: decrypted API keys also live in immutable JS strings, which
 * cannot be wiped, so this is defence in depth, not a guarantee.
 */
export function secureWipeBuffer(buf: Buffer | Uint8Array | null | undefined): void {
  if (!buf || buf.length === 0) return;
  try {
    crypto.randomFillSync(buf);
  } catch {
    // Fallback if randomFillSync fails
  }
  buf.fill(0);
}

/**
 * Returns the primary 32-byte AES-256 encryption key.
 */
export function getEncryptionKey(): Buffer {
  const configured = process.env["BYOK_ENCRYPTION_KEY"]?.trim();
  if (configured) {
    if (!BYOK_ENCRYPTION_KEY_PATTERN.test(configured)) {
      throw new Error("BYOK_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
    }
    const key = Buffer.from(configured, "base64");
    if (key.length !== 32) {
      throw new Error("BYOK_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
    }
    return key;
  }
  if (isProductionRuntime()) {
    throw new Error("BYOK_ENCRYPTION_KEY is required in production.");
  }
  const dir =
    process.env["KEY_STORAGE_DIR"]?.trim() ||
    path.join(os.homedir(), ".local", "share", "openedup");
  const file = path.join(dir, "credential.key");

  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    // Best-effort for platforms or filesystems that do not support chmod
  }

  try {
    const existing = fs.readFileSync(file);
    if (existing.length !== 32) {
      throw new Error(
        `Master key file at ${file} is invalid: expected 32 bytes, got ${existing.length}.`
      );
    }
    try {
      const stat = fs.statSync(file);
      if ((stat.mode & 0o777) !== 0o600) {
        fs.chmodSync(file, 0o600);
      }
    } catch {
      // Best-effort
    }
    return existing;
  } catch (readErr: unknown) {
    if ((readErr as NodeJS.ErrnoException)?.code !== "ENOENT") {
      throw readErr;
    }

    const key = crypto.randomBytes(32);
    try {
      fs.writeFileSync(file, key, { mode: 0o600, flag: "wx" });
      try {
        fs.chmodSync(file, 0o600);
      } catch {
        // Best-effort
      }
      return key;
    } catch (writeErr: unknown) {
      if ((writeErr as NodeJS.ErrnoException)?.code === "EEXIST") {
        const raceKey = fs.readFileSync(file);
        if (raceKey.length !== 32) {
          throw new Error(
            `Master key file at ${file} is invalid: expected 32 bytes, got ${raceKey.length}.`
          );
        }
        return raceKey;
      }
      throw writeErr;
    }
  }
}

/**
 * Agent 2: Multi-Key Resiliency & Key Rotation Fallbacks.
 * Retrieves fallback encryption keys from BYOK_FALLBACK_ENCRYPTION_KEYS (comma or colon separated base64).
 * Enables zero-downtime key rotation by allowing previous keys to decrypt existing credentials
 * and seamlessly re-encrypt them under the active primary key.
 */
export function getFallbackEncryptionKeys(): Buffer[] {
  const envVal = process.env["BYOK_FALLBACK_ENCRYPTION_KEYS"]?.trim();
  if (!envVal) return [];

  const tokens = envVal
    .split(/[,:]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const keys: Buffer[] = [];

  for (const token of tokens) {
    if (!/^[A-Za-z0-9+/]{43}=$/.test(token)) {
      console.warn(
        "[BYOK Vault] Ignoring invalid fallback key: token is not valid 32-byte base64."
      );
      continue;
    }
    const buf = Buffer.from(token, "base64");
    if (buf.length === 32) {
      keys.push(buf);
    } else {
      console.warn(
        `[BYOK Vault] Ignoring invalid fallback key length: expected 32 bytes, got ${buf.length}.`
      );
    }
  }
  return keys;
}

/**
 * Agent 6: Remote Attestation & Runtime Integrity Fingerprint.
 * Produces non-reversible cryptographic digests of loaded vault keys, enabling external auditors,
 * remote enclaves, or health monitors to verify key configuration integrity without leaking the secret.
 */
export function getVaultAttestationFingerprint(): {
  algorithm: string;
  primaryKeyFingerprint: string;
  fallbackCount: number;
  fallbackFingerprints: string[];
  status: "healthy" | "unhealthy";
} {
  let primaryKey: Buffer | null = null;
  const fallbacks: Buffer[] = [];
  try {
    primaryKey = getEncryptionKey();
    const primaryFingerprint = crypto
      .createHmac("sha256", "OpenedUp-Attestation-v1")
      .update(primaryKey)
      .digest("hex")
      .slice(0, 16);

    fallbacks.push(...getFallbackEncryptionKeys());
    const fallbackFingerprints = fallbacks.map((k) =>
      crypto.createHmac("sha256", "OpenedUp-Attestation-v1").update(k).digest("hex").slice(0, 16)
    );

    return {
      algorithm: "AES-256-GCM",
      primaryKeyFingerprint: primaryFingerprint,
      fallbackCount: fallbacks.length,
      fallbackFingerprints,
      status: "healthy",
    };
  } catch {
    return {
      algorithm: "AES-256-GCM",
      primaryKeyFingerprint: "uninitialized",
      fallbackCount: 0,
      fallbackFingerprints: [],
      status: "unhealthy",
    };
  } finally {
    if (primaryKey) secureWipeBuffer(primaryKey);
    for (const fb of fallbacks) {
      secureWipeBuffer(fb);
    }
  }
}

/**
 * Agent 2: Proactive Vault Health Canary.
 * Executes a benign encrypt/decrypt round-trip to detect key misconfiguration,
 * policy revocation, or corrupted state before user traffic is impacted.
 */
export function verifyVaultHealth(): { healthy: boolean; latencyMs: number; error?: string } {
  const start = performance.now();
  let key: Buffer | null = null;
  try {
    key = getEncryptionKey();
    const testNonce = crypto.randomBytes(12);
    const testCipher = crypto.createCipheriv("aes-256-gcm", key, testNonce);
    testCipher.setAAD(Buffer.from("healthcheck", "utf8"));
    const plaintext = Buffer.from("canary-check-probe", "utf8");
    const ciphertext = Buffer.concat([testCipher.update(plaintext), testCipher.final()]);
    const tag = testCipher.getAuthTag();

    const testDecipher = crypto.createDecipheriv("aes-256-gcm", key, testNonce);
    testDecipher.setAAD(Buffer.from("healthcheck", "utf8"));
    testDecipher.setAuthTag(tag);
    const decrypted = Buffer.concat([testDecipher.update(ciphertext), testDecipher.final()]);

    const isMatch = decrypted.toString("utf8") === "canary-check-probe";
    secureWipeBuffer(plaintext);
    secureWipeBuffer(decrypted);

    return {
      healthy: isMatch,
      latencyMs: Math.round((performance.now() - start) * 100) / 100,
    };
  } catch (err: unknown) {
    return {
      healthy: false,
      latencyMs: Math.round((performance.now() - start) * 100) / 100,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (key) secureWipeBuffer(key);
  }
}

/** How a provider credential was obtained, for display and endpoint rules. */
export interface ProviderOAuthConnection {
  method: "oauth_pkce" | "oauth_device";
  connectedAt: number;
  /** The provider's id for the signed-in account, shown to the user only. */
  accountId?: string;
}

export interface ProviderCredential {
  /** The bearer credential sent upstream: a pasted API key or one issued by an OAuth sign-in. */
  apiKey: string;
  baseUrl?: string;
  /** Absent on every record written before OAuth sign-in existed, which means `api_key`. */
  authKind?: "api_key" | "oauth";
  oauth?: ProviderOAuthConnection;
}

/** Connector secrets share the vault table with provider keys under their own slot ids. */
export type ConnectorVaultSlot = "connector:web-search" | "connector:mcp" | "settings:plugins";
type VaultSlot = ProviderId | ConnectorVaultSlot;

/**
 * Encrypts and persists a provider credential bound to the user and provider AAD.
 */
export async function saveProviderCredential(
  userId: string,
  provider: ProviderId,
  credential: ProviderCredential
): Promise<void> {
  await saveVaultRecord(userId, provider, credential);
}

const ENVELOPE_V2_MAGIC = Buffer.from("SENV2\0", "ascii");
const ENVELOPE_V2_KEY_VERSION = 1;
// magic(6) + keyVersion(1) + dekNonce(12) + dekTag(16) + wrappedDek(32) = 67 bytes
const ENVELOPE_V2_HEADER_BYTES = 6 + 1 + 12 + 16 + 32;

/** Returns true when a stored ciphertext buffer uses the v2 per-record DEK envelope format. */
export function isEnvelopeV2Ciphertext(ciphertext: Buffer): boolean {
  return (
    ciphertext.length > ENVELOPE_V2_HEADER_BYTES &&
    ciphertext.subarray(0, ENVELOPE_V2_MAGIC.length).equals(ENVELOPE_V2_MAGIC)
  );
}

/**
 * Encrypts and persists a JSON record using v2 AES-256-GCM envelope encryption:
 * a fresh 32-byte per-record DEK encrypts the payload (AAD `${userId}:${slot}`), and the active
 * KEK wraps the DEK (AAD `envelope:${userId}:${slot}`), so ciphertext copied to another user
 * or slot fails authentication and key rotation only needs to re-wrap DEKs.
 */
export async function saveVaultRecord(
  userId: string,
  provider: VaultSlot,
  credential: object
): Promise<void> {
  const kek = getEncryptionKey();
  const dek = crypto.randomBytes(32);
  const dataNonce = crypto.randomBytes(12);
  const dekNonce = crypto.randomBytes(12);
  let plaintextBuffer: Buffer | null = null;
  try {
    const dataCipher = crypto.createCipheriv("aes-256-gcm", dek, dataNonce);
    dataCipher.setAAD(Buffer.from(`${userId}:${provider}`, "utf8"));
    plaintextBuffer = Buffer.from(JSON.stringify(credential), "utf8");
    const dataCiphertext = Buffer.concat([dataCipher.update(plaintextBuffer), dataCipher.final()]);
    const dataAuthTag = dataCipher.getAuthTag();

    const wrapCipher = crypto.createCipheriv("aes-256-gcm", kek, dekNonce);
    wrapCipher.setAAD(Buffer.from(`envelope:${userId}:${provider}`, "utf8"));
    const wrappedDek = Buffer.concat([wrapCipher.update(dek), wrapCipher.final()]);
    const dekAuthTag = wrapCipher.getAuthTag();

    const envelopeCiphertext = Buffer.concat([
      ENVELOPE_V2_MAGIC,
      Buffer.from([ENVELOPE_V2_KEY_VERSION]),
      dekNonce,
      dekAuthTag,
      wrappedDek,
      dataCiphertext,
    ]);

    const db = getDatabaseClient();
    await db.transaction(async (tx) => {
      await tx
        .prepare(
          `INSERT INTO provider_credentials(user_id, provider_id, nonce, auth_tag, ciphertext, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, provider_id) DO UPDATE SET
           nonce = excluded.nonce,
           auth_tag = excluded.auth_tag,
           ciphertext = excluded.ciphertext,
           updated_at = excluded.updated_at`
        )
        .run(userId, provider, dataNonce, dataAuthTag, envelopeCiphertext, Date.now());
    })();
  } finally {
    secureWipeBuffer(kek);
    secureWipeBuffer(dek);
    if (plaintextBuffer) secureWipeBuffer(plaintextBuffer);
  }
}

/**
 * Internal helper to attempt decrypting either a v2 envelope record or a legacy v1 direct-key
 * record with a specific candidate KEK.
 */
function attemptDecrypt(
  candidateKey: Buffer,
  row: { nonce: Buffer; auth_tag: Buffer; ciphertext: Buffer },
  userId: string,
  provider: VaultSlot
): unknown {
  let decrypted: Buffer;
  let unwrappedDek: Buffer | null = null;
  try {
    if (isEnvelopeV2Ciphertext(row.ciphertext)) {
      const dekNonce = row.ciphertext.subarray(7, 19);
      const dekTag = row.ciphertext.subarray(19, 35);
      const wrappedDek = row.ciphertext.subarray(35, 67);
      const dataCiphertext = row.ciphertext.subarray(67);

      const unwrapDecipher = crypto.createDecipheriv("aes-256-gcm", candidateKey, dekNonce);
      unwrapDecipher.setAAD(Buffer.from(`envelope:${userId}:${provider}`, "utf8"));
      unwrapDecipher.setAuthTag(dekTag);
      unwrappedDek = Buffer.concat([unwrapDecipher.update(wrappedDek), unwrapDecipher.final()]);

      const dataDecipher = crypto.createDecipheriv("aes-256-gcm", unwrappedDek, row.nonce);
      dataDecipher.setAAD(Buffer.from(`${userId}:${provider}`, "utf8"));
      dataDecipher.setAuthTag(row.auth_tag);
      decrypted = Buffer.concat([dataDecipher.update(dataCiphertext), dataDecipher.final()]);
    } else {
      const decipher = crypto.createDecipheriv("aes-256-gcm", candidateKey, row.nonce);
      decipher.setAAD(Buffer.from(`${userId}:${provider}`, "utf8"));
      decipher.setAuthTag(row.auth_tag);
      decrypted = Buffer.concat([decipher.update(row.ciphertext), decipher.final()]);
    }
  } catch (cause) {
    throw new CredentialDecryptionError(
      `Failed to decrypt credential for provider ${provider}: authentication failed or corrupted ciphertext.`,
      cause
    );
  } finally {
    if (unwrappedDek) secureWipeBuffer(unwrappedDek);
  }

  try {
    return JSON.parse(decrypted.toString("utf8")) as unknown;
  } catch (cause) {
    throw new CredentialDecryptionError(
      `Failed to parse decrypted credential JSON for provider ${provider}.`,
      cause
    );
  } finally {
    secureWipeBuffer(decrypted);
  }
}

function parseOAuthConnection(value: unknown): ProviderOAuthConnection | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const method = record["method"];
  if (
    (method !== "oauth_pkce" && method !== "oauth_device") ||
    !Number.isFinite(record["connectedAt"])
  ) {
    return undefined;
  }
  return {
    method,
    connectedAt: record["connectedAt"] as number,
    ...(typeof record["accountId"] === "string" ? { accountId: record["accountId"] } : {}),
  };
}

function parseProviderCredential(value: unknown): ProviderCredential | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (typeof record["apiKey"] !== "string") return null;
  const oauth = record["authKind"] === "oauth" ? parseOAuthConnection(record["oauth"]) : undefined;
  return {
    apiKey: record["apiKey"],
    ...(typeof record["baseUrl"] === "string" ? { baseUrl: record["baseUrl"] } : {}),
    ...(oauth ? { authKind: "oauth" as const, oauth } : {}),
  };
}

/**
 * Retrieves and decrypts a provider credential.
 * If the primary key fails and fallback rotation keys are configured, attempts decryption
 * using fallback keys and transparently re-encrypts under the primary key (seamless zero-downtime rotation).
 */
export async function getProviderCredential(
  userId: string,
  provider: ProviderId
): Promise<ProviderCredential | null> {
  return getVaultRecord(userId, provider, parseProviderCredential);
}

/**
 * Decrypts the record in a slot and validates its shape with `parse`; a record that decrypts
 * but does not parse is reported as unreadable rather than returned half-formed.
 */
export async function getVaultRecord<T>(
  userId: string,
  provider: VaultSlot,
  parse: (value: unknown) => T | null
): Promise<T | null> {
  const row = (await getDatabaseClient()
    .prepare(
      "SELECT nonce, auth_tag, ciphertext FROM provider_credentials WHERE user_id = ? AND provider_id = ?"
    )
    .get(userId, provider)) as { nonce: Buffer; auth_tag: Buffer; ciphertext: Buffer } | undefined;
  if (!row) return null;

  if (!Buffer.isBuffer(row.nonce) || row.nonce.length !== 12) {
    throw new CredentialDecryptionError(
      `Invalid nonce length for provider ${provider}: expected 12 bytes.`
    );
  }
  if (!Buffer.isBuffer(row.auth_tag) || row.auth_tag.length !== 16) {
    throw new CredentialDecryptionError(
      `Invalid auth tag length for provider ${provider}: expected 16 bytes.`
    );
  }
  if (!Buffer.isBuffer(row.ciphertext) || row.ciphertext.length === 0) {
    throw new CredentialDecryptionError(`Invalid ciphertext buffer for provider ${provider}.`);
  }

  const primaryKey = getEncryptionKey();
  const fallbackKeys: Buffer[] = [];
  try {
    try {
      return validRecord(attemptDecrypt(primaryKey, row, userId, provider), parse, provider);
    } catch (primaryErr) {
      // If primary key decryption fails, test fallback rotation keys
      fallbackKeys.push(...getFallbackEncryptionKeys());
      if (fallbackKeys.length === 0) {
        throw primaryErr;
      }

      for (const fallbackKey of fallbackKeys) {
        try {
          const decrypted = validRecord(
            attemptDecrypt(fallbackKey, row, userId, provider),
            parse,
            provider
          );
          // Seamless key rotation: re-encrypt record with the active primary key!
          await saveVaultRecord(userId, provider, decrypted as object);
          return decrypted;
        } catch {
          // Try next fallback key
        }
      }

      // All fallback keys failed as well
      throw primaryErr;
    }
  } finally {
    secureWipeBuffer(primaryKey);
    for (const fbKey of fallbackKeys) {
      secureWipeBuffer(fbKey);
    }
  }
}

function validRecord<T>(value: unknown, parse: (value: unknown) => T | null, slot: VaultSlot): T {
  const parsed = parse(value);
  if (parsed === null) {
    throw new CredentialDecryptionError(`Decrypted vault record for ${slot} is malformed.`);
  }
  return parsed;
}

/**
 * `custom` (Sara's free OpenRouter models and custom IDs) and `openrouter` (the full OpenRouter
 * catalog) both default to OpenRouter, so one saved OpenRouter key serves both.
 */
const OPENROUTER_KEY_SIBLING: Partial<Record<ProviderId, ProviderId>> = {
  custom: "openrouter",
  openrouter: "custom",
};

function isOpenRouterEndpoint(baseUrl: string | undefined): boolean {
  if (!baseUrl?.trim()) return true;
  try {
    return (
      normalizeBaseUrl(baseUrl) === normalizeBaseUrl(PROVIDER_CATALOG.openrouter.defaultBaseUrl)
    );
  } catch {
    return false;
  }
}

/**
 * The sibling's saved key, only when both the request and the sibling credential point at
 * OpenRouter itself: a key saved for another endpoint must never be sent to OpenRouter, and an
 * OpenRouter key must never follow a caller-chosen endpoint elsewhere.
 */
export async function getSiblingOpenRouterKey(
  userId: string,
  provider: ProviderId,
  requestBaseUrl: string | undefined,
  loadCredential: typeof getProviderCredential = getProviderCredential
): Promise<string | undefined> {
  const sibling = OPENROUTER_KEY_SIBLING[provider];
  if (!sibling || !isOpenRouterEndpoint(requestBaseUrl)) return undefined;
  try {
    const credential = await loadCredential(userId, sibling);
    const apiKey = credential?.apiKey?.trim();
    return apiKey && isOpenRouterEndpoint(credential?.baseUrl) ? apiKey : undefined;
  } catch (error) {
    logEvent("WARN sibling OpenRouter credential unreadable", {
      userId,
      provider: sibling,
      error: error instanceof Error ? error.message : "UnknownError",
    });
    return undefined;
  }
}

export async function updateProviderEndpoint(
  userId: string,
  provider: ProviderId,
  baseUrl: string | undefined
): Promise<ProviderCredential | null> {
  const existing = await getProviderCredential(userId, provider);
  if (!existing) return null;
  const { baseUrl: _previous, ...kept } = existing;
  const updated: ProviderCredential = { ...kept, ...(baseUrl ? { baseUrl } : {}) };
  await saveProviderCredential(userId, provider, updated);
  return updated;
}

export async function listProviderCredentials(
  userId: string,
  unavailable: ProviderId[] = []
): Promise<ProviderId[]> {
  const rows = (await getDatabaseClient()
    .prepare(
      "SELECT provider_id FROM provider_credentials WHERE user_id = ? ORDER BY provider_id ASC"
    )
    .all(userId)) as Array<{ provider_id: ProviderId }>;
  const usable: ProviderId[] = [];
  for (const { provider_id } of rows) {
    // Connector records share the table; they are not model providers.
    if (!(PROVIDER_IDS as readonly string[]).includes(provider_id)) continue;
    try {
      const credential = await getProviderCredential(userId, provider_id);
      if (credential?.apiKey.trim()) usable.push(provider_id);
    } catch (error) {
      if (!(error instanceof CredentialDecryptionError)) throw error;
      unavailable.push(provider_id);
    }
  }
  return usable;
}

export async function deleteProviderCredential(
  userId: string,
  provider: ProviderId
): Promise<boolean> {
  return deleteVaultRecord(userId, provider);
}

/**
 * Batch-rotates all rows in `provider_credentials` to the active primary KEK using the v2
 * per-record DEK envelope format. Rows already encrypted as v2 under the primary KEK are skipped.
 */
export async function rotateAllVaultCredentials(): Promise<{
  rotated: number;
  alreadyCurrent: number;
  failed: number;
}> {
  const db = getDatabaseClient();
  const rows = (await db
    .prepare(
      "SELECT user_id, provider_id, nonce, auth_tag, ciphertext FROM provider_credentials ORDER BY user_id ASC, provider_id ASC"
    )
    .all()) as Array<{
    user_id: string;
    provider_id: VaultSlot;
    nonce: Buffer;
    auth_tag: Buffer;
    ciphertext: Buffer;
  }>;

  const primaryKey = getEncryptionKey();
  const fallbackKeys = getFallbackEncryptionKeys();
  let rotated = 0;
  let alreadyCurrent = 0;
  let failed = 0;

  try {
    for (const row of rows) {
      if (
        !Buffer.isBuffer(row.nonce) ||
        row.nonce.length !== 12 ||
        !Buffer.isBuffer(row.auth_tag) ||
        row.auth_tag.length !== 16 ||
        !Buffer.isBuffer(row.ciphertext) ||
        row.ciphertext.length === 0
      ) {
        failed += 1;
        continue;
      }

      let decrypted: unknown = null;
      let decryptedWithPrimary = false;
      try {
        decrypted = attemptDecrypt(primaryKey, row, row.user_id, row.provider_id);
        decryptedWithPrimary = true;
      } catch {
        for (const fallbackKey of fallbackKeys) {
          try {
            decrypted = attemptDecrypt(fallbackKey, row, row.user_id, row.provider_id);
            break;
          } catch {
            // Try next fallback key
          }
        }
      }

      if (decrypted === null || typeof decrypted !== "object") {
        failed += 1;
        continue;
      }

      if (decryptedWithPrimary && isEnvelopeV2Ciphertext(row.ciphertext)) {
        alreadyCurrent += 1;
        continue;
      }

      await saveVaultRecord(row.user_id, row.provider_id, decrypted as object);
      rotated += 1;
    }
  } finally {
    secureWipeBuffer(primaryKey);
    for (const fbKey of fallbackKeys) {
      secureWipeBuffer(fbKey);
    }
  }

  return { rotated, alreadyCurrent, failed };
}

export async function deleteVaultRecord(userId: string, provider: VaultSlot): Promise<boolean> {
  const db = getDatabaseClient();
  return db.transaction(async (tx) => {
    const zeroNonce = Buffer.alloc(12, 0);
    const zeroAuthTag = Buffer.alloc(16, 0);
    const zeroCiphertext = Buffer.alloc(0);

    // Blank the ciphertext before deleting the row. On Postgres, older row versions remain until
    // VACUUM and in WAL/backups; the real protection is that ciphertext is useless without
    // BYOK_ENCRYPTION_KEY.
    await tx
      .prepare(
        `UPDATE provider_credentials
       SET nonce = ?, auth_tag = ?, ciphertext = ?, updated_at = ?
       WHERE user_id = ? AND provider_id = ?`
      )
      .run(zeroNonce, zeroAuthTag, zeroCiphertext, Date.now(), userId, provider);

    const result = await tx
      .prepare("DELETE FROM provider_credentials WHERE user_id = ? AND provider_id = ?")
      .run(userId, provider);

    return result.changes > 0;
  })();
}
