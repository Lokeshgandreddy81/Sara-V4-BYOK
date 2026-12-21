import DOMPurify from "isomorphic-dompurify";
import type { CompositePresentationPayload, MermaidPayload } from "../types/intelligentUi.js";
import { resolveIntelligentUi } from "./intelligentUiResolution.js";

export type VisualIntentKind = "none" | "diagram" | "chart" | "presentation" | "visual";

export interface ExtractedFence {
  rawFence: string;
  language: string;
  body: string;
  isClosed: boolean;
  startIndex: number;
  endIndex: number;
}

export interface MermaidValidationResult {
  valid: boolean;
  diagramType?: string;
  issues: string[];
}

export interface VisualResponseValidation {
  status: "not_visual" | "valid" | "needs_repair";
  intent: VisualIntentKind;
  validVisualTypes: string[];
  issues: string[];
  hasTruncatedFence: boolean;
  hasOnlyTextPresentation: boolean;
  normalizedContent: string;
}

export const SUPPORTED_MERMAID_HEADER_RE =
  /^\s*(?:flowchart|graph|sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|journey|gantt|pie|mindmap|timeline|gitGraph|quadrantChart)\b/i;

const MERMAID_DANGEROUS_RE =
  /<\s*(?:script|foreignObject)\b|javascript\s*:|vbscript\s*:|\bon[a-z]{2,20}\s*=|data\s*:\s*text\/html/i;

const MERMAID_WRAPPER_LANG_RE = /^(?:mermaid(?:[:_-][\w-]+)?|mermaidjs|mmd)$/i;
const MERMAID_HEADER_LANG_RE =
  /^(?:flowchart(?:-v2|-elk)?|graph|sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|mindmap|timeline|gitGraph|quadrantChart|journey)$/i;
const MERMAID_DIAGRAM_ALIAS_LANG_RE =
  /^(?:diagram|sara-ui:diagram|sara-ui:flowchart|json:diagram|json:flowchart)$/i;
