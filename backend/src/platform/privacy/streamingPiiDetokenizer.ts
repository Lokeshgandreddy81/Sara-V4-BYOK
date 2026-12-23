/**
 * Reversible Streaming PII Vault & 36-Char Sliding-Window SSE Detokenizer (P1-1).
 *
 * Replaces Indian & global PII (Aadhaar, PAN, Email, Phone, Luhn-valid Cards) with keyed
 * placeholders (`⟦SARA_PII:PAN_dpjmakblhocn⟧`) held in request-scoped RAM, then restores raw
 * values even when a placeholder is split across stream chunks. The placeholder is an HMAC of
 * the value under `placeholderKey`, so with a per-user key the same value gets the same
 * placeholder on every request (stable prompts, prompt-cache hits) while the provider cannot
 * reverse it. The value-to-placeholder map is never written to Postgres, OTel, or Sentry.
 */
import { createHmac, randomBytes } from "node:crypto";

export const PII_TOKEN_OPEN = "⟦SARA_PII:";
export const PII_TOKEN_CLOSE = "⟧";
export const MAX_PII_TOKEN_LEN = 36;

interface PiiRule {
  kind: string;
  pattern: RegExp;
  validator?: (match: string) => boolean;
}

function isLuhnValid(raw: string): boolean {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

const REVERSIBLE_PII_RULES: readonly PiiRule[] = [
  { kind: "EMAIL", pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { kind: "PAN", pattern: /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g },
  { kind: "AADHAAR", pattern: /\b[2-9][0-9]{3}[\s-]?[0-9]{4}[\s-]?[0-9]{4}\b/g },
  { kind: "PHONE", pattern: /(?:\+91[\s-]?|0)?[6-9][0-9]{4}[\s-]?[0-9]{5}\b/g },
  { kind: "CARD", pattern: /\b(?:\d[ -]*?){13,19}\b/g, validator: isLuhnValid },
];

export interface StreamingPiiDetokenizer {
  push: (chunk: string) => string;
  flush: () => string;
}

export interface EphemeralPiiVault {
  tokenize: (text: string) => string;
  detokenizeComplete: (text: string) => string;
  /** Restores raw values in every string of a JSON-like value (tool inputs, SSE event payloads). */
  detokenizeDeep: <T>(value: T) => T;
  createStreamingDetokenizer: () => StreamingPiiDetokenizer;
  size: () => number;
  clear: () => void;
}

const PLACEHOLDER_DIGEST_CHARS = [12, 16] as const;

export interface EphemeralPiiVaultOptions {
  /** Keys placeholders; the same key gives the same placeholder for a value. Random if omitted. */
  placeholderKey?: Uint8Array | undefined;
}

export function createEphemeralPiiVault(options: EphemeralPiiVaultOptions = {}): EphemeralPiiVault {
  const placeholderKey = options.placeholderKey ?? randomBytes(32);
  const rawToToken = new Map<string, string>();
  const tokenToRaw = new Map<string, string>();

  const getOrCreateToken = (kind: string, raw: string): string => {
    const existing = rawToToken.get(raw);
    if (existing) return existing;
    // Letters a-p only (one per hex digit): no digit run inside a placeholder can ever match the
    // phone, Aadhaar or card rules when text is tokenized again.
    const digest = createHmac("sha256", placeholderKey)
      .update(`${kind}:${raw}`)
      .digest("hex")
      .replace(/[0-9a-f]/g, (hex) => String.fromCharCode(97 + parseInt(hex, 16)));
    // A longer digest resolves the (vanishingly rare) case of two values sharing a short one.
    for (const length of PLACEHOLDER_DIGEST_CHARS) {
      const token = `${PII_TOKEN_OPEN}${kind}_${digest.slice(0, length)}${PII_TOKEN_CLOSE}`;
      const owner = tokenToRaw.get(token);
      if (owner === undefined || owner === raw) {
        rawToToken.set(raw, token);
        tokenToRaw.set(token, raw);
        return token;
      }
    }
    throw new Error("PII placeholder collision could not be resolved.");
  };

  const tokenize = (text: string): string => {
    if (!text) return text;
    let out = text;
    for (const rule of REVERSIBLE_PII_RULES) {
      out = out.replace(rule.pattern, (match) => {
        if (match.includes(PII_TOKEN_OPEN)) return match;
        if (rule.validator && !rule.validator(match)) return match;
        return getOrCreateToken(rule.kind, match);
      });
    }
    return out;
  };

  const replaceTokensInString = (input: string): string => {
    if (tokenToRaw.size === 0 || !input.includes(PII_TOKEN_OPEN)) return input;
    return input.replace(/⟦SARA_PII:[A-Z]+_[a-p]+⟧/g, (token) => tokenToRaw.get(token) ?? token);
  };

  const detokenizeValue = (value: unknown): unknown => {
    if (typeof value === "string") return replaceTokensInString(value);
    if (Array.isArray(value)) return value.map(detokenizeValue);
    if (value !== null && typeof value === "object") {
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) return value;
      const out: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(value)) out[key] = detokenizeValue(entry);
      return out;
    }
    return value;
  };

  const detokenizeDeep = <T>(value: T): T =>
    tokenToRaw.size === 0 ? value : (detokenizeValue(value) as T);

  const createStreamingDetokenizer = (): StreamingPiiDetokenizer => {
    let carry = "";

    const push = (chunk: string): string => {
      if (!chunk) return "";
      if (tokenToRaw.size === 0) return chunk;

      const combined = replaceTokensInString(carry + chunk);

      // Keep a trailing window up to MAX_PII_TOKEN_LEN chars only if it could hold an incomplete token
      const openIdx = combined.lastIndexOf(PII_TOKEN_OPEN[0]!);
      if (openIdx !== -1 && combined.length - openIdx < MAX_PII_TOKEN_LEN) {
        const tail = combined.slice(openIdx);
        if (
          PII_TOKEN_OPEN.startsWith(tail) ||
          (tail.startsWith(PII_TOKEN_OPEN) && !tail.includes(PII_TOKEN_CLOSE))
        ) {
          carry = tail;
          return combined.slice(0, openIdx);
        }
      }

      carry = "";
      return combined;
    };

    const flush = (): string => {
      if (!carry) return "";
      const out = replaceTokensInString(carry);
      carry = "";
      return out;
    };

    return { push, flush };
  };

  return {
    tokenize,
    detokenizeComplete: replaceTokensInString,
    detokenizeDeep,
    createStreamingDetokenizer,
    size: () => tokenToRaw.size,
    clear: () => {
      rawToToken.clear();
      tokenToRaw.clear();
    },
  };
}
