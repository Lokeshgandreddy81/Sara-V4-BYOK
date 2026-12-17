import fs from "node:fs";
import pino, { type DestinationStream, type Logger, type LoggerOptions } from "pino";

const LOG_FILE = process.env["LOG_FILE"] || "/tmp/shoebox.log";

// Ensure log file directory exists if needed
try {
  if (!fs.existsSync(LOG_FILE)) {
    fs.writeFileSync(LOG_FILE, "", { flag: "a" });
  }
} catch {
  // Ignore permission or file creation errors in constrained environments
}

const SECRET_PATTERNS = [
  /Bearer\s+[A-Za-z0-9._~+/-]+=*/gi,
  /\bAIza[0-9A-Za-z_-]{30,45}\b/g,
  /\bAQ\.[A-Za-z0-9_-]{16,}\b/g,
  /\bya29\.[A-Za-z0-9._-]{20,}\b/g,
  /\bsk-(?:proj-|live-|ant-|or-v1-)?[a-zA-Z0-9_-]{16,}\b/g,
  /\bxai-[a-zA-Z0-9_-]{16,}\b/g,
  /\bgsk_[a-zA-Z0-9_-]{20,}\b/g,
  /\bpplx-[a-zA-Z0-9_-]{20,}\b/g,
  /\bnvapi-[a-zA-Z0-9_-]{20,}\b/g,
  /\btvly-[a-zA-Z0-9_-]{16,}\b/g,
  /\bfw_[a-zA-Z0-9]{16,}\b/g,
  /\bsk_[a-zA-Z0-9_-]{20,}\b/g,
  /\bABSK[A-Za-z0-9+/]{20,}=*/g,
  /\b(?:ghp_[0-9a-zA-Z]{36}|github_pat_[0-9a-zA-Z_]{82})\b/g,
  /\b(?:A3T[A-Z0-9]|AKIA|AGPA|AIDA|AROA|AIPA|ANPA|ANVA|ASIA)[A-Z0-9]{16}\b/g,
  /\bxox[baprs]-[0-9a-zA-Z-]{10,}\b/g,
  /\bghp_[a-zA-Z0-9]{30,}\b/g,
  /\bgithub_pat_[a-zA-Z0-9_]{80,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[baprs]-[a-zA-Z0-9-]{20,}\b/g,
  /(?:x-provider-key|x-goog-api-key|\bapi-key|x-api-key|x-subscription-token|mcp-session-id):\s*[^\s,]+/gi,
  /"(?:x-provider-key|x-api-key|x-goog-api-key|apiKey|api_key|injectedApiKey|token|secret|password|authorization)"\s*:\s*"[^"]+"/gi,
  /(?:apiKey|api_key|injectedApiKey|token|secret|password|key)=([^&\s]+)/gi,
];

const PRIVATE_PAYLOAD_FIELDS = new Set([
  "prompt",
  "systeminstruction",
  "content",
  "messages",
  "input",
  "output",
  "body",
  "transcript",
  "question",
  "query",
  "search",
  "data",
  "filename",
]);

export function redactSecretsString(text: string): string {
  let result = text;
  for (const pattern of SECRET_PATTERNS) {
    result = result.replace(pattern, (match, ...args) => {
      const capturedGroups = args.slice(0, -2);
      const firstCapture = capturedGroups.find((g) => typeof g === "string" && g.length > 0);
      if (firstCapture) {
        return match.replace(firstCapture, "[REDACTED]");
      }
      return "[REDACTED]";
    });
  }
  return result;
}

export function redactSecretsObject<T>(obj: T): T {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === "string") return redactSecretsString(obj) as unknown as T;
  if (typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.map((item) => redactSecretsObject(item)) as unknown as T;

  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    const lowerKey = key.toLowerCase();
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      result[key] = redactSecretsObject(value);
    } else if (
      lowerKey.includes("key") ||
      lowerKey.includes("secret") ||
      lowerKey.includes("token") ||
      lowerKey.includes("password") ||
      lowerKey.includes("authorization") ||
      lowerKey.includes("credential") ||
      lowerKey.includes("auth") ||
      PRIVATE_PAYLOAD_FIELDS.has(lowerKey)
    ) {
      result[key] = "[REDACTED]";
    } else {
      result[key] = redactSecretsObject(value);
    }
  }
  return result as T;
}

const loggerOptions: LoggerOptions = {
  level: process.env["LOG_LEVEL"] || "info",
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      'req.headers["x-provider-key"]',
      'req.headers["x-api-key"]',
      'req.headers["authorization"]',
      'headers["x-provider-key"]',
      'headers["x-api-key"]',
      'headers["authorization"]',
      "apiKey",
      "*.apiKey",
      "*.*.apiKey",
      "*.*.*.apiKey",
      "injectedApiKey",
      "*.injectedApiKey",
      "*.*.injectedApiKey",
      "token",
      "*.token",
      "*.*.token",
      "secret",
      "*.secret",
      "*.*.secret",
      "authorization",
      "*.authorization",
      "*.*.authorization",
      "password",
      "*.password",
      "*.*.password",
    ],
    censor: "[REDACTED]",
  },
  serializers: {
    err: (err: unknown) => {
      if (err instanceof Error) {
        return {
          type: err.name,
          message: redactSecretsString(err.message),
          stack: err.stack ? redactSecretsString(err.stack) : undefined,
        };
      }
      return err;
    },
    error: (err: unknown) => {
      if (err instanceof Error) {
        return {
          type: err.name,
          message: redactSecretsString(err.message),
          stack: err.stack ? redactSecretsString(err.stack) : undefined,
        };
      }
      return err;
    },
  },
};

if (process.env["NODE_ENV"] === "development") {
  loggerOptions.transport = {
    target: "pino-pretty",
    options: {
      colorize: true,
      translateTime: "SYS:standard",
    },
  };
}

/** Build the application logger with an optional destination for serialization checks. */
export function createApplicationLogger(destination?: DestinationStream): Logger {
  if (!destination) return pino(loggerOptions);
  const options = { ...loggerOptions };
  delete options.transport;
  return pino(options, destination);
}

export const logger = createApplicationLogger();

/**
 * Appends a log line to the legacy /tmp/shoebox.log file for compatibility with /api/logs
 */
export function logEvent(message: string, meta?: Record<string, unknown>): void {
  const sanitizedMessage = redactSecretsString(message);
  const sanitizedMeta = meta ? redactSecretsObject(meta) : undefined;
  const metaStr = sanitizedMeta ? ` ${JSON.stringify(sanitizedMeta)}` : "";
  const line = `[${new Date().toISOString()}] ${sanitizedMessage}${metaStr}\n`;
  try {
    fs.appendFile(LOG_FILE, line, "utf8", () => {});
  } catch {
    // Ignore error writing to log file
  }
  logger.info({ meta: sanitizedMeta }, sanitizedMessage);
}

export { LOG_FILE };
