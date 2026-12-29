export const MERMAID_THEME_CSS = `
    .background:not(.edgeLabel .background) { fill: transparent !important; }
    .node rect, .node circle, .node ellipse, .node polygon {
      rx: 8px !important;
      ry: 8px !important;
      fill-opacity: 1 !important;
      filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.10)) !important;
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1) !important;
    }
    .node path {
      fill-opacity: 1 !important;
      filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.10)) !important;
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1) !important;
    }
    .node .label, .node .label text, .node .label tspan, .node text, .node tspan, .node .nodeLabel {
      font-family: ui-sans-serif, system-ui, -apple-system, sans-serif !important;
      font-weight: 600 !important;
      font-size: 12.5px !important;
      line-height: 1.35 !important;
      text-align: center !important;
      opacity: 1 !important;
      visibility: visible !important;
      text-shadow: none !important;
      stroke: none !important;
      -webkit-text-stroke: 0 !important;
    }
    .sara-dark-node .label,
    .sara-dark-node .label text,
    .sara-dark-node .label tspan,
    .sara-dark-node text,
    .sara-dark-node tspan,
    .sara-dark-node .nodeLabel {
      fill: #ffffff !important;
      color: #ffffff !important;
    }
    .cluster rect {
      rx: 12px !important;
      ry: 12px !important;
      stroke: var(--border-weak, #cbd5e1) !important;
      stroke-width: 1px !important;
      stroke-dasharray: 4 4 !important;
      fill: var(--surface-raised, rgba(248, 250, 252, 0.5)) !important;
      fill-opacity: 0.55 !important;
    }
    .cluster text {
      font-family: ui-sans-serif, system-ui, -apple-system, sans-serif !important;
      font-weight: 600 !important;
      font-size: 11px !important;
      fill: var(--text-weak, #475569) !important;
      text-transform: uppercase !important;
      letter-spacing: 0.06em !important;
    }
    .cluster .nodeLabel {
      color: var(--text-weak, #475569) !important;
      fill: var(--text-weak, #475569) !important;
      font-family: ui-sans-serif, system-ui, -apple-system, sans-serif !important;
      font-size: 11px !important;
      font-weight: 600 !important;
      opacity: 1 !important;
      text-transform: uppercase !important;
      letter-spacing: 0.06em !important;
    }
    .edgePath path.path,
    .messageLine0,
    .messageLine1,
    .loopLine,
    .actor-line {
      fill: none !important;
      stroke: color-mix(in srgb, var(--text-muted, #64748b) 85%, var(--border-weak, transparent)) !important;
      stroke-width: 1.75px !important;
      stroke-linecap: round !important;
      stroke-linejoin: round !important;
    }
    .marker {
      fill: color-mix(in srgb, var(--text-muted, #64748b) 85%, var(--border-weak, transparent)) !important;
      stroke: color-mix(in srgb, var(--text-muted, #64748b) 85%, var(--border-weak, transparent)) !important;
    }
    .edgeLabel {
      background-color: transparent !important;
      overflow: visible !important;
    }
    .edgeLabel rect,
    .edgeLabel .labelBkg,
    rect.labelBkg {
      fill: var(--surface-base, #ffffff) !important;
      fill-opacity: 1 !important;
      stroke: var(--border-weak, #e2e8f0) !important;
      stroke-width: 1px !important;
      rx: 6px !important;
      ry: 6px !important;
      filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.05)) !important;
    }
    .edgeLabel text,
    .edgeLabel tspan,
    .messageText,
    .labelText {
      fill: var(--text-strong, #0f172a) !important;
      color: var(--text-strong, #0f172a) !important;
      font-size: 11px !important;
      font-weight: 600 !important;
      stroke: none !important;
      stroke-width: 0 !important;
      text-shadow: none !important;
    }
    .actor text,
    text.actor {
      font-size: 14.5px !important;
      font-weight: 600 !important;
      fill: var(--surface-base, #ffffff) !important;
    }
    rect.actor {
      fill: var(--text-strong, #1e293b) !important;
      stroke: var(--border-weak, transparent) !important;
    }
  `;

