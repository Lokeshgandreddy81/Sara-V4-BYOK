import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import {
  getEncryptionKey,
  getFallbackEncryptionKeys,
} from "../../domains/credentials/application/credentialVault.js";

function sealWith(serverKey: Buffer, purpose: string, text: string): Buffer {
  const key = Buffer.from(hkdfSync("sha256", serverKey, "", `sara/seal/${purpose}`, 32));
  return createHmac("sha256", key).update(text).digest();
}

/** Lets this server recognize later that it wrote a text. A seal counts for one purpose only. */
export function sealText(purpose: string, text: string): string {
  return sealWith(getEncryptionKey(), purpose, text).toString("base64url");
}

/** Also accepts seals of earlier server keys that are still set as fallback keys. */
export function isSealed(purpose: string, text: string, seal: string): boolean {
  const given = Buffer.from(seal, "base64url");
  return [getEncryptionKey(), ...getFallbackEncryptionKeys()].some((serverKey) => {
    const expected = sealWith(serverKey, purpose, text);
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
}
