export interface CodingCompletionItem {
  label: string;
  type: "keyword" | "function" | "class" | "property" | "variable" | "snippet";
  detail?: string;
  /** CodeMirror snippet template (supports `${}` cursor markers) or literal text. */
  apply?: string;
  boost?: number;
}

const PYTHON_ITEMS: readonly CodingCompletionItem[] = [
  // Keywords
  ...[
    "def",
    "class",
    "return",
    "for",
    "while",
    "if",
    "elif",
    "else",
    "break",
    "continue",
    "pass",
    "import",
    "from",
    "as",
    "with",
    "try",
    "except",
    "finally",
    "raise",
    "lambda",
    "yield",
    "and",
    "or",
    "not",
    "in",
    "is",
    "None",
    "True",
    "False",
    "nonlocal",
    "global",
    "assert",
    "del",
  ].map((label): CodingCompletionItem => ({ label, type: "keyword" })),
  // Builtins
  ...[
    "len",
    "range",
    "enumerate",
    "zip",
    "sorted",
    "reversed",
    "min",
    "max",
    "sum",
    "abs",
    "int",
    "float",
    "str",
    "list",
    "dict",
    "set",
    "tuple",
    "bool",
    "map",
    "filter",
    "any",
    "all",
    "isinstance",
    "print",
    "ord",
    "chr",
    "divmod",
    "pow",
    "round",
    "bin",
    "hex",
    "hash",
    "id",
    "input",
  ].map((label): CodingCompletionItem => ({ label, type: "function", detail: "builtin" })),
  // Common DSA collections & stdlib
  { label: "defaultdict", type: "class", detail: "collections" },
  { label: "Counter", type: "class", detail: "collections" },
  { label: "deque", type: "class", detail: "collections" },
  { label: "heappush", type: "function", detail: "heapq" },
  { label: "heappop", type: "function", detail: "heapq" },
  { label: "heapify", type: "function", detail: "heapq" },
  { label: "bisect_left", type: "function", detail: "bisect" },
  { label: "bisect_right", type: "function", detail: "bisect" },
  { label: "lru_cache", type: "function", detail: "functools" },
  { label: "cache", type: "function", detail: "functools" },
  { label: "inf", type: "variable", detail: "math.inf" },
  { label: "math", type: "variable", detail: "module" },
  // Common methods
  ...[
    "append",
    "extend",
    "pop",
    "popleft",
    "appendleft",
    "add",
    "remove",
    "discard",
    "get",
    "items",
    "keys",
    "values",
    "setdefault",
    "update",
    "split",
    "join",
    "strip",
    "lstrip",
    "rstrip",
    "lower",
    "upper",
    "replace",
    "find",
    "index",
    "count",
    "sort",
    "reverse",
    "copy",
    "clear",
    "startswith",
    "endswith",
    "isdigit",
    "isalpha",
    "isalnum",
  ].map((label): CodingCompletionItem => ({ label, type: "property", detail: "method" })),
  // Snippets
  {
    label: "def fn",
    type: "snippet",
    detail: "function block",
    apply: "def ${name}(${params}):\n    ${}",
    boost: 2,
  },
  {
    label: "for range",
    type: "snippet",
    detail: "for i in range(n)",
    apply: "for ${i} in range(${n}):\n    ${}",
    boost: 2,
  },
  {
    label: "for enumerate",
    type: "snippet",
    detail: "for i, val in enumerate(...)",
    apply: "for ${i}, ${val} in enumerate(${iterable}):\n    ${}",
    boost: 2,
  },
  {
    label: "if __main__",
    type: "snippet",
    detail: "main guard",
    apply: 'if __name__ == "__main__":\n    ${}',
    boost: 1,
  },
];