const MERMAID_SYNTAX_RE = /(?:-->|---|==>|-\.->|<-->|\bsubgraph\b|\[|\(|\{)/;

function extractMermaidMeaningfulLines(source: string): string[] {
  const withoutDirectives = source.replace(/\r\n?/g, "\n").replace(/%%\{[\s\S]*?\}%%/g, "");
  const rawLines = withoutDirectives.split("\n");
  const meaningful: string[] = [];
  let inDouble = false;

  for (const rawLine of rawLines) {
    let cutoff = rawLine.length;
    for (let i = 0; i < rawLine.length; i += 1) {
      const ch = rawLine[i]!;
      if (ch === '"' && rawLine[i - 1] !== "\\") {
        inDouble = !inDouble;
      } else if (!inDouble && ch === "%" && rawLine[i + 1] === "%") {
        cutoff = i;
        break;
      }
    }
    const cleaned = rawLine.slice(0, cutoff).trim();
    if (cleaned.length > 0) {
      meaningful.push(cleaned);
    }
  }

  return meaningful;
}

function isMermaidBodyForAlias(body: string): boolean {
  const stripped = extractMermaidMeaningfulLines(body).join("\n");
  if (!stripped || stripped.startsWith("{") || stripped.startsWith("[")) {
    return false;
  }
  return SUPPORTED_MERMAID_HEADER_RE.test(stripped);
}

function isUntaggedMermaidBody(body: string): boolean {
  const check = validateMermaidSource(body);
  if (!check.valid) return false;
  if (check.diagramType === "flowchart" || check.diagramType === "graph") {
    return MERMAID_SYNTAX_RE.test(body);
  }
  return true;
}

function resolveMermaidChartFromHeaderLang(rawLanguage: string, body: string): string {
  const trimmedLang = rawLanguage.trim();
  if (!trimmedLang) return body;
  if (isMermaidBodyForAlias(body)) return body;
  return body.trim().length > 0 ? `${trimmedLang}\n${body}` : trimmedLang;
}

/**
 * Validates Mermaid diagram syntax and structural semantics beyond non-empty text:
 * checks for a supported diagram header, at least one body statement, balanced
 * quotes/brackets/subgraphs (catching truncated output), and disallowed script vectors.
 */
export function validateMermaidSource(source: string): MermaidValidationResult {
  const issues: string[] = [];
  const trimmed = source.replace(/\r\n?/g, "\n").trim();
  if (!trimmed) {
    return { valid: false, issues: ["Mermaid diagram source is empty."] };
  }

  if (MERMAID_DANGEROUS_RE.test(trimmed)) {
    issues.push("Mermaid diagram contains disallowed script or unsafe URL content.");
  }

  // Strip optional %%{init:...}%% directives (single or multi-line) and %% comments (including inline)
  const meaningfulLines = extractMermaidMeaningfulLines(trimmed);

  if (meaningfulLines.length === 0) {
    return { valid: false, issues: ["Mermaid diagram contains only comments."] };
  }

  const headerLine = meaningfulLines[0] ?? "";
  const headerMatch = SUPPORTED_MERMAID_HEADER_RE.exec(headerLine);
  if (!headerMatch) {
    issues.push(
      `Unsupported or missing Mermaid diagram declaration: "${headerLine.slice(0, 60)}".`
    );
  }
  const diagramType = headerMatch?.[0]?.trim().toLowerCase();

  if (meaningfulLines.length < 2) {
    issues.push("Mermaid diagram has a header but no nodes, relationships, or entries.");
  }

  // Check balanced subgraph/end blocks for flowcharts
  if (diagramType === "flowchart" || diagramType === "graph") {
    let subgraphDepth = 0;
    for (const line of meaningfulLines.slice(1)) {
      if (/^subgraph\b/i.test(line)) subgraphDepth += 1;
      else if (/^end(?:\s+%%.*)?\s*;?\s*$/i.test(line)) subgraphDepth -= 1;
    }
    if (subgraphDepth !== 0) {
      issues.push("Mermaid flowchart has unbalanced subgraph/end blocks (possibly truncated).");
    }
  }

  // Check balanced double quotes across non-comment diagram text so multi-line labels are allowed
  const nonCommentText = meaningfulLines.join("\n");
  const unescapedQuotes = (nonCommentText.match(/(?<!\\)"/g) ?? []).length;
  if (unescapedQuotes % 2 !== 0) {
    issues.push("Mermaid diagram has an unclosed quoted label (possibly truncated).");
  }

  // Check trailing dangling connector at end of diagram (after stripping inline comments)
  const lastLine = meaningfulLines[meaningfulLines.length - 1] ?? "";
  if (/(?:-->|---|==>|-\.->|<-->|--\|[^|]*)\s*$/.test(lastLine)) {
    issues.push("Mermaid diagram ends with an incomplete edge (possibly truncated).");
  }

  return {
    valid: issues.length === 0,
    ...(diagramType ? { diagramType } : {}),
    issues,
  };
}

/**
 * Splits a compact single-line Mermaid statement safely without breaking
 * HTML entities (like &amp;) or semicolons inside quoted labels.
 */
function splitCompactMermaidStatements(source: string): string {
  const out: string[] = [];
  let current = "";
  let inDouble = false;
  let inSingle = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]!;
    if (ch === '"' && !inSingle && source[i - 1] !== "\\") {
      inDouble = !inDouble;
      current += ch;
    } else if (ch === "'" && !inDouble && source[i - 1] !== "\\") {
      inSingle = !inSingle;
      current += ch;
    } else if (ch === ";" && !inDouble && !inSingle) {
      // Preserve HTML entity semicolons like &amp; or &#10;
      const before = current.slice(-10);
      if (/&(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+)$/.test(before)) {
        current += ch;
      } else {
        if (current.trim()) out.push(current.trim());
        current = "";
      }
    } else {
      current += ch;
    }
  }
  if (current.trim()) out.push(current.trim());
  return out.join("\n");
}

const VISUAL_JSON_LANG_RE =
  /^(?:sara-ui(?::[\w-]+)?|json:[\w-]+|presentation|slides?|infographic|gantt|chart|pie|doughnut|donut|barchart|linechart|areachart|ripple|a2ui|openui|widget|sandbox)$/i;
const VISUAL_BLOCK_KIND_RE =
  /^(?:diagram|chart|steps|plan|comparison|questionnaire|decision_guide|project_health|assumption_test|intelligence_activity|dependency_explorer|risk_scenario|constraint_tracker|stakeholder_impact|plan_consistency|decision_brief)$/i;

// A visual fence opener glued to the end of prose, e.g. "Done.```sara-ui:composite".
// Only visual/Mermaid languages: a generic ```js mid-sentence is far more likely
// to be an inline mention than a real block.
const GLUED_VISUAL_FENCE_OPEN_RE =
  /^([^`~\n]*[^\s`~])[ \t]*(`{3,}|~{3,})[ \t]*((?:sara-ui(?::[\w-]+)?|a2ui|openui|ripple|mermaid(?:[:_-][\w-]+)?)(?![\w:-]))(.*)$/i;

function longestBacktickRun(value: string): number {
  let max = 0;
  for (const match of value.matchAll(/`+/g)) {
    if (match[0].length > max) max = match[0].length;
  }
  return max;
}

function isResolvedVisualJsonForUntagged(parsed: unknown): boolean {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
  if (!hasVisualJsonObjectStructure(parsed)) return false;
  const resolution = resolveIntelligentUi(parsed);
  if (resolution.status !== "ready") return false;
  if (resolution.type === "mermaid") {
    return validateMermaidSource((resolution.payload as MermaidPayload).chart).valid;
  }
  return true;
}

function insertMermaidHeaderLine(bodyLines: string[], headerLine: string): void {
  let insertAt = 0;
  let inInitBlock = false;
  while (insertAt < bodyLines.length) {
    const trimmed = (bodyLines[insertAt] ?? "").trim();
    if (inInitBlock) {
      insertAt += 1;
      if (trimmed.includes("}%%")) inInitBlock = false;
      continue;
    }
    if (!trimmed || trimmed.startsWith("%%")) {
      if (trimmed.startsWith("%%{") && !trimmed.includes("}%%")) {
        inInitBlock = true;
      }
      insertAt += 1;
      continue;
    }
    break;
  }
  bodyLines.splice(insertAt, 0, headerLine);
}

/**
 * Normalizes provider fence formatting variations once at a shared boundary:
 * - 4+ backtick fences wrapping visual blocks (preserving safe outer length when body contains backticks)
 * - tilde fences (~~~+) wrapping visual blocks (preserving non-visual tilde fences intact)
 * - indented fences (up to 3 leading spaces; leaves 4+-space indented Markdown code untouched)
 * - info-string metadata after the language (e.g. ```mermaid title="Auth Flow")
 * - compact single-line Mermaid fences (```mermaid flowchart LR; A-->B ```)
 * - multi-line Mermaid with header on the fence line (```mermaid flowchart TD\nA-->B\n```)
 * - compact single-line sara-ui / visual JSON fences (```sara-ui:chart {...} ```)
 * - Mermaid language aliases (mmd, mermaidjs, mermaid:*, mermaid-*, mermaid_*, flowchart, graph, sequenceDiagram, etc.)
 * - diagram/sara-ui:diagram/sara-ui:flowchart/json:diagram/json:flowchart containing Mermaid syntax
 * - untagged fences containing valid Mermaid syntax
 * - CommonMark closing fence rule (closing fence >= opener ticks/tildes, matching marker character, nothing else on line)
 * - visual fence openers glued to the end of a prose line (`ready.```sara-ui:composite`) are split onto their own line
 * - visual JSON closing fences glued to the end of the JSON (`} ] }````) close the block; trailing prose moves to the next line
 */
export function normalizeVisualFences(content: string): string {
  const text = content.replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  const output: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";

    // Never touch 4+-space indented Markdown code blocks
    if (/^ {4}/.test(line)) {
      output.push(line);
      i += 1;
      continue;
    }

    // 0. Visual fence opener glued to prose: split so the fence starts its own line.
    const gluedOpen = GLUED_VISUAL_FENCE_OPEN_RE.exec(line);
    const gluedRest = gluedOpen?.[4]?.trim() ?? "";
    const isInlineMention =
      Boolean(gluedOpen) && gluedRest.includes(gluedOpen?.[2] ?? "```") && !/^[{[]/.test(gluedRest);
    if (gluedOpen && !isInlineMention) {
      output.push(gluedOpen[1] ?? "");
      output.push("");
      lines[i] = `${gluedOpen[2] ?? "```"}${gluedOpen[3] ?? ""}${gluedOpen[4] ?? ""}`;
      continue;
    }

    // 1. Compact single-line Mermaid wrapper fence: ```mermaid flowchart LR; A-->B``` (or ~~~...~~~)
    const compactMermaid =
      /^ {0,3}(`{3,}|~{3,})[ \t]*(?:mermaid(?:[:_-][\w-]+)?|mermaidjs|mmd)[ \t]+([^\n]+?)\1\s*$/i.exec(
        line
      );
    if (compactMermaid) {
      const body = splitCompactMermaidStatements((compactMermaid[2] ?? "").trim());
      const outTicks = "`".repeat(Math.max(3, longestBacktickRun(body) + 1));
      output.push(`${outTicks}mermaid`);
      output.push(body);
      output.push(outTicks);
      i += 1;
      continue;
    }

    // 1b. Compact single-line Mermaid header fence: ```flowchart LR; A-->B``` (or ~~~...~~~)
    const compactHeaderMermaid =
      /^ {0,3}(`{3,}|~{3,})[ \t]*(flowchart(?:-v2|-elk)?|graph|sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|mindmap|timeline|gitGraph|quadrantChart|journey)\b([^\n]*?)\1\s*$/i.exec(
        line
      );
    if (compactHeaderMermaid) {
      const combined = `${compactHeaderMermaid[2] ?? ""}${compactHeaderMermaid[3] ?? ""}`.trim();
      if (!(
        compactHeaderMermaid[2]?.toLowerCase() === "timeline" &&
        /^[\s]*[{[]/.test(compactHeaderMermaid[3] ?? "")
      )) {
        const body = splitCompactMermaidStatements(combined);
        const outTicks = "`".repeat(Math.max(3, longestBacktickRun(body) + 1));
        output.push(`${outTicks}mermaid`);
        output.push(body);
        output.push(outTicks);
        i += 1;
        continue;
      }
    }

    // 2. Compact single-line visual JSON fence: ```sara-ui:chart {...}``` (or ~~~...~~~)
    const compactJson =
      /^ {0,3}(`{3,}|~{3,})[ \t]*(sara-ui(?::[\w-]+)?|json(?::[\w-]+)?|presentation|slides?|infographic|chart|gantt|pie|doughnut|donut|barchart|linechart|areachart|ripple|widget|sandbox)[ \t]+(\{[^\n]*\}|\[[^\n]*\])\s*\1\s*$/i.exec(
        line
      );
    if (compactJson) {
      const lang = (compactJson[2] ?? "").trim();
      const body = (compactJson[3] ?? "").trim();
      const outTicks = "`".repeat(Math.max(3, longestBacktickRun(body) + 1));
      output.push(`${outTicks}${lang}`);
      output.push(body);
      output.push(outTicks);
      i += 1;
      continue;
    }

    // 3. Multi-line fence (supports backticks and tildes, info-string metadata, header aliases, and untagged visual blocks)
    const openMatch = /^ {0,3}(`{3,}|~{3,})[ \t]*([^\n]*)$/.exec(line);
    if (openMatch) {
      const marker = openMatch[1] ?? "```";
      const markerChar = marker[0] ?? "`";
      const rawInfo = openMatch[2] ?? "";
      if (markerChar === "`" && rawInfo.includes("`")) {
        output.push(line);
        i += 1;
        continue;
      }

      const trimmedInfo = rawInfo.trim();
      const infoParts = trimmedInfo ? trimmedInfo.split(/[ \t]+/) : [];
      const rawLang = infoParts[0] ?? "";
      const trailingInfo = trimmedInfo.slice(rawLang.length).trim();

      const closeChar = markerChar === "`" ? "`" : "~";
      const closeRe = new RegExp(`^ {0,3}${closeChar}{${marker.length},}\\s*$`);
      const inlineCloseRe = new RegExp(`^(.*\\S)\\s*${closeChar}{${marker.length},}\\s*$`);
      const jsonGluedCloseRe = new RegExp(
        `^(.*[}\\]])[ \\t]*${closeChar}{${marker.length}}(?!${closeChar})[ \\t]*(.*)$`
      );

      const isMermaidWrapper = MERMAID_WRAPPER_LANG_RE.test(rawLang);
      const isMermaidHeader = MERMAID_HEADER_LANG_RE.test(rawLang);
      const isDiagramAlias = MERMAID_DIAGRAM_ALIAS_LANG_RE.test(rawLang);
      const isVisualJson = VISUAL_JSON_LANG_RE.test(rawLang) || /^json$/i.test(rawLang);
      const isUntagged = rawLang === "";

      if (isMermaidWrapper || isMermaidHeader || isDiagramAlias || isVisualJson || isUntagged) {
        const bodyLines: string[] = [];
        let closed = false;
        let closeLine = "";

        i += 1;
        while (i < lines.length) {
          const cur = lines[i] ?? "";
          if (closeRe.test(cur)) {
            closed = true;
            closeLine = cur;
            i += 1;
            break;
          }
          // Visual JSON whose closing fence is glued to the final brace: `} ] }```[ trailing prose]`
          if (isVisualJson && cur.includes(marker)) {
            const glued = jsonGluedCloseRe.exec(cur);
            if (glued?.[1]) {
              bodyLines.push(glued[1]);
              closed = true;
              closeLine = marker;
              const trailing = (glued[2] ?? "").trim();
              if (trailing) {
                lines.splice(i + 1, 0, "", trailing);
              }
              i += 1;
              break;
            }
          }
          // Only allow inline closing marker on Mermaid lines (never inside JSON strings or untagged text)
          if ((isMermaidWrapper || isMermaidHeader) && inlineCloseRe.test(cur)) {
            const m = inlineCloseRe.exec(cur);
            if (m?.[1]) bodyLines.push(m[1]);
            closed = true;
            i += 1;
            break;
          }
          bodyLines.push(cur);
          i += 1;
        }

        const rawBodyText = bodyLines.join("\n");
        let normalizeAsMermaid = false;
        let normalizeAsJsonLang: string | null = null;
        const finalBodyLines = [...bodyLines];

        if (isMermaidWrapper) {
          normalizeAsMermaid = true;
          if (
            trailingInfo &&
            SUPPORTED_MERMAID_HEADER_RE.test(trailingInfo) &&
            !isMermaidBodyForAlias(rawBodyText)
          ) {
            insertMermaidHeaderLine(finalBodyLines, trailingInfo);
          }
        } else if (isMermaidHeader) {
          if (
            rawLang.toLowerCase() === "timeline" &&
            (rawBodyText.trim().startsWith("{") || rawBodyText.trim().startsWith("["))
          ) {
            // Leave JSON inside a timeline fence untouched
          } else {
            normalizeAsMermaid = true;
            if (!isMermaidBodyForAlias(rawBodyText)) {
              const headerLine = trailingInfo ? `${rawLang} ${trailingInfo}` : rawLang;
              insertMermaidHeaderLine(finalBodyLines, headerLine);
            }
          }
        } else if (isDiagramAlias) {
          if (isMermaidBodyForAlias(rawBodyText)) {
            normalizeAsMermaid = true;
          } else if (VISUAL_JSON_LANG_RE.test(rawLang)) {
            normalizeAsJsonLang = rawLang;
          }
        } else if (isVisualJson) {
          if (rawLang.toLowerCase() === "json" && markerChar === "~") {
            const parsed = tryParseJsonLoose(rawBodyText);
            const isVisual =
              (parsed &&
                typeof parsed === "object" &&
                (Array.isArray(parsed) || hasVisualJsonObjectStructure(parsed))) ||
              (!closed && Boolean(inferBrokenVisualTypeFromJson(rawBodyText)));
            if (isVisual) {
              normalizeAsJsonLang = rawLang;
            }
          } else {
            normalizeAsJsonLang = rawLang;
          }
        } else if (isUntagged) {
          if (isUntaggedMermaidBody(rawBodyText)) {
            normalizeAsMermaid = true;
          } else if (markerChar === "~") {
            const trimmedBody = rawBodyText.trim();
            if (trimmedBody.startsWith("{") || trimmedBody.startsWith("[")) {
              const parsed = tryParseJsonLoose(rawBodyText);
              if (isResolvedVisualJsonForUntagged(parsed)) {
                normalizeAsJsonLang = "";
              }
            }
          }
        }

        if (normalizeAsMermaid || normalizeAsJsonLang !== null) {
          const normalizedLang = normalizeAsMermaid ? "mermaid" : normalizeAsJsonLang!;
          const bodyText = finalBodyLines.join("\n");
          const neededTicks = Math.max(3, longestBacktickRun(bodyText) + 1);
          const outTicks = "`".repeat(neededTicks);
          output.push(`${outTicks}${normalizedLang}`);
          if (finalBodyLines.length > 0) output.push(...finalBodyLines);
          if (closed) output.push(outTicks);
          continue;
        }

        // Non-visual block: preserve original opening, body, and closing line intact
        output.push(line);
        if (bodyLines.length > 0) output.push(...bodyLines);
        if (closed) output.push(closeLine);
        continue;
      }

      // Non-visual fenced code block: consume until matching closing fence without rewriting inner examples
      output.push(line);
      i += 1;
      while (i < lines.length) {
        const cur = lines[i] ?? "";
        output.push(cur);
        i += 1;
        if (closeRe.test(cur)) break;
      }
      continue;
    }

    output.push(line);
    i += 1;
  }

  return output.join("\n");
}

/**
 * Deterministically extracts all fenced code blocks (closed and unclosed),
 * supporting both backtick (```+) and tilde (~~~+) CommonMark fences.
 */
export function extractFencedBlocks(content: string): ExtractedFence[] {
  const normalized = content.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const blocks: ExtractedFence[] = [];

  let offset = 0;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    const openMatch = /^ {0,3}(`{3,}|~{3,})[ \t]*([^\n]*)$/.exec(line);
    if (!openMatch) {
      offset += line.length + 1;
      i += 1;
      continue;
    }

    const marker = openMatch[1] ?? "```";
    const markerChar = marker[0] ?? "`";
    const info = openMatch[2] ?? "";
    if (markerChar === "`" && info.includes("`")) {
      offset += line.length + 1;
      i += 1;
      continue;
    }

    const startIndex = offset;
    const language = info.trim();
    const closeChar = markerChar === "`" ? "`" : "~";
    const closeRe = new RegExp(`^ {0,3}${closeChar}{${marker.length},}\\s*$`);
    offset += line.length + 1;
    i += 1;

    const bodyLines: string[] = [];
    let isClosed = false;
    while (i < lines.length) {
      const cur = lines[i] ?? "";
      offset += cur.length + 1;
      i += 1;
      if (closeRe.test(cur)) {
        isClosed = true;
        break;
      }
      bodyLines.push(cur);
    }

    const endIndex = Math.min(normalized.length, offset);
    blocks.push({
      rawFence: normalized.slice(startIndex, endIndex),
      language,
      body: bodyLines.join("\n"),
      isClosed,
      startIndex,
      endIndex,
    });
  }

  return blocks;
}

const VISUAL_CREATE_VERB =
  "(?:draw|create|make|build|generate|sketch|render|illustrate|produce|design|prepare|draft|craft|display|provide|give\\s+me|show(?:\\s+me)?|put\\s+together|map\\s+out|turn\\s+.+?\\s+into|convert\\s+.+?\\s+into|put\\s+.+?\\s+into|walk\\s+me\\s+through|can\\s+i\\s+get|could\\s+i\\s+get|(?:i\\s+)?need|(?:i\\s+)?want)";

const TERSE_PREFIX = "(?:(?:a|an|quick|simple|brief|short)\\s+)*";
const TERSE_SEP =
  "(?:\\s*[:\\-–—]|\\s+(?:on|about|for|of|showing|comparing|summarizing|illustrating|depicting|plotting)\\b)";

const DIAGRAM_NOUN =
  "(?:flowchart|flow\\s*chart|sequence\\s*diagram|state\\s*diagram|class\\s*diagram|er\\s*diagram|architecture\\s*diagram|lifecycle\\s*diagram|pipeline\\s*diagram|mind\\s*map|gantt(?:\\s*chart)?|diagram)";

const CHART_NOUN =
  "(?:bar\\s*chart|line\\s*chart|pie\\s*chart|doughnut\\s*chart|donut\\s*chart|area\\s*chart|scatter\\s*(?:plot|chart)|radar\\s*chart|chart)";

const PRESENTATION_NOUN =
  "(?:presentation(?:\\s+card)?|slide\\s*deck|slides|infographic|storyboard)";

const CREATE_PRESENTATION_RE = new RegExp(
  `\\b${VISUAL_CREATE_VERB}\\b[^?.!]*\\b${PRESENTATION_NOUN}\\b`,
  "i"
);
const DIRECT_PRESENTATION_RE = new RegExp(
  `^\\s*${TERSE_PREFIX}${PRESENTATION_NOUN}${TERSE_SEP}`,
  "i"
);
const PRESENTATION_WITH_DIAGRAM_RE = new RegExp(
  `\\b${PRESENTATION_NOUN}\\b[^?.!]*\\b(?:with|including|containing|include|includes|contain|contains|incorporating)\\b[^?.!]*\\b${DIAGRAM_NOUN}\\b|\\b${DIAGRAM_NOUN}\\b[^?.!]*\\b(?:in|into|within)\\b[^?.!]*\\b${PRESENTATION_NOUN}\\b`,
  "i"
);

const CREATE_DIAGRAM_RE = new RegExp(
  `\\b${VISUAL_CREATE_VERB}\\b[^?.!]*\\b${DIAGRAM_NOUN}\\b`,
  "i"
);
const DIRECT_DIAGRAM_RE = new RegExp(`^\\s*${TERSE_PREFIX}${DIAGRAM_NOUN}${TERSE_SEP}`, "i");
const IMPERATIVE_DIAGRAM_VERB_RE =
  /^\s*(?:(?:please|can\s+you|could\s+you)\s+)?diagram\s+(?:the|a|an|my|this|how)\b/i;
const AS_DIAGRAM_RE = new RegExp(`\\b(?:as|in|with)\\s+(?:a|an)\\s+${DIAGRAM_NOUN}\\b`, "i");

const CREATE_CHART_RE = new RegExp(`\\b${VISUAL_CREATE_VERB}\\b[^?.!]*\\b${CHART_NOUN}\\b`, "i");
const DIRECT_CHART_RE = new RegExp(`^\\s*${TERSE_PREFIX}${CHART_NOUN}${TERSE_SEP}`, "i");
const IMPERATIVE_CHART_VERB_RE =
  /^\s*(?:(?:please|can\s+you|could\s+you)\s+)?(?:plot|chart|graph)\s+(?!theory\b|coloring\b|neural\b|traversal\b|algorithm\b)/i;
const AS_CHART_RE = new RegExp(`\\b(?:as|in|with)\\s+(?:a|an)\\s+${CHART_NOUN}\\b`, "i");

const VISUALIZE_VERB_RE = /\bvisuali[sz](?:e|ing)\b/i;
const VISUALLY_ADVERB_RE =
  /\b(?:explain|show|walk\s+me\s+through|break\s+down|illustrate|demonstrate|teach)\b[^?.!]*\bvisually\b|\bvisually\s+(?:explain|show|break\s+down|illustrate|demonstrate)\b/i;
const CREATE_VISUAL_RE = new RegExp(
  `\\b${VISUAL_CREATE_VERB}\\b[^?.!]*\\b(?:visuali[sz]ation|(?:a|an)\\s+visual(?:\\s+(?:breakdown|overview|summary|guide|explanation|walkthrough|map))?(?!\\s+(?:memory|cortex|system|novel|regression|studio|basic|effect|effects|aid|aids|impairment|acuity))|comparison\\s+table)\\b`,
  "i"
);
const DIRECT_VISUAL_RE = new RegExp(
  `^\\s*${TERSE_PREFIX}(?:visuali[sz]ation|visual\\s+(?:breakdown|overview|summary|guide|explanation|walkthrough|map)|comparison\\s+table)${TERSE_SEP}`,
  "i"
);
const COMPARE_IN_TABLE_RE =
  /\b(?:compare|contrast|put|show|present|summarize|lay\s+out)\b[^?.!]*\b(?:in|into|as)\s+(?:a|an)\s+(?:comparison\s+)?table\b/i;
const WITH_VISUAL_RE =
  /\b(?:with|using|as)\s+(?:a|an)\s+visual(?:\s+(?:breakdown|overview|summary|guide|explanation|walkthrough))?(?!\s+(?:memory|cortex|system|novel|regression))\b/i;

/**
 * Classifies whether the user explicitly requested a visual deliverable and which kind.
 * Uses imperative / explicit-creation intent patterns plus terse noun-initial visual
 * directives ("sequence diagram for login", "flowchart: A -> B", "gantt for a 6-week launch")
 * so conceptual or definitional questions do not falsely trigger visual generation or repair.
 */
const NEGATED_VISUAL_RE =
  /\b(?:don't|do\s+not|never|avoid|skip|without|no)\s+(?:draw|create|generate|make|build|show|include|use|produce|render|need)\b[^?.!]*\b(?:diagram|chart|presentation|visual|flowchart|graph)\b/i;

export function classifyVisualRequest(request: string): VisualIntentKind {
  const trimmed = request.trim();
  if (!trimmed) return "none";
  if (NEGATED_VISUAL_RE.test(trimmed)) return "none";

  // Diagram before chart so "Draw a Gantt chart" / "gantt for a 6-week launch" classifies as diagram.
  if (CREATE_PRESENTATION_RE.test(trimmed) || DIRECT_PRESENTATION_RE.test(trimmed)) {
    return "presentation";
  }
  if (
    CREATE_DIAGRAM_RE.test(trimmed) ||
    DIRECT_DIAGRAM_RE.test(trimmed) ||
    IMPERATIVE_DIAGRAM_VERB_RE.test(trimmed) ||
    AS_DIAGRAM_RE.test(trimmed)
  ) {
    return "diagram";
  }
  if (
    CREATE_CHART_RE.test(trimmed) ||
    DIRECT_CHART_RE.test(trimmed) ||
    IMPERATIVE_CHART_VERB_RE.test(trimmed) ||
    AS_CHART_RE.test(trimmed)
  ) {
    return "chart";
  }
  if (
    VISUALIZE_VERB_RE.test(trimmed) ||
    VISUALLY_ADVERB_RE.test(trimmed) ||
    CREATE_VISUAL_RE.test(trimmed) ||
    DIRECT_VISUAL_RE.test(trimmed) ||
    COMPARE_IN_TABLE_RE.test(trimmed) ||
    WITH_VISUAL_RE.test(trimmed)
  ) {
    return "visual";
  }
  return "none";
}

export type VisualFenceClassification =
  | { kind: "mermaid"; chart: string; title?: string; isTruncated: boolean }
  | { kind: "intelligent-ui"; payload: unknown; fenceType?: string; isTruncated: boolean }
  | { kind: "svg"; svg: string; isTruncated: boolean }
  | { kind: "code" };

const DIRECT_INTELLIGENT_UI_LANGS = new Set([
  "gantt",
  "chart",
  "pie",
  "doughnut",
  "donut",
  "barchart",
  "linechart",
  "areachart",
  "presentation",
  "a2ui",
  "openui",
  "ripple",
  "widget",
  "sandbox",
  "slide",
  "slides",
  "infographic",
]);

function inferBrokenVisualTypeFromJson(code: string): string | undefined {
  const declared = /"type"\s*:\s*"([a-zA-Z_-]+)"/i.exec(code)?.[1];
  if (
    declared &&
    /chart|gantt|array|lifecycle|pipeline|comparison|table|mermaid|diagram|composite|presentation|ripple|widget|sandbox/i.test(
      declared
    )
  ) {
    return declared;
  }
  if (/"html"\s*:/i.test(code) && /"title"\s*:/i.test(code)) return "widget";
  if (/"chartType"\s*:|"series"\s*:/i.test(code)) return "chart";
  if (/"processes"\s*:|"averageWaitingTime"\s*:/i.test(code)) return "gantt";
  if (/"targetStateId"\s*:|"states"\s*:/i.test(code)) return "lifecycle";
  if (/"internalMechanism"\s*:|"stages"\s*:/i.test(code)) return "pipeline";
  if (/"columns"\s*:|"headers"\s*:/i.test(code)) return "comparison_table";
  if (/"array"\s*:|"target"\s*:/i.test(code)) return "array";
  if (/"expression"\s*:|"resultLabel"\s*:/i.test(code)) return "ripple_calculator";
  return undefined;
}

function unwrapVisualJsonRecord(parsed: unknown): Record<string, unknown> | null {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  let current = parsed as Record<string, unknown>;
  for (let depth = 0; depth < 3; depth += 1) {
    const nested = current.visualization ?? current.data;
    if (!nested || typeof nested !== "object" || Array.isArray(nested)) break;
    current = { ...current, ...(nested as Record<string, unknown>) };
  }
  return current;
}

function hasVisualJsonObjectStructure(parsed: unknown): boolean {
  const raw = unwrapVisualJsonRecord(parsed);
  if (!raw) return false;
  return (
    (typeof raw.type === "string" &&
      /chart|gantt|array|lifecycle|pipeline|comparison|table|mermaid|diagram|composite|presentation|ripple|widget|sandbox/i.test(
        raw.type
      )) ||
    (typeof raw.html === "string" && typeof raw.title === "string") ||
    (typeof raw.kind === "string" && VISUAL_BLOCK_KIND_RE.test(raw.kind)) ||
    (typeof raw.expression === "string" && typeof raw.resultLabel === "string") ||
    (raw.version === "1.0" &&
      raw.ui !== null &&
      typeof raw.ui === "object" &&
      (raw.ui as Record<string, unknown>).type === "SaraCalculator") ||
    (Array.isArray(raw.array) && Array.isArray(raw.steps)) ||
    Array.isArray(raw.processes) ||
    Array.isArray(raw.timeline) ||
    Array.isArray(raw.states) ||
    Array.isArray(raw.stages) ||
    ((Array.isArray(raw.columns) || Array.isArray(raw.headers)) && Array.isArray(raw.rows)) ||
    Array.isArray(raw.series) ||
    Array.isArray(raw.blocks) ||
    Array.isArray(raw.slides) ||
    Array.isArray(raw.sections) ||
    Array.isArray(raw.panels) ||
    Array.isArray(raw.cards) ||
    (Array.isArray(raw.nodes) && Array.isArray(raw.edges)) ||
    (Array.isArray(raw.options) && Array.isArray(raw.questions)) ||
    (typeof raw.question === "string" && Array.isArray(raw.choices)) ||
    typeof raw.chart === "string" ||
    typeof raw.diagram === "string" ||
    typeof raw.code === "string"
  );
}

function tryParseJsonLoose(raw: string): unknown | null {
  try {
    return JSON.parse(raw);
  } catch {
    try {
      const cleaned = raw
        .replace(/,\s*([\]}])/g, "$1")
        .replace(/^\s*```(?:[a-zA-Z0-9_:-]+)?\s*\n?/, "")
        .replace(/\n?```\s*$/, "")
        .trim();
      return JSON.parse(cleaned);
    } catch {
      return null;
    }
  }
}

