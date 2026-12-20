/**
 * Pre-BYOK PII Redactor (India DPDP Act 2023 & GDPR privacy defense-in-depth).
 *
 * Deterministically masks personal identifiers before text leaves Sara to third-party
 * LLM providers, returning a reversible placeholder map (`[REDACTED_EMAIL_1]`, etc.)
 * so user-facing answers can optionally restore local values without leaking raw PII.
 */

export type PiiCategory = "EMAIL" | "PHONE" | "AADHAAR" | "PAN" | "CARD" | "SSN";

export interface PiiRedactionResult {
  redactedText: string;
  replacements: Array<{ placeholder: string; category: PiiCategory; original: string }>;
  counts: Record<PiiCategory, number>;
}

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
// Indian PAN: 5 uppercase letters, 4 digits, 1 uppercase letter (strict uppercase to avoid prose words)
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g;
// Indian Aadhaar: 12 digits (not starting with 0 or 1), optionally grouped 4-4-4 with spaces or hyphens
const AADHAAR_RE = /\b[2-9][0-9]{3}[\s-]?[0-9]{4}[\s-]?[0-9]{4}\b/g;
// US SSN: 3-2-4 digits with hyphens
const SSN_RE = /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g;
// Payment card candidate: 13–19 digits with optional spaces/hyphens (validated with Luhn)
const CARD_CANDIDATE_RE = /\b(?:\d[ -]*?){13,19}\b/g;
// Indian (+91 / 10-digit mobile starting 6-9) and E.164 international phone numbers
const PHONE_RE =
  /(?:\+91[\s-]?[6-9]\d{4}[\s-]?\d{5}\b|\+[1-9]\d{1,2}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4}\b|\b[6-9]\d{9}\b)/g;

/** Standard Luhn checksum validation for payment card numbers. */
export function passesLuhnCheck(rawDigits: string): boolean {
  const digits = rawDigits.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (!Number.isFinite(digit)) return false;
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

/**
 * Redacts personal identifiers in `text`, reusing identical placeholders for repeated values.
 */
export function redactPiiForProvider(text: string): PiiRedactionResult {
  const counts: Record<PiiCategory, number> = {
    EMAIL: 0,
    PHONE: 0,
    AADHAAR: 0,
    PAN: 0,
    CARD: 0,
    SSN: 0,
  };
  const seen = new Map<string, string>();
  const replacements: Array<{ placeholder: string; category: PiiCategory; original: string }> = [];

  const register = (category: PiiCategory, original: string): string => {
    const key = `${category}:${original}`;
    const existing = seen.get(key);
    if (existing) return existing;
    counts[category] += 1;
    const placeholder = `[REDACTED_${category}_${counts[category]}]`;
    seen.set(key, placeholder);
    replacements.push({ placeholder, category, original });
    return placeholder;
  };

  let output = text;
  output = output.replace(EMAIL_RE, (match) => register("EMAIL", match));
  output = output.replace(PAN_RE, (match) => register("PAN", match));
  output = output.replace(SSN_RE, (match) => register("SSN", match));
  output = output.replace(CARD_CANDIDATE_RE, (match) =>
    passesLuhnCheck(match) ? register("CARD", match) : match
  );
  output = output.replace(AADHAAR_RE, (match) => register("AADHAAR", match));
  output = output.replace(PHONE_RE, (match) => register("PHONE", match));

  return { redactedText: output, replacements, counts };
}

/** Restores redacted placeholders back to their original values locally. */
export function restoreRedactedPii(
  text: string,
  replacements: readonly { placeholder: string; original: string }[]
): string {
  let restored = text;
  for (const item of replacements) {
    restored = restored.split(item.placeholder).join(item.original);
  }
  return restored;
}
