import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { isProductionRuntime } from "./startupCheck.js";

export const PLACEHOLDER_API_KEYS: ReadonlySet<string> = new Set([
  "",
  "MY_GEMINI_API_KEY",
  "PLACEHOLDER_API_KEY",
  "YOUR_GEMINI_API_KEY",
  "YOUR_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_PUBLISHABLE_KEY",
  "YOUR_API_KEY",
  "TODO",
  "undefined",
  "null",
]);

export const MODEL_ID = "gemini-3.8-flash";
export function isValidApiKey(val: unknown): val is string {
  if (typeof val !== "string") return false;
  const trimmed = val.trim();
  if (trimmed.length === 0 || trimmed.length > 4096 || PLACEHOLDER_API_KEYS.has(trimmed)) {
    return false;
  }
  // Enforce visible ASCII characters only (no spaces, newlines, tabs, or control characters)
  return /^[\x21-\x7E]+$/.test(trimmed);
}

export function sanitizeApiKey(val: unknown): string | undefined {
  if (typeof val !== "string") return undefined;
  const trimmed = val.trim();
  if (trimmed.length === 0 || trimmed.length > 4096) return undefined;
  if (!/^[\x21-\x7E]+$/.test(trimmed)) return undefined;
  if (PLACEHOLDER_API_KEYS.has(trimmed)) return undefined;
  return trimmed;
}

export class InvalidBaseUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidBaseUrlError";
  }
}

export function normalizeBaseUrl(rawUrl: string, allowLocalHttpForTests = false): string {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) {
    throw new InvalidBaseUrlError("Provider base URL cannot be empty.");
  }
  if (trimmed.length > 2048 || !/^[\x20-\x7E]+$/.test(trimmed)) {
    throw new InvalidBaseUrlError("Provider base URL must be a valid URL.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new InvalidBaseUrlError("Provider base URL must be a valid URL.");
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
  const allowLoopbackHttp = allowLocalHttpForTests && process.env["NODE_ENV"] !== "production";
  const isLoopback =
    parsed.hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
  if (
    parsed.protocol !== "https:" &&
    !(allowLoopbackHttp && parsed.protocol === "http:" && isLoopback)
  ) {
    throw new InvalidBaseUrlError("Provider URL must use HTTPS.");
  }
  if (parsed.username || parsed.password) {
    throw new InvalidBaseUrlError("Provider URL must not contain credentials.");
  }
  if (!parsed.hostname || parsed.hostname.trim() === "") {
    throw new InvalidBaseUrlError("Provider URL must specify a valid hostname.");
  }
  return trimmed.replace(/\/+$/, "");
}

export function sanitizeBaseUrl(val: unknown): string | undefined {
  if (typeof val !== "string") return undefined;
  const trimmed = val.trim();
  if (trimmed.length === 0 || trimmed.length > 2048) return undefined;
  // Disallow newlines, carriage returns, or control characters by requiring printable characters
  if (!/^[\x20-\x7E]+$/.test(trimmed)) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    return trimmed;
  } catch {
    return undefined;
  }
}

/**
 * Local-development convenience config. Production runtimes read real environment variables
 * only, and no shared, world-writable location (such as /tmp) is ever consulted.
 */
export function readDevEnvJson(): Record<string, unknown> {
  if (isProductionRuntime()) return {};
  const candidates = [
    path.join(process.cwd(), ".dev.env.json"),
    path.join(process.cwd(), "..", ".dev.env.json"),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, "utf8");
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          return parsed as Record<string, unknown>;
        }
      }
    } catch {
      // ignore unreadable or malformed .dev.env.json
    }
  }
  return {};
}

export function resolveSupabaseConfig(): {
  url: string | null;
  publishableKey: string | null;
} {
  const devEnv = readDevEnvJson();
  const configuredUrl = process.env["SUPABASE_URL"] || devEnv["SUPABASE_URL"];
  const configuredPublishableKey =
    process.env["SUPABASE_PUBLISHABLE_KEY"] ||
    process.env["SUPABASE_ANON_KEY"] ||
    devEnv["SUPABASE_PUBLISHABLE_KEY"] ||
    devEnv["SUPABASE_ANON_KEY"];
  const url = typeof configuredUrl === "string" ? configuredUrl.trim() : "";
  const publishableKey =
    typeof configuredPublishableKey === "string" ? configuredPublishableKey.trim() : "";
  const validUrl = (() => {
    try {
      const parsed = new URL(url);
      const loopbackHost = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
      return (
        (parsed.protocol === "https:" || (parsed.protocol === "http:" && loopbackHost)) &&
        url.length <= 2048
      );
    } catch {
      return false;
    }
  })();

  return {
    url: validUrl ? url.replace(/\/+$/, "") : null,
    publishableKey: isValidApiKey(publishableKey) ? publishableKey : null,
  };
}

export const envConfig = {
  PORT: Number(process.env["PORT"]) || 3000,
  NODE_ENV: process.env["NODE_ENV"] || "development",
  LOG_LEVEL: process.env["LOG_LEVEL"] || "info",
};
