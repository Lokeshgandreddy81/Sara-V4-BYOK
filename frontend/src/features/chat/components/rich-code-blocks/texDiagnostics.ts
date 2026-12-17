import {
  RICH_CODE_BLOCK_TEX_ERROR_BYTES,
  type TexDiagnostic,
} from "@charan-interiors/contracts";

export const TEX_ERROR_BYTES = RICH_CODE_BLOCK_TEX_ERROR_BYTES;

/**
 * Compilation-only compatibility for the standalone TeX format.
 * Ported from `learnharness/plugins/rich-code-blocks/src/tex-source.ts`.
 * Keeps line breaks intact so TeX input line numbers still identify the saved source.
 */
export function prepareTexSource(source: string): string {
  const removals: Array<{ start: number; end: number }> = [];
  let depth = 0;
  let brackets = 0;
  let documentStart: number | undefined;

  for (let i = 0; i < source.length; ) {
    const char = source[i];
    if (char === "%") {
      i = commentEnd(source, i);
      continue;
    }
    if (char === "{") {
      depth++;
      i++;
      continue;
    }
    if (char === "}") {
      depth--;
      i++;
      continue;
    }
    if (depth === 0 && char === "[") {
      brackets++;
      i++;
      continue;
    }
    if (depth === 0 && char === "]") {
      brackets--;
      i++;
      continue;
    }
    if (char !== "\\") {
      i++;
      continue;
    }

    const start = i;
    const command = /^\\([a-zA-Z@]+|[^\r\n])/u.exec(source.slice(i));
    if (!command) {
      i++;
      continue;
    }
    i += command[0].length;
    if (depth !== 0 || brackets !== 0) continue;

    const name = command[1]!;
    if (["newcommand", "renewcommand", "providecommand", "DeclareRobustCommand"].includes(name)) {
      const at = whitespace(source, source[i] === "*" ? i + 1 : i);
      const argument = /^\\[a-zA-Z@]+/.exec(source.slice(at));
      if (argument) i = at + argument[0].length;
      continue;
    }
    if (
      [
        "catcode",
        "def",
        "gdef",
        "edef",
        "xdef",
        "let",
        "futurelet",
        "csname",
        "string",
        "verb",
        "begingroup",
        "bgroup",
      ].includes(name)
    ) {
      break;
    }
    if (name === "begin") {
      const argument = group(source, whitespace(source, i), "{", "}");
      if (argument && argument.value === "document") {
        documentStart = start;
      }
      break;
    }
    if (name !== "documentclass" && name !== "documentstyle") continue;

    let at = whitespace(source, i);
    if (source[at] === "[") {
      const options = group(source, at, "[", "]");
      if (!options) break;
      at = whitespace(source, options.end);
    }
    const argument = group(source, at, "{", "}");
    if (!argument) break;
    let end = argument.end;
    const releaseAt = whitespace(source, end);
    if (source[releaseAt] === "[") {
      const release = group(source, releaseAt, "[", "]");
      if (!release) break;
      end = release.end;
    }
    removals.push({ start, end });
    i = end;
  }

  let prepared = source;
  if (documentStart !== undefined) {
    prepared =
      prepared.slice(0, documentStart) + "\\usepackage{amsmath}" + prepared.slice(documentStart);
  }
  for (const { start, end } of removals.reverse()) {
    prepared =
      prepared.slice(0, start) +
      source.slice(start, end).replace(/[^\r\n]/g, " ") +
      prepared.slice(end);
  }
  return prepared;
}

function commentEnd(source: string, at: number): number {
  while (at < source.length && source[at] !== "\n" && source[at] !== "\r") at++;
  return at;
}

function whitespace(source: string, at: number): number {
  while (at < source.length) {
    if (/\s/.test(source[at]!)) at++;
    else if (source[at] === "%") at = commentEnd(source, at);
    else break;
  }
  return at;
}

function group(
  source: string,
  start: number,
  open: string,
  close: string
): { value: string; end: number } | undefined {
  if (source[start] !== open) return undefined;
  let depth = 1;
  let braces = 0;
  let value = "";
  for (let i = start + 1; i < source.length; i++) {
    const char = source[i]!;
    if (char === "%") {
      i = commentEnd(source, i) - 1;
      continue;
    }
    if (char === "\\") {
      value += char + (source[++i] ?? "");
      continue;
    }
    if (open === "[") {
      if (char === "{") braces++;
      if (char === "}") braces--;
    }
    if (braces === 0 && char === open) depth++;
    if (braces === 0 && char === close && --depth === 0) {
      return { value, end: i + 1 };
    }
    value += char;
  }
  return undefined;
}

/**
 * Bound diagnostics crossing the worker boundary to plain text within 2048 UTF-8 bytes.
 * Ported from `learnharness/plugins/rich-code-blocks/src/tex-diagnostics.ts`.
 */
export function boundTexError(message: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = message.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  const bytes = new TextEncoder().encode(clean);
  return bytes.length <= TEX_ERROR_BYTES
    ? clean
    : new TextDecoder().decode(bytes.subarray(0, TEX_ERROR_BYTES - 3), { stream: true }) + "…";
}

/**
 * Extract structured, line-mapped diagnostics from a TeX error/log pair.
 */
export function extractTexDiagnostics(error: unknown, source: string): TexDiagnostic[] {
  const message = error instanceof Error ? error.message : "TeX rendering failed.";
  const log =
    error &&
    typeof error === "object" &&
    "texLog" in error &&
    typeof (error as { texLog?: unknown }).texLog === "string"
      ? (error as { texLog: string }).texLog
      : "";
  const lines = log.slice(0, 4096).split(/\r\n|[\r\n]/);
  const first = lines.findIndex((line) => line.startsWith("! "));
  if (first < 0) {
    return [{ severity: "error", message: boundTexError(message) }];
  }

  const details = [lines[first]!.slice(2).trim()];
  let lineNumber: number | undefined;
  let excerpt = "";
  for (const line of lines.slice(first + 1, first + 25)) {
    if (line.startsWith("! ")) break;
    const location = /^l\.(\d+)\s*(.*)/.exec(line);
    if (location) {
      // Engine prepends exactly one newline. prepareTexSource keeps line breaks intact.
      lineNumber = Number(location[1]) - 1;
      excerpt = location[2]!.replace(/^\.\.\./, "").trim();
      break;
    }
    if (details.length < 5 && line.trim() && !/^(See |Type |For |\s*\.\.\.|<)/.test(line)) {
      details.push(line.trim());
    }
  }

  const sourceLines = source.split(/\r\n|[\r\n]/);
  const originalLine =
    lineNumber !== undefined && lineNumber > 0 ? sourceLines[lineNumber - 1]?.trim() : undefined;
  const agrees = Boolean(
    originalLine &&
      excerpt &&
      originalLine.replace(/\s+/g, " ").includes(excerpt.replace(/\s+/g, " "))
  );
  const context = agrees && originalLine ? ` Line ${lineNumber}: ${originalLine.slice(0, 400)}` : "";

  return [
    {
      severity: "error",
      message: boundTexError(`TeX compilation failed: ${details.join(" ")}${context}`),
      ...(lineNumber !== undefined && lineNumber > 0 ? { line: lineNumber } : {}),
      ...(excerpt ? { excerpt } : {}),
      ...(agrees && originalLine ? { sourceLine: originalLine.slice(0, 400) } : {}),
      agreesWithSource: agrees,
    },
  ];
}

export function texErrorMessage(error: unknown, source: string): string {
  return extractTexDiagnostics(error, source)[0]!.message;
}
