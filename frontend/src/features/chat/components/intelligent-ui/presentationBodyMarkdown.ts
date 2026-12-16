// Splits a presentation block's prose body (as models write it inside visual
// JSON) into paragraphs, lists and minor headings. Inline syntax is left to
// InlineMarkdown at render time.

export type PresentationBodySegment =
  | { kind: "paragraph"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] };

const BULLET_RE = /^\s*[-*•]\s+(.*)$/;
const ORDERED_RE = /^\s*\d+[.)]\s+(.*)$/;
const HEADING_RE = /^\s*#{1,6}\s+(.*)$/;

export function parsePresentationBody(body: string): PresentationBodySegment[] {
  const segments: PresentationBodySegment[] = [];
  let paragraph: string[] = [];

  const flushParagraph = () => {
    const text = paragraph.join("\n").trim();
    if (text) segments.push({ kind: "paragraph", text });
    paragraph = [];
  };

  for (const line of body.replace(/\r\n?/g, "\n").split("\n")) {
    if (!line.trim()) {
      flushParagraph();
      continue;
    }
    const heading = HEADING_RE.exec(line);
    if (heading) {
      flushParagraph();
      segments.push({ kind: "heading", text: heading[1]?.trim() ?? "" });
      continue;
    }
    const bullet = BULLET_RE.exec(line);
    const numbered = bullet ? null : ORDERED_RE.exec(line);
    const itemText = bullet?.[1] ?? numbered?.[1];
    if (itemText !== undefined) {
      flushParagraph();
      const ordered = Boolean(numbered);
      const last = segments.at(-1);
      if (last?.kind === "list" && last.ordered === ordered) last.items.push(itemText.trim());
      else segments.push({ kind: "list", ordered, items: [itemText.trim()] });
      continue;
    }
    paragraph.push(line);
  }
  flushParagraph();
  return segments;
}