/**
 * Single source of truth for classifying a fenced block in both Chat (`AssistantResponse`)
 * and Artifacts (`ArtifactContentView` / `artifactFormats`).
 */
export function classifyVisualFence(
  rawLanguage: string,
  code: string,
  isClosed = true
): VisualFenceClassification {
  const trimmedLang = rawLanguage.trim();
  const normLang = trimmedLang.split(/\s+/, 1)[0]?.toLowerCase() ?? "";
  const isTruncated = !isClosed;

  if (MERMAID_WRAPPER_LANG_RE.test(normLang)) {
    return { kind: "mermaid", chart: code, isTruncated };
  }

  if (MERMAID_HEADER_LANG_RE.test(normLang)) {
    const trimmedCode = code.trim();
    if (!(
      normLang === "timeline" &&
      (trimmedCode.startsWith("{") || trimmedCode.startsWith("["))
    )) {
      return {
        kind: "mermaid",
        chart: resolveMermaidChartFromHeaderLang(trimmedLang, code),
        isTruncated,
      };
    }
  }

  if (MERMAID_DIAGRAM_ALIAS_LANG_RE.test(normLang) && isMermaidBodyForAlias(code)) {
    return { kind: "mermaid", chart: code, isTruncated };
  }

  if (normLang === "" && isUntaggedMermaidBody(code)) {
    return { kind: "mermaid", chart: code, isTruncated };
  }

  if (normLang === "gantt" && /^\s*gantt\b/i.test(code)) {
    return { kind: "mermaid", chart: code, title: "Gantt Timeline Diagram", isTruncated };
  }

  if (normLang === "a2ui" || normLang === "sara-ui:a2ui") {
    return {
      kind: "intelligent-ui",
      payload: code,
      fenceType: "a2ui",
      isTruncated,
    };
  }

  if (normLang === "openui" || normLang === "sara-ui:openui") {
    return {
      kind: "intelligent-ui",
      payload: code,
      fenceType: "openui",
      isTruncated,
    };
  }

  const isDirectSaraUi =
    normLang === "sara-ui" ||
    normLang.startsWith("sara-ui:") ||
    normLang.startsWith("json:") ||
    DIRECT_INTELLIGENT_UI_LANGS.has(normLang);

  if (isDirectSaraUi) {
    let fenceType: string | undefined;
    if (normLang.startsWith("sara-ui:")) {
      fenceType = normLang.slice("sara-ui:".length).trim();
    } else if (normLang.startsWith("json:")) {
      fenceType = normLang.slice("json:".length).trim();
    } else if (DIRECT_INTELLIGENT_UI_LANGS.has(normLang)) {
      fenceType =
        normLang === "presentation" ||
        normLang === "slide" ||
        normLang === "slides" ||
        normLang === "infographic"
          ? "composite"
          : normLang;
    }
    const payload = isTruncated ? null : tryParseJsonLoose(code);
    return {
      kind: "intelligent-ui",
      payload,
      ...(fenceType ? { fenceType } : {}),
      isTruncated,
    };
  }

  if (normLang === "json" && (code.trim().startsWith("{") || code.trim().startsWith("["))) {
    if (isTruncated) {
      const likelyType = inferBrokenVisualTypeFromJson(code);
      if (likelyType) {
        return { kind: "intelligent-ui", payload: null, fenceType: likelyType, isTruncated: true };
      }
      return { kind: "code" };
    }
    const parsed = tryParseJsonLoose(code);
    if (parsed && typeof parsed === "object") {
      if (Array.isArray(parsed) || hasVisualJsonObjectStructure(parsed)) {
        return { kind: "intelligent-ui", payload: parsed, isTruncated: false };
      }
    } else {
      const likelyType = inferBrokenVisualTypeFromJson(code);
      if (likelyType) {
        return { kind: "intelligent-ui", payload: null, fenceType: likelyType, isTruncated: false };
      }
    }
  }

  if (
    normLang === "" &&
    !isTruncated &&
    (code.trim().startsWith("{") || code.trim().startsWith("["))
  ) {
    const parsed = tryParseJsonLoose(code);
    if (isResolvedVisualJsonForUntagged(parsed)) {
      return { kind: "intelligent-ui", payload: parsed, isTruncated: false };
    }
  }

  if (normLang === "svg" && (isTruncated || /<svg[\s>]/i.test(code))) {
    return { kind: "svg", svg: code, isTruncated };
  }

  return { kind: "code" };
}