export function classifyNode(
  id: string,
  label: string
): { fill: string; stroke: string; text: string } {
  const combined = `${id} ${label}`.toLowerCase();
  if (/objective|outcome|competenc/i.test(combined)) {
    return { fill: "#B45309", stroke: "transparent", text: "#FFFFFF" };
  }
  if (/lesson|lecture|topic/i.test(combined)) {
    return { fill: "#047857", stroke: "transparent", text: "#FFFFFF" };
  }
  if (/module|unit|chapter/i.test(combined)) {
    return { fill: "#6D28D9", stroke: "transparent", text: "#FFFFFF" };
  }
  if (/course|program|curriculum/i.test(combined)) {
    return { fill: "#1D4ED8", stroke: "transparent", text: "#FFFFFF" };
  }
  if (
    /client|web|mobile|frontend|browser|user|ui|app\b|device|viewer/i.test(combined) &&
    !/service|backend|api|server|cluster/i.test(combined)
  ) {
    return { fill: "#1D4ED8", stroke: "transparent", text: "#FFFFFF" };
  }
  if (/gateway|proxy|ingress|router|edge|nginx|loadbalancer|envoy|traefik/i.test(combined)) {
    return { fill: "#1E293B", stroke: "transparent", text: "#FFFFFF" };
  }
  if (/auth|identity|jwt|oauth|security|login|session|permission|iam|rbac/i.test(combined)) {
    return { fill: "#6D28D9", stroke: "transparent", text: "#FFFFFF" };
  }
  if (/cache|redis|memcache|in-memory|hazelcast/i.test(combined)) {
    return { fill: "#047857", stroke: "transparent", text: "#FFFFFF" };
  }
  if (
    /db|database|postgres|mysql|mongo|sql|primary|replica|storage|sqlite|s3|blob/i.test(combined)
  ) {
    return { fill: "#B45309", stroke: "transparent", text: "#FFFFFF" };
  }
  if (/queue|kafka|rabbit|sqs|event|pubsub|stream|broker|topic/i.test(combined)) {
    return { fill: "#C2410C", stroke: "transparent", text: "#FFFFFF" };
  }
  if (/service|backend|core|worker|engine|api|server|microservice|appservice/i.test(combined)) {
    return { fill: "#1E3A8A", stroke: "transparent", text: "#FFFFFF" };
  }
  return { fill: "#1E293B", stroke: "transparent", text: "#FFFFFF" };
}

const RESERVED_FLOWCHART_IDS = new Set([
  "subgraph",
  "end",
  "graph",
  "flowchart",
  "classdef",
  "class",
  "style",
  "linkstyle",
  "click",
  "direction",
  "tb",
  "td",
  "bt",
  "lr",
  "rl",
]);

const FLOWCHART_HEADER_RE = /(?:^|\n|%%\}\s*)\s*(?:graph|flowchart)\b/i;

const NODE_ID_RE = /^[A-Za-z](?:[A-Za-z0-9_]|-(?=[A-Za-z0-9_])|\.(?=[A-Za-z0-9_]))*/;

const SHAPE_OPENERS: ReadonlyArray<{ open: string; closes: readonly string[] }> = [
  { open: "[[", closes: ["]]"] },
  { open: "[(", closes: [")]"] },
  { open: "([", closes: ["])"] },
  { open: "[/", closes: ["/]", "\\]"] },
  { open: "[\\", closes: ["\\]", "/]"] },
  { open: "(((", closes: [")))"] },
  { open: "((", closes: ["))"] },
  { open: "{{", closes: ["}}"] },
  { open: "[", closes: ["]"] },
  { open: "(", closes: [")"] },
  { open: "{", closes: ["}"] },
  { open: ">", closes: ["]"] },
];

