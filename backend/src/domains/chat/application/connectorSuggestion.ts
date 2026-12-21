import {
  CONNECTOR_CARD_LANGUAGE,
  CONNECTOR_CATALOG,
  getCatalogConnector,
  type ConnectorCardPayload,
} from "@charan-interiors/contracts";

/**
 * `suggest_connector`: when answering needs a service the user hasn't connected (their GitHub
 * pull requests, Sentry errors, Vercel deployments), the model offers that catalog connector and
 * Sara shows a Connect card in the reply, as Claude.ai and Codex do. Sara writes the card itself,
 * after the answer is final, so no presentation pass can rewrite it.
 */
export const SUGGEST_CONNECTOR_TOOL = "suggest_connector";

/** At most this many cards in one reply; more is noise. */
const MAX_CARDS_PER_TURN = 2;

/** The tool definition, listing only connectors the user has not connected; null when none. */
export function suggestConnectorToolDefinition(connectedIds: ReadonlySet<string>): {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
} | null {
  // A connector its vendor hasn't approved Sara for would only lead to a failed sign-in.
  const offered = CONNECTOR_CATALOG.filter(
    (entry) => !connectedIds.has(entry.id) && !entry.needsVendorApproval
  );
  if (offered.length === 0) return null;
  return {
    name: SUGGEST_CONNECTOR_TOOL,
    description: [
      "Show the user a Connect card for a service they have not connected, when answering needs their own account or data there (their repositories, issues, errors, deployments, mail, files, calendar, pages, payments) or that service's tools, and none of your tools can get it. Do not call it for general knowledge you can answer yourself.",
      "In the same message, before calling it, write one short sentence saying what connecting lets you do. Then stop: the user connects in the card and asks again.",
      `Connectors available: ${offered.map((entry) => `${entry.id} (${entry.name})`).join(", ")}.`,
    ].join("\n"),
    input_schema: {
      type: "object",
      properties: {
        connector: {
          type: "string",
          enum: offered.map((entry) => entry.id),
          description: "The connector to offer.",
        },
        reason: {
          type: "string",
          description:
            "What connecting lets Sara do for this question, in under 15 words, e.g. 'Read your latest deployments and build logs'.",
        },
      },
      required: ["connector", "reason"],
      additionalProperties: false,
    },
  };
}

/** Collects the turn's suggestions and answers each tool call. */
export function createConnectorSuggestions(connectedIds: ReadonlySet<string>) {
  const cards: ConnectorCardPayload[] = [];
  return {
    cards,
    execute(input: Record<string, unknown>): {
      content: string;
      isError?: boolean;
      terminatesTurn?: boolean;
    } {
      const id = typeof input["connector"] === "string" ? input["connector"].trim() : "";
      const entry = getCatalogConnector(id);
      if (!entry || entry.needsVendorApproval) {
        return { content: `"${id}" can't be offered.`, isError: true };
      }
      if (connectedIds.has(id)) {
        return {
          content: `${entry.name} is already connected. If its tools are missing, the user switched it off for this chat; say so.`,
          isError: true,
        };
      }
      if (!cards.some((card) => card.id === id)) {
        if (cards.length >= MAX_CARDS_PER_TURN) {
          return {
            content: `At most ${MAX_CARDS_PER_TURN} connector cards can be shown per turn.`,
            isError: true,
          };
        }
        const reason =
          typeof input["reason"] === "string" ? input["reason"].trim().slice(0, 200) : "";
        cards.push({ id, reason });
      }
      return {
        content: `A Connect card for ${entry.name} is shown to the user. Stop here; they will ask again once connected.`,
        terminatesTurn: true,
      };
    },
  };
}

const CONNECTOR_CARD_FENCE_PATTERN = new RegExp(
  `(?:^|\\n)[ \\t]*(?:\`{3,}|~{3,})[ \\t]*${CONNECTOR_CARD_LANGUAGE}[^\\n]*\\n[\\s\\S]*?(?:\\n[ \\t]*(?:\`{3,}|~{3,})[ \\t]*(?=\\n|$)|$)`,
  "gi"
);

/**
 * Strips any model- or tool-emitted `sara-connector` fenced blocks so only Sara's own
 * `suggest_connector` tool can render an in-chat Connect card.
 */
export function stripConnectorCardFences(content: string): string {
  if (!content.toLowerCase().includes(CONNECTOR_CARD_LANGUAGE)) return content;
  return content
    .replace(CONNECTOR_CARD_FENCE_PATTERN, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const TEXT_SUGGEST_CONNECTOR_FENCE_PATTERN = new RegExp(
  `(?:^|\\n)[ \\t]*(?:\`{3,}|~{3,})[ \\t]*${SUGGEST_CONNECTOR_TOOL}[^\\n]*\\n([\\s\\S]*?)(?:\\n[ \\t]*(?:\`{3,}|~{3,})[ \\t]*(?=\\n|$)|$)`,
  "gi"
);

/**
 * Extracts valid JSON payloads from fenced `SUGGEST_CONNECTOR` blocks written as plain text
 * by smaller/free models that failed to emit a native tool call, and strips those raw blocks.
 * Candidates are still validated through `createConnectorSuggestions` allowlist rules.
 */
export function extractTextConnectorSuggestions(
  content: string,
  connectedIds: ReadonlySet<string>
): { cleaned: string; cards: ConnectorCardPayload[] } {
  if (!content.toLowerCase().includes(SUGGEST_CONNECTOR_TOOL)) {
    return { cleaned: content, cards: [] };
  }
  const collector = createConnectorSuggestions(connectedIds);
  const cleaned = content
    .replace(TEXT_SUGGEST_CONNECTOR_FENCE_PATTERN, (fullMatch, body: string) => {
      try {
        const parsed = JSON.parse(body.trim()) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const input = parsed as Record<string, unknown>;
          if (typeof input["connector"] === "string") {
            collector.execute(input);
            return "\n";
          }
        }
      } catch {
        // Leave non-JSON fences untouched so we never swallow real code examples.
      }
      return fullMatch;
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { cleaned, cards: collector.cards };
}

/**
 * The reply with the cards appended, each as a fenced block the chat renders as a card. A reply
 * with no text of its own gets one plain sentence, so the card never stands alone unexplained.
 */
export function appendConnectorCards(
  content: string,
  cards: readonly ConnectorCardPayload[],
  connectedIds?: ReadonlySet<string>
): string {
  let clean = stripConnectorCardFences(content);
  const effectiveCards: ConnectorCardPayload[] = [...cards];
  if (connectedIds) {
    const recovered = extractTextConnectorSuggestions(clean, connectedIds);
    clean = recovered.cleaned;
    for (const card of recovered.cards) {
      if (effectiveCards.length >= MAX_CARDS_PER_TURN) break;
      if (!effectiveCards.some((existing) => existing.id === card.id)) {
        effectiveCards.push(card);
      }
    }
  }
  if (effectiveCards.length === 0) return clean;
  const blocks = effectiveCards.map(
    (card) => `\`\`\`${CONNECTOR_CARD_LANGUAGE}\n${JSON.stringify(card)}\n\`\`\``
  );
  const names = effectiveCards
    .map((card) => getCatalogConnector(card.id)?.name ?? card.id)
    .join(" and ");
  const lead = clean.trim() || `Connect ${names} so I can answer this, then ask again.`;
  return [lead, ...blocks].join("\n\n");
}