const JS_COMMON_ITEMS: readonly CodingCompletionItem[] = [
  ...[
    "function",
    "const",
    "let",
    "var",
    "return",
    "for",
    "while",
    "do",
    "if",
    "else",
    "switch",
    "case",
    "default",
    "break",
    "continue",
    "new",
    "class",
    "extends",
    "constructor",
    "this",
    "super",
    "async",
    "await",
    "try",
    "catch",
    "finally",
    "throw",
    "typeof",
    "instanceof",
    "in",
    "of",
    "true",
    "false",
    "null",
    "undefined",
  ].map((label): CodingCompletionItem => ({ label, type: "keyword" })),
  ...[
    "Map",
    "Set",
    "Array",
    "Object",
    "Math",
    "Number",
    "String",
    "Boolean",
    "Promise",
    "JSON",
    "RegExp",
    "Error",
    "Infinity",
    "NaN",
  ].map((label): CodingCompletionItem => ({ label, type: "class", detail: "builtin" })),
  ...[
    "console.log",
    "parseInt",
    "parseFloat",
    "isNaN",
    "Array.from",
    "Array.isArray",
    "Object.keys",
    "Object.values",
    "Object.entries",
    "Math.max",
    "Math.min",
    "Math.floor",
    "Math.ceil",
    "Math.abs",
    "Math.pow",
    "Math.sqrt",
  ].map((label): CodingCompletionItem => ({ label, type: "function", detail: "stdlib" })),
  ...[
    "length",
    "size",
    "push",
    "pop",
    "shift",
    "unshift",
    "slice",
    "splice",
    "map",
    "filter",
    "reduce",
    "forEach",
    "find",
    "findIndex",
    "some",
    "every",
    "includes",
    "indexOf",
    "lastIndexOf",
    "sort",
    "reverse",
    "fill",
    "flat",
    "join",
    "split",
    "trim",
    "substring",
    "toLowerCase",
    "toUpperCase",
    "charAt",
    "charCodeAt",
    "startsWith",
    "endsWith",
    "replace",
    "has",
    "get",
    "set",
    "delete",
    "clear",
    "keys",
    "values",
    "entries",
    "add",
  ].map((label): CodingCompletionItem => ({ label, type: "property", detail: "method" })),
  {
    label: "fori",
    type: "snippet",
    detail: "index for-loop",
    apply: "for (let ${i} = 0; ${i} < ${arr}.length; ${i}++) {\n  ${}\n}",
    boost: 2,
  },
  {
    label: "forof",
    type: "snippet",
    detail: "for-of loop",
    apply: "for (const ${item} of ${items}) {\n  ${}\n}",
    boost: 2,
  },
  {
    label: "fn",
    type: "snippet",
    detail: "function declaration",
    apply: "function ${name}(${params}) {\n  ${}\n}",
    boost: 2,
  },
];

const TS_EXTRA_ITEMS: readonly CodingCompletionItem[] = [
  ...[
    "interface",
    "type",
    "enum",
    "readonly",
    "implements",
    "as",
    "keyof",
    "typeof",
    "unknown",
    "never",
    "void",
    "any",
    "number",
    "string",
    "boolean",
  ].map((label): CodingCompletionItem => ({ label, type: "keyword" })),
  ...["Record", "Partial", "Required", "Readonly", "Pick", "Omit"].map(
    (label): CodingCompletionItem => ({ label, type: "class", detail: "utility type" })
  ),
];

