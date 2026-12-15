export type PromptDiffSegmentKind = "same" | "added" | "removed";

export interface PromptDiffSegment {
  kind: PromptDiffSegmentKind;
  text: string;
}

const MAX_DP_TOKENS = 400;
const MAX_DP_CELLS = 40_000;

/**
 * Tokenizes a prompt into words, punctuation runs, and whitespace runs so
 * word-level diffs preserve newlines and spacing cleanly.
 */
function tokenizePrompt(text: string): string[] {
  if (!text) return [];
  return text.match(/\s+|[\p{L}\p{N}_'-]+|[^\s\p{L}\p{N}_'-]+/gu) ?? [text];
}

function coalesceSegments(segments: PromptDiffSegment[]): PromptDiffSegment[] {
  const merged: PromptDiffSegment[] = [];
  for (const segment of segments) {
    if (!segment.text) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.kind === segment.kind) {
      prev.text += segment.text;
    } else {
      merged.push({ kind: segment.kind, text: segment.text });
    }
  }
  return merged;
}

function computePrefixSuffixFallback(
  originalTokens: readonly string[],
  upgradedTokens: readonly string[]
): PromptDiffSegment[] {
  let prefix = 0;
  const minLen = Math.min(originalTokens.length, upgradedTokens.length);
  while (prefix < minLen && originalTokens[prefix] === upgradedTokens[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  const maxSuffix = minLen - prefix;
  while (
    suffix < maxSuffix &&
    originalTokens[originalTokens.length - 1 - suffix] ===
      upgradedTokens[upgradedTokens.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const segments: PromptDiffSegment[] = [];
  if (prefix > 0) {
    segments.push({ kind: "same", text: originalTokens.slice(0, prefix).join("") });
  }
  const removedSlice = originalTokens.slice(prefix, originalTokens.length - suffix);
  if (removedSlice.length > 0) {
    segments.push({ kind: "removed", text: removedSlice.join("") });
  }
  const addedSlice = upgradedTokens.slice(prefix, upgradedTokens.length - suffix);
  if (addedSlice.length > 0) {
    segments.push({ kind: "added", text: addedSlice.join("") });
  }
  if (suffix > 0) {
    segments.push({
      kind: "same",
      text: originalTokens.slice(originalTokens.length - suffix).join(""),
    });
  }
  return coalesceSegments(segments);
}

/**
 * Computes a deterministic word-level diff between `original` and `upgraded`.
 * Falls back to a linear prefix/suffix hunk diff on very large prompts to keep UI rendering instant.
 */
export function computePromptDiff(original: string, upgraded: string): PromptDiffSegment[] {
  if (original === upgraded) {
    return original ? [{ kind: "same", text: original }] : [];
  }
  if (!original) {
    return upgraded ? [{ kind: "added", text: upgraded }] : [];
  }
  if (!upgraded) {
    return [{ kind: "removed", text: original }];
  }

  const a = tokenizePrompt(original);
  const b = tokenizePrompt(upgraded);

  if (a.length > MAX_DP_TOKENS || b.length > MAX_DP_TOKENS || a.length * b.length > MAX_DP_CELLS) {
    return computePrefixSuffixFallback(a, b);
  }

  const m = a.length;
  const n = b.length;
  const stride = n + 1;
  const dp = new Uint16Array((m + 1) * stride);

  for (let i = m - 1; i >= 0; i -= 1) {
    const rowOffset = i * stride;
    const nextRowOffset = (i + 1) * stride;
    const tokenA = a[i];
    for (let j = n - 1; j >= 0; j -= 1) {
      if (tokenA === b[j]) {
        dp[rowOffset + j] = (dp[nextRowOffset + j + 1] ?? 0) + 1;
      } else {
        const down = dp[nextRowOffset + j] ?? 0;
        const right = dp[rowOffset + j + 1] ?? 0;
        dp[rowOffset + j] = down >= right ? down : right;
      }
    }
  }

  const raw: PromptDiffSegment[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      raw.push({ kind: "same", text: a[i]! });
      i += 1;
      j += 1;
    } else if ((dp[(i + 1) * stride + j] ?? 0) >= (dp[i * stride + (j + 1)] ?? 0)) {
      raw.push({ kind: "removed", text: a[i]! });
      i += 1;
    } else {
      raw.push({ kind: "added", text: b[j]! });
      j += 1;
    }
  }
  while (i < m) {
    raw.push({ kind: "removed", text: a[i]! });
    i += 1;
  }
  while (j < n) {
    raw.push({ kind: "added", text: b[j]! });
    j += 1;
  }

  return coalesceSegments(raw);
}

export function hasPromptDiffChanges(segments: readonly PromptDiffSegment[]): boolean {
  return segments.some((segment) => segment.kind !== "same");
}