function validateStructuredVisualObject(
  parsed: unknown,
  fenceLanguage: string
): {
  valid: boolean;
  type?: string;
  issues: string[];
  isTextOnlyPresentation?: boolean;
  hasDiagram?: boolean;
} {
  const resolution = resolveIntelligentUi(parsed, fenceLanguage);
  if (resolution.status === "not-visual") {
    return {
      valid: false,
      issues: [`Unsupported visual block type "${fenceLanguage.trim() || "unknown"}".`],
    };
  }
  if (resolution.status === "invalid") {
    return {
      valid: false,
      ...(resolution.type ? { type: resolution.type } : {}),
      issues: resolution.issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)),
    };
  }
  if (resolution.type === "mermaid") {
    const mermaidPayload = resolution.payload as MermaidPayload;
    const mermaidCheck = validateMermaidSource(mermaidPayload.chart);
    return mermaidCheck.valid
      ? { valid: true, type: "mermaid", issues: [], hasDiagram: true }
      : { valid: false, type: "mermaid", issues: mermaidCheck.issues };
  }
  if (resolution.type === "composite") {
    const compositePayload = resolution.payload as CompositePresentationPayload;
    const hasDiagram = compositePayload.blocks.some((block) => block.kind === "diagram");
    const hasVisualBlock = compositePayload.blocks.some(
      (b) => b.kind === "diagram" || b.kind === "chart"
    );
    return {
      valid: true,
      type: "composite",
      issues: [],
      isTextOnlyPresentation: !hasVisualBlock,
      hasDiagram,
    };
  }
  return { valid: true, type: resolution.type, issues: [] };
}