const CPP_ITEMS: readonly CodingCompletionItem[] = [
  ...[
    "int",
    "long",
    "double",
    "float",
    "char",
    "bool",
    "void",
    "auto",
    "const",
    "static",
    "unsigned",
    "signed",
    "short",
    "struct",
    "class",
    "public",
    "private",
    "protected",
    "return",
    "for",
    "while",
    "do",
    "if",
    "else",
    "switch",
    "case",
    "default",
    "break",
    "continue",
    "true",
    "false",
    "nullptr",
    "NULL",
    "sizeof",
    "namespace",
    "using",
    "std",
    "template",
    "typename",
    "new",
    "delete",
    "try",
    "catch",
    "throw",
    "include",
  ].map((label): CodingCompletionItem => ({ label, type: "keyword" })),
  ...[
    "vector",
    "string",
    "unordered_map",
    "unordered_set",
    "map",
    "set",
    "multiset",
    "pair",
    "tuple",
    "queue",
    "stack",
    "deque",
    "priority_queue",
    "array",
    "list",
  ].map((label): CodingCompletionItem => ({ label, type: "class", detail: "STL" })),
  ...[
    "sort",
    "stable_sort",
    "reverse",
    "swap",
    "min",
    "max",
    "abs",
    "lower_bound",
    "upper_bound",
    "make_pair",
    "to_string",
    "stoi",
    "stol",
    "INT_MAX",
    "INT_MIN",
    "LLONG_MAX",
    "LLONG_MIN",
    "cout",
    "cin",
    "endl",
    "printf",
    "scanf",
    "malloc",
    "calloc",
    "free",
    "strlen",
    "memset",
    "memcpy",
  ].map((label): CodingCompletionItem => ({ label, type: "function", detail: "stdlib" })),
  ...[
    "push_back",
    "pop_back",
    "emplace_back",
    "push",
    "pop",
    "top",
    "front",
    "back",
    "empty",
    "size",
    "length",
    "begin",
    "end",
    "rbegin",
    "rend",
    "find",
    "count",
    "insert",
    "erase",
    "clear",
    "resize",
    "reserve",
    "first",
    "second",
    "substr",
  ].map((label): CodingCompletionItem => ({ label, type: "property", detail: "member" })),
  {
    label: "fori",
    type: "snippet",
    detail: "index for-loop",
    apply: "for (int ${i} = 0; ${i} < ${n}; ++${i}) {\n    ${}\n}",
    boost: 2,
  },
  {
    label: "forr",
    type: "snippet",
    detail: "range for-loop",
    apply: "for (const auto& ${x} : ${container}) {\n    ${}\n}",
    boost: 2,
  },
  {
    label: "umap",
    type: "snippet",
    detail: "unordered_map",
    apply: "unordered_map<${int}, ${int}> ${seen};",
    boost: 1,
  },
];

const JAVA_ITEMS: readonly CodingCompletionItem[] = [
  ...[
    "public",
    "private",
    "protected",
    "static",
    "final",
    "abstract",
    "class",
    "interface",
    "extends",
    "implements",
    "void",
    "int",
    "long",
    "double",
    "float",
    "char",
    "boolean",
    "byte",
    "short",
    "return",
    "new",
    "this",
    "super",
    "for",
    "while",
    "do",
    "if",
    "else",
    "switch",
    "case",
    "default",
    "break",
    "continue",
    "try",
    "catch",
    "finally",
    "throw",
    "throws",
    "null",
    "true",
    "false",
    "instanceof",
    "import",
    "package",
  ].map((label): CodingCompletionItem => ({ label, type: "keyword" })),
  ...[
    "String",
    "Object",
    "Integer",
    "Long",
    "Double",
    "Character",
    "Boolean",
    "Map",
    "HashMap",
    "LinkedHashMap",
    "TreeMap",
    "Set",
    "HashSet",
    "LinkedHashSet",
    "TreeSet",
    "List",
    "ArrayList",
    "LinkedList",
    "Queue",
    "Deque",
    "ArrayDeque",
    "PriorityQueue",
    "Stack",
    "Arrays",
    "Collections",
    "StringBuilder",
    "Math",
  ].map((label): CodingCompletionItem => ({ label, type: "class", detail: "java.util" })),
  ...[
    "System.out.println",
    "Arrays.sort",
    "Arrays.fill",
    "Arrays.copyOf",
    "Arrays.asList",
    "Collections.sort",
    "Collections.reverse",
    "Collections.swap",
    "Math.max",
    "Math.min",
    "Math.abs",
    "Integer.MAX_VALUE",
    "Integer.MIN_VALUE",
    "Integer.parseInt",
    "Character.isLetterOrDigit",
    "Character.isDigit",
    "Character.toLowerCase",
  ].map((label): CodingCompletionItem => ({ label, type: "function", detail: "stdlib" })),
  ...[
    "length",
    "size",
    "add",
    "addAll",
    "remove",
    "get",
    "set",
    "put",
    "getOrDefault",
    "putIfAbsent",
    "computeIfAbsent",
    "containsKey",
    "containsValue",
    "contains",
    "keySet",
    "values",
    "entrySet",
    "isEmpty",
    "clear",
    "push",
    "pop",
    "peek",
    "offer",
    "poll",
    "addFirst",
    "addLast",
    "removeFirst",
    "removeLast",
    "charAt",
    "substring",
    "toCharArray",
    "split",
    "trim",
    "equals",
    "compareTo",
    "append",
    "toString",
    "reverse",
  ].map((label): CodingCompletionItem => ({ label, type: "property", detail: "method" })),
  {
    label: "fori",
    type: "snippet",
    detail: "index for-loop",
    apply: "for (int ${i} = 0; ${i} < ${n}; ${i}++) {\n    ${}\n}",
    boost: 2,
  },
  {
    label: "sout",
    type: "snippet",
    detail: "System.out.println",
    apply: "System.out.println(${});",
    boost: 2,
  },
  {
    label: "hashmap",
    type: "snippet",
    detail: "HashMap declaration",
    apply: "Map<${Integer}, ${Integer}> ${seen} = new HashMap<>();",
    boost: 1,
  },
];