function findUnescapedQuoteEnd(line: string, startIndex: number, quoteChar: string): number {
  for (let i = startIndex; i < line.length; i += 1) {
    if (line[i] === "\\") {
      i += 1;
      continue;
    }
    if (line[i] === quoteChar) return i;
  }
  return -1;
}

function skipHorizontalWs(line: string, index: number): number {
  let i = index;
  while (i < line.length && (line[i] === " " || line[i] === "\t")) {
    i += 1;
  }
  return i;
}

function parseV11NodePropsAt(
  line: string,
  openPos: number
): { label: string; nextPos: number } | null {
  if (!line.startsWith("@{", openPos)) return null;
  let braceDepth = 1;
  let i = openPos + 2;
  while (i < line.length && braceDepth > 0) {
    const ch = line[i];
    if (ch === '"' || ch === "'") {
      const endQuote = findUnescapedQuoteEnd(line, i + 1, ch);
      if (endQuote === -1) return null;
      i = endQuote + 1;
      continue;
    }
    if (ch === "{") braceDepth += 1;
    else if (ch === "}") braceDepth -= 1;
    i += 1;
  }
  if (braceDepth !== 0) return null;

  const inner = line.slice(openPos + 2, i - 1);
  const labelMatch =
    /(?:^|,)\s*label\s*:\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^,}\n]+))/.exec(inner);
  const rawLabel = labelMatch?.[1] ?? labelMatch?.[2] ?? labelMatch?.[3] ?? "";
  return { label: rawLabel, nextPos: i };
}

function tryMatchShapeOpener(
  line: string,
  openPos: number,
  open: string,
  closes: readonly string[]
): { label: string; nextPos: number; open: string; close: string; quoted: boolean } | null {
  const contentStart = openPos + open.length;

  // Quoted label: optional whitespace, "...", optional whitespace, closing delimiter
  const quoteStart = skipHorizontalWs(line, contentStart);
  if (line[quoteStart] === '"') {
    const quoteEnd = findUnescapedQuoteEnd(line, quoteStart + 1, '"');
    if (quoteEnd !== -1) {
      const afterQuote = skipHorizontalWs(line, quoteEnd + 1);
      for (const close of closes) {
        if (line.startsWith(close, afterQuote)) {
          return {
            label: line.slice(quoteStart + 1, quoteEnd),
            nextPos: afterQuote + close.length,
            open,
            close,
            quoted: true,
          };
        }
      }
    }
  }

  // Unquoted label: scan with balanced inner (), [], {} so nested delimiters,
  // apostrophes, and > / < comparisons inside labels parse cleanly.
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  for (let i = contentStart; i < line.length; i += 1) {
    if (parenDepth === 0 && bracketDepth === 0 && braceDepth === 0) {
      for (const close of closes) {
        if (line.startsWith(close, i)) {
          return {
            label: line.slice(contentStart, i),
            nextPos: i + close.length,
            open,
            close,
            quoted: false,
          };
        }
      }
    }
    const ch = line[i];
    if (ch === "(") parenDepth += 1;
    else if (ch === ")" && parenDepth > 0) parenDepth -= 1;
    else if (ch === "[") bracketDepth += 1;
    else if (ch === "]" && bracketDepth > 0) bracketDepth -= 1;
    else if (ch === "{") braceDepth += 1;
    else if (ch === "}" && braceDepth > 0) braceDepth -= 1;
  }

  return null;
}

function parseNodeShapeAt(
  line: string,
  openPos: number
): { label: string; nextPos: number; open?: string; close?: string; quoted?: boolean } | null {
  const v11 = parseV11NodePropsAt(line, openPos);
  if (v11) return v11;

  for (const spec of SHAPE_OPENERS) {
    if (!line.startsWith(spec.open, openPos)) continue;
    const matched = tryMatchShapeOpener(line, openPos, spec.open, spec.closes);
    if (matched) return matched;
  }
  return null;
}

