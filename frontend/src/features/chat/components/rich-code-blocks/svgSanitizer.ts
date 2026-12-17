import {
  RICH_CODE_BLOCK_SVG_LIMIT,
  type RichCodeBlockAppearance,
  type RichCodeBlockLanguage,
} from "@charan-interiors/contracts";

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

export const ALLOWED_SVG_ELEMENTS = new Set([
  "svg",
  "g",
  "defs",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "title",
  "desc",
  "clipPath",
  "mask",
  "linearGradient",
  "radialGradient",
  "stop",
  "marker",
  "pattern",
  "use",
]);

const TEXT_ELEMENTS = new Set(["text", "tspan", "title", "desc"]);
const PAINT_SERVER_ELEMENTS = new Set(["linearGradient", "radialGradient", "pattern"]);
const NUMERIC_ATTRS = new Set([
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "width",
  "height",
  "dx",
  "dy",
  "stroke-width",
  "stroke-dashoffset",
  "font-size",
  "letter-spacing",
  "word-spacing",
  "offset",
  "markerWidth",
  "markerHeight",
  "refX",
  "refY",
]);

const ENUM_ATTRS: Record<string, readonly string[]> = {
  "stroke-linecap": ["butt", "round", "square"],
  "stroke-linejoin": ["miter", "round", "bevel"],
  "fill-rule": ["nonzero", "evenodd"],
  "clip-rule": ["nonzero", "evenodd"],
  "text-anchor": ["start", "middle", "end"],
  "font-style": ["normal", "italic", "oblique"],
  "font-weight": ["normal", "bold", "100", "200", "300", "400", "500", "600", "700", "800", "900"],
  "alignment-baseline": [
    "baseline",
    "middle",
    "central",
    "hanging",
    "text-before-edge",
    "text-after-edge",
    "alphabetic",
  ],
  "dominant-baseline": [
    "auto",
    "middle",
    "central",
    "hanging",
    "alphabetic",
    "text-before-edge",
    "text-after-edge",
  ],
  "baseline-shift": ["baseline", "sub", "super"],
  gradientUnits: ["userSpaceOnUse", "objectBoundingBox"],
  clipPathUnits: ["userSpaceOnUse", "objectBoundingBox"],
  maskUnits: ["userSpaceOnUse", "objectBoundingBox"],
  maskContentUnits: ["userSpaceOnUse", "objectBoundingBox"],
  patternUnits: ["userSpaceOnUse", "objectBoundingBox"],
  patternContentUnits: ["userSpaceOnUse", "objectBoundingBox"],
  markerUnits: ["strokeWidth", "userSpaceOnUse"],
  spreadMethod: ["pad", "reflect", "repeat"],
};

const STYLE_ATTRIBUTES = new Set([
  "fill",
  "stroke",
  "color",
  "fill-opacity",
  "stroke-opacity",
  "opacity",
  "stroke-width",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "fill-rule",
  "font-family",
  "font-size",
  "font-style",
  "font-weight",
  "text-anchor",
  "dominant-baseline",
  "alignment-baseline",
  "baseline-shift",
]);

const NEUTRALS = [
  {
    color: "rgb(0, 0, 0)",
    original: "#000000",
    aliases: new Set(["#000", "#000000", "black", "rgb(0,0,0)", "rgb(0, 0, 0)"]),
    variable: "--rich-code-blocks-black",
  },
  {
    color: "rgb(34, 34, 34)",
    original: "#222222",
    aliases: new Set(["#222", "#222222", "rgb(34,34,34)", "rgb(34, 34, 34)"]),
    variable: "--rich-code-blocks-carbon",
  },
  {
    color: "rgb(102, 102, 102)",
    original: "#666666",
    aliases: new Set(["#666", "#666666", "rgb(102,102,102)", "rgb(102, 102, 102)"]),
    variable: "--rich-code-blocks-hydrogen",
  },
] as const;

const TIKZ_BLUE = {
  original: "#0000b3",
  variable: "--rich-code-blocks-tikz-blue",
} as const;

