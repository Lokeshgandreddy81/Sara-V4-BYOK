import crypto from "node:crypto";
import { getEncryptionKey, secureWipeBuffer } from "./credentialVault.js";

/**
 * Stateless OAuth `state`: a JSON payload sealed with AES-256-GCM under the vault key, so any
 * server instance can finish a sign-in and nothing in it is readable or forgeable outside Sara.
 * `purpose` is the AAD, so a state minted for one flow (MCP, provider sign-in) never opens in
 * another.
 */

export class OAuthStateError extends Error {
  constructor(
    message: string,
    readonly reason: "invalid" | "expired"
  ) {
    super(message);
    this.name = "OAuthStateError";
  }
}

export function sealState(
  purpose: string,
  payload: Record<string, unknown>,
  ttlMs: number,
  now = Date.now()
): string {
  const key = getEncryptionKey();
  try {
    const nonce = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(Buffer.from(purpose, "utf8"));
    const plaintext = Buffer.from(JSON.stringify({ ...payload, exp: now + ttlMs }), "utf8");
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString("base64url");
  } finally {
    secureWipeBuffer(key);
  }
}

/** Opens a sealed state; throws `OAuthStateError` when it is forged, malformed or expired. */
export function openState(
  purpose: string,
  sealed: string,
  now = Date.now()
): Record<string, unknown> {
  const raw = Buffer.from(sealed, "base64url");
  if (raw.length < 29) throw new OAuthStateError("This sign-in link is invalid.", "invalid");
  const key = getEncryptionKey();
  let parsed: unknown;
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
    decipher.setAAD(Buffer.from(purpose, "utf8"));
    decipher.setAuthTag(raw.subarray(12, 28));
    const plaintext = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
    parsed = JSON.parse(plaintext.toString("utf8")) as unknown;
  } catch {
    throw new OAuthStateError("This sign-in link is invalid.", "invalid");
  } finally {
    secureWipeBuffer(key);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new OAuthStateError("This sign-in link is invalid.", "invalid");
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record["exp"] !== "number" || record["exp"] < now) {
    throw new OAuthStateError("This sign-in took too long. Start it again.", "expired");
  }
  return record;
}
