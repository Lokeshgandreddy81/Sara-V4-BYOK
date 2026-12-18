import { classifyVisualFence, extractFencedBlocks } from "@charan-interiors/contracts";

/**
 * Deterministic, syntax-only repair of visual JSON fences, run before any model repair call.
 *
 * It fixes how a block is written, never what it says: no value is added, removed, or guessed.
 * Schema problems (missing fields, wrong types) are left for model repair. Nothing runs when
 * the provider stopped on a length limit or the stream was interrupted, because then a block
 * that looks complete may be missing data.
 */
export type PreRepairFix = "json_syntax" | "missing_json_closers" | "missing_closing_fence";

export interface PreRepairResult {
  content: string;
  fixes: PreRepairFix[];
}

const TRUNCATED_FINISH_RE = /^(?:max_tokens|length|stream_interrupted)$/i;
const LINE_DSL_TYPES = new Set(["a2ui", "openui"]);

type Significant = "none" | "open" | "comma" | "colon" | "value_end" | "other";

interface SanitizeResult {
  text: string;
  unterminatedString: boolean;
  openClosers: string[];
}

/**
 * String-aware pass that fixes common model JSON slips: raw newlines/tabs inside strings,
 * `//` and block comments, trailing commas, missing commas between values, typographic
 * quotes used as JSON quotes, `\'` escapes, and Python `True`/`False`/`None` literals.
 */