const numberPattern = "[-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][-+]?\\d+)?";
const LENGTH_RE = new RegExp(`^${numberPattern}(?:px|pt|pc|cm|mm|in|em|ex|%)?$`);
const NUMBER_LIST_RE = new RegExp(`^${numberPattern}(?:[\\s,]+${numberPattern})*$`);
const TRANSFORM_RE = new RegExp(
  `^(?:(?:matrix|translate|scale|rotate|skewX|skewY)\\(\\s*${numberPattern}(?:[\\s,]+${numberPattern})*\\s*\\)\\s*)+$`
);
const CSS_COLOR_RE = /^(?:[a-z]+|#[\da-f]{3,8}|(?:rgb|hsl)a?\([\d\s.,%+/-]+\))$/i;
const PATH_D_RE = /^[MmZzLlHhVvCcSsQqTtAa0-9eE.,+\s-]+$/;
const URL_FRAGMENT_RE = /^url\(\s*['"]?(#[^\s'"()]+)['"]?\s*\)$/;
const FONT_FAMILY_RE = /^[a-z\d ,"'-]+$/i;
const PRESERVE_AR_RE = /^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?:\s+(?:meet|slice))?)$/;

let serial = 0;

export interface SanitizedSvgResult {
  svg: string;
  viewBox: string;
  width: number;
  height: number;
  widthAttribute: string;
  strippedElements: number;
  strippedAttributes: number;
  appearanceApplied: boolean;
}

export interface SanitizeSvgOptions {
  label?: string | undefined;
  language?: RichCodeBlockLanguage | undefined;
  appearance?: RichCodeBlockAppearance | undefined;
}

interface ParsedNode {
  tag: string;
  namespace?: string | undefined;
  attrs: Array<{ rawName: string; localName: string; prefix?: string | undefined; value: string }>;
  children: Array<ParsedNode | string>;
  parent?: ParsedNode | undefined;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, "&");
}

function escapeXmlAttr(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeXmlText(input: string): string {
  return input.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function parseViewBox(value: string): [number, number, number, number] | undefined {
  const numbers = value
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (
    numbers.length === 4 &&
    numbers.every(Number.isFinite) &&
    numbers[2]! > 0 &&
    numbers[3]! > 0
  ) {
    return [numbers[0]!, numbers[1]!, numbers[2]!, numbers[3]!];
  }
  return undefined;
}

function parseAttributes(attrString: string): ParsedNode["attrs"] {
  const attrs: ParsedNode["attrs"] = [];
  const attrRe = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(attrString)) !== null) {
    const rawName = match[1]!;
    const rawValue = match[2] ?? match[3] ?? match[4] ?? "";
    const colon = rawName.indexOf(":");
    const prefix = colon >= 0 ? rawName.slice(0, colon) : undefined;
    const localName = colon >= 0 ? rawName.slice(colon + 1) : rawName;
    attrs.push({
      rawName,
      localName,
      ...(prefix !== undefined ? { prefix } : {}),
      value: decodeXmlEntities(rawValue),
    });
  }
  return attrs;
}

/**
 * Lightweight, zero-dependency XML tree parser that runs identically in Node and
 * browsers so strict SVG sanitization tests execute without requiring jsdom.
 */
function parseXmlTree(source: string): ParsedNode {
  const cleaned = source
    .replace(/^\uFEFF/, "")
    .replace(/<\?xml[\s\S]*?\?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");

  const tokenRe = /<(\/?)([A-Za-z_][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)(\/?)>/g;
  const stack: ParsedNode[] = [];
  let root: ParsedNode | undefined;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      const text = cleaned.slice(lastIndex, match.index);
      const current = stack[stack.length - 1];
      if (current && text) {
        current.children.push(decodeXmlEntities(text));
      }
    }
    lastIndex = tokenRe.lastIndex;

    const isClose = match[1] === "/";
    const fullTag = match[2]!;
    let attrString = match[3] ?? "";
    const selfClosing = match[4] === "/" || (!isClose && /\/\s*$/.test(attrString));
    if (selfClosing && !match[4]) {
      attrString = attrString.replace(/\/\s*$/, "");
    }
    const colon = fullTag.indexOf(":");
    const localTag = colon >= 0 ? fullTag.slice(colon + 1) : fullTag;

    if (isClose) {
      while (stack.length > 0) {
        const popped = stack.pop()!;
        if (popped.tag === localTag) break;
      }
      continue;
    }

    const attrs = parseAttributes(attrString);
    const xmlnsAttr = attrs.find((a) => a.rawName === "xmlns");
    const parent = stack[stack.length - 1];
    const node: ParsedNode = {
      tag: localTag,
      namespace: xmlnsAttr?.value ?? parent?.namespace,
      attrs,
      children: [],
      ...(parent ? { parent } : {}),
    };

    if (parent) {
      parent.children.push(node);
    } else if (!root) {
      root = node;
    }

    if (!selfClosing) {
      stack.push(node);
    }
  }

  if (!root || root.tag !== "svg" || (root.namespace && root.namespace !== SVG_NS)) {
    throw new Error("The renderer did not produce a valid SVG.");
  }
  return root;
}

