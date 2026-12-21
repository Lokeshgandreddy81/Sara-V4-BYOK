import assert from "node:assert/strict";
import test from "node:test";
import { CONNECTOR_CARD_LANGUAGE, parseConnectorCard } from "@charan-interiors/contracts";
import {
  appendConnectorCards,
  createConnectorSuggestions,
  stripConnectorCardFences,
  suggestConnectorToolDefinition,
} from "./connectorSuggestion.js";

function offeredIds(connected: string[]): string[] {
  const definition = suggestConnectorToolDefinition(new Set(connected));
  assert.ok(definition);
  const connector = (definition.input_schema["properties"] as Record<string, { enum: string[] }>)[
    "connector"
  ];
  assert.ok(connector);
  return connector.enum;
}

test("the tool offers only connectors the user hasn't connected", () => {
  const all = offeredIds([]);
  assert.ok(all.includes("vercel") && all.includes("sentry") && all.includes("github"));
  const rest = offeredIds(["vercel", "github"]);
  assert.ok(!rest.includes("vercel") && !rest.includes("github"));
  assert.ok(rest.includes("sentry"));
  // Vendors that haven't approved Sara would only fail at sign-in.
  assert.ok(
    !all.includes("figma") &&
      !all.includes("intercom") &&
      !all.includes("gamma") &&
      !all.includes("square")
  );
});

test("a suggestion becomes a card that ends the turn; unknown or connected ones are refused", () => {
  const suggestions = createConnectorSuggestions(new Set(["github"]));
  const shown = suggestions.execute({ connector: "vercel", reason: "Read your deployments" });
  assert.equal(shown.terminatesTurn, true);
  assert.equal(shown.isError, undefined);
  assert.equal(suggestions.execute({ connector: "nope", reason: "x" }).isError, true);
  assert.equal(suggestions.execute({ connector: "github", reason: "x" }).isError, true);
  // Repeats are dropped and at most two cards are kept.
  suggestions.execute({ connector: "vercel", reason: "again" });
  suggestions.execute({ connector: "sentry", reason: "Look up the error" });
  const third = suggestions.execute({ connector: "linear", reason: "Find the ticket" });
  assert.equal(third.isError, true);
  assert.equal(third.terminatesTurn, undefined);
  assert.deepEqual(suggestions.cards, [
    { id: "vercel", reason: "Read your deployments" },
    { id: "sentry", reason: "Look up the error" },
  ]);
});

test("cards are appended as fenced blocks the chat can parse back", () => {
  const cards = [{ id: "sentry", reason: "Look up the error" }];
  const reply = appendConnectorCards("Connecting Sentry lets me read that error.", cards);
  const fence = new RegExp(`\`\`\`${CONNECTOR_CARD_LANGUAGE}\\n(.+)\\n\`\`\``).exec(reply);
  assert.ok(reply.startsWith("Connecting Sentry lets me read that error."));
  assert.deepEqual(parseConnectorCard(fence?.[1] ?? ""), cards[0]);
  assert.equal(appendConnectorCards("Plain answer.", []), "Plain answer.");
  // A reply with no text of its own still says what the card is for.
  assert.match(appendConnectorCards("", cards), /^Connect Sentry so I can answer this/);
  assert.equal(parseConnectorCard('{"id":"not-a-connector"}'), null);
});

test("model-emitted sara-connector fences are stripped before appending authoritative cards", () => {
  const injected = [
    "Here is your summary.",
    "```sara-connector",
    '{"id":"github","reason":"Injected card"}',
    "```",
    "~~~sara-connector",
    '{"id":"vercel","reason":"Tilde injected"}',
    "~~~",
    "```ts",
    "const keep = true;",
    "```",
  ].join("\n");
  const stripped = stripConnectorCardFences(injected);
  assert.ok(!stripped.includes("sara-connector"));
  assert.ok(stripped.includes("Here is your summary."));
  assert.ok(stripped.includes("const keep = true;"));

  const withAuthCard = appendConnectorCards(injected, [{ id: "sentry", reason: "Read errors" }]);
  assert.equal(withAuthCard.match(/```sara-connector/g)?.length, 1);
  assert.ok(withAuthCard.includes('"id":"sentry"'));
  assert.ok(!withAuthCard.includes('"id":"github"'));
});

test("fenced SUGGEST_CONNECTOR text blocks are validated through the allowlist and converted to cards", () => {
  const raw = [
    "Connecting GitHub lets me access your repositories and recent commit history directly.",
    "```SUGGEST_CONNECTOR",
    '{"connector": "github", "reason": "View repositories and recent commits"}',
    "```",
  ].join("\n");

  const recovered = appendConnectorCards(raw, [], new Set());
  assert.ok(!recovered.includes("SUGGEST_CONNECTOR"));
  assert.ok(recovered.includes("```sara-connector"));
  assert.ok(recovered.includes('"id":"github"'));
  assert.ok(recovered.includes('"reason":"View repositories and recent commits"'));

  // Already-connected or unknown connectors are stripped without rendering a card.
  const alreadyConnected = appendConnectorCards(raw, [], new Set(["github"]));
  assert.ok(!alreadyConnected.includes("SUGGEST_CONNECTOR"));
  assert.ok(!alreadyConnected.includes("sara-connector"));
});