const INLINE_EDGE_TEXT_RE =
  /^(?:--(?:\s+(?:"(?:\\.|[^"\\])*"|[^;\n]*?)\s+|(?=["'])(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'))(?:--+>|--+)|-\.\s+(?:"(?:\\.|[^"\\])*"|[^;\n]*?)\s+\.-+>?|==\s+(?:"(?:\\.|[^"\\])*"|[^;\n]*?)\s+==+>?)/;

const ARROW_RE =
  /^(?:<--+>|<==+>|<-+\.+->|-->|---|==+>|===|-\.+->|-\.-|--[ox]|[ox]--+[ox]?|<--|<==|~~+)/;

function scanFlowchartLine(line: string, add: (id: string, label: string) => void): void {
  let pos = 0;
  while (pos < line.length) {
    pos = skipHorizontalWs(line, pos);
    if (pos >= line.length) break;
    if (line.startsWith("%%", pos)) break;

    if (line[pos] === "|") {
      const pipeEnd = line.indexOf("|", pos + 1);
      if (pipeEnd !== -1) {
        pos = pipeEnd + 1;
        continue;
      }
    }

    const rest = line.slice(pos);
    const inlineEdgeMatch = INLINE_EDGE_TEXT_RE.exec(rest);
    if (inlineEdgeMatch) {
      pos += inlineEdgeMatch[0].length;
      continue;
    }

    const arrowMatch = ARROW_RE.exec(rest);
    if (arrowMatch) {
      pos += arrowMatch[0].length;
      continue;
    }

    const classAttachMatch = /^:::[A-Za-z0-9_-]+/.exec(rest);
    if (classAttachMatch) {
      pos += classAttachMatch[0].length;
      continue;
    }

    const idMatch = NODE_ID_RE.exec(rest);
    if (idMatch) {
      const id = idMatch[0];
      pos += id.length;
      const afterWs = skipHorizontalWs(line, pos);
      const shaped = parseNodeShapeAt(line, afterWs);
      if (shaped) {
        add(id, shaped.label);
        pos = shaped.nextPos;
      } else {
        add(id, id);
      }
      continue;
    }

    pos += 1;
  }
}

/**
 * Extracts flowchart node IDs and labels accurately across quoted/unquoted shapes,
 * nested brackets/parentheses (e.g. Check{"Is [v2] (valid)?"}, B[Parse (JSON)]),
 * apostrophes, comparisons, v11 @{ label: "..." } syntax, and subgraph bodies,
 * while excluding subgraph IDs and directives.
 */
export function extractFlowchartNodes(source: string): Map<string, string> {
  const withoutDirectives = source.replace(/\r\n?/g, "\n").replace(/^[ \t]*%%\{[\s\S]*?\}%%/gm, "");
  const lines = withoutDirectives.split("\n");
  const subgraphIds = new Set<string>();
  const bodyLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("%%")) continue;
    if (/^subgraph\b/i.test(trimmed)) {
      const sgIdMatch = /^subgraph\s+([A-Za-z][A-Za-z0-9_.-]*)\s*(?:\[|;|%%|$)/i.exec(trimmed);
      if (sgIdMatch?.[1]) {
        subgraphIds.add(sgIdMatch[1]);
      }
      continue;
    }
    if (
      /^(?:flowchart|graph|direction|end|style|classDef|class|linkStyle|click|accTitle|accDescr)\b/i.test(
        trimmed
      )
    ) {
      continue;
    }
    bodyLines.push(trimmed);
  }

  const nodes = new Map<string, string>();
  const add = (id: string, label: string) => {
    const cleanId = id.trim();
    if (!cleanId || RESERVED_FLOWCHART_IDS.has(cleanId.toLowerCase()) || subgraphIds.has(cleanId)) {
      return;
    }
    const cleanLabel = label.trim() || cleanId;
    const existing = nodes.get(cleanId);
    if (!existing || (existing === cleanId && cleanLabel !== cleanId)) {
      nodes.set(cleanId, cleanLabel);
    }
  };

  for (const line of bodyLines) {
    scanFlowchartLine(line, add);
  }

  return nodes;
}

