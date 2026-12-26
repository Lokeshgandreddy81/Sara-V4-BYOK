/*
 * Turns a web page into the text a reader would see, as light Markdown. Pages are untrusted and
 * can be large, so a page is read once from start to end: the time it takes grows only with its
 * length, whatever it contains.
 */

export interface WebPageText {
  title: string;
  text: string;
  /** Where the links in the text lead. */
  links: string[];
}

/** Below this, what was taken for the main part of a page was probably not it. */
const ENOUGH_TEXT = 200;

/** Never part of what a page says. */
const UNREADABLE = new Set([
  "svg",
  "canvas",
  "iframe",
  "object",
  "audio",
  "video",
  "noscript",
  "template",
  "select",
]);
/** Usually menus and other things around the text. */
const AROUND_THE_TEXT = new Set(["nav", "footer", "aside", "dialog"]);

const RAW_CONTENT = new Set(["script", "style", "textarea"]);
const HAS_NO_CONTENT = new Set(
  "area base br col embed hr img input link meta source track wbr".split(" ")
);
const PARAGRAPHS = new Set(
  "p section article main blockquote figure table dl ul ol h1 h2 h3 h4 h5 h6 hr".split(" ")
);
const LINES = new Set(
  "div tr li dt dd header details summary figcaption caption form fieldset address".split(" ")
);

interface Tag {
  name: string;
  isClosing: boolean;
  source: string;
}

export function readPageText(html: string, pageUrl: string): WebPageText {
  const page = extractText(html, pageUrl, new Set([...UNREADABLE, ...AROUND_THE_TEXT]));
  if (page.text.length >= ENOUGH_TEXT) return page;
  // Some pages keep their text in an element that others use for menus.
  const whole = extractText(html, pageUrl, UNREADABLE);
  return whole.text.length > page.text.length ? whole : page;
}

function extractText(html: string, pageUrl: string, skipped: ReadonlySet<string>): WebPageText {
  const writer = createWriter();
  const links = new Set<string>();
  /** The next number of each open list, or null for one with bullets. */
  const lists: Array<number | null> = [];
  let title = "";
  let isInTitle = false;
  let skipping: { name: string; depth: number } | null = null;
  let isInCode = false;
  let mainDepth = 0;
  let link: { href: string; start: number } | null = null;

  for (const piece of readMarkup(html)) {
    if (typeof piece === "string") {
      if (skipping) continue;
      if (isInTitle) title += piece;
      else writer.write(decodeEntities(piece));
      continue;
    }
    const { name, isClosing, source } = piece;
    if (skipping) {
      if (name === skipping.name) skipping.depth += isClosing ? -1 : 1;
      if (skipping.depth === 0) skipping = null;
      continue;
    }
    const isEmpty = HAS_NO_CONTENT.has(name) || source.endsWith("/>");
    const isSkipped =
      skipped.has(name) ||
      // Code blocks can have buttons around single words, to explain them.
      (name === "button" && !isInCode) ||
      // The same page in another language.
      (name === "a" && /\shreflang=/i.test(source)) ||
      /\saria-hidden="true"/i.test(source);
    if (isSkipped && !isClosing && !isEmpty) {
      skipping = { name, depth: 1 };
      continue;
    }

    if (name === "main" || name === "article") {
      mainDepth = Math.max(0, mainDepth + (isClosing ? -1 : 1));
      writer.setMain(mainDepth > 0);
    }
    if (PARAGRAPHS.has(name)) writer.breakLine(2);
    else if (LINES.has(name)) writer.breakLine(1);

    if (name === "title") {
      isInTitle = !isClosing;
    } else if (name === "br") {
      writer.breakLine(1);
    } else if (name === "pre") {
      isInCode = !isClosing;
      writer.setCode(isInCode);
    } else if (name === "code") {
      writer.mark("`");
    } else if (/^h[1-6]$/.test(name)) {
      writer.startWith(isClosing ? "" : `${"#".repeat(Number(name[1]))} `);
    } else if (name === "ul" || name === "ol") {
      if (isClosing) lists.pop();
      else lists.push(name === "ol" ? 1 : null);
    } else if (name === "li") {
      const number = lists.at(-1);
      if (!isClosing && typeof number === "number") lists[lists.length - 1] = number + 1;
      const indent = "  ".repeat(Math.max(0, lists.length - 1));
      writer.startWith(isClosing ? "" : `${indent}${number ? `${number}.` : "-"} `);
    } else if (name === "tr" || name === "td" || name === "th") {
      writer.setCell(!isClosing && name !== "tr");
    } else if (name === "a") {
      if (link) writer.endLink(link.start, link.href);
      link = null;
      const target = isClosing ? null : resolveLink(source, pageUrl);
      if (target) {
        links.add(target.href);
        link = { href: target.shown, start: writer.startLink() };
      }
    }
  }
  return {
    title: decodeEntities(title).replace(/\s+/g, " ").trim(),
    text: writer.text(),
    links: [...links],
  };
}

