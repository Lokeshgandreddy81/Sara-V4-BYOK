import type { ChatRequest, ChatSwarmState } from "@charan-interiors/contracts";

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

export function extractTurnSources(params: {
  content: string;
  payload?: Pick<ChatRequest, "context"> | undefined;
  swarmState?: ChatSwarmState | undefined;
}): TurnSourceItem[] {
  const results: TurnSourceItem[] = [];
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();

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

  for (const file of params.payload?.context?.projectFiles ?? []) {
    const name = (typeof file === "string" ? file : file.name)?.trim();
    if (!name || seenTitles.has(`file:${name}`)) continue;
    seenTitles.add(`file:${name}`);
    const content = typeof file === "string" ? "" : file.content;
    const pageMatches = content
      ? [...content.matchAll(/^\[Page\s+(\d+)\](?:[^\n]*)\n([\s\S]{1,180})/gm)].slice(0, 6)
      : [];
    if (pageMatches.length > 0) {
      const seenPages = new Set<string>();
      for (const match of pageMatches) {
        const pageNum = match[1];
        if (!pageNum || seenPages.has(pageNum)) continue;
        seenPages.add(pageNum);
        results.push({
          title: `${name} · p. ${pageNum}`,
          kind: "chapter",
          snippet: (match[2] ?? "").replace(/\s+/g, " ").trim().slice(0, 140),
        });
      }
      continue;
    }
    results.push({
      title: name,
      kind: "file",
      ...(content ? { snippet: content.slice(0, 140).trim() } : {}),
    });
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