export function quoteFlowchartLabelsFallback(rawChart: string): string {
  const chart = rawChart.replace(/\r\n?/g, "\n");
  if (!FLOWCHART_HEADER_RE.test(chart)) return rawChart;

  return chart
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (
        !trimmed ||
        trimmed.startsWith("%%") ||
        /^(?:flowchart|graph|direction|subgraph|end|style|classDef|class|linkStyle|click|accTitle|accDescr)\b/i.test(
          trimmed
        )
      ) {
        return line;
      }

      let out = "";
      let pos = 0;
      while (pos < line.length) {
        if (line.startsWith("%%", pos)) {
          out += line.slice(pos);
          break;
        }
        if (line[pos] === " " || line[pos] === "\t") {
          out += line[pos];
          pos += 1;
          continue;
        }
        if (line[pos] === "|") {
          const pipeEnd = line.indexOf("|", pos + 1);
          if (pipeEnd !== -1) {
            out += line.slice(pos, pipeEnd + 1);
            pos = pipeEnd + 1;
            continue;
          }
        }
        const rest = line.slice(pos);
        const inlineEdgeMatch = INLINE_EDGE_TEXT_RE.exec(rest);
        if (inlineEdgeMatch) {
          out += inlineEdgeMatch[0];
          pos += inlineEdgeMatch[0].length;
          continue;
        }
        const arrowMatch = ARROW_RE.exec(rest);
        if (arrowMatch) {
          out += arrowMatch[0];
          pos += arrowMatch[0].length;
          continue;
        }
        const classAttachMatch = /^:::[A-Za-z0-9_-]+/.exec(rest);
        if (classAttachMatch) {
          out += classAttachMatch[0];
          pos += classAttachMatch[0].length;
          continue;
        }
        const idMatch = NODE_ID_RE.exec(rest);
        if (idMatch) {
          const id = idMatch[0];
          out += id;
          pos += id.length;
          const afterWs = skipHorizontalWs(line, pos);
          const shaped = parseNodeShapeAt(line, afterWs);
          if (shaped) {
            out += line.slice(pos, afterWs);
            if (shaped.open && shaped.close && !shaped.quoted) {
              const label = shaped.label.trim();
              if (/[()[\]{}<>':;/\\&#=]/.test(label)) {
                const escaped = label.replace(/"/g, "#quot;");
                out += `${shaped.open}"${escaped}"${shaped.close}`;
              } else {
                out += line.slice(afterWs, shaped.nextPos);
              }
            } else {
              out += line.slice(afterWs, shaped.nextPos);
            }
            pos = shaped.nextPos;
          }
          continue;
        }
        out += line[pos];
        pos += 1;
      }
      return out;
    })
    .join("\n");
}

export function beautifyMermaidChart(rawChart: string): string {
  const chart = rawChart.trim();

  // Only inject Sara dark node styles on flowcharts/graphs; leave classDiagram,
  // stateDiagram-v2, erDiagram, sequenceDiagram, mindmap, gitGraph with native readable colors.
  if (!FLOWCHART_HEADER_RE.test(chart)) {
    return chart;
  }

  const lines = chart.split("\n");
  const filteredLines = lines.filter(
    (line) => !/^\s*(?:style|classDef|class|linkStyle)\s+/i.test(line)
  );
  const cleanBody = filteredLines.join("\n");
  const nodes = extractFlowchartNodes(cleanBody);
  if (nodes.size === 0) return chart;

  const generatedStyles: string[] = [];
  const styledIds: string[] = [];
  for (const [id, label] of nodes.entries()) {
    const style = classifyNode(id, label);
    generatedStyles.push(
      `  style ${id} fill:${style.fill},stroke:${style.stroke},stroke-width:1.5px,color:${style.text}`
    );
    styledIds.push(id);
  }
  generatedStyles.push(`  class ${styledIds.join(",")} sara-dark-node`);

  return [...filteredLines, ...generatedStyles].join("\n");
}