function sanitizeJsonSyntax(input: string): SanitizeResult {
  const out: string[] = [];
  const stack: string[] = [];
  let lastSig: Significant = "none";
  let lastSigIndex = -1;
  let inString = false;
  let closeQuotes = new Set<string>();
  let i = 0;

  const emitSig = (text: string, kind: Significant) => {
    out.push(text);
    lastSig = kind;
    lastSigIndex = out.length - 1;
  };
  const commaIfNeeded = () => {
    if (lastSig === "value_end") emitSig(",", "comma");
  };
  // Read through a function: closures update lastSig, so control-flow narrowing is wrong here.
  const lastIs = (kind: Significant) => lastSig === kind;
  const dropTrailingComma = () => {
    if (lastSig === "comma" && lastSigIndex >= 0) out[lastSigIndex] = "";
  };

  while (i < input.length) {
    const ch = input[i] ?? "";

    if (inString) {
      if (ch === "\\") {
        const next = input[i + 1] ?? "";
        out.push(next === "'" ? "'" : `\\${next}`);
        i += 2;
        continue;
      }
      if (closeQuotes.has(ch)) {
        emitSig('"', "value_end");
        inString = false;
        i += 1;
        continue;
      }
      if (ch === "\n") out.push("\\n");
      else if (ch === "\r") out.push("\\r");
      else if (ch === "\t") out.push("\\t");
      else if (ch.charCodeAt(0) < 0x20)
        out.push(`\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`);
      else out.push(ch);
      i += 1;
      continue;
    }

    if (/\s/.test(ch)) {
      out.push(ch);
      i += 1;
      continue;
    }
    if (ch === "/" && input[i + 1] === "/") {
      while (i < input.length && input[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && input[i + 1] === "*") {
      const end = input.indexOf("*/", i + 2);
      i = end === -1 ? input.length : end + 2;
      continue;
    }
    if (ch === '"' || ch === "“" || ch === "”") {
      commaIfNeeded();
      out.push('"');
      lastSig = "other";
      inString = true;
      closeQuotes = ch === '"' ? new Set(['"']) : new Set(["”", '"']);
      i += 1;
      continue;
    }
    if (ch === "{" || ch === "[") {
      commaIfNeeded();
      stack.push(ch === "{" ? "}" : "]");
      emitSig(ch, "open");
      i += 1;
      continue;
    }
    if (ch === "}" || ch === "]") {
      dropTrailingComma();
      if (stack[stack.length - 1] === ch) stack.pop();
      emitSig(ch, "value_end");
      i += 1;
      continue;
    }
    if (ch === ",") {
      if (lastIs("comma")) {
        i += 1;
        continue;
      }
      emitSig(ch, "comma");
      i += 1;
      continue;
    }
    if (ch === ":") {
      emitSig(ch, "colon");
      i += 1;
      continue;
    }
    const word = /^[A-Za-z0-9_.+-]+/.exec(input.slice(i))?.[0];
    if (word) {
      commaIfNeeded();
      const literal =
        word === "True" ? "true" : word === "False" ? "false" : word === "None" ? "null" : word;
      emitSig(literal, "value_end");
      i += word.length;
      continue;
    }
    emitSig(ch, "other");
    i += 1;
  }

  if (!inString) dropTrailingComma();
  return { text: out.join(""), unterminatedString: inString, openClosers: stack };
}

function parses(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** Returns repaired JSON text and the fixes used, or null when syntax repair is not enough. */
export function repairJsonText(
  raw: string,
  options: { allowClosers: boolean }
): { text: string; fixes: PreRepairFix[] } | null {
  if (parses(raw)) return { text: raw, fixes: [] };
  const sanitized = sanitizeJsonSyntax(raw);
  const text = sanitized.text.trim();
  if (parses(text)) return { text, fixes: ["json_syntax"] };
  if (!options.allowClosers || sanitized.unterminatedString || !sanitized.openClosers.length) {
    return null;
  }
  const closed = `${text}${[...sanitized.openClosers].reverse().join("")}`;
  if (!parses(closed)) return null;
  return {
    text: closed,
    fixes: text === raw.trim() ? ["missing_json_closers"] : ["json_syntax", "missing_json_closers"],
  };
}

/** Index just past the first complete top-level JSON object/array in text, or -1. */
function balancedJsonEnd(text: string): number {
  const start = text.search(/\S/);
  if (start === -1 || (text[start] !== "{" && text[start] !== "[")) return -1;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i += 1;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") depth += 1;
    else if (ch === "}" || ch === "]") {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

function isJsonVisualCandidate(language: string, body: string): boolean {
  const classified = classifyVisualFence(language, body, true);
  return (
    classified.kind === "intelligent-ui" &&
    classified.payload === null &&
    !LINE_DSL_TYPES.has(classified.fenceType ?? "")
  );
}

export function preRepairVisualContent(
  content: string,
  options?: { finishReason?: string | undefined }
): PreRepairResult {
  if (options?.finishReason && TRUNCATED_FINISH_RE.test(options.finishReason)) {
    return { content, fixes: [] };
  }
  const normalized = content.replace(/\r\n?/g, "\n");
  const fixes = new Set<PreRepairFix>();
  let result = normalized;

  // Rewrite from the end so earlier fence offsets stay valid.
  for (const fence of extractFencedBlocks(normalized).reverse()) {
    if (!isJsonVisualCandidate(fence.language, fence.body)) continue;
    const opener = fence.rawFence.split("\n", 1)[0] ?? "";
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(opener)?.[1] ?? "```";
    const trailingNewline = fence.rawFence.endsWith("\n") ? "\n" : "";

    let replacement: string | null = null;
    if (fence.isClosed) {
      const repaired = repairJsonText(fence.body, { allowClosers: true });
      if (repaired && repaired.fixes.length) {
        repaired.fixes.forEach((fix) => fixes.add(fix));
        replacement = `${opener}\n${repaired.text}\n${marker}${trailingNewline}`;
      }
    } else {
      // The model finished normally but never closed the fence. Close it after the first
      // complete JSON value and keep whatever prose followed as ordinary text.
      const end = balancedJsonEnd(fence.body);
      if (end === -1) continue;
      const repaired = repairJsonText(fence.body.slice(0, end), { allowClosers: false });
      if (!repaired) continue;
      repaired.fixes.forEach((fix) => fixes.add(fix));
      fixes.add("missing_closing_fence");
      const rest = fence.body.slice(end).trim();
      replacement = `${opener}\n${repaired.text}\n${marker}\n${rest ? `\n${rest}\n` : ""}`;
    }
    if (replacement !== null) {
      result = result.slice(0, fence.startIndex) + replacement + result.slice(fence.endIndex);
    }
  }

  return { content: result, fixes: [...fixes] };
}