const VISUAL_JSON_KEY_FALLBACK_RE =
  /"(?:type|chartType|series|blocks|processes|states|stages|nodes|edges|slides|sections|panels|cards|expression|resultLabel|inputs|criteria|cells|columns|rows|array|items|chart|diagram|timeline|headers|ui|options|questions|choices|html)"\s*:/;

/**
 * Validates an entire assistant response against the requested visual intent.
 * Separates syntax/schema validation from semantic validation and catches
 * truncated fences, invalid Mermaid, malformed JSON, and text-only cards
 * masquerading as requested diagrams.
 */
export function validateVisualResponse(
  request: string,
  draft: string,
  options?: { finishReason?: string }
): VisualResponseValidation {
  const intent = classifyVisualRequest(request);
  const normalizedContent = normalizeVisualFences(draft);
  const fences = extractFencedBlocks(normalizedContent);

  const validVisualTypes: string[] = [];
  const issues: string[] = [];
  let hasTruncatedFence = false;
  let sawAnyVisualFence = false;
  let hasOnlyTextPresentation = false;
  let compositeTextOnly = false;
  let hasDiagram = false;

  const isTruncatedByProvider = Boolean(
    options?.finishReason && /^(?:MAX_TOKENS|LENGTH)$/i.test(options.finishReason)
  );

  for (const fence of fences) {
    const lang = fence.language.trim().toLowerCase().split(/\s+/)[0] ?? "";
    const isMermaid = lang === "mermaid" || (lang === "gantt" && /^\s*gantt\b/i.test(fence.body));
    const isSvg = lang === "svg" && (!fence.isClosed || /<svg[\s>]/i.test(fence.body));
    const isLineVisualDsl =
      lang === "a2ui" || lang === "sara-ui:a2ui" || lang === "openui" || lang === "sara-ui:openui";
    const isVisualJson = !isLineVisualDsl && VISUAL_JSON_LANG_RE.test(lang);
    const isJsonWithVisual = (() => {
      if (lang === "json") {
        if (!fence.isClosed) {
          return (
            Boolean(inferBrokenVisualTypeFromJson(fence.body)) ||
            VISUAL_JSON_KEY_FALLBACK_RE.test(fence.body)
          );
        }
        const parsed = tryParseJsonLoose(fence.body);
        if (parsed && typeof parsed === "object") {
          return Array.isArray(parsed) || hasVisualJsonObjectStructure(parsed);
        }
        return (
          Boolean(inferBrokenVisualTypeFromJson(fence.body)) ||
          VISUAL_JSON_KEY_FALLBACK_RE.test(fence.body)
        );
      }
      if (lang === "" && fence.isClosed) {
        return (
          classifyVisualFence(fence.language, fence.body, fence.isClosed).kind === "intelligent-ui"
        );
      }
      return false;
    })();

    if (!isMermaid && !isSvg && !isLineVisualDsl && !isVisualJson && !isJsonWithVisual) {
      continue;
    }

    sawAnyVisualFence = true;

    if (!fence.isClosed) {
      hasTruncatedFence = true;
      issues.push(`The ${lang || "visual"} block was not closed (truncated response).`);
      continue;
    }

    if (isMermaid) {
      const check = validateMermaidSource(fence.body);
      if (check.valid) {
        validVisualTypes.push("mermaid");
        hasDiagram = true;
      } else {
        issues.push(...check.issues);
      }
      continue;
    }

    if (isSvg) {
      const sanitized = sanitizeSvgMarkup(fence.body);
      if (/<svg[\s>]/i.test(sanitized)) {
        validVisualTypes.push("svg");
        hasDiagram = true;
      } else {
        issues.push("The svg block did not contain a valid <svg> element.");
      }
      continue;
    }

    if (isLineVisualDsl) {
      const result = validateStructuredVisualObject(fence.body, fence.language);
      if (result.valid && result.type) {
        validVisualTypes.push(result.type);
        hasDiagram ||= result.hasDiagram === true;
        if (result.type === "composite") {
          if (result.isTextOnlyPresentation) compositeTextOnly = true;
        }
      } else {
        issues.push(...result.issues);
      }
      continue;
    }

    const parsed = tryParseJsonLoose(fence.body);
    if (parsed === null) {
      issues.push(`Malformed JSON in \`\`\`${fence.language} visual block.`);
      continue;
    }

    const result = validateStructuredVisualObject(parsed, fence.language);
    if (result.valid && result.type) {
      validVisualTypes.push(result.type);
      hasDiagram ||= result.hasDiagram === true;
      if (result.type === "composite") {
        if (result.isTextOnlyPresentation) compositeTextOnly = true;
      }
    } else {
      issues.push(...result.issues);
    }
  }

  if (intent === "none" && !sawAnyVisualFence) {
    return {
      status: "not_visual",
      intent,
      validVisualTypes,
      issues,
      hasTruncatedFence,
      hasOnlyTextPresentation: false,
      normalizedContent,
    };
  }

  if (isTruncatedByProvider) {
    issues.push("The model response hit its output token limit before finishing the visual.");
  }

  // A requested diagram must be present even when the broader request also asks for a presentation.
  const diagramWasRequested =
    intent === "diagram" ||
    (intent === "presentation" && PRESENTATION_WITH_DIAGRAM_RE.test(request));
  if (
    diagramWasRequested &&
    validVisualTypes.length > 0 &&
    validVisualTypes.every((t) => t === "composite") &&
    !hasDiagram
  ) {
    hasOnlyTextPresentation = compositeTextOnly;
    issues.push(
      "A diagram was requested, but the response did not include a Mermaid diagram or composite diagram block."
    );
  }

  if (intent !== "none" && validVisualTypes.length === 0 && issues.length === 0) {
    issues.push(`No valid supported visual block was found for this ${intent} request.`);
  }

  const isValid =
    validVisualTypes.length > 0 &&
    issues.length === 0 &&
    !hasTruncatedFence &&
    !hasOnlyTextPresentation;

  return {
    status: isValid ? "valid" : "needs_repair",
    intent,
    validVisualTypes,
    issues,
    hasTruncatedFence,
    hasOnlyTextPresentation,
    normalizedContent,
  };
}

