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

function buildParsedFromCall(
  fnName: string,
  rawArgsSlice: string,
  expected: string,
  starterCode?: string
): ParsedAssertionExample | null {
  const rawCallArgs = splitTopLevelArgs(rawArgsSlice);
  if (!rawCallArgs) return null;
  const sig = starterCode ? parseCodingStarterSignature(starterCode) : null;
  const useParamNames = Boolean(sig && sig.params.length === rawCallArgs.length);
  return {
    fnName,
    args: rawCallArgs.map((value, idx) =>
      useParamNames && sig?.params[idx] ? { name: sig.params[idx]!, value } : { value }
    ),
    expected: expected.trim(),
  };
}

/**
 * Parse a simple `assertEqual(fn(arg1, arg2), expected)` or `assertDeepEqual(...)` test
 * assertion — plus common multi-line `const res = fn(...); ... assertDeepEqual(...)` /
 * `assert(..., "Expected ...")` harness shapes — into language-agnostic LeetCode
 * `Input` / `Output` parts without executing code.
 */
export function parseAssertionExample(
  assertionCode: string | undefined,
  starterCode?: string
): ParsedAssertionExample | null {
  if (!assertionCode) return null;
  const trimmed = assertionCode.trim().replace(/;+\s*$/, "");

  // Shape 1: single-line assertEqual(fn(...), expected) / assertDeepEqual(fn(...), expected)
  const assertMatch = /^(assertEqual|assertDeepEqual)\s*\(/.exec(trimmed);
  if (assertMatch) {
    const openIdx = trimmed.indexOf("(");
    const closeIdx = findMatchingParen(trimmed, openIdx);
    if (closeIdx === trimmed.length - 1) {
      const topArgs = splitTopLevelArgs(trimmed.slice(openIdx + 1, closeIdx));
      if (topArgs && topArgs.length === 2) {
        const callExpr = topArgs[0]!.trim();
        const expected = topArgs[1]!.trim();
        const fnMatch = /^([A-Za-z_]\w*)\s*\(/.exec(callExpr);
        if (fnMatch) {
          const callOpen = callExpr.indexOf("(");
          const callClose = findMatchingParen(callExpr, callOpen);
          if (callClose === callExpr.length - 1) {
            return buildParsedFromCall(
              fnMatch[1]!,
              callExpr.slice(callOpen + 1, callClose),
              expected,
              starterCode
            );
          }
        }
      }
    }
  }

  // Shape 2: multi-line `const res = fn(args...); ... assertDeepEqual(..., expected[.map(...)]);`
  // or `const result = fn(args...); assert(..., "Expected <val>");`
  const assignMatch = /\b(?:const|let|var)\s+[A-Za-z_]\w*\s*=\s*([A-Za-z_]\w*)\s*\(/.exec(trimmed);
  if (assignMatch && assignMatch.index !== undefined) {
    const fnName = assignMatch[1]!;
    const callOpen = trimmed.indexOf("(", assignMatch.index + assignMatch[0].length - 1);
    const callClose = findMatchingParen(trimmed, callOpen);
    if (callClose > callOpen) {
      const rawArgsSlice = trimmed.slice(callOpen + 1, callClose);
      const rest = trimmed.slice(callClose + 1);

      const deepAssertIdx = rest.search(/\b(assertEqual|assertDeepEqual)\s*\(/);
      if (deepAssertIdx !== -1) {
        const dOpen = rest.indexOf("(", deepAssertIdx);
        const dClose = findMatchingParen(rest, dOpen);
        if (dClose > dOpen) {
          const dArgs = splitTopLevelArgs(rest.slice(dOpen + 1, dClose));
          if (dArgs && dArgs.length === 2) {
            const rawExpected = dArgs[1]!.trim();
            // Strip trailing normalizers like `.map(...).sort(...)` from expected array literal.
            let cleanExpected = rawExpected;
            if (rawExpected.startsWith("[")) {
              let depth = 0;
              let quote: string | null = null;
              let escaped = false;
              for (let i = 0; i < rawExpected.length; i += 1) {
                const ch = rawExpected[i]!;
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
                if (ch === "[") depth += 1;
                else if (ch === "]") {
                  depth -= 1;
                  if (depth === 0) {
                    cleanExpected = rawExpected.slice(0, i + 1);
                    break;
                  }
                }
              }
            }
            return buildParsedFromCall(fnName, rawArgsSlice, cleanExpected, starterCode);
          }
        }
      }

      const expectedMsgMatch = /["'`]Expected\s+([^"'`]+)["'`]/i.exec(rest);
      if (expectedMsgMatch?.[1]) {
        return buildParsedFromCall(fnName, rawArgsSlice, expectedMsgMatch[1], starterCode);
      }
    }
  }

  return null;
}

const MAX_JSON_LITERAL_DEPTH = 32;

function jsLiteralToPythonLiteral(raw: string, depth = 0): string | null {
  if (depth > MAX_JSON_LITERAL_DEPTH) return null;
  const s = raw.trim();
  if (!s) return null;
  if (s === "true") return "True";
  if (s === "false") return "False";
  if (s === "null") return "None";
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)) return s;

  if (
    s.length >= 2 &&
    ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))
  ) {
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
      const py = jsLiteralToPythonLiteral(item, depth + 1);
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
        : jsLiteralToPythonLiteral(rawKey, depth + 1);
      const pyVal = jsLiteralToPythonLiteral(rawVal, depth + 1);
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

export function normalizeSolutionLanguageKey(language: string): string {
  const key = language.trim().toLowerCase();
  if (key === "py" || key === "python" || key === "python3") return "python";
  if (key === "cpp" || key === "c++" || key === "cc" || key === "cxx") return "cpp";
  if (key === "c") return "c";
  if (key === "java") return "java";
  if (key === "js" || key === "javascript" || key === "node" || key === "mjs" || key === "cjs") {
    return "javascript";
  }
  if (key === "ts" || key === "typescript") return "typescript";
  if (key === "html" || key === "htm") return "html";
  if (key === "css") return "css";
  return key;
}

export interface ParsedCodingSolutions {
  /** Explanation Markdown with fenced code blocks removed when per-language code blocks are shown. */
  explanationMarkdown: string;
  /** Map of normalized language id -> clean code snippet (no outer markdown fences). */
  codeByLanguage: Record<string, string>;
}

const FENCED_CODE_BLOCK_RE = /```([A-Za-z0-9_+#.-]*)\s*\n([\s\S]*?)\n?```/g;

function stripOuterFence(raw: string): string {
  const trimmed = raw.trim();
  const singleFence = /^```[A-Za-z0-9_+#.-]*\s*\n([\s\S]*?)\n?```$/.exec(trimmed);
  return singleFence ? (singleFence[1] ?? "").trimEnd() : trimmed;
}

/**
 * Combines explicit `referenceSolutions` map + any fenced language blocks inside `referenceSolution`
 * into a clean per-language code map plus prose explanation for LeetCode-style Solution tabs.
 */
const FORBIDDEN_SOLUTION_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isSolutionHeadingLine(line: string): boolean {
  const hashMatch = /^#{1,6}[ \t]+/.exec(line);
  if (!hashMatch) return false;
  const title = line.slice(hashMatch[0].length).trimEnd();
  return title.length <= 60 && /^[A-Za-z0-9+# \t]+Solution:?$/.test(title);
}

export function parseCodingReferenceSolutions(
  referenceSolution?: string,
  referenceSolutions?: Readonly<Record<string, string>>,
  fallbackLanguage = "javascript"
): ParsedCodingSolutions {
  const codeByLanguage: Record<string, string> = Object.create(null) as Record<string, string>;
  const rawMarkdown = (referenceSolution ?? "").replace(/\r\n?/g, "\n");
  const normalizedFallback = normalizeSolutionLanguageKey(fallbackLanguage) || "javascript";
  const safeFallback = FORBIDDEN_SOLUTION_KEYS.has(normalizedFallback)
    ? "javascript"
    : normalizedFallback;

  let explanationMarkdown = rawMarkdown;
  if (rawMarkdown.trim()) {
    explanationMarkdown = rawMarkdown
      .replace(FENCED_CODE_BLOCK_RE, (_full, rawLang: string, body: string) => {
        const candidateLang = normalizeSolutionLanguageKey(rawLang) || safeFallback;
        const lang = FORBIDDEN_SOLUTION_KEYS.has(candidateLang) ? safeFallback : candidateLang;
        const cleanBody = body.trimEnd();
        if (cleanBody && !Object.hasOwn(codeByLanguage, lang)) {
          codeByLanguage[lang] = cleanBody;
        }
        return "";
      })
      .split("\n")
      .filter((line) => !isSolutionHeadingLine(line))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  if (referenceSolutions) {
    for (const [rawLang, rawCode] of Object.entries(referenceSolutions)) {
      const lang = normalizeSolutionLanguageKey(rawLang);
      const cleanCode = stripOuterFence(rawCode);
      if (lang && !FORBIDDEN_SOLUTION_KEYS.has(lang) && cleanCode) {
        codeByLanguage[lang] = cleanCode;
      }
    }
  }

  if (Object.keys(codeByLanguage).length === 0 && rawMarkdown.trim() && !/```/.test(rawMarkdown)) {
    codeByLanguage[safeFallback] = rawMarkdown.trim();
    explanationMarkdown = "";
  }

  return { explanationMarkdown, codeByLanguage };
}