function parseStyleDeclarations(styleText: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of styleText.split(";")) {
    const colon = part.indexOf(":");
    if (colon < 0) continue;
    const key = part.slice(0, colon).trim().toLowerCase();
    const val = part.slice(colon + 1).trim();
    if (key && val) map.set(key, val);
  }
  return map;
}

function sanitizeFontFamily(value: string): string | undefined {
  if (!FONT_FAMILY_RE.test(value)) return undefined;
  return value
    .split(",")
    .map((font) => {
      const clean = font.trim().replace(/^['"]|['"]$/g, "");
      if (/^(?:cm[a-z\d]+|msam\d+|msbm\d+|eu[a-z\d]+|line\d+|lcircle\d+)$/i.test(clean)) {
        return `rich-code-blocks-font-${clean}`;
      }
      if (/^(?:sans-serif|serif|monospace)$/i.test(clean)) return clean;
      return /^(?:Arial|Helvetica|Times|Times New Roman)$/i.test(clean) ? `'${clean}'` : "serif";
    })
    .join(",");
}

function normalizeNeutralColor(paint: string): (typeof NEUTRALS)[number] | undefined {
  const lower = paint.trim().toLowerCase();
  const compact = lower.replace(/\s+/g, " ");
  for (const entry of NEUTRALS) {
    if (entry.aliases.has(lower) || entry.aliases.has(compact)) return entry;
  }
  return undefined;
}

function isSafeColor(value: string): boolean {
  if (value === "none") return true;
  if (!CSS_COLOR_RE.test(value)) return false;
  if (/^(?:javascript|data|vbscript):/i.test(value)) return false;
  if (/url\(/i.test(value)) return false;
  if (typeof CSS !== "undefined" && typeof CSS.supports === "function") {
    return CSS.supports("color", value);
  }
  return true;
}

function walkNodes(node: ParsedNode, visit: (n: ParsedNode) => void): void {
  visit(node);
  for (const child of node.children) {
    if (typeof child !== "string") walkNodes(child, visit);
  }
}

function findInheritedAttr(node: ParsedNode, attrName: string, fallback: string): string {
  for (let current: ParsedNode | undefined = node; current; current = current.parent) {
    const found = current.attrs.find((a) => a.localName === attrName)?.value;
    if (!found || ["inherit", "unset"].includes(found.toLowerCase())) continue;
    if (found.toLowerCase() === "currentcolor") {
      if (attrName === "color") continue;
      return findInheritedAttr(node, "color", "#000000");
    }
    return found.toLowerCase() === "initial" ? fallback : found;
  }
  return fallback;
}

function setNodeAttr(node: ParsedNode, name: string, value: string): void {
  const existing = node.attrs.find((a) => a.localName === name && !a.prefix);
  if (existing) {
    existing.value = value;
  } else {
    node.attrs.push({ rawName: name, localName: name, value });
  }
}

function getNodeAttr(node: ParsedNode, name: string): string | undefined {
  return node.attrs.find((a) => a.localName === name && !a.prefix)?.value;
}

function removeNodeAttr(node: ParsedNode, name: string): void {
  node.attrs = node.attrs.filter((a) => !(a.localName === name && !a.prefix));
}

function checkReferenceBudget(root: ParsedNode): void {
  const targets = new Map<string, ParsedNode>();
  walkNodes(root, (node) => {
    const id = getNodeAttr(node, "id");
    if (id && !targets.has(id)) targets.set(id, node);
  });

  const memo = new Map<ParsedNode, number>();
  const visiting = new Set<ParsedNode>();
  const encoder = new TextEncoder();

  function measure(node: ParsedNode): number {
    const cached = memo.get(node);
    if (cached !== undefined) return cached;
    if (visiting.has(node)) {
      throw new Error("Cyclic SVG references are not supported.");
    }
    visiting.add(node);
    let cost = 0;
    const add = (amount: number) => {
      cost = Math.min(RICH_CODE_BLOCK_SVG_LIMIT + 1, cost + amount);
      if (cost > RICH_CODE_BLOCK_SVG_LIMIT) {
        throw new Error("SVG references exceed the 2 MiB expanded output limit.");
      }
    };

    add(node.tag.length * 2 + 5);
    for (const attr of node.attrs) {
      add(attr.localName.length + 4 + encoder.encode(attr.value).byteLength);
    }
    for (const child of node.children) {
      if (typeof child === "string") {
        add(encoder.encode(child).byteLength);
      } else {
        add(measure(child));
      }
    }
    if (node.tag === "use") {
      const href = getNodeAttr(node, "href");
      const target = href?.startsWith("#") ? targets.get(href.slice(1)) : undefined;
      if (target) add(measure(target));
    }

    visiting.delete(node);
    memo.set(node, cost);
    return cost;
  }

  measure(root);
}

/**
 * Ported from `learnharness/plugins/rich-code-blocks/src/appearance.ts`.
 * Adapts neutral ink colors to CSS custom properties while freezing mask and
 * non-SMILES paint-server luminance trees.
 */
function prepareInkTree(
  root: ParsedNode,
  language: RichCodeBlockLanguage,
  options?: RichCodeBlockAppearance
): boolean {
  const adaptNeutral = options?.adaptNeutralInk ?? true;
  const adaptTikzBlue = options?.adaptTikzBlue ?? true;
  const allNodes: ParsedNode[] = [];
  walkNodes(root, (n) => allNodes.push(n));

  const protectedNodes = new Set<ParsedNode>();
  const protectedRoots = allNodes
    .filter(
      (node) =>
        node.tag === "mask" || (language !== "smiles" && PAINT_SERVER_ELEMENTS.has(node.tag))
    )
    .map((node) => ({
      node,
      color: findInheritedAttr(node, "color", "#000000"),
      fill: findInheritedAttr(node, "fill", "#000000"),
      stroke: findInheritedAttr(node, "stroke", "none"),
    }));

  for (const { node, color, fill, stroke } of protectedRoots) {
    walkNodes(node, (child) => protectedNodes.add(child));
    setNodeAttr(node, "color", color);
    if (!getNodeAttr(node, "fill")) setNodeAttr(node, "fill", fill);
    if (!getNodeAttr(node, "stroke")) setNodeAttr(node, "stroke", stroke);
    const frozenVars = NEUTRALS.map((n) => `${n.variable}:${n.original}`);
    if (language === "tikz") {
      frozenVars.push(`${TIKZ_BLUE.variable}:${TIKZ_BLUE.original}`);
    }
    setNodeAttr(node, "style", frozenVars.join(";"));
  }

  const palette = language === "smiles" ? NEUTRALS : NEUTRALS.slice(0, 1);
  let changed = false;

  for (const node of allNodes) {
    if (protectedNodes.has(node)) continue;
    for (const attrName of ["fill", "stroke", "color", "stop-color"]) {
      const paint = getNodeAttr(node, attrName);
      if (!paint) continue;
      if (
        adaptTikzBlue &&
        language === "tikz" &&
        (attrName === "fill" || attrName === "stroke") &&
        paint.toLowerCase() === TIKZ_BLUE.original
      ) {
        setNodeAttr(node, attrName, `var(${TIKZ_BLUE.variable})`);
        changed = true;
        continue;
      }
      if (adaptNeutral) {
        const neutral = normalizeNeutralColor(paint);
        if (neutral && palette.includes(neutral)) {
          setNodeAttr(node, attrName, `var(${neutral.variable})`);
          changed = true;
        }
      }
    }
  }

  if (adaptNeutral && !getNodeAttr(root, "fill")) {
    setNodeAttr(root, "fill", "var(--rich-code-blocks-black)");
    changed = true;
  }

  return changed;
}

function serializeXml(node: ParsedNode): string {
  const attrsText = node.attrs.map((a) => `${a.localName}="${escapeXmlAttr(a.value)}"`).join(" ");
  const open = attrsText ? `<${node.tag} ${attrsText}` : `<${node.tag}`;
  if (node.children.length === 0) return `${open}/>`;
  const inner = node.children
    .map((child) => (typeof child === "string" ? escapeXmlText(child) : serializeXml(child)))
    .join("");
  return `${open}>${inner}</${node.tag}>`;
}

/**
 * Rebuild and sanitize untrusted SVG markup matching
 * `learnharness/plugins/rich-code-blocks/src/svg.ts`.
 * Strips `<script>`, `<foreignObject>`, `<style>`, event handlers (`on*`),
 * external `href` / `url(...)` references, and arbitrary CSS declarations.
 */
export function sanitizeSvgMarkup(
  source: string,
  options: SanitizeSvgOptions = {}
): SanitizedSvgResult {
  const byteLength = new TextEncoder().encode(source).byteLength;
  if (byteLength > RICH_CODE_BLOCK_SVG_LIMIT) {
    throw new Error("Rendered SVG exceeds the 2 MiB limit.");
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) {
    throw new Error("SVG document declarations are not supported.");
  }

  const parsedRoot = parseXmlTree(source);
  const prefix = `rich-code-blocks-${++serial}-`;
  const ids = new Map<string, string>();
  let strippedElements = 0;
  let strippedAttributes = 0;

  walkNodes(parsedRoot, (node) => {
    if (!ALLOWED_SVG_ELEMENTS.has(node.tag)) return;
    const rawId = getNodeAttr(node, "id");
    if (rawId && !ids.has(rawId)) {
      ids.set(rawId, `${prefix}${ids.size}`);
    }
  });

  function rewriteFragment(value: string): string | undefined {
    if (!value.startsWith("#")) return undefined;
    const target = ids.get(value.slice(1));
    return target ? `#${target}` : undefined;
  }

  function safeAttrValue(name: string, raw: string): string | undefined {
    const value = raw.trim();
    if (NUMERIC_ATTRS.has(name)) {
      return LENGTH_RE.test(value) && Number.isFinite(parseFloat(value)) ? value : undefined;
    }
    if (name === "id") return ids.get(value);
    if (name === "href") return rewriteFragment(value);
    if (name === "viewBox") {
      const vb = parseViewBox(value);
      return vb ? vb.join(" ") : undefined;
    }
    if (name === "d") return PATH_D_RE.test(value) ? value : undefined;
    if (name === "points") return NUMBER_LIST_RE.test(value) ? value : undefined;
    if (name === "transform" || name === "gradientTransform" || name === "patternTransform") {
      return TRANSFORM_RE.test(value) ? value : undefined;
    }
    if (name === "fill" || name === "stroke" || name === "color" || name === "stop-color") {
      const refMatch = URL_FRAGMENT_RE.exec(value);
      if (refMatch) {
        const target = rewriteFragment(refMatch[1]!);
        return target ? `url(${target})` : undefined;
      }
      return isSafeColor(value) ? value : undefined;
    }
    if (
      name === "clip-path" ||
      name === "mask" ||
      name === "marker-start" ||
      name === "marker-mid" ||
      name === "marker-end"
    ) {
      const refMatch = URL_FRAGMENT_RE.exec(value);
      const target = refMatch ? rewriteFragment(refMatch[1]!) : undefined;
      return target ? `url(${target})` : undefined;
    }
    if (
      name === "opacity" ||
      name === "fill-opacity" ||
      name === "stroke-opacity" ||
      name === "stop-opacity" ||
      name === "stroke-miterlimit"
    ) {
      return LENGTH_RE.test(value) && Number.isFinite(parseFloat(value)) ? value : undefined;
    }
    if (name === "stroke-dasharray") {
      return value === "none" || NUMBER_LIST_RE.test(value) ? value : undefined;
    }
    if (name === "font-family") return sanitizeFontFamily(value);
    if (name === "orient") {
      return value === "auto" || value === "auto-start-reverse" || LENGTH_RE.test(value)
        ? value
        : undefined;
    }
    if (name === "preserveAspectRatio") {
      return PRESERVE_AR_RE.test(value) ? value : undefined;
    }
    return ENUM_ATTRS[name]?.includes(value) ? value : undefined;
  }

  const assignedIds = new Set<string>();

  function copyNode(node: ParsedNode, parent?: ParsedNode): ParsedNode | undefined {
    if (!ALLOWED_SVG_ELEMENTS.has(node.tag)) {
      strippedElements += 1;
      return undefined;
    }
    const output: ParsedNode = {
      tag: node.tag,
      attrs: [],
      children: [],
      ...(parent ? { parent } : {}),
    };

    let inlineStyleRaw: string | undefined;
    for (const attr of node.attrs) {
      if (attr.localName === "style" && !attr.prefix) {
        inlineStyleRaw = attr.value;
        continue;
      }
      if (attr.prefix === "xmlns" || attr.rawName === "xmlns") {
        continue;
      }
      const isXlinkHref = attr.prefix === "xlink" && attr.localName === "href";
      if (attr.prefix && !isXlinkHref) {
        strippedAttributes += 1;
        continue;
      }
      if (attr.localName.toLowerCase().startsWith("on")) {
        strippedAttributes += 1;
        continue;
      }
      const safe = safeAttrValue(attr.localName, attr.value);
      if (safe === undefined) {
        strippedAttributes += 1;
        continue;
      }
      if (attr.localName === "id") {
        if (assignedIds.has(safe)) continue;
        assignedIds.add(safe);
      }
      setNodeAttr(output, attr.localName, safe);
    }

    if (inlineStyleRaw) {
      const declarations = parseStyleDeclarations(inlineStyleRaw);
      for (const [prop, val] of declarations.entries()) {
        if (!STYLE_ATTRIBUTES.has(prop)) {
          strippedAttributes += 1;
          continue;
        }
        const safe = safeAttrValue(prop, val);
        if (safe !== undefined) setNodeAttr(output, prop, safe);
        else strippedAttributes += 1;
      }
    }

    for (const child of node.children) {
      if (typeof child === "string") {
        if (TEXT_ELEMENTS.has(node.tag)) {
          output.children.push(child);
        }
      } else {
        const safeChild = copyNode(child, output);
        if (safeChild) output.children.push(safeChild);
      }
    }
    return output;
  }

  const safeRoot = copyNode(parsedRoot)!;
  setNodeAttr(safeRoot, "xmlns", SVG_NS);

  let vb = parseViewBox(getNodeAttr(safeRoot, "viewBox") ?? "");
  if (!vb) {
    const w = parseFloat(getNodeAttr(safeRoot, "width") ?? "");
    const h = parseFloat(getNodeAttr(safeRoot, "height") ?? "");
    if (!(Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0)) {
      throw new Error("SVG dimensions are missing or invalid.");
    }
    vb = [0, 0, w, h];
    setNodeAttr(safeRoot, "viewBox", vb.join(" "));
  }

  const rawWidth =
    parseStyleDeclarations(getNodeAttr(parsedRoot, "style") ?? "").get("width") ??
    getNodeAttr(parsedRoot, "width");
  let widthAttribute: string;
  if (options.language === "tikz") {
    widthAttribute = `${vb[2] * (1.21 / 10)}em`;
  } else if (
    rawWidth &&
    LENGTH_RE.test(rawWidth) &&
    Number.isFinite(parseFloat(rawWidth)) &&
    parseFloat(rawWidth) > 0
  ) {
    widthAttribute = rawWidth;
  } else {
    widthAttribute = `${vb[2]}`;
  }

  setNodeAttr(safeRoot, "width", widthAttribute);
  removeNodeAttr(safeRoot, "height");
  setNodeAttr(safeRoot, "role", "img");
  setNodeAttr(safeRoot, "aria-label", options.label?.trim() || "Rendered diagram");
  setNodeAttr(safeRoot, "preserveAspectRatio", "xMidYMid meet");

  // Keep XLINK_NS referenced for compatibility when inspecting namespaces.
  void XLINK_NS;

  const appearanceApplied = options.language
    ? prepareInkTree(safeRoot, options.language, options.appearance)
    : false;

  checkReferenceBudget(safeRoot);

  return {
    svg: serializeXml(safeRoot),
    viewBox: vb.join(" "),
    width: vb[2],
    height: vb[3],
    widthAttribute,
    strippedElements,
    strippedAttributes,
    appearanceApplied,
  };
}