export function getEditorIndentSize(language: string): number {
  switch (language) {
    case "python":
    case "java":
    case "cpp":
    case "c":
      return 4;
    default:
      return 2;
  }
}

export function getEditorIndentUnit(language: string): string {
  return " ".repeat(getEditorIndentSize(language));
}

export function getEditorTabLabel(language: string): string {
  return `${getEditorIndentSize(language)} spaces`;
}

export function getLanguageCompletions(language: string): readonly CodingCompletionItem[] {
  switch (language) {
    case "python":
      return PYTHON_ITEMS;
    case "typescript":
      return [...JS_COMMON_ITEMS, ...TS_EXTRA_ITEMS];
    case "javascript":
      return JS_COMMON_ITEMS;
    case "cpp":
    case "c":
      return CPP_ITEMS;
    case "java":
      return JAVA_ITEMS;
    default:
      return [];
  }
}

/** Extract unique identifiers from the learner's buffer for LeetCode-style local completions. */
export function extractBufferIdentifiers(doc: string, excludeExact?: string): string[] {
  const seen = new Set<string>();
  const matches = doc.matchAll(/\b[A-Za-z_][A-Za-z0-9_]{1,}\b/g);
  for (const match of matches) {
    const word = match[0];
    if (excludeExact && word === excludeExact) continue;
    seen.add(word);
  }
  return Array.from(seen);
}

import {
  canTranspileCasesToPython,
  parseAssertionExample,
  parseCodingStarterSignature,
  transpileSimpleAssertionToPython,
  type ParsedAssertionExample,
} from "@charan-interiors/contracts";

export {
  canTranspileCasesToPython,
  parseAssertionExample,
  transpileSimpleAssertionToPython,
  type ParsedAssertionExample,
};

/** Build a custom-case template tied to the active challenge signature (never hardcoded to Two Sum). */
export function buildCustomAssertionTemplate(
  language: string,
  starterCode?: string,
  sampleAssertion?: string
): string {
  if (language === "python") {
    const transpiled = transpileSimpleAssertionToPython(sampleAssertion, starterCode);
    if (transpiled) return transpiled;
    const sig = starterCode ? parseCodingStarterSignature(starterCode) : null;
    if (sig) {
      return `assertEqual(${sig.name}(${sig.params.join(", ")}), None)`;
    }
    return "assertEqual(solve(), None)";
  }
  if (sampleAssertion?.trim()) return sampleAssertion.trim();
  const sig = starterCode ? parseCodingStarterSignature(starterCode) : null;
  if (sig) {
    return `assertEqual(${sig.name}(${sig.params.join(", ")}), /* expected */);`;
  }
  return "assertEqual(/* call */, /* expected */);";
}

function countBraceDelta(line: string): { leadingCloses: number; netDelta: number } {
  let leadingCloses = 0;
  let seenContent = false;
  let netDelta = 0;
  let quote: string | null = null;
  let escaped = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    const next = line[i + 1];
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
    if (ch === "/" && next === "/") break;
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      seenContent = true;
      continue;
    }
    if (ch === "}" || ch === "]") {
      if (!seenContent && ch === "}") leadingCloses += 1;
      netDelta -= 1;
      continue;
    }
    if (ch === "{" || ch === "[") {
      netDelta += 1;
      seenContent = true;
      continue;
    }
    if (!/\s/.test(ch)) seenContent = true;
  }

  return { leadingCloses, netDelta };
}

