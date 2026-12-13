import crypto from "node:crypto";

/**
 * SHA-256 (hex) of a BYOK encryption key that was previously committed to this
 * repository. It is permanently compromised and must never be used as the
 * primary encryption key again. Only a one-way fingerprint is stored here so the
 * secret itself is not re-committed to source control.
 */
export const COMPROMISED_BYOK_KEY_SHA256 =
  "9d7104e48ba641f587fb04ab5e6bba92c3283da59de9a87996e5b6f0f7d57682";

/** Canonical base64 encoding of exactly 32 bytes; shared with the credential vault. */
export const BYOK_ENCRYPTION_KEY_PATTERN = /^[A-Za-z0-9+/]{43}=$/;

/**
 * Production-like runtimes (production Node, Vercel, the app container) must never fall back
 * to a locally generated vault key file.
 */
export function isProductionRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    env["NODE_ENV"] === "production" ||
    env["VERCEL"] === "1" ||
    env["OPENEDUP_CONTAINER_RUNTIME"] === "1"
  );
}

export function byokKeyFingerprint(decoded: Buffer): string {
  return crypto.createHash("sha256").update(decoded).digest("hex");
}

/**
 * Rejects a primary BYOK key whose fingerprint matches a known-compromised key.
 * Accepts the denylist as a parameter so the guard can be unit-tested without
 * embedding the real leaked key in the test suite.
 */
export function assertByokKeyNotCompromised(
  decoded: Buffer,
  compromisedFingerprints: readonly string[] = [COMPROMISED_BYOK_KEY_SHA256]
): void {
  if (compromisedFingerprints.includes(byokKeyFingerprint(decoded))) {
    throw new Error(
      "FATAL: BYOK_ENCRYPTION_KEY is a previously committed, compromised key. " +
        "Rotate it: set a new primary key and move the old key to " +
        "BYOK_FALLBACK_ENCRYPTION_KEYS so existing credentials can still be " +
        "decrypted and re-encrypted under the new key."
    );
  }
}

/**
 * Warns (does not throw) when a compromised key is present in the fallback list.
 * During rotation the old key may still decrypt legacy ciphertext, but it must
 * not remain a fallback once those credentials have been re-encrypted.
 */
export function warnIfCompromisedFallbackKeys(
  envValue: string | undefined,
  compromisedFingerprints: readonly string[] = [COMPROMISED_BYOK_KEY_SHA256]
): boolean {
  if (!envValue?.trim()) return false;
  const hasCompromised = envValue
    .split(/[,:]+/)
    .map((token) => token.trim())
    .filter(Boolean)
    .some((token) => {
      const buf = Buffer.from(token, "base64");
      return buf.length === 32 && compromisedFingerprints.includes(byokKeyFingerprint(buf));
    });
  if (hasCompromised) {
    console.warn(
      "WARN: BYOK_FALLBACK_ENCRYPTION_KEYS contains a previously committed, " +
        "compromised key. It may only decrypt legacy ciphertext during rotation; " +
        "re-encrypt those credentials under the new primary key and then remove " +
        "it from the fallback list."
    );
  }
  return hasCompromised;
}

/**
 * Validates mandatory environment variables when starting the server in production mode.
 * Fails fast with clear fatal error messages if critical persistent storage or security
 * configurations are missing or insecure.
 */
export function assertProductionConfig(): void {
  if (!isProductionRuntime()) {
    return;
  }

  // 1. ALLOW_DEV_HEADER_AUTH must not be enabled in production
  if (process.env["ALLOW_DEV_HEADER_AUTH"] === "true") {
    throw new Error("FATAL: ALLOW_DEV_HEADER_AUTH cannot be enabled in production environments.");
  }

  // 2. BYOK_ENCRYPTION_KEY must be configured as a 32-byte base64 string
  const byokKey = process.env["BYOK_ENCRYPTION_KEY"]?.trim();
  if (!byokKey) {
    throw new Error(
      "FATAL: BYOK_ENCRYPTION_KEY environment variable is missing. A base64-encoded 32-byte key is required in production."
    );
  }
  const decoded = Buffer.from(byokKey, "base64");
  if (!BYOK_ENCRYPTION_KEY_PATTERN.test(byokKey) || decoded.length !== 32) {
    throw new Error(
      `FATAL: BYOK_ENCRYPTION_KEY must be a valid base64-encoded 32-byte key (got ${decoded.length} bytes).`
    );
  }
  // 2b. A key that was ever committed to the repository is compromised and must
  // not be accepted as the primary key, even if it is still valid base64.
  assertByokKeyNotCompromised(decoded);
  warnIfCompromisedFallbackKeys(process.env["BYOK_FALLBACK_ENCRYPTION_KEYS"]);

  // 3. In production, warn if CRON_SECRET is unset (do not crash)
  if (!process.env["CRON_SECRET"]?.trim()) {
    console.warn(
      "WARN: CRON_SECRET environment variable is unset in production. Periodic cron endpoints (/api/cron/*) will reject all requests with 401 until configured."
    );
  }

  // 4. Production persistence must use PostgreSQL; SQLite is local-development only.
  const databaseUrl = process.env["DATABASE_URL"]?.trim();
  if (!databaseUrl) {
    throw new Error(
      "FATAL: DATABASE_URL is required in production. Configure the PostgreSQL connection string; SQLite is not supported for production persistence."
    );
  }
  let protocol: string;
  try {
    protocol = new URL(databaseUrl).protocol;
  } catch {
    throw new Error("FATAL: DATABASE_URL must be a valid PostgreSQL connection URI.");
  }
  if (protocol !== "postgres:" && protocol !== "postgresql:") {
    throw new Error("FATAL: DATABASE_URL must use the postgres:// or postgresql:// scheme.");
  }
}