const MERMAID_ERROR_SVG_RE =
  /aria-roledescription\s*=\s*["']error["']|class\s*=\s*["'][^"']*\berror-(?:icon|text)\b|Syntax\s+error\s+in\s+text|mermaid\s+version\s+\d/i;

const INLINE_HTML_FORMATTING_TAG_RE =
  /<\/?(?:b|strong|i|em|u|s|del|code|small|sub|sup|span)(?:\s[^>\n]*)?>/gi;

const ENTITY_ENCODED_HTML_TAG_RE =
  /(?:#|&)lt;\/?(?:b|strong|i|em|u|s|del|code|small|sub|sup|span|div|p|br|font|a)(?:\s[^<>]*?)?\/?(?:#|&)gt;/gi;

/**
 * Strips inline HTML formatting tags (such as `<b>`, `<i>`, `<strong>`) that Mermaid
 * renders as literal angle-bracket text when `htmlLabels: false` is enforced.
 * Preserves `<br/>` / `<br>` line-break tags, which Mermaid handles natively.
 */
export function stripUnsupportedHtmlTags(source: string): string {
  return source.replace(INLINE_HTML_FORMATTING_TAG_RE, "");
}

function normalizeForLabelMatch(value: string): string {
  return value
    .replace(/<br\s*\/?>|(?:#|&)lt;br\s*\/?(?:#|&)gt;/gi, " ")
    .replace(/\\n|\\r|\\t/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(ENTITY_ENCODED_HTML_TAG_RE, " ")
    .replace(/\\"/g, '"')
    .replace(/#quot;|&quot;/gi, '"')
    .replace(/#amp;|&amp;/gi, "&")
    .replace(/#lt;|&lt;/gi, "<")
    .replace(/#gt;|&gt;/gi, ">")
    .replace(/#apos;|&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : " ";
    })
    .replace(/(?:&#|#)(\d+);/g, (_m, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : " ";
    })
    .replace(/\*\*|__|~~|`/g, "")
    .replace(/(^|\s)\*([^*]+)\*(?=\s|$)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Checks whether a mounted SVG element collapsed to an unusable bounding box (e.g. 0x0 in Safari).
 */
export function isRenderedSvgCollapsed(rect: { width: number; height: number }): boolean {
  return (
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    rect.width < 8 ||
    rect.height < 8
  );
}

/**
 * Extracts normalized visible label strings from rendered SVG.
 * Groups consecutive <text>/<tspan> elements inside the same `.node` or `.label`
 * `<g>` container so wrapped multi-line labels are validated as one node label,
 * while keeping distinct nodes separate.
 */
function extractRenderedSvgLabels(svg: string): string[] {
  const labels: string[] = [];
  let activeGroupParts: string[] | null = null;
  let activeGroupDepth = 0;

  const tokenRe = /<g\b([^>]*)>|<\/g>|<text\b[^>]*>([\s\S]*?)<\/text>/gi;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(svg)) !== null) {
    const token = match[0];
    if (token.startsWith("</g") || token.startsWith("</G")) {
      if (activeGroupParts !== null) {
        activeGroupDepth -= 1;
        if (activeGroupDepth === 0) {
          const combined = normalizeForLabelMatch(activeGroupParts.join(" "));
          if (combined) labels.push(combined);
          activeGroupParts = null;
        }
      }
      continue;
    }

    if (match[2] !== undefined) {
      if (activeGroupParts !== null) {
        activeGroupParts.push(match[2]);
      } else {
        const normalized = normalizeForLabelMatch(match[2]);
        if (normalized) labels.push(normalized);
      }
      continue;
    }

    // <g ...> opening tag
    if (/\/\s*>$/.test(token)) continue;
    if (activeGroupParts !== null) {
      activeGroupDepth += 1;
      continue;
    }
    const attrs = match[1] ?? "";
    const classMatch = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    const classes = (classMatch?.[1] ?? classMatch?.[2] ?? "").trim().split(/\s+/);
    if (classes.includes("node") || classes.includes("label")) {
      activeGroupParts = [];
      activeGroupDepth = 1;
    }
  }

  if (activeGroupParts !== null && activeGroupParts.length > 0) {
    const combined = normalizeForLabelMatch(activeGroupParts.join(" "));
    if (combined) labels.push(combined);
  }

  return labels;
}

/**
 * Validates the actual rendered Mermaid SVG output:
 * 1. Confirms a valid <svg> element with positive viewBox dimensions.
 * 2. Rejects Mermaid's built-in syntax-error / bomb SVG ("Syntax error in text", error-icon/error-text).
 * 3. Confirms visible text labels exist and, for flowcharts with >= 2 declared nodes,
 *    verifies that at least `minLabelCoverage` (default 80%) of expected node labels appear in the SVG.
 */
export function validateRenderedMermaidSvg(
  svg: string,
  source: string,
  options?: { minLabelCoverage?: number }
): { valid: boolean; reason?: string } {
  if (!svg || !/<svg\b/i.test(svg)) {
    return { valid: false, reason: "Renderer did not produce an SVG element." };
  }
  if (MERMAID_ERROR_SVG_RE.test(svg)) {
    return {
      valid: false,
      reason: "Mermaid rendered a syntax error SVG instead of a valid diagram.",
    };
  }
  const viewBox = /\bviewBox="[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)"/i.exec(svg);
  const width = Number(viewBox?.[1]);
  const height = Number(viewBox?.[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { valid: false, reason: "Rendered SVG has an invalid or zero-size viewBox." };
  }

  const textMatches = extractRenderedSvgLabels(svg);
  if (textMatches.length === 0 && source.trim().length > 0) {
    return { valid: false, reason: "Rendered diagram SVG contains no visible text labels." };
  }

  // For flowcharts/graphs, compare rendered text against expected node labels
  if (FLOWCHART_HEADER_RE.test(source)) {
    const expectedNodes = extractFlowchartNodes(source);
    if (expectedNodes.size >= 2) {
      const expectedLabels = [...expectedNodes.values()]
        .map(normalizeForLabelMatch)
        .filter(Boolean);
      // A label only matches when all of its meaningful words appear together in
      // one rendered SVG text element. Match labels to distinct elements so a
      // shared prefix (for example, "Service") cannot validate several nodes.
      const candidates = expectedLabels.map((label) => {
        const tokens = label.split(/\s+/).filter((token) => token.length >= 3);
        return textMatches.flatMap((rendered, index) => {
          const matches =
            tokens.length > 0
              ? tokens.every((token) => rendered.includes(token))
              : rendered.includes(label);
          return matches ? [index] : [];
        });
      });
      const matchedRenderedLabel = new Map<number, number>();
      const assign = (expectedIndex: number, visited: Set<number>): boolean => {
        for (const renderedIndex of candidates[expectedIndex] ?? []) {
          if (visited.has(renderedIndex)) continue;
          visited.add(renderedIndex);
          const existingExpected = matchedRenderedLabel.get(renderedIndex);
          if (existingExpected === undefined || assign(existingExpected, visited)) {
            matchedRenderedLabel.set(renderedIndex, expectedIndex);
            return true;
          }
        }
        return false;
      };
      let matched = 0;
      expectedLabels.forEach((_label, index) => {
        if (assign(index, new Set())) matched += 1;
      });
      const coverage = matched / expectedNodes.size;
      const minCoverage = options?.minLabelCoverage ?? 0.8;
      if (coverage < minCoverage) {
        return {
          valid: false,
          reason: `Rendered flowchart is missing node labels (${matched}/${expectedNodes.size} expected labels visible).`,
        };
      }
    }
  }

  return { valid: true };
}
