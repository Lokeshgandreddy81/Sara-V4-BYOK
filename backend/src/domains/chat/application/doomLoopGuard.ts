import { createHash } from "node:crypto";

export interface DoomLoopGuardOptions {
  maxIdenticalCalls?: number | undefined;
  maxConsecutiveErrors?: number | undefined;
}

export interface DoomLoopCheckResult {
  blocked: boolean;
  reason?: string;
}

export interface DoomLoopSignatureStats {
  count: number;
  consecutiveErrors: number;
}

export interface DoomLoopConsecutiveStreak {
  signature: string | null;
  count: number;
}

export interface DoomLoopGuard {
  checkBeforeExecute: (toolName: string, input: Record<string, unknown>) => DoomLoopCheckResult;
  recordResult: (toolName: string, input: Record<string, unknown>, isError: boolean) => void;
  getStats: (toolName: string, input: Record<string, unknown>) => DoomLoopSignatureStats;
  getConsecutiveStreak: () => DoomLoopConsecutiveStreak;
  reset: () => void;
}

/** After one of these the same call can have another result, such as tests after a fix. */
const CHANGES_FILES: ReadonlySet<string> = new Set(["Write", "Edit", "ApplyPatch"]);
/** Asked again and again on purpose, to see how something is getting on. */
const FOLLOWS_WORK: ReadonlySet<string> = new Set(["BashSession"]);

const DEFAULT_MAX_IDENTICAL_CALLS = 3;
const DEFAULT_MAX_CONSECUTIVE_ERRORS = 2;

function canonicalizeValue(value: unknown, seen: WeakSet<object>): string {
  if (value === null) return "null";

  const valueType = typeof value;
  if (valueType === "boolean") return value ? "true" : "false";
  if (valueType === "number") {
    const num = value as number;
    if (Object.is(num, -0)) return "0";
    return Number.isFinite(num) ? JSON.stringify(num) : JSON.stringify(String(num));
  }
  if (valueType === "bigint") {
    return JSON.stringify((value as bigint).toString());
  }
  if (valueType === "string") {
    return JSON.stringify(value);
  }
  if (valueType === "undefined" || valueType === "function" || valueType === "symbol") {
    return "null";
  }

  const obj = value as object;
  if (seen.has(obj)) {
    return '"[Circular]"';
  }

  if (obj instanceof Date) {
    return Number.isNaN(obj.getTime()) ? '"Invalid Date"' : JSON.stringify(obj.toISOString());
  }
  if (obj instanceof RegExp) {
    return JSON.stringify(obj.toString());
  }

  seen.add(obj);
  try {
    if (Array.isArray(obj)) {
      const items = obj.map((item) => canonicalizeValue(item, seen));
      return `[${items.join(",")}]`;
    }

    if (obj instanceof Set) {
      const entries = Array.from(obj.values(), (item) => canonicalizeValue(item, seen)).sort();
      return `{"$set":[${entries.join(",")}]}`;
    }

    if (obj instanceof Map) {
      const entries = Array.from(
        obj.entries(),
        ([k, v]) => [canonicalizeValue(k, seen), canonicalizeValue(v, seen)] as const
      ).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      return `{"$map":[${entries.map(([k, v]) => `[${k},${v}]`).join(",")}]}`;
    }

    const record = obj as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => {
        const prop = record[key];
        return prop !== undefined && typeof prop !== "function" && typeof prop !== "symbol";
      })
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    const parts = keys.map(
      (key) => `${JSON.stringify(key)}:${canonicalizeValue(record[key], seen)}`
    );
    return `{${parts.join(",")}}`;
  } finally {
    seen.delete(obj);
  }
}

/**
 * Produces a deterministic canonical string representation of `(toolName, input)`
 * with recursively sorted object keys.
 */
export function canonicalizeToolCall(
  toolName: string,
  input: Record<string, unknown> = {}
): string {
  const safeInput = input && typeof input === "object" ? input : {};
  return `${toolName}:${canonicalizeValue(safeInput, new WeakSet<object>())}`;
}