// ============================================================================
// HTML & SVG SECURITY SANITIZATION (DOMPurify DOM-tree sanitizer)
// ============================================================================

const FORBIDDEN_HTML_TAGS = [
  "script",
  "iframe",
  "object",
  "embed",
  "applet",
  "base",
  "meta",
  "link",
  "form",
  "noscript",
  "foreignobject",
];

const FORBIDDEN_SVG_TAGS = [...FORBIDDEN_HTML_TAGS, "animate", "set", "animatetransform"];

let svgHookRegistered = false;
let activeSanitizeMode: "html" | "svg" = "html";

function stripControlCharsAndSpaces(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    if (input.charCodeAt(i) > 0x20) out += input[i]!;
  }
  return out;
}

/**
 * Strict CSS property allowlist empirically collected from Mermaid v12
 * (flowchart, classDiagram, stateDiagram-v2, erDiagram, mindmap, gitGraph),
 * Sara's MERMAID_THEME_CSS, and ChartVisualRenderer. Anything outside is dropped.
 */
const ALLOWED_CSS_PROPERTIES = new Set([
  // SVG paint & geometry
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-opacity",
  "stroke-width",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "rx",
  "ry",
  "shape-rendering",
  "vector-effect",
  "marker",
  "marker-start",
  "marker-mid",
  "marker-end",
  "stop-color",
  "stop-opacity",
  "clip-path",
  "mask",
  // Typography
  "color",
  "font",
  "font-family",
  "font-size",
  "font-style",
  "font-weight",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-anchor",
  "text-decoration",
  "text-overflow",
  "text-shadow",
  "text-transform",
  "white-space",
  "dominant-baseline",
  "alignment-baseline",
  "-webkit-text-stroke",
  // Layout & visual polish
  "background",
  "background-color",
  "border",
  "border-top",
  "border-right",
  "border-bottom",
  "border-left",
  "border-color",
  "border-width",
  "border-style",
  "border-radius",
  "box-shadow",
  "box-sizing",
  "display",
  "width",
  "height",
  "min-width",
  "max-width",
  "min-height",
  "max-height",
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "overflow",
  "overflow-x",
  "overflow-y",
  "opacity",
  "visibility",
  "pointer-events",
  "user-select",
  "transform",
  "transform-origin",
  "transform-box",
  "transition",
  "transition-duration",
  "filter",
  "will-change",
]);