/** Splits a page into its text and its tags. Scripts, styles and comments are left out. */
function* readMarkup(html: string): Generator<string | Tag> {
  const tagName = /[a-z][^\s/>]*/iy;
  let textStart = 0;
  let at = 0;
  while (true) {
    const open = html.indexOf("<", at);
    const isClosing = html[open + 1] === "/";
    tagName.lastIndex = open + (isClosing ? 2 : 1);
    const name = open < 0 ? undefined : tagName.exec(html)?.[0].toLowerCase();
    if (open >= 0 && !name && !/[!?/]/.test(html[open + 1] ?? "")) {
      at = open + 1; // Only a "<" in the text.
      continue;
    }

    const text = html.slice(textStart, open < 0 ? html.length : open);
    if (text) yield text;
    if (open < 0) return;
    if (name) {
      at = tagEnd(html, tagName.lastIndex);
      yield { name, isClosing, source: html.slice(open, at) };
      if (!isClosing && RAW_CONTENT.has(name)) at = findFrom(html, `</${name}`, at);
    } else {
      const end = html.startsWith("<!--", open) ? "-->" : ">";
      at = findFrom(html, end, open + 1) + end.length;
    }
    textStart = at;
  }
}

/** Where `needle` is next, in upper or lower case, or the end of the page. */
function findFrom(html: string, needle: string, from: number): number {
  const pattern = new RegExp(needle, "gi");
  pattern.lastIndex = from;
  return pattern.exec(html)?.index ?? html.length;
}

/** Just past the end of a tag. A ">" inside a quoted attribute does not end it. */
function tagEnd(html: string, from: number): number {
  let quote = "";
  let previous = "";
  for (let at = from; at < html.length; at += 1) {
    const char = html[at]!;
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === ">") {
      return at + 1;
    } else if ((char === '"' || char === "'") && previous === "=") {
      quote = char;
    }
    if (char !== " " && char !== "\n" && char !== "\t") previous = char;
  }
  return html.length;
}

/** The page a link leads to, and the shorter form used within the same site. */
function resolveLink(source: string, pageUrl: string): { href: string; shown: string } | null {
  const attribute = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(source);
  const target = decodeEntities(attribute?.[1] ?? attribute?.[2] ?? attribute?.[3] ?? "").trim();
  if (!target || target.startsWith("#") || !URL.canParse(target, pageUrl)) return null;
  const url = new URL(target, pageUrl);
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const isSameSite = url.origin === new URL(pageUrl).origin;
  return { href: url.href, shown: isSameSite ? url.href.slice(url.origin.length) : url.href };
}