/**
 * Computes a deterministic SHA-256 hex signature for `(toolName, input)`.
 * Equivalent inputs such as `{ a: 1, b: 2 }` and `{ b: 2, a: 1 }` yield the same digest.
 */
export function computeToolCallSignature(
  toolName: string,
  input: Record<string, unknown> = {}
): string {
  return createHash("sha256").update(canonicalizeToolCall(toolName, input)).digest("hex");
}

function resolveThreshold(raw: number | undefined, fallback: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback;
  return Math.max(1, Math.floor(raw));
}

/**
 * Guards an agent tool loop against repeating identical calls or consecutive failing calls.
 */
export function createDoomLoopGuard(options?: DoomLoopGuardOptions): DoomLoopGuard {
  const maxIdenticalCalls = resolveThreshold(
    options?.maxIdenticalCalls,
    DEFAULT_MAX_IDENTICAL_CALLS
  );
  const maxConsecutiveErrors = resolveThreshold(
    options?.maxConsecutiveErrors,
    DEFAULT_MAX_CONSECUTIVE_ERRORS
  );

  const statsBySignature = new Map<string, DoomLoopSignatureStats>();
  const changeSignatures = new Set<string>();
  let lastSignature: string | null = null;
  let consecutiveStreak = 0;

  return {
    checkBeforeExecute(toolName: string, input: Record<string, unknown>): DoomLoopCheckResult {
      const signature = computeToolCallSignature(toolName, input);
      const stats = statsBySignature.get(signature);
      if (!stats) {
        return { blocked: false };
      }

      if (stats.consecutiveErrors >= maxConsecutiveErrors) {
        return {
          blocked: true,
          reason:
            `Blocked repeated failing call to "${toolName}": it failed ${stats.consecutiveErrors} consecutive time(s) with identical arguments (limit: ${maxConsecutiveErrors}). ` +
            "Inspect the tool arguments and previous error output before retrying, or try a different tool or approach.",
        };
      }

      if (FOLLOWS_WORK.has(toolName)) return { blocked: false };

      const activeStreak = lastSignature === signature ? consecutiveStreak : 0;
      if (stats.count >= maxIdenticalCalls || activeStreak >= maxIdenticalCalls) {
        const streakNote = activeStreak > 1 ? ` (${activeStreak} consecutive)` : "";
        return {
          blocked: true,
          reason:
            `Blocked repetitive call to "${toolName}": identical arguments were already executed ${stats.count} time(s)${streakNote} (limit: ${maxIdenticalCalls}). ` +
            "Inspect the arguments and prior tool output rather than repeating the call, or try another approach.",
        };
      }

      return { blocked: false };
    },

    recordResult(toolName: string, input: Record<string, unknown>, isError: boolean): void {
      const signature = computeToolCallSignature(toolName, input);
      if (CHANGES_FILES.has(toolName) && !isError) {
        // Changes that are made again and again still count.
        for (const other of statsBySignature.keys()) {
          if (!changeSignatures.has(other)) statsBySignature.delete(other);
        }
        changeSignatures.add(signature);
      }
      const existing = statsBySignature.get(signature);
      if (existing) {
        existing.count += 1;
        existing.consecutiveErrors = isError ? existing.consecutiveErrors + 1 : 0;
      } else {
        statsBySignature.set(signature, {
          count: 1,
          consecutiveErrors: isError ? 1 : 0,
        });
      }

      if (lastSignature === signature) {
        consecutiveStreak += 1;
      } else {
        lastSignature = signature;
        consecutiveStreak = 1;
      }
    },

    getStats(toolName: string, input: Record<string, unknown>): DoomLoopSignatureStats {
      const signature = computeToolCallSignature(toolName, input);
      const existing = statsBySignature.get(signature);
      return existing ? { ...existing } : { count: 0, consecutiveErrors: 0 };
    },

    getConsecutiveStreak(): DoomLoopConsecutiveStreak {
      return { signature: lastSignature, count: consecutiveStreak };
    },

    reset(): void {
      statsBySignature.clear();
      changeSignatures.clear();
      lastSignature = null;
      consecutiveStreak = 0;
    },
  };
}