function expandCompactBraceLines(lines: string[]): string[] {
  const expanded: string[] = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (
      !trimmed ||
      trimmed.startsWith("//") ||
      trimmed.startsWith("/*") ||
      trimmed.startsWith("*")
    ) {
      expanded.push(rawLine);
      continue;
    }
    let out = "";
    let quote: string | null = null;
    let escaped = false;
    for (let i = 0; i < trimmed.length; i += 1) {
      const ch = trimmed[i]!;
      const next = trimmed[i + 1];
      if (quote) {
        out += ch;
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
      if (ch === "/" && next === "/") {
        out += trimmed.slice(i);
        break;
      }
      if (ch === '"' || ch === "'" || ch === "`") {
        quote = ch;
        out += ch;
        continue;
      }
      if (ch === "{") {
        // Keep empty `{}` / object-literal returns compact; expand statement blocks like `f(){return 1;}`.
        const rest = trimmed.slice(i + 1);
        const closeIdx = rest.indexOf("}");
        const hasSemicolonInside = closeIdx !== -1 && rest.slice(0, closeIdx).includes(";");
        if (hasSemicolonInside || rest.trim() === "") {
          if (out.length > 0 && !/\s$/.test(out) && /[)A-Za-z0-9_]$/.test(out)) out += " ";
          out += "{";
          if (rest.trim() !== "") {
            expanded.push(out);
            out = "";
          }
          continue;
        }
      }
      if (ch === "}" && out.trim().length > 0 && out.includes(";")) {
        expanded.push(out.trim());
        out = "}";
        continue;
      }
      out += ch;
    }
    expanded.push(out);
  }
  return expanded;
}

function collapseBlankLines(lines: string[]): string[] {
  const result: string[] = [];
  let blankRun = 0;
  for (const line of lines) {
    if (line.trim() === "") {
      blankRun += 1;
      if (blankRun <= 1) result.push("");
    } else {
      blankRun = 0;
      result.push(line);
    }
  }
  return result;
}

function formatPythonIndentation(lines: string[], indentUnit: string): string[] {
  const indentStack: number[] = [0];
  return lines.map((rawLine) => {
    const expanded = rawLine.replace(/\t/g, indentUnit).replace(/[ \t]+$/, "");
    const trimmed = expanded.trim();
    if (!trimmed) return "";
    const leading = expanded.length - expanded.trimStart().length;
    while (indentStack.length > 1 && leading < indentStack[indentStack.length - 1]!) {
      indentStack.pop();
    }
    if (leading > indentStack[indentStack.length - 1]!) {
      indentStack.push(leading);
    }
    const level = Math.max(0, indentStack.length - 1);
    return `${indentUnit.repeat(level)}${trimmed}`;
  });
}

const HTML_VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

function formatHtmlIndentation(lines: string[], indentUnit: string): string[] {
  let depth = 0;
  return lines.map((rawLine) => {
    const trimmed = rawLine.trim();
    if (!trimmed) return "";
    const isClosing = /^<\//.test(trimmed);
    if (isClosing) depth = Math.max(0, depth - 1);
    const out = `${indentUnit.repeat(depth)}${trimmed}`;
    if (!isClosing && !/^<!/.test(trimmed) && !/^<!--/.test(trimmed)) {
      const openMatch = /^<([A-Za-z][\w-]*)\b/.exec(trimmed);
      if (openMatch) {
        const tag = openMatch[1]!.toLowerCase();
        const selfClosing = trimmed.endsWith("/>") || HTML_VOID_TAGS.has(tag);
        const closedOnSameLine = new RegExp(`</${tag}\\s*>$`, "i").test(trimmed);
        if (!selfClosing && !closedOnSameLine) depth += 1;
      }
    }
    return out;
  });
}

