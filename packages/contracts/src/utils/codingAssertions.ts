export interface ParsedAssertionExample {
  fnName: string;
  args: Array<{ name?: string; value: string }>;
  expected: string;
}

export function parseCodingStarterSignature(sourceStarterCode: string): {
  name: string;
  params: string[];
} | null {
  const jsMatch = /\bfunction\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/.exec(sourceStarterCode);
  const pyMatch = /\bdef\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/.exec(sourceStarterCode);
  const raw = jsMatch ?? pyMatch;
  if (!raw) return null;
  const name = raw[1]!;
  const params = (raw[2] ?? "")
    .split(",")
    .map((part) =>
      part
        .trim()
        .replace(/:\s*[^=]+/, "")
        .replace(/=.*$/, "")
        .trim()
    )
    .filter(Boolean);
  return { name, params };
}

function splitTopLevelArgs(raw: string): string[] | null {
  const args: string[] = [];
  let depthParen = 0;
  let depthBracket = 0;
  let depthBrace = 0;
  let quote: string | null = null;
  let escaped = false;
  let start = 0;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (quote) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "(") depthParen += 1;
    else if (ch === ")") depthParen -= 1;
    else if (ch === "[") depthBracket += 1;
    else if (ch === "]") depthBracket -= 1;
    else if (ch === "{") depthBrace += 1;
    else if (ch === "}") depthBrace -= 1;
    else if (ch === "," && depthParen === 0 && depthBracket === 0 && depthBrace === 0) {
      args.push(raw.slice(start, i).trim());
      start = i + 1;
    }
    if (depthParen < 0 || depthBracket < 0 || depthBrace < 0) return null;
  }
  if (quote || depthParen !== 0 || depthBracket !== 0 || depthBrace !== 0) return null;
  const tail = raw.slice(start).trim();
  if (tail.length > 0 || args.length > 0) {
    if (tail.length === 0) return null;
    args.push(tail);
  }
  return args;
}

function findMatchingParen(src: string, openIndex: number): number {
  let depth = 0;
  let quote: string | null = null;
  let escaped = false;
  for (let i = openIndex; i < src.length; i += 1) {
    const ch = src[i]!;
    if (quote) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Parse a simple `assertEqual(fn(arg1, arg2), expected)` or `assertDeepEqual(...)` test
 * assertion into language-agnostic LeetCode `Input` / `Output` parts without executing code.
 */
export function parseAssertionExample(
  assertionCode: string | undefined,
  starterCode?: string
): ParsedAssertionExample | null {
  if (!assertionCode) return null;
  const trimmed = assertionCode.trim().replace(/;+\s*$/, "");
  const assertMatch = /^(assertEqual|assertDeepEqual)\s*\(/.exec(trimmed);
  if (!assertMatch) return null;
  const openIdx = trimmed.indexOf("(");
  const closeIdx = findMatchingParen(trimmed, openIdx);
  if (closeIdx !== trimmed.length - 1) return null;

  const topArgs = splitTopLevelArgs(trimmed.slice(openIdx + 1, closeIdx));
  if (!topArgs || topArgs.length !== 2) return null;

  const callExpr = topArgs[0]!.trim();
  const expected = topArgs[1]!.trim();
  const fnMatch = /^([A-Za-z_]\w*)\s*\(/.exec(callExpr);
  if (!fnMatch) return null;
  const callOpen = callExpr.indexOf("(");
  const callClose = findMatchingParen(callExpr, callOpen);
  if (callClose !== callExpr.length - 1) return null;

  const rawCallArgs = splitTopLevelArgs(callExpr.slice(callOpen + 1, callClose));
  if (!rawCallArgs) return null;

  const sig = starterCode ? parseCodingStarterSignature(starterCode) : null;
  const useParamNames = Boolean(sig && sig.params.length === rawCallArgs.length);
  return {
    fnName: fnMatch[1]!,
    args: rawCallArgs.map((value, idx) =>
      useParamNames && sig?.params[idx] ? { name: sig.params[idx]!, value } : { value }
    ),
    expected,
  };
}

function jsLiteralToPythonLiteral(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (s === "true") return "True";
  if (s === "false") return "False";
  if (s === "null") return "None";
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)) return s;

  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    const quote = s[0]!;
    let escaped = false;
    for (let i = 1; i < s.length - 1; i += 1) {
      const ch = s[i]!;
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        continue;
      }
      if (ch === quote) return null;
    }
    return escaped ? null : s;
  }

  if (s.startsWith("[") && s.endsWith("]")) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return "[]";
    const items = splitTopLevelArgs(inner);
    if (!items) return null;
    const mapped: string[] = [];
    for (const item of items) {
      const py = jsLiteralToPythonLiteral(item);
      if (py === null) return null;
      mapped.push(py);
    }
    return `[${mapped.join(", ")}]`;
  }

  if (s.startsWith("{") && s.endsWith("}")) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return "{}";
    const entries = splitTopLevelArgs(inner);
    if (!entries) return null;
    const mapped: string[] = [];
    for (const entry of entries) {
      const colonIdx = entry.indexOf(":");
      if (colonIdx === -1) return null;
      const rawKey = entry.slice(0, colonIdx).trim();
      const rawVal = entry.slice(colonIdx + 1).trim();
      const pyKey = /^[A-Za-z_]\w*$/.test(rawKey)
        ? JSON.stringify(rawKey)
        : jsLiteralToPythonLiteral(rawKey);
      const pyVal = jsLiteralToPythonLiteral(rawVal);
      if (pyKey === null || pyVal === null) return null;
      mapped.push(`${pyKey}: ${pyVal}`);
    }
    return `{${mapped.join(", ")}}`;
  }

  return null;
}

/**
 * Safely convert a pure JSON-literal JS `assertEqual(fn(...), expected)` case into a runnable
 * Python assertion for OS-sandboxed Python previews and grading. Returns `null` for non-JSON JS.
 */
export function transpileSimpleAssertionToPython(
  assertionCode: string | undefined,
  starterCode?: string
): string | null {
  const parsed = parseAssertionExample(assertionCode, starterCode);
  if (!parsed) return null;
  const pyArgs: string[] = [];
  for (const arg of parsed.args) {
    const py = jsLiteralToPythonLiteral(arg.value);
    if (py === null) return null;
    pyArgs.push(py);
  }
  const pyExpected = jsLiteralToPythonLiteral(parsed.expected);
  if (pyExpected === null) return null;
  return `assertEqual(${parsed.fnName}(${pyArgs.join(", ")}), ${pyExpected})`;
}

/** True only when every test case in a suite can be safely transpiled to Python assertions. */
export function canTranspileCasesToPython(
  testCases: ReadonlyArray<{
    assertionCode?: string | undefined;
    expectedOutput?: string | undefined;
  }>,
  starterCode?: string
): boolean {
  if (testCases.length === 0) return false;
  return testCases.every((tc) => {
    if (tc.assertionCode?.trim()) {
      return transpileSimpleAssertionToPython(tc.assertionCode, starterCode) !== null;
    }
    return tc.expectedOutput !== undefined;
  });
}