const ALLOWED_CSS_FUNCTIONS = new Set([
  "rgb",
  "rgba",
  "hsl",
  "hsla",
  "drop-shadow",
  "translate",
  "translatex",
  "translatey",
  "scale",
  "scalex",
  "scaley",
  "rotate",
  "matrix",
  "calc",
  "min",
  "max",
  "clamp",
  "cubic-bezier",
  "url",
]);

const SVG_FRAGMENT_URL_PROPERTIES = new Set([
  "marker",
  "marker-start",
  "marker-mid",
  "marker-end",
  "fill",
  "stroke",
  "filter",
  "clip-path",
  "mask",
]);

function decodeCssEscapes(css: string): string {
  return css
    .split("\0")
    .join("")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\\([0-9a-fA-F]{1,6})[ \t\r\n\f]?/g, (_match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return "";
      return String.fromCodePoint(code);
    })
    .replace(/\\([^\r\n\f0-9a-fA-F])/g, "$1");
}

function isAllowedCssDeclarationValue(prop: string, rawValue: string): boolean {
  const value = rawValue.trim();
  if (!value || value.length > 500) return false;
  if (/(?:https?:|javascript:|vbscript:|data:|\/\/|@)/i.test(value)) return false;

  // Every CSS function call must be in the explicit allowlist
  const fnRe = /([a-zA-Z_-][a-zA-Z0-9_-]*)\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = fnRe.exec(value)) !== null) {
    const fnName = (match[1] ?? "").toLowerCase();
    if (!ALLOWED_CSS_FUNCTIONS.has(fnName)) return false;
  }

  // url(...) is ONLY allowed on SVG fragment-referencing properties with a pure #id target
  const urlRe = /\burl\s*\(([^)]*)\)/gi;
  while ((match = urlRe.exec(value)) !== null) {
    if (!SVG_FRAGMENT_URL_PROPERTIES.has(prop)) return false;
    const target = (match[1] ?? "")
      .trim()
      .replace(/^(['"])(.*)\1$/, "$2")
      .trim();
    if (!/^#[a-zA-Z0-9_.:-]+$/.test(target)) return false;
  }

  return true;
}

function sanitizeCssDeclarations(rawDeclarations: string): string {
  const decoded = decodeCssEscapes(rawDeclarations);
  const kept: string[] = [];
  let current = "";
  let inSingle = false;
  let inDouble = false;
  let parenDepth = 0;

  const flush = () => {
    const trimmed = current.trim();
    current = "";
    if (!trimmed) return;
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx <= 0) return;
    const prop = trimmed.slice(0, colonIdx).trim().toLowerCase();
    const val = trimmed.slice(colonIdx + 1).trim();
    if (!ALLOWED_CSS_PROPERTIES.has(prop)) return;
    if (!isAllowedCssDeclarationValue(prop, val)) return;
    kept.push(`${prop}: ${val}`);
  };

  for (let i = 0; i < decoded.length; i += 1) {
    const ch = decoded[i]!;
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === "(") parenDepth += 1;
      else if (ch === ")" && parenDepth > 0) parenDepth -= 1;
      else if (ch === ";" && parenDepth === 0) {
        flush();
        continue;
      }
    }
    current += ch;
  }
  flush();
  return kept.join("; ");
}

