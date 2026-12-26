import type { ChatSwarmState } from "@charan-interiors/contracts";
import type { TurnFiles } from "./turnFiles.js";

export interface TurnSourceItem {
  title: string;
  url?: string;
  snippet?: string;
  kind?: "web" | "file" | "chapter";
}

const MARKDOWN_LINK_RE = /\[([^\]\n]{1,140})\]\((https?:\/\/[^\s)]+)\)/g;
const BARE_URL_RE = /\b(https?:\/\/[^\s<>()[\]"'`]+)/g;

function normalizeHttpUrl(raw: string): string | null {
  try {
    const cleaned = raw.replace(/[.,;:!?)]+$/, "");
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/** `p. 12`, `pp. 12-14`, `page 12` or `Notes.pdf#page=12`. */
const CITED_PAGE_RE = /(?:\bpp?\.\s*|\bpages?\s+|#page=)(\d+)/gi;
/** How far before a page number the name of its file is looked for. */
const FILE_NAME_DISTANCE = 160;
const MAX_CITED_PAGES = 8;

const snippetOf = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 140);

/** The pages an answer cites, where a file of the conversation has such a page. */
function citedPages(answer: string, { documents, shown, passages }: TurnFiles): TurnSourceItem[] {
  const cited = new Map<string, TurnSourceItem>();
  for (const match of answer.matchAll(CITED_PAGE_RE)) {
    const page = Number(match[1]);
    const before = answer.slice(Math.max(0, match.index - FILE_NAME_DISTANCE), match.index);
    const candidates = documents.filter(({ content: { pages } }) => pages.includes(page));
    const passage = passages.find(({ pageNumber }) => pageNumber === page);
    const name =
      candidates.find((document) => before.includes(document.name))?.name ??
      passage?.document ??
      (candidates.length === 1 ? candidates[0]!.name : undefined);
    if (!name) continue;
    const title = `${name} · p. ${page}`;
    if (cited.has(title)) continue;
    const text =
      passages.find((found) => found.document === name && found.pageNumber === page)?.text ??
      shown.find((file) => file.name === name)?.pages.find(({ pageNumber }) => pageNumber === page)
        ?.text;
    cited.set(title, { title, kind: "chapter", ...(text ? { snippet: snippetOf(text) } : {}) });
  }
  return [...cited.values()].slice(0, MAX_CITED_PAGES);
}

export function extractTurnSources(params: {
  content: string;
  files?: TurnFiles | undefined;
  swarmState?: ChatSwarmState | undefined;
}): TurnSourceItem[] {
  const results: TurnSourceItem[] = [];
  const seenUrls = new Set<string>();

  const pushWeb = (title: string, rawUrl: string) => {
    const normalized = normalizeHttpUrl(rawUrl);
    if (!normalized || seenUrls.has(normalized)) return;
    seenUrls.add(normalized);
    const host = (() => {
      try {
        return new URL(normalized).hostname.replace(/^www\./, "");
      } catch {
        return normalized;
      }
    })();
    results.push({
      title: title.trim() || host,
      url: normalized,
      snippet: host,
      kind: "web",
    });
  };

  if (params.content) {
    MARKDOWN_LINK_RE.lastIndex = 0;
    let linkMatch: RegExpExecArray | null;
    while ((linkMatch = MARKDOWN_LINK_RE.exec(params.content)) !== null) {
      pushWeb(linkMatch[1] ?? "", linkMatch[2] ?? "");
    }

    BARE_URL_RE.lastIndex = 0;
    let bareMatch: RegExpExecArray | null;
    while ((bareMatch = BARE_URL_RE.exec(params.content)) !== null) {
      pushWeb("", bareMatch[1] ?? "");
    }
  }

  if (params.files) {
    const pages = citedPages(params.content, params.files);
    results.push(...pages);
    for (const { name, isNew, pages: text } of params.files.shown) {
      if (!isNew || pages.some(({ title }) => title.startsWith(`${name} · `))) continue;
      results.push({ title: name, kind: "file", snippet: snippetOf(text[0]?.text ?? "") });
    }
  }

  for (const agent of params.swarmState?.agents ?? []) {
    for (const ev of agent.specialistResult?.keyPoints ?? []) {
      const claim = ev.claim?.trim();
      if (!claim) continue;
      BARE_URL_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = BARE_URL_RE.exec(claim)) !== null) {
        pushWeb(agent.name, match[1] ?? "");
      }
    }
  }

  return results.slice(0, 24);
}
