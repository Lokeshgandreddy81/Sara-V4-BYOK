const SENSITIVE_KEY_PATTERN =
  /^(authorization|proxy-authorization|x-api-key|api[-_]?key|x-auth-token|cookie|set-cookie|password|passwd|secret|token|access_token|refresh_token|client_secret)$/i;

const SECRET_VALUE_PATTERNS: readonly RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}\b/gi,
  /\bsk-(?:proj-|ant-|or-v1-)?[A-Za-z0-9_-]{16,}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,45}\b/g,
  /\bgsk_[A-Za-z0-9]{20,}\b/g,
  /\bxai-[A-Za-z0-9_-]{16,}\b/g,
  /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g, // Indian PAN
  /\b[2-9][0-9]{3}[\s-]?[0-9]{4}[\s-]?[0-9]{4}\b/g, // Indian Aadhaar
];

export function scrubTelemetryString(input: string): string {
  let out = input;
  for (const pattern of SECRET_VALUE_PATTERNS) {
    out = out.replace(pattern, "[REDACTED]");
  }
  return out;
}

export function scrubTelemetryValue<T>(value: T, depth = 0): T {
  if (depth > 8 || value === null || value === undefined) return value;
  if (typeof value === "string") {
    return scrubTelemetryString(value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubTelemetryValue(item, depth + 1)) as T;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = scrubTelemetryValue(v, depth + 1);
      }
    }
    return out as T;
  }
  return value;
}