const UNSCOPED_HOST_SELECTOR_RE =
  /^\s*(?:\*|(?::root|html|body|head|main|header|footer|nav|aside|section|article|form|input|button|textarea|select|iframe|div|span|p|a|ul|ol|li|table|h[1-6])(?:\b|\[|:|$))/i;

function isAllowedSvgCssSelector(selector: string): boolean {
  if (!selector || /[@{}]|javascript:|url\s*\(/i.test(selector)) return false;
  const parts = selector
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return false;
  return parts.every((part) => !UNSCOPED_HOST_SELECTOR_RE.test(part));
}

function sanitizeCssStylesheet(rawCss: string): string {
  const decoded = decodeCssEscapes(rawCss);
  const rules: string[] = [];
  let i = 0;

  while (i < decoded.length) {
    while (i < decoded.length && /\s/.test(decoded[i]!)) i += 1;
    if (i >= decoded.length) break;

    // Drop ALL @-rules (@import, @font-face, @namespace, @media, @keyframes, etc.)
    if (decoded[i] === "@") {
      while (i < decoded.length && decoded[i] !== ";" && decoded[i] !== "{") i += 1;
      if (i < decoded.length && decoded[i] === ";") {
        i += 1;
      } else if (i < decoded.length && decoded[i] === "{") {
        let depth = 0;
        while (i < decoded.length) {
          if (decoded[i] === "{") depth += 1;
          else if (decoded[i] === "}") {
            depth -= 1;
            if (depth <= 0) {
              i += 1;
              break;
            }
          }
          i += 1;
        }
      }
      continue;
    }

    const braceStart = decoded.indexOf("{", i);
    if (braceStart === -1) break;
    const selector = decoded.slice(i, braceStart).trim();

    let depth = 0;
    let cursor = braceStart;
    while (cursor < decoded.length) {
      if (decoded[cursor] === "{") depth += 1;
      else if (decoded[cursor] === "}") {
        depth -= 1;
        if (depth === 0) break;
      }
      cursor += 1;
    }
    if (depth !== 0) break;

    const body = decoded.slice(braceStart + 1, cursor);
    i = cursor + 1;

    // Reject selectors containing @, nested braces, unsafe URL/script tokens, or unscoped host selectors
    if (!isAllowedSvgCssSelector(selector)) continue;
    const safeDecls = sanitizeCssDeclarations(body);
    if (safeDecls) {
      rules.push(`${selector} { ${safeDecls}; }`);
    }
  }

  return rules.join("\n");
}

function ensureDomPurifyHooks(): void {
  if (svgHookRegistered) return;
  svgHookRegistered = true;

  DOMPurify.addHook("uponSanitizeElement", (node) => {
    const tagName = ((node as Element).tagName || "").toLowerCase();
    if (tagName === "style" && typeof node.textContent === "string") {
      node.textContent = sanitizeCssStylesheet(node.textContent);
    }
  });

  DOMPurify.addHook("uponSanitizeAttribute", (node, data) => {
    const attrName = data.attrName.toLowerCase();
    if (attrName === "style") {
      const safe = sanitizeCssDeclarations(data.attrValue || "");
      if (!safe) {
        data.keepAttr = false;
      } else {
        data.attrValue = safe;
      }
      return;
    }

    const rawVal = stripControlCharsAndSpaces(data.attrValue || "").toLowerCase();

    if (
      attrName === "href" ||
      attrName === "xlink:href" ||
      attrName === "src" ||
      attrName === "action" ||
      attrName === "formaction"
    ) {
      if (
        rawVal.startsWith("javascript:") ||
        rawVal.startsWith("vbscript:") ||
        rawVal.startsWith("data:text/html") ||
        rawVal.startsWith("data:image/svg+xml")
      ) {
        data.keepAttr = false;
        return;
      }
      if (activeSanitizeMode === "svg") {
        const tagName = (node.tagName || "").toLowerCase();
        if (tagName === "use" && !/^#[a-z0-9_.:-]+$/i.test(data.attrValue.trim())) {
          data.keepAttr = false;
          return;
        }
        if (/^(?:https?:|\/\/)/i.test(rawVal)) {
          data.keepAttr = false;
          return;
        }
      }
    }
  });
}

/**
 * Sanitizes HTML markup using DOMPurify (real HTML5 DOM parser) for static, non-scripted preview.
 */
export function sanitizeHtmlForPreview(rawHtml: string): string {
  ensureDomPurifyHooks();
  activeSanitizeMode = "html";
  const cleanedInput = rawHtml.split("\0").join("");
  return DOMPurify.sanitize(cleanedInput, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: FORBIDDEN_HTML_TAGS,
    FORBID_ATTR: ["formaction"],
    FORCE_BODY: true,
  });
}

/**
 * Sanitizes SVG markup using DOMPurify (real DOM parser) for safe inline or preview rendering.
 * Forbids scripts, foreignObject, SMIL href animations, event handlers, and external/unsafe hrefs.
 */
export function sanitizeSvgMarkup(rawSvg: string): string {
  ensureDomPurifyHooks();
  activeSanitizeMode = "svg";
  const cleanedInput = rawSvg.split("\0").join("");
  return DOMPurify.sanitize(cleanedInput, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: FORBIDDEN_SVG_TAGS,
    ADD_TAGS: ["style", "use"],
    ADD_ATTR: [
      "viewBox",
      "preserveAspectRatio",
      "marker-end",
      "marker-start",
      "marker-mid",
      "xmlns",
      "xmlns:xlink",
    ],
  });
}

/**
 * Sanitizes downloadable artifact content for HTML and SVG files so raw LLM output
 * can never execute scripts when opened locally in a browser.
 */
export function prepareArtifactExportContent(content: string, language?: string): string {
  const lang = (language || "").trim().toLowerCase();
  if (lang === "svg" || /^\s*<svg[\s>]/i.test(content)) {
    return sanitizeSvgMarkup(content);
  }
  if (
    lang === "html" ||
    lang === "markup" ||
    /^\s*<!doctype\s+html|^\s*<html[\s>]/i.test(content)
  ) {
    const safeBody = sanitizeHtmlForPreview(content);
    return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'none'; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none';"></head><body>${safeBody}</body></html>`;
  }
  return content;
}