/** Deterministic formatter for LeetCode's Format button (`Shift+Alt+F`), honoring active Tab size. */
export function autoIndentCode(code: string, language: string, indentSize?: number): string {
  const safeSize =
    indentSize !== undefined && Number.isInteger(indentSize) && indentSize > 0
      ? indentSize
      : getEditorIndentSize(language);
  const indentUnit = " ".repeat(safeSize);
  const rawLines = code.replace(/\r\n?/g, "\n").split("\n");

  if (language === "python") {
    return collapseBlankLines(formatPythonIndentation(rawLines, indentUnit)).join("\n");
  }
  if (language === "html") {
    return collapseBlankLines(formatHtmlIndentation(rawLines, indentUnit)).join("\n");
  }

  const isBraceLang =
    language === "javascript" ||
    language === "typescript" ||
    language === "java" ||
    language === "cpp" ||
    language === "c" ||
    language === "css";

  if (!isBraceLang) {
    return collapseBlankLines(
      rawLines.map((line) => line.replace(/\t/g, indentUnit).replace(/[ \t]+$/, ""))
    ).join("\n");
  }

  const lines = collapseBlankLines(expandCompactBraceLines(rawLines));
  let depth = 0;
  let inBlockComment = false;
  return lines
    .map((rawLine) => {
      const trimmed = rawLine.trim();
      if (!trimmed) return "";
      if (inBlockComment) {
        if (trimmed.includes("*/")) inBlockComment = false;
        return `${indentUnit.repeat(depth)} ${trimmed}`;
      }
      if (trimmed.startsWith("/*") && !trimmed.includes("*/")) {
        inBlockComment = true;
        return `${indentUnit.repeat(depth)}${trimmed}`;
      }
      const { leadingCloses, netDelta } = countBraceDelta(trimmed);
      const lineDepth = Math.max(0, depth - leadingCloses);
      const isCppAccess =
        (language === "cpp" || language === "c") && /^(public|private|protected):$/.test(trimmed);
      const isSwitchLabel = /^(?:case\b.*|default):$/.test(trimmed);
      const effectiveDepth = isCppAccess || isSwitchLabel ? Math.max(0, lineDepth - 1) : lineDepth;
      depth = Math.max(0, depth + netDelta);
      return `${indentUnit.repeat(effectiveDepth)}${trimmed}`;
    })
    .join("\n");
}

/** Generate an idiomatic LeetCode-style starter stub when switching languages on an untouched buffer. */
export function generateLanguageStarterCode(
  targetLanguage: string,
  sourceLanguage: string,
  sourceStarterCode: string,
  title: string
): string {
  if (targetLanguage === sourceLanguage && sourceStarterCode.trim()) {
    return sourceStarterCode;
  }
  const sig = parseCodingStarterSignature(sourceStarterCode);
  const fallbackName =
    title
      .trim()
      .replace(/[^A-Za-z0-9\s]/g, "")
      .split(/\s+/)
      .filter(Boolean)
      .map((word, index) =>
        index === 0
          ? word.charAt(0).toLowerCase() + word.slice(1)
          : word.charAt(0).toUpperCase() + word.slice(1)
      )
      .join("") || "solve";
  const fnName = sig?.name ?? fallbackName;
  const params = sig?.params ?? [];
  const paramList = params.join(", ");

  switch (targetLanguage) {
    case "python":
      return `def ${fnName}(${paramList}):\n    # Your code here\n    pass\n`;
    case "javascript":
      return `function ${fnName}(${paramList}) {\n  // Your code here\n}\n`;
    case "typescript":
      return `function ${fnName}(${params.map((p) => `${p}: unknown`).join(", ")}): unknown {\n  // Your code here\n}\n`;
    case "java":
      return `class Solution {\n    public Object ${fnName}(${params.map((p) => `Object ${p}`).join(", ")}) {\n        // Your code here\n        return null;\n    }\n}\n`;
    case "cpp":
      return `class Solution {\npublic:\n    void ${fnName}(${params.map((p) => `/* ${p} */`).join(", ")}) {\n        // Your code here\n    }\n};\n`;
    case "c":
      return `void ${fnName}(${params.map((p) => `/* ${p} */`).join(", ")}) {\n    // Your code here\n}\n`;
    case "html":
      return `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8" />\n  <title>${title || "Solution"}</title>\n</head>\n<body>\n  <!-- Your markup here -->\n</body>\n</html>\n`;
    case "css":
      return `/* ${title || "Solution"} styles */\n.container {\n  \n}\n`;
    default:
      return sourceStarterCode;
  }
}