/** Puts pieces of text together with the line breaks, marks and spaces between them. */
function createWriter() {
  const parts: string[] = [];
  /** For each part, whether it is from the main part of the page. */
  const fromMain: boolean[] = [];
  let isMain = false;
  let isCode = false;
  let isCell = false;
  let breaks = 0;
  let needsSpace = false;
  let lineStart = "";

  const push = (text: string) => {
    parts.push(text);
    fromMain.push(isMain);
  };
  /** Writes what has to come before the next text on the line. */
  const openLine = () => {
    if (breaks > 0 || parts.length === 0) {
      push("\n".repeat(breaks) + lineStart);
      needsSpace = false;
    } else if (needsSpace) {
      push(" ");
    }
    breaks = 0;
    lineStart = "";
    needsSpace = false;
  };
  const breakLine = (count: number) => {
    if (isCode) {
      if (!parts.at(-1)?.endsWith("\n")) push("\n");
    } else if (isCell) {
      needsSpace = true;
    } else if (!lineStart) {
      breaks = Math.max(breaks, count);
    }
  };

  return {
    breakLine,
    setMain(value: boolean) {
      isMain = value;
    },
    /** Goes before the next text, unless there is none before the element ends. */
    startWith(text: string) {
      if (!isCell) lineStart = text;
    },
    setCell(value: boolean) {
      if (value && breaks === 0 && parts.length > 0) push(" |");
      isCell = value;
      if (value) needsSpace = breaks === 0;
    },
    setCode(value: boolean) {
      if (value === isCode) return;
      if (value) {
        isCell = false;
        breaks = 2;
        openLine();
        push("```\n");
      } else {
        breakLine(1);
        push("```");
        breaks = 2;
      }
      isCode = value;
    },
    mark(text: string) {
      if (isCode) return;
      const isOpening = needsSpace || breaks > 0 || parts.length === 0;
      if (isOpening) openLine();
      push(text);
    },
    write(raw: string) {
      if (isCode) {
        push(raw);
        return;
      }
      const words = raw.replace(/\s+/g, " ");
      const text = words.trim();
      if (words.startsWith(" ")) needsSpace = true;
      if (!text) return;
      openLine();
      push(text);
      needsSpace = words.endsWith(" ");
    },
    startLink(): number {
      openLine();
      push("[");
      return parts.length - 1;
    },
    endLink(start: number, href: string) {
      const label = parts.slice(start + 1).join("");
      if (label.trim() && !label.includes("\n")) {
        push(`](${href})`);
        return;
      }
      // Nothing to click, or a whole card, which reads better without the brackets.
      parts[start] = "";
      if (label.trim()) push(` (${href})`);
    },
    text(): string {
      const main = tidy(parts.filter((_, index) => fromMain[index]).join(""));
      return main.length >= ENOUGH_TEXT ? main : tidy(parts.join(""));
    },
  };
}

function tidy(text: string): string {
  return text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The names of the characters from U+00A0 to U+00FF, in order. */
const LATIN_NAMES = (
  "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn " +
  "sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave " +
  "Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml " +
  "ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN " +
  "szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave " +
  "iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute " +
  "ucirc uuml yacute thorn yuml"
).split(" ");

const ENTITIES = new Map<string, string>([
  ...LATIN_NAMES.map((name, index): [string, string] => [name, String.fromCodePoint(160 + index)]),
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["ndash", "–"],
  ["mdash", "—"],
  ["lsquo", "‘"],
  ["rsquo", "’"],
  ["sbquo", "‚"],
  ["ldquo", "“"],
  ["rdquo", "”"],
  ["bdquo", "„"],
  ["bull", "•"],
  ["hellip", "…"],
  ["euro", "€"],
  ["trade", "™"],
  ["minus", "−"],
  ["larr", "←"],
  ["rarr", "→"],
  ["le", "≤"],
  ["ge", "≥"],
  ["ne", "≠"],
]);

export function decodeEntities(text: string): string {
  return text.replace(
    /&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,8}\d{0,2}));/gi,
    (entity, decimal, hex, name) => {
      if (name) return ENTITIES.get(name as string) ?? entity;
      const code = decimal ? Number(decimal) : Number.parseInt(hex as string, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
  );
}
